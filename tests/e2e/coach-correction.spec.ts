import { expect, test } from '@playwright/test'
import { db } from '../../src/lib/db'
import { seedCoachFlow, type CoachFlowFixture } from './fixtures'
import { loginCoach } from './helpers'

let fixture: CoachFlowFixture

test.beforeAll(async () => {
  fixture = await seedCoachFlow()
})

test.describe('coach: koreksi SCORE', () => {
  test('koreksi menambah CORRECTION tanpa mengubah SCORE lama', async ({ page }) => {
    await loginCoach(page)
    await page.getByRole('link', { name: 'Sesi Latihan' }).click()
    await page.getByRole('link', { name: new RegExp(fixture.kelasName) }).click()
    await expect(page.getByRole('heading', { name: 'Penilaian Sesi' })).toBeVisible()

    const section = page.locator('section').filter({
      has: page.getByRole('heading', { name: fixture.studentName, exact: true }),
    })
    const target = section.getByLabel(fixture.checklistLabel, { exact: true })
    await target.fill('85')
    await section.getByRole('button', { name: 'Simpan & lanjut' }).click()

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
    const original = await db.assessmentEvent.findFirstOrThrow({
      where: {
        kind: 'SCORE',
        sessionId: fixture.sessionId,
        studentId: fixture.studentId,
      },
      orderBy: { createdAt: 'desc' },
    })

    // Jalur cepat tetap ≤10 detik: details collapsed sampai dibuka.
    await section.getByText('Koreksi penilaian').click()
    await section.getByLabel(`Koreksi ${fixture.checklistLabel}`, { exact: true }).fill('90')
    await section.getByRole('button', { name: 'Simpan koreksi' }).click()

    await expect
      .poll(
        async () =>
          db.assessmentEvent.count({
            where: {
              kind: 'CORRECTION',
              sessionId: fixture.sessionId,
              studentId: fixture.studentId,
              supersedesId: original.id,
            },
          }),
        { timeout: 15_000 },
      )
      .toBeGreaterThan(0)

    const correction = await db.assessmentEvent.findFirstOrThrow({
      where: { kind: 'CORRECTION', supersedesId: original.id },
    })
    expect(correction.payload).toEqual({
      items: [{ checklistItemId: fixture.checklistItemId, value: 90 }],
    })

    // Append-only: payload SCORE lama tidak berubah.
    const refetched = await db.assessmentEvent.findUniqueOrThrow({ where: { id: original.id } })
    expect(refetched.kind).toBe('SCORE')
    expect(refetched.payload).toEqual(original.payload)

    // Re-render dari koreksi terbaru (revalidatePath).
    await expect(target).toHaveValue('90')
    await expect(page.getByText('Terjadi kesalahan')).toHaveCount(0)
  })
})
