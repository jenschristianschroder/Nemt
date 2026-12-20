import { foodFor } from './written'
import { dinnerNeeds } from './calendar'
import {
  type Data,
  type Meal,
  day,
  elapsed,
  format,
  monday,
  plus,
  portions,
  rank,
  recipeFor,
  shopping,
  votesFor,
  week,
  weeklyPantry,
} from './model'

// Only offer planned leftovers for known recipes that work as a second dinner.
export const batchDishes = new Set([1, 5, 11, 22, 23, 24, 25, 28, 29, 78, 79, 81, 93, 94])
const reheats = (s: Data, id: number) =>
  batchDishes.has(id) ||
  /suppe|gryde|lasagne|karry\b|curry|dahl|chili|bolognese|ragout|stuvning/i.test(recipeFor(s, id).title)

function style(s: Data, id: number) {
  const { title, ingredients } = recipeFor(s, id)
  if (/suppe/i.test(title)) return 'suppe'
  if (
    ['pasta', 'spag', 'orzo', 'tort', 'gnoc', 'fusilli', 'ribbon', 'shell'].some((k) => ingredients[k])
  )
    return 'pasta'
  if (ingredients.egg >= 1) return 'æg'
  if (ingredients.rice) return 'ris'
  if (ingredients.nood) return 'nudler'
  return Object.keys(ingredients)[0]
}

// Calculate the other dinners' quantities using exactly the same pack sizes, stock
// and purchases as Indkøb. A shared spice or an already empty pack earns nothing.
function spareIngredients(s: Data, d: string, meals: Data['meals']) {
  const others = { ...meals }
  delete others[d]
  const available = new Map<string, { date: string; amount: number; pack: number }>()
  const carried = new Map<string, number>()
  const w = monday(d)
  const plan = { ...s, meals: others }
  const stock = weeklyPantry(plan, w)
  for (const key in s.carry)
    if (key.startsWith(w + ':') && stock[key] > 0) carried.set(key.slice(11), stock[key])
  const earliest = plus(d, -3),
    latest = plus(d, 3)
  for (const item of shopping(plan, w, '', stock)) {
    // Reserve the other dates first. The same carton cannot boost every dinner.
    if (carried.has(item.k))
      carried.set(item.k, Math.max(0, item.pantry - Math.max(0, item.total - item.bought)))
    if (![0, 1, 3].includes(item.aisle)) continue
    const amount = item.packs * item.pack + item.bought + item.pantry - item.total
    if (amount < 0.001) continue
    const date = Object.keys(item.source).find(
      (k) => k !== 'manual' && others[k] && k >= earliest && k <= latest,
    )
    if (date) available.set(item.k, { date, amount, pack: item.pack })
  }
  return { spare: available, carried }
}

function fit(s: Data, d: string, m: Meal, meals: Data['meals']) {
  const hint = dinnerNeeds(s, d, m)
  const { spare, carried } = spareIngredients(s, d, meals)
  const count = portions(
    s,
    m.people.filter((k) => !m.skip.includes(k)),
  )
  const styles = week(d)
    .filter((dt) => dt !== d && meals[dt] && !meals[dt].from)
    .map((dt) => style(s, meals[dt].recipe))
  const adjacent = [meals[plus(d, -1)], meals[plus(d, 1)]]
    .filter(Boolean)
    .map((v) => style(s, v.recipe))
  return (id: number, time: number) => {
    const r = recipeFor(s, id)
    const kind = style(s, id)
    let bonus = adjacent.includes(kind) ? -8 : 0
    if (styles.filter((v) => v === kind).length >= 2) bonus -= 10
    const quick = time <= 25 && r.active + (Object.keys(m.extras).length ? 2 : 0) <= 12
    if (hint?.busy) bonus += (quick ? 12 : 0) - Math.max(0, time - 20) * 0.7 - r.active * 0.45
    const warm = hint?.late && reheats(s, id)
    if (warm) bonus += 13
    let best = 0,
      shared = '',
      covered = 0,
      stocked = ''
    for (const [k, value] of Object.entries(r.ingredients)) {
      if (r.optional?.includes(k)) continue
      const required = k === 'egg' || k === 'taco' ? Math.ceil(value * count) : value * count
      const onHand = carried.get(k) || 0
      if (onHand && required) {
        covered += Math.min(1, onHand / required)
        if (!stocked && onHand >= required) stocked = k
      }
      const left = spare.get(k)
      if (!left) continue
      // Account for any new packs needed. Only reward a net reduction in surplus.
      const extra = Math.max(0, Math.ceil((required - left.amount) / left.pack - 1e-9))
      const saved = (required - extra * left.pack) / left.pack
      if (saved > best + 1e-9) {
        best = saved
        shared = k
      }
    }
    bonus += 7 * Math.min(1, best)
    return {
      bonus,
      covered,
      stocked,
      hint,
      quick: hint?.busy && quick,
      warm,
      shared,
      date: spare.get(shared)?.date,
    }
  }
}

export function recommendations(
  s: Data,
  d: string,
  m: Meal,
  goal = '',
  used: number[] = [],
  meals = s.meals,
) {
  const evaluate = fit(s, d, m, meals)
  const others = week(d)
    .filter((dt) => dt !== d && meals[dt])
    .map((dt) => meals[dt].recipe)
  return rank(s, m, d, goal, [...used, ...others], (id, time) => {
    const { bonus, covered } = evaluate(id, time)
    return bonus + (goal === 'Brug det, vi har' ? 6 * covered : Math.min(8, 4 * covered))
  })
}

// Re-evaluate the actual dish in the current draft, including AI replacements.
// Keep the calendar and individual responses local.
export function reasonFor(s: Data, d: string, m: Meal, meals: Data['meals']) {
  if (m.from) return 'Rester fra i går'
  const next = meals[plus(d, 1)]
  if (m.left && next)
    return 'Lav ' + format(portions(s, m.people) + portions(s, next.people)) + ' portioner i alt'
  const { hint, quick, warm, shared, date, stocked } = fit(s, d, m, meals)(m.recipe, elapsed(s, m))
  if (warm) return 'Kan varmes op, når ' + (hint?.lateName || 'nogen') + ' kommer sent'
  if (quick)
    return hint?.busyName
      ? 'Hurtig ret, fordi ' + hint.busyName + ' er optaget'
      : 'Kort tid i køkkenet på en travl dag'
  const { up, down } = votesFor(s, m, m.recipe)
  if (stocked) return 'I har allerede ' + foodFor(s, stocked)[0].toLowerCase() + ' på lager'
  if (up && !down) return up > 1 ? 'Flere ved bordet kan lide retten' : 'En af jer kan lide retten'
  if (shared && date)
    return (
      'Deler ' +
      foodFor(s, shared)[0].split(',')[0].replace(' med vegetabilsk osteløbe', '').toLowerCase() +
      ' med ' +
      day(date).toLowerCase() +
      'ens ret'
    )
  if (s.likes[m.recipe] && !down) return 'Fra familiens favoritter'
  return ''
}
