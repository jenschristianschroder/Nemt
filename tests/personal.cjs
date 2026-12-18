const { chromium, webkit, devices } = require('playwright')
const { register } = require('./account.cjs')
const assert = require('node:assert/strict')
const origin = process.env.URL
if (!origin?.startsWith('http://127.0.0.1:')) throw Error('Use an isolated local database')
const kit = process.argv[2] === 'webkit'
;(async () => {
  const b = kit
    ? await webkit.launch({ executablePath: process.env.WEBKIT_EXE })
    : await chromium.launch({ executablePath: '/usr/bin/chromium' })
  const errors = []
  const button = (p, name) => p.getByRole('button', { name, exact: true }).first()
  const click = (p, name) => button(p, name).click()
  const get = async (p) => (await p.request.get(origin + '/api/family')).json()
  const synced = (p) =>
    p.waitForFunction(() => {
      const { s, base } = JSON.parse(localStorage['nemt-v1'])
      return JSON.stringify(s) === JSON.stringify(base.data)
    })
  const reload = async (p) => {
    await p.reload()
    await p.locator('.hero').waitFor()
  }
  const shot = async (p, name) => {
    await p.evaluate(() => document.fonts.ready)
    if (process.env.SHOTS)
      await p.screenshot({
        path: process.env.SHOTS + name + (kit ? 'wk' : 'ch') + '.png',
        animations: 'disabled',
      })
    assert(
      await p
        .locator('main,nav,dialog,.replyChoices,.weekTools')
        .evaluateAll((els) => els.every((el) => el.clientWidth + 2 >= el.scrollWidth)),
      name + ' horizontal overflow',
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
    p.setDefaultTimeout(9000)
    p.on('pageerror', (err) => errors.push(err.message))
    await p.goto(origin)
    await register(p, invite)
    assert.equal(await p.locator('.quickReply').count(), 0)
    await click(p, 'Vælg din profil for at svare')
    await p.getByLabel('Min profil', { exact: true }).selectOption(id)
    await p.waitForFunction((k) => JSON.parse(localStorage['nemt-v1']).base.personId === k, id)
    await click(p, 'Luk')
    await p.locator('.quickReply').waitFor()
    return p
  }
  try {
    const a = await account('a')
    await click(a, 'Husstand og gæster')
    await a.locator('dialog input[type=time]').fill('18:15')
    await synced(a)
    await click(a, 'Invitér til husstanden')
    const invite = await a.locator('[readonly]').inputValue()
    await click(a, 'Luk')
    assert.match(await a.locator('.nightRows').innerText(), /Du laver mad · kl.\s18.15/)
    await click(a, 'Ret middag')
    await a.locator('.mealMenu button').filter({ hasText: 'Deltagere og kok' }).click()
    await a.locator('dialog input[type=time]').fill('18:45')
    await click(a, 'Gem · 3 personer')
    await click(a, 'Luk')
    await synced(a)
    const m = await account('b', invite)
    const before = await get(m)
    const day = Object.keys(before.data.meals).find((d) => before.data.meals[d].recipe === 0)
    assert.match(await m.locator('.nightRows').innerText(), /Far laver mad · kl.\s18.45/)
    assert.match(await m.locator('.nightRows').innerText(), /Du hjælper til/)
    await click(m, 'Familie')
    await m.locator('.familyDay.today .familyDate').click()
    assert.equal(await button(m, 'Mor').getAttribute('aria-pressed'), 'true')
    await m.getByPlaceholder('Fx fodbold eller fødselsdag').fill('Yoga')
    await m.locator('.eventEditor input[type=time]').first().fill('15:00')
    await m.locator('.eventEditor input[type=time]').last().fill('16:00')
    await click(m, 'Gem plan')
    await m.getByLabel('Vis aftaler for').selectOption('a')
    await click(m, 'Tilføj aftale')
    await m.getByText('Skriv en plan').click()
    assert.equal(await button(m, 'Far').getAttribute('aria-pressed'), 'true')
    assert.equal(await button(m, 'Mor').getAttribute('aria-pressed'), 'false')
    await m.getByPlaceholder('Fx fodbold eller fødselsdag').fill('Badminton')
    await click(m, 'Gem plan')
    await click(m, 'Hele familien')
    assert.equal(await m.locator('.activity').count(), 2)
    await click(m, 'Mine planer')
    assert.equal(await m.locator('.activity').count(), 1)
    await synced(m)
    await m.locator('.toast').waitFor({ state: 'hidden' })
    await m.mouse.move(0, 0)
    await shot(m, 'mine')
    await click(m, 'I aften')
    assert.match(await m.locator('.dayAgenda').innerText(), /15.00 · Yoga/)
    assert.doesNotMatch(await m.locator('.dayAgenda').innerText(), /Badminton/)
    await synced(m)
    await shot(m, 'today')
    console.log('Per-login roles, time override, preselection, agenda and filtering passed')
    await reload(a)
    await Promise.all([click(a, 'Jeg spiser hjemme'), click(m, 'Jeg spiser ude')])
    await Promise.all([synced(a), synced(m)])
    const both = await get(m)
    assert.deepEqual(both.data.attendance[day], { a: 'home', b: 'out' })
    assert.deepEqual(both.data.meals, before.data.meals)
    assert.equal(Object.keys(both.data.calendar).length, 2)
    const denied = await m.request.post(origin + '/api/family', {
      headers: { origin },
      data: {
        action: 'save',
        id: both.id,
        version: both.version,
        data: { ...both.data, attendance: { [day]: { a: 'out', b: 'out' } } },
      },
    })
    assert.equal(denied.status(), 403)
    await reload(m)
    assert.equal(await button(m, 'Jeg spiser ude').getAttribute('aria-pressed'), 'true')
    await click(m, 'Tjek ændringer')
    await shot(m, 'changes')
    assert.match(await m.locator('dialog').innerText(), /Hjælp · Aftales senere/)
    assert.match(await m.locator('dialog').innerText(), /Indkøb/)
    await click(m, 'Behold som nu')
    assert.deepEqual((await get(a)).data.meals, before.data.meals)
    await reload(a)
    await click(a, 'Tjek ændringer')
    await click(a, 'Opdatér deltagere og opgaver')
    await synced(a)
    assert.deepEqual((await get(m)).data.meals[day].people, ['a', 'c'])
    await reload(m)
    await click(m, 'Jeg kommer sent')
    await synced(m)
    await click(m, 'Jeg kan lave mad')
    await synced(m)
    assert.deepEqual((await get(a)).data.attendance[day], { a: 'home', b: 'cook' })
    await click(m, 'Tjek ændringer')
    assert.match(await m.locator('dialog').innerText(), /Madlavning · Mor/)
    await click(m, 'Opdatér deltagere og opgaver')
    await synced(m)
    assert.equal((await get(a)).data.meals[day].roles[0], 'b')
    await click(m, 'Jeg kan lave mad')
    await synced(m)
    assert.deepEqual((await get(a)).data.attendance[day], { a: 'home' })
    console.log(
      'Concurrent replies, server validation, review, confirmation and withdrawing a reply passed',
    )
    await m.setViewportSize({ width: 320, height: 667 })
    await shot(m, 'small')
    await click(m, 'Familie')
    await click(m, 'Mine planer')
    await click(m, 'Næste uge')
    assert.equal(await m.locator('.calendarReply select').count(), 7)
    await m.locator('.calendarReply select').last().selectOption('late')
    await synced(m)
    await m.locator('.calendarReply select').last().scrollIntoViewIfNeeded()
    await shot(m, 'weekend')
    await click(m, 'Hele familien')
    assert.match(await m.locator('.familyDay').last().innerText(), /Gem en portion til Mor/)
    await click(m, 'Planlæg aftensmad')
    await m
      .getByText(/Gem en portion til Mor/)
      .and(m.locator('dialog small'))
      .first()
      .waitFor()
    await shot(m, 'proposal')
    assert.equal(Object.keys((await get(m)).data.meals).length, 7)
    console.log('Sunday reply flows into the next weekly proposal without creating a meal')
    await reload(m)
    const snapshot = await get(m)
    const switched = await m.request.post(origin + '/api/family', {
      headers: { origin },
      data: { action: 'profile', handle: snapshot.handle, personId: 'c' },
    })
    assert.equal(switched.status(), 200)
    await click(m, 'Jeg spiser ude')
    await m.getByText(/Profilen er ændret/).waitFor()
    assert.deepEqual((await get(m)).data.attendance, snapshot.data.attendance)
    assert.equal(await button(m, 'Jeg spiser ude').getAttribute('aria-pressed'), 'false')
    assert.deepEqual(errors, [])
    console.log('Changing profile on another device prevented a stale reply')
  } finally {
    await b.close()
  }
})().catch((err) => {
  console.error(err)
  process.exit(1)
})
