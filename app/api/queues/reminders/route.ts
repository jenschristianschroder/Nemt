import { handleCallback } from '@vercel/queue'
import { z } from 'zod'
import { pushEnabled, sendPush } from '../../../../lib/push-server'
import { reconcileReminders, topic } from '../../../../lib/reminder-queue'

// The queue/v2beta trigger makes this route private on Vercel. No open
// webhook, user-supplied notification content or browser access to the queue.
const consume = handleCallback(
  async (message, meta) => {
    if (meta.topicName !== topic) return
    const job = z.strictObject({ job: z.uuid() }).safeParse(message)
    if (job.success) return sendPush(job.data.job)
    const daily = z.object({
      scheduleId: z.string().min(1),
      scheduledAt: z.iso.datetime({ offset: true }),
    })
    if (daily.safeParse(message).success) await reconcileReminders()
  },
  {
    retry: (_error, meta) =>
      meta.deliveryCount >= 5
        ? { acknowledge: true }
        : { afterSeconds: Math.min(120, 5 * 2 ** meta.deliveryCount) },
  },
)

export async function POST(request: Request) {
  if (!process.env.VERCEL || !pushEnabled()) return new Response(null, { status: 404 })
  return consume(request)
}
