// Only run against the freshly migrated, disposable CI database.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { db } from '../lib/server.ts'
import { reserveAI } from '../lib/ai-budget.ts'

assert(['127.0.0.1', 'localhost'].includes(new URL(process.env.DATABASE_URL).hostname))
process.env.AI_ACCOUNT_DAILY_LIMIT = '2'
process.env.AI_HOUSEHOLD_DAILY_LIMIT = '3'
process.env.AI_GLOBAL_DAILY_LIMIT = '4'
try {
  const home = async () =>
    (await db.query("insert into households(data) values('{}') returning id")).rows[0].id
  const a = { id: randomUUID(), household: await home() }
  const b = { id: randomUUID(), household: a.household }
  const c = { id: randomUUID(), household: await home() }
  const use = (user) => reserveAI(user, 'recipe', 'test')
  await assert.rejects(use({ ...a, household: randomUUID() }))
  const results = await Promise.all(Array.from({ length: 8 }, () => use(a)))
  assert.equal(results.filter(Boolean).length, 2)
  assert.ok(await use(b))
  assert.equal(await use(b), undefined)
  assert.ok(await use(c))
  assert.equal(await use(c), undefined)
  assert.equal((await db.query('select count(*)::int as n from ai_usage')).rows[0].n, 4)
  await db.query("update limits set expires=now()-interval '1 second'")
  assert.ok(await use(a))
  process.env.AI_GLOBAL_DAILY_LIMIT = 'invalid'
  assert.equal(await use(c), undefined)
  console.log('AI concurrent reservations, rollback, all scopes, expiry and invalid config passed')
} finally {
  await db.end()
}
