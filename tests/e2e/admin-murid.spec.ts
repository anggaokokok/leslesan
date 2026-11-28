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

  test('update dan hapus murid dari tabel admin', async ({ page }) => {
    await loginAdmin(page)
    await page.goto('/admin/students')

    const studentName = `E2E Murid CRUD ${Date.now()}`
    await page.getByPlaceholder('Nama murid').fill(studentName)
    await page.getByRole('button', { name: 'Tambah murid' }).click()

    const nameCell = page.getByRole('cell', { name: studentName, exact: true })
    await expect(nameCell).toBeVisible({ timeout: 15_000 })

    const updatedName = `${studentName} Edit`
    const row = page.locator('tr', { has: nameCell })
    await row.getByLabel(`Nama murid ${studentName}`).fill(updatedName)
    await row.getByRole('button', { name: 'Simpan' }).click()

    await expect(
      page.getByRole('cell', { name: updatedName, exact: true }),
    ).toBeVisible({ timeout: 15_000 })
    await expect(nameCell).toHaveCount(0)

    const updatedRow = page.locator('tr', {
      has: page.getByRole('cell', { name: updatedName, exact: true }),
    })
    await updatedRow.getByRole('button', { name: `Hapus murid ${updatedName}` }).click()

    await expect(
      page.getByRole('cell', { name: updatedName, exact: true }),
    ).toHaveCount(0, { timeout: 15_000 })
  })
})
