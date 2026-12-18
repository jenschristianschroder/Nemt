import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  type Data,
  seed,
  dinner,
  schema,
  rateRecipe,
  rank,
  votesFor,
  week,
  plus,
  details,
  elapsed,
  shopping,
  setAttendance,
} from '../lib/model'
import { applyPlan, planDay, propose, leftoverOption, type Plan } from '../lib/planning'
import { recommendations, reasonFor } from '../lib/suggestions'
import { emptyEvent } from '../lib/activity'
import { onlyMyReplies } from '../lib/attendance'
import { reconcile } from '../lib/sync'
import { chefRequest } from '../lib/clientChef'
import { chefInput, openAIRequest } from '../lib/chef'

const mon = '2026-03-09',
  tue = plus(mon, 1)
const fresh = (): Data => ({ ...seed(mon), meals: {} })
const draft = (s: Data, dates = week(mon)): Plan =>
  Object.fromEntries(dates.map((d) => [d, planDay(s, d)]))

test('Votes belong to the profile and dish, independent of bookmarks and serving dates', () => {
  const s = fresh()
  const m = dinner(s, 0)
  const up = rateRecipe(s, 12, 'b', 'up')
  assert(!s.ratings)
  assert.deepEqual(up.likes, s.likes)
  assert.equal(rank(up, m, mon)[0], 12)
  const down = rateRecipe(up, 12, 'b', 'down')
  down.likes = { 12: true }
  assert.notEqual(rank(down, m, mon)[0], 12)
  assert.deepEqual(votesFor(down, { ...m, skip: ['b'] }, 12), { up: 0, down: 0 })
  const solo = setAttendance(m, ['a'])
  assert.equal(rank(down, solo, mon)[0], 12)
  assert.notEqual(propose(down, draft(down, [mon]), '')[mon].meal.recipe, 12)
  assert.equal(propose(down, { [mon]: { meal: solo, mode: 'plan' } }, '')[mon].meal.recipe, 12)
  assert.deepEqual(rateRecipe(down, 12, 'b', 'down').ratings, {})
  up.people.b.allergy = 'gluten'
  assert(!recommendations(up, mon, m).includes(12))
  assert(!schema.safeParse(rateRecipe(s, 9, 'b', 'up')).success)
  assert(!schema.safeParse(rateRecipe(s, 10950487, 'a', 'up')).success)
  assert(!schema.safeParse(rateRecipe(s, 12, 'missing', 'up')).success)
  assert(!schema.safeParse({ ...s, ratings: { 12: { a: 'maybe' } } }).success)
  assert(schema.safeParse(up).success)
})

test('Profiles can vote simultaneously, but conflicting edits by the same person need review', () => {
  const s = fresh(),
    a = rateRecipe(s, 12, 'a', 'up'),
    b = rateRecipe(s, 12, 'b', 'down')
  const both = reconcile(s, a, b)
  assert(!both.conflict)
  assert.deepEqual(both.data.ratings, { 12: { a: 'up', b: 'down' } })
  assert(onlyMyReplies(a.ratings, both.data.ratings, 'b'))
  assert(!onlyMyReplies(a.ratings, both.data.ratings, 'a'))
  assert(!onlyMyReplies(a.ratings, {}, null))
  assert(reconcile(s, a, rateRecipe(s, 12, 'a', 'down')).conflict)
  assert.deepEqual(reconcile(a, rateRecipe(a, 12, 'a', 'up'), both.data).data.ratings, b.ratings)
  assert.deepEqual(reconcile(a, a, rateRecipe(a, 12, 'a', 'up')).data.ratings, {})
})

test('Weekly variety leaves space for new dishes and respects a partial week, locks and history', () => {
  const s = fresh()
  for (const n of [12, 13, 14, 15, 16, 17, 18, 19]) s.likes[n] = true
  s.meals[plus(mon, -21)] = dinner(s, 12)
  s.meals[mon] = { ...dinner(s, 13), locked: true }
  const days = week(mon).slice(1)
  const plan = propose(s, draft(s, days), 'Lidt af hvert')
  const dishes = days.map((d) => plan[d].meal.recipe)
  assert.equal(new Set(dishes).size, 6)
  assert(!dishes.includes(12) && !dishes.includes(13))
  assert.equal(dishes.filter((id) => s.likes[id]).length, 1)
  assert.equal(applyPlan(s, plan).meals[mon].recipe, 13)
  assert.deepEqual(propose(s, plan, ''), plan)
})

test('Busy evenings favour low active time and a late reply favours reheating, with local reasons', () => {
  const s = fresh()
  s.calendar = {
    yoga: { ...emptyEvent(mon, ['b']), start: '17:00', finish: '19:00', title: 'Private yoga class' },
  }
  s.attendance = { [tue]: { c: 'late' } }
  const plan = propose(s, draft(s, [mon, tue]), '')
  const saved = applyPlan(s, plan)
  assert(elapsed(s, plan[mon].meal) <= 25)
  assert(details(saved, mon).active <= 12)
  assert.match(reasonFor(s, mon, plan[mon].meal, saved.meals), /Mor er optaget/)
  assert.match(reasonFor(s, tue, plan[tue].meal, saved.meals), /Datter kommer sent/)
  const solo = setAttendance(plan[mon].meal, ['a'])
  assert(!reasonFor(s, mon, solo, saved.meals).includes('Mor'))
  const rated = rateRecipe(rateRecipe(s, plan[mon].meal.recipe, 'b', 'up'), 12, 'a', 'down')
  const payload = chefRequest(rated, [plan[mon].meal, plan[tue].meal], '', 'week', [mon, tue])
  assert(payload.days[0].quick && payload.days[1].reheat)
  assert(payload.days[0].favourites.includes(plan[mon].meal.recipe))
  assert(!payload.days.some((d) => d.options.includes(12)))
  const request = JSON.stringify(openAIRequest(chefInput.parse(payload)))
  assert(!/ratings|Private yoga|Mor|Datter|busyName|lateName/.test(request))
})

test('Sharing fresh food earns credit only within the week and when the expected surplus falls', () => {
  const s = fresh()
  s.meals[mon] = dinner(s, 1)
  const candidate = dinner(s, 68)
  assert.match(reasonFor(s, tue, candidate, s.meals), /babyspinat med mandagens ret/)
  assert.equal(reasonFor(s, plus(mon, 7), candidate, s.meals), '')
  const before = shopping(s, mon).find((item) => item.k === 'spin')!
  assert.equal(before.pack * before.packs - before.total, 80)
  s.pantry[mon + ':spin'] = 120
  assert.equal(reasonFor(s, tue, candidate, s.meals), '')
  // Just a little spinach left would force another pack with more unused food.
  s.pantry[mon + ':spin'] = 121
  assert.equal(reasonFor(s, tue, candidate, s.meals), '')
})

test('Leftovers are optional, preserve both groups and never replace protected or incompatible meals', () => {
  const s = fresh()
  const pair: Plan = {
    [mon]: { mode: 'plan', meal: dinner(s, 5) },
    [tue]: { mode: 'plan', meal: setAttendance(dinner(s, 0), ['a', 'd']) },
  }
  const offer = leftoverOption(s, pair)!
  assert(offer)
  assert(!pair[mon].meal.left)
  assert.equal(pair[tue].meal.recipe, 0)
  const saved = applyPlan(s, {
    [mon]: { mode: 'plan', meal: offer.source },
    [tue]: { mode: 'plan', meal: offer.target },
  })
  assert(schema.safeParse(saved).success)
  assert.equal(details(saved, mon).portionsMain, 5)
  assert.equal(details(saved, tue).time, 10)
  assert.equal(shopping(saved, mon).find((item) => item.k === 'lent')?.total, 5 * 85)
  assert.deepEqual(saved.meals[tue].people, ['a', 'd'])
  assert(!leftoverOption(s, { [mon]: pair[mon], [tue]: { ...pair[tue], mode: 'skip' } }))
  assert(!leftoverOption(s, { [plus(mon, -1)]: pair[mon], [mon]: pair[tue] }))
  assert(!leftoverOption(rateRecipe(s, 5, 'd', 'down'), pair))
  pair[tue].meal.locked = true
  assert(!leftoverOption(s, pair))
  pair[tue].meal.locked = false
  s.people.d.allergy = 'mælk'
  assert(!leftoverOption(s, pair))
})
