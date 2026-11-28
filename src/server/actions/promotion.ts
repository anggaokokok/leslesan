'use server'

import type {
  AssessmentEvent,
  Level,
  Prisma,
  PromotionDecision,
  Student,
} from '@prisma/client'
import { withSession } from '@/lib/auth/boundary'
import { AuthorizationError, getSession, requireRole } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { evaluatePolicy, type EvaluationResult } from '@/lib/policy/evaluator'
import { getActivePolicyDocument, getActivePolicyVersion } from '@/lib/policy/publish'
import { assertTenantWritable } from '@/lib/subscription/guard'
import { requireTenant } from '@/lib/tenant/context'

/** Serializable evaluate result (no DB rows, safe for the client). */
export type EvaluatePromotionResult = {
  eligible: boolean
  evidence: EvaluationResult['evidence']
}

/** Client input for a read-only promotion eligibility check. */
export type EvaluatePromotionInput = {
  studentId: string
  toLevelId: string
}

/** Client input for approving a promotion. approverId/policyVersion are server-side. */
export type ApprovePromotionInput = {
  studentId: string
  fromLevelId: string
  toLevelId: string
  /** Client-generated key for double-submit idempotency (required). */
  clientKey: string
}

/**
 * Load a student scoped to the caller's tenant.
 *
 * Args:
 *   studentId: Student to load.
 *   tenantId: Caller's tenant (must own the student).
 *
 * Returns:
 *   The Student row.
 *
 * Raises:
 *   AuthorizationError: FORBIDDEN when missing or tenant mismatch.
 */
async function loadStudentScoped(studentId: string, tenantId: string): Promise<Student> {
  const student = await db.student.findUnique({ where: { id: studentId } })
  if (student === null || student.tenantId !== tenantId) {
    throw new AuthorizationError('FORBIDDEN', 'student tenant mismatch')
  }
  return student
}

/**
 * Resolve the student's current level for evaluation.
 *
 * Prefers LevelProgress; falls back to the first level (by order) of a
 * program the student is enrolled in. Empty string when neither exists.
 *
 * Args:
 *   studentId: Student whose current level is resolved.
 *
 * Returns:
 *   currentLevelId ('' when unknown).
 */
async function resolveCurrentLevelId(studentId: string): Promise<string> {
  const progress = await db.levelProgress.findUnique({ where: { studentId } })
  if (progress !== null) {
    return progress.currentLevelId
  }

  const enrollment = await db.enrollment.findFirst({
    where: { studentId },
    include: { kelas: { include: { program: { include: { levels: { orderBy: { order: 'asc' } } } } } } },
  })
  const firstLevel = enrollment?.kelas.program.levels[0]
  return firstLevel?.id ?? ''
}

/**
 * Load the student's AssessmentEvents in chronological order.
 *
 * Args:
 *   studentId: Student whose history is loaded.
 *
 * Returns:
 *   Events ordered by createdAt then id.
 */
async function loadStudentEvents(studentId: string): Promise<AssessmentEvent[]> {
  return db.assessmentEvent.findMany({
    where: { studentId },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
}

/**
 * Evaluate promotion eligibility for one student — read-only, no writes.
 *
 * Uses the active policy document and the student's full event history.
 * The approver node reports PENDING and never blocks `eligible`. This is
 * the former requestPromotion: it never writes AssessmentEvent,
 * PromotionDecision, or LevelProgress.
 *
 * Args:
 *   input: studentId and the target toLevelId (for client display; the
 *     pure evaluator does not read level ids for the boolean).
 *
 * Returns:
 *   `{ eligible, evidence }`.
 *
 * Raises:
 *   AuthorizationError: UNAUTHORIZED without a session, FORBIDDEN when the
 *     student belongs to another tenant or the user has no tenant.
 */
async function _evaluatePromotion(input: EvaluatePromotionInput): Promise<EvaluatePromotionResult> {
  const { tenantId } = await requireTenant()
  const student = await loadStudentScoped(input.studentId, tenantId)

  const currentLevelId = await resolveCurrentLevelId(student.id)
  const [policy, policyVersion, events] = await Promise.all([
    getActivePolicyDocument(tenantId),
    getActivePolicyVersion(tenantId),
    loadStudentEvents(student.id),
  ])

  const result = evaluatePolicy({
    events,
    policy,
    policyVersion,
    currentLevelId,
  })
  return { eligible: result.eligible, evidence: result.evidence }
}

export const evaluatePromotion = withSession(_evaluatePromotion)

/**
 * Validate that toLevel is the next rung above fromLevel in one program.
 *
 * Args:
 *   fromLevel: Current level row.
 *   toLevel: Target level row.
 *
 * Raises:
 *   Error: LEVEL_PROGRAM_MISMATCH when programs differ,
 *     LEVEL_NOT_NEXT when toLevel.order is not fromLevel.order + 1.
 */
function assertLadder(fromLevel: Level, toLevel: Level): void {
  if (fromLevel.programId !== toLevel.programId) {
    throw new Error('LEVEL_PROGRAM_MISMATCH: levels belong to different programs')
  }
  if (toLevel.order !== fromLevel.order + 1) {
    throw new Error(
      `LEVEL_NOT_NEXT: expected order ${fromLevel.order + 1}, got ${toLevel.order}`,
    )
  }
}

/**
 * Assert the student is enrolled in a kelas of the levels' program.
 *
 * Args:
 *   studentId: Student being promoted.
 *   programId: Program that owns fromLevel/toLevel.
 *
 * Raises:
 *   Error: NOT_ENROLLED when no enrollment matches the program.
 */
async function assertStudentEnrolled(studentId: string, programId: string): Promise<void> {
  const enrollment = await db.enrollment.findFirst({
    where: {
      studentId,
      kelas: { programId },
    },
  })
  if (enrollment === null) {
    throw new Error('NOT_ENROLLED: student is not enrolled in this program')
  }
}

/**
 * Re-run evaluatePolicy at approve time inside the write transaction.
 *
 * Args:
 *   studentId: Student being promoted.
 *   tenantId: Tenant that owns the active policy.
 *   currentLevelId: LevelProgress (or fallback) current level.
 *
 * Returns:
 *   `{ eligible, evidence }` snapshot for PromotionDecision.basis.
 */
async function evaluateAtApproveTime(
  studentId: string,
  tenantId: string,
  currentLevelId: string,
): Promise<EvaluatePromotionResult> {
  const [policy, policyVersion, events] = await Promise.all([
    getActivePolicyDocument(tenantId),
    getActivePolicyVersion(tenantId),
    loadStudentEvents(studentId),
  ])
  const result = evaluatePolicy({ events, policy, policyVersion, currentLevelId })
  return { eligible: result.eligible, evidence: result.evidence }
}

/**
 * Approve a level promotion for one student (COACH only).
 *
 * Server resolves approverId and policyVersion from the session and the
 * active policy — never from client input. Inside one transaction:
 * re-evaluate policy (approve-time basis) → write PROMOTION AssessmentEvent
 * (sessionId null) → PromotionDecision → upsert LevelProgress. A repeated
 * clientKey returns the existing decision (idempotent, same as recordScore).
 *
 * Args:
 *   input: studentId, fromLevelId, toLevelId, and a required clientKey.
 *
 * Returns:
 *   The PromotionDecision (existing row for a repeated clientKey).
 *
 * Raises:
 *   AuthorizationError: UNAUTHORIZED without a session, FORBIDDEN for a
 *     non-COACH role, tenant mismatch, or owner without tenant context.
 *   SubscriptionError: TENANT_READ_ONLY for EXPIRED/SUSPENDED tenants.
 *   Error: PROMOTION_NOT_ELIGIBLE when the approve-time policy evaluation
 *     fails (transaction rolls back — no event, decision, or progress);
 *     LEVEL_PROGRAM_MISMATCH / LEVEL_NOT_NEXT / NOT_ENROLLED /
 *     INVALID_FROM_LEVEL for ladder violations; missing clientKey.
 */
async function _approvePromotion(input: ApprovePromotionInput): Promise<PromotionDecision> {
  // Role gate first: only COACH may approve (APPROVER_REQUIRED semantics → FORBIDDEN).
  await requireRole('COACH')
  const { userId, tenantId } = await requireTenant()
  const user = await getSession()
  if (user === null || user.id !== userId) {
    throw new AuthorizationError('UNAUTHORIZED', 'no active session')
  }

  if (typeof input.clientKey !== 'string' || input.clientKey.length === 0) {
    throw new Error('CLIENT_KEY_REQUIRED: clientKey is required for idempotency')
  }

  const student = await loadStudentScoped(input.studentId, tenantId)
  await assertTenantWritable(tenantId)

  // Idempotent short-circuit outside the transaction (same pattern as recordScore).
  const existing = await db.promotionDecision.findUnique({
    where: { clientKey: input.clientKey },
  })
  if (existing !== null) {
    return existing
  }

  const [fromLevel, toLevel] = await Promise.all([
    db.level.findUnique({ where: { id: input.fromLevelId } }),
    db.level.findUnique({ where: { id: input.toLevelId } }),
  ])
  if (fromLevel === null || toLevel === null) {
    throw new Error('LEVEL_NOT_FOUND: fromLevel or toLevel does not exist')
  }
  assertLadder(fromLevel, toLevel)
  await assertStudentEnrolled(student.id, fromLevel.programId)

  const currentLevelId = await resolveCurrentLevelId(student.id)
  if (currentLevelId.length > 0 && currentLevelId !== input.fromLevelId) {
    throw new Error(
      `INVALID_FROM_LEVEL: expected current level ${currentLevelId}, got ${input.fromLevelId}`,
    )
  }

  return db.$transaction(async (tx) => {
    // Re-check inside the transaction to close the race on clientKey.
    const raced = await tx.promotionDecision.findUnique({
      where: { clientKey: input.clientKey },
    })
    if (raced !== null) {
      return raced
    }

    const basis = await evaluateAtApproveTime(student.id, tenantId, currentLevelId)
    // Hard gate: never persist a promotion the approve-time policy rejects.
    if (!basis.eligible) {
      throw new Error('PROMOTION_NOT_ELIGIBLE: approve-time policy evaluation failed')
    }
    const policyVersion = await getActivePolicyVersion(tenantId)

    await tx.assessmentEvent.create({
      data: {
        kind: 'PROMOTION',
        sessionId: null,
        studentId: student.id,
        actorId: user.id,
        payload: { fromLevelId: input.fromLevelId, toLevelId: input.toLevelId },
        policyVersion,
        clientKey: input.clientKey,
      },
    })

    const decision = await tx.promotionDecision.create({
      data: {
        studentId: student.id,
        fromLevelId: input.fromLevelId,
        toLevelId: input.toLevelId,
        basis: basis as unknown as Prisma.InputJsonValue,
        approverId: user.id,
        policyVersion,
        clientKey: input.clientKey,
      },
    })

    await tx.levelProgress.upsert({
      where: { studentId: student.id },
      create: { studentId: student.id, currentLevelId: input.toLevelId },
      update: { currentLevelId: input.toLevelId },
    })

    return decision
  })
}

export const approvePromotion = withSession(_approvePromotion)
