const { register } = require('./account.cjs')
const { chromium, webkit, devices } = require('playwright')
const assert = require('node:assert/strict')
const origin = process.env.URL
if (!origin?.startsWith('http://127.0.0.1:')) throw Error('Use a disposable local database')
const kit = process.argv[2] === 'webkit'
;(async () => {
  const b = kit
    ? await webkit.launch({ executablePath: process.env.WEBKIT_EXE })
    : await chromium.launch({ executablePath: '/usr/bin/chromium' })
  const p = await b.newPage({
    ...devices['iPhone 13'],
    viewport: { width: kit ? 320 : 390, height: kit ? 667 : 844 },
    deviceScaleFactor: 1,
    locale: 'da-DK',
    timezoneId: 'Europe/Copenhagen',
    colorScheme: kit ? 'dark' : 'light',
    serviceWorkers: 'block',
  })
  const errors = [],
    calls = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (req) => {
    if (req.url().endsWith('/api/chef')) calls.push(req.url())
  })
  p.setDefaultTimeout(7500)
  const shot = async (name) => {
    await p.evaluate(() => document.fonts.ready)
    if (process.env.SHOTS)
      await p.screenshot({
        path: process.env.SHOTS + name + (kit ? 'wk' : 'ch') + '.png',
        animations: 'disabled',
      })
    assert(
      await p
        .locator('dialog,.writeLine,.editFooter')
        .evaluateAll((nodes) => nodes.every((el) => el.clientWidth + 2 >= el.scrollWidth)),
      name + ' overflow',
    )
  }
  const api = async () => (await p.request.get(origin + '/api/family')).json()
  const btn = (name) => p.getByRole('button', { name, exact: typeof name === 'string' }).first()
  const click = (name) => btn(name).click()
  const field = (name) => p.getByLabel(name, { exact: true })
  const amount = (name, n) => field('Mængde for ' + name).fill(String(n))
  const sync = async (name) => {
    const response = p.waitForResponse(
      (r) => r.url().endsWith('/api/family') && r.request().method() === 'POST',
    )
    await click(name)
    assert.equal((await response).status(), 200)
  }
  async function pick(name, replace) {
    await click(replace ? 'Erstat ' + replace : 'Tilføj ingrediens')
    await field('Søg efter ingrediens').fill(name)
    await p.locator('.findIngredient .row').filter({ hasText: name }).first().click()
    await field('Mængde for ' + name).waitFor()
  }
  try {
    await p.goto(origin)
    await register(p)
    const row = await api()
    const [mon, tue, wed] = Object.keys(row.data.meals).sort()
    const meal = { ...row.data.meals[mon], recipe: 1, people: ['a', 'b'], roles: ['a', 'b', ''] }
    const data = {
      ...row.data,
      meals: { [mon]: meal, [tue]: meal, [wed]: { ...meal, recipe: 0 } },
      pantry: { [mon + ':chick']: 120 },
    }
    assert.equal(
      (
        await p.request.post(origin + '/api/family', {
          headers: { origin },
          data: { action: 'save', id: row.id, version: row.version, data },
        })
      ).status(),
      200,
    )
    const groceries = async (n) => {
      await p.goto(origin + '/?indkoeb=' + mon + '&til=' + tue)
      const line = p.locator('.itemLine').filter({ has: btn('Købt · Kikærter') })
      assert.equal(await line.locator('.amount').innerText(), n + ' × 240 g')
    }
    await groceries(2)
    await p.goto(origin + '/?middag=' + mon)
    await click('Se opskrift')
    await click('Redigér opskrift')
    await amount('Kikærter', 300)
    await click('Annuller')
    await groceries(2)
    await p.goto(origin + '/?middag=' + mon)
    await click('Se opskrift')
    await click('Redigér opskrift')
    await field('Mængde for Kikærter').waitFor()
    await shot('initial')
    await pick('Gulerødder')
    await amount('Gulerødder', 25)
    await click('Fjern Koriander')
    await pick('Rødkål', 'Babyspinat')
    await amount('Rødkål', 35)
    await amount('Kikærter', 180)
    await field('Enhed for Kokosmælk').selectOption('dl')
    await amount('Kokosmælk', 1)
    await shot('curry')
    await click('Næste')
    await field('Trin 3').fill('Tilsæt fintskåret rødkål, gulerødder og lime. Servér med ris.')
    await p.locator('.editScope').scrollIntoViewIfNeeded()
    await shot('scope')
    await sync('Gem ændringer')
    await p.locator('dialog .ingredientLine').first().waitFor()
    const text = await p.locator('dialog').innerText()
    assert.match(text, /360 g/)
    assert.match(text, /200 ml/)
    assert.doesNotMatch(text, /koriander|spinat/i)
    const state = (await api()).data
    assert.equal(state.meals[tue].recipe, 1)
    assert.equal(state.written[state.meals[mon].recipe].saved, false)
    await groceries(3)
    console.log('Cancellation, isolated curry changes and 2 to 3 drained cans passed')
    await click('Madplan')
    await click('Ny opskrift')
    await click(/^Skriv selv/)
    await field('Navn på retten').fill('Familiens mos')
    await pick('Kartofler')
    await field('Enhed for Kartofler').selectOption('kg')
    await amount('Kartofler', 1)
    await pick('Mælk')
    await field('Enhed for Mælk').selectOption('dl')
    await amount('Mælk', 2)
    await shot('from-scratch')
    await click('Næste')
    await field('Trin 1').fill('Kog og mos kartoflerne med mælken.')
    await shot('method')
    await sync('Gem opskrift')
    await btn(/^Familiens mos/).waitFor()
    await p.reload()
    await click('Madplan')
    await click(/^Flere valg/)
    await click('Egne opskrifter')
    await click(/^Familiens mos/)
    assert.equal(await field('Portioner').inputValue(), '4')
    assert.equal(await field('Enhed for Mælk').inputValue(), 'dl')
    await amount('Kartofler', '0,8')
    await click('Næste')
    await sync('Gem opskrift')
    await p.goto(origin + '/?middag=' + wed)
    await click('Ret middag')
    await click('Vælg en anden ret')
    await click('Favoritter')
    await sync(/^Familiens mos/)
    await click('Se opskrift')
    const info = await p.locator('dialog').innerText()
    assert.match(info, /400 g/)
    assert.match(info, /100 ml/)
    await p.goto(origin + '/?indkoeb=' + wed + '&til=' + wed)
    await btn('Købt · Kartofler').waitFor()
    await btn('Købt · Mælk').waitFor()
    console.log('Create, reopen, edit, plan, halve the quantities and shop without AI passed')
    await p.goto(origin + '/?middag=' + tue)
    await click('Se opskrift')
    await click('Redigér opskrift')
    await field('Navn på retten').fill('Karry med pastinak')
    await click('Tilføj ingrediens')
    await field('Søg efter ingrediens').fill('Pastinak')
    await click(/^Opret “Pastinak”/)
    await click('Brug råvaren')
    await amount('Pastinak', 30)
    await click('Næste')
    await field('Trin 1').fill('Skræl pastinakken, og skær den i små tern. Dræn kikærterne.')
    await p.getByRole('radio', { name: /Gem som egen opskrift/ }).check()
    await sync('Gem ændringer')
    const saved = (await api()).data
    const id = saved.meals[tue].recipe
    assert.equal(saved.written[id].saved, true)
    assert.equal(saved.likes[id], true)
    assert.equal(saved.meals[mon].recipe, state.meals[mon].recipe)
    await p.goto(origin + '/?indkoeb=' + tue + '&til=' + tue)
    await btn('Købt · Pastinak').waitFor()
    assert.deepEqual(errors, [])
    assert.deepEqual(calls, [])
    console.log('Saving a reusable version and shopping for a new ingredient passed')
  } catch (e) {
    console.error(
      errors,
      (
        await p
          .locator('dialog')
          .first()
          .innerText({ timeout: 500 })
          .catch(() => '')
      ).slice(-470),
    )
    await shot('failure').catch(() => {})
    throw e
  } finally {
    await b.close()
  }
})().catch((err) => {
  console.error(err)
  process.exit(1)
})
