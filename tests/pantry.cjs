// Run only against an isolated Nemt instance preloaded with mock-responses.cjs.
const { chromium, webkit, devices } = require('playwright')
const { register } = require('./account.cjs')
const assert = require('node:assert/strict')
const sharp = require('sharp')
const origin = process.env.URL
if (!origin?.startsWith('http://127.0.0.1:')) throw Error('Run only against a disposable test database')
const kit = process.argv[2] === 'webkit'

async function shelf() {
  const labels = ['Mælk', 'Æg', 'Karry', 'Røget paprika', 'Kanel', 'Tomater', 'Ris', 'Skyr']
  const rows = Array.from(
    { length: 24 },
    (_, i) =>
      '<g transform="translate(' +
      ((i % 4) * 150 + 5) +
      ' ' +
      (Math.floor(i / 4) * 144 + 15) +
      ')">' +
      '<rect width="140" height="128" rx="8" fill="#ddd"/><rect width="140" height="25" fill="#474"/>' +
      '<text x="10" y="75" font-size="16">' +
      labels[i % 8] +
      '</text></g>',
  ).join('')
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="880">' + rows + '</svg>'
  // EXIF 6 restores the sideways sensor image to portrait.
  const buffer = await sharp(Buffer.from(svg))
    .rotate(270)
    .jpeg()
    .withMetadata({ orientation: 6 })
    .toBuffer()
  return { name: 'synthetic.jpg', mimeType: 'image/jpeg', buffer }
}
;(async () => {
  const b = kit
    ? await webkit.launch({ executablePath: process.env.WEBKIT_EXE })
    : await chromium.launch({ executablePath: '/usr/bin/chromium' })
  const p = await b.newPage({
    ...devices['iPhone 13'],
    serviceWorkers: 'block',
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    locale: 'da-DK',
    timezoneId: 'Europe/Copenhagen',
    colorScheme: kit ? 'dark' : 'light',
  })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(7500)
  const button = (name) => p.getByRole('button', { name, exact: true }).first()
  const click = (name) => button(name).click()
  const synced = () =>
    p.waitForFunction(() => {
      const { s, base } = JSON.parse(localStorage['nemt-v1'])
      return JSON.stringify(s) === JSON.stringify(base.data)
    })
  const read = async () => (await (await p.request.get(origin + '/api/family')).json()).data
  const panel = p.locator('dialog')
  const shot = async (label) => {
    await p.evaluate(() => document.fonts.ready)
    if (process.env.SHOTS)
      await p.screenshot({
        path: process.env.SHOTS + label + (kit ? 'wk' : 'ch') + '.png',
        animations: 'disabled',
      })
    assert(
      await p
        .locator('dialog,.pantry,.stockRow,.stockOptions,.stockAmount,.planFooter,.barActions')
        .evaluateAll((nodes) =>
          nodes.every((el) => {
            if (el.closest('details:not([open])')) return true
            if (el.scrollWidth > el.clientWidth + 2)
              throw Error([el.className, el.clientWidth, el.scrollWidth])
            return true
          }),
        ),
      label + ' overflow',
    )
  }
  const send = async (data) => p.request.post(origin + '/api/pantry', { headers: { origin }, data })
  try {
    assert.equal((await send({})).status(), 401)
    await p.goto(origin)
    await register(p)
    const start = await read()
    assert.equal((await send({ image: 'https://example.com/image.jpg' })).status(), 400)
    const days = Object.keys(start.meals).sort(),
      w = days[0]
    await click('Indkøb')
    await shot('shopping')
    await click('Det har jeg')
    await shot('list')
    assert.match(await panel.locator('.pantry h2').first().innerText(), /Mangler/)
    await click('Rigatoni')
    await click('Olivenolie')
    await click('Gennemgå · 2')
    await shot('review')
    await click('Luk')
    assert.deepEqual(await read(), start)
    await click('Det har jeg')
    await click('Skriv')
    await panel.locator('textarea').fill('seks æg, en halv liter mælk og to dåser tomater')
    await click('Gennemgå')
    await shot('batch')
    assert.equal(await p.getByLabel('Mængde · Æg').inputValue(), '6')
    assert.equal(await p.getByLabel('Mængde · Mælk').inputValue(), '500')
    assert.equal(await p.getByLabel('Mængde · Tomater på dåse').inputValue(), '')
    await click('Færdig')
    await synced()
    const saved = await read()
    assert.deepEqual(saved.pantry, { [w + ':egg']: 6, [w + ':milk']: 500 })
    assert.equal(Object.values(saved.pantryLabels)[0].name, 'Tomater på dåse')
    assert.deepEqual(saved.bought, start.bought)
    await click('Fortryd lager')
    await synced()
    assert.deepEqual((await read()).pantry, {})
    assert.deepEqual((await read()).pantryLabels, {})
    console.log('Batch, shopping, cancel, save and undo passed')
    await click('Det har jeg')
    await click('Foto')
    const upload = async () => {
      await p.getByLabel('Billedbibliotek').setInputFiles(await shelf())
      await button('Scan foto').waitFor()
    }
    await p
      .getByLabel('Kamera')
      .setInputFiles({ name: 'bad.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('bad') })
    await panel.getByText(/Kan ikke åbne fotoet/).waitFor()
    await upload()
    await shot('photo')
    const request = p.waitForRequest('**/api/pantry')
    await click('Scan foto')
    const payload = (await request).postDataJSON()
    assert.deepEqual(Object.keys(payload), ['image'])
    const metadata = await sharp(Buffer.from(payload.image.split(',')[1], 'base64')).metadata()
    assert.equal(metadata.exif, undefined)
    assert(metadata.height > metadata.width)
    await panel.getByText('Ser ud til').waitFor()
    assert(await button('Færdig').isDisabled())
    assert.equal(await panel.locator('.stockRow [aria-pressed=true]').count(), 0)
    await shot('scan')
    await click('Karry')
    await click('Kanel')
    await click('Mælk')
    await p.getByLabel('Mængde · Karry').fill('20')
    await panel.locator('.stockGuesses summary').click()
    await click('Skyr')
    await click('Yoghurt')
    assert.equal(await button('Skyr').getAttribute('aria-pressed'), 'false')
    await click('Yoghurt')
    await shot('maybe')
    await click('Nyt foto')
    await click('Spring foto over')
    await click('Færdig')
    await synced()
    const after = await read()
    assert.deepEqual(after.pantry, { [w + ':curry']: 20 })
    assert.deepEqual(
      Object.values(after.pantryLabels)
        .map((x) => x.name)
        .sort(),
      ['Kanel', 'Mælk'],
    )
    assert.deepEqual(after.bought, start.bought)
    assert.deepEqual(after.meals, start.meals)
    assert(!JSON.stringify(after).includes('data:image'))
    await p.reload()
    await click('Indkøb')
    await click('Det har jeg')
    await p.locator('[type=search]').fill('Kanel')
    await button('Kanel').waitFor()
    await click('Luk')
    console.log(
      'Synthetic shelf, rotation, stripped metadata, decode fallback, optional guesses and persistence passed',
    )
    for (const action of ['Spring foto over', 'Luk']) {
      await click('Det har jeg')
      await click('Foto')
      await upload()
      // Imitate a response already in flight, even when abort() cannot stop delivery.
      await p.evaluate((failed) => {
        const original = window.fetch
        window.fetch = (url, options) => {
          if (url !== '/api/pantry') return original(url, options)
          window.fetch = original
          return new Promise((resolve) => {
            window.deliver = () =>
              resolve(Response.json({ likely: ['Æg'], maybe: [] }, { status: failed ? 503 : 200 }))
          })
        }
      }, action === 'Luk')
      await click('Scan foto')
      await panel.getByText('Leder efter varer …').waitFor()
      await click(action)
      await p.evaluate(() => window.deliver())
      await p.waitForTimeout(300)
      assert.equal(await panel.count(), action === 'Luk' ? 0 : 1)
      assert.equal(await p.locator('.pantry [role=alert], .stockRow').count(), 0)
      if (action !== 'Luk') await click('Luk')
      assert.deepEqual(await read(), after)
    }
    await click('Det har jeg')
    await click('På lager · 3')
    await click('Karry')
    await click('Gennemgå · 1')
    await p.getByLabel('Opdater Karry').selectOption('add')
    await p.getByLabel('Mængde · Karry').fill('2,5')
    await click('Færdig')
    await synced()
    assert.equal((await read()).pantry[w + ':curry'], 22.5)
    await click('Fortryd lager')
    await synced()
    assert.deepEqual(await read(), after)
    await p.setViewportSize({ width: 320, height: 667 })
    await p.addStyleTag({ content: 'html {font-size:20px}' })
    await shot('tinyshop')
    await click('Det har jeg')
    await shot('tinylist')
    await click('Foto')
    await shot('tinyphoto')
    await upload()
    await click('Scan foto')
    await click('Røget paprika')
    await click('Karry')
    await shot('tinyreview')
    await click('Luk')
    await p.setViewportSize({ width: 1240, height: 900 })
    await click('Det har jeg')
    await shot('desktop')
    await click('Luk')
    await p.locator('.coverage').click()
    const mon = new Date(Date.parse(w) + 7 * 86400000).toISOString().slice(0, 10)
    await p.getByLabel('Fra', { exact: true }).fill(days[6])
    await p.getByLabel('Til og med', { exact: true }).fill(mon)
    await click('Vis indkøb · 1 middag')
    await click('Det har jeg')
    await p.locator('.pantryWeek select').selectOption(mon)
    await click('Mælk')
    await click('Gennemgå · 1')
    await p.getByLabel('Mængde · Mælk').fill('1000')
    await click('Færdig')
    await synced()
    assert.deepEqual((await read()).pantry, { ...after.pantry, [mon + ':milk']: 1000 })
    assert.deepEqual((await read()).bought, after.bought)
    assert.deepEqual(errors, [])
    console.log('Skip and close during scan, large text, narrow screen and desktop passed')
  } catch (error) {
    console.error(error, errors, (await panel.allInnerTexts()).join('').slice(0, 320))
    process.exitCode = 1
  } finally {
    await b.close()
  }
})()
