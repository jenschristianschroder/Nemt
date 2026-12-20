const { chromium, webkit, devices } = require('playwright')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { register, signIn } = require('./account.cjs')

const origin = process.env.URL
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) throw Error('Use an isolated local database')
const kit = process.argv[2] === 'webkit'
;(async () => {
  const browser = kit
    ? await webkit.launch({ executablePath: process.env.WEBKIT_EXE })
    : await chromium.launch({ executablePath: '/usr/bin/chromium' })
  const errors = []
  async function device(width) {
    const p = await browser.newPage({
      ...devices['iPhone 13'],
      viewport: { width, height: width === 320 ? 667 : 844 },
      deviceScaleFactor: 1,
      locale: 'da-DK',
      colorScheme: width === 320 ? 'dark' : 'light',
    })
    p.on('pageerror', (e) => errors.push(e.message))
    p.setDefaultTimeout(16000)
    await p.goto(origin, { timeout: 30000 })
    return p
  }
  const click = (p, name) => p.getByRole('button', { name, exact: true }).click()
  const input = (p, name, value) => p.locator('input[name="' + name + '"]').fill(value)
  const signOut = (p) => p.getByRole('heading', { name: 'Log ind', exact: true }).waitFor()
  const settings = async (p) => {
    await click(p, 'Indstillinger')
    await click(p, 'Adgangskode og gendannelse')
  }
  const shot = async (p, name) => {
    await p.evaluate(() => document.fonts.ready)
    assert(
      await p
        .locator('dialog, main, .passwordSettings, .passwordSettings button')
        .evaluateAll((nodes) => nodes.every((el) => el.scrollWidth <= el.clientWidth + 2)),
      name + ' overflow',
    )
    if (process.env.SHOTS)
      await p.screenshot({
        path: process.env.SHOTS + name + (kit ? 'wk' : 'ch') + '.png',
        animations: 'disabled',
        fullPage: true,
        mask: [p.locator('.recoveryCode, input[name="code"]')],
      })
  }
  try {
    const a = await device(320)
    const login = await register(a)
    const original = JSON.parse(await a.evaluate(() => localStorage['nemt-v1'])).base
    await settings(a)
    await shot(a, 'passwordSettings')
    await click(a, 'Opret gendannelseskode')
    await input(a, 'current', randomUUID())
    await click(a, 'Opret gendannelseskode')
    await a.getByText('Tjek din nuværende adgangskode.').waitFor()
    await input(a, 'current', login.password)
    await click(a, 'Opret gendannelseskode')
    const code = await a.locator('.recoveryCode').innerText()
    assert(code.length > 32)
    assert(
      !(await a.evaluate(
        (value) =>
          [localStorage, sessionStorage].some((store) => JSON.stringify(store).includes(value)),
        code,
      )),
    )
    await shot(a, 'saveCode')
    await click(a, 'Jeg har gemt koden')
    await a.getByText('Din gendannelseskode er aktiv').waitFor()
    await a.reload()
    await settings(a)
    await a.getByText('Din gendannelseskode er aktiv').waitFor()
    assert.equal(await a.locator('.recoveryCode').count(), 0)

    const b = await device(390)
    await click(b, 'Glemt adgangskoden?')
    await click(b, 'Tilbage til login')
    await click(b, 'Glemt adgangskoden?')
    await shot(b, 'forgot')
    const password = randomUUID()
    await input(b, 'handle', login.handle)
    await input(b, 'code', code)
    await input(b, 'password', password)
    await input(b, 'repeat', randomUUID())
    await click(b, 'Gem ny adgangskode')
    await b.getByText('De to adgangskoder er ikke ens.').waitFor()
    await input(b, 'repeat', password)
    await click(b, 'Gem ny adgangskode')
    await signOut(b)
    await b.getByText(/Adgangskoden er ændret/).waitFor()
    assert.equal(await b.locator('input[name=code]').count(), 0)
    await a.bringToFront()
    await a.evaluate(() => window.dispatchEvent(new Event('online')))
    await signOut(a)
    assert.equal(await a.evaluate(() => localStorage.getItem('nemt-v1')), null)
    await b.bringToFront()
    await signIn(b, { ...login, password })
    await b.locator('.hero').waitFor()
    const updated = JSON.parse(await b.evaluate(() => localStorage['nemt-v1'])).base
    assert.equal(updated.recoveryEnabled, false)
    for (const key of ['accountId', 'personId', 'membershipId', 'data', 'preferences'])
      assert.deepEqual(updated[key], original[key])
    console.log(
      'Single-view code, cross-device recovery, previous device logout and profile retention passed',
    )

    await settings(b)
    await click(b, 'Skift adgangskode')
    const final = randomUUID()
    await input(b, 'current', password)
    await input(b, 'password', final)
    await input(b, 'repeat', final)
    await click(b, 'Skift adgangskode')
    await signOut(b)
    await b.getByText(/Adgangskoden er ændret/).waitFor()
    assert.equal(await b.evaluate(() => localStorage.getItem('nemt-v1')), null)
    await signIn(b, { ...login, password: final })
    await b.locator('.hero').waitFor()
    assert.deepEqual(errors, [])
    console.log('Signed-in password change and fresh login passed')
  } finally {
    await browser.close()
  }
})().catch((err) => {
  console.error(err)
  process.exit(1)
})
