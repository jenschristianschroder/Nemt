import { z } from 'zod'
import { ownFood, unitNames, writtenRecipe } from './written'

const { title, portions, time, steps } = writtenRecipe.shape
export const stepInput = z.strictObject({
  action: z.literal('steps'),
  title,
  portions,
  time,
  ingredients: z
    .array(
      z.strictObject({
        name: ownFood.shape.name,
        amount: z.number().positive().max(100000),
        unit: z.enum(unitNames),
        optional: z.boolean(),
        added: z.boolean(),
      }),
    )
    .min(1)
    .max(60)
    .refine((items) => items.some((i) => i.added) && items.some((i) => !i.optional)),
  steps,
})
type Input = z.infer<typeof stepInput>

export const stepOutput = z.strictObject({
  revisions: z.array(z.strictObject({ step: z.number().int(), body: z.string() })),
})

function cookingName(name: string) {
  return name.replace(/, (drænet|tørvægt)$/i, '').toLocaleLowerCase('da')
}

export function stepBrief(data: Input) {
  const { title, portions, time, ingredients } = data
  return {
    title,
    portions,
    time,
    ingredients: ingredients.map(({ added, ...item }, i) =>
      added ? { ...item, marker: '{' + (i + 1) + '}', rendersAs: cookingName(item.name) } : item,
    ),
    steps: data.steps.map((step, i) => ({ step: i + 1, ...step })),
  }
}

// Keep existing times, temperatures and quantities in their original step.
// Compare before expanding markers, since ingredient names may contain numbers.
function measurements(body: string) {
  return (
    body.match(
      /\d+(?:[.,]\d+)?(?:\s*(?:°\s*C|grader|minutter|min\b|timer|sekunder|[km]?g\b|[dm]?l\b|spsk|tsk|stk|fed|bundt|skiver?))?/gi,
    ) ?? []
  )
    .map((value) => value.replace(/\s/g, '').toLowerCase())
    .sort()
    .join('|')
}

const segmenter = new Intl.Segmenter('da', { granularity: 'sentence' })

function sentences(body: string) {
  return Array.from(segmenter.segment(body), ({ segment }) =>
    segment.trim().toLocaleLowerCase('da').replace(/\s+/g, ' '),
  )
}

// Detect an old sentence left beside its expanded version, even when the new
// ingredient changes the beginning or end of the instruction.
function checkRevision(original: string, revised: string) {
  const before = sentences(original)
  const after = sentences(revised)
  if (new Set(after).size !== after.length) throw Error('Repeated instruction')
  // Catch fragments returned instead of a complete multi-sentence step.
  for (const line of before) {
    const terms = line.match(/\p{L}{4,}/gu) ?? []
    if (terms.length >= 3 && !terms.some((term) => after.some((sentence) => sentence.includes(term))))
      throw Error('Missing original instructions')
  }
  const retained = before.filter((sentence) => after.includes(sentence))
  for (const sentence of after) {
    if (before.includes(sentence)) continue
    const words = sentence.match(/\p{L}+/gu) ?? []
    for (let i = 3; i < words.length; i++) {
      const phrase = words.slice(i - 3, i + 1).join(' ')
      if (retained.some((old) => old.includes(phrase))) throw Error('Repeated instruction')
    }
  }
}

export function reviseInstructions(data: Input, value: unknown) {
  const { revisions } = stepOutput.parse(value)
  const updated = [...data.steps]
  const seen = new Set<number>()
  for (const { step, body } of revisions) {
    const original = data.steps[step - 1]
    if (!original || updated[step - 1] !== original) throw Error('Invalid step')
    if (
      !/\p{L}/u.test(body) ||
      !/\{[1-9]\d?\}/.test(body) ||
      /[<>]|https?:|www\./i.test(body) ||
      measurements(body.replace(/\{[1-9]\d?\}/g, '')) !== measurements(original.body)
    )
      throw Error('Invalid revision')

    const revised = Array.from(segmenter.segment(body), ({ segment }) => {
      return segment.replace(/\{([1-9]\d?)\}/g, (_, n) => {
        const item = data.ingredients[Number(n) - 1]
        if (!item?.added || (item.optional && !/\b(?:evt\.|eventuelt|valgfri)/i.test(segment)))
          throw Error('Invalid ingredient')
        seen.add(Number(n))
        return cookingName(item.name)
      })
    }).join('')
    checkRevision(original.body, revised)
    updated[step - 1] = { ...original, body: revised }
  }
  if (data.ingredients.some((item, i) => item.added && !seen.has(i + 1)))
    throw Error('Missing ingredient')
  return { steps: steps.parse(updated) }
}
