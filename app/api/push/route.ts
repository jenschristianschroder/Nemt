import { z } from 'zod'
import { allow, db, fail, identity, json, trusted } from '../../../lib/server'
import {
  activeDevice,
  notification,
  pushEnabled,
  serverKeys,
  subscription,
} from '../../../lib/push-server'
import { refreshReminders, testReminder } from '../../../lib/reminder-queue'

const actor = { membershipId: z.uuid(), personId: z.string().min(1).max(100) }
const command = z.discriminatedUnion('action', [
  z.strictObject({ ...actor, action: z.literal('status'), endpoint: z.string().max(1800) }),
  z.strictObject({ ...actor, action: z.literal('enable'), subscription }),
  z.strictObject({ ...actor, action: z.literal('disable') }),
  z.strictObject({ ...actor, action: z.literal('test'), endpoint: subscription.shape.endpoint }),
])

export async function GET(request: Request) {
  try {
    if (!pushEnabled()) return fail('Push er slået fra.', 404)
    const user = await identity()
    if (!user) return fail('Log ind først.', 401)
    const id = z.uuid().safeParse(new URL(request.url).searchParams.get('job'))
    const message = id.success && (await notification(id.data, user.sessionDigest))
    return message ? json(message) : fail('Påmindelsen er udløbet.', 404)
  } catch {
    return fail()
  }
}

export async function POST(request: Request) {
  if (!trusted(request, 6000)) return fail('Ugyldig anmodning.', 403)
  try {
    const user = await identity()
    if (!user) return fail('Log ind først.', 401)
    const parsed = command.safeParse(await request.json().catch(() => null))
    if (!parsed.success) return fail('Tjek enheden og profilen.', 400)
    const cmd = parsed.data
    const params = [user.sessionDigest, cmd.membershipId, cmd.personId]
    if (cmd.action === 'disable') {
      await db.query(
        'delete from push_devices where session_digest=$1 and membership_id=$2 and person_id=$3',
        params,
      )
      return json({ enabled: false })
    }
    if (!pushEnabled()) return json({ available: false })
    if (cmd.action === 'enable') {
      if (!(await allow('push-enable:' + user.id, 12, 3600)))
        return fail('Vent med at tilmelde flere enheder.', 429)
      const { endpoint, keys } = cmd.subscription
      await serverKeys()
      // Only a live session for the current membership and selected profile
      // may opt in. Replace stale bindings and their pending jobs atomically.
      const c = await db.connect()
      try {
        await c.query('begin')
        const valid = await c.query(
          `select 1 from sessions s join accounts a on a.id=s.account
          where s.digest=$1 and s.expires>now() and a.membership_id=$2 and a.person_id=$3
          and a.household=$4 for share of s,a`,
          [...params, user.household],
        )
        if (!valid.rowCount) {
          await c.query('rollback')
          return fail('Hent din profil igen.', 409)
        }
        await c.query('delete from push_devices where session_digest=$1', [user.sessionDigest])
        await c.query(
          'insert into push_devices(session_digest,membership_id,person_id,endpoint,keys) values($1,$2,$3,$4,$5)',
          [...params, endpoint, keys],
        )
        await c.query('commit')
      } catch (e) {
        await c.query('rollback').catch(() => {})
        if ((e as { code: string }).code === '23505')
          return fail('Enheden er allerede tilmeldt. Prøv at tilmelde den igen.', 409)
        throw e
      } finally {
        c.release()
      }
      refreshReminders(user.household)
      return json({ enabled: true })
    }
    const {
      rows: [device],
    } = await db.query(
      `select d.id ${activeDevice}
      where d.session_digest=$1 and d.membership_id=$2 and d.person_id=$3 and d.endpoint=$4`,
      [...params, cmd.endpoint],
    )
    if (cmd.action === 'status')
      return json({ available: true, enabled: !!device, publicKey: (await serverKeys()).publicKey })
    if (!device) return fail('Tilmeld enheden igen.', 409)
    if (!(await allow('push-test:' + user.id, 5, 900)))
      return fail('Vent 15 minutter før næste test.', 429)
    await testReminder(device.id)
    return json({ queued: true })
  } catch {
    return fail()
  }
}
