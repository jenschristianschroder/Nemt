import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dinner, plus, schema, seed, shopping } from '../lib/model'
import {
  applyStock,
  canUndoStock,
  matchStock,
  parseBatch,
  resolveStock,
  stockCatalog,
  stockGroups,
  undoStock,
} from '../lib/pantry'
import { photoInput, parseScan, photoRequest } from '../lib/read-pantry'
import { reconcile } from '../lib/sync'
import { tripItems } from '../lib/trip'

const w = '2026-03-16',
  next = plus(w, 7)
const s = seed(w)
const items = stockCatalog(s)
const egg = matchStock(items, 'Æg')!,
  milk = matchStock(items, 'Mælk')!

test('Danish dictation keeps distinct foods and unknown package sizes', () => {
  const text = 'seks æg, en halv liter mælk og to dåser tomater'
  assert.deepEqual(parseBatch(text), [
    { name: 'Æg', amount: 6, unit: 'stk.' },
    { name: 'Mælk', amount: 500, unit: 'ml' },
    { name: 'Tomater på dåse', hint: 'to dåser tomater' },
  ])
  const batch = parseBatch('0,5 kg havregryn\n2 dl kokosmælk, 3 stk. æg og 2 fed hvidløg')
  assert.deepEqual(
    batch.map((q) => resolveStock(items, q)).map((r) => [r.item.id, r.amount]),
    [
      ['oats', 500],
      ['coco', 200],
      ['egg', 3],
      ['gar', 2],
    ],
  )
  assert.equal(egg.id, 'egg')
  assert.equal(milk.id, 'milk')
  assert.equal(matchStock(items, 'røget paprika')!.id, 'paprika')
  for (const name of ['Tomater på dåse', 'Paprika', 'Yoghurt', 'Korianderfrø', 'Frisk chili'])
    assert.equal(matchStock(items, name), undefined)
  assert.equal(resolveStock(items, parseBatch('2 broccoli')[0]).amount, undefined)
  assert.equal(resolveStock(items, parseBatch('2 poser havregryn')[0]).amount, undefined)
  assert.equal(resolveStock(items, parseBatch('200 g mælk')[0]).amount, undefined)
})
test('setting a total twice is idempotent and adding more is explicit. Undo preserves purchases and other edits', () => {
  const key = w + ':egg'
  const original = { ...s, bought: { [key]: 3 }, purchasedFor: { [key]: [[w, 3] as [string, number]] } }
  const change = applyStock(original, original, w, [{ ...egg, amount: 6 }])
  assert(change.data)
  assert.equal(change.data.pantry[key], 6)
  assert.deepEqual(change.data.bought, original.bought)
  assert.deepEqual(change.data.purchasedFor, original.purchasedFor)
  assert.deepEqual(applyStock(change.data, change.data, w, [{ ...egg, amount: 6 }]).data, change.data)
  const more = applyStock(change.data, change.data, w, [{ ...egg, amount: 2, add: true }]).data!
  assert.equal(more.pantry[key], 8)
  assert(!canUndoStock(more, change.undo))
  assert(!undoStock(more, change.undo))
  const other = { ...change.data, pantry: { ...change.data.pantry, [w + ':milk']: 430 } }
  assert.deepEqual(undoStock(other, change.undo), { ...original, pantry: { [w + ':milk']: 430 } })
  assert.equal(applyStock(other, original, w, [egg]).data, undefined)
  assert.equal(applyStock(original, original, w, [egg, egg]).data, undefined)
  for (const amount of [NaN, -1, Infinity, 1000001])
    assert(!applyStock(original, original, w, [{ ...egg, amount }]).data)
})
test('presence-only pantry entries have no effect on shopping, survive sync, and remain removable', () => {
  const key = w + ':milk'
  const original = {
    ...s,
    meals: {},
    manual: { [key]: { name: 'Mælk', amount: 500, unit: 'ml', pack: 1000, aisle: 1 } },
  }
  const spice = resolveStock(items, { name: 'Garam masala' }).item
  const result = applyStock(original, original, w, [milk, spice])
  assert(result.data)
  const saved = schema.parse(result.data)
  assert.deepEqual(saved.pantry, {})
  assert.deepEqual(shopping(saved, w), shopping(original, w))
  assert.equal(saved.pantryLabels?.[key].name, 'Mælk')
  assert.equal(matchStock(stockCatalog(saved), 'garam masala')?.id, spice.id)
  const remote = applyStock(original, original, w, [egg]).data!
  const merged = reconcile(original, saved, remote)
  assert(!merged.conflict)
  assert.equal(Object.keys(merged.data.pantryLabels!).length, 3)
  const cleared = applyStock(saved, saved, w, [{ ...milk, amount: 0 }]).data!
  assert.equal(cleared.pantryLabels?.[key], undefined)
  assert.equal(Object.keys(undoStock(saved, result.undo)!.pantryLabels!).length, 0)
})
test('one carton is credited only to its target week. The dinner shortlist is first', () => {
  const sun = plus(w, 6)
  const original = { ...s, meals: { [sun]: dinner(s, 0), [next]: dinner(s, 0) }, likes: { '1': true } }
  const trip = { start: sun, end: next, omit: [], manual: true }
  const item = tripItems(original, trip).find((i) => i.k === 'pasta')!
  const grams = item.parts[1].item.total
  const pasta = matchStock(items, 'rigatoni')!
  const result = applyStock(original, original, next, [{ ...pasta, amount: grams }]).data!
  assert.deepEqual(result.pantry, { [next + ':pasta']: grams })
  assert.equal(tripItems(result, trip).find((i) => i.k === 'pasta')!.remaining, item.remaining - grams)
  const groups = stockGroups(result, plus(next, 7), items, ['milk', 'egg'])
  assert.deepEqual(groups[0].items, [milk, egg])
  assert.equal(groups[2].items[0].id, 'pasta')
  assert(groups[3].items.length)
  assert.equal(new Set(groups.flatMap((g) => g.items.map((i) => i.id))).size, items.length)
})
test('photo analysis receives only one image. Names are bounded and suggestions never contain quantities', () => {
  const image = 'data:image/jpeg;base64,/9j/AAAA'
  assert(photoInput.safeParse({ image }).success)
  assert(!photoInput.safeParse({ image, household: 'dummy' }).success)
  assert(!photoInput.safeParse({ image: 'https://example.org/a.jpg' }).success)
  assert(!photoInput.safeParse({ image: image + 'a'.repeat(1800000) }).success)
  const request = photoRequest(image)
  assert.equal(request.store, false)
  assert.equal(request.input[0].content.length, 1)
  assert.equal(request.input[0].content[0].image_url, image)
  const reply = (value: unknown) => [
    { content: [{ type: 'output_text', text: JSON.stringify(value) }] },
  ]
  assert.deepEqual(
    parseScan(
      reply({
        likely: ['Æg', '1 kg', 'æg', 'Spidskommen', '<img>'],
        maybe: [['Skyr', 'Yoghurt', 'Ananas'], ['Æg']],
      }),
    ),
    { likely: ['Æg', 'Spidskommen'], maybe: [['Skyr', 'Yoghurt']] },
  )
  assert.throws(() => parseScan(reply({ likely: [{ name: 'Mælk', amount: 1000 }], maybe: [] })))
  assert.throws(() => parseScan([]))
})
