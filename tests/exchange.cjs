const { chromium, webkit, devices } = require('playwright')
const { register } = require('./account.cjs')
const assert = require('node:assert/strict')
const origin = process.env.URL
if (!origin?.startsWith('http://127.0.0.1:')) throw Error('Run with a disposable local server')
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
  p.setDefaultTimeout(6000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  const cards = p.locator('.days .day')
  const grip = (i) => cards.nth(i).locator('.exchangeGrip')
  const body = (i) => cards.nth(i).locator('.dayBody')
  const state = () => p.evaluate(() => JSON.parse(localStorage['nemt-v1']).s)
  const click = (name) => p.getByRole('button', { name, exact: true }).first().click()
  async function shot(name) {
    if (process.env.SHOTS)
      await p.screenshot({
        path: process.env.SHOTS + name + (kit ? 'wk' : 'ch') + '.png',
        animations: 'disabled',
      })
    assert.deepEqual(
      await p
        .locator('main,nav,dialog,.day')
        .evaluateAll((els) =>
          els.filter((el) => el.scrollWidth > el.clientWidth + 2).map((el) => el.className),
        ),
      [],
      name + ' overflow',
    )
  }
  async function center(locator) {
    const r = await locator.boundingBox()
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }
  }
  try {
    await p.goto(origin)
    await register(p)
    await click('Madplan')
    await cards.last().waitFor()
    const initial = await state()
    const dates = await cards.evaluateAll((list) => list.map((v) => v.dataset.mealDate))
    const [mon, tue, wed, thu] = dates
    const exchanged = async (a = tue, b = thu) => {
      const latest = await state()
      assert.equal(latest.meals[a].recipe, initial.meals[b].recipe)
      assert.equal(latest.meals[b].recipe, initial.meals[a].recipe)
      assert.deepEqual(latest.meals[wed], initial.meals[wed])
      assert.equal(await p.locator('dialog').count(), 0)
    }
    const checkUndo = async () => {
      await click('Fortryd')
      assert.deepEqual(await state(), initial)
    }
    await shot('swapweek')
    await grip(1).tap()
    await p.locator('.exchangeOptions').waitFor()
    await shot('swapoptions')
    await p.locator('.exchangeOptions button').filter({ hasText: 'Torsdag' }).tap()
    await exchanged()
    await checkUndo()
    console.log('Tap and undo passed')
    await p.locator('main').evaluate((el) => (el.scrollTop = 155))
    const a = await center(grip(1)),
      b = await center(body(3))
    if (!kit) {
      const client = await p.context().newCDPSession(p)
      const touch = async (type, pt) =>
        client.send('Input.dispatchTouchEvent', { type, touchPoints: pt ? [pt] : [] })
      await touch('touchStart', a)
      await touch('touchMove', { x: a.x, y: a.y + 20 })
      await touch('touchMove', b)
      await p.locator('.day.dropHere').waitFor()
      await shot('swapdrag')
      await touch('touchEnd')
      await exchanged()
      await checkUndo()
      console.log('Touch drag passed')
      await touch('touchStart', a)
      await touch('touchMove', b)
      await touch('touchCancel')
      await p.locator('.exchangeGhost').waitFor({ state: 'hidden' })
      assert.deepEqual(await state(), initial)
      await p.waitForFunction(() => !document.querySelector('main > .container > .hint'))
      await p.locator('main').evaluate((el) => (el.scrollTop = 0))
      const edge = (await p.locator('.planBtn').boundingBox()).y - 10
      await touch('touchStart', await center(grip(0)))
      await touch('touchMove', { x: 190, y: edge })
      await p.waitForFunction(
        (y) => document.querySelector('.day:last-child').getBoundingClientRect().bottom < y,
        edge,
      )
      await touch('touchMove', await center(body(6)))
      await touch('touchEnd')
      await exchanged(mon, dates[6])
      await checkUndo()
      console.log('Monday to Sunday auto-scroll passed')
    }
    await p.setViewportSize({ width: 320, height: 650 })
    await shot('swapnarrow')
    await p.setViewportSize({ width: 1280, height: 860 })
    await p.locator('main').evaluate((el) => (el.scrollTop = 0))
    await p.waitForTimeout(500)
    await shot('swapdesktop')
    await body(3).click()
    await p.locator('.mealMenu summary').click()
    await click('Lås retten i madplanen')
    await click('Luk')
    await body(1).dragTo(body(3))
    await p.getByText('Torsdag · Lås retten op først').waitFor()
    assert.equal((await state()).meals[tue].recipe, initial.meals[tue].recipe)
    await body(3).click()
    await p.locator('.mealMenu summary').click()
    await click('Lås retten i madplanen')
    await click('Luk')
    const src = await center(body(1)),
      dest = await center(body(3))
    await p.mouse.move(src.x, src.y)
    await p.mouse.down()
    await p.mouse.move(dest.x, dest.y, { steps: 7 })
    await p.locator('.dropHere').waitFor()
    await p.keyboard.press('Escape')
    await p.mouse.up()
    assert.deepEqual(await state(), initial)
    assert.equal(await p.locator('dialog').count(), 0)
    await body(1).dragTo(body(3))
    await exchanged()
    await p.waitForFunction(() => {
      const { s, base } = JSON.parse(localStorage['nemt-v1'])
      return Object.entries(s.meals).every(([d, m]) => base.data.meals[d].recipe === m.recipe)
    })
    await p.reload()
    await click('Madplan')
    await exchanged()
    console.log('Locked day, Escape, drag and server persistence passed')
    await body(1).focus()
    await p.keyboard.press('Enter')
    await click('Byt med en anden dag')
    const target = p.locator('.exchangeOptions button').filter({ hasText: 'Torsdag' })
    await target.focus()
    await p.keyboard.press('Enter')
    assert.deepEqual(await state(), initial)
    await click('I aften')
    await click('Ret middag')
    await click('Byt med en anden dag')
    const tonight = await p.locator('.exchangeSummary').innerText()
    assert(tonight.includes('Cremet tomatpasta'))
    await p.locator('dialog').getByRole('button', { name: 'Næste uge' }).click()
    await p.getByText(/Ingen andre planlagte retter/).waitFor()
    await p.locator('dialog').getByRole('button', { name: 'Forrige uge' }).click()
    await p.locator('.exchangeOptions button').first().click()
    await p.locator('.exchangeToast').waitFor()
    await checkUndo()
    assert.deepEqual(errors, [])
    console.log('Keyboard and I aften passed', kit ? 'WebKit' : 'Chromium')
  } catch (err) {
    console.log(errors, (await p.locator('body').innerText()).slice(-630))
    if (process.env.SHOTS)
      await p.screenshot({ path: process.env.SHOTS + 'swapfailure' + (kit ? 'wk' : 'ch') + '.png' })
    throw err
  } finally {
    await browser.close()
  }
})()
