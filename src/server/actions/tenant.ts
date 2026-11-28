'use server'

import { withSession } from '@/lib/auth/boundary'
import type { Tenant, TenantStatus } from '@prisma/client'
import { assertTenantAccess, requireRole } from '@/lib/auth/session'
import { db } from '@/lib/db'
import {
  assignPlanSchema,
  createTenantSchema,
  parseOrThrow,
  setTenantStatusSchema,
} from '@/server/actions/schemas'

/**
 * List every tenant on the platform, regardless of subscription status.
 *
 * Returns:
 *   All tenants visible to the platform owner.
 *
 * Raises:
 *   AuthorizationError: UNAUTHORIZED without a session, FORBIDDEN for non-owner.
 */
async function _listTenants(): Promise<Tenant[]> {
  await requireRole('OWNER')
  return db.tenant.findMany()
}

export const listTenants = withSession(_listTenants)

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
 *   Error: VALIDATION_ERROR when name/slug fail the Zod schema.
 */
async function _createTenant(input: { name: string; slug: string }): Promise<Tenant> {
  await requireRole('OWNER')
  const payload = parseOrThrow(createTenantSchema, input)
  return db.tenant.create({ data: payload })
}

export const createTenant = withSession(_createTenant)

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
 *   Error: VALIDATION_ERROR when tenantId/status fail the Zod schema.
 */
async function _setTenantStatus(tenantId: string, status: TenantStatus): Promise<Tenant> {
  const user = await requireRole('OWNER')
  assertTenantAccess(user, tenantId)
  const payload = parseOrThrow(setTenantStatusSchema, { tenantId, status })
  return db.tenant.update({
    where: { id: payload.tenantId },
    data: { status: payload.status },
  })
}

export const setTenantStatus = withSession(_setTenantStatus)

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
 *   Error: VALIDATION_ERROR when tenantId/planId/expiresAt fail the Zod schema.
 */
async function _assignPlan(
  tenantId: string,
  planId: string,
  expiresAt: Date,
): Promise<Tenant> {
  const user = await requireRole('OWNER')
  assertTenantAccess(user, tenantId)
  const payload = parseOrThrow(assignPlanSchema, { tenantId, planId, expiresAt })
  return db.tenant.update({
    where: { id: payload.tenantId },
    data: { planId: payload.planId, expiresAt: payload.expiresAt },
  })
}

export const assignPlan = withSession(_assignPlan)
