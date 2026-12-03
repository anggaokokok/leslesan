'use server'

import { withSession } from '@/lib/auth/boundary'
import { hashPassword } from '@/lib/auth/password'
import { assertTenantAccess, requireRole } from '@/lib/auth/session'
import { db } from '@/lib/db'
import { assertTenantWritable } from '@/lib/subscription/guard'
import { requireTenant } from '@/lib/tenant/context'
import { createUserSchema, parseOrThrow } from '@/server/actions/schemas'

/** Public shape returned to the UI — passwordHash never leaves the server. */
export type TenantUser = {
  id: string
  email: string
  role: 'COACH' | 'PARENT'
}

/** Raw form input; role is narrowed by createUserSchema at the action boundary. */
type CreateUserRequest = { email: string; password: string; role: string }

/**
 * Assert the current session is a tenant-scoped admin allowed to write to
 * `tenantId`, and that the tenant subscription currently permits writes.
 *
 * Mirrors assertAdminWrite in student.ts — the same guard for user setup.
 *
 * Args:
 *   tenantId: Id of the tenant that owns the account being written.
 *
 * Raises:
 *   AuthorizationError: FORBIDDEN for a non-admin role or a tenant mismatch.
 *   SubscriptionError: TENANT_READ_ONLY for an EXPIRED or SUSPENDED tenant.
 */
async function assertAdminWrite(tenantId: string): Promise<void> {
  const user = await requireRole('ADMIN')
  assertTenantAccess(user, tenantId)
  await assertTenantWritable(tenantId)
}

/**
 * Provision a COACH or PARENT account inside the current admin's tenant.
 *
 * tenantId always comes from requireTenant(), never from the request. Email is
 * globally unique in the schema; a duplicate yields one generic EMAIL_TAKEN
 * error so callers cannot enumerate which tenant owns the address.
 *
 * Args:
 *   input: Email, plaintext password, and requested COACH/PARENT role.
 *
 * Returns:
 *   The new user's public fields (no passwordHash).
 *
 * Raises:
 *   AuthorizationError: UNAUTHORIZED without a session, FORBIDDEN for a
 *     non-admin role or an OWNER without tenant context.
 *   SubscriptionError: TENANT_READ_ONLY when the tenant is read-only.
 *   Error: VALIDATION_ERROR for an invalid role/short password, or
 *     EMAIL_TAKEN for a duplicate email in any tenant.
 */
async function _createUser(input: CreateUserRequest): Promise<TenantUser> {
  const { tenantId } = await requireTenant()
  await assertAdminWrite(tenantId)
  const payload = parseOrThrow(createUserSchema, input)
  const email = payload.email.trim().toLowerCase()

  const duplicate = await db.user.findUnique({ where: { email } })
  if (duplicate !== null) {
    throw new Error('EMAIL_TAKEN: email sudah terdaftar')
  }

  const passwordHash = await hashPassword(payload.password)
  const user = await db.user.create({
    data: { email, passwordHash, role: payload.role, tenantId },
    select: { id: true, email: true, role: true },
  })
  return { id: user.id, email: user.email, role: payload.role }
}

export const createUser = withSession(_createUser)

/**
 * List provisionable accounts (COACH/PARENT) of the caller's tenant.
 *
 * OWNER rows carry tenantId null and drop out of the filter automatically;
 * passwordHash is never selected.
 *
 * Returns:
 *   Tenant users ordered by email.
 *
 * Raises:
 *   AuthorizationError: UNAUTHORIZED without a session, FORBIDDEN for a
 *     non-admin role or an OWNER without tenant context.
 *   SubscriptionError: TENANT_READ_ONLY when the tenant is read-only.
 */
async function _listTenantUsers(): Promise<TenantUser[]> {
  const { tenantId } = await requireTenant()
  await assertAdminWrite(tenantId)
  const users = await db.user.findMany({
    where: { tenantId, role: { in: ['COACH', 'PARENT'] } },
    select: { id: true, email: true, role: true },
    orderBy: { email: 'asc' },
  })
  return users.filter(
    (user): user is TenantUser => user.role === 'COACH' || user.role === 'PARENT',
  )
}

export const listTenantUsers = withSession(_listTenantUsers)
