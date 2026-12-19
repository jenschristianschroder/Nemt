import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { recipes, foods } from '../lib/recipes.ts'
import { checkPhotos } from '../scripts/recipe-photos.mjs'

export async function files(directory = new URL('./migrations/', import.meta.url)) {
  const names = (await readdir(directory)).filter((x) => x.endsWith('.sql')).sort()
  if (!names.length) throw Error('Missing migration files')
  return Promise.all(
    names.map(async (name, i) => {
      const sql = await readFile(new URL(name, directory), 'utf8')
      if (!/^\d{3}_[a-z0-9_]+\.sql$/.test(name) || Number(name.slice(0, 3)) !== i + 1)
        throw Error('Expected consecutive migration number for ' + name)
      if (!sql.trim() || /^\s*(begin|commit|rollback)\s*;/im.test(sql))
        throw Error('Empty migration or transaction control in ' + name)
      return { name, sql, checksum: createHash('sha256').update(sql).digest('hex') }
    }),
  )
}

// One physical connection for the entire transaction. Released on commit or disconnect.
export async function migrate(client, migrations, catalogue = recipes) {
  if (catalogue.length) checkPhotos(catalogue)
  const applied = []
  await client.query('BEGIN')
  try {
    await client.query("SET LOCAL lock_timeout='20s'")
    await client.query("SET LOCAL statement_timeout='60s'")
    await client.query('SELECT pg_advisory_xact_lock(174637831)')
    await client.query(`CREATE TABLE IF NOT EXISTS nemt_migrations (
      name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now()
    )`)
    const { rows } = await client.query('SELECT name,checksum FROM nemt_migrations ORDER BY name')
    for (const [index, row] of rows.entries()) {
      const file = migrations[index]
      if (file?.name !== row.name || file.checksum !== row.checksum)
        throw Error('Migration missing, reordered or edited: ' + row.name)
    }
    for (const { name, sql, checksum } of migrations.slice(rows.length)) {
      await client.query(sql)
      await client.query('INSERT INTO nemt_migrations (name,checksum) VALUES ($1,$2)', [name, checksum])
      applied.push(name)
    }
    for (const [i, r] of catalogue.entries()) {
      const entry = {
        ...r,
        foods: Object.fromEntries(Object.keys(r.ingredients).map((k) => [k, foods[k]])),
      }
      await client.query(
        `INSERT INTO recipe_catalog (id,recipe) VALUES ($1,$2)
         ON CONFLICT(id) DO UPDATE SET recipe=excluded.recipe
         WHERE recipe_catalog.recipe IS DISTINCT FROM excluded.recipe`,
        [i, JSON.stringify(entry)],
      )
    }
    await client.query('COMMIT')
    return applied
  } catch (e) {
    await client.query('ROLLBACK')
    throw e
  }
}
