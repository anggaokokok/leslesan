import { expect, test } from '@playwright/test'
import { ensureBaseAuth } from './fixtures'
import { loginAdmin } from './helpers'

test.beforeAll(async () => {
  await ensureBaseAuth()
})

test.describe('smoke: auth gate, login, nav, logout', () => {
  test('anonymous /admin/programs redirect ke /login', async ({ page }) => {
    await page.goto('/admin/programs')
    await expect(page).toHaveURL(/\/login$/)
    await expect(page.getByRole('heading', { name: /Masuk — Les Lesan/ })).toBeVisible()
  })

  test('anonymous / redirect ke /login', async ({ page }) => {
    await page.goto('/')
    await expect(page).toHaveURL(/\/login$/)
  })

  test('login admin mendarat di /admin/programs (bukan /login)', async ({ page }) => {
    await loginAdmin(page)
    await expect(page).toHaveURL(/\/admin\/programs$/)
    await expect(page.getByRole('heading', { name: 'Admin — Setup Program dan Kelas' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Program & Kelas' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Murid' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Policy' })).toBeVisible()
  })

  test('logout mengembalikan ke /login dan memblokir route protected', async ({ page }) => {
    await loginAdmin(page)
    await expect(page).toHaveURL(/\/admin\/programs$/)

    await page.getByRole('button', { name: 'Keluar' }).first().click()
    await expect(page).toHaveURL(/\/login$/)

    await page.goto('/admin/students')
    await expect(page).toHaveURL(/\/login$/)
  })
})
