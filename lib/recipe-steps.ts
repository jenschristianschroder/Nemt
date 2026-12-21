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
  insertions: z.array(
    z.strictObject({ position: z.number().int(), after: z.string(), text: z.string() }),
  ),
})

// Allow additions before sentences or after an exact prefix within one. Keep the actual method,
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

// Reject a restated action such as "Fordel den snittede rødkål ... og {3}"
// alongside the original. Ingredient markers interrupt matching phrases.
function repeatsInstruction(text: string, original: string) {
  const words = (s: string) => s.toLocaleLowerCase('da').match(/[\p{L}\d]+/gu) ?? []
  const added = words(text)
  const source = ' ' + words(original).join(' ') + ' '
  return added.some(
    (_, i) => i >= 3 && source.includes(' ' + added.slice(i - 3, i + 1).join(' ') + ' '),
  )
}

export function insertInstructions(data: Input, value: unknown) {
  const { insertions } = stepOutput.parse(value)
  if (!insertions.length || insertions.length > 60) throw Error('Invalid insertions')
  const seen = new Set<number>()
  const layout = positions(data)
  // Positions start at 1. Include the previous sentence even at the end of a step.
  const slots = layout.flatMap((step) =>
    step.slots.map((slot, i) => ({
      ...slot,
      previous: step.slots[i - 1]?.before ?? '',
    })),
  )
  const edits = new Map<number, { intro?: string; inline?: string }>()
  for (const { position, after, text } of insertions) {
    const slot = slots[position - 1]
    if (!slot) throw Error('Unknown position')
    const edit = edits.get(position) ?? {}
    const sentence = text.trim()
    if (
      (after ? edit.inline : edit.intro) ||
      sentence.length > 1000 ||
      repeatsInstruction(sentence, slot.before) ||
      repeatsInstruction(sentence, slot.previous) ||
      (!after && !/\p{L}/u.test(sentence)) ||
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
    if (after) {
      const rest = slot.before.slice(after.length)
      if (
        !slot.before.startsWith(after) ||
        !/\p{L}$/u.test(after) ||
        !/^[\s,.:;!?]/.test(rest) ||
        !/^(?:og |samt |, )/i.test(body) ||
        /[!?;.]/.test(sentence.replace(/\bevt\./gi, ''))
      )
        throw Error('Invalid inline addition')
      edit.inline = after + (body.startsWith(',') ? '' : ' ') + body + rest
    } else {
      edit.intro = body
    }
    edits.set(position, edit)
  }
  if (data.ingredients.some((item, i) => item.added && !seen.has(i + 1)))
    throw Error('Missing ingredient')
  const updated = data.steps.map((step, i) => {
    let body = ''
    for (const { position, before } of layout[i].slots) {
      const edit = edits.get(position)
      const extra = edit?.intro
      if (extra) {
        body += (body && !/\s$/.test(body) ? ' ' : '') + extra + (before ? ' ' : '')
      }
      body += edit?.inline ?? before
    }
    return { ...step, body }
  })
  return { steps: steps.parse(updated) }
}
