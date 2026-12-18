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
        .locator('dialog,.easyOption,.hero,.easyDish,.easySwap,main,.easyMissing,.planFooter')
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
    const week = Object.keys(row.data.meals).sort()[0]
    const date = Object.keys(row.data.meals).find((d) => row.data.meals[d].recipe === 0)
    const add = (date, n) => new Date(Date.parse(date) + n * 86400000).toISOString().slice(0, 10)
    const later = add(date, 2)
    const meal = row.data.meals[date]
    const data = {
      ...row.data,
      meals: {
        [date]: meal,
        [later]: { ...meal, recipe: 40, people: ['a', 'b'], roles: ['b', 'a', ''] },
      },
      pantry: { [week + ':spag']: 300, [week + ':lemon']: 1, [week + ':basil']: 9 },
      bought: { [week + ':peas']: 450, [week + ':pesto']: 105 },
    }
    assert.equal((await send(p, row, data)).status(), 200)
    await p.reload()
    const easy = 'Gør det nemt i aften'
    const option = (kind) => p.locator('[data-kind=' + kind + ']')
    const sheet = p.locator('dialog')
    await btn(p, easy).waitFor()
    await shot(p, 'tonight')
    await click(p, 'Dagen før')
    assert.equal(await btn(p, easy).count(), 0)
    await click(p, 'Dagen efter')
    await click(p, easy)
    assert.equal(await p.locator('.easyOption').count(), 3)
    assert.match(await option('stock').innerText(), /Grøn ærtepasta/)
    assert.match(await option('stock').innerText(), /Intet indkøb/)
    assert.match(await option('fast').innerText(), /1[0-5] min\./)
    assert.match(await option('swap').innerText(), /Lun nudelsalat/)
    await shot(p, 'options')
    await option('fast').click()
    await p.locator('.easyMissing').waitFor()
    await shot(p, 'short')
    await click(p, 'Tilbage')
    await option('stock').click()
    await p.locator('.easyHave summary').click()
    assert.match(await sheet.innerText(), /450 g/)
    await shot(p, 'pantry')
    await click(p, 'Tilbage')
    await option('swap').click()
    assert.match(await p.locator('.easySwap').innerText(), /Cremet tomatpasta/)
    await shot(p, 'trade')
    await click(p, 'Tilbage')
    await click(p, 'Luk')
    assert.equal((await get(p)).version, row.version + 1)
    console.log('Three distinct options, matching quantities and read-only previews passed')

    await click(p, easy)
    await option('stock').click()
    await click(p, 'Vælg til i aften')
    await synced(p)
    let saved = (await get(p)).data
    assert.deepEqual(saved.meals[date], { ...meal, recipe: 3 })
    assert.deepEqual(saved.meals[later], data.meals[later])
    assert.deepEqual(saved.pantry, data.pantry)
    assert.deepEqual(saved.bought, data.bought)
    await click(p, 'Fortryd')
    await synced(p)
    assert.deepEqual((await get(p)).data, data)
    await click(p, easy)
    await option('swap').click()
    await click(p, 'Byt de to retter')
    await synced(p)
    saved = (await get(p)).data
    assert.deepEqual(saved.meals[date], { ...meal, recipe: 40 })
    assert.deepEqual(saved.meals[later], { ...data.meals[later], recipe: 0 })
    await click(p, 'Fortryd')
    await synced(p)
    assert.deepEqual((await get(p)).data, data)
    await click(p, easy)
    await option('fast').click()
    const newDish = await sheet.locator('h3').first().innerText()
    await click(p, 'Vælg til i aften')
    await synced(p)
    await p.reload()
    await p.locator('.dishTitle').waitFor()
    assert.equal(await p.locator('.dishTitle').innerText(), newDish)
    console.log('Replacements, two-date changes, undo and persistence passed')

    const before = await get(p)
    assert.equal(
      (await send(p, before, { ...data, meals: { [date]: meal }, bought: {}, pantry: {} })).status(),
      200,
    )
    await p.setViewportSize({ width: 320, height: 667 })
    await p.reload()
    await btn(p, easy).waitFor()
    await p.addStyleTag({ content: 'html {font-size:20px}' })
    await shot(p, 'tiny')
    await click(p, easy)
    assert.equal(await option('swap').count(), 0)
    assert.equal(await option('stock').count(), 0)
    await option('few').waitFor()
    await shot(p, 'narrow')
    await option('few').click()
    await shot(p, 'narrowpreview')
    await click(p, 'Tilbage')
    await click(p, 'Luk')
    await p.setViewportSize({ width: 1240, height: 910 })
    await p.reload()
    await btn(p, easy).waitFor()
    await shot(p, 'desktop')
    await click(p, easy)
    await shot(p, 'deskoptions')
    assert.deepEqual(errors, [])
    console.log('Fallbacks, narrow display, enlarged text and desktop passed')
  } finally {
    await b.close()
  }
})().catch((err) => {
  console.error(err)
  process.exit(1)
})
