import { withSession } from '@/lib/auth/boundary'
import { db } from '@/lib/db'
import { getActivePolicyVersion } from '@/lib/policy/publish'
import { requireTenant } from '@/lib/tenant/context'
import { logout } from '@/server/actions/auth'
import { PolicyWorkbench } from './workbench'

// Auth-guarded page: never prerender at build time (no session cookie there).
export const dynamic = 'force-dynamic'

/**
 * Starter document shown when the tenant has never published a policy.
 * Valid against the closed schema: POINTS sum ≥ 60 gated by a coach approver.
 */
const DEFAULT_TEMPLATE = {
  mechanism: 'POINTS',
  rule: {
    type: 'and',
    nodes: [
      { type: 'sum', source: 'points', min: 60 },
      { type: 'approver', role: 'COACH' },
    ],
  },
  predicates: [
    { label: 'Baik', min: 7 },
    { label: 'Cukup', min: 5 },
  ],
}

/**
 * Admin policy console: template/current JSON → dry-run table → publish.
 *
 * withSession establishes ALS so requireTenant and the client-invoked
 * actions see the signed-cookie session. OWNER is rejected by
 * requireTenant (no tenantId); the actions re-check ADMIN themselves.
 */
export default withSession(async function PolicyPage() {
  const { tenantId } = await requireTenant()

  async function logoutAction(): Promise<void> {
    'use server'
    await logout()
  }

  const [activeVersion, policies] = await Promise.all([
    getActivePolicyVersion(tenantId),
    db.policy.findMany({ where: { tenantId }, orderBy: { version: 'desc' } }),
  ])

  const latest = policies[0]
  const initialDocument = JSON.stringify(latest?.document ?? DEFAULT_TEMPLATE, null, 2)

  return (
    <main className="mx-auto max-w-4xl p-6">
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Admin — Policy Kenaikan Level</h1>
          <p className="text-sm text-gray-600">
            Versi aktif: <span className="font-semibold">v{activeVersion}</span>
            {policies.length === 0 && ' (implisit — belum ada publish)'}
          </p>
        </div>
        <form action={logoutAction}>
          <button type="submit" className="rounded border px-3 py-1 text-sm">
            Keluar
          </button>
        </form>
      </div>

      <PolicyWorkbench initialDocument={initialDocument} />

      <section className="rounded border p-4">
        <h2 className="mb-2 text-lg font-semibold">Riwayat publish (append-only)</h2>
        {policies.length === 0 ? (
          <p className="text-sm text-gray-600">Belum ada policy dipublish.</p>
        ) : (
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b">
                <th className="py-1 pr-2">Versi</th>
                <th className="py-1 pr-2">Effective from</th>
                <th className="py-1">Published at</th>
              </tr>
            </thead>
            <tbody>
              {policies.map((policy) => (
                <tr key={policy.id} className="border-b">
                  <td className="py-2 pr-2 font-semibold">v{policy.version}</td>
                  <td className="py-2 pr-2">{policy.effectiveFrom.toLocaleString('id-ID')}</td>
                  <td className="py-2">{policy.publishedAt.toLocaleString('id-ID')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
  )
})
