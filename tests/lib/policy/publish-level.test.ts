import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '@/lib/db'
import { evaluatePolicy } from '@/lib/policy/evaluator'
import { dryRunPolicy } from '@/lib/policy/publish'
import type { PolicyDocument } from '@/lib/policy/schema'

// Keep the real evaluator logic but record every call's arguments.
vi.mock('@/lib/policy/evaluator', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/policy/evaluator')>()
  return { ...actual, evaluatePolicy: vi.fn(actual.evaluatePolicy) }
})

const manualDoc: PolicyDocument = {
  mechanism: 'MANUAL',
  rule: { type: 'approver', role: 'COACH' },
  predicates: [],
}

/** Tenant with a 2-level program, one kelas and two enrolled students. */
async function seedFixture(): Promise<{
  level1Id: string
  level2Id: string
  eventAId: string
}> {
  const tenant = await db.tenant.create({
    data: { id: 'tenant-level', name: 'Level', slug: 'tenant-level', status: 'ACTIVE' },
  })
  const program = await db.program.create({
    data: { tenantId: tenant.id, name: 'Renang', kind: 'SPORT' },
  })
  const level1 = await db.level.create({
    data: { programId: program.id, name: 'Pemula 1', order: 1 },
  })
  const level2 = await db.level.create({
    data: { programId: program.id, name: 'Pemula 2', order: 2 },
  })
  const kelas = await db.kelas.create({
    data: { tenantId: tenant.id, programId: program.id, name: 'Senin' },
  })
  const studentA = await db.student.create({
    data: { id: 'stu-a', tenantId: tenant.id, name: 'A' },
  })
  const studentB = await db.student.create({
    data: { id: 'stu-b', tenantId: tenant.id, name: 'B' },
  })
  await db.enrollment.create({ data: { kelasId: kelas.id, studentId: studentA.id } })
  await db.enrollment.create({ data: { kelasId: kelas.id, studentId: studentB.id } })
  // A has explicit progress; B has none and falls back to the first level.
  await db.levelProgress.create({
    data: { studentId: studentA.id, currentLevelId: level2.id },
  })
  const eventA = await db.assessmentEvent.create({
    data: {
      kind: 'POINTS',
      sessionId: 'fixture-session',
      studentId: studentA.id,
      actorId: 'coach-1',
      payload: { points: 5 },
      policyVersion: 1,
    },
  })
  return { level1Id: level1.id, level2Id: level2.id, eventAId: eventA.id }
}

describe('dryRunPolicy — currentLevelId', () => {
  beforeEach(async () => {
    vi.mocked(evaluatePolicy).mockClear()
    // Same child -> parent cascade as publish.test.ts.
    await db.assessmentEvent.deleteMany()
    await db.promotionDecision.deleteMany()
    await db.levelProgress.deleteMany()
    await db.policy.deleteMany()
    await db.checklistItem.deleteMany()
    await db.level.deleteMany()
    await db.classSession.deleteMany()
    await db.enrollment.deleteMany()
    await db.kelas.deleteMany()
    await db.student.deleteMany()
    await db.program.deleteMany()
    await db.user.deleteMany()
    await db.tenant.deleteMany()
  })

  afterAll(async () => {
    await db.$disconnect()
  })

  it('meneruskan currentLevelId dari LevelProgress atau fallback ke evaluator', async () => {
    const { level1Id, level2Id, eventAId } = await seedFixture()

    const rows = await dryRunPolicy('tenant-level', manualDoc)

    expect(rows.map((row) => row.studentId)).toEqual(['stu-a', 'stu-b'])

    const calls = vi.mocked(evaluatePolicy).mock.calls
    expect(calls).toHaveLength(4) // dua sisi (before/after) per murid

    const callsForA = calls.filter(([input]) =>
      input.events.some((event) => event.id === eventAId),
    )
    expect(callsForA).toHaveLength(2)
    expect(callsForA.every(([input]) => input.currentLevelId === level2Id)).toBe(true)

    const callsForB = calls.filter(([input]) => input.events.length === 0)
    expect(callsForB).toHaveLength(2)
    expect(callsForB.every(([input]) => input.currentLevelId === level1Id)).toBe(true)

    expect(await db.policy.count()).toBe(0)
  })
})
