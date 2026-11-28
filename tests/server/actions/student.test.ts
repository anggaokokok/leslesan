import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { runWithSession, type SessionUser } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { createStudent, deleteStudent, listStudents, updateStudent } from '@/server/actions/student'

const asAdminA: SessionUser = { id: 'a1', role: 'ADMIN', tenantId: 'tenant-a' }
const asCoachA: SessionUser = { id: 'c1', role: 'COACH', tenantId: 'tenant-a' }
const asOwner: SessionUser = { id: 'o1', role: 'OWNER', tenantId: null }

describe('crud murid oleh admin', () => {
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

    // assertAdminWrite/requireTenant need real tenant rows (null tenant throws).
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

  describe('createStudent', () => {
    it('membuat murid dengan tenantId dari sesi admin', async () => {
      const student = await runWithSession(asAdminA, () => createStudent({ name: 'Budi' }))

      expect(student.name).toBe('Budi')
      expect(student.tenantId).toBe('tenant-a')
      expect(student.parentId).toBeNull()
    })

    it('menolak parentId milik tenant lain', async () => {
      await db.user.create({
        data: {
          id: 'parent-b',
          email: 'parent-b@les.test',
          role: 'PARENT',
          tenantId: 'tenant-b',
        },
      })

      await expect(
        runWithSession(asAdminA, () =>
          createStudent({ name: 'Budi', parentId: 'parent-b' }),
        ),
      ).rejects.toThrow('FORBIDDEN')
      expect(await db.student.count()).toBe(0)
    })

    it('ditolak tanpa sesi aktif', async () => {
      await expect(createStudent({ name: 'Budi' })).rejects.toThrow('UNAUTHORIZED')
    })

    it('ditolak untuk role bukan admin', async () => {
      await expect(
        runWithSession(asCoachA, () => createStudent({ name: 'Budi' })),
      ).rejects.toThrow('FORBIDDEN')
    })

    it('ditolak untuk owner tanpa konteks tenant', async () => {
      await expect(
        runWithSession(asOwner, () => createStudent({ name: 'Budi' })),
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
        runWithSession(asExpiredAdmin, () => createStudent({ name: 'Budi' })),
      ).rejects.toThrow('TENANT_READ_ONLY')
      expect(await db.student.count()).toBe(0)
    })
  })

  describe('updateStudent', () => {
    it('mengubah nama murid milik tenant sendiri', async () => {
      const student = await db.student.create({
        data: { tenantId: 'tenant-a', name: 'Budi' },
      })

      const updated = await runWithSession(asAdminA, () =>
        updateStudent({ id: student.id, name: 'Budi Santoso' }),
      )

      expect(updated.id).toBe(student.id)
      expect(updated.name).toBe('Budi Santoso')
      expect(updated.tenantId).toBe('tenant-a')
    })

    it('menetapkan dan mengosongkan parentId pada murid sendiri', async () => {
      const parent = await db.user.create({
        data: {
          id: 'parent-a',
          email: 'parent-a@les.test',
          role: 'PARENT',
          tenantId: 'tenant-a',
        },
      })
      const student = await db.student.create({
        data: { tenantId: 'tenant-a', name: 'Ayu' },
      })

      const withParent = await runWithSession(asAdminA, () =>
        updateStudent({ id: student.id, name: 'Ayu', parentId: parent.id }),
      )
      expect(withParent.parentId).toBe(parent.id)

      const cleared = await runWithSession(asAdminA, () =>
        updateStudent({ id: student.id, name: 'Ayu', parentId: null }),
      )
      expect(cleared.parentId).toBeNull()
    })

    it('menolak update murid milik tenant lain', async () => {
      const studentB = await db.student.create({
        data: { tenantId: 'tenant-b', name: 'Bela' },
      })

      await expect(
        runWithSession(asAdminA, () =>
          updateStudent({ id: studentB.id, name: 'Hacked' }),
        ),
      ).rejects.toThrow('FORBIDDEN')
      const still = await db.student.findUniqueOrThrow({ where: { id: studentB.id } })
      expect(still.name).toBe('Bela')
    })

    it('ditolak untuk role bukan admin', async () => {
      const student = await db.student.create({
        data: { tenantId: 'tenant-a', name: 'Budi' },
      })

      await expect(
        runWithSession(asCoachA, () =>
          updateStudent({ id: student.id, name: 'Coach Edit' }),
        ),
      ).rejects.toThrow('FORBIDDEN')
    })

    it('ditolak tanpa sesi aktif', async () => {
      await expect(updateStudent({ id: 's1', name: 'X' })).rejects.toThrow('UNAUTHORIZED')
    })

    it('melempar STUDENT_NOT_FOUND untuk id yang tidak ada', async () => {
      await expect(
        runWithSession(asAdminA, () =>
          updateStudent({ id: 'missing-student', name: 'X' }),
        ),
      ).rejects.toThrow('STUDENT_NOT_FOUND')
    })
  })

  describe('deleteStudent', () => {
    it('menghapus murid milik tenant sendiri', async () => {
      const student = await db.student.create({
        data: { tenantId: 'tenant-a', name: 'Budi' },
      })

      const deleted = await runWithSession(asAdminA, () =>
        deleteStudent({ id: student.id }),
      )

      expect(deleted.id).toBe(student.id)
      expect(await db.student.findUnique({ where: { id: student.id } })).toBeNull()
    })

    it('menolak delete murid milik tenant lain', async () => {
      const studentB = await db.student.create({
        data: { tenantId: 'tenant-b', name: 'Bela' },
      })

      await expect(
        runWithSession(asAdminA, () => deleteStudent({ id: studentB.id })),
      ).rejects.toThrow('FORBIDDEN')
      expect(await db.student.findUnique({ where: { id: studentB.id } })).not.toBeNull()
    })

    it('ditolak untuk role bukan admin', async () => {
      const student = await db.student.create({
        data: { tenantId: 'tenant-a', name: 'Budi' },
      })

      await expect(
        runWithSession(asCoachA, () => deleteStudent({ id: student.id })),
      ).rejects.toThrow('FORBIDDEN')
      expect(await db.student.findUnique({ where: { id: student.id } })).not.toBeNull()
    })

    it('ditolak tanpa sesi aktif', async () => {
      await expect(deleteStudent({ id: 's1' })).rejects.toThrow('UNAUTHORIZED')
    })

    it('menolak hapus saat masih punya enrollment (FK RESTRICT)', async () => {
      const program = await db.program.create({
        data: { tenantId: 'tenant-a', name: 'Renang', kind: 'SPORT' },
      })
      const kelas = await db.kelas.create({
        data: { tenantId: 'tenant-a', programId: program.id, name: 'Senin' },
      })
      const student = await db.student.create({
        data: { tenantId: 'tenant-a', name: 'Budi' },
      })
      await db.enrollment.create({
        data: { kelasId: kelas.id, studentId: student.id },
      })

      await expect(
        runWithSession(asAdminA, () => deleteStudent({ id: student.id })),
      ).rejects.toThrow('STUDENT_IN_USE')
      expect(await db.student.findUnique({ where: { id: student.id } })).not.toBeNull()
    })

    it('membersihkan riwayat assessment dan progress saat delete', async () => {
      const program = await db.program.create({
        data: { tenantId: 'tenant-a', name: 'Renang', kind: 'SPORT' },
      })
      const level = await db.level.create({
        data: { programId: program.id, name: 'Pemula', order: 1 },
      })
      const student = await db.student.create({
        data: { tenantId: 'tenant-a', name: 'Budi' },
      })
      await db.assessmentEvent.create({
        data: {
          kind: 'POINTS',
          studentId: student.id,
          actorId: 'c1',
          payload: { points: 10 },
          policyVersion: 1,
        },
      })
      await db.levelProgress.create({
        data: {
          studentId: student.id,
          currentLevelId: level.id,
        },
      })

      await runWithSession(asAdminA, () => deleteStudent({ id: student.id }))

      expect(await db.assessmentEvent.count({ where: { studentId: student.id } })).toBe(0)
      expect(await db.levelProgress.count({ where: { studentId: student.id } })).toBe(0)
      expect(await db.student.findUnique({ where: { id: student.id } })).toBeNull()
    })
  })

  describe('listStudents', () => {
    it('hanya mengembalikan murid milik tenant sendiri', async () => {
      await db.student.create({ data: { tenantId: 'tenant-a', name: 'Ayu' } })
      await db.student.create({ data: { tenantId: 'tenant-b', name: 'Bela' } })

      const students = await runWithSession(asAdminA, () => listStudents())

      expect(students.map((student) => student.name)).toEqual(['Ayu'])
    })

    it('ditolak tanpa sesi aktif', async () => {
      await expect(listStudents()).rejects.toThrow('UNAUTHORIZED')
    })

    it('ditolak untuk owner tanpa konteks tenant', async () => {
      await expect(runWithSession(asOwner, () => listStudents())).rejects.toThrow('FORBIDDEN')
    })
  })
})
