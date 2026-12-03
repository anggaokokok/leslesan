import { expect, test } from '@playwright/test'
import { ensureBaseAuth } from './fixtures'
import { loginAdmin } from './helpers'

test.beforeAll(async () => {
  await ensureBaseAuth()
})

test.describe('smoke: landing publik, auth gate, login, nav, logout', () => {
  test('anonymous / menampilkan landing page (hero + harga), bukan redirect', async ({
    page,
  }) => {
    const response = await page.goto('/')
    expect(response?.status()).toBe(200)

    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      'Kelola kursus olahraga & musik dalam satu platform',
    )
    await expect(page.getByText('Paling Populer')).toBeVisible()
    await expect(page.getByText(/Belum terhubung sistem tagihan|belum terhubung sistem tagihan/)).toBeVisible()
    await expect(page.getByRole('link', { name: 'Masuk', exact: true }).first()).toBeVisible()
  })

  test('manifest PWA tersedia dan memuat ikon maskable', async ({ request }) => {
    const response = await request.get('/manifest.webmanifest')
    expect(response.status()).toBe(200)
    const body = await response.json()
    expect(body.name).toBe('Les Lesan')
    expect(body.start_url).toBe('/')
    expect(body.display).toBe('standalone')
    expect(body.icons).toEqual([
      expect.objectContaining({ src: '/icon-192.png', purpose: 'any maskable' }),
      expect.objectContaining({ src: '/icon-512.png', purpose: 'any maskable' }),
    ])
  })

  test('login tetap publik tanpa cookie', async ({ page }) => {
    const response = await page.goto('/login')
    expect(response?.status()).toBe(200)
    await expect(page).toHaveURL(/\/login$/)
    await expect(page.getByRole('heading', { name: /Masuk — Les Lesan/ })).toBeVisible()
  })

  test('anonymous /admin/programs redirect ke /login', async ({ page }) => {
    await page.goto('/admin/programs')
    await expect(page).toHaveURL(/\/login$/)
    await expect(page.getByRole('heading', { name: /Masuk — Les Lesan/ })).toBeVisible()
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
