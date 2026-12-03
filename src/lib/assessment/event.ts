import type { AssessmentEvent } from '@prisma/client'
import { withSession } from '@/lib/auth/boundary'
import { AuthorizationError, getSession } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { getActivePolicyVersion } from '@/lib/policy/publish'
import { assertTenantWritable } from '@/lib/subscription/guard'

/** One checklist score row inside SCORE/CORRECTION payloads. */
export type ScoreItem = {
  checklistItemId: string
  value: number
}

/** Input for recording a new SCORE event. actorId is taken from the session. */
export type RecordScoreInput = {
  sessionId: string
  studentId: string
  items: ScoreItem[]
  note?: string
  /** Optional client-generated key to make double-submit idempotent. */
  clientKey?: string
}

/** Input for recording a CORRECTION that supersedes a prior event. */
export type RecordCorrectionInput = {
  eventId: string
  items: ScoreItem[]
  note?: string
  /** Optional client-generated key to make double-submit idempotent. */
  clientKey?: string
}

/** Input for an EXAM event. The stored payload is exactly `{ score }`. */
export type RecordExamInput = {
  sessionId: string
  studentId: string
  score: number
  note?: string
  clientKey?: string
}

/** Input for a POINTS event. The stored payload is exactly `{ points }` (a delta). */
export type RecordPointsInput = {
  sessionId: string
  studentId: string
  points: number
  note?: string
  clientKey?: string
}

/**
 * Resolve the tenant that owns a class session, enforcing the caller's access.
 *
 * Args:
 *   sessionId: Session whose tenant must match the current user.
 *
 * Returns:
 *   The tenantId owning the session's kelas.
 *
 * Raises:
 *   AuthorizationError: UNAUTHORIZED without session, FORBIDDEN on tenant mismatch.
 */
async function resolveSessionTenant(sessionId: string): Promise<string> {
  const user = await getSession()
  if (user === null) {
    throw new AuthorizationError('UNAUTHORIZED', 'no active session')
  }
  if (user.tenantId === null) {
    throw new AuthorizationError('FORBIDDEN', 'tenant context required')
  }

  const session = await db.classSession.findUnique({
    where: { id: sessionId },
    include: { kelas: true },
  })
  if (session === null) {
    throw new AuthorizationError('FORBIDDEN', 'session not found')
  }
  if (session.kelas.tenantId !== user.tenantId) {
    throw new AuthorizationError('FORBIDDEN', 'tenant mismatch')
  }

  return session.kelas.tenantId
}

/**
 * Load an existing event and resolve its tenant for a correction write.
 *
 * Args:
 *   eventId: Id of the event being superseded.
 *
 * Returns:
 *   The original AssessmentEvent and the tenantId owning its session.
 *
 * Raises:
 *   AuthorizationError: UNAUTHORIZED/FORBIDDEN as above; also when the
 *     original event does not exist or has no session (PROMOTION etc.).
 */
async function resolveOriginalEvent(
  eventId: string,
): Promise<{ event: AssessmentEvent; sessionId: string; tenantId: string }> {
  const original = await db.assessmentEvent.findUnique({ where: { id: eventId } })
  if (original === null) {
    throw new AuthorizationError('FORBIDDEN', 'event not found')
  }
  // Corrections only apply to session-bound events (PROMOTION has sessionId null).
  const sessionId = original.sessionId
  if (sessionId === null) {
    throw new AuthorizationError('FORBIDDEN', 'event has no session')
  }
  const tenantId = await resolveSessionTenant(sessionId)
  return { event: original, sessionId, tenantId }
}

/**
 * Return the existing row for a clientKey, if any (double-submit guard).
 *
 * Args:
 *   clientKey: Optional client-generated idempotency key.
 *
 * Returns:
 *   The existing event, or null when key is absent or unused.
 */
async function findByIdempotencyKey(clientKey: string | undefined): Promise<AssessmentEvent | null> {
  if (clientKey === undefined || clientKey.length === 0) {
    return null
  }
  return db.assessmentEvent.findUnique({ where: { clientKey } })
}

/**
 * Assert every session-bound writer may write `studentId` in `sessionId`.
 *
 * Shared by SCORE, EXAM, POINTS, and CORRECTION. Beyond the tenant match it
 * checks the real Enrollment row: a student from the same tenant but not
 * enrolled in the session's kelas must not be scoreable through a guessed id
 * (IDOR). actorId is returned from the session, never from client input.
 *
 * Args:
 *   sessionId: Session the write is attached to.
 *   studentId: Student being assessed.
 *
 * Returns:
 *   The owning tenantId and the authenticated user's id.
 *
 * Raises:
 *   AuthorizationError: UNAUTHORIZED/FORBIDDEN for missing session, missing
 *     tenant context, foreign session/student, or a student not enrolled in
 *     the session's class.
 *   SubscriptionError: TENANT_READ_ONLY when the tenant cannot accept writes.
 */
export async function assertSessionStudentWritable(
  sessionId: string,
  studentId: string,
): Promise<{ tenantId: string; userId: string }> {
  const user = await getSession()
  if (user === null) {
    throw new AuthorizationError('UNAUTHORIZED', 'no active session')
  }
  if (user.tenantId === null) {
    throw new AuthorizationError('FORBIDDEN', 'tenant context required')
  }

  const tenantId = await resolveSessionTenant(sessionId)
  const session = await db.classSession.findUnique({ where: { id: sessionId } })
  if (session === null) {
    throw new AuthorizationError('FORBIDDEN', 'session not found')
  }

  const student = await db.student.findUnique({ where: { id: studentId } })
  if (student === null || student.tenantId !== tenantId) {
    throw new AuthorizationError('FORBIDDEN', 'student tenant mismatch')
  }
  const enrollment = await db.enrollment.findFirst({
    where: { kelasId: session.kelasId, studentId },
  })
  if (enrollment === null) {
    throw new AuthorizationError('FORBIDDEN', 'student not enrolled in this session class')
  }

  await assertTenantWritable(tenantId)
  return { tenantId, userId: user.id }
}

/**
 * Record a SCORE event for one student in one session.
 *
 * actorId is always taken from the authenticated SessionUser — never from
 * client input. Writes are rejected for EXPIRED/SUSPENDED tenants.
 *
 * Args:
 *   input: Session/student ids, checklist values, optional note and clientKey.
 *
 * Returns:
 *   The created SCORE AssessmentEvent (or the existing one for a repeated clientKey).
 *
 * Raises:
 *   AuthorizationError: UNAUTHORIZED/FORBIDDEN for missing session or tenant mismatch.
 *   SubscriptionError: TENANT_READ_ONLY when the tenant cannot accept writes.
 */
async function _recordScore(input: RecordScoreInput): Promise<AssessmentEvent> {
  const { tenantId, userId } = await assertSessionStudentWritable(
    input.sessionId,
    input.studentId,
  )

  const existing = await findByIdempotencyKey(input.clientKey)
  if (existing !== null) {
    return existing
  }

  // Stamp the tenant's currently effective policy version (fallback 1
  // before any publish). CORRECTION below deliberately does NOT do this.
  const policyVersion = await getActivePolicyVersion(tenantId)

  return db.assessmentEvent.create({
    data: {
      kind: 'SCORE',
      sessionId: input.sessionId,
      studentId: input.studentId,
      actorId: userId,
      payload: { items: input.items },
      policyVersion,
      note: input.note ?? null,
      clientKey: input.clientKey ?? null,
    },
  })
}

export const recordScore = withSession(_recordScore)

/**
 * Record an EXAM event whose payload is exactly `{ score }`.
 *
 * The evaluator treats EXAM as the best score in the post-promotion window,
 * so the stored number is absolute — not a delta.
 *
 * Args:
 *   input: Session/student ids, numeric score, optional note and clientKey.
 *
 * Returns:
 *   The created EXAM event (or the existing one for a repeated clientKey).
 *
 * Raises:
 *   AuthorizationError / SubscriptionError: from assertSessionStudentWritable.
 */
async function _recordExam(input: RecordExamInput): Promise<AssessmentEvent> {
  const { tenantId, userId } = await assertSessionStudentWritable(
    input.sessionId,
    input.studentId,
  )

  const existing = await findByIdempotencyKey(input.clientKey)
  if (existing !== null) {
    return existing
  }
  const policyVersion = await getActivePolicyVersion(tenantId)

  return db.assessmentEvent.create({
    data: {
      kind: 'EXAM',
      sessionId: input.sessionId,
      studentId: input.studentId,
      actorId: userId,
      payload: { score: input.score },
      policyVersion,
      note: input.note ?? null,
      clientKey: input.clientKey ?? null,
    },
  })
}

export const recordExam = withSession(_recordExam)

/**
 * Record a POINTS event whose payload is exactly `{ points }`.
 *
 * POINTS are deltas: the evaluator sums every event in the window.
 *
 * Args:
 *   input: Session/student ids, point delta, optional note and clientKey.
 *
 * Returns:
 *   The created POINTS event (or the existing one for a repeated clientKey).
 *
 * Raises:
 *   AuthorizationError / SubscriptionError: from assertSessionStudentWritable.
 */
async function _recordPoints(input: RecordPointsInput): Promise<AssessmentEvent> {
  const { tenantId, userId } = await assertSessionStudentWritable(
    input.sessionId,
    input.studentId,
  )

  const existing = await findByIdempotencyKey(input.clientKey)
  if (existing !== null) {
    return existing
  }
  const policyVersion = await getActivePolicyVersion(tenantId)

  return db.assessmentEvent.create({
    data: {
      kind: 'POINTS',
      sessionId: input.sessionId,
      studentId: input.studentId,
      actorId: userId,
      payload: { points: input.points },
      policyVersion,
      note: input.note ?? null,
      clientKey: input.clientKey ?? null,
    },
  })
}

export const recordPoints = withSession(_recordPoints)

/**
 * Record a CORRECTION that supersedes a prior SCORE (or other) event.
 *
 * The original row is never mutated — append-only. Payload holds the full
 * corrected item list (not a delta). policyVersion is copied from the original
 * so history stays reproducible under the policy that was active then.
 *
 * Args:
 *   input: Original event id, corrected items, optional note and clientKey.
 *
 * Returns:
 *   The created CORRECTION AssessmentEvent (or existing row for repeated clientKey).
 *
 * Raises:
 *   AuthorizationError: UNAUTHORIZED/FORBIDDEN as above.
 *   SubscriptionError: TENANT_READ_ONLY when the tenant cannot accept writes.
 */
async function _recordCorrection(input: RecordCorrectionInput): Promise<AssessmentEvent> {
  const { event: original, sessionId } = await resolveOriginalEvent(input.eventId)
  // The original event must belong to the caller's tenant AND to a student
  // enrolled in that very session — a foreign eventId is not correctable.
  const { userId } = await assertSessionStudentWritable(sessionId, original.studentId)

  const existing = await findByIdempotencyKey(input.clientKey)
  if (existing !== null) {
    return existing
  }

  return db.assessmentEvent.create({
    data: {
      kind: 'CORRECTION',
      sessionId,
      studentId: original.studentId,
      actorId: userId,
      payload: { items: input.items },
      policyVersion: original.policyVersion,
      supersedesId: original.id,
      note: input.note ?? null,
      clientKey: input.clientKey ?? null,
    },
  })
}

export const recordCorrection = withSession(_recordCorrection)

/**
 * Build default score values for a student's checklist items.
 *
 * Folds SCORE events first, then CORRECTION events in chronological order so
 * later corrections overwrite earlier values (koreksi menang). Only the
 * requested checklistItemIds are returned.
 *
 * Args:
 *   studentId: Student whose history is folded.
 *   checklistItemIds: Checklist items the form needs defaults for.
 *
 * Returns:
 *   Map of checklistItemId → latest effective numeric value.
 */
async function _getDefaultScores(
  studentId: string,
  checklistItemIds: string[],
): Promise<Record<string, number>> {
  const wanted = new Set(checklistItemIds)
  if (wanted.size === 0) {
    return {}
  }

  const events = await db.assessmentEvent.findMany({
    where: {
      studentId,
      kind: { in: ['SCORE', 'CORRECTION'] },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })

  const defaults: Record<string, number> = {}
  for (const event of events) {
    const payload = event.payload as { items?: ScoreItem[] }
    const items = payload.items ?? []
    for (const item of items) {
      if (wanted.has(item.checklistItemId)) {
        defaults[item.checklistItemId] = item.value
      }
    }
  }
  return defaults
}

export const getDefaultScores = withSession(_getDefaultScores)

/**
 * Latest SCORE event per student in one session, for the correction form.
 *
 * CORRECTION rows are ignored here: the form must supersede the original
 * SCORE, not a previous correction. Scoped through the session's tenant, so a
 * guessed sessionId from another tenant is rejected.
 *
 * Args:
 *   sessionId: Session whose SCORE history is inspected.
 *   studentIds: Roster students to look up.
 *
 * Returns:
 *   Map of studentId → latest SCORE event (ordered by createdAt/id).
 *
 * Raises:
 *   AuthorizationError: UNAUTHORIZED/FORBIDDEN when the session is missing or
 *     belongs to another tenant.
 */
async function _getLatestScorePerStudent(
  sessionId: string,
  studentIds: string[],
): Promise<Map<string, AssessmentEvent>> {
  await resolveSessionTenant(sessionId)
  const latest = new Map<string, AssessmentEvent>()
  if (studentIds.length === 0) {
    return latest
  }
  const events = await db.assessmentEvent.findMany({
    where: { sessionId, studentId: { in: studentIds }, kind: 'SCORE' },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  for (const event of events) {
    latest.set(event.studentId, event)
  }
  return latest
}

export const getLatestScorePerStudent = withSession(_getLatestScorePerStudent)
