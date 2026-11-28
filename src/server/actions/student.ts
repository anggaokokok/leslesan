'use server'

import { withSession } from '@/lib/auth/boundary'
import type { Student } from '@prisma/client'
import { AuthorizationError, assertTenantAccess, requireRole } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { assertTenantWritable } from '@/lib/subscription/guard'
import { requireTenant } from '@/lib/tenant/context'
import { createStudentSchema, parseOrThrow } from '@/server/actions/schemas'

/**
 * Assert the current session is a tenant-scoped admin allowed to write to
 * `tenantId`, and that the tenant's subscription currently permits writes.
 *
 * Args:
 *   tenantId: Id of the tenant that owns the data being written.
 *
 * Raises:
 *   AuthorizationError: FORBIDDEN for a non-admin role or a tenant mismatch.
 *   SubscriptionError: TENANT_READ_ONLY for an EXPIRED or SUSPENDED tenant.
 */
async function assertAdminWrite(tenantId: string): Promise<void> {
  const user = await requireRole('ADMIN')
  assertTenantAccess(user, tenantId)
  await assertTenantWritable(tenantId)
}

/**
 * Create a student owned by the current admin's tenant.
 *
 * Args:
 *   input: Display name and optional parent (User id) of the new student.
 *     The parent must belong to the same tenant when provided.
 *
 * Returns:
 *   The newly created student, stamped with the session tenant id.
 *
 * Raises:
 *   AuthorizationError: UNAUTHORIZED without a session, FORBIDDEN for a
 *     non-admin role, an owner without tenant context, or a parentId that
 *     belongs to another tenant.
 *   SubscriptionError: TENANT_READ_ONLY when the tenant is read-only.
 *   Error: VALIDATION_ERROR when name/parentId fail the Zod schema.
 */
async function _createStudent(input: {
  name: string
  parentId?: string | null
}): Promise<Student> {
  const { tenantId } = await requireTenant()
  await assertAdminWrite(tenantId)
  const payload = parseOrThrow(createStudentSchema, input)

  const parentId = payload.parentId ?? null
  if (parentId !== null) {
    const parent = await db.user.findUnique({ where: { id: parentId } })
    if (parent === null || parent.tenantId !== tenantId) {
      throw new AuthorizationError('FORBIDDEN', 'parent belongs to another tenant')
    }
  }

  return db.student.create({ data: { tenantId, name: payload.name, parentId } })
}

export const createStudent = withSession(_createStudent)

/**
 * List the students of the current session's tenant.
 *
 * Returns:
 *   Students scoped to the caller's tenant, ordered by name.
 *
 * Raises:
 *   AuthorizationError: UNAUTHORIZED without a session, FORBIDDEN for OWNER
 *     (no tenant context).
 */
async function _listStudents(): Promise<Student[]> {
  const { tenantId } = await requireTenant()
  return db.student.findMany({ where: { tenantId }, orderBy: { name: 'asc' } })
}

export const listStudents = withSession(_listStudents)
