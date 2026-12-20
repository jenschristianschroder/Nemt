import { useState } from 'react'
import { Camera, CalendarDays, ChevronRight, Plus, Repeat2, ChevronDown } from 'lucide-react'
import { type Activity, emptyEvent } from '../lib/activity'
import { day, date, monday, week, uid, type Data } from '../lib/model'
import { eventsOn, eventInfo, names, timing } from '../lib/calendar'
import { MyReply, ReviewLink, replySummary } from './attendance'
import { same } from '../lib/sync'
import { WeekNav, Sheet } from './ui'
import { ActivityEditor } from './activity-editor'
import { ImportPlans } from './import-plans'

function dinnerNote(s: Data, d: string, a: Activity, overview = false) {
  const people = a.people.filter((id) => !s.attendance?.[d]?.[id])
  if (!people.length) return ''
  const who = names(s, { ...a, people })
  if (a.dinner === 'late') return 'Gem en portion til ' + who
  const note = eventInfo(a.dinner === 'home' ? { ...a, dinner: 'normal' } : a)
  if (overview) return a.dinner === 'out' || a.dinner === 'ask' ? who + ' · ' + (note || a.title) : ''
  return note && people.length !== a.people.length ? who + ' · ' + note : note
}

export function Agenda({
  s,
  d,
  me,
  open,
}: {
  s: Data
  d: string
  me: string
  open: (mine: boolean) => void
}) {
  const entries = eventsOn(s, d)
  const mine = me ? entries.filter(([, a]) => a.people.includes(me)) : []
  const answers = replySummary(s, d, '', me)
  if (!entries.length && !answers) return null
  return (
    <button className="dayAgenda line wide" onClick={() => open(!!mine.length)}>
      <CalendarDays />
      <span className="grow">
        {mine.length
          ? 'Mine planer'
          : entries.length
            ? entries.length + (entries.length === 1 ? ' aftale' : ' aftaler')
            : 'Familiens svar'}
        {mine.slice(0, 2).map(([id, a]) => (
          <small key={id}>
            {a.start && a.start.replace(':', '.') + ' · '}
            {a.title}
          </small>
        ))}
        {mine.length > 2 && <small>+ {mine.length - 2} flere</small>}
        {entries.map(([id, a]) => {
          const note = dinnerNote(s, d, a, true)
          return note && <small key={'note-' + id}>{note}</small>
        })}
        {answers && <small>{answers}</small>}
      </span>
      <ChevronRight />
    </button>
  )
}
type Edit = { id?: string; event: Activity; occurrence?: string }
export function Family({
  s,
  me,
  filter,
  select,
  review,
  w,
  now,
  setWeek,
  save,
  plan,
  ai,
  tell,
}: {
  s: Data
  me: string
  filter: string
  select: (id: string) => void
  review: (d: string) => void
  w: string
  now: string
  setWeek: (d: string) => void
  save: (v: Data) => boolean
  plan: () => void
  ai: boolean
  tell: (v: string) => void
}) {
  const [adding, add] = useState<boolean | File>(false),
    [editor, edit] = useState<Edit>(),
    [error, show] = useState('')
  const days = week(w)
  const all = days.map((d) => eventsOn(s, d))
  const keys = Object.keys(s.people).filter(
    (k) =>
      k === me ||
      s.people[k].type === 'home' ||
      days.some((d) => s.attendance?.[d]?.[k]) ||
      all.some((entries) => entries.some(([, a]) => a.people.includes(k))),
  )
  const chosen = keys.includes(filter) && s.people[filter].type !== 'archived' ? filter : ''
  const mine = !!me && chosen === me
  const open = (date: string) => {
    add(false)
    show('')
    edit({ event: emptyEvent(date, chosen || me ? [chosen || me] : []) })
  }
  function commit(data: Data, d: string, count: number) {
    if (!save(data)) return false
    add(false)
    edit(undefined)
    show('')
    if (count && !days.includes(d)) setWeek(monday(d))
    if (count && chosen && !eventsOn(data, d).some(([, a]) => a.people.includes(chosen))) select('')
    tell(count ? (count === 1 ? 'Plan gemt' : 'Gemt · ' + count + ' planer') : 'Plan slettet')
    return true
  }
  function update(single: boolean, event?: Activity, guests: Data['people'] = {}) {
    if (!editor) return
    const calendar = { ...s.calendar }
    const { id, occurrence, event: before } = editor
    if (id && !same(before, calendar[id])) return show('Planen er ændret. Luk og åbn den igen.')
    if (id) {
      if (single && occurrence)
        calendar[id] = { ...before, exceptions: [...(before.exceptions || []), occurrence] }
      else delete calendar[id]
    }
    if (event) calendar[id && !single ? id : uid()] = event
    if (
      !commit({ ...s, calendar, people: { ...s.people, ...guests } }, event?.date || w, event ? 1 : 0)
    )
      show('Kunne ikke gemme planen. Tjek oplysningerne.')
  }
  const visible = all.map((entries) => entries.filter(([, a]) => !chosen || a.people.includes(chosen)))
  const total = visible.flat().length
  return (
    <>
      <div className="pageTitle spread">
        <h1>Familie</h1>
        <WeekNav w={w} change={setWeek} current={monday(now)} />
        <div className="barActions">
          <button className="primary addPlans" onClick={() => add(true)}>
            <Plus /> Tilføj aftale
          </button>
          {ai && (
            <label className="outline photoShortcut">
              <Camera /> Fra foto
              <input
                type="file"
                accept="image/*,application/pdf"
                aria-label="Fra foto"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) add(file)
                  e.target.value = ''
                }}
              />
            </label>
          )}
        </div>
      </div>
      <div className="weekTools spread">
        {me ? (
          <div className="calendarScope" role="group" aria-label="Kalendervisning">
            <button aria-pressed={!chosen} onClick={() => select('')}>
              Hele familien
            </button>
            <button aria-pressed={mine} onClick={() => select(me)}>
              Mine planer
            </button>
          </div>
        ) : (
          <span>
            {total} {total === 1 ? 'aftale' : 'aftaler'}
          </span>
        )}
        <label className={'whoFilter' + (me ? ' otherPeople' : '')}>
          <select
            aria-label="Vis aftaler for"
            value={mine ? '' : chosen}
            onChange={(e) => select(e.target.value)}
          >
            <option value="" disabled={!!me}>
              {me ? 'Andre' : 'Alle i familien'}
            </option>
            {keys
              .filter((k) => k !== me && s.people[k].type !== 'archived')
              .map((k) => (
                <option key={k} value={k}>
                  {s.people[k].name}
                </option>
              ))}
          </select>
          <ChevronDown />
        </label>
      </div>
      <section className="calendarWeek" aria-label="Ugens planer">
        {days.map((d, i) => {
          const entries = visible[i]
          const answers = replySummary(s, d, chosen, mine && d >= now ? me : '')
          return (
            <section className={'familyDay' + (d === now ? ' today' : '')} key={d} aria-label={day(d)}>
              <button
                className="familyDate"
                aria-label={'Tilføj plan ' + day(d).toLowerCase()}
                onClick={() => open(d)}
              >
                <span>{day(d).slice(0, 3)}.</span>
                <b aria-current={d === now ? 'date' : undefined}>{Number(d.slice(-2))}</b>
              </button>
              <div className="dayActivities">
                {entries.length ? (
                  entries.map(([id, a]) => {
                    const note = dinnerNote(s, d, a)
                    return (
                      <button
                        className="activity"
                        key={id}
                        onClick={() => {
                          show('')
                          edit({ id, event: a, occurrence: d })
                        }}
                      >
                        <span>
                          {a.start && <time title={timing(a)}>{a.start.replace(':', '.')}</time>}
                          <span>
                            {a.title}
                            {(!mine || a.people.length > 1) && ' · ' + names(s, a)}{' '}
                            {a.weekly && <Repeat2 aria-label="Ugentlig" />}
                          </span>
                        </span>
                        {note && <small>{note}</small>}
                      </button>
                    )
                  })
                ) : (
                  <button className="dayEmpty" onClick={() => open(d)}>
                    Ingen aftaler
                  </button>
                )}
                {answers && <small className="dayReplies">{answers}</small>}
                {mine && d >= now && <MyReply compact s={s} d={d} me={me} save={save} />}
                {d >= now &&
                  (!chosen ||
                    s.meals[d]?.people.includes(chosen) ||
                    s.attendance?.[d]?.[chosen] ||
                    entries.length > 0) && <ReviewLink s={s} d={d} review={review} />}
              </div>
            </section>
          )
        })}
      </section>
      <button className="row wide familyPlan" onClick={plan}>
        Planlæg aftensmad
        <span className="grow" />
        <ChevronRight />
      </button>
      {editor && (
        <Sheet title={editor.id ? 'Ret plan' : 'Ny plan'} back={() => edit(undefined)}>
          <ActivityEditor
            s={s}
            initial={editor.event}
            occurrence={editor.occurrence}
            onSave={(a, guests, single) => update(single, a, guests)}
            onDelete={editor.id ? (single) => update(single) : undefined}
          />
          {error && (
            <p role="alert" className="warn">
              {error}
            </p>
          )}
        </Sheet>
      )}
      {adding && (
        <ImportPlans
          s={s}
          w={w}
          ai={ai}
          filter={chosen}
          initialPhoto={adding instanceof File ? adding : undefined}
          close={() => add(false)}
          manual={() => open(days.includes(now) ? now : w)}
          save={commit}
        />
      )}
    </>
  )
}
