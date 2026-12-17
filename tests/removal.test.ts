import { test } from 'node:test'
import assert from 'node:assert/strict'
import { details, extrasPrep, monday, schema, seed, shopping, type Data } from '../lib/model'
import { planDay, removeDinner, restoreDinner } from '../lib/planning'
import { reconcile, same } from '../lib/sync'
import { emptyEvent } from '../lib/activity'

const saturday = '2026-02-14',
  sunday = '2026-02-15'
function remove(s: Data, d: string) {
  const result = removeDinner(s, d, s.meals)
  if ('error' in result) throw Error(result.error)
  assert(schema.safeParse(result.data).success)
  return result
}
function leftovers() {
  const s = seed(saturday)
  s.meals[saturday] = { ...s.meals[saturday], recipe: 1, left: true, prep: ['Skyl kikærter'] }
  s.meals[sunday] = {
    ...s.meals[sunday],
    recipe: 1,
    from: true,
    extras: { b: 'fish' },
    prep: ['Tjek at resterne har stået koldt', extrasPrep],
  }
  return schema.parse(s)
}
test('remove one dinner, keep a persistent gap and recalculate groceries without losing purchases', () => {
  const s = seed(saturday)
  const w = monday(saturday)
  s.bought[w + ':pasta'] = 250
  s.likes[0] = true
  s.calendar = { a: { ...emptyEvent(saturday, ['a']), title: 'Træning' } }
  const original = structuredClone(s)
  const { data, undo } = remove(s, saturday)
  assert.deepEqual(s, original)
  assert.equal(data.meals[saturday], undefined)
  assert.equal(planDay(data, saturday).mode, 'skip')
  assert.equal(data.meals[sunday], s.meals[sunday])
  assert.equal(shopping(data, w, saturday).length, 0)
  assert.equal(shopping(data, w).find((item) => item.k === 'pasta')?.bought, 250)
  assert.deepEqual(data.likes, s.likes)
  assert.deepEqual(data.calendar, s.calendar)
  const live = { ...data, suggest: { b: 'Suppe' } }
  assert(same(restoreDinner(live, undo), { ...original, suggest: live.suggest }))
})
test('removing a leftover dinner reduces the previous day to its own portions', () => {
  const s = leftovers()
  assert.equal(details(s, saturday).portionsMain, 6)
  const { data, undo } = remove(s, sunday)
  assert(!data.meals[saturday].left)
  assert.equal(details(data, saturday).portionsMain, 3)
  assert(same(restoreDinner(data, undo), s))
})
test('removing the source keeps the second dinner and recalculates fresh ingredients', () => {
  const s = leftovers()
  const { data, undo } = remove(s, saturday)
  const second = data.meals[sunday]
  assert(!second.from)
  assert.equal(second.recipe, s.meals[sunday].recipe)
  assert.deepEqual(second.prep, [extrasPrep])
  assert.deepEqual(second.people, s.meals[sunday].people)
  assert(details(data, sunday).ingredients.chick > 0)
  assert(same(restoreDinner(data, undo), s))
})
test('undo restores a locked party, selected courses and prep exactly', () => {
  const s = seed(saturday)
  s.meals[saturday] = {
    ...s.meals[saturday],
    locked: true,
    party: { time: '18:30', allow: 100, budget: 250, courses: { Forret: { recipe: 7, skip: [] } } },
    prep: ['Hak løg'],
  }
  const { data, undo } = remove(s, saturday)
  assert.equal(data.meals[saturday], undefined)
  assert(same(restoreDinner(data, undo), s))
})
test('stale removals and undo never overwrite the other family member’s changes', () => {
  const s = leftovers()
  const { data, undo } = remove(s, saturday)
  const other = structuredClone(s)
  other.meals[saturday].locked = true
  assert('error' in removeDinner(other, saturday, s.meals))
  assert(reconcile(s, data, other).conflict)
  assert('error' in removeDinner(data, saturday, data.meals))
  assert(!restoreDinner(s, undo))
  const edited = structuredClone(data)
  edited.meals[sunday].roles[0] = 'c'
  assert(!restoreDinner(edited, undo))
  const cooking = structuredClone(s)
  cooking.meals[sunday].step = 1
  assert('error' in removeDinner(cooking, saturday, s.meals))
  assert('error' in removeDinner(cooking, saturday, cooking.meals))
})
