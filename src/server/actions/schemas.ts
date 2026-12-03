import { z } from 'zod'

/**
 * Shared Zod schemas for server-action write payloads.
 *
 * Every write action safe-parses its input against one of these schemas
 * *before* touching the database. External signatures (positional args or
 * the shapes the UI already sends) are unchanged — only validation is added.
 */

/** Trimmed non-empty string with a sane length cap. */
const name = z
  .string()
  .trim()
  .min(1, 'wajib diisi')
  .max(200, 'maksimal 200 karakter')

/** Opaque id coming from a form field or client payload. */
const id = z.string().trim().min(1, 'wajib diisi').max(64, 'tidak valid')

/** createStudent — form fields: name, parentId (optional). */
export const createStudentSchema = z.object({
  name,
  parentId: id.nullish(),
})
export type CreateStudentInput = z.infer<typeof createStudentSchema>

/**
 * createUser — admin provisions a COACH or PARENT account.
 *
 * Role is a closed enum so a form payload cannot escalate to OWNER/ADMIN.
 * Password length is enforced here (server-side), never only in the browser.
 */
export const createUserSchema = z.object({
  email: z.string().trim().min(1, 'wajib diisi').max(320, 'tidak valid'),
  password: z.string().min(12, 'minimal 12 karakter').max(1024, 'tidak valid'),
  role: z.enum(['COACH', 'PARENT']),
})
export type CreateUserInput = z.infer<typeof createUserSchema>

/** updateStudent — form fields: id, name, parentId (optional; null clears). */
export const updateStudentSchema = z.object({
  id,
  name,
  parentId: id.nullish(),
})
export type UpdateStudentInput = z.infer<typeof updateStudentSchema>

/** deleteStudent — form field: id only. */
export const deleteStudentSchema = z.object({ id })
export type DeleteStudentInput = z.infer<typeof deleteStudentSchema>

/** createProgram — form fields: name, kind (SPORT | MUSIC). */
export const createProgramSchema = z.object({
  name,
  kind: z.enum(['SPORT', 'MUSIC']),
})
export type CreateProgramInput = z.infer<typeof createProgramSchema>

/** createSession — positional args collected into one object for parsing. */
export const createSessionSchema = z.object({
  kelasId: id,
  coachId: id,
  heldAt: z.date().refine((value) => !Number.isNaN(value.getTime()), {
    message: 'bukan tanggal valid',
  }),
})
export type CreateSessionInput = z.infer<typeof createSessionSchema>

/** login — positional args collected into one object for parsing. */
export const loginSchema = z.object({
  email: z.string().trim().min(1, 'wajib diisi').max(320, 'tidak valid'),
  password: z.string().min(1, 'wajib diisi').max(1024, 'tidak valid'),
})
export type LoginInput = z.infer<typeof loginSchema>

/**
 * Score-like payloads for the non-checklist writers.
 *
 * Both are finite non-negative numbers: NaN/Infinity would poison the
 * evaluator's sums/averages, and "kosong" (missing field) fails the object.
 */
const boundedScore = z
  .number({ invalid_type_error: 'harus angka' })
  .finite('harus angka berhingga')
  .nonnegative('tidak boleh negatif')

/** recordExam — payload is exactly `{ score }` (evaluator.ts: ExamPayload). */
export const recordExamSchema = z.object({ score: boundedScore })
export type RecordExamPayload = z.infer<typeof recordExamSchema>

/** recordPoints — payload is exactly `{ points }` (a positive delta). */
export const recordPointsSchema = z.object({ points: boundedScore })
export type RecordPointsPayload = z.infer<typeof recordPointsSchema>

/** createTenant — form fields: name, unique slug. */
export const createTenantSchema = z.object({
  name,
  slug: z
    .string()
    .trim()
    .min(1, 'wajib diisi')
    .max(64, 'maksimal 64 karakter')
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'huruf kecil, angka, dan strip saja'),
})
export type CreateTenantInput = z.infer<typeof createTenantSchema>

/** setTenantStatus — positional args collected into one object for parsing. */
export const setTenantStatusSchema = z.object({
  tenantId: id,
  status: z.enum(['TRIAL', 'ACTIVE', 'EXPIRED', 'SUSPENDED']),
})
export type SetTenantStatusInput = z.infer<typeof setTenantStatusSchema>

/** assignPlan — positional args collected into one object for parsing. */
export const assignPlanSchema = z.object({
  tenantId: id,
  planId: id,
  expiresAt: z
    .date()
    .refine((value) => !Number.isNaN(value.getTime()), {
      message: 'bukan tanggal valid',
    }),
})
export type AssignPlanInput = z.infer<typeof assignPlanSchema>

/**
 * Safe-parse `data` against `schema` or throw a stable validation error.
 *
 * Args:
 *   schema: Zod schema for the action payload.
 *   data: Raw input (form-derived or client payload).
 *
 * Returns:
 *   The parsed, narrowed payload.
 *
 * Raises:
 *   Error: VALIDATION_ERROR with a per-field message list when parsing fails.
 */
export function parseOrThrow<T>(
  schema: z.ZodType<T>,
  data: unknown,
): T {
  const result = schema.safeParse(data)
  if (!result.success) {
    const detail = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`)
      .join('; ')
    throw new Error(`VALIDATION_ERROR: ${detail}`)
  }
  return result.data
}
