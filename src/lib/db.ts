import { PrismaClient } from '@prisma/client'

/**
 * Prisma client singleton shared across the app and tests.
 *
 * In non-production environments the client is cached on `globalThis` so that
 * hot reloads and repeated test imports do not open extra connection pools.
 */
const globalForPrisma = globalThis as unknown as { db?: PrismaClient }

export const db: PrismaClient = globalForPrisma.db ?? new PrismaClient()

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.db = db
}
