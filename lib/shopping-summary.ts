import { z } from 'zod'
import { dinnerDate } from './dinner-link'
import { type Data, courses, day, plus, quantity, recipeFor } from './model'
import { period } from './planning'
import { foodFor } from './written'
import { type ShoppingRange, plannedTrip, shoppingPath } from './shopping-link'
import { dinnersIn, tripItems } from './trip'

const ingredient = z.strictObject({
  name: z.string(),
  unit: z.string(),
  needed: z.number().nonnegative(),
})
const purchase = ingredient.extend({
  missing: z.number().positive(),
  packSize: z.number().positive(),
  packs: z.number().int().positive(),
})
export const shoppingOutput = z.strictObject({
  start: dinnerDate,
  end: dinnerDate,
  status: z.enum(['no_dinners', 'covered', 'needed']),
  dinners: z.array(
    z.strictObject({
      date: dinnerDate,
      dish: z.string(),
      otherCourses: z.array(z.string()),
      leftoversFrom: dinnerDate.nullable(),
      alsoCooksFor: dinnerDate.nullable(),
    }),
  ),
  skipped: z.array(dinnerDate),
  unplanned: z.array(dinnerDate),
  manualItemsIncluded: z.literal(false),
  toBuy: z.array(purchase),
  covered: z.array(ingredient),
  url: z.string(),
})
type Summary = z.infer<typeof shoppingOutput>

// Match Indkøb with all saved dinners selected and weekly extras turned off.
// Only pass calculated quantities, never raw stock, receipts or store matches.
export function shoppingSummary(s: Data, range: ShoppingRange, origin: string): Summary {
  const { start, end } = range
  const dates = period(start, end)
  if (!dates.length) throw Error('Ugyldig indkøbsperiode')
  const trip = plannedTrip(range)
  const title = (id: number) => recipeFor(s, id).title.replace(/[\r\n\t]+/g, ' ')
  const dinners = dinnersIn(s, trip).map((date) => {
    const meal = s.meals[date]
    return {
      date,
      dish: title(meal.recipe),
      otherCourses: courses(meal)
        .filter((c) => c.title !== 'Hovedret')
        .map((c) => title(c.recipe)),
      leftoversFrom: meal.from ? plus(date, -1) : null,
      alsoCooksFor: meal.left ? plus(date, 1) : null,
    }
  })
  const toBuy: Summary['toBuy'] = []
  const covered: Summary['covered'] = []
  for (const v of tripItems(s, trip)) {
    if (!v.total) continue
    // A weekly extra may reuse the ingredient key and have a private label.
    const [name, , unit] = foodFor(s, v.k)
    const item = { name, unit, needed: v.total }
    if (v.packs) toBuy.push({ ...item, missing: v.remaining, packSize: v.pack, packs: v.packs })
    else covered.push(item)
  }
  return {
    start,
    end,
    status: !dinners.length ? 'no_dinners' : toBuy.length ? 'needed' : 'covered',
    dinners,
    skipped: dates.filter((d) => s.skipped?.[d]),
    unplanned: dates.filter((d) => !s.meals[d] && !s.skipped?.[d]),
    manualItemsIncluded: false,
    toBuy,
    covered,
    url: new URL(shoppingPath(range), origin).href,
  }
}

export function shoppingText(info: Summary) {
  const { start, end } = info
  const lines = [
    'Indkøb til madplanen · ' + (start === end ? start : start + ' – ' + end),
    'Kun gemte middage. Ekstra varer tilføjet manuelt er ikke med.',
  ]
  for (const d of info.dinners) {
    const menu = [d.dish, ...d.otherCourses].join(' · ')
    const note = d.leftoversFrom
      ? ' (rester fra ' + d.leftoversFrom + ')'
      : d.alsoCooksFor
        ? ' (også til ' + d.alsoCooksFor + ')'
        : ''
    lines.push(day(d.date) + ' ' + d.date + ' · ' + menu + note)
  }
  if (info.skipped.length) lines.push('Sprunget over · ' + info.skipped.join(', '))
  if (info.unplanned.length) lines.push('Uden madplan · ' + info.unplanned.join(', '))
  if (info.status === 'no_dinners') lines.push('Ingen gemte middage i perioden.')
  else if (!info.toBuy.length) lines.push('Der mangler ingen varer til de valgte middage.')
  else {
    lines.push('Indkøb efter fradrag af lager og tidligere køb')
    for (const v of info.toBuy)
      lines.push(
        v.name +
          ' · mangler ' +
          quantity(v.missing, v.unit) +
          ' af ' +
          quantity(v.needed, v.unit) +
          ' · køb ' +
          v.packs +
          ' × ' +
          quantity(v.packSize, v.unit),
      )
  }
  if (info.covered.length)
    lines.push(
      'Allerede dækket · ' +
        info.covered.map((v) => v.name + ' (' + quantity(v.needed, v.unit) + ')').join(', '),
    )
  return [...lines, info.url].join('\n')
}
