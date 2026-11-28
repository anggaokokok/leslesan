import { resolveSessionUser } from '@/lib/auth/resolve'
import { AuthorizationError, getSession, runWithSession } from '@/lib/auth/session'

/**
 * Establish an authenticated AsyncLocalStorage boundary for one request.
 *
 * This is the single correct place to bridge the signed cookie into the
 * request-scoped session that every guard (`requireRole`, `requireTenant`,
 * …) already reads. Middleware cannot do this — it has no AsyncLocalStorage
 * share with Node RSC. Layout-only wrapping is also insufficient.
 *
 * Pattern: export server actions and pages as `export const foo = withSession(_foo)`
 * so the boundary cannot be forgotten at a call site.
 *
 * When an outer boundary already exists (nested call, or tests using
 * `runWithSession`), the existing SessionUser is reused.
 *
 * Args:
 *   fn: Work to run inside the session boundary. Receives the same args.
 *
 * Returns:
 *   The resolved value of `fn`.
 *
 * Raises:
 *   AuthorizationError: UNAUTHORIZED when no valid session cookie is present.
 */
export function withSession<Args extends unknown[], T>(
  fn: (...args: Args) => Promise<T>,
): (...args: Args) => Promise<T> {
  return async (...args: Args): Promise<T> => {
    const existing = await getSession()
    if (existing !== null) {
      return fn(...args)
    }

    const user = await resolveSessionUser()
    if (user === null) {
      throw new AuthorizationError('UNAUTHORIZED', 'no active session')
    }

    return runWithSession(user, () => fn(...args))
  }
}
