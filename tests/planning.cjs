const { chromium, webkit, devices } = require('playwright')
const assert = require('node:assert/strict')
const origin = process.env.URL || 'http://127.0.0.1:3111'
if (!origin.startsWith('http://127.0.0.1:')) throw Error('Run against the local app only')

;(async () => {
  const b =
    process.argv[2] === 'webkit'
      ? await webkit.launch({ executablePath: process.env.WEBKIT_EXE })
      : await chromium.launch({ executablePath: '/usr/bin/chromium' })
  try {
    const p = await b.newPage({
      ...devices['iPhone 13'],
      locale: 'da-DK',
      timezoneId: 'Europe/Copenhagen',
      serviceWorkers: 'block',
    })
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    const button = (name) => p.getByRole('button', { name, exact: true }).first()
    const click = (name) => button(name).click()
    const state = () => p.evaluate(() => JSON.parse(localStorage['nemt-v1']).s)
    const next = () => p.locator('.planFooter button').click()
    const plan = () => p.locator('.planBtn').click()
    const start = p.getByLabel('Fra', { exact: true })
    const end = p.getByLabel('Til og med', { exact: true })
    const include = (i) => p.locator('.includeDay').nth(i).click()
    const edit = (i) => p.locator('.planEntry').nth(i).locator('.editDiners').click()
    const calls = []
    await p.route('**/api/family', (route) => route.fulfill({ json: { configured: false } }))
    await p.route('**/api/chef', (route) => {
      const { days } = route.request().postDataJSON()
      calls.push(days)
      return route.fulfill({ json: { ids: days.map((d) => d.options[0]), answer: 'Testforslag' } })
    })
    p.setDefaultTimeout(7500)
    await p.goto(origin, { timeout: 30000 })
    await p.locator('.hero').waitFor()
    const seed = await state()
    const today = Object.keys(seed.meals).find((d) => seed.meals[d].recipe === 0)
    await click('Madplan')
    await plan()
    assert.equal(await start.inputValue(), today)
    await include(0)
    await next()
    await click('Luk')
    assert.deepEqual(await state(), seed)
    await plan()
    await end.fill(today)
    await include(0)
    await next()
    await click('Gem madplan')
    const noDinner = await state()
    assert(!noDinner.meals[today] && noDinner.skipped[today])
    await p.reload()
    await p.locator('.freeNight').waitFor()
    await click('Dagen efter')
    await click('Dagen før')
    await p.locator('.freeNight').waitFor()
    await click('Madplan')
    await p.locator('.today .dayBody').click()
    await p.locator('dialog .row').first().click()
    assert((await state()).meals[today] && !(await state()).skipped[today])
    console.log('Cancel, single-night skip, reload and explicit restoration passed')

    await plan()
    await start.fill('2030-12-28')
    await end.fill('2030-12-27')
    assert(await p.locator('.planFooter button').isDisabled())
    await end.fill('2031-01-02')
    assert.equal(await p.locator('.planEntry').count(), 6)
    await include(1)
    await click('Vælg for alle')
    await click('Datter')
    await click('Brug på alle valgte dage')
    await edit(2)
    await click('Ældste datter')
    await click('Ny gæst')
    await p.locator('.dinerPicker form input').first().fill('Kim')
    await click('Gem profil')
    await click('Færdig')
    await next()
    const locked = p.locator('.planRecipe').first()
    await locked.locator('button').first().click()
    await locked.locator('button').last().click()
    const title = await locked.locator('b').textContent()
    await click('Ret dage og deltagere')
    await next()
    await click('Skift ulåste retter')
    assert.equal(await locked.locator('b').textContent(), title)
    await click('Gem madplan')
    const saved = await state()
    assert.deepEqual(saved.meals['2030-12-28'].people, ['a', 'b'])
    assert(saved.meals['2030-12-28'].locked)
    assert(saved.skipped['2030-12-29'] && !saved.meals['2030-12-29'])
    assert.deepEqual(
      saved.meals['2030-12-30'].people.map((k) => saved.people[k].name),
      ['Far', 'Mor', 'Ældste datter', 'Kim'],
    )
    assert.deepEqual(saved.meals['2031-01-02'].people, ['a', 'b'])
    assert(!saved.meals['2031-01-03'])
    assert.equal(calls.length, 0)
    console.log('Cross-year dates, attendance overrides, guests, locking and shopping dates passed')

    await p.evaluate(() => {
      const val = JSON.parse(localStorage['nemt-v1'])
      val.base = { ai: true, data: val.s, id: 'test', version: 1, handle: 'test' }
      localStorage['nemt-v1'] = JSON.stringify(val)
    })
    await p.reload()
    await click('Madplan')
    await plan()
    await start.fill('2030-12-28')
    await end.fill('2031-01-08')
    await next()
    await click('Få AI-forslag')
    await p.getByText('Testforslag', { exact: true }).waitFor()
    assert.equal(calls[0].length, 7)
    assert.equal(calls[0][0].date, '2030-12-30')
    assert.equal(calls[0][0].attendees.length, 4)
    assert(!JSON.stringify(calls).includes('Kim'))
    await p.locator('dialog select').last().selectOption('1')
    await click('Få AI-forslag')
    await p.locator('dialog .outline').first().waitFor()
    assert.equal(calls.length, 2)
    assert.deepEqual(
      calls[1].map((d) => d.date),
      ['2031-01-06', '2031-01-07', '2031-01-08'],
    )
    assert.deepEqual(errors, [])
    console.log('Mock AI excludes skipped and locked nights and maps each group by date')
  } finally {
    await b.close()
  }
})().catch((err) => {
  console.error(err)
  process.exit(1)
})
