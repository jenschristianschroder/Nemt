import { test } from 'node:test'
import assert from 'node:assert/strict'
import { monday, plus, seed, schema, dinner, shopping } from '../lib/model'
import {
  addExtras,
  describeExtra,
  dismiss,
  extras,
  parseLines,
  parseLine,
  suggestions,
} from '../lib/extras'
import { checkItem, tripItems, wholeWeek, undoPurchase, setWeeklyPurchase } from '../lib/trip'
import { parseShopping, shoppingRequest } from '../lib/read-extras'
import { reconcile } from '../lib/sync'
import { linkedShopping, shoppingPath } from '../lib/shopping-link'
import { shoppingSummary } from '../lib/shopping-summary'
const w = '2026-03-23'
const text = 'Tandpasta\n2 pakker Servietter'
const rows = parseLines(text)
const empty = () => ({ ...seed(w), meals: {} })
test('typed and reviewed household items use weekly extras and survive changes to dinner', () => {
  assert.deepEqual(rows, [{ name: 'Tandpasta' }, { name: 'Servietter', amount: 2, unit: 'pk.' }])
  assert.deepEqual(parseLine('to pakker Servietter'), rows[1])
  assert.deepEqual(parseLine('1,5 l Saft'), { name: 'Saft', amount: 1.5, unit: 'l' })
  assert.deepEqual(rows.map(describeExtra).map(parseLine), rows)
  assert(!extras.safeParse(parseLines('0 pk. tandpasta')).success)
  assert(!extras.safeParse([{ name: '\n' }]).success)
  assert(!extras.safeParse([{ name: 'Tandpasta\nSpam' }]).success)
  const s = addExtras(empty(), w, rows)
  const manual = Object.values(s.manual)
  assert.equal(manual[0].unspecified, true)
  assert.equal(manual[1].amount, 2)
  assert.equal(schema.safeParse(s).success, true)
  assert.equal(shopping(s, w).length, 2)
  const updated = addExtras({ ...s, meals: { [w]: dinner(s, 0) } }, w, parseLines('2 pk. servietter'))
  assert.equal(Object.keys(updated.manual).length, 2)
  assert.equal(shopping(updated, w).find((v) => v.name === 'Servietter')?.total, 4)
  assert(shopping(updated, w).length > 2)
  const path = shoppingPath(wholeWeek(w))
  const trip = linkedShopping(new URL(path, 'https://nemt.test').search)!
  assert.equal(trip.manual, true)
  assert.equal(tripItems(s, trip).length, 2)
  assert.deepEqual(tripItems(s, { ...trip, manual: false }), [])
  assert.doesNotMatch(
    JSON.stringify(shoppingSummary(updated, trip, 'https://nemt.test')),
    /Servietter|Tandpasta/,
  )
})
test('voice and photo proposals retain missing amounts and flag uncertainty', () => {
  const speech = shoppingRequest({ shopping: true, text: 'Tandpasta og to pakker servietter' })
  assert.equal(speech.store, false)
  const photo = shoppingRequest({ shopping: true, image: 'data:image/jpeg;base64,/9j/AAAA' })
  assert.equal(photo.input[0].content[0].type, 'input_image')
  const result = (items: unknown[]) =>
    parseShopping([{ content: [{ type: 'output_text', text: JSON.stringify({ items }) }] }])
  const draft = result([
    { name: 'Tandpasta', amount: null, unit: null, uncertain: false },
    { name: 'Servietter', amount: 2, unit: 'pk.', uncertain: true },
  ])
  assert.deepEqual(
    draft.map((v) => v.uncertain),
    [false, true],
  )
  assert.deepEqual(draft.map(describeExtra).map(parseLine), rows)
  assert.throws(() => result([{ name: 'Test', amount: -4, unit: 'pk.', uncertain: false }]))
})
function history(offsets: number[]) {
  let s = empty()
  for (const n of offsets) {
    const date = plus(w, n),
      target = monday(plus(date, 7))
    s = addExtras(s, target, [rows[0]])
    const line = tripItems(s, wholeWeek(target))[0]
    s = checkItem(s, line, date).data
  }
  return s
}
test('repurchase suggestions need three regular check-offs, never a weekly balance or a price', () => {
  const due = plus(w, 126)
  const s = history([0, 42, 84])
  assert.equal(suggestions({ ...s, purchaseLog: undefined }, [], due).length, 0)
  assert.equal(suggestions(history([0, 42]), [], due).length, 0)
  assert.equal(suggestions(history([0, 5, 84]), [], due).length, 0)
  assert.equal(suggestions(s, [], plus(w, 90)).length, 0)
  assert.equal(suggestions(s, [], plus(w, 120)).length, 1)
  assert.equal(suggestions(s, [], plus(w, 160)).length, 0)
  const [v] = suggestions(s, [], due)
  assert.equal(v.days, 42)
  assert.equal(v.last, plus(w, 84))
  const ignored = dismiss(s, v)
  assert.deepEqual(ignored.manual, s.manual)
  assert.deepEqual(suggestions(ignored, [], plus(due, 1)), [])
  const extra = addExtras(s, due, [{ name: 'tandpasta' }])
  const [line] = tripItems(extra, wholeWeek(due))
  assert.deepEqual(suggestions(extra, [line], due), [])
  const { data, undo } = checkItem(extra, line, due)
  assert.deepEqual(suggestions(data, [], due), [])
  const undone = undoPurchase(data, undo)!
  assert.deepEqual(undone.purchaseLog, s.purchaseLog)
  assert.deepEqual(suggestions(undone, [], due), [v])
  const uncheck = checkItem(data, tripItems(data, wholeWeek(due))[0], due).data
  assert.deepEqual(uncheck.purchaseLog, s.purchaseLog)
  assert.equal(suggestions({ ...data, dismissed: ignored.dismissed }, [], plus(due, 42)).length, 1)
})
test('simultaneous shopping merges distinct events and keeps each date with its amount', () => {
  const s = addExtras(empty(), w, rows)
  const [a, b] = tripItems(s, wholeWeek(w))
  const mine = checkItem(s, a, w).data,
    theirs = checkItem(s, b, plus(w, 1)).data
  const merged = reconcile(s, mine, theirs)
  assert.equal(merged.conflict, false)
  assert.deepEqual(merged.data.purchaseLog, { ...mine.purchaseLog, ...theirs.purchaseLog })
  const clash = reconcile(s, mine, setWeeklyPurchase(s, a.parts[0], 5, plus(w, 2)))
  assert.equal(clash.conflict, true)
  assert.deepEqual(clash.data.purchaseLog, mine.purchaseLog)
  assert.deepEqual(clash.data.bought, mine.bought)
})
