import { z } from 'zod'
import { isVegan } from './collection'
import { foods } from './recipes'

export const customStart = 1_000_000
export const nextRecipeId = () =>
  customStart + parseInt(crypto.randomUUID().replaceAll('-', '').slice(0, 12), 16)
export const vegetarianKeys = Object.keys(foods).filter((k) => k !== 'fish' && k !== 'meat')
export const ingredientKey = z.enum(vegetarianKeys)
const text = (limit: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(limit)
    .regex(/^[^{}<>]+$/)
const minutes = z.number().int().min(1).max(90)
const sourceUrl = z
  .url({ protocol: /^https$/, hostname: z.regexes.domain })
  .max(1200)
  .refine((value) => {
    const u = new URL(value)
    return (
      !u.username &&
      !u.password &&
      !u.port &&
      !/\.(local|internal|localhost|test|invalid)$/i.test(u.hostname)
    )
  })
export const citation = z.object({ title: z.string().min(1).max(180), url: sourceUrl })
export type Citation = z.infer<typeof citation>
export function publicLink(raw: string) {
  try {
    const u = new URL(raw)
    u.hash = ''
    for (const p of Array.from(u.searchParams.keys()))
      if (!['v', 'id', 'story_fbid', 'recipe', 'p'].includes(p)) u.searchParams.delete(p)
    return sourceUrl.safeParse(u.href).data
  } catch {
    return undefined
  }
}

const limit = (k: string) => {
  if (['pep', 'salt', 'chili', 'thyme', 'oregano', 'cumin', 'paprika', 'curry'].includes(k)) return 5
  if (k === 'stock') return 1
  if (k === 'oil') return 40
  if (k === 'soy') return 50
  if (['stk.', 'fed'].includes(foods[k][2])) return 6
  return 500
}
// Source screenshots can inform the text, but cannot attach an unreviewed photo.
export const generatedRecipe = z
  .strictObject({
    title: text(90),
    description: text(300),
    time: minutes,
    active: minutes,
    ingredients: z.partialRecord(ingredientKey, z.number().min(0.01).max(500)),
    prep: z.array(text(160)).min(1).max(5),
    steps: z
      .array(z.tuple([text(70), text(460), z.number().int().min(0).max(90)]))
      .min(2)
      .max(9),
    quick: z.boolean(),
    vegan: z.boolean(),
    sources: z.array(citation).max(4).optional(),
  })
  .refine((r) => {
    const keys = Object.keys(r.ingredients)
    const prose = [r.title, r.description, ...r.prep, ...r.steps.flat()].join(' ')
    if (
      /\b(?:bacon|kylling|svinekød|oksekød|skinke|tunfisk|laks|rejer|fiskesauce|ansjoser)\b/i.test(
        prose,
      )
    )
      return false
    return (
      keys.length >= 3 &&
      keys.length <= 18 &&
      keys.every((k) => r.ingredients[k]! <= limit(k)) &&
      r.active <= r.time &&
      r.steps.every((step) => step[2] <= r.time) &&
      r.vegan === isVegan(keys) &&
      r.quick === Boolean(r.active <= 12)
    )
  })
export type Generated = z.infer<typeof generatedRecipe>

// Keep the model's strict schema simple. Check culinary and storage constraints after decoding.
export const recipeOutput = z.strictObject({
  title: z.string(),
  description: z.string(),
  time: z.number().int(),
  active: z.number().int(),
  ingredients: z.array(z.strictObject({ key: ingredientKey, amount: z.number() })),
  prep: z.array(z.string()),
  steps: z.array(z.strictObject({ title: z.string(), body: z.string(), minutes: z.number().int() })),
})
export function parseRecipe(value: unknown, required: string[], maxTime: number): Generated {
  const r = recipeOutput.parse(value)
  const ingredients = Object.fromEntries(r.ingredients.map(({ key, amount }) => [key, amount]))
  const keys = Object.keys(ingredients)
  if (
    r.time > maxTime ||
    keys.length !== r.ingredients.length ||
    !required.every((k) => keys.includes(k))
  )
    throw Error('Constraints')
  return generatedRecipe.parse({
    ...r,
    ingredients,
    steps: r.steps.map((t) => [t.title, t.body, t.minutes]),
    vegan: isVegan(keys),
    quick: r.active <= 12,
  })
}
