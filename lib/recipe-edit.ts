import { nextRecipeId } from './generated'
import { type Data, plus, recipeFor, restrictions } from './model'
import { newRecipe } from './planning'
import { foods } from './recipes'
import { same } from './sync'
import { type Unit, type WrittenRecipe, writtenRecipe, foodFor } from './written'

export type RecipeTarget = { id?: number; date?: string }

// Only this recipe goes to the chef. Resolve household ingredients here so
// neither internal keys nor the household's other foods have to be sent.
export function stepRequest(s: Data, draft: WrittenRecipe, added: string[]) {
  const { title, portions, time, lines, steps } = draft
  return {
    action: 'steps' as const,
    title,
    portions,
    time,
    ingredients: lines.map(({ key, amount, unit, optional }) => ({
      name: foodFor(s, key)[0],
      amount,
      unit,
      optional: !!optional,
      added: added.includes(key),
    })),
    steps,
  }
}

export function cookingDates(s: Data, date?: string) {
  if (!date) return []
  const cook = s.meals[date]?.from ? plus(date, -1) : date
  return s.meals[cook]?.left ? [cook, plus(cook, 1)] : [cook]
}

export function startRecipe(s: Data, id?: number): WrittenRecipe {
  if (id === undefined)
    return {
      title: '',
      portions: 4,
      time: 30,
      active: 30,
      lines: [],
      steps: [{ title: 'Trin 1', body: '', minutes: 0 }],
      prep: [],
      saved: true,
    }
  const written = s.written?.[id]
  if (written) return structuredClone(written)
  const r = recipeFor(s, id)
  const singleLine = (text: string) => text.replace(/[\r\n]+/g, ' ')
  // Never freeze the amounts displayed for today's diners into editable prose.
  const plain = (text: string) => text.replace(/\{(\w+)\}/g, (_, key) => foods[key][0].toLowerCase())
  return {
    title: singleLine(r.title),
    portions: 1,
    time: r.time,
    active: r.active,
    prep: r.prep.map(singleLine),
    sources: r.sources,
    lines: Object.entries(r.ingredients).map(([key, amount]) => ({
      key,
      amount,
      unit: foods[key][2] as Unit,
      optional: r.optional?.includes(key),
    })),
    steps: r.steps.map(([title, body, minutes]) => ({
      title: singleLine(title),
      body: plain(body),
      minutes: minutes || 0,
    })),
    saved: false,
  }
}

// Only replace exact ingredient names. Inflections, timing and cooking methods
// need the cook's judgement on the next screen.
export function changeLine(
  s: Data,
  draft: WrittenRecipe,
  index: number,
  line?: WrittenRecipe['lines'][number],
): WrittenRecipe {
  const lines = [...draft.lines]
  const before = lines[index]
  lines.splice(index, 1, ...(line ? [line] : []))
  if (!before || before.key === line?.key) return { ...draft, lines }
  const name = foodFor(s, before.key)[0].toLowerCase()
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = new RegExp('(?<![\\p{L}\\p{N}])' + escaped + '(?![\\p{L}\\p{N}])', 'giu')
  const tail = new RegExp(' og (?:evt\\. )?' + escaped + '(?=[.!?]|$)', 'giu')
  const revise = (text: string) =>
    line ? text.replace(match, () => foodFor(s, line.key)[0].toLowerCase()) : text.replace(tail, '')
  return {
    ...draft,
    lines,
    prep: draft.prep.filter((task) => !task.toLowerCase().includes(name.replace(/^baby/, ''))),
    steps: draft.steps.map((step) => ({ ...step, title: revise(step.title), body: revise(step.body) })),
  }
}

// The recipe ID is an immutable version. A dinner and its planned leftovers
// share that ID. Only the current saved version participates in recipe search.
export function commitRecipe(
  live: Data,
  opening: Data,
  target: RecipeTarget,
  draft: WrittenRecipe,
  additions: NonNullable<Data['ownFoods']> = {},
): { data: Data; id: number } | { error: string } {
  const dates = cookingDates(opening, target.date)
  const previous = target.id
  if (
    dates.some(
      (d) =>
        !opening.meals[d] ||
        opening.meals[d].recipe !== previous ||
        !same(live.meals[d], opening.meals[d]),
    )
  )
    return { error: 'Madplanen er ændret. Åbn retten igen.' }
  if (dates.some((d) => live.meals[d].step || live.meals[d].timer))
    return { error: 'Afslut madlavningen, før du retter opskriften.' }
  if (previous !== undefined && !same(opening.written?.[previous], live.written?.[previous]))
    return { error: 'Opskriften er ændret. Åbn den igen.' }
  const result = writtenRecipe.safeParse(draft)
  if (!result.success || (!dates.length && !draft.saved))
    return { error: 'Tjek navn, portioner, mængder og trin.' }
  const r = result.data
  const id = nextRecipeId()
  const written: NonNullable<Data['written']> = { ...live.written, [id]: r }
  const next: Data = { ...live, written, meals: { ...live.meals } }
  for (const { key } of r.lines) {
    if (additions[key]) {
      if (live.ownFoods?.[key]) return { error: 'Råvaren er ændret. Åbn opskriften igen.' }
      next.ownFoods = { ...next.ownFoods, [key]: additions[key] }
    }
    if (!foodFor(next, key)) return { error: 'Vælg en råvare til hver ingrediens.' }
  }
  if (r.saved) {
    const likes: Data['likes'] = { ...live.likes, [id]: true }
    if (previous !== undefined && live.written?.[previous]?.saved) {
      written[previous] = { ...live.written[previous], saved: false }
      likes[id] = !!live.likes[previous]
      delete likes[previous]
    }
    next.likes = likes
  }
  for (const d of dates) {
    const meal = newRecipe(live.meals[d], id)
    const issue = restrictions(next, meal).blocks[0]
    if (issue) return { error: issue }
    next.meals[d] = meal
  }
  return { data: next, id }
}

export function favouriteRecipe(s: Data, id: number): Data {
  const next: Data = { ...s, likes: { ...s.likes, [id]: !s.likes[id] } }
  const r = s.written?.[id]
  if (r && !r.saved && next.likes[id]) next.written = { ...s.written, [id]: { ...r, saved: true } }
  return next
}
