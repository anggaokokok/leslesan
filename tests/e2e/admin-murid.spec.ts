import { expect, test } from '@playwright/test'
import { ensureBaseAuth } from './fixtures'
import { loginAdmin } from './helpers'

test.beforeAll(async () => {
  await ensureBaseAuth()
})

test.describe('admin: murid', () => {
  test('create murid unik muncul di tabel', async ({ page }) => {
    await loginAdmin(page)
    await page.goto('/admin/students')

    await expect(page.getByRole('heading', { name: 'Admin — Murid' })).toBeVisible()

    const studentName = `E2E Murid ${Date.now()}`
    await page.getByPlaceholder('Nama murid').fill(studentName)
    await page.getByRole('button', { name: 'Tambah murid' }).click()

    // Server action + revalidatePath → table updates without a manual reload.
    await expect(page.getByRole('cell', { name: studentName, exact: true })).toBeVisible({
      timeout: 15_000,
    })
    await expect(page.getByText('Belum ada murid')).toHaveCount(0)
  })
})
