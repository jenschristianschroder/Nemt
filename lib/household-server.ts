import { z } from 'zod'
import type { PoolClient } from 'pg'
import { type Data, recipeIds, today } from './model'
import {
  changeProfileType,
  preferences,
  profileTypes,
  type Member,
  type ProfileType,
} from './household'
import { trackChanges } from './dinner-changes'
import { refreshReminders } from './reminder-queue'
import { aiReady, allow, db, fail, hash, json, random } from './server'

type User = { id: string; handle: string; household: string; sessionDigest: string }
type Connection = Pick<PoolClient, 'query'>
export async function snapshot(household: string, account: string, code?: string) {
  const {
    rows: [row],
  } = await db.query(
    `select h.id,h.data,h.version,a.membership_id as "membershipId",a.id as "accountId",a.handle,a.is_owner as owner,
      a.person_id as "personId",a.reorders,a.carryover,a.preferences,a.owner_vote as "ownerVote",
      a.recovery_digest is not null as "recoveryEnabled",
      (select json_agg(json_build_object(
        'id',m.id,'personId',m.person_id,'owner',m.is_owner,
        'handle',case when a.is_owner or m.id=a.id or not exists
          (select 1 from accounts o where o.household=h.id and o.is_owner) then m.handle else '' end,
        'votes',(select count(*) from accounts v where v.household=h.id and v.owner_vote=m.id)
      ) order by m.is_owner desc,m.person_id,m.id) from accounts m where m.household=h.id) as members,
      (select coalesce(json_agg(json_build_object('id',i.id,'personId',i.person_id,'owner',i.is_owner,'expires',i.expires)),'[]')
       from invitations i where a.is_owner and i.household=h.id and i.expires>now()) as invitations
     from households h join accounts a on a.household=h.id where h.id=$1 and a.id=$2`,
    [household, account],
  )
  if (!row) return fail('Log ind igen.', 401)
  return json({
    ...row,
    code,
    ai: aiReady() && row.data.settings.allowAI !== false,
    aiConfigured: aiReady(),
  })
}

// Serialize role changes, code redemption and plan saves on the same row.
// Read membership in a separate statement AFTER acquiring that lock.
export async function lockHousehold(c: Connection, household: string) {
  const {
    rows: [row],
  } = await c.query('select data from households where id=$1 for update', [household])
  return row?.data as Data | undefined
}
export async function accounts(c: Connection, household: string) {
  return (
    await c.query(
      'select id,handle,membership_id as "membershipId",person_id as "personId",is_owner as owner, owner_vote as vote from accounts where household=$1',
      [household],
    )
  ).rows as (Member & { vote: string | null; membershipId: string })[]
}
export async function redeem(c: Connection, code: string) {
  const digest = hash(code.trim())
  const {
    rows: [record],
  } = await c.query('select household from invitations where digest=$1', [digest])
  if (!record) return
  const data = await lockHousehold(c, record.household)
  const {
    rows: [invite],
  } = await c.query(
    `delete from invitations i using accounts a
     where digest=$1 and i.household=$2 and i.expires>clock_timestamp() and i.issuer=a.id
       and a.household=i.household and a.is_owner
     returning i.household as id,i.person_id,i.is_owner`,
    [digest, record.household],
  )
  if (invite && data?.people[invite.person_id]?.type === 'home') return invite
}

const profileId = z
  .string()
  .regex(/^[a-z0-9-]{1,60}$/)
  .refine((id) => !(id in Object.prototype))
const version = z.int().positive()
const commands = z.discriminatedUnion('action', [
  z.object({ action: z.literal('profile'), personId: profileId }),
  z.object({ action: z.literal('assign'), account: z.uuid(), personId: profileId }),
  z.object({ action: z.literal('nominate'), account: z.uuid() }),
  z.object({ action: z.literal('role'), account: z.uuid(), owner: z.boolean() }),
  z.object({
    action: z.literal('remove'),
    account: z.uuid(),
    archiveId: profileId.optional(),
    version: version.optional(),
  }),
  z.object({
    action: z.literal('profileType'),
    personId: profileId,
    type: profileTypes,
    linkedAccount: z.uuid().nullable(),
    version,
  }),
  z.object({
    action: z.literal('relink'),
    account: z.uuid(),
    from: profileId,
    personId: profileId,
    swapWith: z.uuid().nullable(),
    version,
  }),
  z.object({ action: z.literal('invite'), personId: profileId, owner: z.literal(false).optional() }),
  z.object({ action: z.literal('cancelInvite'), id: z.uuid() }),
  z.object({ action: z.literal('preference'), patch: preferences.omit({ favourites: true }) }),
  z.object({
    action: z.literal('favourite'),
    recipe: z.number().int().nonnegative(),
    enabled: z.boolean(),
  }),
])

// Called only under the household lock. Recompute the same review timestamps as a plan save.
async function updateType(
  c: Connection,
  household: string,
  data: Data,
  id: string,
  type: ProfileType,
  expected: number,
) {
  const next = changeProfileType(data, id, type)
  if (!next) return false
  const {
    rows: [row],
  } = await c.query(
    `select dinner_changes, greatest(clock_timestamp(),updated_at) + interval '1 millisecond' as stamp
     from households where id=$1 and version=$2 and not exists
       (select 1 from invitations where household=$1 and person_id=$3 and expires>now())`,
    [household, expected, id],
  )
  if (!row) return false
  const changes = trackChanges(data, next, row.dinner_changes, row.stamp, today())
  await c.query(
    'update households set data=$2,version=version+1,updated_at=$3,dinner_changes=$4 where id=$1',
    [household, next, row.stamp, changes],
  )
  return true
}

export async function manage(user: User, body: Record<string, unknown>) {
  if (body.handle !== user.handle) return fail('Tjek dit login.', 403)
  const parsed = commands.safeParse(body)
  if (!parsed.success) return fail('Tjek oplysningerne.', 400)
  const cmd = parsed.data
  if (cmd.action === 'invite' && !(await allow('invite' + user.id, 10, 3600)))
    return fail('Vent en time, før du laver flere koder.', 429)
  const c = await db.connect()
  let committed = false
  try {
    await c.query('begin')
    const data = await lockHousehold(c, user.household)
    const members = await accounts(c, user.household)
    const me = members.find((m) => m.id === user.id)
    if (!me || !data) return fail('Log ind igen.', 401)
    if (body.membershipId && body.membershipId !== me.membershipId)
      return fail('Hent husstanden igen.', 409)
    const owners = members.filter((m) => m.owner)
    const target = 'account' in cmd ? members.find((m) => m.id === cmd.account) : me
    if (!target) return fail('Medlemmet findes ikke længere.', 409)
    let code: string | undefined
    if (cmd.action === 'preference' || cmd.action === 'favourite') {
      const {
        rows: [row],
      } = await c.query('select preferences from accounts where id=$1 for update', [me.id])
      const next = row.preferences
      if (cmd.action === 'favourite') {
        const ids = new Set(recipeIds(data))
        if (cmd.enabled && !ids.has(cmd.recipe)) return fail('Tjek dine opskrifter.', 409)
        next.favourites = Object.fromEntries(
          Object.entries(next.favourites || {}).filter(([id]) => ids.has(Number(id))),
        )
        if (cmd.enabled) next.favourites[cmd.recipe] = true
        else delete next.favourites[cmd.recipe]
      } else {
        const { dismissed, ...prefs } = cmd.patch
        Object.assign(next, prefs)
        if (dismissed) next.dismissed = { ...next.dismissed, ...dismissed }
      }
      if (JSON.stringify(next).length > 60000) return fail('For mange indstillinger.', 422)
      await c.query('update accounts set preferences=$1 where id=$2', [next, me.id])
    } else if (cmd.action === 'nominate') {
      if (owners.length) return fail('Husstanden har allerede en ejer.', 409)
      await c.query('update accounts set owner_vote=$1 where id=$2', [target.id, me.id])
      if (members.every((m) => m.id === me.id || m.vote === target.id))
        await c.query('update accounts set is_owner=(id=$1), owner_vote=null where household=$2', [
          target.id,
          user.household,
        ])
    } else if (cmd.action === 'profile' && cmd.personId === me.personId) {
      // A retry is harmless.
    } else if (!me.owner) return fail('Kun en ejer kan gøre dette.', 403)
    else if (cmd.action === 'profileType') {
      const linked = members.find((m) => m.personId === cmd.personId)
      if ((linked?.id ?? null) !== cmd.linkedAccount || (linked && cmd.type === 'archived'))
        return fail('Tjek profilens login, før du fortsætter.', 409)
      if (!(await updateType(c, user.household, data, cmd.personId, cmd.type, cmd.version)))
        return fail('Tjek profilen og invitationerne. Mindst én person skal være hjemmeboende.', 409)
    } else if (cmd.action === 'relink') {
      const other = members.find((m) => m.personId === cmd.personId)
      if (
        target.personId !== cmd.from ||
        cmd.personId === cmd.from ||
        data.people[cmd.personId]?.type !== 'home' ||
        (other?.id ?? null) !== cmd.swapWith ||
        (other && data.people[cmd.from]?.type !== 'home')
      )
        return fail('Tilknytningen er ændret. Tjek begge profiler.', 409)
      const changed = await c.query(
        `update households set version=version+1 where id=$1 and version=$2 and not exists
          (select 1 from invitations where household=$1 and person_id=$3 and expires>now())`,
        [user.household, cmd.version, cmd.personId],
      )
      if (!changed.rowCount) return fail('Tjek profilen og eventuelle invitationer igen.', 409)
      // Free one side before the swap to keep the unique index valid at every step.
      if (other) await c.query('update accounts set person_id=null where id=$1', [other.id])
      await c.query('update accounts set person_id=$2 where id=$1', [target.id, cmd.personId])
      if (other) await c.query('update accounts set person_id=$2 where id=$1', [other.id, cmd.from])
      // Consent to reply as a person never transfers to a new profile.
      await c.query(
        'delete from push_devices d using sessions s where d.session_digest=s.digest and s.account=any($1::uuid[])',
        [other ? [target.id, other.id] : [target.id]],
      )
      await c.query(
        `update dinner_access set reply_person=null,reply_digest=null,reply_expires=null
         where account=any($1::uuid[]) and household=$2`,
        [other ? [target.id, other.id] : [target.id], user.household],
      )
    } else if (cmd.action === 'invite' || cmd.action === 'assign' || cmd.action === 'profile') {
      if (
        data.people[cmd.personId]?.type !== 'home' ||
        members.some((m) => m.personId === cmd.personId)
      )
        return fail('Vælg en ledig profil i husstanden.', 409)
      await c.query('delete from invitations where household=$1 and expires<=now()', [user.household])
      if (cmd.action === 'invite') {
        code = random()
        // A reset may have revoked this session while we waited for the household lock.
        const issued = await c.query(
          `insert into invitations(digest,household,expires,issuer,person_id,is_owner)
            select $1,a.household,now()+interval '48 hours',a.id,$4,false
            from accounts a join sessions s on s.account=a.id
            where a.household=$2 and a.id=$3 and s.digest=$5 and s.expires>now() for share of a,s`,
          [hash(code), user.household, user.id, cmd.personId, user.sessionDigest],
        )
        if (!issued.rowCount) return fail('Log ind igen.', 401)
      } else {
        if (target.personId) return fail('Login har allerede en profil.', 409)
        if (
          (
            await c.query('select 1 from invitations where household=$1 and person_id=$2', [
              user.household,
              cmd.personId,
            ])
          ).rowCount
        )
          return fail('Annullér invitationen til profilen først.', 409)
        await c.query('update accounts set person_id=$1 where id=$2', [cmd.personId, target.id])
      }
    } else if (cmd.action === 'cancelInvite') {
      await c.query('delete from invitations where id=$1 and household=$2', [cmd.id, user.household])
    } else {
      if (target.owner && owners.length === 1 && (cmd.action === 'remove' || !cmd.owner))
        return fail('Husstanden skal have mindst én ejer.', 409)
      if (cmd.action === 'remove') {
        if (target.id === me.id) return fail('Du kan ikke fjerne dit eget login.', 409)
        if (
          cmd.archiveId &&
          (target.personId !== cmd.archiveId ||
            !cmd.version ||
            !(await updateType(c, user.household, data, cmd.archiveId, 'archived', cmd.version)))
        )
          return fail('Adgangen er bevaret. Tjek profilen og de hjemmeboende.', 409)
        await c.query(
          "update accounts set membership_id=gen_random_uuid(),household=null,person_id=null,is_owner=false,owner_vote=null,preferences=preferences-'favourites'-'dismissed'-'welcome' where id=$1",
          [target.id],
        )
        for (const table of ['sessions', 'dinner_access', 'connections', 'shopping_receipts'])
          await c.query('delete from ' + table + ' where account=$1', [target.id])
      } else await c.query('update accounts set is_owner=$1 where id=$2', [cmd.owner, target.id])
      if (cmd.action === 'remove' || !cmd.owner)
        await c.query('delete from invitations where issuer=$1', [target.id])
    }
    await c.query('commit')
    committed = true
    if (
      (cmd.action === 'preference' && cmd.patch.reminders) ||
      cmd.action === 'profileType' ||
      cmd.action === 'remove'
    )
      refreshReminders(user.household)
    return snapshot(user.household, user.id, code)
  } catch (e) {
    if ((e as { code: string }).code === '23505')
      return fail('Profilen er allerede valgt eller inviteret.', 409)
    throw e
  } finally {
    if (!committed) await c.query('rollback').catch(() => {})
    c.release()
  }
}
