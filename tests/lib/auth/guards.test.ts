import { describe, expect, it } from 'vitest'
import {
  assertTenantAccess,
  AuthorizationError,
  getSession,
  requireRole,
  runWithSession,
  type SessionUser,
} from '@/lib/auth/session'
import { requireTenant } from '@/lib/tenant/context'

describe('authorization guards', () => {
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
      await expect(runWithSession(user, () => requireTenant())).rejects.toThrow('FORBIDDEN')
    })

    it('menolak ADMIN tanpa tenant (invariant semua role non-OWNER)', async () => {
      const user: SessionUser = { id: 'a1', role: 'ADMIN', tenantId: null }
      await expect(runWithSession(user, () => requireTenant())).rejects.toThrow('FORBIDDEN')
    })

    it('menolak COACH dan PARENT tanpa tenant', async () => {
      for (const role of ['COACH', 'PARENT'] as const) {
        const user: SessionUser = { id: 'u1', role, tenantId: null }
        await expect(runWithSession(user, () => requireTenant())).rejects.toThrow('FORBIDDEN')
      }
    })

    it('mengembalikan userId dan tenantId untuk user bertenant', async () => {
      const user: SessionUser = { id: 'u1', role: 'ADMIN', tenantId: 'tenant-a' }
      await expect(runWithSession(user, () => requireTenant())).resolves.toEqual({
        userId: 'u1',
        tenantId: 'tenant-a',
      })
    })

    it('menolak ketika tidak ada sesi aktif', async () => {
      await expect(requireTenant()).rejects.toThrow('UNAUTHORIZED')
    })
  })

  describe('requireRole', () => {
    it('mengembalikan user bila role diizinkan', async () => {
      const user: SessionUser = { id: 'o1', role: 'OWNER', tenantId: null }
      await expect(runWithSession(user, () => requireRole('OWNER', 'ADMIN'))).resolves.toEqual(user)
    })

    it('menolak role yang tidak diizinkan', async () => {
      const user: SessionUser = { id: 'a1', role: 'ADMIN', tenantId: 'tenant-a' }
      await expect(runWithSession(user, () => requireRole('OWNER'))).rejects.toThrow('FORBIDDEN')
    })

    it('menolak ketika tidak ada sesi aktif', async () => {
      await expect(requireRole('OWNER')).rejects.toThrow('UNAUTHORIZED')
    })
  })

  describe('structured authorization errors', () => {
    it('memberi code FORBIDDEN pada pelanggaran tenant', async () => {
      const user: SessionUser = { id: 'o1', role: 'OWNER', tenantId: null }
      await expect(runWithSession(user, () => requireTenant())).rejects.toMatchObject({
        name: 'AuthorizationError',
        code: 'FORBIDDEN',
      })
    })

    it('memberi code UNAUTHORIZED bila tanpa sesi', async () => {
      await expect(requireTenant()).rejects.toMatchObject({
        name: 'AuthorizationError',
        code: 'UNAUTHORIZED',
      })
    })

    it('assertTenantAccess melempar AuthorizationError', () => {
      const user: SessionUser = { id: 'u1', role: 'ADMIN', tenantId: 'tenant-a' }
      expect(() => assertTenantAccess(user, 'tenant-b')).toThrow(AuthorizationError)
    })
  })

  describe('request-scoped session isolation', () => {
    it('getSession null di luar konteks dan mengembalikan user di dalamnya', async () => {
      const user: SessionUser = { id: 'u1', role: 'COACH', tenantId: 'tenant-a' }
      await expect(getSession()).resolves.toBeNull()
      await expect(runWithSession(user, () => getSession())).resolves.toEqual(user)
    })

    it('tidak membocorkan sesi antar request concurrent', async () => {
      const admin: SessionUser = { id: 'a1', role: 'ADMIN', tenantId: 'tenant-a' }
      const coach: SessionUser = { id: 'c1', role: 'COACH', tenantId: 'tenant-b' }

      const read = (user: SessionUser): Promise<SessionUser | null> =>
        runWithSession(user, async () => {
          await Promise.resolve()
          return getSession()
        })

      await expect(Promise.all([read(admin), read(coach)])).resolves.toEqual([admin, coach])
    })
  })
})
