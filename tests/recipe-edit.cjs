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
  async function pick(name, replace, optional = false) {
    await click(replace ? 'Erstat ' + replace : 'Tilføj ingrediens')
    await field('Søg efter ingrediens').fill(name)
    if (optional) await field('Valgfri ingrediens').check()
    await p.locator('.findIngredient .row').filter({ hasText: name }).first().click()
    await field('Mængde for ' + name).waitFor()
  }
  try {
    await p.goto(origin)
    await register(p)
    const row = await api()
    if (row.ai && process.env.MOCK_RESPONSES !== '1') throw Error('Run only with the mock AI server')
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
    await click(row.ai ? 'Uden AI' : 'Næste')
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
    assert.deepEqual(calls, [])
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
    if (row.ai) {
      await pick('Gulerødder')
      await amount('Gulerødder', 45)
      await shot('added')
      assert.deepEqual(calls, [])
      await click('Tilpas trin med AI')
      await btn('Fortryd').waitFor()
      assert.equal(calls.length, 1)
      assert.equal(await p.locator('.stepUpdated').count(), 2)
      assert.match(await field('Trin 1').inputValue(), /^Skræl pastinak og gulerødder/)
      assert.match(await field('Trin 2').inputValue(), /Svits pastinak og gulerødder/)
      assert.equal((await api()).data.meals[tue].recipe, 1)
      await shot('updated')
      await click('1 · Ingredienser')
      await click('Næste')
      await click('Fortryd')
      assert.equal(calls.length, 1)
      assert.doesNotMatch(await field('Trin 1').inputValue(), /pastinak|gulerødder/)
      await click('1 · Ingredienser')
      await p.route('**/api/chef', (route) => route.fulfill({ status: 503, json: { error: 'Test' } }), {
        times: 1,
      })
      await click('2 · Trin med AI')
      await btn('Prøv igen').waitFor()
      assert.doesNotMatch(await field('Trin 2').inputValue(), /pastinak|gulerødder/)
      await click('Prøv igen')
      await btn('Fortryd').waitFor()
      assert.equal(calls.length, 3)
      console.log('One request for both additions, review, undo, failure and retry passed')
    } else {
      await click('Næste')
      await field('Trin 1').fill('Skræl pastinakken, og skær den i små tern. Dræn kikærterne.')
    }
    await p.getByRole('radio', { name: /Gem som egen opskrift/ }).check()
    await sync('Gem ændringer')
    const saved = (await api()).data
    const id = saved.meals[tue].recipe
    assert.equal(saved.written[id].saved, true)
    assert.equal(saved.likes[id], true)
    if (row.ai) {
      assert.match(saved.written[id].steps[1].body, /Svits pastinak og gulerødder/)
      assert.equal(saved.written[id].steps[1].minutes, 9)
    }
    assert.equal(saved.meals[mon].recipe, state.meals[mon].recipe)
    await p.goto(origin + '/?indkoeb=' + tue + '&til=' + tue)
    await btn('Købt · Pastinak').waitFor()
    console.log('Saving a reusable version and shopping for a new ingredient passed')
    if (row.ai) {
      await click('Madplan')
      await click(/^Flere valg/)
      await click('Egne opskrifter')
      await click(/^Karry med pastinak/)
      await pick('Broccoli')
      await click('Fjern Broccoli')
      await btn('Næste').waitFor()
      await pick('Persille', undefined, true)
      let release
      const delay = new Promise((resolve) => {
        release = resolve
      })
      await p.route(
        '**/api/chef',
        async (route) => {
          const response = await route.fetch()
          await delay
          await route.fulfill({ response })
        },
        { times: 1 },
      )
      const late = p.waitForResponse('**/api/chef')
      await click('Tilpas trin med AI')
      await click('Fortsæt uden AI')
      const original = await field('Trin 3').inputValue()
      const manual = original + ' Smag til.'
      await field('Trin 3').fill(manual)
      release()
      await (await late).finished()
      await click('1 · Ingredienser')
      await click('Næste')
      assert.equal(await field('Trin 3').inputValue(), manual)
      assert.equal(calls.length, 4)
      await click('1 · Ingredienser')
      await click('Fjern Persille')
      await pick('Persille', undefined, true)
      await click('Tilpas trin med AI')
      await btn('Fortryd').waitFor()
      assert.equal(await field('Trin 3').inputValue(), manual + ' Drys evt. med hakket persille.')
      await field('Trin 1').fill('Først skal du vaske hænder. ' + (await field('Trin 1').inputValue()))
      await sync('Gem opskrift')
      const after = (await api()).data
      assert.equal(after.meals[tue].recipe, id)
      assert.deepEqual(after.written[id].steps, saved.written[id].steps)
      const updated = Object.values(after.written).find(
        (r) => r.saved && r.title === 'Karry med pastinak',
      )
      assert.match(updated.steps[0].body, /vaske hænder/)
      assert.match(updated.steps[2].body, /Smag til. Drys evt. med hakket persille/)
      assert.equal(calls.length, 5)
      console.log('Cookbook, cancelled request, manual edits and optional ingredient passed')
    } else assert.deepEqual(calls, [])
    assert.deepEqual(errors, [])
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
