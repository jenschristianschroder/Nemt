import { checkProduction } from '../scripts/database-target.mjs'
import pg from 'pg'
import { files, migrate } from './runner.mjs'
if (process.env.NEMT_RELEASE_TARGET === 'production') checkProduction(process.env.MIGRATION_URL, false)
const connectionString = process.env.MIGRATION_URL || (!process.env.VERCEL && process.env.DATABASE_URL)
if (!connectionString) throw Error('Missing direct MIGRATION_URL')
const c = new pg.Client({ connectionString, connectionTimeoutMillis: 15000 })
try {
  const migrations = await files()
  await c.connect()
  const changed = await migrate(c, migrations)
  console.log('Nemt schema verified. Applied:', changed.join(', ') || 'none')
} catch (err) {
  // Driver errors may contain sensitive connection details. Never echo connection strings.
  console.error('Migration failed.', err.code || err.name)
  process.exitCode = 1
} finally {
  await c.end()
}
