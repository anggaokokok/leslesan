import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { loadParentChildren } from '@/lib/parent/children'

describe('loadParentChildren', () => {
  beforeEach(async () => {
    await db.student.deleteMany()
    await db.tenant.deleteMany()

    await db.tenant.createMany({
      data: [
        { id: 'tenant-a', name: 'A', slug: 'a', status: 'ACTIVE' },
        { id: 'tenant-b', name: 'B', slug: 'b', status: 'ACTIVE' },
      ],
    })
    await db.student.createMany({
      data: [
        { id: 's1', tenantId: 'tenant-a', name: 'Anak Satu', parentId: 'parent-1' },
        { id: 's2', tenantId: 'tenant-a', name: 'Anak Dua', parentId: 'parent-1' },
        { id: 's3', tenantId: 'tenant-a', name: 'Anak Orang Lain', parentId: 'parent-2' },
        { id: 's4', tenantId: 'tenant-b', name: 'Anak Tenant B', parentId: 'parent-1' },
        { id: 's5', tenantId: 'tenant-a', name: 'Tanpa Wali', parentId: null },
      ],
    })
  })

  afterAll(async () => {
    await db.$disconnect()
  })

  it('mengembalikan semua anak milik parent di tenant yang sama', async () => {
    const children = await loadParentChildren('parent-1', 'tenant-a')
    expect(children.map((c) => c.id).sort()).toEqual(['s1', 's2'])
  })

  it('tidak membocorkan anak parent lain (IDOR)', async () => {
    const children = await loadParentChildren('parent-2', 'tenant-a')
    expect(children.map((c) => c.id)).toEqual(['s3'])
    expect(children.some((c) => c.id === 's1')).toBe(false)
  })

  it('tidak membocorkan anak dari tenant lain', async () => {
    const children = await loadParentChildren('parent-1', 'tenant-a')
    expect(children.some((c) => c.id === 's4')).toBe(false)
  })

  it('mengabaikan student tanpa parentId', async () => {
    const children = await loadParentChildren('parent-1', 'tenant-a')
    expect(children.some((c) => c.id === 's5')).toBe(false)
  })

  it('multi-anak: mengembalikan lebih dari satu', async () => {
    const children = await loadParentChildren('parent-1', 'tenant-a')
    expect(children.length).toBe(2)
  })
})
