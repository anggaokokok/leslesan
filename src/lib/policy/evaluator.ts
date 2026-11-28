import type { AssessmentEvent } from '@prisma/client'
import type { PolicyDocument, PolicyNode } from '@/lib/policy/schema'

/**
 * Input for one pure policy evaluation.
 *
 * Windows (temporal, decided by the LAST PROMOTION event in `events`):
 * - `points` sums POINTS payloads only after that PROMOTION;
 * - `checklist_average` folds SCORE→CORRECTION per item only after it
 *   (chronological overwrite — koreksi menang);
 * - `exam_score` is the best EXAM also only after it, for consistency.
 *
 * Events do not carry a levelId, so the window is temporal, not per-level.
 * `policyVersion` is the version of `policy` being applied (events carry
 * their own stamped version for audit). `currentLevelId` is reserved for
 * LevelProgress (Task 12) — the Student model has no level field yet and
 * this evaluator does not read it.
 *
 * The module is deliberately db-free: `events` is a plain array.
 */
export type EvaluationInput = {
  events: AssessmentEvent[]
  policy: PolicyDocument
  policyVersion: number
  currentLevelId: string
}

/**
 * One node's evaluation result.
 *
 * `actual` is `'PENDING'` for approver nodes (never true, never a final
 * false — approval is a separate write in Task 12).
 */
export type PolicyEvidence = {
  type: string
  passed: boolean
  actual: number | boolean | 'PENDING'
  source?: string
  min?: number
}

/** Result of evaluating a policy document against one student's history. */
export type EvaluationResult = {
  eligible: boolean
  evidence: PolicyEvidence[]
}

/** Scored metrics computed from the post-PROMOTION event window. */
type WindowMetrics = {
  points: number
  checklistAverage: number
  bestExam: number
  /** Number of EXAM events in the window (0 distinguishes "no exam yet"). */
  examCount: number
}

type ScorePayload = { items?: { checklistItemId: string; value: number }[] }
type PointsPayload = { points?: number }
type ExamPayload = { score?: number }

/**
 * Sort events chronologically, tie-breaking on id for stable ordering.
 *
 * Args:
 *   events: Events in any order.
 *
 * Returns:
 *   A new array sorted by createdAt then id.
 */
function sortChronologically(events: AssessmentEvent[]): AssessmentEvent[] {
  return [...events].sort((a, b) => {
    const delta = a.createdAt.getTime() - b.createdAt.getTime()
    return delta !== 0 ? delta : a.id.localeCompare(b.id)
  })
}

/**
 * Fold a student's events into the post-PROMOTION window metrics.
 *
 * The window starts right after the last PROMOTION event (inclusive of
 * later events only). Within the window: POINTS add up, SCORE/CORRECTION
 * overwrite checklist items chronologically (correction wins over the
 * score it supersedes), and EXAM keeps the best score.
 *
 * Args:
 *   events: The student's AssessmentEvents, any order.
 *
 * Returns:
 *   Metrics for points, checklist average (0 when empty), best exam (0
 *   when empty), and the exam count in the window.
 */
export function foldAssessmentWindow(events: AssessmentEvent[]): WindowMetrics {
  const sorted = sortChronologically(events)
  let start = 0
  for (let i = 0; i < sorted.length; i += 1) {
    if (sorted[i]?.kind === 'PROMOTION') {
      start = i + 1
    }
  }

  let points = 0
  let bestExam = 0
  let examCount = 0
  const checklist = new Map<string, number>()

  for (const event of sorted.slice(start)) {
    if (event.kind === 'POINTS') {
      const payload = event.payload as PointsPayload
      points += payload.points ?? 0
    } else if (event.kind === 'EXAM') {
      const payload = event.payload as ExamPayload
      bestExam = Math.max(bestExam, payload.score ?? 0)
      examCount += 1
    } else if (event.kind === 'SCORE' || event.kind === 'CORRECTION') {
      const payload = event.payload as ScorePayload
      for (const item of payload.items ?? []) {
        checklist.set(item.checklistItemId, item.value)
      }
    }
  }

  let sum = 0
  for (const value of checklist.values()) {
    sum += value
  }
  const checklistAverage = checklist.size > 0 ? sum / checklist.size : 0

  return { points, checklistAverage, bestExam, examCount }
}

/**
 * Remove approver nodes from the rule tree.
 *
 * Approvers never decide the boolean eligible, so they are stripped before
 * the remaining threshold/sum/and/or tree is evaluated. An `and`/`or` whose
 * children are all approvers collapses to null (no evidence left).
 *
 * Args:
 *   node: Subtree to strip.
 *
 * Returns:
 *   The stripped subtree, or null when nothing but approvers remains.
 */
function stripApprovers(node: PolicyNode): PolicyNode | null {
  if (node.type === 'approver') {
    return null
  }
  if (node.type === 'and' || node.type === 'or') {
    const children = node.nodes
      .map(stripApprovers)
      .filter((child): child is PolicyNode => child !== null)
    if (children.length === 0) {
      return null
    }
    return { type: node.type, nodes: children }
  }
  return node
}

/**
 * Evaluate the boolean of an approver-free subtree.
 *
 * Args:
 *   node: Subtree containing only threshold/sum/and/or nodes.
 *   metrics: Post-PROMOTION window metrics.
 *
 * Returns:
 *   True when the subtree's evidence passes.
 */
function evalBoolean(node: PolicyNode, metrics: WindowMetrics): boolean {
  switch (node.type) {
    case 'threshold': {
      const actual =
        node.source === 'checklist_average' ? metrics.checklistAverage : metrics.bestExam
      return actual >= node.min
    }
    case 'sum':
      return metrics.points >= node.min
    case 'approver':
      // Never reached: callers strip approvers first. Treated as neutral.
      return true
    case 'and':
      return node.nodes.every((child) => evalBoolean(child, metrics))
    case 'or':
      return node.nodes.some((child) => evalBoolean(child, metrics))
  }
}

/**
 * Collect leaf evidence for every node in the tree, in document order.
 *
 * Args:
 *   node: Subtree to walk.
 *   metrics: Post-PROMOTION window metrics.
 *
 * Returns:
 *   Evidence entries for threshold/sum (with actual/min) and approver
 *   (passed=false, actual='PENDING').
 */
function collectEvidence(node: PolicyNode, metrics: WindowMetrics): PolicyEvidence[] {
  switch (node.type) {
    case 'threshold': {
      const actual =
        node.source === 'checklist_average' ? metrics.checklistAverage : metrics.bestExam
      return [
        {
          type: 'threshold',
          passed: actual >= node.min,
          actual,
          source: node.source,
          min: node.min,
        },
      ]
    }
    case 'sum':
      return [
        {
          type: 'sum',
          passed: metrics.points >= node.min,
          actual: metrics.points,
          source: 'points',
          min: node.min,
        },
      ]
    case 'approver':
      return [{ type: 'approver', passed: false, actual: 'PENDING' }]
    case 'and':
    case 'or':
      return node.nodes.flatMap((child) => collectEvidence(child, metrics))
  }
}

/**
 * Evaluate a policy document against one student's event history.
 *
 * Pure and db-free. Eligible = every non-approver evidence node passes;
 * approver nodes contribute a PENDING evidence entry and never flip the
 * boolean (coach approval is a separate write in Task 12).
 *
 * Args:
 *   input: Events, policy document, applied policy version, level id.
 *
 * Returns:
 *   `{ eligible, evidence }` with one entry per leaf node.
 */
export function evaluatePolicy(input: EvaluationInput): EvaluationResult {
  const metrics = foldAssessmentWindow(input.events)
  const stripped = stripApprovers(input.policy.rule)
  const eligible = stripped === null ? true : evalBoolean(stripped, metrics)
  const evidence = collectEvidence(input.policy.rule, metrics)
  return { eligible, evidence }
}
