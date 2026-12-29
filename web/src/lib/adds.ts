// adds.ts — what Silos puts around each app, read from GET /api/apps for Home's «What Silos adds» (docs/product/surfaces/
// home.md): one row per piece, one cell per app. A cell says what IS, never
// what could be: `yes` Silos does it for that app, `part` for a part of it,
// `no` the app does it itself or nobody does. Pure; labels only.
import type { AppGiven } from './api'
import type { Page } from '../store/types'

export type Mark = 'yes' | 'part' | 'no'
export interface AddsCell {
  mark: Mark
  fact: string
}
export interface AddsPiece {
  id: string
  name: string
  /** what it is, in one plain line */
  what: string
  /** one per app, in the order given */
  apps: AddsCell[]
  door: { label: string; page: Page }
}

export interface ReachFacts {
  /** remote sign-in is on: somebody can reach this Silos from outside */
  remoteSignIn: boolean
  /** people besides the owner who may open the apps */
  people: number
}

const yes = (fact: string): AddsCell => ({ mark: 'yes', fact })
const part = (fact: string): AddsCell => ({ mark: 'part', fact })
const no = (fact: string): AddsCell => ({ mark: 'no', fact })
const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`

export function whatSilosAdds(c: ReachFacts, apps: readonly AppGiven[]): AddsPiece[] {
  const who = c.people === 0 ? 'you' : `you and ${count(c.people, 'more person', 'more people')}`
  return [
    {
      id: 'sign-in',
      name: 'Your sign-in in front',
      what: 'Nobody opens it without signing in to Silos first.',
      apps: apps.map((a) =>
        a.reach === 'owner'
          ? c.remoteSignIn
            ? yes(who)
            : part('this machine only')
          : a.reach === 'app'
            ? no('open at its own address')
            : no(a.door ? 'no door' : 'its own address'),
      ),
      door: { label: 'People', page: { kind: 'settings', tab: 'people' } },
    },
    {
      id: 'accounts',
      name: 'Accounts and keys, entered once',
      what: 'Subscriptions and model providers you hold, handed to what you choose.',
      apps: apps.map((a) => {
        const given = new Set([...a.engines.flatMap((e) => e.runsOn.map((o) => o.label)), ...(a.providers ?? [])])
        const own = a.engines.some((e) => e.installed && e.runsOn.length === 0)
        if (given.size === 0) return no(a.engines.length > 0 || a.providers !== null ? 'logins of its own' : 'takes none')
        return own ? part(`${[...given].join(', ')}; one login of its own`) : yes([...given].join(', '))
      }),
      door: { label: 'Accounts', page: { kind: 'settings', tab: 'accounts' } },
    },
    {
      id: 'secrets',
      name: 'Secrets, by name',
      what: 'Kept in the Vault; an app gets only the ones it declares.',
      apps: apps.map((a) => {
        const held = a.secrets.filter((s) => s.held).length
        if (a.secrets.length === 0) return no('asks for none')
        return held === a.secrets.length ? yes(count(held, 'secret')) : part(`${held} of ${a.secrets.length} in the Vault`)
      }),
      door: { label: 'Vault', page: { kind: 'vault' } },
    },
    {
      id: 'updates',
      name: 'Kept running and up to date',
      what: 'Installed, started and updated by Silos; an app goes back when a release does not come up.',
      // whose switch is not on auto is updated only when the owner says
      apps: apps.map((a) => {
        if (a.state === 'absent') return no('not installed')
        const waits = a.upgrades === 'manual' ? 'updates when you say' : a.upgrades === 'pinned' ? 'pinned' : null
        const fact = [a.version, a.availableVersion ? `${a.availableVersion} is out` : null, waits].filter(Boolean).join(', ') || a.state
        return waits ? part(fact) : yes(fact)
      }),
      door: { label: 'About', page: { kind: 'settings', tab: 'about' } },
    },
  ]
}
