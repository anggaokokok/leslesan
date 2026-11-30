import { NextResponse, type NextRequest } from 'next/server'

/**
 * Paths reachable without a session cookie.
 *
 * `/` is exact-match only (see isPublic below) so the marketing landing
 * stays public without opening every root-level route. `/login` and `/api`
 * keep their existing prefix behaviour.
 */
const PUBLIC_PATHS = ['/', '/login', '/api']

/**
 * UX-only cookie presence check.
 *
 * Source of truth for authentication is `withSession` in RSC / server actions
 * (HMAC + expiry + user load). This middleware never verifies the signature —
 * it only redirects anonymous traffic to /login so users are not dropped into
 * UNAUTHORIZED dead-ends. `/api/*` stays public so probes like /api/health
 * work without a session cookie.
 */
export function middleware(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl
  const hasSessionCookie = request.cookies.has('les_session')

  const isPublic = PUBLIC_PATHS.some(
    (path) => pathname === path || pathname.startsWith(`${path}/`),
  )

  if (!hasSessionCookie && !isPublic) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    url.search = ''
    return NextResponse.redirect(url)
  }

  return NextResponse.next()
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\..*).*)'],
}
