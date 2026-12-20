import { randomUUID } from 'node:crypto'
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
const user = () => ({ handle: 'test-' + randomUUID(), password: randomUUID() })
const post = (u, body, path = 'family') =>
  fetch(origin + '/api/' + path, {
    method: 'POST',
    headers: { origin, 'Content-Type': 'application/json', cookie: u.cookie || '' },
    body: JSON.stringify({ handle: u.handle, ...body }),
  })
const read = async (u) =>
  (await fetch(origin + '/api/family', { headers: { cookie: u.cookie } })).json()
async function expect(u, body, status = 200, path) {
  const res = await post(u, body, path)
  const data = await res.json()
  assert.equal(res.status, status, body.action + ' ' + (data.error || ''))
  if (['login', 'register'].includes(body.action) && res.ok) {
    u.cookie = res.headers
      .getSetCookie()
      .find((s) => s.startsWith('nemt='))
      .split(';')[0]
    u.id = data.accountId
  }
  return data
}
const join = (u, invite, status) =>
  expect(
    u,
    {
      action: 'register',
      registration: invite ? 'join' : 'sample',
      password: u.password,
      ...(invite ? { invite } : { personId: 'a' }),
    },
    status,
  )
const invite = (u, personId, owner = false, status) =>
  expect(u, { action: 'invite', personId, owner }, status)
const save = async (u, change, status) => {
  const { id, version, data } = await read(u)
  change(data)
  return expect(u, { action: 'save', id, version, data }, status)
}
await db.connect()
try {
  const a = user(),
    b = user(),
    outside = user()
  const original = await join(a)
  assert.equal(original.owner, true)
  await join(outside)
  await expect(a, { action: 'profile', personId: 'a' })
  await invite(a, 'a', false, 409)
  await invite(a, 'd', false, 409)
  await expect(a, { action: 'invite' }, 400)
  const old = await invite(a, 'b')
  await invite(a, 'b', false, 409)
  await expect(a, { action: 'cancelInvite', id: old.invitations[0].id })
  await join(b, old.code, 400)
  const expired = await invite(a, 'b')
  await db.query("update invitations set expires=now()-interval '1 second' where household=$1", [
    original.id,
  ])
  await join(b, expired.code, 400)
  const link = await invite(a, 'b')
  await join(a, link.code, 409) // Duplicate username rolls back redemption.
  const row = await join(b, link.code)
  assert.equal(row.personId, 'b')
  assert.equal(row.owner, false)
  assert(!JSON.stringify(row).includes(a.handle))
  await join(user(), link.code, 400)
  await expect(b, { action: 'profile', personId: 'a' }, 403)
  await invite(b, 'c', false, 403)
  await expect(b, { action: 'role', account: b.id, owner: true }, 403)
  await expect(b, { action: 'nominate', account: b.id }, 409)
  await expect(a, { action: 'role', account: outside.id, owner: true }, 409)
  await expect(a, { action: 'role', account: a.id, owner: false }, 409)
  await save(b, (d) => (d.settings.store = 'Netto'), 403)
  await save(b, (d) => (d.people.a.allergy = 'ingen'), 403)
  await save(a, (d) => (d.people.b.allergy = 'ingen'), 403)
  await save(b, (d) => (d.people.b.type = 'guest'), 403)
  await save(b, (d) => (d.suggest.a = 'Brød'), 403)
  await save(b, (d) => (d.people.x = d.people.a), 403)
  await save(b, (d) => {
    d.people.b.likes = 'Pasta'
    d.suggest.b = 'Risotto'
    d.pantry.test = 1
    d.likes[1] = true
  })
  await expect(b, {
    action: 'preference',
    patch: { store: 'Netto', dismissed: { item: '2026-01-02' } },
  })
  await expect(b, { action: 'favourite', recipe: 2, enabled: true })
  assert.deepEqual((await read(a)).preferences, {})
  assert.equal((await read(b)).preferences.favourites[2], true)
  assert.deepEqual((await read(a)).data.likes, { 1: true })
  await db.query(
    "insert into dinner_access(account,household,digest,expires) values($1,$2,$3,now()+interval '1 day')",
    [b.id, row.id, randomUUID()],
  )
  await db.query("insert into connections(account,expires) values($1,now()+interval '1 day')", [b.id])
  await db.query(
    "update dinner_access set reply_person='b',reply_digest='pending',reply_expires=now()+interval '1 minute',shopping=true where account=$1",
    [b.id],
  )
  const admin = async (input, status, actor = a) => {
    const { version, membershipId } = await read(actor)
    return expect(actor, { version, membershipId, ...input }, status)
  }
  const changeType = (personId, type, linkedAccount = null) => ({
    action: 'profileType',
    personId,
    type,
    linkedAccount,
  })
  const relink = (from, personId, swapWith = null) => ({
    action: 'relink',
    account: b.id,
    from,
    personId,
    swapWith,
  })
  const start = await read(a)
  // Two devices can submit different decisions from the same snapshot.
  const race = await Promise.all(
    ['guest', 'archived'].map((type) =>
      post(a, { ...changeType('c', type), version: start.version, membershipId: start.membershipId }),
    ),
  )
  assert.deepEqual(race.map((response) => response.status).sort(), [200, 409])
  await admin(changeType('c', 'home'))
  await admin(changeType('d', 'home'), 403, b)
  await admin(relink('b', 'c'), 403, b)
  await admin(changeType('b', 'archived', b.id), 409)
  await admin(changeType('b', 'guest'), 409)
  await admin(changeType('b', 'guest', b.id))
  assert.equal((await read(b)).personId, 'b')
  await admin(changeType('b', 'home', b.id))
  await admin(changeType('d', 'home'))
  const reserved = await invite(a, 'd')
  await admin(changeType('d', 'archived'), 409)
  await admin(relink('b', 'd'), 409)
  await expect(a, { action: 'cancelInvite', id: reserved.invitations[0].id })
  await admin(changeType('d', 'archived'))
  await admin(relink('b', 'd'), 409)
  await save(a, (d) => (d.people.d.type = 'guest'), 403)
  await admin(changeType('d', 'guest'))
  await admin({ ...relink('b', 'c'), version: start.version }, 409)
  await admin(relink('b', 'a'), 409)
  await admin(relink('b', 'a', outside.id), 409)
  const swapped = await admin(relink('b', 'a', a.id))
  assert.equal(swapped.personId, 'b')
  assert.equal((await read(b)).personId, 'a')
  assert.equal(swapped.owner, true)
  assert.deepEqual(swapped.data, start.data)
  assert.deepEqual((await read(b)).preferences.favourites, { 2: true })
  assert.deepEqual(
    (
      await db.query(
        'select reply_person,reply_digest,reply_expires,shopping from dinner_access where account=$1',
        [b.id],
      )
    ).rows,
    [{ reply_person: null, reply_digest: null, reply_expires: null, shopping: true }],
  )
  await admin(relink('b', 'c'), 409)
  await admin(relink('a', 'b', a.id))
  await admin(relink('b', 'c'))
  assert.equal((await read(b)).personId, 'c')
  await admin(relink('c', 'b'))
  console.log(
    'Resident and guest changes, reserved profiles, archive, swap and corrected reply consent passed',
  )
  await save(a, (d) => {
    d.settings.allowAI = false
    d.settings.allowConnections = false
  })
  assert.equal((await read(b)).ai, false)
  for (const table of ['dinner_access', 'connections'])
    assert.equal((await db.query('select 1 from ' + table + ' where account=$1', [b.id])).rowCount, 0)
  for (const path of ['chef', 'pantry', 'calendar']) await expect(b, { action: 'check' }, 503, path)
  for (const path of ['dot', 'goma']) await expect(b, { action: 'status' }, 403, path)
  await save(a, (d) => {
    d.settings.allowAI = true
    d.settings.allowConnections = true
  })
  console.log(
    'Profile exclusivity, invitation scope, forged saves, app integrations and personal preferences passed',
  )

  // Simulate a multi-login household without a known creator after upgrade.
  await db.query('update accounts set is_owner=false,person_id=null where household=$1', [row.id])
  await expect(a, { action: 'nominate', account: a.id })
  await expect(b, { action: 'nominate', account: b.id })
  assert(!(await read(a)).owner)
  await invite(a, 'a', false, 403)
  await expect(b, { action: 'nominate', account: a.id })
  assert((await read(a)).owner)
  await expect(a, { action: 'profile', personId: 'a' })
  await expect(a, { action: 'assign', account: b.id, personId: 'a' }, 409)
  await expect(a, { action: 'assign', account: b.id, personId: 'b' })
  assert.equal((await read(b)).personId, 'b')
  await expect(a, { action: 'role', account: b.id, owner: true })
  const demote = (u) => post(u, { action: 'role', account: u.id, owner: false }).then((r) => r.status)
  assert.deepEqual((await Promise.all([demote(a), demote(b)])).sort(), [200, 409])
  const [owner, member] = (await read(a)).owner ? [a, b] : [b, a]
  assert.equal((await read(member)).owner, false)
  await save(member, (d) => (d.settings.name = 'Changed'), 403)
  await invite(owner, 'c', true, 400)
  const code = (await invite(owner, 'c')).code
  const responses = await Promise.all(
    [user(), user()].map(async (u) => [
      u,
      await post(u, { action: 'register', password: u.password, invite: code }),
    ]),
  )
  assert.deepEqual(responses.map(([, r]) => r.status).sort(), [200, 400])
  const invited = await responses.find(([, r]) => r.ok)[1].json()
  assert(!invited.owner && invited.personId === 'c')
  console.log(
    'Unanimous setup, unique assignments, last-owner race and concurrent code redemption passed',
  )

  const extra = { ...member }
  await expect(extra, { action: 'login', password: member.password })
  await db.query(
    "insert into dinner_access(account,household,digest,expires) values($1,$2,$3,now()+interval '1 day')",
    [member.id, row.id, randomUUID()],
  )
  await db.query("insert into connections(account,expires) values($1,now()+interval '1 day')", [
    member.id,
  ])
  const previous = await read(member)
  await expect(owner, { action: 'remove', account: member.id })
  await expect(extra, { action: 'profile', personId: previous.personId }, 401)
  await save(owner, (d) => (d.settings.name = 'Nemt'))
  await expect(member, { action: 'login', password: member.password }, 403)
  for (const table of ['sessions', 'dinner_access', 'connections'])
    assert.equal(
      (await db.query('select 1 from ' + table + ' where account=$1', [member.id])).rowCount,
      0,
    )
  assert.deepEqual((await read(owner)).data.meals, previous.data.meals)
  const back = await invite(owner, previous.personId)
  const rejoined = await expect(member, {
    action: 'login',
    password: member.password,
    invite: back.code,
  })
  assert.equal(rejoined.personId, previous.personId)
  assert.equal(rejoined.owner, false)
  assert.notEqual(rejoined.membershipId, previous.membershipId)
  await expect(
    member,
    {
      action: 'save',
      membershipId: previous.membershipId,
      id: rejoined.id,
      data: rejoined.data,
      version: rejoined.version,
    },
    409,
  )
  await expect(extra, { action: 'profile', personId: previous.personId }, 401)
  console.log('Removal, all-device logout, connector revocation and invited rejoin passed')
  const removeAndArchive = { action: 'remove', account: member.id, archiveId: previous.personId }
  await admin({ ...removeAndArchive, archiveId: 'c' }, 409, owner)
  assert.equal((await read(member)).personId, previous.personId)
  const after = await admin(removeAndArchive, 200, owner)
  assert.equal(after.data.people[previous.personId].type, 'archived')
  assert.deepEqual(after.data.meals, previous.data.meals)
  await expect(member, { action: 'profile', personId: previous.personId }, 401)
  await admin(changeType(previous.personId, 'home'), 200, owner)
  assert.deepEqual((await read(owner)).data.people, previous.data.people)
  console.log('Removing access with an optional archive is atomic and keeps dinner history')
} finally {
  await db.end()
}
