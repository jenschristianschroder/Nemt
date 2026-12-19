import { cap, toBase, uid, type Data } from './model'
import { foods, recipes } from './recipes'
import { foodFor } from './written'
import { same } from './sync'

type Label = { name: string; unit: string }
export type StockItem = Label & { id: string; freeUnit?: boolean }
export type Suggestion = { name: string; amount?: number; unit?: string; hint?: string }
export type StockEdit = StockItem & { amount?: number; add?: boolean }

const lower = (v: string) => v.trim().toLocaleLowerCase('da-DK').replace(/\s+/g, ' ')
const aliases: Record<string, string[]> = {
  milk: ['letmælk', 'sødmælk', 'minimælk', 'skummetmælk'],
  gar: ['hvidløgsfed'],
  lemon: ['citroner'],
  apple: ['æbler'],
  pear: ['pærer'],
  orange: ['appelsiner'],
  avo: ['avocadoer'],
  cuc: ['agurker'],
  car: ['gulerod'],
  potato: ['kartoffel'],
  chick: ['kikærter, drænet'],
  bean: ['sorte bønner, drænet'],
  white: ['hvide bønner'],
  lent: ['røde linser'],
  rice: ['basmatiris', 'basmati'],
  kidney: ['kidneybønner'],
  pepper: ['røde peberfrugter'],
  tomato: ['tomater'],
  curry: ['karrypulver'],
  pep: ['sort peberkorn'],
  soy: ['sojasovs'],
}
export const matchesName = (item: StockItem, query: string) =>
  [item.name, ...(Object.hasOwn(aliases, item.id) ? aliases[item.id] : [])].some((v) =>
    lower(v).includes(lower(query)),
  )

// Exact identities only. Searching for "mælk" can show both kinds, but entering it
// must never select coconut milk, nor should a plain spice match a smoked variant.
export function stockCatalog(s: Data) {
  const items: StockItem[] = Object.entries(foods).map(([id, [name, , unit]]) => ({ id, name, unit }))
  for (const [id, { name, unit }] of Object.entries(s.ownFoods || {})) items.push({ id, name, unit })
  const ids = new Set(items.map((x) => x.id))
  const fixed = new Set(
    [...Object.keys(s.manual), ...Object.keys(s.pantry).filter((k) => s.pantry[k] > 0)].map((k) =>
      k.slice(11),
    ),
  )
  const labels = Object.entries({ ...s.pantryLabels, ...s.manual })
  // Prefer existing, measured units to tentative units on presence-only labels.
  labels.sort(
    ([a], [b]) => Number(!!(s.manual[b] || s.pantry[b])) - Number(!!(s.manual[a] || s.pantry[a])),
  )
  for (const [key, { name, unit }] of labels) {
    const id = key.slice(11)
    if (!ids.has(id) && name && name.length <= 70 && unit.length <= 16) {
      ids.add(id)
      items.push({ id, name, unit, freeUnit: !fixed.has(id) })
    }
  }
  return items.sort((a, b) => a.name.localeCompare(b.name, 'da'))
}

export function matchStock(catalog: StockItem[], name: string, unit?: string) {
  const key = lower(name)
  const exact = catalog.filter((i) => lower(i.name) === key)
  if (exact.length) return exact.find((i) => i.unit === unit) ?? exact[0]
  return catalog.find((i) => Object.hasOwn(aliases, i.id) && aliases[i.id].includes(key))
}

const numbers = [
  'nul',
  'en',
  'to',
  'tre',
  'fire',
  'fem',
  'seks',
  'syv',
  'otte',
  'ni',
  'ti',
  'elleve',
  'tolv',
]
const units: Record<string, string> = {
  kilo: 'kg',
  kilogram: 'kg',
  kg: 'kg',
  gram: 'g',
  g: 'g',
  liter: 'l',
  l: 'l',
  deciliter: 'dl',
  dl: 'dl',
  milliliter: 'ml',
  ml: 'ml',
  stk: 'stk.',
  styk: 'stk.',
  stykker: 'stk.',
  fed: 'fed',
}
export function parseBatch(input: string): Suggestion[] {
  return lower(input.replace(/\r?\n/g, ';').replace(/(\d),(?=\d)/g, '$1.'))
    .replace(/^(?:vi|jeg) har (?:også )?/, '')
    .replace(/(?:\s+og\s+|[,;]+|(?<!stk)\.\s+)/g, ';')
    .split(';')
    .map((raw) => raw.trim().replace(/\.$/, ''))
    .filter(Boolean)
    .map((raw) => {
      const line = raw
        .replace(/^(?:(?:en|et) )?(?:halv[t]?|½|1\/2)(?=\s|$)/, '0.5')
        .replace(/^et /, 'en ')
      const first = line.split(' ')[0]
      const n = numbers.indexOf(first)
      const value = n >= 0 ? String(n) : line.match(/^\d+(?:\.\d+)?/)?.[0]
      if (!value) return { name: cap(raw) }
      const rest = line.slice(n >= 0 ? first.length : value.length).trim()
      const unit = rest.match(/^([a-zæøå]+)\.?\s+(.+)$/)
      if (unit && Object.hasOwn(units, unit[1])) {
        const [amount, base] = toBase(Number(value), units[unit[1]])
        return { name: cap(unit[2]), amount, unit: base }
      }
      const pack = rest.match(/^(dåse[r]?|pakke[r]?|pose[r]?|glas|flaske[r]?|karton(?:er)?) (.+)$/)
      if (pack)
        return { name: cap(pack[2] + (pack[1].startsWith('dåse') ? ' på dåse' : '')), hint: raw }
      return rest ? { name: cap(rest), amount: Number(value), unit: 'stk.' } : { name: raw }
    })
}

// Unknown units or counts (e.g. two bags of flour) need explicit confirmation in
// the ingredient's own unit. Never multiply by a default package size.
export function resolveStock(catalog: StockItem[], suggestion: Suggestion) {
  const { name, unit, amount, hint } = suggestion
  const ref = matchStock(catalog, name, unit)
  const item = ref
    ? { ...ref, unit: ref.freeUnit && unit ? unit : ref.unit }
    : { name, unit: unit || 'g', id: uid(), freeUnit: true }
  const mismatch = amount != null && unit !== item.unit
  return {
    item,
    amount: mismatch ? undefined : amount,
    hint: mismatch ? amount + ' ' + unit + ' · angiv mængde i ' + item.unit : hint,
  }
}

type Entry = { key: string; amount?: number; label?: Label }
export type UndoStock = { before: Entry[]; after: Entry[] }
const read = (s: Data, key: string): Entry => ({
  key,
  amount: s.pantry[key],
  label: s.pantryLabels?.[key],
})
const current = (s: Data, entries: Entry[]) => entries.every((v) => same(read(s, v.key), v))

function write(s: Data, entries: Entry[]): Data {
  const pantry = { ...s.pantry },
    pantryLabels = { ...s.pantryLabels }
  for (const { key, amount, label } of entries) {
    if (amount === undefined) delete pantry[key]
    else pantry[key] = amount
    if (label) pantryLabels[key] = label
    else delete pantryLabels[key]
  }
  const next = { ...s, pantry }
  if (s.pantryLabels || Object.keys(pantryLabels).length) next.pantryLabels = pantryLabels
  return next
}

export function applyStock(s: Data, opening: Data, w: string, edits: StockEdit[]) {
  const before: Entry[] = [],
    after: Entry[] = []
  const seen = new Set<string>()
  for (const edit of edits) {
    const { id, name, unit, add } = edit
    const key = w + ':' + id
    if (seen.has(key)) return { error: 'Vælg kun ' + name + ' én gang. Angiv den samlede mængde.' }
    seen.add(key)
    const old = read(opening, key)
    if (!current(s, [old]) || !same(s.manual[key], opening.manual[key]))
      return { error: 'En anden har rettet ' + name + '. Åbn lageret igen for at se ændringen.' }
    if (!name.trim() || name.length > 70 || !unit || (add && !edit.amount))
      return { error: 'Tjek navn og mængde på de valgte varer.' }
    const amount = edit.amount === undefined ? old.amount : edit.amount + (add ? old.amount || 0 : 0)
    if (amount !== undefined && (!Number.isFinite(amount) || amount < 0 || amount > 1000000))
      return { error: 'Tjek mængden af ' + name + '.' }
    const remove = edit.amount === 0
    const label = remove || (amount && foodFor(s, id)) ? undefined : { name, unit }
    const next = { key, amount: remove ? undefined : amount, label }
    if (!same(next, old)) {
      before.push(old)
      after.push(next)
    }
  }
  return { data: write(s, after), undo: { before, after } }
}
export const canUndoStock = (s: Data, undo: UndoStock) => current(s, undo.after)
export const undoStock = (s: Data, undo: UndoStock) =>
  canUndoStock(s, undo) ? write(s, undo.before) : undefined

// One week's destinations only, even when the shopping view spans two Mondays.
export function stockGroups(s: Data, w: string, catalog: StockItem[], outstanding: string[]) {
  const available = new Map(catalog.map((i) => [i.id, i]))
  function take(ids: string[], limit = Infinity) {
    const rows: StockItem[] = []
    for (const id of ids) {
      const item = available.get(id)
      if (!item) continue
      rows.push(item)
      available.delete(id)
      if (rows.length === limit) break
    }
    return rows
  }
  const saved = Object.keys({ ...s.pantryLabels, ...s.pantry })
    .filter((k) => s.pantry[k] > 0 || s.pantryLabels?.[k])
    .sort((a, b) => b.slice(0, 10).localeCompare(a.slice(0, 10)))
  const favourites = Object.entries(s.likes).flatMap(([k, liked]) =>
    !liked
      ? []
      : (s.written?.[k]?.lines.map((l) => l.key) ??
        Object.keys((recipes[Number(k)] ?? s.custom?.[k])?.ingredients || {})),
  )
  return [
    { title: 'Mangler til madplanen', items: take(outstanding) },
    {
      title: 'På lager i ugen',
      items: take(saved.filter((k) => k.startsWith(w + ':')).map((k) => k.slice(11))),
    },
    {
      title: 'Senest brugt',
      items: take(
        saved.filter((k) => k.slice(0, 10) < w).map((k) => k.slice(11)),
        6,
      ),
    },
    { title: 'Fra favoritretter', items: take(favourites, 6) },
    { title: 'Alle varer', items: [...available.values()] },
  ]
}
