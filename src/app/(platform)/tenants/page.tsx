import { withSession } from '@/lib/auth/boundary'
import { TenantStatus } from '@prisma/client'
import { db } from '@/lib/db'
import { assignPlan, createTenant, listTenants, setTenantStatus } from '@/server/actions/tenant'
import { revalidatePath } from 'next/cache'

// Auth-guarded page: never prerender at build time (no session cookie there).
export const dynamic = 'force-dynamic'

/**
 * Owner console — list tenants and manage status/plan.
 *
 * Wrapped with withSession so requireRole/listTenants observe a real session.
 * OWNER-only (enforced inside listTenants via requireRole('OWNER')).
 */
export default withSession(async function TenantsPage() {
  async function createTenantAction(formData: FormData): Promise<void> {
    'use server'
    await createTenant({
      name: String(formData.get('name') ?? ''),
      slug: String(formData.get('slug') ?? ''),
    })
    revalidatePath('/tenants')
  }

  async function changeStatusAction(formData: FormData): Promise<void> {
    'use server'
    await setTenantStatus(
      String(formData.get('tenantId') ?? ''),
      String(formData.get('status') ?? '') as TenantStatus,
    )
    revalidatePath('/tenants')
  }

  async function assignPlanAction(formData: FormData): Promise<void> {
    'use server'
    await assignPlan(
      String(formData.get('tenantId') ?? ''),
      String(formData.get('planId') ?? ''),
      new Date(String(formData.get('expiresAt') ?? '')),
    )
    revalidatePath('/tenants')
  }

  const [tenants, plans] = await Promise.all([listTenants(), db.plan.findMany()])
  const plansById = new Map(plans.map((plan) => [plan.id, plan]))

  return (
    <main className="mx-auto max-w-6xl p-6">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Konsol Owner — Daftar Tenant</h1>
        <form action={async () => {
          'use server'
          const { logout } = await import('@/server/actions/auth')
          await logout()
        }}>
          <button type="submit" className="rounded border px-3 py-1 text-sm">
            Keluar
          </button>
        </form>
      </div>

      <form action={createTenantAction} className="mb-6 flex flex-wrap gap-2">
        <input
          name="name"
          placeholder="Nama tenant"
          required
          className="rounded border px-2 py-1"
        />
        <input
          name="slug"
          placeholder="slug-unik"
          required
          className="rounded border px-2 py-1"
        />
        <button type="submit" className="rounded bg-blue-600 px-3 py-1 text-white">
          Buat tenant baru
        </button>
      </form>

      <table className="w-full border-collapse text-left">
        <thead>
          <tr>
            <th className="border-b p-2">Nama</th>
            <th className="border-b p-2">Status</th>
            <th className="border-b p-2">Paket</th>
            <th className="border-b p-2">Kuota Murid</th>
            <th className="border-b p-2">Kuota Pelatih</th>
            <th className="border-b p-2">Berakhir</th>
            <th className="border-b p-2">Aksi</th>
          </tr>
        </thead>
        <tbody>
          {tenants.map((tenant) => {
            const plan = tenant.planId ? plansById.get(tenant.planId) : undefined
            return (
              <tr key={tenant.id}>
                <td className="border-b p-2">{tenant.name}</td>
                <td className="border-b p-2">{tenant.status}</td>
                <td className="border-b p-2">{plan?.name ?? '—'}</td>
                <td className="border-b p-2">{plan?.maxStudents ?? '—'}</td>
                <td className="border-b p-2">{plan?.maxCoaches ?? '—'}</td>
                <td className="border-b p-2">
                  {tenant.expiresAt?.toLocaleDateString('id-ID') ?? '—'}
                </td>
                <td className="border-b p-2">
                  <form action={changeStatusAction} className="flex gap-1">
                    <input type="hidden" name="tenantId" value={tenant.id} />
                    <select name="status" defaultValue={tenant.status}>
                      {Object.values(TenantStatus).map((status) => (
                        <option key={status} value={status}>
                          {status}
                        </option>
                      ))}
                    </select>
                    <button type="submit">Ubah status</button>
                  </form>
                  <form action={assignPlanAction} className="mt-2 flex flex-wrap gap-1">
                    <span className="w-full text-xs font-medium text-gray-600">
                      Tetapkan paket
                    </span>
                    <input type="hidden" name="tenantId" value={tenant.id} />
                    <select
                      name="planId"
                      defaultValue={tenant.planId ?? ''}
                      required
                      className="rounded border px-1 py-0.5 text-sm"
                    >
                      <option value="" disabled>
                        Pilih paket
                      </option>
                      {plans.map((planOption) => (
                        <option key={planOption.id} value={planOption.id}>
                          {planOption.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="date"
                      name="expiresAt"
                      required
                      defaultValue={
                        tenant.expiresAt ? tenant.expiresAt.toISOString().slice(0, 10) : ''
                      }
                      className="rounded border px-1 py-0.5 text-sm"
                    />
                    <button
                      type="submit"
                      className="rounded bg-blue-600 px-2 py-0.5 text-sm text-white"
                    >
                      Simpan paket
                    </button>
                  </form>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </main>
  )
})
