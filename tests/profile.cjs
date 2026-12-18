const { chromium, webkit, devices } = require('playwright')
const { signIn, credentials } = require('./account.cjs')
const assert = require('node:assert/strict')
const origin = process.env.URL
if (!origin?.startsWith('http://127.0.0.1:')) throw Error('Use an isolated local test database')
const kit = process.argv[2] === 'webkit'
;(async () => {
  const b = kit
    ? await webkit.launch({ executablePath: process.env.WEBKIT_EXE })
    : await chromium.launch({ executablePath: '/usr/bin/chromium' })
  const errors = []
  const click = (p, name) => p.getByRole('button', { name, exact: true }).first().click()
  const profile = (p) => p.getByLabel('Min profil', { exact: true })
  const get = async (p) => (await p.request.get(origin + '/api/family')).json()
  const avatar = (p) => p.locator('.profile .avatar').evaluate((el) => el.outerHTML)
  const choose = async (p, personId) => {
    await profile(p).selectOption(personId || '')
    await p.waitForFunction((id) => JSON.parse(localStorage['nemt-v1']).base.personId === id, personId)
    assert.equal((await get(p)).personId, personId)
  }
  async function create(name, invite = '') {
    const p = await b.newPage({
      ...devices['iPhone 13'],
      locale: 'da-DK',
      timezoneId: 'Europe/Copenhagen',
      deviceScaleFactor: 1,
    })
    p.on('pageerror', (e) => errors.push(e.message))
    p.setDefaultTimeout(7500)
    const user = credentials()
    user.handle = name + '.' + user.handle.slice(0, 12)
    await p.goto(origin)
    await signIn(p, user, true, invite)
    await p.locator('.hero').waitFor()
    assert.equal(await p.locator('.profile .monogram').innerText(), name[0].toUpperCase() + 'T')
    return { p, user }
  }
  try {
    const { p: owner, user: first } = await create('anders')
    const before = await get(owner)
    await click(owner, 'Husstand og gæster')
    await choose(owner, 'a')
    await click(owner, 'Invitér til husstanden')
    const invite = await owner.locator('[readonly]').inputValue()
    await click(owner, 'Luk')
    const { p: member, user: second } = await create('birgit', invite)
    const initials = await avatar(member)
    assert.notEqual(await avatar(owner), initials)
    const post = (handle, personId) =>
      member.request.post(origin + '/api/family', {
        headers: { origin },
        data: { action: 'profile', handle, personId },
      })
    assert.equal((await post(first.handle, 'b')).status(), 403)
    assert.equal((await post(second.handle, 'missing')).status(), 409)
    assert.equal((await get(member)).personId, null)
    await click(member, 'Husstand og gæster')
    await choose(member, 'b')
    if (process.env.SHOTS)
      await member.screenshot({ path: process.env.SHOTS + 'profile.png', animations: 'disabled' })
    await click(member, 'Luk')
    const chosen = await avatar(member)
    assert.notEqual(await avatar(owner), chosen)
    assert.notEqual(chosen, initials)
    for (const p of [owner, member]) {
      const row = await get(p)
      assert.equal(row.id, before.id)
      assert.equal(row.version, before.version)
      assert.deepEqual(row.data, before.data)
    }
    await click(member, 'Husstand og gæster')
    await click(member, 'Log ud')
    await member.getByRole('heading', { name: 'Log ind' }).waitFor()
    await signIn(member, second)
    await member.locator('.hero').waitFor()
    assert.equal(await avatar(member), chosen)
    await click(member, 'Husstand og gæster')
    assert.equal(await profile(member).inputValue(), 'b')
    await choose(member, null)
    await click(member, 'Luk')
    assert.equal(await avatar(member), initials)
    assert.equal((await get(owner)).personId, 'a')
    console.log('Invite, independent profile selection and reset, re-login and shared plan passed')
    await click(member, 'Indkøb')
    await member.locator('.coverage').click()
    const rows = member.locator('dialog .row')
    assert.equal(await rows.count(), 7)
    assert.match(await rows.last().innerText(), /søndag/i)
    await click(member, 'Luk')
    const check = member.locator('.checkItem').first()
    const state = await check.getAttribute('aria-pressed')
    await member.locator('.itemLine .line').first().click()
    await member.locator('dialog').waitFor()
    await click(member, 'Luk')
    assert.equal(await check.getAttribute('aria-pressed'), state)
    const week = member.locator('.weekNav b')
    const current = await week.innerText()
    await click(member, 'Næste uge')
    assert.notEqual(await week.innerText(), current)
    await member.getByTitle('Gå til denne uge').click()
    assert.equal(await week.innerText(), current)
    assert.deepEqual(errors, [])
    console.log('Dinner coverage, item details and week navigation passed')
  } finally {
    await b.close()
  }
})().catch((err) => {
  console.error(err)
  process.exit(1)
})
