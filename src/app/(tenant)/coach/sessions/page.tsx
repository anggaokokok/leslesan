import { withSession } from '@/lib/auth/boundary'
import { requireTenant } from '@/lib/tenant/context'
import { logout } from '@/server/actions/auth'
import { createSession, listSessions, listSessionSetup } from '@/server/actions/session'
import Link from 'next/link'
import { revalidatePath } from 'next/cache'

// Auth-guarded page: never prerender at build time (no session cookie there).
export const dynamic = 'force-dynamic'

/**
 * Training-session index for COACH and ADMIN.
 *
 * withSession establishes ALS so requireTenant and listSessions observe the
 * signed-cookie session. OWNER is rejected by requireTenant (no tenantId).
 * Each row links to the scoring screen with a stable, locale-formatted label.
 */
export default withSession(async function SessionsPage() {
  await requireTenant()

  async function createSessionAction(formData: FormData): Promise<void> {
    'use server'
    const heldAt = new Date(String(formData.get('heldAt') ?? ''))
    await createSession(
      String(formData.get('kelasId') ?? ''),
      String(formData.get('coachId') ?? ''),
      heldAt,
    )
    revalidatePath('/coach/sessions')
  }

  async function logoutAction(): Promise<void> {
    'use server'
    await logout()
  }

  const [sessions, setup] = await Promise.all([listSessions(), listSessionSetup()])

  return (
    <main className="mx-auto max-w-4xl p-6">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Sesi Latihan</h1>
        <form action={logoutAction}>
          <button type="submit" className="rounded border px-3 py-1 text-sm">
            Keluar
          </button>
        </form>
      </div>

      <form
        action={createSessionAction}
        className="mb-6 flex flex-wrap items-end gap-2 rounded border bg-white p-4 shadow-sm"
      >
        <label className="flex flex-col gap-1 text-sm">
          Kelas
          <select name="kelasId" className="rounded border px-2 py-1">
            {setup.kelas.map((kelas) => (
              <option key={kelas.id} value={kelas.id}>
                {kelas.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Pelatih
          <select name="coachId" className="rounded border px-2 py-1">
            {setup.coaches.map((coach) => (
              <option key={coach.id} value={coach.id}>
                {coach.email}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Waktu pelatihan
          <input
            name="heldAt"
            type="datetime-local"
            required
            className="rounded border px-2 py-1"
          />
        </label>
        <button type="submit" className="rounded bg-blue-600 px-3 py-2 text-white">
          Buat sesi
        </button>
      </form>

      {sessions.length === 0 ? (
        <p className="rounded border border-yellow-300 bg-yellow-50 p-4 text-sm">
          Belum ada sesi latihan pada tenant ini.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {sessions.map((session) => (
            <li key={session.id} className="rounded border bg-white p-3 shadow-sm">
              <Link
                href={`/coach/sessions/${session.id}`}
                className="text-sm font-medium text-blue-700 hover:underline"
              >
                {session.kelasName} · {session.programName} ·{' '}
                {session.heldAt.toLocaleString('id-ID')}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  )
})
