import { getSession } from '@/lib/auth/session'

/**
 * Require an authenticated user that is scoped to a concrete tenant.
 *
 * Every non-OWNER role must carry a tenantId. OWNER is the platform
 * super-admin with no tenant, so it cannot act inside a tenant context —
 * this enforces the "tenantId nullable only for OWNER" invariant at the
 * application layer for all roles, not just OWNER.
 *
 * Returns:
 *   The userId and tenantId of the current tenant-scoped user.
 *
 * Raises:
 *   Error: UNAUTHORIZED when there is no active session.
 *   Error: FORBIDDEN when the user has no tenantId.
 */
export async function requireTenant(): Promise<{ userId: string; tenantId: string }> {
  const user = await getSession()

  if (user === null) {
    throw new Error('UNAUTHORIZED: no active session')
  }

  if (user.tenantId === null) {
    throw new Error('FORBIDDEN: tenant context required')
  }

  return { userId: user.id, tenantId: user.tenantId }
}
