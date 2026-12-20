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
    await pg.exec(
      "insert into accounts(handle,hash,household) select 'existing','hash',id from households",
    )
    assert.deepEqual(
      await migrate(client, m),
      m.map((x) => x.name),
    )
    assert.deepEqual(await migrate(client, m), [])
    const rows = async (table) => (await pg.query('select * from ' + table)).rows
    assert.equal((await rows('recipe_catalog')).length, recipes.length)
    assert.equal((await rows('households'))[0].data.name, 'familie')
    assert.deepEqual((await rows('households'))[0].dinner_changes, {})
    assert.equal((await rows('accounts'))[0].person_id, null)
    assert.equal((await rows('accounts'))[0].carryover, false)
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

test('existing dinner access survives upgrades without shopping or reply permissions', async () => {
  const pg = new PGlite()
  const client = {
    query: (sql, params) => (params || !sql.includes(';') ? pg.query(sql, params) : pg.exec(sql)),
  }
  try {
    const m = await files()
    await migrate(client, m.slice(0, 4), [])
    await pg.exec(`
      insert into households(data) values ('{}');
      insert into accounts(handle,hash,household) select 'existing','hash',id from households;
      insert into dinner_access(account,household,digest,expires,access_expires,resource,offline,refresh_digest)
      select id,household,'previous',now()+interval '1 day',now()+interval '1 hour','https://nemt.example/api/mcp',true,'previous-refresh' from accounts;
    `)
    assert.deepEqual(await migrate(client, m.slice(0, 5), []), ['005_shopping_read.sql'])
    assert.deepEqual(await migrate(client, m.slice(0, 6), []), ['006_dinner_changes.sql'])
    assert.deepEqual(await migrate(client, m.slice(0, 7), []), ['007_dinner_replies.sql'])
    assert.deepEqual(await migrate(client, m.slice(0, 8), []), ['008_shopping_add.sql'])
    assert.deepEqual(
      (await pg.query('select shopping_write, shopping_digest from dinner_access')).rows,
      [{ shopping_write: false, shopping_digest: null }],
    )
    assert.deepEqual((await pg.query('select reorders from accounts')).rows, [{ reorders: false }])
    await pg.exec('update accounts set reorders=true')
    assert.deepEqual(await migrate(client, m.slice(0, 9), []), ['009_pantry_carryover.sql'])
    assert.deepEqual((await pg.query('select reorders,carryover from accounts')).rows, [
      { reorders: true, carryover: false },
    ])
    const { rows } = await pg.query(
      'select digest,refresh_digest,offline,shopping,last_change_check,reply_person,reply_digest,last_reply from dinner_access',
    )
    assert.deepEqual(rows, [
      {
        digest: 'previous',
        refresh_digest: 'previous-refresh',
        offline: true,
        shopping: false,
        last_change_check: null,
        reply_person: null,
        reply_digest: null,
        last_reply: null,
      },
    ])
  } finally {
    await pg.close()
  }
})
