import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  authorizeRequest,
  callback,
  clientId,
  challenge,
  pkce,
  returnToChatGPT,
  validClient,
  uniqueFields,
} from '../lib/dinner-oauth'

const origin = 'https://nemt.example'
const params = {
  client_id: clientId,
  redirect_uri: callback,
  state: 'opaque+t%20=&',
  scope: 'dinner:read offline_access',
  response_type: 'code',
  resource: origin + '/api/mcp',
  code_challenge: 'a'.repeat(43),
  code_challenge_method: 'S256',
}
const request = (overrides: Record<string, string> = {}) =>
  new URLSearchParams({ ...params, ...overrides }).toString()

test('OAuth can only return to ChatGPT and only covers the Nemt dinner resource', () => {
  assert.deepEqual(authorizeRequest(origin, request()), params)
  const invalid: Record<string, string>[] = [
    { client_id: 'https://other.invalid/client.json' },
    { redirect_uri: callback + '?next=anything' },
    { resource: origin + '/api/family' },
    { scope: 'dinner:write' },
    { scope: 'offline_access' },
    { scope: 'dinner:read family:read' },
    { response_type: 'token' },
    { code_challenge_method: 'plain' },
    { code_challenge: 'short' },
    { state: '' },
    { prompt: 'none' },
  ]
  for (const other of invalid) assert.equal(authorizeRequest(origin, request(other)), undefined)
  assert.equal(authorizeRequest(origin, request() + '&scope=dinner:read'), undefined)
  assert.equal(uniqueFields(new URLSearchParams('code=secret&code=other')), undefined)
  assert.equal(authorizeRequest('https://preview.example', request()), undefined)
})

test('OAuth preserves state and issuer for both approval and cancellation', () => {
  for (const code of ['abc', undefined]) {
    const url = new URL(returnToChatGPT(origin, params.state, code))
    assert.equal(url.origin + url.pathname, callback)
    assert.equal(url.searchParams.get('iss'), origin)
    assert.equal(url.searchParams.get('state'), params.state)
    assert.equal(url.searchParams.get('code'), code ?? null)
    assert.equal(url.searchParams.get('error'), code ? null : 'access_denied')
  }
  assert.match(challenge(origin, true), /error="invalid_token"/)
  assert.doesNotMatch(challenge(origin), /error=/)
})

test('only the published public client metadata and S256 verifier are eligible', () => {
  const doc = {
    client_id: clientId,
    redirect_uris: [callback],
    response_types: ['code'],
    grant_types: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_method: 'private_key_jwt',
    token_endpoint_auth_methods_supported: ['none', 'private_key_jwt'],
  }
  assert(validClient(doc))
  assert(!validClient({ ...doc, client_id: 'https://example.com/' }))
  assert(!validClient({ ...doc, redirect_uris: ['https://example.com/'] }))
  assert(!validClient({ ...doc, token_endpoint_auth_methods_supported: ['private_key_jwt'] }))
  // RFC 7636, appendix B.
  assert.equal(
    pkce('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'),
    'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
  )
})
