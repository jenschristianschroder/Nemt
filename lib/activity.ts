import { z } from 'zod'

export const dinnerLabels = {
  normal: 'Som normalt',
  home: 'Spiser hjemme',
  out: 'Spiser ude',
  late: 'Spiser sent',
  ask: 'Uafklaret',
}
export const cookLabels = { auto: 'Automatisk', yes: 'Kan lave mad', no: 'Kan ikke lave mad' }
export const sharingLabels = { full: 'Alle detaljer', busy: 'Vis som optaget', dinner: 'Kun aftensmad' }
const clock = z.union([z.literal(''), z.iso.time({ precision: -1 })])
export const activity = z
  .object({
    title: z.string().trim().min(1).max(100),
    location: z.string().max(150),
    notes: z.string().max(400),
    people: z
      .array(z.string().regex(/^[a-z0-9-]{1,60}$/))
      .min(1)
      .max(60)
      .refine((v) => new Set(v).size === v.length),
    date: z.iso.date(),
    end: z.iso.date(),
    start: clock,
    finish: clock,
    weekly: z.boolean(),
    until: z.iso.date().optional(),
    exceptions: z.array(z.iso.date()).optional(),
    dinner: z.enum(['normal', 'home', 'out', 'late', 'ask']),
    cook: z.enum(['auto', 'yes', 'no']),
    sharing: z.enum(['full', 'busy', 'dinner']),
    source: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
  })
  .refine(
    (e) =>
      e.end >= e.date &&
      (!e.weekly || e.end === e.date) &&
      (!e.until || (e.weekly && e.until >= e.date)) &&
      (!e.finish || (e.start && (e.date !== e.end || e.finish > e.start))) &&
      (e.sharing === 'full' ||
        (!e.location &&
          !e.notes &&
          (e.sharing === 'busy'
            ? e.title === 'Optaget'
            : !e.start &&
              !e.finish &&
              e.title === dinnerLabels[e.dinner] &&
              (e.dinner !== 'normal' || e.cook !== 'auto')))),
  )
export type Activity = z.infer<typeof activity>
export const emptyEvent = (date: string, people: string[] = []): Activity => ({
  title: '',
  location: '',
  notes: '',
  people,
  date,
  end: date,
  start: '',
  finish: '',
  weekly: false,
  dinner: 'normal',
  cook: 'auto',
  sharing: 'full',
})
// Redact before writing to the shared household, including local pending saves.
export function redact(e: Activity): Activity {
  const a = {
    ...e,
    title: e.title.trim(),
    location: e.location.trim(),
    notes: e.notes.trim(),
    people: [...new Set(e.people)],
  }
  if (!a.weekly) {
    delete a.until
    delete a.exceptions
  }
  if (a.sharing === 'full') return a
  a.notes = a.location = ''
  if (a.sharing === 'busy') return { ...a, title: 'Optaget' }
  return { ...a, title: dinnerLabels[a.dinner], start: '', finish: '' }
}
