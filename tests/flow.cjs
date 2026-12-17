const { chromium, webkit, devices, request } = require('playwright')
const assert = require('node:assert/strict')
const origin = process.env.URL || 'http://127.0.0.1:3111'
if (!origin.startsWith('http://127.0.0.1:')) throw Error('Use an isolated local test database')
const kit = process.argv[2] === 'webkit'
;(async () => {
  const b = kit
    ? await webkit.launch({ executablePath: process.env.WEBKIT_EXE })
    : await chromium.launch({ executablePath: '/usr/bin/chromium' })
  const p = await b.newPage({
    ...devices['iPhone 13'],
    locale: 'da-DK',
    timezoneId: 'Europe/Copenhagen',
  })
  const errors = []
  p.on('pageerror', (e) => errors.push(String(e)))
  p.setDefaultTimeout(4500)
  await p.goto(origin)
  const btn = (name) => p.getByRole('button', { name, exact: true })
  const click = async (name) => btn(name).first().click()
  const text = (t) => p.getByText(t, { exact: true }).first()
  const state = () => p.evaluate(() => JSON.parse(localStorage['nemt-v1']).s)
  await p.locator('.hero').waitFor()
  assert.equal(await p.title(), 'Nemt')
  assert.equal((await p.locator('.brand').innerText()).trim(), 'Nemt')
  const manifest = await (await p.request.get(origin + '/app.webmanifest')).json()
  assert.equal(manifest.short_name, 'Nemt')
  // An existing installation should retain unsynced local edits after the rename.
  await p.evaluate(() => {
    const saved = JSON.parse(localStorage['nemt-v1'])
    saved.s.suggest.a = 'Risotto'
    localStorage.setItem('aftensmad-v1', JSON.stringify(saved))
    localStorage.removeItem('nemt-v1')
  })
  await p.reload()
  await p.locator('.hero').waitFor()
  assert.equal((await state()).suggest.a, 'Risotto')
  const data = await state(),
    d = Object.keys(data.meals).find((k) => data.meals[k].recipe === 0)
  await click('Start madlavning')
  await click('Næste')
  await click('Start ur · 10 min.')
  await click('Luk madlavning')
  await p.reload()
  await click('Fortsæt madlavning')
  await text('Kog pastaen').waitFor()
  assert((await state()).meals[d].timer > Date.now())
  await click('Luk madlavning')
  await click('Hvem spiser med?')
  for (const k of ['d', 'e', 'f'])
    await p.locator('dialog button[aria-pressed]').nth('abcdef'.indexOf(k)).click()
  await click('Gem · 6 personer')
  assert.equal((await state()).meals[d].people.length, 6)
  await click('Hvem spiser med?')
  await p.locator('dialog button[aria-pressed]').nth(3).click()
  await click('Gem · 5 personer')
  assert((await state()).people.d)
  await click('Madplan')
  await p.locator('.today .dayBody').click()
  await p.locator('dialog').getByText('Middagsselskab').click()
  await p.locator('dialog select').first().selectOption('7')
  await p.locator('dialog select').last().selectOption('9')
  await click('Gem selskab')
  await click('Luk')
  assert.equal((await state()).meals[d].party.courses.Forret.recipe, 7)
  console.log('timer, guests and party passed')
  await click('Indkøb')
  await p.locator('.list button[aria-pressed]').first().click()
  await click('Fortryd')
  await p.getByLabel('Filtrér selskab').selectOption(d)
  await text('Jordbær med vanilje').count()
  assert((await p.locator('.list').innerText()).includes('Friske jordbær'))
  await click('Tilføj vare')
  await p.locator('[name=name]').fill('Kaffe')
  await click('Tilføj til listen')
  await p.getByLabel('Filtrér selskab').selectOption('')
  await text('Kaffe').waitFor()
  console.log('shopping, undo, manual add and filtering passed')
  await click('Husstand og gæster')
  await click('Opret login')
  let handle = 'tester' + Date.now(),
    password = 'family-test-5678'
  await p.locator('[name=handle]').fill(handle)
  await p.locator('[name=password]').fill(password)
  await click('Opret konto')
  await click('Invitér til husstanden')
  const invite = await p.locator('[readonly]').inputValue()
  await click('Luk')
  console.log('login and invitation passed')
  const account = () => request.newContext({ baseURL: origin, extraHTTPHeaders: { origin } })
  const two = await account(),
    three = await account()
  const api = (ctx, data, path = 'family') => ctx.post('/api/' + path, { data })
  const get = async (ctx) => (await ctx.get('/api/family')).json()
  const joined = await api(two, { action: 'register', handle: handle + 'b', password, invite, data })
  assert.equal(joined.status(), 200)
  const other = await api(three, { action: 'register', handle: handle + 'c', password, data })
  assert.equal(other.status(), 200)
  const second = await get(two),
    third = await get(three)
  assert.notEqual(second.id, third.id)
  assert.equal(second.data.meals[d].people.length, 5)
  assert.equal((await api(three, { ...second, action: 'save' })).status(), 403)
  assert.equal((await api(two, { ...second, action: 'save' })).status(), 200)
  assert.equal((await api(two, { ...second, action: 'save' })).status(), 409)
  assert.equal((await api(two, {}, 'chef')).status(), 503)
  assert.equal((await api(two, { action: 'search' }, 'goma')).status(), 503)
  console.log('isolation, CAS, AI and retailer failures passed')
  if (!kit) {
    await p
      .evaluate(() =>
        Promise.race([
          navigator.serviceWorker.ready.then(() => true),
          new Promise((res) => setTimeout(() => res(false), 3000)),
        ]),
      )
      .then((x) => assert(x, 'no active worker'))
    await p.context().setOffline(true)
    await p.reload({ waitUntil: 'domcontentloaded' })
    await click('Indkøb')
    await p.locator('.list button[aria-pressed]').first().click()
    const bought = (await state()).bought
    await p.waitForTimeout(1000)
    await p.context().setOffline(false)
    await p.waitForTimeout(2600)
    const remote = await get(two)
    assert.deepEqual(remote.data.bought, bought)
    console.log('offline reload and purchase resync passed')
  }
  await click('Madplan')
  await p.locator('.planBtn').click()
  await p.locator('dialog').getByRole('button', { name: 'Næste uge', exact: true }).click()
  const firstDay = await p.getByLabel('Fra', { exact: true }).inputValue()
  const lastDay = await p.getByLabel('Til og med', { exact: true }).inputValue()
  await p.locator('.includeDay').first().click()
  await p.locator('.editDiners').last().click()
  await click('Datter')
  await click('Færdig')
  await p.locator('.planFooter button').click()
  const synced = p.waitForResponse(
    (r) => r.url().endsWith('/api/family') && r.request().method() === 'POST' && r.status() === 200,
  )
  await click('Gem madplan')
  await synced
  const shared = (await get(two)).data
  assert(shared.skipped[firstDay] && !shared.meals[firstDay])
  assert.deepEqual(shared.meals[lastDay].people, ['a', 'b'])
  console.log('Skipped dinner and individual attendance synced to the invited family member')
  assert.deepEqual(errors, [])
  await b.close()
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
