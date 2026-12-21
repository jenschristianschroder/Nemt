import assert from 'node:assert/strict'

// Exercise the built HTTP responses, including Next's automatic script nonces.
export async function checkSecurityHeaders(origin) {
  const nonces = new Set()
  for (const path of ['/', '/', '/oauth/authorize', '/offline.html', '/sw.js', '/api/family']) {
    const res = await fetch(origin + path, {
      headers: { 'Content-Security-Policy': "script-src 'nonce-untrusted'" },
    })
    assert.equal(res.status, path === '/api/family' ? 401 : 200, path)
    const get = (name) => res.headers.get(name)
    assert.equal(get('strict-transport-security'), 'max-age=31536000')
    assert.equal(get('x-frame-options'), 'DENY')
    assert.equal(get('x-content-type-options'), 'nosniff')
    assert.equal(get('referrer-policy'), 'no-referrer')
    assert.match(get('permissions-policy'), /microphone=\(self\)/)
    assert.match(get('permissions-policy'), /geolocation=\(\)/)
    const body = await res.text()
    if (path === '/api/family') continue
    const policy = get('content-security-policy')
    assert.match(policy, /default-src 'none'/)
    if (path === '/sw.js') {
      assert.match(policy, /connect-src 'self'/)
      continue
    }
    assert.match(policy, /frame-ancestors 'none'/)
    assert.match(policy, /base-uri 'none'/)
    if (path === '/offline.html') {
      assert.doesNotMatch(body, /<script/i)
      continue
    }
    assert.match(get('cache-control'), /no-store/)
    assert.match(policy, /form-action 'self'/)
    assert.match(policy, /worker-src 'self'/)
    assert.match(policy, /media-src data:;/)
    const nonce = policy.match(/script-src 'nonce-([A-Za-z0-9+/]{24})' 'strict-dynamic';/)?.[1]
    assert.ok(nonce && !nonces.has(nonce))
    nonces.add(nonce)
    const scripts = body.match(/<script\b[^>]*>/g)
    assert.ok(scripts?.length && scripts.every((tag) => tag.includes('nonce="' + nonce + '"')))
  }
  console.log('Browser headers, fresh per-response nonces and Next script coverage passed')
}
