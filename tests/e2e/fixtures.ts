/**
 * Shared E2E DB fixtures via Prisma (test/CI only — never production seed).
 *
 * Auth accounts mirror scripts/seed-auth.ts (owner/admin) plus a COACH
 * used by the scoring flow. Domain rows cover program → level → checklist
 * → kelas → murid → enrollment → class session for /coach/sessions/[id].
 */
import { db } from '../../src/lib/db'
import { hashPassword } from '../../src/lib/auth/password'

/** Known password for E2E logins (overridable via env). */
export const E2E_PASSWORD = process.env.E2E_PASSWORD ?? 'E2ePassword!123'

/** Fixed seed emails used across specs. */
export const OWNER_EMAIL = 'owner@les.test'
export const ADMIN_EMAIL = 'admin@les.test'
export const COACH_EMAIL = 'coach@les.test'

/** Result of seedCoachFlow — ids needed by coach/policy specs. */
export type CoachFlowFixture = {
  tenantId: string
  coachUserId: string
  sessionId: string
  kelasName: string
  studentId: string
  studentName: string
  secondStudentId: string
  checklistItemId: string
  checklistLabel: string
}

/**
 * Upsert the shared tenant + OWNER + ADMIN accounts (same shape as seed-auth).
 *
 * Returns:
 *   The les-demo tenant id.
 *
 * Raises:
 *   Error: When hashing or DB access fails.
 */
export async function ensureBaseAuth(): Promise<string> {
  const passwordHash = await hashPassword(E2E_PASSWORD)

  const tenant = await db.tenant.upsert({
    where: { slug: 'les-demo' },
    update: { status: 'ACTIVE' },
    create: { name: 'Les Demo', slug: 'les-demo', status: 'ACTIVE' },
  })

  await db.user.upsert({
    where: { email: OWNER_EMAIL },
    update: { passwordHash, role: 'OWNER', tenantId: null },
    create: {
      email: OWNER_EMAIL,
      role: 'OWNER',
      tenantId: null,
      passwordHash,
    },
  })

  await db.user.upsert({
    where: { email: ADMIN_EMAIL },
    update: { passwordHash, role: 'ADMIN', tenantId: tenant.id },
    create: {
      email: ADMIN_EMAIL,
      role: 'ADMIN',
      tenantId: tenant.id,
      passwordHash,
    },
  })

  return tenant.id
}

/**
 * Seed a plan so the owner "Tetapkan paket" select has options.
 *
 * Returns:
 *   The created plan id.
 */
export async function ensurePlan(): Promise<string> {
  const plan = await db.plan.upsert({
    where: { id: 'e2e-plan' },
    update: { name: 'Paket E2E' },
    create: {
      id: 'e2e-plan',
      name: 'Paket E2E',
      maxStudents: 50,
      maxCoaches: 10,
    },
  })
  return plan.id
}

/**
 * Seed full coach-scoring domain under the shared tenant.
 *
 * Idempotent per call: creates a fresh session row each time so scoring
 * specs never collide on clientKey/idempotency from prior runs.
 *
 * Returns:
 *   Ids required by the coach session page and assertions.
 *
 * Raises:
 *   Error: When hashing or DB access fails.
 */
export async function seedCoachFlow(): Promise<CoachFlowFixture> {
  const tenantId = await ensureBaseAuth()
  const passwordHash = await hashPassword(E2E_PASSWORD)
  const stamp = Date.now()

  const coach = await db.user.upsert({
    where: { email: COACH_EMAIL },
    update: { passwordHash, role: 'COACH', tenantId },
    create: {
      email: COACH_EMAIL,
      role: 'COACH',
      tenantId,
      passwordHash,
    },
  })

  const program = await db.program.upsert({
    where: { id: 'e2e-program-renang' },
    update: { tenantId, name: 'Renang E2E', kind: 'SPORT' },
    create: {
      id: 'e2e-program-renang',
      tenantId,
      name: 'Renang E2E',
      kind: 'SPORT',
    },
  })

  const level = await db.level.upsert({
    where: { id: 'e2e-level-pemula' },
    update: { programId: program.id, name: 'Pemula E2E', order: 1 },
    create: {
      id: 'e2e-level-pemula',
      programId: program.id,
      name: 'Pemula E2E',
      order: 1,
    },
  })

  const checklistLabel = 'Gaya bebas E2E'
  const checklist = await db.checklistItem.upsert({
    where: { id: 'e2e-checklist-gaya' },
    update: { programId: program.id, levelId: level.id, name: checklistLabel, order: 1 },
    create: {
      id: 'e2e-checklist-gaya',
      programId: program.id,
      levelId: level.id,
      name: checklistLabel,
      order: 1,
    },
  })

  const kelasId = `e2e-kelas-${stamp}`
  const kelas = await db.kelas.create({
    data: {
      id: kelasId,
      tenantId,
      programId: program.id,
      name: `Senin E2E ${kelasId}`,
    },
  })

  const studentName = `Murid E2E ${stamp}`
  const student = await db.student.create({
    data: { tenantId, name: studentName },
  })

  await db.enrollment.create({
    data: {
      kelasId: kelas.id,
      studentId: student.id,
    },
  })

  // Second enrolled student drives the "Simpan & lanjut" anchor target.
  const secondStudent = await db.student.create({
    data: { tenantId, name: `Murid Kedua E2E ${stamp}` },
  })
  await db.enrollment.create({
    data: { kelasId: kelas.id, studentId: secondStudent.id },
  })

  const session = await db.classSession.create({
    data: {
      kelasId: kelas.id,
      coachId: coach.id,
      heldAt: new Date(),
    },
  })

  return {
    tenantId,
    coachUserId: coach.id,
    sessionId: session.id,
    kelasName: kelas.name,
    studentId: student.id,
    studentName,
    secondStudentId: secondStudent.id,
    checklistItemId: checklist.id,
    checklistLabel,
  }
}

/**
 * Ensure at least one student exists under the shared tenant (policy dry-run).
 *
 * Returns:
 *   The student id (existing or newly created).
 */
export async function ensureStudentForPolicy(): Promise<string> {
  const tenantId = await ensureBaseAuth()
  const existing = await db.student.findFirst({
    where: { tenantId },
    orderBy: { name: 'asc' },
  })
  if (existing !== null) {
    return existing.id
  }
  const created = await db.student.create({
    data: { tenantId, name: `Policy Murid ${Date.now()}` },
  })
  return created.id
}
