import { withSession } from '@/lib/auth/boundary'
import { ProgramKind } from '@prisma/client'
import { db } from '@/lib/db'
import { requireTenant } from '@/lib/tenant/context'
import {
  addChecklistItem,
  addLevel,
  createKelas,
  createProgram,
  enrollStudent,
} from '@/server/actions/program'
import { listStudents } from '@/server/actions/student'
import { logout } from '@/server/actions/auth'
import { revalidatePath } from 'next/cache'

// Auth-guarded page: never prerender at build time (no session cookie there).
export const dynamic = 'force-dynamic'

/**
 * Admin setup for programs, levels, checklists, classes, and enrollments.
 *
 * withSession establishes ALS so requireTenant and nested actions see the
 * signed-cookie session. OWNER is rejected by requireTenant (no tenantId).
 */
export default withSession(async function ProgramsPage() {
  const { tenantId } = await requireTenant()

  async function createProgramAction(formData: FormData): Promise<void> {
    'use server'
    await createProgram({
      name: String(formData.get('name') ?? ''),
      kind: String(formData.get('kind') ?? '') as ProgramKind,
    })
    revalidatePath('/admin/programs')
  }

  async function addLevelAction(formData: FormData): Promise<void> {
    'use server'
    await addLevel(
      String(formData.get('programId') ?? ''),
      String(formData.get('name') ?? ''),
      Number(formData.get('order') ?? 0),
    )
    revalidatePath('/admin/programs')
  }

  async function addChecklistItemAction(formData: FormData): Promise<void> {
    'use server'
    await addChecklistItem(
      String(formData.get('programId') ?? ''),
      String(formData.get('levelId') ?? ''),
      String(formData.get('name') ?? ''),
      Number(formData.get('order') ?? 0),
    )
    revalidatePath('/admin/programs')
  }

  async function createKelasAction(formData: FormData): Promise<void> {
    'use server'
    await createKelas({
      programId: String(formData.get('programId') ?? ''),
      name: String(formData.get('name') ?? ''),
    })
    revalidatePath('/admin/programs')
  }

  async function enrollStudentAction(formData: FormData): Promise<void> {
    'use server'
    await enrollStudent(
      String(formData.get('kelasId') ?? ''),
      String(formData.get('studentId') ?? ''),
    )
    revalidatePath('/admin/programs')
  }

  async function logoutAction(): Promise<void> {
    'use server'
    await logout()
  }

  const [programs, students] = await Promise.all([
    db.program.findMany({
      where: { tenantId },
      include: { levels: { orderBy: { order: 'asc' } }, kelas: true },
    }),
    listStudents(),
  ])

  return (
    <main className="mx-auto max-w-6xl p-6">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Admin — Setup Program dan Kelas</h1>
        <form action={logoutAction}>
          <button type="submit" className="rounded border px-3 py-1 text-sm">
            Keluar
          </button>
        </form>
      </div>

      <form action={createProgramAction} className="mb-6 flex flex-wrap gap-2">
        <input
          name="name"
          placeholder="Nama program"
          required
          className="rounded border px-2 py-1"
        />
        <select name="kind" className="rounded border px-2 py-1">
          {Object.values(ProgramKind).map((kind) => (
            <option key={kind} value={kind}>
              {kind}
            </option>
          ))}
        </select>
        <button type="submit" className="rounded bg-blue-600 px-3 py-1 text-white">
          Buat program
        </button>
      </form>

      {programs.map((program) => (
        <section key={program.id} className="mb-8 rounded border p-4">
          <h2 className="mb-2 text-xl font-semibold">
            {program.name} ({program.kind})
          </h2>

          <form action={addLevelAction} className="mb-2 flex flex-wrap gap-2">
            <input type="hidden" name="programId" value={program.id} />
            <input
              name="name"
              placeholder="Nama jenjang"
              required
              className="rounded border px-2 py-1"
            />
            <input
              name="order"
              type="number"
              min={1}
              defaultValue={1}
              className="w-20 rounded border px-2 py-1"
            />
            <button type="submit" className="rounded bg-green-600 px-3 py-1 text-white">
              Tambah jenjang
            </button>
          </form>

          <ul className="mb-2">
            {program.levels.map((level) => (
              <li key={level.id} className="mb-1">
                <span>
                  {level.order}. {level.name}
                </span>
                <form action={addChecklistItemAction} className="ml-4 flex flex-wrap gap-2">
                  <input type="hidden" name="programId" value={program.id} />
                  <input type="hidden" name="levelId" value={level.id} />
                  <input
                    name="name"
                    placeholder="Item checklist"
                    required
                    className="rounded border px-2 py-1"
                  />
                  <input
                    name="order"
                    type="number"
                    min={1}
                    defaultValue={1}
                    className="w-20 rounded border px-2 py-1"
                  />
                  <button type="submit" className="rounded bg-green-600 px-3 py-1 text-white">
                    Tambah item
                  </button>
                </form>
              </li>
            ))}
          </ul>

          <form action={createKelasAction} className="mb-2 flex flex-wrap gap-2">
            <input type="hidden" name="programId" value={program.id} />
            <input
              name="name"
              placeholder="Nama kelas"
              required
              className="rounded border px-2 py-1"
            />
            <button type="submit" className="rounded bg-blue-600 px-3 py-1 text-white">
              Buat kelas
            </button>
          </form>

          <ul>
            {program.kelas.map((kelas) => (
              <li key={kelas.id} className="mb-1">
                <span>{kelas.name}</span>
                <form action={enrollStudentAction} className="ml-4 flex flex-wrap gap-2">
                  <input type="hidden" name="kelasId" value={kelas.id} />
                  {students.length === 0 ? (
                    <span className="text-sm text-gray-600">
                      Belum ada murid — buat di Murid
                    </span>
                  ) : (
                    <select name="studentId" className="rounded border px-2 py-1">
                      {students.map((student) => (
                        <option key={student.id} value={student.id}>
                          {student.name}
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    type="submit"
                    disabled={students.length === 0}
                    className="rounded bg-green-600 px-3 py-1 text-white disabled:opacity-50"
                  >
                    Daftarkan murid
                  </button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  )
})
