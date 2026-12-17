import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PGlite } from '@electric-sql/pglite'
import { files, migrate } from '../db/runner.mjs'
import { recipes } from '../lib/recipes.ts'
test('upgrade, no-op, checksum, rollback, and rerun', async () => {
  const pg = new PGlite()
  const client = {
    query: (sql, params) => (params || !sql.includes(';') ? pg.query(sql, params) : pg.exec(sql)),
  }
  try {
    const m = await files()
    // Pre-pipeline installations already have this table and data, but no ledger.
    await pg.exec(m[0].sql)
    await pg.query('INSERT INTO households (data) VALUES ($1)', [JSON.stringify({ name: 'familie' })])
    assert.deepEqual(
      await migrate(client, m),
      m.map((x) => x.name),
    )
    assert.deepEqual(await migrate(client, m), [])
    const rows = async (table) => (await pg.query('select * from ' + table)).rows
    assert.equal((await rows('recipe_catalog')).length, recipes.length)
    assert.equal((await rows('households'))[0].data.name, 'familie')
    await assert.rejects(migrate(client, [{ ...m[0], checksum: 'changed' }]), /edited/)
    await assert.rejects(migrate(client, []), /missing/)
    const add = { name: 'next', checksum: '1', sql: 'CREATE TABLE example (n int)' }
    await assert.rejects(
      migrate(client, [...m, add, { name: 'fail', checksum: '2', sql: 'SELECT 1/0' }]),
      /division by zero/,
    )
    assert.equal((await rows('nemt_migrations')).length, m.length)
    assert.deepEqual(await migrate(client, [...m, add]), ['next'])
    assert.deepEqual(await rows('example'), [])
  } finally {
    await pg.close()
  }
})
