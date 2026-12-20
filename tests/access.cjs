const { register } = require('./account.cjs')
const { webkit, devices } = require('playwright')
const assert = require('node:assert/strict')
;(async () => {
  const b = await webkit.launch({ executablePath: process.env.WEBKIT_EXE })
  const p = await b.newPage({
    ...devices['iPhone SE'],
    locale: 'da-DK',
    colorScheme: 'dark',
    reducedMotion: 'reduce',
  })
  p.setDefaultTimeout(4000)
  await p.goto(process.env.URL || 'http://127.0.0.1:3111')
  await register(p)
  await p.addStyleTag({ content: 'html {font-size: 21px}' })
  for (let i = 0; i < 4; i++) {
    await p.locator('nav button').nth(i).click()
    console.log(
      'Enlarged text',
      i,
      await p
        .locator('main, nav')
        .evaluateAll((els) => els.map((el) => [el.clientWidth, el.scrollWidth])),
    )
    await p.screenshot({ path: '../scratch/large' + i + '.png' })
  }
  await p.locator('.profile').click()
  await p.getByText('Medlemmer og gæster', { exact: true }).click()
  await p.getByText('Tilføj fast gæst', { exact: true }).click()
  await p.getByLabel('Navn', { exact: true }).fill('Test')
  await p.keyboard.press('Tab')
  await p.getByRole('button', { name: 'Gem profil' }).click()
  assert((await p.locator('dialog').innerText()).includes('Test'))
  await b.close()
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
