import test from 'node:test'
import assert from 'node:assert/strict'
import {
  type Data,
  seed,
  dinner,
  setAttendance,
  schema,
  shopping,
  estimate,
  plus,
  week,
} from '../lib/model'
import { reconcile } from '../lib/sync'
import {
  type Trip,
  wholeWeek,
  tripWeeks,
  tripItems,
  dinnersIn,
  checkItem,
  canUndo,
  undoPurchase,
  setWeeklyPurchase,
} from '../lib/trip'

const w = '2026-12-28'
const [mon, tue, wed, , , sat, sun] = week(w)
const next = plus(sun, 1)
const first = w + ':pasta',
  second = next + ':pasta'
function plan(...days: string[]) {
  const s = seed(w)
  s.meals = Object.fromEntries(days.map((d) => [d, setAttendance(dinner(s, 0), ['a', 'b'])]))
  return s
}
const trip = (start: string, end = start, omit: string[] = [], manual = true): Trip => ({
  start,
  end,
  omit,
  manual,
})
const pasta = (s: Data, which: Trip) => tripItems(s, which).find((x) => x.k === 'pasta')!

test('a standard week preserves prices, manual extras, pantry and purchases for removed dinners', () => {
  const s = seed(w)
  s.bought[first] = 400
  s.bought[w + ':fish'] = 300
  s.pantry[w + ':salt'] = 300
  s.manual[first] = { name: 'Rigatoni', amount: 150, pack: 500, unit: 'g', aisle: 2 }
  const a = tripItems(s, wholeWeek(w))
  for (const item of shopping(s, w)) {
    const current = a.find((x) => x.key === item.key)!
    assert.deepEqual(current.source, item.source)
    assert.equal(current.packs, item.packs)
    assert.equal(current.bought, item.bought)
    assert.equal(current.total, item.total)
  }
  assert.deepEqual(estimate(a), estimate(shopping(s, w)))
  assert.equal(a.length, shopping(s, w).length)
})
test('date range includes weekends, crosses New Year and skips missing and excluded meals', () => {
  const s = plan(mon, wed, sat, sun, next)
  const range = trip(w, next, [mon, sat])
  assert.deepEqual(tripWeeks(range), [w, next])
  assert.deepEqual(dinnersIn(s, range), [wed, sun, next])
  assert.deepEqual(pasta(s, range).source, { [wed]: 200, [sun]: 200, [next]: 200 })
  assert.deepEqual(tripItems(s, trip(next, w)), [])
  assert.deepEqual(tripItems(s, trip(w, plus(w, 31))), [])
  assert.equal(tripWeeks(trip(w, plus(w, 30))).length, 5)
})
test('one pack and one price for two weeks, with conditional undo and an existing purchase', () => {
  const s = plan(mon, sun, next)
  s.matches['REMA1000:pasta'] = {
    store: s.settings.store,
    name: 'Pasta',
    price: 15,
    pack: 500,
    until: '',
    terms: '',
    at: '',
  }
  s.bought[first] = 100
  s.pantry[second] = 50
  const range = trip(sun, next)
  const row = pasta(s, range)
  assert.deepEqual([row.total, row.remaining, row.bought, row.pantry], [400, 350, 0, 50])
  assert.deepEqual(estimate([row]), { known: 1, complete: true, consumption: 12, cost: 15 })
  const { data, undo } = checkItem(s, row)
  assert.deepEqual(data.bought, { [first]: 300, [second]: 300 })
  assert.equal(pasta(data, range).packs, 0)
  assert.equal(pasta(data, trip(mon)).remaining, 100)
  assert.equal(pasta(data, wholeWeek(w)).remaining, 100)
  assert.equal(schema.safeParse(data).success, true)
  assert.equal(canUndo(data, undo), true)
  const other = { ...data, bought: { ...data.bought, [w + ':tom']: 250 } }
  assert.deepEqual(undoPurchase(other, undo)?.bought, { ...s.bought, [w + ':tom']: 250 })
  assert.equal(undoPurchase({ ...data, bought: { ...data.bought, [second]: 0 } }, undo), undefined)
  assert.equal(undoPurchase({ ...data, purchasedFor: {} }, undo), undefined)
})
test('check, uncheck and editing purchases for one meal leave other dinners covered', () => {
  const s = plan(mon, tue, wed, sun)
  s.bought[first] = 200
  const range = trip(sun)
  const bought = checkItem(s, pasta(s, range)).data
  assert.equal(bought.bought[first], 700)
  assert.equal(pasta(bought, range).remaining, 0)
  assert.equal(pasta(bought, trip(wed)).remaining, 100)
  const cleared = checkItem(bought, pasta(bought, range)).data
  assert.equal(cleared.bought[first], 500)
  assert.equal(pasta(cleared, range).remaining, 200)
  assert.equal(pasta(cleared, trip(mon)).remaining, 0)
  const edited = setWeeklyPurchase(s, pasta(s, range).parts[0], 320)
  assert.equal(pasta(edited, range).remaining, 80)
  assert.equal(pasta(edited, trip(tue)).remaining, 200)
  const reset = setWeeklyPurchase(edited, pasta(edited, range).parts[0], 0)
  assert.equal(reset.purchasedFor?.[first], undefined)
  assert.equal(pasta(reset, range).bought, 0)
})
test('weekly stock is counted only once and a change of diners recalculates the balance', () => {
  const s = plan(mon, tue, wed)
  s.pantry[first] = 250
  s.bought[first] = 100
  assert.deepEqual(
    [mon, tue, wed].map((d) => pasta(s, trip(d)).remaining),
    [0, 50, 200],
  )
  const paid = checkItem(s, pasta(s, trip(wed))).data
  assert.equal(pasta(paid, wholeWeek(w)).packs, 0)
  paid.meals[wed] = setAttendance(paid.meals[wed], ['a', 'b', 'c', 'd', 'e'])
  assert.equal(pasta(paid, trip(wed)).remaining, 50)
})
test('optional manual amounts, party courses and leftovers are attributed to the right date', () => {
  const s = plan(mon, tue, wed, sun, next)
  s.meals[mon].left = true
  s.meals[tue].from = true
  s.meals[tue].extras.b = 'fish'
  s.meals[wed].party = {
    time: '18:00',
    allow: 100,
    budget: 0,
    courses: { Forret: { recipe: 7, skip: [] } },
  }
  s.manual[first] = { name: 'Rigatoni', amount: 200, pack: 500, unit: 'g', aisle: 2 }
  s.manual[second] = { ...s.manual[first], amount: 300 }
  assert.equal(schema.safeParse(s).success, true)
  assert.equal(pasta(s, trip(mon, mon, [], false)).total, 400)
  assert.deepEqual(
    tripItems(s, trip(tue, tue, [], false)).map((x) => x.k),
    ['fish'],
  )
  const party = tripItems(s, trip(wed, wed, [], false))
  assert.equal(party.find((x) => x.k === 'pasta')!.total, 200)
  assert.ok(party.some((x) => x.k === 'feta'))
  assert.equal(pasta(s, trip(sun, next)).total, 900)
  assert.equal(pasta(s, trip(sun, next, [], false)).total, 400)
  assert.equal(pasta(s, trip(sun, next, [sun, next])).total, 500)
})
test('family edits merge across different weeks but flag conflicting reservations of the same pack', () => {
  const s = plan(mon, tue, wed, sun, next)
  const a = checkItem(s, pasta(s, trip(sun))).data
  const b = checkItem(s, pasta(s, trip(next))).data
  const c = checkItem(s, pasta(s, trip(wed))).data
  const merged = reconcile(s, a, b)
  assert.equal(merged.conflict, false)
  assert.equal(pasta(merged.data, trip(sun, next)).packs, 0)
  assert.equal(reconcile(s, a, c).conflict, true)
  const generic = { ...s, bought: { [first]: 500 } }
  assert.equal(reconcile(s, a, generic).conflict, true)
  const keepLocal = reconcile(s, generic, a)
  assert.equal(keepLocal.conflict, true)
  assert.equal(keepLocal.data.purchasedFor?.[first], undefined)
})
