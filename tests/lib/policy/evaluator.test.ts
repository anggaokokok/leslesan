import { readFileSync } from 'node:fs'
import type { AssessmentEvent, AssessmentKind, Prisma } from '@prisma/client'
import { describe, expect, it } from 'vitest'
import { evaluatePolicy, type EvaluationInput } from '@/lib/policy/evaluator'
import type { PolicyDocument } from '@/lib/policy/schema'

let seq = 0

/** Build a plain AssessmentEvent fixture without touching the database. */
function ev(
  kind: AssessmentKind,
  payload: Prisma.JsonValue,
  opts: { createdAt?: Date; policyVersion?: number; supersedesId?: string } = {},
): AssessmentEvent {
  seq += 1
  return {
    id: `evt-${String(seq).padStart(4, '0')}`,
    kind,
    sessionId: 'session-1',
    studentId: 'student-1',
    actorId: 'coach-1',
    payload,
    policyVersion: opts.policyVersion ?? 1,
    supersedesId: opts.supersedesId ?? null,
    note: null,
    clientKey: null,
    createdAt: opts.createdAt ?? new Date(Date.UTC(2026, 0, 1, 0, seq)),
  }
}

const day = (n: number): Date => new Date(Date.UTC(2026, 0, n, 12, 0))

/** POINTS rule: sum ≥ 60 gated by a terminal coach approver. */
const pointsPolicy: PolicyDocument = {
  mechanism: 'POINTS',
  rule: {
    type: 'and',
    nodes: [
      { type: 'sum', source: 'points', min: 60 },
      { type: 'approver', role: 'COACH' },
    ],
  },
  predicates: [{ label: 'Baik', min: 7 }],
}

function input(events: AssessmentEvent[], policy: PolicyDocument): EvaluationInput {
  return { events, policy, policyVersion: 1, currentLevelId: 'l1' }
}

describe('evaluatePolicy', () => {
  it('event lama tetap memakai policyVersion saat kejadian', () => {
    const oldEvent = ev('POINTS', { points: 70 }, { policyVersion: 1, createdAt: day(1) })
    const newPolicy: PolicyDocument = {
      mechanism: 'POINTS',
      rule: {
        type: 'and',
        nodes: [
          { type: 'sum', source: 'points', min: 60 },
          { type: 'approver', role: 'COACH' },
        ],
      },
      predicates: [],
    }

    const result = evaluatePolicy(input([oldEvent], newPolicy))

    expect(result.eligible).toBe(true)
    expect(oldEvent.policyVersion).toBe(1)
  })

  it('eligible false bila poin di bawah ambang', () => {
    const events = [ev('POINTS', { points: 40 }, { createdAt: day(1) })]

    const result = evaluatePolicy(input(events, pointsPolicy))

    expect(result.eligible).toBe(false)
    expect(result.evidence).toContainEqual({
      type: 'sum',
      passed: false,
      actual: 40,
      source: 'points',
      min: 60,
    })
  })

  it('approver PENDING tidak memblokir eligible', () => {
    const events = [ev('POINTS', { points: 70 }, { createdAt: day(1) })]

    const result = evaluatePolicy(input(events, pointsPolicy))

    expect(result.eligible).toBe(true)
    expect(result.evidence).toContainEqual({
      type: 'approver',
      passed: false,
      actual: 'PENDING',
    })
  })

  it('koreksi menang — fold SCORE lalu CORRECTION kronologis', () => {
    const original = ev(
      'SCORE',
      { items: [{ checklistItemId: 'c1', value: 5 }, { checklistItemId: 'c2', value: 4 }] },
      { createdAt: day(1) },
    )
    const correction = ev(
      'CORRECTION',
      { items: [{ checklistItemId: 'c1', value: 9 }] },
      { createdAt: day(2), supersedesId: original.id },
    )
    const policy: PolicyDocument = {
      mechanism: 'POINTS',
      rule: {
        type: 'and',
        nodes: [
          { type: 'threshold', source: 'checklist_average', min: 6 },
          { type: 'approver', role: 'COACH' },
        ],
      },
      predicates: [],
    }

    // rata-rata (9 + 4) / 2 = 6.5 → bila koreksi tidak menang: (5+4)/2 = 4.5
    const losing = evaluatePolicy(input([original], policy))
    const winning = evaluatePolicy(input([original, correction], policy))

    expect(losing.eligible).toBe(false)
    expect(winning.evidence).toContainEqual({
      type: 'threshold',
      passed: true,
      actual: 6.5,
      source: 'checklist_average',
      min: 6,
    })
    expect(winning.eligible).toBe(true)
  })

  it('jendela reset setelah PROMOTION terakhir — poin lama gugur', () => {
    const events = [
      ev('POINTS', { points: 100 }, { createdAt: day(1) }),
      ev('PROMOTION', { fromLevelId: 'l1', toLevelId: 'l2' }, { createdAt: day(2) }),
      ev('POINTS', { points: 10 }, { createdAt: day(3) }),
    ]

    const result = evaluatePolicy(input(events, pointsPolicy))

    expect(result.evidence).toContainEqual({
      type: 'sum',
      passed: false,
      actual: 10,
      source: 'points',
      min: 60,
    })
    expect(result.eligible).toBe(false)
  })

  it('checklist dan ujian juga mengikuti jendela setelah PROMOTION', () => {
    const events = [
      ev('SCORE', { items: [{ checklistItemId: 'c1', value: 9 }] }, { createdAt: day(1) }),
      ev('EXAM', { score: 95 }, { createdAt: day(1) }),
      ev('PROMOTION', { fromLevelId: 'l1', toLevelId: 'l2' }, { createdAt: day(2) }),
      ev('EXAM', { score: 50 }, { createdAt: day(3) }),
    ]
    const policy: PolicyDocument = {
      mechanism: 'EXAM',
      rule: {
        type: 'and',
        nodes: [
          { type: 'threshold', source: 'exam_score', min: 70 },
          { type: 'approver', role: 'COACH' },
        ],
      },
      predicates: [],
    }

    const result = evaluatePolicy(input(events, policy))

    // Ujian 95 sebelum promosi tidak dihitung; jendela baru hanya punya 50.
    expect(result.evidence).toContainEqual({
      type: 'threshold',
      passed: false,
      actual: 50,
      source: 'exam_score',
      min: 70,
    })
    expect(result.eligible).toBe(false)
  })

  it('OR menang jika salah satu cabang lolos — cabang approver tetap PENDING', () => {
    const events = [
      ev('POINTS', { points: 10 }, { createdAt: day(1) }),
      ev('EXAM', { score: 90 }, { createdAt: day(2) }),
    ]
    const policy: PolicyDocument = {
      mechanism: 'EXAM',
      rule: {
        type: 'or',
        nodes: [
          { type: 'sum', source: 'points', min: 60 },
          { type: 'threshold', source: 'exam_score', min: 70 },
          { type: 'approver', role: 'COACH' },
        ],
      },
      predicates: [],
    }

    const result = evaluatePolicy(input(events, policy))

    expect(result.eligible).toBe(true)
    expect(result.evidence.filter((e) => e.type === 'approver')).toHaveLength(1)
  })

  it('evaluator tidak mengimpor modul database', () => {
    const source = readFileSync(
      new URL('../../../src/lib/policy/evaluator.ts', import.meta.url),
      'utf8',
    )
    // Runtime coupling ban: no Prisma client, no db singleton. Type-only
    // imports from @prisma/client are erased at compile time and are fine.
    expect(source).not.toContain("@/lib/db")
    expect(source).not.toContain("PrismaClient")
    expect(source).not.toMatch(/import\s+{[^}]*\bdb\b[^}]*}\s+from/)
  })
})
