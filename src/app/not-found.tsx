import Link from 'next/link'

/**
 * 404 page (server component).
 *
 * Returns:
 *   Indonesian not-found panel with a link back to the app root.
 */
export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-[50vh] max-w-md flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-xl font-semibold">Halaman tidak ditemukan</h1>
      <p className="text-sm text-gray-600">
        Halaman yang Anda cari tidak ada atau sudah dipindahkan.
      </p>
      <Link
        href="/"
        className="rounded bg-blue-600 px-4 py-2 text-sm text-white"
      >
        Kembali ke beranda
      </Link>
    </main>
  )
}
