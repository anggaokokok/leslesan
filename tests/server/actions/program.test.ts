import type { Kelas, Program, Student } from '@prisma/client'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { runWithSession, type SessionUser } from '@/lib/auth/session'
import { db } from '@/lib/db'
import {
  addChecklistItem,
  addLevel,
  createKelas,
  createProgram,
  enrollStudent,
} from '@/server/actions/program'

const asAdminA: SessionUser = { id: 'a1', role: 'ADMIN', tenantId: 'tenant-a' }
const asCoachA: SessionUser = { id: 'c1', role: 'COACH', tenantId: 'tenant-a' }
const asOwner: SessionUser = { id: 'o1', role: 'OWNER', tenantId: null }

async function makeProgram(tenantId: string, name = 'Renang'): Promise<Program> {
  return db.program.create({ data: { tenantId, name, kind: 'SPORT' } })
}

async function makeKelas(tenantId: string, programId: string, name = 'Senin Pagi'): Promise<Kelas> {
  return db.kelas.create({ data: { tenantId, programId, name } })
}

async function makeStudent(tenantId: string, name = 'Budi'): Promise<Student> {
  return db.student.create({ data: { tenantId, name } })
}

describe('setup program dan kelas oleh admin', () => {
  beforeEach(async () => {
    // Child -> parent: checklist/level reference program, enrollment references kelas and student.
    // Full cascade order — clears leftovers from sibling suites (policy FK to tenant).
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

    // assertTenantWritable requires a real tenant row (null tenant throws).
    await db.tenant.createMany({
      data: [
        { id: 'tenant-a', name: 'Tenant A', slug: 'tenant-a', status: 'ACTIVE' },
        { id: 'tenant-b', name: 'Tenant B', slug: 'tenant-b', status: 'ACTIVE' },
      ],
    })
  })

  afterAll(async () => {
    await db.$disconnect()
  })

  describe('createProgram', () => {
    it('membuat program dengan tenantId dari sesi admin', async () => {
      const program = await runWithSession(asAdminA, () =>
        createProgram({ name: 'Renang', kind: 'SPORT' }),
      )

      expect(program.name).toBe('Renang')
      expect(program.kind).toBe('SPORT')
      expect(program.tenantId).toBe('tenant-a')
    })

    it('ditolak tanpa sesi aktif', async () => {
      await expect(createProgram({ name: 'Renang', kind: 'SPORT' })).rejects.toThrow(
        'UNAUTHORIZED',
      )
    })

    it('ditolak untuk role bukan admin', async () => {
      await expect(
        runWithSession(asCoachA, () => createProgram({ name: 'Renang', kind: 'SPORT' })),
      ).rejects.toThrow('FORBIDDEN')
    })

    it('ditolak untuk owner tanpa konteks tenant', async () => {
      await expect(
        runWithSession(asOwner, () => createProgram({ name: 'Renang', kind: 'SPORT' })),
      ).rejects.toThrow('FORBIDDEN')
    })

    it('ditolak saat tenant berstatus expired', async () => {
      await db.tenant.create({
        data: { id: 'tenant-expired', name: 'Expired', slug: 'expired', status: 'EXPIRED' },
      })
      const asExpiredAdmin: SessionUser = {
        id: 'ae',
        role: 'ADMIN',
        tenantId: 'tenant-expired',
      }

      await expect(
        runWithSession(asExpiredAdmin, () => createProgram({ name: 'Renang', kind: 'SPORT' })),
      ).rejects.toThrow('TENANT_READ_ONLY')
      expect(await db.program.count()).toBe(0)
    })
  })

  describe('addLevel', () => {
    it('menambah level ke program milik tenant sendiri', async () => {
      const program = await makeProgram('tenant-a')

      const level = await runWithSession(asAdminA, () => addLevel(program.id, 'Pemula 1', 1))

      expect(level.programId).toBe(program.id)
      expect(level.name).toBe('Pemula 1')
      expect(level.order).toBe(1)
    })

    it('admin tidak bisa menambah level ke program tenant lain', async () => {
      const program = await makeProgram('tenant-b')

      await expect(
        runWithSession(asAdminA, () => addLevel(program.id, 'Pemula 1', 1)),
      ).rejects.toThrow('FORBIDDEN')
    })

    it('ditolak saat tenant berstatus suspended', async () => {
      await db.tenant.create({
        data: { id: 'tenant-suspended', name: 'Suspended', slug: 'suspended', status: 'SUSPENDED' },
      })
      const program = await makeProgram('tenant-suspended')
      const asSuspendedAdmin: SessionUser = {
        id: 'as',
        role: 'ADMIN',
        tenantId: 'tenant-suspended',
      }

      await expect(
        runWithSession(asSuspendedAdmin, () => addLevel(program.id, 'Pemula 1', 1)),
      ).rejects.toThrow('TENANT_READ_ONLY')
      expect(await db.level.count()).toBe(0)
    })
  })

  describe('addChecklistItem', () => {
    it('menambah checklist item ke level yang benar', async () => {
      const program = await makeProgram('tenant-a')
      const level = await db.level.create({
        data: { programId: program.id, name: 'Pemula 1', order: 1 },
      })

      const item = await runWithSession(asAdminA, () =>
        addChecklistItem(program.id, level.id, 'Gaya bebas', 1),
      )

      expect(item.programId).toBe(program.id)
      expect(item.levelId).toBe(level.id)
      expect(item.name).toBe('Gaya bebas')
      expect(item.order).toBe(1)
    })

    it('menolak level yang bukan milik program yang diberikan', async () => {
      const programA = await makeProgram('tenant-a', 'Renang')
      const programB = await makeProgram('tenant-a', 'Piano')
      const levelB = await db.level.create({
        data: { programId: programB.id, name: 'Grade 1', order: 1 },
      })

      await expect(
        runWithSession(asAdminA, () =>
          addChecklistItem(programA.id, levelB.id, 'Skala C Major', 1),
        ),
      ).rejects.toThrow('LEVEL_PROGRAM_MISMATCH')
      expect(await db.checklistItem.count()).toBe(0)
    })

    it('ditolak untuk program tenant lain', async () => {
      const programB = await makeProgram('tenant-b')
      const levelB = await db.level.create({
        data: { programId: programB.id, name: 'Grade 1', order: 1 },
      })

      await expect(
        runWithSession(asAdminA, () =>
          addChecklistItem(programB.id, levelB.id, 'Skala C Major', 1),
        ),
      ).rejects.toThrow('FORBIDDEN')
    })
  })

  describe('createKelas', () => {
    it('membuat kelas pada program milik tenant sendiri', async () => {
      const program = await makeProgram('tenant-a')

      const kelas = await runWithSession(asAdminA, () =>
        createKelas({ programId: program.id, name: 'Senin Pagi' }),
      )

      expect(kelas.programId).toBe(program.id)
      expect(kelas.tenantId).toBe('tenant-a')
      expect(kelas.name).toBe('Senin Pagi')
    })

    it('ditolak untuk program tenant lain', async () => {
      const programB = await makeProgram('tenant-b')

      await expect(
        runWithSession(asAdminA, () => createKelas({ programId: programB.id, name: 'Senin Pagi' })),
      ).rejects.toThrow('FORBIDDEN')
    })
  })

  describe('enrollStudent', () => {
    it('mendaftarkan murid ke kelas milik tenant sendiri', async () => {
      const program = await makeProgram('tenant-a')
      const kelas = await makeKelas('tenant-a', program.id)
      const student = await makeStudent('tenant-a')

      const enrollment = await runWithSession(asAdminA, () =>
        enrollStudent(kelas.id, student.id),
      )

      expect(enrollment.kelasId).toBe(kelas.id)
      expect(enrollment.studentId).toBe(student.id)
    })

    it('menolak pendaftaran ganda untuk pasangan kelas dan murid yang sama', async () => {
      const program = await makeProgram('tenant-a')
      const kelas = await makeKelas('tenant-a', program.id)
      const student = await makeStudent('tenant-a')

      await runWithSession(asAdminA, () => enrollStudent(kelas.id, student.id))

      await expect(
        runWithSession(asAdminA, () => enrollStudent(kelas.id, student.id)),
      ).rejects.toThrow('DUPLICATE_ENROLLMENT')
      expect(await db.enrollment.count({ where: { kelasId: kelas.id } })).toBe(1)
    })

    it('ditolak untuk kelas tenant lain', async () => {
      const programB = await makeProgram('tenant-b')
      const kelasB = await makeKelas('tenant-b', programB.id)
      const studentA = await makeStudent('tenant-a')

      await expect(
        runWithSession(asAdminA, () => enrollStudent(kelasB.id, studentA.id)),
      ).rejects.toThrow('FORBIDDEN')
    })

    it('menolak murid yang berasal dari tenant lain', async () => {
      const programA = await makeProgram('tenant-a')
      const kelasA = await makeKelas('tenant-a', programA.id)
      const studentB = await makeStudent('tenant-b')

      await expect(
        runWithSession(asAdminA, () => enrollStudent(kelasA.id, studentB.id)),
      ).rejects.toThrow('TENANT_MISMATCH')
      expect(await db.enrollment.count()).toBe(0)
    })
  })
})
