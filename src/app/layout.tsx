import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import PwaRegister from '@/components/PwaRegister'
import './globals.css'

export const metadata: Metadata = {
  title: 'Les Lesan',
  description: 'Platform kursus olahraga & musik',
  applicationName: 'Les Lesan',
  appleWebApp: {
    capable: true,
    title: 'Les Lesan',
    statusBarStyle: 'default',
  },
  // No `manifest` key: src/app/manifest.ts emits the single <link> itself.
}

/**
 * Root layout — minimal html/body shell only.
 *
 * Session AsyncLocalStorage is NOT established here: withSession must run at
 * the page / server-action entry so ALS reaches Node RSC handlers.
 */
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="id">
      <body className="min-h-screen bg-gray-50 text-gray-900 antialiased">
        {children}
        <PwaRegister />
      </body>
    </html>
  )
}
