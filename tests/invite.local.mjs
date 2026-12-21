// Run the built HTTP handler with production registration policy on loopback only.
import { checkSecurityHeaders } from './security-headers.mjs'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { seed, today } from '../lib/model.ts'
import { db, hash } from '../lib/server.ts'

assert(['127.0.0.1', 'localhost'].includes(new URL(process.env.DATABASE_URL).hostname))
const origin = 'http://127.0.0.1:3329'
const endpoint = origin + '/api/family'
const server = spawn(
  process.execPath,
  ['node_modules/.bin/next', 'start', '-H', '127.0.0.1', '-p', '3329'],
  {
    env: { ...process.env, VERCEL_ENV: 'production', OPENAI_DISABLED: '1' },
    stdio: 'inherit',
  },
)
const register = async (fields) =>
  (
    await fetch(endpoint, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'register',
        handle: randomUUID(),
        password: randomUUID(),
        ...fields,
      }),
    })
  ).status
try {
  for (let i = 0; i < 80; i++) {
    if (
      await fetch(endpoint)
        .then((r) => r.status === 401)
        .catch(() => false)
    )
      break
    await delay(250)
  }
  assert.equal(server.exitCode, null)
  await checkSecurityHeaders(origin)
  assert.equal(await register({ registration: 'sample', personId: 'a' }), 403)
  assert.equal(await register({ personId: 'a' }), 403)
  assert.equal(
    await register({
      registration: 'new',
      setup: { name: 'Test', owner: { name: 'A', diet: 'Vegetar', allergy: '' }, people: [] },
    }),
    403,
  )
  const house = (
    await db.query('insert into households(data) values($1) returning id', [seed(today())])
  ).rows[0].id
  const owner = (
    await db.query(
      "insert into accounts(handle,hash,household,person_id,is_owner) values($1,'test',$2,'a',true) returning id",
      [randomUUID(), house],
    )
  ).rows[0].id
  const invite = randomUUID()
  await db.query(
    "insert into invitations(digest,household,expires,issuer,person_id,is_owner) values($1,$2,now()+interval '1 hour',$3,'b',false)",
    [hash(invite), house, owner],
  )
  assert.equal(await register({ registration: 'join', invite }), 200)
  assert.equal(await register({ registration: 'join', invite }), 400)
  console.log('Production signup requires a valid single-use invitation')
} finally {
  if (server.exitCode === null && server.kill()) await once(server, 'exit')
  await db.end()
}
