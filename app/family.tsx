import { useState } from 'react'
import { CalendarCheck, ChevronRight, Plus, Repeat2, Sparkles, Utensils, Users } from 'lucide-react'
import { type Activity, emptyEvent } from '../lib/activity'
import { day, date, monday, week, uid, type Data, dinner, recipeFor, restrictions } from '../lib/model'
import { eventsOn, eventInfo, names, timing, suggestDinner } from '../lib/calendar'
import { planDay, protectedMeal } from '../lib/planning'
import { same } from '../lib/sync'
import { Avatar, WeekNav, Sheet } from './ui'
import { ActivityEditor } from './activity-editor'
import { ImportPlans } from './import-plans'

function changedMeal(s: Data, d: string) {
  const meal = s.meals[d]
  if (!meal || !eventsOn(s, d).length) return
  const proposal = suggestDinner(s, d, meal)!
  return proposal.allOut || !same(proposal.meal, meal) ? proposal : undefined
}
export function Agenda({ s, d, open }: { s: Data; d: string; open: () => void }) {
  const entries = eventsOn(s, d)
  if (!entries.length) return null
  return (
    <button className="dayAgenda line" onClick={open}>
      <Users />
      <span className="grow">
        Familiens dag
        {entries.map(([k, a]) => (
          <small key={k}>
            {[timing(a), names(s, a), a.title, eventInfo(a)].filter(Boolean).join(' · ')}
          </small>
        ))}
        {changedMeal(s, d) && (
          <small className="dinnerDiff">Madplan og kalender er forskellige · Tjek aftensmad</small>
        )}
      </span>
      <ChevronRight />
    </button>
  )
}
type Edit = { id?: string; event: Activity; occurrence?: string }
export function Family({
  s,
  w,
  now,
  setWeek,
  save,
  plan,
  ai,
  tell,
}: {
  s: Data
  w: string
  now: string
  setWeek: (d: string) => void
  save: (v: Data) => boolean
  plan: () => void
  ai: boolean
  tell: (v: string) => void
}) {
  const [filter, select] = useState(''),
    [adding, add] = useState(false),
    [editor, edit] = useState<Edit>(),
    [error, show] = useState('')
  const [adjust, setAdjust] = useState('')
  const days = week(w)
  const all = days.map((d) => eventsOn(s, d))
  const keys = Object.keys(s.people).filter(
    (k) =>
      s.people[k].type === 'home' ||
      all.some((entries) => entries.some(([, a]) => a.people.includes(k))),
  )
  const chosen = keys.includes(filter) ? filter : ''
  const open = (date: string) => {
    add(false)
    show('')
    edit({ event: emptyEvent(date, chosen ? [chosen] : []) })
  }
  function commit(data: Data, d: string, count: number) {
    if (!save(data)) return false
    add(false)
    edit(undefined)
    show('')
    if (count && !days.includes(d)) setWeek(monday(d))
    if (count) select('')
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
  return (
    <>
      <div className="pageTitle spread">
        <h1>Familie</h1>
        <WeekNav w={w} change={setWeek} current={monday(now)} />
        <button className="primary addPlans" onClick={() => add(true)}>
          <Plus />
          Tilføj planer
        </button>
      </div>
      <div className="familyChoices filters">
        <button aria-pressed={!chosen} onClick={() => select('')}>
          <Users />
          Alle
        </button>
        {keys.map((k) => (
          <button key={k} aria-pressed={chosen === k} onClick={() => select(chosen === k ? '' : k)}>
            <Avatar id={k} name={s.people[k].name} />
            {s.people[k].name}
          </button>
        ))}
      </div>
      <div className="familyLayout">
        <section className="card familyWeek" aria-label="Ugens planer">
          {days.map((d, i) => {
            const entries = all[i].filter(([, a]) => !chosen || a.people.includes(chosen))
            return (
              <section
                className={'familyDay' + (d === now ? ' today' : '')}
                key={d}
                aria-label={day(d)}
              >
                <div className="familyDate">
                  <b>{day(d)}</b>
                  <small>
                    {date(d, { day: 'numeric', month: 'short' })}
                    {d === now ? ' · I dag' : ''}
                  </small>
                </div>
                <div className="dayActivities">
                  {entries.length ? (
                    entries.map(([id, a]) => (
                      <button
                        className={'activity color' + (a.people[0].charCodeAt(0) % 5)}
                        key={id}
                        onClick={() => {
                          show('')
                          edit({ id, event: a, occurrence: d })
                        }}
                      >
                        <span>
                          {a.start && <strong>{timing(a)} </strong>}
                          {a.title}
                          {a.weekly && <Repeat2 aria-label="Ugentlig" />}
                        </span>
                        <small>
                          {[
                            names(s, a),
                            a.location,
                            a.end !== a.date && date(a.date) + ' – ' + date(a.end),
                            eventInfo(a),
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </small>
                      </button>
                    ))
                  ) : (
                    <button className="dayEmpty" onClick={() => open(d)}>
                      Ingen planer
                    </button>
                  )}
                </div>
                <button
                  className="icon subtle"
                  aria-label={'Tilføj plan ' + day(d).toLowerCase()}
                  onClick={() => open(d)}
                >
                  <Plus />
                </button>
              </section>
            )
          })}
        </section>
        <aside className="familyDinner card">
          <h2 className="line">
            <Utensils />
            Aftensmad
          </h2>
          <p>Forslag for hele familien. Du kan rette dagene, før du gemmer madplanen.</p>
          {days.map((d) => {
            const m = s.meals[d]
            const hints = suggestDinner(s, d, m || dinner(s, 0))
            const fixed = m && protectedMeal(m)
            const next = planDay(s, d)
            return (
              <div className="dinnerCount" key={d}>
                <div className="spread">
                  <b>{day(d)}</b>
                  <span>
                    {next.mode === 'skip' ? 'Ingen middag' : next.meal.people.length + ' til bords'}
                  </span>
                </div>
                {changedMeal(s, d) && (
                  <small className="dinnerDiff">
                    Gemt madplan · {m.people.length} til bords
                    {fixed ? ' · Tjek den beskyttede ret' : ''}
                  </small>
                )}
                {fixed ? (
                  <small>
                    <CalendarCheck /> {recipeFor(s, m.recipe).title} · {fixed}
                  </small>
                ) : hints?.notes.length ? (
                  <small>{hints.notes.join(' · ')}</small>
                ) : null}
                {!fixed && d >= now && changedMeal(s, d) && (
                  <button className="planLink" onClick={() => setAdjust(d)}>
                    Tjek ændringer
                    <ChevronRight />
                  </button>
                )}
              </div>
            )
          })}
          <button className="primary wide" onClick={plan}>
            <Sparkles />
            Planlæg aftensmad
          </button>
        </aside>
      </div>
      {adjust && (
        <Sheet title={day(adjust) + ' ' + date(adjust)} back={() => setAdjust('')}>
          {(() => {
            const meal = s.meals[adjust],
              suggestion = changedMeal(s, adjust)
            if (!suggestion || protectedMeal(meal)) return <p>Madplanen er ændret. Tjek den igen.</p>
            const next = suggestion.meal
            const blocked = restrictions(s, next).blocks
            return (
              <>
                <b>{recipeFor(s, meal.recipe).title}</b>
                <p>Gemt · {meal.people.map((k) => s.people[k].name).join(', ')}</p>
                {suggestion.allOut ? (
                  <p>
                    Ingen spiser hjemme ifølge kalenderen. Du kan springe dagen over i Planlæg
                    aftensmad.
                  </p>
                ) : (
                  <>
                    <p>
                      Forslag · {next.people.map((k) => s.people[k].name).join(', ')}
                      <br />
                      Madlavning · {s.people[next.roles[0]]?.name || 'Aftales senere'}
                    </p>
                    <small>Du beholder retten. Indkøbslisten følger det nye antal portioner.</small>
                    {blocked.length ? (
                      <p className="warn">{blocked.join(' · ')}</p>
                    ) : (
                      <button
                        className="primary"
                        onClick={() => {
                          if (save({ ...s, meals: { ...s.meals, [adjust]: next } })) {
                            setAdjust('')
                            tell('Madplanen er opdateret')
                          }
                        }}
                      >
                        Opdatér deltagere og opgaver
                      </button>
                    )}
                  </>
                )}
                <button className="outline" onClick={() => setAdjust('')}>
                  Behold som nu
                </button>
              </>
            )
          })()}
        </Sheet>
      )}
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
          close={() => add(false)}
          manual={() => open(days.includes(now) ? now : w)}
          save={commit}
        />
      )}
    </>
  )
}
