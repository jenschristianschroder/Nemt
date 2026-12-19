import { createHash } from 'node:crypto'
import { z } from 'zod'

// Only the stable ChatGPT client and its published callback are supported.
// Neither the metadata fetch nor redirects use a URL supplied by a caller.
export const clientId = 'https://chatgpt.com/oauth/client.json'
export const callback = 'https://chatgpt.com/connector_platform_oauth_redirect'
export const scope = 'dinner:read'
export const shoppingScope = 'shopping:read'
export const replyScope = 'dinner:reply'
export const shoppingWriteScope = 'shopping:write'
export const scopes = [scope, shoppingScope, replyScope, shoppingWriteScope, 'offline_access']

export function grantedScopes(shopping: boolean, offline: boolean, reply: boolean, write = false) {
  return [
    scope,
    ...(shopping ? [shoppingScope] : []),
    ...(reply ? [replyScope] : []),
    ...(write ? [shoppingWriteScope] : []),
    ...(offline ? ['offline_access'] : []),
  ].join(' ')
}

export const requestsShopping = (value: string) => value.split(' ').includes(shoppingScope)
export const requestsReply = (value: string) => value.split(' ').includes(replyScope)
export const requestsWrite = (value: string) => value.split(' ').includes(shoppingWriteScope)

export function appOrigin(host: string | null) {
  if (process.env.VERCEL_ENV === 'preview' && process.env.VERCEL_URL)
    return 'https://' + process.env.VERCEL_URL
  if (process.env.APP_ORIGIN) return new URL(process.env.APP_ORIGIN).origin
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL)
    return 'https://' + process.env.VERCEL_PROJECT_PRODUCTION_URL
  if (!process.env.VERCEL && host && /^(127\.0\.0\.1|localhost|\[::1\])(:[0-9]{1,5})?$/.test(host))
    return 'http://' + host
  return 'https://nemt-delta.vercel.app'
}

export function challenge(origin: string, invalid = false) {
  return (
    'Bearer resource_metadata="' +
    origin +
    '/.well-known/oauth-protected-resource/api/mcp", scope="' +
    scopes.join(' ') +
    '"' +
    (invalid ? ', error="invalid_token", error_description="Reconnect Nemt to read dinner plans"' : '')
  )
}

export function shoppingChallenge(origin: string) {
  return (
    challenge(origin) +
    ', error="insufficient_scope", error_description="Reconnect Nemt to allow read-only shopping lists"'
  )
}

export function replyChallenge(origin: string) {
  return (
    challenge(origin) +
    ', error="insufficient_scope", error_description="Reconnect Nemt and opt in to personal dinner replies"'
  )
}
export function shoppingWriteChallenge(origin: string) {
  return (
    challenge(origin) +
    ', error="insufficient_scope", error_description="Reconnect Nemt and opt in to adding shopping items"'
  )
}

export function uniqueFields(params: URLSearchParams) {
  const values = Object.fromEntries(params)
  if (Object.keys(values).length === params.size) return values
}

export function validScopes(value: string) {
  const requested = value.trim().split(/ +/)
  return requested.includes(scope) && requested.every((s) => scopes.includes(s))
}

export function authorizeRequest(origin: string, raw: string) {
  if (raw.length > 6000) return
  const fields = uniqueFields(new URLSearchParams(raw))
  if (fields?.prompt === 'none') return
  return z
    .object({
      response_type: z.literal('code'),
      client_id: z.literal(clientId),
      redirect_uri: z.literal(callback),
      resource: z.literal(origin + '/api/mcp'),
      state: z
        .string()
        .min(1)
        .max(2048)
        .regex(/^[\x21-\x7e]+$/),
      code_challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
      code_challenge_method: z.literal('S256'),
      scope: z.string().refine(validScopes).default(scope),
    })
    .safeParse(fields).data
}

export function returnToChatGPT(origin: string, state: string, code?: string) {
  const url = new URL(callback)
  url.searchParams.set('iss', origin)
  url.searchParams.set('state', state)
  if (code) url.searchParams.set('code', code)
  else url.searchParams.set('error', 'access_denied')
  return url.href
}

export const pkce = (verifier: string) => createHash('sha256').update(verifier).digest('base64url')

export function validClient(doc: unknown) {
  return z
    .object({
      client_id: z.literal(clientId),
      redirect_uris: z.array(z.string()).refine((v) => v.includes(callback)),
      token_endpoint_auth_methods_supported: z.array(z.string()).refine((v) => v.includes('none')),
      grant_types: z
        .array(z.string())
        .refine((v) => v.includes('authorization_code') && v.includes('refresh_token')),
      response_types: z.array(z.string()).refine((v) => v.includes('code')),
    })
    .safeParse(doc).success
}

export async function checkChatGPT() {
  const res = await fetch(clientId, {
    redirect: 'error',
    signal: AbortSignal.timeout(6000),
    headers: { Accept: 'application/json' },
    next: { revalidate: 3600 },
  })
  return res.ok && validClient(await res.json())
}

export async function form(request: Request) {
  if (
    request.headers.get('content-type')?.split(';')[0] !== 'application/x-www-form-urlencoded' ||
    Number(request.headers.get('content-length')) > 8192
  )
    return
  const body = await request.text()
  if (body.length <= 8192) return uniqueFields(new URLSearchParams(body))
}
