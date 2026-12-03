import { expect, test } from '@playwright/test'
import { E2E_PASSWORD, ensureBaseAuth } from './fixtures'
import { loginAdmin, loginAs } from './helpers'

test.beforeAll(async () => {
  await ensureBaseAuth()
})

test.describe('admin: pelatih dan wali', () => {
  test('buat COACH & PARENT lewat nav, lalu COACH bisa login', async ({ page, context }) => {
    await loginAdmin(page)

    // Semua navigasi internal lewat klik link — bukan page.goto ke halaman tenant.
    await page.getByRole('link', { name: 'Pelatih & Wali' }).click()
    await expect(page.getByRole('heading', { name: 'Admin — Pelatih & Wali' })).toBeVisible()

    const stamp = Date.now()
    const coachEmail = `coach-${stamp}@les.test`
    const parentEmail = `wali-${stamp}@les.test`

    await page.getByPlaceholder('Email akun').fill(coachEmail)
    await page.getByPlaceholder('Password (min. 12 karakter)').fill(E2E_PASSWORD)
    await page.getByLabel('Role akun').selectOption('COACH')
    await page.getByRole('button', { name: 'Tambah akun' }).click()
    await expect(page.getByRole('cell', { name: coachEmail, exact: true })).toBeVisible({
      timeout: 15_000,
    })

    await page.getByPlaceholder('Email akun').fill(parentEmail)
    await page.getByPlaceholder('Password (min. 12 karakter)').fill(E2E_PASSWORD)
    await page.getByLabel('Role akun').selectOption('PARENT')
    await page.getByRole('button', { name: 'Tambah akun' }).click()
    await expect(page.getByRole('cell', { name: parentEmail, exact: true })).toBeVisible({
      timeout: 15_000,
    })

    const roleRow = page.locator('tr', { has: page.getByRole('cell', { name: coachEmail }) })
    await expect(roleRow).toContainText('COACH')
    const parentRow = page.locator('tr', { has: page.getByRole('cell', { name: parentEmail }) })
    await expect(parentRow).toContainText('PARENT')

    // Akun COACH benar-benar bisa dipakai masuk (password tersimpan ter-hash).
    const coachPage = await context.newPage()
    await loginAs(coachPage, coachEmail)
    await expect(coachPage.getByText('Terjadi kesalahan')).toHaveCount(0)
    await coachPage.close()
  })
})
