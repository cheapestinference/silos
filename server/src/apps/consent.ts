// apps/consent.ts — what an app is given, can reach, runs and downloads, as
// ONE list read from its declared steps: the consent rule. The sheet that
// adds an app says the words of that list; an update is the difference between
// the installed manifest's list and the pending one's, each entry widening,
// narrowing or only changing. Pure: reads two manifests, no I/O.
//
// It FAILS CLOSED: a step, a key of a step or a key of an app this module has
// no rule for counts as widening when it differs — added, changed or removed
// (what goes away may have been a restriction). A new step kind gets its rule
// in STEP_RULES (the test walks the catalog of steps against it).
import { findHarness } from '../harnesses/registry.js'
import { doorOf, type DoorSpec } from './door.js'
import {
  secretsOf,
  stepLines,
  targetEntry,
  upstreamName,
  ENGINES_WORDS,
  HOME_WORDS,
  MACHINES_WORDS,
  PROJECTS_WORDS,
  PROVIDERS_WORDS,
  TARGETS,
  type AppDialog,
  type Upstream,
} from './steps.js'

type Json = Record<string, unknown>
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
const isStr = (v: unknown): v is string => typeof v === 'string'

export type Effect = 'widens' | 'narrows' | 'changes'
export interface Difference {
  effect: Effect
  says: string
}
export interface SummaryLine {
  effect: Effect | 'stays'
  says: string
}
// `widens`: the ONE answer to «may it now do more?»
export interface UpdateSummary {
  widens: boolean
  lines: SummaryLine[]
}

// `minor`: the line hands the app nothing of the owner's and does not reach
// outside — the add sheet folds it. A line is said open unless marked so.
export interface Word {
  says: string
  short: string
  minor?: true
}
export type EngineName = (id: string) => string
const labelled: EngineName = (id) => findHarness(id)?.label ?? id

// who a sentence is about
interface Who {
  name: string // the app
  who: string // the app, with its target when it has more than one
  where: string
  isNew: boolean // a new app or target: nothing was there before
}

// one thing an app is given or runs. The same `key` on both sides is the same
// thing; a different `value` under it is that thing changed.
interface Item {
  key: string
  value: string
  // the order it is said in
  rank: number
  // what it runs and downloads: a new app's «download and run» says it
  code?: true
  // what it keeps, for «still …»
  kept?: { group: string; says: string }
  // what the owner reads before the first add
  words?: Word[]
  added: (w: Who) => Difference | null
  removed: (w: Who) => Difference | null
  changed?: (w: Who, before: string) => Difference | null
}

const stable = (v: unknown): string => {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`
  if (isObj(v))
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable(v[k])}`)
      .join(',')}}`
  return JSON.stringify(v) ?? 'null'
}
const pick = (o: Json, keys: readonly string[]): Json => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]))
const widens = (says: string): Difference => ({ effect: 'widens', says })
const narrows = (says: string): Difference => ({ effect: 'narrows', says })
const changes = (says: string): Difference => ({ effect: 'changes', says })
const andList = (xs: readonly string[]): string => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]!}`)

// the parts of the steps that give and run nothing: said once, as a change
const quiet = (key: string, value: unknown): Item => ({
  key: `quiet:${key}`,
  value: stable(value),
  rank: 90,
  added: () => null,
  removed: () => null,
  changed: (w) => changes(`Silos starts and checks ${w.who} a little differently.`),
})

// what this module cannot read: every difference of it widens
function unweighed(key: string, value: unknown): Item {
  const say = (w: Who): Difference => widens(`${w.who} changes in a way this Silos cannot weigh (${key}).`)
  return {
    key: `unweighed:${key}`,
    value: stable(value),
    rank: 80,
    added: say,
    removed: say,
    changed: say,
    words: [{ says: `it declares something this Silos cannot describe (${key})`, short: `it declares something this Silos cannot describe (${key})` }],
  }
}

interface StepContext {
  steps: Json
  engineName: EngineName
}

// one rule per step kind: does the value have the shape the rule reads, which
// keys of it does the rule know, and what does it give
interface StepRule {
  shape: (v: unknown) => boolean
  keys?: readonly string[]
  items: (v: unknown, c: StepContext) => Item[]
}

const object = (v: unknown): boolean => isObj(v)
const word = (says: string, short = says): Word[] => [{ says, short }]
const minor = (says: string, short = says): Word[] => [{ says, short, minor: true }]

// is every address of `next` one `prev` already answered at?
const within = (next: DoorSpec, prev: string[]): boolean =>
  [...next.prefixes, ...next.paths].every((a) => prev.some((p) => a === p || (p.endsWith('/') && a.startsWith(p))))

const DOOR_WORDS: Word[] = [
  {
    says: "it answers at Silos' own address, at the addresses above, and opens inside Silos",
    short: "it answers at Silos' own address and opens inside Silos",
    minor: true,
  },
  {
    says: 'from outside this machine those addresses open only in a browser where you signed in to Silos — unless you open it to anyone on its page; then its own sign-in is all that stands in front of it',
    short: 'from outside this machine it opens only in a browser where you signed in to Silos',
    minor: true,
  },
  {
    says: "it is trusted as much as Silos itself — the same address in your browser, the same machine, the same user: its pages can do there whatever Silos' own can. To keep an app apart, run it on a target of its own",
    short: 'it is trusted as much as Silos itself',
  },
]

export const STEP_RULES: Readonly<Record<string, StepRule>> = {
  engines: {
    shape: (v) => Array.isArray(v) && v.every(isStr),
    items: (v, c) => {
      const ids = v as string[]
      const all = andList(ids.map(c.engineName))
      return ids.map((id, i): Item => ({
        key: `engine:${id}`,
        value: id,
        rank: 1,
        kept: { group: 'runs', says: c.engineName(id) },
        ...(i === 0 ? { words: word(`it starts ${all} ${ENGINES_WORDS}`, `it runs ${all} on the account or model provider you pick for it`) } : {}),
        added: (w) => widens(`${w.who} can now ${w.isNew ? '' : 'also '}run ${c.engineName(id)}, on the account or model provider you pick on its page.`),
        removed: (w) => narrows(`${w.who} can no longer run ${c.engineName(id)}.`),
      }))
    },
  },
  projects: {
    shape: object,
    keys: ['into'],
    items: (v) => [
      {
        key: 'projects',
        value: 'projects',
        rank: 2,
        kept: { group: 'sees', says: 'your project folders' },
        words: word(PROJECTS_WORDS),
        added: (w) =>
          widens(`${w.who} will see your project folders: what it does in them is its own doing, and Silos' limits on agents do not reach it there.`),
        removed: (w) => narrows(`${w.who} will no longer see your project folders.`),
      },
      quiet('projects', v),
    ],
  },
  home: {
    shape: (v) => v === 'apart',
    items: () => [
      {
        key: 'home',
        value: 'apart',
        rank: 3,
        words: minor(HOME_WORDS),
        added: (w) =>
          widens(`${w.who} gets a home folder of its own, inside its data${w.isNew ? '' : ' — what it keeps in its home today is not moved there'}.`),
        removed: (w) => changes(`${w.who}'s home is its data folder again.`),
      },
    ],
  },
  providers: {
    shape: object,
    keys: ['format', 'into'],
    items: (v) => [
      {
        key: 'providers',
        value: 'providers',
        rank: 4,
        kept: { group: 'is given', says: 'your model providers' },
        words: word(PROVIDERS_WORDS, 'it is given the providers you hold in Silos, keys included'),
        added: (w) => widens(`${w.who} will be given the model providers you hold in Silos: their addresses, models and keys.`),
        removed: (w) => narrows(`${w.who} will no longer be given your model providers.`),
      },
      quiet('providers', v),
    ],
  },
  machines: {
    shape: object,
    keys: ['command', 'args', 'list', 'name', 'kind', 'state', 'here'],
    items: (v) => {
      const m = v as Json
      return [
        {
          key: 'machines',
          value: stable(pick(m, ['command', 'args'])),
          rank: 6,
          words: minor(MACHINES_WORDS, 'Silos asks it which machines it works on and shows you the names it answers'),
          added: (w) => widens(`Silos will run a command of ${w.who}'s beside it to ask which machines it works on, and show you their names.`),
          removed: (w) => narrows(`Silos will no longer ask ${w.who} which machines it works on.`),
          changed: (w) => widens(`Silos will ask ${w.who} for its machines with a different command.`),
        },
        quiet('machines', pick(m, ['list', 'name', 'kind', 'state', 'here'])),
      ]
    },
  },
  door: {
    shape: object,
    keys: ['prefixes', 'paths', 'mount', 'page'],
    items: (v) => {
      const door = doorOf({ door: v })!
      const addresses = [...door.prefixes, ...door.paths]
      const at = andList(addresses)
      const out: Item[] = [
        {
          key: 'door',
          value: JSON.stringify([...addresses].sort()),
          rank: 7,
          kept: { group: 'opens', says: 'inside Silos' },
          words: DOOR_WORDS,
          added: (w) => widens(`${w.who} will open inside Silos, at Silos' own address (${at}): it is as trusted there as Silos itself.`),
          removed: (w) => narrows(`${w.who} will no longer open inside Silos.`),
          changed: (w, before) =>
            within(door, JSON.parse(before) as string[])
              ? narrows(`${w.who} will answer at fewer of Silos' own addresses: only ${at}.`)
              : widens(`${w.who} will answer at Silos' own address under ${at}, which it did not before.`),
        },
        quiet('door', door.page),
      ]
      if (door.page === '/')
        out.push({
          key: 'door:root',
          value: '/',
          rank: 7,
          added: (w) => widens(`${w.who}'s page takes the root of Silos' frame.`),
          removed: (w) => narrows(`${w.who}'s page leaves the root of Silos' frame.`),
        })
      return out
    },
  },
  add: {
    shape: (v) =>
      Array.isArray(v) && v.every((a) => isObj(a) && (isStr(a.npm) || isStr(a.bundled)) && Object.keys(a).every((k) => ['npm', 'bundled', 'into'].includes(k))),
    items: (v) =>
      (v as Json[]).map((a): Item => {
        const npm = isStr(a.npm) ? a.npm : null
        const at = npm === null ? -1 : npm.lastIndexOf('@')
        const pkg = npm === null ? String(a.bundled) : npm.slice(0, at)
        const version = npm === null ? '' : npm.slice(at + 1)
        const from = npm === null ? 'a package Silos ships' : 'a package its publisher wrote, which Silos has not read'
        return {
          key: `add:${npm === null ? 'bundled' : 'npm'}:${pkg}`,
          value: stable([version, a.into]),
          rank: 8,
          code: true,
          words:
            npm === null
              ? minor('it loads a package Silos ships with itself, named above', 'it loads a package Silos ships with itself')
              : word(
                  'it loads a package its publisher wrote, named above: Silos lays it and has not read it',
                  'it loads a package its publisher wrote: Silos lays it and has not read it',
                ),
          added: (w) => widens(`${w.who} will load another package, ${pkg}${version ? ` ${version}` : ''} — ${from}.`),
          removed: (w) => narrows(`${w.who} will no longer load ${pkg}.`),
          changed: (w, before) => {
            const was = String((JSON.parse(before) as unknown[])[0])
            return was === version
              ? changes(`${w.who} keeps ${pkg} in another place of its data.`)
              : widens(`${w.who} will load a different version of ${pkg}: ${was} → ${version}.`)
          },
        }
      }),
  },
  install: {
    shape: object,
    keys: ['npm', 'node', 'release', 'bins'],
    items: (v) => {
      const i = v as Json
      const say = (w: Who): Difference => widens(`${w.who} will download, or be allowed to run, different files.`)
      return [
        { key: 'install', value: stable(pick(i, ['npm', 'release', 'bins'])), rank: 10, code: true, added: say, removed: say, changed: say },
        quiet('install', i.node),
      ]
    },
  },
  run: {
    shape: object,
    keys: ['command', 'args', 'env'],
    items: (v) => {
      // any argument or variable can open or close something: none is weighed
      const say = (w: Who): Difference => widens(`${w.who} will be started with a different command or different settings.`)
      return [{ key: 'run', value: stable(v), rank: 11, code: true, added: say, removed: say, changed: say }]
    },
  },
  image: {
    shape: isStr,
    items: (v) => {
      const image = v as string
      const tag = image.lastIndexOf(':') > image.lastIndexOf('/') ? image.lastIndexOf(':') : image.length
      const say = (w: Who): Difference => widens(`${w.who} will run an image from somewhere else: ${image}.`)
      const next = (w: Who): Difference => changes(`${w.who} will run another release of its image (${image.slice(tag + 1) || 'no tag'}).`)
      return [
        { key: 'image', value: image.slice(0, tag), rank: 12, code: true, added: say, removed: say, changed: say },
        { key: 'image:tag', value: image.slice(tag + 1), rank: 12, code: true, added: () => null, removed: () => null, changed: next },
      ]
    },
  },
  env: {
    shape: object,
    items: (v) => {
      const say = (w: Who): Difference => widens(`${w.who} will get different settings in its container.`)
      return [{ key: 'env', value: stable(v), rank: 13, code: true, added: say, removed: say, changed: say }]
    },
  },
  signin: {
    shape: object,
    keys: ['from', 'match', 'mint'],
    items: (v) => {
      const s = v as Json
      const out: Item[] = [quiet('signin', pick(s, ['from', 'match']))]
      if (s.mint !== undefined)
        out.push({
          key: 'mint',
          value: stable(s.mint),
          rank: 14,
          code: true,
          added: (w) => widens(`When you sign in, Silos will run a command of ${w.who}'s that it did not run before.`),
          removed: (w) => narrows(`Silos will no longer run a command of ${w.who}'s to make a sign-in link.`),
          changed: (w) => widens(`When you sign in, Silos will run a different command of ${w.who}'s.`),
        })
      return out
    },
  },
  port: { shape: () => true, items: (v) => [quiet('port', v)] },
  health: { shape: object, keys: ['http', 'within'], items: (v) => [quiet('health', v)] },
  data: { shape: (v) => v === 'keep' || isObj(v), keys: ['mount'], items: (v) => [quiet('data', v)] },
}

// the secrets this target receives (its own credential is Silos' to use; the
// credential of another target never goes near it)
function secretItems(target: string, app: Json): Item[] {
  const credentials = new Set(
    Object.values(TARGETS)
      .map((t) => t.credential)
      .filter((c): c is string => c !== null),
  )
  const own = targetEntry(target)?.credential ?? null
  const held = secretsOf(app).filter((s) => !credentials.has(s.name) || s.name === own)
  const handed = held.filter((s) => s.name !== own)
  const list = andList(handed.map((s) => `${s.name}${s.optional ? ' (if you hold it)' : ''}`))
  const items = held.map((s): Item =>
    s.name === own
      ? {
          key: `secret:${s.name}`,
          value: 'credential',
          rank: 5,
          added: (w) => widens(`Silos will use your Vault secret ${s.name} to run ${w.name} on ${w.where}.`),
          removed: (w) => narrows(`Silos will no longer use your Vault secret ${s.name} on ${w.where}.`),
        }
      : {
          key: `secret:${s.name}`,
          value: 'handed',
          rank: 5,
          kept: { group: 'is handed', says: s.name },
          ...(s.name === handed[0]?.name ? { words: word(`it is handed these secrets of your Vault: ${list}`, `it is handed ${list} from your Vault`) } : {}),
          added: (w) => widens(`${w.who} will be handed your Vault secret ${s.name}${s.optional ? ', if you hold it' : ''}.`),
          removed: (w) => narrows(`${w.who} will no longer be handed the secret ${s.name}.`),
        },
  )
  // an entry written in a form this module does not read
  const odd = (Array.isArray(app.secrets) ? app.secrets : app.secrets === undefined ? [] : [app.secrets]).filter(
    (s) => !(isStr(s) || (isObj(s) && isStr(s.name) && Object.keys(s).every((k) => k === 'name' || k === 'optional'))),
  )
  if (odd.length > 0) items.push(unweighed('secrets', odd))
  return items
}

// everything one app is given and runs on one target, in the order it is said
function itemsOf(app: Json, target: string, engineName: EngineName): Item[] {
  const steps = isObj(app.targets) && isObj((app.targets as Json)[target]) ? ((app.targets as Json)[target] as Json) : null
  if (!steps) return []
  const out = secretItems(target, app)
  for (const [k, v] of Object.entries(steps)) {
    if (v === undefined) continue
    const rule = Object.prototype.hasOwnProperty.call(STEP_RULES, k) ? STEP_RULES[k]! : null
    if (!rule || !rule.shape(v)) {
      out.push(unweighed(k, v))
      continue
    }
    out.push(...rule.items(v, { steps, engineName }))
    if (rule.keys && isObj(v)) for (const [sub, x] of Object.entries(v)) if (!rule.keys.includes(sub)) out.push(unweighed(`${k}.${sub}`, x))
  }
  return out.sort((a, b) => a.rank - b.rank)
}

// what the owner reads before the first add (the target's own words come first)
export function targetWords(target: string, steps: Json, app: Json = {}, engineName: EngineName = labelled): Word[] {
  const entry = targetEntry(target)
  const out = (entry?.says ?? []).map((w) => ({ says: w, short: w }))
  const items = itemsOf({ ...app, targets: { [target]: steps } }, target, engineName)
  for (const w of items.flatMap((i) => i.words ?? [])) if (!out.some((o) => o.says === w.says)) out.push(w)
  if (entry?.form === 'package' && doorOf(steps) === null) out.push({ says: 'it opens from that machine only', short: 'it opens from that machine only' })
  return out
}

// what the install/update dialog shows of each app (silo-standard-v0 «Apps»)
export function appsDialog(spec: Json, engineName: EngineName = labelled): AppDialog[] {
  // (an app that is part of Silos runs no step: nothing to show)
  const apps = Array.isArray(spec.apps) ? spec.apps.filter(isObj).filter((a) => a.part === undefined) : []
  const credentials = new Set(
    Object.values(TARGETS)
      .map((e) => e.credential)
      .filter((c): c is string => c !== null),
  )
  return apps.map((app) => {
    const up = isObj(app.upstream) ? app.upstream : {}
    const targets = isObj(app.targets) ? app.targets : {}
    return {
      id: String(app.id),
      name: isStr(app.name) ? app.name : String(app.id),
      upstream: { ...(isStr(up.github) ? { github: up.github } : { npm: String(up.npm) }), ...(isStr(up.line) ? { line: up.line } : {}) },
      targets: Object.entries(targets)
        .filter(([, t]) => isObj(t))
        .map(([name, t]) => {
          const entry = targetEntry(name)
          const words = targetWords(name, t as Json, app, engineName)
          return {
            target: name,
            where: entry?.where ?? name,
            says: words.map((w) => w.says),
            short: words.map((w) => w.short),
            minor: words.filter((w) => w.minor).map((w) => w.short),
            ...(entry?.keepsBilling ? { keepsBilling: entry.keepsBilling } : {}),
            steps: stepLines(t as Json),
            // where each goes: this target's credential to the target alone,
            // another target's nowhere here, the rest into the app's environment
            secrets: secretsOf(app)
              .filter((x) => !credentials.has(x.name) || x.name === entry?.credential)
              .map((x) => ({
                ...x,
                goes:
                  x.name === entry?.credential
                    ? `used by Silos against ${entry.where} — never handed to the app`
                    : 'handed to the app as an environment variable',
              })),
          }
        }),
    }
  })
}

// ── the difference ───────────────────────────────────────────────────────────

const appsOf = (m: Json): Map<string, Json> =>
  new Map((isObj(m.spec) && Array.isArray((m.spec as Json).apps) ? ((m.spec as Json).apps as unknown[]).filter(isObj) : []).map((a) => [String(a.id), a]))
const targetsOf = (a: Json | undefined): string[] => Object.keys(a && isObj(a.targets) ? a.targets : {})
const upstreamOf = (a: Json): Upstream => (isObj(a.upstream) ? (a.upstream as Upstream) : {})
const place = (u: Upstream): string =>
  u.npm !== undefined ? `the npm package ${u.npm}` : u.github !== undefined ? `github.com/${u.github}` : 'nowhere it names'
const lineWords = (l: unknown): string => (l === undefined ? 'any release' : `the ${String(l)}.x releases`)
const nameOf = (a: Json): string => (isStr(a.name) ? a.name : String(a.id))

function compareItems(before: Item[], after: Item[], w: Who): Difference[] {
  const was = new Map(before.map((i) => [i.key, i]))
  const is = new Map(after.map((i) => [i.key, i]))
  const out: Array<{ rank: number; d: Difference | null }> = []
  for (const i of after) {
    const p = was.get(i.key)
    if (!p) out.push({ rank: i.rank, d: i.added(w) })
    else if (p.value !== i.value) out.push({ rank: i.rank, d: (i.changed ?? i.added)(w, p.value) })
  }
  for (const p of before) if (!is.has(p.key)) out.push({ rank: p.rank, d: p.removed(w) })
  return out.sort((a, b) => a.rank - b.rank).flatMap((x) => (x.d ? [x.d] : []))
}

// «Orca still runs Claude Code and Codex, and opens inside Silos.»
function stillSays(before: Item[], after: Item[], who: string): string | null {
  const was = new Set(before.map((i) => i.key))
  const groups = new Map<string, string[]>()
  for (const i of after) if (i.kept && was.has(i.key)) groups.set(i.kept.group, [...(groups.get(i.kept.group) ?? []), i.kept.says])
  const parts = [...groups].map(([g, says]) => `${g} ${andList(says)}`)
  return parts.length > 0 ? `${who} still ${parts.length < 2 ? parts[0]! : `${parts.slice(0, -1).join(', ')}, and ${parts[parts.length - 1]!}`}.` : null
}

// Every difference between the installed manifest's apps and the pending
// one's, classified, and what stays.
export function appsConsent(prev: Json, next: Json, engineName: EngineName = labelled): { differences: Difference[]; stays: string[] } {
  const a = appsOf(prev)
  const b = appsOf(next)
  const out: Difference[] = []
  const stays: string[] = []
  let kept = false
  const whereOf = (t: string): string => targetEntry(t)?.where ?? t
  for (const [id, pa] of a) if (!b.has(id)) out.push(narrows(`Silos will stop running ${nameOf(pa)}. Its data stays.`))
  for (const [id, na] of b) {
    const pa = a.get(id)
    const name = nameOf(na)
    // an app that is part of Silos runs nothing and is given nothing
    const part = na.part !== undefined && targetsOf(na).length === 0
    if (!pa)
      out.push(part ? changes(`${name}, a page of Silos' own, is added.`) : widens(`Silos will also download and run ${name}, from ${place(upstreamOf(na))}.`))
    const many = new Set([...targetsOf(pa), ...targetsOf(na)]).size > 1
    if (pa) {
      const pu = upstreamOf(pa)
      const nu = upstreamOf(na)
      if (upstreamName(pu) !== upstreamName(nu)) out.push(widens(`${name} will be downloaded from somewhere else: ${place(nu)} instead of ${place(pu)}.`))
      if (pu.line !== nu.line) {
        const inside = nu.line !== undefined && (pu.line === undefined || nu.line.startsWith(`${pu.line}.`))
        out.push(
          inside
            ? narrows(`Silos will follow only ${lineWords(nu.line)} of ${name}.`)
            : widens(`Silos will follow ${lineWords(nu.line)} of ${name}, not ${lineWords(pu.line)}.`),
        )
      }
      if (nameOf(pa) !== name) out.push(changes(`${nameOf(pa)} is now called ${name}.`))
      const rest = (x: Json): Json => Object.fromEntries(Object.entries(x).filter(([k]) => !['id', 'name', 'upstream', 'targets', 'secrets'].includes(k)))
      const odd = (x: Json): Json => Object.fromEntries(Object.entries(upstreamOf(x)).filter(([k]) => !['npm', 'github', 'line'].includes(k)))
      for (const [k, v] of Object.entries({ ...rest(pa), ...rest(na) })) {
        if (stable(rest(pa)[k]) === stable(rest(na)[k])) continue
        out.push(
          k === 'part' && v !== undefined && targetsOf(pa).length === 0 && targetsOf(na).length === 0
            ? changes(`${name}'s page of Silos' own moves.`)
            : widens(`${name} changes in a way this Silos cannot weigh (${k}).`),
        )
      }
      if (stable(odd(pa)) !== stable(odd(na))) out.push(widens(`${name} changes in a way this Silos cannot weigh (upstream).`))
    }
    for (const t of targetsOf(pa)) if (!targetsOf(na).includes(t)) out.push(narrows(`Silos will stop running ${name} on ${whereOf(t)}. Its data stays.`))
    for (const t of targetsOf(na)) {
      const isNew = !pa || !targetsOf(pa).includes(t)
      const w: Who = { name, who: many ? `${name} on ${whereOf(t)}` : name, where: whereOf(t), isNew }
      if (isNew && pa) {
        const bills = targetEntry(t)?.bills
        out.push(widens(`${name} can now also run on ${whereOf(t)}; nothing starts there until you press Start.${bills ? ` ${bills}.` : ''}`))
      }
      const before = isNew ? [] : itemsOf(pa!, t, engineName)
      const after = itemsOf(na, t, engineName)
      out.push(...compareItems(before, isNew ? after.filter((i) => !i.code) : after, w))
      if (isNew) continue
      kept = true
      const still = stillSays(before, after, w.who)
      if (still) stays.push(still)
    }
  }
  if (kept) stays.push('Its data and the accounts you chose stay.')
  return { differences: out.filter((d, i) => out.findIndex((x) => x.says === d.says) === i), stays }
}

// The summary of an update, from the owner's side. `also`: what the silo
// itself may now also do, outside its apps (the fence and authorization
// loosenings) — the same answer, in one list.
export function updateSummary(prev: Json, next: Json, also: readonly string[] = [], engineName: EngineName = labelled): UpdateSummary {
  const { differences, stays } = appsConsent(prev, next, engineName)
  const all = [...differences, ...also.map((l) => widens(`${l.charAt(0).toUpperCase()}${l.slice(1)}.`))]
  const lines: SummaryLine[] = (['widens', 'narrows', 'changes'] as const).flatMap((e) => all.filter((d) => d.effect === e))
  if (differences.length === 0 && appsOf(next).size > 0) lines.push({ effect: 'stays', says: 'Nothing it is given, runs or downloads changes.' })
  lines.push(...stays.map((says) => ({ effect: 'stays' as const, says })))
  return { widens: all.some((d) => d.effect === 'widens'), lines }
}
