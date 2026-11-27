import type { Role } from '@prisma/client'

/**
 * The minimal authenticated-user shape every authorization guard relies on.
 * `tenantId` is null only for the platform-wide OWNER role.
 */
export type SessionUser = {
  id: string
  role: Role
  tenantId: string | null
}

// Authentication wiring (cookies/JWT) is intentionally outside this task.
// This holder is the single source of truth guards read from; the app bootstrap
// (or a test) installs the active session through setSession().
let currentSession: SessionUser | null = null

/**
 * Install the active session for subsequent guard calls.
 *
 * Args:
 *   user: The authenticated user, or null to clear the session.
 */
export function setSession(user: SessionUser | null): void {
  currentSession = user
}

/**
 * Return the current authenticated user, or null for an anonymous request.
 *
 * Returns:
 *   The active SessionUser, or null when no session has been installed.
 */
export async function getSession(): Promise<SessionUser | null> {
  return currentSession
}

/**
 * Require an authenticated user whose role is in `roles`.
 *
 * Args:
 *   roles: Allowed roles. An empty list denies every authenticated user.
 *
 * Returns:
 *   The authenticated SessionUser.
 *
 * Raises:
 *   Error: UNAUTHORIZED when there is no active session.
 *   Error: FORBIDDEN when the user's role is not in `roles`.
 */
export async function requireRole(...roles: Role[]): Promise<SessionUser> {
  const user = await getSession()

  if (user === null) {
    throw new Error('UNAUTHORIZED: no active session')
  }

  if (!roles.includes(user.role)) {
    throw new Error('FORBIDDEN: role not permitted')
  }

  return user
}

/**
 * Assert that `user` may access data owned by `tenantId`.
 *
 * OWNER is platform-wide and may access any tenant. Every other role is
 * confined to its own tenant, so a null tenantId is always denied here.
 *
 * Args:
 *   user: The authenticated user attempting the access.
 *   tenantId: The tenant that owns the data being accessed.
 *
 * Raises:
 *   Error: FORBIDDEN on a tenant mismatch for a non-OWNER role.
 */
export function assertTenantAccess(user: SessionUser, tenantId: string): void {
  if (user.role !== 'OWNER' && user.tenantId !== tenantId) {
    throw new Error('FORBIDDEN: tenant mismatch')
  }
}
