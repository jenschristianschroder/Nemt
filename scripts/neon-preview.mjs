import { appendFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'

// The preview project has no production ancestry. Never make these IDs PR inputs.
export const project = 'purple-breeze-81292544'
export const parent = 'br-cold-hill-bg1h5bte'
const api = 'https://console.neon.tech/api/v2/projects/' + project

async function request(path, method = 'GET', body) {
  const key = process.env.NEON_API_KEY?.trim()
  if (!key) throw Error('Missing NEON_API_KEY for nemt-previews')
  const response = await fetch(api + path, {
    method,
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  })
  // Report only a classification. Provider bodies may include account or connection data.
  if (!response.ok) {
    const reason =
      {
        400: 'request rejected',
        401: 'invalid or expired API key',
        403: 'API key lacks access to nemt-previews',
        404: 'project or branch not found or inaccessible',
        409: 'branch operation in progress',
        429: 'rate limit exceeded',
      }[response.status] || 'provider unavailable'
    throw Error('Neon ' + method + ' ' + path.split('?')[0] + ' failed: ' + reason)
  }
  return method === 'DELETE' ? undefined : response.json()
}

export async function preview(mode, pr, call = request) {
  if (!['create', 'clean'].includes(mode) || !/^[1-9]\d{0,9}$/.test(pr))
    throw Error('Expected mode and numeric PR number')
  const name = 'nemt-pr-' + pr
  const { branches } = await call('/branches?search=' + name)
  let branch = branches.find((b) => b.name === name)
  if (!branch) {
    if (mode === 'clean') return
    const response = await call('/branches', 'POST', {
      branch: { name, parent_id: parent },
      endpoints: [
        { type: 'read_write', autoscaling_limit_min_cu: 0.25, autoscaling_limit_max_cu: 0.25 },
      ],
    })
    branch = response.branch
  }
  if (
    !branch ||
    branch.name !== name ||
    branch.parent_id !== parent ||
    branch.project_id !== project ||
    branch.default ||
    branch.primary ||
    branch.protected ||
    branch.id === parent ||
    !/^br-[a-z0-9-]+$/.test(branch.id)
  )
    throw Error('Refusing to operate on an unexpected Neon branch')
  if (mode === 'clean') {
    await call('/branches/' + branch.id, 'DELETE')
    console.log('Removed preview branch ' + name)
    return
  }
  for (let i = 0; branch.current_state !== 'ready' && i < 30; i++) {
    await delay(2000)
    branch = (await call('/branches/' + branch.id)).branch
  }
  if (branch.current_state !== 'ready') throw Error('Neon branch is not ready')
  const urls = {}
  for (const [key, pooled] of [
    ['DATABASE_URL', true],
    ['MIGRATION_URL', false],
  ]) {
    const qs = new URLSearchParams({
      branch_id: branch.id,
      database_name: 'neondb',
      role_name: 'neondb_owner',
      pooled: String(pooled),
    })
    const { uri } = await call('/connection_uri?' + qs)
    const url = new URL(uri)
    if (
      !['postgresql:', 'postgres:'].includes(url.protocol) ||
      !url.hostname.endsWith('.neon.tech') ||
      !url.password ||
      /[\r\n]/.test(uri)
    )
      throw Error('Invalid Neon connection response')
    urls[key] = uri
  }
  return urls
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const urls = await preview(process.argv[2], process.argv[3])
  for (const [key, url] of Object.entries(urls || {})) {
    console.log('::add-mask::' + url.replaceAll('%', '%25'))
    console.log('::add-mask::' + new URL(url).password.replaceAll('%', '%25'))
    await appendFile(process.env.GITHUB_ENV, key + '=' + url + '\n')
  }
}
