'use server'

import { clearSessionCookie, createSessionToken, setSessionCookie } from '@/lib/auth/cookie'
import { verifyPassword } from '@/lib/auth/password'
import { db } from '@/lib/db'
import { loginSchema } from '@/server/actions/schemas'
import { redirect } from 'next/navigation'

/** Login attempts allowed per email per sliding minute (in-memory, v1). */
const MAX_ATTEMPTS_PER_MINUTE = 5
const RATE_WINDOW_MS = 60_000

/** Sliding-window attempt counters keyed by normalized email. */
const attemptLog = new Map<string, number[]>()

/**
 * Record a failed login attempt and report whether the email is now limited.
 *
 * Args:
 *   email: Normalized email key.
 *
 * Returns:
 *   True when the email has exceeded the per-minute attempt cap.
 */
function isRateLimited(email: string): boolean {
  const now = Date.now()
  const recent = (attemptLog.get(email) ?? []).filter((ts) => now - ts < RATE_WINDOW_MS)
  recent.push(now)
  attemptLog.set(email, recent)
  return recent.length > MAX_ATTEMPTS_PER_MINUTE
}

/**
 * Clear the attempt counter after a successful login.
 *
 * Args:
 *   email: Normalized email key.
 */
function clearAttempts(email: string): void {
  attemptLog.delete(email)
}

/**
 * Authenticate with email + password and establish the session cookie.
 *
 * Redirect target: OWNER → /tenants, every other role → /admin/programs.
 * This action is intentionally NOT wrapped in withSession — it creates the
 * session rather than requiring one.
 *
 * Args:
 *   email: Account email.
 *   password: Plaintext password.
 *
 * Returns:
 *   `{ error }` on invalid input, invalid credentials, or rate limit;
 *   never returns on success (redirect throws).
 *
 * Raises:
 *   Error: On unexpected infrastructure failures.
 */
export async function login(email: string, password: string): Promise<{ error?: string }> {
  const parsed = loginSchema.safeParse({ email, password })
  if (!parsed.success) {
    return { error: 'Email dan password wajib diisi.' }
  }

  const normalized = parsed.data.email.trim().toLowerCase()
  const { password: rawPassword } = parsed.data

  if (isRateLimited(normalized)) {
    return { error: 'Terlalu banyak percobaan. Coba lagi dalam satu menit.' }
  }

  const user = await db.user.findUnique({ where: { email: normalized } })
  if (user === null || user.passwordHash === null) {
    return { error: 'Email atau password salah.' }
  }

  const valid = await verifyPassword(rawPassword, user.passwordHash)
  if (!valid) {
    return { error: 'Email atau password salah.' }
  }

  clearAttempts(normalized)
  await setSessionCookie(createSessionToken(user.id))

  redirect(user.role === 'OWNER' ? '/tenants' : '/admin/programs')
}

/**
 * Clear the session cookie and send the user to the login page.
 *
 * Returns:
 *   Never — redirect throws.
 */
export async function logout(): Promise<void> {
  await clearSessionCookie()
  redirect('/login')
}
