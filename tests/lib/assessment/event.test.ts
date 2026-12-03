import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { runWithSession, type SessionUser } from '@/lib/auth/session'
import { db } from '@/lib/db'
import {
  getDefaultScores,
  getLatestScorePerStudent,
  recordCorrection,
  recordExam,
  recordPoints,
  recordScore,
} from '@/lib/assessment/event'
import { foldAssessmentWindow } from '@/lib/policy/evaluator'

const asCoachA: SessionUser = { id: 'coach-1', role: 'COACH', tenantId: 'tenant-a' }
const asCoachExpired: SessionUser = { id: 'coach-x', role: 'COACH', tenantId: 'tenant-expired' }

/** Local helper from the plan: sum POINTS payload for a student. */
async function sumPoints(studentId: string): Promise<number> {
  const events = await db.assessmentEvent.findMany({
    where: { studentId, kind: 'POINTS' },
  })
  return events.reduce((sum, event) => {
    const payload = event.payload as { points?: number }
    return sum + (payload.points ?? 0)
  }, 0)
}

async function makeTenant(id: string, status: 'ACTIVE' | 'EXPIRED' | 'SUSPENDED' = 'ACTIVE') {
  return db.tenant.create({ data: { id, name: id, slug: id, status } })
}

/** Student with no Enrollment — the IDOR guard must reject them. */
async function makeUnenrolledStudent(id: string, tenantId = 'tenant-a') {
  return db.student.create({ data: { id, tenantId, name: id } })
}

async function makeSessionFixture(
  tenantId: string,
): Promise<{
  sessionId: string
  studentId: string
  itemIds: string[]
}> {
  const program = await db.program.create({
    data: { tenantId, name: 'Renang', kind: 'SPORT' },
  })
  const level = await db.level.create({
    data: { programId: program.id, name: 'Pemula 1', order: 1 },
  })
  await db.checklistItem.createMany({
    data: [
      { programId: program.id, levelId: level.id, name: 'Gaya bebas', order: 1 },
      { programId: program.id, levelId: level.id, name: 'Kickboard', order: 2 },
    ],
  })
  const kelas = await db.kelas.create({
    data: { tenantId, programId: program.id, name: 'Senin' },
  })
  const student = await db.student.create({
    data: { id: `student-${tenantId}`, tenantId, name: 'Budi' },
  })
  // Session-bound writers require a real Enrollment (IDOR guard).
  await db.enrollment.create({ data: { kelasId: kelas.id, studentId: student.id } })
  const session = await db.classSession.create({
    data: {
      kelasId: kelas.id,
      coachId: 'coach-1',
      heldAt: new Date('2026-11-27T09:00:00.000Z'),
    },
  })
  const items = await db.checklistItem.findMany({
    where: { programId: program.id },
    orderBy: { order: 'asc' },
  })
  return {
    sessionId: session.id,
    studentId: student.id,
    itemIds: items.map((item) => item.id),
  }
}

describe('assessment events append-only', () => {
  beforeEach(async () => {
    // Full cascade order — clears leftovers from sibling suites (promotion
    // publishes Policy rows that FK to tenant).
    await db.assessmentEvent.deleteMany()
    await db.promotionDecision.deleteMany()
    await db.levelProgress.deleteMany()
    await db.policy.deleteMany()
    await db.checklistItem.deleteMany()
    await db.level.deleteMany()
    await db.classSession.deleteMany()
    await db.enrollment.deleteMany()
    await db.kelas.deleteMany()
    await db.student.deleteMany()
    await db.program.deleteMany()
    await db.user.deleteMany()
    await db.tenant.deleteMany()

    await makeTenant('tenant-a')
    await makeTenant('tenant-b')
    await makeTenant('tenant-expired', 'EXPIRED')
  })

  afterAll(async () => {
    await db.$disconnect()
  })

  describe('recordScore', () => {
    it('menulis event SCORE dengan actorId dari sesi, bukan dari klien', async () => {
      const { sessionId, studentId } = await makeSessionFixture('tenant-a')

      const event = await runWithSession(asCoachA, () =>
        recordScore({
          sessionId,
          studentId,
          items: [{ checklistItemId: 'c1', value: 7 }],
        }),
      )

      expect(event.kind).toBe('SCORE')
      expect(event.actorId).toBe('coach-1')
      expect(event.policyVersion).toBe(1)
      expect(event.payload).toEqual({ items: [{ checklistItemId: 'c1', value: 7 }] })
    })

    it('menolak tanpa sesi aktif', async () => {
      const { sessionId, studentId } = await makeSessionFixture('tenant-a')
      await expect(
        recordScore({ sessionId, studentId, items: [{ checklistItemId: 'c1', value: 1 }] }),
      ).rejects.toThrow('UNAUTHORIZED')
    })

    it('menolak saat tenant expired (TENANT_READ_ONLY)', async () => {
      const { sessionId, studentId } = await makeSessionFixture('tenant-expired')
      await expect(
        runWithSession(asCoachExpired, () =>
          recordScore({ sessionId, studentId, items: [{ checklistItemId: 'c1', value: 1 }] }),
        ),
      ).rejects.toThrow('TENANT_READ_ONLY')
      expect(await db.assessmentEvent.count()).toBe(0)
    })

    it('idempotency: clientKey ganda tidak membuat event dobel', async () => {
      const { sessionId, studentId } = await makeSessionFixture('tenant-a')
      const input = {
        sessionId,
        studentId,
        items: [{ checklistItemId: 'c1', value: 5 }],
        clientKey: 'form-1',
      }

      const first = await runWithSession(asCoachA, () => recordScore(input))
      const second = await runWithSession(asCoachA, () => recordScore(input))

      expect(second.id).toBe(first.id)
      expect(await db.assessmentEvent.count()).toBe(1)
    })

    it('menolak murid yang tidak ter-enroll di kelas sesi', async () => {
      const { sessionId } = await makeSessionFixture('tenant-a')
      const ghost = await makeUnenrolledStudent('student-tanpa-enroll')
      await expect(
        runWithSession(asCoachA, () =>
          recordScore({
            sessionId,
            studentId: ghost.id,
            items: [{ checklistItemId: 'c1', value: 5 }],
          }),
        ),
      ).rejects.toThrow('FORBIDDEN')
      expect(await db.assessmentEvent.count()).toBe(0)
    })
  })

  describe('recordExam dan recordPoints', () => {
    it('payload persis { score } / { points }, actorId dan policyVersion dari sesi', async () => {
      const { sessionId, studentId } = await makeSessionFixture('tenant-a')

      const exam = await runWithSession(asCoachA, () =>
        recordExam({ sessionId, studentId, score: 90 }),
      )
      const points = await runWithSession(asCoachA, () =>
        recordPoints({ sessionId, studentId, points: 7 }),
      )

      expect(exam.kind).toBe('EXAM')
      expect(exam.payload).toEqual({ score: 90 })
      expect(exam.actorId).toBe('coach-1')
      expect(exam.policyVersion).toBe(1)
      expect(exam.sessionId).toBe(sessionId)
      expect(points.kind).toBe('POINTS')
      expect(points.payload).toEqual({ points: 7 })
      expect(points.actorId).toBe('coach-1')
      expect(points.policyVersion).toBe(1)
    })

    it('idempotent untuk clientKey yang sama', async () => {
      const { sessionId, studentId } = await makeSessionFixture('tenant-a')
      const input = { sessionId, studentId, score: 80, clientKey: 'exam-key' }
      const first = await runWithSession(asCoachA, () => recordExam(input))
      const second = await runWithSession(asCoachA, () => recordExam(input))
      expect(second.id).toBe(first.id)
      expect(await db.assessmentEvent.count({ where: { kind: 'EXAM' } })).toBe(1)
    })

    it('kontrak writer–evaluator: bestExam dan jumlah delta poin', async () => {
      const { sessionId, studentId } = await makeSessionFixture('tenant-a')
      await runWithSession(asCoachA, () => recordExam({ sessionId, studentId, score: 90 }))
      await runWithSession(asCoachA, () => recordExam({ sessionId, studentId, score: 70 }))
      await runWithSession(asCoachA, () => recordPoints({ sessionId, studentId, points: 7 }))
      await runWithSession(asCoachA, () => recordPoints({ sessionId, studentId, points: 5 }))

      const events = await db.assessmentEvent.findMany({ where: { studentId } })
      const metrics = foldAssessmentWindow(events)
      expect(metrics.bestExam).toBe(90)
      expect(metrics.examCount).toBe(2)
      expect(metrics.points).toBe(12)
    })

    it('ditolak tanpa sesi aktif', async () => {
      const { sessionId, studentId } = await makeSessionFixture('tenant-a')
      await expect(recordExam({ sessionId, studentId, score: 5 })).rejects.toThrow(
        'UNAUTHORIZED',
      )
      await expect(recordPoints({ sessionId, studentId, points: 5 })).rejects.toThrow(
        'UNAUTHORIZED',
      )
      expect(await db.assessmentEvent.count()).toBe(0)
    })

    it('ditolak saat tenant expired', async () => {
      const { sessionId, studentId } = await makeSessionFixture('tenant-expired')
      await expect(
        runWithSession(asCoachExpired, () =>
          recordPoints({ sessionId, studentId, points: 1 }),
        ),
      ).rejects.toThrow('TENANT_READ_ONLY')
      expect(await db.assessmentEvent.count()).toBe(0)
    })

    it('ditolak untuk murid tenant lain', async () => {
      const { sessionId } = await makeSessionFixture('tenant-a')
      const foreign = await makeUnenrolledStudent('student-foreign', 'tenant-b')
      await expect(
        runWithSession(asCoachA, () => recordExam({ sessionId, studentId: foreign.id, score: 5 })),
      ).rejects.toThrow('FORBIDDEN')
    })

    it('ditolak untuk murid yang tidak ter-enroll', async () => {
      const { sessionId } = await makeSessionFixture('tenant-a')
      const ghost = await makeUnenrolledStudent('student-ghost')
      await expect(
        runWithSession(asCoachA, () =>
          recordPoints({ sessionId, studentId: ghost.id, points: 5 }),
        ),
      ).rejects.toThrow('FORBIDDEN')
    })

    it('ditolak untuk sesi tenant lain', async () => {
      const { sessionId } = await makeSessionFixture('tenant-b')
      await expect(
        runWithSession(asCoachA, () =>
          recordExam({ sessionId, studentId: 'student-tenant-b', score: 5 }),
        ),
      ).rejects.toThrow('FORBIDDEN')
    })
  })

  describe('recordCorrection', () => {
    it('koreksi membuat event baru, bukan mengubah event lama', async () => {
      const { sessionId, studentId } = await makeSessionFixture('tenant-a')
      const original = await runWithSession(asCoachA, () =>
        recordScore({
          sessionId,
          studentId,
          items: [{ checklistItemId: 'c1', value: 5 }],
        }),
      )

      const correction = await runWithSession(asCoachA, () =>
        recordCorrection({
          eventId: original.id,
          items: [{ checklistItemId: 'c1', value: 8 }],
        }),
      )

      expect(correction.kind).toBe('CORRECTION')
      expect(correction.supersedesId).toBe(original.id)
      // payload koreksi = nilai hasil koreksi (bukan delta)
      expect(correction.payload).toEqual({ items: [{ checklistItemId: 'c1', value: 8 }] })

      const refetched = await db.assessmentEvent.findUnique({ where: { id: original.id } })
      expect(refetched?.payload).toEqual(original.payload)
      expect(refetched?.kind).toBe('SCORE')
    })

    it('koreksi tidak menambah poin ganda', async () => {
      const { sessionId, studentId } = await makeSessionFixture('tenant-a')
      // POINTS event dulu sebagai baseline poin
      await runWithSession(asCoachA, () =>
        recordScore({
          sessionId,
          studentId,
          items: [{ checklistItemId: 'c1', value: 5 }],
        }),
      )
      await db.assessmentEvent.create({
        data: {
          kind: 'POINTS',
          sessionId,
          studentId,
          actorId: 'coach-1',
          payload: { points: 10 },
          policyVersion: 1,
        },
      })
      const scoreEvent = await db.assessmentEvent.findFirstOrThrow({
        where: { studentId, kind: 'SCORE' },
      })

      const before = await sumPoints(studentId)
      await runWithSession(asCoachA, () =>
        recordCorrection({
          eventId: scoreEvent.id,
          items: [{ checklistItemId: 'c1', value: 8 }],
        }),
      )
      expect(await sumPoints(studentId)).toBe(before)
      // Hanya 1 event POINTS; koreksi SCORE tidak jadi POINTS
      expect(await db.assessmentEvent.count({ where: { kind: 'POINTS' } })).toBe(1)
    })

    it('menolak koreksi tanpa sesi', async () => {
      const { sessionId, studentId } = await makeSessionFixture('tenant-a')
      const original = await runWithSession(asCoachA, () =>
        recordScore({ sessionId, studentId, items: [{ checklistItemId: 'c1', value: 5 }] }),
      )
      await expect(
        recordCorrection({ eventId: original.id, items: [{ checklistItemId: 'c1', value: 9 }] }),
      ).rejects.toThrow('UNAUTHORIZED')
    })

    it('menolak eventId milik tenant lain', async () => {
      const { sessionId } = await makeSessionFixture('tenant-b')
      const foreign = await db.assessmentEvent.create({
        data: {
          kind: 'SCORE',
          sessionId,
          studentId: 'student-tenant-b',
          actorId: 'coach-b',
          payload: { items: [{ checklistItemId: 'c1', value: 5 }] },
          policyVersion: 1,
        },
      })
      await expect(
        runWithSession(asCoachA, () =>
          recordCorrection({ eventId: foreign.id, items: [{ checklistItemId: 'c1', value: 9 }] }),
        ),
      ).rejects.toThrow('FORBIDDEN')
      expect(await db.assessmentEvent.count({ where: { kind: 'CORRECTION' } })).toBe(0)
    })
  })

  describe('getDefaultScores', () => {
    it('fold SCORE lalu CORRECTION — koreksi menang', async () => {
      const { sessionId, studentId, itemIds } = await makeSessionFixture('tenant-a')
      const [c1, c2] = itemIds as [string, string]

      const original = await runWithSession(asCoachA, () =>
        recordScore({
          sessionId,
          studentId,
          items: [
            { checklistItemId: c1, value: 4 },
            { checklistItemId: c2, value: 6 },
          ],
        }),
      )
      await runWithSession(asCoachA, () =>
        recordCorrection({
          eventId: original.id,
          items: [
            { checklistItemId: c1, value: 9 },
            { checklistItemId: c2, value: 6 },
          ],
        }),
      )

      const defaults = await runWithSession(asCoachA, () =>
        getDefaultScores(studentId, [c1, c2]),
      )

      expect(defaults[c1]).toBe(9)
      expect(defaults[c2]).toBe(6)
    })

    it('mengembalikan nilai terakhir bila ada beberapa SCORE', async () => {
      const { sessionId, studentId, itemIds } = await makeSessionFixture('tenant-a')
      const c1 = itemIds[0] as string

      await runWithSession(asCoachA, () =>
        recordScore({ sessionId, studentId, items: [{ checklistItemId: c1, value: 3 }] }),
      )
      await runWithSession(asCoachA, () =>
        recordScore({ sessionId, studentId, items: [{ checklistItemId: c1, value: 7 }] }),
      )

      const defaults = await runWithSession(asCoachA, () => getDefaultScores(studentId, [c1]))
      expect(defaults[c1]).toBe(7)
    })

    it('tanpa event mengembalikan map kosong', async () => {
      await makeSessionFixture('tenant-a')
      const defaults = await runWithSession(asCoachA, () =>
        getDefaultScores('student-none', ['c1']),
      )
      expect(defaults).toEqual({})
    })
  })

  describe('getLatestScorePerStudent', () => {
    it('SCORE terakhir per murid, mengabaikan CORRECTION', async () => {
      const { sessionId, studentId, itemIds } = await makeSessionFixture('tenant-a')
      const c1 = itemIds[0] as string
      const session = await db.classSession.findUniqueOrThrow({ where: { id: sessionId } })
      const second = await makeUnenrolledStudent('student-dua')
      await db.enrollment.create({ data: { kelasId: session.kelasId, studentId: second.id } })

      await runWithSession(asCoachA, () =>
        recordScore({ sessionId, studentId, items: [{ checklistItemId: c1, value: 3 }] }),
      )
      const latest = await runWithSession(asCoachA, () =>
        recordScore({ sessionId, studentId, items: [{ checklistItemId: c1, value: 7 }] }),
      )
      await runWithSession(asCoachA, () =>
        recordCorrection({
          eventId: latest.id,
          items: [{ checklistItemId: c1, value: 9 }],
        }),
      )
      const secondScore = await runWithSession(asCoachA, () =>
        recordScore({
          sessionId,
          studentId: second.id,
          items: [{ checklistItemId: c1, value: 4 }],
        }),
      )

      const map = await runWithSession(asCoachA, () =>
        getLatestScorePerStudent(sessionId, [studentId, second.id]),
      )

      expect(map.get(studentId)?.id).toBe(latest.id)
      expect(map.get(studentId)?.payload).toEqual({
        items: [{ checklistItemId: c1, value: 7 }],
      })
      expect(map.get(second.id)?.id).toBe(secondScore.id)
      expect(map.size).toBe(2)
    })

    it('FORBIDDEN untuk sesi tenant lain', async () => {
      const { sessionId } = await makeSessionFixture('tenant-b')
      await expect(
        runWithSession(asCoachA, () =>
          getLatestScorePerStudent(sessionId, ['student-tenant-b']),
        ),
      ).rejects.toThrow('FORBIDDEN')
    })
  })
})
