import { same } from './sync'
import { type Activity, dinnerLabels, cookLabels } from './activity'
import { type Data, type Meal, setAttendance } from './model'

export function occurs(a: Activity, d: string) {
  return (
    d >= a.date &&
    (a.weekly
      ? (!a.until || d <= a.until) &&
        !a.exceptions?.includes(d) &&
        new Date(d).getUTCDay() === new Date(a.date).getUTCDay()
      : d <= a.end)
  )
}
export const eventsOn = (s: Data, d: string) =>
  Object.entries(s.calendar || {})
    .filter(([, a]) => occurs(a, d))
    .sort(([, a], [, b]) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title, 'da'))
export const names = (s: Data, a: Activity) => a.people.map((k) => s.people[k]?.name).join(', ')
export const timing = (a: Activity) => a.start + (a.finish ? '–' + a.finish : '')
export function eventInfo(a: Activity) {
  return [
    a.dinner !== 'normal' && a.title !== dinnerLabels[a.dinner] && dinnerLabels[a.dinner],
    a.cook !== 'auto' && cookLabels[a.cook],
  ]
    .filter(Boolean)
    .join(' · ')
}
export function suggestDinner(s: Data, d: string, m: Meal) {
  const entries = eventsOn(s, d).map(([, a]) => a)
  const replies = s.attendance?.[d] || {}
  if (!entries.length && !Object.keys(replies).length) return
  const people = new Set(m.people)
  const unavailable = new Set<string>(),
    cooks = new Set<string>()
  const notes: string[] = []
  const busyPeople: string[] = [],
    latePeople: string[] = []
  for (const k of new Set([...entries.flatMap((a) => a.people), ...Object.keys(replies)])) {
    const person = s.people[k]
    // An old reply or a recurring activity cannot add an archived diner back.
    if (person?.type === 'archived') continue
    const events = entries.filter((a) => a.people.includes(k))
    // A personal answer applies to this date only, even on a recurring calendar event.
    const answer = replies[k]
    const states = answer
      ? new Set([answer === 'cook' ? 'home' : answer])
      : new Set(events.map((a) => a.dinner).filter((v) => v !== 'normal'))
    const evening = events.some((a) => {
      if (!a.start) return false
      const startsBefore = a.start < '19:00' || (!a.weekly && a.date < d)
      const endsAfter = (!a.weekly && a.end > d) || (a.finish ? a.finish > '17:00' : a.start >= '16:00')
      return startsBefore && endsAfter
    })
    const cant = answer !== 'cook' && events.some((a) => a.cook === 'no')
    const can = answer === 'cook' || events.some((a) => a.cook === 'yes')
    if (cant || (!can && evening) || states.has('late') || states.has('out')) unavailable.add(k)
    else if (can) cooks.add(k)
    if (can && cant) notes.push('Tjek madlavning for ' + person.name)
    if (states.size > 1 || states.has('ask')) {
      notes.push('Tjek ' + person.name)
    } else if (states.has('out')) {
      people.delete(k)
      notes.push(person.name + ' spiser ude')
    } else if (states.has('late')) {
      people.add(k)
      latePeople.push(k)
      notes.push('Gem en portion til ' + person.name)
    } else if (states.has('home')) {
      people.add(k)
      notes.push(person.name + ' spiser med')
    }
    if (people.has(k) && (evening || cant)) busyPeople.push(k)
  }
  let busy = !!busyPeople.length
  const allOut = !people.size
  const meal = setAttendance(m, allOut ? m.people : [...people])
  if (!allOut) {
    if (meal.people.every((k) => meal.skip.includes(k))) meal.skip = []
    const available = meal.people.filter((k) => !unavailable.has(k) && !meal.skip.includes(k))
    const volunteers = available.filter((k) => replies[k] === 'cook')
    const chooseCook = m.roles[0] || busy || cooks.size
    const cook = chooseCook
      ? (volunteers.includes(m.roles[0]) ? m.roles[0] : volunteers[0]) ||
        available.find((k) => cooks.has(k)) ||
        (available.includes(m.roles[0])
          ? m.roles[0]
          : available.find((k) => s.people[k].type === 'home')) ||
        ''
      : ''
    meal.roles = meal.roles.map((k, i) => (i === 0 ? cook : k === cook || unavailable.has(k) ? '' : k))
    if (!cook && chooseCook) busy = true
    if (busy) notes.push('Vælg en hurtig ret')
    if (cook !== m.roles[0] || cooks.size || busy)
      notes.push(cook ? s.people[cook].name + ' laver mad' : 'Aftal madlavning')
  } else notes.push('Ingen hjemme')
  return { meal, allOut, notes, busy, late: !!latePeople.length, busyPeople, latePeople }
}

// The planner can override calendar attendance. Base recommendations on the
// diners selected for this meal and keep their identities out of AI requests.
export function dinnerNeeds(s: Data, d: string, m: Meal) {
  const hint = suggestDinner(s, d, m)
  if (!hint) return
  const present = (id: string) => m.people.includes(id) && !m.skip.includes(id)
  const busy = hint.busyPeople.filter(present)
  const late = hint.latePeople.filter(present)
  return {
    busy: !!busy.length || (hint.busy && !hint.meal.roles[0] && !hint.allOut),
    late: !!late.length,
    busyName: busy.length === 1 ? s.people[busy[0]].name : '',
    lateName: late.length === 1 ? s.people[late[0]].name : '',
  }
}

export function changedMeal(s: Data, d: string) {
  const meal = s.meals[d]
  if (!meal) return
  const hint = suggestDinner(s, d, meal)
  if (hint && (hint.allOut || !same(hint.meal, meal))) return hint
}
