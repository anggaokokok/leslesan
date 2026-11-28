import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

/** Derived key length in bytes. */
const KEY_LENGTH = 64
/** Per-hash salt length in bytes. */
const SALT_LENGTH = 16
/** scrypt cost parameters embedded in the stored hash string. */
const SCRYPT_N = 16384
const SCRYPT_R = 8
const SCRYPT_P = 1

type ScryptOptions = { N: number; r: number; p: number }

/**
 * promisify(scrypt) overload resolution is finicky across Node type versions;
 * wrap it with an explicit signature so options always pass through.
 */
function deriveKey(
  password: string,
  salt: Buffer,
  keylen: number,
  options: ScryptOptions,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, keylen, options, (err, derived) => {
      if (err !== null) {
        reject(err)
        return
      }
      resolve(derived)
    })
  })
}

/**
 * Hash a plaintext password with scrypt and a per-hash random salt.
 *
 * Args:
 *   password: Plaintext password to hash.
 *
 * Returns:
 *   Stored hash string: `scrypt$N$r$p$saltB64$hashB64`.
 *
 * Raises:
 *   Error: If the password is empty.
 */
export async function hashPassword(password: string): Promise<string> {
  if (password.length === 0) {
    throw new Error('password must not be empty')
  }

  const salt = randomBytes(SALT_LENGTH)
  const derived = await deriveKey(password, salt, KEY_LENGTH, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  })

  return [
    'scrypt',
    String(SCRYPT_N),
    String(SCRYPT_R),
    String(SCRYPT_P),
    salt.toString('base64'),
    derived.toString('base64'),
  ].join('$')
}

/**
 * Verify a plaintext password against a stored scrypt hash.
 *
 * Uses a timing-safe comparison. Returns false for malformed stored values
 * rather than throwing, so callers can treat any failure as invalid creds.
 *
 * Args:
 *   password: Plaintext password attempt.
 *   stored: Stored hash string produced by {@link hashPassword}.
 *
 * Returns:
 *   True when the password matches the stored hash.
 */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$')
  if (parts.length !== 6 || parts[0] !== 'scrypt') {
    return false
  }

  const n = Number(parts[1])
  const r = Number(parts[2])
  const p = Number(parts[3])
  if (!Number.isInteger(n) || !Number.isInteger(r) || !Number.isInteger(p)) {
    return false
  }

  const salt = Buffer.from(parts[4] ?? '', 'base64')
  const expected = Buffer.from(parts[5] ?? '', 'base64')
  if (salt.length === 0 || expected.length === 0) {
    return false
  }

  const actual = await deriveKey(password, salt, expected.length, { N: n, r, p })
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}
