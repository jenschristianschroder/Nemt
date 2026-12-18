import {
  day,
  dinner,
  extrasPrep,
  monday,
  plus,
  elapsed,
  votesFor,
  recent,
  restrictions,
  setAttendance,
  type Data,
  type Meal,
} from './model'
import { suggestDinner, eventsOn } from './calendar'
import { batchDishes, recommendations } from './suggestions'
import { same } from './sync'

export type PlanDay = {
  mode: 'plan' | 'skip' | 'keep'
  meal: Meal
  suggested?: boolean
}
export type Plan = Record<string, PlanDay>
export const maxDays = 31

export function period(start: string, end: string) {
  const count = (Date.parse(end) - Date.parse(start)) / 86400000 + 1
  if (!(count >= 1 && count <= maxDays) || start.length !== 10 || end.length !== 10) return []
  return Array.from({ length: count }, (_, i) => plus(start, i))
}

export const newRecipe = (m: Meal, recipe: number): Meal => ({
  ...m,
  recipe,
  prep: [],
  step: 0,
  timer: undefined,
})

export function protectedMeal(m: Meal) {
  if (m.party) return 'Selskab'
  if (m.left || m.from) return 'Rester'
  if (m.step || m.timer) return 'Madlavning i gang'
  if (m.locked) return 'Låst ret'
  return ''
}

export type MealExchange = { from: string; to: string; expected: Data['meals'] }

// Only recipe-specific preparation travels with the dish. Diners, roles and extras
// belong to the date. Validate both directions before committing a single update.
export function exchangeMeals(
  s: Data,
  { from, to, expected }: MealExchange,
): { data: Data } | { error: string } {
  for (const d of [from, to]) {
    const m = s.meals[d]
    if (!same(m, expected[d])) return { error: 'Madplanen er ændret. Vælg dagene igen.' }
    if (!m || s.skipped?.[d]) return { error: day(d) + ' · Ingen planlagt ret' }
    const reason = protectedMeal(m)
    if (reason)
      return {
        error: day(d) + ' · ' + (reason === 'Låst ret' ? 'Lås retten op først' : reason),
      }
  }
  const first = s.meals[from],
    second = s.meals[to]
  if (first.recipe === second.recipe) return { error: 'Samme ret begge dage' }
  function move(source: Meal, target: Meal): Meal {
    const prep = source.prep.filter((item) => item !== extrasPrep)
    if (target.prep.includes(extrasPrep)) prep.push(extrasPrep)
    return { ...target, recipe: source.recipe, prep }
  }
  const pair = { [from]: move(second, first), [to]: move(first, second) }
  for (const [d, m] of Object.entries(pair)) {
    const problem = restrictions(s, m).blocks[0]
    if (problem) return { error: day(d) + ' · ' + problem }
  }
  return { data: { ...s, meals: { ...s.meals, ...pair } } }
}

export type RemovedDinner = {
  date: string
  removed: Meal
  hadSkipped: boolean
  linked?: { date: string; before: Meal; after: Meal }
}

// A deliberate removal leaves an explicit gap, including when the day is revisited.
// Keep the other half of a leftovers pair as a standalone dinner.
export function removeDinner(
  s: Data,
  d: string,
  expected: Data['meals'],
): { data: Data; undo: RemovedDinner } | { error: string } {
  const removed = s.meals[d]
  const changed = { error: 'Madplanen er ændret. Luk og vælg middagen igen.' }
  if (!removed || !same(removed, expected[d])) return changed
  const meals = { ...s.meals }
  const undo: RemovedDinner = { date: d, removed, hadSkipped: s.skipped !== undefined }
  if (removed.left || removed.from) {
    const other = plus(d, removed.left ? 1 : -1)
    const before = s.meals[other]
    if (!before || !same(before, expected[other])) return changed
    if (before.step || before.timer)
      return { error: 'Madlavningen er i gang ' + day(other).toLowerCase() + '. Afslut den først.' }
    const after = { ...before }
    if (removed.left) {
      delete after.from
      after.prep = after.prep.filter((task) => task === extrasPrep)
    } else {
      delete after.left
    }
    meals[other] = after
    undo.linked = { date: other, before, after }
  }
  delete meals[d]
  return { data: { ...s, meals, skipped: { ...s.skipped, [d]: true } }, undo }
}

export function restoreDinner(
  s: Data,
  { date, removed, linked, hadSkipped }: RemovedDinner,
): Data | undefined {
  if (s.meals[date] || !s.skipped?.[date] || (linked && !same(s.meals[linked.date], linked.after)))
    return
  const meals = { ...s.meals, [date]: removed }
  if (linked) meals[linked.date] = linked.before
  const skipped = { ...s.skipped }
  delete skipped[date]
  return { ...s, meals, skipped: hadSkipped || Object.keys(skipped).length ? skipped : undefined }
}

export function planDay(s: Data, d: string): PlanDay {
  const meal = s.meals[d] || dinner(s, 0)
  if (protectedMeal(meal)) return { mode: 'keep', meal }
  const suggestion = suggestDinner(s, d, meal)
  return {
    mode: s.skipped?.[d] || suggestion?.allOut ? 'skip' : 'plan',
    meal: suggestion?.meal ?? meal,
  }
}

export function withDiners(day: PlanDay, people: string[]): PlanDay {
  if (day.mode !== 'plan' || same(day.meal.people, people)) return day
  return { ...day, meal: setAttendance(day.meal, people), suggested: false }
}

// Preserve manual swaps on returning from review. Only refresh unlocked dates on request.
export function propose(s: Data, plan: Plan, goal: string, refresh = false) {
  const next = { ...plan }
  // The working menu includes locked days and dinners outside a partial plan,
  // never placeholder dishes or dates the family explicitly skipped.
  const menu = { ...s.meals }
  const used: number[] = []
  for (const [d, { mode, meal, suggested }] of Object.entries(plan)) {
    if (mode === 'keep' || (mode === 'plan' && (protectedMeal(meal) || (!refresh && suggested)))) {
      menu[d] = meal
      used.push(meal.recipe)
    } else delete menu[d]
  }
  const previous = new Set(
    Object.entries(plan).flatMap(([date, day]) =>
      day.suggested || s.meals[date] ? [day.meal.recipe] : [],
    ),
  )
  for (const [d, { mode, meal, suggested }] of Object.entries(plan)) {
    if (mode === 'skip') continue
    if (mode === 'plan' && !protectedMeal(meal) && (refresh || !suggested)) {
      const w = monday(d)
      const others = Object.entries(menu).filter(([date]) => monday(date) === w)
      const reserved = new Set([...used, ...others.map(([, v]) => v.recipe)])
      const options = recommendations(s, d, meal, goal, used, menu)
      const history = recent(s, d)
      const fresh = options.filter((id) => !reserved.has(id) && !history.has(id))
      const familiar = (v: Meal, id: number) => s.likes[id] || votesFor(s, v, id).up > 0
      // Leave space for discovery after a couple of familiar dishes.
      const explore = others.filter(([, v]) => familiar(v, v.recipe)).length >= 2
      const preferred = fresh.filter((id) => !votesFor(s, meal, id).down && !previous.has(id))
      const discovery = explore
        ? preferred.find((id) => !familiar(meal, id) && elapsed(s, { ...meal, recipe: id }) <= 25)
        : undefined
      const prior = goal === 'Gentag sidste uge' ? s.meals[plus(d, -7)]?.recipe : undefined
      const id =
        prior != null && options.includes(prior)
          ? prior
          : (discovery ??
            preferred[0] ??
            fresh.find((id) => !votesFor(s, meal, id).down) ??
            fresh.find((id) => !previous.has(id)) ??
            fresh[0] ??
            options.find((n) => n !== meal.recipe && !reserved.has(n)) ??
            options.find((n) => n !== meal.recipe) ??
            options[0] ??
            meal.recipe)
      next[d] = { mode, meal: newRecipe(meal, id), suggested: true }
      menu[d] = next[d].meal
      used.push(id)
    }
  }
  return next
}

// Suggest one optional pair. A linked dinner is created only on confirmation.
export function leftoverOption(s: Data, plan: Plan) {
  const candidates = Object.keys(plan).flatMap((d) => {
    const tomorrow = plus(d, 1)
    const first = plan[d],
      second = plan[tomorrow]
    if (
      first.meal.skip.length ||
      second?.meal.skip.length ||
      first.mode !== 'plan' ||
      second?.mode !== 'plan' ||
      monday(d) !== monday(tomorrow) ||
      protectedMeal(first.meal) ||
      protectedMeal(second.meal) ||
      !batchDishes.has(first.meal.recipe)
    )
      return []
    const source = { ...first.meal, left: true }
    const target = { ...newRecipe(second.meal, source.recipe), from: true }
    if ([source, target].some((m) => restrictions(s, m).blocks.length || votesFor(s, m, m.recipe).down))
      return []
    const time = elapsed(s, source, target)
    if (time > 25) return []
    const saved = elapsed(s, second.meal) - elapsed(s, target)
    if (saved <= 0) return []
    const hint = suggestDinner(s, tomorrow, target)
    return [{ d, tomorrow, source, target, priority: saved + (hint?.busy || hint?.late ? 25 : 0) }]
  })
  return candidates.sort((a, b) => b.priority - a.priority)[0]
}

export function planChanged(live: Data, initial: Data, plan: Plan) {
  return (
    !same(live.people, initial.people) ||
    Object.entries(plan).some(
      ([d, day]) =>
        day.mode !== 'keep' &&
        (!same(eventsOn(live, d), eventsOn(initial, d)) ||
          !same(live.attendance?.[d] || {}, initial.attendance?.[d] || {}) ||
          !same(live.meals[d], initial.meals[d]) ||
          live.skipped?.[d] !== initial.skipped?.[d]),
    )
  )
}

// Start with the latest household so unrelated edits made while planning are retained.
export function applyPlan(live: Data, plan: Plan, guests: Data['people'] = {}): Data {
  const meals = { ...live.meals },
    skipped = { ...live.skipped },
    people = { ...live.people }
  for (const [d, { mode, meal }] of Object.entries(plan)) {
    if (mode === 'keep' || (meals[d] && protectedMeal(meals[d]))) continue
    if (mode === 'skip') {
      delete meals[d]
      skipped[d] = true
    } else {
      delete skipped[d]
      meals[d] = meal
      for (const id of meal.people) if (guests[id]) people[id] = guests[id]
    }
  }
  return { ...live, meals, skipped, people }
}
