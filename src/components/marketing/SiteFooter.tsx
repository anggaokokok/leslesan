/** Marketing footer: short tagline + copyright. */
export function SiteFooter() {
  const year = new Date().getFullYear()

  return (
    <footer className="border-t border-gray-200 bg-gray-50">
      <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-8 text-sm text-gray-600 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p>
          <span className="font-semibold text-gray-900">Les Lesan</span>
          {' — '}
          Platform kursus olahraga &amp; musik untuk les yang rapi dan terukur.
        </p>
        <p>© {year} Les Lesan</p>
      </div>
    </footer>
  )
}
