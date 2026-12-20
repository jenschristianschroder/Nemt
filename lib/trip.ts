import { type Data, type Item, monday, plus, shopping, today } from './model'
import { period } from './planning'
import { same } from './sync'

export type Trip = { start: string; end: string; omit: string[]; manual: boolean }
export function wholeWeek(w: string): Trip {
  return { start: w, end: plus(w, 6), omit: [], manual: true }
}
export function tripWeeks(trip: Trip) {
  return [...new Set(period(trip.start, trip.end).map(monday))]
}
export function dinnersIn(s: Data, trip: Trip) {
  return period(trip.start, trip.end).filter((d) => s.meals[d] && !trip.omit.includes(d))
}

type Share = { date: string; need: number; bought: number; pantry: number; remaining: number }
type Part = { item: Item; shares: Share[]; selected: Share[]; whole: boolean }
export type TripItem = Item & { parts: Part[] }
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)

// Allocate each weekly quantity once, even when two separate outings cover
// different meals using the same product. Reserve targeted purchases first.
// Older, undated purchases and pantry stock cover dinners in date order.
function split(s: Data, item: Item, dates: Set<string>, manual: boolean, whole: boolean): Part {
  const shares = Object.entries(item.source).map(([date, need]) => ({
    date,
    need,
    bought: 0,
    pantry: 0,
    remaining: need,
  }))
  let bought = item.bought,
    pantry = item.pantry
  for (const [date, quantity] of s.purchasedFor?.[item.key] || []) {
    const row = shares.find((v) => v.date === date)
    if (!row) continue
    const n = Math.min(quantity, bought, row.remaining)
    row.bought += n
    row.remaining -= n
    bought -= n
  }
  for (const row of shares) {
    row.pantry = Math.min(row.remaining, pantry)
    pantry -= row.pantry
    row.remaining -= row.pantry
    const n = Math.min(row.remaining, bought)
    row.bought += n
    bought -= n
    row.remaining -= n
  }
  const selected = shares.filter((v) => (v.date === 'manual' ? manual : dates.has(v.date)))
  return { item, shares, selected, whole }
}

export function tripItems(s: Data, trip: Trip): TripItem[] {
  const dates = new Set(dinnersIn(s, trip))
  const groups = new Map<string, Part[]>()
  for (const w of tripWeeks(trip)) {
    const full =
      trip.manual &&
      trip.start <= w &&
      trip.end >= plus(w, 6) &&
      !trip.omit.some((d) => monday(d) === w)
    for (const item of shopping(s, w)) {
      const part = split(s, item, dates, trip.manual, full)
      if (!full && !part.selected.length) continue
      const group = groups.get(item.k) || []
      group.push(part)
      groups.set(item.k, group)
    }
  }
  // Aggregate outstanding quantities before rounding. The same pack can cover
  // Sunday's and Monday's meals. Only a reviewed surplus can cross weeks.
  return Array.from(groups.values())
    .map((parts) => {
      const first = parts[0].item
      const source: Item['source'] = {}
      for (const { selected } of parts)
        for (const { date, need } of selected) source[date] = (source[date] || 0) + need
      const total = sum(Object.values(source))
      // When a surplus moves into another selected week, count just the
      // allocated shares in earlier weeks, not a second copy of the surplus.
      const lastTransfer = parts.findLastIndex((p) => !!s.carry?.[p.item.key])
      const allocated = (kind: 'pantry' | 'bought') =>
        sum(
          parts.map((p, index) =>
            p.whole && index >= lastTransfer ? p.item[kind] : sum(p.selected.map((v) => v[kind])),
          ),
        )
      const pantry = allocated('pantry')
      const bought = allocated('bought')
      const remaining = sum(parts.flatMap((p) => p.selected.map((v) => v.remaining)))
      const required = sum(parts.flatMap((p) => p.selected.map((v) => v.need - v.pantry)))
      const packs = Math.max(0, Math.ceil(remaining / first.pack - 1e-9))
      return {
        ...first,
        parts,
        source,
        total,
        pantry,
        bought,
        required,
        remaining,
        packs,
        consumption: first.price == null ? undefined : (total / first.pack) * first.price,
        cost: first.price == null ? undefined : packs * first.price,
      }
    })
    .sort((a, b) => a.aisle - b.aisle || a.name.localeCompare(b.name, 'da'))
}

type Log = NonNullable<Data['purchaseLog']>
type Purchase = {
  key: string
  bought: number | undefined
  allocation?: [string, number][]
  history?: Log[string]
}
export type UndoPurchase = { before: Purchase[]; after: Purchase[] }
const read = (s: Data, key: string): Purchase => ({
  key,
  bought: s.bought[key],
  allocation: s.purchasedFor?.[key],
  history: s.purchaseLog?.[key],
})

// Record only new purchases, on the day the shopper checks them off. The
// selected week can be in the future. Decreases reverse the latest amounts.
function dated(s: Data, entry: Purchase, item: Item, date: string): Purchase {
  const delta = (entry.bought || 0) - (s.bought[entry.key] || 0)
  const entries = [...(s.purchaseLog?.[entry.key]?.entries || [])]
  if (delta > 0) {
    const last = entries.at(-1)
    if (last?.[0] === date) entries[entries.length - 1] = [date, last[1] + delta]
    else entries.push([date, delta])
  } else {
    let remaining = -delta
    while (remaining > 0 && entries.length) {
      const [day, n] = entries.pop()!
      if (n > remaining) entries.push([day, n - remaining])
      remaining -= n
    }
  }
  return {
    ...entry,
    history: entries.length
      ? { name: item.name, unit: item.unit, entries: entries.slice(-10) }
      : undefined,
  }
}

function write(s: Data, entries: Purchase[]): Data {
  const bought = { ...s.bought }
  const purchasedFor = { ...s.purchasedFor }
  const purchaseLog = { ...s.purchaseLog }
  for (const { key, bought: amount, allocation, history } of entries) {
    if (history) purchaseLog[key] = history
    else delete purchaseLog[key]
    if (amount === undefined) delete bought[key]
    else bought[key] = amount
    if (allocation?.length) purchasedFor[key] = allocation
    else delete purchasedFor[key]
  }
  // Keep the shared snapshot bounded. Preserve the most recent check-offs.
  const keys = Object.keys(purchaseLog)
  if (keys.length > 900) {
    const last = (key: string) => purchaseLog[key].entries.at(-1)?.[0] || ''
    for (const key of keys.sort((a, b) => last(b).localeCompare(last(a))).slice(900))
      delete purchaseLog[key]
  }
  return {
    ...s,
    bought,
    purchaseLog,
    ...(s.purchasedFor || Object.keys(purchasedFor).length ? { purchasedFor } : {}),
  }
}

export function canUndo(s: Data, undo: UndoPurchase) {
  return undo.after.every((entry) => same(read(s, entry.key), entry))
}

export function undoPurchase(s: Data, undo: UndoPurchase) {
  return canUndo(s, undo) ? write(s, undo.before) : undefined
}

// A manual edit sets the total for this week. Keep reservations for existing
// purchases, then use an increase for the dinners selected in the editor.
function weeklyPurchase(s: Data, part: Part, amount: number): Purchase {
  const { item, whole, shares, selected } = part
  const key = item.key
  if (whole)
    return {
      key,
      bought: amount,
      allocation: amount >= item.bought ? s.purchasedFor?.[key] : undefined,
    }
  let available = amount
  const allocations = new Map<string, number>()
  function reserve(row: Share, n: number) {
    const take = Math.min(available, n)
    if (take > 0) allocations.set(row.date, (allocations.get(row.date) || 0) + take)
    available -= take
  }
  for (const row of shares) reserve(row, row.bought)
  for (const row of selected) reserve(row, row.remaining)
  return { key, bought: amount, allocation: [...allocations] }
}

export function setWeeklyPurchase(s: Data, part: Part, amount: number, date = today()): Data {
  if (amount === part.item.bought) return s
  return write(s, [dated(s, weeklyPurchase(s, part, amount), part.item, date)])
}

export function checkItem(s: Data, v: TripItem, date = today()) {
  const after: Purchase[] = []
  // Put the unused part of a shared pack in the last week that needs it.
  let extra = Math.max(0, v.packs * v.pack - v.remaining)
  for (const part of [...v.parts].reverse()) {
    const { item, whole, shares, selected } = part
    const key = item.key
    if (v.packs) {
      const missing = sum(selected.map((x) => x.remaining))
      if (!missing) continue
      const bought = item.bought + missing + extra
      extra = 0
      after.push(dated(s, weeklyPurchase(s, part, bought), item, date))
    } else {
      if (!whole && !selected.some((x) => x.bought)) continue
      const allocation = shares
        .filter((x) => !selected.includes(x) && x.bought > 0)
        .map((x): [string, number] => [x.date, x.bought])
      after.push(dated(s, { key, bought: sum(allocation.map(([, n]) => n)), allocation }, item, date))
    }
  }
  const before = after.map(({ key }) => read(s, key))
  const data = write(s, after)
  return { data, undo: { before, after: after.map(({ key }) => read(data, key)) } }
}
