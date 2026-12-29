// rows.ts — the Needs you rows of an app instance, composed by the kernel
// (catalogs.md `instance`: «Its Needs you rows are the kernel's»; a manifest
// over `instance` declares no needs-you entry). The same words for every
// versioned thing (silo-standard-v0 «Versions and the upgrade switch»):
//   «Roam 1.12.0 available»                          switch manual, a newer release
//   «Roam's upgrade to 1.12.0 did not come up — back on 1.11.0»
//   «Roam is not answering»                          unhealthy
//   «Roam failed — it waits for you»                 failed
// `pinned` raises no row; a stopped, absent or retired instance none either.
// Pure: the served record in, at most one row out.

type Json = Record<string, unknown>
const isStr = (v: unknown): v is string => typeof v === 'string' && v !== ''

export interface InstanceRow {
  text: string
  urgency: 'blocking' | 'due' | 'routine'
  at: string // the row's moment — an ack is pinned to it
  why: 'available' | 'rolled-back' | 'unhealthy' | 'failed'
}

export function instanceRow(rec: Json): InstanceRow | null {
  const name = isStr(rec.name) ? rec.name : String(rec.id ?? 'an app')
  const state = rec.state
  const at = (x: unknown): string => (isStr(x) ? x : isStr(rec.changedAt) ? rec.changedAt : '')
  if (state === 'failed') {
    const reason =
      isStr(rec.lastUpgrade) && rec.lastUpgrade === 'failed' && isStr(rec.failedVersion)
        ? `its update to ${rec.failedVersion} did not come up, nor did the release before`
        : 'it did not come up'
    return { text: `${name} failed — ${reason}; it waits for you`, urgency: 'due', at: at(rec.changedAt), why: 'failed' }
  }
  if (state === 'unhealthy') return { text: `${name} is not answering`, urgency: 'routine', at: at(rec.changedAt), why: 'unhealthy' }
  if (state !== 'running') return null
  if (rec.lastUpgrade === 'rolled-back' && isStr(rec.failedVersion) && isStr(rec.version)) {
    return {
      text: `${name}'s update to ${rec.failedVersion} did not come up — back on ${rec.version}`,
      urgency: 'due',
      at: at(rec.changedAt),
      why: 'rolled-back',
    }
  }
  if (rec.upgrades === 'manual' && isStr(rec.availableVersion) && rec.availableVersion !== rec.failedVersion) {
    return { text: `${name} ${rec.availableVersion} available`, urgency: 'routine', at: at(rec.checkedAt), why: 'available' }
  }
  return null
}
