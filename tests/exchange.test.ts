import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  details,
  extrasPrep,
  monday,
  recipeFor,
  seed,
  setAttendance,
  schema,
  shopping,
  type Data,
} from '../lib/model'
import { exchangeMeals } from '../lib/planning'
import { reconcile } from '../lib/sync'

const tue = '2026-02-10',
  wed = '2026-02-11',
  thu = '2026-02-12',
  fri = '2026-02-13'
const swap = (s: Data, from = tue, to = thu, expected = s.meals) => {
  const result = exchangeMeals(s, { from, to, expected })
  if ('error' in result) throw Error(result.error)
  return result.data
}
test('Tuesday and Thursday swap dishes, carrying checked prep but keeping diners, roles and extras', () => {
  const s = seed(tue)
  s.meals[tue] = setAttendance(s.meals[tue], ['a', 'b'])
  s.meals[tue].extras.b = 'fish'
  s.meals[thu].roles = ['c', 'a', 'b']
  const prep = recipeFor(s, s.meals[tue].recipe).prep[0]
  s.meals[tue].prep = [prep, extrasPrep]
  s.meals[thu].prep = [recipeFor(s, s.meals[thu].recipe).prep[0]]
  s.bought[monday(tue) + ':pasta'] = 75
  s.likes[s.meals[thu].recipe] = true
  const original = structuredClone(s)
  const next = swap(s)
  assert.deepEqual(s, original)
  assert.deepEqual(next.meals[tue], {
    ...s.meals[tue],
    recipe: s.meals[thu].recipe,
    prep: [...s.meals[thu].prep, extrasPrep],
  })
  assert.deepEqual(next.meals[thu], { ...s.meals[thu], recipe: s.meals[tue].recipe, prep: [prep] })
  assert.equal(next.meals[wed], s.meals[wed])
  assert.equal(next.feedback, s.feedback)
  assert.equal(next.likes, s.likes)
  assert(schema.safeParse(next).success)
  assert.deepEqual(swap(next), s)
  assert.equal(details(next, tue).portionsMain, 2)
  assert.equal(details(next, thu).portionsMain, 3)
  const after = shopping(next, monday(tue)).find((item) => item.k === 'pasta')!
  assert.equal(after.source[thu], recipeFor(s, s.meals[tue].recipe).ingredients.pasta * 3)
  assert.equal(after.source[tue], undefined)
  assert.equal(after.bought, 75)
})
test('cross-week swaps update both weeks, including weekend dates', () => {
  const s = seed(tue),
    sun = '2026-02-15',
    mon = '2026-02-16'
  s.meals[mon] = s.meals[tue]
  const next = swap(s, sun, mon)
  assert(shopping(next, mon, mon).some((v) => v.k === 'lent'))
  assert(shopping(next, monday(sun), sun).some((v) => v.k === 'pasta'))
  assert(!shopping(next, mon, mon).some((v) => v.k === 'pasta'))
})
test('protected, skipped, blank and identical meals cannot be swapped on either side', () => {
  const s = seed(tue)
  const expected = s.meals
  for (const patch of [
    { locked: true },
    { left: true },
    { from: true },
    { timer: 1 },
    { step: 1 },
    { party: { time: '19:00', allow: 90, budget: 0, courses: {} } },
    { recipe: s.meals[tue].recipe },
  ]) {
    const meals = { ...expected, [thu]: { ...expected[thu], ...patch } }
    const next = { ...s, meals }
    assert.throws(() => swap(next))
    assert.throws(() => swap(next, thu, tue))
  }
  assert.throws(() => swap(s, tue, tue))
  delete s.meals[thu]
  assert.throws(() => swap(s))
  s.skipped = { [thu]: true }
  assert.throws(() => swap(s))
})
test('checks each new combination of diners and recipes before applying either change', () => {
  const s = seed(tue)
  s.meals[tue] = setAttendance(s.meals[tue], ['a'])
  s.meals[fri] = setAttendance(s.meals[fri], ['b'])
  s.people.b.diet = 'Veganer'
  const original = structuredClone(s)
  assert.throws(() => swap(s, tue, fri), /Fredag.*Mor/)
  assert.throws(() => swap(s, fri, tue), /Fredag.*Mor/)
  assert.deepEqual(s, original)
})
test('undo preserves unrelated edits and refuses stale changes to either day', () => {
  const s = seed(tue)
  const next = swap(s)
  const live = structuredClone(next)
  live.suggest.a = 'Pizza'
  assert.deepEqual(swap(live, tue, thu, next.meals), { ...s, suggest: { a: 'Pizza' } })
  live.meals[tue].roles[0] = 'c'
  assert.throws(() => swap(live, tue, thu, next.meals), /ændret/)
  assert.throws(() => swap(live, thu, tue, next.meals), /ændret/)
})
test('a swap and simultaneous cooking, locking or diner changes on either day need review', () => {
  const s = seed(tue)
  const local = swap(s)
  for (const patch of [{ timer: 5 }, { locked: true }, { people: ['a', 'b'] }]) {
    const remote = structuredClone(s)
    remote.meals[thu] = { ...remote.meals[thu], ...patch }
    const result = reconcile(s, local, remote)
    assert(result.conflict)
    assert.deepEqual(result.data.meals[thu], local.meals[thu])
    const reversed = reconcile(s, remote, local)
    assert(reversed.conflict)
    assert.deepEqual(reversed.data.meals, remote.meals)
  }
  const unrelated = structuredClone(s)
  unrelated.meals[wed].locked = true
  const merged = reconcile(s, local, unrelated)
  assert(!merged.conflict)
  assert(merged.data.meals[wed].locked)
  assert.equal(merged.data.meals[tue].recipe, s.meals[thu].recipe)
})
