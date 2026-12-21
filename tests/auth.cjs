const { chromium, webkit, devices } = require('playwright')
const { register, signIn, credentials } = require('./account.cjs')
const assert = require('node:assert/strict')
const origin = process.env.URL
if (!origin?.startsWith('http://127.0.0.1:')) throw Error('Use a local test database')
const kit = process.argv[2] === 'webkit'
;(async () => {
  const browser = kit
    ? await webkit.launch({ executablePath: process.env.WEBKIT_EXE })
    : await chromium.launch({ executablePath: '/usr/bin/chromium' })
  const context = await browser.newContext({
    ...devices['iPhone 13'],
    timezoneId: 'Europe/Copenhagen',
    locale: 'da-DK',
    deviceScaleFactor: 1,
    colorScheme: kit ? 'dark' : 'light',
  })
  const p = await context.newPage()
  const errors = []
  await p.exposeFunction('recordPolicyViolation', (directive) => errors.push('CSP: ' + directive))
  await p.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) =>
      window.recordPolicyViolation(event.effectiveDirective),
    )
  })
  p.on('pageerror', (err) => errors.push(err.message))
  p.setDefaultTimeout(9000)
  const click = (name) => p.getByRole('button', { name, exact: true }).first().click()
  const signedOut = async (page) => {
    await page.getByRole('heading', { name: 'Log ind' }).waitFor()
    assert.equal(await page.locator('nav,.days,.hero,.list,dialog').count(), 0)
  }
  const state = () => p.evaluate(() => JSON.parse(localStorage.getItem('nemt-v1')))
  const shot = async (name) => {
    if (process.env.SHOTS)
      await p.screenshot({
        path: process.env.SHOTS + name + (kit ? 'wk' : 'ch') + '.png',
        animations: 'disabled',
      })
  }
  try {
    const api = context.request
    const get = (path) => api.get(origin + path)
    const post = (path, data) => api.post(origin + '/api/' + path, { headers: { origin }, data })
    const root = await get('/')
    assert.match(root.headers()['cache-control'], /no-store|private/)
    assert.match(await root.text(), /Log ind/)
    for (const path of ['/api/family', '/api/goma']) assert.equal((await get(path)).status(), 401)
    for (const [path, action] of [
      ['family', 'save'],
      ['family', 'invite'],
      ['chef', 'week'],
      ['goma', 'search'],
    ]) {
      assert.equal((await post(path, { action })).status(), 401)
    }
    await p.goto(origin)
    await signedOut(p)
    assert.equal(await state(), null)
    for (const [width, height] of [
      [1440, 900],
      [390, 844],
      [320, 640],
    ]) {
      await p.setViewportSize({ width, height })
      await p.evaluate(() => document.fonts.ready)
      await shot('login' + width)
      assert(await p.locator('main').evaluate((el) => el.scrollWidth === el.clientWidth))
    }
    await signIn(p, credentials())
    await p.getByRole('alert').waitFor()
    await signedOut(p)
    const user = await register(p)
    const first = await state()
    assert.equal(first.base.handle, user.handle)
    console.log('Server guard, signed-out APIs, login form, invalid password and registration passed')
    const other = await context.newPage()
    await other.goto(origin)
    await other.locator('.hero').waitFor()
    await p.bringToFront()
    await click('Indstillinger')
    await click('Log ud')
    await signedOut(p)
    await other.bringToFront()
    await signedOut(other)
    await other.close()
    await p.bringToFront()
    await p.waitForLoadState('load')
    assert.equal(await state(), null)
    assert.equal((await get('/api/family')).status(), 401)
    // Neither a previous signed-in snapshot nor an old device-only record authorises access.
    await p.evaluate((first) => {
      first.s.suggest.a = 'privat madønske'
      localStorage['nemt-v1'] = JSON.stringify(first)
      localStorage['aftensmad-v1'] = JSON.stringify({ s: first.s })
    }, first)
    await p.reload()
    await signedOut(p)
    assert(!(await p.locator('body').innerText()).includes('privat madønske'))
    await signIn(p, user)
    await p.locator('.hero').waitFor()
    assert.equal((await state()).s.suggest.a, 'privat madønske')
    await p.waitForFunction(
      () => JSON.parse(localStorage['nemt-v1']).base.data.suggest.a === 'privat madønske',
    )
    console.log(
      'Cross-tab logout, stale local storage, login and recovery of matching pending edits passed',
    )
    if (!kit) {
      await p.evaluate(() => navigator.serviceWorker.ready.then(() => true))
      assert.equal(await p.evaluate(async () => !!(await caches.match('/'))), false)
      await context.setOffline(true)
      await p.reload({ waitUntil: 'domcontentloaded' })
      await p.getByRole('heading', { name: 'Du er offline' }).waitFor()
      assert.equal(await p.locator('nav,.hero').count(), 0)
      await context.setOffline(false)
      await p.getByRole('link', { name: 'Prøv igen' }).click()
      await p.locator('.hero').waitFor()
      console.log('New offline launch kept household data locked until revalidation')
    }
    await context.clearCookies()
    await click('Madplan')
    await p.locator('.today .dayBody').click()
    await p.getByRole('dialog').waitFor()
    await p.evaluate(() => window.dispatchEvent(new Event('online')))
    await signedOut(p)
    await register(p)
    const next = await state()
    assert.notEqual(first.base.id, next.base.id)
    assert(!next.s.suggest.a)
    await context.clearCookies()
    await p.locator('.heart').click()
    await signedOut(p)
    await p.reload()
    await signedOut(p)
    assert.deepEqual(errors, [])
    console.log(
      'Expired session during read and write, open dialog removal and account separation passed',
    )
  } catch (error) {
    await shot('auth-error')
    console.log(errors, (await p.locator('body').innerText()).slice(0, 175))
    throw error
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
