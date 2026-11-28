import type { NextConfig } from 'next'

/** Security headers applied to every response. */
const SECURITY_HEADERS = [
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
]

/** HSTS only in production — never against local HTTP dev/HMR. */
const HSTS_HEADER = {
  key: 'Strict-Transport-Security',
  value: 'max-age=63072000; includeSubDomains',
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
  async headers() {
    return [
      {
        source: '/(.*)',
        headers:
          process.env.NODE_ENV === 'production'
            ? [...SECURITY_HEADERS, HSTS_HEADER]
            : SECURITY_HEADERS,
      },
    ]
  },
}

export default nextConfig
