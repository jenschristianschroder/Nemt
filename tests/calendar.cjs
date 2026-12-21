const { chromium, webkit, devices } = require('playwright')
const { register } = require('./account.cjs')
const assert = require('node:assert/strict')
const origin = process.env.URL
if (!origin?.startsWith('http://127.0.0.1:') || !process.env.MOCK_RESPONSES)
  throw Error('Use the local mock server')
const kit = process.argv[2] === 'webkit'
;(async () => {
  const b = kit
    ? await webkit.launch({ executablePath: process.env.WEBKIT_EXE })
    : await chromium.launch({ executablePath: '/usr/bin/chromium' })
  const p = await b.newPage({
    ...devices['iPhone 13'],
    timezoneId: 'Europe/Copenhagen',
    locale: 'da-DK',
    deviceScaleFactor: 1,
    colorScheme: kit ? 'dark' : 'light',
  })
  p.setDefaultTimeout(7000)
  const errors = []
  await p.exposeFunction('recordPolicyViolation', (directive) => errors.push('CSP: ' + directive))
  await p.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) =>
      window.recordPolicyViolation(event.effectiveDirective),
    )
  })
  p.on('pageerror', (e) => errors.push(e.message))
  const state = () => p.evaluate(() => JSON.parse(localStorage['nemt-v1']).s)
  const click = (name) => p.getByRole('button', { name, exact: true }).first().click()
  const sheet = p.locator('dialog')
  const press = (name) => sheet.getByRole('button', { name, exact: true }).first().click()
  const shot = async (name) => {
    if (process.env.SHOTS)
      await p.screenshot({
        path: process.env.SHOTS + name + (kit ? 'wk' : 'ch') + '.png',
        animations: 'disabled',
      })
    assert(
      await p
        .locator('main,nav,dialog')
        .evaluateAll((areas) => areas.every((a) => a.scrollWidth <= a.clientWidth + 2)),
      name + ' overflow',
    )
  }
  const post = (path, data) => p.request.post(origin + '/api/' + path, { headers: { origin }, data })
  try {
    for (const path of ['calendar', 'calendar-feed']) assert.equal((await post(path, {})).status(), 401)
    await p.goto(origin)
    await register(p)
    await click('Familie')
    await click('Næste uge')
    assert.equal(await p.locator('.familyDay').count(), 7)
    await click('Tilføj plan lørdag')
    await press('Spiser ude')
    assert.equal(
      await sheet.getByRole('button', { name: 'Far', exact: true }).getAttribute('aria-pressed'),
      'true',
    )
    await sheet.getByText(/Gentag hver uge/).click()
    await shot('editor')
    await press('Gem plan')
    await p.locator('.activity').first().waitFor()
    await click('Tilføj aftale')
    await shot('methods')
    await sheet.getByText('Importér fil').click()
    await sheet.locator('input[type=file]').setInputFiles({
      name: 'kalender.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(
        'Dato;Person;Aktivitet;Start;Slut;Aftensmad\nOnsdag;Mor;Yoga;18:00;19:00;sent\nFredag;Datter;Biograf;16:00;21:00;ude',
      ),
    })
    await press('Vis forslag')
    await press('Gem 2 planer')
    const image = await p.screenshot()
    await p
      .locator('.photoShortcut input')
      .setInputFiles({ name: 'foto.png', mimeType: 'image/png', buffer: image })
    await press('Læs med OpenAI')
    await sheet.getByText('Tjek navnet').waitFor()
    await shot('review')
    await press('Gem 1 plan')
    await p.locator('.activity').nth(3).waitFor()
    await p.waitForTimeout(2300)
    await shot('family')
    const events = Object.values((await state()).calendar)
    assert.equal(events.length, 4)
    assert(!events.some((e) => e.title === 'Uklar aftale'))
    const sat = events.find((e) => e.weekly).date
    await click('Næste uge')
    await p.locator('.activity').first().click()
    await sheet.getByRole('button', { name: /^Kun / }).click()
    await press('Slet denne gang')
    await press('Ja, slet denne gang')
    await p.locator('.activity').waitFor({ state: 'hidden' })
    await click('Forrige uge')
    await click('Planlæg aftensmad')
    await p.locator('.plannerChoice').filter({ hasText: 'Tilpas enkelte dage' }).click()
    await sheet.locator('.familyHint').first().waitFor()
    await shot('hints')
    assert.equal(await sheet.locator('.planEntry').count(), 7)
    assert.equal(
      await sheet
        .locator('.editDiners')
        .nth(5)
        .getAttribute('aria-label')
        .then((v) => v.includes('Far')),
      false,
    )
    await sheet.locator('.planFooter button').click()
    await press('Gem madplan')
    await p.locator('.planBtn').waitFor()
    assert.deepEqual((await state()).meals[sat].people, ['b', 'c'])
    await click('Familie')
    await p.setViewportSize({ width: 1280, height: 860 })
    await p.waitForTimeout(2300)
    await shot('desktopfamily')
    await p.setViewportSize({ width: 320, height: 720 })
    await shot('narrow')
    await p.waitForTimeout(1300)
    await p.reload()
    await click('Familie')
    await click('Næste uge')
    await p.locator('.activity').nth(3).waitFor()
    await p.setViewportSize({ width: 390, height: 844 })
    await click('Tilføj plan mandag')
    await press('Spiser ude')
    await press('Far')
    await press('Mor')
    await sheet.getByLabel('Del med familien').selectOption('busy')
    await press('Gem plan')
    await click('Tjek ændringer')
    await press('Opdatér deltagere og opgaver')
    const synced = await state()
    const busy = Object.values(synced.calendar).find((e) => e.sharing === 'busy')
    assert.equal(busy.title, 'Optaget')
    assert.deepEqual(synced.meals[busy.date].people, ['a', 'c'])
    if (process.env.TEST_EXCEL) {
      await click('Tilføj aftale')
      await sheet.getByText('Importér fil').click()
      await sheet.locator('input[type=file]').setInputFiles(process.env.TEST_EXCEL)
      await press('Vis forslag')
      await sheet.getByText(/09:30–10:45/).waitFor()
      await press('Gem 1 plan')
    }
    await click('Tilføj aftale')
    await sheet.getByText('Importér fil').click()
    await sheet.getByRole('button', { name: 'Mor', exact: true }).click()
    const dt = sat.replaceAll('-', '')
    await sheet.locator('input[type=file]').setInputFiles({
      name: 'plan.ics',
      mimeType: 'text/calendar',
      buffer: Buffer.from(
        [
          'BEGIN:VCALENDAR',
          'VERSION:2.0',
          'BEGIN:VEVENT',
          'UID:test',
          'DTSTART:' + dt + 'T110000',
          'DTEND:' + dt + 'T120000',
          'SUMMARY:Holdtræning',
          'END:VEVENT',
          'END:VCALENDAR',
        ].join('\r\n'),
      ),
    })
    await press('Vis forslag')
    await sheet.getByText('Holdtræning').waitFor()
    await press('Gem 1 plan')
    await click('Tilføj aftale')
    await sheet.getByText('Indtal planer').click()
    await p.evaluate(() => {
      Object.defineProperty(navigator, 'mediaDevices', {
        value: { getUserMedia: async () => ({ getTracks: () => [] }) },
      })
      window.MediaRecorder = class {
        static isTypeSupported() {
          return true
        }
        constructor(stream) {
          this.stream = stream
        }
        start() {
          this.state = 'recording'
        }
        stop() {
          this.state = 'inactive'
          this.ondataavailable({ data: new Blob(['mock audio']) })
          this.onstop()
        }
      }
    })
    await press('Start optagelse')
    await press('Stop optagelsen')
    await press('Send lyd til OpenAI og vis tekst')
    await p.waitForFunction(() => document.querySelector('textarea')?.value.includes('tennis'))
    await press('Læs med OpenAI')
    await sheet.getByText('Findes allerede').waitFor()
    await press('Tilbage')
    await press('Tilbage')
    await press('Luk')
    const audio = await post('calendar', { action: 'transcribe', audio: 'data:audio/webm;base64,AAAA' })
    assert.match((await audio.json()).text, /tennis/)
    if (!kit)
      for (let i = 0; i < 32; i++) {
        const res = await post('chef', {
          action: 'week',
          question: '',
          days: [
            {
              current: 0,
              options: [0],
              attendees: [{ diet: 'Vegetar', allergy: '', avoid: '', likes: '' }],
            },
          ],
        })
        assert.equal(res.status(), 200, 'mocked call ' + i)
      }
    assert.deepEqual(errors, [])
    console.log('Calendar passed', kit ? 'WebKit' : 'Chromium')
  } catch (e) {
    console.log(errors, (await p.locator('body').innerText()).slice(-750))
    throw e
  } finally {
    await b.close()
  }
})()
