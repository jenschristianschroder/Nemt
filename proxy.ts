import { randomBytes } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'

// Both pages render dynamically. Next reads the request CSP to nonce the
// framework scripts and inline hydration data in the corresponding response.
export function proxy(request: NextRequest) {
  if (process.env.NODE_ENV === 'development') return NextResponse.next()

  const nonce = randomBytes(18).toString('base64')
  const policy = [
    "default-src 'none'",
    "base-uri 'none'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    `script-src 'nonce-${nonce}' 'strict-dynamic'`,
    "script-src-attr 'none'",
    `style-src 'self' 'nonce-${nonce}'`,
    // React uses dynamic style attributes for avatars, progress and drag positions.
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data: blob:",
    'media-src data:',
    "font-src 'self'",
    "connect-src 'self'",
    "manifest-src 'self'",
    "worker-src 'self'",
  ].join('; ')
  const headers = new Headers(request.headers)
  headers.set('Content-Security-Policy', policy)
  headers.delete('Content-Security-Policy-Report-Only')
  const response = NextResponse.next({ request: { headers } })
  const reportOnly = process.env.CSP_REPORT_ONLY === '1'
  response.headers.set(
    reportOnly ? 'Content-Security-Policy-Report-Only' : 'Content-Security-Policy',
    policy,
  )
  response.headers.set('Cache-Control', 'private, no-store')
  return response
}

export const config = { matcher: ['/', '/oauth/authorize'] }
