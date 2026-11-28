import { withSession } from '@/lib/auth/boundary'
import { db } from '@/lib/db'
import { requireTenant } from '@/lib/tenant/context'
import { createStudent, deleteStudent, updateStudent } from '@/server/actions/student'
import { logout } from '@/server/actions/auth'
import { revalidatePath } from 'next/cache'

// Auth-guarded page: never prerender at build time (no session cookie there).
export const dynamic = 'force-dynamic'

/**
 * Admin student roster: create, edit, delete, and list students for the tenant.
 *
 * withSession establishes ALS so requireTenant and the actions observe the
 * signed-cookie session. OWNER is rejected by requireTenant (no tenantId).
 * parentId is optional — empty select means no guardian link yet.
 */
export default withSession(async function StudentsPage() {
  const { tenantId } = await requireTenant()

  async function createStudentAction(formData: FormData): Promise<void> {
    'use server'
    const parentId = String(formData.get('parentId') ?? '').trim()
    await createStudent({
      name: String(formData.get('name') ?? ''),
      parentId: parentId.length > 0 ? parentId : null,
    })
    // Without this Next skips the post-action flight re-render (pathWasRevalidated=false).
    revalidatePath('/admin/students')
  }

  async function updateStudentAction(formData: FormData): Promise<void> {
    'use server'
    const parentId = String(formData.get('parentId') ?? '').trim()
    await updateStudent({
      id: String(formData.get('id') ?? ''),
      name: String(formData.get('name') ?? ''),
      parentId: parentId.length > 0 ? parentId : null,
    })
    revalidatePath('/admin/students')
  }

  async function deleteStudentAction(formData: FormData): Promise<void> {
    'use server'
    await deleteStudent({ id: String(formData.get('id') ?? '') })
    revalidatePath('/admin/students')
  }

  async function logoutAction(): Promise<void> {
    'use server'
    await logout()
  }

  const [students, parents] = await Promise.all([
    db.student.findMany({ where: { tenantId }, orderBy: { name: 'asc' } }),
    db.user.findMany({
      where: { tenantId, role: 'PARENT' },
      orderBy: { email: 'asc' },
    }),
  ])

  return (
    <main className="mx-auto max-w-4xl p-6">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Admin — Murid</h1>
        <form action={logoutAction}>
          <button type="submit" className="rounded border px-3 py-1 text-sm">
            Keluar
          </button>
        </form>
      </div>

      <form action={createStudentAction} className="mb-6 flex flex-wrap gap-2">
        <input
          name="name"
          placeholder="Nama murid"
          required
          className="rounded border px-2 py-1"
        />
        <select name="parentId" className="rounded border px-2 py-1">
          <option value="">Tanpa wali</option>
          {parents.map((parent) => (
            <option key={parent.id} value={parent.id}>
              {parent.email}
            </option>
          ))}
        </select>
        <button type="submit" className="rounded bg-blue-600 px-3 py-1 text-white">
          Tambah murid
        </button>
      </form>

      {students.length === 0 ? (
        <p className="rounded border border-yellow-300 bg-yellow-50 p-4 text-sm">
          Belum ada murid. Tambahkan lewat form di atas.
        </p>
      ) : (
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b">
              <th className="py-2 pr-2">Nama</th>
              <th className="py-2 pr-2">Wali (parentId)</th>
              <th className="py-2 pr-2">ID</th>
              <th className="py-2">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {students.map((student) => (
              <tr key={student.id} className="border-b align-top">
                <td className="py-2 pr-2 font-semibold">{student.name}</td>
                <td className="py-2 pr-2">{student.parentId ?? '—'}</td>
                <td className="py-2 pr-2 text-gray-500">{student.id}</td>
                <td className="py-2">
                  <div className="flex flex-col gap-2">
                    <form action={updateStudentAction} className="flex flex-wrap gap-1">
                      <input type="hidden" name="id" value={student.id} />
                      <input
                        name="name"
                        defaultValue={student.name}
                        required
                        aria-label={`Nama murid ${student.name}`}
                        className="w-36 rounded border px-2 py-1"
                      />
                      <select
                        name="parentId"
                        defaultValue={student.parentId ?? ''}
                        aria-label={`Wali murid ${student.name}`}
                        className="rounded border px-2 py-1"
                      >
                        <option value="">Tanpa wali</option>
                        {parents.map((parent) => (
                          <option key={parent.id} value={parent.id}>
                            {parent.email}
                          </option>
                        ))}
                      </select>
                      <button
                        type="submit"
                        className="rounded bg-amber-600 px-2 py-1 text-white"
                      >
                        Simpan
                      </button>
                    </form>
                    <form action={deleteStudentAction}>
                      <input type="hidden" name="id" value={student.id} />
                      <button
                        type="submit"
                        aria-label={`Hapus murid ${student.name}`}
                        className="rounded border border-red-300 px-2 py-1 text-red-700"
                      >
                        Hapus
                      </button>
                    </form>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  )
})
