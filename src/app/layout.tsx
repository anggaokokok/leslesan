import type { ReactNode } from 'react'
import './globals.css'

export const metadata = {
  title: 'Les Lesan',
  description: 'Platform kursus olahraga & musik',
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
      <body className="min-h-screen bg-gray-50 text-gray-900 antialiased">{children}</body>
    </html>
  )
}
