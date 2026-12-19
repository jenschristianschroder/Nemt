import { z } from 'zod'
import { type Data, type Item, today, toBase, uid } from './model'
import { foodFor } from './written'

export const units = [
  'stk.',
  'pk.',
  'poser',
  'ruller',
  'flasker',
  'dåser',
  'g',
  'kg',
  'ml',
  'dl',
  'l',
  'fed',
] as const
export const extra = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1)
    .max(70)
    .regex(/^[^\p{Cc}]+$/u),
  amount: z.number().min(0.01).max(1000).optional(),
  unit: z.enum(units).optional(),
})
export const extras = z.array(extra).min(1).max(40)
export type Extra = z.infer<typeof extra>
const normal = (name: string) => name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('da-DK')
const aliases: Record<string, Extra['unit']> = {
  stk: 'stk.',
  styk: 'stk.',
  stykker: 'stk.',
  pk: 'pk.',
  pakke: 'pk.',
  pakker: 'pk.',
  pak: 'pk.',
  pose: 'poser',
  rulle: 'ruller',
  flaske: 'flasker',
  dåse: 'dåser',
  liter: 'l',
  kilo: 'kg',
  gram: 'g',
}
const numbers = ['nul', 'en', 'to', 'tre', 'fire', 'fem', 'seks', 'syv', 'otte', 'ni', 'ti']
export function parseLine(text: string): Extra {
  const line = text.trim().replace(/^[-•]\s+/, '')
  const match = /^(\d+(?:[,.]\d+)?|en|én|et|ét|to|tre|fire|fem|seks|syv|otte|ni|ti)\s+(.+)$/iu.exec(
    line,
  )
  if (!match) return { name: line }
  const count = normal(match[1]).replace('é', 'e')
  const amount =
    count === 'et'
      ? 1
      : numbers.includes(count)
        ? numbers.indexOf(count)
        : Number(count.replace(',', '.'))
  const rest = match[2].trim()
  const parts = /^(\S+)\s+(.+)$/.exec(rest)
  if (parts) {
    const token = normal(parts[1]).replace(/\.$/, '')
    const unit = Object.hasOwn(aliases, token) ? aliases[token] : units.find((v) => v === token)
    if (unit) return { name: parts[2], amount, unit }
  }
  return { name: rest, amount }
}
export const parseLines = (text: string) =>
  text
    .split(/[\n;]+/)
    .filter((v) => v.trim())
    .map(parseLine)
export const describeExtra = (v: Extra) =>
  v.amount == null
    ? v.name
    : String(v.amount).replace('.', ',') + ' ' + (v.unit || 'stk.') + ' ' + v.name

// Free text stays independent of recipe and pantry keys. Combine like items
// in the selected week without changing an existing product or price match.
export function addExtras(s: Data, week: string, rows: Extra[]): Data {
  const manual = { ...s.manual }
  for (const row of extras.parse(rows)) {
    const [amount, unit] = toBase(row.amount ?? 1, row.unit ?? 'stk.')
    const existing = Object.keys(manual).find(
      (k) =>
        k.startsWith(week + ':') &&
        !foodFor(s, k.slice(11)) &&
        normal(manual[k].name) === normal(row.name) &&
        manual[k].unit === unit,
    )
    const key = existing || week + ':' + uid()
    const prior = manual[key]
    const total = amount + (prior?.amount || 0)
    if (total > 1000000) throw Error('Mængden er for stor.')
    manual[key] = {
      name: prior?.name || row.name,
      amount: total,
      unit,
      aisle: prior?.aisle ?? 5,
      pack: prior?.pack ?? (unit === 'g' || unit === 'ml' ? amount : 1),
      ...(!prior && row.amount == null ? { unspecified: true as const } : {}),
    }
  }
  return { ...s, manual }
}

export type Suggestion = { key: string; name: string; last: string; days: number }
export function suggestions(s: Data, items: Item[], now = today()): Suggestion[] {
  const listed = new Set(items.map((v) => normal(v.name)))
  const groups = new Map<string, Map<string, { key: string; name: string }>>()
  for (const [key, { name, entries }] of Object.entries(s.purchaseLog || {})) {
    const id = normal(name)
    if (!id || listed.has(id) || name.length > 70) continue
    const dates = groups.get(id) || new Map()
    for (const [date] of entries) if (date <= now) dates.set(date, { key, name })
    groups.set(id, dates)
  }
  const out: Suggestion[] = []
  const distance = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86400000
  for (const dates of groups.values()) {
    if (dates.size < 3) continue
    const recent = [...dates.keys()].sort().slice(-5)
    const last = recent.at(-1)!
    const { key, name } = dates.get(last)!
    if (s.dismissed?.[key] === last) continue
    const intervals = recent.slice(1).map((d, i) => distance(recent[i], d))
    const period = distance(recent[0], last) / intervals.length
    if (intervals.some((n) => Math.abs(n - period) > Math.max(1, period * 0.25))) continue
    const days = distance(last, now)
    if (
      days >= period - Math.min(7, Math.floor(period * 0.2)) &&
      days <= period + Math.max(1, period * 0.25)
    )
      out.push({ name, key, last, days })
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'da')).slice(0, 3)
}
export function dismiss(s: Data, v: Suggestion): Data {
  return { ...s, dismissed: { ...s.dismissed, [v.key]: v.last } }
}
