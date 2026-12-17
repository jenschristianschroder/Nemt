import { test } from 'node:test'
import assert from 'node:assert/strict'
import { seed, week, schema, shopping, details, monday, profile, restrictions } from '../lib/model'
import {
  applyPlan,
  period,
  planDay,
  propose,
  planChanged,
  withDiners,
  type Plan,
} from '../lib/planning'
import { reconcile } from '../lib/sync'

const sat = '2026-03-28',
  sun = '2026-03-29',
  mon = '2026-03-30'
test('inclusive date ranges support one evening, DST, and year changes', () => {
  assert.deepEqual(period(sat, sat), [sat])
  assert.deepEqual(period(sat, mon), [sat, sun, mon])
  assert.deepEqual(period('2026-12-31', '2027-01-02'), ['2026-12-31', '2027-01-01', '2027-01-02'])
  assert.deepEqual(period(mon, sat), [])
  assert.deepEqual(period('', sun), [])
  assert.equal(period('2026-01-01', '2026-01-31').length, 31)
  assert.deepEqual(period('2026-01-01', '2026-02-01'), [])
})
test('skipping removes only that dinner and its groceries, persists and can be reversed', () => {
  const s = seed(sat)
  const draft: Plan = {
    [sat]: { ...planDay(s, sat), mode: 'skip' },
    [sun]: { ...planDay(s, sun), mode: 'keep' },
    [mon]: withDiners(planDay(s, mon), ['a', 'b', 'visitor']),
  }
  const guests = { visitor: profile('Anna', 'once'), unused: profile('Tom', 'once') }
  const plan = propose({ ...s, people: { ...s.people, ...guests } }, draft, '')
  const result = schema.parse(applyPlan(s, plan, guests))
  assert.equal(planDay(result, sat).mode, 'skip')
  assert(!result.meals[sat])
  assert(s.meals[sat])
  assert.deepEqual(result.meals[sun], s.meals[sun])
  assert.deepEqual(result.meals[monday(sat)], s.meals[monday(sat)])
  assert.equal(shopping(result, monday(sat), sat).length, 0)
  assert(shopping(result, mon, mon).length)
  assert.deepEqual(result.meals[mon].people, ['a', 'b', 'visitor'])
  assert.equal(result.people.visitor.name, 'Anna')
  assert(!result.people.unused)
  const restored = applyPlan(result, { [sat]: { ...planDay(result, sat), mode: 'plan' } })
  assert(!restored.skipped?.[sat])
  assert.equal(planDay(restored, sat).mode, 'plan')
  assert(schema.safeParse(restored).success)
  assert(!schema.safeParse({ ...result, meals: restored.meals }).success)
})
test('diners change portions and restrictions independently, cleaning up roles and extras', () => {
  const s = seed(sat)
  s.meals[sat].extras.b = 'fish'
  s.people.d.diet = 'Veganer'
  const first = withDiners(planDay(s, sat), ['a', 'c', 'd', 'e', 'f'])
  const second = withDiners(planDay(s, sun), ['a', 'b'])
  const draft = propose(s, { [sat]: first, [sun]: second }, '')
  const saved = applyPlan(s, draft)
  assert.equal(details(saved, sat).portionsMain, 5)
  assert.equal(details(saved, sun).portionsMain, 2)
  assert.equal(saved.meals[sat].roles[1], '')
  assert.deepEqual(saved.meals[sat].extras, {})
  assert.deepEqual(restrictions(saved, saved.meals[sat]).blocks, [])
  assert.equal(s.meals[sat].people.length, 3)
  assert.equal(s.meals[sat].extras.b, 'fish')
  assert.deepEqual(propose(s, draft, ''), draft)
})
test('locked dishes, parties, leftovers and in-progress meals survive bulk planning', () => {
  const s = seed(sat)
  const [a, b, c, d, e, f] = week(sat)
  s.meals[a].locked = true
  s.meals[b].party = { time: '18:00', allow: 90, budget: 0, courses: {} }
  s.meals[c].left = true
  s.meals[d].from = true
  s.meals[d].recipe = s.meals[c].recipe
  s.meals[e].timer = Date.now() + 60000
  s.meals[f].step = 1
  const days = [a, b, c, d, e, f]
  const draft = Object.fromEntries(days.map((day) => [day, withDiners(planDay(s, day), ['a'])]))
  for (const d of days) assert.equal(draft[d].mode, 'keep')
  const saved = schema.parse(applyPlan(s, propose(s, draft, 'Lav energi', true)))
  assert.deepEqual(saved.meals, s.meals)
})
test('edits outside the draft are retained and concurrent changes are detected', () => {
  const s = seed(sat)
  const draft: Plan = { [sat]: { ...planDay(s, sat), mode: 'skip' } }
  const live = structuredClone(s)
  live.meals[sun].locked = true
  assert(!planChanged(live, s, draft))
  assert(applyPlan(live, draft).meals[sun].locked)
  live.meals[sat].people = ['a']
  assert(planChanged(live, s, draft))
  assert(reconcile(s, applyPlan(s, draft), live).conflict)
  assert(planChanged(applyPlan(s, draft), s, draft))
  const other = applyPlan(s, { [sun]: { ...planDay(s, sun), mode: 'skip' } })
  const merged = reconcile(s, applyPlan(s, draft), other)
  assert(!merged.conflict)
  assert.deepEqual(merged.data.skipped, { [sat]: true, [sun]: true })
})
