// Isolated production build and disposable household only.
const { chromium, webkit, devices } = require('playwright')
const { register } = require('./account.cjs')
const assert = require('node:assert/strict')
const origin = process.env.URL
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) throw Error('Use an isolated local database')
const kit = process.argv[2] === 'webkit'
;(async () => {
  const b = kit
    ? await webkit.launch({ executablePath: process.env.WEBKIT_EXE })
    : await chromium.launch({ executablePath: '/usr/bin/chromium' })
  const device = {
    ...devices['iPhone 13'],
    viewport: kit ? { width: 320, height: 667 } : { width: 390, height: 844 },
    deviceScaleFactor: 1,
    locale: 'da-DK',
    timezoneId: 'Europe/Copenhagen',
    colorScheme: kit ? 'dark' : 'light',
    serviceWorkers: 'block',
  }
  const p = await b.newPage(device)
  const family = await b.newPage(device)
  const errors = []
  for (const page of [p, family]) {
    page.setDefaultTimeout(7500)
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('request', (r) => {
      if (/\/api\/(pantry|chef)$/.test(r.url())) errors.push('Unexpected AI request')
    })
  }
  const button = (name, page = p) =>
    page.getByRole('button', { name, exact: typeof name === 'string' }).first()
  const click = (name, page = p) => button(name, page).click()
  const read = async (page = p) => (await page.request.get(origin + '/api/family')).json()
  const post = (data) => p.request.post(origin + '/api/family', { headers: { origin }, data })
  const toggle = (page = p) => page.getByRole('switch', { name: 'Husk lager fra uge til uge' })
  const selected = (value, page = p) =>
    page.locator('dialog [role=switch][aria-checked="' + value + '"]').waitFor()
  const sync = async (name) => {
    const response = p.waitForResponse(
      (r) =>
        r.url().endsWith('/api/family') &&
        r.request().method() === 'POST' &&
        r.request().postDataJSON().action === 'save',
    )
    await click(name)
    assert.equal((await response).status(), 200)
  }
  const shot = async (label) => {
    await p.evaluate(() => document.fonts.ready)
    if (process.env.SHOTS)
      await p.screenshot({
        path: process.env.SHOTS + label + (kit ? 'wk' : 'ch') + '.png',
        animations: 'disabled',
      })
    assert(
      await p
        .locator('dialog,.pantry,.carryOpen,.carryPick,.stockAmount,.planFooter')
        .evaluateAll((nodes) => nodes.every((el) => el.scrollWidth <= el.clientWidth + 2)),
      label + ' overflow',
    )
  }
  try {
    await p.goto(origin)
    const user = await register(p)
    const row = await read()
    assert.equal(row.carryover, false)
    const [mon] = Object.keys(row.data.meals).sort()
    const plus = (n) => new Date(Date.parse(mon) + n * 86400000).toISOString().slice(0, 10)
    const next = plus(7)
    const meal = { ...row.data.meals[mon], recipe: 0, people: ['a', 'b'], roles: ['a', 'b', ''] }
    const data = {
      ...row.data,
      meals: { [plus(6)]: meal, [next]: meal },
      pantry: { [mon + ':pasta']: 500, [mon + ':milk']: 250, [mon + ':egg']: 4 },
    }
    const invite = await (
      await post({ action: 'invite', personId: 'b', owner: false, handle: row.handle })
    ).json()
    await family.goto(origin)
    const other = await register(family, invite.code)
    assert.equal((await post({ action: 'save', id: row.id, version: row.version, data })).status(), 200)
    assert.equal(
      (await post({ action: 'carryover', handle: other.handle, enabled: true })).status(),
      403,
    )
    assert.equal(
      (await post({ action: 'carryover', handle: user.handle, enabled: 'yes' })).status(),
      403,
    )
    const url = origin + '/?indkoeb=' + next + '&til=' + next
    await p.goto(url)
    const pasta = (page = p) =>
      page
        .locator('.itemLine')
        .filter({ has: button('Købt · Rigatoni', page) })
        .locator('.amount')
    assert.match(await pasta().innerText(), /500 g/)
    await click('Det har jeg')
    await selected(false)
    assert.equal(await button(/^Tjek tidligere lager/).count(), 0)
    await shot('disabled')
    await toggle().click()
    await selected(true)
    assert.equal((await read()).carryover, true)
    assert.equal((await read()).reorders, false)
    assert.equal((await read(family)).carryover, false)
    await p.goto(url)
    await click('Det har jeg')
    await selected(true)
    await shot('enabled')
    const open = () => click(/^Tjek tidligere lager/)
    await open()
    assert.equal(await p.locator('.carryPick[aria-pressed=true]').count(), 0)
    assert.match(await button('Rigatoni').innerText(), /300 g/)
    await click('Rigatoni')
    const field = p.getByLabel('Tilbage · Rigatoni')
    await field.fill('170')
    await click('Tilbage')
    await click('Luk')
    assert.equal((await read()).data.carry, undefined)
    assert.match(await pasta().innerText(), /500 g/)
    await click('Det har jeg')
    await open()
    await click('Rigatoni')
    await field.fill('333')
    await click(/^Bekræft lager/)
    await p.locator('dialog [role=alert]').waitFor()
    await field.fill('200')
    await click('Æg')
    await p.locator('.stockRow').filter({ hasText: 'Æg' }).getByText('Brugt op').click()
    await shot('chosen')
    await sync('Bekræft lager · 2')
    const saved = await read()
    assert.deepEqual(saved.data.carry, { [next + ':pasta']: 200, [next + ':egg']: 0 })
    assert.deepEqual(saved.data.bought, data.bought)
    assert.deepEqual(saved.data.pantry, data.pantry)
    assert.equal(await pasta().innerText(), 'På lager')
    await family.goto(url)
    assert.equal(await pasta(family).innerText(), 'På lager')
    await click('Det har jeg', family)
    await selected(false, family)
    assert.equal(await button(/^Tjek tidligere lager/, family).count(), 0)
    await sync('Fortryd lager')
    assert.match(await pasta().innerText(), /500 g/)
    await click('Det har jeg')
    await open()
    await click('Rigatoni')
    await sync('Bekræft lager · 1')
    await click('Det har jeg')
    await toggle().click()
    await selected(false)
    await p.goto(url)
    assert.equal(await pasta().innerText(), 'På lager')
    await click('Det har jeg')
    await selected(false)
    await click('På lager · 1')
    await click('Rigatoni')
    await click('Gennemgå · 1')
    const quantity = p.getByLabel('Mængde · Rigatoni')
    assert.equal(await quantity.inputValue(), '300')
    await quantity.fill('100')
    await sync('Færdig')
    assert.match(await pasta().innerText(), /500 g/)
    assert.equal((await read()).data.carry[next + ':pasta'], 100)
    assert.equal((await read()).carryover, false)
    // Older clients omit carry while saving unrelated edits.
    const snapshot = await read()
    const legacy = { ...snapshot.data }
    delete legacy.carry
    const legacySave = async () => {
      const { id, version } = await read()
      assert.equal((await post({ action: 'save', id, version, data: legacy })).status(), 200)
    }
    await legacySave()
    assert.deepEqual((await read()).data.carry, snapshot.data.carry)
    legacy.pantry[next + ':pasta'] = 75
    await legacySave()
    const recounted = (await read()).data
    assert.equal(recounted.pantry[next + ':pasta'], 75)
    assert.equal(recounted.carry[next + ':pasta'], undefined)
    assert.deepEqual(errors, [])
    console.log(
      'Independent switches, cancellation, caps, discard, shared totals, undo, correction and reload passed',
    )
  } catch (e) {
    console.error(
      e.message.slice(0, 450),
      errors,
      (await p.locator('dialog').allInnerTexts()).join('').slice(0, 230),
    )
    await shot('failed').catch(() => {})
    process.exitCode = 1
  } finally {
    await b.close()
  }
})()
