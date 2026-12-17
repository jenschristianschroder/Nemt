import { useEffect, useRef, useState, type PointerEvent } from 'react'
import {
  ArrowLeftRight,
  Clock3,
  GripVertical,
  LockKeyhole,
  LockKeyholeOpen,
  PartyPopper,
  Plus,
  Shuffle,
  Users,
} from 'lucide-react'
import {
  date,
  day,
  elapsed,
  monday,
  plus,
  recipeFor,
  restrictions,
  week,
  type Data,
} from '../lib/model'
import { exchangeMeals, protectedMeal, type MealExchange } from '../lib/planning'
import { photo } from '../lib/recipes'
import { WeekNav } from './ui'

type ExchangeProps = { s: Data; exchange: (pair: MealExchange) => void }

export function ExchangePicker({ s, from, exchange }: ExchangeProps & { from: string }) {
  const [w, change] = useState(() => monday(from))
  const [initial] = useState(s)
  const expected = initial.meals
  const source = expected[from]
  if (!source) return <p>Der er ingen ret at bytte.</p>
  const choices = week(w).filter((d) => d !== from && expected[d])
  return (
    <>
      <div className="row exchangeSummary">
        <img className="thumb" src={photo(source.recipe)} alt="" />
        <span className="grow">
          <small>
            {day(from)} {date(from)}
          </small>
          <b>{recipeFor(initial, source.recipe).title}</b>
        </span>
        <ArrowLeftRight />
      </div>
      <p>Vælg en ret at bytte med. Deltagere, opgaver og tilvalg bliver på deres egne dage.</p>
      <WeekNav w={w} change={change} />
      {!choices.length && <p>Ingen andre planlagte retter i denne uge. Prøv en anden uge.</p>}
      <div className="exchangeOptions">
        {choices.map((to) => {
          const pair = { from, to, expected }
          const result = exchangeMeals(s, pair)
          const error = 'error' in result ? result.error : ''
          const meal = expected[to]
          return (
            <button key={to} className="row wide" disabled={!!error} onClick={() => exchange(pair)}>
              <img className="thumb" src={photo(meal.recipe)} alt="" />
              <span className="grow">
                <small>
                  {day(to)} {date(to)}
                </small>
                {recipeFor(initial, meal.recipe).title}
                {error && <small>{error.replace(day(to) + ' · ', '')}</small>}
              </span>
              {!error && <ArrowLeftRight />}
            </button>
          )
        })}
      </div>
    </>
  )
}

type Gesture = {
  pointer: number
  from: string
  expected: Data['meals']
  originX: number
  originY: number
  x: number
  y: number
  active: boolean
  scroller: HTMLElement
  frame: number
  hovered?: string
}

function hit(x: number, y: number) {
  return (
    document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-meal-date]')?.dataset.mealDate || ''
  )
}

// Pointer capture works with touch, pen and mouse. Keep scrolling native outside
// the handle, and update the floating preview without rendering on each move.
function useMealDrag(s: Data, exchange: ExchangeProps['exchange']) {
  const gesture = useRef<Gesture | null>(null)
  const ghost = useRef<HTMLDivElement>(null)
  const suppressClick = useRef(false)
  const [drag, setDrag] = useState<MealExchange>()
  function cancel() {
    if (gesture.current) cancelAnimationFrame(gesture.current.frame)
    gesture.current = null
    setDrag(undefined)
  }
  useEffect(() => {
    if (!drag) return
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cancel()
    }
    window.addEventListener('keydown', escape)
    window.addEventListener('blur', cancel)
    return () => {
      window.removeEventListener('keydown', escape)
      window.removeEventListener('blur', cancel)
    }
  }, [drag?.from])
  useEffect(
    () => () => {
      if (gesture.current) cancelAnimationFrame(gesture.current.frame)
    },
    [],
  )
  function start(e: PointerEvent<HTMLButtonElement>, from: string, handle = false) {
    if (!e.isPrimary || e.button !== 0 || gesture.current) return
    const scroller = e.currentTarget.closest('main')
    if (
      !scroller ||
      (!handle && e.pointerType !== 'mouse') ||
      !s.meals[from] ||
      protectedMeal(s.meals[from])
    )
      return
    e.currentTarget.setPointerCapture(e.pointerId)
    gesture.current = {
      pointer: e.pointerId,
      from,
      expected: s.meals,
      originX: e.clientX,
      originY: e.clientY,
      x: e.clientX,
      y: e.clientY,
      scroller,
      active: false,
      frame: 0,
    }
  }
  function paint() {
    const g = gesture.current
    if (!g) return
    const { scroller, x, y, from } = g
    const rect = scroller.getBoundingClientRect()
    const plan = scroller.querySelector<HTMLElement>('.planBtn')
    const bottom =
      plan && getComputedStyle(plan).position === 'fixed'
        ? plan.getBoundingClientRect().top
        : rect.bottom
    const edge = 56
    if (y < rect.top + edge) scroller.scrollTop -= Math.min(14, (rect.top + edge - y) / 4)
    else if (y > bottom - edge) scroller.scrollTop += Math.min(14, (y - bottom + edge) / 4)
    const to = hit(x, y)
    if (g.hovered !== to) {
      g.hovered = to
      setDrag({ from, to, expected: g.expected })
    }
    const node = ghost.current
    if (node) {
      const left = Math.max(
        8,
        Math.min(x - node.offsetWidth / 2, window.innerWidth - node.offsetWidth - 8),
      )
      const top = y - node.offsetHeight - 22
      node.style.transform = 'translate3d(' + left + 'px,' + (top < 5 ? y + 22 : top) + 'px,0)'
    }
    g.frame = requestAnimationFrame(paint)
  }
  function move(e: PointerEvent) {
    const g = gesture.current
    if (!g || e.pointerId !== g.pointer) return
    g.x = e.clientX
    g.y = e.clientY
    if (!g.active && Math.hypot(g.x - g.originX, g.y - g.originY) > 7) {
      g.active = true
      suppressClick.current = true
      paint()
    }
  }
  function end(e: PointerEvent) {
    const g = gesture.current
    if (!g || g.pointer !== e.pointerId) return
    cancel()
    if (!g.active || e.type !== 'pointerup') return
    const to = hit(e.clientX, e.clientY)
    if (to && to !== g.from) exchange({ from: g.from, to, expected: g.expected })
  }
  const pair = drag && drag.from !== drag.to && drag.to ? exchangeMeals(s, drag) : null
  const reason = pair && 'error' in pair ? pair.error : ''
  const preview = drag && s.meals[drag.from] && (
    <div ref={ghost} className={'exchangeGhost' + (reason ? ' blocked' : '')} aria-hidden>
      <img src={photo(s.meals[drag.from].recipe)} alt="" />
      <span>
        {reason ||
          (pair ? (
            <>
              {day(drag.from)} <ArrowLeftRight /> {day(drag.to)}
            </>
          ) : (
            recipeFor(s, s.meals[drag.from].recipe).title
          ))}
      </span>
    </div>
  )
  return {
    start,
    preview,
    drag,
    reason,
    events: {
      onPointerDownCapture: () => {
        suppressClick.current = false
      },
      onPointerMove: move,
      onPointerUp: end,
      onPointerCancel: end,
      onLostPointerCapture: end,
      onClickCapture: (e: React.MouseEvent) => {
        if (suppressClick.current && e.detail !== 0) {
          e.preventDefault()
          e.stopPropagation()
        }
        suppressClick.current = false
      },
    },
  }
}

export function MealDays({
  s,
  exchange,
  dates,
  now,
  show,
  save,
}: ExchangeProps & {
  dates: string[]
  now: string
  show: (date: string, panel: 'meal' | 'swap' | 'exchange') => void
  save: (data: Data) => boolean
}) {
  const { start, preview, drag, reason, events } = useMealDrag(s, exchange)
  const movable = dates.some((d) => s.meals[d] && !protectedMeal(s.meals[d]))
  return (
    <>
      {movable && (
        <div className="exchangeTip">
          Træk i <GripVertical aria-label="håndtaget" /> for at bytte dage, eller tryk for at vælge.
        </div>
      )}
      <div className={'days' + (drag ? ' dragging' : '')} {...events}>
        {dates.map((dt) => {
          const a = s.meals[dt],
            canMove = a && !protectedMeal(a),
            state =
              drag?.from === dt
                ? ' pickedUp'
                : drag?.to === dt
                  ? reason
                    ? ' unavailable'
                    : ' dropHere'
                  : '',
            t = a ? elapsed(s, a, s.meals[plus(dt, 1)]) : 0
          return (
            <article
              className={'card day ' + (dt === now ? 'today ' : '') + (a?.party ? 'event' : '') + state}
              data-meal-date={dt}
              key={dt}
            >
              <button
                className="dayBody"
                onPointerDown={(e) => start(e, dt)}
                onClick={() => show(dt, a ? 'meal' : 'swap')}
              >
                <span className="dayDate">
                  {day(dt)} <span>{Number(dt.slice(-2))}.</span>
                </span>
                {a ? (
                  <>
                    <img src={photo(a.recipe)} alt="" draggable={false} />
                    <span className="dayName">{recipeFor(s, a.recipe).title}</span>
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
                    {s.skipped?.[dt] ? 'Ingen middag' : 'Vælg ret'}
                  </span>
                )}
              </button>
              {a && (
                <div className="dayFoot">
                  <button
                    className="icon"
                    aria-label="Byt ret"
                    disabled={a.from || a.left}
                    onClick={() => show(dt, 'swap')}
                  >
                    <Shuffle />
                  </button>
                  {canMove && (
                    <button
                      className="icon exchangeGrip"
                      aria-label={'Byt ' + day(dt).toLowerCase() + ' med en anden dag'}
                      title="Træk eller tryk for at bytte dage"
                      onPointerDown={(e) => start(e, dt, true)}
                      onClick={() => show(dt, 'exchange')}
                    >
                      <GripVertical />
                    </button>
                  )}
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
      {preview}
    </>
  )
}
