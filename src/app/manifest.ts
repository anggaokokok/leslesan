import type { MetadataRoute } from 'next'

/**
 * Web app manifest served at `/manifest.webmanifest` by the App Router.
 *
 * The root layout deliberately does NOT declare `metadata.manifest`: Next.js
 * emits the `<link rel="manifest">` automatically for this file, and setting
 * both would duplicate the tag.
 *
 * Returns:
 *   Installable app metadata with maskable icons for coach/parent home screens.
 */
export default function manifest(): MetadataRoute.Manifest {
  // Next's `purpose` type accepts a single token; the web-app-manifest spec
  // also allows a space-separated list, which is what we emit at runtime.
  return {
    name: 'Les Lesan',
    short_name: 'Les Lesan',
    description: 'Platform kursus olahraga & musik',
    start_url: '/',
    display: 'standalone',
    // Tailwind blue-600 / gray-50 — matches the app's buttons and page shell.
    theme_color: '#2563eb',
    background_color: '#f9fafb',
    icons: [
      {
        src: '/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any maskable',
      },
      {
        src: '/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any maskable',
      },
    ],
  } as unknown as MetadataRoute.Manifest
}
