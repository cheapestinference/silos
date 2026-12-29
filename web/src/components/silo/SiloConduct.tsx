// SiloConduct.tsx — «What it tells your agents»: the method words a silo
// supplies for a conduct slot (Silo Standard, catalogs.md «Conduct slots»),
// painted from the server's view (installer.ts ConductView) — never derived
// here.
//
// Moment (docs/product.md): 3 and «What happens without you» — what agents
// working on their own are told. Two houses, one component:
//   - the install dialog (SiloReviewPage): before the click, who will read
//     it, the full text, what it replaces as a word diff, its size, the
//     words Silos reads it leaves out, and — when another silo tells agents
//     the same thing — the owner's pick, «keep» by default;
//   - the silo's page (SiloPage): the words in force, their size, how they
//     were measured, and «Use X's instead» only when another silo fills the
//     slot.
import { useMemo } from 'react'
import type { ConductRecord, SiloConductView } from '../../lib/types'

type Tok = { w: string; k: 'same' | 'add' | 'del' }

// A word diff (LCS over whitespace-split words): texts are capped at a few
// hundred characters, so the quadratic table stays small.
export function wordDiff(before: string, after: string): Tok[] {
  const a = before.split(/(\s+)/).filter((x) => x !== '')
  const b = after.split(/(\s+)/).filter((x) => x !== '')
  const n = a.length
  const m = b.length
  const t: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i]![j] = a[i] === b[j] ? t[i + 1]![j + 1]! + 1 : Math.max(t[i + 1]![j]!, t[i]![j + 1]!)
  const out: Tok[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ w: a[i]!, k: 'same' })
      i++
      j++
    } else if (t[i + 1]![j]! >= t[i]![j + 1]!) {
      out.push({ w: a[i]!, k: 'del' })
      i++
    } else {
      out.push({ w: b[j]!, k: 'add' })
      j++
    }
  }
  while (i < n) out.push({ w: a[i++]!, k: 'del' })
  while (j < m) out.push({ w: b[j++]!, k: 'add' })
  return readable(out)
}

// Readable change: a kept run of fewer than three words between two
// changes («you», «a», «what») is part of the change, and each change says
// what goes, whole, before what comes — never words shuffled together.
function readable(toks: Tok[]): Tok[] {
  type Run = { k: Tok['k']; ws: string[] }
  const runs: Run[] = []
  for (const t of toks) {
    const last = runs.at(-1)
    if (last && last.k === t.k) last.ws.push(t.w)
    else runs.push({ k: t.k, ws: [t.w] })
  }
  const words = (r: Run): number => r.ws.filter((w) => w.trim() !== '').length
  // a short kept run inside a change becomes part of it
  const merged: Array<{ same: string[] } | { del: string[]; add: string[] }> = []
  runs.forEach((r, idx) => {
    const inside = idx > 0 && idx < runs.length - 1 && words(r) < 3
    const last = merged.at(-1)
    if (r.k === 'same' && !inside) {
      merged.push({ same: r.ws })
      return
    }
    const change = last && 'del' in last ? last : null
    const c = change ?? { del: [], add: [] }
    if (!change) merged.push(c)
    if (r.k === 'same') {
      c.del.push(...r.ws)
      c.add.push(...r.ws)
    } else if (r.k === 'del') c.del.push(...r.ws)
    else c.add.push(...r.ws)
  })
  return merged.flatMap((m): Tok[] =>
    'same' in m
      ? m.same.map((w) => ({ w, k: 'same' as const }))
      : [...(m.del.length ? [{ w: m.del.join(''), k: 'del' as const }] : []), ...(m.add.length ? [{ w: m.add.join(''), k: 'add' as const }] : [])],
  )
}

// The words an agent reads, set as what they are: text quoted to a reader.
// With `before`, the change is drawn in place — struck what goes, marked
// what comes.
function Words({ text, before }: { text: string; before?: string | null }) {
  const toks = useMemo(() => (before != null && before !== text ? wordDiff(before, text) : null), [before, text])
  return (
    <p
      className="whitespace-pre-wrap break-words rounded-lg border border-line bg-panel px-3.5 py-2.5 text-[13.5px] leading-relaxed text-ink"
      data-testid="silo-conduct-text"
    >
      {toks
        ? toks.map((t, i) =>
            t.k === 'same' ? (
              <span key={i}>{t.w}</span>
            ) : t.k === 'add' ? (
              <ins key={i} className="rounded-sm bg-terracotta-soft text-ink no-underline">
                {t.w}
              </ins>
            ) : (
              <span key={i}>
                <del className="text-ink-3 decoration-ink-3/70">{t.w}</del>
                {/\s$/.test(t.w) ? null : ' '}
              </span>
            ),
          )
        : text}
    </p>
  )
}

const list = (names: string[]): string => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)!}`)

function recordWords(m: ConductRecord | null | undefined): string {
  const runs = (m?.scenarios ?? []).map((s) => `${s.id}: ${s.treatment} of ${s.n} against ${s.control} of ${s.controlN ?? s.n}`)
  if (!m || runs.length === 0) return `not measured${m?.unmeasured ? ` — ${m.unmeasured}` : ''}`
  return `measured by its author${m.against ? ` against ${m.against}` : ''} — ${runs.join('; ')}`
}

function measuredWords(m: SiloConductView['measured']): string {
  return `${recordWords(m)}${m?.protocol ? `. Its protocol: ${recordWords(m.protocol)}` : ''}`
}

export function ConductUnits({
  units,
  nameOf,
  mode,
  picks,
  onPick,
  onFirst,
  busy = false,
}: {
  units: readonly SiloConductView[]
  nameOf: (agentId: string) => string
  mode: 'review' | 'page'
  picks?: Record<string, 'use' | 'keep'>
  onPick?: (slot: string, pick: 'use' | 'keep') => void
  // put a silo's words first in the slot (null: this silo's)
  onFirst?: (siloId: string | null, slot: string) => void
  busy?: boolean
}) {
  return (
    <div className="flex flex-col gap-6">
      {units.map((u) => {
        const readers = u.readers.all
          ? 'every agent of a project with Plans'
          : u.readers.agents.length > 0
            ? list(u.readers.agents.map(nameOf))
            : 'no agent yet — bind one to give it these words'
        const pick = picks?.[u.slot] ?? u.clash?.default ?? 'keep'
        // the change is drawn against what these agents read now — whether
        // the owner keeps it or not, the dialog shows what «Use these» means
        const showBefore = mode === 'review'
        return (
          <div key={u.slot} data-testid={`silo-conduct-${u.slot}`}>
            <p className="text-[14px] text-ink">{u.says}</p>
            <p className="mt-0.5 text-[12.5px] text-ink-2">
              {mode === 'review' ? (
                <>
                  Read by {readers}
                  {u.replaces ? <> — in place of {u.replaces.name}&rsquo;s words</> : null}.
                </>
              ) : u.off ? (
                <>Switched off — {u.others[0] ? <>{u.others[0].name}&rsquo;s words reach its agents instead</> : 'agents are told nothing here'}.</>
              ) : u.inForce.length > 0 ? (
                <>In force for {u.readers.all && u.first ? 'every agent of a project with Plans' : list(u.inForce.map(nameOf))}.</>
              ) : u.others[0] ? (
                <>{u.others[0].name}&rsquo;s words come first, so these reach nobody now.</>
              ) : (
                <>Read by {readers}.</>
              )}
            </p>

            <div className="mt-2.5 flex flex-col gap-3">
              {u.points.map((p) => (
                <div key={p.point}>
                  <p className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3 text-[12px] text-ink-2">
                    <span>{p.says.charAt(0).toUpperCase() + p.says.slice(1)}</span>
                    <span className={p.chars > p.cap ? 'text-terracotta-strong' : 'text-ink-3'}>
                      {p.chars} of {p.cap} characters{showBefore && p.before != null && p.before !== p.text ? `, was ${p.before.length}` : ''}
                    </span>
                  </p>
                  <Words text={p.text} before={showBefore ? p.before : null} />
                </div>
              ))}
              {u.protocol ? (
                <p className="text-[12px] text-ink-2">
                  {u.protocol.chars > 0 ? (
                    <>
                      With its protocol, {u.protocol.chars} of {u.protocol.cap} characters, given to these agents when they start.
                    </>
                  ) : (
                    <>It brings no protocol: where its words are in force, these agents start without one.</>
                  )}
                </p>
              ) : null}
            </div>

            <p className="mt-2 text-[12px] text-ink-3">{measuredWords(u.measured).charAt(0).toUpperCase() + measuredWords(u.measured).slice(1)}.</p>
            {mode === 'review' && u.missing.length > 0 ? (
              <ul className="mt-2 flex flex-col gap-0.5 text-[12.5px] text-ink" data-testid="silo-conduct-missing">
                {u.missing.map((x) => (
                  <li key={x.word}>
                    It never says <span className="font-mono text-[12px]">{x.word}</span>: {x.stops}.
                  </li>
                ))}
              </ul>
            ) : null}

            {mode === 'review' && u.clash && onPick ? (
              <fieldset className="mt-3 rounded-xl border border-line px-4 py-3" data-testid="silo-conduct-clash">
                <legend className="px-1 text-[12.5px] text-ink-2">{list(u.clash.with)} already tells agents this. Which words should its agents read?</legend>
                {(['keep', 'use'] as const).map((v) => (
                  <label key={v} className="mt-1 flex cursor-pointer items-baseline gap-2.5 text-[13.5px] text-ink">
                    <input
                      type="radio"
                      name={`conduct-${u.slot}`}
                      checked={pick === v}
                      onChange={() => onPick(u.slot, v)}
                      className="translate-y-[1px] accent-[var(--terracotta)]"
                    />
                    {v === 'keep' ? <>Keep {list(u.clash?.with ?? [])}&rsquo;s</> : <>Use these</>}
                  </label>
                ))}
              </fieldset>
            ) : null}

            {mode === 'page' && onFirst && u.others.length > 0 ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => (u.first ? onFirst(u.others[0]!.silo, u.slot) : onFirst(null, u.slot))}
                className="mt-2.5 text-[12.5px] text-ink-2 underline-offset-2 hover:text-terracotta-strong hover:underline disabled:opacity-50"
                data-testid="silo-conduct-switch"
              >
                {u.first ? `Use ${u.others[0]!.name}’s instead` : 'Use these instead'}
              </button>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}
