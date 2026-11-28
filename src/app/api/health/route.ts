import { NextResponse } from 'next/server'
import { db } from '@/lib/db'

/** Never prerender the probe; it must run at request time. */
export const dynamic = 'force-dynamic'

/** Upper bound for the optional DB ping so monitors get a fast answer. */
const DB_PING_TIMEOUT_MS = 2000

/**
 * Ping the database with `SELECT 1` under a hard timeout.
 *
 * Returns:
 *   Resolves when the query succeeds before the timeout.
 *
 * Raises:
 *   Error: On timeout or any driver failure (details never leave this route).
 */
async function pingDb(): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      db.$queryRaw`SELECT 1`,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('db ping timeout')), DB_PING_TIMEOUT_MS)
      }),
    ])
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer)
    }
  }
}

/**
 * Liveness/readiness probe.
 *
 * Returns:
 *   200 `{ status: 'ok' }` when the DB answers `SELECT 1` in time;
 *   503 `{ status: 'error' }` otherwise — no internal error details.
 */
export async function GET(): Promise<NextResponse> {
  try {
    await pingDb()
    return NextResponse.json({ status: 'ok' })
  } catch {
    return NextResponse.json({ status: 'error' }, { status: 503 })
  }
}
