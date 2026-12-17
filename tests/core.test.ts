import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  details,
  seed,
  week,
  restrictions,
  setAttendance,
  rank,
  schema,
  shopping,
  toBase,
  estimate,
  timeline,
  elapsed,
  plus,
} from '../lib/model'
import { reconcile } from '../lib/sync'
const d = '2026-12-17',
  w = week(d)[0]
test('mandag til søndag ved årsskifte', () =>
  assert.deepEqual(week('2027-01-02'), [
    '2026-12-28',
    '2026-12-29',
    '2026-12-30',
    '2026-12-31',
    '2027-01-01',
    '2027-01-02',
    '2027-01-03',
  ]))
test('seks forskellige spisende, ekstra portion og gæsten gemmes', () => {
  const s = seed(d),
    m = s.meals[d]
  m.extras.b = 'fish'
  s.meals[d] = setAttendance(m, [...m.people, 'd', 'e', 'f', 'e'])
  const info = details(s, d)
  assert.equal(info.ingredients.pasta, 600)
  assert.equal(info.ingredients.fish, 75)
  assert.equal(restrictions(s, s.meals[d]).unknown.length, 6)
  s.meals[d] = setAttendance(s.meals[d], ['a', 'b', 'c', 'e', 'f'])
  assert.equal(details(s, d).ingredients.pasta, 500)
  assert.equal(s.people.d.name, 'Ældste datter')
  assert.equal(s.meals[w].people.length, 3)
  s.meals[d].people.push('a')
  assert(!schema.safeParse(s).success)
})
test('udelukkelser, tilvalg og allergener i toppings', () => {
  const s = seed(d),
    m = s.meals[d]
  m.people.push('f')
  s.people.f.allergy = 'mælk, soja'
  assert(restrictions(s, m).blocks.length)
  assert(!rank(s, m, w).some((n) => [0, 3, 4, 5, 6, 7].includes(n)))
  m.extras.a = 'meat'
  assert(!rank(s, m, w).length)
})
test('indkøb efter ankomst, pakker og priser', () => {
  const s = seed(d)
  const item = () => shopping(s, w).find((v) => v.k === 'pasta')!
  assert.equal(item().packs, 1)
  s.bought[item().key] = 500
  s.meals[d] = setAttendance(s.meals[d], Object.keys(s.people))
  assert.equal(item().remaining, 100)
  assert.equal(item().packs, 1)
  assert.equal(item().bought, 500)
  s.matches[item().matchKey] = {
    name: 'A',
    store: 'REMA 1000',
    pack: 500,
    price: 20,
    at: d,
    terms: '',
    until: '',
  }
  assert.equal(item().consumption, 24)
  assert.equal(item().cost, 20)
  assert(!estimate(shopping(s, w)).complete)
  s.pantry[item().key] = 100
  assert.equal(item().packs, 0)
  assert.deepEqual(toBase(0.5, 'kg'), [500, 'g'])
  assert.deepEqual(toBase(2, 'dl'), [200, 'ml'])
})
test('selskab, delvis deltagelse, tidsplan og samlet liste', () => {
  const s = seed(d),
    m = s.meals[d]
  m.people = Object.keys(s.people)
  m.party = {
    time: '18:30',
    allow: 40,
    budget: 0,
    courses: { Forret: { recipe: 7, skip: ['a', 'b'] }, Dessert: { recipe: 9, skip: [] } },
  }
  assert(schema.safeParse(s).success)
  assert.equal(elapsed(s, m), 50)
  assert(elapsed(s, m) > m.party.allow)
  assert.equal(shopping(s, w, d).find((v) => v.k === 'tom')!.source[d], 1100)
  assert.equal(shopping(s, w, d).filter((v) => v.k === 'tom').length, 1)
  assert.equal(timeline(s, m).length, 5)
  assert(timeline(s, m).flat().join(' ').includes('18.30'))
})
test('rester købes én gang og skaleres med næste dag', () => {
  const s = seed(d),
    m = s.meals[w],
    n = s.meals[plus(w, 1)]
  n.recipe = m.recipe
  m.left = true
  n.from = true
  n.people.push('d')
  assert.equal(details(s, w).portionsMain, 7)
  assert.equal(details(s, w).ingredients.rice, 525)
  assert(!details(s, plus(w, 1)).ingredients.rice)
})
test('separate rettelser flettes, overlappende kræver valg', () => {
  const s = seed(d),
    a = structuredClone(s),
    b = structuredClone(s)
  a.bought.apple = 1
  b.bought.banana = 2
  const result = reconcile(s, a, b)
  assert(!result.conflict)
  assert.deepEqual(result.data.bought, { apple: 1, banana: 2 })
  b.bought.apple = 3
  assert(reconcile(s, a, b).conflict)
})
