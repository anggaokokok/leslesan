import { evaluatePolicy, foldAssessmentWindow, type EvaluationInput } from '@/lib/policy/evaluator'
import type { PolicyDocument, PolicyNode } from '@/lib/policy/schema'

/**
 * Read-time progress status for one student.
 *
 * There is no dual-meaning `ELIGIBLE` label: evidence passing + no PROMOTION
 * yet is always reported as `AWAITING_COACH`.
 * - `ON_TRACK` — POINTS mechanism, evidence not passed yet (keep training).
 * - `EXAM_PENDING` — EXAM mechanism, best exam below the threshold.
 * - `AWAITING_COACH` — all evidence passed (or MANUAL), awaiting the
 *   coach's approval write (Task 12).
 */
export type ProgressStatus = 'ON_TRACK' | 'EXAM_PENDING' | 'AWAITING_COACH'

/** Mechanism-aware progress projection for display (parent view, admin). */
export type Progress = {
  /** POINTS summed in the post-PROMOTION window. */
  points: number
  /** 0–100, or null when the mechanism has no numeric ratio. */
  percent: number | null
  status: ProgressStatus
}

/**
 * Find the first `sum` node's minimum in the rule tree.
 *
 * Args:
 *   node: Subtree to search (depth-first, document order).
 *
 * Returns:
 *   The sum threshold, or null when the rule has no sum node.
 */
function findSumMin(node: PolicyNode): number | null {
  if (node.type === 'sum') {
    return node.min
  }
  if (node.type === 'and' || node.type === 'or') {
    for (const child of node.nodes) {
      const found = findSumMin(child)
      if (found !== null) {
        return found
      }
    }
  }
  return null
}

/**
 * Project a student's event history into a displayable progress row.
 *
 * Uses the same post-PROMOTION window as `evaluatePolicy`: points reset on
 * promotion, exams use the best score in the window. Percent depends on the
 * mechanism: EXAM → best score (null with no exam yet); POINTS → points
 * versus the rule's sum minimum, capped at 100 (null without a sum node);
 * MANUAL → null.
 *
 * Args:
 *   input: Same evaluation input as `evaluatePolicy`.
 *
 * Returns:
 *   `{ points, percent, status }`.
 */
export function buildProgress(input: EvaluationInput): Progress {
  const metrics = foldAssessmentWindow(input.events)
  const { eligible } = evaluatePolicy(input)

  let percent: number | null = null
  if (input.policy.mechanism === 'EXAM') {
    percent = metrics.examCount > 0 ? metrics.bestExam : null
  } else if (input.policy.mechanism === 'POINTS') {
    const min = findSumMin(input.policy.rule)
    if (min !== null && min > 0) {
      percent = Math.min(100, Math.round((metrics.points / min) * 100))
    }
  }

  return {
    points: metrics.points,
    percent,
    status: statusFor(input.policy.mechanism, eligible),
  }
}

/**
 * Map mechanism + eligibility onto the single waiting label.
 *
 * Args:
 *   mechanism: Tenant mechanism from the policy document.
 *   eligible: Result of `evaluatePolicy` (evidence only, approver excluded).
 *
 * Returns:
 *   The display status.
 */
function statusFor(mechanism: PolicyDocument['mechanism'], eligible: boolean): ProgressStatus {
  if (eligible) {
    return 'AWAITING_COACH'
  }
  switch (mechanism) {
    case 'POINTS':
      return 'ON_TRACK'
    case 'EXAM':
      return 'EXAM_PENDING'
    case 'MANUAL':
      // Manual is coach-driven regardless of evidence — one waiting label.
      return 'AWAITING_COACH'
  }
}

/**
 * Resolve the display predicate band for a numeric value.
 *
 * Bands are computed from `policy.predicates` at read time — never stored.
 * Predicates are sorted by `min` descending so the highest matching band
 * wins; values below every band return an empty string.
 *
 * Args:
 *   value: Numeric value to classify (e.g. checklist average).
 *   policy: Policy document carrying the predicate config.
 *
 * Returns:
 *   The matching label, or '' when no band matches.
 */
export function predicateFor(value: number, policy: PolicyDocument): string {
  const sorted = [...policy.predicates].sort((a, b) => b.min - a.min)
  for (const predicate of sorted) {
    if (value >= predicate.min) {
      return predicate.label
    }
  }
  return ''
}
