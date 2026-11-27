import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../../src/lib/db'

describe('skema tenant, plan, user, dan role', () => {
  beforeEach(async () => {
    await db.user.deleteMany()
    await db.tenant.deleteMany()
    await db.plan.deleteMany()
  })

  afterAll(async () => {
    await db.$disconnect()
  })

  it('membuat tenant TRIAL dan user ADMIN yang terhubung', async () => {
    const tenant = await db.tenant.create({ data: { name: 'Les Bintang', slug: 'les-bintang' } })
    const user = await db.user.create({ data: { email: 'admin@bintang.test', role: 'ADMIN', tenantId: tenant.id } })
    expect(tenant.status).toBe('TRIAL')
    expect(user.tenantId).toBe(tenant.id)
  })

  it('menghubungkan tenant ke plan beserta kuota dan tanggal berakhir', async () => {
    const plan = await db.plan.create({
      data: { name: 'Pro', maxStudents: 200, maxCoaches: 20 },
    })
    const expiresAt = new Date('2027-01-01T00:00:00.000Z')
    const tenant = await db.tenant.create({
      data: {
        name: 'Les Bintang',
        slug: 'les-bintang-pro',
        planId: plan.id,
        expiresAt,
        status: 'ACTIVE',
      },
    })

    const withPlan = await db.tenant.findUnique({
      where: { id: tenant.id },
      include: { plan: true },
    })

    expect(withPlan?.plan?.maxStudents).toBe(200)
    expect(withPlan?.plan?.maxCoaches).toBe(20)
    expect(withPlan?.expiresAt).toEqual(expiresAt)
    expect(withPlan?.status).toBe('ACTIVE')
  })

  it('mengizinkan OWNER tanpa tenant', async () => {
    const owner = await db.user.create({
      data: { email: 'owner@platform.test', role: 'OWNER' },
    })

    expect(owner.tenantId).toBeNull()
    expect(owner.role).toBe('OWNER')
  })
})
