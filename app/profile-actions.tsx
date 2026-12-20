import { useState } from 'react'
import { Archive, ArrowLeftRight, House, Users } from 'lucide-react'
import type { Data } from '../lib/model'
import { residents } from '../lib/model'
import type { Member, Membership, ProfileType } from '../lib/household'

type Props = {
  data: Data
  id: string
  base: Membership
  busy: boolean
  command: (cmd: Record<string, unknown>, message: string) => Promise<void>
}

const labels = {
  home: 'Gør til hjemmeboende',
  guest: 'Gør til fast gæst',
  archived: 'Arkivér profil',
}
const explanation = {
  home: 'Personen kommer automatisk med i nye madplaner.',
  guest: 'Vælg personen til de middage, hvor de spiser med.',
  archived: 'Profilen skjules i nye madplaner og aftaler. Du kan gendanne den senere.',
}

export function ProfileActions({ data, id, base, busy, command }: Props) {
  const [action, select] = useState<ProfileType | 'relink'>()
  const { type, name } = data.people[id]
  const linked = base.members.find((m) => m.personId === id)
  const last = type === 'home' && residents(data).length === 1
  if (!base.owner || type === 'once' || base.invitations.some((i) => i.personId === id)) return null
  const cancel = (
    <button className="planLink" disabled={busy} onClick={() => select(undefined)}>
      Annuller
    </button>
  )
  if (action === 'relink' && linked)
    return (
      <div className="hint profileDecision">
        <CorrectLink {...{ data, id, base, busy, command }} member={linked} />
        {cancel}
      </div>
    )
  if (action && action !== 'relink')
    return (
      <div className="hint profileDecision">
        <b>
          {name} · {labels[action]}
        </b>
        <p>
          {explanation[action]} Gemte middage, aftaler og svar bevares.
          {linked && ' Login og rolle ændres ikke.'}
        </p>
        <button
          className="primary wide"
          disabled={busy}
          onClick={() =>
            command(
              { action: 'profileType', personId: id, type: action, linkedAccount: linked?.id ?? null },
              action === 'archived'
                ? 'Profilen er arkiveret'
                : type === 'archived'
                  ? 'Profilen er gendannet'
                  : 'Profilen er opdateret',
            )
          }
        >
          {action === 'archived' ? 'Bekræft arkivering' : 'Bekræft ændring'}
        </button>
        {cancel}
      </div>
    )
  return (
    <>
      {last && <small>Der skal være mindst én hjemmeboende i husstanden.</small>}
      {type !== 'home' && (
        <button className="row wide" onClick={() => select('home')}>
          <House />
          {type === 'archived' ? 'Gendan som hjemmeboende' : labels.home}
        </button>
      )}
      {!last && type !== 'guest' && (
        <button className="row wide" onClick={() => select('guest')}>
          <Users />
          {type === 'archived' ? 'Gendan som fast gæst' : labels.guest}
        </button>
      )}
      {!last && !linked && type !== 'archived' && (
        <button className="row wide danger" onClick={() => select('archived')}>
          <Archive />
          {labels.archived}
        </button>
      )}
      {linked && (
        <button className="row wide" onClick={() => select('relink')}>
          <ArrowLeftRight />
          Ret profiltilknytning
        </button>
      )}
    </>
  )
}

function CorrectLink({ data, id, base, busy, command, member }: Props & { member: Member }) {
  const options = residents(data).flatMap((key) => {
    if (key === id || base.invitations.some((i) => i.personId === key)) return []
    const other = base.members.find((m) => m.personId === key)
    if (other && data.people[id].type !== 'home') return []
    return [{ key, name: data.people[key].name, other }]
  })
  // A refresh must never turn a move to a free profile into a swap with a new login.
  const [choice, choose] = useState<(typeof options)[number]>()
  const selected = options.find((o) => o.key === choice?.key && o.other?.id === choice.other?.id)
  if (!options.length)
    return <p>Tilføj en hjemmeboende, eller annullér en invitation for at frigøre en profil.</p>
  return (
    <>
      <label>
        Ny profil for {member.handle}
        <select
          value={selected?.key ?? ''}
          disabled={busy}
          onChange={(e) => choose(options.find((o) => o.key === e.target.value))}
        >
          <option value="">Vælg profil</option>
          {options.map(({ key, name, other }) => (
            <option key={key} value={key}>
              {name} · {other ? 'Byt med ' + other.handle : 'Ledig'}
            </option>
          ))}
        </select>
      </label>
      {selected && (
        <>
          <p>
            <b>{member.handle}</b> får profilen {selected.name}.{' '}
            {selected.other ? (
              <>
                <b>{selected.other.handle}</b> får profilen {data.people[id].name}.
              </>
            ) : (
              <>Profilen {data.people[id].name} bliver ledig.</>
            )}
          </p>
          <p>
            Svar og vurderinger følger profilen. Roller, favoritter og indstillinger følger login. Giv
            ChatGPT og Dot ny tilladelse til at svare efter skiftet.
          </p>
          <button
            className="primary wide"
            disabled={busy}
            onClick={() =>
              command(
                {
                  action: 'relink',
                  account: member.id,
                  from: id,
                  personId: selected.key,
                  swapWith: selected.other?.id ?? null,
                },
                selected.other ? 'Profilerne er byttet' : 'Tilknytningen er rettet',
              )
            }
          >
            {selected.other ? 'Byt profiler' : 'Bekræft profilskift'}
          </button>
        </>
      )}
    </>
  )
}
