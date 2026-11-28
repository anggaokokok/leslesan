import type { AssessmentEvent, AssessmentKind, Prisma } from '@prisma/client'
import { describe, expect, it } from 'vitest'
import { coachNotes, foldChecklistValues } from '@/lib/parent/view'

let seq = 0

/** Build a plain AssessmentEvent fixture without touching the database. */
function ev(
  kind: AssessmentKind,
  payload: Prisma.JsonValue,
  opts: { createdAt?: Date; note?: string } = {},
): AssessmentEvent {
  seq += 1
  return {
    id: `view-${String(seq).padStart(4, '0')}`,
    kind,
    sessionId: kind === 'PROMOTION' ? null : 'session-1',
    studentId: 'student-1',
    actorId: 'coach-1',
    payload,
    policyVersion: 1,
    supersedesId: null,
    note: opts.note ?? null,
    clientKey: null,
    createdAt: opts.createdAt ?? new Date(Date.UTC(2026, 0, 1, 0, seq)),
  }
}

const day = (n: number): Date => new Date(Date.UTC(2026, 0, n, 12, 0))

describe('foldChecklistValues', () => {
  it('koreksi menang atas score yang di-supersede', () => {
    const events = [
      ev('SCORE', { items: [{ checklistItemId: 'c1', value: 4 }] }, { createdAt: day(1) }),
      ev(
        'CORRECTION',
        { items: [{ checklistItemId: 'c1', value: 9 }] },
        { createdAt: day(2) },
      ),
    ]

    const values = foldChecklistValues(events)
    expect(values.get('c1')).toBe(9)
  })

  it('fold per item, item lain tidak ikut tercampur', () => {
    const events = [
      ev(
        'SCORE',
        {
          items: [
            { checklistItemId: 'c1', value: 4 },
            { checklistItemId: 'c2', value: 6 },
          ],
        },
        { createdAt: day(1) },
      ),
      ev(
        'CORRECTION',
        { items: [{ checklistItemId: 'c1', value: 9 }] },
        { createdAt: day(2) },
      ),
    ]

    const values = foldChecklistValues(events)
    expect(values.get('c1')).toBe(9)
    expect(values.get('c2')).toBe(6)
  })

  it('reset window setelah PROMOTION', () => {
    const events = [
      ev(
        'SCORE',
        { items: [{ checklistItemId: 'c1', value: 8 }] },
        { createdAt: day(1) },
      ),
      ev('PROMOTION', { fromLevelId: 'l1', toLevelId: 'l2' }, { createdAt: day(2) }),
    ]

    const values = foldChecklistValues(events)
    expect(values.has('c1')).toBe(false)
  })
})

describe('coachNotes', () => {
  it('hanya event dengan note non-kosong, terbaru dulu', () => {
    const events = [
      ev('SCORE', { items: [] }, { createdAt: day(1), note: 'lama' }),
      ev('SCORE', { items: [] }, { createdAt: day(2) }),
      ev('EXAM', { score: 80 }, { createdAt: day(3), note: 'baru' }),
    ]

    const notes = coachNotes(events)
    expect(notes.map((n) => n.note)).toEqual(['baru', 'lama'])
  })

  it('tanpa note mengembalikan array kosong', () => {
    const events = [ev('SCORE', { items: [] }, { createdAt: day(1) })]
    expect(coachNotes(events)).toEqual([])
  })
})
