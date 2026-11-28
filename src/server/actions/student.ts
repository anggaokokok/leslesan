'use server'

import { withSession } from '@/lib/auth/boundary'
import type { Student } from '@prisma/client'
import { AuthorizationError, assertTenantAccess, requireRole } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { assertTenantWritable } from '@/lib/subscription/guard'
import { requireTenant } from '@/lib/tenant/context'
import {
  createStudentSchema,
  deleteStudentSchema,
  parseOrThrow,
  updateStudentSchema,
} from '@/server/actions/schemas'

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

  const parentId = await resolveParentId(payload.parentId, tenantId)
  return db.student.create({
    data: { tenantId, name: payload.name, parentId: parentId ?? null },
  })
}

export const createStudent = withSession(_createStudent)

/**
 * Load one student and assert the session may write it (same tenant, admin).
 *
 * Args:
 *   id: Student id from the action payload.
 *   tenantId: Tenant of the current session (from requireTenant).
 *
 * Returns:
 *   The student row when access is allowed.
 *
 * Raises:
 *   Error: STUDENT_NOT_FOUND when the id does not exist.
 *   AuthorizationError: FORBIDDEN when the student belongs to another tenant.
 *   SubscriptionError: TENANT_READ_ONLY when the tenant is read-only.
 */
async function loadStudentForWrite(id: string, tenantId: string): Promise<Student> {
  const student = await db.student.findUnique({ where: { id } })
  if (student === null) {
    throw new Error(`STUDENT_NOT_FOUND: student ${id} does not exist`)
  }
  if (student.tenantId !== tenantId) {
    throw new AuthorizationError('FORBIDDEN', 'tenant mismatch')
  }
  await assertAdminWrite(tenantId)
  return student
}

/**
 * Validate an optional parentId and resolve it to a nullable User id.
 *
 * Args:
 *   parentId: Candidate guardian User id, or null/undefined to clear/keep.
 *   tenantId: Tenant that owns the student being written.
 *
 * Returns:
 *   The parentId to store (string or null), or undefined to leave unchanged.
 *
 * Raises:
 *   AuthorizationError: FORBIDDEN when parentId belongs to another tenant.
 */
async function resolveParentId(
  parentId: string | null | undefined,
  tenantId: string,
): Promise<string | null | undefined> {
  if (parentId === undefined) {
    return undefined
  }
  if (parentId === null) {
    return null
  }
  const parent = await db.user.findUnique({ where: { id: parentId } })
  if (parent === null || parent.tenantId !== tenantId) {
    throw new AuthorizationError('FORBIDDEN', 'parent belongs to another tenant')
  }
  return parent.id
}

/**
 * Update a student owned by the current admin's tenant.
 *
 * Args:
 *   input: Student id, new name, and optional parentId (null clears the
 *     guardian link; undefined leaves it unchanged). parentId must belong
 *     to the same tenant when provided.
 *
 * Returns:
 *   The updated student row.
 *
 * Raises:
 *   AuthorizationError: UNAUTHORIZED without a session, FORBIDDEN for a
 *     non-admin role, an owner without tenant context, a student owned by
 *     another tenant, or a parentId that belongs to another tenant.
 *   SubscriptionError: TENANT_READ_ONLY when the tenant is read-only.
 *   Error: VALIDATION_ERROR when id/name/parentId fail the Zod schema.
 *   Error: STUDENT_NOT_FOUND when the id does not exist.
 */
async function _updateStudent(input: {
  id: string
  name: string
  parentId?: string | null
}): Promise<Student> {
  const { tenantId } = await requireTenant()
  const payload = parseOrThrow(updateStudentSchema, input)
  await loadStudentForWrite(payload.id, tenantId)

  const nextParentId = await resolveParentId(payload.parentId, tenantId)
  const data: { name: string; parentId?: string | null } = { name: payload.name }
  if (nextParentId !== undefined) {
    data.parentId = nextParentId
  }

  return db.student.update({ where: { id: payload.id }, data })
}

export const updateStudent = withSession(_updateStudent)

/**
 * Delete a student owned by the current admin's tenant.
 *
 * Enrollment rows reference students with ON DELETE RESTRICT, so any live
 * enrollment blocks the delete with a clear error instead of a raw FK
 * failure. Scalar history (assessment events, promotions, level progress)
 * has no FK and is removed in the same transaction so orphan rows never
 * linger after the student is gone.
 *
 * Args:
 *   input: Student id to delete.
 *
 * Returns:
 *   The deleted student row.
 *
 * Raises:
 *   AuthorizationError: UNAUTHORIZED without a session, FORBIDDEN for a
 *     non-admin role, an owner without tenant context, or a student owned
 *     by another tenant.
 *   SubscriptionError: TENANT_READ_ONLY when the tenant is read-only.
 *   Error: VALIDATION_ERROR when id fails the Zod schema.
 *   Error: STUDENT_NOT_FOUND when the id does not exist.
 *   Error: STUDENT_IN_USE when the student still has enrollments.
 */
async function _deleteStudent(input: { id: string }): Promise<Student> {
  const { tenantId } = await requireTenant()
  const payload = parseOrThrow(deleteStudentSchema, input)
  await loadStudentForWrite(payload.id, tenantId)

  const enrollmentCount = await db.enrollment.count({
    where: { studentId: payload.id },
  })
  if (enrollmentCount > 0) {
    throw new Error(
      `STUDENT_IN_USE: student ${payload.id} is enrolled in ${enrollmentCount} class(es)`,
    )
  }

  return db.$transaction(async (tx) => {
    await tx.assessmentEvent.deleteMany({ where: { studentId: payload.id } })
    await tx.promotionDecision.deleteMany({ where: { studentId: payload.id } })
    await tx.levelProgress.deleteMany({ where: { studentId: payload.id } })
    return tx.student.delete({ where: { id: payload.id } })
  })
}

export const deleteStudent = withSession(_deleteStudent)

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
