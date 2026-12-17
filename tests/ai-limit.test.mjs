import { test } from 'node:test'
import assert from 'node:assert/strict'
import { aiReady } from '../lib/server.ts'

test('AI requires a server key and can be disabled explicitly', (t) => {
  const old = process.env
  t.after(() => {
    process.env = old
  })
  process.env = { ...old, OPENAI_API_KEY: '', OPENAI_DISABLED: '0' }
  assert.equal(aiReady(), false)
  process.env.OPENAI_API_KEY = 'dummy'
  assert.equal(aiReady(), true)
  process.env.OPENAI_DISABLED = '1'
  assert.equal(aiReady(), false)
})
