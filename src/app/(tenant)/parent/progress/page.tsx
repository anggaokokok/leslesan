import { withSession } from '@/lib/auth/boundary'
import { requireRole } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { formatProgress } from '@/lib/parent/format'
import { loadParentChildren } from '@/lib/parent/children'
import {
  coachNotes,
  foldChecklistValues,
  loadStudentChecklist,
  resolveCurrentLevelId,
} from '@/lib/parent/view'
import { buildProgress, predicateFor } from '@/lib/policy/projection'
import {
  getActivePolicyDocument,
  getActivePolicyVersion,
} from '@/lib/policy/publish'
import { requireTenant } from '@/lib/tenant/context'
import { logout } from '@/server/actions/auth'

// Auth-guarded page: never prerender at build time (no session cookie there).
export const dynamic = 'force-dynamic'

/**
 * Parent progress view: one card per child, read-only.
 *
 * Access: requireRole('PARENT') + requireTenant — OWNER/ADMIN/COACH are
 * FORBIDDEN; OWNER has no tenant. Children are loaded with parentId AND
 * tenantId in the WHERE clause (no free-form studentId). Multi-child
 * households render one card each. Per child: active policy + events +
 * LevelProgress → buildProgress → formatProgress; checklist components
 * show a recomputed predicate; coach notes come from event.note.
 */
export default withSession(async function ParentProgressPage() {
  const user = await requireRole('PARENT')
  const { tenantId } = await requireTenant()

  async function logoutAction(): Promise<void> {
    'use server'
    await logout()
  }

  const [policy, policyVersion, children] = await Promise.all([
    getActivePolicyDocument(tenantId),
    getActivePolicyVersion(tenantId),
    loadParentChildren(user.id, tenantId),
  ])

  const rows = await Promise.all(
    children.map(async (student) => {
      const [events, currentLevelId, checklistItems] = await Promise.all([
        db.assessmentEvent.findMany({
          where: { studentId: student.id },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        }),
        resolveCurrentLevelId(student),
        loadStudentChecklist(student.id),
      ])

      const progress = buildProgress({
        events,
        policy,
        policyVersion,
        currentLevelId,
      })
      const formatted = formatProgress(progress, policy)
      const values = foldChecklistValues(events)

      const components = checklistItems.map((item) => {
        const value = values.get(item.id)
        return {
          id: item.id,
          name: item.name,
          value: value ?? null,
          predicate: value !== undefined ? predicateFor(value, policy) : '',
        }
      })

      return {
        student,
        formatted,
        components,
        notes: coachNotes(events),
      }
    }),
  )

  return (
    <main className="mx-auto max-w-3xl p-6">
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Progres Anak</h1>
          <p className="text-sm text-gray-600">
            Tampilan sadar mekanisme — predikat dihitung dari config, bukan disimpan.
          </p>
        </div>
        <form action={logoutAction}>
          <button type="submit" className="rounded border px-3 py-1 text-sm">
            Keluar
          </button>
        </form>
      </div>

      {rows.length === 0 && (
        <p className="rounded border border-yellow-300 bg-yellow-50 p-4 text-sm">
          Belum ada anak terdaftar untuk akun ini.
        </p>
      )}

      {rows.map(({ student, formatted, components, notes }) => (
        <section
          key={student.id}
          className="mb-6 rounded border bg-white p-4 shadow-sm"
        >
          <h2 className="mb-2 text-lg font-semibold">{student.name}</h2>

          <p className="mb-1 text-base font-medium">{formatted.headline}</p>
          <p className="mb-2 text-sm text-gray-600">{formatted.detail}</p>
          {formatted.predicate.length > 0 && (
            <p className="mb-3 text-sm">
              Predikat:{' '}
              <span className="rounded bg-blue-100 px-2 py-0.5 font-semibold text-blue-800">
                {formatted.predicate}
              </span>
            </p>
          )}

          {components.length > 0 && (
            <div className="mb-3">
              <h3 className="mb-1 text-sm font-semibold text-gray-700">
                Komponen latihan
              </h3>
              <ul className="flex flex-col gap-1">
                {components.map((c) => (
                  <li
                    key={c.id}
                    className="flex items-center justify-between text-sm"
                  >
                    <span>{c.name}</span>
                    <span className="text-gray-600">
                      {c.value === null ? '—' : c.value}
                      {c.predicate.length > 0 && (
                        <span className="ml-2 rounded bg-gray-100 px-1.5 py-0.5 text-xs">
                          {c.predicate}
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {notes.length > 0 && (
            <div>
              <h3 className="mb-1 text-sm font-semibold text-gray-700">
                Catatan pelatih
              </h3>
              <ul className="flex flex-col gap-1">
                {notes.map((n) => (
                  <li key={n.id} className="text-sm text-gray-600">
                    <span className="text-xs text-gray-400">
                      {n.at.toLocaleDateString('id-ID')}
                    </span>{' '}
                    {n.note}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      ))}
    </main>
  )
})
