import { predicateFor, type Progress, type ProgressStatus } from '@/lib/policy/projection'
import type { PolicyDocument } from '@/lib/policy/schema'

/** Mechanism-aware parent-facing progress copy. */
export type FormattedProgress = {
  /** Short parent headline, mechanism-specific. */
  headline: string
  /** One-line explanation derived from ProgressStatus. */
  detail: string
  /** Predicate band computed at render from policy.predicates (never stored). */
  predicate: string
}

/**
 * Build the headline for one mechanism.
 *
 * POINTS: shows `%` when percent is known; otherwise "belum ada poin"
 * with no fake percentage. EXAM: always mentions "ujian". MANUAL: always
 * mentions "pelatih".
 *
 * Args:
 *   progress: Projected progress row.
 *   policy: Active policy document (drives mechanism).
 *
 * Returns:
 *   The headline string.
 */
function headlineFor(progress: Progress, policy: PolicyDocument): string {
  switch (policy.mechanism) {
    case 'POINTS':
      if (progress.percent === null) {
        return 'Belum ada poin'
      }
      return `Progres poin: ${progress.percent}%`
    case 'EXAM':
      if (progress.percent === null) {
        return 'Status ujian: belum ada nilai'
      }
      return `Status ujian: skor terbaik ${progress.percent}`
    case 'MANUAL':
      return 'Menunggu keputusan pelatih'
  }
}

/**
 * Build the detail line from the projection status.
 *
 * Args:
 *   status: ProgressStatus from buildProgress.
 *
 * Returns:
 *   One parent-facing sentence for the status.
 */
function detailFor(status: ProgressStatus): string {
  switch (status) {
    case 'ON_TRACK':
      return 'Terus berlatih — poin masih dikumpulkan menuju ambang berikutnya.'
    case 'EXAM_PENDING':
      return 'Ujian belum mencapai ambang kelulusan.'
    case 'AWAITING_COACH':
      return 'Semua bukti terpenuhi — menunggu persetujuan pelatih.'
  }
}

/**
 * Format a progress projection for the parent view.
 *
 * Headline branches on mechanism (POINTS → percent or "belum ada poin",
 * EXAM → "ujian", MANUAL → "pelatih"). Detail comes from ProgressStatus.
 * Predicate is recomputed at render via predicateFor against the numeric
 * percent when present — never read from stored data. When percent is null
 * (MANUAL, or POINTS without a sum node) the predicate is an empty string.
 *
 * Args:
 *   progress: Result of buildProgress for one student.
 *   policy: The active PolicyDocument carrying mechanism + predicates.
 *
 * Returns:
 *   `{ headline, detail, predicate }`.
 */
export function formatProgress(progress: Progress, policy: PolicyDocument): FormattedProgress {
  const predicate =
    progress.percent === null ? '' : predicateFor(progress.percent, policy)

  return {
    headline: headlineFor(progress, policy),
    detail: detailFor(progress.status),
    predicate,
  }
}
