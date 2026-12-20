import test from 'node:test'
import assert from 'node:assert/strict'
import {
  type Data,
  seed,
  dinner,
  setAttendance,
  plus,
  schema,
  shopping,
  weeklyPantry,
} from '../lib/model'
import {
  applyStock,
  carryOptions,
  stockCatalog,
  stockGroups,
  undoStock,
  canUndoStock,
} from '../lib/pantry'
import { checkItem, undoPurchase, tripItems, wholeWeek } from '../lib/trip'
import { shoppingSummary } from '../lib/shopping-summary'
import { reasonFor, recommendations } from '../lib/suggestions'
import { easyChoices } from '../lib/easy'
import { reconcile } from '../lib/sync'

const mon = '2026-12-28',
  sun = plus(mon, 6),
  next = plus(mon, 7),
  later = plus(next, 7)
const key = mon + ':pasta',
  target = next + ':pasta'
function plan(...days: string[]) {
  const s = seed(mon)
  s.meals = Object.fromEntries(days.map((d) => [d, setAttendance(dinner(s, 0), ['a', 'b'])]))
  return s
}
const entry = (s: Data, w = next, id = 'pasta') => carryOptions(s, w).find((v) => v.id === id)
const pasta = (s: Data, w = next) => shopping(s, w).find((v) => v.k === 'pasta')!
const change = (s: Data, amount: number, w = next) =>
  applyStock(s, s, w, [{ ...entry(s, w)!, amount, transfer: true }])
function carry(s: Data, amount: number, w = next) {
  const result = change(s, amount, w)
  if (!result.data) assert.fail(result.error)
  return schema.parse(JSON.parse(JSON.stringify(result.data)))
}
test('carryover is a reviewed cap across Sunday and Monday, with no silent shopping changes', () => {
  const s = plan(sun, next)
  s.pantry[key] = 500
  const original = structuredClone(s)
  assert.equal(entry(s)?.amount, 300)
  assert.equal(entry(s)?.from, mon)
  assert.equal(pasta(s).remaining, 200)
  assert.deepEqual(s, original)
  const result = change(s, 150)
  assert(result.data)
  const stored = schema.parse(result.data)
  assert.equal(entry(stored), undefined)
  assert.equal(pasta(stored).remaining, 50)
  assert.deepEqual(stored.bought, s.bought)
  assert.deepEqual(stored.pantry, s.pantry)
  assert.equal(pasta(stored, mon).pantry, 500)
  assert.equal(
    shoppingSummary(stored, { start: sun, end: next }, 'https://nemt.example').toBuy.find(
      (v) => v.name === 'Rigatoni',
    )?.missing,
    50,
  )
  assert(stockGroups(stored, next, stockCatalog(stored), [])[1].items.some((v) => v.id === 'pasta'))
  assert.deepEqual(undoStock(result.data, result.undo), { ...s, carry: {} })
  assert(!change(s, 301).data)
  assert(!change(s, NaN).data)
  assert(!change(s, -10).data)
  assert(!applyStock(stored, stored, next, [{ ...entry(s)!, amount: 150, transfer: true }]).data)
  const cleared = applyStock(stored, stored, next, [
    { id: 'pasta', name: 'Rigatoni', unit: 'g', amount: 0 },
  ]).data!
  assert.equal(pasta(cleared).remaining, 200)
  assert(!entry(cleared))
  assert(!entry(cleared, later))
  assert(!canUndoStock(cleared, result.undo))
})
test('new reservations change later shopping, across gaps and chained confirmations', () => {
  const s = plan(sun, next, later)
  s.pantry[key] = 750
  s.manual[key] = { name: 'Rigatoni', amount: 50, unit: 'g', aisle: 2, pack: 500 }
  assert.equal(entry(s, later)?.amount, 300)
  const a = carry(s, 500)
  const b = carry(a, 250, later)
  assert.equal(pasta(b, later).packs, 0)
  const changed = { ...b, meals: { ...b.meals, [mon]: b.meals[sun] } }
  assert.equal(pasta(changed).pantry, 300)
  assert.equal(pasta(changed, later).pantry, 100)
  assert.equal(pasta(changed, later).remaining, 100)
  assert.equal(pasta(b, later).pantry, 250)
  const range = { ...wholeWeek(mon), end: plus(later, 6) }
  const combined = tripItems(changed, range).find((v) => v.k === 'pasta')!
  assert.equal(combined.pantry, 750)
  assert.equal(combined.remaining, 100)
  const omitted = tripItems(changed, { ...range, omit: [next] }).find((v) => v.k === 'pasta')!
  assert.equal(omitted.remaining, 100)
  assert.equal(omitted.pantry, 550)
  const gap = plan(sun)
  gap.pantry[key] = 500
  assert.equal(entry(gap, plus(next, 21))?.amount, 300)
  assert(!entry(gap, mon))
})
test('only actual food purchases, never missing packs, unknown amounts or household extras, create suggestions', () => {
  const s = plan(sun, next)
  s.pantryLabels = { [mon + ':milk']: { name: 'Mælk', unit: 'ml' } }
  s.manual[mon + ':extra'] = { name: 'Tandpasta', unit: 'stk.', amount: 1, aisle: 5, pack: 2 }
  s.bought[mon + ':extra'] = 2
  assert.deepEqual(carryOptions(s, next), [])
  const item = tripItems(s, wholeWeek(mon)).find((v) => v.k === 'pasta')!
  const checked = checkItem(s, item, sun)
  assert.equal(entry(checked.data)?.amount, 300)
  const saved = carry(checked.data, 300)
  assert.equal(pasta(saved).remaining, 0)
  assert.deepEqual(saved.purchaseLog, checked.data.purchaseLog)
  const undone = undoPurchase(saved, checked.undo)!
  assert.equal(pasta(undone).remaining, 200)
  const onePack = checkItem(
    s,
    tripItems(s, { start: sun, end: next, manual: true, omit: [] }).find((v) => v.k === 'pasta')!,
    sun,
  )
  assert(!entry(onePack.data))
  assert.equal(entry(onePack.data, later)?.amount, 100)
})
test('a later count replaces an estimate, ambiguous counts and used-up stock stop it', () => {
  const s = plan()
  s.pantry[key] = 500
  assert.equal(entry(s, later)?.amount, 500)
  const counted = { ...s, pantry: { ...s.pantry, [target]: 70 } }
  assert.equal(entry(counted, later)?.amount, 70)
  assert(!entry(counted))
  assert(!entry(carry(s, 0), later))
  assert(!entry({ ...s, pantryLabels: { [target]: { name: 'Rigatoni', unit: 'g' } } }, later))
  const saved = carry(s, 250)
  const more = applyStock(saved, saved, next, [
    { id: 'pasta', name: 'Rigatoni', unit: 'g', amount: 30, add: true },
  ]).data!
  assert.equal(weeklyPantry(more, next)[target], 280)
  assert.equal(entry(more, later)?.amount, 280)
  const less = applyStock(saved, saved, next, [
    { id: 'pasta', name: 'Rigatoni', unit: 'g', amount: 30 },
  ]).data!
  assert.equal(less.carry?.[target], 30)
  assert.equal(entry(less, later)?.amount, 30)
  const typed = mon + ':custom-1'
  s.pantry[typed] = 120
  s.pantryLabels = { [typed]: { name: 'Garam masala', unit: 'g' } }
  assert.equal(entry(s, next, 'custom-1')?.amount, 120)
  const custom = applyStock(s, s, next, [{ ...entry(s, next, 'custom-1')!, transfer: true }]).data!
  assert.equal(weeklyPantry(custom, next)[next + ':custom-1'], 120)
  assert.equal(entry(custom, later, 'custom-1')?.unit, 'g')
  assert(!entry(s, next, 'milk'))
})
test('stale reviews fail and conflicting household confirmations are never added together', () => {
  const s = plan(sun)
  s.pantry[key] = 500
  const edits = [{ ...entry(s)!, transfer: true }]
  const live = { ...s, meals: { ...s.meals, [mon]: s.meals[sun] } }
  assert(!applyStock(live, s, next, edits).data)
  const a = carry(s, 180)
  assert(!applyStock(a, s, next, edits).data)
  const b = carry(s, 80)
  assert(reconcile(s, a, b).conflict)
  assert(!reconcile(s, a, a).conflict)
  assert.equal(reconcile(s, a, a).data.carry?.[target], 180)
  assert(!schema.safeParse({ ...a, pantry: { ...a.pantry, [target]: 440 } }).success)
  assert(!schema.safeParse({ ...s, carry: { [sun + ':pasta']: 1 } }).success)
  assert(!schema.safeParse({ ...s, carry: { [target]: -1 } }).success)
  assert(reconcile(s, a, { ...s, pantry: { ...s.pantry, [target]: 50 } }).conflict)
})
test('suggested dinners can use reviewed stock, without assuming everything on the shelf is available', () => {
  const s = plan()
  s.pantry[key] = 500
  const dish = setAttendance(dinner(s, 0), ['a', 'b'])
  assert.doesNotMatch(reasonFor(s, next, dish, {}), /lager/)
  const saved = carry(s, 500)
  assert.match(reasonFor(saved, next, dish, {}), /rigatoni på lager/)
  assert.equal(recommendations(saved, next, dish, 'Brug det, vi har')[0], 0)
  assert(
    easyChoices(saved, next).some(
      (v) => v.kind === 'stock' && v.ingredients.some((i) => i.key === 'pasta' && !i.missing),
    ),
  )
  const reserved = { ...saved, meals: { [plus(next, 1)]: dinner(s, 0), [plus(next, 2)]: dish } }
  assert.doesNotMatch(reasonFor(reserved, next, dish, reserved.meals), /rigatoni på lager/)
  saved.people.a.allergy = 'gluten'
  assert(!recommendations(saved, next, dish, 'Brug det, vi har').includes(0))
})
