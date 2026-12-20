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
    await click('Indstillinger')
    await click('Forbindelser')
    await p.locator('.dotSettings summary').click()
  }
  const shot = async (label) => {
    await p.evaluate(() => document.fonts.ready)
    if (process.env.SHOTS)
      await p.screenshot({
        path: process.env.SHOTS + label + (kit ? 'wk' : 'ch') + '.png',
        animations: 'disabled',
      })
    const overflow = await p
      .locator(
        'dialog,.dotAccess,.dotSettings,.dotConsent,.replyConsent,.replyAccess,.coverage,.itemLine,.dinnerAlerts,.dinnerAlerts button',
      )
      .filter({ visible: true })
      .evaluateAll((nodes) =>
        nodes
          .filter((el) => el.clientWidth + 2 < el.scrollWidth)
          .map((el) => el.className || el.tagName),
      )
    assert.deepEqual(overflow, [], label + ' overflow ' + overflow.join(', '))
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
    const user = await register(p, '', 'b')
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
    await click('Tilbage')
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
    const all = 'dinner:read shopping:read dinner:reply offline_access'
    const flow = await start(all)
    await p.goto(flow.url)
    await p.getByText(/pakkestørrelser/).waitFor()
    assert.equal(
      await p.getByRole('checkbox', { name: /Tillad mine middagssvar som Mor/ }).isChecked(),
      false,
    )
    await shot('combined')
    await click('Tillad læseadgang')
    await p.getByText('Callback').waitFor()
    const code = flow.returned(intercepted.shift())
    const { access_token: secret, refresh_token: refresh, scope } = await flow.exchange(code)
    assert.equal(scope, 'dinner:read shopping:read offline_access')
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
    const lookup = (params = { name: 'get_dinner', arguments: { date: d } }, key = secret) =>
      p.request.post(origin + '/api/mcp', {
        headers: { authorization: 'Bearer ' + key, accept: 'application/json, text/event-stream' },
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
    await p.getByText('Ingen tjek af ændringer endnu').waitFor()
    const changes = { name: 'get_dinner_changes', arguments: {} }
    const first = (await (await lookup(changes)).json()).result.structuredContent
    assert.equal(first.status, 'no_changes')
    await click('Tjek status')
    await p.getByText(/Seneste tjek af ændringer/).waitFor()
    await p.getByText('Tjek ændringer med Dot').click()
    await click('Kopiér test til Dot')
    assert.match(await copy(), /get_dinner_changes uden since/)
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
    assert.equal((await lookup(changes)).status(), 401)
    await click('Tilbage')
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
    await click('Tilbage')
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
    const now = days.find((dt) => plan[dt].recipe === 0)
    const tomorrow = new Date(Date.parse(now) + 86400000).toISOString().slice(0, 10)
    const later = new Date(Date.parse(now) + 2 * 86400000).toISOString().slice(0, 10)
    const snapshot = await read()
    const meal = structuredClone(plan[now])
    meal.roles[0] = ''
    snapshot.data.meals[tomorrow] = meal
    snapshot.data.meals[later] = { ...meal, locked: true }
    const result = await p.request.post(origin + '/api/family', {
      headers: { origin },
      data: { action: 'save', id: snapshot.id, version: snapshot.version, data: snapshot.data },
    })
    assert.equal(result.status(), 200)
    await p.goto(origin)
    await p.locator('.dinnerAlerts').waitFor()
    await p.addStyleTag({ content: 'html {font-size:20px}' })
    await shot('alert')
    await p.getByText('1 middag mere').click()
    await shot('alert-expanded')
    await p.locator('.dinnerAlerts button').last().click()
    await p.getByRole('heading', { name: 'Ret middag' }).waitFor()
    await click('Luk')
    await click('I aften')
    await p.locator('.dinnerAlerts button').first().click()
    await p.getByRole('heading', { name: 'Fordel opgaver' }).waitFor()
    await p.locator('dialog').getByRole('combobox', { name: 'Madlavning' }).selectOption('a')
    await click('Luk')
    await p.locator('.dinnerAlerts').waitFor({ state: 'hidden' })
    await p.waitForFunction(() => {
      const { s, base } = JSON.parse(localStorage['nemt-v1'])
      return JSON.stringify(s) === JSON.stringify(base.data)
    })
    const fixed = await read()
    assert.equal(fixed.data.meals[tomorrow].roles[0], 'a')
    assert.deepEqual(fixed.data.meals[later], snapshot.data.meals[later])
    assert.deepEqual(fixed.data.meals[now], plan[now])
    const selectProfile = await p.request.post(origin + '/api/family', {
      headers: { origin },
      data: { action: 'profile', personId: 'b', handle: user.handle },
    })
    assert.equal(selectProfile.status(), 200)
    const write = await start(all)
    await p.goto(write.url)
    const option = p.getByRole('checkbox', { name: /Tillad mine middagssvar som Mor/ })
    await option.waitFor()
    assert.equal(await option.isChecked(), false)
    await button('Tillad læseadgang').waitFor()
    await p.addStyleTag({ content: 'html {font-size:20px}' })
    await option.check()
    await p.locator('.replyConsent').scrollIntoViewIfNeeded()
    await shot('reply-consent')
    await click('Tillad læsning og mine svar')
    await p.getByText('Callback').waitFor()
    const enabled = await write.exchange(write.returned(intercepted.shift()))
    assert.equal(enabled.scope, all)
    const tool = async (name, args) =>
      (await (await lookup({ name, arguments: args }, enabled.access_token)).json()).result
    const args = { date: now, reply: 'out' }
    const preview = (await tool('preview_dinner_reply', args)).structuredContent
    assert.equal(preview.status, 'preview')
    assert.deepEqual((await read()).data, fixed.data)
    const saved = await tool('set_dinner_reply', { ...args, previewId: preview.previewId })
    assert.equal(saved.structuredContent.status, 'saved')
    await p.goto(saved.structuredContent.url)
    await p.locator('.hero').waitFor()
    assert.equal(await button('Jeg spiser ude').getAttribute('aria-pressed'), 'true')
    await click('Tjek ændringer')
    assert.match(await p.locator('dialog').innerText(), /3 → 2 portioner/)
    await click('Behold som nu')
    await open()
    await p.getByText('Middagssvar som Mor').click()
    await p.getByText(/Seneste svar ·/).waitFor()
    await button('Slå middagssvar fra').scrollIntoViewIfNeeded()
    await shot('reply-settings')
    await click('Slå middagssvar fra')
    await p.getByText(/Middagssvar er slået fra/).waitFor()
    assert.equal((await tool('preview_dinner_reply', args)).isError, true)
    assert.equal((await tool('get_dinner', { date: now })).structuredContent.status, 'planned')
    assert.deepEqual((await read()).data, { ...fixed.data, attendance: { [now]: { b: 'out' } } })
    console.log('Opt-in, profile, preview, reply link, review and turning off replies passed.')
    const addAccess = await start('dinner:read shopping:write offline_access')
    await p.goto(addAccess.url)
    const addOption = p.getByRole('checkbox', { name: /Tillad at tilføje varer/ })
    assert.equal(await addOption.isChecked(), false)
    await addOption.check()
    await shot('shopping-consent')
    await click('Tillad den valgte adgang')
    await p.getByText('Callback').waitFor()
    const issued = await addAccess.exchange(addAccess.returned(intercepted.shift()))
    assert.equal(issued.scope, 'dinner:read shopping:write offline_access')
    const propose = {
      name: 'preview_shopping_items',
      arguments: {
        date: now,
        items: [{ name: 'Tandpasta' }, { name: 'Servietter', amount: 2, unit: 'pk.' }],
      },
    }
    const draft = (await (await lookup(propose, issued.access_token)).json()).result.structuredContent
    const addition = {
      name: 'add_shopping_items',
      arguments: { ...propose.arguments, previewId: draft.previewId, confirmed: true },
    }
    const info = (await (await lookup(addition, issued.access_token)).json()).result.structuredContent
    await p.goto(info.url)
    await button('Købt · Tandpasta').waitFor()
    await button('Købt · Servietter').waitFor()
    await open()
    await p.getByText('Tilføj varer · Til').click()
    await click('Slå tilføjelse af varer fra')
    await p.getByText('Tilføj varer · Fra').waitFor()
    assert.equal((await (await lookup(propose, issued.access_token)).json()).result.isError, true)
    console.log(
      'Adding household items from ChatGPT, opening the linked list and turning off write access passed.',
    )
    assert.deepEqual(errors, [])
    console.log(
      'Sign-in, denial, consent, copy fallback, lookup, change check status, revocation, linked dinner and shopping dates and next-day cook review passed.',
    )
  } catch (error) {
    console.error(error.message.slice(0, 480), errors)
    process.exitCode = 1
  } finally {
    await b.close()
  }
})()
