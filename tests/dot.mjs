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
const all = 'dinner:read shopping:read dinner:reply offline_access'
const withReplies = 'dinner:read dinner:reply offline_access'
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
  const consent = (flow, action = 'approve', replyAs, shoppingWrite) =>
    post('dot', { action, handle, request: flow.request, replyAs, shoppingWrite }, cookie)
  const authorize = async (scope, replyAs, shoppingWrite) => {
    const flow = await oauth.start(scope)
    const result = await consent(flow, 'approve', replyAs, shoppingWrite)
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
    [
      'get_dinner',
      'get_shopping_list',
      'get_dinner_changes',
      'preview_dinner_reply',
      'set_dinner_reply',
      'preview_shopping_items',
      'add_shopping_items',
    ],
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
  assert.deepEqual(Object.keys(tools[3].inputSchema.properties), ['date', 'reply'])
  assert.deepEqual(Object.keys(tools[4].inputSchema.properties), ['date', 'reply', 'previewId'])
  assert.equal(tools[3].annotations.readOnlyHint, true)
  assert.equal(tools[4].annotations.readOnlyHint, false)
  assert.equal(tools[4].annotations.destructiveHint, true)
  assert.equal(tools[5].annotations.readOnlyHint, true)
  assert.equal(tools[6].annotations.readOnlyHint, false)
  assert.equal(tools[6].annotations.idempotentHint, true)
  for (const t of tools.slice(5))
    assert.deepEqual(t._meta.securitySchemes, [
      { type: 'oauth2', scopes: ['dinner:read', 'shopping:write'] },
    ])
  for (const t of tools.slice(3, 5))
    assert.deepEqual(t._meta.securitySchemes, [
      { type: 'oauth2', scopes: ['dinner:read', 'dinner:reply'] },
    ])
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
  assert.deepEqual(
    resource.scopes_supported,
    'dinner:read shopping:read dinner:reply shopping:write offline_access'.split(' '),
  )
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
    'lastAddition',
    'lastChangeCheck',
    'lastRead',
    'lastReply',
    'pending',
    'replies',
    'replyName',
    'shopping',
    'shoppingWrite',
  ])
  assert.equal(status.shopping, true)
  assert.equal(status.shoppingWrite, false)
  assert.equal(status.replies, false)
  const args = { date, reply: 'out' }
  const preview = (client, input = args) => client(input, 'preview_dinner_reply')
  const send = (client, previewId, input = args) => client({ ...input, previewId }, 'set_dinner_reply')
  const refused = await preview(mine)
  assert.equal(refused.isError, true)
  assert.match(refused._meta['mcp/www_authenticate'][0], /insufficient_scope/)
  assert.equal((await send(mine, 'x'.repeat(43))).isError, true)
  assert.equal((await renew(owner.credentials.refresh_token, all)).status, 400)
  assert.equal((await owner.consent(await oauth.start(both), 'approve', 'a')).status, 400)
  assert.equal((await member.consent(await oauth.start(all), 'approve', 'b')).status, 409)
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
  // An OAuth request for reply access is insufficient without the explicit
  // checkbox bound to the current account profile.
  const readonly = await member.authorize(all)
  assert.equal(readonly.scope, both)
  assert.equal((await preview(await connect(readonly.access_token))).isError, true)
  const grant = await member.authorize(all, 'c')
  assert.equal(grant.scope, all)
  const writer = await connect(grant.access_token)
  const outside = await other.authorize(withReplies, 'b')
  const separate = await connect(outside.access_token)
  const outsideBefore = await other.snapshot()
  const initialFamily = await member.snapshot()
  for (const bad of [
    { ...args, person: 'a' },
    { ...args, household: other.id },
    { ...args, profile: 'c' },
    { date, reply: 'yes' },
    { ...args, date: plus(today(), -1) },
  ]) {
    assert.equal(
      await preview(writer, bad).then(
        (v) => v.isError,
        (e) => e.code === -32602,
      ),
      true,
    )
  }
  assert.equal(
    await writer(args, 'set_dinner_reply').then(
      (v) => v.isError,
      (e) => e.code === -32602,
    ),
    true,
  )
  const firstPreview = await preview(writer)
  assert(!firstPreview.isError, firstPreview.content[0].text)
  const draft = firstPreview.structuredContent
  assert.equal(draft.status, 'preview')
  assert.equal(draft.savedPlan.diners, 3)
  assert.equal(draft.suggestedPlan.diners, 1)
  assert(Array.isArray(draft.suggestedWeeklyShopping))
  assert.doesNotMatch(
    JSON.stringify(firstPreview),
    /Private|nemt_dinner_|people|calendar|allergy|diet|attendance|cookie|household|pantry|handle/i,
  )
  assert.deepEqual(await member.snapshot(), initialFamily)
  assert.equal((await send(writer, draft.previewId, { date, reply: 'late' })).isError, true)
  assert.equal((await send(writer, draft.previewId, { ...args, date: plus(date, 1) })).isError, true)
  assert.equal((await send(separate, draft.previewId)).isError, true)
  assert.equal((await preview(separate)).structuredContent.suggestedWeeklyShopping, null)
  assert.deepEqual(await other.snapshot(), outsideBefore)
  const otherMember = await connect((await owner.authorize(all, 'a')).access_token)
  assert.equal((await send(otherMember, draft.previewId)).isError, true)
  assert.deepEqual(await member.snapshot(), initialFamily)
  await save((s) => {
    s.people.a.name = 'Private new'
  })
  assert.equal((await send(writer, draft.previewId)).isError, true)
  const superseded = (await preview(writer)).structuredContent
  const usable = (await preview(writer)).structuredContent
  assert.notEqual(superseded.previewId, usable.previewId)
  assert.equal((await send(writer, superseded.previewId)).isError, true)
  const checkpoint = (await changes(otherMember)).structuredContent.checkedAt
  const snapshot = await member.snapshot()
  const results = await Promise.all([send(writer, usable.previewId), send(writer, usable.previewId)])
  assert.equal(
    results.filter((v) => v.structuredContent?.status === 'saved').length,
    1,
    JSON.stringify(results.map((v) => v.content[0].text)),
  )
  assert.equal(results.filter((v) => v.isError).length, 1)
  const answered = await member.snapshot()
  assert.equal(answered.version, snapshot.version + 1)
  assert.deepEqual(answered.data, { ...snapshot.data, attendance: { [date]: { a: 'out', c: 'out' } } })
  assert.equal((await changes(otherMember, { since: checkpoint })).structuredContent.status, 'changes')
  assert.equal((await preview(writer)).structuredContent.status, 'unchanged')
  assert.deepEqual(await member.snapshot(), answered)
  assert((await (await member.manage('status')).json()).lastReply)
  const clearOwn = { date, reply: 'clear' }
  const reset = (await preview(writer, clearOwn)).structuredContent
  assert.equal((await send(writer, reset.previewId, clearOwn)).structuredContent.status, 'saved')
  assert.deepEqual((await member.snapshot()).data, snapshot.data)
  const stale = (await preview(writer)).structuredContent
  const profile = (personId) =>
    post('family', { action: 'profile', personId, handle: member.handle }, member.cookie)
  assert.equal((await profile('b')).status, 200)
  assert.equal((await send(writer, stale.previewId)).isError, true)
  assert.equal((await preview(writer)).isError, true)
  assert.equal((await (await member.manage('status')).json()).replyName, null)
  assert.equal((await profile(null)).status, 200)
  assert.equal((await preview(writer)).isError, true)
  assert.equal((await profile('c')).status, 200)
  const renewed = await (await renew(grant.refresh_token)).json()
  assert.equal(renewed.scope, all)
  const renewedClient = await connect(renewed.access_token)
  assert.equal((await send(renewedClient, stale.previewId)).isError, true)
  const previewBeforeStop = (await preview(renewedClient)).structuredContent
  assert.equal((await (await member.manage('stopReplies')).json()).replies, false)
  assert.equal((await send(renewedClient, previewBeforeStop.previewId)).isError, true)
  assert.equal((await shop(renewedClient)).structuredContent.status, 'needed')
  assert.equal((await renew(renewed.refresh_token, all)).status, 400)
  const limited = await (await renew(outside.refresh_token, 'dinner:read offline_access')).json()
  assert.equal(limited.scope, 'dinner:read offline_access')
  assert.equal((await preview(await connect(limited.access_token))).isError, true)
  assert.equal((await renew(limited.refresh_token, withReplies)).status, 400)
  assert.deepEqual((await member.snapshot()).data, snapshot.data)
  assert.deepEqual(await other.snapshot(), outsideBefore)
  console.log(
    'Own replies, opt-in, profile binding, review, concurrent confirmation, household isolation and revocation passed.',
  )
  const shoppingAccess = 'dinner:read shopping:read shopping:write offline_access'
  const batch = { date, items: [{ name: 'Tandpasta' }, { name: 'Servietter', amount: 2, unit: 'pk.' }] }
  const listPreview = (read) => read(batch, 'preview_shopping_items')
  const add = (read, previewId, overrides = {}) =>
    read({ ...batch, previewId, confirmed: true, ...overrides }, 'add_shopping_items')
  assert.equal((await member.consent(await oauth.start(both), 'approve', undefined, true)).status, 400)
  const unchecked = await member.authorize(shoppingAccess)
  assert.equal(unchecked.scope, both)
  const reader = await connect(unchecked.access_token)
  assert.equal((await listPreview(reader)).isError, true)
  assert.equal((await add(reader, 'a'.repeat(43))).isError, true)
  assert.equal((await renew(unchecked.refresh_token, shoppingAccess)).status, 400)
  const blank = await owner.snapshot()
  const empty = { ...blank.data, meals: {}, manual: {}, bought: {} }
  assert.equal(
    (
      await post(
        'family',
        { action: 'save', version: blank.version, id: blank.id, data: empty },
        owner.cookie,
      )
    ).status,
    200,
  )
  const access = await member.authorize(shoppingAccess, undefined, true)
  assert.equal(access.scope, shoppingAccess)
  const shopper = await connect(access.access_token)
  const propose = (await listPreview(shopper)).structuredContent
  assert.equal(propose.status, 'preview')
  assert.deepEqual(propose.items, batch.items)
  assert.deepEqual((await owner.snapshot()).data.manual, {})
  assert.equal(
    (await add(shopper, propose.previewId, { items: [{ name: 'Noget andet' }] })).isError,
    true,
  )
  assert.equal((await add(shopper, propose.previewId, { confirmed: false })).isError, true)
  const foreign = await connect(
    (await other.authorize('dinner:read shopping:write', undefined, true)).access_token,
  )
  assert.equal((await shop(foreign)).isError, true)
  assert.equal((await add(foreign, propose.previewId)).isError, true)
  const confirmed = await Promise.all([
    add(shopper, propose.previewId),
    add(shopper, propose.previewId),
  ])
  assert.deepEqual(confirmed.map((v) => v.structuredContent.status).sort(), ['added', 'already_added'])
  assert.deepEqual(confirmed[0].structuredContent.items, batch.items)
  assert.match(confirmed[0].structuredContent.url, /ekstra=1$/)
  const afterAdd = await owner.snapshot()
  assert.equal(afterAdd.version, blank.version + 2)
  assert.deepEqual(
    Object.values(afterAdd.data.manual)
      .map((v) => [v.name, v.amount, v.unit])
      .sort(),
    [
      ['Servietter', 2, 'pk.'],
      ['Tandpasta', 1, 'stk.'],
    ],
  )
  assert.deepEqual({ ...afterAdd.data, manual: {} }, empty)
  const publicInfo = await shop(shopper)
  assert.equal(publicInfo.structuredContent.status, 'no_dinners')
  assert.doesNotMatch(JSON.stringify(publicInfo), /Tandpasta|Servietter/)
  const fresh = await (await renew(access.refresh_token)).json()
  const refreshed = await connect(fresh.access_token)
  assert.equal((await add(refreshed, propose.previewId)).structuredContent.status, 'already_added')
  const pendingAddition = (await listPreview(refreshed)).structuredContent
  assert.equal((await (await member.manage('stopShoppingWrite')).json()).shoppingWrite, false)
  assert.equal((await add(refreshed, pendingAddition.previewId)).isError, true)
  assert.equal((await shop(refreshed)).structuredContent.status, 'no_dinners')
  assert.equal((await renew(fresh.refresh_token, shoppingAccess)).status, 400)
  assert.deepEqual(await owner.snapshot(), afterAdd)
  assert.deepEqual(await other.snapshot(), outsideBefore)
  console.log(
    'Separate shopping write permission, explicit confirmation, retry, private extras, empty plans and revocation passed.',
  )
  await Promise.all([owner, other, member].map((v) => v.manage('revoke')))
  console.log(
    'Official MCP client verified OAuth discovery, PKCE, shopping consent, dinner-only refresh, personal roles, repeated dinner checks, privacy, household isolation, dates, status, unchanged plans, rotation and revocation.',
  )
} finally {
  await Promise.all(clients.map((c) => c.close()))
}
