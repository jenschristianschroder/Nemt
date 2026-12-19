import { useMemo, useState } from 'react'
import {
  ArrowLeftRight,
  ChevronRight,
  CircleCheck,
  Refrigerator,
  ShoppingBasket,
  Zap,
} from 'lucide-react'
import {
  type Data,
  type Meal,
  day,
  details,
  monday,
  quantity,
  recipeFor,
  restrictions,
  today,
} from '../lib/model'
import { type EasyChoice, easyChoices, applyEasy } from '../lib/easy'
import { photo } from '../lib/recipes'
import { foodFor } from '../lib/written'
import { shortDate } from './ui'
import { ShoppingChanges } from './attendance'

const diners = (s: Data, m: Meal) =>
  m.people
    .filter((k) => !m.skip.includes(k))
    .map((k) => s.people[k].name)
    .join(', ')
const shortage = (n: number) =>
  n === 0 ? 'Intet indkøb' : n === 1 ? 'Mangler 1 vare' : 'Mangler ' + n + ' varer'

const icons = { fast: Zap, stock: Refrigerator, swap: ArrowLeftRight, few: ShoppingBasket }
function optionLabel({ kind, swap, missing, time }: EasyChoice, options: EasyChoice[]) {
  if (swap) return 'Byt med ' + day(swap.to).toLowerCase() + ' ' + shortDate(swap.to)
  if (kind === 'fast') return options.some((x) => x.time < time) ? 'Hurtig ret' : 'Hurtigst'
  if (kind === 'stock') return 'Brug det, vi har'
  return missing.length <= 5 ? 'Kort indkøbsliste' : 'Et andet forslag'
}

export function EasyOptions({
  s,
  d,
  choose,
}: {
  s: Data
  d: string
  choose: (option: EasyChoice) => void
}) {
  const options = useMemo(() => easyChoices(s, d), [s, d])
  if (!options.length)
    return <p>Der er ingen forslag til i aften. Tjek deltagere og kosthensyn i madplanen.</p>
  const current = s.meals[d]
  const planned = current && details(s, d)
  return (
    <div className="easyOptions">
      <small>
        {diners(s, options[0].meal)}
        {planned && ' · Planlagt tid ' + planned.time + ' min.'}
      </small>
      {options.map((option) => {
        const { kind, meal, missing, time, swap } = option
        const title = recipeFor(s, meal.recipe).title
        const Icon = icons[kind]
        return (
          <button
            key={kind}
            className="easyOption wide"
            data-kind={kind}
            onClick={() => choose(option)}
          >
            <img className="thumb" src={photo(meal.recipe)} alt="" />
            <span className="grow">
              <span className="easyKind">
                <Icon />
                {optionLabel(option, options)}
              </span>
              <strong>{title}</strong>
              <span className="easyTime">
                {time} min. · {shortage(missing.length)}
                {swap && planned?.time === time && (
                  <small>{planned.active - option.active} min. mindre aktiv tid</small>
                )}
              </span>
              {!!missing.length && (
                <small>
                  {missing
                    .slice(0, 2)
                    .map((v) => foodFor(s, v.key)[0])
                    .join(', ')}
                  {missing.length > 2 && '\u00a0+' + (missing.length - 2)}
                </small>
              )}
            </span>
            <ChevronRight />
          </button>
        )
      })}
      {!options.some((x) => x.kind === 'fast') && (
        <small>Ingen ny ret på højst 15 minutter passer til jer.</small>
      )}
      {current && !options.some((x) => x.swap) && (
        <small>Ingen nemmere ret at bytte med de næste syv dage.</small>
      )}
      <p>
        Vi bruger kun det, I har købt eller har på lager. Varer til ugens andre middage og ekstra varer
        er sat til side.
      </p>
    </div>
  )
}

type Update = NonNullable<ReturnType<typeof applyEasy>>

export function EasyReview({
  s,
  choice,
  now,
  commit,
}: {
  s: Data
  choice: EasyChoice
  now: string
  commit: (change: Update) => void
}) {
  const result = useMemo(() => applyEasy(s, now, choice), [s, choice, now])
  const [expired, setExpired] = useState(false)
  if (!result || expired)
    return (
      <p role="alert" className="warn">
        Forslaget er ikke længere aktuelt. Gå tilbage, og vælg igen.
      </p>
    )
  const { date, meal, time, active, ingredients, missing, swap, before } = choice
  const recipe = recipeFor(s, meal.recipe)
  const otherWeek = swap && monday(date) !== monday(swap.to)
  const have = ingredients.filter((v) => !v.missing)
  const unknown = new Set(
    [meal, ...(swap ? [swap.after] : [])].flatMap((m) => restrictions(s, m).unknown),
  )
  return (
    <>
      <div className="easyDish line">
        <img className="thumb" src={photo(meal.recipe)} alt="" />
        <div className="grow">
          <h3>{recipe.title}</h3>
          <small>
            {time} min. i alt · {active} min. aktiv tid
          </small>
          <small>{diners(s, meal)}</small>
        </div>
      </div>
      {swap ? (
        <div className="easySwap line">
          <ArrowLeftRight />
          <span className="grow">
            <b>
              {day(swap.to)} {shortDate(swap.to)}
            </b>
            <small>
              {recipeFor(s, swap.after.recipe).title} · {details(result.data, swap.to).time} min.
            </small>
            <small>{diners(s, swap.after)}</small>
          </span>
        </div>
      ) : (
        before && <p className="easyInstead">Erstatter {recipeFor(s, before.recipe).title} i aften.</p>
      )}
      {missing.length ? (
        <div className="easyMissing">
          <h3>Det mangler I til i aften</h3>
          {missing.map(({ key, need, missing: n }) => {
            const [name, , unit] = foodFor(s, key)
            return (
              <div key={key} className="spread">
                <span className="grow">
                  {name}
                  {n < need && <small>{quantity(need - n, unit)} på lager</small>}
                </span>
                <b>{quantity(n, unit)}</b>
              </div>
            )
          })}
        </div>
      ) : (
        <p className="easyReady line">
          <CircleCheck />I har alt til i aften ifølge indkøbslisten.
        </p>
      )}
      {!!have.length && (
        <details className="easyHave">
          <summary>På lager eller købt ({have.length})</summary>
          {have.map(({ key, need }) => (
            <div key={key} className="spread">
              <span className="grow">{foodFor(s, key)[0]}</span>
              <b>{quantity(need, foodFor(s, key)[2])}</b>
            </div>
          ))}
        </details>
      )}
      {swap && (
        <>
          <ShoppingChanges
            s={s}
            d={date}
            next={result.data}
            label={otherWeek ? 'Indkøb i denne uge' : 'Ugens indkøb'}
          />
          {otherWeek && (
            <ShoppingChanges s={s} d={swap.to} next={result.data} label="Indkøb i næste uge" />
          )}
        </>
      )}
      <details className="easySteps">
        <summary>Sådan gør du</summary>
        {details(result.data, date).steps.map(([title, text], i) => (
          <p key={i}>
            <b>
              {i + 1}. {title}
            </b>
            <br />
            {text}
          </p>
        ))}
      </details>
      {!!unknown.size && <p className="hint">Tjek kost og allergier med {[...unknown].join(', ')}.</p>}
      <div className="planFooter">
        <button
          className="primary"
          onClick={() => {
            if (today() !== date) return setExpired(true)
            commit(result)
          }}
        >
          {swap ? 'Byt de to retter' : 'Vælg til i aften'}
        </button>
      </div>
    </>
  )
}
