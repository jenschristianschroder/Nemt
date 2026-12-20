import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  allowedChanges,
  canEditProfile,
  changeProfileType,
  preferences,
  type Membership,
  type Member,
} from '../lib/household'
import { activeSuggestions, dinner, profile, seed, schema, type Data } from '../lib/model'
import { emptyEvent } from '../lib/activity'
import { matchNames } from '../lib/calendar-import'
import { planDay } from '../lib/planning'

const a = { id: 'one', personId: 'a', handle: 'owner', owner: true, votes: 0 }
const b = { id: 'two', personId: 'b', handle: 'member', owner: false, votes: 0 }
const members = [a, b]
const household: Membership = {
  accountId: a.id,
  membershipId: 'active',
  owner: true,
  ownerVote: null,
  members,
  invitations: [{ id: 'invite', personId: 'c', owner: false, expires: '2027-01-01' }],
}
const before = seed('2026-03-19')
function edit(change: (s: Data) => void, actor: Member = a) {
  const next = structuredClone(before)
  change(next)
  return allowedChanges(before, next, actor, members, ['c'])
}
test('a household needs a resident, with no special profile ID', () => {
  const s = { ...before, meals: {}, people: { other: profile('Eli', 'home') } }
  assert(schema.safeParse(s).success)
  assert(!schema.safeParse({ ...s, people: { other: profile('Eli', 'guest') } }).success)
})
test('changing dining defaults preserves profiles and existing meals, including roles', () => {
  const guest = changeProfileType(before, 'b', 'guest')!
  assert.deepEqual(guest.people.b, { ...before.people.b, type: 'guest' })
  assert.deepEqual(guest.meals, before.meals)
  assert.deepEqual(dinner(guest, 0).people, ['a', 'c'])
  assert.deepEqual(changeProfileType(guest, 'b', 'home'), before)
  const solo = changeProfileType(guest, 'a', 'archived')!
  assert.deepEqual(dinner(solo, 0).people, ['c'])
  assert(!changeProfileType(solo, 'c', 'guest'))
  assert(!changeProfileType(solo, 'c', 'archived'))
  assert(!changeProfileType(solo, 'missing', 'home'))
  assert(
    !changeProfileType(
      { ...solo, people: { ...solo.people, x: profile('Gæst', 'once') } },
      'x',
      'home',
    ),
  )
})
test('archived people retain their history without returning through replies or recurring activities', () => {
  const date = '2026-03-26'
  const saved = {
    ...before,
    suggest: { a: 'Ris', b: 'Suppe' },
    ratings: { 12: { b: 'up' as const } },
    attendance: { [date]: { b: 'cook' as const } },
    calendar: {
      e: { ...emptyEvent(date, ['b']), title: 'Sport', weekly: true, dinner: 'home' as const },
    },
  }
  const archived = changeProfileType(saved, 'b', 'archived')!
  assert(schema.safeParse(archived).success)
  assert.deepEqual(activeSuggestions(archived), [['a', 'Ris']])
  assert.deepEqual(
    activeSuggestions(changeProfileType(archived, 'b', 'guest')!),
    Object.entries(saved.suggest),
  )
  assert.deepEqual(planDay(archived, date).meal.people, ['a', 'c'])
  assert(!planDay(archived, '2026-04-02').meal.people.includes('b'))
  assert(!matchNames(archived, [saved.people.b.name], []).people.length)
  assert.deepEqual(changeProfileType(archived, 'b', 'home'), saved)
  assert(!allowedChanges(archived, saved, a, [a], []))
  assert(!edit((s) => (s.people.d.type = 'archived')))
  assert(!edit((s) => (s.people.d.type = 'home')))
  assert(!edit((s) => (s.people.x = profile('Test', 'archived'))))
})
test('an owner manages only their own and unclaimed profiles', () => {
  assert(canEditProfile(household, 'a'))
  assert(!canEditProfile(household, 'b'))
  assert(!canEditProfile(household, 'c'))
  assert(canEditProfile(household, 'd'))
  assert(!edit((s) => (s.people.b.allergy = 'Peanuts')))
  assert(!edit((s) => (s.people.c.likes = 'Rice')))
  assert(edit((s) => (s.people.d.likes = 'Rice')))
  assert(!edit((s) => delete s.people.b))
  assert(!edit((s) => (s.suggest.b = 'Rice')))
  assert(edit((s) => (s.settings.allowAI = false)))
})
test('members retain meal planning and personal editing without changing other people or defaults', () => {
  assert(!edit((s) => (s.settings.dinnerTime = '19:00'), b))
  assert(!edit((s) => (s.settings.allowConnections = false), b))
  assert(!edit((s) => (s.people.a.name = 'Test'), b))
  assert(!edit((s) => (s.people.b.type = 'guest'), b))
  assert(!edit((s) => (s.people.x = profile('Test', 'guest')), b))
  assert(!edit((s) => (s.dismissed = { milk: '2026-03-19' }), b))
  assert(
    edit((s) => {
      s.people.b.allergy = 'Peanuts'
      s.suggest.b = 'Rice'
      s.people.x = profile('Test', 'once')
      s.meals['2026-03-19'].serveAt = '19:00'
      s.meals['2026-03-19'].people.push('x')
      s.pantry.milk = 1
      s.likes[2] = true
    }, b),
  )
  assert(!edit((s) => (s.people.b.likes = 'Rice'), { ...b, personId: null }))
})
test('personal preferences cannot set a role, grant permissions or invent a shop', () => {
  assert(preferences.safeParse({ store: 'Netto', mode: 'I butik' }).success)
  for (const patch of [
    { owner: true },
    { allowConnections: true },
    { store: 'test' },
    { dismissed: { item: 'yesterday' } },
  ])
    assert(!preferences.safeParse(patch).success)
})
