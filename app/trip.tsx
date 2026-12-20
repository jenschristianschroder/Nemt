import { useState } from 'react'
import { z } from 'zod'
import { type Data, day, monday, plus, recipeFor, today } from '../lib/model'
import { maxDays, period } from '../lib/planning'
import { photo } from '../lib/recipes'
import { type Trip, dinnersIn, tripWeeks } from '../lib/trip'
import { DateField, shortDate, tick } from './ui'

const stored = z.object({
  start: z.iso.date(),
  end: z.iso.date(),
  omit: z.array(z.iso.date()).max(maxDays),
  manual: z.boolean(),
})

// Only the date selection belongs to this tab. The household owns all purchases.
export function useShoppingTrip(id: string, handle: string, linked?: Trip) {
  const key = 'nemt-shopping:' + id + ':' + handle
  const [trip, set] = useState<Trip | undefined>(() => {
    if (linked) return linked
    try {
      const cached = JSON.parse(sessionStorage.getItem(key) || 'null')
      if (cached?.day !== today()) return
      const value = stored.parse(cached.trip)
      if (period(value.start, value.end).length) return value
    } catch {
      return
    }
  })
  function remember(value?: Trip) {
    set(value)
    try {
      if (value) sessionStorage.setItem(key, JSON.stringify({ day: today(), trip: value }))
      else sessionStorage.removeItem(key)
    } catch {
      /* The in-memory selection still works when storage is disabled. */
    }
  }
  return [trip, remember] as const
}

export const dinnerCount = (n: number) => (n === 1 ? '1 middag' : n + ' middage')
export function tripLabel({ start, end }: Pick<Trip, 'start' | 'end'>) {
  const label = (d: string) =>
    shortDate(d) +
    (start.slice(0, 4) !== end.slice(0, 4) || d.slice(0, 4) !== today().slice(0, 4)
      ? ' ' + d.slice(0, 4)
      : '')
  return start === end ? label(start) : label(start) + ' – ' + label(end)
}
export function TripPicker({
  s,
  initial,
  apply,
}: {
  s: Data
  initial: Trip
  apply: (v: Trip) => void
}) {
  const [draft, set] = useState(initial)
  const { start, end, omit, manual } = draft
  const now = today()
  const dates = period(start, end)
  const meals = dates.filter((d) => s.meals[d])
  const selected = dinnersIn(s, draft)
  const all = selected.length === meals.length
  const weeks = tripWeeks(draft)
  const extras = Object.entries(s.manual).filter(
    ([key, v]) => v.amount > 0 && weeks.includes(key.slice(0, 10)),
  )
  function range(a: string, b: string) {
    set({ ...draft, start: a, end: b, omit: omit.filter((d) => a <= d && d <= b) })
  }
  const shortcuts = [
    ['Denne uge', monday(now), plus(monday(now), 6)],
    ['7 dage fra i dag', now, plus(now, 6)],
    ['Næste uge', plus(monday(now), 7), plus(monday(now), 13)],
  ]
  return (
    <>
      <div className="datePair">
        <DateField
          label="Fra"
          value={start}
          change={(d) => range(d, d.length === 10 && (!end || d > end) ? plus(d, 6) : end)}
        />
        <DateField label="Til og med" value={end} change={(d) => range(start, d)} />
      </div>
      <div className="tripShortcuts">
        {shortcuts.map(([title, a, b]) => (
          <button key={title} onClick={() => set({ ...draft, start: a, end: b, omit: [] })}>
            {title}
          </button>
        ))}
      </div>
      {!dates.length ? (
        <p role="alert" className="warn">
          Vælg en periode på 1–{maxDays} dage.
        </p>
      ) : (
        <>
          <div className="spread tripHeading">
            <b>
              {selected.length} af {dinnerCount(meals.length)}
            </b>
            {!!meals.length && (
              <button className="planLink" onClick={() => set({ ...draft, omit: all ? meals : [] })}>
                {all ? 'Fravælg alle' : 'Vælg alle'}
              </button>
            )}
          </div>
          {dates.map((d) => {
            const m = s.meals[d]
            const chosen = selected.includes(d)
            const label = day(d) + ' ' + shortDate(d)
            if (!m)
              return (
                <div key={d} className="row tripEmpty">
                  <small>{label}</small>
                  <small>Ingen middag</small>
                </div>
              )
            return (
              <button
                key={d}
                className="row wide tripMeal"
                aria-pressed={chosen}
                onClick={() =>
                  set({ ...draft, omit: chosen ? [...omit, d] : omit.filter((x) => x !== d) })
                }
              >
                <img className="thumb" src={photo(m.recipe)} alt="" />
                <span className="grow">
                  <small>
                    {label} · {m.people.length} pers.
                  </small>
                  {recipeFor(s, m.recipe).title}
                  {m.party && <small>Hele selskabsmenuen</small>}
                  {m.left && <small>Også til {day(plus(d, 1)).toLowerCase()}</small>}
                  {m.from && (
                    <small>Rester · hovedretten købes til {day(plus(d, -1)).toLowerCase()}</small>
                  )}
                </span>
                {tick(chosen)}
              </button>
            )
          })}
          {!!extras.length && (
            <button
              className="spread wide tripExtras"
              aria-pressed={manual}
              onClick={() => set({ ...draft, manual: !manual })}
            >
              <span className="grow">
                Ekstra varer {weeks.length === 1 ? 'fra ugen' : 'fra de valgte uger'}
                <small>{[...new Set(extras.map(([, v]) => v.name))].join(', ')}</small>
              </span>
              {tick(manual)}
            </button>
          )}
          <p>Kun du ser dit valg. Når du krydser varer af, kan hele familien se det.</p>
        </>
      )}
      <div className="planFooter">
        <button
          className="primary wide"
          disabled={!selected.length && !(manual && extras.length)}
          onClick={() => apply(draft)}
        >
          Vis indkøb{selected.length ? ' · ' + dinnerCount(selected.length) : ''}
        </button>
      </div>
    </>
  )
}
