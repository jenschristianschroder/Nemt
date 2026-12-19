import { z } from 'zod'
import { dinnerDate } from './dinner-link'
import { maxDays, period } from './planning'
import type { Trip } from './trip'

export const shoppingRange = z
  .strictObject({
    start: dinnerDate.describe('Første dag i Danmark, YYYY-MM-DD'),
    end: dinnerDate.describe('Sidste dag i Danmark, inklusive, YYYY-MM-DD'),
  })
  .refine(({ start, end }) => period(start, end).length > 0, {
    message: 'Vælg en sammenhængende periode på 1–' + maxDays + ' dage.',
  })

export type ShoppingRange = z.infer<typeof shoppingRange>

export function plannedTrip({ start, end }: ShoppingRange): Trip {
  return { start, end, omit: [], manual: false }
}

export function shoppingPath({ start, end, manual }: ShoppingRange & { manual?: boolean }) {
  return '/?indkoeb=' + start + '&til=' + end + (manual ? '&ekstra=1' : '')
}

export function linkedShopping(search: string) {
  const params = new URLSearchParams(search)
  const starts = params.getAll('indkoeb'),
    ends = params.getAll('til')
  if (starts.length !== 1 || ends.length !== 1 || params.has('middag') || params.has('goma')) return
  const range = shoppingRange.safeParse({ start: starts[0], end: ends[0] })
  if (range.success) return { ...plannedTrip(range.data), manual: params.get('ekstra') === '1' }
}
