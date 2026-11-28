'use server'

import { withSession } from '@/lib/auth/boundary'
import type {
  ChecklistItem,
  Enrollment,
  Kelas,
  Level,
  Program,
  ProgramKind,
} from '@prisma/client'
import { assertTenantAccess, requireRole } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { assertTenantWritable } from '@/lib/subscription/guard'
import { requireTenant } from '@/lib/tenant/context'
import { createProgramSchema, parseOrThrow } from '@/server/actions/schemas'

/**
 * Assert the current session is a tenant-scoped admin allowed to write to
 * `tenantId`, and that the tenant's subscription currently permits writes.
 *
 * Args:
 *   tenantId: Id of the tenant that owns the data being written.
 *
 * Raises:
 *   AuthorizationError: FORBIDDEN for a non-admin role or a tenant mismatch.
 *   SubscriptionError: TENANT_READ_ONLY for an EXPIRED or SUSPENDED tenant.
 */
async function assertAdminWrite(tenantId: string): Promise<void> {
  const user = await requireRole('ADMIN')
  assertTenantAccess(user, tenantId)
  await assertTenantWritable(tenantId)
}

/**
 * Create a program owned by the current admin's tenant.
 *
 * Args:
 *   input: Display name and kind (SPORT or MUSIC) of the new program.
 *
 * Returns:
 *   The newly created program, stamped with the session tenant id.
 *
 * Raises:
 *   AuthorizationError: UNAUTHORIZED without a session, FORBIDDEN for a
 *     non-admin role or an owner without tenant context.
 *   SubscriptionError: TENANT_READ_ONLY when the tenant is read-only.
 *   Error: VALIDATION_ERROR when name/kind fail the Zod schema.
 */
async function _createProgram(input: { name: string; kind: ProgramKind }): Promise<Program> {
  const { tenantId } = await requireTenant()
  await assertAdminWrite(tenantId)
  const payload = parseOrThrow(createProgramSchema, input)
  return db.program.create({ data: { tenantId, name: payload.name, kind: payload.kind } })
}

export const createProgram = withSession(_createProgram)

/**
 * Add a level to a program owned by the current admin's tenant.
 *
 * Args:
 *   programId: Id of the program that owns the level.
 *   name: Display name of the level.
 *   order: Position of the level in the program's ladder.
 *
 * Returns:
 *   The newly created level.
 *
 * Raises:
 *   AuthorizationError: FORBIDDEN when the program belongs to another tenant.
 *   SubscriptionError: TENANT_READ_ONLY when the tenant is read-only.
 */
async function _addLevel(programId: string, name: string, order: number): Promise<Level> {
  await requireTenant()
  const program = await db.program.findUniqueOrThrow({ where: { id: programId } })
  await assertAdminWrite(program.tenantId)
  return db.level.create({ data: { programId, name, order } })
}

export const addLevel = withSession(_addLevel)

/**
 * Add a checklist item to one of a program's levels.
 *
 * Args:
 *   programId: Id of the program that owns the checklist.
 *   levelId: Id of the level the item is grouped under.
 *   name: Display name of the checklist item.
 *   order: Position of the item within the level.
 *
 * Returns:
 *   The newly created checklist item.
 *
 * Raises:
 *   Error: LEVEL_PROGRAM_MISMATCH when the level belongs to another program.
 *   AuthorizationError: FORBIDDEN when the program belongs to another tenant.
 *   SubscriptionError: TENANT_READ_ONLY when the tenant is read-only.
 */
async function _addChecklistItem(
  programId: string,
  levelId: string,
  name: string,
  order: number,
): Promise<ChecklistItem> {
  await requireTenant()
  const program = await db.program.findUniqueOrThrow({ where: { id: programId } })
  await assertAdminWrite(program.tenantId)
  const level = await db.level.findUniqueOrThrow({ where: { id: levelId } })
  if (level.programId !== programId) {
    throw new Error('LEVEL_PROGRAM_MISMATCH: level does not belong to program')
  }
  return db.checklistItem.create({ data: { programId, levelId, name, order } })
}

export const addChecklistItem = withSession(_addChecklistItem)

/**
 * Create a class (kelas) under a program owned by the current admin's tenant.
 *
 * Args:
 *   input: Id of the parent program and display name of the new class.
 *
 * Returns:
 *   The newly created class, stamped with the program's tenant id.
 *
 * Raises:
 *   AuthorizationError: FORBIDDEN when the program belongs to another tenant.
 *   SubscriptionError: TENANT_READ_ONLY when the tenant is read-only.
 */
async function _createKelas(input: { programId: string; name: string }): Promise<Kelas> {
  await requireTenant()
  const program = await db.program.findUniqueOrThrow({ where: { id: input.programId } })
  await assertAdminWrite(program.tenantId)
  return db.kelas.create({
    data: { tenantId: program.tenantId, programId: input.programId, name: input.name },
  })
}

export const createKelas = withSession(_createKelas)

/**
 * Enroll a tenant's student in one of the tenant's classes.
 *
 * Args:
 *   kelasId: Id of the class to enroll the student in.
 *   studentId: Id of the student to enroll.
 *
 * Returns:
 *   The newly created enrollment.
 *
 * Raises:
 *   Error: TENANT_MISMATCH when the student belongs to another tenant, or
 *     DUPLICATE_ENROLLMENT when the pair is already enrolled.
 *   AuthorizationError: FORBIDDEN when the class belongs to another tenant.
 *   SubscriptionError: TENANT_READ_ONLY when the tenant is read-only.
 */
async function _enrollStudent(kelasId: string, studentId: string): Promise<Enrollment> {
  await requireTenant()
  const kelas = await db.kelas.findUniqueOrThrow({ where: { id: kelasId } })
  await assertAdminWrite(kelas.tenantId)
  const student = await db.student.findUniqueOrThrow({ where: { id: studentId } })
  if (student.tenantId !== kelas.tenantId) {
    throw new Error('TENANT_MISMATCH: student and kelas belong to different tenants')
  }
  const existing = await db.enrollment.findFirst({ where: { kelasId, studentId } })
  if (existing !== null) {
    throw new Error('DUPLICATE_ENROLLMENT: student already enrolled in this kelas')
  }
  return db.enrollment.create({ data: { kelasId, studentId } })
}

export const enrollStudent = withSession(_enrollStudent)
