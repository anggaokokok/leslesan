import type { Role } from '@prisma/client'

/** One navigation destination shown in the top bar. */
export type NavLink = {
  href: string
  label: string
}

/** Platform super-admin console. */
const OWNER_LINKS: NavLink[] = [{ href: '/tenants', label: 'Daftar Tenant' }]

/** Tenant admin setup surfaces. */
const ADMIN_LINKS: NavLink[] = [
  { href: '/admin/programs', label: 'Program & Kelas' },
  { href: '/admin/students', label: 'Murid' },
  { href: '/admin/policy', label: 'Policy' },
]

/** Parent read-only progress view. */
const PARENT_LINKS: NavLink[] = [{ href: '/parent/progress', label: 'Progres Anak' }]

/**
 * Resolve the top-bar links for a role.
 *
 * COACH sees the tenant admin surfaces because those pages only call
 * requireTenant (view is allowed; write actions still require ADMIN).
 * OWNER and PARENT routes are FORBIDDEN for COACH and are never returned.
 * Anonymous (null) gets no links.
 *
 * Args:
 *   role: Session role, or null when anonymous.
 *
 * Returns:
 *   NavLink list for the role (empty when anonymous).
 */
export function navLinksForRole(role: Role | null): NavLink[] {
  switch (role) {
    case 'OWNER':
      return OWNER_LINKS
    case 'ADMIN':
      return ADMIN_LINKS
    case 'COACH':
      return ADMIN_LINKS
    case 'PARENT':
      return PARENT_LINKS
    default:
      return []
  }
}
