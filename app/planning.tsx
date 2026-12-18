import { reasonFor } from '../lib/suggestions'
import { suggestDinner } from '../lib/calendar'
import { Fragment, useRef, useState } from 'react'
import {
  ArrowRight,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  PenLine,
  Clock3,
  Heart,
  LockKeyhole,
  LockKeyholeOpen,
  Plus,
  RefreshCw,
  Shuffle,
  Sparkles,
  Users,
} from 'lucide-react'
import {
  date,
  day,
  elapsed,
  monday,
  plus,
  profile,
  rejected,
  recipeFor,
  residents,
  restrictions,
  uid,
  dinner,
  type Data,
  type Person,
} from '../lib/model'
import {
  applyPlan,
  leftoverOption,
  maxDays,
  newRecipe,
  period,
  planChanged,
  planDay,
  propose,
  protectedMeal,
  withDiners,
  type Plan,
  type PlanDay,
} from '../lib/planning'
import { chef } from '../lib/clientChef'
import { RecipePicker } from './recipe-picker'
import { photo } from '../lib/recipes'
import { Avatar, tick } from './ui'
import { ProfileForm } from './settings'

const shortDate = (d: string) => date(d, { day: 'numeric', month: 'short' })
const rangeLabel = (days: string[]) =>
  days.length === 1 ? shortDate(days[0]) : shortDate(days[0]) + ' – ' + shortDate(days.at(-1)!)
const countLabel = (n: number) => (n === 1 ? '1 middag' : n + ' middage')

function DateField({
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

function Faces({ people, selected }: { people: Data['people']; selected: string[] }) {
  return (
    <span className="planFaces" aria-hidden="true">
      {selected.slice(0, 4).map((k) => (
        <Avatar key={k} id={k} name={people[k].name} />
      ))}
      {selected.length > 4 && <span className="avatar">+{selected.length - 4}</span>}
    </span>
  )
}

function DinerPicker({
  s,
  selected,
  bulk,
  done,
  cancel,
  add,
}: {
  s: Data
  selected: string[]
  bulk: boolean
  done: (people: string[]) => void
  cancel: () => void
  add: (key: string, person: Person) => void
}) {
  const [picked, pick] = useState(selected)
  const [available, setAvailable] = useState(selected)
  const [adding, setAdding] = useState(false)
  const toggle = (id: string) =>
    pick(picked.includes(id) ? picked.filter((k) => k !== id) : [...picked, id])
  return (
    <div className="dinerPicker">
      {adding ? (
        <>
          <button className="planLink" onClick={() => setAdding(false)}>
            <ChevronLeft />
            Tilbage til deltagere
          </button>
          <ProfileForm
            initial={profile('', 'once')}
            submit={(person) => {
              const key = uid()
              add(key, person)
              setAvailable([...available, key])
              pick([...picked, key])
              setAdding(false)
            }}
          />
        </>
      ) : (
        <>
          {bulk && <small>Gælder alle valgte dage. Du kan bagefter ændre én dag ad gangen.</small>}
          {(['home', 'guest'] as const).map((type) => (
            <div key={type}>
              <b>{type === 'home' ? 'Husstand' : 'Gæster'}</b>
              <div className="dinerChoices">
                {Object.entries(s.people)
                  .filter(
                    ([id, p]) =>
                      p.type === type ||
                      (type === 'guest' && p.type === 'once' && available.includes(id)),
                  )
                  .map(([id, p]) => (
                    <button
                      key={id}
                      aria-label={p.name}
                      aria-pressed={picked.includes(id)}
                      onClick={() => toggle(id)}
                    >
                      <Avatar id={id} name={p.name} />
                      <span>{p.name}</span>
                      {picked.includes(id) ? <Check /> : <Plus />}
                    </button>
                  ))}
                {type === 'guest' && (
                  <button className="planAdd" onClick={() => setAdding(true)}>
                    <Plus />
                    Ny gæst
                  </button>
                )}
              </div>
            </div>
          ))}
          <div className="spread">
            <button className="planLink" onClick={cancel}>
              Annuller
            </button>
            <button className="planDone" disabled={!picked.length} onClick={() => done(picked)}>
              <Check />
              {bulk ? 'Brug på alle valgte dage' : 'Færdig'}
            </button>
          </div>
          {!picked.length && <small>Vælg mindst én person, eller spring dagen over.</small>}
        </>
      )}
    </div>
  )
}

export function Proposal({
  s: live,
  w,
  now,
  ai,
  commit,
}: {
  s: Data
  w: string
  now: string
  ai: boolean
  commit: (v: Data, start: string) => void
}) {
  const [initial] = useState(live)
  const [start, setStart] = useState(w === monday(now) ? now : w)
  const [end, setEnd] = useState(plus(w, 6))
  const [edits, setEdits] = useState<Plan>({})
  const [guests, setGuests] = useState<Data['people']>({})
  const [dateFields, setDateFields] = useState(false)
  const [showDays, setShowDays] = useState(false)
  const [wishes, setWishes] = useState(false)
  const [editing, edit] = useState('')
  const [review, setReview] = useState(false)
  const [pair, setPair] = useState<ReturnType<typeof leftoverOption>>()
  const [goal, choose] = useState('Lidt af hvert')
  const [note, setNote] = useState('')
  const [msg, say] = useState('')
  const [busy, wait] = useState(false)
  const [batch, setBatch] = useState(0)
  const [useAI, setAI] = useState(ai)
  const [picking, pick] = useState('')
  const [custom, addRecipe] = useState<NonNullable<Data['custom']>>({})
  const [likes, setLikes] = useState<Data['likes']>({})
  const [dismissed, dismiss] = useState<number[]>([])
  const top = useRef<HTMLDivElement>(null)
  const s: Data = {
    ...initial,
    custom: { ...initial.custom, ...custom },
    likes: { ...initial.likes, ...likes },
    feedback: rejected(initial, dismissed),
    people: { ...initial.people, ...guests },
  }
  const dates = period(start, end)
  const plan: Plan = Object.fromEntries(dates.map((d) => [d, edits[d] || planDay(s, d)]))
  // The optional batch is a preview over the original two suggestions. Toggling
  // it off restores both without a new AI call or a write to the saved plan.
  const offer = pair || (review && !busy ? leftoverOption(s, plan) : undefined)
  const shown: Plan = pair
    ? {
        ...plan,
        [pair.d]: { ...plan[pair.d], meal: pair.source },
        [pair.tomorrow]: { ...plan[pair.tomorrow], meal: pair.target },
      }
    : plan
  const menu = review ? applyPlan(s, shown, guests).meals : s.meals
  const included = dates.filter((d) => plan[d].mode === 'plan')
  const skipped = dates.filter((d) => plan[d].mode === 'skip')
  const changed = planChanged(live, initial, plan)
  const problem =
    !start || !end
      ? 'Vælg både start- og slutdato.'
      : end < start
        ? 'Slutdatoen skal ligge på eller efter startdatoen.'
        : !dates.length
          ? 'Vælg op til ' + maxDays + ' dage ad gangen.'
          : ''
  const update = (patch: Plan) => {
    if (pair) {
      // A bulk update may include the preview pair. Keep the originals for undo.
      patch = { ...patch, [pair.d]: plan[pair.d], [pair.tomorrow]: plan[pair.tomorrow] }
    }
    setEdits({ ...edits, ...patch })
    say('')
    setBatch(0)
  }
  function changeStep(next: boolean) {
    if (next) {
      const draft = propose(s, plan, goal)
      update(draft)
      if (ai && useAI && askOnReview) void askChef(draft, groups[0])
    }
    setPair(undefined)
    setReview(next)
    edit('')
    const sheet = top.current?.closest('dialog')
    if (sheet) sheet.scrollTop = 0
    top.current?.focus({ preventScroll: true })
  }
  function range(a: string, b: string) {
    setStart(a)
    setEnd(b)
    edit('')
  }
  const regular = residents(s)
  const first = plan[included[0]]?.meal.people
  const matches = (people: string[], others: string[]) =>
    people.length === others.length && people.every((k) => others.includes(k))
  const common = first && included.every((d) => matches(plan[d].meal.people, first))
  const usual = common ? first : regular
  const namesOf = (people: string[]) => people.map((k) => s.people[k].name).join(', ')
  const hintsFor = (d: string) =>
    suggestDinner(s, d, s.meals[d] || dinner(s, 0))?.notes.filter(
      (note) => !note.endsWith(' spiser med'),
    )
  const exceptions = dates.flatMap((d) => {
    const { mode, meal } = plan[d]
    const notes = hintsFor(d) || []
    const summary =
      mode === 'skip'
        ? 'Ingen middag'
        : mode === 'keep'
          ? protectedMeal(meal) || 'Behold retten'
          : meal.locked
            ? recipeFor(s, meal.recipe).title
            : !matches(usual, meal.people)
              ? namesOf(meal.people)
              : ''
    if (!summary && !notes.length) return []
    return [
      day(d) +
        (dates.length > 7 ? ' ' + shortDate(d) : '') +
        ' · ' +
        [summary, ...notes].filter(Boolean).join(' · '),
    ]
  })
  function picker(target: string) {
    const bulk = target === 'all'
    return (
      <DinerPicker
        key={target}
        s={s}
        bulk={bulk}
        selected={bulk ? usual : plan[target].meal.people}
        add={(k, p) => setGuests({ ...guests, [k]: p })}
        cancel={() => edit('')}
        done={(people) => {
          const apply = bulk ? included : [target]
          update(Object.fromEntries(apply.map((d) => [d, withDiners(plan[d], people)])))
          edit('')
        }}
      />
    )
  }
  const presets = [
    [w === monday(now) ? 'Resten af ugen' : 'Valgt uge', w === monday(now) ? now : w, plus(w, 6)],
    [w === monday(now) ? 'Næste uge' : 'Ugen efter', plus(w, 7), plus(w, 13)],
    w === now ? ['Hverdage', now, plus(now, 4)] : ['7 dage fra i dag', now, plus(now, 6)],
  ]
  const invalid = review && included.some((d) => restrictions(s, shown[d].meal).blocks.length)
  const editable = included.filter((d) => !protectedMeal(shown[d].meal))
  const groups = Array.from({ length: Math.ceil(editable.length / 7) }, (_, i) =>
    editable.slice(i * 7, i * 7 + 7),
  )
  const group = groups[batch] || groups[0] || []
  const askOnReview = !!groups[0]?.some((d) => !plan[d].suggested)
  const removed = skipped.filter((d) => s.meals[d])
  const noChanges = !included.length && !skipped.some((d) => !s.skipped?.[d])
  const showPicker = (key: string) => {
    if (editing === key) {
      edit('')
      return
    }
    edit(key)
    requestAnimationFrame(() =>
      top.current?.querySelector('.dinerPicker')?.scrollIntoView({ block: 'nearest' }),
    )
  }
  async function askChef(draft: Plan, targeted: string[], refresh = false) {
    wait(true)
    say('Planlægger med AI …')
    try {
      const result = await chef(
        applyPlan(s, pair ? shown : draft, guests),
        targeted.map((d) => draft[d].meal),
        goal + ' ' + note,
        'week',
        targeted,
        dates
          .filter((d) => !targeted.includes(d) && draft[d].mode !== 'skip')
          .map((d) => (pair ? shown : draft)[d].meal.recipe),
        refresh,
      )
      const next = { ...edits, ...draft }
      targeted.forEach((d, i) => {
        const item = draft[d]
        next[d] = { ...item, meal: newRecipe(item.meal, result.ids[i]) }
      })
      if (refresh)
        dismiss([
          ...dismissed,
          ...targeted
            .filter((d) => draft[d].meal.recipe !== next[d].meal.recipe)
            .map((d) => draft[d].meal.recipe),
        ])
      setEdits(next)
      say('AI · ' + result.answer)
    } catch (e) {
      say(
        ((e as { status?: number }).status === 429
          ? 'AI er midlertidigt optaget.'
          : 'AI er ikke tilgængelig.') + ' Forslaget fra opskriftssamlingen er bevaret.',
      )
    } finally {
      wait(false)
    }
  }
  function finish() {
    const saved = applyPlan(live, shown, guests)
    const chosen = new Set(Object.values(saved.meals).map((m) => m.recipe))
    const keep = Object.fromEntries(
      Object.entries(custom).filter(([id]) => chosen.has(Number(id)) || likes[id]),
    )
    commit(
      {
        ...saved,
        likes: { ...live.likes, ...likes },
        custom: { ...live.custom, ...keep },
        feedback: rejected(live, dismissed),
      },
      start,
    )
  }
  function openPicker(d: string) {
    const previous = picking
    pick(d)
    edit('')
    const sheet = top.current?.closest('dialog')
    if (sheet) sheet.scrollTop = 0
    if (!d)
      requestAnimationFrame(() =>
        top.current
          ?.querySelector('[data-date="' + previous + '"]')
          ?.scrollIntoView({ block: 'center' }),
      )
  }
  if (picking) {
    const item = plan[picking]
    const meal = item.meal
    return (
      <div ref={top}>
        <button className="planLink" onClick={() => openPicker('')}>
          <ChevronLeft />
          Tilbage til madplan
        </button>
        <RecipePicker
          s={{ ...s, meals: menu }}
          meal={meal}
          d={picking}
          ai={ai}
          favourites={!review}
          exclude={review}
          used={dates
            .filter(
              (d) =>
                d !== picking &&
                plan[d].mode !== 'skip' &&
                (plan[d].suggested || plan[d].mode === 'keep'),
            )
            .map((d) => plan[d].meal.recipe)}
          like={(id) => setLikes({ ...likes, [id]: !s.likes[id] })}
          choose={(id, recipe, favourite) => {
            if (recipe) addRecipe({ ...custom, [id]: recipe })
            if (favourite) setLikes({ ...likes, [id]: true })
            if (id !== meal.recipe && (item.suggested || s.meals[picking]))
              dismiss([...dismissed, meal.recipe])
            update({
              [picking]: { ...item, suggested: true, meal: { ...newRecipe(meal, id), locked: true } },
            })
            openPicker('')
          }}
        />
      </div>
    )
  }
  return (
    <div ref={top} className="mealPlanner" tabIndex={-1}>
      <div className="planSteps">
        <button
          aria-current={!review ? 'step' : undefined}
          disabled={busy || !review}
          onClick={() => changeStep(false)}
        >
          <span>{review ? <Check /> : '1'}</span>Dage og deltagere
        </button>
        <i />
        <span aria-current={review ? 'step' : undefined}>
          <span>2</span>Forslag
        </span>
      </div>
      {!review ? (
        <>
          <div className="periodChoices">
            {presets.slice(0, 2).map(([title, a, b]) => (
              <button
                key={title}
                aria-pressed={!dateFields && a === start && b === end}
                onClick={() => {
                  range(a, b)
                  setDateFields(false)
                }}
              >
                {title}
              </button>
            ))}
            <button
              aria-pressed={dateFields}
              aria-expanded={dateFields}
              onClick={() => setDateFields(true)}
            >
              Vælg datoer
            </button>
          </div>
          {dateFields ? (
            <>
              <div className="datePair">
                <DateField
                  label="Fra"
                  value={start}
                  change={(d) => {
                    range(d, d && d.length === 10 && (!end || d > end) ? plus(d, 6) : end)
                  }}
                />
                <DateField label="Til og med" value={end} change={(d) => range(start, d)} />
              </div>
              <button className="planLink" onClick={() => range(presets[2][1], presets[2][2])}>
                {presets[2][0]}
              </button>
            </>
          ) : (
            <p className="selectedRange">
              {day(start)} {shortDate(start)}
              {end !== start ? ' – ' + day(end).toLowerCase() + ' ' + shortDate(end) : ''}
            </p>
          )}
          {problem ? (
            <p role="alert" className="warn">
              {problem}
            </p>
          ) : (
            <>
              {!!included.length && (
                <button
                  className="plannerChoice wide"
                  onClick={() => showPicker('all')}
                  aria-expanded={editing === 'all'}
                >
                  <Users />
                  <span className="grow">
                    Hvem spiser med?<small>{common ? namesOf(usual) : 'Vælg for alle dage'}</small>
                  </span>
                  <small>
                    {common
                      ? usual.length + (usual.length === 1 ? ' person' : ' personer')
                      : 'Varierer'}
                  </small>
                  <ChevronRight />
                </button>
              )}
              {editing === 'all' && picker('all')}
              <button
                className="plannerChoice wide"
                aria-expanded={showDays}
                onClick={() => {
                  edit('')
                  setShowDays(!showDays)
                }}
              >
                <CalendarDays />
                <span className="grow">
                  Tilpas enkelte dage<small>Spring over, skift deltagere eller vælg en favorit.</small>
                </span>
                <ChevronDown />
              </button>
              {!showDays && !!exceptions.length && (
                <div className="exceptions">
                  {exceptions.slice(0, 3).map((text, i) => (
                    <small key={i}>{text}</small>
                  ))}
                  {exceptions.length > 3 && (
                    <button className="planLink" onClick={() => setShowDays(true)}>
                      Vis alle {exceptions.length} ændringer
                    </button>
                  )}
                </div>
              )}
              {showDays && (
                <>
                  <small>
                    Fjern fluebenet for at springe over. Tryk på hjertet for at vælge en favorit eller
                    ny ret.
                  </small>
                  <div className="planDates">
                    {dates.map((d) => {
                      const { mode, meal } = plan[d]
                      const selected = mode === 'plan'
                      const hints = hintsFor(d)
                      const reason = s.meals[d] && protectedMeal(s.meals[d])
                      const label = day(d) + ' ' + shortDate(d)
                      const names = meal.people.map((id) => s.people[id].name).join(', ')
                      return (
                        <div className={'planEntry ' + (editing === d ? 'expanded' : '')} key={d}>
                          <div className="dateRow">
                            <button
                              className="includeDay"
                              disabled={!!reason}
                              aria-pressed={selected}
                              aria-label={
                                reason
                                  ? label + ' · ' + reason
                                  : (selected ? 'Spring over ' : 'Planlæg ') + label
                              }
                              onClick={() => {
                                edit('')
                                update({ [d]: { ...plan[d], mode: selected ? 'skip' : 'plan' } })
                              }}
                            >
                              {reason ? <LockKeyhole /> : tick(selected, true)}
                              <span>
                                {day(d)}
                                <small>
                                  {shortDate(d)}
                                  {d === now ? ' · I dag' : ''}
                                </small>
                              </span>
                            </button>
                            {selected ? (
                              <button
                                className="editDiners"
                                aria-label={'Deltagere ' + label + ': ' + names}
                                title={names}
                                aria-expanded={editing === d}
                                onClick={() => showPicker(d)}
                              >
                                <Faces people={s.people} selected={meal.people} />
                                <span>{meal.people.length}</span>
                                <ChevronDown />
                              </button>
                            ) : reason ? (
                              <small>{reason} · Beholdes</small>
                            ) : s.meals[d] ? (
                              <select
                                aria-label={'Valg for ' + label}
                                className="skipOption"
                                value={mode}
                                onChange={(e) =>
                                  update({
                                    [d]: { ...planDay(s, d), mode: e.target.value as PlanDay['mode'] },
                                  })
                                }
                              >
                                <option value="skip">Ingen middag</option>
                                <option value="keep">Behold retten</option>
                              </select>
                            ) : (
                              <button
                                className="skipLabel"
                                onClick={() => update({ [d]: { ...plan[d], mode: 'plan' } })}
                              >
                                Ingen middag
                              </button>
                            )}
                            {selected && (
                              <button
                                className="icon planHeart"
                                aria-label={'Vælg favorit eller ny ret ' + label}
                                onClick={() => openPicker(d)}
                              >
                                <Heart fill={meal.locked ? 'currentColor' : 'none'} />
                              </button>
                            )}
                          </div>
                          {!!hints?.length && (
                            <small className="familyHint">
                              Fra Familie · {hints.join(' · ')}
                              {reason ? ' · Retten er beskyttet' : ''}
                            </small>
                          )}
                          {selected && !!hints?.length && editing === d && (
                            <label className="cookChoice">
                              Madlavning
                              <select
                                value={meal.roles[0]}
                                onChange={(e) => {
                                  const k = e.target.value
                                  update({
                                    [d]: {
                                      ...plan[d],
                                      meal: {
                                        ...meal,
                                        roles: meal.roles.map((id, i) =>
                                          i === 0 ? k : id === k ? '' : id,
                                        ),
                                      },
                                    },
                                  })
                                }}
                              >
                                <option value="">Aftales senere</option>
                                {meal.people.map((k) => (
                                  <option key={k} value={k}>
                                    {s.people[k].name}
                                  </option>
                                ))}
                              </select>
                            </label>
                          )}
                          {selected && meal.locked && (
                            <button
                              className="planLink pinned"
                              data-date={d}
                              onClick={() =>
                                update({
                                  [d]: {
                                    ...plan[d],
                                    meal: { ...meal, locked: false },
                                    suggested: false,
                                  },
                                })
                              }
                            >
                              <LockKeyhole />
                              {recipeFor(s, meal.recipe).title} · Lås op
                            </button>
                          )}
                          {editing === d && picker(d)}
                        </div>
                      )
                    })}
                  </div>
                </>
              )}
              {ai && askOnReview && (
                <>
                  {useAI && (
                    <>
                      <button
                        className="plannerChoice wide"
                        aria-expanded={wishes}
                        onClick={() => setWishes(!wishes)}
                      >
                        <PenLine />
                        <span className="grow">Ønsker til maden</span>
                        <small>{note ? 'Tilføjet' : 'Valgfrit'}</small>
                        <ChevronDown />
                      </button>
                      {wishes && (
                        <input
                          aria-label="Ønsker til madplanen"
                          value={note}
                          onChange={(e) => setNote(e.target.value)}
                          maxLength={160}
                          placeholder="Fx mere asiatisk og mild mad"
                        />
                      )}
                    </>
                  )}
                  <div className="plannerAI">
                    <button className="spread wide" aria-pressed={useAI} onClick={() => setAI(!useAI)}>
                      Planlæg med AI <span className="switch" />
                    </button>
                    {useAI && (
                      <small>
                        Ønsker, fælles præferencer og kosthensyn sendes til OpenAI, når du beder om
                        forslag.{' '}
                        {groups.length > 1 &&
                          'AI planlægger ' + rangeLabel(groups[0]) + '. Resten planlægges lokalt.'}
                      </small>
                    )}
                  </div>
                </>
              )}
            </>
          )}
        </>
      ) : (
        <>
          <div className="spread rangeSummary">
            <b>{rangeLabel(dates)}</b>
            <button className="planLink" disabled={busy} onClick={() => changeStep(false)}>
              <ChevronLeft />
              Ret dage og deltagere
            </button>
          </div>
          {!!included.length && (
            <label>
              Vælg fokus
              <select
                value={goal}
                disabled={busy || !editable.length}
                onChange={(e) => {
                  choose(e.target.value)
                  update(propose(s, shown, e.target.value, true))
                }}
              >
                {[
                  'Lidt af hvert',
                  'Mindre forberedelse',
                  'Gør det billigere',
                  'Brug det, vi har',
                  'Lav energi',
                  'Gentag sidste uge',
                ].map((t) => (
                  <option
                    disabled={t === 'Gentag sidste uge' && !included.some((d) => s.meals[plus(d, -7)])}
                    key={t}
                  >
                    {t}
                  </option>
                ))}
              </select>
            </label>
          )}
          {goal === 'Gør det billigere' && (
            <small>Prioriterer enkle retter med bælgfrugter. Besparelsen er ikke bekræftet.</small>
          )}
          {goal === 'Lav energi' && (
            <small>Prioriterer nemme retter. Tjek lageret i indkøbslisten.</small>
          )}
          {msg && (
            <p role="status" className="aiStatus">
              {msg}
            </p>
          )}
          {dates.map((d) => {
            const { meal, mode } = shown[d]
            const title = day(d) + ' ' + shortDate(d)
            if (mode === 'skip')
              return (
                <div key={d} className="previewSkip">
                  <span>{title}</span>
                  <span>
                    Ingen middag
                    {s.meals[d] && <small>{recipeFor(s, s.meals[d].recipe).title} fjernes</small>}
                  </span>
                </div>
              )

            const nextMeal = menu[plus(d, 1)]
            const why = mode === 'plan' && !meal.locked && !busy ? reasonFor(s, d, meal, menu) : ''
            const warning = restrictions(s, meal).blocks[0]
            return (
              <Fragment key={d}>
                <div className="row planRecipe" data-date={d}>
                  <img className="thumb" src={photo(meal.recipe)} alt="" />
                  <span className="grow">
                    <small>
                      {title}
                      {mode === 'keep' ? ' · Beholdes' : ''}
                    </small>
                    <b>{recipeFor(s, meal.recipe).title}</b>
                    <small className="recipeStats">
                      <Clock3 />
                      {elapsed(s, meal, nextMeal)} min. <Users />
                      {meal.people.length} pers.
                    </small>
                    {suggestDinner(s, d, meal) && (
                      <small>
                        {meal.people.map((k) => s.people[k].name).join(', ')} ·{' '}
                        {s.people[meal.roles[0]]?.name
                          ? 'Kok: ' + s.people[meal.roles[0]].name
                          : 'Kok aftales'}
                      </small>
                    )}
                    {why && !warning && <small className="mealReason">{why}</small>}
                    {warning && <small className="warn">{warning}</small>}
                  </span>
                  {mode === 'plan' && !meal.from && !meal.left ? (
                    <>
                      <button
                        className="icon"
                        title="Byt ret"
                        aria-label={'Byt ret ' + title}
                        disabled={busy || meal.locked}
                        onClick={() => openPicker(d)}
                      >
                        <Shuffle />
                      </button>
                      <button
                        className="icon"
                        title={meal.locked ? 'Lås op' : 'Lås ret'}
                        aria-label={(meal.locked ? 'Lås op ' : 'Lås ret ') + title}
                        disabled={busy}
                        onClick={() =>
                          update({ [d]: { ...plan[d], meal: { ...meal, locked: !meal.locked } } })
                        }
                      >
                        {meal.locked ? <LockKeyhole /> : <LockKeyholeOpen />}
                      </button>
                    </>
                  ) : (
                    <LockKeyhole />
                  )}
                </div>
                {offer?.d === d && (
                  <button
                    className="extraOption"
                    aria-pressed={!!pair}
                    disabled={busy}
                    onClick={() => setPair(pair ? undefined : offer)}
                  >
                    {tick(!!pair)}
                    <span>
                      Lav ekstra til {day(offer.tomorrow).toLowerCase()}
                      <small>
                        {pair ? 'Tryk igen for at fortryde' : 'Erstat næste dags ret med rester'}
                      </small>
                    </span>
                  </button>
                )}
              </Fragment>
            )
          })}
          {!!included.length && (
            <>
              {!msg && (
                <small>
                  {ai
                    ? 'Forslag fra opskriftssamlingen.'
                    : 'AI er ikke tilgængelig. Forslag fra den gemte opskriftssamling.'}
                </small>
              )}
              {ai && !!group.length && (
                <>
                  {groups.length > 1 && (
                    <label>
                      Vælg op til syv middage pr. AI-forslag
                      <select
                        value={batch}
                        disabled={busy}
                        onChange={(e) => setBatch(Number(e.target.value))}
                      >
                        {groups.map((days, i) => (
                          <option key={i} value={i}>
                            {rangeLabel(days)} · {countLabel(days.length)}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <input
                    aria-label="Ønsker til madplanen"
                    placeholder="Særlige ønsker til madplanen?"
                    value={note}
                    maxLength={160}
                    onChange={(e) => setNote(e.target.value)}
                  />
                  <button
                    className="outline"
                    disabled={busy || invalid}
                    onClick={() => askChef(plan, group, true)}
                  >
                    <Sparkles />
                    {busy ? 'Planlægger …' : 'Få AI-forslag'}
                  </button>
                </>
              )}
              <button
                className="outline"
                disabled={busy || !editable.length}
                onClick={() => {
                  const ids = editable.map((d) => plan[d].meal.recipe)
                  dismiss([...dismissed, ...ids])
                  update(propose({ ...s, feedback: rejected(s, ids) }, shown, goal, true))
                }}
              >
                <RefreshCw />
                Skift ulåste retter
              </button>
            </>
          )}
          {monday(start) !== monday(end) && (
            <small>Madplan og indkøb vises én uge ad gangen. Skift uge med pilene.</small>
          )}
        </>
      )}
      {!editing && (
        <div className="planFooter">
          {changed ? (
            <p role="alert" className="warn">
              Planen er ændret på en anden enhed. Åbn planlægningen igen.
            </p>
          ) : invalid ? (
            <p role="alert" className="warn">
              Tjek kost og deltagere før du gemmer.
            </p>
          ) : noChanges && !problem ? (
            <small>Vælg en dag for at ændre planen.</small>
          ) : (
            !!removed.length && (
              <small>
                {removed.length === 1 ? '1 ret fjernes,' : removed.length + ' retter fjernes,'} når du
                gemmer.
              </small>
            )
          )}
          <button
            className="primary"
            disabled={!!problem || changed || busy || invalid || noChanges}
            onClick={() => (review ? finish() : changeStep(true))}
          >
            {review ? (
              <>
                <Check />
                Gem madplan
              </>
            ) : (
              <>
                {included.length ? 'Se forslag til ' + countLabel(included.length) : 'Se ændringer'}
                <ArrowRight />
              </>
            )}
          </button>
        </div>
      )}
    </div>
  )
}
