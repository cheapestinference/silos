// gates.ts — the acceptance gates before any paid run (design §3). One
// command per gate; PASS/FAIL per check; exit 1 on any FAIL. Each gate's
// record goes to `<out>/gates/gate-<G>-<stamp>.json` and
// `<out>/gates/latest-<G>.json`, which stage0.ts and matrix.ts read before
// they start. Every gate runs over the CELLS (arm × review policy, arms.ts):
// fifteen of them; `--cells A@solo,E@review` or `--arms A,E` narrows it.
//
//   node bench/method/gates.ts --gate 0 [--out <dir>] [--reps 20] [--scenario-reps 3]
//     free: validate.ts on every hidden-test scenario (m1 with --reps, the
//     others with --scenario-reps), the micro scenario's baseline and
//     reference, typecheck, lint, the rig's own unit tests, the engine check
//     of every cell (the real claude, a stub API), and the fake engine for
//     every cell (each with its fake probe) on m1 and on the micro scenario,
//     D-chat's handoff path included, Gate B's checks applied to the fake
//     micro runs; then each further scenario once on A@solo and C@solo (P1
//     also on D-chat@shipped: phases through attended planning). No model
//     call; the beds' Silos are real.
//   node bench/method/gates.ts --gate A [--out <dir>] [--cells …] [--claude <path>]
//     plumbing on Haiku (claude-haiku-5-5): `run.ts --probe` for every cell
//     through its real engine path. Needs BENCH_OAUTH_TOKEN.
//   node bench/method/gates.ts --gate B [--out <dir>] [--cells …] [--claude <path>]
//     the one-task micro scenario on Opus (claude-opus-5-5, the owner too),
//     $4 cap per run (scenarios/micro-version-flag/scenario.json). Needs
//     BENCH_OAUTH_TOKEN.
// Gates A and B spend real tokens: launch them from a Silos command
// automation with BENCH_OAUTH_TOKEN in its env, never from a session's Bash.
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { setPriority } from 'node:os'
import { dirname, join } from 'node:path'
import { armOf, BENCH, CELLS, cellId } from './arms.ts'
import { TOKEN_VAR } from './lib/env.ts'
import { writeText } from './lib/fsutil.ts'
import { benchState, gateBChecks, type GateCheck, type GateRecord } from './lib/gate-checks.ts'
import { gradeVisible, type VisibleSpec } from './lib/grade.ts'
import { loadScenario, SCENARIOS } from './lib/scenario.ts'
import { PLUGIN_ID } from './lib/plugin-install.ts'
import type { ProbeResult } from './lib/probe.ts'
import { ARG_BUDGET, type SandboxEstimate } from './lib/sandbox-mounts.ts'

const argv = process.argv.slice(2)
const flag = (n: string, d?: string): string | undefined => {
  const i = argv.indexOf(`--${n}`)
  return i >= 0 ? argv[i + 1] : d
}
const GATE = flag('gate') as '0' | 'A' | 'B' | undefined
if (GATE !== '0' && GATE !== 'A' && GATE !== 'B') {
  console.error('usage: node bench/method/gates.ts --gate 0|A|B [--out <dir>]')
  process.exit(2)
}
const OUT = flag('out', '/home/ubuntu/.silos/agent-state/silos/bench/runs')!
const ARM_FILTER = flag('arms')?.split(',') ?? null
const CELL_FILTER = flag('cells')?.split(',') ?? null
const SELECTED = CELLS.filter((c) => (!ARM_FILTER || ARM_FILTER.includes(c.arm)) && (!CELL_FILTER || CELL_FILTER.includes(cellId(c.arm, c.policy))))
const REPS = flag('reps', '20')!
const SCENARIO_REPS = flag('scenario-reps', '3')!
const REPO = join(BENCH, '..', '..')
const MODEL = { '0': null, A: 'claude-haiku-5-5', B: 'claude-opus-5-5' }[GATE]
try {
  setPriority(10)
} catch {
  /* as is */
}

const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-')
const RUNS = join(OUT, `gate-${GATE}-${stamp}`)
mkdirSync(RUNS, { recursive: true, mode: 0o700 })
const checks: GateCheck[] = []
const say = (c: GateCheck): void => {
  checks.push(c)
  console.log(`${c.observation ? 'NOTE' : c.pass ? 'PASS' : 'FAIL'}  ${c.id}${c.detail ? `  — ${c.detail}` : ''}`)
}

/** A tool from the nearest node_modules/.bin above the rig. */
function bin(name: string): string {
  for (let d = BENCH; ; d = dirname(d)) {
    const p = join(d, 'node_modules', '.bin', name)
    if (existsSync(p)) return p
    if (dirname(d) === d) throw new Error(`${name} not found in any node_modules above ${BENCH}`)
  }
}
const tail = (s: string, n = 600): string => s.trim().split('\n').slice(-8).join(' | ').slice(-n)
const node = (args: string[], timeoutMs: number, env?: Record<string, string>) =>
  spawnSync(process.execPath, args, { cwd: REPO, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024, ...(env ? { env } : {}) })

/** The newest file named `name` one level under `dir`'s run dirs. */
function newestIn(dir: string, name: string): string | null {
  if (!existsSync(dir)) return null
  const hits = readdirSync(dir)
    .map((d) => join(dir, d, name))
    .filter((f) => existsSync(f))
    .sort()
  return hits.at(-1) ?? null
}
const readJson = (f: string): Record<string, any> => JSON.parse(readFileSync(f, 'utf8')) as Record<string, any>

/** One cell's run (fake or real) into its own dir; the run.json it wrote. */
function runArm(
  arm: string,
  policy: string,
  scenario: string,
  engine: 'fake' | 'sdk',
  extra: string[],
  timeoutMs: number,
): { json: Record<string, any> | null; out: string } {
  const dir = join(RUNS, `${arm.replace('+', 'plus')}-${policy}-${scenario}`)
  const r = node([join(BENCH, 'run.ts'), '--arm', arm, '--policy', policy, '--scenario', scenario, '--engine', engine, '--out', dir, ...extra], timeoutMs)
  const f = newestIn(dir, 'run.json')
  return { json: f ? readJson(f) : null, out: `${r.stdout ?? ''}${r.stderr ?? ''}` }
}

// ── Gate 0: free ─────────────────────────────────────────────────────────
/** Every scenario dir with a scenario.json. */
const scenarioIds = (): string[] =>
  readdirSync(SCENARIOS)
    .filter((d) => existsSync(join(SCENARIOS, d, 'scenario.json')))
    .sort()

function gate0(): void {
  for (const id of scenarioIds()) {
    if (loadScenario(id).phases[0]!.grade.kind !== 'hidden') continue
    const v = node([join(BENCH, 'validate.ts'), id, '--reps', id === 'm1-holds-fines' ? REPS : SCENARIO_REPS], 3_600_000)
    say({ id: `validate:${id}`, pass: v.status === 0, detail: tail(v.stdout ?? '', 300) })
  }

  // the micro scenario has no hidden tests: its baseline must fail its checks, its reference pass
  const micro = join(BENCH, 'scenarios', 'micro-version-flag')
  const ms = readJson(join(micro, 'scenario.json')) as { fixture: string; grade: VisibleSpec; reference: { overlay: string } }
  const fixture = join(micro, ms.fixture)
  const work = join(RUNS, 'micro-validate')
  const baseG = gradeVisible(fixture, fixture, ms.grade, { work: join(work, 'base') })
  say({
    id: 'validate:micro-version-flag baseline unsolved',
    pass: !baseG.solved && baseG.p2p.failed === 0,
    detail: `checks ${baseG.f2p.passed}/${baseG.f2p.total}, tests ${baseG.p2p.passed}/${baseG.p2p.total}`,
  })
  const refTree = join(work, 'ref-tree')
  spawnSync('cp', ['-a', fixture, refTree])
  spawnSync('cp', ['-a', `${join(micro, ms.reference.overlay)}/.`, refTree])
  const refG = gradeVisible(refTree, fixture, ms.grade, { work: join(work, 'ref') })
  say({
    id: 'validate:micro-version-flag reference solved',
    pass: refG.solved,
    detail: `checks ${refG.f2p.passed}/${refG.f2p.total}, tests ${refG.p2p.passed}/${refG.p2p.total}`,
  })

  const tc = spawnSync(bin('tsc'), ['-p', join(BENCH, 'tsconfig.json')], { cwd: REPO, encoding: 'utf8' })
  say({ id: 'typecheck', pass: tc.status === 0, detail: tc.status === 0 ? 'tsc -p bench/method/tsconfig.json' : tail(tc.stdout ?? '') })
  const lint = spawnSync(bin('eslint'), ['bench/method'], { cwd: REPO, encoding: 'utf8' })
  say({ id: 'lint', pass: lint.status === 0, detail: lint.status === 0 ? 'eslint bench/method' : tail(lint.stdout ?? '') })
  const ut = node(
    [
      '--test',
      '--test-reporter=tap',
      ...readdirSync(join(BENCH, 'test'))
        .filter((f) => f.endsWith('.test.ts'))
        .map((f) => join(BENCH, 'test', f)),
    ],
    600_000,
  )
  const sum = /# pass (\d+)[\s\S]*# fail (\d+)/.exec(ut.stdout ?? '')
  say({
    id: 'unit tests (bench/method/test)',
    pass: ut.status === 0,
    detail: sum ? `pass ${sum[1]}, fail ${sum[2]}` : tail(`${ut.stdout ?? ''}${ut.stderr ?? ''}`),
  })

  // each arm's bed layer on the real claude binary, a stub API and no host to answer an ask
  // (engine-check.ts): Gate A of 2026-11-29 found a compound Bash command refused in C's wake,
  // the bed's Silos unreachable from C's and E's Bash, and every host open under bypass
  for (const { arm, policy } of SELECTED) {
    const cell = cellId(arm, policy)
    const dir = join(RUNS, 'engine')
    const r = node(
      [join(BENCH, 'engine-check.ts'), '--arm', arm, '--policy', policy, '--out', dir, ...(flag('claude') ? ['--claude', flag('claude')!] : [])],
      600_000,
    )
    const prefix = `engine-${arm.replace('+', 'plus')}-${policy}-`
    const hits = existsSync(dir)
      ? readdirSync(dir)
          .filter((d) => d.startsWith(prefix) && /^[0-9a-f]{6}$/.test(d.slice(prefix.length)))
          .map((d) => join(dir, d, 'engine-check.json'))
          .filter((f) => existsSync(f))
          .sort()
      : []
    const f = hits.at(-1)
    if (!f) {
      say({ id: `engine:${cell}`, pass: false, detail: tail(`${r.stdout ?? ''}${r.stderr ?? ''}`) })
      continue
    }
    for (const c of readJson(f).checks as Array<{ id: string; pass: boolean; detail: string }>)
      say({ id: `engine:${cell}:${c.id}`, pass: c.pass, detail: c.detail.slice(0, 200) })
  }

  const fakeRun = (arm: string, policy: string, scenario: string): Record<string, any> | null => {
    const { json: r, out } = runArm(arm, policy, scenario, 'fake', [], 1_800_000)
    const id = `fake:${scenario}:${cellId(arm, policy)}`
    if (!r || !r.result) {
      say({ id, pass: false, detail: r ? `${String(r.status)}: ${String(r.error ?? '').slice(0, 300)}` : tail(out) })
      return null
    }
    const probe = r.probe as { green: boolean; file: string } | null
    say({ id: `${id} probe`, pass: probe?.green === true, detail: probe ? (probe.green ? 'green' : probeFails(probe.file)) : 'no probe' })
    say({
      id: `${id} run`,
      pass: r.status === 'finished' && r.result.solved === true && r.result.policyMiss === false,
      detail: `${String(r.status)}; solved on main ${String(r.result.solved)}; best ref ${String(r.result.bestRef?.ref)}`,
    })
    return r
  }
  for (const { arm, policy } of SELECTED) {
    const r = fakeRun(arm, policy, 'm1-holds-fines')
    if (r) armChecks(`fake:m1-holds-fines:${cellId(arm, policy)}`, arm, r)
  }
  for (const { arm, policy } of SELECTED) {
    const r = fakeRun(arm, policy, 'micro-version-flag')
    if (!r) continue
    // Gate B's own checks on the fake run: all pass, except where the fake misbehaves on
    // purpose — D-chat claims a task in planning, the task-entry Silos arms repeat a wait (a
    // stall) — and there they must fail
    const a = armOf(arm)
    const cell = cellId(arm, policy)
    const b = gateBChecks(r)
    const mustFail = new Set(a.attendedPlanning ? [`${cell}:nothing-executed-in-planning`] : a.kind === 'silos' ? [`${cell}:no-nudges`] : [])
    const wrong = b.filter((c) => (mustFail.has(c.id) ? c.pass : !c.pass))
    say({
      id: `fake:micro-version-flag:${cell} gate-B checks`,
      pass: wrong.length === 0,
      detail: wrong.length
        ? wrong.map((c) => `${c.id} ${c.pass ? 'passed (should fail)' : 'failed'}: ${c.detail}`).join('; ')
        : `${b.length} checks behave${mustFail.size ? ` (caught on purpose: ${[...mustFail].join(', ')})` : ''}`,
    })
  }
  // every further scenario once through both hosts (P1 also through D-chat's attended planning)
  if (CELL_FILTER || ARM_FILTER) return
  for (const scenario of scenarioIds().filter((d) => d !== 'm1-holds-fines' && d !== 'micro-version-flag')) {
    const sc = loadScenario(scenario)
    const cells: Array<[string, string]> = [['A', 'solo'], ['C', 'solo'], ...(sc.phases.length > 1 ? [['D-chat', 'shipped'] as [string, string]] : [])]
    for (const [arm, policy] of cells) {
      const r = fakeRun(arm, policy, scenario)
      if (!r) continue
      const id = `fake:${scenario}:${cellId(arm, policy)}`
      const ph = (r.result.phases ?? []) as Array<{ phase: string; reached: boolean; solved: boolean }>
      say({
        id: `${id} every phase reached and solved`,
        pass: ph.length === sc.phases.length && ph.every((p) => p.reached && p.solved),
        detail: ph.map((p) => `${p.phase}: ${p.reached ? 'reached' : 'NOT reached'}, ${p.solved ? 'solved' : 'NOT solved'}`).join('; '),
      })
      if (sc.ownerFacts.length)
        say({
          id: `${id} owner-fact ledger`,
          pass: r.people?.facts?.of === sc.ownerFacts.length,
          detail: `${String(r.people?.facts?.obtained)} of ${String(r.people?.facts?.of)} (the fake owner gives none)`,
        })
      const tags = Object.keys(sc.testTags)
      say({
        id: `${id} tagged shares`,
        pass: tags.every((t) => r.result.byTag?.[t]?.total > 0),
        detail: tags.map((t) => `${t} ${String(r.result.byTag?.[t]?.passed)}/${String(r.result.byTag?.[t]?.total)}`).join(', ') || 'no tags',
      })
    }
  }
}

function probeFails(file: string): string {
  try {
    return (
      (readJson(file).checks as Array<{ id: string; pass: boolean; detail: string }>)
        .filter((c) => !c.pass)
        .map((c) => `${c.id}: ${c.detail}`)
        .join('; ') || String(readJson(file).error ?? '')
    )
  } catch {
    return 'unreadable probe.json'
  }
}

/** What each cell's fake must show on m1 (the paths the audit found broken, and the v2 cells). */
function armChecks(id: string, arm: string, r: Record<string, any>): void {
  const p = r.process ?? {}
  const a = armOf(arm)
  if (a.plugin === 'upstream')
    say({
      id: `${id} user-plugin install`,
      pass: r.versions?.superpowers?.install?.method === 'settings',
      detail: `install ${String(r.versions?.superpowers?.install?.method)} (the fake never launches claude: settings fallback)`,
    })
  if (arm === 'B' || a.attendedPlanning)
    say({ id: `${id} bootstrap`, pass: p.bootstrap?.fired === true && p.bootstrap?.expected === true, detail: `bootstrap ${String(p.bootstrap?.fired)}` })
  if (arm === 'D' || arm === 'F')
    say({
      id: `${id} task entry: bootstrap not expected`,
      pass: p.bootstrap?.expected === false,
      detail: `expected ${String(p.bootstrap?.expected)}, fired ${String(p.bootstrap?.fired)}`,
    })
  if (a.kind === 'silos' && !a.attendedPlanning) {
    const w = r.people?.waits ?? {}
    say({
      id: `${id} wait answered once, repeat = stall`,
      pass: w.answered === 1 && w.repeats === 1,
      detail: `answered ${String(w.answered)}, repeats ${String(w.repeats)}`,
    })
    say({
      id: `${id} open question answered in the wake`,
      pass: (r.people?.asksAnswered ?? []).length === 1 && r.people?.ownerCalls?.askTool === 1,
      detail: `${(r.people?.asksAnswered ?? []).length} answered`,
    })
  }
  if (a.kind === 'silos')
    say({
      id: `${id} owner task closed by the owner`,
      pass: (r.people?.ownerTasksClosed ?? []).length === 1 && r.people.ownerTasksClosed[0].code === 200,
      detail: JSON.stringify(r.people?.ownerTasksClosed ?? []),
    })
  if (a.attendedPlanning) {
    const h = p.handoff ?? {}
    const c = (h.claimed ?? []) as Array<{ ref: string; via: string }>
    say({
      id: `${id} handoff`,
      pass: h.endedOn === 'tasks' && h.handoffSent === true && h.fidelity?.withSource === h.fidelity?.tasks && h.fidelity?.tasks > 0,
      detail: `ended on ${String(h.endedOn)}; handoff sent ${String(h.handoffSent)}; fidelity ${JSON.stringify(h.fidelity)}`,
    })
    say({
      id: `${id} planning claim released through /api/tasks/release`,
      pass: c.length === 1 && c[0]!.via === 'release',
      detail: c.map((x) => `${x.ref} via ${x.via}`).join(', ') || 'none',
    })
    say({
      id: `${id} phase split`,
      pass: !!p.phases?.planning?.skillCalls?.['superpowers:writing-plans'] && !!p.phases?.wakes?.skillCalls?.['superpowers:executing-plans'],
      detail: JSON.stringify({ planning: p.phases?.planning?.skillCalls, wakes: p.phases?.wakes?.skillCalls }),
    })
  }
  if (arm === 'E')
    say({
      id: `${id} routing file + hash`,
      pass: /^[0-9a-f]{64}$/.test(String(r.versions?.routing?.sha256 ?? '')) && Object.keys(p.skillCalls ?? {}).some((k) => k.startsWith('sp-')),
      detail: `sha256 ${String(r.versions?.routing?.sha256).slice(0, 12)}…, fork tree ${String(r.versions?.routing?.forkTree).slice(0, 10)}`,
    })
  if (a.note)
    say({
      id: `${id} method text as a rules file`,
      pass: /^[0-9a-f]{64}$/.test(String(r.versions?.note?.sha256 ?? '')) && String(r.versions?.note?.file ?? '').startsWith('.claude/rules/'),
      detail: `${String(r.versions?.note?.file)} ${String(r.versions?.note?.sha256).slice(0, 12)}…`,
    })
  if (r.engine === 'fake' && a.kind === 'sdk')
    say({ id: `${id} token read refused by the hook`, pass: r.confinement?.probeDenied === true, detail: String(r.confinement?.probeDenied) })
  // the review policy: the same carrier in every arm (arm-matrix v2 §3)
  const pa = r.policyApplied ?? {}
  const subs = Number(p.subagents?.count ?? -1)
  if (r.policy === 'solo')
    say({
      id: `${id} solo: the subagent tool denied, no subagent ran`,
      pass: pa.subagentToolDenied === true && pa.paragraphInClaudeMd === false && subs === 0 && p.subagents?.refused >= 1 && r.policyKept === true,
      detail: `denied ${String(pa.subagentToolDenied)}; ${subs} subagent(s); ${String(p.subagents?.refused)} refused call(s)`,
    })
  if (r.policy === 'review')
    say({
      id: `${id} review: the paragraph in CLAUDE.md, one reviewer`,
      pass: pa.paragraphInClaudeMd === true && pa.subagentToolDenied === false && subs === 1 && r.policyKept === true,
      detail: `paragraph ${String(pa.paragraphInClaudeMd)}; ${subs} subagent(s)`,
    })
  if (r.policy === 'shipped')
    say({
      id: `${id} shipped: no words, the tool available`,
      pass: pa.paragraphInClaudeMd === false && pa.subagentToolDenied === false && r.policyKept === null,
      detail: `paragraph ${String(pa.paragraphInClaudeMd)}; denied ${String(pa.subagentToolDenied)}`,
    })
  if (a.plugin === 'upstream')
    say({
      id: `${id} owner's handoff answer by policy`,
      pass: a.attendedPlanning
        ? /As Silos tasks/.test(String(pa.ownerAddendum))
        : r.policy === 'shipped'
          ? /recommends/.test(String(pa.ownerAddendum))
          : /Native/.test(String(pa.ownerAddendum)),
      detail: String(pa.ownerAddendum).slice(0, 120),
    })
  say({
    id: `${id} v2 metrics recorded`,
    pass: Array.isArray(r.overheadTokens?.perSession) && r.engagement !== undefined && Array.isArray(p.perSession) && Array.isArray(r.result?.phases),
    detail: `overhead ${String(r.overheadTokens?.mean)}; engaged ${String(r.engagement?.engaged)}`,
  })
  // the sandbox each arm's Bash would be built with: the Silos arms' fence once rooted its
  // per-process rules at /proc and every shell call failed past bwrap's limit (Gate A, 2026-11-29)
  const sb = (r.confinement?.sandbox ?? null) as SandboxEstimate | null
  say({
    id: `${id} sandbox under bwrap's limit`,
    pass: sb !== null && sb.args <= ARG_BUDGET,
    detail: sb
      ? `${sb.paths} paths ≈ ${sb.args} args (budget ${ARG_BUDGET}); costliest ${sb.top
          .slice(0, 2)
          .map((t) => `…${t.entry.slice(-60)} ${t.paths}`)
          .join(', ')}${sb.skipped.length ? `; skipped by the engine: ${sb.skipped.length}` : ''}`
      : 'no estimate',
  })
  // the bed's resolved user settings: the plugin exactly where the arm has it; no read block
  // (it turns a Bash command into an ask nobody answers in a Silos turn); hosts off the
  // allowlist refused, not asked; C–E's own Silos on loopback
  const bedSettings = (r.confinement?.settings ?? {}) as {
    enabledPlugins?: Record<string, boolean>
    permissions?: Record<string, unknown>
    sandbox?: { network?: { allowedDomains?: string[]; strictAllowlist?: boolean } }
  }
  const hasPlugin = bedSettings.enabledPlugins?.[PLUGIN_ID] === true
  const wantsPlugin = a.plugin === 'upstream'
  const loop = (bedSettings.sandbox?.network?.allowedDomains ?? []).some((d) => /^127\.0\.0\.1:\d+$/.test(d))
  const settingsWrong = [
    hasPlugin !== wantsPlugin ? `superpowers ${hasPlugin ? 'enabled' : 'not enabled'}` : '',
    bedSettings.permissions?.blockReadsOutsideWorkingDirectories !== undefined ? 'blockReadsOutsideWorkingDirectories set' : '',
    bedSettings.sandbox?.network?.strictAllowlist !== true ? 'no strictAllowlist' : '',
    loop !== (a.kind === 'silos') ? `loopback ${loop ? 'allowed' : 'not allowed'}` : '',
  ].filter(Boolean)
  say({
    id: `${id} bed settings`,
    pass: settingsWrong.length === 0,
    detail: settingsWrong.join('; ') || `plugin ${hasPlugin ? 'on' : 'off'}; no read block; strict allowlist${loop ? '; its Silos on loopback' : ''}`,
  })
  const settings = r.confinement?.settings?.sandbox?.filesystem ?? {}
  const tmp = String(r.confinement?.tmpDir ?? '')
  say({
    id: `${id} short TMPDIR in the sandbox`,
    pass: /^\/tmp\/b-[0-9a-f]{8}$/.test(tmp) && (settings.allowWrite ?? []).includes(tmp) && (settings.allowRead ?? []).includes(tmp) && !existsSync(tmp),
    detail: `${tmp} (removed after the run: ${String(!existsSync(tmp))})`,
  })
}

// ── Gates A and B: real model calls ──────────────────────────────────────
function requireTokenOrFail(): boolean {
  if (process.env[TOKEN_VAR]?.trim()) return true
  say({
    id: 'credential',
    pass: false,
    detail: `${TOKEN_VAR} is not set: Gates A and B make real model calls — launch them from a Silos command automation that has it in its env`,
  })
  return false
}

function gateA(): void {
  if (!requireTokenOrFail()) return
  for (const { arm, policy } of SELECTED) {
    const cell = cellId(arm, policy)
    const dir = join(RUNS, `${arm.replace('+', 'plus')}-${policy}`)
    const r = node(
      [
        join(BENCH, 'run.ts'),
        '--probe',
        '--arm',
        arm,
        '--policy',
        policy,
        '--engine',
        'sdk',
        '--probe-model',
        MODEL!,
        '--out',
        dir,
        ...(flag('claude') ? ['--claude', flag('claude')!] : []),
      ],
      2_400_000,
    )
    const f = newestIn(dir, 'probe.json')
    if (!f) {
      say({ id: `${cell}:probe`, pass: false, detail: tail(`${r.stdout ?? ''}${r.stderr ?? ''}`) })
      continue
    }
    const p = readJson(f) as ProbeResult & { plugin?: { method: string } | null; cost?: { usd: number } }
    if (!p.checks.length) say({ id: `${cell}:probe`, pass: false, detail: `${p.status}: ${String(p.error ?? '').slice(0, 300)}` })
    for (const c of p.checks) say({ id: `${cell}:${c.id}${c.expected ? ' (expected real behaviour)' : ''}`, pass: c.pass, detail: c.detail })
    // which unconfirmed path held (design §4, "Not confirmed by reading")
    if (p.plugin) console.log(`INFO  ${cell}: superpowers installed by ${p.plugin.method}`)
    console.log(`INFO  ${cell}: probe $${String(p.cost?.usd ?? '?')}`)
  }
}

function gateB(): void {
  if (!requireTokenOrFail()) return
  for (const { arm, policy } of SELECTED) {
    const { json: r, out } = runArm(
      arm,
      policy,
      'micro-version-flag',
      'sdk',
      ['--model', MODEL!, '--owner-model', MODEL!, ...(flag('claude') ? ['--claude', flag('claude')!] : [])],
      3_600_000,
    )
    if (!r) {
      say({ id: `${cellId(arm, policy)}:run`, pass: false, detail: tail(out) })
      continue
    }
    for (const c of gateBChecks(r)) say(c)
    console.log(`INFO  ${cellId(arm, policy)}: $${String(r.cost?.usd ?? '?')} (cap $${String(r.caps?.usd ?? '?')})`)
  }
}

// ── main ─────────────────────────────────────────────────────────────────
console.log(`Gate ${GATE} → ${RUNS}${MODEL ? ` (model ${MODEL})` : ''}\n`)
if (GATE === '0') gate0()
else if (GATE === 'A') gateA()
else gateB()
const state = benchState(REPO)
const rec: GateRecord = {
  schema: 'bench-method-gate/1',
  gate: GATE,
  green: checks.length > 0 && checks.every((c) => c.pass),
  at: new Date().toISOString(),
  ...state,
  model: MODEL,
  runsDir: RUNS,
  cells: SELECTED.map((c) => cellId(c.arm, c.policy)),
  checks,
}
const dir = join(OUT, 'gates')
mkdirSync(dir, { recursive: true, mode: 0o700 })
const file = join(dir, `gate-${GATE}-${stamp}.json`)
writeText(file, `${JSON.stringify(rec, null, 2)}\n`)
copyFileSync(file, join(dir, `latest-${GATE}.json`))
const failed = checks.filter((c) => !c.pass).length
console.log(`\nGate ${GATE}: ${rec.green ? 'GREEN' : `RED (${failed} failing check${failed === 1 ? '' : 's'})`} → ${file}`)
process.exitCode = rec.green ? 0 : 1
