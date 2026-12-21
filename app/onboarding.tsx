import { useState } from 'react'
import {
  ArrowRight,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  House,
  KeyRound,
  Plus,
  Ticket,
  UserRound,
  Users,
  X,
} from 'lucide-react'
import { diets } from '../lib/model'
import type { HouseholdSetup } from '../lib/onboarding'
import type { SettingsStart } from './settings'
import type { useFamily } from './session'

export type AccessStep = 'login' | 'choose' | 'setup' | 'new' | 'join' | 'sample'
type Go = (step: AccessStep) => void

const paths = [
  ['setup', House, 'Opret en husstand', 'Start med jeres egne navne og en tom madplan.'],
  ['join', Ticket, 'Brug en invitation', 'Bliv medlem af en husstand med din kode.'],
  [
    'sample',
    BookOpen,
    'Prøv en eksempeluge',
    'Opret en separat husstand med seks eksempelprofiler og syv middage.',
  ],
] as const

export function SignupChoices({ go }: { go: Go }) {
  return (
    <>
      <h1>Opret login</h1>
      <p>
        {process.env.NEXT_PUBLIC_INVITE_ONLY === '1'
          ? 'Du skal bruge en invitation for at oprette login.'
          : 'Hvordan vil du starte?'}
      </p>
      <div className="signupChoices">
        {paths
          .filter(([step]) => step === 'join' || process.env.NEXT_PUBLIC_INVITE_ONLY !== '1')
          .map(([step, Icon, title, detail]) => (
            <button key={step} className="line wide" aria-label={title} onClick={() => go(step)}>
              <span className="signupIcon">
                <Icon />
              </span>
              <span className="grow">
                {title}
                <small>{detail}</small>
              </span>
              <ChevronRight />
            </button>
          ))}
      </div>
      <div className="accountSwitch">
        Har du allerede et login? <button onClick={() => go('login')}>Log ind</button>
      </div>
    </>
  )
}

export function SetupHousehold({
  initial,
  back,
  next,
}: {
  initial?: HouseholdSetup
  back: () => void
  next: (setup: HouseholdSetup) => void
}) {
  const [owner, change] = useState<HouseholdSetup['owner']>(
    initial?.owner ?? { name: '', diet: 'Uafklaret', allergy: '' },
  )
  const [name, rename] = useState(initial?.name ?? '')
  const [people, set] = useState<HouseholdSetup['people']>(initial?.people ?? [])
  function update(i: number, patch: Partial<HouseholdSetup['people'][number]>) {
    set(people.map((p, index) => (index === i ? { ...p, ...patch } : p)))
  }
  return (
    <>
      <button className="line planLink" onClick={back}>
        <ChevronLeft /> Tilbage
      </button>
      <h1>Din husstand</h1>
      <p>Du bliver den første ejer. Du kan invitere andre, når du har oprettet dit login.</p>
      <form
        className="setupHousehold"
        method="post"
        onSubmit={(e) => {
          e.preventDefault()
          next({ name: name.trim(), owner: { ...owner, name: owner.name.trim() }, people })
        }}
      >
        <label>
          Dit navn
          <input
            required
            autoComplete="given-name"
            maxLength={52}
            value={owner.name}
            onChange={(e) => change({ ...owner, name: e.target.value })}
          />
        </label>
        <label>
          Husstandens navn (valgfrit)
          <input
            placeholder="Min husstand"
            maxLength={52}
            value={name}
            onChange={(e) => rename(e.target.value)}
          />
        </label>
        <details open={!!initial && (initial.owner.diet !== 'Uafklaret' || !!initial.owner.allergy)}>
          <summary>Min kost og mine allergier</summary>
          <small>Familien kan se oplysningerne. Du kan også udfylde dem senere i Min profil.</small>
          <label>
            Kost
            <select
              value={owner.diet}
              onChange={(e) => change({ ...owner, diet: e.target.value as typeof owner.diet })}
            >
              {diets.map((diet) => (
                <option key={diet}>{diet}</option>
              ))}
            </select>
          </label>
          <label>
            Allergier og udelukkelser
            <input
              maxLength={200}
              value={owner.allergy}
              placeholder="Fx mælk, soja"
              onChange={(e) => change({ ...owner, allergy: e.target.value })}
            />
          </label>
          <small>Skriv “ingen”, hvis du ikke har allergier. Et tomt felt betyder uafklaret.</small>
        </details>
        <h3>Hvem spiser med?</h3>
        <small>
          Du er allerede med. Andre hjemmeboende kommer med på nye madplaner. Faste gæster vælger du fra
          gang til gang.
        </small>
        {people.map((p, i) => (
          <fieldset key={i}>
            <legend>Person {i + 2}</legend>
            <button
              type="button"
              className="icon"
              aria-label={'Fjern person ' + (i + 2)}
              onClick={() => set(people.filter((_, n) => n !== i))}
            >
              <X />
            </button>
            <label>
              Navn
              <input
                required
                maxLength={52}
                value={p.name}
                onChange={(e) => update(i, { name: e.target.value })}
              />
            </label>
            <label>
              Deltagelse
              <select
                value={p.type}
                onChange={(e) => update(i, { type: e.target.value as typeof p.type })}
              >
                <option value="home">Hjemmeboende</option>
                <option value="guest">Fast gæst</option>
              </select>
            </label>
          </fieldset>
        ))}
        {people.length < 59 && (
          <button
            className="line planLink"
            type="button"
            onClick={() => set([...people, { name: '', type: 'home' }])}
          >
            <Plus /> Tilføj person
          </button>
        )}
        <button
          className="primary wide"
          disabled={!owner.name.trim() || people.some((p) => !p.name.trim())}
        >
          Fortsæt til login <ArrowRight />
        </button>
      </form>
    </>
  )
}

export function HouseholdWelcome({
  family,
  settings,
  today,
}: {
  family: ReturnType<typeof useFamily>
  settings: (page: SettingsStart) => void
  today: boolean
}) {
  const { base, s } = family.local!
  const [busy, wait] = useState(false)
  const [error, say] = useState('')
  const { members, owner, personId } = base
  const unlinked = members.filter((m) => !m.personId).length
  const pending = !members.some((m) => m.owner)
  if (pending || (owner && unlinked) || !personId) {
    const title = pending
      ? base.ownerVote
        ? 'Se familiens valg af ejer'
        : 'Vælg husstandens første ejer'
      : owner
        ? 'Tilknyt profiler'
        : 'Dit login mangler en profil'
    return (
      <button
        className="line wide householdPrompt"
        aria-label={title}
        onClick={() => settings(pending || owner ? 'members' : 'profile')}
      >
        <Users />
        <span className="grow">
          {title}
          <small>
            {pending
              ? members.reduce((n, m) => n + m.votes, 0) +
                ' af ' +
                members.length +
                ' har valgt. Alle skal vælge samme person.'
              : owner
                ? unlinked + ' login uden profil. Tilknyt en profil til hver person.'
                : 'Bed en ejer om at tilknytte dig, så du kan svare og vurdere retter.'}
          </small>
        </span>
        <ChevronRight />
      </button>
    )
  }
  if (!today || !base.preferences.welcome) return null
  async function dismiss() {
    wait(true)
    try {
      await family.manage({ action: 'preference', patch: { welcome: false } })
    } catch {
      say('Kunne ikke skjule velkomsten. Tjek forbindelsen.')
    } finally {
      wait(false)
    }
  }
  return (
    <section className="householdWelcome" aria-label="Kom godt i gang">
      <div className="spread">
        <h2>Velkommen, {s.people[personId]?.name}</h2>
        <button className="icon" aria-label="Skjul velkomst" disabled={busy} onClick={dismiss}>
          <X />
        </button>
      </div>
      <small>
        Du er {owner ? 'ejer' : 'medlem'} i {s.settings.name || 'din husstand'}. I deler madplan,
        kalender og indkøb.
      </small>
      <div className="welcomeLinks">
        <button className="line" onClick={() => settings('profile')}>
          <UserRound />
          Tjek min profil
        </button>
        {owner && (
          <button className="line" onClick={() => settings('members')}>
            <Users />
            Tilføj eller invitér
          </button>
        )}
        {owner && (
          <button className="line" onClick={() => settings('house')}>
            <House />
            Vælg spisetid og butik
          </button>
        )}
        {!base.recoveryEnabled && (
          <button className="line" onClick={() => settings('password')}>
            <KeyRound />
            Gem en gendannelseskode
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
