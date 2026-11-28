import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { runWithSession, type SessionUser } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { assignPlan, createTenant, listTenants, setTenantStatus } from '@/server/actions/tenant'

const asOwner: SessionUser = { id: 'o1', role: 'OWNER', tenantId: null }
const asAdmin: SessionUser = { id: 'a1', role: 'ADMIN', tenantId: 'tenant-a' }

describe('konsol owner — action tenant', () => {
  beforeEach(async () => {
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
    await db.plan.deleteMany()
  })

  afterAll(async () => {
    await db.$disconnect()
  })

  it('owner melihat semua tenant', async () => {
    await db.tenant.create({ data: { name: 'Les A', slug: 'les-a' } })
    await db.tenant.create({ data: { name: 'Les B', slug: 'les-b' } })

    const tenants = await runWithSession(asOwner, () => listTenants())

    expect(tenants.length).toBeGreaterThan(1)
  })

  it('admin ditolak saat memanggil listTenants', async () => {
    await expect(runWithSession(asAdmin, () => listTenants())).rejects.toThrow('FORBIDDEN')
  })

  it('listTenants ditolak tanpa sesi aktif', async () => {
    await expect(listTenants()).rejects.toThrow('UNAUTHORIZED')
  })

  it('createTenant membuat tenant baru dengan status TRIAL', async () => {
    const tenant = await runWithSession(asOwner, () =>
      createTenant({ name: 'Les Baru', slug: 'les-baru' }),
    )

    expect(tenant.name).toBe('Les Baru')
    expect(tenant.slug).toBe('les-baru')
    expect(tenant.status).toBe('TRIAL')
  })

  it('createTenant ditolak untuk non-owner', async () => {
    await expect(
      runWithSession(asAdmin, () => createTenant({ name: 'Les Admin', slug: 'les-admin' })),
    ).rejects.toThrow('FORBIDDEN')
  })

  it('setTenantStatus mengubah status tenant', async () => {
    const tenant = await db.tenant.create({ data: { name: 'Les C', slug: 'les-c' } })

    const updated = await runWithSession(asOwner, () => setTenantStatus(tenant.id, 'ACTIVE'))

    expect(updated.id).toBe(tenant.id)
    expect(updated.status).toBe('ACTIVE')
  })

  it('setTenantStatus ditolak untuk non-owner', async () => {
    const tenant = await db.tenant.create({ data: { name: 'Les D', slug: 'les-d' } })

    await expect(
      runWithSession(asAdmin, () => setTenantStatus(tenant.id, 'ACTIVE')),
    ).rejects.toThrow('FORBIDDEN')
  })

  it('assignPlan menetapkan paket dan tanggal berakhir', async () => {
    const tenant = await db.tenant.create({ data: { name: 'Les E', slug: 'les-e' } })
    const plan = await db.plan.create({
      data: { name: 'Pro', maxStudents: 200, maxCoaches: 20 },
    })
    const expiresAt = new Date('2027-01-01T00:00:00.000Z')

    const updated = await runWithSession(asOwner, () =>
      assignPlan(tenant.id, plan.id, expiresAt),
    )

    expect(updated.planId).toBe(plan.id)
    expect(updated.expiresAt).toEqual(expiresAt)
  })

  it('assignPlan ditolak untuk non-owner', async () => {
    const tenant = await db.tenant.create({ data: { name: 'Les F', slug: 'les-f' } })
    const plan = await db.plan.create({
      data: { name: 'Basic', maxStudents: 50, maxCoaches: 5 },
    })

    await expect(
      runWithSession(asAdmin, () => assignPlan(tenant.id, plan.id, new Date())),
    ).rejects.toThrow('FORBIDDEN')
  })
})
