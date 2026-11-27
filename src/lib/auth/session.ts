import { AsyncLocalStorage } from 'node:async_hooks'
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

/** Stable, machine-readable authorization failure codes. */
export type AuthErrorCode = 'UNAUTHORIZED' | 'FORBIDDEN'

/**
 * Authorization failure carrying a stable code so callers never parse the
 * human-readable message to decide between HTTP 401 and 403.
 */
export class AuthorizationError extends Error {
  readonly code: AuthErrorCode

  constructor(code: AuthErrorCode, detail: string) {
    super(`${code}: ${detail}`)
    this.name = 'AuthorizationError'
    this.code = code
  }
}

// Request-scoped session storage. A module-level variable would be shared by
// every request in a worker and could leak across the `await` in each guard.
const sessionStorage = new AsyncLocalStorage<SessionUser>()

/**
 * Run `fn` with `user` bound to the current async context.
 *
 * Request handlers should call this once at the boundary so every guard in
 * that request observes only its own session.
 *
 * Args:
 *   user: The authenticated user for this async context.
 *   fn: The work to execute inside the context.
 *
 * Returns:
 *   The resolved value of `fn`.
 */
export function runWithSession<T>(user: SessionUser, fn: () => Promise<T>): Promise<T> {
  return sessionStorage.run(user, fn)
}

/**
 * Return the current request's authenticated user, or null when anonymous.
 *
 * Returns:
 *   The SessionUser bound to the current async context, or null.
 */
export async function getSession(): Promise<SessionUser | null> {
  return sessionStorage.getStore() ?? null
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
 *   AuthorizationError: UNAUTHORIZED when there is no active session.
 *   AuthorizationError: FORBIDDEN when the user's role is not in `roles`.
 */
export async function requireRole(...roles: Role[]): Promise<SessionUser> {
  const user = await getSession()

  if (user === null) {
    throw new AuthorizationError('UNAUTHORIZED', 'no active session')
  }

  if (!roles.includes(user.role)) {
    throw new AuthorizationError('FORBIDDEN', 'role not permitted')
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
 *   AuthorizationError: FORBIDDEN on a tenant mismatch for a non-OWNER role.
 */
export function assertTenantAccess(user: SessionUser, tenantId: string): void {
  if (user.role !== 'OWNER' && user.tenantId !== tenantId) {
    throw new AuthorizationError('FORBIDDEN', 'tenant mismatch')
  }
}
