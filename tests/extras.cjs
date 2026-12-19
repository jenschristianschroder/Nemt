// Use a disposable local database with mock-responses.cjs.
const { chromium, webkit, devices } = require('playwright')
const { register } = require('./account.cjs')
const assert = require('node:assert/strict')
const sharp = require('sharp')
const origin = process.env.URL
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) throw Error('Use an isolated local database')
const kit = process.argv[2] === 'webkit'
;(async () => {
  const b = kit
    ? await webkit.launch({ executablePath: process.env.WEBKIT_EXE })
    : await chromium.launch({ executablePath: '/usr/bin/chromium' })
  const p = await b.newPage({
    ...devices['iPhone 13'],
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    locale: 'da-DK',
    timezoneId: 'Europe/Copenhagen',
    colorScheme: kit ? 'dark' : 'light',
  })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(9000)
  const button = (name) => p.getByRole('button', { name, exact: true }).first()
  const click = (name) => button(name).click()
  const field = p.getByLabel('Skriv varer')
  const sheet = p.locator('dialog')
  const read = async () => await (await p.request.get(origin + '/api/family')).json()
  const sync = async () =>
    await p.waitForFunction(() => {
      const { s, base } = JSON.parse(localStorage['nemt-v1'])
      return JSON.stringify(s) === JSON.stringify(base.data)
    })
  const shot = async (label) => {
    await p.evaluate(() => document.fonts.ready)
    if (process.env.SHOTS)
      await p.screenshot({
        path: process.env.SHOTS + label + (kit ? 'wk' : 'ch') + '.png',
        animations: 'disabled',
      })
    assert(
      await p
        .locator('.quickAdd,.list,.extraReview,.repeatOffers,.shoppingVoice,dialog,.itemLine')
        .evaluateAll((nodes) => nodes.every((el) => el.clientWidth + 2 >= el.scrollWidth)),
      label + ' overflow',
    )
  }
  async function verify() {
    await button('Købt · Tandpasta').waitFor()
    await sync()
    const manual = Object.values((await read()).data.manual)
    assert.equal(manual.length, 2)
    assert.equal(manual.find((v) => v.name === 'Tandpasta').unspecified, true)
    const napkins = manual.find((v) => v.name === 'Servietter')
    assert.equal(napkins.amount, 2)
    assert.equal(napkins.unit, 'pk.')
    await click('Købt · Tandpasta')
    await sync()
    const log = Object.values((await read()).data.purchaseLog)
    assert.equal(log.length, 1)
    assert.equal(log[0].name, 'Tandpasta')
    await click('Fortryd')
    await sync()
    assert.deepEqual((await read()).data.purchaseLog, {})
    await p.locator('.itemLine').filter({ hasText: 'Tandpasta' }).locator('.line').click()
    await sheet.getByLabel('Varenavn').fill('Tandbørste')
    await click('Gem vare')
    for (const name of ['Tandbørste', 'Servietter']) {
      await p.locator('.itemLine').filter({ hasText: name }).locator('.line').click()
      await click('Fjern fra listen')
    }
    await sync()
    assert.deepEqual((await read()).data.manual, {})
  }
  try {
    await p.goto(origin)
    await register(p)
    await click('Indkøb')
    await field.waitFor()
    await shot('quick')
    await field.fill('Tandpasta\n2 pakker Servietter')
    await field.press('Enter')
    await verify()
    await field.fill('Tandpasta')
    await field.press('Enter')
    await button('Købt · Tandpasta').waitFor()
    await p.locator('.itemLine').filter({ hasText: 'Tandpasta' }).locator('.line').click()
    await click('Fjern fra listen')
    await sync()
    await p.setViewportSize({ width: 320, height: 660 })
    const photo = async () => {
      await click('Tilføj fra foto')
      await sheet.getByLabel('Billedbibliotek').setInputFiles({
        name: 'test.jpg',
        mimeType: 'image/jpeg',
        buffer: await sharp({ create: { width: 200, height: 200, channels: 3, background: '#abc' } })
          .jpeg()
          .toBuffer(),
      })
      await click('Scan foto')
      await sheet.getByText('Usikker · tjek varen').waitFor()
      assert.equal(await button('Vælg vare 2').getAttribute('aria-pressed'), 'false')
    }
    await photo()
    await shot('photoReview')
    await click('Annuller')
    assert.deepEqual((await read()).data.manual, {})
    await photo()
    await click('Vælg vare 2')
    await sheet.getByLabel('Vare 2', { exact: true }).fill('2 pakker Servietter')
    await click('Tilføj valgte (2)')
    await verify()
    await p.evaluate(() => {
      Object.defineProperty(navigator, 'mediaDevices', {
        value: { getUserMedia: async () => ({ getTracks: () => [] }) },
      })
      window.MediaRecorder = class {
        static isTypeSupported() {
          return true
        }
        constructor(stream) {
          this.stream = stream
        }
        start() {
          this.state = 'recording'
        }
        stop() {
          this.state = 'inactive'
          this.ondataavailable({ data: new Blob(['mock shopping audio']) })
          this.onstop()
        }
      }
    })
    async function voice() {
      await click('Indtal varer')
      await click('Start optagelse')
      await click('Stop optagelsen')
      await click('Send lyd til OpenAI og vis varer')
      await button('Tilføj valgte (2)').waitFor()
    }
    await voice()
    await click('Annuller')
    assert.deepEqual((await read()).data.manual, {})
    await voice()
    await shot('voiceReview')
    await click('Tilføj valgte (2)')
    await verify()
    const row = await read()
    const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Copenhagen' }).format(new Date())
    const ago = (n) => new Date(Date.parse(date) - n * 86400000).toISOString().slice(0, 10)
    const purchaseLog = {}
    for (const name of ['Tandpasta', 'Servietter'])
      for (const n of [42, 84, 126])
        purchaseLog[ago(n) + ':' + name] = { name, unit: 'stk.', entries: [[ago(n), 1]] }
    const data = { ...row.data, purchaseLog, meals: {} }
    assert.equal(
      (
        await p.request.post(origin + '/api/family', {
          headers: { origin },
          data: { action: 'save', data, id: row.id, version: row.version },
        })
      ).status(),
      200,
    )
    await p.reload()
    await click('Indkøb')
    await field.waitFor()
    assert.equal(await p.locator('.repeatOffers').count(), 0)
    async function toggle() {
      await p.locator('.controls .spread button').last().click()
      const control = sheet.getByRole('switch', { name: 'Foreslå genkøb' })
      await control.click()
      await p.waitForFunction(() => !document.querySelector('[role=switch]')?.disabled)
      await click('Luk')
    }
    await toggle()
    await p.locator('.repeatOffers').waitFor()
    await shot('repurchase')
    const offer = (name) => p.locator('.repeatOffers > div').filter({ hasText: name })
    await offer('Tandpasta').getByText('Afvis').click()
    await sync()
    assert.deepEqual((await read()).data.manual, {})
    await p.reload()
    await click('Indkøb')
    await offer('Servietter').waitFor()
    assert.equal(await offer('Tandpasta').count(), 0)
    await offer('Servietter').getByText('Tilføj').click()
    await button('Købt · Servietter').waitFor()
    await sync()
    assert.equal(await p.locator('.repeatOffers').count(), 0)
    await toggle()
    assert.equal((await read()).reorders, false)
    assert.deepEqual(errors, [])
    console.log(
      'Quick entry, review, cancel, edit, check, undo, removal and optional suggestions passed.',
    )
  } catch (e) {
    console.error(e.message.slice(0, 600), errors)
    if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + 'issue.png' })
    process.exitCode = 1
  } finally {
    await b.close()
  }
})()
