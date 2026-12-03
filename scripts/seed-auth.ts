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

  await db.plan.upsert({
    where: { id: 'plan-free' },
    update: { name: 'Free', maxStudents: 10, maxCoaches: 2 },
    create: { id: 'plan-free', name: 'Free', maxStudents: 10, maxCoaches: 2 },
  })
  await db.plan.upsert({
    where: { id: 'plan-pro' },
    update: { name: 'Pro', maxStudents: 50, maxCoaches: 10 },
    create: { id: 'plan-pro', name: 'Pro', maxStudents: 50, maxCoaches: 10 },
  })
  await db.plan.upsert({
    where: { id: 'plan-business' },
    update: { name: 'Business', maxStudents: 200, maxCoaches: 50 },
    create: { id: 'plan-business', name: 'Business', maxStudents: 200, maxCoaches: 50 },
  })

  // Assign the demo package once; re-running the seed never extends it.
  const demoTenant =
    tenant.planId === null
      ? await db.tenant.update({
          where: { id: tenant.id },
          data: {
            planId: 'plan-pro',
            expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
          },
        })
      : tenant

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
  console.log('  plans:  plan-free (Free), plan-pro (Pro), plan-business (Business)')
  console.log(`  tenant: ${demoTenant.id} (${demoTenant.slug})`)
  console.log(
    `  demo plan: ${demoTenant.planId ?? 'none'} (expires ${demoTenant.expiresAt?.toISOString() ?? 'never'})`,
  )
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
