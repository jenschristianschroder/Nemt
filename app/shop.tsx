import { useEffect, useState } from 'react'
import {
  Plus,
  ShoppingBasket,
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
  type Item,
  format,
  quantity,
  recipeFor,
  money,
  stores,
  week,
  monday,
  day,
  shopping,
  estimate,
  uid,
  toBase,
  today,
  date,
} from '../lib/model'
import { aisles, foods } from '../lib/recipes'
import { Sheet, tick, WeekNav, Num } from './ui'
import { post, sessionFetch } from './session'
export function Shop({
  s,
  w,
  setWeek,
  save,
  online,
  tell,
}: {
  s: Data
  w: string
  setWeek: (d: string) => void
  save: (s: Data) => boolean
  online: boolean
  tell: (s: string) => void
}) {
  const [modal, open] = useState(''),
    [filter, show] = useState(''),
    [undo, remember] = useState<{ key: string; was: number; after: number }>(),
    [goma, connect] = useState(false)
  const store = s.settings.store
  const [review, setReview] = useState(false)
  useEffect(() => {
    if (online)
      sessionFetch('/api/goma')
        .then((r) => r.json())
        .then((v) => connect(!!v.connected))
        .catch(() => {})
  }, [online])
  const dates = week(w)
  const parties = dates.filter((d) => s.meals[d]?.party)
  const actual = parties.includes(filter) ? filter : ''
  const dinners = dates.filter((d) => s.meals[d] && (!actual || actual === d))
  const items = shopping(s, w, actual),
    done = items.filter((v) => !v.packs).length,
    cost = estimate(items, actual),
    item = items.find((v) => v.key === modal)
  function buy(v: Item) {
    const after = v.packs ? v.bought + v.pack * v.packs : 0
    remember({ key: v.key, was: v.bought, after })
    save({ ...s, bought: { ...s.bought, [v.key]: after } })
  }
  const outstanding = items.filter((v) => v.packs)
  const listText = outstanding
    .map((v) => (v.product?.name || v.name) + ' · ' + v.packs + ' × ' + quantity(v.pack, v.unit))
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
              {v.product?.name || v.name}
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
        <WeekNav
          w={w}
          current={monday(today())}
          change={(d) => {
            show('')
            remember(undefined)
            setWeek(d)
          }}
        />
        <div className="barActions">
          <button className="primary" onClick={() => open('add')}>
            <Plus /> Tilføj vare
          </button>
        </div>
      </div>
      <section className="list">
        <button className="row coverage card wide" onClick={() => open('dinners')}>
          <Utensils />
          <span className="grow">
            {dinners.length} {dinners.length === 1 ? 'middag' : 'middage'}
          </span>
          <small>Se retter</small>
          <ChevronRight />
        </button>
        <div className="controls">
          <div className="spread">
            <b>
              {done} af {items.length} varer
            </b>
            {undo && s.bought[undo.key] === undo.after && (
              <button
                className="line"
                onClick={() => {
                  save({ ...s, bought: { ...s.bought, [undo.key]: undo.was } })
                  remember(undefined)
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
            {!!parties.length && (
              <select
                aria-label="Filtrér selskab"
                value={actual}
                onChange={(e) => show(e.target.value)}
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
          {actual && <small>Viser selskabets varer med ugens samlede restkøb.</small>}
        </div>
        {!items.length && <p>Ingen varer endnu. Tilføj en vare eller planlæg ugen.</p>}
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
      {modal && (
        <Sheet
          title={
            modal === 'dinners'
              ? 'Middage på listen'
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
          {modal === 'dinners' && (
            <>
              <p>
                {date(w)} – {date(dates[6])}
                {actual ? ' · Filtreret på selskab' : ''}
              </p>
              {dates
                .filter((d) => !actual || actual === d)
                .map((d) => {
                  const m = s.meals[d]
                  return (
                    <div key={d} className="row">
                      <span className="grow">
                        <small>
                          {day(d)} {date(d)}
                        </small>
                        {m ? recipeFor(s, m.recipe).title : 'Ingen middag'}
                        {m?.from && <small>Rester fra dagen før</small>}
                        {m?.party && <small>Inklusive selskabsmenu</small>}
                      </span>
                      {m && <small>{m.people.length} pers.</small>}
                    </div>
                  )
                })}
              <p>Tryk på en vares navn for at se, hvilke retter den indgår i.</p>
            </>
          )}
          {modal === 'add' && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const f = new FormData(e.currentTarget),
                  name = String(f.get('name')).trim(),
                  [amount, unit] = toBase(Number(f.get('n')), String(f.get('unit')))
                const key =
                  w +
                  ':' +
                  (Object.keys(foods).find(
                    (k) => foods[k][0].toLowerCase() === name.toLowerCase() && foods[k][2] === unit,
                  ) ||
                    Object.keys(s.manual)
                      .find(
                        (k) =>
                          k.startsWith(w + ':') &&
                          s.manual[k].name.toLowerCase() === name.toLowerCase() &&
                          s.manual[k].unit === unit,
                      )
                      ?.slice(11) ||
                    uid())
                const ref = foods[key.slice(11)]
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
                        pack: ref?.[3] || s.manual[key]?.pack || amount,
                      },
                    },
                  })
                )
                  open('')
              }}
            >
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
          {item && (
            <ItemEdit
              item={item}
              s={s}
              save={(v) => {
                if (save(v)) open('')
              }}
              goma={goma}
            />
          )}
          {modal === 'store' && (
            <>
              <label>
                Foretrukken butik
                <select
                  value={store}
                  onChange={(e) => save({ ...s, settings: { ...s.settings, store: e.target.value } })}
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
                  onChange={(e) => save({ ...s, settings: { ...s.settings, mode: e.target.value } })}
                >
                  {['I butik', 'Afhentning', 'Levering'].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              <p>Indkøbsformen er et ønske. Tjek muligheder, lager og gebyrer hos butikken.</p>
              {prices}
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
                Goma er en uafhængig tjeneste. Ingen automatisk kurvoverførsel. Tjek selv alle varer før
                køb.
              </p>
              <button className="primary wide" onClick={() => open('review')}>
                Gennemgå indkøb
              </button>
            </>
          )}
          {modal === 'review' && (
            <>
              <p>
                {store} · {cost.known} af {items.length} priser kendt. Tjek allergener, mængder, tilbud
                og medlemskrav i butikken.
              </p>
              {items
                .filter((v) => v.packs)
                .map((v) => (
                  <button className="row wide" key={v.key} onClick={() => open(v.key)}>
                    <span className="grow">
                      {v.product?.name || v.name}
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
              {outstanding.length > 0 && (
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
  item: Item
  s: Data
  save: (s: Data) => void
  goma: boolean
}) {
  const [opening] = useState(v)
  const [bought, buy] = useState(v.bought),
    [pantry, have] = useState(v.pantry),
    [pack, size] = useState(v.pack),
    [result, set] = useState(''),
    [manual, amount] = useState(v.manual?.amount || 0)
  const store = s.settings.store
  const changed =
    v.bought !== opening.bought ||
    v.pantry !== opening.pantry ||
    v.product?.at !== opening.product?.at ||
    v.matchKey !== opening.matchKey
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget),
          name = String(f.get('product')).trim(),
          price = f.get('price')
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
        const list = { ...s.manual }
        if (v.manual) {
          if (manual || bought) list[v.key] = { ...v.manual, amount: manual }
          else delete list[v.key]
        }
        save({
          ...s,
          bought: { ...s.bought, [v.key]: bought },
          pantry: { ...s.pantry, [v.key]: pantry },
          manual: list,
          matches,
        })
      }}
    >
      <p>Behov i alt · {quantity(v.total, v.unit)}</p>
      {Object.entries(v.source)
        .filter(([k]) => k !== 'manual')
        .map(([d, n]) => (
          <p key={d}>
            {day(d)} · {recipeFor(s, s.meals[d].recipe).title} · {quantity(n, v.unit)}
          </p>
        ))}
      {v.manual && (
        <Num title="Ekstra på listen (0 fjerner)" value={manual} unit={v.unit} onChange={amount} />
      )}
      <div className="pair">
        <Num title="På lager til ugen" unit={v.unit} value={pantry} onChange={have} />
        <Num title="Købt" unit={v.unit} value={bought} onChange={buy} />
      </div>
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
        <input name="product" maxLength={120} defaultValue={v.product?.name} placeholder={v.name} />
      </label>
      <small>Tjek selv indhold, allergener og drænet vægt. En erstatning ændrer ikke opskriften.</small>
      <div className="pair">
        <Num title="Pakkestørrelse" unit={v.unit} value={pack} min={0.01} onChange={size} />
        <label>
          Pris i kr. pr. pakke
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
      <button className="primary wide sticky" disabled={!pack || changed}>
        Gem vare
      </button>
    </form>
  )
}
