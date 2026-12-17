import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PGlite } from '@electric-sql/pglite'
import { files } from '../db/runner.mjs'
import { aiLimit, db, reserveAiAttempt } from '../lib/server.ts'

test('30 attempts shared across households per day, with lower limits and opt-out', async (t) => {
  const previous = process.env.OPENAI_DAILY_LIMIT
  t.after(() => {
    if (previous === undefined) delete process.env.OPENAI_DAILY_LIMIT
    else process.env.OPENAI_DAILY_LIMIT = previous
  })
  delete process.env.OPENAI_DAILY_LIMIT
  assert.equal(aiLimit(), 30)
  const pg = new PGlite()
  t.after(() => pg.close())
  await pg.exec((await files())[0].sql)
  t.mock.method(db, 'query', pg.query.bind(pg))
  const day = '2026-03-29'
  for (let i = 0; i < 30; i++) {
    assert.equal(await reserveAiAttempt(i % 2 ? 'a' : 'b', day), true)
  }
  assert.equal(await reserveAiAttempt('c', day), false)
  assert.equal(await reserveAiAttempt('a', '2026-03-30'), true)
  process.env.OPENAI_DAILY_LIMIT = '100'
  assert.equal(aiLimit(), 30)
  process.env.OPENAI_DAILY_LIMIT = '1'
  assert.equal(await reserveAiAttempt('a', '2026-03-30'), false)
  process.env.OPENAI_DAILY_LIMIT = '0'
  assert.equal(await reserveAiAttempt('a', '2026-03-31'), false)
})
