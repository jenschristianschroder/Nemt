import type { Data, Meal, Reply } from './model'

export const replies = {
  home: { short: 'Hjemme', label: 'Jeg spiser hjemme', summary: 'spiser hjemme' },
  out: { short: 'Ude', label: 'Jeg spiser ude', summary: 'spiser ude' },
  late: { short: 'Senere', label: 'Jeg kommer sent', summary: 'kommer sent' },
  cook: { short: 'Kan lave mad', label: 'Jeg kan lave mad', summary: 'kan lave mad' },
} as const

export function answerDinner(s: Data, d: string, person: string, answer: Reply | ''): Data {
  const attendance = { ...s.attendance }
  const today = { ...attendance[d] }
  if (answer) today[person] = answer
  else delete today[person]
  if (Object.keys(today).length) attendance[d] = today
  else delete attendance[d]
  return { ...s, attendance }
}

export function onlyMyReplies(
  before: Data['attendance'] | Data['ratings'] = {},
  after: Data['attendance'] | Data['ratings'] = {},
  me: string | null,
) {
  return Object.keys({ ...before, ...after }).every((d) =>
    Object.keys({ ...before[d], ...after[d] }).every(
      (id) => id === me || before[d]?.[id] === after[d]?.[id],
    ),
  )
}

export function dinnerTime(s: Data, meal: Meal) {
  return meal.party?.time || meal.serveAt || s.settings.dinnerTime
}
