import { scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { cookies } from 'next/headers'
import { schema, seed, today } from '../../../lib/model'
import { onlyMyReplies } from '../../../lib/attendance'
import { trackChanges } from '../../../lib/dinner-changes'
import { identity, hash, random, db, json, fail, allow, trusted, aiReady } from '../../../lib/server'
const derive = promisify(scrypt)
async function snapshot(household: string, handle: string) {
  const {
    rows: [row],
  } = await db.query(
    `select h.id,h.data,h.version,a.person_id as "personId",a.reorders,a.carryover
  from households h join accounts a on a.household=h.id
  where h.id=$1 and a.handle=$2`,
    [household, handle],
  )
  return json({ ...row, handle, ai: aiReady() })
}
export async function GET() {
  try {
    const u = await identity()
    return u ? await snapshot(u.household, u.handle) : fail('Log ind først.', 401)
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
      const handle = String(b.handle || '')
        .trim()
        .toLowerCase()
      if (
        !/^[a-z0-9æøå@._+-]{3,80}$/.test(handle) ||
        typeof b.password !== 'string' ||
        b.password.length < 10 ||
        b.password.length > 150
      )
        return fail(
          'Brug mindst 3 tegn uden mellemrum i brugernavnet og mindst 10 tegn i adgangskoden.',
          400,
        )
      if (
        !(await allow('login' + handle, 12, 900)) ||
        !(await allow('ip' + r.headers.get('x-real-ip'), 60, 900))
      )
        return fail('For mange forsøg. Vent 15 minutter.', 429)
      let account
      if (b.action === 'register') {
        // Older signed-out installations can still supply their draft on registration.
        const validated = schema.safeParse(b.data ?? seed(today()))
        if (!validated.success || JSON.stringify(validated.data).length > 480000)
          return fail('Tjek oplysningerne i din madplan.', 400)
        const salt = random(),
          password = salt + ':' + ((await derive(b.password, salt, 64)) as Buffer).toString('hex')
        const c = await db.connect()
        try {
          await c.query('begin')
          const result = b.invite
            ? await c.query(
                'delete from invitations where digest=$1 and expires>now() returning household as id',
                [hash(String(b.invite).trim())],
              )
            : await c.query('insert into households(data,dinner_changes) values($1,$2) returning id', [
                validated.data,
                trackChanges(undefined, validated.data, {}, new Date(), today()),
              ])
          if (!result.rowCount) {
            await c.query('rollback')
            return fail('Koden er brugt eller udløbet.', 400)
          }
          account = (
            await c.query(
              'insert into accounts(handle,hash,household) values($1,$2,$3) returning id,household',
              [handle, password, result.rows[0].id],
            )
          ).rows[0]
          await c.query('commit')
        } catch (e) {
          await c.query('rollback')
          if ((e as { code: string }).code === '23505') return fail('Vælg et andet brugernavn.', 409)
          throw e
        } finally {
          c.release()
        }
      } else {
        account = (await db.query('select id,household,hash from accounts where handle=$1', [handle]))
          .rows[0]
        const [salt, value] = account?.hash.split(':') || [random(), '']
        const key = (await derive(b.password, salt, 64)) as Buffer
        if (!account || !timingSafeEqual(key, Buffer.from(value, 'hex')))
          return fail('Forkert brugernavn eller adgangskode.', 401)
      }
      const token = random()
      await db.query("insert into sessions values($1,$2,now()+interval '30 days')", [
        hash(token),
        account.id,
      ])
      jar.delete('aftensmad')
      jar.set('nemt', token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: r.headers.get('x-forwarded-proto') === 'https' || !!process.env.VERCEL,
        path: '/',
        maxAge: 2592000,
      })
      return await snapshot(account.household, handle)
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
    if (b.action === 'profile') {
      if (b.handle !== u.handle) return fail('Log ind igen.', 403)
      if (b.personId !== null && typeof b.personId !== 'string') return fail('Ugyldig profil.', 400)
      const result = await db.query(
        `update accounts a set person_id=$1
          from households h where a.id=$2 and h.id=a.household
            and ($1::text is null or h.data->'people'->$1::text->>'type' in ('home','guest'))`,
        [b.personId, u.id],
      )
      if (!result.rowCount) return fail('Profilen er ikke gemt endnu. Prøv igen om lidt.', 409)
      return json({ personId: b.personId })
    }
    if (b.action === 'invite') {
      if (!(await allow('invite' + u.id, 10, 3600)))
        return fail('Vent en time, før du laver flere koder.', 429)
      const code = random()
      await db.query("insert into invitations values($1,$2,now()+interval '48 hours')", [
        hash(code),
        u.household,
      ])
      return json({ code })
    }
    if (b.action === 'save' && b.id === u.household) {
      const v = schema.safeParse(b.data)
      if (!v.success || JSON.stringify(v.data).length > 480000)
        return fail('Kontrollér deltagere, mængder og plan for rester.', 422)
      const c = await db.connect()
      try {
        await c.query('begin')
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
        if (row.dinner_time && v.data.settings.dinnerTime === undefined)
          v.data.settings.dinnerTime = row.dinner_time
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
        return json({ version: row.version + 1 })
      } catch (e) {
        await c.query('rollback')
        throw e
      } finally {
        c.release()
      }
    }
    return fail('Ingen adgang.', 403)
  } catch {
    return fail()
  }
}
