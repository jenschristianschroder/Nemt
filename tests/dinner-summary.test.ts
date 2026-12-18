import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dinnerSummary, dinnerText, dinnerOutput } from '../lib/dinner-summary'
import { linkedDinner } from '../lib/dinner-link'
import { dinner, seed, details } from '../lib/model'
import { recipes } from '../lib/recipes'
import { emptyEvent } from '../lib/activity'

const d = '2026-03-22'
const origin = 'https://nemt.example'
function family() {
  const s = seed(d)
  s.meals = { [d]: dinner(s, 0) }
  return s
}

test('date links preserve one real date only, with no arbitrary redirect or token', () => {
  assert.equal(linkedDinner('?middag=2028-02-29&token=any'), '2028-02-29')
  for (const s of [
    '?middag=2027-02-29',
    '?middag=2026-07-14&middag=2026-07-15',
    '?middag=https://example.com',
    '?middag=2026-13-01',
    '',
  ])
    assert.equal(linkedDinner(s), undefined)
})
test('unplanned and skipped dinners do not leak a suggested meal or a default time', () => {
  const s = family()
  s.meals = {}
  s.settings.dinnerTime = '19:00'
  const empty = dinnerSummary(s, d, 'a', origin)
  assert.equal(empty.status, 'unplanned')
  assert.equal(empty.dish, null)
  assert.equal(empty.time, null)
  assert.deepEqual(empty.myRoles, [])
  assert.match(dinnerText(empty), /Ingen middag planlagt/)
  s.skipped = { [d]: true }
  const skip = dinnerSummary(s, d, 'a', origin)
  assert.equal(skip.status, 'skipped')
  assert.match(dinnerText(skip), /sprunget over/)
})
test('saved serving time wins over household time and a dinner party has its own time', () => {
  const s = family()
  const read = () => dinnerSummary(s, d, null, origin)
  assert.equal(read().time, null)
  s.settings.dinnerTime = '17:30'
  assert.equal(read().time, '17:30')
  s.meals[d].serveAt = '18:15'
  assert.equal(read().time, '18:15')
  s.meals[d].party = { time: '19:45', allow: 90, budget: 0, courses: {} }
  assert.equal(read().time, '19:45')
  assert.match(dinnerText(read()), /kl\. 19\.45/)
})
test('only caller tasks are copied. Calendar changes are signalled without replacing the saved plan', () => {
  const s = family()
  const tasks = details(s, d).prep
  s.meals[d].prep = [tasks[0]]
  s.people.a.name = 'Private Person'
  s.people.a.allergy = 'Private Allergy'
  s.calendar = {
    test: { ...emptyEvent(d, ['a']), title: 'Private Title', location: 'Private Place', dinner: 'out' },
  }
  const before = structuredClone(s)
  const get = (id: string) => dinnerOutput.parse(dinnerSummary(s, d, id, origin))
  const chef = get('a')
  assert.equal(chef.needsReview, true)
  assert.equal(chef.dish, recipes[0].title)
  assert.equal(chef.url, origin + '/?middag=' + d)
  assert.deepEqual(chef.myRoles, ['Madlavning'])
  assert.deepEqual(chef.prep, tasks.slice(1))
  assert.deepEqual(get('b').myRoles, ['Hjælp'])
  assert.deepEqual(get('c').myRoles, ['Opvask'])
  assert.deepEqual(get('c').prep, [])
  assert.deepEqual(get('').myRoles, [])
  assert.deepEqual(get('unknown').prep, [])
  assert.doesNotMatch(
    JSON.stringify(chef) + dinnerText(chef),
    /Private|Vegetar|allergy|calendar|people|roles\b/,
  )
  assert.deepEqual(s, before)
})
test('custom instructions remain in Nemt and are not passed to an external assistant', () => {
  const s = family()
  const recipe = 1000001
  s.custom = {
    [recipe]: {
      ...recipes[0],
      quick: false,
      vegan: false,
      title: 'Min pastaret',
      prep: ['Private note'],
      steps: [
        ['Kog', 'Kog pasta', 5],
        ['Servér', 'Spis sammen', 0],
      ],
    },
  }
  s.meals[d].recipe = recipe
  const info = dinnerSummary(s, d, 'a', origin)
  assert.equal(info.dish, 'Min pastaret')
  assert.equal(info.prepRemaining, 1)
  assert.deepEqual(info.prep, [])
  assert.doesNotMatch(JSON.stringify(info) + dinnerText(info), /Private note/)
})
