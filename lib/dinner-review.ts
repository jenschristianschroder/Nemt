import { changedMeal } from './calendar'
import { type Data, type Meal, portions } from './model'

export const actions = {
  cancel: 'Skal middagen aflyses?',
  more: 'Skal I lave flere portioner?',
  fewer: 'Skal I lave færre portioner?',
  diners: 'Hvem spiser med?',
  cook: 'Hvem laver mad?',
  tasks: 'Hvem tager opgaverne?',
}
type Action = keyof typeof actions

// Compare the saved dinner with the same suggestion shown in ReviewDinner.
// The comparison key stays in memory. Only the short prompts are shared.
export function dinnerReview(s: Data, d: string) {
  const saved = s.meals[d]
  if (!saved) return
  const hint = changedMeal(s, d)
  const next = hint?.meal ?? saved
  const needs: Action[] = []
  const changes: unknown[] = [saved.recipe]
  if (hint?.allOut) {
    needs.push('cancel')
  } else {
    const removed = saved.people.filter((k) => !next.people.includes(k)).sort()
    const added = next.people.filter((k) => !saved.people.includes(k)).sort()
    if (removed.length || added.length) {
      const count = (m: Meal) =>
        portions(
          s,
          m.people.filter((k) => !m.skip.includes(k)),
        )
      const before = count(saved),
        after = count(next)
      needs.push(before < after ? 'more' : before > after ? 'fewer' : 'diners')
      changes.push(removed, added, before, after)
    }
    if (!saved.people.includes(saved.roles[0]) || saved.roles[0] !== next.roles[0]) {
      needs.push('cook')
      changes.push(saved.roles[0], next.roles[0])
    }
    // Changing diners or cook can also clear a role. Keep the notice brief
    // while still detecting a fresh conflict with another assignment.
    if (hint) {
      if (!needs.length) needs.push('tasks')
      changes.push(saved.roles.slice(1).map((id, i) => (id === next.roles[i + 1] ? null : id)))
    }
  }
  if (needs.length) return { needs, key: JSON.stringify([needs, changes]) }
}

export function pendingDinners(s: Data, from: string, through?: string) {
  return Object.keys(s.meals)
    .filter((d) => d >= from && (!through || d <= through))
    .sort()
    .flatMap((date) => {
      const review = dinnerReview(s, date)
      return review ? [{ date, ...review }] : []
    })
}
