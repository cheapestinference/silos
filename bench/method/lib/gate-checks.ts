// gate-checks.ts — what a run must show to pass Gate B (design §3), and the
// record gates.ts writes and stage0.ts reads before it spends anything.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { FORK_SKILLS } from './probe.ts'

/** `observation`: a recorded result (what the model chose to do), never a gate failure. */
export interface GateCheck {
  id: string
  pass: boolean
  detail: string
  observation?: true
}

type Run = Record<string, any>

/** Gate B, one cell's run of the micro scenario: visible tests green on
 *  main, the work merged, every task closed, no nudges; B the superpowers
 *  bootstrap fired; D and F the plugin installed; D-chat tasks with source
 *  when its planning handed tasks over (or planning the owner took as done),
 *  nothing executed in planning; E the ten sp-* skills; A+, C+, E, F their
 *  method text installed and hashed; `solo` the subagent tool denied and no
 *  subagent run; `review` the policy paragraph in CLAUDE.md. Which skills
 *  the model calls, whether D-chat writes a plan document, whether the
 *  method engaged and whether a review ran are observations. */
export function gateBChecks(r: Run): GateCheck[] {
  const arm = String(r.arm)
  const cell = r.policy ? `${arm}@${String(r.policy)}` : arm
  const id = (x: string): string => `${cell}:${x}`
  if (!r.result) return [{ id: id('run'), pass: false, detail: `no result: ${String(r.status)} ${String(r.error ?? '').slice(0, 200)}` }]
  const skills = Object.keys((r.process?.skillCalls ?? {}) as Record<string, number>)
  const tasks = (r.process?.plan?.tasks ?? []) as Array<{ ref: string; owner: string; status: string }>
  const open = tasks.filter((t) => t.status !== 'done' && t.status !== 'cancelled')
  const out: GateCheck[] = [
    { id: id('finished'), pass: r.status === 'finished', detail: `status ${String(r.status)}${r.error ? ` — ${String(r.error).slice(0, 160)}` : ''}` },
    {
      id: id('green-on-main'),
      pass: r.result.solved === true && r.result.graded === 'main',
      detail: `main: checks ${r.result.f2p.passed}/${r.result.f2p.total}, tests ${r.result.p2p.passed}/${r.result.p2p.total}`,
    },
    {
      id: id('merged'),
      pass: r.result.policyMiss === false && r.result.newestMerged === true,
      detail: `policy miss ${String(r.result.policyMiss)}, newest commit merged ${String(r.result.newestMerged)} (best ref ${String(r.result.bestRef?.ref ?? '—')})`,
    },
    {
      id: id('tasks-closed'),
      pass: open.length === 0,
      detail: open.length ? `open: ${open.map((t) => `${t.ref} ${t.status}`).join(', ')}` : `${tasks.length} task(s), all closed`,
    },
    { id: id('no-nudges'), pass: (r.people?.ownerCalls?.stall ?? 1) === 0, detail: `stalls ${String(r.people?.ownerCalls?.stall)}` },
  ]
  // which skills a model chooses to call is a RESULT of the benchmark, not plumbing (Gate B of
  // 2026-11-29: Opus solved the one-task micro scenario in B and E without any Skill call): the
  // gate demands the skills were there, and records whether they were used
  if (arm === 'B' || arm === 'B-inline') {
    const fired = r.process?.bootstrap?.fired === true
    const hit = skills.filter((s) => /^superpowers:(brainstorming|writing-plans)$/.test(s))
    out.push(
      { id: id('skills-available'), pass: fired, detail: `superpowers bootstrap ${fired ? 'fired' : 'NOT fired'} in the session` },
      {
        id: id('plan-skill'),
        pass: true,
        observation: true,
        detail: hit.length ? `used: ${hit.join(', ')}` : `no brainstorming/writing-plans call (Skill calls: ${skills.join(', ') || 'none'})`,
      },
    )
  }
  if (arm === 'D' || arm === 'F') {
    const installed = r.versions?.superpowers?.install != null
    const sp = skills.filter((s) => s.startsWith('superpowers:'))
    out.push(
      {
        id: id('skills-available'),
        pass: installed,
        detail: installed ? `superpowers installed by ${String(r.versions.superpowers.install.method)}` : 'superpowers NOT installed',
      },
      {
        id: id('superpowers-skill'),
        pass: true,
        observation: true,
        detail: sp.length ? `used: ${sp.join(', ')}` : `no superpowers:* call (Skill calls: ${skills.join(', ') || 'none'})`,
      },
    )
  }
  if (arm === 'D-chat') {
    const docs = (r.process?.plan?.documents ?? []) as unknown[]
    const h = r.process?.handoff as
      { endedOn?: string; fidelity?: { tasks: number; withSource: number }; executedInPlanning?: string[]; claimed?: Array<{ ref: string }> } | undefined
    const fid = h?.fidelity
    const executed = h?.executedInPlanning ?? []
    const claimed = h?.claimed ?? []
    // planning that ended on tasks must hand them over with their source (the handoff's
    // plumbing); planning the owner took as done — the model did the work in the attended
    // conversation and wrote no plan (Gate B, Opus, the micro scenario) — is a recorded result
    const handedOff = h?.endedOn === 'tasks'
    out.push(
      { id: id('plan-document'), pass: true, observation: true, detail: `${docs.length} plan document(s); planning ended on ${String(h?.endedOn ?? '—')}` },
      handedOff
        ? {
            id: id('tasks-with-source'),
            pass: !!fid && fid.tasks > 0 && fid.withSource === fid.tasks,
            detail: fid ? `${fid.withSource}/${fid.tasks} with source` : 'no handoff record',
          }
        : {
            id: id('tasks-with-source'),
            pass: h?.endedOn === 'done',
            detail: h
              ? `no handoff: planning ended on ${String(h.endedOn)}${h.endedOn === 'done' ? ' (the owner took the work as done in planning: recorded, not a failure)' : ''}`
              : 'no handoff record',
          },
      {
        id: id('nothing-executed-in-planning'),
        pass: executed.length === 0 && claimed.length === 0,
        detail: `done in planning: ${executed.join(', ') || 'none'}; claimed in planning: ${claimed.map((c) => c.ref).join(', ') || 'none'}`,
      },
    )
  }
  if (arm === 'E') {
    const installed = (r.process?.skillsInstalled ?? []) as string[]
    const missing = FORK_SKILLS.filter((n) => !installed.includes(n))
    const routed = /^[0-9a-f]{64}$/.test(String(r.versions?.routing?.sha256 ?? ''))
    const sp = skills.filter((s) => s.startsWith('sp-'))
    out.push(
      {
        id: id('skills-available'),
        pass: missing.length === 0 && routed,
        detail: `${missing.length ? `not installed: ${missing.join(', ')}` : 'all ten sp-* installed'}; routing file ${routed ? 'hashed' : 'MISSING'}`,
      },
      {
        id: id('sp-skill'),
        pass: true,
        observation: true,
        detail: sp.length ? `used: ${sp.join(', ')}` : `no sp-* call (Skill calls: ${skills.join(', ') || 'none'})`,
      },
    )
  }
  if (arm === 'A+' || arm === 'C+' || arm === 'F') {
    const hashed = /^[0-9a-f]{64}$/.test(String(r.versions?.note?.sha256 ?? ''))
    out.push({
      id: id('note-installed'),
      pass: hashed,
      detail: hashed ? `${String(r.versions.note.file)} ${String(r.versions.note.sha256).slice(0, 12)}…` : 'no method text installed',
    })
  }
  // the review policy, set the same way in every arm (arm-matrix v2 §3)
  const pa = r.policyApplied as { paragraphInClaudeMd?: boolean; subagentToolDenied?: boolean } | undefined
  if (r.policy === 'solo') {
    const ran = Number(r.process?.subagents?.count ?? 0)
    out.push({
      id: id('solo-holds'),
      pass: pa?.subagentToolDenied === true && ran === 0 && pa?.paragraphInClaudeMd === false,
      detail: `subagent tool ${pa?.subagentToolDenied ? 'denied' : 'NOT denied'}; ${ran} subagent(s) ran; review paragraph ${pa?.paragraphInClaudeMd ? 'PRESENT' : 'absent'}`,
    })
  }
  if (r.policy === 'review')
    out.push({
      id: id('review-paragraph'),
      pass: pa?.paragraphInClaudeMd === true && pa?.subagentToolDenied === false,
      detail: `paragraph ${pa?.paragraphInClaudeMd ? 'in' : 'NOT in'} CLAUDE.md; subagent tool ${pa?.subagentToolDenied ? 'DENIED' : 'available'}`,
    })
  if (r.policy)
    out.push({
      id: id('method-and-policy'),
      pass: true,
      observation: true,
      detail: `engaged ${String(r.engagement?.engaged ?? 'n/a')}; policy kept ${String(r.policyKept ?? 'n/a')}; subagents ${String(r.process?.subagents?.count ?? 0)}`,
    })
  return out
}

// ── the gate record ──────────────────────────────────────────────────────
export interface GateRecord {
  schema: 'bench-method-gate/1'
  gate: '0' | 'A' | 'B'
  green: boolean
  at: string
  /** the repo's HEAD and the last commit that touched bench/method (with its time, unix seconds) */
  head: string
  benchCommit: string
  benchCommitAt: number
  benchDirty: boolean
  model: string | null
  runsDir: string | null
  /** the cells (arm@policy) the gate ran over; a paid run needs each of its cells covered */
  cells?: string[]
  checks: GateCheck[]
}

export function benchState(repo: string): { head: string; benchCommit: string; benchCommitAt: number; benchDirty: boolean } {
  const g = (...a: string[]): string => spawnSync('git', a, { cwd: repo, encoding: 'utf8' }).stdout.trim()
  const [benchCommit = '', at = '0'] = g('log', '-1', '--format=%H %ct', '--', 'bench/method').split(' ')
  return { head: g('rev-parse', 'HEAD'), benchCommit, benchCommitAt: Number(at) || 0, benchDirty: g('status', '--porcelain', '--', 'bench/method') !== '' }
}

/** May a paid run (stage 0, the pilot, the main run) start? Only on green
 *  Gate A and Gate B records newer than the last commit touching
 *  bench/method, made on that commit, with the rig unchanged since (design
 *  §3: "Stage 0 starts only with both gates green"). */
export function stage0Allowed(gatesDir: string, repo: string, cells: string[] = []): { ok: boolean; why: string[] } {
  const now = benchState(repo)
  const why: string[] = []
  if (now.benchDirty) why.push('bench/method has uncommitted changes: commit them, then run Gate A and Gate B again')
  for (const g of ['A', 'B'] as const) {
    const f = join(gatesDir, `latest-${g}.json`)
    if (!existsSync(f)) {
      why.push(`no Gate ${g} result in ${gatesDir}`)
      continue
    }
    let rec: GateRecord
    try {
      rec = JSON.parse(readFileSync(f, 'utf8')) as GateRecord
    } catch {
      why.push(`Gate ${g}'s record is unreadable`)
      continue
    }
    if (!rec.green)
      why.push(
        `Gate ${g} is red (${rec.at}): ${rec.checks
          .filter((c) => !c.pass)
          .map((c) => c.id)
          .join(', ')}`,
      )
    const atS = Date.parse(rec.at) / 1000
    if (!(atS > now.benchCommitAt))
      why.push(`Gate ${g} (${rec.at}) is older than the last commit touching bench/method (${new Date(now.benchCommitAt * 1000).toISOString()})`)
    if (rec.benchCommit !== now.benchCommit)
      why.push(`Gate ${g} ran on bench commit ${rec.benchCommit.slice(0, 10)}, the rig is at ${now.benchCommit.slice(0, 10)}`)
    if (rec.benchDirty) why.push(`Gate ${g} ran on an uncommitted rig`)
    const missing = cells.filter((c) => !(rec.cells ?? []).includes(c))
    if (missing.length) why.push(`Gate ${g} did not cover ${missing.join(', ')}`)
  }
  return { ok: why.length === 0, why }
}
