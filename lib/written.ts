import { z } from 'zod'
import { isVegan } from './collection'
import { citation } from './generated'
import { foods, type Recipe } from './recipes'

export const customId = z
  .string()
  .regex(/^[1-9]\d{6,15}$/)
  .refine((v) => Number.isSafeInteger(Number(v)))
export const unitNames = [
  'g',
  'kg',
  'ml',
  'dl',
  'l',
  'tsk.',
  'spsk.',
  'stk.',
  'fed',
  'bundt',
  'skive',
] as const
const unit = z.enum(unitNames)
export type Unit = z.infer<typeof unit>
const clean = (n: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(n)
    .regex(/^[^{}<>\r\n]+$/)
export const ownFood = z.strictObject({
  name: clean(70),
  unit: z.enum(['g', 'ml', 'stk.', 'fed', 'bundt', 'skive']),
  diet: z.enum(['vegetarian', 'vegan', 'fish', 'meat']),
})
const ownKey = z.string().regex(/^own-[a-f0-9]{32}$/)
export const ownFoods = z.record(ownKey, ownFood)
type FoodState = { ownFoods?: z.infer<typeof ownFoods> }
type Food = (typeof foods)[string]
export function foodFor(s: FoodState, key: string): Food {
  const item = s.ownFoods?.[key]
  return item ? [item.name, 5, item.unit, 1] : foods[key]
}

export function toBase(n: number, u: string): [number, string] {
  switch (u) {
    case 'kg':
      return [n * 1000, 'g']
    case 'l':
      return [n * 1000, 'ml']
    case 'dl':
      return [n * 100, 'ml']
    case 'spsk.':
      return [n * 15, 'ml']
    case 'tsk.':
      return [n * 5, 'ml']
    default:
      return [n, u]
  }
}
export const unitsFor = (base: string) => unitNames.filter((u) => toBase(1, u)[1] === base)
export const line = z
  .strictObject({
    key: z.string().refine((k) => Object.hasOwn(foods, k) || ownKey.safeParse(k).success),
    amount: z.number().positive().max(100000),
    unit,
    optional: z.boolean().optional(),
  })
  .refine((l) => toBase(l.amount, l.unit)[0] <= 100000)
export const writtenRecipe = z
  .strictObject({
    title: clean(90),
    portions: z.number().int().min(1).max(100),
    time: z.number().int().min(1).max(720),
    active: z.number().int().min(1).max(720),
    lines: z.array(line).min(1).max(60),
    steps: z
      .array(
        z.strictObject({
          title: clean(100),
          body: z
            .string()
            .trim()
            .min(1)
            .max(1000)
            .regex(/^[^{}<>]+$/),
          minutes: z.number().int().min(0).max(720),
        }),
      )
      .min(1)
      .max(40),
    prep: z.array(clean(250)).max(20),
    sources: z.array(citation).max(4).optional(),
    saved: z.boolean(),
  })
  .refine(
    (r) =>
      r.active <= r.time &&
      r.lines.some((l) => !l.optional) &&
      new Set(r.lines.map((l) => l.key)).size === r.lines.length,
  )
export type WrittenRecipe = z.infer<typeof writtenRecipe>
export type OwnFood = z.infer<typeof ownFood>

export function foodDiet(s: FoodState, key: string) {
  if (key === 'meat' || key === 'fish') return key
  return s.ownFoods?.[key]?.diet ?? (isVegan([key]) ? 'vegan' : 'vegetarian')
}
export function dietLabel(s: FoodState, recipe: Recipe) {
  if (recipe.vegan) return 'Vegansk'
  const diets = Object.keys(recipe.ingredients).map((k) => foodDiet(s, k))
  return diets.includes('meat') ? 'Med kød' : diets.includes('fish') ? 'Med fisk' : 'Vegetarisk'
}

// Store the author's yield, units and order. The rest of Nemt works per portion
// in the ingredient's shopping unit, even when the editor uses kg or dl.
export function asRecipe(s: FoodState, r: WrittenRecipe): Recipe {
  return {
    title: r.title,
    description: '',
    time: r.time,
    active: r.active,
    quick: r.active <= 12,
    vegan: r.lines.every((l) => foodDiet(s, l.key) === 'vegan'),
    ingredients: Object.fromEntries(
      r.lines.map((l) => [l.key, toBase(l.amount, l.unit)[0] / r.portions]),
    ),
    optional: r.lines.filter((l) => l.optional).map((l) => l.key),
    prep: r.prep,
    steps: r.steps.map((t) => [t.title, t.body, t.minutes || undefined]),
    sources: r.sources,
  }
}
