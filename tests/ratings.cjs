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
        .locator('dialog,.planRecipe,.rating,.extraOption')
        .evaluateAll((nodes) => nodes.every((el) => el.clientWidth + 2 >= el.scrollWidth)),
      name + ' overflow',
    )
  }
  async function account(id, invite = '') {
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
    await register(p, invite)
    await click(p, 'Se opskrift')
    await p.getByText('Vælg din profil for at vurdere retten').waitFor()
    await click(p, 'Luk')
    await click(p, 'Vælg din profil for at svare')
    await p.getByLabel('Min profil', { exact: true }).selectOption(id)
    await p.waitForFunction((k) => JSON.parse(localStorage['nemt-v1']).base.personId === k, id)
    return p
  }
  const up = 'Jeg kan lide retten',
    down = 'Retten er ikke noget for mig'
  try {
    const a = await account('a')
    await click(a, 'Invitér til husstanden')
    const m = await account('b', await a.locator('[readonly]').inputValue())
    for (const p of [a, m]) {
      await click(p, 'Luk')
      await click(p, 'Se opskrift')
    }
    const original = await get(a)
    await Promise.all([click(a, up), click(m, down)])
    await Promise.all([synced(a), synced(m)])
    let row = await get(a)
    assert.deepEqual(row.data.ratings[0], { a: 'up', b: 'down' })
    assert.deepEqual(row.data.meals, original.data.meals)
    assert.deepEqual(row.data.likes, original.data.likes)
    assert.equal(
      (await send(m, row, { ...row.data, ratings: { 0: { a: 'down', b: 'down' } } })).status(),
      403,
    )
    const { ratings, ...legacy } = row.data
    assert.equal((await send(m, row, legacy)).status(), 200)
    assert.deepEqual((await get(a)).data.ratings, ratings)
    await m.reload()
    await click(m, 'Se opskrift')
    assert.equal(await btn(m, down).getAttribute('aria-pressed'), 'true')
    await click(m, up)
    await synced(m)
    assert.deepEqual((await get(m)).data.ratings[0], { a: 'up', b: 'up' })
    await click(m, up)
    await synced(m)
    row = await get(m)
    assert.deepEqual(row.data.ratings[0], { a: 'up' })
    console.log('Simultaneous personal ratings, permissions, old clients, change and withdrawal passed')

    await a.reload()
    await click(a, 'Se opskrift')
    await click(a, up)
    await synced(a)
    row = await get(a)
    assert(!row.data.ratings[0])
    // Use a future week clear of sample dinners and the four-week history.
    const start = '2034-01-02',
      tomorrow = '2034-01-03'
    const today = Object.keys(row.data.meals).find((d) => row.data.meals[d].recipe === 0)
    row.data.meals[today].recipe = 5
    row.data.attendance = { [tomorrow]: { b: 'late' } }
    assert.equal((await send(m, row, row.data)).status(), 200)
    await a.reload()
    await click(a, 'Se opskrift')
    await click(a, up)
    await synced(a)
    await shot(a, 'rating')
    await click(a, 'Luk')
    await click(a, 'Madplan')
    const open = async () => {
      await a.locator('.planBtn').click()
      await click(a, 'Vælg datoer')
      await a.getByLabel('Fra', { exact: true }).fill(start)
      await a.getByLabel('Til og med', { exact: true }).fill('2034-01-08')
      await a.locator('.planFooter button').click()
      await a.locator('.extraOption').waitFor()
    }
    await open()
    const titles = () => a.locator('.planRecipe .grow > b').allTextContents()
    const initial = await titles()
    assert.equal(initial.length, 7)
    assert.equal(new Set(initial).size, 7)
    assert.equal(initial[0], 'Rød linsedahl')
    assert.match(await a.locator('.mealReason').first().innerText(), /jer/)
    assert.match(await a.locator('.planRecipe').nth(1).innerText(), /varmes op/)
    await shot(a, 'smarter')
    const extra = a.locator('.extraOption')
    await extra.click()
    assert.equal((await titles())[1], initial[0])
    assert.match(await a.locator('.planRecipe').nth(1).innerText(), /Rester fra i går/)
    await shot(a, 'batch')
    await extra.click()
    assert.deepEqual(await titles(), initial)
    await extra.click()
    await click(a, 'Skift ulåste retter')
    assert.deepEqual((await titles()).slice(0, 2), [initial[0], initial[0]])
    await click(a, 'Luk')
    assert(!(await get(a)).data.meals[start])
    await open()
    await extra.click()
    await a.setViewportSize({ width: 320, height: 667 })
    await shot(a, 'compact')
    await click(a, 'Gem madplan')
    await synced(a)
    const saved = (await get(m)).data
    assert(saved.meals[start].left && saved.meals[tomorrow].from)
    assert.equal(saved.meals[tomorrow].recipe, 5)
    assert.deepEqual(saved.ratings[5], { a: 'up' })
    assert.deepEqual(errors, [])
    console.log(
      'Explained suggestions, optional leftovers, undo, refresh, cancel and shared save passed',
    )
  } finally {
    await b.close()
  }
})().catch((err) => {
  console.error(err)
  process.exit(1)
})
