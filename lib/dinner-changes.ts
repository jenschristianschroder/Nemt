import { z } from 'zod'
import { dinnerDate } from './dinner-link'
import { actions, dinnerReview, pendingDinners } from './dinner-review'
import { type Data, date, day, recipeFor } from './model'

export const changeTimes = z.record(dinnerDate, z.iso.datetime())
type Times = z.infer<typeof changeTimes>

// Only retain a timestamp while a dinner needs attention. Older households
// have no history. Their existing decisions appear on the initial check only.
export function trackChanges(
  before: Data | undefined,
  after: Data,
  prior: Times,
  stamp: Date,
  from: string,
) {
  const times: Times = {}
  for (const { date, key } of pendingDinners(after, from)) {
    if (!before || dinnerReview(before, date)?.key !== key) times[date] = stamp.toISOString()
    else if (prior[date]) times[date] = prior[date]
  }
  return times
}

export const changesInput = z.strictObject({
  since: z.iso
    .datetime({ offset: true })
    .optional()
    .describe('Brug checkedAt fra sidste vellykkede opslag. Udelad ved første opslag.'),
})

export const changesOutput = z.strictObject({
  status: z.enum(['changes', 'no_changes']),
  checkedAt: z.iso.datetime(),
  changes: z.array(
    z.strictObject({
      date: dinnerDate,
      dish: z.string(),
      decisions: z.array(z.string()).min(1),
      url: z.string(),
    }),
  ),
})

export function dinnerChanges(
  s: Data,
  times: Times,
  checkedAt: Date,
  since: string | undefined,
  origin: string,
) {
  const cutoff = since === undefined ? undefined : Date.parse(since)
  if (cutoff !== undefined && (!Number.isFinite(cutoff) || cutoff > checkedAt.getTime()))
    throw new Error('Invalid check time')
  const from = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Copenhagen' }).format(checkedAt)
  const changes = pendingDinners(s, from)
    .filter(({ date }) => cutoff === undefined || (times[date] && Date.parse(times[date]) > cutoff))
    .map(({ date, needs }) => ({
      date,
      dish: recipeFor(s, s.meals[date].recipe).title.replace(/[\r\n\t]+/g, ' '),
      decisions: needs.map((action) => actions[action]),
      url: new URL('/?middag=' + date, origin).href,
    }))
  const info = changesOutput.parse({
    status: changes.length ? 'changes' : 'no_changes',
    checkedAt: checkedAt.toISOString(),
    changes,
  })
  const text = changes.length
    ? changes
        .map((item) =>
          [
            day(item.date) + ' ' + date(item.date) + ' · ' + item.dish,
            ...item.decisions,
            item.url,
          ].join('\n'),
        )
        .join('\n\n')
    : 'Ingen nye ændringer, der kræver en beslutning.'
  return { info, text }
}
