import { afterEach, describe, expect, it } from 'vitest'
import { assertTenantAccess, requireRole, setSession, type SessionUser } from '@/lib/auth/session'
import { requireTenant } from '@/lib/tenant/context'

describe('authorization guards', () => {
  afterEach(() => {
    setSession(null)
  })

  describe('assertTenantAccess', () => {
    it('menolak admin mengakses tenant lain', () => {
      const user: SessionUser = { id: 'u1', role: 'ADMIN', tenantId: 'tenant-a' }
      expect(() => assertTenantAccess(user, 'tenant-b')).toThrow('FORBIDDEN')
    })

    it('mengizinkan akses ke tenant sendiri', () => {
      const user: SessionUser = { id: 'u1', role: 'COACH', tenantId: 'tenant-a' }
      expect(() => assertTenantAccess(user, 'tenant-a')).not.toThrow()
    })

    it('mengizinkan OWNER mengakses tenant mana pun', () => {
      const user: SessionUser = { id: 'o1', role: 'OWNER', tenantId: null }
      expect(() => assertTenantAccess(user, 'tenant-b')).not.toThrow()
    })

    it('menolak user tanpa tenant mengakses data tenant', () => {
      const user: SessionUser = { id: 'p1', role: 'PARENT', tenantId: null }
      expect(() => assertTenantAccess(user, 'tenant-a')).toThrow('FORBIDDEN')
    })
  })

  describe('requireTenant', () => {
    it('owner tidak bisa mengakses data assessment tenant', async () => {
      const user: SessionUser = { id: 'o1', role: 'OWNER', tenantId: null }
      setSession(user)
      await expect(requireTenant()).rejects.toThrow('FORBIDDEN')
    })

    it('menolak ADMIN tanpa tenant (invariant semua role non-OWNER)', async () => {
      const user: SessionUser = { id: 'a1', role: 'ADMIN', tenantId: null }
      setSession(user)
      await expect(requireTenant()).rejects.toThrow('FORBIDDEN')
    })

    it('menolak COACH dan PARENT tanpa tenant', async () => {
      for (const role of ['COACH', 'PARENT'] as const) {
        setSession({ id: 'u1', role, tenantId: null })
        await expect(requireTenant()).rejects.toThrow('FORBIDDEN')
      }
    })

    it('mengembalikan userId dan tenantId untuk user bertenant', async () => {
      const user: SessionUser = { id: 'u1', role: 'ADMIN', tenantId: 'tenant-a' }
      setSession(user)
      await expect(requireTenant()).resolves.toEqual({ userId: 'u1', tenantId: 'tenant-a' })
    })

    it('menolak ketika tidak ada sesi aktif', async () => {
      setSession(null)
      await expect(requireTenant()).rejects.toThrow('UNAUTHORIZED')
    })
  })

  describe('requireRole', () => {
    it('mengembalikan user bila role diizinkan', async () => {
      const user: SessionUser = { id: 'o1', role: 'OWNER', tenantId: null }
      setSession(user)
      await expect(requireRole('OWNER', 'ADMIN')).resolves.toEqual(user)
    })

    it('menolak role yang tidak diizinkan', async () => {
      const user: SessionUser = { id: 'a1', role: 'ADMIN', tenantId: 'tenant-a' }
      setSession(user)
      await expect(requireRole('OWNER')).rejects.toThrow('FORBIDDEN')
    })

    it('menolak ketika tidak ada sesi aktif', async () => {
      setSession(null)
      await expect(requireRole('OWNER')).rejects.toThrow('UNAUTHORIZED')
    })
  })
})
