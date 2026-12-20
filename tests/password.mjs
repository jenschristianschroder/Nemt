import { createHash, randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { Client } from 'pg'

const origin = process.env.URL
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin) || !/^\d+$/.test(process.env.TEST_PG_PORT || ''))
  throw Error('Use an isolated local database')
const db = new Client({
  host: '127.0.0.1',
  port: Number(process.env.TEST_PG_PORT),
  user: 'postgres',
  database: 'postgres',
})
const credentials = () => ({ handle: 'test-' + randomUUID(), password: randomUUID() })
const post = (user, fields, path = 'password') =>
  fetch(origin + '/api/' + path, {
    method: 'POST',
    headers: { origin, 'Content-Type': 'application/json', cookie: user.cookie || '' },
    body: JSON.stringify({ handle: user.handle, ...fields }),
  })
async function check(user, fields, status = 200, path) {
  const response = await post(user, fields, path)
  assert.equal(response.status, status, fields.action)
  assert.match(response.headers.get('cache-control'), /no-store/)
  if (response.ok && ['login', 'register'].includes(fields.action))
    user.cookie = response.headers
      .getSetCookie()
      .find((s) => s.startsWith('nemt='))
      .split(';')[0]
  return response.json()
}
const family = (user, fields, status) => check(user, fields, status, 'family')
const login = (user, action = 'login', status, invite) =>
  family(
    user,
    {
      action,
      password: user.password,
      invite,
      ...(action === 'register' && !invite && { registration: 'sample', personId: 'a' }),
    },
    status,
  )
async function read(user, status = 200) {
  const response = await fetch(origin + '/api/family', { headers: { cookie: user.cookie } })
  assert.equal(response.status, status)
  return response.json()
}
const reset = (code, password = randomUUID()) => ({ action: 'reset', code, password })

await db.connect()
try {
  const a = credentials(),
    b = credentials()
  const original = await login(a, 'register')
  const invite = await family(a, { action: 'invite', personId: 'b' })
  const member = await login(b, 'register', 200, invite.code)
  const second = { ...a }
  await login(second)
  const issue = { action: 'issue', current: a.password }
  await check({ handle: a.handle }, issue, 401)
  await check(a, { ...issue, handle: b.handle }, 403)
  await check(a, { ...issue, current: randomUUID() }, 403)
  const old = await check(a, issue)
  assert(old.code && old.recoveryEnabled)
  await check(a, issue, 409)
  const replacement = await check(a, { ...issue, action: 'replace' })
  assert.notEqual(old.code, replacement.code)
  const signedOut = { handle: a.handle.toUpperCase() }
  const denied = await check(signedOut, reset(old.code), 400)
  assert.deepEqual(await check(credentials(), reset(replacement.code), 400), denied)
  assert.deepEqual(await check(b, reset(replacement.code), 400), denied)
  await check(a, { ...issue, action: 'revoke' })
  await check(signedOut, reset(replacement.code), 400)
  const { code } = await check(a, issue)
  const account = (
    await db.query('select recovery_digest from accounts where id=$1', [original.accountId])
  ).rows[0]
  assert.match(account.recovery_digest, /^[0-9a-f]{64}$/)
  assert.notEqual(account.recovery_digest, code.replaceAll('-', '').toLowerCase())
  const visible = await read(a)
  assert.equal(visible.recoveryEnabled, true)
  for (const data of [visible, await read(b)]) {
    assert(!('sessionDigest' in data))
    assert(!JSON.stringify(data).includes(code))
    assert(!JSON.stringify(data).includes(account.recovery_digest))
    assert(data.members.every((m) => !('recoveryEnabled' in m)))
  }
  await check(signedOut, reset(code, 'short'), 400)
  await family(a, { action: 'preference', patch: { store: 'Lidl' } })
  await family(a, { action: 'favourite', recipe: 2, enabled: true })
  await family(a, { action: 'invite', personId: 'c' })
  const before = await read(a)
  for (const user of [original, member]) {
    await db.query(
      "insert into dinner_access(account,household,digest,expires) values ($1,$2,$3,now()+interval '1 day')",
      [user.accountId, user.id, randomUUID()],
    )
    await db.query("insert into connections(account,expires) values ($1,now()+interval '1 day')", [
      user.accountId,
    ])
  }
  // A forgotten password may have exhausted the sign-in limit already.
  await db.query('update limits set count=12 where bucket=$1', [
    createHash('sha256')
      .update('login' + a.handle)
      .digest('hex'),
  ])
  await login(a, 'login', 429)
  const attempts = [reset(code), reset(code.toLowerCase().replaceAll('-', ' '))]
  const results = await Promise.all(attempts.map((fields) => post(signedOut, fields)))
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 400])
  assert(results.every((r) => !r.headers.has('set-cookie')))
  await check(signedOut, reset(code), 400)
  await read(a, 401)
  await read(second, 401)
  assert.equal((await read(b)).personId, 'b')
  for (const table of ['dinner_access', 'connections']) {
    const count = async (id) =>
      (await db.query('select 1 from ' + table + ' where account=$1', [id])).rowCount
    assert.equal(await count(original.accountId), 0)
    assert.equal(await count(member.accountId), 1)
  }
  await login(a, 'login', 401)
  a.password = attempts[results.findIndex((r) => r.ok)].password
  const after = await login(a)
  for (const key of [
    'accountId',
    'membershipId',
    'personId',
    'owner',
    'data',
    'preferences',
    'version',
  ])
    assert.deepEqual(after[key], before[key])
  assert.deepEqual(after.invitations, [])
  assert.equal(after.recoveryEnabled, false)
  console.log(
    'Private codes, replacement, revocation, simultaneous reset, all sessions and account isolation passed',
  )

  const bCode = await check(b, { action: 'issue', current: b.password })
  const change = { action: 'change', current: b.password, password: randomUUID() }
  await check(b, { ...change, current: randomUUID() }, 403)
  await check(b, change)
  await read(b, 401)
  await check(b, reset(bCode.code), 400)
  await login(b, 'login', 401)
  b.password = change.password
  assert.equal((await login(b)).personId, 'b')
  const saved = await check(b, { action: 'issue', current: b.password })
  await family(a, { action: 'remove', account: member.accountId })
  b.password = randomUUID()
  await check(b, reset(saved.code, b.password))
  await login(b, 'login', 403)
  assert.equal((await read(a)).members.length, 1)
  const back = await family(a, { action: 'invite', personId: 'b' })
  const again = await login(b, 'login', 200, back.code)
  assert(!again.owner)
  assert.notEqual(again.membershipId, member.membershipId)
  console.log(
    'Password change invalidates backup codes and recovery cannot restore removed household access',
  )
} finally {
  await db.end()
}
