/**
 * Minimal service worker: lifecycle only, intentionally NO fetch handler.
 *
 * DO NOT add caching here. HTML, React Server Component payloads, server
 * action responses, and tenant/student/assessment data are authenticated and
 * must never be stored in a CacheStorage entry: a cached RSC response would
 * leak one user's data to whoever next opens the browser profile. Offline
 * support needs an explicit, privacy-reviewed design — not a cache-first
 * blanket fetch handler.
 */

self.addEventListener('install', () => {
  // Replace an older worker as soon as it is installed.
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  // Take control of already-open pages without requiring a reload.
  event.waitUntil(self.clients.claim())
})
