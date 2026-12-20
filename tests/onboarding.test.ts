import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dinner, residents, schema, seed } from '../lib/model'
import { registrationPlan } from '../lib/onboarding'

const now = '2026-03-19'
const setup = {
  name: '  Søhuset ',
  owner: { name: ' Sofie ', diet: 'Vegetar', allergy: ' soja ' },
  people: [
    { name: 'Kim', type: 'home' },
    { name: 'Liv', type: 'guest' },
  ],
}

test('a new household contains only the requested profiles and starts without dinner or shopping data', () => {
  const result = registrationPlan({ registration: 'new', setup }, now)
  assert(result && 'data' in result && result.welcome)
  const { data, personId } = result
  assert(schema.safeParse(data).success)
  assert.equal(data.settings.name, 'Søhuset')
  assert.equal(data.people[personId].name, 'Sofie')
  assert.equal(data.people[personId].diet, 'Vegetar')
  assert.equal(data.people[personId].allergy, 'soja')
  assert.equal(Object.keys(data.people).length, 3)
  assert(!Object.keys(data.people).some((k) => k in seed(now).people))
  assert.deepEqual(
    dinner(data, 0).people.map((k) => data.people[k].name),
    ['Sofie', 'Kim'],
  )
  assert.equal(data.people[residents(data)[1]].diet, 'Uafklaret')
  for (const key of ['meals', 'pantry', 'manual', 'bought', 'likes'] as const)
    assert.deepEqual(data[key], {})
})

test('a sole resident needs no additional people, dietary assumptions or household name', () => {
  const result = registrationPlan(
    {
      registration: 'new',
      setup: {
        name: ' ',
        owner: { name: 'Eli', diet: 'Uafklaret', allergy: '' },
        people: [],
      },
    },
    now,
  )
  assert(result && 'data' in result)
  assert.equal(result.data.settings.name, undefined)
  assert.deepEqual(dinner(result.data, 0).people, [result.personId])
  assert.equal(result.data.people[result.personId].allergy, '')
  assert(schema.safeParse(result.data).success)
})

test('an invitation cannot silently create a household or select someone else’s profile', () => {
  assert.deepEqual(registrationPlan({ registration: 'join', invite: ' abc ' }, now), {
    invite: 'abc',
    welcome: true,
  })
  for (const body of [
    { registration: 'join' },
    { registration: 'join', invite: '   ' },
    { registration: 'join', invite: 'abc', personId: 'b' },
    { registration: 'join', invite: 'abc', setup },
    { registration: 'sample', personId: 'd' },
    { registration: 'new', setup, invite: 'abc' },
    { registration: 'new', setup, personId: 'a' },
    { registration: 'new', setup, data: seed(now) },
    { registration: 'new', setup: { ...setup, owner: { ...setup.owner, name: '  ' } } },
    { registration: 'new', setup: { ...setup, people: [{ name: 'Guest', type: 'archived' }] } },
    { registration: 'new', setup: { ...setup, people: [{ name: 'Kim', type: 'home', owner: true }] } },
    { registration: 'new', setup: { ...setup, people: Array(60).fill(setup.people[0]) } },
    { registration: 'unknown' },
    {},
  ])
    assert.equal(registrationPlan(body, now), undefined)
})

test('sample data, old clients with a chosen portrait and existing plans remain compatible', () => {
  const data = seed(now)
  const expected = { data, personId: 'b', welcome: false }
  assert.deepEqual(registrationPlan({ registration: 'sample', personId: 'b' }, now), expected)
  assert.deepEqual(registrationPlan({ personId: 'b', invite: '' }, now), expected)
  assert.deepEqual(registrationPlan({ personId: 'b', data }, now), expected)
  assert.deepEqual(registrationPlan({ personId: 'b', data, invite: 'old' }, now), {
    invite: 'old',
    welcome: true,
  })
})
