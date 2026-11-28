'use server'

import type { Policy } from '@prisma/client'
import { withSession } from '@/lib/auth/boundary'
import { assertTenantAccess, requireRole } from '@/lib/auth/session'
import { dryRunPolicy, publishPolicy, validatePolicy, type DryRunRow } from '@/lib/policy/publish'
import { assertTenantWritable } from '@/lib/subscription/guard'
import { requireTenant } from '@/lib/tenant/context'

/** Serializable input for the publish action. */
export type PublishPolicyInput = {
  /** Raw JSON text of the candidate PolicyDocument. */
  documentJson: string
  /** ISO date for effectiveFrom; empty/omitted means "now". */
  effectiveFrom?: string
}

/** Serializable input for the dry-run action. */
export type DryRunPolicyInput = {
  /** Raw JSON text of the candidate PolicyDocument. */
  documentJson: string
}

/**
 * Assert the current session is a tenant admin allowed to read policy data.
 *
 * Reads are not subscription-gated — EXPIRED tenants stay inspectable.
 *
 * Args:
 *   tenantId: Tenant whose policy data is being accessed.
 *
 * Raises:
 *   AuthorizationError: UNAUTHORIZED without a session, FORBIDDEN for a
 *     non-admin role or a tenant mismatch.
 */
async function assertAdminRead(tenantId: string): Promise<void> {
  const user = await requireRole('ADMIN')
  assertTenantAccess(user, tenantId)
}

/**
 * Assert the current session is a tenant admin allowed to write policy.
 *
 * Args:
 *   tenantId: Tenant that owns the policy being written.
 *
 * Raises:
 *   AuthorizationError: As in assertAdminRead.
 *   SubscriptionError: TENANT_READ_ONLY when the tenant cannot accept writes.
 */
async function assertAdminWrite(tenantId: string): Promise<void> {
  await assertAdminRead(tenantId)
  await assertTenantWritable(tenantId)
}

/**
 * Publish the candidate document as the tenant's next policy version.
 *
 * Args:
 *   input: Candidate document as JSON text, optional effectiveFrom.
 *
 * Returns:
 *   The created Policy row (version = previous max + 1).
 *
 * Raises:
 *   AuthorizationError: UNAUTHORIZED/FORBIDDEN as above.
 *   SubscriptionError: TENANT_READ_ONLY for a read-only tenant.
 *   Error: INVALID_EFFECTIVE_FROM for an unparsable date, or ZodError for
 *     a document that violates the closed policy schema.
 */
async function _publishPolicyAction(input: PublishPolicyInput): Promise<Policy> {
  const { tenantId } = await requireTenant()
  await assertAdminWrite(tenantId)

  const doc = validatePolicy(JSON.parse(input.documentJson))
  const effectiveFrom =
    input.effectiveFrom !== undefined && input.effectiveFrom.length > 0
      ? new Date(input.effectiveFrom)
      : new Date()
  if (Number.isNaN(effectiveFrom.getTime())) {
    throw new Error('INVALID_EFFECTIVE_FROM: value is not a valid date')
  }

  return publishPolicy(tenantId, doc, effectiveFrom)
}

export const publishPolicyAction = withSession(_publishPolicyAction)

/**
 * Dry-run the candidate document against the tenant's event history.
 *
 * Read-only — works for EXPIRED tenants too, and never writes a Policy row.
 *
 * Args:
 *   input: Candidate document as JSON text.
 *
 * Returns:
 *   Per-student before/after rows with eligible flags and evidence.
 *
 * Raises:
 *   AuthorizationError: UNAUTHORIZED/FORBIDDEN as above.
 *   Error: ZodError for an invalid document.
 */
async function _dryRunPolicyAction(input: DryRunPolicyInput): Promise<DryRunRow[]> {
  const { tenantId } = await requireTenant()
  await assertAdminRead(tenantId)

  const doc = validatePolicy(JSON.parse(input.documentJson))
  return dryRunPolicy(tenantId, doc)
}

export const dryRunPolicyAction = withSession(_dryRunPolicyAction)
