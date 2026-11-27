import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../../src/lib/db'

describe('skema program, kelas, level, dan checklist', () => {
  beforeEach(async () => {
    // Child -> parent: checklist/level reference program, enrollment references kelas and student.
    await db.checklistItem.deleteMany()
    await db.level.deleteMany()
    await db.classSession.deleteMany()
    await db.enrollment.deleteMany()
    await db.kelas.deleteMany()
    await db.student.deleteMany()
    await db.program.deleteMany()
  })

  afterAll(async () => {
    await db.$disconnect()
  })

  it('program renang punya level dan checklist sendiri', async () => {
    const program = await db.program.create({ data: { tenantId: 't1', name: 'Renang', kind: 'SPORT' } })
    const level = await db.level.create({ data: { programId: program.id, name: 'Pemula 1', order: 1 } })
    const item = await db.checklistItem.create({ data: { programId: program.id, levelId: level.id, name: 'Gaya bebas', order: 1 } })
    expect(item.levelId).toBe(level.id)
  })

  it('tangga level dan checklist terpisah per program', async () => {
    const renang = await db.program.create({ data: { tenantId: 't1', name: 'Renang', kind: 'SPORT' } })
    const piano = await db.program.create({ data: { tenantId: 't1', name: 'Piano', kind: 'MUSIC' } })
    const renangLevel = await db.level.create({ data: { programId: renang.id, name: 'Pemula 1', order: 1 } })
    const pianoLevel = await db.level.create({ data: { programId: piano.id, name: 'Grade 1', order: 1 } })

    await db.checklistItem.create({ data: { programId: renang.id, levelId: renangLevel.id, name: 'Gaya dada', order: 2 } })
    await db.checklistItem.create({ data: { programId: piano.id, levelId: pianoLevel.id, name: 'Skala C Major', order: 1 } })

    const renangItems = await db.checklistItem.findMany({ where: { programId: renang.id } })
    const pianoItems = await db.checklistItem.findMany({ where: { programId: piano.id } })

    expect(renangItems.map((i) => i.name)).toEqual(['Gaya dada'])
    expect(pianoItems.map((i) => i.name)).toEqual(['Skala C Major'])
    expect(renangItems[0]?.levelId).toBe(renangLevel.id)
    expect(pianoItems[0]?.levelId).toBe(pianoLevel.id)
  })

  it('roster murid berasal dari enrollment kelas pada sesi', async () => {
    const program = await db.program.create({ data: { tenantId: 't1', name: 'Renang', kind: 'SPORT' } })
    const kelas = await db.kelas.create({ data: { tenantId: 't1', programId: program.id, name: 'Senin Pagi' } })
    const student = await db.student.create({ data: { tenantId: 't1', name: 'Budi', parentId: 'parent-1' } })
    await db.enrollment.create({ data: { kelasId: kelas.id, studentId: student.id } })
    const session = await db.classSession.create({
      data: { kelasId: kelas.id, coachId: 'coach-1', heldAt: new Date('2026-11-27T09:00:00.000Z') },
    })

    const roster = await db.enrollment.findMany({
      where: { kelasId: session.kelasId },
      include: { student: true },
    })

    expect(roster.map((e) => e.student.name)).toEqual(['Budi'])
    expect(session.coachId).toBe('coach-1')
  })

  it('murid boleh dibuat tanpa wali murid', async () => {
    const student = await db.student.create({ data: { tenantId: 't1', name: 'Sari' } })
    expect(student.parentId).toBeNull()
  })
})
