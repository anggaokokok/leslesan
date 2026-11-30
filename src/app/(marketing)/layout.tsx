import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { SiteFooter } from '@/components/marketing/SiteFooter'
import { SiteNav } from '@/components/marketing/SiteNav'

export const metadata: Metadata = {
  title: 'Les Lesan — Platform Kursus Olahraga & Musik',
  description:
    'Kelola kursus olahraga dan musik dalam satu platform multi-tenant: program & kelas, penilaian append-only, policy kenaikan level, dan halaman progres wali murid.',
}

/**
 * Marketing route-group layout: sticky nav + main slot + footer.
 *
 * Static shell only — no Prisma, no session. SEO metadata lives here so
 * the landing page inherits the brand title/description.
 */
export default function MarketingLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-white text-gray-900">
      <SiteNav />
      <main className="flex-1">{children}</main>
      <SiteFooter />
    </div>
  )
}
