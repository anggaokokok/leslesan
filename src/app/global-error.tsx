'use client'

/**
 * Global error boundary (client) — catches failures inside the root layout.
 *
 * Must render its own <html>/<body> because the root layout is gone.
 * Indonesian message only; never surfaces raw error internals.
 *
 * Args:
 *   reset: Re-renders the application from the root.
 *
 * Returns:
 *   A full-document error shell with a retry button.
 */
export default function GlobalError({ reset }: { reset: () => void }) {
  return (
    <html lang="id">
      <body className="min-h-screen bg-gray-50 text-gray-900 antialiased">
        <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-3 p-6 text-center">
          <h1 className="text-xl font-semibold">Terjadi kesalahan</h1>
          <p className="text-sm text-gray-600">
            Maaf, terjadi kesalahan pada aplikasi. Silakan coba lagi.
          </p>
          <button
            type="button"
            onClick={reset}
            className="rounded bg-blue-600 px-4 py-2 text-sm text-white"
          >
            Coba lagi
          </button>
        </main>
      </body>
    </html>
  )
}
