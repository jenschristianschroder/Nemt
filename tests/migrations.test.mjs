import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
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

async function householdAudit(pg) {
  const sql = await readFile(new URL('../db/household-audit.sql', import.meta.url), 'utf8')
  await pg.exec('begin read only')
  try {
    return (await pg.query(sql)).rows
  } finally {
    await pg.exec('rollback')
  }
}

test('household audit counts available residents without assuming a profile ID or double-counting conflicts', async () => {
  const pg = new PGlite()
  const client = {
    query: (sql, params) => (params || !sql.includes(';') ? pg.query(sql, params) : pg.exec(sql)),
  }
  try {
    await migrate(client, (await files()).slice(0, 9), [])
    const add = async (people, links) => {
      const { rows } = await pg.query('insert into households(data) values ($1) returning id', [
        { people },
      ])
      const id = rows[0].id
      for (const [index, person] of links.entries())
        await pg.query('insert into accounts(handle,hash,household,person_id) values ($1,$2,$3,$4)', [
          id + '-' + index,
          'hash',
          id,
          person,
        ])
      return id
    }
    const home = { type: 'home' },
      guest = { type: 'guest' }
    const noResident = await add({ g: guest }, ['g'])
    const ready = await add({ b: home, g: guest }, ['b', 'g'])
    const shared = await add({ b: home, g: guest, t: { type: 'once' } }, ['g', 'g', 't', 't'])
    const rows = await householdAudit(pg)
    assert.equal(rows.length, 3)
    const byId = new Map(rows.map((row) => [row.household, row]))
    assert.deepEqual(byId.get(noResident), {
      household: noResident,
      logins: 1,
      unassigned: 0,
      conflicting: 0,
      invalid: 0,
      residents: 0,
      residents_needed: 1,
    })
    assert.equal(byId.get(ready).residents_needed, 0)
    assert.deepEqual(byId.get(shared), {
      household: shared,
      logins: 4,
      unassigned: 0,
      conflicting: 4,
      invalid: 2,
      residents: 1,
      residents_needed: 3,
    })
  } finally {
    await pg.close()
  }
})

test('role preparation preserves legacy links and still accepts old registration and invite SQL', async () => {
  const pg = new PGlite()
  const client = {
    query: (sql, params) => (params || !sql.includes(';') ? pg.query(sql, params) : pg.exec(sql)),
  }
  try {
    const m = (await files()).slice(0, 10)
    await migrate(client, m.slice(0, 9), [])
    const data = {
      people: { b: { type: 'home' } },
      meals: { day: 1 },
      calendar: { event: 2 },
      attendance: { day: { b: 'yes' } },
      ratings: { 1: { b: 4 } },
    }
    const household = async () =>
      (await pg.query('insert into households(data) values ($1) returning id', [data])).rows[0].id
    const single = await household(),
      multi = await household()
    await pg.query(
      `insert into accounts(handle,hash,household,person_id,reorders,carryover) values
      ('solo','hash',$1,'b',true,true), ('first','hash',$2,'b',false,false), ('second','hash',$2,'b',false,false),
      ('third','hash',$2,'gone',false,false),('fourth','hash',$2,null,false,false)`,
      [single, multi],
    )
    const expected = [
      {
        household: multi,
        logins: 4,
        unassigned: 1,
        conflicting: 2,
        invalid: 1,
        residents: 1,
        residents_needed: 3,
      },
    ]
    assert.deepEqual(await householdAudit(pg), expected)
    assert.deepEqual(await migrate(client, m, []), ['010_households.sql'])
    assert.deepEqual(await migrate(client, m, []), [])
    assert.deepEqual(await householdAudit(pg), expected)
    assert.deepEqual(
      (await pg.query('select handle,person_id,reorders,carryover from accounts where is_owner')).rows,
      [{ handle: 'solo', person_id: 'b', reorders: true, carryover: true }],
    )
    await pg.query("insert into invitations values($1,$2,now()+interval '48 hours')", [
      'legacy',
      single,
    ])
    const redeemed = await pg.query(
      'delete from invitations where digest=$1 and expires>now() returning household as id',
      ['legacy'],
    )
    await pg.query(
      'insert into accounts(handle,hash,household) values($1,$2,$3) returning id,household',
      ['later', 'hash', redeemed.rows[0].id],
    )
    await pg.query("update accounts set person_id='b' where handle='later'")
    // Recheck at cutover. A previously healthy household can now need a second profile.
    const late = (await householdAudit(pg)).find((row) => row.household === single)
    assert.equal(late.conflicting, 2)
    assert.equal(late.residents_needed, 1)
    assert.deepEqual((await pg.query('select data from households')).rows, [{ data }, { data }])
  } finally {
    await pg.close()
  }
})

test('legacy households retain unambiguous links without guessing which login owns a shared household', async () => {
  const pg = new PGlite()
  const client = {
    query: (sql, params) => (params || !sql.includes(';') ? pg.query(sql, params) : pg.exec(sql)),
  }
  try {
    const m = await files()
    await migrate(client, m.slice(0, 9), [])
    await pg.exec(`
      insert into households(data) values ('{"people":{"a":{"type":"home"},"b":{"type":"home"}}}');
      insert into accounts(handle,hash,household,person_id) select x.handle,'hash',h.id,x.p from households h,
        (values('one','a'),('two','a'),('three','b')) x(handle,p);
      insert into invitations select 'old',id,now()+interval '1 day' from households;
      insert into dinner_access(account,household,digest,expires,reply_person) select id,household,handle,now()+interval '1 day',person_id from accounts;
      with single as (insert into households(data) values('{}') returning id)
        insert into accounts(handle,hash,household) select 'only','hash',id from single;
    `)
    assert.deepEqual(await migrate(client, m.slice(0, 10), []), ['010_households.sql'])
    // The old application can add a second login between releases.
    await pg.exec(`
      with h as (insert into households(data) values ('{}') returning id)
        insert into accounts(handle,hash,household) select 'newsolo','hash',id from h;
      insert into accounts(handle,hash,household) select 'later','hash',household from accounts where handle='only';
    `)
    assert.deepEqual(await migrate(client, m.slice(0, 11), []), ['011_activate_households.sql'])
    assert.deepEqual(await migrate(client, m, []), ['012_password_recovery.sql', '013_reminders.sql'])
    assert.equal(
      (await pg.query('select * from accounts where recovery_digest is not null')).rows.length,
      0,
    )
    assert.deepEqual(await migrate(client, m, []), [])
    assert.deepEqual(
      (await pg.query('select handle,is_owner,person_id from accounts order by handle')).rows,
      [
        { handle: 'later', is_owner: false, person_id: null },
        { handle: 'newsolo', is_owner: true, person_id: null },
        { handle: 'one', is_owner: false, person_id: null },
        { handle: 'only', is_owner: false, person_id: null },
        { handle: 'three', is_owner: false, person_id: 'b' },
        { handle: 'two', is_owner: false, person_id: null },
      ],
    )
    assert.deepEqual(
      (await pg.query('select digest,reply_person from dinner_access order by digest')).rows,
      [
        { digest: 'one', reply_person: null },
        { digest: 'three', reply_person: 'b' },
        { digest: 'two', reply_person: null },
      ],
    )
    assert.equal((await pg.query('select * from invitations')).rows.length, 0)
    await assert.rejects(pg.query("update accounts set person_id='b' where handle='one'"), /unique/)
  } finally {
    await pg.close()
  }
})
