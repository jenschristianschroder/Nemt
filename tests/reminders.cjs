// The browser permission prompt and PushManager are stubbed on loopback only.
// Use tests/mock-reminders.cjs in the server process.
const { chromium, webkit, devices } = require('playwright')
const { register } = require('./account.cjs')
const assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { generateVAPIDKeys } = require('web-push')
const origin = process.env.URL
assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(origin))
const kit = process.argv[2] === 'webkit'
;(async () => {
  const browser = kit
    ? await webkit.launch({ executablePath: process.env.WEBKIT_EXE })
    : await chromium.launch({ executablePath: '/usr/bin/chromium' })
  const errors = []
  const p = await browser.newPage({
    ...devices['iPhone 13'],
    viewport: kit ? { width: 320, height: 667 } : { width: 390, height: 844 },
    deviceScaleFactor: 1,
    locale: 'da-DK',
    timezoneId: 'Europe/Copenhagen',
    colorScheme: kit ? 'dark' : 'light',
  })
  p.on('pageerror', (err) => errors.push(err.message))
  p.setDefaultTimeout(18000)
  const click = (name) => p.getByRole('button', { name, exact: true }).click()
  const toggle = (name) => p.getByRole('switch', { name, exact: true })
  const open = async () => {
    await click('Indstillinger')
    await click('Mine indstillinger')
    await click('Påmindelser')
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
        .locator('dialog,.accountSettings,.reminderSettings,.pushDevice')
        .evaluateAll((nodes) => nodes.every((el) => el.clientWidth + 1 >= el.scrollWidth)),
      label + ' overflow',
    )
  }
  const prefs = () => p.evaluate(() => JSON.parse(localStorage['nemt-v1']).base.preferences.reminders)
  try {
    if (!kit)
      await p.addInitScript(
        (sub) => {
          let subscribed = false
          window.prompts = 0
          Object.defineProperty(navigator, 'standalone', { value: true })
          Object.defineProperty(window, 'Notification', {
            value: {
              permission: 'default',
              requestPermission: async () => {
                window.prompts++
                Notification.permission = 'granted'
                return 'granted'
              },
            },
          })
          const sample = {
            ...sub,
            toJSON: () => sub,
            unsubscribe: async () => {
              subscribed = false
              return true
            },
          }
          PushManager.prototype.subscribe = async (options) => {
            if (!options.userVisibleOnly || !options.applicationServerKey)
              throw Error('Missing subscription options')
            subscribed = true
            return sample
          }
          PushManager.prototype.getSubscription = async () => (subscribed ? sample : null)
        },
        {
          endpoint: 'https://web.push.apple.com/' + randomUUID(),
          keys: { auth: randomBytes(16).toString('base64url'), p256dh: generateVAPIDKeys().publicKey },
        },
      )
    await p.goto(origin, { timeout: 35000 })
    await register(p)
    await open()
    if (kit) await p.getByText(/Kræver iOS/).waitFor()
    else await p.getByText('Slå push til', { exact: true }).waitFor()
    await shot('reminders')
    assert.equal(await prefs(), undefined)
    assert.equal(await toggle('Jeg laver mad').getAttribute('aria-checked'), 'false')
    assert.equal(await toggle('Skjul detaljer på låseskærmen').getAttribute('aria-checked'), 'true')
    await toggle('Jeg laver mad').click()
    await p.getByRole('combobox', { name: 'Varsel før start' }).selectOption('30')
    await toggle('Jeg mangler at svare').click()
    await p.getByRole('combobox', { name: 'Mind mig om at svare kl.' }).selectOption('20:00')
    await toggle('Manglende indkøb').click()
    await p.getByRole('combobox', { name: 'Tjek indkøb kl.' }).selectOption('14:30')
    await toggle('Hjælp og opvask').click()
    await toggle('Ændringer i madplanen').click()
    await p.getByRole('combobox', { name: 'Fra', exact: true }).selectOption('22:00')
    await p.waitForFunction(
      () => JSON.parse(localStorage['nemt-v1']).base.preferences.reminders.quietFrom === '22:00',
    )
    const saved = await prefs()
    assert(
      saved.cooking && saved.changes && saved.reply && saved.shopping && saved.tasks && saved.discreet,
    )
    assert.equal(saved.shopAt, '14:30')
    assert.equal(saved.lead, 30)
    assert.equal(saved.replyAt, '20:00')
    await shot('times')
    if (!kit) {
      assert.equal(await p.evaluate(() => window.prompts), 0)
      await click('Slå push til')
      await click('Send testnotifikation')
      await p.getByText(/Testen er sendt/).waitFor()
      await shot('enabled')
      assert.equal(await p.evaluate(() => window.prompts), 1)
      await click('Slå push fra på denne enhed')
      await p.getByText('Slå push til', { exact: true }).waitFor()
    }
    await click('Mine indstillinger')
    await click('Luk')
    await p.reload()
    await open()
    assert.deepEqual(await prefs(), saved)
    await click('Luk')
    const day = await p.evaluate(() =>
      new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Copenhagen' }).format(new Date()),
    )
    await p.clock.setFixedTime(new Date(day + 'T13:45:00Z'))
    await p.locator('.personalAlerts').getByText('Indkøb til i aften').click()
    await p.locator('.checkItem').first().waitFor()
    assert.deepEqual(errors, [])
    console.log(
      kit
        ? 'Narrow WebKit and iPhone installation instructions passed'
        : 'Chromium consent, test notification and opt-out passed',
    )
    console.log('All reminder options, timing and quiet hours persisted')
  } catch (e) {
    console.error(
      errors,
      (
        await p
          .locator('dialog')
          .innerText({ timeout: 2000 })
          .catch(() => '')
      ).slice(0, 320),
    )
    throw e
  } finally {
    await browser.close()
  }
})().catch((err) => {
  console.error(err)
  process.exit(1)
})
