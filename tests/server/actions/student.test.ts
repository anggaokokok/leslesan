import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { runWithSession, type SessionUser } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { createStudent, listStudents } from '@/server/actions/student'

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
