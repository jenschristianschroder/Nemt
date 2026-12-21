import type { NextConfig } from 'next'
const config: NextConfig = {
  env: { NEXT_PUBLIC_INVITE_ONLY: process.env.VERCEL_ENV === 'production' ? '1' : '0' },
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
          { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
          {
            key: 'Permissions-Policy',
            value:
              'camera=(self), microphone=(self), geolocation=(), payment=(), usb=(), display-capture=()',
          },
        ],
      },
      {
        source: '/offline.html',
        headers: [
          {
            key: 'Content-Security-Policy',
            value:
              "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; img-src 'self'; style-src 'unsafe-inline'",
          },
        ],
      },
      {
        source: '/sw.js',
        headers: [
          {
            key: 'Content-Security-Policy',
            value: "default-src 'none'; connect-src 'self'",
          },
        ],
      },
    ]
  },
}
export default config
