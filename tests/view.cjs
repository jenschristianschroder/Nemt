const { register } = require('./account.cjs')
const { chromium, webkit } = require('playwright')
;(async () => {
  const b =
    process.argv[2] === 'webkit'
      ? await webkit.launch({ executablePath: process.env.WEBKIT_EXE })
      : await chromium.launch({ executablePath: '/usr/bin/chromium' })
  const p = await b.newPage({ locale: 'da-DK', timezoneId: 'Europe/Copenhagen' })
  p.on('pageerror', console.log)
  p.on('console', (msg) => {
    if (msg.type() === 'error') console.log(msg.text().slice(0, 200))
  })
  p.setDefaultTimeout(4500)
  await p.goto(process.env.URL || 'http://127.0.0.1:3111')
  await register(p)
  await p.evaluate(() => document.fonts.ready)
  for (const width of [1440, 390, 320, 820]) {
    await p.setViewportSize({ width, height: width === 320 ? 640 : width === 390 ? 844 : 935 })
    for (let i = 0; i < 3; i++) {
      await p.locator('nav button').nth(i).click()
      await p.waitForTimeout(140)
      console.log(
        width,
        i,
        await p.locator('main').evaluate((el) => [el.clientWidth, el.scrollWidth, el.scrollHeight]),
      )
      await p.screenshot({ path: '../scratch/s' + width + '-' + i + '.png' })
    }
  }
  await b.close()
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
