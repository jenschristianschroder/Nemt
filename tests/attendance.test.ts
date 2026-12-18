import { test } from 'node:test'
import assert from 'node:assert/strict'
import { answerDinner, dinnerTime, onlyMyReplies } from '../lib/attendance'
import { emptyEvent } from '../lib/activity'
import { plus, seed, dinner, schema, shopping, type Data } from '../lib/model'
import { applyPlan, planChanged, planDay, exchangeMeals } from '../lib/planning'
import { suggestDinner } from '../lib/calendar'
import { chefRequest } from '../lib/clientChef'
import { reconcile } from '../lib/sync'

const sat = '2026-03-28',
  sun = plus(sat, 1)
const initial = seed(sat)
test('Personal answers leave the calendar, meals and shopping unchanged until reviewed', () => {
  const data = answerDinner(initial, sat, 'b', 'out')
  assert.deepEqual(data.meals, initial.meals)
  assert.deepEqual(data.calendar, initial.calendar)
  assert.deepEqual(shopping(data, sat), shopping(initial, sat))
  assert(!initial.attendance)
  const plan = planDay(data, sat)
  assert.deepEqual(plan.meal.people, ['a', 'c'])
  assert(planChanged(data, initial, { [sat]: plan }))
  assert(!planChanged(data, initial, { [sun]: planDay(data, sun) }))
  const applied = applyPlan(data, { [sat]: plan })
  assert.deepEqual(applied.meals[sat].people, ['a', 'c'])
  assert.notDeepEqual(shopping(applied, sat), shopping(data, sat))
  assert.deepEqual(planDay(answerDinner(data, sat, 'b', ''), sat), planDay(initial, sat))
  const locked = { ...data, meals: { [sat]: { ...initial.meals[sat], locked: true } } }
  assert.equal(planDay(locked, sat).mode, 'keep')
  assert.deepEqual(applyPlan(locked, { [sat]: plan }).meals, locked.meals)
})

test('One-day overrides respect recurring plans, reheat needs and guest volunteers', () => {
  const busy: Data = {
    ...initial,
    calendar: {
      busy: {
        ...emptyEvent(sat, ['b']),
        title: 'Yoga',
        weekly: true,
        start: '17:00',
        finish: '19:00',
        dinner: 'out',
        cook: 'no',
      },
    },
  }
  const late = answerDinner(busy, sat, 'b', 'late')
  const proposal = suggestDinner(late, sat, busy.meals[sat])!
  assert(proposal.late)
  assert(proposal.meal.people.includes('b'))
  assert(!proposal.meal.roles.includes('b'))
  assert(proposal.notes.includes('Gem en portion til Mor'))
  const req = chefRequest(late, [proposal.meal], '', 'week', [sat])
  assert.equal(req.days[0].reheat, true)
  assert(!JSON.stringify(req).includes('Yoga'))
  const ready = answerDinner(late, sat, 'b', 'cook')
  assert.equal(planDay(ready, sat).meal.roles[0], 'b')
  assert(!planDay(ready, plus(sat, 7)).meal.people.includes('b'))
  assert.equal(ready.calendar!.busy.dinner, 'out')
  assert.equal(planDay(answerDinner(busy, sun, 'd', 'cook'), sun).meal.roles[0], 'd')
  assert(planDay(answerDinner(busy, sun, 'd', 'home'), sun).meal.people.includes('d'))
  const restored = answerDinner(ready, sat, 'b', '')
  assert(!planDay(restored, sat).meal.people.includes('b'))
  const away = ['a', 'b', 'c'].reduce((s, k) => answerDinner(s, sun, k, 'out'), initial)
  assert.equal(planDay(away, sun).mode, 'skip')
  assert(away.meals[sun])
})
test('Concurrent replies for a new date merge per person and conflicting replies need review', () => {
  const a = answerDinner(initial, sat, 'a', 'home'),
    b = answerDinner(initial, sat, 'b', 'cook')
  const merged = reconcile(initial, a, b)
  assert(!merged.conflict)
  assert.deepEqual(merged.data.attendance, { [sat]: { a: 'home', b: 'cook' } })
  assert(onlyMyReplies(a.attendance, merged.data.attendance, 'b'))
  assert(!onlyMyReplies(a.attendance, merged.data.attendance, 'a'))
  assert(!onlyMyReplies(a.attendance, {}, null))
  assert(reconcile(initial, a, answerDinner(initial, sat, 'a', 'late')).conflict)
  const cleared = reconcile(a, answerDinner(a, sat, 'a', ''), merged.data)
  assert(!cleared.conflict)
  assert.deepEqual(cleared.data.attendance, b.attendance)
  assert(!schema.safeParse(answerDinner(initial, sat, 'missing', 'home')).success)
  assert(!schema.safeParse({ ...initial, attendance: { [sat]: { b: 'maybe' } } }).success)
})
test('Dinner times stay with the day. Party times take precedence over family defaults', () => {
  const s = seed(sat)
  assert.equal(dinnerTime(s, s.meals[sat]), undefined)
  s.settings.dinnerTime = '18:15'
  assert.equal(dinnerTime(s, s.meals[sat]), '18:15')
  s.meals[sat].serveAt = '19:30'
  const result = exchangeMeals(s, { from: sat, to: sun, expected: s.meals })
  assert('data' in result)
  assert.equal(dinnerTime(s, result.data.meals[sat]), '19:30')
  assert.equal(dinnerTime(s, result.data.meals[sun]), '18:15')
  assert.equal(
    dinnerTime(s, { ...dinner(s, 0), party: { time: '17:45', allow: 60, budget: 0, courses: {} } }),
    '17:45',
  )
  assert(schema.safeParse(s).success)
  s.meals[sat].serveAt = '25:00'
  assert(!schema.safeParse(s).success)
})
