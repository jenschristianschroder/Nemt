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
  // Older household snapshots have no skipped-day map. Merge new skips by date.
  const normalize = (s: Data) => (s.skipped ? s : { ...s, skipped: {} })
  const result = schema.safeParse(
    base.skipped || local.skipped || remote.skipped
      ? merge(normalize(base), normalize(local), normalize(remote))
      : merge(base, local, remote),
  )
  return { data: result.success ? result.data : local, conflict: conflict || !result.success }
}
