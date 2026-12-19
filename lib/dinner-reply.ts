import { z } from 'zod'
import { answerDinner, replies } from './attendance'
import { changedMeal } from './calendar'
import { dinnerDate } from './dinner-link'
import { actions, dinnerReview } from './dinner-review'
import { type Data, type Meal, day, format, monday, plus, portions, recipeFor, reply } from './model'
import { protectedMeal } from './planning'
import { foodFor } from './written'
import { plannedTrip } from './shopping-link'
import { tripItems } from './trip'

const choice = reply.or(z.literal('clear'))
export const previewInput = z.strictObject({
  date: dinnerDate.describe('I dag eller senere i Danmark, YYYY-MM-DD'),
  reply: choice.describe(
    'home = hjemme, out = ude, late = kommer sent, cook = kan lave mad, clear = fjern mit svar',
  ),
})
const previewId = z.string().regex(/^[A-Za-z0-9_-]{43}$/)
export const saveInput = previewInput.extend({
  previewId: previewId.describe(
    'Fra preview_dinner_reply for præcis dette svar og denne dato. Kun efter bekræftelse.',
  ),
})
export type ReplyRequest = z.infer<typeof previewInput>
const counts = z.strictObject({ diners: z.number(), portions: z.number() })
const packChange = z.strictObject({
  item: z.string(),
  fromPacks: z.number(),
  toPacks: z.number(),
  packSize: z.number(),
  unit: z.string(),
})
export const replyOutput = z.strictObject({
  status: z.enum(['preview', 'saved', 'unchanged']),
  previewId: previewId.nullable(),
  date: dinnerDate,
  reply: choice,
  previousReply: reply.nullable(),
  dinner: z.enum(['planned', 'unplanned', 'skipped']),
  dish: z.string().nullable(),
  savedPlan: counts.nullable(),
  suggestedPlan: counts.nullable(),
  suggestedWeeklyShopping: z.array(packChange).nullable(),
  manualReview: z.boolean(),
  decisions: z.array(z.string()),
  url: z.string(),
})
type Output = z.infer<typeof replyOutput>

// Use the same Monday–Sunday calculation as get_shopping_list. Never use a
// user-entered name from a manual shopping line in a reply.
function packChanges(before: Data, after: Data, date: string) {
  const start = monday(date)
  const trip = plannedTrip({ start, end: plus(start, 6) })
  const list = (s: Data) => new Map(tripItems(s, trip).map((item) => [item.k, item]))
  const a = list(before),
    b = list(after)
  return Array.from(new Map([...a, ...b]).values()).flatMap(({ k, pack }) => {
    const fromPacks = a.get(k)?.packs ?? 0,
      toPacks = b.get(k)?.packs ?? 0
    if (fromPacks === toPacks) return []
    const [item, , unit] = foodFor(before, k)
    return [{ item, fromPacks, toPacks, packSize: pack, unit }]
  })
}

// The only candidate for persistence is the reply. The hypothetical plan
// below exists solely to explain the combined effect of all current answers.
export function prepareReply(
  s: Data,
  person: string,
  input: ReplyRequest,
  shopping: boolean,
  origin: string,
) {
  const { date, reply } = input
  const previousReply = s.attendance?.[date]?.[person] ?? null
  const unchanged = (previousReply ?? 'clear') === reply
  const answered = unchanged ? s : answerDinner(s, date, person, reply === 'clear' ? '' : reply)
  const meal = s.meals[date]
  const hint = changedMeal(answered, date)
  const manualReview = !!(meal && hint && protectedMeal(meal))
  const count = (m: Meal) => ({
    diners: m.people.length,
    portions: portions(
      s,
      m.people.filter((id) => !m.skip.includes(id)),
    ),
  })
  let suggestedWeeklyShopping: Output['suggestedWeeklyShopping'] = null
  if (shopping && hint && !manualReview) {
    const meals = { ...s.meals, [date]: hint.meal }
    if (hint.allOut) delete meals[date]
    suggestedWeeklyShopping = packChanges(s, { ...s, meals }, date)
  }
  const summary: Omit<Output, 'status' | 'previewId'> = {
    date,
    reply,
    previousReply,
    dinner: meal ? 'planned' : s.skipped?.[date] ? 'skipped' : 'unplanned',
    dish: meal ? recipeFor(s, meal.recipe).title.replace(/[\r\n\t]+/g, ' ') : null,
    savedPlan: meal ? count(meal) : null,
    suggestedPlan: !hint ? null : hint.allOut ? { diners: 0, portions: 0 } : count(hint.meal),
    suggestedWeeklyShopping,
    manualReview,
    decisions: dinnerReview(answered, date)?.needs.map((k) => actions[k]) ?? [],
    url: new URL('/?middag=' + date, origin).href,
  }
  return { answered, summary, unchanged }
}

export function replyText(v: Output) {
  const answer = v.reply === 'clear' ? 'Fjern mit svar' : replies[v.reply].label
  const from = v.savedPlan,
    to = v.suggestedPlan,
    changes = v.suggestedWeeklyShopping
  return [
    day(v.date) +
      ' ' +
      v.date +
      ' · ' +
      (v.dish ?? (v.dinner === 'skipped' ? 'Dagen er sprunget over' : 'Ingen middag planlagt')),
    v.status === 'saved'
      ? v.reply === 'clear'
        ? 'Dit svar er fjernet.'
        : 'Dit svar er gemt · ' + answer
      : v.status === 'unchanged'
        ? 'Dit svar er allerede som ønsket.'
        : 'Forslag til dit svar · ' + answer,
    v.status === 'preview' && v.previousReply && 'Nuværende svar · ' + replies[v.previousReply].label,
    'Madplan og indkøb er uændrede.',
    from && to && 'Hvis familien følger alle svar og aftaler i Nemt',
    from &&
      to &&
      'Deltagere ' +
        from.diners +
        ' → ' +
        to.diners +
        ' · Portioner ' +
        format(from.portions) +
        ' → ' +
        format(to.portions),
    ...v.decisions,
    v.manualReview && 'Tjek middagen og indkøb manuelt i Nemt.',
    changes &&
      (changes.length
        ? 'Ugens indkøb til madplanen · Pakker før og efter'
        : 'Samme antal pakker til ugens middage.'),
    ...(changes ?? []).map(
      (item) =>
        item.item +
        ' · ' +
        item.fromPacks +
        ' → ' +
        item.toPacks +
        ' × ' +
        format(item.packSize) +
        ' ' +
        item.unit,
    ),
    v.status === 'preview' && 'Vil du gemme denne ændring af dit svar?',
    v.url,
  ]
    .filter(Boolean)
    .join('\n')
}
