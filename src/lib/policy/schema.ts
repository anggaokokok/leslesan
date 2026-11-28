import { z } from 'zod'

/**
 * Closed node-type set for tenant policy documents.
 *
 * Evidence nodes (`threshold`, `sum`) are evaluated by the pure evaluator;
 * `approver` is a document-contract gate (never a run-time boolean);
 * `and`/`or` compose the tree.
 */
export type PolicyNode =
  | { type: 'threshold'; source: 'checklist_average' | 'exam_score'; min: number }
  | { type: 'sum'; source: 'points'; min: number }
  | { type: 'approver'; role: 'COACH' }
  | { type: 'and'; nodes: PolicyNode[] }
  | { type: 'or'; nodes: PolicyNode[] }

/** Promotion mechanism chosen once per tenant (three templates). */
export type PolicyMechanism = 'EXAM' | 'POINTS' | 'MANUAL'

/** Display band computed from a value at read time — never stored. */
export type PolicyPredicate = { label: string; min: number }

/** Full tenant policy document stored as JSON on the Policy row. */
export type PolicyDocument = {
  mechanism: PolicyMechanism
  rule: PolicyNode
  predicates: PolicyPredicate[]
}

const thresholdNodeSchema = z.object({
  type: z.literal('threshold'),
  source: z.enum(['checklist_average', 'exam_score']),
  min: z.number(),
})

const sumNodeSchema = z.object({
  type: z.literal('sum'),
  source: z.literal('points'),
  min: z.number(),
})

const approverNodeSchema = z.object({
  type: z.literal('approver'),
  role: z.literal('COACH'),
})

const andNodeSchema = z.object({
  type: z.literal('and'),
  nodes: z.lazy(() => policyNodeSchema.array().min(1)),
})

const orNodeSchema = z.object({
  type: z.literal('or'),
  nodes: z.lazy(() => policyNodeSchema.array().min(1)),
})

const policyNodeSchema: z.ZodType<PolicyNode> = z.discriminatedUnion('type', [
  thresholdNodeSchema,
  sumNodeSchema,
  approverNodeSchema,
  andNodeSchema,
  orNodeSchema,
])

/**
 * Whether every leaf in `node`'s subtree is an approver node.
 *
 * Used to detect an `and` closed by a fully approver-terminal last child.
 *
 * Args:
 *   node: Subtree to inspect.
 *
 * Returns:
 *   True when every leaf is an `approver` node.
 */
function everyLeafIsApprover(node: PolicyNode): boolean {
  switch (node.type) {
    case 'approver':
      return true
    case 'threshold':
    case 'sum':
      return false
    case 'and':
    case 'or':
      return node.nodes.every(everyLeafIsApprover)
  }
}

/**
 * Whether every root→leaf path through `node` is gated by a COACH approver.
 *
 * Contract (document-level, not run-time eligibility):
 * - A path ending at `approver(role: COACH)` is gated by definition.
 * - A path ending at evidence (`threshold`/`sum`) is gated only when an
 *   ancestor `and` closes with an approver-terminal last child — the
 *   conjunction's terminal approver covers every path through it.
 * - `or` provides no closure: each alternative branch must close on its own.
 *
 * This is stricter than "pre-order last node is an approver": a document can
 * end with an approver globally while an earlier branch has none — that
 * shape is rejected here.
 *
 * Args:
 *   node: Subtree whose paths must all be gated.
 *
 * Returns:
 *   True when every path from this subtree's root to a leaf is gated.
 */
function everyPathGated(node: PolicyNode): boolean {
  switch (node.type) {
    case 'approver':
      return node.role === 'COACH'
    case 'threshold':
    case 'sum':
      return false
    case 'and': {
      const last = node.nodes[node.nodes.length - 1]
      if (last !== undefined && everyLeafIsApprover(last)) {
        return true
      }
      return node.nodes.every(everyPathGated)
    }
    case 'or':
      return node.nodes.every(everyPathGated)
  }
}

const predicateSchema = z.object({
  label: z.string().min(1),
  min: z.number(),
})

/**
 * Zod schema for a complete, closed policy document.
 *
 * Structural checks beyond the discriminated union:
 * - node types outside the closed set throw (e.g. `javascript`);
 * - every path from root to leaf passes a `approver(role: COACH)` at the
 *   terminal position of that path (see `everyPathGated`);
 * - all three mechanisms (`EXAM`, `POINTS`, `MANUAL`) are accepted.
 */
export const policySchema: z.ZodType<PolicyDocument> = z
  .object({
    mechanism: z.enum(['EXAM', 'POINTS', 'MANUAL']),
    rule: policyNodeSchema,
    predicates: z.array(predicateSchema),
  })
  .refine((doc) => everyPathGated(doc.rule), {
    message: 'every path from root to leaf must end at an approver COACH',
  })
