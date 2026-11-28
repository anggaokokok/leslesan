import type { ReactNode } from 'react'
import { resolveSessionUser } from '@/lib/auth/resolve'
import { Nav } from '@/components/Nav'

/**
 * Tenant route-group layout (admin / coach / parent surfaces).
 *
 * Resolves the session user null-safely for Nav only — does NOT call
 * withSession / establish ALS (root layout forbids that; pages own the
 * boundary). Anonymous → no Nav; middleware still gates access.
 */
export default async function TenantLayout({ children }: { children: ReactNode }) {
  const user = await resolveSessionUser()

  return (
    <>
      <Nav role={user?.role ?? null} />
      {children}
    </>
  )
}
