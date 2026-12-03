import { expect, test } from '@playwright/test'
import { db } from '../../src/lib/db'
import { seedCoachFlow, type CoachFlowFixture } from './fixtures'
import { loginCoach } from './helpers'

let fixture: CoachFlowFixture

test.beforeAll(async () => {
  fixture = await seedCoachFlow()
})

test.describe('coach: penilaian sesi', () => {
  test('buka session → submit skor → nilai tersimpan', async ({ page }) => {
    await loginCoach(page)
    // Navigasi internal lewat klik link nav + baris sesi, bukan page.goto.
    await page.getByRole('link', { name: 'Sesi Latihan' }).click()
    await page.getByRole('link', { name: new RegExp(fixture.kelasName) }).click()
    await expect(page).toHaveURL((url) => url.pathname.endsWith(fixture.sessionId))

    await expect(page.getByRole('heading', { name: 'Penilaian Sesi' })).toBeVisible()
    await expect(page.getByRole('heading', { name: fixture.studentName })).toBeVisible()

    // Scope to this student's scoring section (roster may hold several murid).
    const section = page.locator('section').filter({
      has: page.getByRole('heading', { name: fixture.studentName, exact: true }),
    })
    const target = section.getByLabel(fixture.checklistLabel, { exact: true })
    await expect(target).toBeVisible()
    await target.fill('85')

    await section.getByRole('button', { name: 'Simpan & lanjut' }).click()

    // "Simpan & lanjut" anchor target: seconds student's section.
    await expect(page).toHaveURL(
      (url) => url.hash === `#student-${fixture.secondStudentId}`,
      { timeout: 15_000 },
    )

    // Action has no toast — assert persistence via append-only SCORE row.
    await expect
      .poll(
        async () =>
          db.assessmentEvent.count({
            where: {
              kind: 'SCORE',
              sessionId: fixture.sessionId,
              studentId: fixture.studentId,
            },
          }),
        { timeout: 15_000 },
      )
      .toBeGreaterThan(0)

    const event = await db.assessmentEvent.findFirst({
      where: {
        kind: 'SCORE',
        sessionId: fixture.sessionId,
        studentId: fixture.studentId,
      },
      orderBy: { createdAt: 'desc' },
    })
    expect(event).not.toBeNull()
    const payload = event?.payload as { items?: Array<{ checklistItemId: string; value: number }> }
    const saved = payload?.items?.find((i) => i.checklistItemId === fixture.checklistItemId)
    expect(saved?.value).toBe(85)

    // Page still healthy after save (no error boundary / raw exception).
    await expect(page.getByRole('heading', { name: 'Penilaian Sesi' })).toBeVisible()
    await expect(page.getByText('Terjadi kesalahan')).toHaveCount(0)
    // Defaults re-render from the just-saved SCORE (revalidatePath).
    await expect(target).toHaveValue('85')
  })
})
