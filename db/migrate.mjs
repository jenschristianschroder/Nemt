import pg from 'pg'
import { readFile } from 'node:fs/promises'
import { recipes, foods } from '../lib/recipes.ts'
const connectionString = process.env.MIGRATION_URL || process.env.DATABASE_URL
if (!connectionString) throw Error('DATABASE_URL missing')
const c = new pg.Client({ connectionString })
await c.connect()
try {
  await c.query(await readFile(new URL('001.sql', import.meta.url), 'utf8'))
  for (let [i, r] of recipes.entries())
    await c.query(
      'insert into recipe_catalog values ($1,$2) on conflict(id) do update set recipe=excluded.recipe',
      [i, { ...r, foods: Object.fromEntries(Object.keys(r.ingredients).map((k) => [k, foods[k]])) }],
    )
} finally {
  await c.end()
}
