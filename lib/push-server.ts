import { generateVAPIDKeys, sendNotification } from 'web-push'
import { z } from 'zod'
import { db, hash } from './server'
import { type Data } from './model'
import { quiet, type Reminders, type Reminder, reminders } from './reminders'

// Browser input must never turn this server into an arbitrary HTTP client.
// Restrict HTTPS authorities and paths before passing them to web-push.
const endpoint = z
  .string()
  .max(1800)
  .regex(
    /^https:\/\/(?:web\.push\.apple\.com\/|fcm\.googleapis\.com\/(?:fcm\/send|wp)\/|updates\.push\.services\.mozilla\.com\/wpush\/|[a-z0-9.-]+\.notify\.windows\.com\/)[a-zA-Z0-9_~./:%?=+&-]+$/,
  )
export const subscription = z.object({
  endpoint,
  keys: z.strictObject({
    p256dh: z.string().regex(/^B[A-Za-z0-9_-]{86}$/),
    auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
  }),
})

export function pushEnabled() {
  if (process.env.VERCEL) return process.env.VERCEL_ENV === 'production'
  return (
    process.env.NEMT_LOCAL_PUSH === '1' &&
    !!process.env.DATABASE_URL &&
    ['127.0.0.1', 'localhost'].includes(new URL(process.env.DATABASE_URL).hostname)
  )
}

// Generate on first use, once across all instances and redeployments.
// Production and disposable preview databases never share signing keys.
export async function serverKeys() {
  const read = async () =>
    (await db.query('select public_key as "publicKey", private_key as "privateKey" from push_identity'))
      .rows[0]
  const existing = await read()
  if (existing) return existing
  const keys = generateVAPIDKeys()
  await db.query(
    'insert into push_identity(public_key,private_key) values($1,$2) on conflict do nothing',
    [keys.publicKey, keys.privateKey],
  )
  return read()
}

export const activeDevice = `from push_devices d
  join sessions s on s.digest=d.session_digest and s.expires>clock_timestamp()
  join accounts a on a.id=s.account and a.membership_id=d.membership_id and a.person_id=d.person_id
  join households h on h.id=a.household`

export type Device = {
  id: string
  created_at: Date
  data: Data
  person_id: string
  preferences: { reminders?: Reminders }
  dinner_changes: Record<string, string>
}
export const fields = 'd.id,d.created_at,h.data,d.person_id,a.preferences,h.dinner_changes'
export const fingerprint = (r: Reminder) => hash(JSON.stringify([r.kind, r.day, r.due]))
export function pending(device: Device, now: number) {
  return reminders(
    device.data,
    device.person_id,
    device.preferences.reminders,
    now,
    device.dinner_changes,
  ).filter((r) => r.due >= device.created_at.getTime() && r.due < now + 3 * 86400000)
}

type Job = Device & {
  fingerprint: string
  endpoint: string
  keys: { auth: string; p256dh: string }
  due: Date
  expires: Date
}
function current(row: Job, now: number) {
  const prefs = row.preferences.reminders
  if (!prefs || quiet(prefs, now)) return
  return pending(row, now).find((r) => r.due <= now && fingerprint(r) === row.fingerprint)
}

// Push transports carry only random references. The worker resolves them
// using the device's current HttpOnly cookie, even for delayed lock screens.
export async function notification(job: string, session: string) {
  const {
    rows: [row],
  } = await db.query<Job>(
    `select ${fields},j.fingerprint ${activeDevice} join push_jobs j on j.device=d.id
    where j.id=$1 and d.session_digest=$2 and j.expires>clock_timestamp()`,
    [job, session],
  )
  if (!row) return
  if (row.fingerprint.startsWith('test:'))
    return { title: 'Nemt', body: 'Påmindelser virker på denne enhed.' }
  const r = current(row, Date.now())
  if (!r) return
  const detail = row.preferences.reminders?.discreet === false
  return {
    title: detail ? r.title : 'Nemt',
    body: detail ? r.body : 'Du har en påmindelse i Nemt.',
    day: r.day,
    shopping: r.kind === 'shopping',
  }
}

export async function sendPush(job: string, deliver = sendNotification) {
  const c = await db.connect()
  try {
    await c.query('begin')
    // At-least-once queue callbacks for the same job serialize here. Do not
    // hold the shared plan lock while waiting for an external push service.
    const {
      rows: [row],
    } = await c.query<Job>(
      `select ${fields},d.endpoint,d.keys,j.due,j.expires,j.fingerprint
      ${activeDevice} join push_jobs j on j.device=d.id
      where j.id=$1 and j.sent_at is null and j.expires>clock_timestamp() for update of j`,
      [job],
    )
    if (row) {
      const now = Date.now()
      if (row.due.getTime() > now) throw Error('Reminder not due')
      const test = row.fingerprint.startsWith('test:')
      if (test || current(row, now)) {
        const keys = (await c.query('select public_key,private_key from push_identity')).rows[0]
        if (!keys) throw Error('Push identity missing')
        try {
          await deliver(
            subscription.parse({ endpoint: row.endpoint, keys: row.keys }),
            JSON.stringify({ job }),
            {
              TTL: Math.max(1, Math.min(300, Math.floor((row.expires.getTime() - now) / 1000))),
              timeout: 8000,
              topic: job.replaceAll('-', ''),
              vapidDetails: {
                subject: 'https://nemt-delta.vercel.app',
                publicKey: keys.public_key,
                privateKey: keys.private_key,
              },
            },
          )
          await c.query('update push_jobs set sent_at=clock_timestamp() where id=$1', [job])
        } catch (e) {
          const status = (e as { statusCode?: number }).statusCode
          if (status === 404 || status === 410)
            await c.query('delete from push_devices where id=$1', [row.id])
          else throw Error('Push provider failed')
        }
      } else {
        await c.query('delete from push_jobs where id=$1', [job])
      }
    }
    await c.query('commit')
  } catch {
    await c.query('rollback').catch(() => {})
    throw Error('Reminder could not be delivered')
  } finally {
    c.release()
  }
}
