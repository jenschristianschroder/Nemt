import { cookies } from 'next/headers'
import { encodePassword, matchesPassword, handleSchema, passwordSchema } from '../../../lib/password'
import { schema, today } from '../../../lib/model'
import { registrationPlan } from '../../../lib/onboarding'
import { onlyMyReplies } from '../../../lib/attendance'
import { trackChanges } from '../../../lib/dinner-changes'
import { snapshot, manage, accounts, lockHousehold, redeem } from '../../../lib/household-server'
import { allowedChanges } from '../../../lib/household'
import { refreshReminders } from '../../../lib/reminder-queue'
import { identity, hash, random, db, json, fail, allow, trusted } from '../../../lib/server'
export async function GET() {
  try {
    const u = await identity()
    return u ? await snapshot(u.household, u.id) : fail('Log ind først.', 401)
  } catch {
    return fail()
  }
}
export async function POST(r: Request) {
  if (!trusted(r)) return fail('Ugyldig anmodning.', 403)
  if (!process.env.DATABASE_URL) return fail('Login er ikke tilgængeligt lige nu.')
  try {
    const b = await r.json(),
      jar = await cookies()
    if (b.action === 'logout') {
      await db.query('delete from sessions where digest=$1', [
        hash(jar.get('nemt')?.value ?? jar.get('aftensmad')?.value ?? ''),
      ])
      jar.delete('nemt')
      jar.delete('aftensmad')
      return json({})
    }
    if (['login', 'register'].includes(b.action)) {
      const username = handleSchema.safeParse(b.handle)
      if (!username.success || !passwordSchema.safeParse(b.password).success)
        return fail(
          'Brug mindst 3 tegn uden mellemrum i brugernavnet og mindst 10 tegn i adgangskoden.',
          400,
        )
      const handle = username.data
      if (
        !(await allow('login' + handle, 12, 900)) ||
        !(await allow('ip' + r.headers.get('x-real-ip'), 60, 900))
      )
        return fail('For mange forsøg. Vent 15 minutter.', 429)
      const token = random()
      const registration = b.action === 'register'
      const plan = registration ? registrationPlan(b, today()) : undefined
      if (registration && !plan) return fail('Tjek husstanden, navnene eller invitationskoden.', 400)
      if (
        plan &&
        'data' in plan &&
        (process.env.VERCEL_ENV === 'production' || process.env.NEXT_PUBLIC_INVITE_ONLY === '1')
      )
        return fail('Du skal bruge en invitation for at oprette login.', 403)
      const invite = registration ? (plan && 'invite' in plan ? plan.invite : '') : b.invite
      const known = registration
        ? null
        : (await db.query('select id,household,hash from accounts where handle=$1', [handle])).rows[0]
      const encoded = registration ? await encodePassword(b.password) : undefined
      if (!registration && !(await matchesPassword(b.password, known?.hash)))
        return fail('Forkert brugernavn eller adgangskode.', 401)
      if (!registration && !known.household && !invite)
        return fail('Du har ikke længere adgang. Brug en ny invitationskode for at deltage igen.', 403)
      let account = known
      const c = await db.connect()
      let committed = false
      try {
        await c.query('begin')
        if (registration || !known.household) {
          let values: [string, string, boolean]
          if (plan && 'data' in plan) {
            const result = await c.query(
              'insert into households(data,dinner_changes) values($1,$2) returning id',
              [plan.data, trackChanges(undefined, plan.data, {}, new Date(), today())],
            )
            values = [result.rows[0].id, plan.personId, true]
          } else {
            const join = await redeem(c, String(invite))
            if (!join) return fail('Koden er brugt, annulleret eller udløbet.', 400)
            values = [join.id, join.person_id, false]
          }
          account = registration
            ? (
                await c.query(
                  'insert into accounts(household,person_id,is_owner,handle,hash,preferences) values($1,$2,$3,$4,$5,$6) returning id,household',
                  [...values, handle, encoded, plan?.welcome ? { welcome: true } : {}],
                )
              ).rows[0]
            : (
                await c.query(
                  'update accounts set household=$1,person_id=$2,is_owner=$3 where id=$4 and household is null and hash=$5 returning id,household',
                  [...values, known.id, known.hash],
                )
              ).rows[0]
        } else {
          // A password reset may have completed while scrypt was running.
          account = (
            await c.query(
              'select id,household from accounts where id=$1 and household=$2 and hash=$3 for update',
              [known.id, known.household, known.hash],
            )
          ).rows[0]
        }
        if (!account) return fail('Dit login er ændret. Prøv igen.', 409)
        const previousSession = jar.get('nemt')?.value ?? jar.get('aftensmad')?.value
        if (previousSession)
          await c.query('delete from push_devices where session_digest=$1', [hash(previousSession)])
        await c.query("insert into sessions values($1,$2,now()+interval '30 days')", [
          hash(token),
          account.id,
        ])
        await c.query('commit')
        committed = true
      } catch (e) {
        if ((e as { code: string }).code === '23505')
          return fail('Vælg et andet brugernavn, eller log ind med din eksisterende konto.', 409)
        throw e
      } finally {
        if (!committed) await c.query('rollback').catch(() => {})
        c.release()
      }
      jar.delete('aftensmad')
      jar.set('nemt', token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: r.headers.get('x-forwarded-proto') === 'https' || !!process.env.VERCEL,
        path: '/',
        maxAge: 2592000,
      })
      return await snapshot(account.household, account.id)
    }
    const u = await identity()
    if (!u) return fail('Log ind igen for at fortsætte.', 401)
    if (b.action === 'reorders' || b.action === 'carryover') {
      if (b.handle !== u.handle || typeof b.enabled !== 'boolean') return fail('Tjek din konto.', 403)
      await db.query(
        b.action === 'carryover'
          ? 'update accounts set carryover=$1 where id=$2 and household=$3'
          : 'update accounts set reorders=$1 where id=$2 and household=$3',
        [b.enabled, u.id, u.household],
      )
      return json({ [b.action]: b.enabled })
    }
    if (b.action === 'save' && b.id === u.household) {
      const v = schema.safeParse(b.data)
      if (!v.success || JSON.stringify(v.data).length > 480000)
        return fail('Kontrollér deltagere, mængder og plan for rester.', 422)
      const c = await db.connect()
      try {
        await c.query('begin')
        const previous = await lockHousehold(c, u.household)
        const members = await accounts(c, u.household)
        const me = members.find((m) => m.id === u.id)
        if (!previous || !me) {
          await c.query('rollback')
          return fail('Log ind igen.', 401)
        }
        // Take the clock after acquiring the write lock. A check that finished
        // earlier in the same millisecond must still see this save next time.
        const row = (
          await c.query(
            `with locked as materialized (
              select h.version, h.updated_at, h.dinner_changes, h.data->'people' as people,
              h.data->'calendar' as calendar, h.data->'matches' as matches,
              h.data->'pantryLabels' as labels, h.data->'purchasedFor' as purchases, h.data->'bought' as bought,
              h.data->'carry' as carry,
              h.data->'purchaseLog' as history, h.data->'dismissed' as dismissed,
              h.data->'attendance' as attendance, h.data->'ratings' as ratings, a.person_id,
              h.data->'settings'->>'dinnerTime' as dinner_time, h.data->'meals' as meals
             from households h join accounts a on a.household=h.id
             where h.id=$1 and a.id=$2 for update of h
            ) select *, greatest(clock_timestamp(),updated_at) + interval '1 millisecond' as stamp from locked`,
            [u.household, u.id],
          )
        ).rows[0]
        if (b.membershipId && b.membershipId !== me.membershipId) {
          await c.query('rollback')
          return fail('Medlemskabet er ændret. Hent planen igen.', 409)
        }
        if (b.version !== row.version || (b.personId !== undefined && b.personId !== row.person_id)) {
          await c.query('rollback')
          return fail('Planen er ændret.', 409)
        }
        // Keep fields that older clients omit when saving another part of the household.
        if (row.labels && !v.data.pantryLabels) v.data.pantryLabels = row.labels
        if (row.carry && !v.data.carry) {
          // A legacy client can replace a transfer by entering a new stock count.
          const carry = { ...row.carry }
          for (const key of Object.keys(carry))
            if (v.data.pantry[key] !== undefined || v.data.pantryLabels?.[key]) delete carry[key]
          v.data.carry = carry
        }
        if (row.history && !v.data.purchaseLog) {
          v.data.purchaseLog = { ...row.history }
          for (const key of Object.keys(row.history))
            if (!v.data.bought[key]) delete v.data.purchaseLog![key]
        }
        if (row.dismissed && !v.data.dismissed) v.data.dismissed = row.dismissed
        if (row.calendar && !v.data.calendar) v.data.calendar = row.calendar
        if (row.purchases && !v.data.purchasedFor) {
          // A legacy client can still clear a purchase by changing the weekly total.
          const purchases = { ...row.purchases }
          for (const key of Object.keys(purchases))
            if (row.bought[key] !== v.data.bought[key]) delete purchases[key]
          v.data.purchasedFor = purchases
        }
        if (row.ratings && !v.data.ratings) v.data.ratings = row.ratings
        if (row.attendance && !v.data.attendance) v.data.attendance = row.attendance
        // Carry forward fields omitted by clients predating household settings.
        const settings = previous.settings
        v.data.settings = { ...settings, ...v.data.settings }
        const reserved = (
          await c.query('select person_id from invitations where household=$1 and expires>now()', [
            u.household,
          ])
        ).rows.map((r) => r.person_id)
        if (!allowedChanges(previous, v.data, me, members, reserved)) {
          await c.query('rollback')
          return fail('Du kan ikke ændre disse indstillinger eller profiler.', 403)
        }
        if (settings.allowConnections !== false && v.data.settings.allowConnections === false) {
          await c.query('delete from dinner_access where household=$1', [u.household])
          await c.query(
            'delete from connections where account in (select id from accounts where household=$1)',
            [u.household],
          )
        }
        for (const [d, meal] of Object.entries(v.data.meals)) {
          if (meal.serveAt === undefined && row.meals[d]?.serveAt) meal.serveAt = row.meals[d].serveAt
        }
        if (!onlyMyReplies(row.attendance || {}, v.data.attendance, row.person_id)) {
          await c.query('rollback')
          return fail('Du kan kun svare for din egen profil.', 403)
        }
        if (!onlyMyReplies(row.ratings || {}, v.data.ratings, row.person_id)) {
          await c.query('rollback')
          return fail('Du kan kun vurdere retter med din egen profil.', 403)
        }
        if (!schema.safeParse(v.data).success || JSON.stringify(v.data).length > 480000) {
          await c.query('rollback')
          return fail('Genindlæs Nemt for at hente familiens planer.', 422)
        }
        for (const [k, p] of Object.entries(v.data.matches))
          if (row.matches[k]?.at !== p.at)
            await c.query('insert into price_history(household,item,snapshot) values($1,$2,$3)', [
              u.household,
              k,
              p,
            ])
        const before = {
          ...v.data,
          people: row.people,
          meals: row.meals,
          calendar: row.calendar,
          attendance: row.attendance,
        }
        const changes = trackChanges(before, v.data, row.dinner_changes, row.stamp, today())
        await c.query(
          'update households set version=version+1,data=$1,updated_at=$3,dinner_changes=$4 where id=$2',
          [v.data, u.household, row.stamp, changes],
        )
        await c.query('commit')
        refreshReminders(u.household)
        return json({ version: row.version + 1 })
      } catch (e) {
        await c.query('rollback')
        throw e
      } finally {
        c.release()
      }
    }
    if (b.action === 'save') return fail('Ingen adgang.', 403)
    return await manage(u, b)
  } catch {
    return fail()
  }
}
