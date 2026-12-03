import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { verifyPassword } from '@/lib/auth/password'
import { runWithSession, type SessionUser } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { createStudent } from '@/server/actions/student'
import { createUser, listTenantUsers } from '@/server/actions/user'

const asAdminA: SessionUser = { id: 'a1', role: 'ADMIN', tenantId: 'tenant-a' }
const asCoachA: SessionUser = { id: 'c1', role: 'COACH', tenantId: 'tenant-a' }
const asOwner: SessionUser = { id: 'o1', role: 'OWNER', tenantId: null }

const PASSWORD = 'PasswordYangCukupPanjang123'

/** Capture a rejected action's Error so its message can be inspected. */
async function captureError(fn: () => Promise<unknown>): Promise<Error> {
  try {
    await fn()
  } catch (error: unknown) {
    if (error instanceof Error) {
      return error
    }
    throw error
  }
  throw new Error('expected the action to throw')
}

describe('provisioning akun pelatih dan wali', () => {
  beforeEach(async () => {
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

    await db.tenant.createMany({
      data: [
        { id: 'tenant-a', name: 'Tenant A', slug: 'tenant-a', status: 'ACTIVE' },
        { id: 'tenant-b', name: 'Tenant B', slug: 'tenant-b', status: 'ACTIVE' },
        { id: 'tenant-expired', name: 'Expired', slug: 'tenant-expired', status: 'EXPIRED' },
      ],
    })
    await db.user.create({
      data: { id: 'a1', email: 'a1@les.test', role: 'ADMIN', tenantId: 'tenant-a' },
    })
  })

  afterAll(async () => {
    await db.$disconnect()
  })

  describe('createUser', () => {
    it('membuat COACH dengan tenantId dari sesi dan password terverifikasi', async () => {
      const created = await runWithSession(asAdminA, () =>
        createUser({ email: '  Coach.Baru@Les.test  ', password: PASSWORD, role: 'COACH' }),
      )

      expect(created.email).toBe('coach.baru@les.test')
      expect(created.role).toBe('COACH')
      expect('tenantId' in created).toBe(false)

      const stored = await db.user.findUniqueOrThrow({ where: { id: created.id } })
      expect(stored.tenantId).toBe('tenant-a')
      expect(stored.passwordHash).not.toBeNull()
      expect(await verifyPassword(PASSWORD, stored.passwordHash ?? '')).toBe(true)
    })

    it('membuat PARENT yang bisa dipakai sebagai parentId murid', async () => {
      const parent = await runWithSession(asAdminA, () =>
        createUser({ email: 'wali@les.test', password: PASSWORD, role: 'PARENT' }),
      )
      expect(parent.role).toBe('PARENT')

      const student = await runWithSession(asAdminA, () =>
        createStudent({ name: 'Anak Wali', parentId: parent.id }),
      )
      expect(student.parentId).toBe(parent.id)
    })

    it('menolak role OWNER dan ADMIN (VALIDATION_ERROR)', async () => {
      for (const role of ['OWNER', 'ADMIN']) {
        const error = await captureError(() =>
          runWithSession(asAdminA, () =>
            createUser({ email: `eskalasi-${role}@les.test`, password: PASSWORD, role }),
          ),
        )
        expect(error.message).toContain('VALIDATION_ERROR')
      }
      expect(await db.user.count()).toBe(1) // only the seeded admin
    })

    it('menolak password kurang dari 12 karakter', async () => {
      const error = await captureError(() =>
        runWithSession(asAdminA, () =>
          createUser({ email: 'pendek@les.test', password: 'pendek', role: 'COACH' }),
        ),
      )
      expect(error.message).toContain('VALIDATION_ERROR')
      expect(await db.user.count()).toBe(1)
    })

    it('EMAIL_TAKEN generik untuk duplikat lintas tenant', async () => {
      await db.user.create({
        data: {
          email: 'sudah@les.test',
          role: 'COACH',
          tenantId: 'tenant-b',
        },
      })
      const error = await captureError(() =>
        runWithSession(asAdminA, () =>
          createUser({ email: 'SUDAH@les.test', password: PASSWORD, role: 'COACH' }),
        ),
      )
      expect(error.message).toContain('EMAIL_TAKEN')
      // Anti-enumeration: the error never reveals which tenant owns the email.
      expect(error.message).not.toContain('tenant-b')
      expect(error.message).not.toContain('tenant-a')
      expect(await db.user.count()).toBe(2)
    })

    it('ditolak tanpa sesi aktif', async () => {
      await expect(
        createUser({ email: 'anon@les.test', password: PASSWORD, role: 'COACH' }),
      ).rejects.toThrow('UNAUTHORIZED')
    })

    it('ditolak untuk peran bukan admin', async () => {
      await expect(
        runWithSession(asCoachA, () =>
          createUser({ email: 'coach-write@les.test', password: PASSWORD, role: 'COACH' }),
        ),
      ).rejects.toThrow('FORBIDDEN')
    })

    it('ditolak untuk owner tanpa konteks tenant', async () => {
      await expect(
        runWithSession(asOwner, () =>
          createUser({ email: 'owner@les.test', password: PASSWORD, role: 'COACH' }),
        ),
      ).rejects.toThrow('FORBIDDEN')
    })

    it('ditolak saat tenant berstatus expired', async () => {
      const asExpiredAdmin: SessionUser = {
        id: 'expired-admin',
        role: 'ADMIN',
        tenantId: 'tenant-expired',
      }
      await expect(
        runWithSession(asExpiredAdmin, () =>
          createUser({ email: 'expired@les.test', password: PASSWORD, role: 'COACH' }),
        ),
      ).rejects.toThrow('TENANT_READ_ONLY')
    })
  })

  describe('listTenantUsers', () => {
    it('hanya mengembalikan user tenant sendiri dan tanpa passwordHash', async () => {
      await runWithSession(asAdminA, () =>
        createUser({ email: 'coach-a@les.test', password: PASSWORD, role: 'COACH' }),
      )
      await runWithSession(asAdminA, () =>
        createUser({ email: 'wali-a@les.test', password: PASSWORD, role: 'PARENT' }),
      )
      await db.user.create({
        data: { email: 'coach-b@les.test', role: 'COACH', tenantId: 'tenant-b' },
      })
      await db.user.create({
        data: { email: 'owner@les.test', role: 'OWNER', tenantId: null },
      })

      const users = await runWithSession(asAdminA, () => listTenantUsers())

      expect(users.map((user) => user.email)).toEqual(['coach-a@les.test', 'wali-a@les.test'])
      expect(users.every((user) => user.role === 'COACH' || user.role === 'PARENT')).toBe(true)
      expect(users.every((user) => !('passwordHash' in user))).toBe(true)
    })

    it('ditolak tanpa sesi aktif', async () => {
      await expect(listTenantUsers()).rejects.toThrow('UNAUTHORIZED')
    })
  })
})
