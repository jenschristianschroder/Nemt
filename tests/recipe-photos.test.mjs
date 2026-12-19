import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { migrate } from '../db/runner.mjs'
import { checkPhotos, verifyPhoto, version } from '../scripts/recipe-photos.mjs'
import reviews from '../lib/recipe-photos.json' with { type: 'json' }
import { foods, illustration, photo, recipes } from '../lib/recipes.ts'
import { details, dinner, seed, shopping } from '../lib/model.ts'
import { tripItems, wholeWeek } from '../lib/trip.ts'

const image = (id) => readFileSync('public/food/' + id + '.webp')
const date = '2026-03-23'

test('every catalogue image is reviewed or held outside the published assets', () => {
  const { approved, held } = checkPhotos()
  assert.equal(approved + held, recipes.length)
  for (const [id, r] of recipes.entries()) {
    if (reviews[id].hold) {
      assert.equal(photo(id), illustration)
      assert(!existsSync('public/food/' + id + '.webp'))
      assert(existsSync('design/photo-review/' + id + '.webp'))
    } else assert.equal(photo(id), '/food/' + id + '.webp?v=' + reviews[id].approved.slice(0, 12))
    for (const k of r.optional ?? []) {
      assert(r.ingredients[k] > 0 && foods[k], r.title + ' ' + k)
      assert.match(r.steps.flat().join(' '), /evt\.|valgfri/i, r.title)
    }
  }
  assert.throws(() => checkPhotos([...recipes, recipes[46]]), /Missing reviewed photo/)
})

test('the quesadilla photo matches even though the beans are inside', () => {
  assert.deepEqual(reviews[46].visible, ['wrap', 'spin', 'corn', 'cheese'])
  assert(recipes[46].ingredients.kidney)
  verifyPhoto(46, recipes[46], image(46), reviews[46])
})

test('missing visible toppings block publication even with a newly computed digest', () => {
  for (const [id, key] of [
    [47, 'cab'],
    [47, 'cil'],
    [48, 'tomato'],
    [40, 'car'],
    [43, 'cuc'],
  ]) {
    const bytes = image(id)
    const r = structuredClone(recipes[id])
    const review = reviews[id]
    verifyPhoto(id, r, bytes, review)
    delete r.ingredients[key]
    const approved = version(id, r, bytes, review.visible)
    assert.throws(() => verifyPhoto(id, r, bytes, { ...review, approved }), /missing ingredient/)
  }
})

test('new, unresolved, replaced and stale photo approvals cannot publish', async () => {
  const r = recipes[47]
  const bytes = image(47)
  const review = reviews[47]
  for (const blocked of [
    undefined,
    { hold: 'uncertain' },
    { ...review, hold: 'mismatch' },
    { ...review, visible: [] },
  ])
    assert.throws(() => verifyPhoto(47, r, bytes, blocked), /needs review/)
  assert.throws(() => verifyPhoto(47, r, image(48), review), /changed/)
  assert.throws(() => verifyPhoto(47, r, bytes, { ...review, visible: ['taco'] }), /changed/)
  assert.throws(
    () => verifyPhoto(47, { ...r, ingredients: { ...r.ingredients, cab: 75 } }, bytes, review),
    /changed/,
  )
  const catalogue = structuredClone(recipes)
  catalogue[47].steps[2][1] = 'Fyld dine tacos.'
  await assert.rejects(migrate({ query: assert.fail }, [], catalogue), /changed for #47/)
})

test('cauliflower tacos scale fresh cabbage and coriander through the recipe and selected shopping list', () => {
  const s = seed(date)
  s.meals = { [date]: dinner(s, 47) }
  const steps = details(s, date).steps.flat().join(' ')
  assert.match(
    steps,
    /Snit rødkålen fint.*Fordel den snittede rødkål.*drys med frisk koriander lige før servering/,
  )
  for (const portion of [1, 0.5]) {
    s.people.c.portion = portion
    const info = details(s, date)
    for (const [k, amount] of [
      ['cab', 50],
      ['cil', 4],
    ]) {
      const expected = (2 + portion) * amount
      assert.equal(info.ingredients[k], expected)
      assert.equal(shopping(s, date).find((v) => v.k === k).total, expected)
      assert.equal(tripItems(s, wholeWeek(date)).find((v) => v.k === k).remaining, expected)
    }
  }
})

test('burger tomato is required and optional garnishes stay separate from the shopping list', () => {
  const s = seed(date)
  s.meals = { [date]: dinner(s, 48) }
  assert.match(details(s, date).steps.flat().join(' '), /Skær tomaten i skiver.*tomatskiver/)
  assert.equal(shopping(s, date).find((v) => v.k === 'tomato').total, 180)
  s.meals[date] = dinner(s, 43)
  assert.equal(details(s, date).optional.pars, 9)
  assert(!shopping(s, date).some((v) => v.k === 'pars'))
  assert.equal(shopping(s, date).find((v) => v.k === 'cuc').total, 0.75)
})
