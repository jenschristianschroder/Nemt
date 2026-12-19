import { test } from 'node:test'
import assert from 'node:assert/strict'
import { emptyEvent } from '../lib/activity'
import { prepareReply, previewInput, replyOutput, replyText, saveInput } from '../lib/dinner-reply'
import { dinner, monday, plus, seed, setAttendance } from '../lib/model'

const date = '2026-03-29'
const origin = 'https://nemt.example'
const tomorrow = plus(date, 1)
function plan() {
  const s = seed(date)
  s.meals = { [date]: dinner(s, 0) }
  return s
}

test('only one date and an explicit personal reply can be previewed, confirmation needs the preview ID', () => {
  for (const reply of ['home', 'late', 'cook', 'out', 'clear']) {
    const input = { date, reply }
    assert(previewInput.safeParse(input).success)
    assert(!saveInput.safeParse(input).success)
    assert(saveInput.safeParse({ ...input, previewId: 'a'.repeat(43) }).success)
  }
  for (const bad of [
    { personId: 'b' },
    { household: 'x' },
    { reply: 'yes' },
    { date: '2026-02-29' },
    { start: date },
    { reply: null },
  ]) {
    const input = { date, reply: 'out', ...bad }
    assert(!previewInput.safeParse(input).success)
    assert(!saveInput.safeParse({ ...input, previewId: 'a'.repeat(43) }).success)
  }
})

test('preview counts fractions, reuses weekly pack rounding, excludes private labels and saves only the reply candidate', () => {
  const s = plan()
  s.people.b.portion = 0.5
  s.people.a.name = 'Private Person'
  s.people.c.allergy = 'Private restriction'
  s.calendar = {
    other: { ...emptyEvent(date, ['a']), title: 'Private event', location: 'Private address' },
  }
  const pasta = monday(date) + ':pasta'
  s.manual[pasta] = { name: 'Private name', unit: 'g', amount: 900, pack: 500, aisle: 2 }
  s.pantry[pasta] = 150
  s.bought[pasta] = 50
  s.meals[tomorrow] = dinner(s, 0)
  const before = structuredClone(s)
  const { summary, answered } = prepareReply(s, 'b', { date, reply: 'out' }, true, origin)
  assert.deepEqual(s, before)
  assert.deepEqual(answered, { ...before, attendance: { [date]: { b: 'out' } } })
  assert.deepEqual(summary.savedPlan, { diners: 3, portions: 2.5 })
  assert.deepEqual(summary.suggestedPlan, { diners: 2, portions: 2 })
  assert.deepEqual(
    summary.suggestedWeeklyShopping?.find((item) => item.item === 'Rigatoni'),
    {
      item: 'Rigatoni',
      fromPacks: 1,
      toPacks: 0,
      packSize: 500,
      unit: 'g',
    },
  )
  const output = replyOutput.parse({ ...summary, previewId: 'x'.repeat(43), status: 'preview' })
  assert.match(replyText(output), /2,5 → 2/)
  assert.doesNotMatch(
    JSON.stringify(output) + replyText(output),
    /Private|allergy|people|calendar|attendance|cookie|household|Vegetar/,
  )
  assert.equal(
    prepareReply(s, 'b', { date, reply: 'out' }, false, origin).summary.suggestedWeeklyShopping,
    null,
  )
  assert.equal(summary.url, origin + '/?middag=' + date)
})

test('everyone out, late guest, cook and clear preserve the saved meal and other replies', () => {
  const s = plan()
  s.attendance = { [date]: { a: 'out', b: 'out' } }
  const out = prepareReply(s, 'c', { date, reply: 'out' }, true, origin)
  assert.deepEqual(out.summary.suggestedPlan, { diners: 0, portions: 0 })
  assert(out.summary.suggestedWeeklyShopping?.every((item) => item.toPacks === 0))
  assert.deepEqual(out.answered.meals, s.meals)
  const cleared = prepareReply(out.answered, 'c', { date, reply: 'clear' }, true, origin)
  assert.equal(cleared.summary.previousReply, 'out')
  assert.deepEqual(cleared.answered, s)
  assert(prepareReply(s, 'c', { date, reply: 'clear' }, true, origin).unchanged)
  assert(prepareReply(s, 'a', { date, reply: 'out' }, true, origin).unchanged)
  const late = prepareReply(plan(), 'd', { date, reply: 'late' }, false, origin)
  assert.equal(late.summary.suggestedPlan?.diners, 4)
  const cook = prepareReply(plan(), 'b', { date, reply: 'cook' }, false, origin)
  assert.match(cook.summary.decisions.join(' '), /laver mad/)
  assert.equal(cook.answered.meals[date].roles[0], 'a')
})

test('locked dinners require manual review, skipped and unplanned dates never create a meal', () => {
  const s = plan()
  s.meals[date] = { ...setAttendance(s.meals[date], ['a', 'b']), locked: true }
  const fixed = prepareReply(s, 'b', { date, reply: 'out' }, true, origin)
  assert.equal(fixed.summary.manualReview, true)
  assert.equal(fixed.summary.suggestedWeeklyShopping, null)
  assert.deepEqual(fixed.answered.meals, s.meals)
  for (const skipped of [false, true]) {
    if (skipped) s.skipped = { [tomorrow]: true }
    const { summary, answered } = prepareReply(s, 'b', { date: tomorrow, reply: 'home' }, true, origin)
    assert.equal(summary.dinner, skipped ? 'skipped' : 'unplanned')
    assert.equal(summary.dish, null)
    assert.equal(summary.savedPlan, null)
    assert.equal(summary.suggestedPlan, null)
    assert.deepEqual(answered, { ...s, attendance: { [tomorrow]: { b: 'home' } } })
  }
})
