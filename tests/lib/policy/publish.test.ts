import type { Student } from '@prisma/client'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { runWithSession, type SessionUser } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { recordCorrection, recordScore } from '@/lib/assessment/event'
import {
  dryRunPolicy,
  getActivePolicyVersion,
  getPolicyByVersion,
  publishPolicy,
  validatePolicy,
} from '@/lib/policy/publish'
import { dryRunPolicyAction, publishPolicyAction } from '@/server/actions/policy'
import type { PolicyDocument } from '@/lib/policy/schema'

const asAdminA: SessionUser = { id: 'admin-1', role: 'ADMIN', tenantId: 'tenant-a' }
const asCoachA: SessionUser = { id: 'coach-1', role: 'COACH', tenantId: 'tenant-a' }

/** Candidate policy: sum ≥ 60 gated by a terminal coach approver. */
const candidateDoc: PolicyDocument = {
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

const past = (): Date => new Date(Date.now() - 60_000)
const future = (): Date => new Date(Date.now() + 60 * 60 * 1000)

async function makeTenant(
  id: string,
  status: 'ACTIVE' | 'EXPIRED' | 'SUSPENDED' = 'ACTIVE',
): Promise<void> {
  await db.tenant.create({ data: { id, name: id, slug: id, status } })
}

/** A tenant student with one direct POINTS event (no session needed). */
async function makeStudentWithPoints(
  tenantId: string,
  studentId: string,
  points: number,
): Promise<Student> {
  const student = await db.student.create({ data: { id: studentId, tenantId, name: studentId } })
  await db.assessmentEvent.create({
    data: {
      kind: 'POINTS',
      sessionId: 'session-fixture',
      studentId,
      actorId: 'coach-1',
      payload: { points },
      policyVersion: 1,
    },
  })
  return student
}

/** Real session fixture so recordScore can resolve the session tenant. */
async function makeSessionFixture(
  tenantId: string,
): Promise<{ sessionId: string; studentId: string }> {
  const program = await db.program.create({
    data: { tenantId, name: 'Renang', kind: 'SPORT' },
  })
  await db.level.create({ data: { programId: program.id, name: 'Pemula 1', order: 1 } })
  const kelas = await db.kelas.create({
    data: { tenantId, programId: program.id, name: 'Senin' },
  })
  const student = await db.student.create({
    data: { id: `student-${tenantId}`, tenantId, name: 'Budi' },
  })
  // Session-bound writers require a real Enrollment (IDOR guard in event.ts).
  await db.enrollment.create({ data: { kelasId: kelas.id, studentId: student.id } })
  const session = await db.classSession.create({
    data: {
      kelasId: kelas.id,
      coachId: 'coach-1',
      heldAt: new Date('2026-11-27T09:00:00.000Z'),
    },
  })
  return { sessionId: session.id, studentId: student.id }
}

describe('policy publish dan dry-run', () => {
  beforeEach(async () => {
    // Child -> parent: policy references tenant; events have no FKs.
    // Full cascade order — clears leftovers from sibling suites.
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
  })

  afterAll(async () => {
    await db.$disconnect()
  })

  describe('validatePolicy', () => {
    it('menolak dokumen yang melanggar schema', () => {
      expect(() =>
        validatePolicy({ mechanism: 'POINTS', rule: { type: 'javascript' }, predicates: [] }),
      ).toThrow()
    })

    it('menerima dokumen kandidat utuh', () => {
      expect(validatePolicy(candidateDoc)).toEqual(candidateDoc)
    })
  })

  describe('dryRunPolicy', () => {
    it('dry-run menunjukkan perubahan tanpa menulis policy', async () => {
      await makeTenant('tenant-1')
      await makeStudentWithPoints('tenant-1', 'stu-rich', 70)
      await makeStudentWithPoints('tenant-1', 'stu-poor', 10)

      const diff = await dryRunPolicy('tenant-1', candidateDoc)

      expect(diff.length).toBe(2)
      expect(diff.some((d) => d.before.eligible !== d.after.eligible)).toBe(true)

      // Evidence-aware, bukan boolean telanjang.
      const poor = diff.find((d) => d.studentId === 'stu-poor')
      expect(poor?.before.eligible).toBe(true) // baseline implisit: manual, vacuous
      expect(poor?.after.eligible).toBe(false)
      expect(poor?.after.evidence.some((e) => e.type === 'sum' && e.actual === 10)).toBe(true)
      expect(poor?.after.evidence.some((e) => e.type === 'approver')).toBe(true)

      expect(await db.policy.count({ where: { tenantId: 'tenant-1' } })).toBe(0)
    })

    it('dry-run hanya memuat murid milik tenant', async () => {
      await makeTenant('tenant-a')
      await makeTenant('tenant-b')
      await makeStudentWithPoints('tenant-a', 'stu-a', 10)
      await makeStudentWithPoints('tenant-b', 'stu-b', 10)

      const diff = await dryRunPolicy('tenant-a', candidateDoc)

      expect(diff.map((d) => d.studentId)).toEqual(['stu-a'])
    })

    it('dry-run mengembalikan daftar kosong tanpa murid', async () => {
      await makeTenant('tenant-a')
      expect(await dryRunPolicy('tenant-a', candidateDoc)).toEqual([])
    })
  })

  describe('publishPolicy', () => {
    it('publish menaikkan versi', async () => {
      await makeTenant('tenant-1')

      const p1 = await publishPolicy('tenant-1', candidateDoc, past())
      const p2 = await publishPolicy('tenant-1', candidateDoc, past())

      expect(p1.version).toBe(1)
      expect(p2.version).toBe(p1.version + 1)
      expect(await db.policy.count({ where: { tenantId: 'tenant-1' } })).toBe(2)
    })

    it('publish ditolak saat tenant expired (TENANT_READ_ONLY)', async () => {
      await makeTenant('tenant-exp', 'EXPIRED')

      await expect(publishPolicy('tenant-exp', candidateDoc, past())).rejects.toThrow(
        'TENANT_READ_ONLY',
      )
      expect(await db.policy.count()).toBe(0)
    })
  })

  describe('getActivePolicyVersion', () => {
    it('fallback 1 tanpa baris policy, naik mengikuti publish efektif', async () => {
      await makeTenant('tenant-a')

      expect(await getActivePolicyVersion('tenant-a')).toBe(1)

      await publishPolicy('tenant-a', candidateDoc, past())
      expect(await getActivePolicyVersion('tenant-a')).toBe(1)

      await publishPolicy('tenant-a', candidateDoc, past())
      expect(await getActivePolicyVersion('tenant-a')).toBe(2)
    })

    it('policy ber-effectiveFrom mendatang tidak diangkat aktif', async () => {
      await makeTenant('tenant-a')

      await publishPolicy('tenant-a', candidateDoc, future())

      expect(await getActivePolicyVersion('tenant-a')).toBe(1)
    })
  })

  describe('getPolicyByVersion', () => {
    it('mengembalikan dokumen sesuai versi tenant', async () => {
      await makeTenant('tenant-a')
      await publishPolicy('tenant-a', candidateDoc, past())

      const found = await getPolicyByVersion('tenant-a', 1)

      expect(found?.version).toBe(1)
      expect(validatePolicy(found?.document)).toEqual(candidateDoc)
      expect(await getPolicyByVersion('tenant-a', 99)).toBeNull()
    })
  })

  describe('stamping policyVersion pada assessment event', () => {
    it('recordScore memakai versi aktif setelah publish v2; event lama tetap v1', async () => {
      await makeTenant('tenant-a')
      const { sessionId, studentId } = await makeSessionFixture('tenant-a')

      await publishPolicy('tenant-a', candidateDoc, past())
      const first = await runWithSession(asCoachA, () =>
        recordScore({ sessionId, studentId, items: [{ checklistItemId: 'c1', value: 5 }] }),
      )
      expect(first.policyVersion).toBe(1)

      const p2 = await publishPolicy('tenant-a', candidateDoc, past())
      const second = await runWithSession(asCoachA, () =>
        recordScore({
          sessionId,
          studentId,
          items: [{ checklistItemId: 'c1', value: 6 }],
          clientKey: 'score-after-v2',
        }),
      )

      expect(p2.version).toBe(2)
      expect(second.policyVersion).toBe(2)

      const refetched = await db.assessmentEvent.findUnique({ where: { id: first.id } })
      expect(refetched?.policyVersion).toBe(1)
    })

    it('recordCorrection menyalin policyVersion dari event original', async () => {
      await makeTenant('tenant-a')
      const { sessionId, studentId } = await makeSessionFixture('tenant-a')

      await publishPolicy('tenant-a', candidateDoc, past())
      const original = await runWithSession(asCoachA, () =>
        recordScore({ sessionId, studentId, items: [{ checklistItemId: 'c1', value: 5 }] }),
      )

      await publishPolicy('tenant-a', candidateDoc, past())
      const correction = await runWithSession(asCoachA, () =>
        recordCorrection({ eventId: original.id, items: [{ checklistItemId: 'c1', value: 9 }] }),
      )

      // Koreksi tidak di-override ke versi aktif — historis tetap reprodusibel.
      expect(correction.policyVersion).toBe(original.policyVersion)
      expect(correction.policyVersion).toBe(1)
    })

    it('fallback stamping versi 1 saat belum ada policy', async () => {
      await makeTenant('tenant-a')
      const { sessionId, studentId } = await makeSessionFixture('tenant-a')

      const event = await runWithSession(asCoachA, () =>
        recordScore({ sessionId, studentId, items: [{ checklistItemId: 'c1', value: 3 }] }),
      )

      expect(event.policyVersion).toBe(1)
    })
  })

  describe('server actions', () => {
    const docJson = (): string => JSON.stringify(candidateDoc)

    it('publishPolicyAction ditolak tanpa sesi aktif', async () => {
      await makeTenant('tenant-a')

      await expect(publishPolicyAction({ documentJson: docJson() })).rejects.toThrow(
        'UNAUTHORIZED',
      )
      expect(await db.policy.count()).toBe(0)
    })

    it('publishPolicyAction ditolak untuk role bukan admin', async () => {
      await makeTenant('tenant-a')

      await expect(
        runWithSession(asCoachA, () => publishPolicyAction({ documentJson: docJson() })),
      ).rejects.toThrow('FORBIDDEN')
      expect(await db.policy.count()).toBe(0)
    })

    it('publishPolicyAction ditolak saat tenant expired', async () => {
      await makeTenant('tenant-exp', 'EXPIRED')
      const asExpiredAdmin: SessionUser = {
        id: 'admin-x',
        role: 'ADMIN',
        tenantId: 'tenant-exp',
      }

      await expect(
        runWithSession(asExpiredAdmin, () => publishPolicyAction({ documentJson: docJson() })),
      ).rejects.toThrow('TENANT_READ_ONLY')
      expect(await db.policy.count()).toBe(0)
    })

    it('publishPolicyAction menulis baris policy versi 1', async () => {
      await makeTenant('tenant-a')

      const policy = await runWithSession(asAdminA, () =>
        publishPolicyAction({ documentJson: docJson() }),
      )

      expect(policy.version).toBe(1)
      expect(policy.tenantId).toBe('tenant-a')
      expect(validatePolicy(policy.document)).toEqual(candidateDoc)
    })

    it('publishPolicyAction menolak JSON yang bukan policy valid', async () => {
      await makeTenant('tenant-a')

      await expect(
        runWithSession(asAdminA, () =>
          publishPolicyAction({
            documentJson: JSON.stringify({ mechanism: 'POINTS', rule: { type: 'evil' } }),
          }),
        ),
      ).rejects.toThrow()
      expect(await db.policy.count()).toBe(0)
    })

    it('dryRunPolicyAction ditolak untuk role bukan admin', async () => {
      await makeTenant('tenant-a')
      await makeStudentWithPoints('tenant-a', 'stu-1', 10)

      await expect(
        runWithSession(asCoachA, () => dryRunPolicyAction({ documentJson: docJson() })),
      ).rejects.toThrow('FORBIDDEN')
      expect(await db.policy.count()).toBe(0)
    })

    it('dryRunPolicyAction tetap jalan untuk tenant expired (baca saja, 0 write)', async () => {
      await makeTenant('tenant-exp', 'EXPIRED')
      await makeStudentWithPoints('tenant-exp', 'stu-exp', 10)
      const asExpiredAdmin: SessionUser = {
        id: 'admin-x',
        role: 'ADMIN',
        tenantId: 'tenant-exp',
      }

      const rows = await runWithSession(asExpiredAdmin, () =>
        dryRunPolicyAction({ documentJson: docJson() }),
      )

      expect(rows).toHaveLength(1)
      expect(rows[0]?.after.eligible).toBe(false)
      expect(await db.policy.count()).toBe(0)
    })
  })
})
