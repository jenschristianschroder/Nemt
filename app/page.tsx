'use client'
import { useState, useEffect, useRef } from 'react'
import {
  Sunset,
  CalendarDays,
  ShoppingBasket,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Heart,
  Leaf,
  Shuffle,
  Play,
  Users,
  ClipboardCheck,
  Pencil,
  ChefHat,
  Plus,
  BookOpen,
  Clock3,
  Check,
  Utensils,
  ArrowRight,
  ArrowLeft,
  Timer,
  X,
  LockKeyhole,
  LockKeyholeOpen,
  PartyPopper,
  Sparkles,
  ListChecks,
  RefreshCw,
} from 'lucide-react'
import { recipes, photo, foods, mainIds } from '../lib/recipes'
import {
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
  courses,
  restrictions,
  quantity,
  format,
  allowed,
  storage,
  elapsed,
  profile,
  setAttendance,
  residents,
  uid,
  shopping,
  estimate,
  money,
  timeline,
  schema,
} from '../lib/model'
import { Sheet, Avatar, tick, Meta, Notices, WeekNav, Num, Question } from './ui'
import { useFamily } from './session'
import { Settings, ProfileForm } from './settings'
import { Shop } from './shop'
import { same } from '../lib/sync'
import { chef } from '../lib/clientChef'
type Panel =
  | 'settings'
  | 'guest'
  | 'add'
  | 'swap'
  | 'roles'
  | 'recipe'
  | 'meal'
  | 'party'
  | 'plan'
  | 'prep'
  | 'extras'
  | 'suggest'
  | 'done'
const tabs = ['I aften', 'Madplan', 'Indkøb']
const newRecipe = (m: Meal, recipe: number): Meal => ({
  ...m,
  recipe,
  prep: [],
  step: 0,
  timer: undefined,
})
export default function App() {
  const family = useFamily()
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
  const [now, setNow] = useState(today),
    [d, select] = useState(now),
    [w, setWeek] = useState(monday(now)),
    [tab, setTab] = useState(0),
    [panels, stack] = useState<Panel[]>([]),
    [cooking, cook] = useState(false),
    [draft, setDraft] = useState<Meal>(),
    [offset, setOffset] = useState(0),
    [toast, tell] = useState(''),
    [time, clock] = useState(Date.now),
    [person, edit] = useState(''),
    [guestDraft, staged] = useState<Record<string, Person>>({})
  const area = useRef<HTMLElement>(null),
    scroll = useRef([0, 0, 0])
  useEffect(() => {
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
    m = s.meals[d] || dinner(s, rank(s, dinner(s, 0), monday(d))[0] ?? 0),
    r = recipes[m.recipe],
    info = details(s, d, m),
    fav = s.likes[m.recipe],
    conflicts = restrictions(s, m).blocks,
    dates = week(w)
  const baseline = useRef<Meal | undefined>(undefined)
  const open = (v: Panel) => {
    if ((v === 'guest' && panel !== 'party') || v === 'party') baseline.current = s.meals[d]
    if (v === 'guest') {
      setDraft(draft && panel === 'party' ? draft : m)
      staged({})
    }
    if (v === 'swap') setOffset(0)
    if (v === 'party')
      setDraft({ ...m, party: m.party || { time: '18:30', allow: 90, budget: 0, courses: {} } })
    stack([...panels, v])
  }
  const close = () => stack([])
  const back = () => stack((p) => p.slice(0, -1))
  const save = (data: Data) => {
    const parsed = schema.safeParse(data)
    if (!parsed.success) {
      tell('Kontrollér felterne og deltagere. Ændringerne blev ikke gemt.')
      return false
    }
    family.update(parsed.data)
    return true
  }
  const change = (patch: Partial<Meal>, state = s) =>
    save({ ...state, meals: { ...state.meals, [d]: { ...m, ...patch } } })
  function navigate(i: number, when = now) {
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
    if (!s.meals[when])
      save({
        ...s,
        meals: { ...s.meals, [when]: dinner(s, rank(s, dinner(s, 0), monday(when))[0] ?? 0) },
      })
  }
  function toggle() {
    save({ ...s, likes: { ...s.likes, [m.recipe]: !fav } })
    tell(fav ? 'Fjernet fra favoritter' : 'Gemt som favorit · Lav igen')
  }
  function start() {
    if (conflicts.length) {
      open('recipe')
      return
    }
    if (!s.meals[d]) change({})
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
    const t = setTimeout(() => tell(''), 3000)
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
  const who = (p: string, state = s) => <Avatar id={p} name={state.people[p]?.name || 'Husstand'} />
  const guests = (
    <section className="card attendance">
      <button className="spread wide" onClick={() => open('guest')}>
        <h2 className="line">
          <Users />
          Hvem spiser med?
        </h2>
        <span className="edit">
          <Pencil size={17} />
        </span>
      </button>
      <div className="attendees">
        {m.people.map((k) => (
          <button
            key={k}
            className="person"
            aria-label={s.people[k].name + ' · Fordel opgaver'}
            onClick={() => open('roles')}
          >
            {who(k)}
            <span>
              <b>{s.people[k].name}</b>
              <small>{roles.filter((_, i) => m.roles[i] === k).join(' · ') || 'Spiser med'}</small>
            </span>
          </button>
        ))}
        <button className="addPerson" aria-label="Tilføj gæst" onClick={() => open('guest')}>
          <Plus />
        </button>
      </div>
      <button className="row cookRole" onClick={() => open('roles')}>
        <ChefHat />
        <span>{cookName ? cookName + ' laver mad' : 'Vælg kok'}</span>
      </button>
      <button className="row wide" onClick={() => open('extras')}>
        <ChefHat />
        Tilvalg til retten
        <span className="grow" />
        <small>{Object.keys(m.extras).length || 'Ingen'}</small>
        <ChevronRight />
      </button>
    </section>
  )
  const prep = (
    <section className="card preparation">
      <div className="spread">
        <h2 className="line">
          <ClipboardCheck />
          Forberedelse
        </h2>
        <span className="pill">
          {info.prep.filter((x) => m.prep.includes(x)).length} af {info.prep.length}
        </span>
      </div>
      {info.prep.map((x) => (
        <button
          key={x}
          className={'wide row task ' + (m.prep.includes(x) ? 'strike' : '')}
          onClick={() =>
            change({ prep: m.prep.includes(x) ? m.prep.filter((t) => t !== x) : [...m.prep, x] })
          }
        >
          {tick(m.prep.includes(x), true)}
          {x}
        </button>
      ))}
    </section>
  )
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
  const ingredients = (
    <div>
      <h2>Ingredienser</h2>
      <p>
        {format(info.portionsMain)} portioner{m.left ? ' inkl. rester til i morgen' : ''}
      </p>
      {m.from && <p>Rester fra i går</p>}
      {Object.entries(info.ingredients).map(([k, n]) => (
        <div key={k} className="spread row">
          <span>{foods[k][0]}</span>
          <b>{quantity(n, foods[k][2])}</b>
        </div>
      ))}
    </div>
  )
  const tonight = (
    <>
      <div className="pageTitle spread">
        <h1>
          {d === now ? 'I aften' : day(d)}
          <svg className="rays" viewBox="0 0 35 36">
            <path
              d="M4 13L7 3M13 18L25 7M18 27L31 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="4"
              strokeLinecap="round"
            />
          </svg>
        </h1>
        {dateNav}
      </div>
      <article className="hero card">
        <div className="heroPic">
          <img src={photo(m.recipe)} alt={r.title} />
          <button
            className={'heart icon ' + (fav ? 'fav' : '')}
            aria-pressed={!!fav}
            title="Lav igen"
            onClick={toggle}
          >
            <Heart fill={fav ? 'currentColor' : 'none'} />
          </button>
        </div>
        <div className="heroInfo">
          <div className="spread">
            <span className="pill veg">
              <Leaf size={16} />
              {m.from ? 'Rester' : r.vegan ? 'Vegansk' : 'Vegetarisk'}
            </span>
            {m.party && (
              <button className="line" onClick={() => open('party')}>
                <PartyPopper />
                kl. {m.party.time.replace(':', '.')}
              </button>
            )}
          </div>
          <button className="dishTitle" onClick={() => open('recipe')}>
            {r.title}
          </button>
          <p className="description">{r.description}</p>
          <Meta time={info.time} count={m.people.length} easy={info.active <= 18} />
          {partyOver && <p className="warn">Tjek tidsrammen for selskabet.</p>}
          {!!conflicts.length && <p className="warn">{conflicts[0]}</p>}
          <div className="actions">
            {startBtn}
            <button
              className="outline swap"
              onClick={() => (m.from || m.left ? open('meal') : open('swap'))}
              aria-label="Byt ret"
            >
              <Shuffle />
              <span>Byt ret</span>
            </button>
          </div>
        </div>
      </article>
      <div className="columns">
        {guests}
        {prep}
      </div>
      <div className="below">
        <button className="line" onClick={() => open('recipe')}>
          <BookOpen />
          Se opskrift og ingredienser
          <ChevronRight />
        </button>
        <button className="line" onClick={() => open('roles')}>
          <Utensils />
          Fordel opgaver
          <ChevronRight />
        </button>
      </div>
      <Notices s={s} m={m} />
    </>
  )
  const weekly = (
    <>
      <div className="pageTitle spread">
        <h1>Madplan</h1>
        <WeekNav w={w} change={setWeek} />
        <button className="primary planBtn" onClick={() => open('plan')}>
          <Sparkles />
          Planlæg ugen
        </button>
      </div>
      <div className="days">
        {dates.map((dt) => {
          const a = s.meals[dt],
            t = a ? elapsed(s, a, s.meals[plus(dt, 1)]) : 0
          return (
            <article
              className={'card day ' + (dt === now ? 'today ' : '') + (a?.party ? 'event' : '')}
              key={dt}
            >
              <button
                className="dayBody"
                onClick={() => {
                  select(dt)
                  if (!a) {
                    save({
                      ...s,
                      meals: { ...s.meals, [dt]: dinner(s, rank(s, dinner(s, 0), w)[0] ?? 0) },
                    })
                  }
                  open('meal')
                }}
              >
                <span className="dayDate">
                  {day(dt)} <span>{Number(dt.slice(-2))}.</span>
                </span>
                {a ? (
                  <>
                    <img src={photo(a.recipe)} alt="" />
                    <span className="dayName">{recipes[a.recipe].title}</span>
                    <span className="dayMeta">
                      <span>
                        <Clock3 />
                        {t} min.
                      </span>
                      <span>
                        <Users />
                        {a.people.length} pers.
                      </span>
                    </span>
                    {a.party && (
                      <small>
                        <PartyPopper />
                        {a.party.time.replace(':', '.')}
                      </small>
                    )}
                    {a.from && <small>Rester</small>}
                    {restrictions(s, a).blocks.length > 0 && <small className="warn">Tjek kost</small>}
                  </>
                ) : (
                  <span className="empty">
                    <Plus />
                    Vælg ret
                  </span>
                )}
              </button>
              {a && (
                <div className="dayFoot">
                  <button
                    className="icon"
                    aria-label="Byt ret"
                    disabled={a.from || a.left}
                    onClick={() => {
                      select(dt)
                      open('swap')
                    }}
                  >
                    <Shuffle />
                  </button>
                  <button
                    className="icon"
                    title={a.locked ? 'Lås op' : 'Lås ret'}
                    onClick={() =>
                      save({ ...s, meals: { ...s.meals, [dt]: { ...a, locked: !a.locked } } })
                    }
                  >
                    {a.locked ? <LockKeyhole /> : <LockKeyholeOpen />}
                  </button>
                </div>
              )}
            </article>
          )
        })}
      </div>
      <div className="columns">
        <button className="card row" onClick={() => open('prep')}>
          <ListChecks />
          Ugens forberedelse
          <span className="grow" />
          <ChevronRight />
        </button>
        <button className="card row" onClick={() => open('suggest')}>
          <Plus />
          Foreslå en ret
          <span className="grow" />
          <ChevronRight />
        </button>
      </div>
      {Object.entries(s.suggest).map(
        ([k, v]) =>
          v && (
            <p key={k}>
              {s.people[k]?.name} foreslår {v}
            </p>
          ),
      )}
    </>
  )
  const mealMenu = (
    <>
      <button className="row wide" onClick={() => open('recipe')}>
        <img className="thumb" src={photo(m.recipe)} alt="" />
        <b className="grow">
          {r.title}
          <small>
            {info.time} min. · {info.active} min. aktiv tid
          </small>
        </b>
        <ChevronRight />
      </button>
      <Notices s={s} m={m} />
      {(
        [
          ['guest', 'Hvem spiser med?', <Users />, m.people.length],
          ['swap', 'Byt ret', <Shuffle />, null],
          ['extras', 'Tilvalg', <ChefHat />, Object.keys(m.extras).length],
          ['roles', 'Fordel opgaver', <Utensils />, null],
          ['party', 'Middagsselskab', <PartyPopper />, m.party?.time.replace(':', '.')],
        ] as const
      ).map(([key, title, icon, n]) => (
        <button
          key={key}
          className="row wide"
          disabled={(key === 'swap' || key === 'party') && (m.from || m.left)}
          onClick={() => open(key)}
        >
          {icon}
          <span className="grow">{title}</span>
          {n}
          <ChevronRight />
        </button>
      ))}
      <button className="row wide" onClick={() => change({ locked: !m.locked })}>
        {tick(m.locked)}Lås retten i madplanen
      </button>
      {!m.from && !m.party && dates[6] !== d && (
        <button
          className="row wide"
          disabled={
            !m.left &&
            (s.meals[plus(d, 1)]?.locked ||
              !!s.meals[plus(d, 1)]?.party ||
              s.meals[plus(d, 1)]?.left ||
              ![1, 5, 11].includes(m.recipe))
          }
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
            <small>Erstatter morgendagens ret. Vælg karry, dahl eller bønner i tomat.</small>
          </span>
        </button>
      )}
      {m.from && <p>Rester fra i går. Redigér planen for rester på dagen før.</p>}
      <button className="primary wide" onClick={() => navigate(0, d)}>
        Vis middagen
        <ArrowRight />
      </button>
    </>
  )
  const opts = rank(s, m, monday(d)).filter(
    (id) => id !== m.recipe && (!m.party || elapsed(s, { ...m, recipe: id }) <= m.party.allow),
  )
  const guestState = { ...s, people: { ...s.people, ...guestDraft } }
  const inParty = panels.includes('party')
  const attendee = draft || m
  const concurrent = !same(s.meals[d], baseline.current)
  const guestSheet = (
    <>
      {Object.entries(guestState.people)
        .filter(([id, p]) => p.type !== 'once' || m.people.includes(id) || !!guestDraft[id])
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
                    {p.type === 'home' ? 'Husstand' : 'Gæst'} ·{' '}
                    {p.diet === 'Uafklaret' ? 'Kost uafklaret' : p.diet}
                  </small>
                </span>
                {tick(yes, true)}
              </button>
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
          {base?.ai && <Question data={s} m={m} />}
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
    guest: 'Hvem spiser med?',
    add: person ? 'Redigér profil' : 'Tilføj gæst',
    swap: 'Byt ret',
    roles: 'Fordel opgaver',
    meal: day(d) + ' ' + date(d),
    recipe: r.title,
    party: 'Middagsselskab',
    plan: 'Planlæg ugen',
    prep: 'Ugens forberedelse',
    extras: 'Tilvalg til retten',
    settings: 'Husstand og gæster',
    suggest: 'Foreslå en ret',
    done: 'Velbekomme!',
  }
  return (
    <>
      {!cooking && (
        <header>
          <div className="headerInner">
            <button className="brand" onClick={() => navigate(0)}>
              <img src="/mark.svg" alt="" />
              Nemt
            </button>
            <nav aria-label="Hovedmenu">
              {tabs.map((t, j) => (
                <button
                  key={t}
                  aria-current={tab === j ? 'page' : undefined}
                  onClick={() => navigate(j, j ? d : now)}
                >
                  {[<Sunset />, <CalendarDays />, <ShoppingBasket />][j]}
                  {t}
                </button>
              ))}
            </nav>
            <button
              className="profile"
              aria-label="Husstand og gæster"
              onClick={() => open('settings')}
            >
              {who('a')}
              <span>{base?.handle || 'Min husstand'}</span>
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
                  {recipes[v.recipe].title} ·{' '}
                  {k === d ? timer : Math.max(0, Math.ceil((v.timer! - time) / 1000)) + ' sek.'}
                </button>
              ))}
          {cooking ? (
            guide
          ) : tab === 0 ? (
            tonight
          ) : tab === 1 ? (
            weekly
          ) : (
            <Shop s={s} w={w} setWeek={setWeek} save={save} online={!!base} tell={tell} />
          )}
        </div>
      </main>
      {panel && (
        <Sheet key={panel} title={title[panel]} back={back} prev={panels.length > 1}>
          {panel === 'settings' && <Settings family={family} save={save} tell={tell} />}
          {panel === 'meal' && mealMenu}
          {panel === 'guest' && guestSheet}
          {panel === 'add' && (
            <ProfileForm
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
              <p>Alle får den vegetariske ret. Servér tilvalg i separate skåle.</p>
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
          {panel === 'swap' && (
            <>
              <p>Vælg en ny ret til {day(d).toLowerCase()}.</p>
              {[...opts.slice(offset), ...opts.slice(0, offset)].slice(0, 3).map((k) => (
                <button
                  key={k}
                  className="wide row"
                  onClick={() => {
                    if (change(newRecipe(m, k))) {
                      back()
                      tell('Retten er skiftet')
                    }
                  }}
                >
                  <img className="thumb" src={photo(k)} alt="" />
                  <span className="grow">
                    {recipes[k].title}
                    <small>
                      {elapsed(s, { ...m, recipe: k })} min. ·{' '}
                      {recipes[k].vegan ? 'Vegansk' : 'Vegetarisk'}
                    </small>
                  </span>
                  <ChevronRight />
                </button>
              ))}
              {!opts.length && <p>Ingen andre retter passer. Tjek profiler og tilvalg.</p>}
              {opts.length > 3 && (
                <button className="wide outline" onClick={() => setOffset((offset + 3) % opts.length)}>
                  <RefreshCw />
                  Vis tre andre
                </button>
              )}
            </>
          )}
          {panel === 'recipe' && (
            <>
              <img className="cover" src={photo(m.recipe)} alt="" />
              <p>
                {info.time} min. i alt · {info.active} min. aktiv tid
              </p>
              <Notices s={s} m={m} full />
              {ingredients}
              <h2>Sådan gør du</h2>
              {info.steps.map(([t, v], j) => (
                <p key={j}>
                  <b>
                    {j + 1}. {t}
                  </b>
                  <br />
                  {v}
                </p>
              ))}
              <p>{storage}</p>
              <small>Opskrift fra Nemt · Portionsbillede til inspiration</small>
              <a
                className="row"
                href="https://www.foodsafety.gov/keep-food-safe/4-steps-to-food-safety"
                target="_blank"
                rel="noreferrer"
              >
                Læs om sikker opbevaring (engelsk)
              </a>
              {base?.ai && <Question data={s} m={m} />}
              <button className="outline wide" onClick={toggle}>
                <Heart fill={fav ? 'currentColor' : 'none'} />
                {fav ? 'Fjern fra favoritter' : 'Lav igen'}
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
              ai={!!base?.ai}
            />
          )}
          {panel === 'plan' && (
            <Proposal
              s={s}
              w={w}
              ai={!!base?.ai}
              commit={(v) => {
                if (save(v)) close()
              }}
            />
          )}
          {panel === 'prep' && (
            <>
              <p>Vælg det, du har tid til. Gem snitning og tilberedning til selve dagen.</p>
              {dates
                .filter((dt) => s.meals[dt])
                .slice(0, 4)
                .map((dt) => (
                  <button className="row wide" key={dt} onClick={() => navigate(0, dt)}>
                    <span className="grow">
                      {day(dt)}
                      <small>{details(s, dt).prep[0]}</small>
                    </span>
                    <ChevronRight />
                  </button>
                ))}
              <p>{storage}</p>
            </>
          )}
          {panel === 'suggest' &&
            residents(s).map((k) => (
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
              <p>{storage}</p>
              <button
                className="primary wide"
                onClick={() => {
                  change(
                    { step: 0, timer: undefined },
                    { ...s, likes: { ...s.likes, [m.recipe]: true } },
                  )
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
          {toast && (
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
      {!panel && toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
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
          ? mainIds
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
                    {recipes[id].title}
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
                if (v.ids.length && rank(s, draft, monday(d)).includes(v.ids[0]))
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
function Proposal({
  s,
  w,
  ai,
  commit,
}: {
  s: Data
  w: string
  ai: boolean
  commit: (v: Data) => void
}) {
  const dates = week(w),
    [goal, choose] = useState('Lidt af hvert'),
    [note, setNote] = useState(''),
    [msg, say] = useState(''),
    [busy, wait] = useState(false)
  const fixed = (m: Meal) => m.locked || m.party || m.left || m.from
  function propose(goal: string, selected: number[] = [], current = s.meals) {
    const meals = { ...current },
      used: number[] = []
    for (const [j, dt] of dates.entries()) {
      const m = meals[dt] || dinner(s, 0)
      if (fixed(m)) {
        used.push(m.recipe)
        continue
      }
      const options = rank(s, m, w, goal, used)
      const pref = goal === 'Gentag sidste uge' ? s.meals[plus(dt, -7)]?.recipe : selected[j]
      const id =
        pref != null && options.includes(pref)
          ? pref
          : (options.find((n) => n !== m.recipe && !used.includes(n)) ?? options[0] ?? m.recipe)
      meals[dt] = newRecipe(m, id)
      used.push(id)
    }
    return meals
  }
  const [initial] = useState(s.meals)
  const [meals, setMeals] = useState(() => propose(goal))
  const changed = dates.some((d) => !same(s.meals[d], initial[d]))

  return (
    <>
      <p>
        {date(w)} – {date(dates[6])}. Lås de retter, du vil beholde. Selskaber og planlagte rester
        bevares.
      </p>
      <label>
        Vælg fokus
        <select
          value={goal}
          onChange={(e) => {
            choose(e.target.value)
            setMeals(propose(e.target.value, [], meals))
            say('')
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
            <option disabled={t === 'Gentag sidste uge' && !s.meals[plus(w, -7)]} key={t}>
              {t}
            </option>
          ))}
        </select>
      </label>
      {goal === 'Lav energi' && (
        <small>
          Prøv ærtepasta med frostærter eller bønner i tomat fra skabet. Tjek lageret i indkøbslisten.
        </small>
      )}
      {goal === 'Gør det billigere' && (
        <small>Prioriterer enkle retter med bælgfrugter. Besparelsen er ikke bekræftet.</small>
      )}
      {dates.map((dt) => {
        const a = meals[dt],
          opts = rank(s, a, w)
        return (
          <div key={dt} className="row">
            <img className="thumb" src={photo(a.recipe)} alt="" />
            <span className="grow">
              <small>
                {day(dt)} · {elapsed(s, a, meals[plus(dt, 1)])} min.
                {recipes[a.recipe].quick ? ' · Nem dag' : ''}
              </small>
              {recipes[a.recipe].title}
              {restrictions(s, a).blocks.length > 0 && <small className="warn">Tjek kost</small>}
            </span>
            <button
              className="icon"
              title="Byt ret"
              disabled={!!fixed(a) || opts.length < 2}
              onClick={() =>
                setMeals({
                  ...meals,
                  [dt]: newRecipe(a, opts[(opts.indexOf(a.recipe) + 1) % opts.length]),
                })
              }
            >
              <Shuffle />
            </button>
            <button
              className="icon"
              disabled={!!(a.left || a.from || a.party)}
              title="Lås eller lås op"
              onClick={() => setMeals({ ...meals, [dt]: { ...a, locked: !a.locked } })}
            >
              {fixed(a) ? <LockKeyhole /> : <LockKeyholeOpen />}
            </button>
          </div>
        )
      })}
      <p>
        {msg ||
          (!ai
            ? 'AI er ikke tilgængelig. Forslag fra den gemte opskriftssamling.'
            : 'Forslag fra opskriftssamlingen.')}
      </p>
      {ai && (
        <>
          <input
            aria-label="Ønsker til ugen"
            placeholder="Særlige ønsker til ugen?"
            value={note}
            maxLength={160}
            onChange={(e) => setNote(e.target.value)}
          />
          <button
            className="wide outline"
            disabled={busy}
            onClick={async () => {
              wait(true)
              try {
                const v = await chef(
                  s,
                  dates.map((d) => meals[d]),
                  goal + ' ' + note,
                  'week',
                )
                setMeals(propose(goal, v.ids, meals))
                say(v.answer)
              } catch {
                say('AI er ikke tilgængelig. Forslaget fra opskriftssamlingen er bevaret.')
              } finally {
                wait(false)
              }
            }}
          >
            <Sparkles />
            {busy ? 'Planlægger …' : 'Få AI-forslag'}
          </button>
        </>
      )}
      <button
        className="outline wide"
        onClick={() => {
          setMeals(propose(goal, [], meals))
          say('Nyt forslag fra opskriftssamlingen.')
        }}
      >
        <RefreshCw />
        Skift ulåste retter
      </button>
      {changed && <p className="warn">Ugen er ændret på en anden enhed. Åbn planlægningen igen.</p>}
      <button
        className="primary wide sticky"
        disabled={changed || busy || dates.some((d) => restrictions(s, meals[d]).blocks.length > 0)}
        onClick={() =>
          commit({
            ...s,
            meals: { ...s.meals, ...Object.fromEntries(dates.map((dt) => [dt, meals[dt]])) },
          })
        }
      >
        <Check />
        Gem madplan
      </button>
    </>
  )
}
