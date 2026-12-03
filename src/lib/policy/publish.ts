import type { Policy, Prisma } from '@prisma/client'
import { db } from '@/lib/db'
import { assertTenantWritable } from '@/lib/subscription/guard'
import {
  evaluatePolicy,
  type EvaluationResult,
  type PolicyEvidence,
} from '@/lib/policy/evaluator'
import { policySchema, type PolicyDocument } from '@/lib/policy/schema'
import { resolveCurrentLevelId } from '@/lib/parent/view'

/**
 * Baseline document used when a tenant has never published a policy.
 *
 * Implicit v1: MANUAL mechanism with only the coach approver — every
 * student is vacuously eligible and simply awaiting coach approval.
 */
const IMPLICIT_V1_POLICY: PolicyDocument = {
  mechanism: 'MANUAL',
  rule: { type: 'approver', role: 'COACH' },
  predicates: [],
}

/** One side of a dry-run comparison for a single student. */
export type DryRunSide = {
  eligible: boolean
  evidence: PolicyEvidence[]
}

/** Dry-run row: before = active policy, after = candidate document. */
export type DryRunRow = {
  studentId: string
  before: DryRunSide
  after: DryRunSide
}

/**
 * Validate an untrusted value against the closed policy schema.
 *
 * Args:
 *   doc: Raw JSON value (e.g. parsed form input).
 *
 * Returns:
 *   The typed PolicyDocument.
 *
 * Raises:
 *   ZodError: When the document violates the schema (unknown node types,
 *     missing approver on a path, bad mechanism, …).
 */
export function validatePolicy(doc: unknown): PolicyDocument {
  return policySchema.parse(doc)
}

/**
 * Publish a new append-only policy version for a tenant.
 *
 * Version is max(existing versions) + 1; the [tenantId, version] unique
 * constraint rejects concurrent double-publishes. Existing rows are never
 * mutated.
 *
 * Args:
 *   tenantId: Tenant that owns the policy.
 *   doc: Validated policy document.
 *   effectiveFrom: When the version becomes active (may be scheduled).
 *
 * Returns:
 *   The created Policy row.
 *
 * Raises:
 *   SubscriptionError: TENANT_READ_ONLY when the tenant is missing,
 *     EXPIRED, or SUSPENDED.
 */
export async function publishPolicy(
  tenantId: string,
  doc: PolicyDocument,
  effectiveFrom: Date,
): Promise<Policy> {
  const validated = validatePolicy(doc)
  await assertTenantWritable(tenantId)

  const aggregate = await db.policy.aggregate({
    where: { tenantId },
    _max: { version: true },
  })
  const version = (aggregate._max.version ?? 0) + 1

  return db.policy.create({
    data: {
      tenantId,
      version,
      document: validated as unknown as Prisma.InputJsonValue,
      effectiveFrom,
      publishedAt: new Date(),
    },
  })
}

/**
 * Read the tenant's currently effective policy version.
 *
 * Active = the highest version whose effectiveFrom is <= now. When no row
 * is effective yet (including no rows at all), falls back to 1 — the
 * implicit pre-publish baseline.
 *
 * Args:
 *   tenantId: Tenant to inspect.
 *
 * Returns:
 *   The active version number (>= 1).
 */
export async function getActivePolicyVersion(tenantId: string): Promise<number> {
  const active = await db.policy.findFirst({
    where: { tenantId, effectiveFrom: { lte: new Date() } },
    orderBy: { version: 'desc' },
    select: { version: true },
  })
  return active?.version ?? 1
}

/**
 * Read one published policy version for a tenant.
 *
 * Args:
 *   tenantId: Tenant that owns the policy.
 *   version: Version number to fetch.
 *
 * Returns:
 *   The Policy row, or null when the tenant has no such version.
 */
export async function getPolicyByVersion(
  tenantId: string,
  version: number,
): Promise<Policy | null> {
  return db.policy.findUnique({
    where: { tenantId_version: { tenantId, version } },
  })
}

/**
 * Resolve the document of the tenant's currently effective policy.
 *
 * Args:
 *   tenantId: Tenant to inspect.
 *
 * Returns:
 *   The active document, or the implicit v1 baseline when none is effective.
 */
export async function getActivePolicyDocument(tenantId: string): Promise<PolicyDocument> {
  const active = await db.policy.findFirst({
    where: { tenantId, effectiveFrom: { lte: new Date() } },
    orderBy: { version: 'desc' },
  })
  if (active === null) {
    return IMPLICIT_V1_POLICY
  }
  return validatePolicy(active.document)
}

/**
 * Simulate a candidate policy against a tenant's real event history.
 *
 * Read-only: zero writes (db.policy stays untouched). Loads the tenant's
 * students then their AssessmentEvents (the event table has no tenantId or
 * student relation in v1, so this is two reads, not one), groups events by
 * student, and evaluates each student twice — before = the currently
 * effective document (implicit v1 when none), after = the candidate.
 *
 * Args:
 *   tenantId: Tenant whose history is evaluated.
 *   doc: Candidate policy document (already validated by the caller).
 *
 * Returns:
 *   One row per tenant student with eligible + full evidence on both
 *   sides, so callers can diff nodes instead of bare booleans.
 */
export async function dryRunPolicy(
  tenantId: string,
  doc: PolicyDocument,
): Promise<DryRunRow[]> {
  const students = await db.student.findMany({
    where: { tenantId },
    orderBy: { id: 'asc' },
  })
  if (students.length === 0) {
    return []
  }

  const studentIds = students.map((student) => student.id)
  const events = await db.assessmentEvent.findMany({
    where: { studentId: { in: studentIds } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })

  const eventsByStudent = new Map<string, typeof events>()
  for (const event of events) {
    const bucket = eventsByStudent.get(event.studentId)
    if (bucket === undefined) {
      eventsByStudent.set(event.studentId, [event])
    } else {
      bucket.push(event)
    }
  }

  const beforeDoc = await getActivePolicyDocument(tenantId)
  const beforeVersion = await getActivePolicyVersion(tenantId)
  const afterVersion = beforeVersion + 1

  return Promise.all(
    students.map(async (student) => {
      const currentLevelId = await resolveCurrentLevelId(student)
      const studentEvents = eventsByStudent.get(student.id) ?? []
      const before = evaluatePolicy({
        events: studentEvents,
        policy: beforeDoc,
        policyVersion: beforeVersion,
        currentLevelId,
      })
      const after = evaluatePolicy({
        events: studentEvents,
        policy: doc,
        policyVersion: afterVersion,
        currentLevelId,
      })
      return {
        studentId: student.id,
        before: toSide(before),
        after: toSide(after),
      }
    }),
  )
}

/**
 * Narrow an EvaluationResult to the serializable dry-run side shape.
 *
 * Args:
 *   result: evaluatePolicy output.
 *
 * Returns:
 *   `{ eligible, evidence }`.
 */
function toSide(result: EvaluationResult): DryRunSide {
  return { eligible: result.eligible, evidence: result.evidence }
}
