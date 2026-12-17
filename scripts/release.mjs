import { execFileSync } from 'node:child_process'
const { DATABASE_URL, MIGRATION_URL, VERCEL_ENV } = process.env
if (!['production', 'preview'].includes(VERCEL_ENV) || !DATABASE_URL || !MIGRATION_URL)
  throw Error('A release requires VERCEL_ENV and both database connections')
if (process.env.NEMT_RELEASE_TARGET !== VERCEL_ENV)
  throw Error('Vercel environment differs from the requested release target')
const runtime = new URL(DATABASE_URL),
  migration = new URL(MIGRATION_URL)
const productionHost = 'ep-icy-mode-bgin2ocq.c-9.eu-central-1.aws.neon.tech'
if (
  runtime.hostname.replace('-pooler.', '.') !== migration.hostname ||
  !migration.hostname.endsWith('.neon.tech') ||
  migration.pathname !== runtime.pathname ||
  (VERCEL_ENV === 'production') !== (migration.hostname === productionHost)
)
  throw Error('Release environment and database targets do not agree')
execFileSync('npm', ['run', 'build'], { stdio: 'inherit' })
execFileSync('npm', ['run', 'migrate'], { stdio: 'inherit' })
