import { identity, hash, random, trusted, fail, db, allow, json } from '../../../lib/server'
import { createHash } from 'node:crypto'
import { NextResponse } from 'next/server'
import { stores } from '../../../lib/model'
const issuer = 'https://huossryriofxgfiykcme.supabase.co/auth/v1/oauth'
const endpoint = 'https://mcp.goma.gg/mcp/konto'
const app = () => process.env.APP_ORIGIN?.replace(/\/$/, '')
const callback = () => app() + '/api/goma'
async function external(path: string, body: unknown, form = false) {
  const r = await fetch(issuer + path, {
    method: 'POST',
    headers: { 'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json' },
    body: form ? new URLSearchParams(body as Record<string, string>) : JSON.stringify(body),
    signal: AbortSignal.timeout(7000),
    redirect: 'error',
  })
  if (!r.ok) throw Error()
  return r.json()
}
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams
  const redirect = (ok: boolean) => NextResponse.redirect(app() + '/?goma=' + (ok ? 'ok' : 'fejl'))
  try {
    const u = await identity()
    if (!u) return fail('Log ind først.', 401)
    if (!u.connections) return fail('Forbindelser er slået fra for husstanden.', 403)
    if (!app()) return json({ connected: false })
    const row = (await db.query('select * from connections where account=$1 and expires>now()', [u.id]))
      .rows[0]
    if (!params.has('state')) return json({ connected: !!row?.token })
    if (!params.has('code') || !row?.state_hash || hash(params.get('state')!) !== row.state_hash)
      return redirect(false)
    const v = await external(
      '/token',
      {
        code: params.get('code'),
        grant_type: 'authorization_code',
        client_id: row.client_id,
        redirect_uri: callback(),
        code_verifier: row.verifier,
      },
      true,
    )
    if (!v.access_token) return redirect(false)
    const saved = await db.query(
      "update connections set token=$1,verifier=null,state_hash=null,expires=now()+$2*interval '1 second' where account=$3 and state_hash=$4",
      [v.access_token, Math.min(v.expires_in || 3600, 3600), u.id, row.state_hash],
    )
    return redirect(!!saved.rowCount)
  } catch {
    return params.has('state') && app() ? redirect(false) : fail()
  }
}
export async function POST(req: Request) {
  if (!trusted(req)) return fail('Ingen adgang.', 403)
  try {
    const u = await identity()
    if (!u) return fail('Log ind først.', 401)
    if (!u.connections) return fail('Forbindelser er slået fra for husstanden.', 403)
    const v = await req.json()
    if (!app() || app() !== req.headers.get('origin')) return fail('Goma er ikke sat op.')
    if (v.action === 'connect') {
      if (!(await allow('oauth' + u.id, 4, 3600))) return fail('Prøv igen senere.', 429)
      let client_id = (await db.query('select client_id from connections where account=$1', [u.id]))
        .rows[0]?.client_id
      if (!client_id)
        client_id = (
          await external('/clients/register', {
            client_name: 'Nemt',
            redirect_uris: [callback()],
            grant_types: ['authorization_code'],
            response_types: ['code'],
            token_endpoint_auth_method: 'none',
          })
        ).client_id
      if (!client_id) throw Error()
      const state = random(),
        verifier = random()
      const accepted = await db.query(
        `insert into connections(account,client_id,state_hash,verifier,expires)
        select a.id,$2,$3,$4,now()+interval '10 minutes' from accounts a join households h on a.household=h.id
        join sessions s on s.account=a.id
        where a.id=$1 and h.id=$5 and s.digest=$6 and s.expires>now()
        and (h.data->'settings'->>'allowConnections') is distinct from 'false'
        for share of h,a,s
        on conflict(account) do update set token=null,client_id=excluded.client_id,state_hash=excluded.state_hash,verifier=excluded.verifier,expires=excluded.expires`,
        [u.id, client_id, hash(state), verifier, u.household, u.sessionDigest],
      )
      if (!accepted.rowCount) return fail('Tjek din adgang til husstanden.', 403)
      return json({
        url:
          issuer +
          '/authorize?' +
          new URLSearchParams({
            response_type: 'code',
            client_id,
            redirect_uri: callback(),
            scope: 'email',
            state,
            code_challenge: createHash('sha256').update(verifier).digest('base64url'),
            code_challenge_method: 'S256',
            resource: endpoint,
          }),
      })
    }
    if (
      v.action !== 'search' ||
      typeof v.query !== 'string' ||
      v.query.length > 120 ||
      !stores.includes(v.store) ||
      !(await allow('goma' + u.id, 20, 3600))
    )
      return fail('Opslag er ikke muligt.', 400)
    const token = (
      await db.query('select token from connections where account=$1 and expires>now()', [u.id])
    ).rows[0]?.token
    if (!token) return fail('Forbind Goma igen.', 409)
    let id = 0
    const headers: Record<string, string> = {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    }
    async function rpc(method: string, params: unknown) {
      const note = method.startsWith('notifications/')
      const r = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({ jsonrpc: '2.0', id: note ? undefined : ++id, method, params }),
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      })
      if (!r.ok) throw Error()
      if (r.headers.has('mcp-session-id')) headers['Mcp-Session-Id'] = r.headers.get('mcp-session-id')!
      if (note) return
      const body = await r.text()
      const result = JSON.parse(
        body
          .split('\n')
          .find((x) => x.startsWith('data:'))
          ?.slice(5) || body,
      ).result
      if (!result || result.isError) throw Error()
      return result
    }
    const init = await rpc('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'Nemt', version: '1.0' },
    })
    headers['MCP-Protocol-Version'] = init.protocolVersion
    await rpc('notifications/initialized', {})
    const catalog = await rpc('tools/list', {})
    // Never execute arbitrary or mutating tools. Decline unrecognised search schemas.
    const tool = catalog.tools.find((x: { name: string }) =>
      [
        'search_products',
        'search_groceries',
        'product_search',
        'search_items',
        'search_products_by_name',
      ].includes(x.name),
    )
    const fields = tool?.inputSchema.properties || {},
      q = ['query', 'q', 'search', 'searchTerm', 'keyword'].find((k) => fields[k]?.type === 'string')
    if (!q) throw Error()
    const args: Record<string, unknown> = { [q]: v.query }
    if (fields.limit?.type === 'integer') args.limit = 5
    const store = v.store.toLowerCase().replace(/\s/g, '').replace('bilkatogo', 'bilka')
    if (fields.store?.type === 'string') args.store = store
    if (fields.stores?.type === 'array') args.stores = [store]
    const result = await rpc('tools/call', { name: tool.name, arguments: args })
    const lines = result.content
      .filter((x: { type: string }) => x.type === 'text')
      .map((x: { text: string }) => x.text)
    if (!lines.length) throw Error()
    return json({ text: lines.join('\n').slice(0, 2400) })
  } catch {
    return fail('Goma kunne ikke svare. Brug den gemte liste.')
  }
}
