import { expect, test } from '@playwright/test'
import { ensureBaseAuth, ensureStudentForPolicy } from './fixtures'
import { loginAdmin } from './helpers'

test.beforeAll(async () => {
  await ensureBaseAuth()
  await ensureStudentForPolicy()
})

test.describe('admin: policy dry-run', () => {
  test('buka /admin/policy → dry-run template valid menampilkan tabel', async ({ page }) => {
    await loginAdmin(page)
    await page.goto('/admin/policy')

    await expect(page.getByRole('heading', { name: 'Admin — Policy Kenaikan Level' })).toBeVisible()
    await expect(page.getByLabel('Dokumen policy JSON')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Dry-run' })).toBeVisible()

    // Default template is already valid — dry-run without editing.
    await page.getByRole('button', { name: 'Dry-run' }).click()

    // Result summary: "N murid · M berubah status" (or empty-roster copy).
    const summary = page.getByText(/\d+ murid ·/)
    const emptyCopy = page.getByText('Belum ada murid pada tenant ini.')
    await expect(summary.or(emptyCopy)).toBeVisible({ timeout: 15_000 })

    // No crash / error boundary on dry-run (ignore Next route-announcer alert).
    await expect(page.getByText('Terjadi kesalahan')).toHaveCount(0)
    await expect(page.getByText(/Dry-run gagal/)).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Riwayat publish (append-only)' })).toBeVisible()
  })
})
