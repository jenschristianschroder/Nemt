// Run with node --import tsx against the disposable server and mock-reminders preload.
import assert from 'node:assert/strict'
import { randomUUID, randomBytes } from 'node:crypto'
import { generateVAPIDKeys, generateRequestDetails } from 'web-push'
import { db, hash } from '../lib/server.ts'
import { sendPush, notification, serverKeys } from '../lib/push-server.ts'
import { reconcileReminders } from '../lib/reminder-queue.ts'
import { defaults } from '../lib/reminders.ts'
import { seed, today, dinner, plus } from '../lib/model.ts'

const origin = process.env.URL
assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(origin))
assert.equal(new URL(process.env.DATABASE_URL).hostname, '127.0.0.1')
const user = () => ({ handle: 'r-' + randomUUID(), password: randomUUID(), cookie: '' })
const sub = () => ({
  endpoint: 'https://web.push.apple.com/' + randomUUID(),
  keys: { auth: randomBytes(16).toString('base64url'), p256dh: generateVAPIDKeys().publicKey },
})
const a = user(),
  b = user()
async function post(who, path, body, status = 200) {
  const res = await fetch(origin + '/api/' + path, {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json', cookie: who.cookie },
    body: JSON.stringify(body),
  })
  const data = await res.json()
  assert.equal(res.status, status, body.action + ' ' + (data.error || ''))
  if (body.action === 'register' || body.action === 'login') {
    who.cookie = res.headers
      .getSetCookie()
      .find((s) => s.startsWith('nemt='))
      .split(';')[0]
    who.session = hash(who.cookie.slice(5))
    who.id = data.id
    who.actor = { membershipId: data.membershipId, personId: data.personId }
  }
  return data
}
const family = (who, body) => post(who, 'family', { handle: who.handle, ...body })
const push = (who, body, status = 200) => post(who, 'push', { ...who.actor, ...body }, status)
const read = (who, job) => fetch(origin + '/api/push?job=' + job, { headers: { cookie: who.cookie } })
const rows = async (who) =>
  (
    await db.query(
      'select j.* from push_jobs j join push_devices d on d.id=j.device where d.session_digest=$1 order by due',
      [who.session],
    )
  ).rows
async function jobs(who, count) {
  for (let i = 0; i < 60; i++) {
    const list = await rows(who)
    if (list.length === count && list.every((r) => r.queued_at)) return list
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw Error('Expected ' + count + ' queued jobs. Found ' + (await rows(who)).length)
}
const realNow = Date.now
try {
  const day = plus(today(), 1)
  const data = seed(today())
  data.meals = { [day]: dinner(data, 0) }
  data.settings.dinnerTime = '18:00'
  await post(a, 'push', { action: 'status' }, 401)
  const original = await family(a, { action: 'register', password: a.password, data, personId: 'a' })
  const invite = await family(a, { action: 'invite', personId: 'b' })
  const member = await family(b, { action: 'register', password: b.password, invite: invite.code })
  const device = sub()
  await push(a, { action: 'enable', subscription: { ...device, endpoint: 'https://localhost/a' } }, 400)
  await push(a, { ...b.actor, action: 'enable', subscription: device }, 409)
  const status = await push(a, { action: 'status', endpoint: '' })
  assert.equal(status.enabled, false)
  assert.equal(status.publicKey, (await serverKeys()).publicKey)
  assert(!('privateKey' in status))
  await push(a, { action: 'enable', subscription: device })
  await push(b, { action: 'enable', subscription: device }, 409)
  assert.equal((await push(b, { action: 'status', endpoint: device.endpoint })).enabled, false)
  await push(b, { action: 'test', endpoint: device.endpoint }, 409)
  assert.equal((await rows(a)).length, 0)
  await push(a, { action: 'test', endpoint: device.endpoint })
  const [test] = await jobs(a, 1)
  assert.equal((await read(b, test.id)).status, 404)
  assert.equal((await read(a, test.id)).status, 200)
  const second = { handle: a.handle, password: a.password, cookie: '' }
  await family(second, { action: 'login', password: a.password })
  const otherDevice = sub()
  await push(second, { action: 'enable', subscription: otherDevice })
  assert.equal((await read(second, test.id)).status, 404)
  await push(second, { action: 'disable' })
  assert((await push(a, { action: 'status', endpoint: device.endpoint })).enabled)
  let sends = 0
  const deliver = async (subscription, payload, options) => {
    assert.deepEqual(subscription, device)
    assert.deepEqual(Object.keys(JSON.parse(payload)), ['job'])
    const request = generateRequestDetails(subscription, payload, options)
    assert(request.body.length > 0)
    sends++
  }
  await Promise.all([sendPush(test.id, deliver), sendPush(test.id, deliver)])
  assert.equal(sends, 1)
  console.log(
    'Private test notification, two devices, encrypted Web Push and concurrent deduplication passed',
  )
  const prefs = { ...defaults, cooking: true, shopping: true }
  await family(a, { action: 'preference', patch: { reminders: prefs } })
  const [, shop, cook] = await jobs(a, 3)
  assert.equal((await rows(b)).length, 0)
  let extra = 0
  await reconcileReminders(a.id, async () => extra++)
  assert.equal(extra, 0)
  Date.now = () => shop.due.getTime() + 1000
  const hidden = await notification(shop.id, a.session)
  assert.equal(hidden.title, 'Nemt')
  assert.equal(hidden.shopping, true)
  await family(a, { action: 'preference', patch: { reminders: { ...prefs, discreet: false } } })
  assert.match((await notification(shop.id, a.session)).title, /Indkøb/)
  await assert.rejects(
    sendPush(shop.id, async () => {
      throw { statusCode: 503 }
    }),
  )
  await sendPush(shop.id, deliver)
  assert.equal(sends, 2)
  const edit = { ...data, meals: { [day]: { ...data.meals[day], roles: ['b', 'a', 'c'] } } }
  const saved = await family(a, { action: 'save', id: a.id, version: original.version, data: edit })
  Date.now = () => cook.due.getTime() + 1000
  await sendPush(cook.id, deliver)
  assert.equal(sends, 2)
  Date.now = realNow
  console.log('Daily rescan, discreet text, retries and stale cook cancellation passed')
  // An actual attendance change must produce an immediate job for the
  // opted-in household member on a different device.
  await family(a, {
    action: 'preference',
    patch: { reminders: { ...defaults, changes: true, quietFrom: '00:00', quietUntil: '00:00' } },
  })
  const edited = { ...edit, attendance: { [day]: { b: 'out' } } }
  await family(b, { action: 'save', id: b.id, version: saved.version, data: edited })
  const [, change] = await jobs(a, 3)
  await sendPush(change.id, deliver)
  assert.equal(sends, 3)
  const other = sub()
  await push(b, { action: 'enable', subscription: other })
  await push(b, { action: 'test', endpoint: other.endpoint })
  const [expired] = await jobs(b, 1)
  await sendPush(expired.id, async () => {
    throw { statusCode: 410 }
  })
  assert.equal((await rows(b)).length, 0)
  assert.equal((await push(b, { action: 'status', endpoint: other.endpoint })).enabled, false)
  await push(b, { action: 'enable', subscription: other })
  await family(a, { action: 'remove', account: member.accountId })
  assert.equal(
    (await db.query('select 1 from push_devices where endpoint=$1', [other.endpoint])).rowCount,
    0,
  )
  await family(a, { action: 'logout' })
  assert.equal((await rows(a)).length, 0)
  assert.equal((await read(a, test.id)).status, 401)
  assert.equal(
    (await db.query('select 1 from push_devices where endpoint=$1', [device.endpoint])).rowCount,
    0,
  )
  console.log('Real dinner edits, expired subscriptions, removal and logout passed')
} finally {
  Date.now = realNow
  await db.end()
}
