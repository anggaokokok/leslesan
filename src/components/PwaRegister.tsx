'use client'

import { useEffect } from 'react'

/**
 * Registers the no-cache service worker in production builds only.
 *
 * Development is skipped so HMR/RSC dev payloads are never touched. The
 * registration promise is observed to avoid an unhandled rejection when the
 * browser disallows service workers (private mode, embedded webview, …).
 * The component renders nothing.
 */
export default function PwaRegister() {
  useEffect(() => {
    if (!('serviceWorker' in navigator) || process.env.NODE_ENV !== 'production') {
      return
    }

    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch((error: unknown) => {
      console.warn('Gagal mendaftarkan service worker', error)
    })
  }, [])

  return null
}
