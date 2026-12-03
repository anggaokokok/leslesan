import { describe, expect, it } from 'vitest'
import { navLinksForRole } from '@/lib/nav'

describe('navLinksForRole', () => {
  it('owner hanya melihat daftar tenant', () => {
    expect(navLinksForRole('OWNER').map((link) => link.href)).toEqual(['/tenants'])
  })

  it('admin melihat program, murid, akun, policy, dan sesi latihan', () => {
    expect(navLinksForRole('ADMIN').map((link) => link.href)).toEqual([
      '/admin/programs',
      '/admin/students',
      '/admin/users',
      '/admin/policy',
      '/coach/sessions',
    ])
  })

  it('coach melihat sesi latihan sebagai item pertama', () => {
    const hrefs = navLinksForRole('COACH').map((link) => link.href)
    expect(hrefs[0]).toBe('/coach/sessions')
    expect(hrefs).not.toContain('/tenants')
    expect(hrefs).not.toContain('/parent/progress')
    // Policy and account setup write actions are ADMIN-only.
    expect(hrefs).not.toContain('/admin/policy')
    expect(hrefs).not.toContain('/admin/users')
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
    expect(labels).toContain('Pelatih & Wali')
    expect(labels).toContain('Sesi Latihan')
  })
})
