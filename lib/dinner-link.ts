import { z } from 'zod'

export const dinnerDate = z.iso.date()
export function linkedDinner(search: string) {
  const values = new URLSearchParams(search).getAll('middag')
  if (values.length === 1) return dinnerDate.safeParse(values[0]).data
}
