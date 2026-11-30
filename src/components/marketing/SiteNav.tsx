import Link from 'next/link'

const NAV_ITEMS = [
  { href: '#fitur', label: 'Fitur' },
  { href: '#cara-kerja', label: 'Cara Kerja' },
  { href: '#harga', label: 'Harga' },
  { href: '#faq', label: 'FAQ' },
] as const

/**
 * Sticky marketing header: brand, in-page anchors, Masuk CTA.
 *
 * Pure presentational server component — no session, no client JS required.
 */
export function SiteNav() {
  return (
    <header className="sticky top-0 z-50 border-b border-gray-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link href="/" className="text-lg font-bold tracking-tight text-blue-700">
          Les Lesan
        </Link>

        <nav aria-label="Navigasi utama" className="hidden items-center gap-6 md:flex">
          {NAV_ITEMS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="text-sm font-medium text-gray-600 hover:text-blue-700"
            >
              {item.label}
            </a>
          ))}
        </nav>

        <Link
          href="/login"
          className="rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
          Masuk
        </Link>
      </div>
    </header>
  )
}
