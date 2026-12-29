// apps/providers.ts — the step `providers` of an app on a machine
// (catalogs.md «Steps»): the KEYED providers the operator holds in Silos,
// written before every start in a file the app reads, in one of a closed set
// of formats. What is written: each provider's address, its models as its
// own listing gave them, and a reference to its key — never the key, which
// goes alone to a 0600 file the kernel keeps under the instance's data.
//
// Only a gateway the operator pasted a key for is given: an engine's login
// or subscription, and a key stored for one engine's own catalogue (no
// address of its own), are never handed to an app. One with no key (its
// address changed) or whose models are not known yet is left out until it has.
//
// The kernel writes over what IT wrote, as it wrote it, and nothing else: a
// note kept outside the data holds the file's hash. A file the app or the
// owner wrote or changed stays, keys untouched, and the record says so.
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'
import type { ResolvedProvider } from '../providers-store.js'

// the kernel's own corner of an instance's data
export const KERNEL_DATA_DIR = '.silos'
const KEYS = join(KERNEL_DATA_DIR, 'providers')

export type KeyedProvider = Extract<ResolvedProvider, { kind: 'anthropic-compatible' }>

export function keyedProviders(all: readonly ResolvedProvider[]): KeyedProvider[] {
  return all.filter((p): p is KeyedProvider => p.kind === 'anthropic-compatible' && p.apiKey !== '' && (p.models ?? []).length > 0)
}

// a provider's id as a file name (a hand-edited store may hold anything)
function slug(id: string): string {
  return /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id) ? id : createHash('sha256').update(id).digest('hex').slice(0, 32)
}

// The name a provider is ENTERED under in the app's file. An app may show it
// in place of the label, so it reads: the label's letters and digits, then a
// few of the id's hash. The hash tells apart two providers with one label and
// stands alone for a label with nothing to show. Apps keep an operator's
// choices by this name: a renamed provider is a new entry there, and another
// list of models or other neighbours never changes it.
function entryKey(id: string, label: string): string {
  const words = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 32)
    .replace(/^-+|-+$/g, '')
  const mark = createHash('sha256').update(id).digest('hex')
  return words ? `silos-${words}-${mark.slice(0, 6)}` : `silos-${mark.slice(0, 12)}`
}

const labelOf = (p: KeyedProvider): string =>
  p.label
    .replace(/[\x00-\x1f\x7f]+/g, ' ')
    .trim()
    .slice(0, 80)

export const shellWord = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`

// ── the formats (closed): the file's text for these providers, each key as the path that holds it ──

interface Given {
  p: KeyedProvider
  key: string
  keyFile: string
  models: string[]
}
interface Format {
  text: (list: readonly Given[]) => string
  // a second file, in the same folder, for what the first cannot say
  beside?: { file: string; text: (list: readonly Given[]) => string }
}

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`

const FORMATS: Readonly<Record<string, Format>> = {
  // the `models.json` of the Pi family: {providers: {<key>: {baseUrl, api,
  // apiKey, models}}} — an `apiKey` that begins with ! is a command whose
  // output is the key, run by the app for each request. A reader may show the
  // key and not `name`, so a model two providers give carries the label in
  // its own name.
  'pi-models': {
    text: (list) =>
      json({
        providers: Object.fromEntries(
          list.map(({ p, key, keyFile, models }) => [
            key,
            {
              name: labelOf(p) || key,
              baseUrl: p.baseUrl.replace(/\/+$/, '').replace(/\/v1$/i, ''),
              api: 'anthropic-messages',
              apiKey: `!cat ${shellWord(keyFile)}`,
              models: models.map((id) => {
                const limit = p.modelLimits?.[id]
                const shared = list.filter((x) => x.models.includes(id)).length > 1
                return {
                  id,
                  name: shared && labelOf(p) ? `${id} · ${labelOf(p)}` : id,
                  input: ['text', 'image'],
                  ...(limit?.context ? { contextWindow: limit.context } : {}),
                  ...(limit?.output ? { maxTokens: limit.output } : {}),
                }
              }),
            },
          ]),
        ),
      }),
    // With no default set, the app takes one by an order of its own (a hash
    // of the entry's key, then the models' names). Its settings file states
    // it instead: the first model of the operator's first provider. The app
    // takes the value up when it CHANGES; the operator's own choice in the
    // app stands until then.
    beside: {
      file: 'pi.json',
      text: ([first]) =>
        json({
          kinds: {
            'pi.sessions.defaults': {
              value: { model: { provider: { thing: `pi.providers.compatible:${first!.key}` }, model: first!.models[0], thinking: 'medium' } },
            },
          },
        }),
    },
  },
}

export const PROVIDER_FORMATS: readonly string[] = Object.keys(FORMATS)

// ── what the kernel lays and takes away ──

interface Laid {
  into: string
  hash: string
}
interface Note extends Laid {
  beside?: Laid
}
const hashOf = (text: string | Buffer): string => createHash('sha256').update(text).digest('hex')

function readNote(file: string): Note | null {
  try {
    const n = JSON.parse(readFileSync(file, 'utf8')) as Partial<Note> | null
    if (typeof n?.into !== 'string' || typeof n.hash !== 'string') return null
    const b = n.beside
    return { into: n.into, hash: n.hash, ...(typeof b?.into === 'string' && typeof b.hash === 'string' ? { beside: { into: b.into, hash: b.hash } } : {}) }
  } catch {
    return null
  }
}

// what stands at a path: nothing, the kernel's file as it wrote it, or something else
function standing(path: string, mine: string | null): 'none' | 'mine' | 'other' {
  let st
  try {
    st = lstatSync(path)
  } catch {
    return 'none'
  }
  return st.isFile() && mine !== null && hashOf(readFileSync(path)) === mine ? 'mine' : 'other'
}

// makes `rel` under `data`, a folder at a time: through a link out of it
// nothing is made, there or beyond
export function insideDir(data: string, rel: string): string {
  mkdirSync(data, { recursive: true, mode: 0o700 })
  const root = realpathSync(data)
  let dir = data
  for (const part of rel.split(sep).filter((p) => p !== '' && p !== '.')) {
    dir = join(dir, part)
    if (!existsSync(dir)) mkdirSync(dir, { mode: 0o700 })
    const real = realpathSync(dir)
    if (real !== root && !real.startsWith(root + sep)) throw new Error(`${rel} leads out of its data`)
  }
  return dir
}

export function writePrivate(path: string, text: string, mode = 0o600): void {
  const tmp = `${path}.silos-tmp`
  rmSync(tmp, { force: true })
  writeFileSync(tmp, text, { mode, flag: 'wx' })
  chmodSync(tmp, mode) // whatever the umask
  renameSync(tmp, path)
}

// The step carried out (`step` null: the approved steps have none — what an
// earlier version laid goes). Answers what the record says when a file that
// is not the kernel's was left in place; null: laid, or nothing to say.
export function layProviders(o: {
  data: string
  noteFile: string
  step: { format: string; into: string } | null
  providers: readonly ResolvedProvider[]
}): string | null {
  const note = readNote(o.noteFile)
  if (note !== null && note.into !== o.step?.into) takeProvidersAway(o)
  const mine = note !== null && note.into === o.step?.into ? note.hash : null
  if (o.step === null) return null
  const format = Object.prototype.hasOwnProperty.call(FORMATS, o.step.format) ? FORMATS[o.step.format]! : null
  if (format === null) throw new Error(`this Silos writes no ${o.step.format}`)
  const path = join(o.data, o.step.into)
  if (standing(path, mine) === 'other')
    return `${o.step.into} in its data is not as Silos wrote it: it was left as it is, and the providers you hold in Silos were not written there`
  const given = keyedProviders(o.providers)
  const list = given.map((p): Given => ({ p, key: entryKey(p.id, p.label), keyFile: join(o.data, KEYS, `${slug(p.id)}.key`), models: [...new Set(p.models)] }))
  if (list.length === 0) {
    takeProvidersAway(o)
    return null
  }
  // the keys first: the file never names one that is not there
  const keys = insideDir(o.data, KEYS)
  chmodSync(keys, 0o700)
  for (const { p, keyFile } of list) writePrivate(keyFile, p.apiKey)
  const text = format.text(list)
  const beside = format.beside ? { into: join(dirname(o.step.into), format.beside.file), text: format.beside.text(list) } : null
  insideDir(o.data, dirname(o.step.into))
  const besideLeft = beside !== null && standing(join(o.data, beside.into), note?.beside?.into === beside.into ? note.beside.hash : null) === 'other'
  const laid: Note = { into: o.step.into, hash: hashOf(text), ...(beside && !besideLeft ? { beside: { into: beside.into, hash: hashOf(beside.text) } } : {}) }
  writeFileSync(o.noteFile, JSON.stringify(laid), { mode: 0o600 })
  writePrivate(path, text)
  if (beside && !besideLeft) writePrivate(join(o.data, beside.into), beside.text)
  const held = new Set(list.map(({ p }) => `${slug(p.id)}.key`))
  for (const n of readdirSync(keys)) if (!held.has(n)) rmSync(join(keys, n), { force: true })
  return besideLeft ? `${beside!.into} in its data is not as Silos wrote it: it was left as it is, and the providers were given without a default model` : null
}

// The files (only as the kernel wrote it) and every key: at retire, when no
// provider is held, or when the steps no longer ask for them. Copies of the
// kernel's own, so they are removed, never kept in the trash.
export function takeProvidersAway(o: { data: string; noteFile: string }): void {
  const note = readNote(o.noteFile)
  if (note === null) return
  for (const { into, hash } of [note, ...(note.beside ? [note.beside] : [])]) {
    const path = join(o.data, into)
    if (standing(path, hash) === 'mine') rmSync(path, { force: true })
  }
  const keys = join(o.data, KEYS)
  if (existsSync(keys) && lstatSync(keys).isDirectory()) rmSync(keys, { recursive: true, force: true })
  rmSync(o.noteFile, { force: true })
}
