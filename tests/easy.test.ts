import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  type Data,
  details,
  dinner,
  plus,
  recipeFor,
  restrictions,
  schema,
  seed,
  setAttendance,
  week,
} from '../lib/model'
import { parseRecipe } from '../lib/generated'
import { easyChoices, applyEasy, undoEasy } from '../lib/easy'
import { exchangeMeals } from '../lib/planning'

const [mon, tue, wed, thu, , , sun] = week('2026-12-28')
function plan(d = tue) {
  const s = seed(d)
  s.meals = { [d]: dinner(s, 0) }
  return s
}
const kinds = (s: Data, d = tue) => easyChoices(s, d).map((c) => c.kind)
function pasta(s: Data) {
  s.pantry = { [mon + ':spag']: 300, [mon + ':lemon']: 1, [mon + ':basil']: 9 }
  s.bought = { [mon + ':peas']: 450, [mon + ':pesto']: 105 }
  return s
}

test('offer distinct dinners with scaled times and only confirmed stock', () => {
  const s = plan()
  assert.deepEqual(kinds(s), ['fast', 'few'])
  const empty = easyChoices(s, tue)
  assert.ok(empty.every((v) => v.missing.length === v.ingredients.length))
  pasta(s)
  s.meals[thu] = dinner(s, 40)
  const original = structuredClone(s)
  const options = easyChoices(s, tue)
  assert.deepEqual(
    options.map((x) => x.kind),
    ['fast', 'stock', 'swap'],
  )
  assert.equal(new Set(options.map((x) => x.meal.recipe)).size, 3)
  assert.ok(options[0].time <= 15)
  assert.equal(options[1].meal.recipe, 3)
  assert.equal(options[1].missing.length, 0)
  assert.equal(options[2].swap?.to, thu)
  assert.deepEqual(s, original)
  for (const person of Object.values(s.people)) person.portion = 2.25
  const large = easyChoices(s, tue)
  assert.ok(large.length)
  assert.ok(large.every((x) => x.kind !== 'fast' && x.time > 15))
})

test('hold back earlier dinners, manual extras and dated purchases, including fractional portions', () => {
  const s = pasta(plan())
  s.meals[mon] = dinner(s, 55)
  s.meals[wed] = setAttendance(dinner(s, 55), ['b'])
  const pesto = mon + ':pesto'
  const later = details(s, wed).ingredients.pesto
  s.purchasedFor = { [pesto]: [[wed, later]] }
  s.manual[pesto] = { name: 'Vegetarisk pesto', pack: 130, amount: 10, unit: 'g', aisle: 1 }
  s.people.c.portion = 0.75
  // The earlier meal and tonight both include this diner.
  s.bought[pesto] = details(s, mon).ingredients.pesto + later + 100
  const option = easyChoices(s, tue).find((x) => x.kind === 'stock')!
  assert.equal(option.meal.recipe, 3)
  assert.deepEqual(option.missing, [{ key: 'pesto', need: 96.25, missing: 6.25 }])
  s.bought[pesto] += 6.25
  const stocked = easyChoices(s, tue).find((x) => x.kind === 'stock')!
  assert.deepEqual(stocked.missing, [])
  const next = applyEasy(s, tue, stocked)!.data
  assert.deepEqual(next.bought, s.bought)
  assert.deepEqual(next.purchasedFor, s.purchasedFor)
  assert.deepEqual(next.manual, s.manual)
  assert.deepEqual(next.pantry, s.pantry)
  assert.deepEqual(next.meals[wed], s.meals[wed])
})

test('diet, allergens and optional extras follow the actual diners', () => {
  const s = pasta(plan())
  s.meals[tue].extras.b = 'fish'
  const option = easyChoices(s, tue).find((x) => x.kind === 'stock')!
  assert.deepEqual(option.missing, [{ key: 'fish', need: 75, missing: 75 }])
  s.people.a.diet = 'Veganer'
  s.people.b.allergy = 'gluten'
  const next = easyChoices(s, tue)
  assert.ok(next.length)
  for (const v of next) {
    assert.ok(recipeFor(s, v.meal.recipe).vegan)
    assert.equal(restrictions(s, v.meal).blocks.length, 0)
    assert.equal(v.meal.extras.b, 'fish')
  }
  s.people.b.allergy = 'fisk'
  assert.deepEqual(easyChoices(s, tue), [])
})

test('swaps require both meals to be editable, safe for both groups and easier tonight', () => {
  const s = plan()
  s.meals[tue] = setAttendance(s.meals[tue], ['a', 'b'])
  s.meals[thu] = dinner(s, 40)
  s.people.c.diet = 'Veganer'
  assert.ok(!kinds(s).includes('swap'))
  assert.ok(easyChoices(s, tue).every((v) => v.meal.recipe !== 40))
  s.people.c.diet = 'Vegetar'
  assert.ok(kinds(s).includes('swap'))
  for (const patch of [
    { locked: true },
    { step: 2 },
    { timer: 123 },
    { party: { allow: 60, budget: 0, time: '18:30', courses: {} } },
  ]) {
    s.meals[thu] = { ...dinner(s, 40), ...patch }
    assert.ok(!kinds(s).includes('swap'))
    assert.deepEqual(easyChoices(s, thu), [])
  }
  s.meals[wed] = { ...dinner(s, 40), left: true }
  s.meals[thu] = { ...dinner(s, 40), from: true }
  assert.ok(schema.safeParse(s).success)
  assert.ok(!kinds(s).includes('swap'))
  assert.deepEqual(easyChoices(s, wed), [])
  assert.deepEqual(easyChoices(s, thu), [])
  delete s.meals[wed]
  s.meals[thu] = dinner(s, 0)
  s.meals[tue] = dinner(s, 11)
  assert.ok(!kinds(s).includes('swap'))
  s.meals[tue] = dinner(s, 0)
  s.meals[plus(tue, 8)] = dinner(s, 40)
  assert.ok(!kinds(s).includes('swap'))
})

test('Sunday swap across New Year keeps purchases in their own week, preserves date roles and supports undo', () => {
  const s = plan(sun)
  const to = plus(sun, 1)
  s.meals[to] = {
    ...setAttendance(dinner(s, 3), ['b']),
    roles: ['b', '', ''],
    prep: ['Kog vand i elkedlen'],
  }
  s.bought[to + ':spag'] = 500
  const option = easyChoices(s, sun).find((x) => x.swap)!
  assert.equal(option.missing.find((x) => x.key === 'spag')?.missing, 300)
  const result = applyEasy(s, sun, option)!
  assert.deepEqual(result.data.meals[sun].prep, s.meals[to].prep)
  assert.deepEqual(result.data.meals[to].roles, s.meals[to].roles)
  assert.equal(result.data.meals[to].recipe, 0)
  assert.equal(result.data.meals[sun].recipe, 3)
  assert.ok('from' in result.undo)
  assert.deepEqual(exchangeMeals(result.data, result.undo), { data: s })
})

test('a same-week swap releases the moved dish but protects the new dinner and the other dates', () => {
  const s = pasta(plan())
  s.meals[thu] = setAttendance(dinner(s, 3), ['a'])
  const option = easyChoices(s, tue).find((x) => x.kind === 'swap')!
  assert.equal(option.meal.recipe, 3)
  // Thursday's new burrata dish still needs 4 grams of basil.
  assert.deepEqual(option.missing, [{ key: 'basil', need: 9, missing: 4 }])
  s.meals[thu].people.push('b')
  assert.equal(applyEasy(s, tue, option), undefined)
})

test('stale proposals cannot overwrite a changed meal, new stock requirement or another date', () => {
  const s = pasta(plan())
  s.meals[tue].prep = ['Pil hvidløgene']
  s.meals[tue].serveAt = '18:00'
  const choice = easyChoices(s, tue).find((x) => x.kind === 'stock')!
  assert.equal(applyEasy(s, wed, choice), undefined)
  assert.equal(applyEasy({ ...s, bought: {} }, tue, choice), undefined)
  assert.equal(applyEasy({ ...s, meals: { ...s.meals, [wed]: dinner(s, 55) } }, tue, choice), undefined)
  assert.equal(
    applyEasy({ ...s, meals: { [tue]: { ...s.meals[tue], locked: true } } }, tue, choice),
    undefined,
  )
  const { data, undo } = applyEasy({ ...s, likes: { 0: true } }, tue, choice)!
  assert.ok('replacement' in undo)
  assert.equal(data.meals[tue].serveAt, '18:00')
  assert.deepEqual(data.meals[tue].prep, [])
  assert.deepEqual(undoEasy(data, undo), { ...s, likes: { 0: true } })
  data.meals[tue] = { ...data.meals[tue], step: 1 }
  assert.equal(undoEasy(data, undo), undefined)
})

test('unplanned nights use calendar replies, leave skipped dates alone and undo to a blank date', () => {
  const s = plan()
  s.meals = {}
  s.attendance = { [tue]: { c: 'out', b: 'cook' } }
  const option = easyChoices(s, tue)[0]
  assert.deepEqual(option.meal.people, ['a', 'b'])
  assert.equal(option.meal.roles[0], 'b')
  const result = applyEasy(s, tue, option)!
  assert.ok('replacement' in result.undo)
  assert.deepEqual(undoEasy(result.data, result.undo), s)
  assert.deepEqual(easyChoices({ ...s, skipped: { [tue]: true } }, tue), [])
  s.attendance[tue] = { a: 'out', b: 'out', c: 'out' }
  assert.deepEqual(easyChoices(s, tue), [])
})

test('a saved family recipe can win the fastest option without calling AI', () => {
  const s = plan()
  s.custom = {
    12345678: parseRecipe(
      {
        title: 'Tofu med broccoli og citron',
        description: 'En varm salat med tofu.',
        time: 10,
        active: 8,
        ingredients: [
          { key: 'broc', amount: 150 },
          { key: 'tofu', amount: 120 },
          { key: 'lemon', amount: 0.25 },
        ],
        prep: ['Skyl broccoli'],
        steps: [
          { title: 'Steg', body: 'Steg tofutern gyldne.', minutes: 5 },
          { title: 'Anret', body: 'Kog broccolien mør og anret med citron.', minutes: 0 },
        ],
      },
      ['tofu'],
      15,
    ),
  }
  const fast = easyChoices(s, tue)[0]
  assert.equal(fast.meal.recipe, 12345678)
  assert.equal(fast.time, 10)
  assert.ok(schema.safeParse(applyEasy(s, tue, fast)!.data).success)
})
