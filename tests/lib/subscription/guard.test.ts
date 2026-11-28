import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { assertTenantWritable, SubscriptionError } from '@/lib/subscription/guard'

describe('assertTenantWritable', () => {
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

    await db.tenant.create({
      data: { id: 'tenant-expired', name: 'Expired', slug: 'expired', status: 'EXPIRED' },
    })
    await db.tenant.create({
      data: { id: 'tenant-suspended', name: 'Suspended', slug: 'suspended', status: 'SUSPENDED' },
    })
    await db.tenant.create({
      data: { id: 'tenant-active', name: 'Active', slug: 'active', status: 'ACTIVE' },
    })
    await db.tenant.create({
      data: { id: 'tenant-trial', name: 'Trial', slug: 'trial', status: 'TRIAL' },
    })
  })

  afterAll(async () => {
    await db.$disconnect()
  })

  it('menolak input saat tenant expired', async () => {
    await expect(assertTenantWritable('tenant-expired')).rejects.toThrow('TENANT_READ_ONLY')
  })

  it('menolak input saat tenant suspended', async () => {
    await expect(assertTenantWritable('tenant-suspended')).rejects.toThrow('TENANT_READ_ONLY')
  })

  it('mengizinkan input saat tenant aktif', async () => {
    await expect(assertTenantWritable('tenant-active')).resolves.toBeUndefined()
  })

  it('mengizinkan input saat tenant masih trial', async () => {
    await expect(assertTenantWritable('tenant-trial')).resolves.toBeUndefined()
  })

  it('melempar SubscriptionError dengan code TENANT_READ_ONLY', async () => {
    await expect(assertTenantWritable('tenant-expired')).rejects.toMatchObject({
      name: 'SubscriptionError',
      code: 'TENANT_READ_ONLY',
    })
  })

  it('menolak input saat tenant tidak ada (null tidak lolos)', async () => {
    await expect(assertTenantWritable('tenant-missing')).rejects.toThrow('TENANT_READ_ONLY')
  })
})
