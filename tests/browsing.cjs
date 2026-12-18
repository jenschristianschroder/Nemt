const { chromium, webkit, devices } = require('playwright')
const { register } = require('./account.cjs')
const assert = require('node:assert/strict')
const origin = process.env.URL
if (!origin?.startsWith('http://127.0.0.1:')) throw Error('Use an isolated local test database')
const kit = process.argv[2] === 'webkit'

;(async () => {
  const browser = kit
    ? await webkit.launch({ executablePath: process.env.WEBKIT_EXE })
    : await chromium.launch({ executablePath: '/usr/bin/chromium' })
  try {
    const p = await browser.newPage({
      ...devices['iPhone 13'],
      deviceScaleFactor: 1,
      locale: 'da-DK',
      timezoneId: 'Europe/Copenhagen',
      colorScheme: kit ? 'dark' : 'light',
    })
    p.setDefaultTimeout(7500)
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    const click = (name) => p.getByRole('button', { name, exact: true }).click()
    const state = () => p.evaluate(() => JSON.parse(localStorage['nemt-v1']).s)
    const snapshot = async () => (await p.request.get(origin + '/api/family')).json()
    const synced = () =>
      p.waitForFunction(() => {
        const { s, base } = JSON.parse(localStorage['nemt-v1'])
        return JSON.stringify(s.meals) === JSON.stringify(base.data.meals)
      })
    const shot = async (name) => {
      if (process.env.SHOTS)
        await p.screenshot({
          path: process.env.SHOTS + name + (kit ? 'wk' : 'ch') + '.png',
          animations: 'disabled',
        })
      assert(
        await p
          .locator('main,nav,dialog')
          .evaluateAll((els) => els.every((e) => e.clientWidth + 2 >= e.scrollWidth)),
      )
    }
    const prep = async () => {
      await click('Flere valg')
      await click('Ugens forberedelse')
    }
    const closePrep = async () => {
      await click('Tilbage')
      await click('Luk')
    }
    const rows = p.locator('dialog .prepList')
    await p.goto(origin)
    await register(p)
    const initial = await state()
    const before = await snapshot()
    const week = Object.keys(initial.meals).sort()
    const today = week.findIndex((date) => initial.meals[date].recipe === 0)
    assert(today >= 0)
    for (let i = today; i < 7; i++) await click('Dagen efter')
    assert.deepEqual(Object.keys((await state()).meals).sort(), week, 'Browsing added a dinner')
    await p.locator('.freeNight').waitFor()
    assert.equal(await p.locator('.hero').count(), 0)
    await shot('empty')
    await click('Tilføj en ret')
    await p.locator('.pickRow').first().waitFor()
    await click('Luk')
    await click('Dagen før')
    await p.locator('.hero').waitFor()
    await click('Dagen efter')
    await click('Indkøb')
    await p.locator('.coverage').waitFor()
    assert.match(await p.locator('.coverage').innerText(), /0 middage/)
    assert.equal(await p.locator('.itemLine').count(), 0)
    await click('Madplan')
    const newWeek = await p
      .locator('.day')
      .evaluateAll((cards) => cards.map((el) => el.dataset.mealDate))
    assert.equal(newWeek.length, 7)
    assert(week[6] < newWeek[0])
    await prep()
    await p.getByText('Ingen middage planlagt i denne uge.', { exact: true }).waitFor()
    assert.equal(await rows.count(), 0)
    await closePrep()
    assert.deepEqual(await state(), initial)
    assert.equal((await snapshot()).version, before.version)
    console.log('Date browsing and cancelling leave shared meals and shopping unchanged')

    await click('Forrige uge')
    await prep()
    assert.equal(await rows.count(), 7)
    const names = ['Mandag', 'Tirsdag', 'Onsdag', 'Torsdag', 'Fredag', 'Lørdag', 'Søndag']
    for (const [i, name] of names.entries()) assert((await rows.nth(i).innerText()).includes(name))
    await shot('week')
    await p.setViewportSize({ width: 320, height: 665 })
    const sunday = rows.last()
    await sunday.locator('summary').click()
    const task = sunday.locator('.task').first()
    await p.waitForFunction(() => {
      const task = document.querySelector('dialog details[open] .task')
      return task && task.getBoundingClientRect().bottom <= window.innerHeight
    })
    await task.click()
    const label = (await task.innerText()).trim()
    assert.equal(await task.getAttribute('aria-pressed'), 'true')
    await shot('sunday')
    await synced()
    const remote = (await snapshot()).data
    assert.deepEqual(remote.meals[week[6]].prep, [label])
    for (const date of week.slice(0, 6)) assert.deepEqual(remote.meals[date], initial.meals[date])
    await sunday.getByRole('button', { name: 'Vis middagen' }).click()
    await p.locator('main .prepList summary').click()
    const sameTask = p.locator('main .prepList .task').first()
    assert.equal((await sameTask.innerText()).trim(), label)
    assert.equal(await sameTask.getAttribute('aria-pressed'), 'true')
    await sameTask.click()
    await synced()
    assert.deepEqual((await snapshot()).data.meals, initial.meals)
    console.log('Monday through Sunday preparation and the daily checklist stay in sync')

    await click('Dagen efter')
    await click('Tilføj en ret')
    await p.locator('dialog .pickRow .row').first().click()
    await p.locator('.hero').waitFor()
    await synced()
    const added = await snapshot()
    assert.deepEqual(Object.keys(added.data.meals).sort(), [...week, newWeek[0]])
    assert.deepEqual(added.data.feedback, initial.feedback)
    await click('Indkøb')
    await p.locator('.itemLine').first().waitFor()
    assert.match(await p.locator('.coverage').innerText(), /1 middag/)
    await click('Madplan')
    await prep()
    assert.equal(await rows.count(), 1)
    assert.match(await rows.first().innerText(), /Mandag/)
    await closePrep()
    await p.locator('.dayBody').first().click()
    await click('Fjern fra madplan')
    await click('Fjern middag')
    await synced()
    await prep()
    assert.equal(await rows.count(), 0)
    await closePrep()
    await p.reload()
    for (let i = today; i >= 0; i--) await click('Dagen før')
    await p.locator('.freeNight').waitFor()
    const restored = await state()
    assert.deepEqual(restored.meals, initial.meals)
    assert(restored.skipped[newWeek[0]])
    console.log('Explicit selection, removal, reload and backward navigation passed')

    // A brand new week can start with no dinner and no explicit skip for today.
    const { id, version, data } = await snapshot()
    delete data.meals[week[today]]
    const result = await p.request.post(origin + '/api/family', {
      headers: { origin },
      data: { action: 'save', id, version, data },
    })
    assert.equal(result.status(), 200)
    await p.reload()
    await p.locator('.freeNight').waitFor()
    assert.equal(await p.locator('main .hero').count(), 0)
    assert.equal(await p.locator('.freeNight p').count(), 0)
    await click('Madplan')
    await prep()
    assert.equal(await rows.count(), 6)
    assert(!(await rows.allInnerTexts()).some((label) => label.startsWith(names[today])))
    assert.deepEqual((await state()).meals, data.meals)
    assert.deepEqual(errors, [])
    console.log('Unplanned today stays empty and the other six dinners remain in weekly prep')
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
