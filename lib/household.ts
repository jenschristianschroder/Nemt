import { z } from 'zod'
import { type Data, residents, schema, stores, shoppingModes } from './model'
import { same } from './sync'
import { reminderPreferences } from './reminders'

export type Member = {
  id: string
  handle: string
  personId: string | null
  owner: boolean
  votes: number
}
export type Invitation = { id: string; personId: string; owner: boolean; expires: string }
export type Membership = {
  membershipId: string
  accountId: string
  owner: boolean
  ownerVote: string | null
  members: Member[]
  invitations: Invitation[]
}
export function canEditProfile(base: Membership, id: string) {
  if (base.invitations.some((i) => i.personId === id)) return false
  const account = base.members.find((m) => m.personId === id)
  return account ? account.id === base.accountId : base.owner
}

export const profileTypes = z.enum(['home', 'guest', 'archived'])
export type ProfileType = z.infer<typeof profileTypes>

// Keep references to this person in saved dinners, activities, replies and ratings.
// The household lock protects the account and reservation checks in the caller.
export function changeProfileType(data: Data, id: string, type: ProfileType) {
  const person = data.people[id]
  if (!person || person.type === 'once' || person.type === type) return
  if (person.type === 'home' && residents(data).length === 1) return
  const next = { ...data, people: { ...data.people, [id]: { ...person, type } } }
  if (JSON.stringify(next).length <= 480000 && schema.safeParse(next).success) return next
}

// The shared JSON snapshot is also accepted from older clients. Authorize the
// actual field changes, independent of which screen or client submitted them.
export function allowedChanges(
  before: Data,
  after: Data,
  me: Member,
  members: Member[],
  reserved: string[],
) {
  if (!same(before.dismissed, after.dismissed)) return false
  if (!me.owner && !same(before.settings, after.settings)) return false
  const occupied = new Set([...members.map((m) => m.personId), ...reserved])
  for (const id of Object.keys({
    ...before.people,
    ...after.people,
    ...before.suggest,
    ...after.suggest,
  })) {
    const old = before.people[id],
      next = after.people[id]
    // Archive and restore are explicit administrative actions, never ordinary edits.
    if (old?.type === 'archived' || next?.type === 'archived') {
      if (!same(old, next) || before.suggest[id] !== after.suggest[id]) return false
      continue
    }
    const own = id === me.personId
    const managed = me.owner && !occupied.has(id)
    if (before.suggest[id] !== after.suggest[id] && !(own || (managed && next?.type === 'home')))
      return false
    if (same(old, next)) continue
    if (own && old && old.type === next?.type) continue
    if (
      managed &&
      next &&
      (!old || old.type === next.type || (old.type === 'once' && next.type === 'guest'))
    )
      continue
    if (!old && next?.type === 'once') continue
    return false
  }
  return true
}

export const preferences = z.strictObject({
  welcome: z.boolean().optional(),
  store: z.enum(['', ...stores]).optional(),
  mode: z.enum(['', ...shoppingModes]).optional(),
  reminders: reminderPreferences.optional(),
  favourites: z.record(z.string().regex(/^(0|[1-9]\d{0,15})$/), z.literal(true)).optional(),
  dismissed: z.record(z.string().regex(/^[a-zA-Z0-9:-]{1,120}$/), z.iso.date()).optional(),
})
export type Preferences = z.infer<typeof preferences>
