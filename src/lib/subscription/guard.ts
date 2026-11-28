import type { TenantStatus } from '@prisma/client'
import { db } from '@/lib/db'

/** Stable, machine-readable subscription failure codes. */
export type SubscriptionErrorCode = 'TENANT_READ_ONLY'

/**
 * Subscription failure carrying a stable code so callers never parse the
 * human-readable message to decide how to respond.
 */
export class SubscriptionError extends Error {
  readonly code: SubscriptionErrorCode

  constructor(code: SubscriptionErrorCode, detail: string) {
    super(`${code}: ${detail}`)
    this.name = 'SubscriptionError'
    this.code = code
  }
}

/** Statuses whose tenants may read data but must not write it. */
const READ_ONLY_STATUSES: readonly TenantStatus[] = ['EXPIRED', 'SUSPENDED']

/**
 * Assert that a tenant may accept writes.
 *
 * Reads the tenant's current status from the database. TRIAL and ACTIVE
 * tenants are writable; EXPIRED and SUSPENDED tenants are read-only. A
 * missing tenant is also rejected — we never allow writes when the tenant
 * cannot be proven writable. Reads are never restricted here — callers use
 * this guard only before a write.
 *
 * Args:
 *   tenantId: Id of the tenant that owns the data being written.
 *
 * Raises:
 *   SubscriptionError: TENANT_READ_ONLY when the tenant is missing, EXPIRED,
 *     or SUSPENDED.
 */
export async function assertTenantWritable(tenantId: string): Promise<void> {
  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { status: true },
  })

  if (tenant === null) {
    throw new SubscriptionError('TENANT_READ_ONLY', `tenant ${tenantId} not found`)
  }

  if (READ_ONLY_STATUSES.includes(tenant.status)) {
    throw new SubscriptionError('TENANT_READ_ONLY', `tenant ${tenantId} is read-only`)
  }
}
