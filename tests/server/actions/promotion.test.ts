import type { AssessmentEvent, Level, Program, Student } from '@prisma/client'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { runWithSession, type SessionUser } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { publishPolicy } from '@/lib/policy/publish'
import type { PolicyDocument } from '@/lib/policy/schema'
import { approvePromotion, evaluatePromotion } from '@/server/actions/promotion'

const asCoachA: SessionUser = { id: 'coach-1', role: 'COACH', tenantId: 'tenant-a' }
const asCoachB: SessionUser = { id: 'coach-b', role: 'COACH', tenantId: 'tenant-b' }
const asAdminA: SessionUser = { id: 'admin-1', role: 'ADMIN', tenantId: 'tenant-a' }
const asParentA: SessionUser = { id: 'parent-1', role: 'PARENT', tenantId: 'tenant-a' }
const asOwner: SessionUser = { id: 'owner-1', role: 'OWNER', tenantId: null }

/** POINTS sum ≥ 60 gated by a terminal coach approver. */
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

type Fixture = {
  program: Program
  level1: Level
  level2: Level
  student: Student
}

async function makeFixture(tenantId: string, studentId: string): Promise<Fixture> {
  const program = await db.program.create({
    data: { tenantId, name: 'Renang', kind: 'SPORT' },
  })
  const level1 = await db.level.create({
    data: { programId: program.id, name: 'Pemula 1', order: 1 },
  })
  const level2 = await db.level.create({
    data: { programId: program.id, name: 'Pemula 2', order: 2 },
  })
  const kelas = await db.kelas.create({
    data: { tenantId, programId: program.id, name: 'Senin' },
  })
  const student = await db.student.create({
    data: { id: studentId, tenantId, name: studentId },
  })
  await db.enrollment.create({ data: { kelasId: kelas.id, studentId: student.id } })
  return { program, level1, level2, student }
}

async function addPoints(studentId: string, points: number, sessionId = 'session-fixture'): Promise<void> {
  await db.assessmentEvent.create({
    data: {
      kind: 'POINTS',
      sessionId,
      studentId,
      actorId: 'coach-1',
      payload: { points },
      policyVersion: 1,
    },
  })
}

describe('promotion evaluate dan approve', () => {
  beforeEach(async () => {
    await db.promotionDecision.deleteMany()
    await db.levelProgress.deleteMany()
    await db.assessmentEvent.deleteMany()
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

    await db.tenant.createMany({
      data: [
        { id: 'tenant-a', name: 'Tenant A', slug: 'tenant-a', status: 'ACTIVE' },
        { id: 'tenant-b', name: 'Tenant B', slug: 'tenant-b', status: 'ACTIVE' },
        { id: 'tenant-expired', name: 'Expired', slug: 'expired', status: 'EXPIRED' },
      ],
    })
  })

  afterAll(async () => {
    await db.$disconnect()
  })

  describe('evaluatePromotion', () => {
    it('eligible=true tanpa event PROMOTION (approver PENDING tidak blokir)', async () => {
      const { level2, student } = await makeFixture('tenant-a', 's-eval')
      await addPoints(student.id, 70)

      const result = await runWithSession(asCoachA, () =>
        evaluatePromotion({ studentId: student.id, toLevelId: level2.id }),
      )

      expect(result.eligible).toBe(true)
      // Read-only: no PROMOTION event, no decision, no level progress.
      expect(await db.assessmentEvent.count({ where: { kind: 'PROMOTION' } })).toBe(0)
      expect(await db.promotionDecision.count()).toBe(0)
      expect(await db.levelProgress.count()).toBe(0)
    })

    it('eligible=false saat poin di bawah ambang', async () => {
      const { level2, student } = await makeFixture('tenant-a', 's-low')
      await addPoints(student.id, 10)
      await publishPolicy('tenant-a', pointsPolicy, new Date(Date.now() - 1000))

      const result = await runWithSession(asCoachA, () =>
        evaluatePromotion({ studentId: student.id, toLevelId: level2.id }),
      )

      expect(result.eligible).toBe(false)
      expect(result.evidence.some((e) => e.type === 'sum' && e.passed === false)).toBe(true)
    })

    it('approver node berstatus PENDING, tidak memblokir eligible', async () => {
      const { level2, student } = await makeFixture('tenant-a', 's-pending')
      await addPoints(student.id, 70)
      await publishPolicy('tenant-a', pointsPolicy, new Date(Date.now() - 1000))

      const result = await runWithSession(asCoachA, () =>
        evaluatePromotion({ studentId: student.id, toLevelId: level2.id }),
      )

      expect(result.eligible).toBe(true)
      const approver = result.evidence.find((e) => e.type === 'approver')
      expect(approver).toBeDefined()
      expect(approver?.actual).toBe('PENDING')
      expect(approver?.passed).toBe(false)
    })

    it('ditolak tanpa sesi aktif', async () => {
      const { level2, student } = await makeFixture('tenant-a', 's-noauth')
      await expect(
        evaluatePromotion({ studentId: student.id, toLevelId: level2.id }),
      ).rejects.toThrow('UNAUTHORIZED')
    })

    it('ditolak cross-tenant', async () => {
      const { level2, student } = await makeFixture('tenant-b', 's-cross')
      await expect(
        runWithSession(asCoachA, () =>
          evaluatePromotion({ studentId: student.id, toLevelId: level2.id }),
        ),
      ).rejects.toThrow('FORBIDDEN')
    })

    it('ditolak untuk owner tanpa konteks tenant', async () => {
      const { level2, student } = await makeFixture('tenant-a', 's-owner')
      await expect(
        runWithSession(asOwner, () =>
          evaluatePromotion({ studentId: student.id, toLevelId: level2.id }),
        ),
      ).rejects.toThrow('FORBIDDEN')
    })
  })

  describe('approvePromotion', () => {
    it('approve sukses: event PROMOTION + Decision.basis + policyVersion + LevelProgress', async () => {
      const { level1, level2, student } = await makeFixture('tenant-a', 's-ok')
      await addPoints(student.id, 70)
      await publishPolicy('tenant-a', pointsPolicy, new Date(Date.now() - 1000))

      const decision = await runWithSession(asCoachA, () =>
        approvePromotion({
          studentId: student.id,
          fromLevelId: level1.id,
          toLevelId: level2.id,
          clientKey: 'approve-1',
        }),
      )

      expect(decision.basis).toBeDefined()
      expect(decision.approverId).toBe('coach-1')
      expect(decision.policyVersion).toBe(1)
      expect(decision.fromLevelId).toBe(level1.id)
      expect(decision.toLevelId).toBe(level2.id)

      const event = await db.assessmentEvent.findFirstOrThrow({
        where: { studentId: student.id, kind: 'PROMOTION' },
      })
      expect(event.actorId).toBe('coach-1')
      expect(event.sessionId).toBeNull()
      expect(event.policyVersion).toBe(1)
      expect(event.payload).toEqual({ fromLevelId: level1.id, toLevelId: level2.id })
      expect(event.clientKey).toBe('approve-1')

      const progress = await db.levelProgress.findUniqueOrThrow({
        where: { studentId: student.id },
      })
      expect(progress.currentLevelId).toBe(level2.id)
    })

    it('basis dihitung ulang saat approve, bukan salinan evaluate sebelumnya', async () => {
      const { level1, level2, student } = await makeFixture('tenant-a', 's-reeval')
      await publishPolicy('tenant-a', pointsPolicy, new Date(Date.now() - 1000))
      await addPoints(student.id, 10)

      // Evaluate at request time: not eligible yet.
      const early = await runWithSession(asCoachA, () =>
        evaluatePromotion({ studentId: student.id, toLevelId: level2.id }),
      )
      expect(early.eligible).toBe(false)

      // Points arrive before approve — approve-time basis must reflect that.
      await addPoints(student.id, 60)

      const decision = await runWithSession(asCoachA, () =>
        approvePromotion({
          studentId: student.id,
          fromLevelId: level1.id,
          toLevelId: level2.id,
          clientKey: 'approve-reeval',
        }),
      )

      const basis = decision.basis as { eligible: boolean; evidence: unknown[] }
      expect(basis.eligible).toBe(true)
      expect(basis.evidence.length).toBeGreaterThan(0)
    })

    it('double clientKey tidak dobel: event, decision, progress', async () => {
      const { level1, level2, student } = await makeFixture('tenant-a', 's-idem')
      await addPoints(student.id, 70)
      await publishPolicy('tenant-a', pointsPolicy, new Date(Date.now() - 1000))
      const input = {
        studentId: student.id,
        fromLevelId: level1.id,
        toLevelId: level2.id,
        clientKey: 'approve-dup',
      }

      const first = await runWithSession(asCoachA, () => approvePromotion(input))
      const second = await runWithSession(asCoachA, () => approvePromotion(input))

      expect(second.id).toBe(first.id)
      expect(await db.assessmentEvent.count({ where: { kind: 'PROMOTION' } })).toBe(1)
      expect(await db.promotionDecision.count()).toBe(1)
      expect(await db.levelProgress.count()).toBe(1)
    })

    it('PARENT ditolak FORBIDDEN', async () => {
      const { level1, level2, student } = await makeFixture('tenant-a', 's-parent')
      await expect(
        runWithSession(asParentA, () =>
          approvePromotion({
            studentId: student.id,
            fromLevelId: level1.id,
            toLevelId: level2.id,
            clientKey: 'approve-parent',
          }),
        ),
      ).rejects.toThrow('FORBIDDEN')
      expect(await db.promotionDecision.count()).toBe(0)
    })

    it('ADMIN ditolak FORBIDDEN', async () => {
      const { level1, level2, student } = await makeFixture('tenant-a', 's-admin')
      await expect(
        runWithSession(asAdminA, () =>
          approvePromotion({
            studentId: student.id,
            fromLevelId: level1.id,
            toLevelId: level2.id,
            clientKey: 'approve-admin',
          }),
        ),
      ).rejects.toThrow('FORBIDDEN')
      expect(await db.promotionDecision.count()).toBe(0)
    })

    it('OWNER ditolak FORBIDDEN', async () => {
      const { level1, level2, student } = await makeFixture('tenant-a', 's-owner-ap')
      await expect(
        runWithSession(asOwner, () =>
          approvePromotion({
            studentId: student.id,
            fromLevelId: level1.id,
            toLevelId: level2.id,
            clientKey: 'approve-owner',
          }),
        ),
      ).rejects.toThrow('FORBIDDEN')
    })

    it('ditolak tanpa sesi aktif', async () => {
      const { level1, level2, student } = await makeFixture('tenant-a', 's-noauth-ap')
      await expect(
        approvePromotion({
          studentId: student.id,
          fromLevelId: level1.id,
          toLevelId: level2.id,
          clientKey: 'approve-noauth',
        }),
      ).rejects.toThrow('UNAUTHORIZED')
    })

    it('tenant expired → TENANT_READ_ONLY', async () => {
      await db.tenant.create({
        data: { id: 'tenant-exp', name: 'Exp', slug: 'exp', status: 'EXPIRED' },
      })
      const { level1, level2, student } = await makeFixture('tenant-exp', 's-exp')
      const asExpiredCoach: SessionUser = {
        id: 'coach-exp',
        role: 'COACH',
        tenantId: 'tenant-exp',
      }

      await expect(
        runWithSession(asExpiredCoach, () =>
          approvePromotion({
            studentId: student.id,
            fromLevelId: level1.id,
            toLevelId: level2.id,
            clientKey: 'approve-exp',
          }),
        ),
      ).rejects.toThrow('TENANT_READ_ONLY')
      expect(await db.promotionDecision.count()).toBe(0)
      expect(await db.assessmentEvent.count({ where: { kind: 'PROMOTION' } })).toBe(0)
    })

    it('cross-tenant approve ditolak FORBIDDEN', async () => {
      const { level1, level2, student } = await makeFixture('tenant-b', 's-cross-ap')
      await expect(
        runWithSession(asCoachA, () =>
          approvePromotion({
            studentId: student.id,
            fromLevelId: level1.id,
            toLevelId: level2.id,
            clientKey: 'approve-cross',
          }),
        ),
      ).rejects.toThrow('FORBIDDEN')
      expect(await db.promotionDecision.count()).toBe(0)
    })

    it('menolak ladder bukan berurutan (order tidak +1)', async () => {
      const { program, level1, student } = await makeFixture('tenant-a', 's-ladder')
      const level3 = await db.level.create({
        data: { programId: program.id, name: 'Pemula 3', order: 3 },
      })
      await addPoints(student.id, 70)

      await expect(
        runWithSession(asCoachA, () =>
          approvePromotion({
            studentId: student.id,
            fromLevelId: level1.id,
            toLevelId: level3.id,
            clientKey: 'approve-ladder',
          }),
        ),
      ).rejects.toThrow('LEVEL_NOT_NEXT')
      expect(await db.promotionDecision.count()).toBe(0)
    })

    it('menolak fromLevel yang bukan level saat ini', async () => {
      const { level1, level2, student } = await makeFixture('tenant-a', 's-from')
      await addPoints(student.id, 70)
      await db.levelProgress.create({
        data: { studentId: student.id, currentLevelId: level1.id },
      })

      // Attempt to claim we are already at level2 (wrong fromLevel).
      await expect(
        runWithSession(asCoachA, () =>
          approvePromotion({
            studentId: student.id,
            fromLevelId: level2.id,
            toLevelId: level2.id,
            clientKey: 'approve-from',
          }),
        ),
      ).rejects.toThrow()
      expect(await db.promotionDecision.count()).toBe(0)
    })

    it('menolak student tidak terdaftar di program level', async () => {
      const { level1, level2, student } = await makeFixture('tenant-a', 's-noenroll')
      await db.enrollment.deleteMany({ where: { studentId: student.id } })

      await expect(
        runWithSession(asCoachA, () =>
          approvePromotion({
            studentId: student.id,
            fromLevelId: level1.id,
            toLevelId: level2.id,
            clientKey: 'approve-noenroll',
          }),
        ),
      ).rejects.toThrow('NOT_ENROLLED')
    })

    it('hard-gate: basis tidak eligible saat approve → PROMOTION_NOT_ELIGIBLE, tanpa tulis', async () => {
      const { level1, level2, student } = await makeFixture('tenant-a', 's-not-eligible')
      await publishPolicy('tenant-a', pointsPolicy, new Date(Date.now() - 1000))
      // Points below the sum ≥ 60 threshold → approve-time evaluation fails.
      await addPoints(student.id, 10)

      await expect(
        runWithSession(asCoachA, () =>
          approvePromotion({
            studentId: student.id,
            fromLevelId: level1.id,
            toLevelId: level2.id,
            clientKey: 'approve-not-eligible',
          }),
        ),
      ).rejects.toThrow('PROMOTION_NOT_ELIGIBLE')

      // Transaction rolled back: no event, no decision, no level progress.
      expect(await db.promotionDecision.count()).toBe(0)
      expect(await db.assessmentEvent.count({ where: { kind: 'PROMOTION' } })).toBe(0)
      expect(await db.levelProgress.count()).toBe(0)
    })
  })
})
