import type { AssessmentEvent, AssessmentKind, Prisma } from '@prisma/client'
import { describe, expect, it } from 'vitest'
import { buildProgress, predicateFor } from '@/lib/policy/projection'
import type { EvaluationInput } from '@/lib/policy/evaluator'
import type { PolicyDocument } from '@/lib/policy/schema'

let seq = 0

/** Build a plain AssessmentEvent fixture without touching the database. */
function ev(
  kind: AssessmentKind,
  payload: Prisma.JsonValue,
  opts: { createdAt?: Date } = {},
): AssessmentEvent {
  seq += 1
  return {
    id: `proj-${String(seq).padStart(4, '0')}`,
    kind,
    sessionId: 'session-1',
    studentId: 'student-1',
    actorId: 'coach-1',
    payload,
    policyVersion: 1,
    supersedesId: null,
    note: null,
    clientKey: null,
    createdAt: opts.createdAt ?? new Date(Date.UTC(2026, 0, 1, 0, seq)),
  }
}

const day = (n: number): Date => new Date(Date.UTC(2026, 0, n, 12, 0))

/** POINTS policy: sum ≥ 60 gated by a terminal coach approver. */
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

/** EXAM policy: best exam ≥ 70 gated by a terminal coach approver. */
const examPolicy: PolicyDocument = {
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

/** MANUAL policy: approver only — evidence is vacuously satisfied. */
const manualPolicy: PolicyDocument = {
  mechanism: 'MANUAL',
  rule: { type: 'approver', role: 'COACH' },
  predicates: [],
}

function input(events: AssessmentEvent[], policy: PolicyDocument): EvaluationInput {
  return { events, policy, policyVersion: 1, currentLevelId: 'l1' }
}

describe('buildProgress', () => {
  it('poin reset setelah promosi', () => {
    const eventsAfterPromotion = [
      ev('POINTS', { points: 100 }, { createdAt: day(1) }),
      ev('PROMOTION', { fromLevelId: 'l1', toLevelId: 'l2' }, { createdAt: day(2) }),
      ev('POINTS', { points: 30 }, { createdAt: day(3) }),
    ]

    const progress = buildProgress(input(eventsAfterPromotion, pointsPolicy))

    expect(progress.points).toBeLessThan(60)
    expect(progress.points).toBe(30)
  })

  it('ujian memakai skor terbaik', () => {
    const examEvents70And85 = [
      ev('EXAM', { score: 70 }, { createdAt: day(1) }),
      ev('EXAM', { score: 85 }, { createdAt: day(2) }),
    ]

    const progress = buildProgress(input(examEvents70And85, examPolicy))

    expect(progress.percent).toBe(85)
    expect(progress.status).toBe('AWAITING_COACH')
  })

  it('status POINTS: ON_TRACK saat belum lolos, AWAITING_COACH saat lolos', () => {
    const failing = buildProgress(input([ev('POINTS', { points: 10 }, { createdAt: day(1) })], pointsPolicy))
    const passing = buildProgress(input([ev('POINTS', { points: 60 }, { createdAt: day(1) })], pointsPolicy))

    expect(failing.status).toBe('ON_TRACK')
    expect(passing.status).toBe('AWAITING_COACH')
  })

  it('status EXAM: EXAM_PENDING saat ujian belum lolos', () => {
    const pending = buildProgress(input([ev('EXAM', { score: 50 }, { createdAt: day(1) })], examPolicy))
    const empty = buildProgress(input([], examPolicy))

    expect(pending.status).toBe('EXAM_PENDING')
    expect(empty.status).toBe('EXAM_PENDING')
    expect(empty.percent).toBeNull()
  })

  it('status MANUAL selalu AWAITING_COACH', () => {
    const progress = buildProgress(input([], manualPolicy))

    expect(progress.status).toBe('AWAITING_COACH')
    expect(progress.percent).toBeNull()
  })

  it('persentase poin dihitung dari ambang sum, maksimal 100', () => {
    const partial = buildProgress(input([ev('POINTS', { points: 30 }, { createdAt: day(1) })], pointsPolicy))
    const over = buildProgress(input([ev('POINTS', { points: 90 }, { createdAt: day(1) })], pointsPolicy))

    expect(partial.percent).toBe(50)
    expect(over.percent).toBe(100)
  })
})

describe('predicateFor', () => {
  const policyWithBaikAt7: PolicyDocument = {
    mechanism: 'POINTS',
    rule: { type: 'approver', role: 'COACH' },
    predicates: [
      { label: 'Cukup', min: 5 },
      { label: 'Baik', min: 7 },
    ],
  }

  it('predikat dihitung dari config, bukan disimpan', () => {
    expect(predicateFor(7, policyWithBaikAt7)).toBe('Baik')
    expect(predicateFor(8, policyWithBaikAt7)).toBe('Baik')
    expect(predicateFor(5, policyWithBaikAt7)).toBe('Cukup')
    expect(predicateFor(4, policyWithBaikAt7)).toBe('')
  })

  it('predikat tetap benar walau urutan config tidak terurut', () => {
    const unordered: PolicyDocument = {
      ...policyWithBaikAt7,
      predicates: [
        { label: 'Baik', min: 7 },
        { label: 'Cukup', min: 5 },
        { label: 'Hebat', min: 9 },
      ],
    }

    expect(predicateFor(9, unordered)).toBe('Hebat')
    expect(predicateFor(7, unordered)).toBe('Baik')
  })
})
