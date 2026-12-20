import { same } from '../lib/sync'
import { DotSettings } from './dot'
import { ReminderSettings } from './reminders'
import { ProfileActions } from './profile-actions'
import { PasswordSettings } from './password'
import { useEffect, useState } from 'react'
import {
  ChevronRight,
  ChevronLeft,
  Plus,
  Users,
  Copy,
  House,
  SlidersHorizontal,
  Link2,
  UserRound,
  Check,
  ShieldCheck,
  Bell,
  KeyRound,
} from 'lucide-react'
import {
  type Data,
  type Person,
  diets,
  profile,
  residents,
  uid,
  stores,
  shoppingModes,
  planningGoals,
} from '../lib/model'
import { Avatar, tick } from './ui'
import type { useFamily } from './session'
import { ShoppingSwitch } from './quick-shopping'
import { canEditProfile, type Member, type Preferences } from '../lib/household'
export function ProfileForm({
  initial,
  submit,
  owner = false,
}: {
  initial: Person
  owner?: boolean
  submit: (p: Person) => void
}) {
  const [p, set] = useState(initial)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        submit({ ...p, name: p.name.trim() })
      }}
    >
      <label>
        Navn
        <input
          required
          maxLength={52}
          value={p.name}
          onChange={(e) => set({ ...p, name: e.target.value })}
        />
      </label>
      <label>
        Kost
        <select value={p.diet} onChange={(e) => set({ ...p, diet: e.target.value as Person['diet'] })}>
          {diets.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </label>
      <label>
        Allergier og udelukkelser
        <input
          maxLength={200}
          value={p.allergy}
          placeholder="Fx mælk, soja"
          onChange={(e) => set({ ...p, allergy: e.target.value })}
        />
      </label>
      <small>
        Adskil med komma. Skriv “ingen” ved bekræftet fravær af allergier. Tomt betyder uafklaret.
      </small>
      <label>
        Spiser helst ikke
        <input maxLength={180} value={p.avoid} onChange={(e) => set({ ...p, avoid: e.target.value })} />
      </label>
      <label>
        Livretter
        <input maxLength={180} value={p.likes} onChange={(e) => set({ ...p, likes: e.target.value })} />
      </label>
      <div className="pair">
        <label>
          Portion
          <select value={p.portion} onChange={(e) => set({ ...p, portion: Number(e.target.value) })}>
            <option value=".5">Lille (½)</option>
            <option value="1">Almindelig</option>
            <option value="1.5">Stor (1½)</option>
            <option value="2">Dobbelt</option>
          </select>
        </label>
        <label>
          Madlavning
          <select value={p.confidence} onChange={(e) => set({ ...p, confidence: e.target.value })}>
            <option value="">Ikke valgt</option>
            <option>Nybegynder</option>
            <option>Øvet</option>
            <option>Rutineret</option>
          </select>
        </label>
      </div>
      {owner && initial.type === 'once' && (
        <button
          type="button"
          className="row wide"
          onClick={() => set({ ...p, type: p.type === 'guest' ? 'once' : 'guest' })}
        >
          {tick(p.type === 'guest')}Gem som fast gæst
        </button>
      )}
      <button className="primary wide sticky" disabled={!p.name.trim()}>
        Gem profil
      </button>
    </form>
  )
}
export function AccountAvatar({
  handle,
  id,
  people,
}: {
  handle: string
  id?: string | null
  people: Data['people']
}) {
  if (id && people[id]) return <Avatar id={id} name={people[id].name} />
  const name = handle.split('@')[0] || handle
  const parts = name.split(/[._+\-]+/).filter(Boolean)
  const initials = parts.length > 1 ? parts[0][0] + parts.at(-1)![0] : name.slice(0, 2)
  const hue = Array.from(handle).reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 360, 0)
  return (
    <span
      aria-hidden="true"
      className="avatar monogram"
      style={{ backgroundColor: 'hsl(' + hue + ', 55%, 86%)' }}
    >
      {initials.toUpperCase()}
    </span>
  )
}
const pages = [
  ['profile', 'Min profil', UserRound],
  ['personal', 'Mine indstillinger', SlidersHorizontal],
  ['reminders', 'Påmindelser', Bell],
  ['house', 'Husstandens indstillinger', House],
  ['members', 'Medlemmer og gæster', Users],
  ['connections', 'Forbindelser', Link2],
  ['password', 'Adgangskode og gendannelse', KeyRound],
] as const
type Page = (typeof pages)[number][0] | 'menu' | 'invite' | 'edit' | 'member' | 'person'
export type SettingsStart = Extract<Page, 'menu' | 'profile' | 'members' | 'password' | 'house'>
const role = (owner: boolean) => (owner ? 'Ejer' : 'Medlem')
type Family = ReturnType<typeof useFamily>

function HouseholdForm({
  s,
  save,
  owner,
  aiConfigured,
}: {
  s: Data
  save: (s: Data) => boolean
  owner: boolean
  aiConfigured: boolean
}) {
  const [original, remember] = useState(s.settings)
  const [values, set] = useState(s.settings)
  const stale = owner && !same(s.settings, original)
  const value = owner ? values : s.settings
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (owner && !stale) save({ ...s, settings: { ...values, name: values.name?.trim() } })
      }}
    >
      <fieldset disabled={!owner}>
        <label>
          Husstandens navn
          <input
            placeholder="Min husstand"
            value={value.name || ''}
            maxLength={52}
            onChange={(e) => set({ ...values, name: e.target.value })}
          />
        </label>
        <label>
          Familiens spisetid
          <input
            type="time"
            value={value.dinnerTime || ''}
            onChange={(e) => set({ ...values, dinnerTime: e.target.value })}
          />
        </label>
        <label>
          Fokus for nye madplaner
          <select
            value={value.goal || planningGoals[0]}
            onChange={(e) => set({ ...values, goal: e.target.value as typeof value.goal })}
          >
            {planningGoals.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <label>
          Familiens butik
          <select value={value.store} onChange={(e) => set({ ...values, store: e.target.value })}>
            {stores.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <label>
          Familiens indkøbsform
          <select value={value.mode} onChange={(e) => set({ ...values, mode: e.target.value })}>
            {shoppingModes.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="spread wide row"
          aria-pressed={value.allowAI !== false}
          onClick={() => set({ ...values, allowAI: value.allowAI === false })}
        >
          Tillad AI
          <span className="switch" />
        </button>
        <small>
          {aiConfigured
            ? 'Ved brug af AI sendes de valgte oplysninger til OpenAI.'
            : 'AI er ikke aktiveret på serveren.'}
        </small>
        <button
          type="button"
          className="spread wide row"
          aria-pressed={value.allowConnections !== false}
          onClick={() => set({ ...values, allowConnections: value.allowConnections === false })}
        >
          Tillad forbindelser
          <span className="switch" />
        </button>
        <small>Hver person vælger selv, om de vil forbinde ChatGPT, Dot eller Goma.</small>
        {owner && value.allowConnections === false && s.settings.allowConnections !== false && (
          <p className="warn">
            Når du gemmer, afbrydes alle forbindelser for hele husstanden. Alle skal selv forbinde igen.
          </p>
        )}
      </fieldset>
      {stale ? (
        <div className="hint" role="alert">
          En anden har ændret indstillingerne.{' '}
          <button
            type="button"
            className="planLink"
            onClick={() => {
              remember(s.settings)
              set(s.settings)
            }}
          >
            Hent de nye valg
          </button>
        </div>
      ) : owner ? (
        <button className="primary">Gem for husstanden</button>
      ) : (
        <p>Kun en ejer kan ændre husstandens indstillinger.</p>
      )}
    </form>
  )
}

export function Settings({
  family,
  initial = 'menu',
  save,
  tell,
}: {
  family: Family
  initial?: SettingsStart
  save: (v: Data) => boolean
  tell: (v: string) => void
}) {
  const { s, base } = family.local!
  const { owner, personId: me, members, invitations, accountId, preferences: p } = base
  const owners = members.filter((m) => m.owner)
  const [page, show] = useState<Page>(initial)
  const [id, select] = useState('')
  const [choice, choose] = useState('')
  const [theme, appearance] = useState('auto')
  useEffect(() => appearance(document.documentElement.dataset.theme || 'auto'), [])
  const [code, setCode] = useState('')
  const [err, say] = useState('')
  const [busy, wait] = useState(false)
  const [confirm, ask] = useState('')
  const [archiveId, archive] = useState('')
  const [notice, report] = useState('')
  useEffect(() => {
    document.querySelector('dialog')?.scrollTo(0, 0)
  }, [page])
  const free = Object.entries(s.people).filter(
    ([id, p]) =>
      p.type === 'home' &&
      !members.some((m) => m.personId === id) &&
      !invitations.some((i) => i.personId === id),
  )
  const member = members.find((m) => m.id === id)
  const back =
    page === 'reminders'
      ? 'personal'
      : page === 'member' || page === 'invite' || page === 'edit' || page === 'person'
        ? 'members'
        : 'menu'
  function go(next: Page, key = '') {
    show(next)
    select(key)
    choose('')
    say('')
    report('')
    ask('')
    archive('')
    setCode('')
  }
  async function perform(task: () => Promise<unknown>) {
    wait(true)
    say('')
    report('')
    try {
      await task()
    } catch (e) {
      say((e as { status: number }).status ? (e as Error).message : 'Tjek forbindelsen, og prøv igen.')
    } finally {
      wait(false)
    }
  }
  function command(cmd: Record<string, unknown>, message: string, to: Page = 'members') {
    return perform(async () => {
      await family.manage(cmd)
      go(to)
      report(message)
    })
  }
  function preference(patch: Preferences) {
    return perform(() => family.manage({ action: 'preference', patch }))
  }
  function savePerson(key: string, person: Person) {
    if (save({ ...s, people: { ...s.people, [key]: person } })) {
      go(back)
      report('Profilen er gemt')
    }
  }
  function assign(m: Member) {
    return !owner ? (
      <p>Bed en ejer om at knytte dit login til din profil under Medlemmer og gæster.</p>
    ) : free.length ? (
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void command(
            m.id === accountId
              ? { action: 'profile', personId: choice }
              : { action: 'assign', personId: choice, account: m.id },
            'Profilen er tilknyttet',
            back,
          )
        }}
      >
        <label>
          {m.id === accountId ? 'Min profil' : 'Vælg profil'}
          <select
            aria-label={m.id === accountId ? 'Min profil' : 'Vælg profil'}
            required
            value={choice}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">Vælg et navn</option>
            {free.map(([key, p]) => (
              <option key={key} value={key}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <small>
          Profilen bliver knyttet til dette login. Dine svar og vurderinger følger profilen.
        </small>
        <button className="primary" disabled={!choice || busy || !base.data.people[choice]}>
          Tilknyt profil
        </button>
      </form>
    ) : (
      <button className="row wide" onClick={() => go('edit', 'home')}>
        <Plus /> Tilføj medlem
      </button>
    )
  }
  function memberName(m: Member) {
    return (m.personId && s.people[m.personId]?.name) || m.handle || 'Uden profil'
  }
  function actions(personId: string) {
    const person = s.people[personId]
    return (
      person && (
        <ProfileActions
          key={personId + ':' + person.type + ':' + base.version}
          data={s}
          id={personId}
          base={base}
          busy={busy}
          command={command}
        />
      )
    )
  }
  function memberRow(m: Member) {
    const self = m.id === accountId
    const name = memberName(m)
    const content = (
      <>
        <AccountAvatar handle={m.handle || '–'} id={m.personId} people={s.people} />
        <span className="grow">
          {name}
          {self ? ' · Dig' : ''}
          <small>
            {role(m.owner)}
            {m.personId && s.people[m.personId]?.type === 'guest' && ' · Fast gæst'}
            {m.personId && m.handle ? ' · ' + m.handle : ''}
          </small>
        </span>
      </>
    )
    return page !== 'member' && (owner || self) ? (
      <button className="row wide" key={m.id} onClick={() => go('member', m.id)}>
        {content}
        <ChevronRight />
      </button>
    ) : (
      <div className="row" key={m.id}>
        {content}
      </div>
    )
  }
  return (
    <div className="accountSettings">
      {page !== 'menu' && (
        <button className="line planLink" onClick={() => go(back)}>
          <ChevronLeft />
          {back === 'menu'
            ? 'Tilbage'
            : back === 'personal'
              ? 'Mine indstillinger'
              : 'Medlemmer og gæster'}
        </button>
      )}
      {page !== 'menu' && (
        <h3>
          {pages.find(([key]) => key === page)?.[1] ||
            (page === 'invite' ? 'Invitér til husstanden' : page === 'member' ? 'Adgang' : 'Profil')}
        </h3>
      )}
      {err && (
        <p role="alert" className="warn">
          {err}
        </p>
      )}
      {notice && (
        <p role="status" className="hint">
          {notice}
        </p>
      )}
      {page === 'menu' && (
        <>
          <div className="line accountCardRow">
            <AccountAvatar handle={base.handle} id={me} people={s.people} />
            <span className="grow">
              <b>{me ? s.people[me]?.name : base.handle}</b>
              <small>
                {s.settings.name || 'Min husstand'} · {owners.length ? role(owner) : 'Vælg ejer'}
              </small>
            </span>
          </div>
          {!owners.length && (
            <button className="outline" onClick={() => go('members')}>
              <ShieldCheck />
              Vælg husstandens første ejer
            </button>
          )}
          {pages
            .filter(([key]) => key !== 'reminders')
            .map(([key, title, Icon]) => (
              <button key={key} className="row wide" onClick={() => go(key)}>
                <Icon />
                <span className="grow">
                  {title}
                  {key === 'profile' && !me && <small>Intet navn tilknyttet</small>}
                </span>
                <ChevronRight />
              </button>
            ))}
          <button
            className="line planLink signOut"
            disabled={busy}
            onClick={() => perform(family.logout)}
          >
            Log ud
          </button>
        </>
      )}
      {page === 'password' && (
        <PasswordSettings
          handle={base.handle}
          enabled={base.recoveryEnabled}
          submit={family.password}
        />
      )}
      {page === 'profile' && (
        <>
          <small>Logget ind som {base.handle}</small>
          {me ? (
            <>
              <p>Familien kan se dine oplysninger og bruge dem i madplanen.</p>
              <ProfileForm
                key={me + s.people[me].type}
                initial={s.people[me]}
                submit={(person) => savePerson(me, person)}
              />
            </>
          ) : (
            assign(members.find((m) => m.id === accountId)!)
          )}
        </>
      )}
      {page === 'reminders' && (
        <ReminderSettings
          family={family}
          busy={busy}
          update={(reminders) => preference({ reminders })}
        />
      )}
      {page === 'personal' && (
        <>
          <button className="row wide" onClick={() => go('reminders')}>
            <Bell />
            <span className="grow">Påmindelser</span>
            <ChevronRight />
          </button>
          <label>
            Udseende på denne enhed
            <select
              value={theme}
              onChange={(e) => {
                const choice = e.target.value
                appearance(choice)
                document.documentElement.dataset.theme = choice
                try {
                  localStorage.theme = choice
                } catch {
                  say('Udseendet kunne ikke gemmes på enheden.')
                }
              }}
            >
              <option value="auto">Følg enheden</option>
              <option value="light">Lyst</option>
              <option value="dark">Mørkt</option>
            </select>
          </label>
          <label>
            Min butik
            <select
              disabled={busy}
              value={p.store || ''}
              onChange={(e) => preference({ store: e.target.value })}
            >
              <option value="">Familiens valg · {s.settings.store}</option>
              {stores.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <label>
            Min indkøbsform
            <select
              disabled={busy}
              value={p.mode || ''}
              onChange={(e) => preference({ mode: e.target.value as Preferences['mode'] })}
            >
              <option value="">Familiens valg · {s.settings.mode}</option>
              {shoppingModes.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <ShoppingSwitch
            label="Foreslå genkøb"
            enabled={!!base.reorders}
            update={(v) => family.setShoppingPreference('reorders', v)}
          />
          <ShoppingSwitch
            label="Foreslå tidligere lager"
            enabled={!!base.carryover}
            update={(v) => family.setShoppingPreference('carryover', v)}
          />
          <small>
            Butik, indkøbsform og forslag følger dit login. Varer, køb og bekræftet lager deles med
            familien.
          </small>
          <button className="row wide" onClick={() => go('connections')}>
            ChatGPT og Dot <ChevronRight />
          </button>
          <details>
            <summary>Føj til hjemmeskærmen</summary>
            <p>Åbn i Safari på iPhone, tryk på Del, og vælg Føj til hjemmeskærm.</p>
          </details>
        </>
      )}
      {page === 'house' && (
        <HouseholdForm
          key={String(owner)}
          owner={owner}
          s={s}
          aiConfigured={base.aiConfigured}
          save={(v) => {
            if (!save(v)) return false
            go('menu')
            report('Husstandens valg er gemt')
            return true
          }}
        />
      )}
      {page === 'connections' &&
        (s.settings.allowConnections === false ? (
          <p>En ejer kan slå forbindelser til under Husstandens indstillinger.</p>
        ) : (
          <>
            <DotSettings s={s} person={me} handle={base.handle} />
            <p>Du kan forbinde Goma under Indkøb → Butik og priser.</p>
          </>
        ))}
      {page === 'members' && (
        <>
          {!owners.length && (
            <div className="firstOwner">
              <b>Vælg husstandens første ejer</b>
              <p>
                Alle med login skal vælge samme person. I kan stadig planlægge imens. Ejeren kan
                bagefter udpege flere ejere.
              </p>
              {members.map((m) => (
                <button
                  key={m.id}
                  className="line wide row"
                  aria-pressed={m.id === base.ownerVote}
                  disabled={busy}
                  onClick={() => command({ action: 'nominate', account: m.id }, 'Dit valg er gemt')}
                >
                  <span className="grow">
                    {m.handle}
                    <small>
                      {m.votes} af {members.length} har valgt denne person
                    </small>
                  </span>
                  {m.id === base.ownerVote && <Check />}
                </button>
              ))}
            </div>
          )}
          {owner && members.some((m) => !m.personId) && (
            <p className="hint">
              Vælg hvert login uden profil, og tilknyt den rette hjemmeboende. Mangler personen, så brug
              Tilføj medlem først.
            </p>
          )}
          {members.map(memberRow)}
          {owner && !free.length && <small>Tilføj et medlem for at invitere en ny person.</small>}
          {owner && (
            <button className="outline" disabled={!free.length} onClick={() => go('invite')}>
              <Users />
              Invitér til husstanden
            </button>
          )}
          {invitations.map((i) => (
            <div className="row" key={i.id}>
              <span className="grow">
                {s.people[i.personId]?.name}
                <small>
                  Inviteret som {role(i.owner).toLowerCase()} · Udløber{' '}
                  {new Date(i.expires).toLocaleString('da-DK', {
                    day: 'numeric',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </small>
              </span>
              <button
                disabled={busy}
                onClick={() =>
                  command({ action: 'cancelInvite', id: i.id }, 'Invitationen er annulleret')
                }
              >
                Annullér kode
              </button>
            </div>
          ))}
          {(['home', 'guest', 'archived'] as const).map(
            (type) =>
              (type !== 'archived' ||
                (owner && Object.values(s.people).some((p) => p.type === type))) && (
                <div key={type}>
                  <h3>
                    {type === 'home'
                      ? 'Profiler uden login'
                      : type === 'guest'
                        ? 'Faste gæster'
                        : 'Arkiverede profiler'}
                  </h3>
                  {Object.entries(s.people)
                    .filter(
                      ([k, p]) =>
                        p.type === type &&
                        !members.some((m) => m.personId === k) &&
                        !invitations.some((i) => i.personId === k),
                    )
                    .map(([k, p]) => (
                      <button
                        disabled={!owner}
                        className="wide row"
                        key={k}
                        onClick={() => go('person', k)}
                      >
                        <Avatar id={k} name={p.name} />
                        <span className="grow">
                          {p.name}
                          <small>
                            {p.diet} · {p.allergy || 'Allergier uafklaret'}
                          </small>
                        </span>
                        {owner && <ChevronRight />}
                      </button>
                    ))}
                  {owner && type !== 'archived' && (
                    <button className="wide row" onClick={() => go('edit', type)}>
                      <Plus />
                      Tilføj {type === 'home' ? 'medlem' : 'fast gæst'}
                    </button>
                  )}
                </div>
              ),
          )}
        </>
      )}
      {page === 'person' &&
        owner &&
        s.people[id] &&
        !members.some((m) => m.personId === id) &&
        canEditProfile(base, id) && (
          <>
            <div className="line accountCardRow">
              <Avatar id={id} name={s.people[id].name} />
              <span className="grow">
                <b>{s.people[id].name}</b>
                <small>
                  {s.people[id].type === 'archived'
                    ? 'Arkiveret'
                    : s.people[id].type === 'home'
                      ? 'Hjemmeboende'
                      : 'Fast gæst'}
                </small>
              </span>
            </div>
            {s.people[id].type !== 'archived' && (
              <button className="outline wide" onClick={() => go('edit', id)}>
                Redigér profil
              </button>
            )}
            {actions(id)}
          </>
        )}
      {page === 'edit' && owner && canEditProfile(base, id) && s.people[id]?.type !== 'archived' && (
        <>
          {id === 'home' && (
            <small>
              Den nye profil kommer med i nye madplaner. Planlagte middage forbliver uændrede.
            </small>
          )}
          <ProfileForm
            key={id + s.people[id]?.type}
            initial={s.people[id] || profile('', id === 'home' ? 'home' : 'guest')}
            submit={(person) => savePerson(s.people[id] ? id : uid(), person)}
          />
        </>
      )}
      {page === 'member' && member && (
        <>
          {memberRow(member)}
          {member.id === accountId && member.personId && (
            <button className="outline" onClick={() => go('profile')}>
              Redigér min profil
            </button>
          )}
          {!member.personId && assign(member)}
          {owner && (
            <>
              {member.personId && !confirm && actions(member.personId)}
              {member.owner && owners.length === 1 ? (
                <p>Husstanden skal have mindst én ejer. Vælg en anden ejer først.</p>
              ) : (
                <button className="row wide" onClick={() => ask('role')}>
                  {member.owner ? 'Gør til medlem' : 'Gør til ejer'}
                </button>
              )}
              {member.id !== accountId && !(member.owner && owners.length === 1) && (
                <button
                  className="row wide danger"
                  onClick={() => {
                    archive('')
                    ask('remove')
                  }}
                >
                  Fjern adgang
                </button>
              )}
              {confirm && (
                <div className="hint">
                  <p>
                    {confirm === 'remove'
                      ? 'Fjern adgangen for ' +
                        memberName(member) +
                        '? Alle sessioner og forbindelser lukkes. Enheder uden net opdager det, når de er online igen. Gemte middage og svar bevares.'
                      : member.owner
                        ? 'Personen mister retten til at administrere husstanden. Ubrugte invitationer annulleres.'
                        : 'Personen får samme adgang som dig og kan også fjerne andre ejere.'}
                  </p>
                  {confirm === 'remove' &&
                    member.personId &&
                    (s.people[member.personId]?.type === 'home' && residents(s).length === 1 ? (
                      <p>
                        Den sidste hjemmeboende kan ikke arkiveres. Profilen forbliver i nye madplaner.
                      </p>
                    ) : (
                      <label className="line archiveChoice">
                        <input
                          type="checkbox"
                          checked={archiveId === member.personId}
                          onChange={(e) => archive(e.target.checked ? member.personId! : '')}
                        />
                        Arkivér også profilen, så den ikke vises i nye planer
                      </label>
                    ))}
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() =>
                      command(
                        confirm === 'role'
                          ? { action: 'role', account: id, owner: !member.owner }
                          : { action: 'remove', account: id, archiveId: archiveId || undefined },
                        confirm === 'role' ? 'Rollen er ændret' : 'Adgangen er fjernet',
                      )
                    }
                  >
                    {confirm === 'role' ? 'Bekræft rolle' : 'Bekræft fjernelse'}
                  </button>
                  <button className="planLink" onClick={() => ask('')}>
                    Annuller
                  </button>
                </div>
              )}
            </>
          )}
        </>
      )}
      {page === 'invite' &&
        owner &&
        (code && !invitations.some((i) => i.personId === choice) ? (
          <p>Invitationen er ikke længere aktiv.</p>
        ) : code ? (
          <>
            <p>
              Del koden privat med {s.people[choice]?.name}. Vælg Opret login → Brug en invitation inden
              for 48 timer. Koden virker én gang.
            </p>
            <input
              aria-label="Invitationskode"
              readOnly
              value={code}
              onFocus={(e) => e.target.select()}
            />
            <button
              className="outline"
              onClick={() =>
                perform(async () => {
                  await navigator.clipboard.writeText(code)
                  tell('Koden er kopieret')
                  report('Koden er kopieret')
                })
              }
            >
              <Copy />
              Kopiér kode
            </button>
          </>
        ) : (
          <>
            <label>
              Hvem får adgang?
              <select value={choice} onChange={(e) => choose(e.target.value)}>
                <option value="">Vælg en profil</option>
                {free.map(([k, p]) => (
                  <option key={k} value={k}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <p>
              Personen bliver medlem og kan redigere madplan, indkøb, opskrifter og kalender. Du kan
              gøre personen til ejer efter tilmelding.
            </p>
            <button
              className="primary"
              disabled={busy || !choice || !base.data.people[choice]}
              onClick={() =>
                perform(async () =>
                  setCode((await family.manage({ action: 'invite', personId: choice })) || ''),
                )
              }
            >
              Opret invitationskode
            </button>
          </>
        ))}
    </div>
  )
}
