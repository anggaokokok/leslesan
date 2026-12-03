'use client'

import { useEffect } from 'react'

/**
 * Re-apply the `#student-…` fragment after a "Simpan & lanjut" save.
 *
 * Next.js App Router drops URL fragments carried by a server-action
 * `redirect()`, so the action also puts the target in `?nextStudent=`. This
 * component restores the fragment and scrolls to the section without adding
 * another history entry.
 *
 * Args:
 *   target: DOM id of the student section, without the leading `#`.
 */
export default function HashRedirect({ target }: { target: string }) {
  useEffect(() => {
    if (target.length === 0) {
      return
    }
    const hash = `#${target}`
    if (window.location.hash !== hash) {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${hash}`)
    }
    document.getElementById(target)?.scrollIntoView()
  }, [target])

  return null
}
