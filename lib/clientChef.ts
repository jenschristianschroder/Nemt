import { dinnerNeeds } from './calendar'
import { vegetarianKeys } from './generated'
import { recommendations } from './suggestions'
import { post } from '../app/session'
import { type Data, type Meal, rank, votesFor, today, recent, courses, recipeFor, week } from './model'

export const attendees = (s: Data, m: Meal) =>
  m.people
    .filter((k) => !m.skip.includes(k))
    .map((k) => {
      const { diet, allergy, avoid, likes } = s.people[k]
      return { diet, allergy, avoid, likes, extra: m.extras[k] }
    })

export function chefRequest(
  s: Data,
  meals: Meal[],
  question: string,
  action: string,
  dates?: string[],
  reserved: number[] = [],
  refresh = false,
) {
  // Keep each local fallback in its own shortlist, and give the AI distinct alternatives.
  const taken = new Set([...reserved, ...meals.map((m) => m.recipe)])
  const days = meals.map((m, i) => {
    const d = dates?.[i] ?? today()
    const history = recent(s, d)
    const hint = action === 'week' ? dinnerNeeds(s, d, m) : undefined
    const ranked = action === 'week' ? recommendations(s, d, m) : rank(s, m, d)
    const votes = (id: number) => votesFor(s, m, id)
    let options = [m.recipe]
    if (action === 'week' && !m.locked && !m.party && !m.from && !m.left) {
      const otherDinners = week(d)
        .filter((dt) => dt !== d && s.meals[dt])
        .map((dt) => s.meals[dt].recipe)
      options = options.filter((n) => ranked.includes(n))
      for (const n of ranked) {
        if (taken.has(n) || otherDinners.includes(n) || history.has(n) || votes(n).down) continue
        options.push(n)
        taken.add(n)
        if (options.length >= 7) break
      }
      if ((refresh || votes(m.recipe).down) && options.length > 1)
        options = options.filter((id) => id !== m.recipe)
    } else if (action === 'party' && !m.locked) options = ranked.slice(0, 10)
    return {
      date: dates?.[i],
      ...(hint ? { quick: hint.busy, reheat: hint.late } : {}),
      current: m.recipe,
      options,
      favourites: options.filter((n) => (s.likes[n] || votes(n).up) && !votes(n).down),
      lessOften: options.filter((n) => s.feedback?.[n] || votes(n).down),
      attendees: attendees(s, m),
      party: m.party && {
        time: m.party.time,
        allow: m.party.allow,
        budget: m.party.budget,
        courses: courses(m).map((c) => [c.title, c.recipe, c.people.length]),
      },
    }
  })
  const ids = [...new Set(days.flatMap((d) => [d.current, ...d.options]))]
  const custom = ids
    .filter((id) => s.custom?.[id] || s.written?.[id])
    .map((id) => {
      const r = recipeFor(s, id)
      // Free-form household ingredients and cooking notes stay local to Nemt.
      return {
        id,
        title: r.title,
        time: r.time,
        keys: Object.keys(r.ingredients).filter((k) => vegetarianKeys.includes(k)),
      }
    })
  return { action, question, days, custom }
}
export async function chef(
  s: Data,
  meals: Meal[],
  question: string,
  action: string,
  dates?: string[],
  reserved?: number[],
  refresh = false,
): Promise<{ ids: number[]; answer: string }> {
  const payload = chefRequest(s, meals, question, action, dates, reserved, refresh)
  if (payload.days.some((day) => !day.options.length)) throw Error()
  const result = await post(payload, 'chef')
  if (
    result.ids?.length !== meals.length ||
    payload.days.some((day, i) => !day.options.includes(result.ids[i]))
  )
    throw Error()
  return result
}
