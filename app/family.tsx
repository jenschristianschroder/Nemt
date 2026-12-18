import { useState } from 'react'
import { Camera, CalendarDays, ChevronRight, Plus, Repeat2, ChevronDown } from 'lucide-react'
import { type Activity, emptyEvent } from '../lib/activity'
import { day, date, monday, week, uid, type Data, recipeFor, restrictions } from '../lib/model'
import { eventsOn, eventInfo, names, timing, suggestDinner } from '../lib/calendar'
import { protectedMeal } from '../lib/planning'
import { same } from '../lib/sync'
import { WeekNav, Sheet } from './ui'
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
    <button className="dayAgenda line wide" onClick={open}>
      <CalendarDays />
      <span className="grow">
        {entries.length} {entries.length === 1 ? 'aftale' : 'aftaler'} i dag
        {entries
          .filter(([, a]) => a.dinner === 'late' || a.dinner === 'out' || a.dinner === 'ask')
          .map(([id, a]) => (
            <small key={id}>
              {a.dinner === 'late'
                ? 'Gem en portion til ' + names(s, a)
                : names(s, a) + ' · ' + (eventInfo(a) || a.title)}
            </small>
          ))}
        {changedMeal(s, d) && <small className="dinnerDiff">Tjek ændringer til middagen</small>}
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
    [adding, add] = useState<boolean | File>(false),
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
        <span>
          {total} {total === 1 ? 'aftale' : 'aftaler'}
        </span>
        <label className="whoFilter">
          <select aria-label="Vis aftaler for" value={chosen} onChange={(e) => select(e.target.value)}>
            <option value="">Alle i familien</option>
            {keys.map((k) => (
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
          const meal = s.meals[d]
          const fixed = meal && protectedMeal(meal)
          const adjustMeal = d >= now && changedMeal(s, d)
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
                    const note =
                      a.dinner === 'late'
                        ? 'Gem en portion til ' + names(s, a)
                        : eventInfo(a.dinner === 'home' ? { ...a, dinner: 'normal' } : a)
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
                            {a.title} · {names(s, a)} {a.weekly && <Repeat2 aria-label="Ugentlig" />}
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
                {adjustMeal &&
                  (fixed ? (
                    <small className="dinnerDiff">{fixed} · Tjek madplanen</small>
                  ) : (
                    <button className="planLink" onClick={() => setAdjust(d)}>
                      Tjek ændringer <ChevronRight />
                    </button>
                  ))}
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
          initialPhoto={adding instanceof File ? adding : undefined}
          close={() => add(false)}
          manual={() => open(days.includes(now) ? now : w)}
          save={commit}
        />
      )}
    </>
  )
}
