import { z } from 'zod'
import { dinnerTime } from './attendance'
import { dinnerReview } from './dinner-review'
import { dinnerDate } from './dinner-link'
import { type Data, date, day, details, recipeFor, roles } from './model'
import { recipes } from './recipes'

export const dinnerOutput = z.strictObject({
  date: dinnerDate,
  status: z.enum(['planned', 'unplanned', 'skipped']),
  dish: z.string().nullable(),
  time: z.string().nullable(),
  timeZone: z.literal('Europe/Copenhagen'),
  leftovers: z.boolean(),
  myRoles: z.array(z.string()),
  prep: z.array(z.string()),
  prepRemaining: z.number().int().nonnegative(),
  needsReview: z.boolean(),
  url: z.string(),
})
type Summary = z.infer<typeof dinnerOutput>

// This is the entire disclosure boundary for the MCP tool and clipboard.
// Never substitute a proposal from planDay for a missing saved dinner.
export function dinnerSummary(
  s: Data,
  d: string,
  person: string | null | undefined,
  origin: string,
): Summary {
  const meal = s.meals[d]
  const me = person && s.people[person] && s.people[person].type !== 'once' ? person : null
  const myRoles = meal && me ? roles.filter((_, i) => meal.roles[i] === me) : []
  const helps = meal && me && meal.roles.slice(0, 2).includes(me)
  const remaining = helps ? details(s, d).prep.filter((task) => !meal.prep.includes(task)) : []
  return {
    date: d,
    status: meal ? 'planned' : s.skipped?.[d] ? 'skipped' : 'unplanned',
    dish: meal ? recipeFor(s, meal.recipe).title.replace(/[\r\n\t]+/g, ' ') : null,
    time: meal ? dinnerTime(s, meal) || null : null,
    timeZone: 'Europe/Copenhagen',
    leftovers: !!meal?.from,
    myRoles,
    // Free-form recipe instructions can include personal notes. Only share
    // preparation text from the built-in collection and only with the cooks.
    prep: meal && recipes[meal.recipe] ? remaining : [],
    prepRemaining: remaining.length,
    needsReview: !!dinnerReview(s, d),
    url: new URL('/?middag=' + d, origin).href,
  }
}

export function dinnerText(info: Summary) {
  const when =
    day(info.date) + ' ' + date(info.date, { day: 'numeric', month: 'long', year: 'numeric' })
  if (info.status !== 'planned')
    return [
      when,
      info.status === 'skipped' ? 'Dagen er sprunget over i madplanen.' : 'Ingen middag planlagt.',
      info.url,
    ].join('\n')
  return [
    when + (info.time ? ' kl. ' + info.time.replace(':', '.') : ' · Spisetid ikke aftalt'),
    (info.leftovers ? 'Rester · ' : '') + info.dish,
    info.myRoles.length && 'Dine opgaver · ' + info.myRoles.join(', '),
    info.prep.length
      ? 'Forberedelse · ' + info.prep.join(' · ')
      : info.prepRemaining && 'Se forberedelserne i Nemt.',
    info.needsReview && 'Der er ændringer, som skal tjekkes i Nemt.',
    info.url,
  ]
    .filter(Boolean)
    .join('\n')
}
