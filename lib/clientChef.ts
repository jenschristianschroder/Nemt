import { post } from '../app/session'
import { type Data, type Meal, rank, today, monday, courses } from './model'
export async function chef(
  s: Data,
  meals: Meal[],
  question: string,
  action: string,
  dates?: string[],
): Promise<{ ids: number[]; answer: string }> {
  return post(
    {
      action,
      question,
      days: meals.map((m, i) => ({
        date: dates?.[i],
        current: m.recipe,
        options:
          m.locked || (m.party && action !== 'party') || m.from || m.left
            ? [m.recipe]
            : rank(s, m, monday(dates?.[i] ?? today())),
        attendees: m.people.map((k) => {
          const { diet, allergy, avoid, likes } = s.people[k]
          return { diet, allergy, avoid, likes, extra: m.extras[k] }
        }),
        party: m.party && {
          time: m.party.time,
          allow: m.party.allow,
          budget: m.party.budget,
          courses: courses(m).map((c) => [c.title, c.recipe, c.people.length]),
        },
      })),
    },
    'chef',
  )
}
