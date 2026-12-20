import {
  type Data,
  type Meal,
  details,
  monday,
  plus,
  restrictions,
  shopping,
  weeklyPantry,
} from './model'
import { exchangeMeals, newRecipe, planDay, protectedMeal, type MealExchange } from './planning'
import { recommendations } from './suggestions'
import { same } from './sync'

export type EasyKind = 'fast' | 'stock' | 'few' | 'swap'
type Ingredient = { key: string; need: number; missing: number }
export type EasyChoice = {
  kind: EasyKind
  date: string
  before?: Meal
  meal: Meal
  time: number
  active: number
  coverage: number
  ingredients: Ingredient[]
  missing: Ingredient[]
  swap?: { to: string; before: Meal; after: Meal }
}

// Reserve the other dates and manual lines in full, even if a purchase has
// no assigned date. An unbought pack on the shopping list is never stock.
function stockForTonight(s: Data, d: string) {
  const w = monday(d)
  const stock = weeklyPantry(s, w)
  const reserved = new Map(
    shopping(s, w, '', stock).map((item) => [item.k, item.total - (item.source[d] || 0)]),
  )
  return (key: string) => {
    const id = w + ':' + key
    return Math.max(0, (stock[id] || 0) + (s.bought[id] || 0) - (reserved.get(key) || 0))
  }
}

function inspect(s: Data, d: string, meal: Meal, available: ReturnType<typeof stockForTonight>) {
  const info = details(s, d, meal)
  const ingredients = Object.entries(info.ingredients).map(([key, need]) => {
    const shortage = need - available(key)
    return { key, need, missing: shortage > 1e-8 ? shortage : 0 }
  })
  const missing = ingredients.filter((x) => x.missing > 0)
  // Compare the fraction covered per ingredient, never add grams to pieces.
  const coverage = ingredients.reduce((n, x) => n + (1 - x.missing / x.need), 0) / ingredients.length
  return {
    date: d,
    before: s.meals[d],
    meal,
    time: info.time,
    active: info.active,
    ingredients,
    missing,
    coverage,
  }
}

type Candidate = ReturnType<typeof inspect>
type Effort = Pick<EasyChoice, 'time' | 'active'>
const byEffort = (a: Effort, b: Effort) => a.time - b.time || a.active - b.active
const byShopping = (a: Candidate, b: Candidate) =>
  a.missing.length - b.missing.length || b.coverage - a.coverage || byEffort(a, b)

const lookAhead = 7

function easierSwap(s: Data, d: string) {
  const current = details(s, d)
  const swaps = []
  for (let i = 1; i <= lookAhead; i++) {
    const to = plus(d, i)
    if (!s.meals[to]) continue
    const result = exchangeMeals(s, { from: d, to, expected: s.meals })
    if ('error' in result) continue
    const next = result.data
    // Recalculate with the other date's new dish, diners and portions.
    const option = inspect(s, d, next.meals[d], stockForTonight(next, d))
    if (option.time > 25 || byEffort(option, current) >= 0) continue
    swaps.push({ ...option, swap: { to, before: s.meals[to], after: next.meals[to] } })
  }
  return swaps.sort(byShopping)[0]
}

// Saved diners are authoritative until attendance changes are approved.
export function easyMeal(s: Data, d: string) {
  const planned = s.meals[d]
  if (planned) return protectedMeal(planned) ? undefined : planned
  const draft = planDay(s, d)
  return draft.mode === 'plan' ? draft.meal : undefined
}

export function easyChoices(s: Data, d: string): EasyChoice[] {
  const base = easyMeal(s, d)
  if (!base) return []
  const swap = s.meals[d] ? easierSwap(s, d) : undefined
  const available = stockForTonight(s, d)
  const choices: EasyChoice[] = []
  // Only offer another planned dish as a swap, so it stays on the plan once.
  const scheduled = new Set(
    Array.from({ length: lookAhead + 1 }, (_, i) => s.meals[plus(d, i)]?.recipe),
  )
  const candidates = recommendations(s, d, base, 'Lav energi')
    .filter((id) => !scheduled.has(id))
    .map((id) => inspect(s, d, newRecipe(base, id), available))
    .filter((item) => item.time <= 25)

  // Keep the best use of stock for its own row if another dish is just
  // as fast. Preserve the family's preference ranking for tied times.
  const shoppingOrder = [...candidates].sort(byShopping)
  const pantry = shoppingOrder.find((item) => item.coverage > 0) || shoppingOrder[0]
  const fast = candidates
    .filter((v) => v.time <= 15)
    .sort((a, b) => a.time - b.time || Number(a === pantry) - Number(b === pantry))[0]
  if (fast) choices.push({ ...fast, kind: 'fast' })
  const others = shoppingOrder.filter((v) => v !== fast)
  const stock = others.find((item) => item.coverage > 0) || others[0]
  if (stock) choices.push({ ...stock, kind: stock.coverage > 0 ? 'stock' : 'few' })
  if (swap) choices.push({ ...swap, kind: 'swap' })
  return choices
}

export type ReplacedDinner = { date: string; replacement: Meal; before?: Meal }

// Recheck the preview against the current household before committing. A
// concurrent change on another day can affect stock, even for a single edit.
export function applyEasy(
  s: Data,
  today: string,
  choice: EasyChoice,
): { data: Data; undo: ReplacedDinner | MealExchange } | undefined {
  const { date, meal, before, swap } = choice
  if (today !== date || !easyChoices(s, date).some((current) => same(current, choice))) return
  if (swap) {
    const pair = { from: date, to: swap.to, expected: s.meals }
    const result = exchangeMeals(s, pair)
    if ('error' in result) return
    return { data: result.data, undo: { ...pair, expected: result.data.meals } }
  }
  return {
    data: { ...s, meals: { ...s.meals, [date]: meal } },
    undo: { date, replacement: meal, before },
  }
}

export function undoEasy(s: Data, { date, replacement, before }: ReplacedDinner): Data | undefined {
  if (!same(s.meals[date], replacement) || (before && restrictions(s, before).blocks.length)) return
  const meals = { ...s.meals }
  if (before) meals[date] = before
  else delete meals[date]
  return { ...s, meals }
}
