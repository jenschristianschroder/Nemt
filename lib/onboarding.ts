import { z } from 'zod'
import { type Data, diets, emptyHousehold, profile, residents, schema, seed, uid } from './model'

const name = z.string().trim().min(1).max(52)
export const householdSetup = z.strictObject({
  name: z.string().trim().max(52),
  owner: z.strictObject({ name, diet: z.enum(diets), allergy: z.string().trim().max(200) }),
  people: z.array(z.strictObject({ name, type: z.enum(['home', 'guest']) })).max(59),
})
export type HouseholdSetup = z.infer<typeof householdSetup>
type Registration =
  { invite: string; welcome: boolean } | { data: Data; personId: string; welcome: boolean }

// An invitation can only select the profile reserved by its issuer. Never fall
// back to creating another household when a recipient leaves the code blank.
export function registrationPlan(b: Record<string, unknown>, now: string): Registration | undefined {
  const mode = b.registration
  if (mode === 'join' || (mode === undefined && b.invite)) {
    if (mode === 'join' && (b.setup !== undefined || b.personId !== undefined || b.data !== undefined))
      return
    const invite = typeof b.invite === 'string' && b.invite.trim()
    if (invite && invite.length <= 100) return { invite, welcome: true }
    return
  }
  if (mode === 'new') {
    if (b.invite !== undefined || b.personId !== undefined || b.data !== undefined) return
    const parsed = householdSetup.safeParse(b.setup)
    if (!parsed.success) return
    const { name, owner, people } = parsed.data
    const personId = uid()
    const data = emptyHousehold({
      [personId]: { ...profile(owner.name, 'home', owner.diet), allergy: owner.allergy },
    })
    if (name) data.settings.name = name
    for (const person of people) data.people[uid()] = profile(person.name, person.type)
    return { data, personId, welcome: true }
  }
  if (b.setup !== undefined) return
  if (mode === 'sample') {
    if (b.invite !== undefined || b.data !== undefined || typeof b.personId !== 'string') return
    const data = seed(now)
    if (residents(data).includes(b.personId)) return { data, personId: b.personId, welcome: false }
    return
  }
  // Older clients explicitly selected a sample portrait or supplied a complete plan.
  if (mode !== undefined || (!b.data && !b.personId)) return
  const result = schema.safeParse(b.data ?? seed(now))
  if (!result.success || JSON.stringify(result.data).length > 480000) return
  const personId = b.personId ?? residents(result.data)[0]
  if (typeof personId === 'string' && result.data.people[personId]?.type === 'home')
    return { data: result.data, personId, welcome: false }
}
