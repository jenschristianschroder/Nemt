import { customStart, generatedRecipe } from './generated'
import { asRecipe, customId, foodDiet, foodFor, ownFoods, toBase, writtenRecipe } from './written'
export { toBase } from './written'
import { activity } from './activity'
import { z } from 'zod'
import {
  drainedPulses,
  foods,
  recipes,
  mainIds,
  shoppingLabel,
  type Amounts,
  type Step,
  type Recipe,
} from './recipes'
export const format = (n: number) => n.toLocaleString('da-DK', { maximumFractionDigits: 2 })
export const money = (n: number) => n.toLocaleString('da-DK', { currency: 'DKK', style: 'currency' })
export const today = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Copenhagen' }).format(new Date())
export const plus = (d: string, n: number) =>
  new Date(Date.parse(d) + 86400000 * n).toISOString().slice(0, 10)
export const monday = (d: string) => plus(d, -((new Date(d).getUTCDay() + 6) % 7))
export const week = (d: string) => Array.from({ length: 7 }, (_, i) => plus(monday(d), i))
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
export const date = (d: string, o: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long' }) =>
  new Date(d + 'T12:00Z').toLocaleDateString('da-DK', { ...o, timeZone: 'Europe/Copenhagen' })
export const day = (d: string) => cap(date(d, { weekday: 'long' }))
export const uid = () => crypto.randomUUID()
const word = z.string().max(250),
  id = z
    .string()
    .regex(/^[a-z0-9-]{1,60}$/)
    .refine((v) => !(v in Object.prototype))
const qty = z.number().min(0).max(1000000)
const ids = z
  .array(id)
  .max(60)
  .refine((a) => a.length === new Set(a).size)
export const diets = ['Uafklaret', 'Vegetar', 'Spiser kød og fisk', 'Veganer', 'Pescetar'] as const
const personSchema = z.object({
  name: z.string().trim().min(1).max(52),
  type: z.enum(['home', 'guest', 'once', 'archived']),
  diet: z.enum(diets),
  allergy: word,
  avoid: word,
  likes: word,
  portion: z.number().min(0.25).max(3),
  confidence: word,
})
export type Person = z.infer<typeof personSchema>
export const selectablePerson = (p?: Person) => p?.type === 'home' || p?.type === 'guest'
export const profile = (
  name: string,
  type: Person['type'] = 'guest',
  diet: Person['diet'] = 'Uafklaret',
): Person => ({ name, type, diet, allergy: '', avoid: '', likes: '', portion: 1, confidence: '' })
const courseSchema = z.object({
  recipe: z
    .number()
    .int()
    .min(0)
    .max(recipes.length - 1),
  skip: ids,
})
const partySchema = z.object({
  time: z.iso.time({ precision: -1 }),
  allow: z.number().int().min(1).max(720),
  budget: qty,
  courses: z.partialRecord(z.enum(['Forret', 'Tilbehør', 'Dessert']), courseSchema),
})
const timeOfDay = z.union([z.literal(''), z.iso.time({ precision: -1 })])
const mealSchema = z.object({
  recipe: z
    .number()
    .int()
    .refine((n) => mainIds.includes(n) || n >= customStart),
  people: ids,
  extras: z.record(id, z.enum(['fish', 'meat'])),
  roles: z.array(word).length(3),
  locked: z.boolean(),
  skip: ids,
  party: partySchema.optional(),
  serveAt: timeOfDay.optional(),
  left: z.boolean().optional(),
  from: z.boolean().optional(),
  prep: z.array(word),
  step: z.number().int().min(0).max(100),
  timer: z.number().optional(),
})
export type Meal = z.infer<typeof mealSchema>
export type Party = NonNullable<Meal['party']>
export const stores = [
  'REMA 1000',
  'Netto',
  'Føtex',
  'BilkaToGo',
  'Nemlig',
  '365discount',
  'Lidl',
  'MENY',
  'SuperBrugsen',
  'Kvickly',
  'Brugsen',
  'SPAR',
  'Min Købmand',
  'Løvbjerg',
  'ABC Lavpris',
  'Wolt Market',
]
export const shoppingModes = ['I butik', 'Afhentning', 'Levering'] as const
export const planningGoals = [
  'Lidt af hvert',
  'Mindre forberedelse',
  'Gør det billigere',
  'Brug det, vi har',
  'Lav energi',
] as const
const item = z.object({
  name: word,
  unit: word,
  unspecified: z.literal(true).optional(),
  amount: qty,
  pack: qty.min(0.01),
  aisle: z.number().int().min(0).max(5),
})
const match = z.object({
  name: word,
  store: word,
  pack: qty.min(0.01),
  price: qty.optional(),
  at: word,
  terms: word,
  until: word,
})
const rating = z.enum(['up', 'down'])
export type Rating = z.infer<typeof rating>
export const reply = z.enum(['home', 'out', 'late', 'cook'])
export type Reply = z.infer<typeof reply>
const mapKey = z
  .string()
  .regex(/^[a-zA-Z0-9:-]{1,120}$/)
  .refine((v) => !(v in Object.prototype))
const weekDate = z.iso.date()
function isWeekKey(key: string) {
  const day = key.slice(0, 10)
  return (
    /^\d{4}-\d{2}-\d{2}:[a-zA-Z0-9-]{1,60}$/.test(key) &&
    weekDate.safeParse(day).success &&
    monday(day) === day
  )
}
export const schema = z
  .object({
    people: z.record(id, personSchema),
    meals: z.record(z.iso.date(), mealSchema),
    calendar: z.record(id, activity).optional(),
    attendance: z.record(z.iso.date(), z.record(id, reply)).optional(),
    skipped: z.record(z.iso.date(), z.literal(true)).optional(),
    pantry: z.record(mapKey, qty),
    // Per-week maximum explicitly confirmed from earlier stock. Zero means used up.
    carry: z.record(z.string().refine(isWeekKey), qty).optional(),
    // A label without a numeric amount records presence only. It never creates demand
    // or counts towards a recipe. Custom items also need a label when quantified.
    pantryLabels: z
      .record(
        mapKey,
        z.object({
          name: z.string().trim().min(1).max(70),
          unit: z.string().min(1).max(16),
        }),
      )
      .optional(),
    bought: z.record(mapKey, qty),
    purchaseLog: z
      .record(
        mapKey,
        z.object({
          name: word,
          unit: word,
          entries: z.array(z.tuple([z.iso.date(), qty])).max(10),
        }),
      )
      .optional(),
    dismissed: z.record(mapKey, z.iso.date()).optional(),
    // Preferred destinations for part of a weekly purchase. The total stays in bought.
    purchasedFor: z
      .record(mapKey, z.array(z.tuple([z.union([z.iso.date(), z.literal('manual')]), qty])).max(8))
      .optional(),
    manual: z.record(mapKey, item),
    matches: z.record(mapKey, match),
    likes: z.record(id, z.boolean()),
    custom: z.record(customId, generatedRecipe).optional(),
    written: z.record(customId, writtenRecipe).optional(),
    ownFoods: ownFoods.optional(),
    ratings: z.record(z.string().regex(/^(0|[1-9]\d{0,15})$/), z.record(id, rating)).optional(),
    feedback: z.record(id, z.number().int().min(0).max(8)).optional(),
    suggest: z.record(id, word),
    settings: z.object({
      store: word,
      mode: word,
      dinnerTime: timeOfDay.optional(),
      name: z.string().max(52).optional(),
      goal: z.enum(planningGoals).optional(),
      allowAI: z.boolean().optional(),
      allowConnections: z.boolean().optional(),
    }),
  })
  .superRefine((s, c) => {
    if (!Object.values(s.people).some((p) => p.type === 'home'))
      c.addIssue({ code: 'custom', message: 'Husstand mangler' })
    for (const key of Object.keys(s.carry || {})) {
      if (s.pantry[key] !== undefined || s.pantryLabels?.[key])
        c.addIssue({ code: 'custom', message: 'Tjek overført lager' })
    }
    for (const [id, r] of Object.entries(s.written || {})) {
      if (s.custom?.[id] || r.lines.some((l) => foodFor(s, l.key)?.[2] !== toBase(1, l.unit)[1]))
        c.addIssue({ code: 'custom', message: 'Ugyldig opskrift eller ingrediens' })
    }
    for (const [recipe, votes] of Object.entries(s.ratings || {})) {
      if (!mainIds.includes(Number(recipe)) && !s.custom?.[recipe] && !s.written?.[recipe])
        c.addIssue({ code: 'custom', message: 'Ukendt ret i vurderinger' })
      if (Object.keys(votes).some((k) => !s.people[k] || s.people[k].type === 'once'))
        c.addIssue({ code: 'custom', message: 'Ugyldig profil til vurdering' })
    }
    for (const answers of Object.values(s.attendance || {})) {
      if (Object.keys(answers).some((k) => !s.people[k] || s.people[k].type === 'once'))
        c.addIssue({ code: 'custom', message: 'Ugyldig profil til aftensmad' })
    }
    for (const entry of Object.values(s.calendar || {})) {
      if (entry.people.some((p) => !Object.hasOwn(s.people, p)))
        c.addIssue({ code: 'custom', message: 'Ukendt person i kalenderen' })
    }
    for (const [d, m] of Object.entries(s.meals)) {
      if (m.recipe >= customStart && !s.custom?.[m.recipe] && !s.written?.[m.recipe])
        c.addIssue({ code: 'custom', message: 'Opskrift mangler' })
      if (s.skipped?.[d]) c.addIssue({ code: 'custom', message: 'Dagen er sprunget over' })
      if (
        Object.keys(m.extras).some((k) => !m.people.includes(k)) ||
        !m.people.length ||
        m.people.some((p) => !s.people[p]) ||
        m.people.every((p) => m.skip.includes(p))
      )
        c.addIssue({ code: 'custom', message: 'Vælg mindst én deltager' })
      if (
        (m.left &&
          (!s.meals[plus(d, 1)]?.from || m.party || m.from || monday(d) !== monday(plus(d, 1)))) ||
        (m.from &&
          (!s.meals[plus(d, -1)]?.left || m.recipe !== s.meals[plus(d, -1)]?.recipe || m.party))
      )
        c.addIssue({ code: 'custom', message: 'Rester hænger ikke sammen' })
    }
  })
export type Data = z.infer<typeof schema>
export const recipeFor = (s: Data, id: number): Recipe =>
  recipes[id] ?? s.custom?.[id] ?? asRecipe(s, s.written![id])
export const savedRecipes = (s: Data) =>
  Object.entries(s.written || {})
    .filter(([, r]) => r.saved)
    .map(([id]) => Number(id))
export const recipeIds = (s: Data) => [
  ...mainIds,
  ...Object.keys(s.custom || {}).map(Number),
  ...savedRecipes(s),
]
export function recent(s: Data, d: string) {
  const first = plus(d, -28)
  return new Set(
    Object.entries(s.meals)
      .filter(([day]) => day >= first && day < d)
      .map(([, m]) => m.recipe),
  )
}
export function rejected(s: Data, ids: number[]) {
  const feedback = { ...s.feedback }
  for (const id of ids) feedback[id] = Math.min(8, (feedback[id] || 0) + 1)
  return feedback
}
export const roles = ['Madlavning', 'Hjælp', 'Opvask']
export const residents = (s: Data) => Object.keys(s.people).filter((k) => s.people[k].type === 'home')
export function dinner(s: Data, recipe: number): Meal {
  const people = residents(s)
  return {
    recipe,
    people,
    roles: [people[0] || '', people[1] || '', people[2] || ''],
    extras: {},
    skip: [],
    locked: false,
    prep: [],
    step: 0,
  }
}
export function emptyHousehold(people: Data['people']): Data {
  return {
    people,
    meals: {},
    pantry: {},
    bought: {},
    manual: {},
    matches: {},
    likes: {},
    suggest: {},
    settings: { store: stores[0], mode: 'I butik' },
  }
}
export function seed(now: string): Data {
  const s = emptyHousehold({
    a: profile('Far', 'home', 'Vegetar'),
    b: profile('Mor', 'home', 'Spiser kød og fisk'),
    c: profile('Datter', 'home', 'Spiser kød og fisk'),
    d: profile('Ældste datter'),
    e: profile('Ældste datters kæreste'),
    f: profile('Yngste datters kæreste'),
  })
  const dates = week(now),
    order = [1, 3, 6, 0, 2, 4, 5]
  const index = dates.indexOf(now)
  ;[order[index], order[3]] = [0, order[index]]
  dates.forEach((d, i) => (s.meals[d] = dinner(s, order[i])))
  return s
}
export function setAttendance(m: Meal, persons: string[]) {
  const people = [...new Set(persons)]
  return {
    ...m,
    people,
    roles: m.roles.map((v) => (people.includes(v) ? v : '')),
    extras: Object.fromEntries(Object.entries(m.extras).filter(([k]) => people.includes(k))),
    skip: m.skip.filter((k) => people.includes(k)),
  }
}
export function courses(m: Meal) {
  const c = m.party?.courses || {}
  return [
    ['Forret', c.Forret, 0.5],
    ['Hovedret', m, 1],
    ['Tilbehør', c.Tilbehør, 0.5],
    ['Dessert', c.Dessert, 1],
  ].flatMap(([title, course, factor]) => {
    if (!course) return []
    const { recipe, skip } = course as z.infer<typeof courseSchema>
    return [
      {
        title: String(title),
        recipe,
        people: m.people.filter((k) => !skip.includes(k)),
        factor: Number(factor),
      },
    ]
  })
}
export const allowed = (p: Person) =>
  p.diet === 'Spiser kød og fisk' ? ['fish', 'meat'] : p.diet === 'Pescetar' ? ['fish'] : []
const words = (s: string) =>
  s
    .toLowerCase()
    .split(/[,;\n]+/)
    .map((x) => x.trim())
    .filter((x) => x.length > 0)
const aliases: Record<string, string> = {
  mælk: 'laktose',
  mælkeprotein: 'mælk',
  mejeri: 'mælk',
  nød: 'nødder',
  soy: 'soja',
  hvede: 'gluten',
  cøliaki: 'gluten',
  fisk: 'laks',
  æggehvide: 'æg',
  tomater: 'tomat',
  jordnødder: 'peanut',
  jordnød: 'peanut',
  mandler: 'mandel',
  nødder: 'mandel',
  valnødder: 'valnød',
  kikært: 'kikærter',
  løg: 'løg',
}
function tags(keys: string[], s?: Data) {
  return keys
    .map((k) => {
      const food = foodFor(s ?? {}, k)
      return [k === 'coco' ? 'kokos' : food[0].split(' uden ')[0], food[4]].join(',')
    })
    .join(',')
    .toLowerCase()
}
function hits(text: string, v: string) {
  return text.includes(v) || (!!aliases[v] && text.includes(aliases[v]))
}
export function foodConflicts(keys: string[], allergy: string, s?: Data) {
  const all = tags(keys, s)
  return words(allergy).filter((v) => !['ingen', 'nej', 'ingen kendte'].includes(v) && hits(all, v))
}
export function restrictions(s: Data, m: Meal) {
  const blocks = new Set<string>(),
    unknown = new Set<string>()
  for (const c of courses(m)) {
    if (!c.people.length) blocks.add(c.title + ' mangler deltagere')
    const r = recipeFor(s, c.recipe)
    for (const k of c.people) {
      const p = s.people[k],
        extra = c.title === 'Hovedret' && m.extras[k],
        keys = [...Object.keys(r.ingredients), ...(extra ? [extra] : [])]
      if (p.diet === 'Uafklaret' || !p.allergy.trim()) unknown.add(p.name)
      if (
        (p.diet === 'Veganer' && !r.vegan) ||
        keys.some((k) => {
          const diet = foodDiet(s, k)
          return (diet === 'fish' || diet === 'meat') && !allowed(p).includes(diet)
        })
      )
        blocks.add(p.name + ' · Kost passer ikke til ' + c.title.toLowerCase())
      const conflicts = foodConflicts(keys, p.allergy, s)
      for (const v of words(p.allergy)) {
        if (['ingen', 'nej', 'ingen kendte'].includes(v)) continue
        if (conflicts.includes(v)) blocks.add(p.name + ' · ' + c.title + ' indeholder muligvis ' + v)
        else unknown.add(p.name)
      }
    }
  }
  return { blocks: [...blocks], unknown: [...unknown] }
}
export function rateRecipe(s: Data, recipe: number, person: string, value: Rating): Data {
  const ratings = { ...s.ratings }
  const votes = { ...ratings[recipe] }
  if (votes[person] === value) delete votes[person]
  else votes[person] = value
  if (Object.keys(votes).length) ratings[recipe] = votes
  else delete ratings[recipe]
  return { ...s, ratings }
}

export function votesFor(s: Data, m: Meal, recipe: number) {
  let up = 0,
    down = 0
  for (const id of m.people) {
    if (m.skip.includes(id)) continue
    const vote = s.ratings?.[recipe]?.[id]
    if (vote === 'up') up++
    if (vote === 'down') down++
  }
  return { up, down }
}

export const activeSuggestions = (s: Data) =>
  Object.entries(s.suggest).filter(([id, value]) => value.trim() && selectablePerson(s.people[id]))

export function rank(
  s: Data,
  m: Meal,
  d: string,
  goal = '',
  used: number[] = [],
  adjustment?: (recipe: number, time: number) => number,
) {
  const ppl = m.people.filter((k) => !m.skip.includes(k)).map((k) => s.people[k])
  const suggestions = activeSuggestions(s).map(([, value]) => value.trim().toLowerCase())
  const w = monday(d),
    history = recent(s, d)
  // Rotate equally suitable meals across calendar dates, including a family's very first week.
  const dayNumber = Date.parse(d) / 86400000
  return recipeIds(s)
    .filter((recipe) => !restrictions(s, { ...m, recipe }).blocks.length)
    .map((id) => {
      const r = recipeFor(s, id),
        keys = Object.keys(r.ingredients).filter((k) => !r.optional?.includes(k)),
        text = r.title.toLowerCase() + ',' + tags(keys, s)
      const { up, down } = votesFor(s, m, id)
      // A shared heart is a bookmark. Give diners' individual votes more weight.
      let score =
        Math.min(up, 2) * 9 -
        Math.min(down, 2) * 32 +
        (suggestions.some((x) => text.includes(x)) ? 9 : 0) +
        (s.likes[id] ? 8 : 0) -
        (s.feedback?.[id] || 0) * 5 +
        Math.sin(dayNumber * 3.731 + id * 7.93) -
        (history.has(id) ? 60 : 0) -
        (used.includes(id) ? 50 : 0)
      for (const p of ppl)
        score +=
          (p.confidence === 'Nybegynder' && r.quick ? 2 : 0) +
          words(p.likes).filter((t) => hits(text, t)).length * 5 -
          words(p.avoid).filter((t) => hits(text, t)).length * 12
      if (goal === 'Mindre forberedelse') score -= r.active
      if (goal === 'Gør det billigere') score += [1, 5, 11].includes(id) ? 9 : -keys.length
      if (goal === 'Brug det, vi har') score += keys.filter((k) => s.pantry[w + ':' + k] > 0).length * 6
      if (goal === 'Lav energi' && r.quick) score += 25
      const time = elapsed(s, { ...m, recipe: id })
      if (time > (m.party?.allow || 25)) score -= 15
      if (adjustment) score += adjustment(id, time)
      return { id, score }
    })
    .sort((a, b) => b.score - a.score)
    .map((v) => v.id)
}
export const quantity = (n: number, u: string) => format(n) + ' ' + u
export function portions(s: Data, p: string[]) {
  return p.reduce((n, k) => n + s.people[k].portion, 0)
}
export const storage =
  'Del rester i små, flade beholdere og sæt dem hurtigt på køl ved højst 4 °C, senest efter 2 timer. Køl ris ned inden 1 time. Spis rester inden 24 timer. Optø frostvarer tildækket i køleskab.'
const batches = (id: number, n: number) =>
  Math.max(0, Math.ceil(n / (id === 4 ? 4 : 6)) - 1) * (id === 4 ? 12 : 10)
export function elapsed(s: Data, m: Meal, next?: Meal) {
  return (
    (m.from
      ? 10
      : courses(m).reduce(
          (a, c) =>
            a +
            recipeFor(s, c.recipe).time +
            batches(
              c.recipe,
              (portions(s, c.people) + (m.left && next ? portions(s, next.people) : 0)) * c.factor,
            ),
          0,
        )) +
    (Object.keys(m.extras).length
      ? (m.from ? 2 : 0) + Math.max(0, recipeFor(s, m.recipe).active + 2 - recipeFor(s, m.recipe).time)
      : 0)
  )
}
export const extrasPrep = 'Find rene skåle og separat bestik til tilvalg'
export function details(s: Data, d: string, m: Meal = s.meals[d]) {
  const ingredients: Amounts = {},
    optional: Amounts = {},
    steps: Step[] = [],
    prep: string[] = [],
    next = s.meals[plus(d, 1)]
  let active = 0,
    portionsMain = 0
  function add(k: string, n: number) {
    ingredients[k] = (ingredients[k] || 0) + n
  }
  for (const c of courses(m)) {
    const r = recipeFor(s, c.recipe),
      main = c.title === 'Hovedret',
      n = (portions(s, c.people) + (main && m.left && next ? portions(s, next.people) : 0)) * c.factor
    if (main) portionsMain = n
    const extras: Amounts = {}
    if (main)
      for (const k of c.people) {
        const e = m.extras[k]
        if (e) {
          extras[e] = (extras[e] || 0) + 75 * s.people[k].portion
          add(e, 75 * s.people[k].portion)
        }
      }
    const start = steps.length
    if (m.from) {
      steps.push([
        'Varm resterne',
        'Brug kun korrekt nedkølede rester fra i går. Varm hele retten igennem til mindst 75 °C under omrøring. Genopvarm kun én gang.',
      ])
      active += 8
      prep.push('Tjek at resterne har stået koldt')
    } else {
      // Keep garnish quantities visible without reserving stock or buying them automatically.
      for (const [k, v] of Object.entries(r.ingredients)) {
        const amount = k === 'egg' || k === 'taco' ? Math.ceil(v * n) : v * n
        if (r.optional?.includes(k)) optional[k] = (optional[k] || 0) + amount
        else add(k, amount)
      }
      prep.push(...r.prep)
      active += r.active + batches(c.recipe, n)
      for (const [title, body, t] of r.steps)
        steps.push([
          (m.party ? c.title + ' · ' : '') + title,
          body.replace(
            /\{(\w+)\}/g,
            (_, k) =>
              quantity(
                k === 'egg' || k === 'taco' ? Math.ceil(n * r.ingredients[k]) : n * r.ingredients[k],
                foods[k][2],
              ) +
              ' ' +
              foods[k][0].toLowerCase(),
          ),
          t || undefined,
        ])
      // Include the instruction in the cooking guide even when prep is skipped.
      // Keep step numbers and timers stable for dinners already in progress.
      const drain = Object.keys(r.ingredients)
        .map((k) => drainedPulses[k])
        .filter(Boolean)
        .join(' og ')
      if (drain)
        steps[start][1] = 'Dræn væsken inden brug, og vej derefter ' + drain + '. ' + steps[start][1]
      if (m.left)
        steps.push([
          'Gem til i morgen',
          'Tag ' +
            format(portions(s, next.people)) +
            ' portioner fra med rent bestik før servering. ' +
            storage,
        ])
    }
    if (Object.keys(extras).length) {
      active += 2
      prep.push(extrasPrep)
      steps.splice(Math.max(start + 1, steps.length - 1), 0, [
        'Anret tilvalg separat',
        Object.entries(extras)
          .map(
            ([k, v]) =>
              quantity(v, 'g') +
              ' ' +
              foods[k][0].toLowerCase() +
              ' til ' +
              c.people
                .filter((p) => m.extras[p] === k)
                .map((p) => s.people[p].name)
                .join(', '),
          )
          .join('. ') + '. Brug separat bestik og skåle. Følg pakken, og hold på køl indtil servering.',
      ])
    }
  }
  return {
    ingredients,
    optional,
    steps,
    prep: [...new Set(prep)],
    active,
    time: elapsed(s, m, next),
    portionsMain,
  }
}
export function timeline(s: Data, m: Meal) {
  if (!m.party) return []
  const [h, min] = m.party.time.split(':').map(Number),
    at = h * 60 + min
  const clock = (n: number) =>
    (n < 0 ? 'Dagen før ' : n >= 1440 ? 'Næste dag ' : '') +
    String(Math.floor(((n + 1440) % 1440) / 60)).padStart(2, '0') +
    '.' +
    String((n + 1440) % 60).padStart(2, '0')
  const list = courses(m),
    starter = !!m.party.courses.Forret,
    mainAt = at + (starter ? 30 : 0)
  const rows = [
    [
      'Dagen før',
      'Tjek allergier, plads på køl og antal gryder. Optø eventuelle frostvarer i køleskab.',
    ],
    [
      'Tidligere på dagen',
      m.party.courses.Dessert
        ? 'Rør vaniljecremen og stil den tildækket på køl ved højst 4 °C.'
        : 'Dæk bordet og find serveringsfade frem.',
    ],
  ]
  const tasks = list
    .map((c) => {
      const duration = recipeFor(s, c.recipe).time + batches(c.recipe, portions(s, c.people) * c.factor)
      const end = c.title === 'Forret' ? at : c.title === 'Dessert' ? mainAt + 40 : mainAt
      return { end, duration, c }
    })
    .sort((a, b) => a.end - b.end)
  let free = Infinity
  for (const t of tasks.reverse()) {
    const start = Math.min(t.end, free) - t.duration
    free = start
    rows.splice(2, 0, [
      clock(start),
      cap(t.c.title) +
        ' · ' +
        recipeFor(s, t.c.recipe).title +
        '. ' +
        t.duration +
        ' min. Servér kl. ' +
        clock(t.end) +
        '.' +
        (start + t.duration < t.end ? ' Hold koldt eller varmt indtil servering.' : ''),
    ])
  }
  return rows
}
// Process the recorded weekly counts, purchases and reservations in date order.
// A physical count replaces the estimate. Carry confirmations can only lower it,
// so subsequent edits to an earlier plan cannot spend the same stock twice.
export function priorStock(s: Data, target: string) {
  const balances = new Map<string, { amount: number; from: string }>()
  const used = new Map<string, number>()
  // Keys sort by week first. Gaps without activity need no further processing.
  const keys = new Set<string>()
  const ingredients = new Set<string>()
  for (const rows of [s.pantry, s.bought, s.carry, s.pantryLabels])
    for (const key in rows) {
      if (key >= target || !isWeekKey(key)) continue
      keys.add(key)
      ingredients.add(key.slice(11))
    }
  if (!keys.size) return balances
  for (const d in s.meals) {
    if (d >= target) continue
    const w = monday(d)
    for (const [id, n] of Object.entries(details(s, d).ingredients)) {
      if (!ingredients.has(id)) continue
      const key = w + ':' + id
      keys.add(key)
      used.set(key, (used.get(key) || 0) + n)
    }
  }
  for (const key in s.manual)
    if (key < target && ingredients.has(key.slice(11)) && isWeekKey(key)) keys.add(key)
  for (const key of [...keys].sort()) {
    const id = key.slice(11)
    const counted = s.pantry[key]
    const cap = s.carry?.[key]
    const previous = balances.get(id)
    const food = foodFor(s, id)
    // Free-text shopping extras are not food inventory. A typed pantry
    // item with a measured amount may still be carried by its stable ID.
    const extra = s.manual[key]
    const bought =
      food && (!extra || (!extra.unspecified && extra.unit === food[2])) ? s.bought[key] || 0 : 0
    const start =
      counted ?? (s.pantryLabels?.[key] ? 0 : Math.min(previous?.amount || 0, cap ?? Infinity))
    const amount = start + bought - (used.get(key) || 0) - (extra?.amount || 0)
    if (amount < 0.00001) balances.delete(id)
    else
      balances.set(id, {
        amount,
        from:
          counted !== undefined || bought || cap !== undefined || !previous
            ? key.slice(0, 10)
            : previous.from,
      })
  }
  return balances
}

// Only reviewed quantities are available to planners and shopping clients.
export function weeklyPantry(s: Data, w: string): Data['pantry'] {
  const keys = Object.keys(s.carry || {}).filter((key) => key.startsWith(w + ':') && s.carry![key] > 0)
  if (!keys.length) return s.pantry
  const available = priorStock(s, w)
  const result = { ...s.pantry }
  for (const key of keys)
    result[key] = Math.min(s.carry![key], available.get(key.slice(11))?.amount || 0)
  return result
}

export function shopping(s: Data, w: string, filter = '', stock = weeklyPantry(s, w)) {
  const need: Record<string, Amounts> = {}
  for (const d of week(w))
    if (s.meals[d])
      for (const [k, n] of Object.entries(details(s, d).ingredients)) (need[k] ??= {})[d] = n
  for (const [key, v] of Object.entries(s.manual))
    if (key.startsWith(w + ':')) (need[key.slice(11)] ??= {}).manual = v.amount

  for (const key in s.bought)
    if (key.startsWith(w + ':') && s.bought[key] > 0) need[key.slice(11)] ??= {}
  return Object.entries(need)
    .flatMap(([k, source]) => {
      const key = w + ':' + k,
        manual = s.manual[key]
      const food = foodFor(s, k)
      if ((!food && !manual) || (filter && !source[filter])) return []
      const [name, aisle, unit, defaultPack] = manual
        ? [manual.name, manual.aisle, manual.unit, manual.pack]
        : food
      const product = s.matches[s.settings.store.replace(/[^A-Za-z0-9]/g, '') + ':' + k]
      const matchKey = s.settings.store.replace(/[^A-Za-z0-9]/g, '') + ':' + k
      const pack = product?.pack || defaultPack,
        price = product && (!product.until || product.until >= today()) ? product.price : undefined
      const total = Object.values(source).reduce((a, b) => a + b, 0),
        pantry = stock[key] || 0,
        bought = s.bought[key] || 0
      const required = Math.max(0, total - pantry),
        remaining = Math.max(0, required - bought),
        packs = Math.max(0, Math.ceil(remaining / pack - 1e-9))
      return [
        {
          key,
          k,
          name: shoppingLabel(k, name),
          aisle,
          unit,
          pack,
          matchKey,
          manual,
          source,
          total,
          required,
          remaining,
          packs,
          bought,
          pantry,
          product,
          price,
          consumption: price == null ? undefined : (total / pack) * price,
          cost: price == null ? undefined : packs * price,
        },
      ]
    })
    .sort((a, b) => a.aisle - b.aisle || a.name.localeCompare(b.name, 'da'))
}
export type Item = ReturnType<typeof shopping>[number]
export function estimate(items: Item[], d = '') {
  const priced = items.filter((v) => v.price != null)
  return {
    known: priced.length,
    complete: priced.length === items.length && items.length > 0,
    consumption: priced.reduce(
      (a, v) => a + (d ? ((v.source[d] || 0) / v.pack) * v.price! : v.consumption!),
      0,
    ),
    cost: priced.reduce((a, v) => a + v.cost!, 0),
  }
}
