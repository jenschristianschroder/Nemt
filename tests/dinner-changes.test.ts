import { test } from 'node:test'
import assert from 'node:assert/strict'
import { emptyEvent } from '../lib/activity'
import { changedMeal } from '../lib/calendar'
import { changesInput, dinnerChanges, trackChanges } from '../lib/dinner-changes'
import { dinnerReview, pendingDinners } from '../lib/dinner-review'
import { dinnerSummary } from '../lib/dinner-summary'
import { dinner, plus, seed } from '../lib/model'

const d = '2026-03-29' // Sunday, the clocks change in Denmark.
const next = plus(d, 1)
const origin = 'https://nemt.example'
const check = new Date('2026-03-29T14:00:00.001Z')
const change = new Date('2026-03-29T14:00:00.000Z')
const previous = '2026-03-29T15:59:59.999+02:00'
function plan() {
  const s = seed(d)
  s.meals = { [next]: dinner(s, 1), [d]: dinner(s, 0) }
  return s
}

test('only actionable changes to saved dinners, including a late addition and an absent cook', () => {
  const s = plan()
  s.meals[d].roles = ['a', '', '']
  s.attendance = { [d]: { b: 'late' }, [plus(d, 2)]: { a: 'out' } }
  s.skipped = { [plus(d, 2)]: true }
  assert.deepEqual(pendingDinners(s, d), [])
  s.attendance[d].d = 'late'
  assert.deepEqual(dinnerReview(s, d)?.needs, ['more'])
  s.attendance[d].a = 'out'
  assert.deepEqual(dinnerReview(s, d)?.needs, ['diners', 'cook'])
  s.people.d.portion = 0.5
  assert.deepEqual(dinnerReview(s, d)?.needs, ['fewer', 'cook'])
  s.attendance[d] = { a: 'out', b: 'out', c: 'out' }
  assert.deepEqual(dinnerReview(s, d)?.needs, ['cancel'])
  s.attendance[d] = { a: 'home' }
  s.meals[d].roles[0] = ''
  assert.deepEqual(dinnerReview(s, d)?.needs, ['cook'])
  assert.equal(dinnerSummary(s, d, null, origin).needsReview, true)
  s.meals[d].roles = ['a', 'b', 'c']
  s.attendance[d] = { c: 'late' }
  assert.deepEqual(dinnerReview(s, d)?.needs, ['tasks'])
})

test('only the affected dinner advances, including a different diner with the same portion', () => {
  const s = plan()
  s.attendance = { [d]: { d: 'late' }, [next]: { c: 'out' } }
  const times = trackChanges(undefined, s, {}, change, d)
  const last = change.toISOString()
  assert.deepEqual(times, { [d]: last, [next]: last })
  const edited = structuredClone(s)
  edited.people.a.name = 'Private'
  edited.meals[d].prep = ['Ready']
  edited.bought['rice'] = 1
  assert.deepEqual(trackChanges(s, edited, times, check, d), times)
  edited.attendance = { [d]: { e: 'home' }, [next]: { c: 'out' } }
  const updated = trackChanges(s, edited, times, check, d)
  assert.deepEqual(updated, { [d]: check.toISOString(), [next]: last })
  const result = dinnerChanges(edited, updated, check, last, origin)
  assert.deepEqual(
    result.info.changes.map((v) => v.date),
    [d],
  )
  assert.equal(
    dinnerChanges(edited, updated, check, result.info.checkedAt, origin).info.status,
    'no_changes',
  )
  const resolved = structuredClone(edited)
  resolved.meals[d] = changedMeal(edited, d)!.meal
  delete resolved.meals[next]
  assert.deepEqual(trackChanges(edited, resolved, updated, check, d), {})
  assert.equal(dinnerChanges(resolved, updated, check, previous, origin).info.status, 'no_changes')
})

test('recurring calendar notices are private, respect personal replies and use Danish midnight', () => {
  const s = plan()
  const later = plus(d, 7)
  s.meals[later] = { ...dinner(s, 0), locked: true }
  s.people.a.name = 'Private profile'
  s.people.a.allergy = 'Private restriction'
  s.calendar = {
    first: {
      ...emptyEvent(d, ['a']),
      title: 'Private event',
      notes: 'Private notes',
      location: 'Private address',
      weekly: true,
      cook: 'no',
    },
  }
  const before = structuredClone(s)
  const times = trackChanges(undefined, s, {}, change, d)
  const result = dinnerChanges(s, times, check, previous, origin)
  assert.deepEqual(
    result.info.changes.map((v) => v.date),
    [d, later],
  )
  assert.equal(result.info.changes[1].url, origin + '/?middag=' + later)
  assert.deepEqual(Object.keys(result.info.changes[0]).sort(), ['date', 'decisions', 'dish', 'url'])
  assert.doesNotMatch(
    JSON.stringify([result, times]),
    /Private|roles|people|allergy|household|Vegetar|calendar|attendance|cookie|profile|first/,
  )
  assert.deepEqual(s, before)
  assert.deepEqual(
    pendingDinners(s, d, plus(d, 6)).map((v) => v.date),
    [d],
  )
  const midnight = new Date('2026-03-29T22:00:00Z')
  assert.deepEqual(
    dinnerChanges(s, times, midnight, undefined, origin).info.changes.map((v) => v.date),
    [later],
  )
  s.attendance = { [later]: { a: 'cook' } }
  assert.deepEqual(trackChanges(before, s, times, midnight, next), {})
})

test('legacy decisions have no invented time and invalid checks cannot signal a clear plan', () => {
  const s = plan()
  s.meals[d].roles[0] = ''
  assert.deepEqual(trackChanges(s, s, {}, change, d), {})
  assert.equal(dinnerChanges(s, {}, check, undefined, origin).info.status, 'changes')
  assert.equal(dinnerChanges(s, {}, check, previous, origin).info.status, 'no_changes')
  for (const input of [
    { since: d },
    { since: '2026-03-29T15:00:00' },
    { since: null },
    { person: 'a' },
    { household: 'x' },
  ])
    assert(!changesInput.safeParse(input).success)
  assert.throws(() => dinnerChanges(s, {}, check, 'bad', origin))
  assert.throws(() => dinnerChanges(s, {}, check, '2026-03-29T14:00:00.002Z', origin))
})
