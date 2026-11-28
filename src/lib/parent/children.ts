import type { Student } from '@prisma/client'
import { db } from '@/lib/db'

/**
 * Load the students whose parent is `parentId` within one tenant.
 *
 * Both parentId and tenantId are applied in the WHERE clause so a parent
 * can never read another guardian's children or another tenant's rows
 * (IDOR guard). Callers must pass the session user's id and tenantId —
 * never a free-form studentId from the query string.
 *
 * Args:
 *   parentId: Session user id (the guardian User).
 *   tenantId: Session tenant the guardian belongs to.
 *
 * Returns:
 *   Students owned by this parent in this tenant (may be empty).
 */
export async function loadParentChildren(
  parentId: string,
  tenantId: string,
): Promise<Student[]> {
  return db.student.findMany({
    where: { parentId, tenantId },
    orderBy: { name: 'asc' },
  })
}
