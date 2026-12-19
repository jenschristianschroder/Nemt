import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  details,
  dinner,
  recipeFor,
  recipeIds,
  restrictions,
  savedRecipes,
  schema,
  seed,
  shopping,
  type Data,
  setAttendance,
} from '../lib/model'
import { photo, illustration, recipes } from '../lib/recipes'
import {
  changeLine,
  commitRecipe,
  cookingDates,
  favouriteRecipe,
  startRecipe,
} from '../lib/recipe-edit'
import { exchangeMeals, applyPlan, newRecipe, removeDinner, restoreDinner } from '../lib/planning'
import { chefRequest } from '../lib/clientChef'
import { chefInput } from '../lib/chef'
import { reconcile } from '../lib/sync'
import { type WrittenRecipe } from '../lib/written'
import { matchStock, stockCatalog } from '../lib/pantry'
import { shoppingSummary } from '../lib/shopping-summary'
import { tripItems, wholeWeek } from '../lib/trip'

const mon = '2026-03-23',
  tue = '2026-03-24',
  wed = '2026-03-25'
function plan() {
  const s = seed(mon)
  const meal = () => setAttendance(dinner(s, 1), ['a', 'b'])
  s.meals = { [mon]: meal(), [tue]: meal(), [wed]: { ...meal(), recipe: 0 } }
  s.pantry[mon + ':chick'] = 120
  return s
}
const own = (): WrittenRecipe => ({
  ...startRecipe(plan()),
  title: 'Hjemmelavet mos',
  portions: 4,
  lines: [
    { key: 'potato', amount: 1, unit: 'kg' },
    { key: 'milk', amount: 2, unit: 'dl' },
  ],
  steps: [{ title: 'Mos', body: 'Kog kartoflerne og mos dem med mælken.', minutes: 0 }],
})
function ok(result: ReturnType<typeof commitRecipe>) {
  if ('error' in result) assert.fail(result.error)
  return { ...result, data: schema.parse(JSON.parse(JSON.stringify(result.data))) }
}

test('all Nemt recipes can enter the editor and retain their ingredients and timers', () => {
  const s = plan()
  for (const [index, recipe] of recipes.entries()) {
    const draft = startRecipe(s, index)
    const { data, id } = ok(commitRecipe(s, s, {}, { ...draft, saved: true }))
    const copy = recipeFor(data, id)
    assert.deepEqual(copy.ingredients, recipe.ingredients)
    assert.deepEqual(copy.optional, recipe.optional || [])
    assert.deepEqual(
      copy.steps.map((t) => t[2] || 0),
      recipe.steps.map((t) => t[2] || 0),
    )
    assert.doesNotMatch(JSON.stringify(copy.steps), /[{}]/)
    assert.equal(copy.vegan, !!recipe.vegan, recipe.title)
  }
})

test('the first curry scales independently and pushes the grocery list over the third-can threshold', () => {
  const s = plan(),
    initial = structuredClone(s),
    source = structuredClone(recipes[1])
  const cans = (data: Data) => shopping(data, mon).find((v) => v.k === 'chick')!
  assert.equal(cans(s).packs, 2)
  let draft = startRecipe(s, 1)
  const at = (key: string) => draft.lines.findIndex((l) => l.key === key)
  draft = changeLine(s, draft, draft.lines.length, { key: 'car', amount: 25, unit: 'g' })
  draft = changeLine(s, draft, at('cil'))
  draft = changeLine(s, draft, at('spin'), { key: 'cab', amount: 35, unit: 'g' })
  draft = changeLine(s, draft, at('chick'), { key: 'chick', amount: 180, unit: 'g' })
  draft = changeLine(s, draft, at('coco'), { key: 'coco', amount: 1, unit: 'dl' })
  draft.steps[1].body += ' Tilsæt skiver af gulerod.'
  assert.deepEqual(s, initial)
  assert.equal(cans(s).packs, 2)
  const { id, data } = ok(commitRecipe(s, s, { date: mon, id: 1 }, draft))
  const first = details(data, mon),
    second = details(data, tue)
  assert.equal(first.ingredients.chick, 360)
  assert.equal(first.ingredients.coco, 200)
  assert.equal(first.ingredients.car, 50)
  assert.equal(first.ingredients.cab, 70)
  assert(!first.ingredients.cil && !first.ingredients.spin)
  assert.doesNotMatch(JSON.stringify([first.prep, first.steps]), /spinat|koriander|\{spin\}/i)
  assert.match(JSON.stringify(first.steps), /rødkål/)
  assert.match(first.steps[0][1], /Dræn væsken/)
  assert.equal(second.ingredients.chick, 280)
  assert.equal(second.ingredients.coco, 260)
  assert.deepEqual(second, details(initial, tue))
  assert.equal(cans(data).packs, 3)
  assert.equal(cans(data).pack, 240)
  assert.equal(cans(data).remaining, 520)
  assert.equal(tripItems(data, wholeWeek(mon)).find((v) => v.k === 'chick')!.packs, 3)
  assert.equal(
    shoppingSummary(data, { start: mon, end: tue }, 'https://nemt.example').toBuy.find(
      (v) => v.name === 'Kikærter',
    )?.packs,
    3,
  )
  assert.deepEqual(recipes[1], source)
  assert.deepEqual(s, initial)
  assert.equal(photo(id), illustration)
  assert(!recipeIds(data).includes(id))
  assert(!savedRecipes(data).length)
  assert(recipeIds(favouriteRecipe(data, id)).includes(id))
  const move = exchangeMeals(data, { from: mon, to: tue, expected: data.meals })
  if ('error' in move) assert.fail(move.error)
  assert.equal(details(move.data, tue).ingredients.chick, 360)
  assert.equal(details(move.data, mon).ingredients.chick, 280)
  const removed = removeDinner(move.data, tue, move.data.meals)
  if ('error' in removed) assert.fail(removed.error)
  assert.equal(restoreDinner(removed.data, removed.undo)?.meals[tue].recipe, id)
})

test('write four portions in one step, reopen, edit and use at half yield without retroactive changes', () => {
  const s = plan()
  const { id, data } = ok(commitRecipe(s, s, {}, own()))
  assert.deepEqual(data.meals, s.meals)
  assert.deepEqual(savedRecipes(data), [id])
  assert(data.likes[id] && recipeIds(data).includes(id))
  assert.deepEqual(startRecipe(data, id), own())
  const planned = applyPlan(data, { [mon]: { mode: 'plan', meal: newRecipe(data.meals[mon], id) } })
  assert.deepEqual(details(planned, mon).ingredients, { potato: 500, milk: 100 })
  assert.equal(details(planned, mon).steps.length, 1)
  const draft = startRecipe(planned, id)
  draft.lines[0].amount = 0.8
  draft.title = 'Kartoffelmos'
  const updated = ok(commitRecipe(planned, planned, { id }, draft))
  assert.deepEqual(savedRecipes(updated.data), [updated.id])
  assert(!recipeIds(updated.data).includes(id))
  assert.equal(recipeFor(updated.data, id).title, own().title)
  assert.equal(details(updated.data, mon).ingredients.potato, 500)
  const again = applyPlan(updated.data, {
    [tue]: { mode: 'plan', meal: newRecipe(data.meals[tue], updated.id) },
  })
  assert.equal(details(again, tue).ingredients.potato, 400)
  assert.equal(shopping(again, mon).find((v) => v.k === 'potato')!.total, 900)
  assert.equal(shopping(again, mon).find((v) => v.k === 'milk')!.total, 200)
  assert('error' in commitRecipe(updated.data, planned, { id }, draft))
})

test('editing from either side of planned leftovers changes the pair and buys the food only once', () => {
  for (const date of [mon, tue]) {
    const s = plan()
    s.meals[mon].left = true
    s.meals[tue].from = true
    const draft = startRecipe(s, 1)
    draft.lines.find((l) => l.key === 'chick')!.amount = 150
    draft.saved = true
    const { id, data } = ok(commitRecipe(s, s, { date, id: 1 }, draft))
    assert.deepEqual(cookingDates(data, date), [mon, tue])
    assert.equal(data.meals[tue].recipe, id)
    assert.equal(data.meals[mon].recipe, id)
    assert(data.meals[mon].left && data.meals[tue].from)
    assert.equal(details(data, mon).ingredients.chick, 600)
    assert.deepEqual(details(data, tue).ingredients, {})
    assert.match(details(data, tue).steps[0][0], /resterne/)
    assert.equal(shopping(data, mon).find((v) => v.k === 'chick')!.total, 600)
    assert(recipeIds(data).includes(id))
    const changed = structuredClone(s)
    changed.meals[mon].timer = 1
    assert('error' in commitRecipe(changed, s, { date, id: 1 }, draft))
    assert('error' in commitRecipe(changed, changed, { date, id: 1 }, draft))
  }
})

test('household ingredients work in shopping and pantry, stay out of chef requests and respect allergies', () => {
  const s = plan(),
    draft = own()
  const key = 'own-' + 'b'.repeat(32)
  draft.lines = [{ key, amount: 1, unit: 'kg' }]
  draft.time = 110
  const food = { name: 'Pastinak', unit: 'g', diet: 'vegan' } as const
  const { id, data } = ok(commitRecipe(s, s, { id: 1, date: mon }, draft, { [key]: food }))
  assert.equal(matchStock(stockCatalog(data), 'Pastinak')?.id, key)
  assert.equal(shopping(data, mon).find((v) => v.k === key)?.total, 500)
  assert.equal(
    shoppingSummary(data, { start: mon, end: mon }, 'https://nemt.example').toBuy[0].name,
    food.name,
  )
  const payload = chefInput.parse(chefRequest(data, [data.meals[mon]], '', 'advice'))
  assert(!JSON.stringify(payload).includes('Pastinak'))
  data.people.a.allergy = 'pastinak'
  assert(restrictions(data, data.meals[mon]).blocks.length)
  assert(
    'error' in commitRecipe(s, s, { id: 1, date: mon }, draft, { [key]: { ...food, diet: 'fish' } }),
  )
  const invalid = structuredClone(data)
  delete invalid.ownFoods
  assert(!schema.safeParse(invalid).success)
  assert(!schema.safeParse({ ...data, written: { [id]: { ...draft, photo: '/food/0.webp' } } }).success)
  assert(
    !schema.safeParse({
      ...data,
      written: { [id]: { ...draft, lines: [{ key, unit: 'ml', amount: 10 }] } },
    }).success,
  )
})

test('disjoint family edits merge, while a changed dinner is never overwritten by a stale editor', () => {
  const s = plan(),
    draft = own()
  const a = ok(commitRecipe(s, s, { date: mon, id: 1 }, draft))
  const b = ok(commitRecipe(s, s, { date: tue, id: 1 }, draft))
  const result = reconcile(s, a.data, b.data)
  assert(!result.conflict)
  assert.equal(result.data.meals[mon].recipe, a.id)
  assert.equal(result.data.meals[tue].recipe, b.id)
  assert('error' in commitRecipe(a.data, s, { date: mon, id: 1 }, draft))
  assert('error' in commitRecipe(s, s, {}, { ...draft, lines: [] }))
  assert('error' in commitRecipe(s, s, {}, { ...draft, steps: [] }))
})
