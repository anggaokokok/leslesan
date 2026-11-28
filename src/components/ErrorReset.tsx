'use client'

/**
 * Shared error-panel body for route-group error boundaries.
 *
 * Args:
 *   reset: Next.js reset callback that re-renders the segment.
 *   title: Optional heading override.
 *
 * Returns:
 *   An Indonesian-language error panel with a retry button.
 */
export function ErrorReset({
  reset,
  title = 'Terjadi kesalahan',
}: {
  reset: () => void
  title?: string
}) {
  return (
    <main className="mx-auto flex min-h-[50vh] max-w-md flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-xl font-semibold">{title}</h1>
      <p className="text-sm text-gray-600">
        Maaf, terjadi kesalahan saat memuat halaman. Silakan coba lagi.
      </p>
      <button
        type="button"
        onClick={reset}
        className="rounded bg-blue-600 px-4 py-2 text-sm text-white"
      >
        Coba lagi
      </button>
    </main>
  )
}
