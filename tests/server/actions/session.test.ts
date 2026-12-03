import type { ClassSession, Kelas, Student } from '@prisma/client'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { runWithSession, type SessionUser } from '@/lib/auth/session'
import { db } from '@/lib/db'
import {
  createSession,
  getSessionRoster,
  listSessions,
  listSessionSetup,
} from '@/server/actions/session'

const asAdminA: SessionUser = { id: 'a1', role: 'ADMIN', tenantId: 'tenant-a' }
const asCoachA: SessionUser = { id: 'c1', role: 'COACH', tenantId: 'tenant-a' }
const asParentA: SessionUser = { id: 'p1', role: 'PARENT', tenantId: 'tenant-a' }
const asOwner: SessionUser = { id: 'o1', role: 'OWNER', tenantId: null }

const heldAt = new Date('2026-11-27T09:00:00.000Z')

async function makeKelas(tenantId: string, id = 'kelas-1'): Promise<Kelas> {
  const program = await db.program.create({ data: { tenantId, name: 'Renang', kind: 'SPORT' } })
  return db.kelas.create({
    data: { id, tenantId, programId: program.id, name: 'Senin Pagi' },
  })
}

async function makeStudent(id: string, tenantId = 'tenant-a'): Promise<Student> {
  return db.student.create({ data: { id, tenantId, name: id } })
}

async function makeSession(kelasId: string, id = 'session-1'): Promise<ClassSession> {
  return db.classSession.create({ data: { id, kelasId, coachId: 'c1', heldAt } })
}

describe('sesi latihan dan roster murid dari enrollment', () => {
  beforeEach(async () => {
    // Child -> parent: session/enrollment reference kelas and student.
    // Full cascade order so leftovers from other suites never trip FKs.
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

    // Coach users required by the coachId validation in createSession.
    await db.user.createMany({
      data: [
        { id: 'c1', email: 'c1@les.test', role: 'COACH', tenantId: 'tenant-a' },
        { id: 'cb', email: 'cb@les.test', role: 'COACH', tenantId: 'tenant-b' },
        { id: 'a1', email: 'a1@les.test', role: 'ADMIN', tenantId: 'tenant-a' },
      ],
    })
  })

  afterAll(async () => {
    await db.$disconnect()
  })

  describe('getSessionRoster', () => {
    it('roster berasal dari enrollment, bukan daftar manual', async () => {
      const kelas = await makeKelas('tenant-a')
      await makeStudent('student-1')
      await makeStudent('student-2')
      await makeStudent('student-3') // not enrolled
      await db.enrollment.createMany({
        data: [
          { kelasId: kelas.id, studentId: 'student-1' },
          { kelasId: kelas.id, studentId: 'student-2' },
        ],
      })
      await makeSession(kelas.id)

      const roster = await runWithSession(asCoachA, () => getSessionRoster('session-1'))

      expect(roster.map((s) => s.id)).toEqual(['student-1', 'student-2'])
    })

    it('hanya mengembalikan murid tenant yang bersangkutan', async () => {
      const kelas = await makeKelas('tenant-a')
      await makeStudent('student-1', 'tenant-a')
      await makeStudent('student-b', 'tenant-b')
      await db.enrollment.createMany({
        data: [
          { kelasId: kelas.id, studentId: 'student-1' },
          { kelasId: kelas.id, studentId: 'student-b' },
        ],
      })
      await makeSession(kelas.id)

      const roster = await runWithSession(asCoachA, () => getSessionRoster('session-1'))

      expect(roster.map((s) => s.id)).toEqual(['student-1'])
    })

    it('menolak sesi milik tenant lain', async () => {
      const kelasB = await makeKelas('tenant-b', 'kelas-b')
      await makeSession(kelasB.id, 'session-b')

      await expect(
        runWithSession(asCoachA, () => getSessionRoster('session-b')),
      ).rejects.toThrow('FORBIDDEN')
    })

    it('ditolak tanpa sesi aktif', async () => {
      await expect(getSessionRoster('session-1')).rejects.toThrow('UNAUTHORIZED')
    })
  })

  describe('createSession', () => {
    it('membuat sesi untuk kelas milik tenant sendiri', async () => {
      const kelas = await makeKelas('tenant-a')

      const session = await runWithSession(asCoachA, () =>
        createSession(kelas.id, 'c1', heldAt),
      )

      expect(session.kelasId).toBe(kelas.id)
      expect(session.coachId).toBe('c1')
      expect(session.heldAt).toEqual(heldAt)
    })

    it('admin juga bisa membuat sesi dengan coach tenant sendiri', async () => {
      const kelas = await makeKelas('tenant-a')

      const session = await runWithSession(asAdminA, () =>
        createSession(kelas.id, 'c1', heldAt),
      )

      expect(session.kelasId).toBe(kelas.id)
    })

    it('ditolak tanpa sesi aktif', async () => {
      const kelas = await makeKelas('tenant-a')

      await expect(createSession(kelas.id, 'c1', heldAt)).rejects.toThrow('UNAUTHORIZED')
    })

    it('ditolak untuk role yang tidak diizinkan', async () => {
      const kelas = await makeKelas('tenant-a')

      await expect(
        runWithSession(asParentA, () => createSession(kelas.id, 'p1', heldAt)),
      ).rejects.toThrow('FORBIDDEN')
    })

    it('ditolak untuk kelas tenant lain', async () => {
      const kelasB = await makeKelas('tenant-b', 'kelas-b')

      await expect(
        runWithSession(asCoachA, () => createSession(kelasB.id, 'c1', heldAt)),
      ).rejects.toThrow('FORBIDDEN')
      expect(await db.classSession.count()).toBe(0)
    })

    it('ditolak saat tenant berstatus expired', async () => {
      await db.tenant.create({
        data: { id: 'tenant-expired', name: 'Expired', slug: 'expired', status: 'EXPIRED' },
      })
      await db.user.create({
        data: { id: 'ce', email: 'ce@les.test', role: 'COACH', tenantId: 'tenant-expired' },
      })
      const kelas = await makeKelas('tenant-expired', 'kelas-expired')
      const asExpiredCoach: SessionUser = {
        id: 'ce',
        role: 'COACH',
        tenantId: 'tenant-expired',
      }

      await expect(
        runWithSession(asExpiredCoach, () => createSession(kelas.id, 'ce', heldAt)),
      ).rejects.toThrow('TENANT_READ_ONLY')
      expect(await db.classSession.count()).toBe(0)
    })

    it('ditolak untuk owner tanpa konteks tenant', async () => {
      const kelas = await makeKelas('tenant-a')

      await expect(
        runWithSession(asOwner, () => createSession(kelas.id, 'o1', heldAt)),
      ).rejects.toThrow('FORBIDDEN')
    })

    it('ditolak saat coachId bukan user COACH di tenant kelas', async () => {
      const kelas = await makeKelas('tenant-a')

      // a1 exists but has role ADMIN, not COACH.
      await expect(
        runWithSession(asCoachA, () => createSession(kelas.id, 'a1', heldAt)),
      ).rejects.toThrow('FORBIDDEN')
      expect(await db.classSession.count()).toBe(0)
    })

    it('ditolak saat coachId milik tenant lain', async () => {
      const kelas = await makeKelas('tenant-a')

      // cb is a COACH but belongs to tenant-b.
      await expect(
        runWithSession(asCoachA, () => createSession(kelas.id, 'cb', heldAt)),
      ).rejects.toThrow('FORBIDDEN')
      expect(await db.classSession.count()).toBe(0)
    })

    it('ditolak saat coachId tidak ada di database', async () => {
      const kelas = await makeKelas('tenant-a')

      await expect(
        runWithSession(asCoachA, () => createSession(kelas.id, 'ghost-coach', heldAt)),
      ).rejects.toThrow('FORBIDDEN')
      expect(await db.classSession.count()).toBe(0)
    })
  })

  describe('listSessions', () => {
    it('hanya mengembalikan sesi tenant sendiri beserta nama kelas dan program', async () => {
      const kelasA = await makeKelas('tenant-a')
      const kelasB = await makeKelas('tenant-b', 'kelas-b')
      await makeSession(kelasA.id, 'session-a')
      await makeSession(kelasB.id, 'session-b')

      const sessions = await runWithSession(asAdminA, () => listSessions())

      expect(sessions.map((s) => s.id)).toEqual(['session-a'])
      expect(sessions[0]).toMatchObject({
        kelasId: kelasA.id,
        kelasName: 'Senin Pagi',
        programName: 'Renang',
        coachId: 'c1',
      })
    })

    it('coach hanya melihat sesi yang dipimpinnya', async () => {
      const kelas = await makeKelas('tenant-a')
      await db.user.create({
        data: { id: 'c2', email: 'c2@les.test', role: 'COACH', tenantId: 'tenant-a' },
      })
      await makeSession(kelas.id, 'session-c1')
      await db.classSession.create({
        data: {
          id: 'session-c2',
          kelasId: kelas.id,
          coachId: 'c2',
          heldAt: new Date('2026-11-28T09:00:00.000Z'),
        },
      })

      const coachSessions = await runWithSession(asCoachA, () => listSessions())
      expect(coachSessions.map((s) => s.id)).toEqual(['session-c1'])

      const adminSessions = await runWithSession(asAdminA, () => listSessions())
      expect(adminSessions.map((s) => s.id)).toEqual(['session-c2', 'session-c1'])
    })

    it('diurutkan berdasarkan heldAt descending', async () => {
      const kelas = await makeKelas('tenant-a')
      await makeSession(kelas.id, 'session-lama')
      await db.classSession.create({
        data: {
          id: 'session-baru',
          kelasId: kelas.id,
          coachId: 'c1',
          heldAt: new Date('2026-12-01T09:00:00.000Z'),
        },
      })

      const sessions = await runWithSession(asAdminA, () => listSessions())
      expect(sessions.map((s) => s.id)).toEqual(['session-baru', 'session-lama'])
    })

    it('ditolak tanpa sesi aktif dan untuk owner', async () => {
      await expect(listSessions()).rejects.toThrow('UNAUTHORIZED')
      await expect(runWithSession(asOwner, () => listSessions())).rejects.toThrow('FORBIDDEN')
    })
  })

  describe('listSessionSetup', () => {
    it('hanya kelas dan COACH milik tenant sendiri', async () => {
      await makeKelas('tenant-a')
      await makeKelas('tenant-b', 'kelas-b')
      await db.user.create({
        data: { id: 'cb2', email: 'cb2@les.test', role: 'COACH', tenantId: 'tenant-b' },
      })

      const setup = await runWithSession(asAdminA, () => listSessionSetup())

      expect(setup.kelas).toEqual([{ id: 'kelas-1', name: 'Senin Pagi' }])
      expect(setup.coaches).toEqual([{ id: 'c1', email: 'c1@les.test' }])
      expect(setup.coaches.every((coach) => !('passwordHash' in coach))).toBe(true)
    })

    it('ditolak tanpa sesi aktif', async () => {
      await expect(listSessionSetup()).rejects.toThrow('UNAUTHORIZED')
    })
  })
})
