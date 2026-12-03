import type { Role } from '@prisma/client'

/** One navigation destination shown in the top bar. */
export type NavLink = {
  href: string
  label: string
}

/** Platform super-admin console. */
const OWNER_LINKS: NavLink[] = [{ href: '/tenants', label: 'Daftar Tenant' }]

/** Tenant admin setup surfaces (write requires ADMIN). */
const ADMIN_LINKS: NavLink[] = [
  { href: '/admin/programs', label: 'Program & Kelas' },
  { href: '/admin/students', label: 'Murid' },
  { href: '/admin/users', label: 'Pelatih & Wali' },
  { href: '/admin/policy', label: 'Policy' },
  { href: '/coach/sessions', label: 'Sesi Latihan' },
]

/**
 * Coach surfaces. Policy is excluded: the policy page's actions require
 * ADMIN (assertAdminRead/Write), so the link would dead-end in FORBIDDEN.
 * COACH may still view programs/students (requireTenant only).
 */
const COACH_LINKS: NavLink[] = [
  { href: '/coach/sessions', label: 'Sesi Latihan' },
  { href: '/admin/programs', label: 'Program & Kelas' },
  { href: '/admin/students', label: 'Murid' },
]

/** Parent read-only progress view. */
const PARENT_LINKS: NavLink[] = [{ href: '/parent/progress', label: 'Progres Anak' }]

/**
 * Resolve the top-bar links for a role.
 *
 * ADMIN sees every tenant admin surface. COACH sees only the non-FORBIDDEN
 * tenant views (no Policy — writes there are ADMIN-only). OWNER and PARENT
 * routes are FORBIDDEN for COACH and are never returned. Anonymous (null)
 * gets no links.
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
      return COACH_LINKS
    case 'PARENT':
      return PARENT_LINKS
    default:
      return []
  }
}
