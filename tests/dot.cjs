const { chromium, webkit, devices } = require('playwright')
const { start, callback } = require('./oauth-client.cjs')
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
  p.setDefaultTimeout(12000)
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
        .locator('dialog,.dotAccess,.dotSettings,.dotConsent,.coverage,.itemLine')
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
    await button('Kopiér serveradresse').scrollIntoViewIfNeeded()
    await shot('create')
    await click('Log ud')
    await p.getByRole('heading', { name: 'Log ind' }).waitFor()
    const intercepted = []
    await p.route('https://chatgpt.com/**', async (route) => {
      const url = new URL(route.request().url())
      if (url.origin + url.pathname === callback) intercepted.push(url.href)
      await route.fulfill({ contentType: 'text/html', body: '<p>Callback</p>' })
    })
    const cancel = await start()
    await p.goto(cancel.url)
    await signIn(p, user)
    await button('Tillad læseadgang').waitFor()
    await shot('consent')
    await click('Annuller')
    await p.getByText('Callback').waitFor()
    cancel.returned(intercepted.shift(), true)
    const old = await start()
    await p.goto(old.url)
    assert.equal(await p.getByText(/pakkestørrelser/).count(), 0)
    await click('Tillad læseadgang')
    await p.getByText('Callback').waitFor()
    await old.exchange(old.returned(intercepted.shift()))
    await p.goto(origin)
    await open()
    await p.getByText(/Vil du også dele indkøb/).scrollIntoViewIfNeeded()
    await shot('upgrade')
    const flow = await start('dinner:read shopping:read offline_access')
    await p.goto(flow.url)
    await p.getByText(/pakkestørrelser/).waitFor()
    await shot('combined')
    await click('Tillad læseadgang')
    await p.getByText('Callback').waitFor()
    const code = flow.returned(intercepted.shift())
    const { access_token: secret, refresh_token: refresh } = await flow.exchange(code)
    await p.goto(origin)
    await open()
    await p.getByText('Forbundet med ChatGPT').waitFor()
    assert(
      !(await p.evaluate(
        (tokens) =>
          tokens.some((token) =>
            [
              JSON.stringify(localStorage),
              JSON.stringify(sessionStorage),
              document.body.innerText,
              location.href,
            ].some((v) => v.includes(token)),
          ),
        [secret, refresh, code],
      )),
    )
    await shot('active')
    const shopping = { name: 'get_shopping_list', arguments: { start: days[5], end: days[6] } }
    const lookup = (params = { name: 'get_dinner', arguments: { date: d } }) =>
      p.request.post(origin + '/api/mcp', {
        headers: { authorization: 'Bearer ' + secret, accept: 'application/json, text/event-stream' },
        data: {
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params,
        },
      })
    const answer = await lookup()
    assert.equal(answer.status(), 200)
    const dinner = (await answer.json()).result
    assert.equal(dinner.content[0].text, text)
    const list = (await (await lookup(shopping)).json()).result.structuredContent
    assert.deepEqual(
      list.dinners.map((v) => v.date),
      days.slice(-2),
    )
    assert.equal(list.manualItemsIncluded, false)
    await click('Tjek status')
    await p.getByText('Seneste opslag').waitFor()
    assert(!(await button('Kopiér serveradresse').count()))
    await p.setViewportSize({ width: 320, height: 667 })
    await p.addStyleTag({ content: 'html {font-size:20px}' })
    await button('Afbryd adgang').scrollIntoViewIfNeeded()
    await shot('narrow')
    await click('Afbryd adgang')
    await click('Annuller')
    assert.equal((await lookup()).status(), 200)
    await click('Afbryd adgang')
    await click('Afbryd nu')
    await button('Kopiér serveradresse').waitFor()
    assert.equal((await lookup()).status(), 401)
    assert.equal((await lookup(shopping)).status(), 401)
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
    await open()
    await click('Log ud')
    await p.getByRole('heading', { name: 'Log ind' }).waitFor()
    await p.goto(list.url)
    await signIn(p, user)
    await p.getByRole('heading', { name: 'Indkøb', exact: true }).waitFor()
    await p.getByText('Uden ekstra varer').waitFor()
    assert.match(await p.locator('.coverage').innerText(), /2 middage/)
    assert.equal(await p.locator('.checkItem[aria-pressed=false]').count(), list.toBuy.length)
    for (const v of list.toBuy) {
      const row = p
        .locator('.itemLine')
        .filter({ has: p.getByRole('button', { name: 'Købt · ' + v.name, exact: true }) })
      const amount =
        v.packs > 1 && v.packSize !== 1 ? v.packs + ' × ' + v.packSize : v.packs * v.packSize
      assert.equal(await row.locator('.amount').innerText(), amount + ' ' + v.unit)
    }
    await shot('shopping')
    await p.locator('.coverage').click()
    assert.equal(await p.getByLabel('Fra', { exact: true }).inputValue(), days[5])
    assert.equal(await p.getByLabel('Til og med', { exact: true }).inputValue(), days[6])
    assert.deepEqual((await read()).data, before.data)
    assert.deepEqual(errors, [])
    console.log(
      'Sign-in, denial, consent, copy fallback, successful lookup, status, revocation and linked dinner and shopping dates through sign-in passed.',
    )
  } catch (error) {
    console.error(error.message.slice(0, 480), errors)
    process.exitCode = 1
  } finally {
    await b.close()
  }
})()
