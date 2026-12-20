const { chromium, webkit, devices } = require('playwright')
const assert = require('node:assert/strict')
const { credentials, register } = require('./account.cjs')

const origin = process.env.URL
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) throw Error('Use an isolated local database')
const kit = process.argv[2] === 'webkit'
;(async () => {
  const browser = kit
    ? await webkit.launch({ executablePath: process.env.WEBKIT_EXE })
    : await chromium.launch({ executablePath: '/usr/bin/chromium' })
  const errors = []
  async function device(width) {
    const p = await browser.newPage({
      ...devices['iPhone 13'],
      viewport: { width, height: width === 320 ? 667 : 844 },
      deviceScaleFactor: 1,
      locale: 'da-DK',
      timezoneId: 'Europe/Copenhagen',
      colorScheme: width === 320 ? 'dark' : 'light',
    })
    p.on('pageerror', (err) => errors.push(err.message))
    p.setDefaultTimeout(16000)
    await p.goto(origin, { timeout: 30000 })
    return p
  }
  const btn = (p, name) => p.getByRole('button', { name, exact: true })
  const click = (p, name) => btn(p, name).click()
  const read = async (p) => (await p.request.get(origin + '/api/family')).json()
  async function enter(p, user) {
    await p.locator('[name=handle]').fill(user.handle)
    await p.locator('[name=password]').fill(user.password)
  }
  async function shot(p, label) {
    await p.evaluate(() => document.fonts.ready)
    if (process.env.SHOTS)
      await p.screenshot({
        path: process.env.SHOTS + label + (kit ? 'wk' : 'ch') + '.png',
        animations: 'disabled',
      })
    assert(
      await p
        .locator('dialog, main, .accountBody, .householdWelcome, .signupChoices button')
        .evaluateAll((nodes) => nodes.every((el) => el.scrollWidth <= el.clientWidth + 2)),
      label + ' overflow',
    )
  }
  try {
    const a = await device(390)
    await click(a, 'Opret login')
    await shot(a, 'choose')
    await click(a, 'Opret en husstand')
    await shot(a, 'new')
    assert(await btn(a, 'Fortsæt til login').isDisabled())
    await a.getByLabel('Dit navn').fill('Sofie')
    await a.getByLabel(/Husstandens navn/).fill('Søhuset')
    await a.getByText('Min kost og mine allergier').click()
    await a.getByRole('combobox', { name: 'Kost', exact: true }).selectOption('Vegetar')
    await a.getByLabel('Allergier og udelukkelser').fill('soja')
    for (const name of ['Kim', 'Liv']) {
      await click(a, 'Tilføj person')
      await a.locator('fieldset input').last().fill(name)
    }
    await a.locator('fieldset select').last().selectOption('guest')
    await click(a, 'Tilføj person')
    assert(await btn(a, 'Fortsæt til login').isDisabled())
    await click(a, 'Fjern person 4')
    await shot(a, 'people')
    await click(a, 'Fortsæt til login')
    await click(a, 'Ret husstand')
    assert.equal(await a.getByLabel('Dit navn').inputValue(), 'Sofie')
    assert.equal(await a.locator('fieldset select').last().inputValue(), 'guest')
    await click(a, 'Fortsæt til login')
    await enter(a, credentials())
    await click(a, 'Opret konto')
    await a.getByText('Velkommen, Sofie').waitFor()
    await shot(a, 'welcome')
    const original = await read(a)
    const person = (name) =>
      Object.keys(original.data.people).find((k) => original.data.people[k].name === name)
    assert(original.owner && original.personId === person('Sofie'))
    assert.equal(original.data.people[original.personId].allergy, 'soja')
    assert.equal(original.data.people[original.personId].diet, 'Vegetar')
    assert.equal(original.data.people[person('Liv')].type, 'guest')
    assert.equal(original.data.settings.name, 'Søhuset')
    assert.equal(original.members.length, 1)
    assert.equal(Object.keys(original.data.people).length, 3)
    assert.deepEqual(original.data.meals, {})
    await click(a, 'Planlæg ugen')
    await a.locator('.plannerChoice').filter({ hasText: 'Hvem spiser med?' }).click()
    for (const name of ['Sofie', 'Kim', 'Liv'])
      assert.equal(await btn(a, name).getAttribute('aria-pressed'), String(name !== 'Liv'))
    await click(a, 'Luk')
    await click(a, 'Tilføj eller invitér')
    await click(a, 'Invitér til husstanden')
    const select = a.getByLabel('Hvem får adgang?')
    assert.deepEqual(await select.locator('option').allTextContents(), ['Vælg en profil', 'Kim'])
    await select.selectOption(person('Kim'))
    await click(a, 'Opret invitationskode')
    const invite = await a.getByLabel('Invitationskode', { exact: true }).inputValue()
    await click(a, 'Luk')

    const b = await device(320)
    await click(b, 'Opret login')
    await shot(b, 'chooseNarrow')
    await click(b, 'Brug en invitation')
    await shot(b, 'join')
    assert.equal(await b.locator('[name=personId]').count(), 0)
    const user = credentials()
    await enter(b, user)
    const input = b.locator('[name=invite]')
    assert(!(await input.evaluate((el) => el.checkValidity())))
    await input.fill('   ')
    assert(!(await input.evaluate((el) => el.checkValidity())))
    const invalid = await b.request.post(origin + '/api/family', {
      headers: { origin },
      data: { ...user, action: 'register', registration: 'join', invite: '  ' },
    })
    assert.equal(invalid.status(), 400)
    await input.fill('not-a-valid-code')
    await click(b, 'Opret konto')
    await b.getByRole('alert').waitFor()
    assert.equal((await b.request.get(origin + '/api/family')).status(), 401)
    await input.fill(invite)
    await click(b, 'Opret konto')
    await b.getByText('Velkommen, Kim').waitFor()
    await shot(b, 'member')
    const member = await read(b)
    assert.equal(member.id, original.id)
    assert(!member.owner && member.personId === person('Kim'))
    assert.deepEqual(member.data, original.data)
    assert.equal(await btn(b, 'Tilføj eller invitér').count(), 0)
    await click(b, 'Tjek min profil')
    assert.equal(await b.getByLabel('Navn', { exact: true }).inputValue(), 'Kim')
    await click(b, 'Luk')
    await click(b, 'Gem en gendannelseskode')
    await btn(b, 'Opret gendannelseskode').waitFor()
    await click(b, 'Luk')
    await click(b, 'Skjul velkomst')
    await b.locator('.householdWelcome').waitFor({ state: 'detached' })
    await b.reload()
    await b.locator('.freeNight').waitFor()
    assert.equal(await b.locator('.householdWelcome').count(), 0)
    assert.equal((await read(a)).preferences.welcome, true)
    assert.equal((await read(b)).preferences.welcome, false)
    console.log('Blank household, optional guests, invitations, shared plan and private welcome passed')
    const sample = await device(390)
    await sample.setViewportSize({ width: 1440, height: 900 })
    await click(sample, 'Opret login')
    await shot(sample, 'chooseDesktop')
    await click(sample, 'Opret en husstand')
    await click(sample, 'Tilføj person')
    await shot(sample, 'newDesktop')
    await click(sample, 'Tilbage')
    await click(sample, 'Log ind')
    await register(sample, '', 'b')
    const demo = await read(sample)
    assert.equal(demo.personId, 'b')
    assert.equal(Object.keys(demo.data.meals).length, 7)
    assert.notEqual(demo.id, original.id)
    assert.deepEqual(errors, [])
    console.log('Explicit sample week stays separate from the new household')
  } finally {
    await browser.close()
  }
})().catch((err) => {
  console.error(err)
  process.exit(1)
})
