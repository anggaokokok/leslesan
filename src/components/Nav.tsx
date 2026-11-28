import Link from 'next/link'
import type { Role } from '@prisma/client'
import { navLinksForRole } from '@/lib/nav'
import { logout } from '@/server/actions/auth'

/**
 * Role-aware top navigation bar (server component).
 *
 * Renders links for the current role plus a logout form. Anonymous callers
 * (role null) render nothing — middleware already sends them to /login.
 * Does not establish an ALS session boundary; layouts resolve the role via
 * resolveSessionUser() and pass it in.
 *
 * Args:
 *   role: Session role, or null when anonymous.
 *
 * Returns:
 *   Nav element, or null when anonymous.
 */
export function Nav({ role }: { role: Role | null }) {
  const links = navLinksForRole(role)

  if (role === null) {
    return null
  }

  async function logoutAction(): Promise<void> {
    'use server'
    await logout()
  }

  return (
    <nav className="border-b bg-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 p-4">
        <div className="flex flex-wrap gap-4">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="text-sm font-medium text-gray-700 hover:text-blue-600"
            >
              {link.label}
            </Link>
          ))}
        </div>
        <form action={logoutAction}>
          <button type="submit" className="rounded border px-3 py-1 text-sm">
            Keluar
          </button>
        </form>
      </div>
    </nav>
  )
}
