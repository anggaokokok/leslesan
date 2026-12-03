import { expect, test } from '@playwright/test'
import { COACH_EMAIL, seedCoachFlow, type CoachFlowFixture } from './fixtures'
import { loginCoach } from './helpers'

let fixture: CoachFlowFixture

test.beforeAll(async () => {
  fixture = await seedCoachFlow()
})

test.describe('coach: buat sesi latihan', () => {
  test('buat sesi dari halaman index lalu buka halaman penilaian', async ({ page }) => {
    await loginCoach(page)
    await page.getByRole('link', { name: 'Sesi Latihan' }).click()
    await expect(page.getByRole('heading', { name: 'Sesi Latihan' })).toBeVisible()

    const kelasLink = page.getByRole('link', { name: new RegExp(fixture.kelasName) })
    await expect(kelasLink).toHaveCount(1)

    await page.getByLabel('Kelas').selectOption({ label: fixture.kelasName })
    // getByRole avoids getByLabel's substring match on 'Waktu pelatihan'.
    await page
      .getByRole('combobox', { name: 'Pelatih', exact: true })
      .selectOption({ label: COACH_EMAIL })
    await page.getByLabel('Waktu pelatihan').fill('2030-01-02T09:30')
    await page.getByRole('button', { name: 'Buat sesi' }).click()

    // revalidatePath menampilkan baris baru (heldAt masa depan → urutan pertama).
    await expect(kelasLink).toHaveCount(2, { timeout: 15_000 })
    await expect(kelasLink.first()).toContainText('Renang E2E')

    await kelasLink.first().click()
    await expect(page.getByRole('heading', { name: 'Penilaian Sesi' })).toBeVisible()
    await expect(page.getByText('Terjadi kesalahan')).toHaveCount(0)
    const createdId = page.url().split('/').pop()
    expect(createdId).not.toBe(fixture.sessionId)
  })
})
