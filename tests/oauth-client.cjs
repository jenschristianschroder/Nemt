// Emulate ChatGPT's published public client without visiting its callback,
// passing any real login to the test or sending the test credentials off loopback.
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const origin = process.env.URL
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) throw Error('Use an isolated local database')
const endpoint = origin + '/api/mcp'
const clientId = 'https://chatgpt.com/oauth/client.json'
const callback = 'https://chatgpt.com/connector_platform_oauth_redirect'

async function start(scope = 'dinner:read offline_access') {
  const { auth } = await import('@modelcontextprotocol/sdk/client/auth.js')
  const state = randomUUID()
  let client, verifier, redirect, tokens
  const provider = {
    clientMetadataUrl: clientId,
    clientMetadata: { redirect_uris: [callback], token_endpoint_auth_method: 'none', scope },
    redirectUrl: callback,
    clientInformation: () => client,
    saveClientInformation: (v) => {
      client = v
    },
    tokens: () => tokens,
    saveTokens: (v) => {
      tokens = v
    },
    state: () => state,
    saveCodeVerifier: (v) => {
      verifier = v
    },
    codeVerifier: () => verifier,
    redirectToAuthorization: (url) => {
      redirect = url
    },
  }
  async function run(authorizationCode) {
    return auth(provider, {
      serverUrl: endpoint,
      scope,
      authorizationCode,
      fetchFn: (input, init) => {
        assert.equal(new URL(input).origin, origin)
        return fetch(input, { ...init, redirect: 'error' })
      },
    })
  }
  assert.equal(await run(), 'REDIRECT')
  assert.equal(client.client_id, clientId)
  assert.equal(redirect.origin + redirect.pathname, origin + '/oauth/authorize')
  assert.equal(redirect.searchParams.get('resource'), endpoint)
  assert.equal(redirect.searchParams.get('code_challenge_method'), 'S256')
  function returned(url, denied = false) {
    const reply = new URL(url)
    assert.equal(reply.origin + reply.pathname, callback)
    assert.equal(reply.searchParams.get('state'), state)
    assert.equal(reply.searchParams.get('iss'), origin)
    assert.equal(reply.searchParams.get('error'), denied ? 'access_denied' : null)
    assert.equal(reply.searchParams.has('code'), !denied)
    return reply.searchParams.get('code')
  }
  return {
    url: redirect.href,
    request: redirect.searchParams.toString(),
    returned,
    exchange: async (code) => {
      assert.equal(await run(code), 'AUTHORIZED')
      return tokens
    },
    fields: (code) => ({
      grant_type: 'authorization_code',
      client_id: clientId,
      redirect_uri: callback,
      code_verifier: verifier,
      resource: endpoint,
      code,
    }),
  }
}
module.exports = { start, callback, clientId }
