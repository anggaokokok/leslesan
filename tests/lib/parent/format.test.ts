import { describe, expect, it } from 'vitest'
import { formatProgress } from '@/lib/parent/format'
import type { Progress } from '@/lib/policy/projection'
import type { PolicyDocument } from '@/lib/policy/schema'

/** POINTS policy: sum ≥ 60, predicates on a 0–10-ish scale. */
const pointsPolicy: PolicyDocument = {
  mechanism: 'POINTS',
  rule: {
    type: 'and',
    nodes: [
      { type: 'sum', source: 'points', min: 60 },
      { type: 'approver', role: 'COACH' },
    ],
  },
  predicates: [
    { label: 'Cukup', min: 5 },
    { label: 'Baik', min: 7 },
  ],
}

const examPolicy: PolicyDocument = {
  mechanism: 'EXAM',
  rule: {
    type: 'and',
    nodes: [
      { type: 'threshold', source: 'exam_score', min: 70 },
      { type: 'approver', role: 'COACH' },
    ],
  },
  predicates: [{ label: 'Lulus', min: 70 }],
}

const manualPolicy: PolicyDocument = {
  mechanism: 'MANUAL',
  rule: { type: 'approver', role: 'COACH' },
  predicates: [],
}

const pointsProgress: Progress = { points: 30, percent: 50, status: 'ON_TRACK' }
const pointsEmpty: Progress = { points: 0, percent: null, status: 'ON_TRACK' }
const examProgress: Progress = { points: 0, percent: 85, status: 'AWAITING_COACH' }
const examPending: Progress = { points: 0, percent: 50, status: 'EXAM_PENDING' }
const manualProgress: Progress = { points: 0, percent: null, status: 'AWAITING_COACH' }

describe('formatProgress', () => {
  it('tenant poin menampilkan persentase', () => {
    expect(formatProgress(pointsProgress, pointsPolicy).headline).toContain('%')
  })

  it('tenant poin tanpa poin: "belum ada poin", tanpa % palsu', () => {
    const formatted = formatProgress(pointsEmpty, pointsPolicy)
    expect(formatted.headline.toLowerCase()).toContain('belum ada poin')
    expect(formatted.headline).not.toContain('%')
  })

  it('tenant ujian menampilkan status ujian', () => {
    expect(formatProgress(examProgress, examPolicy).headline).toContain('ujian')
    expect(formatProgress(examPending, examPolicy).headline).toContain('ujian')
  })

  it('tenant manual menampilkan menunggu pelatih', () => {
    expect(formatProgress(manualProgress, manualPolicy).headline).toContain('pelatih')
  })

  it('detail berasal dari status progress', () => {
    expect(formatProgress(pointsProgress, pointsPolicy).detail.length).toBeGreaterThan(0)
    expect(formatProgress(examPending, examPolicy).detail.length).toBeGreaterThan(0)
    expect(formatProgress(manualProgress, manualPolicy).detail.length).toBeGreaterThan(0)
    // Distinct labels per status
    const onTrack = formatProgress(pointsProgress, pointsPolicy).detail
    const awaiting = formatProgress(examProgress, examPolicy).detail
    const examPend = formatProgress(examPending, examPolicy).detail
    expect(onTrack).not.toBe(awaiting)
    expect(examPend).not.toBe(awaiting)
  })

  it('predikat dihitung saat render dari config policy', () => {
    // percent 85 with predicate min 70 → Lulus
    expect(formatProgress(examProgress, examPolicy).predicate).toBe('Lulus')
    // percent 50 with same policy → below every band
    expect(formatProgress(examPending, examPolicy).predicate).toBe('')
  })

  it('predikat recompute saat predicates berubah', () => {
    // percent 50 with original bands (min 5 / 7) → Baik (highest matching).
    expect(formatProgress(pointsProgress, pointsPolicy).predicate).toBe('Baik')

    // Same progress, different bands: Cukup at 40, Baik at 70.
    const stricter: PolicyDocument = {
      ...pointsPolicy,
      predicates: [
        { label: 'Cukup', min: 40 },
        { label: 'Baik', min: 70 },
      ],
    }
    const withStricter = formatProgress(pointsProgress, stricter).predicate
    expect(withStricter).toBe('Cukup') // 50 >= 40, 50 < 70
    expect(withStricter).not.toBe('Baik')
  })

  it('MANUAL tanpa angka: predikat kosong', () => {
    expect(formatProgress(manualProgress, manualPolicy).predicate).toBe('')
  })
})
