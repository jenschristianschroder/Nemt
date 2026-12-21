import { test } from 'node:test'
import assert from 'node:assert/strict'
import { preview, parent, project } from '../scripts/neon-preview.mjs'
const branch = {
  name: 'nemt-pr-44',
  project_id: project,
  parent_id: parent,
  id: 'br-preview',
  current_state: 'ready',
}
test('preview always uses a dedicated project and clean parent, and reuses an existing PR branch', async () => {
  let active,
    created = 0
  const call = async (path, method, body) => {
    if (path.includes('search=')) return { branches: active ? [active] : [] }
    if (method === 'POST') {
      created++
      assert.equal(body.branch.parent_id, parent)
      active = branch
      return { branch }
    }
    assert.match(path, /branch_id=br-preview/)
    const pooled = path.endsWith('pooled=true')
    return { uri: 'postgresql://test:test@ep-fake' + (pooled ? '-pooler' : '') + '.neon.tech/neondb' }
  }
  for (let i = 0; i < 2; i++) {
    const result = await preview('create', '44', call)
    assert.match(result.DATABASE_URL, /-pooler/)
    assert.doesNotMatch(result.MIGRATION_URL, /-pooler/)
  }
  assert.equal(created, 1)
})
test('cleanup selects only the exact disposable PR branch and is idempotent', async () => {
  let deletes = 0
  let branches = [{ ...branch, name: 'nemt-pr-441' }, branch]
  const call = async (path, method) => {
    if (method === 'DELETE') {
      assert.equal(path, '/branches/br-preview')
      deletes++
      branches.pop()
    }
    return { branches }
  }
  await preview('clean', '44', call)
  await preview('clean', '44', call)
  assert.equal(deletes, 1)
  for (const unsafe of [
    { default: true },
    { primary: true },
    { protected: true },
    { id: parent },
    { parent_id: 'unrelated' },
    { project_id: 'other' },
  ]) {
    await assert.rejects(
      preview('clean', '44', async () => ({ branches: [{ ...branch, ...unsafe }] })),
      /Refusing/,
    )
  }
  await assert.rejects(preview('clean', '../main', call), /numeric/)
})
test('release rejects incorrect environment/database pairings before building', async () => {
  const { spawnSync } = await import('node:child_process')
  const production = 'ep-icy-mode-bgin2ocq.c-9.eu-central-1.aws.neon.tech'
  for (const [env, host, target] of [
    ['preview', production, 'preview'],
    ['production', 'ep-test.eu-central-1.aws.neon.tech', 'production'],
    ['production', production, 'preview'],
  ]) {
    const result = spawnSync(process.execPath, ['scripts/release.mjs'], {
      encoding: 'utf8',
      env: {
        VERCEL_ENV: env,
        NEMT_RELEASE_TARGET: target,
        DATABASE_URL: 'postgresql://' + host + '/neondb',
        MIGRATION_URL: 'postgresql://' + host + '/neondb',
      },
    })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, env === target ? /targets do not agree/ : /requested release target/)
  }
})

test('production build and migration accept only their separate credentials', async () => {
  const { checkBuild, checkProduction } = await import('../scripts/database-target.mjs')
  const host = 'ep-icy-mode-bgin2ocq.c-9.eu-central-1.aws.neon.tech'
  const direct = 'postgresql://owner:test@' + host + '/neondb?sslmode=require'
  const pooled = direct.replace('owner:', 'nemt_app:').replace('.', '-pooler.')
  const build = { VERCEL_ENV: 'production', NEMT_RELEASE_TARGET: 'production', DATABASE_URL: pooled }
  checkBuild(build)
  checkProduction(direct, false)
  assert.throws(() => checkProduction(undefined, false))
  assert.throws(() => checkProduction(pooled, false))
  assert.throws(() => checkBuild({ ...build, MIGRATION_URL: direct }))
  for (const value of [
    direct,
    pooled.replace('nemt_app', 'owner'),
    pooled.replace('neondb', 'other'),
    pooled + '&user=owner',
    pooled.replace('require', 'disable'),
  ])
    assert.throws(() => checkBuild({ ...build, DATABASE_URL: value }))
  checkBuild({
    VERCEL_ENV: 'preview',
    NEMT_RELEASE_TARGET: 'preview',
    DATABASE_URL: pooled.replace(host.split('.')[0], 'ep-test'),
    MIGRATION_URL: direct.replace(host.split('.')[0], 'ep-test'),
  })
})
