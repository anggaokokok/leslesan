import { createHmac, timingSafeEqual } from 'node:crypto'
import { cookies } from 'next/headers'

/** HttpOnly session cookie name used across middleware and RSC. */
export const SESSION_COOKIE_NAME = 'les_session'

/** Session lifetime: seven days, enforced by both max-age and payload expiry. */
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60

/**
 * Read the HMAC secret used to sign session cookies.
 *
 * Returns:
 *   The AUTH_SECRET environment value.
 *
 * Raises:
 *   Error: When AUTH_SECRET is missing or too short.
 */
function requireAuthSecret(): string {
  const secret = process.env.AUTH_SECRET
  if (secret === undefined || secret.length < 16) {
    throw new Error('AUTH_SECRET must be set to at least 16 characters')
  }
  return secret
}

/**
 * Compute the base64url HMAC-SHA256 signature for a payload string.
 *
 * Args:
 *   payload: Unsigned payload (`userId.issuedAt.expiry`).
 *
 * Returns:
 *   Signature string.
 */
function signPayload(payload: string): string {
  return createHmac('sha256', requireAuthSecret()).update(payload).digest('base64url')
}

/**
 * Create a signed session token with an absolute expiry.
 *
 * Payload layout: `userId.issuedAtMs.expiryMs.signature`.
 * Session is never immortal — expiry is part of the signed payload.
 *
 * Args:
 *   userId: Id of the authenticated user.
 *   ttlSeconds: Optional lifetime override; defaults to {@link SESSION_TTL_SECONDS}.
 *
 * Returns:
 *   Signed token string suitable for the `les_session` cookie.
 *
 * Raises:
 *   Error: When AUTH_SECRET is not configured.
 */
export function createSessionToken(userId: string, ttlSeconds: number = SESSION_TTL_SECONDS): string {
  if (userId.length === 0) {
    throw new Error('userId must not be empty')
  }

  const issuedAt = Date.now()
  const expiry = issuedAt + ttlSeconds * 1000
  const payload = `${userId}.${issuedAt}.${expiry}`
  return `${payload}.${signPayload(payload)}`
}

/**
 * Verify a signed session token and return its user id.
 *
 * Checks HMAC integrity, structural fields, and absolute expiry. Any failure
 * yields null so callers treat corrupt/expired cookies as anonymous.
 *
 * Args:
 *   token: Raw cookie value.
 *
 * Returns:
 *   The userId embedded in the token, or null when invalid or expired.
 */
export function readSessionUserId(token: string): string | null {
  const parts = token.split('.')
  // cuid() ids are alphanumeric (no dots) → exactly four segments.
  if (parts.length !== 4) {
    return null
  }

  const [userId, issuedAtRaw, expiryRaw, signature] = parts as [string, string, string, string]
  if (userId.length === 0 || issuedAtRaw.length === 0 || expiryRaw.length === 0) {
    return null
  }

  const payload = `${userId}.${issuedAtRaw}.${expiryRaw}`
  const expected = signPayload(payload)
  const signatureBuf = Buffer.from(signature)
  const expectedBuf = Buffer.from(expected)
  if (signatureBuf.length !== expectedBuf.length || !timingSafeEqual(signatureBuf, expectedBuf)) {
    return null
  }

  const issuedAt = Number(issuedAtRaw)
  const expiry = Number(expiryRaw)
  if (!Number.isFinite(issuedAt) || !Number.isFinite(expiry)) {
    return null
  }

  const now = Date.now()
  if (now > expiry) {
    return null
  }
  // Reject tokens issued meaningfully in the future (small clock skew allowed).
  if (issuedAt > now + 60_000) {
    return null
  }

  return userId
}

/**
 * Persist the signed session cookie for the current request.
 *
 * Args:
 *   token: Signed token from {@link createSessionToken}.
 *
 * Raises:
 *   Error: When called outside a Next.js request scope.
 */
export async function setSessionCookie(token: string): Promise<void> {
  const cookieStore = await cookies()
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    path: '/',
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: SESSION_TTL_SECONDS,
  })
}

/**
 * Remove the session cookie from the current response.
 *
 * Raises:
 *   Error: When called outside a Next.js request scope.
 */
export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies()
  cookieStore.delete(SESSION_COOKIE_NAME)
}
