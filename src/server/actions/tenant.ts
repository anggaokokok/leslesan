'use server'

import type { Tenant, TenantStatus } from '@prisma/client'
import { assertTenantAccess, requireRole } from '@/lib/auth/session'
import { db } from '@/lib/db'

/**
 * List every tenant on the platform, regardless of subscription status.
 *
 * Returns:
 *   All tenants visible to the platform owner.
 *
 * Raises:
 *   AuthorizationError: UNAUTHORIZED without a session, FORBIDDEN for non-owner.
 */
export async function listTenants(): Promise<Tenant[]> {
  await requireRole('OWNER')
  return db.tenant.findMany()
}

/**
 * Create a new tenant; Prisma applies the default TRIAL status.
 *
 * Args:
 *   input: Display name and unique slug for the new tenant.
 *
 * Returns:
 *   The newly created tenant.
 *
 * Raises:
 *   AuthorizationError: UNAUTHORIZED without a session, FORBIDDEN for non-owner.
 */
export async function createTenant(input: { name: string; slug: string }): Promise<Tenant> {
  await requireRole('OWNER')
  return db.tenant.create({ data: input })
}

/**
 * Change a tenant's subscription status.
 *
 * Args:
 *   tenantId: Id of the tenant to update.
 *   status: New subscription status.
 *
 * Returns:
 *   The updated tenant.
 *
 * Raises:
 *   AuthorizationError: UNAUTHORIZED without a session, FORBIDDEN for non-owner
 *     or a tenant mismatch.
 */
export async function setTenantStatus(tenantId: string, status: TenantStatus): Promise<Tenant> {
  const user = await requireRole('OWNER')
  assertTenantAccess(user, tenantId)
  return db.tenant.update({ where: { id: tenantId }, data: { status } })
}

/**
 * Assign a subscription plan and expiry date to a tenant.
 *
 * Quota fields on the plan are display-only in v1 and are not enforced here.
 *
 * Args:
 *   tenantId: Id of the tenant to update.
 *   planId: Id of the plan to attach.
 *   expiresAt: Subscription expiry timestamp.
 *
 * Returns:
 *   The updated tenant.
 *
 * Raises:
 *   AuthorizationError: UNAUTHORIZED without a session, FORBIDDEN for non-owner
 *     or a tenant mismatch.
 */
export async function assignPlan(
  tenantId: string,
  planId: string,
  expiresAt: Date,
): Promise<Tenant> {
  const user = await requireRole('OWNER')
  assertTenantAccess(user, tenantId)
  return db.tenant.update({ where: { id: tenantId }, data: { planId, expiresAt } })
}
