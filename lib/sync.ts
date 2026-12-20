import { schema, type Data } from './model'
export const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  const x = a as Record<string, unknown>,
    y = b as typeof x
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => same(x[k], y[k]))
}
// Merge disjoint edits. Arrays are atomic. Keep overlapping edits for manual resolution.
export function reconcile(base: Data, local: Data, remote: Data) {
  let conflict = false
  function merge(a: unknown, b: unknown, c: unknown): unknown {
    if (same(b, c) || same(a, c)) return b
    if (same(a, b)) return c
    if ([a, b, c].every((x) => x && typeof x === 'object' && !Array.isArray(x))) {
      const [x, y, z] = [a, b, c] as Record<string, unknown>[]
      return Object.fromEntries(
        [...new Set([...Object.keys(x), ...Object.keys(y), ...Object.keys(z)])]
          .map((k) => [k, merge(x[k], y[k], z[k])])
          .filter((v) => v[1] !== undefined),
      )
    }
    conflict = true
    return b
  }
  // Merge by date or recipe even when upgrading older household snapshots.
  const normalize = (s: Data) => ({
    ...s,
    // Merge the first answers for a day or recipe per person, even on older snapshots.
    ...Object.fromEntries(
      (['attendance', 'ratings'] as const)
        .filter((key) => base[key] || local[key] || remote[key])
        .map((key) => [
          key,
          Object.fromEntries(
            Object.keys({ ...base[key], ...local[key], ...remote[key] }).map((id) => [
              id,
              s[key]?.[id] || {},
            ]),
          ),
        ]),
    ),
    ...Object.fromEntries(
      (
        [
          'skipped',
          'custom',
          'written',
          'ownFoods',
          'feedback',
          'calendar',
          'purchasedFor',
          'pantryLabels',
          'carry',
          'purchaseLog',
          'dismissed',
        ] as const
      )
        .filter((k) => base[k] || local[k] || remote[k])
        .map((k) => [k, s[k] || {}]),
    ),
  })
  // Do not attach another cook's timer, prep or diners to a different recipe.
  // Keeping local edits after a conflict must also reject the other half of
  // an incoming swap, otherwise both days could end up with the same dish.
  const incoming = { ...remote.meals }
  for (const [date, before] of Object.entries(base.meals)) {
    const mine = local.meals[date],
      theirs = remote.meals[date]
    if (mine?.recipe === theirs?.recipe || same(before, mine) || same(before, theirs)) continue
    conflict = true
    incoming[date] = before
    if (!theirs || theirs.recipe === before.recipe) continue
    for (const [other, meal] of Object.entries(base.meals)) {
      if (meal.recipe === theirs.recipe && remote.meals[other]?.recipe === before.recipe)
        incoming[other] = meal
    }
  }
  // Keep the amount, reservations and dated check-offs together on conflict.
  const bought = { ...remote.bought }
  const reservations = { ...base.purchasedFor, ...local.purchasedFor, ...remote.purchasedFor }
  const purchasedFor = { ...remote.purchasedFor }
  const purchaseLog = { ...remote.purchaseLog }
  for (const key of Object.keys({
    ...reservations,
    ...base.purchaseLog,
    ...local.purchaseLog,
    ...purchaseLog,
  })) {
    const pair = (s: Data) => [s.bought[key], s.purchasedFor?.[key], s.purchaseLog?.[key]]
    if (
      same(pair(base), pair(local)) ||
      same(pair(base), pair(remote)) ||
      same(pair(local), pair(remote))
    )
      continue
    conflict = true
    if (local.bought[key] === undefined) delete bought[key]
    else bought[key] = local.bought[key]
    if (local.purchasedFor?.[key]) purchasedFor[key] = local.purchasedFor[key]
    else delete purchasedFor[key]
    if (local.purchaseLog?.[key]) purchaseLog[key] = local.purchaseLog[key]
    else delete purchaseLog[key]
  }
  const result = schema.safeParse(
    same(base, local)
      ? remote
      : merge(
          normalize(base),
          normalize(local),
          normalize({
            ...remote,
            meals: incoming,
            bought,
            ...(remote.purchaseLog || Object.keys(purchaseLog).length ? { purchaseLog } : {}),
            ...(Object.keys(reservations).length ? { purchasedFor } : {}),
          }),
        ),
  )
  return { data: result.success ? result.data : local, conflict: conflict || !result.success }
}
