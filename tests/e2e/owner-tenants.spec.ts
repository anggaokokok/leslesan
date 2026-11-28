import { expect, test } from '@playwright/test'
import { ensureBaseAuth, ensurePlan } from './fixtures'
import { loginOwner } from './helpers'

test.beforeAll(async () => {
  await ensureBaseAuth()
  await ensurePlan()
})

test.describe('owner: konsol tenant', () => {
  test('login owner → /tenants menampilkan form Tetapkan paket', async ({ page }) => {
    await loginOwner(page)
    await expect(page).toHaveURL(/\/tenants$/)
    await expect(page.getByRole('heading', { name: 'Konsol Owner — Daftar Tenant' })).toBeVisible()

    // Seeded les-demo row always renders; the assign-plan form is per-row.
    await expect(page.getByText('Tetapkan paket').first()).toBeVisible()
    await expect(page.getByRole('button', { name: 'Simpan paket' }).first()).toBeVisible()
    await expect(page.getByRole('button', { name: 'Buat tenant baru' })).toBeVisible()

    // Plan select has at least the seeded option (not only the empty placeholder).
    const planSelect = page.locator('select[name="planId"]').first()
    await expect(planSelect.locator('option')).not.toHaveCount(1)
  })
})
