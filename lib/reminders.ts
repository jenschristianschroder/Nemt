import { z } from 'zod'
import { dinnerTime } from './attendance'
import { dinnerReview } from './dinner-review'
import { type Data, elapsed, plus, recipeFor, roles, selectablePerson, date } from './model'
import { plannedTrip } from './shopping-link'
import { tripItems } from './trip'

const clock = z.iso.time({ precision: -1 })
export const reminderPreferences = z.strictObject({
  reply: z.boolean(),
  cooking: z.boolean(),
  tasks: z.boolean(),
  shopping: z.boolean(),
  changes: z.boolean(),
  replyAt: clock,
  shopAt: clock,
  lead: z.number().int().min(0).max(120),
  quietFrom: clock,
  quietUntil: clock,
  discreet: z.boolean(),
})
export type Reminders = z.infer<typeof reminderPreferences>
export const defaults: Reminders = {
  reply: false,
  cooking: false,
  tasks: false,
  shopping: false,
  changes: false,
  replyAt: '19:00',
  shopAt: '15:00',
  lead: 15,
  quietFrom: '21:00',
  quietUntil: '08:00',
  discreet: true,
}
export type Kind = 'reply' | 'cooking' | 'tasks' | 'shopping' | 'changes'
export type Reminder = {
  kind: Kind
  day: string
  due: number
  until: number
  title: string
  body: string
}
const danish = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Copenhagen',
  dateStyle: 'short',
  timeStyle: 'short',
  hourCycle: 'h23',
})
export const localMinute = (ms: number) => {
  const parts = Object.fromEntries(danish.formatToParts(ms).map(({ type, value }) => [type, value]))
  return parts.year + '-' + parts.month + '-' + parts.day + 'T' + parts.hour + ':' + parts.minute
}

// Interpret wall times in Denmark on both the server and travelling devices.
// Skip nonexistent spring minutes, pick the later of two autumn minutes.
export function instant(day: string, time: string) {
  const local = day + 'T' + time
  const utc = Date.parse(local + ':00Z')
  for (const offset of [1, 2]) {
    const ms = utc - offset * 3600000
    if (localMinute(ms) === local) return ms
  }
  return NaN
}
export function quiet(p: Reminders, ms: number) {
  const time = localMinute(ms).slice(-5)
  return p.quietFrom > p.quietUntil
    ? time >= p.quietFrom || time < p.quietUntil
    : time >= p.quietFrom && time < p.quietUntil
}

export function reminders(
  s: Data,
  me: string | null | undefined,
  p: Reminders | undefined,
  now: number,
  changes: Record<string, string> = {},
) {
  const list: Reminder[] = []
  if (!p || !me || !selectablePerson(s.people[me])) return list
  const today = localMinute(now).slice(0, 10)
  const minute = 60000
  for (const day of Object.keys(s.meals)) {
    if (day < today || day > plus(today, 6) || s.skipped?.[day]) continue
    const meal = s.meals[day]
    const reply = s.attendance?.[day]?.[me]
    const dining = meal.people.includes(me)
    const time = dinnerTime(s, meal)
    const serve = time ? instant(day, time) : undefined
    const add = (kind: Kind, due: number, until: number, title: string, body: string) => {
      if (!Number.isFinite(due) || !(until > Math.max(due, now)) || quiet(p, due)) return
      list.push({ kind, day, due, until, title, body })
    }
    const label = date(day)
    if (p.changes && changes[day] && dinnerReview(s, day)) {
      const stamp = Date.parse(changes[day])
      add(
        'changes',
        stamp,
        Math.min(stamp + 30 * minute, serve ?? Infinity),
        'Ændringer i madplanen',
        'Tjek middagen ' + label + ' i Nemt.',
      )
    }
    if (!dining || reply === 'out' || day > plus(today, 2)) continue
    if (p.reply && !reply && day > today) {
      const due = instant(plus(day, -1), p.replyAt)
      add(
        'reply',
        due,
        Math.min(due + 3 * 3600000, instant(day, '00:00')),
        'Spiser du med i morgen?',
        'Giv dit svar til middagen ' + label + '.',
      )
    }
    const cookingStarted = Boolean(meal.step || meal.timer)
    const start =
      serve === undefined ? undefined : serve - elapsed(s, meal, s.meals[plus(day, 1)]) * minute
    if (p.shopping && !cookingStarted) {
      const due = instant(day, p.shopAt)
      const until = Math.min(due + 120 * minute, start ?? Infinity)
      if (until > now && until > due) {
        const missing = tripItems(s, plannedTrip({ start: day, end: day })).filter(
          (item) => item.packs > 0,
        ).length
        if (missing)
          add(
            'shopping',
            due,
            until,
            'Indkøb til i aften',
            'Der mangler ' + missing + (missing === 1 ? ' vare.' : ' varer.'),
          )
      }
    }
    if (start === undefined || !Number.isFinite(start) || !serve) continue
    if (p.cooking && !cookingStarted && meal.roles[0] === me) {
      const dish = recipeFor(s, meal.recipe).title.slice(0, 95)
      add(
        'cooking',
        start - p.lead * minute,
        Math.min(start + 10 * minute, serve),
        'Du laver mad ' + label,
        'Start kl. ' + localMinute(start).slice(-5).replace(':', '.') + ' · ' + dish,
      )
    }
    if (p.tasks) {
      const tasks = roles.filter(
        (_, i) => i > 0 && meal.roles[i] === me && !(i === 1 && cookingStarted),
      )
      const at = tasks.includes(roles[1]) ? start : serve
      if (tasks.length)
        add(
          'tasks',
          at - p.lead * minute,
          at + 15 * minute,
          'Dine opgaver ' + label,
          tasks.join(' og ') + ' · kl. ' + localMinute(at).slice(-5).replace(':', '.'),
        )
    }
  }
  return list.sort((a, b) => a.due - b.due)
}
