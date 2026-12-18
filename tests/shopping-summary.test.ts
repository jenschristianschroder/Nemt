import { test } from 'node:test'
import assert from 'node:assert/strict'
import { type Data, seed, dinner, plus, week, setAttendance, schema } from '../lib/model'
import { foods, recipes } from '../lib/recipes'
import { tripItems } from '../lib/trip'
import { linkedShopping, shoppingRange, plannedTrip } from '../lib/shopping-link'
import { shoppingSummary, shoppingOutput, shoppingText } from '../lib/shopping-summary'

const origin = 'https://nemt.example'
const [mon, tue, wed, , , sat, sun] = week('2026-12-28')
const next = plus(sun, 1)
function plan(...days: string[]) {
  const s = seed(mon)
  s.meals = Object.fromEntries(days.map((d) => [d, setAttendance(dinner(s, 0), ['a', 'b'])]))
  return s
}
const read = (s: Data, start: string, end = start) =>
  shoppingOutput.parse(shoppingSummary(s, { start, end }, origin))

test('shopping links preserve just a bounded inclusive date range through sign-in', () => {
  assert(shoppingRange.safeParse({ start: mon, end: plus(mon, 30) }).success)
  assert.deepEqual(
    linkedShopping('?indkoeb=' + sat + '&til=' + next + '&redirect=anything'),
    plannedTrip({ start: sat, end: next }),
  )
  for (const search of [
    '?indkoeb=' + sat,
    '?indkoeb=' + sun + '&til=' + sat,
    '?indkoeb=' + mon + '&til=' + plus(mon, 31),
    '?indkoeb=2026-02-29&til=2026-03-01',
    '?indkoeb=' + sat + '&til=' + sun + '&til=' + next,
    '?middag=' + mon + '&indkoeb=' + mon + '&til=' + mon,
  ])
    assert.equal(linkedShopping(search), undefined)
  assert.throws(() => shoppingSummary(plan(), { start: sun, end: mon }, origin))
})

test('Sunday and Monday use their own stock and reserved purchases, then share a pack', () => {
  const s = plan(mon, sun, next)
  s.pantry[next + ':pasta'] = 50
  s.bought[mon + ':pasta'] = 100
  s.purchasedFor = { [mon + ':pasta']: [[sun, 75]] }
  s.matches[s.settings.store.replace(/[^A-Za-z0-9]/g, '') + ':pasta'] = {
    store: s.settings.store,
    name: 'Private product',
    price: 25,
    pack: 300,
    terms: 'Private offer',
    until: '',
    at: '',
  }
  s.manual[mon + ':pasta'] = { name: 'Private name', unit: 'g', amount: 800, pack: 500, aisle: 2 }
  s.manual[next + ':other'] = { name: 'Private extra', unit: 'stk.', amount: 1, pack: 1, aisle: 4 }
  s.people.a.name = 'Private diner'
  s.people.b.allergy = 'Private restriction'
  assert(schema.safeParse(s).success)
  const before = structuredClone(s)
  const result = read(s, sat, next)
  assert.equal(result.status, 'needed')
  assert.deepEqual(result.unplanned, [sat])
  assert.deepEqual(
    result.dinners.map((d) => d.date),
    [sun, next],
  )
  assert.deepEqual(
    result.toBuy.find((v) => v.name === foods.pasta[0]),
    {
      name: foods.pasta[0],
      unit: 'g',
      needed: 400,
      missing: 275,
      packSize: 300,
      packs: 1,
    },
  )
  assert.match(shoppingText(result), /275 g.*400 g.*1 × 300 g/)
  assert.equal(result.url, origin + '/?indkoeb=' + sat + '&til=' + next)
  assert.doesNotMatch(
    JSON.stringify(result) + shoppingText(result),
    /Private|matches|price|people|allergy|pantry|bought|calendar/i,
  )
  assert.deepEqual(s, before)
})

test('skipped dates, an empty plan and fully covered meals are distinct', () => {
  const s = plan(wed)
  s.skipped = { [mon]: true }
  const empty = read(s, mon, tue)
  assert.equal(empty.status, 'no_dinners')
  assert.deepEqual(empty.skipped, [mon])
  assert.deepEqual(empty.unplanned, [tue])
  assert.deepEqual(empty.toBuy, [])
  assert.match(shoppingText(empty), /Ingen gemte middage/)
  for (const item of tripItems(s, plannedTrip({ start: wed, end: wed })))
    s.pantry[item.key] = item.total
  const covered = read(s, wed)
  assert.equal(covered.status, 'covered')
  assert.deepEqual(covered.toBuy, [])
  assert(covered.covered.some((v) => v.name === foods.pasta[0] && v.needed === 200))
  assert.match(shoppingText(covered), /mangler ingen varer/)
})

test('leftovers count on the cook date, add-ons on the serving date and parties include every course', () => {
  const s = plan(mon, tue, wed)
  s.meals[mon].left = true
  s.meals[tue].from = true
  s.meals[tue].extras.b = 'fish'
  s.meals[wed].party = {
    time: '18:00',
    allow: 100,
    budget: 0,
    courses: { Forret: { recipe: 7, skip: [] } },
  }
  const main = read(s, mon)
  assert.equal(main.dinners[0].alsoCooksFor, tue)
  assert.equal(main.toBuy.find((v) => v.name === foods.pasta[0])?.needed, 400)
  const leftovers = read(s, tue)
  assert.equal(leftovers.dinners[0].leftoversFrom, mon)
  assert.deepEqual(
    leftovers.toBuy.map((v) => v.name),
    [foods.fish[0]],
  )
  const party = read(s, wed)
  assert.deepEqual(party.dinners[0].otherCourses, [recipes[7].title])
  assert(party.toBuy.some((v) => v.name === foods.feta[0]))
})
