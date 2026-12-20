const { chromium, webkit, devices } = require('playwright')
const { register } = require('./account.cjs')
const assert = require('node:assert/strict')
const origin = process.env.URL
if (!origin?.startsWith('http://127.0.0.1:')) throw Error('Run only against a disposable test database')
const kit = process.argv[2] === 'webkit'
;(async () => {
  const b = kit
    ? await webkit.launch({ executablePath: process.env.WEBKIT_EXE })
    : await chromium.launch({ executablePath: '/usr/bin/chromium' })
  const errors = []
  const btn = (p, name) => p.getByRole('button', { name, exact: true }).first()
  const click = (p, name) => btn(p, name).click()
  const get = async (p) => (await p.request.get(origin + '/api/family')).json()
  const send = (p, row, data) =>
    p.request.post(origin + '/api/family', {
      headers: { origin },
      data: { action: 'save', id: row.id, version: row.version, data },
    })
  const synced = (p) =>
    p.waitForFunction(() => {
      const { s, base } = JSON.parse(localStorage['nemt-v1'])
      return JSON.stringify(s) === JSON.stringify(base.data)
    })
  const shot = async (p, name) => {
    await p.evaluate(() => document.fonts.ready)
    if (process.env.SHOTS)
      await p.screenshot({
        path: process.env.SHOTS + name + (kit ? 'wk' : 'ch') + '.png',
        animations: 'disabled',
      })
    assert(
      await p
        .locator('dialog,.tripMeal,.coverage,.itemLine,.weekNav,.datePair')
        .evaluateAll((nodes) => nodes.every((el) => el.clientWidth + 2 >= el.scrollWidth)),
      name + ' overflow',
    )
  }
  try {
    const p = await b.newPage({
      ...devices['iPhone 13'],
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 1,
      locale: 'da-DK',
      timezoneId: 'Europe/Copenhagen',
      colorScheme: kit ? 'dark' : 'light',
    })
    p.on('pageerror', (e) => errors.push(e.message))
    p.setDefaultTimeout(9500)
    await p.goto(origin)
    await register(p)
    const row = await get(p)
    const days = Object.keys(row.data.meals).sort()
    const [week, , , , fri, sat, sun] = days
    const add = (date, n) => new Date(Date.parse(date) + n * 86400000).toISOString().slice(0, 10)
    const mon = add(sun, 1),
      tue = add(sun, 2),
      wed = add(sun, 3)
    const meal = (recipe) => ({
      ...row.data.meals[week],
      recipe,
      people: ['a', 'b'],
      roles: ['a', 'b', ''],
    })
    const data = {
      ...row.data,
      meals: {
        [fri]: meal(0),
        [sat]: meal(1),
        [sun]: meal(0),
        [mon]: meal(0),
        [tue]: meal(4),
        [wed]: meal(2),
      },
      manual: { [week + ':coffee']: { name: 'Kaffe', unit: 'stk.', pack: 1, amount: 2, aisle: 2 } },
    }
    assert.equal((await send(p, row, data)).status(), 200)
    await p.reload()
    await click(p, 'Indkøb')
    const card = p.locator('.coverage')
    const sheet = p.locator('dialog')
    const mealAt = (day) => p.locator('.tripMeal').filter({ hasText: day })
    const rigatoni = p.locator('.itemLine').filter({ hasText: 'Rigatoni' })
    const check = rigatoni.locator('.checkItem')
    const list = p.locator('.list')
    const start = p.getByLabel('Fra', { exact: true })
    const end = p.getByLabel('Til og med', { exact: true })
    await card.click()
    assert.equal(await sheet.locator('.row').count(), 7)
    await click(p, 'Fravælg alle')
    await p.locator('.tripExtras').click()
    assert(await sheet.locator('.primary').isDisabled())
    await click(p, 'Luk')
    assert.match(await card.innerText(), /3 middage/)
    await card.click()
    await start.fill(sat)
    await end.fill(add(sat, 31))
    assert(await sheet.locator('.primary').isDisabled())
    await end.fill(tue)
    await mealAt('Tirsdag').click()
    await p.locator('.tripExtras').click()
    await sheet.evaluate((el) => (el.scrollTop = 0))
    await shot(p, 'picker')
    await click(p, 'Vis indkøb · 3 middage')
    assert.doesNotMatch(await list.innerText(), /Kaffe|Pizzamel/)
    await btn(p, 'Købt · Kikærter').waitFor()
    assert.match(await rigatoni.innerText(), /500 g/)
    await shot(p, 'basket')
    await rigatoni.locator('.line').click()
    assert.match(await sheet.innerText(), /Behov i alt · 400 g/)
    assert.match(await sheet.innerText(), /Søndag/)
    assert.match(await sheet.innerText(), /Mandag/)
    assert.doesNotMatch(await sheet.innerText(), /Fredag/)
    await shot(p, 'detail')
    await click(p, 'Luk')
    await click(p, 'Gennemgå indkøb')
    assert.match(await sheet.innerText(), /1 × 500 g/)
    assert.doesNotMatch(await sheet.innerText(), /Kaffe/)
    await click(p, 'Luk')
    assert.equal((await get(p)).version, row.version + 1)
    await click(p, 'Madplan')
    await click(p, 'Indkøb')
    await check.click()
    await synced(p)
    const first = week + ':pasta',
      second = mon + ':pasta'
    const actual = (await get(p)).data
    assert.deepEqual(actual.bought, { [first]: 200, [second]: 300 })
    assert.deepEqual(actual.purchasedFor[first], [[sun, 200]])
    assert.deepEqual(actual.meals, data.meals)
    await click(p, 'Fortryd')
    await synced(p)
    assert.deepEqual((await get(p)).data.bought, {})
    await check.click()
    await synced(p)
    await p.reload()
    await click(p, 'Indkøb')
    assert.equal(await check.getAttribute('aria-pressed'), 'true')
    assert.equal(await p.locator('.tripNav').count(), 1)
    console.log('Selection, cancellation, visibility, combined packs, persistence and undo passed')
    const invite = await (
      await p.request.post(origin + '/api/family', {
        headers: { origin },
        data: { action: 'invite', personId: 'b', owner: false, handle: row.handle },
      })
    ).json()
    const member = await b.newPage()
    member.setDefaultTimeout(9500)
    await member.goto(origin)
    await register(member, invite.code)
    await click(member, 'Indkøb')
    assert.equal(await member.locator('.tripNav').count(), 0)
    assert.match(await member.locator('.list').innerText(), /Kaffe/)
    const sharedCheck = member.getByLabel('Købt · Rigatoni')
    assert.equal(await sharedCheck.getAttribute('aria-pressed'), 'false')
    await member.locator('.coverage').click()
    await click(member, 'Fravælg alle')
    await member.locator('.tripMeal').filter({ hasText: 'Søndag' }).click()
    await click(member, 'Vis indkøb · 1 middag')
    assert.equal(await sharedCheck.getAttribute('aria-pressed'), 'true')
    assert.doesNotMatch(await list.innerText(), /Kaffe/)
    await member.close()
    console.log('Second household account sees the same purchases with an independent selection')
    await click(p, 'Tilføj vare')
    await p.locator('[name=week]').selectOption(mon)
    await p.locator('[name=name]').fill('Kaffe')
    await click(p, 'Tilføj til listen')
    await synced(p)
    assert.equal((await get(p)).data.manual[mon + ':coffee'].amount, 1)
    assert.match(await list.innerText(), /Kaffe/)
    await rigatoni.locator('.line').click()
    await sheet.getByLabel('På lager til ugen', { exact: false }).last().fill('50')
    await click(p, 'Gem vare')
    await synced(p)
    assert.deepEqual((await get(p)).data.pantry, { [second]: 50 })
    await click(p, 'Hele ugen')
    assert.equal(await check.getAttribute('aria-pressed'), 'false')
    await card.click()
    await click(p, 'Fravælg alle')
    await mealAt('Søndag').click()
    await click(p, 'Vis indkøb · 1 middag')
    assert.equal(await check.getAttribute('aria-pressed'), 'true')
    await p.setViewportSize({ width: 320, height: 667 })
    await card.click()
    await shot(p, 'narrow')
    await click(p, 'Luk')
    await click(p, 'Madplan')
    await p.locator('.planBtn').click()
    await click(p, 'Vælg datoer')
    await start.fill(sun)
    await end.fill(tue)
    await p.locator('.planFooter button').click()
    await click(p, 'Gem madplan')
    await click(p, 'Indkøb')
    assert.match(await card.innerText(), /3 middage/)
    await card.click()
    assert.equal(await start.inputValue(), sun)
    assert.equal(await end.inputValue(), tue)
    await synced(p)
    const saved = await get(p)
    const { purchasedFor, ...legacy } = saved.data
    assert.ok(purchasedFor[first] && purchasedFor[second])
    assert.equal(
      (await send(p, saved, { ...legacy, bought: { ...legacy.bought, [first]: 0 } })).status(),
      200,
    )
    assert.deepEqual((await get(p)).data.purchasedFor, { [second]: purchasedFor[second] })
    for (const [date, name, key] of [
      [sat, 'Kikærter', 'chick'],
      [wed, 'Sorte bønner', 'bean'],
    ]) {
      await p.goto(origin + '/?middag=' + date)
      await click(p, 'Se opskrift')
      await sheet.getByText(/Dræn væsken inden brug/).waitFor()
      await p.goto(origin + '/?indkoeb=' + date + '&til=' + date)
      const line = p.locator('.itemLine').filter({ has: btn(p, 'Købt · ' + name) })
      assert.equal(await line.locator('.line span').innerText(), name)
      assert.equal(await line.locator('.amount').innerText(), '2 × 240 g')
      await line.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
      await shot(p, key + '-list')
      await line.locator('.line').click()
      const weight = sheet.getByLabel('Drænet vægt pr. dåse (g)')
      assert.equal(await weight.inputValue(), '240')
      await weight.fill('280')
      await weight.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
      await shot(p, key + '-weight')
      await click(p, 'Gem vare')
      await synced(p)
      assert.equal(await line.locator('.amount').innerText(), '280 g')
    }
    console.log(
      'Chickpeas and black beans have plain names, draining instructions and editable drained weights',
    )
    const current = await get(p)
    const meals = { ...current.data.meals, [fri]: meal(47), [sun]: meal(43) }
    assert.equal((await send(p, current, { ...current.data, meals })).status(), 200)
    await p.goto(origin + '/?middag=' + fri)
    await click(p, 'Se opskrift')
    await sheet.getByText(/Snit rødkålen fint/).waitFor()
    await sheet.getByText(/frisk koriander lige før servering/).waitFor()
    await sheet.locator('img.cover').evaluate((img) => img.decode())
    assert.match(await sheet.locator('img.cover').getAttribute('src'), /^\/food\/47\.webp\?v=/)
    await shot(p, 'cauliflower-tacos')
    await p.goto(origin + '/?indkoeb=' + fri + '&til=' + fri)
    await btn(p, 'Købt · Rødkål').waitFor()
    await btn(p, 'Købt · Koriander').waitFor()
    await shot(p, 'taco-shopping')
    await p.goto(origin + '/?middag=' + sun)
    await click(p, 'Se opskrift')
    await sheet.getByText('Valgfrit').waitFor()
    await sheet.getByText('Valgfrit').scrollIntoViewIfNeeded()
    assert(
      await sheet
        .locator('.ingredientLine b')
        .evaluateAll((nodes) => nodes.length > 0 && nodes.every((el) => el.offsetHeight < 32)),
    )
    await shot(p, 'optional-garnishes')
    console.log('Reviewed taco photo, cabbage, coriander and optional pita toppings passed')
    assert.deepEqual(errors, [])
    console.log(
      'Manual additions, editing stock, checking other days and custom planning period passed',
    )
  } finally {
    await b.close()
  }
})().catch((err) => {
  console.error(err)
  process.exit(1)
})
