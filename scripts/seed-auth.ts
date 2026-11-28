/**
 * Seed one Tenant + one OWNER (no tenantId) + one ADMIN bound to that tenant.
 *
 * Password comes from SEED_PASSWORD env or the first CLI argument (never hardcoded).
 * Refuses to run when NODE_ENV=production (no test accounts in production).
 * ADMIN invariant: always has a tenantId. OWNER invariant: tenantId is null.
 *
 * Usage:
 *   SEED_PASSWORD=secret npx tsx scripts/seed-auth.ts
 *   npx tsx scripts/seed-auth.ts secret
 */
import { db } from '../src/lib/db'
import { hashPassword } from '../src/lib/auth/password'

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'SEED_FORBIDDEN: refusing to seed test accounts when NODE_ENV=production',
    )
  }

  const password = process.argv[2] ?? process.env.SEED_PASSWORD
  if (password === undefined || password.length === 0) {
    throw new Error('Provide password via SEED_PASSWORD env or first CLI argument')
  }

  const passwordHash = await hashPassword(password)

  const tenant = await db.tenant.upsert({
    where: { slug: 'les-demo' },
    update: { status: 'ACTIVE' },
    create: { name: 'Les Demo', slug: 'les-demo', status: 'ACTIVE' },
  })

  const owner = await db.user.upsert({
    where: { email: 'owner@les.test' },
    update: { passwordHash, role: 'OWNER', tenantId: null },
    create: {
      email: 'owner@les.test',
      role: 'OWNER',
      tenantId: null,
      passwordHash,
    },
  })

  const admin = await db.user.upsert({
    where: { email: 'admin@les.test' },
    update: { passwordHash, role: 'ADMIN', tenantId: tenant.id },
    create: {
      email: 'admin@les.test',
      role: 'ADMIN',
      tenantId: tenant.id,
      passwordHash,
    },
  })

  console.log('Seed auth complete:')
  console.log(`  tenant: ${tenant.id} (${tenant.slug})`)
  console.log(`  owner:  ${owner.email} → /tenants`)
  console.log(`  admin:  ${admin.email} → /admin/programs`)
}

main()
  .catch((error: unknown) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(async () => {
    await db.$disconnect()
  })
