import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mainIds, recipes, photo, foods, illustration } from '../lib/recipes'
import { chefRequest } from '../lib/clientChef'
import { chefInput, readResult, openAIRequest } from '../lib/chef'
import { parseRecipe, nextRecipeId, publicLink } from '../lib/generated'
import {
  schema,
  seed,
  details,
  dinner,
  shopping,
  rank,
  restrictions,
  recent,
  week,
  plus,
  rejected,
} from '../lib/model'
import { planDay, applyPlan, propose } from '../lib/planning'
import { reconcile } from '../lib/sync'
const date = '2026-03-23'
const example = {
  title: 'Broccoli med tofu og citron',
  description: 'En sprød, grøn panderet.',
  time: 18,
  active: 10,
  ingredients: [
    { key: 'broc', amount: 150 },
    { key: 'tofu', amount: 120 },
    { key: 'lemon', amount: 0.25 },
  ],
  prep: ['Skyl broccoli'],
  steps: [
    { title: 'Steg', body: 'Steg tofutern gyldne.', minutes: 8 },
    { title: 'Anret', body: 'Kog broccolien mør og anret med citron.', minutes: 0 },
  ],
}
const one = () => parseRecipe(example, ['broc'], 20)
test('import and generation accept text with the plate, never a supplied photo', () => {
  const id = nextRecipeId()
  assert.equal(photo(id), illustration)
  const recipe = { ...one(), sources: [{ title: 'Kilde', url: 'https://example.com/opskrift' }] }
  const state = seed(date)
  assert(schema.safeParse({ ...state, custom: { [id]: recipe } }).success)
  for (const k of ['photo', 'image', 'imageUrl']) {
    const extra = { [k]: photo(47) }
    assert.throws(() => parseRecipe({ ...example, ...extra }, [], 25))
    assert(!schema.safeParse({ ...state, custom: { [id]: { ...recipe, ...extra } } }).success)
  }
})
test('100 unique main meals have images, computable ingredients and cooking steps', () => {
  assert.equal(new Set(mainIds.map((id) => recipes[id].title)).size, 100)
  const s = seed(date)
  for (const id of mainIds) {
    assert(existsSync('public' + photo(id).split('?')[0]))
    const r = details(s, date, dinner(s, id))
    assert(r.steps.length >= 2 && r.time >= r.active)
    assert(Object.entries(r.ingredients).every(([k, n]) => foods[k] && n > 0))
  }
})
test('four-week history and disjoint AI choices respect manual selections and household feedback', () => {
  let s = seed(date)
  s.likes[12] = true
  const later = plus(date, 7)
  assert.equal(rank(s, dinner(s, 0), later)[0], 12)
  const rejectedState = { ...s, feedback: rejected(s, [12, 12]) }
  assert.notEqual(rank(rejectedState, dinner(s, 0), later)[0], 12)
  for (let w = 1; w < 6; w++) {
    const dates = week(plus(date, w * 7))
    const draft = Object.fromEntries(dates.map((d) => [d, planDay(s, d)]))
    const preselected = w === 1 ? [12] : []
    if (w === 1) draft[dates[6]].meal = { ...dinner(s, 12), locked: true }
    const plan = propose(s, draft, '')
    const days = dates.filter((d) => !plan[d].meal.locked)
    assert.equal(new Set(dates.map((d) => plan[d].meal.recipe)).size, 7)
    if (w === 1) assert.equal(plan[dates[6]].meal.recipe, 12)
    const payload = chefRequest(
      s,
      days.map((d) => plan[d].meal),
      '',
      'week',
      days,
      preselected,
    )
    const parsed = chefInput.parse(payload)
    assert(!JSON.stringify(openAIRequest(parsed)).includes('Datter'))
    const ids = payload.days.flatMap((day) => day.options)
    assert(ids.length >= days.length && ids.length <= days.length * 7)
    assert.equal(new Set(ids).size, ids.length)
    assert(!ids.some((n) => preselected.includes(n)))
    for (const day of payload.days) assert(!day.options.some((id) => recent(s, day.date!).has(id)))
    const repeat = propose(s, draft, 'Gentag sidste uge')
    for (const d of days) assert.equal(repeat[d].meal.recipe, s.meals[plus(d, -7)].recipe)
    s = applyPlan(s, plan)
  }
})
test('new recipes are isolated, scale for shopping, respect restrictions and sync', () => {
  const s = seed(date),
    id = nextRecipeId(),
    second = nextRecipeId()
  const saved = schema.parse({
    ...s,
    custom: { [id]: one() },
    likes: { [id]: true },
    meals: { [date]: dinner(s, id) },
  })
  assert(!s.custom)
  assert(!schema.safeParse({ ...saved, custom: {} }).success)
  assert.equal(details(saved, date).ingredients.broc, 450)
  assert.equal(shopping(saved, date).find((i) => i.k === 'tofu')?.total, 360)
  assert.equal(details(saved, date).steps[0][2], 8)
  assert.equal(details(saved, date).steps[1][2], undefined)
  assert.equal(
    reconcile(s, saved, { ...s, custom: { [second]: one() } }).data.custom?.[second].title,
    example.title,
  )
  saved.people.a.allergy = 'soja'
  assert(restrictions(saved, saved.meals[date]).blocks.length)
  assert(!rank(saved, saved.meals[date], date).includes(id))
})
test('web search sends only the public query and uses real URL annotations', () => {
  const input = chefInput.parse({
    action: 'search',
    query: 'https://www.facebook.com/reel/123/?fbclid=secret#here',
    attendees: [{ allergy: 'mælk' }],
  })
  const request = openAIRequest(input)
  assert.equal(request.input, 'https://www.facebook.com/reel/123/')
  assert(!JSON.stringify(request).includes('mælk'))
  for (const bad of [
    'http://localhost/',
    'https://user:pass@example.com',
    'https://127.0.0.1',
    'file:///etc/hosts',
    'javascript:alert(1)',
  ])
    assert(!publicLink(bad))
  const text = { type: 'output_text', text: 'Kikærter og spinat.' }
  assert.throws(() => readResult(input, [{ content: [text] }]))
  const ref = { type: 'url_citation', title: 'Middag', url: 'https://example.com/middag' }
  assert.deepEqual(
    readResult(input, [
      { content: [{ ...text, annotations: [ref, ref, { ...ref, url: 'javascript:foo' }] }] },
    ]),
    { summary: text.text, sources: [{ title: ref.title, url: ref.url }] },
  )
})
test('recipe results reject disallowed foods, amounts, missing constraints, untrusted steps and allergies', () => {
  const input = chefInput.parse({
    action: 'recipe',
    question: 'Sprød og grøn',
    required: ['broc'],
    maxTime: 25,
    attendees: [{ diet: 'Veganer', allergy: 'mælk', avoid: '', likes: '' }],
  })
  const read = (value: unknown) =>
    readResult(input, [{ content: [{ type: 'output_text', text: JSON.stringify(value) }] }])
  assert.deepEqual(read(example), { recipe: one() })
  assert.throws(() => read({ ...example, time: 31 }))
  assert.throws(() => read({ ...example, title: '{constructor}' }))
  assert.throws(() => read({ ...example, ingredients: example.ingredients.slice(1) }))
  for (const key of ['fish', 'meat', '__proto__', 'egg', 'milk', 'feta', 'unknown', 'tofu', 'salt'])
    assert.throws(() =>
      read({ ...example, ingredients: [...example.ingredients, { key, amount: 45 }] }),
    )
  assert.throws(() => parseRecipe(example, ['rice'], 25))
  assert.throws(() => parseRecipe({ ...example, active: 20 }, [], 25))
  assert.throws(() =>
    parseRecipe(
      { ...example, ingredients: [...example.ingredients, { key: 'spin', amount: -2 }] },
      [],
      25,
    ),
  )
  assert.throws(() => openAIRequest(chefInput.parse({ ...input, required: ['milk'] })))
})
