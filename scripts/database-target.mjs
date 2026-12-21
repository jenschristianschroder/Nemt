const production = 'ep-icy-mode-bgin2ocq.c-9.eu-central-1.aws.neon.tech'

export function connection(value) {
  let url
  try {
    url = new URL(value)
  } catch {
    throw Error('Missing or invalid database URL')
  }
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !url.hostname.endsWith('.neon.tech') ||
    [...url.searchParams.keys()].some(
      (key) => !['sslmode', 'channel_binding', 'connect_timeout', 'application_name'].includes(key),
    )
  )
    throw Error('Unexpected database URL or connection options')
  return url
}

export function checkProduction(value, runtime) {
  const url = connection(value)
  const host = runtime ? production.replace('.', '-pooler.') : production
  if (
    url.hostname !== host ||
    url.pathname !== '/neondb' ||
    !['require', 'verify-full'].includes(url.searchParams.get('sslmode')) ||
    (runtime ? url.username !== 'nemt_app' : !url.username || url.username === 'nemt_app')
  )
    throw Error('Release environment and database targets do not agree')
}

export function checkBuild({ DATABASE_URL, MIGRATION_URL, VERCEL_ENV, NEMT_RELEASE_TARGET }) {
  if (!['production', 'preview'].includes(VERCEL_ENV) || NEMT_RELEASE_TARGET !== VERCEL_ENV)
    throw Error('Vercel environment differs from the requested release target')
  if (VERCEL_ENV === 'production') {
    checkProduction(DATABASE_URL, true)
    if (MIGRATION_URL !== undefined) throw Error('Remove MIGRATION_URL from Vercel production')
    return
  }
  const runtime = connection(DATABASE_URL)
  const migration = connection(MIGRATION_URL)
  if (
    runtime.hostname.replace('-pooler.', '.') !== migration.hostname ||
    migration.pathname !== runtime.pathname ||
    migration.hostname.replace('-pooler.', '.') === production
  )
    throw Error('Release environment and database targets do not agree')
}
