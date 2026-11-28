'use client'

import { ErrorReset } from '@/components/ErrorReset'

/**
 * Platform (owner) route-group error boundary (client).
 *
 * Same pattern as the root boundary: stable Indonesian message + reset,
 * no raw error details.
 *
 * Args:
 *   reset: Re-renders the failed segment.
 *
 * Returns:
 *   The error panel.
 */
export default function PlatformError({ reset }: { reset: () => void }) {
  return <ErrorReset reset={reset} />
}
