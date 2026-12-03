import { expect, test } from '@playwright/test'
import { hashPassword } from '../../src/lib/auth/password'
import { db } from '../../src/lib/db'
import { publishPolicy } from '../../src/lib/policy/publish'
import type { PolicyDocument } from '../../src/lib/policy/schema'
import { E2E_PASSWORD } from './fixtures'
import { loginAs } from './helpers'

const stamp = Date.now()
let coachEmail: string
let coachUserId: string
let kelasName: string
let sessionId: string
let studentId: string
let studentName: string
let checklistLabel: string

test.beforeAll(async () => {
  // Dedicated tenant: publishing POINTS here must not change other specs' policy.
  const tenant = await db.tenant.create({
    data: { name: `Mekanisme ${stamp}`, slug: `mekanisme-${stamp}`, status: 'ACTIVE' },
  })
  coachEmail = `coach-mekanisme-${stamp}@les.test`
  const coach = await db.user.create({
    data: {
      email: coachEmail,
      role: 'COACH',
      tenantId: tenant.id,
      passwordHash: await hashPassword(E2E_PASSWORD),
    },
  })
  coachUserId = coach.id

  const program = await db.program.create({
    data: { tenantId: tenant.id, name: `Renang Mekanisme ${stamp}`, kind: 'SPORT' },
  })
  const level = await db.level.create({
    data: { programId: program.id, name: 'Pemula', order: 1 },
  })
  checklistLabel = `Gaya bebas ${stamp}`
  await db.checklistItem.create({
    data: { programId: program.id, levelId: level.id, name: checklistLabel, order: 1 },
  })
  kelasName = `Kelas Mekanisme ${stamp}`
  const kelas = await db.kelas.create({
    data: { tenantId: tenant.id, programId: program.id, name: kelasName },
  })
  studentName = `Murid Mekanisme ${stamp}`
  const student = await db.student.create({ data: { tenantId: tenant.id, name: studentName } })
  studentId = student.id
  await db.enrollment.create({ data: { kelasId: kelas.id, studentId } })
  const session = await db.classSession.create({
    data: { kelasId: kelas.id, coachId: coach.id, heldAt: new Date() },
  })
  sessionId = session.id

  // effectiveFrom di masa lalu — policy masa depan diabaikan evaluator.
  const doc: PolicyDocument = {
    mechanism: 'POINTS',
    rule: {
      type: 'and',
      nodes: [
        { type: 'sum', source: 'points', min: 10 },
        { type: 'approver', role: 'COACH' },
      ],
    },
    predicates: [],
  }
  await publishPolicy(tenant.id, doc, new Date(Date.now() - 60_000))
})

test.describe('coach: mekanisme POINTS', () => {
  test('form poin muncul dan menulis event POINTS', async ({ page }) => {
    await loginAs(page, coachEmail)
    await page.getByRole('link', { name: 'Sesi Latihan' }).click()
    await page.getByRole('link', { name: new RegExp(kelasName) }).click()
    await expect(page.getByRole('heading', { name: 'Penilaian Sesi' })).toBeVisible()

    const section = page.locator('section').filter({
      has: page.getByRole('heading', { name: studentName, exact: true }),
    })
    // Checklist tetap tampil sebagai bukti pendukung walau mekanisme POINTS.
    await expect(section.getByLabel(checklistLabel, { exact: true })).toBeVisible()
    await expect(section.getByRole('button', { name: 'Simpan ujian' })).toHaveCount(0)

    await section.getByLabel('Poin').fill('12')
    await section.getByRole('button', { name: 'Simpan poin' }).click()

    await expect
      .poll(
        async () =>
          db.assessmentEvent.count({
            where: { kind: 'POINTS', sessionId, studentId },
          }),
        { timeout: 15_000 },
      )
      .toBeGreaterThan(0)

    const event = await db.assessmentEvent.findFirstOrThrow({
      where: { kind: 'POINTS', sessionId, studentId },
    })
    expect(event.payload).toEqual({ points: 12 })
    expect(event.actorId).toBe(coachUserId)
    expect(event.sessionId).toBe(sessionId)
  })
})
