const { chromium, webkit, devices } = require('playwright')
const assert = require('node:assert/strict')
const origin = process.env.URL
if (!origin?.startsWith('http://127.0.0.1:') || process.env.MOCK_RESPONSES !== '1')
  throw Error('Use a local test database with mock-responses.cjs')
const kit = process.argv[2] === 'webkit'
;(async () => {
  const b = kit
    ? await webkit.launch({ executablePath: process.env.WEBKIT_EXE })
    : await chromium.launch({ executablePath: '/usr/bin/chromium' })
  const p = await b.newPage({
    ...devices['iPhone 13'],
    viewport: { width: kit ? 320 : 390, height: kit ? 650 : 844 },
    deviceScaleFactor: 1,
    colorScheme: kit ? 'dark' : 'light',
    locale: 'da-DK',
    serviceWorkers: 'block',
  })
  const errors = [],
    calls = []
  const shot = async (name) => {
    if (process.env.SHOTS)
      await p.screenshot({
        animations: 'disabled',
        path: process.env.SHOTS + name + (kit ? 'wk' : 'ch') + '.png',
      })
  }
  const state = () => p.evaluate(() => JSON.parse(localStorage['nemt-v1']).s)
  const checkWidth = async () =>
    assert(await p.locator('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth + 1), 'overflow')
  const button = (name) => p.getByRole('button', { name, exact: true }).first()
  const click = (name) => button(name).click()
  const synced = () =>
    p.waitForResponse(
      (r) => r.url().endsWith('/api/family') && r.request().method() === 'POST' && r.status() === 200,
    )
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (r) => {
    if (r.url().endsWith('/api/chef')) calls.push(r.postDataJSON())
  })
  p.setDefaultTimeout(7000)
  try {
    await p.goto(origin)
    await p.locator('.hero').waitFor()
    const initial = await state()
    const today = Object.keys(initial.meals).find((k) => initial.meals[k].recipe === 0)
    await click('Husstand og gæster')
    await click('Opret login')
    await p.locator('[name=handle]').fill('mock' + Date.now())
    await p.locator('[name=password]').fill('dummy-family-mock')
    await click('Opret konto')
    await button('Invitér til husstanden').waitFor()
    await click('Luk')
    await click('Madplan')
    await p.locator('.createShortcut').click()
    await checkWidth()
    await shot('create')
    const prompt = p.locator('textarea')
    await prompt.fill('https://www.facebook.com/reel/private')
    await click('Find opskrift fra link')
    await p.getByText(/Ingen brugbare kilder/).waitFor()
    assert.deepEqual(Object.keys(calls[0]).sort(), ['action', 'query'])
    await prompt.fill('https://www.facebook.com/reel/123/?fbclid=private')
    await click('Find opskrift fra link')
    await p.getByText('Grøn mad').waitFor()
    assert.equal(calls[1].query, 'https://www.facebook.com/reel/123/')
    await p.locator('input[type=file]').setInputFiles('public/food/12.webp')
    await button('Fjern billede 1').waitFor()
    await click('Broccoli')
    await p.locator('dialog select').selectOption('20')
    await checkWidth()
    await shot('import')
    await click('Lav opskrift')
    await p.locator('.recipePreview').waitFor()
    await checkWidth()
    await shot('preview')
    assert((await p.locator('.recipePreview').innerText()).includes('450 g'))
    assert(!(await state()).custom)
    const saved = synced()
    await click('Gem som favorit')
    await saved
    const after = await state()
    assert.deepEqual(after.meals, initial.meals)
    const id = Number(Object.keys(after.custom)[0])
    assert(after.likes[id])
    assert(!JSON.stringify(after).includes('data:image'))
    assert.equal(after.custom[id].sources[0].title, 'Grøn mad')
    console.log(
      'Search fallback, cited source, image, constraints, scaling and saving a favourite passed',
    )
    await p.reload()
    await click('Madplan')
    await p.locator('.planBtn').click()
    await p.locator('dialog').getByRole('button', { name: 'Næste uge', exact: true }).click()
    await checkWidth()
    await shot('days')
    const start = await p.getByLabel('Fra', { exact: true }).inputValue()
    await p.locator('.planHeart').first().click()
    await p.locator('.pickRow .row').first().click()
    await p.locator('.planFooter button').click()
    await p.getByText(/AI · En varieret/).waitFor()
    assert.equal(calls[3].days.length, 6)
    assert(!calls[3].days.some((day) => day.date === start))
    await checkWidth()
    await shot('week')
    const committed = synced()
    await click('Gem madplan')
    await committed
    const plan = await state()
    assert.equal(plan.meals[start].recipe, id)
    assert(plan.meals[start].locked)
    await click('I aften')
    await click('Byt ret')
    await shot('swap')
    await click('Favoritter')
    await checkWidth()
    await shot('favs')
    const swapped = synced()
    await p.locator('.pickRow .row').first().click()
    await swapped
    assert.equal((await state()).meals[today].recipe, id)
    assert.equal((await state()).feedback[0], 1)
    await p.reload()
    await p.locator('.dishTitle').click()
    await p.getByText('Grøn mad').waitFor()
    await click('Luk')
    await click('Indkøb')
    assert((await p.locator('.list').innerText()).includes('Broccoli'))
    assert.equal(calls.length, 4)
    assert.deepEqual(errors, [])
    console.log(
      'Weekly favourite locked, AI fills other days, individual swap, reload, sources and shopping passed',
    )
  } catch (err) {
    await shot('error')
    console.error((await p.locator('body').innerText()).slice(-420), errors)
    throw err
  } finally {
    await b.close()
  }
})().catch((err) => {
  console.error(err)
  process.exit(1)
})
