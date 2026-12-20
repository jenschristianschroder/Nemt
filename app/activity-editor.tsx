import { useState } from 'react'
import { Check, Repeat2, Trash2, UserPlus } from 'lucide-react'
import {
  type Activity,
  activity,
  dinnerLabels,
  cookLabels,
  sharingLabels,
  redact,
} from '../lib/activity'
import { day, date, profile, residents, selectablePerson, uid, type Data } from '../lib/model'
import { Avatar, tick } from './ui'

export function PersonChoices({
  s,
  value,
  change,
  optional = false,
}: {
  s: Data
  value: string[]
  change: (v: string[]) => void
  optional?: boolean
}) {
  const home = residents(s)
  const all = home.length === value.length && home.every((k) => value.includes(k))
  return (
    <div className="familyChoices">
      <button aria-pressed={all} onClick={() => change(all ? [] : home)}>
        Alle hjemmeboende
      </button>
      {Object.entries(s.people)
        .filter(([k, p]) => selectablePerson(p) || value.includes(k))
        .map(([k, p]) => (
          <button
            key={k}
            aria-pressed={value.includes(k)}
            onClick={() => change(value.includes(k) ? value.filter((id) => id !== k) : [...value, k])}
          >
            <Avatar id={k} name={p.name} />
            {p.name}
          </button>
        ))}
      {optional && !!value.length && <button onClick={() => change([])}>Ryd valg</button>}
    </div>
  )
}

const quick = [
  ['Hjemme', 'Spiser hjemme', 'home'],
  ['Spiser ude', 'Spiser ude', 'out'],
  ['Kommer sent', 'Kommer sent', 'late'],
  ['Overnatning', 'Overnatning ude', 'out'],
] as const
export function ActivityEditor({
  s,
  initial,
  onSave,
  onDelete,
  occurrence,
  review = false,
}: {
  s: Data
  initial: Activity
  onSave: (e: Activity, guests: Data['people'], single: boolean) => void
  onDelete?: (single: boolean) => void
  occurrence?: string
  review?: boolean
}) {
  const [a, set] = useState(initial)
  const [confirm, ask] = useState(false)
  const [error, show] = useState('')
  const [guest, name] = useState(''),
    [newGuest, adding] = useState(false),
    [guests, stage] = useState<Data['people']>({})
  const [single, once] = useState(false)
  const patch = (v: Partial<Activity>) => {
    set({ ...a, ...v })
    show('')
  }
  const options = (labels: Record<string, string>) =>
    Object.entries(labels).map(([value, label]) => (
      <option value={value} key={value}>
        {label}
      </option>
    ))
  function save() {
    const e = redact(a)
    if (!e.people.length) return show('Vælg mindst én person.')
    if (!e.title) return show('Giv planen en titel.')
    if (e.sharing === 'dinner' && e.dinner === 'normal' && e.cook === 'auto')
      return show('Angiv aftensmad eller madlavning.')
    if (!activity.safeParse(e).success)
      return show('Tjek dato, start- og sluttid samt længden på felterne.')
    onSave(e, Object.fromEntries(Object.entries(guests).filter(([k]) => e.people.includes(k))), single)
  }
  return (
    <div className="eventEditor">
      {initial.weekly && occurrence && (
        <div className="familyChoices">
          {[false, true].map((one) => (
            <button
              key={String(one)}
              aria-pressed={single === one}
              onClick={() => {
                once(one)
                patch({
                  weekly: !one,
                  date: one ? occurrence : initial.date,
                  end: one ? occurrence : initial.end,
                  source: one ? undefined : initial.source,
                })
              }}
            >
              {one ? 'Kun ' + date(occurrence) : 'Hele serien'}
            </button>
          ))}
        </div>
      )}
      {!onDelete && !review && (
        <div className="familyChoices quickPlans">
          {quick.map(([label, title, dinner]) => (
            <button
              key={label}
              onClick={() => patch({ title, dinner, cook: dinner === 'home' ? 'auto' : 'no' })}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {a.sharing === 'full' && (
        <label>
          Aktivitet
          <input
            placeholder="Fx fodbold eller fødselsdag"
            value={a.title}
            maxLength={100}
            onChange={(e) => patch({ title: e.target.value })}
          />
        </label>
      )}
      <div className="spread">
        <b>Hvem?</b>
        {!review && (
          <button className="planLink" onClick={() => adding(!newGuest)}>
            <UserPlus />
            Gæst
          </button>
        )}
      </div>
      <PersonChoices
        s={{ ...s, people: { ...s.people, ...guests } }}
        value={a.people}
        change={(people) => patch({ people })}
      />
      {newGuest && (
        <div className="line">
          <input
            placeholder="Gæstens navn"
            value={guest}
            maxLength={52}
            onChange={(e) => name(e.target.value)}
          />
          <button
            className="planLink"
            disabled={!guest.trim()}
            onClick={() => {
              const id = uid()
              stage({ ...guests, [id]: profile(guest.trim(), 'once') })
              name('')
              adding(false)
              patch({ people: [...a.people, id], dinner: 'home' })
            }}
          >
            Tilføj
          </button>
        </div>
      )}
      <div className="familyPair">
        <label>
          Dato
          <input
            type="date"
            value={a.date}
            onChange={(e) => {
              const date = e.target.value
              patch({ date, end: a.weekly || a.date === a.end || a.end < date ? date : a.end })
            }}
          />
        </label>
        {a.weekly ? (
          <label>
            Gentag til
            <input
              type="date"
              min={a.date}
              value={a.until || ''}
              onChange={(e) => patch({ until: e.target.value || undefined })}
            />
          </label>
        ) : (
          <label>
            Slutdato
            <input
              type="date"
              min={a.date}
              value={a.end}
              onChange={(e) => patch({ end: e.target.value })}
            />
          </label>
        )}
      </div>
      {a.sharing !== 'dinner' && (
        <div className="familyPair">
          <label>
            Fra
            <input type="time" value={a.start} onChange={(e) => patch({ start: e.target.value })} />
          </label>
          <label>
            Til
            <input type="time" value={a.finish} onChange={(e) => patch({ finish: e.target.value })} />
          </label>
        </div>
      )}
      {!single && (
        <button
          className="line repeatChoice"
          aria-pressed={a.weekly}
          onClick={() => patch({ weekly: !a.weekly, end: a.date })}
        >
          {tick(a.weekly)}
          <Repeat2 />
          Gentag hver uge{' '}
          {a.date && Number.isFinite(Date.parse(a.date)) && '· ' + day(a.date).toLowerCase()}
        </button>
      )}
      <div className="familyPair">
        <label>
          Aftensmad
          <select
            value={a.dinner}
            onChange={(e) => patch({ dinner: e.target.value as Activity['dinner'] })}
          >
            {options(dinnerLabels)}
          </select>
        </label>
        <label>
          Madlavning
          <select value={a.cook} onChange={(e) => patch({ cook: e.target.value as Activity['cook'] })}>
            {options(cookLabels)}
          </select>
        </label>
      </div>
      {a.sharing === 'full' && (
        <details open={!!initial.notes || !!initial.location}>
          <summary>Sted og noter</summary>
          <label>
            Sted
            <input
              value={a.location}
              maxLength={150}
              onChange={(e) => patch({ location: e.target.value })}
            />
          </label>
          <label>
            Noter
            <textarea
              value={a.notes}
              maxLength={400}
              onChange={(e) => patch({ notes: e.target.value })}
            />
          </label>
        </details>
      )}
      <label>
        Del med familien
        <select
          value={a.sharing}
          onChange={(e) => patch({ sharing: e.target.value as Activity['sharing'] })}
        >
          {options(sharingLabels)}
        </select>
      </label>
      <small>
        {a.sharing === 'full'
          ? 'Alle i husstanden kan se og redigere planen.'
          : a.sharing === 'busy'
            ? 'Titel, sted og noter gemmes ikke. Familien ser tid og madvalg.'
            : 'Kun personer, datoer og madvalg gemmes.'}
      </small>
      {onDelete &&
        (confirm ? (
          <div className="spread">
            <button className="planLink" onClick={() => ask(false)}>
              Fortryd
            </button>
            <button className="planLink warn" onClick={() => onDelete(single)}>
              Ja, slet {single ? 'denne gang' : initial.weekly ? 'hele serien' : 'planen'}
            </button>
          </div>
        ) : (
          <button className="planLink warn" onClick={() => ask(true)}>
            <Trash2 />
            Slet {single ? 'denne gang' : initial.weekly ? 'hele serien' : 'plan'}
          </button>
        ))}
      {error && (
        <p role="alert" className="warn">
          {error}
        </p>
      )}
      <button className="primary sticky" onClick={save}>
        <Check />
        {review ? 'Godkend ændringer' : 'Gem plan'}
      </button>
    </div>
  )
}
