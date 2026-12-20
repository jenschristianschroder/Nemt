import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  allowedChanges,
  canEditProfile,
  preferences,
  type Membership,
  type Member,
} from '../lib/household'
import { profile, seed, schema, type Data } from '../lib/model'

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
