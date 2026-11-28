'use client'

import { ErrorReset } from '@/components/ErrorReset'

/**
 * Root route error boundary (client).
 *
 * Shown when a page or server action throws. Never leaks the raw error —
 * only a stable Indonesian message plus the Next.js reset affordance.
 *
 * Args:
 *   reset: Re-renders the failed segment.
 *
 * Returns:
 *   The error panel.
 */
export default function RootError({ reset }: { reset: () => void }) {
  return <ErrorReset reset={reset} />
}
