import { describe, expect, it } from 'vitest'
import { navLinksForRole } from '@/lib/nav'

describe('navLinksForRole', () => {
  it('owner hanya melihat daftar tenant', () => {
    expect(navLinksForRole('OWNER').map((link) => link.href)).toEqual(['/tenants'])
  })

  it('admin melihat program, murid, dan policy', () => {
    expect(navLinksForRole('ADMIN').map((link) => link.href)).toEqual([
      '/admin/programs',
      '/admin/students',
      '/admin/policy',
    ])
  })

  it('coach tidak melihat link owner atau parent', () => {
    const hrefs = navLinksForRole('COACH').map((link) => link.href)
    expect(hrefs).not.toContain('/tenants')
    expect(hrefs).not.toContain('/parent/progress')
    expect(hrefs.length).toBeGreaterThan(0)
  })

  it('parent hanya melihat progres anak', () => {
    expect(navLinksForRole('PARENT').map((link) => link.href)).toEqual(['/parent/progress'])
  })

  it('anonim tidak mendapat link', () => {
    expect(navLinksForRole(null)).toEqual([])
  })

  it('label link berbahasa Indonesia', () => {
    const labels = [
      ...navLinksForRole('OWNER'),
      ...navLinksForRole('ADMIN'),
      ...navLinksForRole('PARENT'),
    ].map((link) => link.label)
    expect(labels.every((label) => label.length > 0)).toBe(true)
    expect(labels).toContain('Murid')
    expect(labels).toContain('Progres Anak')
  })
})
