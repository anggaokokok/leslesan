import { describe, expect, it } from 'vitest'
import {
  assignPlanSchema,
  createProgramSchema,
  createSessionSchema,
  createStudentSchema,
  createTenantSchema,
  deleteStudentSchema,
  loginSchema,
  parseOrThrow,
  setTenantStatusSchema,
  updateStudentSchema,
} from '@/server/actions/schemas'

describe('schema validasi write actions', () => {
  describe('parseOrThrow', () => {
    it('mengembalikan payload valid', () => {
      const result = parseOrThrow(createStudentSchema, { name: '  Budi  ' })
      expect(result.name).toBe('Budi')
    })

    it('melempar VALIDATION_ERROR dengan daftar field', () => {
      expect(() => parseOrThrow(createStudentSchema, { name: '' })).toThrow(
        'VALIDATION_ERROR',
      )
    })
  })

  describe('createStudentSchema', () => {
    it('menolak name kosong', () => {
      expect(createStudentSchema.safeParse({ name: '   ' }).success).toBe(false)
    })

    it('parentId opsional', () => {
      expect(createStudentSchema.safeParse({ name: 'Ayu' }).success).toBe(true)
      expect(
        createStudentSchema.safeParse({ name: 'Ayu', parentId: null }).success,
      ).toBe(true)
    })
  })

  describe('updateStudentSchema', () => {
    it('menerima id, name, dan parentId opsional', () => {
      expect(
        updateStudentSchema.safeParse({ id: 's1', name: 'Ayu' }).success,
      ).toBe(true)
      expect(
        updateStudentSchema.safeParse({ id: 's1', name: 'Ayu', parentId: null })
          .success,
      ).toBe(true)
      expect(
        updateStudentSchema.safeParse({ id: 's1', name: 'Ayu', parentId: 'p1' })
          .success,
      ).toBe(true)
    })

    it('menolak id atau name kosong', () => {
      expect(updateStudentSchema.safeParse({ id: '', name: 'Ayu' }).success).toBe(false)
      expect(updateStudentSchema.safeParse({ id: 's1', name: '  ' }).success).toBe(false)
    })
  })

  describe('deleteStudentSchema', () => {
    it('hanya menerima id terisi', () => {
      expect(deleteStudentSchema.safeParse({ id: 's1' }).success).toBe(true)
      expect(deleteStudentSchema.safeParse({ id: '' }).success).toBe(false)
      expect(deleteStudentSchema.safeParse({}).success).toBe(false)
    })
  })

  describe('createProgramSchema', () => {
    it('hanya menerima kind SPORT atau MUSIC', () => {
      expect(createProgramSchema.safeParse({ name: 'Renang', kind: 'SPORT' }).success).toBe(true)
      expect(createProgramSchema.safeParse({ name: 'Renang', kind: 'DANCE' }).success).toBe(
        false,
      )
    })
  })

  describe('createSessionSchema', () => {
    it('menerima heldAt Date valid', () => {
      const heldAt = new Date('2026-11-27T09:00:00.000Z')
      expect(
        createSessionSchema.safeParse({ kelasId: 'k1', coachId: 'c1', heldAt }).success,
      ).toBe(true)
    })

    it('menolak heldAt invalid', () => {
      expect(
        createSessionSchema.safeParse({
          kelasId: 'k1',
          coachId: 'c1',
          heldAt: new Date('not-a-date'),
        }).success,
      ).toBe(false)
    })
  })

  describe('loginSchema', () => {
    it('menolak email atau password kosong', () => {
      expect(loginSchema.safeParse({ email: '', password: 'x' }).success).toBe(false)
      expect(loginSchema.safeParse({ email: 'a@b.c', password: '' }).success).toBe(false)
    })

    it('menerima kredensial terisi', () => {
      expect(
        loginSchema.safeParse({ email: 'a@b.c', password: 'secret' }).success,
      ).toBe(true)
    })
  })

  describe('createTenantSchema', () => {
    it('slug huruf kecil, angka, strip', () => {
      expect(createTenantSchema.safeParse({ name: 'Les', slug: 'les-baru' }).success).toBe(true)
      expect(createTenantSchema.safeParse({ name: 'Les', slug: 'Les Baru' }).success).toBe(false)
    })
  })

  describe('setTenantStatusSchema', () => {
    it('hanya status enum TenantStatus', () => {
      expect(setTenantStatusSchema.safeParse({ tenantId: 't1', status: 'ACTIVE' }).success).toBe(
        true,
      )
      expect(setTenantStatusSchema.safeParse({ tenantId: 't1', status: 'BANNED' }).success).toBe(
        false,
      )
    })
  })

  describe('assignPlanSchema', () => {
    it('menerima expiresAt Date valid', () => {
      const expiresAt = new Date('2027-01-01T00:00:00.000Z')
      expect(
        assignPlanSchema.safeParse({ tenantId: 't1', planId: 'p1', expiresAt }).success,
      ).toBe(true)
    })

    it('menolak expiresAt invalid', () => {
      expect(
        assignPlanSchema.safeParse({
          tenantId: 't1',
          planId: 'p1',
          expiresAt: new Date('bogus'),
        }).success,
      ).toBe(false)
    })
  })
})
