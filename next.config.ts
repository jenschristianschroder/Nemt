import type { NextConfig } from 'next'
const config: NextConfig = {
  devIndicators: false,
  serverExternalPackages: ['pg', 'web-push', '@vercel/queue'],
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Frame-Options', value: 'DENY' },
        ],
      },
    ]
  },
}
export default config
