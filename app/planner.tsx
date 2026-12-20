'use client'
import { useState, useEffect, useRef } from 'react'
import {
  Zap,
  ThumbsUp,
  ThumbsDown,
  Sunset,
  Sparkles,
  CalendarDays,
  ShoppingBasket,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Heart,
  Ellipsis,
  Shuffle,
  Play,
  Users,
  ClipboardCheck,
  Pencil,
  ChefHat,
  Plus,
  BookOpen,
  ArrowLeftRight,
  Check,
  Utensils,
  ArrowRight,
  ArrowLeft,
  Timer,
  X,
  Trash2,
  PartyPopper,
  ListChecks,
} from 'lucide-react'
import { EasyOptions, EasyReview } from './easy'
import { type EasyChoice, type ReplacedDinner, easyMeal, undoEasy } from '../lib/easy'
import { NewRecipe, RecipePicker, Sources } from './recipe-picker'
import { Cookbook, RecipeEditor } from './recipe-editor'
import { type RecipeTarget, favouriteRecipe } from '../lib/recipe-edit'
import { foodFor, dietLabel } from '../lib/written'
import { batchDishes } from '../lib/suggestions'
import { photo, foods } from '../lib/recipes'
import {
  rateRecipe,
  type Meal,
  type Data,
  type Person,
  type Party,
  today,
  date,
  day,
  plus,
  week,
  monday,
  dinner,
  details,
  roles,
  rank,
  recipeFor,
  recipeIds,
  rejected,
  courses,
  restrictions,
  quantity,
  format,
  allowed,
  storage,
  elapsed,
  profile,
  activeSuggestions,
  selectablePerson,
  setAttendance,
  uid,
  shopping,
  estimate,
  money,
  timeline,
  schema,
} from '../lib/model'
import { Sheet, Avatar, tick, Notices, WeekNav, Num, Question } from './ui'
import { SignIn } from './sign-in'
import { useFamily } from './session'
import { canEditProfile } from '../lib/household'
import { AccountAvatar, Settings, ProfileForm, type SettingsStart } from './settings'
import { HouseholdWelcome } from './onboarding'
import { Proposal } from './planning'
import {
  newRecipe,
  planDay,
  protectedMeal,
  exchangeMeals,
  removeDinner,
  restoreDinner,
  type RemovedDinner,
  type MealExchange,
} from '../lib/planning'
import { ExchangePicker, MealDays } from './meal-exchange'
import { Family, Agenda } from './family'
import { DinnerAlerts, MyReply, ReviewDinner } from './attendance'
import { dinnerTime } from '../lib/attendance'
import { linkedShopping } from '../lib/shopping-link'
import { linkedDinner } from '../lib/dinner-link'
import { DinnerCopy } from './dot'
import { type Trip, wholeWeek } from '../lib/trip'
import { useShoppingTrip } from './trip'
import { PersonalReminders } from './reminders'
import { Shop } from './shop'
import { same } from '../lib/sync'
import { chef } from '../lib/clientChef'
type Panel =
  | 'easy'
  | 'easyReview'
  | 'weekMore'
  | 'adjust'
  | 'settings'
  | 'guest'
  | 'add'
  | 'swap'
  | 'exchange'
  | 'remove'
  | 'create'
  | 'aiRecipe'
  | 'editRecipe'
  | 'cookbook'
  | 'roles'
  | 'recipe'
  | 'meal'
  | 'party'
  | 'plan'
  | 'prep'
  | 'extras'
  | 'suggest'
  | 'done'
const tabs = ['I aften', 'Madplan', 'Indkøb', 'Familie']
export default function App({ expiresAt }: { expiresAt: number }) {
  const family = useFamily(expiresAt)
  if (family.locked) return <SignIn expired passwordChanged={family.passwordChanged} />
  if (!family.local && family.status) return <SignIn unavailable />
  return family.local ? (
    <Planner family={family} />
  ) : (
    <div className="loading">
      <img src="/mark.svg" alt="Nemt" />
    </div>
  )
}
function Planner({ family }: { family: ReturnType<typeof useFamily> }) {
  const { s, base } = family.local!
  const me = base.personId && selectablePerson(s.people[base.personId]) ? base.personId : ''
  const ai = base.aiConfigured && s.settings.allowAI !== false
  const personal = base.preferences.favourites || {}
  async function togglePrivate(id: number) {
    try {
      const enabled = !personal[id]
      await family.manage({ action: 'favourite', recipe: id, enabled })
      tell(enabled ? 'Gemt i Mine favoritter' : 'Fjernet fra Mine favoritter')
    } catch {
      tell('Kunne ikke gemme din favorit. Prøv igen.')
    }
  }
  const [calendarFilter, filterCalendar] = useState('')
  const [target, setTarget] = useState<RecipeTarget>({})
  useEffect(() => filterCalendar(''), [me])
  const [shoppingLink] = useState(() => linkedShopping(location.search))
  const [trip, rememberTrip] = useShoppingTrip(base.id, base.handle, shoppingLink)
  const [linked] = useState(() => linkedDinner(location.search))
  const [now, setNow] = useState(today),
    [d, select] = useState(linked || now),
    [w, setAnchor] = useState(monday(linked || trip?.start || now)),
    [tab, setTab] = useState(shoppingLink ? 2 : 0),
    [panels, stack] = useState<Panel[]>([]),
    [cooking, cook] = useState(false),
    [draft, setDraft] = useState<Meal>(),
    [easyChoice, setEasyChoice] = useState<EasyChoice>(),
    [toast, tell] = useState<string | MealExchange | RemovedDinner | ReplacedDinner>(''),
    [time, clock] = useState(Date.now),
    [person, edit] = useState(''),
    [guestDraft, staged] = useState<Record<string, Person>>({})
  const area = useRef<HTMLElement>(null),
    scroll = useRef([0, 0, 0, 0])
  const [settingsStart, startSettings] = useState<SettingsStart>('menu')
  useEffect(() => {
    if (linked || shoppingLink) history.replaceState(history.state, '', '/')
    const status = new URLSearchParams(location.search).get('goma')
    if (status) {
      setTab(2)
      tell(
        status === 'ok'
          ? 'Kontrollér forbindelsen under Butik og priser'
          : 'Forbindelsen til Goma mislykkedes',
      )
      history.replaceState(null, '', '/')
    }
  }, [])
  const panel = panels.at(-1),
    m = s.meals[d] || planDay(s, d).meal,
    r = recipeFor(s, m.recipe),
    info = details(s, d, m),
    fav = s.likes[m.recipe],
    privateFavourite = !!personal[m.recipe],
    conflicts = restrictions(s, m).blocks,
    dates = week(w)
  const baseline = useRef<Meal | undefined>(undefined)
  const open = (v: Panel, start: SettingsStart = 'menu') => {
    tell('')
    if (v === 'settings') startSettings(start)
    if ((v === 'guest' && panel !== 'party') || v === 'party') baseline.current = s.meals[d]
    if (v === 'guest') {
      setDraft(draft && panel === 'party' ? draft : m)
      staged({})
    }

    if (v === 'party')
      setDraft({ ...m, party: m.party || { time: '18:30', allow: 90, budget: 0, courses: {} } })
    stack([...panels, v])
  }
  const close = () => stack([])
  function editRecipe(target: RecipeTarget) {
    setTarget(target)
    open('editRecipe')
  }
  const back = () => stack((p) => p.slice(0, -1))
  const save = (data: Data) => {
    const parsed = schema.safeParse(data)
    if (!parsed.success) {
      tell('Kontrollér felterne og deltagere. Ændringerne blev ikke gemt.')
      return false
    }
    if (JSON.stringify(parsed.data).length > 480000) {
      tell('Familien har ikke mere plads. Ændringerne blev ikke gemt.')
      return false
    }
    family.update(parsed.data)
    return true
  }
  function exchange(pair: MealExchange, undo = false) {
    const result = exchangeMeals(s, pair)
    if ('error' in result) {
      tell(result.error)
      return
    }
    if (save(result.data)) {
      close()
      tell(undo ? 'Ombytningen er fortrudt' : { ...pair, expected: result.data.meals })
    }
  }
  function undoChange(action: MealExchange | RemovedDinner | ReplacedDinner) {
    if ('from' in action) return exchange(action, true)
    const restored = 'replacement' in action ? undoEasy(s, action) : restoreDinner(s, action)
    if (!restored) return tell('Madplanen er ændret. Middagen kunne ikke gendannes.')
    if (save(restored)) tell('Middagen er gendannet')
  }
  const saveDinner = (dt: string, meal: Meal, state = s) => {
    const next = { ...state, meals: { ...state.meals, [dt]: meal } }
    if (state.skipped?.[dt]) {
      next.skipped = { ...state.skipped }
      delete next.skipped[dt]
    }
    return save(next)
  }
  const change = (patch: Partial<Meal>, state = s) =>
    !!state.meals[d] && saveDinner(d, { ...m, ...patch }, state)
  function setWeek(next: string) {
    if (next !== w) {
      rememberTrip(undefined)
      scroll.current[2] = 0
    }
    setAnchor(next)
  }
  function selectTrip(value: Trip) {
    const next = monday(value.start)
    rememberTrip(same(value, wholeWeek(next)) ? undefined : value)
    setAnchor(next)
    scroll.current[2] = 0
    area.current?.scrollTo(0, 0)
  }
  function navigate(i: number, when = now) {
    tell('')
    scroll.current[tab] = area.current?.scrollTop || 0
    setTab(i)
    select(when)
    if (!i) setWeek(monday(when))
    close()
    requestAnimationFrame(() => area.current?.scrollTo(0, i === tab ? 0 : scroll.current[i]))
  }
  function move(when: string) {
    select(when)
    setWeek(monday(when))
    tell('')
  }
  function toggle() {
    save(favouriteRecipe(s, m.recipe))
    tell(fav ? 'Fjernet fra familiens favoritter' : 'Gemt i familiens favoritter')
  }
  function start() {
    if (!s.meals[d]) return
    if (conflicts.length) {
      open('recipe')
      return
    }
    close()
    cook(true)
  }
  useEffect(() => {
    const id = setInterval(() => {
      clock(Date.now())
      setNow(today())
    }, 1000)
    return () => clearInterval(id)
  }, [])
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => tell(''), typeof toast === 'string' ? 3000 : 7500)
    return () => clearTimeout(t)
  }, [toast])
  useEffect(() => {
    if (!(panel || cooking)) return
    history.pushState({ nemt: true }, '')
    function pop() {
      if (panel) back()
      else cook(false)
    }
    window.addEventListener('popstate', pop)
    return () => {
      window.removeEventListener('popstate', pop)
      if (history.state?.nemt) history.replaceState(null, '')
    }
  }, [panels.length, cooking])
  const cookName = s.people[m.roles[0]]?.name
  const serving = dinnerTime(s, m)
  const jobs = me
    ? [m.roles[1] === me && 'Du hjælper til', m.roles[2] === me && 'Du tager opvasken'].filter(Boolean)
    : []
  const who = (p: string, state = s) => <Avatar id={p} name={state.people[p]?.name || 'Husstand'} />
  function prepList(dt: string, weekly: boolean) {
    const meal = s.meals[dt]
    if (!meal) return null
    const tasks = dt === d ? info.prep : details(s, dt).prep
    if (!weekly && !tasks.length) return null
    const done = tasks.filter((task) => meal.prep.includes(task)).length
    return (
      <details
        className="prepList"
        key={dt}
        onToggle={(e) => {
          if (weekly && e.currentTarget.open) e.currentTarget.scrollIntoView({ block: 'nearest' })
        }}
      >
        <summary>
          {weekly ? (
            <span className="grow">
              {day(dt)} {date(dt, { day: 'numeric', month: 'short' })}
              <small>{recipeFor(s, meal.recipe).title}</small>
            </span>
          ) : (
            <>
              <ClipboardCheck />
              <span className="grow">Forberedelse</span>
            </>
          )}
          <small>{tasks.length ? done + ' af ' + tasks.length : 'Ingen opgaver'}</small>
          <ChevronDown />
        </summary>
        {tasks.map((task) => {
          const checked = meal.prep.includes(task)
          return (
            <button
              key={task}
              className="wide row task"
              aria-pressed={checked}
              onClick={() => {
                const prep = checked ? meal.prep.filter((t) => t !== task) : [...meal.prep, task]
                saveDinner(dt, { ...meal, prep })
              }}
            >
              {tick(checked, true)} {task}
            </button>
          )
        })}
        {weekly && (
          <button className="row wide" onClick={() => navigate(0, dt)}>
            <span className="grow">Vis middagen</span>
            <ChevronRight />
          </button>
        )}
      </details>
    )
  }
  const dateNav = (
    <div className="dateNav">
      <button className="icon" aria-label="Dagen før" onClick={() => move(plus(d, -1))}>
        <ChevronLeft />
      </button>
      <button
        onClick={() => {
          setWeek(monday(d))
          navigate(1, d)
        }}
      >
        {day(d)} {date(d)}
      </button>
      <button className="icon" aria-label="Dagen efter" onClick={() => move(plus(d, 1))}>
        <ChevronRight />
      </button>
    </div>
  )
  const partyOver = !!m.party && info.time > m.party.allow
  const startBtn = (
    <button className="primary" onClick={() => (partyOver ? open('party') : start())}>
      <Play size={19} fill="currentColor" />
      {m.step ? 'Fortsæt madlavning' : 'Start madlavning'}
    </button>
  )
  const vote = s.ratings?.[m.recipe]?.[me]
  const rating = me ? (
    <div className="rating" role="group" aria-label="Min vurdering">
      <span className="grow">
        <b>Min vurdering</b>
        <small aria-live="polite">
          {vote
            ? vote === 'up'
              ? 'Foreslå oftere'
              : 'Foreslå sjældnere'
            : 'Bruges, når du spiser med'}
        </small>
      </span>
      {(['up', 'down'] as const).map((value) => {
        const Icon = value === 'up' ? ThumbsUp : ThumbsDown
        return (
          <button
            key={value}
            className="icon"
            aria-pressed={vote === value}
            aria-label={value === 'up' ? 'Jeg kan lide retten' : 'Retten er ikke noget for mig'}
            onClick={() => save(rateRecipe(s, m.recipe, me, value))}
          >
            <Icon />
          </button>
        )
      })}
    </div>
  ) : (
    <button className="planLink" onClick={() => open('settings', base.owner ? 'members' : 'profile')}>
      Se, hvordan du får en profil <ChevronRight />
    </button>
  )
  const ingredientRows = (amounts: Record<string, number>) =>
    Object.entries(amounts).map(([k, n]) => (
      <div key={k} className="spread ingredientLine">
        <span>{foodFor(s, k)[0]}</span>
        <b>{quantity(n, foodFor(s, k)[2])}</b>
      </div>
    ))
  const ingredients = (
    <div>
      <h2>Ingredienser</h2>
      <p>
        {format(info.portionsMain)} portioner{m.left ? ' inkl. rester til i morgen' : ''}
      </p>
      {m.from && <p>Rester fra i går</p>}
      {ingredientRows(info.ingredients)}
      {!!Object.keys(info.optional).length && (
        <>
          <h3>Valgfrit</h3>
          <small>Kommer ikke automatisk på indkøbslisten</small>
          {ingredientRows(info.optional)}
        </>
      )}
    </div>
  )
  const removeButton = (className: string) =>
    s.meals[d] && (
      <button className={className + ' removeDinner'} onClick={() => open('remove')}>
        <Trash2 />
        <span>Fjern fra madplan</span>
      </button>
    )
  function review(dt: string) {
    select(dt)
    open('adjust')
  }
  const reply = d >= now && me && <MyReply s={s} d={d} me={me} save={save} />
  const agenda = (
    <Agenda
      s={s}
      d={d}
      me={me}
      open={(mine) => {
        setWeek(monday(d))
        filterCalendar(mine ? me : '')
        navigate(3, d)
      }}
    />
  )
  const easyButton = d === now && easyMeal(s, d) && (
    <button className="easyTonight line" onClick={() => open('easy')}>
      <Zap /> Gør det nemt i aften
    </button>
  )
  const tonight = (
    <>
      <div className="pageTitle spread">
        <h1>{d === now ? 'I aften' : day(d)}</h1>
        {dateNav}
      </div>
      <HouseholdWelcome family={family} today={d === now} settings={(page) => open('settings', page)} />
      <DinnerAlerts
        s={s}
        d={d}
        now={now}
        show={(dt, target) => {
          navigate(0, dt)
          open(target)
        }}
      />
      {d === now && base.preferences.reminders && (
        <PersonalReminders
          family={family}
          time={time}
          show={(r) => {
            if (r.kind === 'shopping') {
              selectTrip({ start: r.day, end: r.day, omit: [], manual: false })
              navigate(2, r.day)
            } else {
              navigate(0, r.day)
              if (r.kind === 'cooking') open('recipe')
              if (r.kind === 'tasks') open('roles')
              if (r.kind === 'reply')
                requestAnimationFrame(() =>
                  area.current?.querySelector('.quickReply')?.scrollIntoView({ block: 'center' }),
                )
            }
          }}
        />
      )}
      {!s.meals[d] ? (
        <>
          <section className="card freeNight">
            <CalendarDays />
            <h2>Ingen middag planlagt</h2>
            {d === now && !Object.keys(s.meals).length && !s.skipped?.[d] && (
              <button className="outline firstPlan" onClick={() => open('plan')}>
                Planlæg ugen
              </button>
            )}
            {s.skipped?.[d] && <p>Dagen er sprunget over i madplanen.</p>}
            <button className="primary" onClick={() => open('swap')}>
              <Plus />
              Tilføj en ret
            </button>
            {easyButton}
          </section>
          <div className="nightRows">
            {reply}
            {agenda}
          </div>
        </>
      ) : (
        <>
          <article className="hero card">
            <div className="heroPic">
              <img src={photo(m.recipe)} alt={r.title} />
              {easyButton}
              <button
                className={'heart icon ' + (fav ? 'fav' : '')}
                aria-pressed={!!fav}
                title="Familiens favoritter"
                onClick={toggle}
              >
                <Heart fill={fav ? 'currentColor' : 'none'} />
              </button>
            </div>
            <div className="heroInfo">
              <button className="dishTitle" onClick={() => open('recipe')}>
                {r.title}
              </button>
              {r.description && <p className="description">{r.description}</p>}
              <div className="dishFacts">
                {info.time} min. · {m.from ? 'Rester' : dietLabel(s, r)} · {m.people.length}{' '}
                {m.people.length === 1 ? 'person' : 'personer'}
                {m.left && ' · Ekstra til i morgen'}
              </div>
              {m.party && (
                <button className="line" onClick={() => open('party')}>
                  <PartyPopper />
                  Selskab kl. {m.party.time.replace(':', '.')}
                </button>
              )}
              {partyOver && <p className="warn">Tjek tidsrammen for selskabet.</p>}
              {!!conflicts.length && <Notices s={s} m={m} />}
              <div className="actions">
                {startBtn}
                <button className="outline" onClick={() => open('recipe')}>
                  Se opskrift
                </button>
              </div>
            </div>
          </article>
          <div className="nightRows">
            <button className="line wide" onClick={() => open('meal')} aria-label="Ret middag">
              <ChefHat />
              <span className="grow">
                {me && m.roles[0] === me
                  ? 'Du laver mad'
                  : cookName
                    ? cookName + ' laver mad'
                    : 'Vælg kok'}
                {serving && !m.party && ' · kl.\u00a0' + serving.replace(':', '.')}
                {!!jobs.length && <small>{jobs.join(' · ')}</small>}
              </span>
              <small>Ret middag</small>
              <ChevronRight />
            </button>
            {reply}
            {agenda}
            {prepList(d, false)}
            {!conflicts.length && <Notices s={s} m={m} />}
          </div>
        </>
      )}
    </>
  )
  const planned = dates.flatMap((dt) => (s.meals[dt] ? [s.meals[dt]] : []))
  const sameCount =
    planned.length > 0 && planned.every((a) => a.people.length === planned[0].people.length)
  const suggestions = activeSuggestions(s)
  const suggesters = Object.keys(s.people).filter(
    (id) => id === me || (s.people[id].type === 'home' && canEditProfile(base, id)),
  )
  const weekMore = (
    <>
      <button className="row wide" onClick={() => open('cookbook')}>
        <BookOpen /> Egne opskrifter <span className="grow" />
        <ChevronRight />
      </button>
      <button className="row wide" onClick={() => open('prep')}>
        <ListChecks /> Ugens forberedelse <span className="grow" />
        <ChevronRight />
      </button>
      {!!suggesters.length && (
        <button className="row wide" onClick={() => open('suggest')}>
          <Plus /> Foreslå en ret <span className="grow" />
          <ChevronRight />
        </button>
      )}
      {suggestions.map(([k, v]) => (
        <p key={k}>
          {s.people[k].name} foreslår {v}
        </p>
      ))}
    </>
  )
  const weekly = (
    <>
      <div className="pageTitle spread">
        <h1>Madplan</h1>
        <WeekNav w={w} change={setWeek} current={monday(now)} />
        <div className="barActions">
          <button className="primary planBtn" onClick={() => open('plan')}>
            Planlæg ugen
          </button>
          <button className="outline createShortcut" onClick={() => open('create')}>
            <Plus /> Ny opskrift
          </button>
        </div>
      </div>
      <div className="weekTools spread">
        <span>
          {sameCount && planned.length === 7
            ? planned[0].people.length +
              (planned[0].people.length === 1 ? ' person' : ' personer') +
              ' hele ugen'
            : planned.length + (planned.length === 1 ? ' middag' : ' middage')}
        </span>
        <button className="line" onClick={() => open('weekMore')}>
          {suggestions.length ? 'Flere valg · Forslag' : 'Flere valg'}
          <ChevronDown />
        </button>
      </div>
      <MealDays
        s={s}
        dates={dates}
        now={now}
        sameCount={sameCount && planned.length === 7}
        exchange={exchange}
        show={(dt, key) => {
          select(dt)
          open(key)
        }}
      />
    </>
  )
  const mealAction = (key: Panel, label: string, icon: React.ReactNode, extra?: string) => (
    <button className="row wide" onClick={() => open(key)}>
      {icon}
      <span className="grow">{label}</span>
      {extra && <small>{extra}</small>}
      <ChevronRight />
    </button>
  )
  const hasExtras = m.people.some(
    (k) => !m.skip.includes(k) && (m.extras[k] || allowed(s.people[k]).length),
  )
  const mealMenu = !s.meals[d] ? (
    <p>Der er ikke længere en middag på denne dag.</p>
  ) : (
    <div className="mealMenu">
      <div className="row dinnerSummary">
        <img className="thumb" src={photo(m.recipe)} alt="" />
        <span className="grow">
          <small>
            {day(d)} {date(d)} · {info.time} min.
          </small>
          <b>{r.title}</b>
        </span>
      </div>
      <Notices s={s} m={m} />
      {mealAction('recipe', 'Se opskrift', <BookOpen />)}
      {mealAction(
        'guest',
        'Deltagere og kok',
        <Users />,
        m.people.length + (m.people.length === 1 ? ' person' : ' personer'),
      )}
      {!m.left && !m.from && mealAction('swap', 'Vælg en anden ret', <Shuffle />)}
      {s.meals[d] &&
        !protectedMeal(m) &&
        mealAction('exchange', 'Byt med en anden dag', <ArrowLeftRight />)}
      {m.party && mealAction('party', 'Ret selskab', <PartyPopper />)}
      {m.from && <p>Rester fra i går. Redigér planen for rester på dagen før.</p>}
      <details>
        <summary>
          <Ellipsis />
          <span className="grow">
            Flere valg
            <small>
              {hasExtras ? 'Tilvalg, opgaver' : 'Opgaver'}
              {!m.from && !m.left && !m.party ? ', selskab' : ''} og lås
            </small>
          </span>
          <ChevronDown />
        </summary>
        {hasExtras && mealAction('extras', 'Tilvalg', <ChefHat />)}
        {mealAction('roles', 'Fordel opgaver', <Utensils />)}
        {s.meals[d] && <DinnerCopy s={s} person={me} d={d} />}
        {!m.left && !m.from && !m.party && mealAction('party', 'Middagsselskab', <PartyPopper />)}
        <button
          className="row wide"
          aria-pressed={m.locked}
          onClick={() => change({ locked: !m.locked })}
        >
          {tick(m.locked)}Lås retten i madplanen
        </button>
        {!m.from &&
          !m.party &&
          dates[6] !== d &&
          (m.left ||
            (!s.skipped?.[plus(d, 1)] &&
              !protectedMeal(s.meals[plus(d, 1)] || dinner(s, m.recipe)) &&
              batchDishes.has(m.recipe))) && (
            <button
              className="row wide"
              onClick={() => {
                const nd = plus(d, 1),
                  b = s.meals[nd] || dinner(s, m.recipe)
                const target = { ...newRecipe(b, m.recipe), from: !m.left }
                if (!m.left && restrictions(s, target).blocks.length) {
                  tell('Rester passer ikke til deltagernes kost.')
                  return
                }
                save({ ...s, meals: { ...s.meals, [d]: { ...m, left: !m.left }, [nd]: target } })
              }}
            >
              {tick(!!m.left)}
              <span>
                Lav ekstra til i morgen
                <small>Erstatter morgendagens ret. Lav en større portion i dag.</small>
              </span>
            </button>
          )}
        {tab !== 0 && (
          <button className="row wide" onClick={() => navigate(0, d)}>
            Vis middagen
            <ArrowRight />
          </button>
        )}
      </details>
      {removeButton('row wide')}
    </div>
  )
  const guestState = { ...s, people: { ...s.people, ...guestDraft } }
  const inParty = panels.includes('party')
  const attendee = draft || m
  const concurrent = !same(s.meals[d], baseline.current)
  const guestSheet = (
    <>
      {Object.entries(guestState.people)
        .filter(([id, p]) => selectablePerson(p) || m.people.includes(id) || !!guestDraft[id])
        .map(([id, p]) => {
          const yes = attendee.people.includes(id)
          return (
            <div className="row" key={id}>
              <button
                className="line grow"
                aria-pressed={yes}
                onClick={() =>
                  setDraft(
                    setAttendance(
                      attendee,
                      yes ? attendee.people.filter((k) => k !== id) : [...attendee.people, id],
                    ),
                  )
                }
              >
                {who(id, guestState)}
                <span className="grow">
                  {p.name}
                  <small>
                    {p.type === 'home' ? 'Husstand' : p.type === 'archived' ? 'Arkiveret' : 'Gæst'} ·{' '}
                    {p.diet === 'Uafklaret' ? 'Kost uafklaret' : p.diet}
                  </small>
                </span>
                {tick(yes, true)}
              </button>
              {p.type !== 'archived' && (canEditProfile(base, id) || !!guestDraft[id]) && (
                <button
                  className="icon"
                  title="Redigér profil"
                  onClick={() => {
                    edit(id)
                    open('add')
                  }}
                >
                  <Pencil size={16} />
                </button>
              )}
            </div>
          )
        })}
      <button
        className="outline wide"
        onClick={() => {
          edit('')
          open('add')
        }}
      >
        <Plus />
        Tilføj gæst
      </button>
      <label>
        Kok
        <select
          value={attendee.roles[0]}
          onChange={(e) => {
            const cook = e.target.value
            setDraft({
              ...attendee,
              roles: attendee.roles.map((id, i) => (i === 0 ? cook : id === cook ? '' : id)),
            })
          }}
        >
          <option value="">Aftales senere</option>
          {attendee.people.map((id) => (
            <option key={id} value={id}>
              {guestState.people[id].name}
            </option>
          ))}
        </select>
      </label>
      {!attendee.party && (
        <label>
          Spisetid denne dag
          <input
            type="time"
            value={attendee.serveAt || ''}
            onChange={(e) => setDraft({ ...attendee, serveAt: e.target.value })}
          />
          <small>
            {s.settings.dinnerTime
              ? 'Tomt felt bruger familiens spisetid kl. ' +
                s.settings.dinnerTime.replace(':', '.') +
                '.'
              : 'Vælg familiens faste spisetid under Husstandens indstillinger.'}
          </small>
        </label>
      )}
      <Notices s={guestState} m={attendee} full />
      {concurrent && <p className="warn">Dagen er ændret. Luk og åbn igen for at se den nye plan.</p>}
      <button
        className="primary wide sticky"
        disabled={
          concurrent ||
          !attendee.people.length ||
          attendee.people.every((k) => attendee.skip.includes(k))
        }
        onClick={() => {
          if (inParty) {
            if (save(guestState)) back()
          } else if (change({ ...attendee, step: 0 }, guestState)) {
            if (attendee.party && elapsed(guestState, attendee) > attendee.party.allow) {
              baseline.current = { ...attendee, step: 0 }
              setDraft(attendee)
              stack([...panels.slice(0, -1), 'party'])
            } else back()
          }
        }}
      >
        Gem · {attendee.people.length} personer
      </button>
    </>
  )
  const i = Math.min(m.step, info.steps.length - 1),
    step = info.steps[i],
    seconds = Math.max(0, Math.ceil(((m.timer || 0) - time) / 1000))
  const timer = seconds
    ? Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
    : 'Tiden er gået'
  const guide = (
    <section className="guide">
      <div className="spread">
        <h2>
          Trin {i + 1} af {info.steps.length}
        </h2>
        <button className="icon subtle" title="Luk madlavning" onClick={() => cook(false)}>
          <X />
        </button>
      </div>
      <div className="bar">
        <span style={{ width: (100 * (i + 1)) / info.steps.length + '%' }} />
      </div>
      <div className="guideGrid">
        <aside className="card">{ingredients}</aside>
        <div className="guideMain">
          <img src={photo(m.recipe)} alt={r.title} />
          <h1>{step[0]}</h1>
          <p>{step[1]}</p>
          {m.timer ? (
            <button className="outline wide" onClick={() => change({ timer: undefined })}>
              <Timer />
              {timer} · Nulstil
            </button>
          ) : (
            step[2] && (
              <button
                className="outline wide"
                onClick={() => change({ timer: Date.now() + step[2]! * 60000 })}
              >
                <Timer />
                Start ur · {step[2]} min.
              </button>
            )
          )}
          <Notices s={s} m={m} full />
          <button className="row wide" onClick={() => open('recipe')}>
            <BookOpen />
            Vis opskrift
          </button>
          {ai && <Question data={s} m={m} />}
        </div>
      </div>
      <div className="actions guideActions">
        <button className="outline" onClick={() => (i ? change({ step: i - 1 }) : cook(false))}>
          <ArrowLeft />
          Tilbage
        </button>
        <button
          className="primary"
          disabled={!!conflicts.length}
          onClick={() => (i === info.steps.length - 1 ? open('done') : change({ step: i + 1 }))}
        >
          {i === info.steps.length - 1 ? 'Færdig' : 'Næste'}
          <ArrowRight />
        </button>
      </div>
    </section>
  )
  const title: Record<Panel, string> = {
    easy: 'Gør det nemt i aften',
    easyReview: easyChoice?.swap ? 'Byt med en anden dag' : 'I aften',
    guest: 'Deltagere og kok',
    add: person ? 'Redigér profil' : 'Tilføj gæst',
    exchange: 'Byt med en anden dag',
    remove: 'Fjern middag?',
    swap: s.meals[d] ? 'Vælg en anden ret' : 'Tilføj en ret',
    create: 'Ny opskrift',
    aiRecipe: 'Ny opskrift med AI',
    editRecipe: target.id === undefined ? 'Skriv opskrift' : 'Redigér opskrift',
    cookbook: 'Egne opskrifter',
    roles: 'Fordel opgaver',
    weekMore: 'Flere valg',
    adjust: day(d) + ' ' + date(d),
    meal: 'Ret middag',
    recipe: r.title,
    party: 'Middagsselskab',
    plan: 'Planlæg aftensmad',
    prep: 'Ugens forberedelse',
    extras: 'Tilvalg til retten',
    settings: 'Indstillinger',
    suggest: 'Foreslå en ret',
    done: 'Velbekomme!',
  }
  return (
    <>
      {!cooking && (
        <header>
          <div className="headerInner">
            <button className="brand" aria-label="Nemt" onClick={() => navigate(0)}>
              <img src="/mark.svg" alt="" />
              <span>Nemt</span>
            </button>
            <h1 className="mobileTitle">{!tab && d !== now ? day(d) : tabs[tab]}</h1>
            <nav aria-label="Hovedmenu">
              {tabs.map((t, j) => (
                <button
                  key={t}
                  aria-current={tab === j ? 'page' : undefined}
                  onClick={() => navigate(j, j ? d : now)}
                >
                  {[<Sunset />, <CalendarDays />, <ShoppingBasket />, <Users />][j]}
                  {t}
                </button>
              ))}
            </nav>
            <button className="profile" aria-label="Indstillinger" onClick={() => open('settings')}>
              <AccountAvatar handle={base.handle} id={base.personId} people={s.people} />
              <span className="accountName">
                {(base.personId && s.people[base.personId]?.name) || base.handle}
              </span>
              <ChevronDown size={17} />
            </button>
          </div>
        </header>
      )}
      <main ref={area} className={cooking ? 'cooking' : ''}>
        <div className="container">
          {family.status && (
            <p className="hint" role="status">
              {family.status}
            </p>
          )}
          {!cooking &&
            Object.entries(s.meals)
              .filter(([, v]) => v.timer)
              .map(([k, v]) => (
                <button
                  key={k}
                  className="pill"
                  onClick={() => {
                    select(k)
                    cook(true)
                  }}
                >
                  <Timer />
                  {recipeFor(s, v.recipe).title} ·{' '}
                  {k === d ? timer : Math.max(0, Math.ceil((v.timer! - time) / 1000)) + ' sek.'}
                </button>
              ))}
          {cooking ? (
            guide
          ) : tab === 0 ? (
            tonight
          ) : tab === 1 ? (
            weekly
          ) : tab === 3 ? (
            <Family
              s={s}
              me={me}
              filter={calendarFilter}
              select={filterCalendar}
              review={review}
              w={w}
              now={now}
              setWeek={setWeek}
              save={save}
              plan={() => open('plan')}
              ai={ai}
              tell={tell}
            />
          ) : (
            <Shop
              key={base.accountId}
              accountId={base.accountId}
              preferences={base.preferences}
              dismiss={async (key, last) => {
                await family.manage({ action: 'preference', patch: { dismissed: { [key]: last } } })
              }}
              reorders={!!base.reorders}
              setReorders={(value) => family.setShoppingPreference('reorders', value)}
              carryover={!!base.carryover}
              setCarryover={(value) => family.setShoppingPreference('carryover', value)}
              ai={ai}
              trip={trip}
              selectTrip={selectTrip}
              s={s}
              w={w}
              setWeek={setWeek}
              save={save}
              online={s.settings.allowConnections !== false}
              tell={tell}
            />
          )}
        </div>
      </main>
      {panel && (
        <Sheet key={panel} title={title[panel]} back={back} prev={panels.length > 1}>
          {panel === 'settings' && (
            <Settings initial={settingsStart} family={family} save={save} tell={tell} />
          )}
          {panel === 'weekMore' && weekMore}
          {panel === 'easy' && (
            <EasyOptions
              s={s}
              d={d}
              choose={(choice) => {
                setEasyChoice(choice)
                open('easyReview')
              }}
            />
          )}
          {panel === 'easyReview' && easyChoice && (
            <EasyReview
              s={s}
              now={now}
              choice={easyChoice}
              commit={({ data, undo }) => {
                if (save(data)) {
                  close()
                  tell(undo)
                }
              }}
            />
          )}
          {panel === 'adjust' && (
            <ReviewDinner
              s={s}
              d={d}
              close={close}
              remove={() => open('remove')}
              save={(data) => {
                if (save(data)) {
                  close()
                  tell('Madplanen er opdateret')
                }
              }}
            />
          )}
          {panel === 'meal' && mealMenu}
          {panel === 'remove' && (
            <RemoveDinner
              s={s}
              d={d}
              cancel={back}
              commit={(data, undo) => {
                if (save(data)) {
                  close()
                  tell(undo)
                }
              }}
            />
          )}
          {panel === 'guest' && guestSheet}
          {panel === 'add' && (
            <ProfileForm
              owner={base.owner}
              initial={guestState.people[person] || profile('', 'once')}
              submit={(p) => {
                const key = person || uid()
                staged({ ...guestDraft, [key]: p })
                setDraft(person ? attendee : setAttendance(attendee, [...attendee.people, key]))
                back()
              }}
            />
          )}
          {panel === 'roles' &&
            roles.map((t, j) => (
              <label key={t}>
                {t}
                <select
                  value={m.roles[j]}
                  onChange={(e) =>
                    change({ roles: m.roles.map((p, k) => (j === k ? e.target.value : p)) })
                  }
                >
                  <option value="">Ikke fordelt</option>
                  {m.people.map((k) => (
                    <option key={k} value={k}>
                      {s.people[k].name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          {panel === 'extras' && (
            <>
              <p>Alle får den samme hovedret. Servér tilvalg i separate skåle.</p>
              {m.people
                .filter((k) => !m.skip.includes(k))
                .map((k) => (
                  <label key={k}>
                    {s.people[k].name}
                    <select
                      disabled={!allowed(s.people[k]).length}
                      value={m.extras[k] || ''}
                      onChange={(e) => {
                        const extras = { ...m.extras }
                        if (e.target.value) extras[k] = e.target.value as 'fish' | 'meat'
                        else delete extras[k]
                        change({ extras })
                      }}
                    >
                      <option value="">Intet tilvalg · {s.people[k].diet}</option>
                      {allowed(s.people[k]).map((v) => (
                        <option key={v} value={v}>
                          {foods[v][0]} · {format(75 * s.people[k].portion)} g
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              <Notices s={s} m={m} />
              <button className="primary wide" onClick={back}>
                Færdig
              </button>
            </>
          )}
          {panel === 'create' && (
            <>
              <button className="row wide bookEntry" onClick={() => editRecipe({})}>
                <Pencil />
                <span className="grow">
                  Skriv selv<small>Ingredienser, portioner og trin</small>
                </span>
                <ChevronRight />
              </button>
              {ai && (
                <button className="row wide bookEntry" onClick={() => open('aiRecipe')}>
                  <Sparkles />
                  <span className="grow">
                    Lav med AI<small>Brug en idé, et link eller et billede</small>
                  </span>
                  <ChevronRight />
                </button>
              )}
              <button className="row wide bookEntry" onClick={() => open('cookbook')}>
                <BookOpen />
                <span className="grow">
                  Egne opskrifter<small>Find og redigér familiens opskrifter</small>
                </span>
                <ChevronRight />
              </button>
            </>
          )}
          {panel === 'cookbook' && <Cookbook s={s} edit={(id) => editRecipe({ id })} />}
          {panel === 'editRecipe' && (
            <RecipeEditor
              s={s}
              ai={ai}
              target={target}
              cancel={back}
              commit={(next, message) => {
                if (!save(next)) return false
                if (target.date) back()
                else stack(['cookbook'])
                tell(message)
                return true
              }}
            />
          )}
          {panel === 'aiRecipe' && ai && (
            <NewRecipe
              s={s}
              d={now}
              meal={dinner(s, 0)}
              saveOnly
              choose={(id, recipe) => {
                if (
                  recipe &&
                  save({
                    ...s,
                    custom: { ...s.custom, [id]: recipe },
                    likes: { ...s.likes, [id]: true },
                  })
                ) {
                  close()
                  tell('Gemt i Favoritter · Vælg retten, når I planlægger')
                }
              }}
            />
          )}
          {panel === 'exchange' && <ExchangePicker s={s} from={d} exchange={exchange} />}
          {panel === 'swap' && (
            <RecipePicker
              personal={personal}
              togglePrivate={togglePrivate}
              s={s}
              meal={m}
              d={d}
              ai={ai}
              exclude={!!s.meals[d]}
              like={(id) => save({ ...s, likes: { ...s.likes, [id]: !s.likes[id] } })}
              choose={(id, recipe, like) => {
                if (
                  saveDinner(d, newRecipe(m, id), {
                    ...s,
                    ...(s.meals[d] ? { feedback: rejected(s, [m.recipe]) } : {}),
                    ...(recipe ? { custom: { ...s.custom, [id]: recipe } } : {}),
                    ...(like ? { likes: { ...s.likes, [id]: true } } : {}),
                  })
                ) {
                  close()
                  tell(s.meals[d] ? 'Retten er skiftet' : 'Retten er føjet til madplanen')
                }
              }}
            />
          )}
          {panel === 'recipe' && (
            <>
              <img className="cover" src={photo(m.recipe)} alt="" />
              <div className="spread editRecipeLink">
                <small>
                  {info.time} min. i alt · {info.active} min. aktiv tid
                </small>
                {!cooking && s.meals[d] && (
                  <button className="line" onClick={() => editRecipe({ id: m.recipe, date: d })}>
                    <Pencil />
                    Redigér opskrift
                  </button>
                )}
              </div>
              {rating}
              <Notices s={s} m={m} full />
              {ingredients}
              <h2>Sådan gør du</h2>
              {info.steps.map(([t, v], j) => (
                <p key={j}>
                  <b>{/^Trin \d+$/.test(t) ? 'Trin ' + (j + 1) : j + 1 + '. ' + t}</b>
                  <br />
                  {v}
                </p>
              ))}
              <p>{storage}</p>
              <small>
                {s.written?.[m.recipe]
                  ? s.written[m.recipe].saved
                    ? 'Egen opskrift'
                    : 'Tilpasset middag'
                  : s.custom?.[m.recipe]
                    ? 'AI-opskrift · Tjek altid allergener, mængder og tilberedning.'
                    : 'Opskrift fra Nemt · Portionsbillede til inspiration'}
              </small>
              <Sources sources={r.sources} />
              <a
                className="row"
                href="https://www.foodsafety.gov/keep-food-safe/4-steps-to-food-safety"
                target="_blank"
                rel="noreferrer"
              >
                Læs om sikker opbevaring (engelsk)
              </a>
              {ai && <Question data={s} m={m} />}
              {(!s.written?.[m.recipe] || s.written[m.recipe].saved) && (
                <button
                  className="outline wide"
                  aria-pressed={privateFavourite}
                  onClick={() => togglePrivate(m.recipe)}
                >
                  <Heart fill={privateFavourite ? 'currentColor' : 'none'} />
                  {privateFavourite ? 'Fjern fra Mine favoritter' : 'Gem i Mine favoritter'}
                </button>
              )}
              <button className="row wide" onClick={toggle}>
                <Heart fill={fav ? 'currentColor' : 'none'} />
                {fav ? 'Fjern fra familiens favoritter' : 'Gem i familiens favoritter'}
              </button>
              {!cooking && !conflicts.length && startBtn}
            </>
          )}
          {panel === 'party' && draft?.party && (
            <EventEditor
              d={d}
              s={s}
              draft={draft}
              patch={setDraft}
              guests={() => open('guest')}
              commit={(v) => {
                if (concurrent) {
                  tell('Dagen er ændret. Åbn planlægningen igen.')
                  return
                }
                if (change(v)) back()
              }}
              ai={ai}
            />
          )}
          {panel === 'plan' && (
            <Proposal
              owner={base.owner}
              personal={personal}
              togglePrivate={togglePrivate}
              s={s}
              w={w}
              now={now}
              ai={ai}
              commit={(v, start, end) => {
                if (save(v)) {
                  setTab(1)
                  selectTrip({ start, end, omit: [], manual: true })
                  select(start)
                  area.current?.scrollTo(0, 0)
                  close()
                  tell('Madplanen er gemt')
                }
              }}
            />
          )}
          {panel === 'prep' &&
            (planned.length ? (
              <div className="weekPrep">
                <p>Gem snitning og tilberedning til selve dagen.</p>
                {dates.map((dt) => prepList(dt, true))}
                <p>{storage}</p>
              </div>
            ) : (
              <p>Ingen middage planlagt i denne uge.</p>
            ))}
          {panel === 'suggest' &&
            suggesters.map((k) => (
              <label key={k}>
                {s.people[k].name}
                <input
                  maxLength={90}
                  placeholder="Skriv dit forslag"
                  value={s.suggest[k] || ''}
                  onChange={(e) => save({ ...s, suggest: { ...s.suggest, [k]: e.target.value } })}
                />
              </label>
            ))}
          {panel === 'done' && (
            <>
              {rating}
              <p>{storage}</p>
              <button
                className="primary wide"
                onClick={() => {
                  change({ step: 0, timer: undefined }, fav ? s : favouriteRecipe(s, m.recipe))
                  close()
                  cook(false)
                }}
              >
                <Heart />
                Lav igen
              </button>
              <button
                className="outline wide"
                onClick={() => {
                  change({ step: 0, timer: undefined })
                  close()
                  cook(false)
                }}
              >
                Afslut
              </button>
            </>
          )}
          {typeof toast === 'string' && toast && (
            <div className="toast" role="status">
              {toast}
            </div>
          )}
        </Sheet>
      )}
      {family.conflict && (
        <Sheet title="Samtidige ændringer" back={() => {}}>
          <p>
            To enheder har ændret det samme. Du kan beholde din udgave af konflikterne eller hente
            familiens plan og kassere dine lokale ændringer.
          </p>
          <button className="primary wide" onClick={() => family.resolve(true)}>
            Behold mine rettelser
          </button>
          <button className="outline wide" onClick={() => family.resolve(false)}>
            Hent familiens udgave
          </button>
        </Sheet>
      )}
      {!panel &&
        toast &&
        (typeof toast === 'string' ? (
          <div className="toast" role="status">
            {toast}
          </div>
        ) : (
          <div className="toast exchangeToast" role="status">
            <span>
              {'replacement' in toast
                ? 'Ny ret til i aften'
                : 'removed' in toast
                  ? 'Middag fjernet · ' + day(toast.date)
                  : (monday(toast.from) === monday(toast.to)
                      ? day(toast.from) + ' og ' + day(toast.to).toLowerCase()
                      : date(toast.from) + ' og ' + date(toast.to)) + ' er byttet'}
            </span>
            <button onClick={() => undoChange(toast)}>Fortryd</button>
          </div>
        ))}
    </>
  )
}
function RemoveDinner({
  s,
  d,
  cancel,
  commit,
}: {
  s: Data
  d: string
  cancel: () => void
  commit: (data: Data, undo: RemovedDinner) => void
}) {
  const [initial] = useState(s)
  const result = removeDinner(s, d, initial.meals)
  if ('error' in result)
    return (
      <>
        <p role="alert">{result.error}</p>
        <button className="outline" onClick={cancel}>
          Tilbage
        </button>
      </>
    )
  const { removed, linked } = result.undo
  return (
    <>
      <div className="row dinnerSummary">
        <img className="thumb" src={photo(removed.recipe)} alt="" />
        <span className="grow">
          <small>
            {day(d)} {date(d)} · {removed.people.length} pers.
          </small>
          <b>{recipeFor(s, removed.recipe).title}</b>
        </span>
      </div>
      <p>Dagen står uden middag, og indkøbslisten opdateres. Du kan tilføje en ret igen senere.</p>
      {removed.locked && (
        <p className="warn">Retten er låst. Hvis du fortsætter, fjernes den alligevel.</p>
      )}
      {removed.party && <p className="warn">Alle retter i selskabsmenuen fjernes.</p>}
      {(!!removed.step || !!removed.timer) && (
        <p className="warn">Madlavningen afbrydes, og et eventuelt ur stopper.</p>
      )}
      {linked && (
        <p className="hint">
          {day(linked.date)} {date(linked.date)} ·{' '}
          {removed.left
            ? 'I skal lave retten fra bunden, da der ikke længere er rester.'
            : 'Retten bliver i madplanen uden ekstra portioner til næste dag.'}
        </p>
      )}
      <div className="removeActions">
        <button className="outline" onClick={cancel}>
          Annuller
        </button>
        <button className="primary" onClick={() => commit(result.data, result.undo)}>
          <Trash2 />
          Fjern middag
        </button>
      </div>
    </>
  )
}

function EventEditor({
  s,
  d,
  draft,
  patch,
  guests,
  commit,
  ai,
}: {
  s: Data
  d: string
  draft: Meal
  patch: (m: Meal) => void
  guests: () => void
  commit: (m: Meal) => void
  ai: boolean
}) {
  const p = draft.party!,
    info = details(s, d, draft),
    cost = estimate(shopping({ ...s, meals: { ...s.meals, [d]: draft } }, monday(d), d), d)
  const update = (patches: Partial<Party>) => patch({ ...draft, party: { ...p, ...patches } })
  const [answer, setAnswer] = useState('')
  const invalid =
    !!restrictions(s, draft).blocks.length ||
    !p.time ||
    !p.allow ||
    info.time > p.allow ||
    (p.budget > 0 && cost.consumption > p.budget)
  return (
    <>
      <p>
        {day(d)} {date(d)}
      </p>
      <button className="row wide" onClick={guests}>
        <Users />
        <span className="grow">Hvem spiser med?</span>
        {draft.people.length}
        <ChevronRight />
      </button>
      <div className="pair">
        <label>
          Servering
          <input type="time" value={p.time} onChange={(e) => update({ time: e.target.value })} />
        </label>
        <Num title="Tid i min." value={p.allow} onChange={(allow) => update({ allow })} max={720} />
      </div>
      <Num title="Budget i kr. (valgfrit)" value={p.budget} onChange={(budget) => update({ budget })} />
      <h2>Menu</h2>
      {(['Forret', 'Hovedret', 'Tilbehør', 'Dessert'] as const).map((title) => {
        const main = title === 'Hovedret',
          course = main ? draft : p.courses[title]
        const choices = main
          ? recipeIds(s)
          : title === 'Dessert'
            ? [9]
            : title === 'Forret'
              ? [7, 10, 5]
              : [10, 7, 3]
        function modify(recipe: number, skip: string[]) {
          if (title === 'Hovedret') patch({ ...draft, recipe, skip })
          else {
            const courses = { ...p.courses }
            if (recipe < 0) delete courses[title]
            else courses[title] = { recipe, skip }
            update({ courses })
          }
        }
        return (
          <div key={title}>
            <label>
              {title}
              <select
                value={course?.recipe ?? -1}
                onChange={(e) => modify(Number(e.target.value), course?.skip || [])}
              >
                {!main && <option value={-1}>Ingen</option>}
                {choices.map((id) => (
                  <option key={id} value={id}>
                    {recipeFor(s, id).title}
                  </option>
                ))}
              </select>
            </label>
            {course && (
              <details>
                <summary>
                  <Users />
                  {draft.people.filter((k) => !course.skip.includes(k)).length} spiser med
                </summary>
                {draft.people.map((k) => (
                  <button
                    className="row wide"
                    key={k}
                    onClick={() =>
                      modify(
                        course.recipe,
                        course.skip.includes(k)
                          ? course.skip.filter((i) => i !== k)
                          : [...course.skip, k],
                      )
                    }
                  >
                    {tick(!course.skip.includes(k))}
                    {s.people[k].name}
                  </button>
                ))}
              </details>
            )}
          </div>
        )
      })}
      <Notices s={s} m={draft} full />
      <h2>Tidsplan</h2>
      <p className={info.time > p.allow ? 'warn' : ''}>
        {info.time} min. i alt · {info.active} min. aktiv tid
        {info.time > p.allow ? ' · Afsæt mere tid eller vælg færre retter.' : ''}
      </p>
      {p.time &&
        timeline(s, draft).map(([time, text], idx) => (
          <div className="row timeline" key={idx}>
            <b>{time}</b>
            {text}
          </div>
        ))}
      {draft.people.length > 4 && (
        <p className="hint">
          Tjek plads på pander og i ovn. Vi regner med fire portioner pizza eller seks portioner pr.
          hold. Brug flere gryder eller sæt ekstra tid af.
        </p>
      )}
      <p>
        {cost.complete
          ? 'Forbrug: ' + money(cost.consumption)
          : 'Priser mangler. Budgettet kan ikke bekræftes.'}
        {p.budget > 0 && cost.consumption > p.budget && ' Over budget.'}
      </p>
      {ai && (
        <>
          <button
            className="outline wide"
            disabled={answer === 'Planlægger …'}
            onClick={async () => {
              setAnswer('Planlægger …')
              try {
                const v = await chef(
                  s,
                  [draft],
                  'Foreslå en hovedret, koordinér menu og giv en kort tidsplan med forberedelse dagen før.',
                  'party',
                )
                if (v.ids.length && rank(s, draft, d).includes(v.ids[0]))
                  patch({ ...draft, recipe: v.ids[0] })
                setAnswer(v.answer)
              } catch {
                setAnswer('AI er ikke tilgængelig. Brug tidsplanen ovenfor.')
              }
            }}
          >
            <Sparkles />
            Få forslag til menu og tidsplan
          </button>
          <p>{answer}</p>
        </>
      )}
      {s.meals[d]?.party && (
        <button
          className="outline wide"
          onClick={() => commit({ ...newRecipe(draft, draft.recipe), party: undefined, skip: [] })}
        >
          Skift til almindelig middag
        </button>
      )}
      <button
        className="primary wide sticky"
        disabled={invalid}
        onClick={() => commit(newRecipe(draft, draft.recipe))}
      >
        Gem selskab
      </button>
    </>
  )
}
