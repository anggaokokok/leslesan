import { withSession } from '@/lib/auth/boundary'
import { requireTenant } from '@/lib/tenant/context'
import { logout } from '@/server/actions/auth'
import { createUser, listTenantUsers } from '@/server/actions/user'
import { revalidatePath } from 'next/cache'

// Auth-guarded page: never prerender at build time (no session cookie there).
export const dynamic = 'force-dynamic'

/**
 * Admin account provisioning for COACH and PARENT users of this tenant.
 *
 * withSession establishes ALS so requireTenant and the actions observe the
 * signed-cookie session. OWNER is rejected by requireTenant (no tenantId).
 * There is deliberately no edit/delete form: Student.parentId is a scalar
 * with no FK, so removing a parent would silently orphan its students.
 */
export default withSession(async function UsersPage() {
  await requireTenant()

  async function createUserAction(formData: FormData): Promise<void> {
    'use server'
    await createUser({
      email: String(formData.get('email') ?? ''),
      password: String(formData.get('password') ?? ''),
      role: String(formData.get('role') ?? ''),
    })
    revalidatePath('/admin/users')
  }

  async function logoutAction(): Promise<void> {
    'use server'
    await logout()
  }

  const users = await listTenantUsers()

  return (
    <main className="mx-auto max-w-4xl p-6">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Admin — Pelatih &amp; Wali</h1>
        <form action={logoutAction}>
          <button type="submit" className="rounded border px-3 py-1 text-sm">
            Keluar
          </button>
        </form>
      </div>

      <form action={createUserAction} className="mb-6 flex flex-wrap gap-2">
        <input
          name="email"
          type="email"
          placeholder="Email akun"
          required
          className="rounded border px-2 py-1"
        />
        <input
          name="password"
          type="password"
          placeholder="Password (min. 12 karakter)"
          required
          className="rounded border px-2 py-1"
        />
        <select name="role" className="rounded border px-2 py-1" aria-label="Role akun">
          <option value="COACH">Pelatih (COACH)</option>
          <option value="PARENT">Wali (PARENT)</option>
        </select>
        <button type="submit" className="rounded bg-blue-600 px-3 py-1 text-white">
          Tambah akun
        </button>
      </form>

      {users.length === 0 ? (
        <p className="rounded border border-yellow-300 bg-yellow-50 p-4 text-sm">
          Belum ada akun pelatih atau wali. Tambahkan lewat form di atas.
        </p>
      ) : (
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b">
              <th className="py-2 pr-2">Email</th>
              <th className="py-2 pr-2">Role</th>
              <th className="py-2">ID</th>
            </tr>
          </thead>
          <tbody>
            {users.map((user) => (
              <tr key={user.id} className="border-b align-top">
                <td className="py-2 pr-2 font-semibold">{user.email}</td>
                <td className="py-2 pr-2">{user.role}</td>
                <td className="py-2 text-gray-500">{user.id}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  )
})
