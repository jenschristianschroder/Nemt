// Local integration test. Start a production build on a disposable migrated database.
import assert from 'node:assert/strict'
import oauth from './oauth-client.cjs'
import { randomUUID } from 'node:crypto'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { dinner, seed, plus, today, week } from '../lib/model.ts'
import { recipes } from '../lib/recipes.ts'
import { emptyEvent } from '../lib/activity.ts'
const origin = process.env.URL
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) throw Error('Use an isolated local database')
const date = week(plus(today(), 7))[6]
const endpoint = origin + '/api/mcp'
const headers = { origin, 'content-type': 'application/json' }
const body = (data, extra) => ({
  method: 'POST',
  headers: { ...headers, ...extra },
  body: JSON.stringify(data),
  redirect: 'error',
})
const post = (path, value, cookie = '') => fetch(origin + '/api/' + path, body(value, { cookie }))
const clients = []
const both = 'dinner:read shopping:read offline_access'
const range = { start: date, end: plus(date, 2) }
const shop = (read, args = range) => read(args, 'get_shopping_list')
const changes = (read, args = {}) => read(args, 'get_dinner_changes')
const token = (params, path = 'token') =>
  fetch(origin + '/oauth/' + path, {
    method: 'POST',
    body: new URLSearchParams(params),
    redirect: 'error',
  })
const renew = (refresh_token, scope) =>
  token({
    grant_type: 'refresh_token',
    client_id: oauth.clientId,
    resource: endpoint,
    refresh_token,
    ...(scope && { scope }),
  })
async function account(recipe, person, invite) {
  const handle = 'test' + randomUUID()
  const data = seed(date)
  data.meals = { [date]: { ...dinner(data, recipe), serveAt: '18:15' } }
  data.skipped = { [plus(date, 1)]: true }
  data.people.a.name = 'Private name'
  data.people.a.allergy = 'Private restriction'
  data.calendar = {
    event: {
      ...emptyEvent(date, ['a']),
      title: 'Private event',
      location: 'Private address',
      dinner: 'out',
    },
  }
  const response = await post('family', {
    action: 'register',
    handle,
    password: randomUUID(),
    data,
    invite,
  })
  assert.equal(response.status, 200)
  const { id } = await response.json()
  const cookie = response.headers
    .getSetCookie()
    .find((s) => s.startsWith('nemt='))
    .split(';')[0]
  assert.equal(
    (await post('family', { action: 'profile', personId: person, handle }, cookie)).status,
    200,
  )
  const manage = (action, owner = handle) => post('dot', { action, handle: owner }, cookie)
  const before = await (await manage('status')).json()
  assert.equal(before.active, false)
  const consent = (flow, action = 'approve') =>
    post('dot', { action, handle, request: flow.request }, cookie)
  const authorize = async (scope) => {
    const flow = await oauth.start(scope)
    const result = await consent(flow)
    assert.equal(result.status, 200)
    const { redirect } = await result.json()
    const code = flow.returned(redirect)
    assert.equal((await (await manage('status')).json()).pending, true)
    const wrong = await token({ ...flow.fields(code), code_verifier: 'x'.repeat(43) })
    assert.equal(wrong.status, 400)
    assert.equal((await token({ ...flow.fields(code), resource: endpoint + '/other' })).status, 400)
    const issued = await flow.exchange(code)
    assert.equal((await token(flow.fields(code))).status, 400)
    assert(issued.access_token.startsWith('nemt_dinner_'))
    assert.equal(issued.expires_in, 3600)
    return issued
  }
  const credentials = await authorize(invite ? 'dinner:read offline_access' : both)
  assert(credentials.refresh_token)
  const key = credentials.access_token
  const snapshot = async () => (await fetch(origin + '/api/family', { headers: { cookie } })).json()
  return { id, handle, manage, snapshot, cookie, key, credentials, consent, authorize }
}
async function connect(key) {
  const client = new Client({ name: 'nemt-test', version: '1.0' })
  clients.push(client)
  await client.connect(
    new StreamableHTTPClientTransport(new URL(endpoint), {
      requestInit: { headers: { Authorization: 'Bearer ' + key } },
    }),
  )
  const { tools } = await client.listTools()
  assert.deepEqual(
    tools.map((t) => t.name),
    ['get_dinner', 'get_shopping_list', 'get_dinner_changes'],
  )
  assert.deepEqual(Object.keys(tools[0].inputSchema.properties), ['date'])
  assert.equal(tools[0].annotations.readOnlyHint, true)
  assert.deepEqual(tools[0]._meta.securitySchemes, [{ type: 'oauth2', scopes: ['dinner:read'] }])
  assert.deepEqual(Object.keys(tools[1].inputSchema.properties), ['start', 'end'])
  assert.equal(tools[1].annotations.readOnlyHint, true)
  assert.deepEqual(tools[1]._meta.securitySchemes, [
    { type: 'oauth2', scopes: ['dinner:read', 'shopping:read'] },
  ])
  assert.deepEqual(Object.keys(tools[2].inputSchema.properties), ['since'])
  assert.equal(tools[2].annotations.readOnlyHint, true)
  assert.deepEqual(tools[2]._meta.securitySchemes, [{ type: 'oauth2', scopes: ['dinner:read'] }])
  return (args, name = 'get_dinner') => client.callTool({ name, arguments: args })
}
const rpc = (key, extra = {}, path = endpoint) =>
  fetch(
    path,
    body(
      {
        id: 1,
        jsonrpc: '2.0',
        method: 'tools/call',
        params: { name: 'get_dinner', arguments: { date } },
      },
      {
        accept: 'application/json, text/event-stream',
        ...(key ? { authorization: 'Bearer ' + key } : {}),
        ...extra,
      },
    ),
  )
try {
  const challenge = await rpc('')
  assert.equal(challenge.status, 401)
  const metadata = challenge.headers.get('www-authenticate').match(/resource_metadata="([^"]+)"/)[1]
  assert.equal(metadata, origin + '/.well-known/oauth-protected-resource/api/mcp')
  const resource = await (await fetch(metadata)).json()
  assert.equal(resource.resource, endpoint)
  assert.deepEqual(resource.scopes_supported, both.split(' '))
  assert.deepEqual(resource.authorization_servers, [origin])
  const server = await (await fetch(origin + '/.well-known/oauth-authorization-server')).json()
  assert.equal(server.issuer, origin)
  assert.equal(server.authorization_response_iss_parameter_supported, true)
  assert.equal(server.client_id_metadata_document_supported, true)
  const owner = await account(0, 'a')
  const other = await account(4, 'b')
  const { code } = await (await post('family', { action: 'invite' }, owner.cookie)).json()
  const member = await account(0, 'c', code)
  assert.equal(owner.id, member.id)
  assert.notEqual(owner.id, other.id)
  const before = await owner.snapshot()
  assert.equal((await rpc('', { cookie: owner.cookie })).status, 401)
  assert.equal((await rpc('nemt_dinner_' + 'x'.repeat(43))).status, 401)
  assert.equal((await rpc(owner.key, { origin: 'https://other.invalid' })).status, 403)
  assert.equal((await rpc(owner.key, {}, endpoint + '?household=' + other.id)).status, 403)
  assert.equal((await post('dot', { action: 'create', handle: owner.handle })).status, 401)
  assert.equal((await other.manage('revoke', owner.handle)).status, 403)
  assert.equal(
    (await fetch(origin + '/api/family', { headers: { authorization: 'Bearer ' + owner.key } })).status,
    401,
  )
  const [mine, theirs, shared] = await Promise.all([owner, other, member].map((v) => connect(v.key)))
  const cancel = await oauth.start()
  cancel.returned((await (await owner.consent(cancel, 'deny')).json()).redirect, true)
  assert.equal((await owner.consent({ request: cancel.request + '&client_id=bad' })).status, 400)
  assert.equal((await owner.manage('create')).status, 403)
  const status = await (await owner.manage('status')).json()
  assert.equal(status.lastRead, null)
  assert.deepEqual(Object.keys(status).sort(), [
    'active',
    'expires',
    'lastChangeCheck',
    'lastRead',
    'pending',
    'shopping',
  ])
  assert.equal(status.shopping, true)
  assert.equal(owner.credentials.scope, both)
  assert.equal(member.credentials.scope, 'dinner:read offline_access')
  const [ours, otherList, blocked] = await Promise.all([shop(mine), shop(theirs), shop(shared)])
  assert.equal(ours.structuredContent.dinners[0].dish, recipes[0].title)
  assert.equal(otherList.structuredContent.dinners[0].dish, recipes[4].title)
  assert.deepEqual(ours.structuredContent.skipped, [plus(date, 1)])
  assert.deepEqual(ours.structuredContent.unplanned, [plus(date, 2)])
  assert(ours.structuredContent.toBuy.some((v) => v.name === 'Rigatoni'))
  assert(!otherList.structuredContent.toBuy.some((v) => v.name === 'Rigatoni'))
  assert.doesNotMatch(
    JSON.stringify(ours),
    /Private|nemt_dinner_|people|calendar|allergy|diet|attendance|cookie|household|pantry|handle/i,
  )
  assert.equal(blocked.isError, true)
  assert.equal(blocked.structuredContent, undefined)
  assert.match(blocked._meta['mcp/www_authenticate'][0], /insufficient_scope/)
  assert.equal((await (await member.manage('status')).json()).lastRead, null)
  assert.equal((await renew(member.credentials.refresh_token, both)).status, 400)
  const refreshedMember = await (await renew(member.credentials.refresh_token)).json()
  assert.equal(refreshedMember.scope, 'dinner:read offline_access')
  const newShared = await connect(refreshedMember.access_token)
  assert.equal((await shop(newShared)).isError, true)
  for (const args of [
    { ...range, household: other.id },
    { ...range, manual: true },
    { ...range, end: plus(date, -1) },
    { ...range, end: plus(date, 31) },
    { start: date },
    { ...range, start: '2026-02-31' },
  ]) {
    assert.equal(
      await shop(mine, args).then(
        (v) => v.isError,
        (e) => e.code === -32602,
      ),
      true,
    )
  }
  const [one, two, three] = await Promise.all([mine({ date }), theirs({ date }), newShared({ date })])
  assert.equal(one.structuredContent.dish, recipes[0].title)
  assert.equal(two.structuredContent.dish, recipes[4].title)
  assert.equal(three.structuredContent.dish, recipes[0].title)
  assert.deepEqual(one.structuredContent.myRoles, ['Madlavning'])
  assert.deepEqual(two.structuredContent.myRoles, ['Hjælp'])
  assert.deepEqual(three.structuredContent.myRoles, ['Opvask'])
  assert.equal(one.structuredContent.url, origin + '/?middag=' + date)
  assert(one.structuredContent.needsReview)
  assert.match(one.content[0].text, /18\.15/)
  assert.doesNotMatch(
    JSON.stringify(one),
    /Private|nemt_dinner_|people|calendar|allergy|diet|attendance|cookie|household|pantry|handle/i,
  )
  assert((await (await owner.manage('status')).json()).lastRead)
  assert.equal((await mine({ date: plus(date, 1) })).structuredContent.status, 'skipped')
  assert.equal((await mine({ date: plus(date, 2) })).structuredContent.status, 'unplanned')
  for (const args of [
    { date, household: other.id },
    { date, person: 'c' },
    { date: '2026-02-31' },
    {},
  ]) {
    const rejected = await mine(args).then(
      (v) => v.isError,
      (e) => e.code === -32602,
    )
    assert.equal(rejected, true)
  }
  const mixed = await rpc(owner.key, { cookie: other.cookie })
  assert.match(mixed.headers.get('cache-control'), /no-store/)
  assert.equal((await mixed.json()).result.structuredContent.dish, recipes[0].title)
  assert.deepEqual(await owner.snapshot(), before)
  assert.equal((await (await owner.manage('status')).json()).lastChangeCheck, null)
  const first = await changes(mine)
  assert.equal(first.isError, undefined, first.content[0].text)
  const { checkedAt: since, changes: initial } = first.structuredContent
  assert.equal(first.structuredContent.status, 'changes')
  assert.deepEqual(
    initial.map((v) => v.dish),
    [recipes[0].title],
  )
  assert.equal(initial[0].url, origin + '/?middag=' + date)
  assert.match(first.content[0].text, /færre portioner/)
  assert.match(first.content[0].text, /laver mad/)
  assert.doesNotMatch(
    JSON.stringify(first),
    /Private|nemt_dinner_|people|calendar|allergy|diet|attendance|cookie|household|pantry|handle/i,
  )
  assert.deepEqual((await changes(newShared)).structuredContent.changes, initial)
  assert.equal((await changes(theirs)).structuredContent.changes[0].dish, recipes[4].title)
  const checked = (await (await owner.manage('status')).json()).lastChangeCheck
  assert(checked)
  for (const args of [
    { household: other.id },
    { since: date },
    { since: 'invalid' },
    { since: '2999-01-01T12:00:00Z' },
  ]) {
    assert.equal(
      await changes(mine, args).then(
        (result) => result.isError,
        (err) => err.code === -32602,
      ),
      true,
    )
  }
  assert.equal((await (await owner.manage('status')).json()).lastChangeCheck, checked)
  assert.equal((await changes(mine, { since })).structuredContent.status, 'no_changes')
  assert.deepEqual(await owner.snapshot(), before)
  const save = async (update) => {
    const { id, version, data } = await owner.snapshot()
    update(data)
    const result = await post('family', { action: 'save', id, version, data }, owner.cookie)
    assert.equal(result.status, 200)
  }
  await save((s) => {
    s.people.a.name = 'Private renamed'
  })
  assert.deepEqual((await changes(mine, { since })).structuredContent.changes, [])
  await save((s) => {
    s.attendance = { [date]: { a: 'late' } }
  })
  const late = (await changes(newShared, { since })).structuredContent
  assert.equal(late.status, 'changes')
  assert.equal(late.changes[0].decisions.length, 1)
  assert.match(late.changes[0].decisions[0], /laver mad/)
  assert.equal((await changes(theirs, { since })).structuredContent.status, 'no_changes')
  assert.equal((await changes(mine, { since: late.checkedAt })).structuredContent.status, 'no_changes')
  assert.deepEqual((await changes(mine, { since })).structuredContent.changes, late.changes)
  await save((s) => {
    s.attendance[date].a = 'home'
  })
  const clear = (await changes(mine)).structuredContent
  assert.equal(clear.status, 'no_changes')
  // A reply saved while polling must appear in this result or the next, once.
  const [during] = await Promise.all([
    changes(mine, { since: clear.checkedAt }),
    save((s) => {
      s.attendance[date].a = 'out'
    }),
  ])
  const after = await changes(mine, { since: during.structuredContent.checkedAt })
  assert.deepEqual([...during.structuredContent.changes, ...after.structuredContent.changes], initial)
  assert.deepEqual((await owner.snapshot()).data.meals, before.data.meals)
  assert.equal((await owner.manage('revoke')).status, 200)
  assert.equal((await rpc(owner.key)).status, 401)
  assert.equal((await rpc(refreshedMember.access_token)).status, 200)
  assert.equal((await rpc(other.key)).status, 200)
  assert.equal((await renew(owner.credentials.refresh_token)).status, 400)
  const second = await owner.authorize(both)
  assert.equal((await (await owner.manage('status')).json()).lastChangeCheck, null)
  assert.notEqual(second.access_token, owner.key)
  assert.equal((await rpc(owner.key)).status, 401)
  assert.equal((await rpc(second.access_token)).status, 200)
  const rotated = await (await renew(second.refresh_token)).json()
  assert(rotated.refresh_token && rotated.refresh_token !== second.refresh_token)
  assert.equal(rotated.scope, both)
  assert.equal((await shop(await connect(rotated.access_token))).structuredContent.status, 'needed')
  assert.equal((await rpc(second.access_token)).status, 401)
  assert.equal((await rpc(rotated.access_token)).status, 200)
  assert.equal((await renew(second.refresh_token)).status, 400)
  assert.equal((await rpc(rotated.access_token)).status, 401)
  const combined = await owner.authorize(both)
  const reduced = await (await renew(combined.refresh_token, 'dinner:read offline_access')).json()
  assert.equal(reduced.scope, 'dinner:read offline_access')
  assert.equal((await shop(await connect(reduced.access_token))).isError, true)
  const once = await owner.authorize('dinner:read')
  assert(!once.refresh_token)
  assert.equal((await rpc(once.access_token)).status, 200)
  assert.equal((await token({ token: once.access_token }, 'revoke')).status, 200)
  assert.equal((await rpc(once.access_token)).status, 401)
  const pending = await oauth.start()
  const pendingCode = pending.returned((await (await owner.consent(pending)).json()).redirect)
  await owner.manage('revoke')
  assert.equal((await token(pending.fields(pendingCode))).status, 400)
  await Promise.all([owner, other, member].map((v) => v.manage('revoke')))
  console.log(
    'Official MCP client verified OAuth discovery, PKCE, shopping consent, dinner-only refresh, personal roles, repeated dinner checks, privacy, household isolation, dates, status, unchanged plans, rotation and revocation.',
  )
} finally {
  await Promise.all(clients.map((c) => c.close()))
}
