import type { AssessmentEvent, ChecklistItem, Student } from '@prisma/client'
import { db } from '@/lib/db'

/** Latest numeric value per checklist item after SCORE→CORRECTION fold. */
export type ChecklistValues = Map<string, number>

/**
 * Fold SCORE then CORRECTION events into the latest value per checklist item.
 *
 * Chronological overwrite within the post-PROMOTION window so corrections
 * win (koreksi menang) and promotion resets the window.
 *
 * Args:
 *   events: Student's AssessmentEvents in chronological order.
 *
 * Returns:
 *   Map of checklistItemId → latest effective value.
 */
export function foldChecklistValues(events: AssessmentEvent[]): ChecklistValues {
  const sorted = [...events].sort((a, b) => {
    const delta = a.createdAt.getTime() - b.createdAt.getTime()
    return delta !== 0 ? delta : a.id.localeCompare(b.id)
  })
  let start = 0
  for (let i = 0; i < sorted.length; i += 1) {
    if (sorted[i]?.kind === 'PROMOTION') {
      start = i + 1
    }
  }

  const values: ChecklistValues = new Map()
  for (const event of sorted.slice(start)) {
    if (event.kind === 'SCORE' || event.kind === 'CORRECTION') {
      const payload = event.payload as {
        items?: { checklistItemId: string; value: number }[]
      }
      for (const item of payload.items ?? []) {
        values.set(item.checklistItemId, item.value)
      }
    }
  }
  return values
}

/**
 * Coach notes on events, newest first.
 *
 * Args:
 *   events: Student's AssessmentEvents.
 *
 * Returns:
 *   `{ id, note, at }` for every event carrying a non-empty note.
 */
export function coachNotes(
  events: AssessmentEvent[],
): { id: string; note: string; at: Date }[] {
  return events
    .filter((e) => e.note !== null && e.note.length > 0)
    .map((e) => ({ id: e.id, note: e.note as string, at: e.createdAt }))
    .sort((a, b) => b.at.getTime() - a.at.getTime())
}

/**
 * Resolve currentLevelId from LevelProgress, falling back to first program level.
 *
 * Args:
 *   student: Student whose level is resolved.
 *
 * Returns:
 *   currentLevelId ('' when unknown).
 */
export async function resolveCurrentLevelId(student: Student): Promise<string> {
  const progress = await db.levelProgress.findUnique({
    where: { studentId: student.id },
  })
  if (progress !== null) {
    return progress.currentLevelId
  }
  const enrollment = await db.enrollment.findFirst({
    where: { studentId: student.id },
    include: {
      kelas: {
        include: {
          program: { include: { levels: { orderBy: { order: 'asc' } } } },
        },
      },
    },
  })
  return enrollment?.kelas.program.levels[0]?.id ?? ''
}

/**
 * Checklist items for the program the student is enrolled in.
 *
 * Args:
 *   studentId: Student whose enrollment program is resolved.
 *
 * Returns:
 *   Checklist items ordered by level then item order (empty when no enrollment).
 */
export async function loadStudentChecklist(studentId: string): Promise<ChecklistItem[]> {
  const enrollment = await db.enrollment.findFirst({
    where: { studentId },
    select: { kelas: { select: { programId: true } } },
  })
  if (enrollment === null) {
    return []
  }
  return db.checklistItem.findMany({
    where: { programId: enrollment.kelas.programId },
    orderBy: [{ level: { order: 'asc' } }, { order: 'asc' }],
  })
}
