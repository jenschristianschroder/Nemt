const { chromium, webkit, devices } = require('playwright')
const { register, signIn } = require('./account.cjs')
const assert = require('node:assert/strict')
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
  p.on('pageerror', (err) => errors.push(err.message))
  p.setDefaultTimeout(7500)
  const button = (name) => p.getByRole('button', { name, exact: true }).first()
  const click = (name) => button(name).click()
  const copy = () => p.evaluate(() => window.copied)
  const open = async () => {
    await click('Husstand og gæster')
    await p.locator('.dotSettings summary').click()
  }
  const shot = async (label) => {
    await p.evaluate(() => document.fonts.ready)
    if (process.env.SHOTS)
      await p.screenshot({
        path: process.env.SHOTS + label + (kit ? 'wk' : 'ch') + '.png',
        animations: 'disabled',
      })
    assert(
      await p
        .locator('dialog,.dotAccess,.dotSettings')
        .evaluateAll((nodes) => nodes.every((el) => el.clientWidth + 2 >= el.scrollWidth)),
      label + ' overflow',
    )
  }
  const read = async () => await (await p.request.get(origin + '/api/family')).json()
  try {
    await p.addInitScript(() =>
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async (text) => {
            if (window.blocked) throw Error()
            window.copied = text
          },
        },
      }),
    )
    await p.goto(origin)
    const user = await register(p)
    const before = await read()
    const plan = before.data.meals
    const days = Object.keys(plan).sort()
    const d = days.find((date) => plan[date].recipe !== 0)
    await open()
    await p.getByLabel('Middag', { exact: true }).fill(d)
    await click('Kopiér middagsplan')
    const link = origin + '/?middag=' + d
    const text = await copy()
    assert(text.endsWith(link))
    await click('Kopiér serveradresse')
    assert.equal(await copy(), origin + '/api/mcp')
    await button('Opret nøgle').scrollIntoViewIfNeeded()
    await shot('create')
    await click('Opret nøgle')
    await click('Kopiér nøgle')
    const secret = await copy()
    assert(secret.startsWith('nemt_dinner_'))
    assert(
      !(await p.evaluate(
        (token) =>
          [
            JSON.stringify(localStorage),
            JSON.stringify(sessionStorage),
            document.body.innerText,
            location.href,
          ].some((v) => v.includes(token)),
        secret,
      )),
    )
    await shot('active')
    const lookup = () =>
      p.request.post(origin + '/api/mcp', {
        headers: { authorization: 'Bearer ' + secret, accept: 'application/json, text/event-stream' },
        data: {
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: 'get_dinner', arguments: { date: d } },
        },
      })
    const answer = await lookup()
    assert.equal(answer.status(), 200)
    const dinner = (await answer.json()).result
    assert.equal(dinner.content[0].text, text)
    await click('Tjek status')
    await p.getByText('Seneste opslag').waitFor()
    assert(!(await button('Kopiér nøgle').count()))
    await p.setViewportSize({ width: 320, height: 667 })
    await p.addStyleTag({ content: 'html {font-size:20px}' })
    await button('Afbryd adgang').scrollIntoViewIfNeeded()
    await shot('narrow')
    await click('Afbryd adgang')
    await click('Annuller')
    assert.equal((await lookup()).status(), 200)
    await click('Afbryd adgang')
    await click('Afbryd nu')
    await button('Opret nøgle').waitFor()
    assert.equal((await lookup()).status(), 401)
    await click('Log ud')
    await p.getByRole('heading', { name: 'Log ind' }).waitFor()
    await p.goto(link)
    await signIn(p, user)
    await p.locator('.hero').waitFor()
    assert.equal(await p.locator('.dishTitle').innerText(), dinner.structuredContent.dish)
    await click('Ret middag')
    await p.locator('.mealMenu summary').click()
    await p.evaluate(() => (window.blocked = true))
    await click('Kopiér middagsplan')
    assert.equal(await p.locator('.dotCopy').inputValue(), text)
    await click('Luk')
    assert.deepEqual((await read()).data, before.data)
    assert.deepEqual(errors, [])
    console.log(
      'Private key setup, copy fallback, successful lookup, status, revocation and linked date through sign-in passed.',
    )
  } catch (error) {
    console.error(error.message.slice(0, 480), errors)
    process.exitCode = 1
  } finally {
    await b.close()
  }
})()
