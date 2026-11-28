import { cookies } from 'next/headers'
import { db } from '@/lib/db'
import { SESSION_COOKIE_NAME, readSessionUserId } from '@/lib/auth/cookie'
import type { SessionUser } from '@/lib/auth/session'

/**
 * Resolve the current request's authenticated user from the session cookie.
 *
 * Flow: cookie presence → HMAC + expiry verify → load user row. Any invalid
 * state (missing, corrupt, expired, unknown user) returns null so callers
 * treat the request as anonymous.
 *
 * Returns:
 *   The SessionUser for the cookie, or null when anonymous/invalid.
 */
export async function resolveSessionUser(): Promise<SessionUser | null> {
  try {
    const cookieStore = await cookies()
    const raw = cookieStore.get(SESSION_COOKIE_NAME)?.value
    if (raw === undefined || raw.length === 0) {
      return null
    }

    const userId = readSessionUserId(raw)
    if (userId === null) {
      return null
    }

    const user = await db.user.findUnique({ where: { id: userId } })
    if (user === null) {
      return null
    }

    return { id: user.id, role: user.role, tenantId: user.tenantId }
  } catch {
    // Outside a request scope (unit tests) or unreadable cookies → anonymous.
    return null
  }
}
