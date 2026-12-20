import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dinner, elapsed, seed, plus } from '../lib/model.ts'
import { defaults, instant, localMinute, quiet, reminders } from '../lib/reminders.ts'
import { subscription } from '../lib/push-server.ts'
import { generateVAPIDKeys } from 'web-push'
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'

const day = '2026-03-29'
const now = instant(day, '12:00')
const data = () => {
  const s = seed(day)
  s.meals = { [day]: dinner(s, 0), [plus(day, 1)]: dinner(s, 1) }
  s.settings.dinnerTime = '18:00'
  return s
}
const all = { ...defaults, cooking: true, tasks: true, reply: true, changes: true, shopping: true }
const find = (s, me, kind, config = all) => reminders(s, me, config, now).find((r) => r.kind === kind)

test('Danish wall-clock times respect both DST transitions and overnight pauses', () => {
  assert.equal(instant(day, '18:00'), Date.parse('2026-03-29T16:00:00Z'))
  assert(Number.isNaN(instant(day, '02:15')))
  assert.equal(instant('2026-10-25', '02:15'), Date.parse('2026-10-25T01:15Z'))
  assert.equal(localMinute(instant(day, '18:00')), day + 'T18:00')
  for (const time of ['21:00', '23:45', '00:00', '07:59']) assert(quiet(all, instant(day, time)))
  for (const time of ['08:00', '20:59']) assert(!quiet(all, instant(day, time)))
  assert(!quiet({ ...all, quietUntil: '21:00' }, instant(day, '22:00')))
})

test('personal options, real roles, actual cooking duration and attendance decide what is due', () => {
  const s = data()
  assert.deepEqual(reminders(s, 'a', defaults, now), [])
  assert.deepEqual(reminders(s, null, all, now), [])
  assert.deepEqual(reminders(s, 'f', all, now), [])
  assert.equal(
    find(s, 'a', 'cooking').due,
    instant(day, '18:00') - (elapsed(s, s.meals[day]) + 15) * 60000,
  )
  assert.equal(find(s, 'b', 'cooking'), undefined)
  assert.match(find(s, 'b', 'tasks').body, /Hjælp/)
  assert.match(find(s, 'c', 'tasks').body, /Opvask/)
  assert.equal(find(s, 'a', 'reply').due, instant(day, '19:00'))
  assert.equal(find(s, 'a', 'shopping').due, instant(day, '15:00'))
  s.meals[day].serveAt = '19:30'
  assert.equal(
    find(s, 'a', 'cooking').due,
    instant(day, '19:30') - (elapsed(s, s.meals[day]) + 15) * 60000,
  )
  s.attendance = { [plus(day, 1)]: { a: 'home' }, [day]: { a: 'out' } }
  assert.equal(find(s, 'a', 'reply'), undefined)
  assert(!reminders(s, 'a', all, now).some((r) => r.day === day))
  assert(
    reminders(s, 'b', all, now, { [day]: new Date(now).toISOString() }).some(
      (r) => r.kind === 'changes',
    ),
  )
  delete s.attendance
  assert(
    !reminders(s, 'b', all, now, { [day]: new Date(now).toISOString() }).some(
      (r) => r.kind === 'changes',
    ),
  )
  delete s.settings.dinnerTime
  delete s.meals[day].serveAt
  assert.equal(find(s, 'a', 'cooking'), undefined)
  s.meals = {}
  assert.deepEqual(reminders(s, 'a', all, now), [])
})

test('only supported HTTPS Web Push services are eligible', () => {
  const keys = { auth: randomBytes(16).toString('base64url'), p256dh: generateVAPIDKeys().publicKey }
  const valid = (endpoint) => subscription.safeParse({ endpoint, keys }).success
  for (const url of [
    'https://web.push.apple.com/abc',
    'https://fcm.googleapis.com/fcm/send/abc:123',
    'https://updates.push.services.mozilla.com/wpush/v2/a',
  ])
    assert(valid(url))
  for (const url of [
    'http://web.push.apple.com/foo',
    'https://web.push.apple.com.example.org/foo',
    'https://example.org',
    'https://127.0.0.1/',
    'https://fcm.googleapis.com@localhost/fcm/send/x',
  ])
    assert(!valid(url))
})

test('the service worker rechecks the signed-in session, ignores arbitrary links and opens dated shopping', async () => {
  const handlers = {}
  let info, shown, opened
  const self = {
    location: new URL('https://nemt.test'),
    addEventListener: (k, fn) => (handlers[k] = fn),
    registration: {
      showNotification: (title, options) => {
        shown = { title, ...options, close() {} }
      },
    },
    clients: {
      matchAll: async () => [],
      openWindow: (url) => {
        opened = url
      },
    },
  }
  runInNewContext(await readFile(new URL('../public/sw.js', import.meta.url), 'utf8'), {
    self,
    URL,
    AbortSignal,
    fetch: async (url, params) => {
      assert.match(url, /^\/api\/push\?job=/)
      assert.equal(params.cache, 'no-store')
      return info ? Response.json(info) : new Response(null, { status: 401 })
    },
  })
  async function push() {
    const job = crypto.randomUUID()
    let task
    const waitUntil = (v) => {
      task = v
    }
    handlers.push({
      data: { json: () => ({ job, title: 'Private', url: 'https://example.org' }) },
      waitUntil,
    })
    await task
    handlers.notificationclick({ notification: shown, waitUntil })
    await task
  }
  await push()
  assert.equal(shown.title, 'Nemt')
  assert.equal(opened, 'https://nemt.test/')
  info = { title: 'Indkøb', body: 'Tjek listen', day, shopping: true }
  await push()
  assert.equal(opened, 'https://nemt.test/?indkoeb=' + day + '&til=' + day)
  info.shopping = false
  await push()
  assert.equal(opened, 'https://nemt.test/?middag=' + day)
})
