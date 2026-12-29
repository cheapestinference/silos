// harnesses/pi-coding-agent/models.ts — Pi's model list for ModelCatalog
// (../../model-catalog.ts): `pi --list-models`, read per provider.
//
// Pi lists only the providers it holds a key for. So the list is built from
// what the operator has: one run on Pi's own login, and one more for each
// key Silos holds for one of Pi's providers, registered for that run alone
// by Silos' extension — the same way a launch gets it (provider.ts). A
// gateway is not asked: Silos already knows the models its key reaches.
import { execFile } from 'node:child_process'
import type { ResolvedProvider } from '../../providers-store.js'
import type { ModelInfo } from '../../model-catalog.js'
import { filterByProviders, type CatalogView } from '../../model-catalog.js'
import { piProviderEnv, piProviderLaunch } from './provider.js'
import { PI_HARNESS_ID } from './reader.js'

const PI_MODELS_MS = 60_000
/** On a row Pi lists only because Silos holds the key: Pi's own login does not reach it. */
const HELD = 'key in Silos'

/** One `pi --list-models` run: the extra flags and the env it adds. */
export type PiListRun = (args: string[], env: Record<string, string>) => Promise<string>

/** `pi --list-models` prints a table — `provider  model  context  max-out
 *  thinking  images` (verified 1.11.0) — or a sentence when it holds no
 *  key. A row that ends in the two yes/no cells is a model; the header
 *  and anything else are skipped. */
export function parsePiModels(stdout: string): { provider: string; model: string }[] {
  const out: { provider: string; model: string }[] = []
  for (const raw of stdout.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').split('\n')) {
    const cells = raw.trim().split(/\s+/)
    // a model row ends in its two yes/no cells; the header and prose do not
    if (cells.length < 6 || !cells.slice(-2).every((c) => c === 'yes' || c === 'no')) continue
    if (!/^[a-z0-9][a-z0-9._-]*$/i.test(cells[0]!) || cells[1] === undefined) continue
    out.push({ provider: cells[0]!, model: cells[1] })
  }
  return out
}

/** The whole list: Pi's own login first, then each held key's provider. A
 *  run that fails adds nothing — one bad key never empties the list. */
export async function fetchPiModels(run: PiListRun, held: readonly ResolvedProvider[], extension: string): Promise<ModelInfo[]> {
  const seen = new Set<string>()
  const out: ModelInfo[] = []
  const add = (rows: { provider: string; model: string }[], only: string | null): void => {
    for (const r of rows) {
      if (only !== null && r.provider !== only) continue
      const value = `${r.provider}/${r.model}`
      if (seen.has(value)) continue
      seen.add(value)
      out.push({ value, displayName: r.model, description: only === null ? r.provider : `${r.provider} · ${HELD}` })
    }
  }
  try {
    add(parsePiModels(await run([], {})), null)
  } catch {
    /* no login, or no pi: nothing of its own */
  }
  for (const p of held) {
    if (p.kind !== 'harness-provider' || p.harness !== PI_HARNESS_ID) continue
    try {
      const env = piProviderEnv(piProviderLaunch(p, null))
      add(parsePiModels(await run(['--extension', extension], env)), p.providerId)
    } catch {
      /* a key Pi refuses, or one invalidated: that provider lists nothing */
    }
  }
  return out
}

/** The real run. `--offline`-free: Pi may refresh its catalogue; the key
 *  rides the child's env alone, as on a launch. */
export function piListRun(bin: () => string): PiListRun {
  return (args, env) =>
    new Promise((resolve, reject) => {
      execFile(
        bin(),
        [...args, '--list-models'],
        { timeout: PI_MODELS_MS, maxBuffer: 4 * 1024 * 1024, env: { ...process.env, CI: '1', NO_COLOR: '1', ...env } },
        (err, stdout) => {
          if (err) reject(err)
          else resolve(String(stdout))
        },
      )
    })
}

/** The models one provider reaches on Pi: a key or a login for one of Pi's
 *  providers → that provider's; Pi's own login → what Pi listed without a
 *  key of Silos'; a gateway → none here (its own list is the store's). */
export function piModelsFor(view: CatalogView, p: ResolvedProvider | null | undefined): CatalogView {
  if (!p) return { ...view, models: [] }
  if (p.kind === 'harness-provider' || p.kind === 'harness-native') return filterByProviders(view, new Set([p.providerId]))
  if (p.kind !== 'anthropic-compatible' && p.id === 'default') return { ...view, models: view.models.filter((m) => !(m.description ?? '').endsWith(HELD)) }
  return { ...view, models: [] }
}
