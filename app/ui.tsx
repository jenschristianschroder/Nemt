import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  CalendarDays,
  X,
  ChevronLeft,
  Check,
  Minus,
  Plus,
  ChevronRight,
  Leaf,
  TriangleAlert,
} from 'lucide-react'
import { type Data, type Meal, restrictions, day, date, plus } from '../lib/model'
export function Avatar({ id, name }: { id: string; name: string }) {
  const col = ['#f5d6be', '#d5e6d9', '#f9e3ac', '#e0def4', '#f8c7b9', '#d9e7ea'][id.charCodeAt(0) % 6]
  if (!['a', 'b', 'c'].includes(id))
    return (
      <span className="avatar" style={{ background: col }}>
        {name[0]?.toUpperCase()}
      </span>
    )
  const father = id === 'a',
    mother = id === 'b',
    hair = father ? '#574033' : mother ? '#713d29' : '#c77d33',
    skin = mother ? '#ffcbac' : '#f9c29d'
  return (
    <svg viewBox="0 0 64 64" className="avatar" aria-hidden="true">
      <circle cx="32" cy="32" r="32" fill={father ? '#f6dcc0' : mother ? '#f6ccc2' : '#d7e6cc'} />
      {!father && <path d="M12 47C18 40 7 11 31 10S48 38 53 46Q39 60 12 47" fill={hair} />}
      {mother && <circle cx="37" cy="11" r="9" fill={hair} />}
      <path
        d="M10 55Q17 44 31 45Q48 44 54 55Q32 74 10 55"
        fill={father ? '#366c60' : mother ? '#bf583c' : '#f7f1dc'}
      />
      <path fill={skin} d="M27 40v8q5 7 10 0v-8M18 28q-6-3-3 5l4 2M45 28q7-3 4 5l-4 2" />
      <rect x="18" y="15" rx="14" width="28" height="31" fill={skin} />
      <path
        fill={hair}
        d={
          father
            ? 'M18 30Q11 19 19 15Q21 8 41 11Q51 11 46 29L41 20Q27 24 21 21Z'
            : mother
              ? 'M17 33C15 4 51 3 47 32Q39 25 36 18Q29 25 18 26Z'
              : 'M16 32C11 9 44 2 47 22L47 33L42 25L40 19L37 25L21 23Z'
        }
      />
      {father && <path fill={hair} d="M18 33L25 39Q32 35 39 39L46 33Q45 48 32 48T18 33" />}
      <g fill="#382726">
        <ellipse cx="26" cy="30" rx="1.25" ry="1.7" />
        <ellipse cx="38" cy="30" rx="1.25" ry="1.7" />
      </g>
      <path
        d="M29 39Q32 42 35 39"
        stroke={father ? '#fff' : '#9a4438'}
        strokeWidth="1.5"
        strokeLinecap="round"
        fill="none"
      />
      {father && (
        <g stroke="#31382f" fill="none" strokeWidth="1.5">
          <rect x="20" y="26" width="10" height="8" rx="3" />
          <rect x="34" y="26" width="10" height="8" rx="3" />
          <path d="M30 29h4" />
        </g>
      )}
    </svg>
  )
}
export function Sheet({
  title,
  back,
  children,
  prev = false,
}: {
  title: string
  back: () => void
  children: ReactNode
  prev?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      aria-label={title}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        back()
      }}
      onClick={(e) => {
        if (e.target === ref.current) back()
      }}
    >
      <div className="sheet">
        <div className="sheetHead spread">
          <h2>{title}</h2>
          <button className="icon subtle" aria-label={prev ? 'Tilbage' : 'Luk'} onClick={back}>
            {prev ? <ChevronLeft /> : <X />}
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export const tick = (v: boolean, round = false) => (
  <span className={'tick ' + (v ? 'checked ' : '') + (round ? 'round' : '')}>
    {v && <Check size={16} strokeWidth={3} />}
  </span>
)
export function Notices({ s, m, full = false }: { s: Data; m: Meal; full?: boolean }) {
  const { blocks, unknown } = restrictions(s, m)
  return (
    <>
      {blocks.map((x) => (
        <p key={x} className="warn">
          <TriangleAlert />
          {x}
        </p>
      ))}
      {unknown.length > 0 && <p className="hint">Tjek kost og allergier med {unknown.join(', ')}.</p>}
      {full && (
        <small>
          Læs altid varedeklarationer, også for spor, saucer og tilvalg. Opskrifterne er ikke en
          allergigaranti. Brug separat udstyr ved behov.
        </small>
      )}
    </>
  )
}
export const shortDate = (d: string) => date(d, { day: 'numeric', month: 'short' })
export function DateField({
  label,
  value,
  change,
}: {
  label: string
  value: string
  change: (value: string) => void
}) {
  return (
    <label className="planDate">
      <CalendarDays />
      <span>{label}</span>
      <b>{value && value.length === 10 ? shortDate(value) + ' ' + value.slice(0, 4) : 'Vælg dato'}</b>
      <input type="date" aria-label={label} value={value} onChange={(e) => change(e.target.value)} />
    </label>
  )
}

export function WeekNav({
  w,
  change,
  current,
}: {
  w: string
  change: (d: string) => void
  current?: string
}) {
  const end = plus(w, 6)
  const label = (
    <b>
      {w.slice(5, 7) === end.slice(5, 7) ? Number(w.slice(-2)) + '.' : date(w)} – {date(end)}
    </b>
  )
  return (
    <div className="weekNav">
      <button aria-label="Forrige uge" className="icon" onClick={() => change(plus(w, -7))}>
        <ChevronLeft />
      </button>
      {current && current !== w ? (
        <button className="backToWeek" title="Gå til denne uge" onClick={() => change(current)}>
          {label}
          <small>Til denne uge</small>
        </button>
      ) : (
        label
      )}
      <button aria-label="Næste uge" className="icon" onClick={() => change(plus(w, 7))}>
        <ChevronRight />
      </button>
    </div>
  )
}
export function Num({
  title,
  value,
  onChange,
  min = 0,
  max = 1000000,
  unit = '',
}: {
  title: string
  value: number
  onChange: (v: number) => void
  min?: number
  max?: number
  unit?: string
}) {
  return (
    <label>
      {title} {unit && '(' + unit + ')'}
      <input
        type="number"
        step="any"
        min={min}
        max={max}
        inputMode="decimal"
        value={value || ''}
        placeholder="0"
        onChange={(e) => onChange(Math.max(0, Number(e.target.value)))}
      />
    </label>
  )
}
export function Question({
  data,
  m,
  action = 'Spørg om retten',
}: {
  data: Data
  m: Meal
  action?: string
}) {
  const [q, set] = useState(''),
    [reply, say] = useState('')
  return (
    <details>
      <summary>
        <Leaf />
        {action}
      </summary>
      <p>Forslag fra OpenAI. Kontrollér selv ingredienser og allergener.</p>
      <input
        aria-label="Spørgsmål"
        maxLength={240}
        placeholder="Hvad kan jeg bruge i stedet?"
        value={q}
        onChange={(e) => set(e.target.value)}
      />
      <button
        className="outline wide"
        disabled={!q.trim() || reply === 'Tænker …'}
        onClick={async () => {
          say('Tænker …')
          try {
            const { chef } = await import('../lib/clientChef')
            say((await chef(data, [m], q, 'advice')).answer)
          } catch {
            say('AI er ikke tilgængelig. Brug den gemte opskrift.')
          }
        }}
      >
        Spørg
      </button>
      <p>{reply}</p>
    </details>
  )
}
