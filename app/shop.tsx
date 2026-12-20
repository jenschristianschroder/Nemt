import { useEffect, useState } from 'react'
import {
  Plus,
  ShoppingBasket,
  PackageCheck,
  CalendarDays,
  SlidersHorizontal,
  Store,
  ChevronRight,
  Utensils,
  Check,
  Undo2,
  ArrowRight,
  Copy,
  ExternalLink,
} from 'lucide-react'
import {
  type Data,
  quantity,
  recipeFor,
  money,
  stores,
  week,
  monday,
  day,
  estimate,
  uid,
  toBase,
  today,
} from '../lib/model'
import type { Preferences } from '../lib/household'
import { aisles, drainedPulses, foods, shoppingLabel } from '../lib/recipes'
import { foodFor } from '../lib/written'
import { same } from '../lib/sync'
import { Pantry } from './pantry'
import { QuickShopping, ShoppingSwitch } from './quick-shopping'
import { canUndoStock, undoStock, type UndoStock } from '../lib/pantry'
import {
  tripItems,
  tripWeeks,
  wholeWeek,
  dinnersIn,
  canUndo,
  undoPurchase,
  checkItem,
  setWeeklyPurchase,
  type Trip,
  type TripItem,
  type UndoPurchase,
} from '../lib/trip'
import { TripPicker, tripLabel, dinnerCount } from './trip'
import { Sheet, tick, WeekNav, Num, shortDate } from './ui'
import { post, sessionFetch } from './session'
const productName = (v: TripItem) => (v.product?.name ? shoppingLabel(v.k, v.product.name) : v.name)
export function Shop({
  accountId,
  preferences,
  dismiss,
  reorders,
  setReorders,
  carryover,
  setCarryover,
  s: shared,
  w,
  setWeek,
  trip,
  selectTrip,
  save: persist,
  online,
  ai,
  tell,
}: {
  accountId: string
  preferences: Preferences
  dismiss: (key: string, last: string) => Promise<void>
  reorders: boolean
  setReorders: (enabled: boolean) => Promise<void>
  carryover: boolean
  setCarryover: (enabled: boolean) => Promise<void>
  s: Data
  w: string
  setWeek: (d: string) => void
  trip?: Trip
  selectTrip: (value: Trip) => void
  save: (s: Data) => boolean
  online: boolean
  ai: boolean
  tell: (s: string) => void
}) {
  const [stockUndo, rememberStock] = useState<UndoStock>()
  const [modal, open] = useState(''),
    [filter, show] = useState(''),
    [undo, remember] = useState<UndoPurchase>(),
    [goma, connect] = useState(false)
  const [current, update] = useState<{ key: string; store?: string; mode?: string }>(() => {
    try {
      return JSON.parse(sessionStorage.getItem('nemt-store:' + accountId) || '{}') || {}
    } catch {
      return { key: '' }
    }
  })
  const [review, setReview] = useState(false)
  useEffect(() => {
    if (online)
      sessionFetch('/api/goma')
        .then((r) => r.json())
        .then((v) => connect(!!v.connected))
        .catch(() => {})
  }, [online])
  const dates = week(w)
  const parties = dates.filter((d) => shared.meals[d]?.party)
  const actual = !trip && parties.includes(filter) ? filter : ''
  const scope =
    trip || (actual ? { start: actual, end: actual, omit: [], manual: false } : wholeWeek(w))
  const key = JSON.stringify([today(), scope])
  const choice: typeof current = current.key === key ? current : { key }
  function changeTrip(next: typeof choice) {
    update(next)
    try {
      sessionStorage.setItem('nemt-store:' + accountId, JSON.stringify(next))
    } catch {}
  }
  const store = choice.store || preferences.store || shared.settings.store
  const mode = choice.mode || preferences.mode || shared.settings.mode
  const s = { ...shared, settings: { ...shared.settings, store, mode } }
  // Only the product lookup uses personal defaults. Never write them to the family.
  const save = (data: Data) => persist({ ...data, settings: shared.settings })
  const weeks = tripWeeks(scope)
  const dinners = dinnersIn(s, scope)
  const items = tripItems(s, scope),
    done = items.filter((v) => !v.packs).length,
    cost = estimate(items),
    item = items.find((v) => v.key === modal)
  function apply(value: Trip) {
    show('')
    remember(undefined)
    rememberStock(undefined)
    selectTrip(value)
    open('')
  }
  function buy(v: TripItem) {
    const result = checkItem(s, v)
    if (save(result.data)) remember(result.undo)
  }
  const outstanding = items.filter((v) => v.packs)
  const listText = outstanding
    .map((v) => productName(v) + ' · ' + v.packs + ' × ' + quantity(v.pack, v.unit))
    .join('\n')
  const requestText =
    '@Goma Find disse varer hos ' +
    store +
    '. Vis først matches, pakker, mængder, eventuelle erstatninger og manglende varer til min godkendelse. ' +
    (store === 'Nemlig'
      ? 'Lav først efter min godkendelse et link til at lægge varerne i kurven hos Nemlig.'
      : store === 'BilkaToGo'
        ? 'Lav først efter min godkendelse et link til den samlede varevisning hos BilkaToGo.'
        : 'Giv mig en liste til butikken med priser og tilbud.') +
    ' Foretag ingen køb.\n' +
    listText
  const prices = (
    <aside className="priceSummary">
      <h2 className="line">
        <Store />
        {store}
      </h2>
      <p>
        {s.settings.mode} · {cost.known} af {items.length} priser kendt
      </p>
      <div className="spread row">
        Forbrug<b>{cost.complete ? money(cost.consumption) : 'Ukendt'}</b>
      </div>
      <div className="spread row">
        Køb af hele pakker<b>{cost.complete ? money(cost.cost) : 'Ukendt'}</b>
      </div>
      <small>
        {cost.complete
          ? 'Beregnet ud fra dine gemte priser.'
          : 'Ufuldstændige priser. Lager og gebyrer er ukendte.'}{' '}
        Pakker er anslået, indtil du bekræfter en vare.
      </small>
      <details>
        <summary>Produkter og mangler</summary>
        {items.map((v) => (
          <button className="row wide" key={v.key} onClick={() => open(v.key)}>
            <span className="grow">
              {productName(v)}
              <small>
                {!v.product ? 'Intet produkt valgt' : v.product.terms || 'Manuelt bekræftet'}
              </small>
            </span>
            {v.price == null ? 'Ukendt' : money(v.price)}
          </button>
        ))}
      </details>
    </aside>
  )
  return (
    <>
      <div className="pageTitle spread">
        <h1>Indkøb</h1>
        {trip ? (
          <div className="weekNav tripNav">
            <button className="line" onClick={() => open('dinners')}>
              <CalendarDays />
              <b>{tripLabel(trip)}</b>
            </button>
            <button onClick={() => apply(wholeWeek(w))}>Hele ugen</button>
          </div>
        ) : (
          <WeekNav
            w={w}
            current={monday(today())}
            change={(d) => {
              show('')
              remember(undefined)
              rememberStock(undefined)
              setWeek(d)
            }}
          />
        )}
        <div className="barActions">
          <button className="primary" onClick={() => open('add')}>
            <Plus /> Tilføj vare
          </button>
          <button className="outline" onClick={() => open('pantry')}>
            <PackageCheck /> Det har jeg
          </button>
        </div>
      </div>
      <section className="list">
        <button className="row coverage card wide" onClick={() => open('dinners')}>
          <Utensils />
          <span className="grow">
            {dinnerCount(dinners.length)}
            {trip && !!dinners.length && dinners.length <= 4 && (
              <small>
                {dinners.map((d) => day(d).slice(0, 3) + '. ' + Number(d.slice(-2)) + '.').join(' · ')}
              </small>
            )}
            {trip && dinners.length > 4 && trip.omit.some((d) => s.meals[d]) && (
              <small>Udvalgte retter</small>
            )}
            {trip && !trip.manual && <small>Uden ekstra varer</small>}
          </span>
          <small>Vælg retter</small>
          <ChevronRight />
        </button>
        <QuickShopping
          key={weeks.join(':')}
          s={s}
          scope={scope}
          items={items}
          ai={ai}
          enabled={reorders}
          dismissed={preferences.dismissed}
          dismiss={dismiss}
          save={save}
          added={(message) => {
            if (trip && !trip.manual) apply({ ...trip, manual: true })
            else show('')
            tell(message)
          }}
        />
        <div className="controls">
          {stockUndo && canUndoStock(s, stockUndo) && (
            <div className="spread stockUndo" role="status">
              <span>Lager opdateret</span>
              <button
                className="line"
                onClick={() => {
                  const data = undoStock(s, stockUndo)
                  if (data && save(data)) rememberStock(undefined)
                }}
              >
                <Undo2 />
                Fortryd lager
              </button>
            </div>
          )}
          <div className="spread">
            <b>
              {done} af {items.length} varer
            </b>
            {undo && canUndo(s, undo) && (
              <button
                className="line"
                onClick={() => {
                  const data = undoPurchase(s, undo)
                  if (data && save(data)) remember(undefined)
                }}
              >
                <Undo2 />
                Fortryd
              </button>
            )}
            <button className="line" onClick={() => open('store')}>
              <SlidersHorizontal />
              {store}
            </button>
          </div>
          <div className="bar">
            <span style={{ width: (items.length ? (100 * done) / items.length : 0) + '%' }} />
          </div>
          <div className="pair">
            {!trip && !!parties.length && (
              <select
                aria-label="Filtrér selskab"
                value={actual}
                onChange={(e) => {
                  remember(undefined)
                  show(e.target.value)
                }}
              >
                <option value="">Hele ugen</option>
                {parties.map((dt) => (
                  <option key={dt} value={dt}>
                    Selskab · {day(dt)}
                  </option>
                ))}
              </select>
            )}
          </div>
          {actual && <small>Kun varer til selskabet. Ekstra varer vises under Hele ugen.</small>}
        </div>
        {!items.length && (
          <p>
            {dinners.length
              ? 'Ingen varer til de valgte middage. Rester købes til dagen, hvor retten laves.'
              : 'Ingen varer endnu. Tilføj en vare eller vælg andre datoer.'}
          </p>
        )}
        {aisles.map(
          (name, i) =>
            items.some((v) => v.aisle === i) && (
              <div key={i}>
                <h2>{name}</h2>
                {items
                  .filter((v) => v.aisle === i)
                  .map((v) => (
                    <div key={v.key} className="itemLine">
                      <button
                        className="checkItem"
                        aria-label={'Købt · ' + v.name}
                        disabled={!v.bought && !v.packs}
                        aria-pressed={!v.packs}
                        onClick={() => buy(v)}
                      >
                        {tick(!v.packs)}
                      </button>
                      <button className="line grow" onClick={() => open(v.key)}>
                        <span className={'grow' + (!v.packs ? ' strike' : '')}>{v.name}</span>
                        <b className="amount">
                          {!v.packs
                            ? v.bought
                              ? 'Købt'
                              : 'På lager'
                            : v.manual?.unspecified && v.total === 1 && !v.product
                              ? ''
                              : (v.bought ? 'Mangler ' : '') +
                                (v.packs > 1 && v.pack !== 1
                                  ? v.packs + ' × ' + quantity(v.pack, v.unit)
                                  : quantity(v.pack * v.packs, v.unit))}
                        </b>
                      </button>
                    </div>
                  ))}
              </div>
            ),
        )}
        <button className="row wide" onClick={() => open('review')}>
          <ShoppingBasket />
          Gennemgå indkøb
          <ChevronRight />
        </button>
      </section>
      {modal === 'pantry' && (
        <Pantry
          enabled={carryover}
          update={setCarryover}
          s={s}
          weeks={weeks}
          items={items}
          ai={ai}
          close={() => open('')}
          finish={(data, undo) => {
            if (undo.after.length && !save(data)) return false
            if (undo.after.length) rememberStock(undo)
            else tell('Lageret er uændret')
            open('')
            return true
          }}
        />
      )}
      {modal && modal !== 'pantry' && (
        <Sheet
          title={
            modal === 'dinners'
              ? 'Vælg middage'
              : modal === 'add'
                ? 'Tilføj vare'
                : modal === 'store'
                  ? 'Butik og priser'
                  : modal === 'review'
                    ? 'Gennemgå indkøb'
                    : item?.name || 'Vare'
          }
          back={() => open('')}
        >
          {modal === 'dinners' && <TripPicker s={s} initial={scope} apply={apply} />}
          {modal === 'add' && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const f = new FormData(e.currentTarget),
                  name = String(f.get('name')).trim(),
                  [amount, unit] = toBase(Number(f.get('n')), String(f.get('unit')))
                const target = String(f.get('week') || weeks[0])
                const earlier = Object.entries({ ...s.pantryLabels, ...s.manual }).find(
                  ([, v]) => v.name.toLowerCase() === name.toLowerCase() && v.unit === unit,
                )
                const key =
                  target +
                  ':' +
                  ([...Object.keys(foods), ...Object.keys(s.ownFoods || {})].find(
                    (k) =>
                      foodFor(s, k)[0].toLowerCase() === shoppingLabel(k, name).toLowerCase() &&
                      foodFor(s, k)[2] === unit,
                  ) ||
                    earlier?.[0].slice(11) ||
                    uid())
                const ref = foodFor(s, key.slice(11))
                if (
                  name &&
                  save({
                    ...s,
                    manual: {
                      ...s.manual,
                      [key]: {
                        name,
                        amount: amount + (s.manual[key]?.amount || 0),
                        unit,
                        aisle: ref?.[1] ?? Number(f.get('aisle')),
                        pack:
                          ref?.[3] ||
                          s.manual[key]?.pack ||
                          (earlier && s.manual[earlier[0]]?.pack) ||
                          amount,
                      },
                    },
                  })
                ) {
                  if (trip && !trip.manual) apply({ ...trip, manual: true })
                  else {
                    show('')
                    open('')
                  }
                }
              }}
            >
              {!ai && (
                <small>Foto og tale kræver AI. Du kan skrive flere varer direkte på listen.</small>
              )}
              {weeks.length > 1 && (
                <label>
                  Gem varen i
                  <select name="week">
                    {weeks.map((dt) => (
                      <option key={dt} value={dt}>
                        {tripLabel(wholeWeek(dt))}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                Vare
                <input
                  required
                  maxLength={70}
                  name="name"
                  list="food-options"
                  placeholder="Fx havregryn"
                />
                <datalist id="food-options">
                  {Object.values(foods).map(([v]) => (
                    <option key={v}>{v}</option>
                  ))}
                </datalist>
              </label>
              <div className="pair">
                <label>
                  Mængde
                  <input
                    required
                    name="n"
                    type="number"
                    step="any"
                    min=".01"
                    max={1000}
                    defaultValue={1}
                    inputMode="decimal"
                  />
                </label>
                <label>
                  Enhed
                  <select name="unit">
                    {['stk.', 'g', 'kg', 'ml', 'dl', 'l', 'fed'].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </label>
              </div>
              <label>
                Afdeling
                <select name="aisle" defaultValue="5">
                  {aisles.map((v, i) => (
                    <option key={i} value={i}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <button className="primary wide">Tilføj til listen</button>
            </form>
          )}
          {modal.includes(':') && !item && <p>Varen er ikke længere på listen.</p>}
          {item && (
            <ItemEdit
              item={item}
              s={s}
              save={(v) => {
                if (save(v)) open('')
              }}
              goma={online && goma}
            />
          )}
          {modal === 'store' && (
            <>
              <label>
                Butik på denne tur
                <select
                  value={store}
                  onChange={(e) => changeTrip({ ...choice, store: e.target.value })}
                >
                  {stores.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              <label>
                Indkøbsform
                <select
                  value={s.settings.mode}
                  onChange={(e) => changeTrip({ ...choice, mode: e.target.value })}
                >
                  {['I butik', 'Afhentning', 'Levering'].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              <small>
                Kun denne indkøbstur i denne fane. Vælg din faste butik under Mine indstillinger.
              </small>
              {(choice.store || choice.mode) && (
                <button className="planLink" onClick={() => changeTrip({ key })}>
                  Brug standardvalg
                </button>
              )}
              <ShoppingSwitch label="Foreslå genkøb" enabled={reorders} update={setReorders} />
              <small>
                Kun for din konto. Efter mindst tre regelmæssige køb i familien kan du få forslag på
                listen. Du vælger selv, hvad du tilføjer.
              </small>
              {prices}
              {online && (
                <>
                  <h2>Goma</h2>
                  <p>
                    {goma
                      ? 'Forbundet. Åbn en vare for at slå den op.'
                      : 'Ikke forbundet. Du kan selv gemme produktnavn, pakke og pris på hver vare.'}
                  </p>
                  {online && !goma && (
                    <button
                      className="outline wide"
                      onClick={async () => {
                        try {
                          const v = await post({ action: 'connect' }, 'goma')
                          location.assign(v.url)
                        } catch {
                          connect(false)
                          open('')
                          tell('Goma er utilgængelig. Listen virker stadig.')
                        }
                      }}
                    >
                      Forbind med Goma
                      <ExternalLink />
                    </button>
                  )}
                  <p>
                    Goma er en uafhængig tjeneste. Ingen automatisk kurvoverførsel. Tjek selv alle varer
                    før køb.
                  </p>
                </>
              )}
              <button className="primary wide" onClick={() => open('review')}>
                Gennemgå indkøb
              </button>
            </>
          )}
          {modal === 'review' && (
            <>
              <b>
                {tripLabel(scope)} · {dinnerCount(dinners.length)}
              </b>
              <p>
                {store} · {cost.known} af {items.length} priser kendt. Tjek allergener, mængder, tilbud
                og medlemskrav i butikken.
              </p>
              {items
                .filter((v) => v.packs)
                .map((v) => (
                  <button className="row wide" key={v.key} onClick={() => open(v.key)}>
                    <span className="grow">
                      {productName(v)}
                      <small>
                        {v.product ? v.product.terms || 'Manuelt bekræftet' : 'Intet produkt valgt'}
                      </small>
                    </span>
                    {v.packs} × {quantity(v.pack, v.unit)} · {v.cost == null ? 'Ukendt' : money(v.cost)}
                  </button>
                ))}
              <button
                className="outline wide"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(listText)
                    open('')
                    tell('Listen er kopieret')
                  } catch {
                    open('')
                    tell('Listen kunne ikke kopieres')
                  }
                }}
              >
                <Copy />
                Kopiér indkøbsliste
              </button>
              <a
                className="primary wide"
                href={
                  store === 'Nemlig'
                    ? 'https://www.nemlig.com/'
                    : store === 'BilkaToGo'
                      ? 'https://www.bilkatogo.dk/'
                      : store === 'REMA 1000'
                        ? 'https://shop.rema1000.dk/'
                        : 'https://goma.gg/dagligvarer'
                }
                target="_blank"
                rel="noreferrer"
              >
                Åbn {['Nemlig', 'BilkaToGo', 'REMA 1000'].includes(store) ? store : 'Goma'}
                <ExternalLink />
              </a>
              <p>Vælg selv varerne i butikken. Der sendes ingen varer automatisk.</p>
              {online && outstanding.length > 0 && (
                <details>
                  <summary>Brug Goma i ChatGPT</summary>
                  <p>
                    Gennemgå listen, og kopiér derefter forespørgslen til en samtale med Goma. Det
                    kræver en Goma-konto.{' '}
                    {store === 'Nemlig'
                      ? 'Gomas link kan lægge matchede varer i kurven med antal.'
                      : store === 'BilkaToGo'
                        ? 'Gomas link viser varerne samlet. Du vælger selv antal.'
                        : 'Tjek selv dækningen i din butik.'}
                  </p>
                  <p className="result">{requestText}</p>
                  <button
                    className="outline wide"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(requestText)
                        setReview(true)
                      } catch {
                        setReview(false)
                        open('')
                        tell('Kunne ikke kopiere forespørgslen')
                      }
                    }}
                  >
                    <Copy />
                    {review ? 'Kopieret' : 'Kopiér til Goma'}
                  </button>
                  <a
                    className="row"
                    href="https://chatgpt.com/plugins/plugin_asdk_app_6b17eaa782a881918cffee0c1f1ef5ee"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Åbn Goma i ChatGPT
                    <ExternalLink />
                  </a>
                </details>
              )}
            </>
          )}
        </Sheet>
      )}
    </>
  )
}
function ItemEdit({
  item: v,
  s,
  save,
  goma,
}: {
  item: TripItem
  s: Data
  save: (s: Data) => void
  goma: boolean
}) {
  const [opening] = useState(v)
  const standalone = !foodFor(s, v.k) && v.parts.length === 1 && !!v.manual
  const [values, setValues] = useState(() =>
    Object.fromEntries(
      v.parts.map(({ item }) => [
        item.key,
        { pantry: item.pantry, bought: item.bought, manual: item.manual?.amount || 0 },
      ]),
    ),
  )
  const [pack, size] = useState(v.pack),
    [result, set] = useState('')
  const store = s.settings.store
  const changed = !same(v, opening)
  const drained = Object.hasOwn(drainedPulses, v.k)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget),
          name = String(f.get('product')).trim(),
          price = f.get('price')
        if (changed) return
        const matches = { ...s.matches }
        if (name || price || pack !== v.pack)
          matches[v.matchKey] = {
            store,
            name: name || v.name,
            price: price ? Number(price) : undefined,
            pack,
            terms: String(f.get('terms')),
            until: String(f.get('until')),
            at: new Date().toISOString(),
          }
        else delete matches[v.matchKey]
        const manual = { ...s.manual },
          carry = { ...s.carry },
          pantry = { ...s.pantry },
          pantryLabels = { ...s.pantryLabels }
        let data = s
        for (const part of v.parts) {
          const { item, selected } = part
          const row = values[item.key]
          if (item.manual && selected.some((x) => x.date === 'manual')) {
            if (row.manual || row.bought) {
              const label = standalone ? String(f.get('label')).trim() : item.manual.name
              if (!label) return
              manual[item.key] = {
                ...item.manual,
                name: label,
                amount: row.manual,
                ...(row.manual !== item.manual.amount ? { unspecified: undefined } : {}),
              }
            } else delete manual[item.key]
          }
          if (row.pantry !== item.pantry) {
            if (carry[item.key] !== undefined && row.pantry < item.pantry) {
              carry[item.key] = row.pantry
            } else {
              delete carry[item.key]
              pantry[item.key] = row.pantry
            }
            if (!row.pantry || foodFor(s, item.k)) delete pantryLabels[item.key]
            else pantryLabels[item.key] = { name: item.name, unit: item.unit }
          }
          data = setWeeklyPurchase(data, part, row.bought)
        }
        save({
          ...data,
          manual,
          pantry,
          ...(s.carry ? { carry } : {}),
          matches,
          ...(s.pantryLabels || Object.keys(pantryLabels).length ? { pantryLabels } : {}),
        })
      }}
    >
      {standalone && (
        <label>
          Varenavn
          <input name="label" required pattern=".*\S.*" maxLength={70} defaultValue={v.name} />
        </label>
      )}
      {!v.manual?.unspecified && <p>Behov i alt · {quantity(v.total, v.unit)}</p>}
      {Object.entries(v.source)
        .filter(([k]) => k !== 'manual')
        .map(([d, n]) => (
          <p key={d}>
            {day(d)} {shortDate(d)} · {recipeFor(s, s.meals[d].recipe).title} · {quantity(n, v.unit)}
          </p>
        ))}
      {opening.parts.map(({ item, selected, whole }) => {
        const key = item.key
        const row = values[key]
        function update(field: keyof typeof row, n: number) {
          setValues((old) => ({ ...old, [key]: { ...old[key], [field]: n } }))
        }
        return (
          <div key={key}>
            {(!whole || opening.parts.length > 1) && (
              <h2>Hele ugen · {tripLabel(wholeWeek(key.slice(0, 10)))}</h2>
            )}
            {item.manual && selected.some((x) => x.date === 'manual') && (
              <Num
                title="Ekstra på listen (0 fjerner)"
                value={row.manual}
                unit={v.unit}
                onChange={(n) => update('manual', n)}
              />
            )}
            {s.carry?.[item.key] !== undefined && s.carry[item.key] > 0 && (
              <small>Fra tidligere uger · {quantity(item.pantry, item.unit)}</small>
            )}
            <div className="pair">
              <Num
                title="På lager til ugen"
                unit={v.unit}
                value={row.pantry}
                onChange={(n) => update('pantry', n)}
              />
              <Num
                title="Købt"
                unit={v.unit}
                value={row.bought}
                onChange={(n) => update('bought', n)}
              />
            </div>
          </div>
        )
      })}
      <h2>Produkt hos {store}</h2>
      {goma && (
        <>
          <button
            type="button"
            className="wide outline"
            disabled={result === 'Søger …'}
            onClick={async () => {
              set('Søger …')
              try {
                set((await post({ action: 'search', query: v.name, store }, 'goma')).text)
              } catch {
                set('Opslag mislykkedes. Udfyld varen manuelt.')
              }
            }}
          >
            Slå op hos Goma
          </button>
          <p className="result">{result}</p>
        </>
      )}
      <label>
        Produkt eller erstatning
        <input
          name="product"
          maxLength={120}
          defaultValue={v.product ? productName(v) : undefined}
          placeholder={v.name}
        />
      </label>
      <small>Tjek selv indhold, allergener og drænet vægt. En erstatning ændrer ikke opskriften.</small>
      <div className="pair">
        <Num
          title={drained ? 'Drænet vægt pr. dåse' : 'Pakkestørrelse'}
          unit={v.unit}
          value={pack}
          min={0.01}
          onChange={size}
        />
        <label>
          {drained ? 'Pris i kr. pr. dåse' : 'Pris i kr. pr. pakke'}
          <input
            name="price"
            type="number"
            step=".01"
            min={0}
            defaultValue={v.product?.price}
            placeholder="Ukendt"
            inputMode="decimal"
          />
        </label>
      </div>
      <label>
        Tilbud gælder til
        <input type="date" name="until" defaultValue={v.product?.until} />
      </label>
      <label>
        Medlemskrav eller vilkår
        <input name="terms" maxLength={150} defaultValue={v.product?.terms} />
      </label>
      {v.product && (
        <small>
          Bekræftet {new Date(v.product.at).toLocaleString('da-DK', { timeZone: 'Europe/Copenhagen' })}
        </small>
      )}
      {changed && <p className="warn">En anden har rettet varen. Åbn den igen for at se ændringen.</p>}
      {standalone && (
        <button
          type="button"
          className="row wide"
          disabled={changed}
          onClick={() => {
            const manual = { ...s.manual },
              bought = { ...s.bought },
              purchasedFor = { ...s.purchasedFor }
            delete manual[v.key]
            delete bought[v.key]
            delete purchasedFor[v.key]
            save({ ...s, manual, bought, purchasedFor })
          }}
        >
          Fjern fra listen
        </button>
      )}
      <div className="planFooter">
        <button className="primary wide" disabled={!pack || changed}>
          Gem vare
        </button>
      </div>
    </form>
  )
}
