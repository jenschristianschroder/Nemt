const { chromium, webkit, devices } = require('playwright')
const { signIn, inviteFor, credentials } = require('./account.cjs')
const assert = require('node:assert/strict')
const origin = process.env.URL
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) throw Error('Use an isolated local database')
const kit = process.argv[2] === 'webkit'
;(async () => {
  const b = kit
    ? await webkit.launch({ executablePath: process.env.WEBKIT_EXE })
    : await chromium.launch({ executablePath: '/usr/bin/chromium' })
  const errors = []
  const credentialsByPage = new Map()
  const button = (p, name) => p.getByRole('button', { name, exact: typeof name === 'string' }).first()
  const click = (p, t) => button(p, t).click()
  const read = async (p) => (await p.request.get(origin + '/api/family')).json()
  const synced = (p) =>
    p.waitForFunction(() => {
      const { base, s } = JSON.parse(localStorage['nemt-v1'])
      return JSON.stringify(base.data) === JSON.stringify(s)
    })
  async function create(name, invite = '') {
    const p = await b.newPage({
      ...devices['iPhone 13'],
      viewport: { width: kit ? 320 : 390, height: kit ? 667 : 844 },
      deviceScaleFactor: 1,
      locale: 'da-DK',
      timezoneId: 'Europe/Copenhagen',
      colorScheme: kit ? 'dark' : 'light',
    })
    p.on('pageerror', (err) => errors.push(err.message))
    p.setDefaultTimeout(7500)
    await p.goto(origin, { timeout: 30000 })
    const user = credentials()
    user.handle = name + '.' + user.handle.slice(-6)
    await signIn(p, user, true, invite)
    credentialsByPage.set(p, user)
    await p.locator('.hero').waitFor()
    return p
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
        .locator('dialog,.accountSettings,.accountSettings .row')
        .evaluateAll((nodes) => nodes.every((el) => el.clientWidth + 2 >= el.scrollWidth)),
      label + ' overflow',
    )
  }
  async function select(p, field, value) {
    await p.getByRole('combobox', { name: field }).selectOption(value)
  }
  const waitForPreference = (p, key, v) =>
    p.waitForFunction(
      ([k, value]) => JSON.parse(localStorage['nemt-v1']).base.preferences[k] === value,
      [key, v],
    )
  try {
    const a = await create('anders')
    const initial = await read(a)
    await click(a, 'Indstillinger')
    await shot(a, 'settings')
    await click(a, 'Husstandens indstillinger')
    await a.getByLabel('Husstandens navn').fill('Familien Hansen')
    await select(a, 'Familiens butik', 'Netto')
    await select(a, 'Fokus for nye madplaner', 'Brug det, vi har')
    await shot(a, 'house')
    await click(a, 'Gem for husstanden')
    await synced(a)
    await click(a, 'Medlemmer og gæster')
    await click(a, 'Tilføj medlem')
    await a.getByLabel('Navn', { exact: true }).fill('Maja')
    await click(a, 'Gem profil')
    await synced(a)
    assert.deepEqual((await read(a)).data.meals, initial.data.meals)
    await click(a, 'Tilbage')
    const code = await inviteFor(a)
    const m = await create('birgit', code)
    await click(m, 'Indstillinger')
    await click(m, 'Husstandens indstillinger')
    assert(await m.getByLabel('Husstandens navn').isDisabled())
    await click(m, 'Tilbage')
    await click(m, 'Mine indstillinger')
    await select(m, 'Min butik', 'Lidl')
    await waitForPreference(m, 'store', 'Lidl')
    await select(m, 'Udseende', 'dark')
    assert.equal(await m.evaluate(() => localStorage.theme), 'dark')
    await shot(m, 'personalSettings')
    await click(m, 'Luk')
    await click(m, 'Indkøb')
    await click(m, 'Lidl')
    await select(m, 'Butik på denne tur', 'Føtex')
    await click(m, 'Luk')
    await button(m, 'Føtex').waitFor()
    await m.locator('.checkItem').first().click()
    await synced(m)
    assert.equal((await read(m)).preferences.store, 'Lidl')
    assert.equal((await read(a)).data.settings.store, 'Netto')
    assert.deepEqual((await read(a)).preferences, {})
    await click(m, 'I aften')
    await click(m, 'Se opskrift')
    await click(m, 'Gem i Mine favoritter')
    await button(m, 'Fjern fra Mine favoritter').waitFor()
    assert.deepEqual((await read(m)).preferences.favourites, { 0: true })
    assert.deepEqual((await read(a)).data.likes, initial.data.likes)
    await click(m, 'Luk')
    await click(m, 'Ret middag')
    await click(m, 'Vælg en anden ret')
    await click(m, 'Favoritter')
    await select(m, 'Vis favoritter', 'personal')
    await m.getByLabel('Søg efter ret eller råvare').fill('Kikærter i karry')
    await click(m, 'Gem favorit Kikærter i karry')
    await button(m, 'Fjern favorit Kikærter i karry').waitFor()
    await m.getByLabel('Søg efter ret eller råvare').fill('')
    await shot(m, 'privateFavourites')
    if (process.env.TEST_PG_PORT) {
      // Reproduce an upgrade where both accounts had selected the same person.
      assert(/^\d+$/.test(process.env.TEST_PG_PORT))
      const { Client } = require('pg')
      const db = new Client({
        host: '127.0.0.1',
        port: Number(process.env.TEST_PG_PORT),
        user: 'postgres',
        database: 'postgres',
      })
      await db.connect()
      try {
        await db.query('update accounts set is_owner=false,person_id=null where household=$1', [
          initial.id,
        ])
      } finally {
        await db.end()
      }
      for (const p of [a, m]) {
        await p.reload()
        await click(p, 'Vælg husstandens første ejer')
        await p.locator('dialog').getByRole('button', { name: 'Vælg husstandens første ejer' }).click()
        await shot(p, 'owners')
        await p.locator('.firstOwner button').filter({ hasText: initial.handle }).click()
        await p.getByText('Dit valg er gemt').waitFor()
      }
      await a.reload()
      await click(a, 'Indstillinger')
      await click(a, 'Medlemmer og gæster')
      await click(a, /^anders/)
      await select(a, 'Min profil', 'a')
      await click(a, 'Tilknyt profil')
      await a.getByText('Profilen er tilknyttet').waitFor()
      await click(a, /^birgit/)
      await select(a, 'Vælg profil', 'b')
      await click(a, 'Tilknyt profil')
      await a.getByText('Profilen er tilknyttet').waitFor()
      assert.equal((await read(m)).personId, 'b')
      console.log('Existing logins agreed on an owner and recovered separate profiles')
    }
    console.log(
      'Household defaults, unchanged meals, member settings, personal trip and private favourites passed',
    )
    await a.reload()
    await click(a, 'Indstillinger')
    await click(a, 'Medlemmer og gæster')
    await shot(a, 'members')
    const saved = await read(a)
    const daughter = /Ældste datter\b/
    await click(a, daughter)
    await click(a, 'Gør til hjemmeboende')
    await click(a, 'Bekræft ændring')
    await a.getByText('Profilen er opdateret').waitFor()
    assert.equal((await read(a)).data.people.d.type, 'home')
    await click(a, daughter)
    await click(a, 'Arkivér profil')
    await shot(a, 'archive')
    await click(a, 'Annuller')
    assert.equal((await read(a)).data.people.d.type, 'home')
    await click(a, 'Arkivér profil')
    await click(a, 'Bekræft arkivering')
    await a.getByText('Arkiverede profiler').waitFor()
    await click(a, 'Luk')
    await click(a, 'Familie')
    await click(a, 'Tilføj plan lørdag')
    await button(a, 'Alle hjemmeboende').waitFor()
    assert.equal(await button(a, daughter).count(), 0)
    await click(a, 'Luk')
    await click(a, 'Madplan')
    await click(a, 'Planlæg ugen')
    await a.locator('dialog').getByRole('button', { name: 'Næste uge' }).click()
    await a.locator('.plannerChoice').filter({ hasText: 'Hvem spiser med?' }).click()
    await button(a, 'Ny gæst').waitFor()
    assert.equal(await button(a, daughter).count(), 0)
    await click(a, 'Luk')
    await click(a, 'I aften')
    await click(a, 'Indstillinger')
    await click(a, 'Medlemmer og gæster')
    await click(a, daughter)
    await click(a, 'Gendan som fast gæst')
    await click(a, 'Bekræft ændring')
    await a.getByText('Profilen er gendannet').waitFor()
    const swap = async (label, destination) => {
      await click(a, label)
      await click(a, 'Ret profiltilknytning')
      await select(a, /^Ny profil for /, destination)
      await shot(a, 'correctLink')
      await click(a, 'Byt profiler')
      await a.getByText('Profilerne er byttet').waitFor()
      assert.equal((await read(m)).personId, destination)
    }
    await swap(/^Mor/, 'a')
    await swap(/^Far/, 'b')
    await click(a, /^Mor/)
    await click(a, 'Gør til fast gæst')
    await click(a, 'Bekræft ændring')
    await a.getByText('Profilen er opdateret').waitFor()
    await m.reload()
    await click(m, 'Madplan')
    await click(m, 'Flere valg')
    await click(m, 'Foreslå en ret')
    await m.getByLabel('Mor', { exact: true }).waitFor()
    assert.equal(await m.getByPlaceholder('Skriv dit forslag').count(), 1)
    await click(a, /^Mor/)
    await click(a, 'Gør til hjemmeboende')
    await click(a, 'Bekræft ændring')
    await a.getByText('Profilen er opdateret').waitFor()
    assert.deepEqual((await read(a)).data, saved.data)
    assert.equal((await read(m)).preferences.store, 'Lidl')
    console.log('Guest conversion, archive, restore and confirmed profile swaps preserved the plan')
    await click(a, /^Mor/)
    await click(a, 'Gør til ejer')
    await click(a, 'Bekræft rolle')
    await a.getByText('Rollen er ændret').waitFor()
    const second = await b.newPage({ ...devices['iPhone 13'] })
    await second.goto(origin)
    await signIn(second, credentialsByPage.get(a))
    await second.locator('.hero').waitFor()
    await a.bringToFront()
    await click(a, 'Luk')
    await click(a, 'Indkøb')
    const before = (await read(a)).data.bought
    await a.context().setOffline(true)
    await a.locator('.checkItem').first().click()
    await a.waitForFunction(() => {
      const { base, s } = JSON.parse(localStorage['nemt-v1'])
      return JSON.stringify(base.data.bought) !== JSON.stringify(s.bought)
    })
    await a.getByText('Offline · Gemt på enheden').waitFor()
    assert.deepEqual((await read(m)).data.bought, before)
    await m.reload()
    await click(m, 'Indstillinger')
    await click(m, 'Medlemmer og gæster')
    await button(m, 'Invitér til husstanden').waitFor()
    await click(m, /^Far/)
    await click(m, 'Fjern adgang')
    await m.getByLabel(/Arkivér også profilen/).check()
    await shot(m, 'confirm')
    await click(m, 'Bekræft fjernelse')
    await m.getByText('Adgangen er fjernet').waitFor()
    await a.bringToFront()
    await a.context().setOffline(false)
    await a.evaluate(() => window.dispatchEvent(new Event('online')))
    await a.getByRole('heading', { name: 'Log ind' }).waitFor()
    assert.equal(await a.evaluate(() => localStorage.getItem('nemt-v1')), null)
    await second.reload()
    await second.getByRole('heading', { name: 'Log ind' }).waitFor()
    await second.waitForFunction(() => !localStorage.getItem('nemt-v1'))
    assert.deepEqual((await read(m)).data.bought, before)
    assert.equal((await read(m)).members.length, 1)
    assert.equal((await read(m)).data.people.a.type, 'archived')
    assert.deepEqual(errors, [])
    console.log('Appointing an equal owner and revoking the original login passed')
  } catch (e) {
    for (const c of b.contexts())
      for (const p of c.pages()) {
        console.error((await p.locator('body').innerText()).slice(-450))
        await shot(p, 'failure' + b.contexts().indexOf(c)).catch(() => {})
      }
    console.error(errors)
    throw e
  } finally {
    await b.close()
  }
})().catch((err) => {
  console.error(err)
  process.exit(1)
})
