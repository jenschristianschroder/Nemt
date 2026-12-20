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
  insertions: z.array(z.strictObject({ position: z.number().int(), text: z.string() })),
})

// Give the model insertion points between sentences. Keep the actual method,
// including any hand-written details, timers and step order, under our control.
function positions(data: Input) {
  const segmenter = new Intl.Segmenter('da', { granularity: 'sentence' })
  let position = 1
  return data.steps.map(({ title, minutes, body }) => ({
    title,
    minutes,
    slots: [
      ...Array.from(segmenter.segment(body), ({ segment }) => ({
        position: position++,
        before: segment,
      })),
      { position: position++, before: '' },
    ],
  }))
}

export function stepBrief(data: Input) {
  const { title, portions, time, ingredients } = data
  return {
    title,
    portions,
    time,
    ingredients: ingredients.map(({ added, ...item }, i) =>
      added ? { ...item, marker: '{' + (i + 1) + '}' } : item,
    ),
    steps: positions(data),
  }
}

export function insertInstructions(data: Input, value: unknown) {
  const { insertions } = stepOutput.parse(value)
  if (!insertions.length || insertions.length > 60) throw Error('Invalid insertions')
  const seen = new Set<number>()
  const edits = new Map<number, string>()
  for (const { position, text } of insertions) {
    const sentence = text.trim()
    if (
      edits.has(position) ||
      sentence.length > 1000 ||
      !/\p{L}/u.test(sentence) ||
      !/\{[1-9]\d?\}/.test(sentence) ||
      /[<>\r\n]|https?:|www\.|\d\s*(?:[km]?g|[dm]?l|spsk|tsk|stk|fed|bundt|skiver?)\b/i.test(sentence)
    )
      throw Error('Invalid instruction')
    const body = sentence.replace(/\{([1-9]\d?)\}/g, (_, n) => {
      const item = data.ingredients[Number(n) - 1]
      if (!item?.added || (item.optional && !/\b(?:evt\.|eventuelt|valgfri)/i.test(sentence)))
        throw Error('Invalid ingredient')
      seen.add(Number(n))
      return item.name.toLocaleLowerCase('da')
    })
    edits.set(position, body)
  }
  if (data.ingredients.some((item, i) => item.added && !seen.has(i + 1)))
    throw Error('Missing ingredient')
  const layout = positions(data)
  const updated = data.steps.map((step, i) => {
    let body = ''
    for (const { position, before } of layout[i].slots) {
      const extra = edits.get(position)
      if (extra) {
        body += (body && !/\s$/.test(body) ? ' ' : '') + extra + (before ? ' ' : '')
        edits.delete(position)
      }
      body += before
    }
    return { ...step, body }
  })
  if (edits.size) throw Error('Unknown position')
  return { steps: steps.parse(updated) }
}
