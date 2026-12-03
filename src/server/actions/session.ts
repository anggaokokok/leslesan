'use server'

import { withSession } from '@/lib/auth/boundary'
import type { ClassSession, Student } from '@prisma/client'
import { assertTenantAccess, AuthorizationError, getSession, requireRole } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { assertTenantWritable } from '@/lib/subscription/guard'
import { requireTenant } from '@/lib/tenant/context'
import { createSessionSchema, parseOrThrow } from '@/server/actions/schemas'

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
 * Assert `coachId` is a real COACH user scoped to `tenantId`.
 *
 * The session's coach must be an existing User with role COACH whose
 * tenantId matches the kelas (and therefore the caller's tenant).
 *
 * Args:
 *   coachId: Candidate coach User id from the action input.
 *   tenantId: Tenant that owns the parent kelas.
 *
 * Raises:
 *   AuthorizationError: FORBIDDEN when the user is missing, is not a
 *     COACH, or belongs to another tenant.
 */
async function assertCoachInTenant(coachId: string, tenantId: string): Promise<void> {
  const coach = await db.user.findUnique({ where: { id: coachId } })
  if (coach === null || coach.role !== 'COACH' || coach.tenantId !== tenantId) {
    throw new AuthorizationError('FORBIDDEN', 'coachId must be a COACH in this tenant')
  }
}

/**
 * Record a training session held for one of the current tenant's classes.
 *
 * Args:
 *   kelasId: Id of the parent class the session belongs to.
 *   coachId: Id of the coach User running the session (must be role COACH
 *     in the kelas's tenant).
 *   heldAt: Timestamp when the session was held.
 *
 * Returns:
 *   The newly created class session.
 *
 * Raises:
 *   AuthorizationError: UNAUTHORIZED without a session, FORBIDDEN for a
 *     disallowed role, an owner without tenant context, a kelas owned by
 *     another tenant, or a coachId that is not a COACH of the same tenant.
 *   SubscriptionError: TENANT_READ_ONLY when the tenant is read-only.
 *   Error: VALIDATION_ERROR when kelasId/coachId/heldAt fail the Zod schema.
 */
async function _createSession(
  kelasId: string,
  coachId: string,
  heldAt: Date,
): Promise<ClassSession> {
  await requireTenant()
  const payload = parseOrThrow(createSessionSchema, { kelasId, coachId, heldAt })
  const kelas = await db.kelas.findUniqueOrThrow({ where: { id: payload.kelasId } })
  await assertSessionWrite(kelas.tenantId)
  await assertCoachInTenant(payload.coachId, kelas.tenantId)
  return db.classSession.create({
    data: { kelasId: payload.kelasId, coachId: payload.coachId, heldAt: payload.heldAt },
  })
}

export const createSession = withSession(_createSession)

/** One row of the /coach/sessions index. */
export type SessionSummary = {
  id: string
  heldAt: Date
  kelasId: string
  kelasName: string
  programName: string
  coachId: string
}

/**
 * List class sessions of the caller's tenant for the training-session index.
 *
 * Scoping is through the kelas relation (kelas.tenantId), never a scalar on
 * ClassSession. A COACH only sees sessions they actually ran (coachId); an
 * ADMIN sees every session of the tenant.
 *
 * Returns:
 *   Session summaries with kelas/program names, newest heldAt first.
 *
 * Raises:
 *   AuthorizationError: UNAUTHORIZED without a session, FORBIDDEN for OWNER
 *     (no tenant context).
 */
async function _listSessions(): Promise<SessionSummary[]> {
  const { tenantId, userId } = await requireTenant()
  const user = await getSession()
  const coachFilter = user?.role === 'COACH' ? { coachId: userId } : {}
  const sessions = await db.classSession.findMany({
    where: { kelas: { tenantId }, ...coachFilter },
    include: { kelas: { include: { program: true } } },
    orderBy: { heldAt: 'desc' },
  })
  return sessions.map((session) => ({
    id: session.id,
    heldAt: session.heldAt,
    kelasId: session.kelasId,
    kelasName: session.kelas.name,
    programName: session.kelas.program.name,
    coachId: session.coachId,
  }))
}

export const listSessions = withSession(_listSessions)

/** Options for the create-session form: tenant classes and tenant coaches. */
export type SessionSetup = {
  kelas: { id: string; name: string }[]
  coaches: { id: string; email: string }[]
}

/**
 * Load create-session dropdown options for the caller's tenant.
 *
 * Only tenant classes and COACH users are selected — OWNER (tenantId null),
 * ADMIN, and PARENT never appear. Write authorization stays in createSession.
 *
 * Returns:
 *   Classes and coaches available for session setup, ordered by name/email.
 *
 * Raises:
 *   AuthorizationError: UNAUTHORIZED without a session, FORBIDDEN for OWNER
 *     (no tenant context).
 */
async function _listSessionSetup(): Promise<SessionSetup> {
  const { tenantId } = await requireTenant()
  const [kelas, coaches] = await Promise.all([
    db.kelas.findMany({
      where: { tenantId },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    }),
    db.user.findMany({
      where: { tenantId, role: 'COACH' },
      select: { id: true, email: true },
      orderBy: { email: 'asc' },
    }),
  ])
  return { kelas, coaches }
}

export const listSessionSetup = withSession(_listSessionSetup)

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

/** Session row with its kelas + program for the coach scoring screen. */
export type SessionDetail = {
  session: ClassSession
  kelas: { id: string; name: string; tenantId: string; programId: string }
  program: { id: string; name: string; kind: string }
}

/**
 * Load one class session with its kelas and program, scoped to the caller's tenant.
 *
 * Args:
 *   sessionId: Id of the session to load.
 *
 * Returns:
 *   Session, kelas, and program metadata for the coach page.
 *
 * Raises:
 *   AuthorizationError: UNAUTHORIZED without a session, FORBIDDEN when the
 *     session's kelas belongs to another tenant, or when the session is missing.
 */
async function _getSessionDetail(sessionId: string): Promise<SessionDetail> {
  const { tenantId } = await requireTenant()
  const session = await db.classSession.findUnique({
    where: { id: sessionId },
    include: { kelas: { include: { program: true } } },
  })
  if (session === null) {
    throw new AuthorizationError('FORBIDDEN', 'session not found')
  }
  if (session.kelas.tenantId !== tenantId) {
    throw new AuthorizationError('FORBIDDEN', 'tenant mismatch')
  }
  return {
    session: {
      id: session.id,
      kelasId: session.kelasId,
      coachId: session.coachId,
      heldAt: session.heldAt,
    },
    kelas: {
      id: session.kelas.id,
      name: session.kelas.name,
      tenantId: session.kelas.tenantId,
      programId: session.kelas.programId,
    },
    program: {
      id: session.kelas.program.id,
      name: session.kelas.program.name,
      kind: session.kelas.program.kind,
    },
  }
}

export const getSessionDetail = withSession(_getSessionDetail)
