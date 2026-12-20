import { send } from '@vercel/queue'
import { after } from 'next/server'
import { db, random } from './server'
import { type Device, activeDevice, fields, fingerprint, pending, pushEnabled } from './push-server'

export const topic = 'nemt-reminders'
type Publish = (job: string, seconds: number) => Promise<void>
const enqueue: Publish = async (job, seconds) => {
  await send(
    topic,
    { job },
    { region: 'fra1', delaySeconds: seconds, retentionSeconds: seconds + 14400, idempotencyKey: job },
  )
}

async function schedule(device: string, key: string, due: number, expires: number, publish: Publish) {
  const {
    rows: [row],
  } = await db.query(
    `insert into push_jobs(device,fingerprint,due,expires)
      select id,$2,$3,$4 from push_devices where id=$1
      on conflict (device,fingerprint) do update set expires=excluded.expires
      where push_jobs.queued_at is null and push_jobs.sent_at is null returning id`,
    [device, key, new Date(due), new Date(expires)],
  )
  if (!row) return
  // Reuse the same ID if the process dies after publishing and before marking
  // the row. The next reconciliation can safely publish it again.
  await publish(row.id, Math.max(0, Math.ceil((due - Date.now()) / 1000)))
  await db.query('update push_jobs set queued_at=now() where id=$1', [row.id])
}

export async function testReminder(device: string) {
  const now = Date.now()
  await schedule(device, 'test:' + random(), now, now + 120000, enqueue)
}

// Rebuild from committed household data. Daily runs refill the rolling window
// even if no member opens Nemt. No periodic polling of Neon.
export async function reconcileReminders(household?: string, publish: Publish = enqueue) {
  if (!household) {
    await db.query('delete from push_jobs where expires < now()')
    await db.query(
      'delete from push_devices d using sessions s where s.digest=d.session_digest and s.expires<=now()',
    )
  }
  const { rows } = await db.query<Device>(
    `select ${fields} ${activeDevice}
    where a.preferences ? 'reminders' and ($1::uuid is null or h.id=$1)`,
    [household ?? null],
  )
  const now = Date.now()
  let failed = false
  for (const device of rows) {
    for (const r of pending(device, now)) {
      try {
        await schedule(device.id, fingerprint(r), r.due, r.until, publish)
      } catch {
        failed = true
      }
    }
  }
  if (failed) throw Error('Reminder scheduling incomplete')
}

export function refreshReminders(household: string) {
  if (!pushEnabled()) return
  after(async () => {
    try {
      await reconcileReminders(household)
    } catch {
      console.error('Reminder scheduling failed. Pending jobs will be retried on reconciliation.')
    }
  })
}
