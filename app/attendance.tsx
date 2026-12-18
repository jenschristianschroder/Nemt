import { useMemo, useState } from 'react'
import { Bell, ChevronRight, ChefHat, Clock3, House, MapPin, ChevronDown } from 'lucide-react'
import {
  type Data,
  type Reply,
  type Meal,
  roles,
  day,
  date,
  details,
  monday,
  plus,
  quantity,
  recipeFor,
  shopping,
  format,
  restrictions,
} from '../lib/model'
import { answerDinner, replies } from '../lib/attendance'
import { actions, pendingDinners } from '../lib/dinner-review'
import { changedMeal } from '../lib/calendar'
import { protectedMeal } from '../lib/planning'
import { same } from '../lib/sync'
import { Notices } from './ui'

type DayProps = { s: Data; d: string }
type ReplyProps = DayProps & {
  me: string
  save: (v: Data) => boolean
}

const icons = { home: House, out: MapPin, late: Clock3, cook: ChefHat }
const options = Object.keys(replies) as Reply[]

export function MyReply({ s, d, me, save, compact = false }: ReplyProps & { compact?: boolean }) {
  const value = s.attendance?.[d]?.[me]
  function answer(next: Reply | '') {
    save(answerDinner(s, d, me, next))
  }
  if (compact)
    return (
      <label className={'calendarReply' + (value ? '' : ' unanswered')}>
        <select
          aria-label={'Dit svar ' + day(d).toLowerCase() + ' ' + date(d)}
          value={value || ''}
          onChange={(e) => answer(e.target.value as Reply | '')}
        >
          <option value="">{value ? 'Fjern svar' : 'Dit svar'}</option>
          {options.map((key) => (
            <option value={key} key={key}>
              {replies[key].label}
            </option>
          ))}
        </select>
        <ChevronDown />
      </label>
    )
  return (
    <div className="quickReply" role="group" aria-label="Dit svar til aftensmad">
      <div className="spread">
        <b>Dit svar</b>
        <small aria-live="polite">
          {value === 'cook'
            ? 'Du spiser med og tilbyder at lave mad'
            : value === 'late'
              ? 'Vi regner en portion med til dig'
              : value
                ? 'Tryk igen for at fjerne'
                : 'Del med familien'}
        </small>
      </div>
      <div className="replyChoices">
        {options.map((key) => {
          const Icon = icons[key]
          return (
            <button
              key={key}
              aria-label={replies[key].label}
              aria-pressed={key === value}
              onClick={() => answer(value === key ? '' : key)}
            >
              <Icon />
              {replies[key].short}
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function replySummary(s: Data, d: string, filter = '', exclude = '') {
  return Object.entries(s.attendance?.[d] || {})
    .filter(([id]) => id !== exclude && (!filter || filter === id))
    .map(([id, answer]) =>
      answer === 'late'
        ? 'Gem en portion til ' + s.people[id].name
        : s.people[id].name + ' ' + replies[answer].summary,
    )
    .join(' · ')
}

export function DinnerAlerts({
  s,
  d,
  now,
  show,
}: DayProps & {
  now: string
  show: (date: string, panel: 'meal' | 'adjust' | 'roles') => void
}) {
  const pending = useMemo(
    () => (d < now ? [] : pendingDinners(s, d, d === now ? plus(d, 6) : d)),
    [s, d, now],
  )
  if (!pending.length) return null
  const row = ({ date: dt, needs }: (typeof pending)[number]) => {
    const meal = s.meals[dt]
    const fixed = protectedMeal(meal)
    const panel = fixed ? 'meal' : changedMeal(s, dt) ? 'adjust' : 'roles'
    const when = dt === d ? 'Tjek ændringer' : day(dt)
    return (
      <button
        key={dt}
        className="line wide"
        aria-label={dt === d ? 'Tjek ændringer' : 'Tjek ændringer ' + when}
        aria-describedby={'change-' + dt}
        onClick={() => show(dt, panel)}
      >
        <Bell />
        <span className="grow" id={'change-' + dt}>
          <b>
            {when}
            {dt !== d && ' · ' + recipeFor(s, meal.recipe).title}
          </b>
          <small>{[fixed, ...needs.map((k) => actions[k])].filter(Boolean).join(' · ')}</small>
        </span>
        <ChevronRight />
      </button>
    )
  }
  return (
    <aside className="dinnerAlerts" aria-live="polite" aria-label="Tjek madplanen">
      {row(pending[0])}
      {pending.length > 1 && (
        <details>
          <summary>
            {pending.length === 2 ? '1 middag mere' : pending.length - 1 + ' middage mere'}
          </summary>
          {pending.slice(1).map(row)}
        </details>
      )}
    </aside>
  )
}

export function ReviewLink({ s, d, review }: DayProps & { review: (date: string) => void }) {
  const change = changedMeal(s, d)
  if (!change) return null
  const fixed = protectedMeal(s.meals[d])
  if (fixed) return <small className="dinnerDiff">{fixed} · Tjek madplanen</small>
  return (
    <button className="planLink reviewLink" onClick={() => review(d)}>
      Tjek ændringer <ChevronRight />
    </button>
  )
}

export function ShoppingChanges({
  s,
  d,
  next,
  label = 'Indkøb',
}: DayProps & { next: Data; label?: string }) {
  const w = monday(d)
  const items = (data: Data) => new Map(shopping(data, w).map((item) => [item.key, item]))
  const before = items(s)
  const after = items(next)
  const rows = new Map([...before, ...after])
  const changes = Array.from(rows.values()).flatMap((item) => {
    const from = before.get(item.key)?.packs || 0
    const to = after.get(item.key)?.packs || 0
    if (from === to) return []
    return (
      <div key={item.key} className="row spread">
        <span className="grow">{item.name}</span>
        <span>
          {quantity(from * item.pack, item.unit)} → {quantity(to * item.pack, item.unit)}
        </span>
      </div>
    )
  })
  const from = details(s, d).portionsMain
  const to = next.meals[d] ? details(next, d).portionsMain : 0
  return (
    <div className="replyShopping">
      <strong>{label}</strong>
      {from !== to && (
        <small>
          {format(from)} → {format(to)} portioner
        </small>
      )}
      {changes.length ? (
        <details>
          <summary>{changes.length === 1 ? '1 vare ændres' : changes.length + ' varer ændres'}</summary>
          {changes}
        </details>
      ) : (
        <small>Samme mængder at købe som før.</small>
      )}
    </div>
  )
}

export function ReviewDinner({
  s,
  d,
  save,
  close,
  remove,
}: DayProps & {
  save: (v: Data) => void
  close: () => void
  remove: () => void
}) {
  const [before] = useState(s)
  const meal = s.meals[d]
  const suggestion = changedMeal(s, d)
  if (
    !suggestion ||
    protectedMeal(meal) ||
    !same(before.meals[d], meal) ||
    !same(changedMeal(before, d), suggestion)
  )
    return <p role="alert">Madplanen er ændret. Luk og tjek dagen igen.</p>
  const next = suggestion.meal
  const after: Data = { ...s, meals: { ...s.meals, [d]: next } }
  if (suggestion.allOut) delete after.meals[d]
  const summary = (label: string, entry: Meal) => (
    <p>
      <strong>{label}</strong> · {entry.people.map((k) => s.people[k].name).join(', ')}
      {roles.map(
        (name, i) =>
          (i === 0 || (!suggestion.allOut && meal.roles[i] !== next.roles[i])) && (
            <small key={name}>
              {name} · {s.people[entry.roles[i]]?.name || 'Aftales senere'}
            </small>
          ),
      )}
    </p>
  )
  const answers = replySummary(s, d)
  return (
    <>
      <b>{recipeFor(s, meal.recipe).title}</b>
      {answers && <small>{answers}</small>}
      {summary('Gemt', meal)}
      {suggestion.allOut ? (
        <p>Ingen spiser hjemme. Vil du fjerne middagen?</p>
      ) : (
        summary('Forslag', next)
      )}
      <ShoppingChanges s={s} d={d} next={after} />
      {!suggestion.allOut && <Notices s={s} m={next} />}
      {suggestion.allOut ? (
        <button className="primary" onClick={remove}>
          Gå til fjernelse af middag
        </button>
      ) : (
        <button
          className="primary"
          disabled={!!restrictions(s, next).blocks.length}
          onClick={() => save(after)}
        >
          Opdatér deltagere og opgaver
        </button>
      )}
      <button className="outline" onClick={close}>
        Behold som nu
      </button>
    </>
  )
}
