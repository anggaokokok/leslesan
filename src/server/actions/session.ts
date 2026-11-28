'use server'

import { withSession } from '@/lib/auth/boundary'
import type { ClassSession, Student } from '@prisma/client'
import { assertTenantAccess, AuthorizationError, requireRole } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { assertTenantWritable } from '@/lib/subscription/guard'
import { requireTenant } from '@/lib/tenant/context'

/**
 * Assert the current session may write a class session for `tenantId`.
 *
 * Both admins (setup) and coaches (the ones running the session) may write.
 *
 * Args:
 *   tenantId: Id of the tenant that owns the parent kelas.
 *
 * Raises:
 *   AuthorizationError: FORBIDDEN for a disallowed role or a tenant mismatch.
 *   SubscriptionError: TENANT_READ_ONLY for an EXPIRED or SUSPENDED tenant.
 */
async function assertSessionWrite(tenantId: string): Promise<void> {
  const user = await requireRole('ADMIN', 'COACH')
  assertTenantAccess(user, tenantId)
  await assertTenantWritable(tenantId)
}

/**
 * Record a training session held for one of the current tenant's classes.
 *
 * Args:
 *   kelasId: Id of the parent class the session belongs to.
 *   coachId: Id of the coach User running the session.
 *   heldAt: Timestamp when the session was held.
 *
 * Returns:
 *   The newly created class session.
 *
 * Raises:
 *   AuthorizationError: UNAUTHORIZED without a session, FORBIDDEN for a
 *     disallowed role, an owner without tenant context, or a kelas owned by
 *     another tenant.
 *   SubscriptionError: TENANT_READ_ONLY when the tenant is read-only.
 */
async function _createSession(
  kelasId: string,
  coachId: string,
  heldAt: Date,
): Promise<ClassSession> {
  await requireTenant()
  const kelas = await db.kelas.findUniqueOrThrow({ where: { id: kelasId } })
  await assertSessionWrite(kelas.tenantId)
  return db.classSession.create({ data: { kelasId, coachId, heldAt } })
}

export const createSession = withSession(_createSession)

/**
 * List the students enrolled in the class a session was held for.
 *
 * The roster is derived from Enrollment, never from a manual list or from all
 * students of the tenant. Tenant scoping is enforced in the application layer
 * because tenantId is a scalar marker with no foreign key in the database.
 *
 * Args:
 *   sessionId: Id of the session whose class roster is requested.
 *
 * Returns:
 *   Enrolled students belonging to the current tenant.
 *
 * Raises:
 *   AuthorizationError: UNAUTHORIZED without a session, FORBIDDEN when the
 *     session's kelas belongs to another tenant.
 */
async function _getSessionRoster(sessionId: string): Promise<Student[]> {
  const { tenantId } = await requireTenant()
  const session = await db.classSession.findUniqueOrThrow({
    where: { id: sessionId },
    include: { kelas: true },
  })
  if (session.kelas.tenantId !== tenantId) {
    throw new AuthorizationError('FORBIDDEN', 'tenant mismatch')
  }
  const enrollments = await db.enrollment.findMany({
    where: { kelasId: session.kelasId },
    include: { student: true },
  })
  return enrollments
    .map((enrollment) => enrollment.student)
    .filter((student) => student.tenantId === tenantId)
}

export const getSessionRoster = withSession(_getSessionRoster)
