const { chromium, webkit, devices } = require('playwright')
const { register } = require('./account.cjs')
const assert = require('node:assert/strict')
const origin = process.env.URL
if (!origin?.startsWith('http://127.0.0.1:')) throw Error('Use a disposable local server')
const kit = process.argv[2] === 'webkit'
;(async () => {
  const browser = kit
    ? await webkit.launch({ executablePath: process.env.WEBKIT_EXE })
    : await chromium.launch({ executablePath: '/usr/bin/chromium' })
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
  const saved = () =>
    p.waitForFunction(() => {
      const { s, base } = JSON.parse(localStorage['nemt-v1'])
      return (
        JSON.stringify(s.meals) === JSON.stringify(base.data.meals) &&
        JSON.stringify(s.skipped) === JSON.stringify(base.data.skipped)
      )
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
  try {
    await p.goto(origin)
    await register(p)
    const initial = await state()
    const today = Object.keys(initial.meals).find((d) => initial.meals[d].recipe === 0)
    await click('Madplan')
    const card = p.locator('.today .dayBody')
    await card.click()
    await p.locator('dialog .removeDinner').scrollIntoViewIfNeeded()
    await shot('removeMenu')
    await click('Fjern fra madplan')
    await shot('removeConfirm')
    await click('Annuller')
    assert.deepEqual(await state(), initial)
    await click('Fjern fra madplan')
    await click('Fjern middag')
    assert.match(await card.innerText(), /Ingen middag/)
    await click('Fortryd')
    assert.deepEqual(await state(), initial)
    console.log('Cancel and quick undo passed')
    await click('I aften')
    await click('Ret middag')
    await shot('removeTonight')
    await click('Fjern fra madplan')
    await click('Fjern middag')
    await p.locator('.freeNight').waitFor()
    await saved()
    const remote = await (await p.request.get(origin + '/api/family')).json()
    assert(!remote.data.meals[today] && remote.data.skipped[today])
    assert.equal(Object.keys(remote.data.meals).length, 6)
    await p.reload()
    await p.locator('.freeNight').waitFor()
    await click('Dagen efter')
    await click('Dagen før')
    await p.locator('.freeNight').waitFor()
    await click('Indkøb')
    await p.locator('.list').waitFor()
    assert(!(await p.locator('.list').innerText()).toLowerCase().includes('burrata'))
    await click('Madplan')
    assert.match(await card.innerText(), /Ingen middag/)
    await card.click()
    await p.locator('dialog .pickRow .row').first().click()
    assert((await state()).meals[today] && !(await state()).skipped?.[today])
    console.log('Persistent removal, shopping and re-adding dinner passed')
    await saved()
    await p.setViewportSize({ width: 320, height: 665 })
    const sunday = p.locator('.days .day').last()
    await sunday.locator('.dayBody').click()
    await p.locator('.mealMenu summary').click()
    await click('Lås retten i madplanen')
    await click('Luk')
    await saved()
    const locked = await state()
    await sunday.locator('.dayBody').click()
    await click('Fjern fra madplan')
    await p.locator('dialog .warn').filter({ hasText: /låst/ }).waitFor()
    await shot('removeLocked')
    await click('Fjern middag')
    await saved()
    await click('Fortryd')
    await saved()
    assert.deepEqual(await state(), locked)
    assert.deepEqual(errors, [])
    console.log('Sunday removal and undo after sync passed', kit ? 'WebKit' : 'Chromium')
  } finally {
    await browser.close()
  }
})()
