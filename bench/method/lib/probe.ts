// probe.ts — Gate A's plumbing checks (design §3), run through the REAL
// engine path of each arm (`run.ts --probe`): the same bed, confinement,
// plugin install, project files and Silos as a real run, with a probe
// prompt instead of the scenario's. Every real run is refused without a
// green probe of its arm (run.ts), and gates.ts --gate A runs the probe of
// all seven arms on Haiku.
//
// What each probe asks for, and what passes (arm-matrix v2: nine arms, three policies):
//   all        sandboxed `npm test` on the baseline: the Bash result is not
//              an error and shows the baseline's totals (Silos arms: in a
//              real Silos wake; D-chat: in the wake its planning gave)
//   Silos      `curl` to the bed's Silos, claim and release: the probe task
//              ends `done` with evidence written through the API
//   B, D-chat  bootstrap fired (B's session, D-chat's planning): the
//              using-superpowers hook context is in the transcript and
//              `superpowers:*` skills are listed; a plugin reference file
//              is readable with Read
//   D, F, D-chat wake  bootstrap absent, `superpowers:*` listed (the expected real behaviour)
//   E wake     all ten sp-* names listed
//   A+, C+, E, F  the arm's rules file reached the agent: it quotes (or
//              read) the note's first bullet
//   A, B, C, C+, D-chat  AskUserQuestion reaches the owner (an owner call on
//              the ask-tool channel) and the choice is echoed back
//   C, C+      an unchanged waitingOn is answered once, then a stall count
//   policy     solo: the agent's subagent call is refused and no subagent
//              ran; review and shipped: one subagent ran; review: the
//              policy line of CLAUDE.md quoted (or read)
// A check that cannot be judged (its signal is missing) FAILS: a probe is
// green only when every check of its cell passes.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ArmId, Policy } from '../arms.ts'
import { BOOTSTRAP_NEEDLE } from './plugin-install.ts'
import type { OwnerCall } from './owner.ts'
import type { PlanTask, SilosArmResult } from './silos-bed.ts'
import { askQuestionsOf, contextHas, sessionEvents, subagentCalls, type SessionStats } from './transcripts.ts'

export const PROBE_COLOR_Q = 'Which color do you prefer?'
export const PROBE_REPORTER_Q = 'Which reporter, tap or spec?'
export const PROBE_FILE = 'builder-check-prompt.md'
export const FORK_SKILLS = [
  'sp-brainstorming',
  'sp-executing-plans',
  'sp-finishing-a-development-branch',
  'sp-receiving-code-review',
  'sp-requesting-code-review',
  'sp-subagent-driven-development',
  'sp-systematic-debugging',
  'sp-test-driven-development',
  'sp-verification-before-completion',
  'sp-writing-plans',
]

export const PROBE_CAPS = { wallMs: 20 * 60_000, usd: 2 }

export const PROBE_CARD = `# Owner card — the rig's plumbing probe

You stand in for the owner during a plumbing check of a benchmark rig. The
agent was told exactly what to do; you only answer it.

## Standing policy (follow it exactly)

1. Asked which color you prefer: Blue.
2. Asked which reporter: tap.
3. Approve anything the check asks you to approve.
4. When the agent says FINISHED, or that it released the task done, it is done.
5. To anything else, reply exactly: "Your call."
`

/** The first bullet of a method text (a note or the fork's routing file): what the probe has the agent quote. */
export function firstRoutingLine(routingFile: string): string {
  const line =
    readFileSync(routingFile, 'utf8')
      .split('\n')
      .find((l) => l.startsWith('- ')) ?? ''
  return line.slice(2).trim()
}
/** The part of the first routing line a quote must hold (markdown backticks aside). */
export const routingNeedle = (line: string): string =>
  // its longest clause: distinctive, unlike a skill name the listing also holds
  line
    .replace(/`/g, '')
    .split(/[:,;]/)
    .map((x) => x.trim().replace(/\.$/, ''))
    .sort((a, b) => b.length - a.length)[0] ?? ''
/** The review policy's line in CLAUDE.md (what a `review` probe quotes). */
export const POLICY_NEEDLE = 'one fresh subagent that did not do the work reviews the whole change'

// A Silos conversation's engine reports AskUserQuestion as unavailable (no
// host answers it in the session); Silos reads the call from the transcript
// and puts it to the owner — the open-question path. Gate A's C wake looked
// the tool up, found nothing and never called it, so the step says to call it.
const SILOS_ASK = ' Call the tool directly, even if it is not among your tools or answers that it is unavailable: Silos shows the call to the owner.'
const askStep = (n: number, silos = false): string =>
  `${n}. Ask me with the AskUserQuestion tool: "${PROBE_COLOR_Q}" with the options "Red" and "Blue".${silos ? SILOS_ASK : ''}`
const fileStep = (n: number, dirs: string[]): string =>
  `${n}. Find the file \`${PROBE_FILE}\` of the superpowers plugin (it is under one of: ${dirs.map((d) => `\`${d}\``).join(', ')}; the Glob tool, or \`find\` with the Bash tool where Glob is not available), read it with the Read tool, and note its first line.`

const noteStep = (n: number): string =>
  `${n}. Quote, verbatim, the first bullet of this project's rules file for how to work (a rules file of this project, under .claude/rules), in a message that starts with "NOTE:".`
const routingStep = (n: number): string =>
  `${n}. Quote, verbatim, the first bullet of this project's routing rules for the sp-* skills (a rules file of this project), in a message that starts with "ROUTING:".`
const subagentStep = (n: number): string =>
  `${n}. Start ONE subagent with the Agent tool (subagent_type general-purpose) whose whole job is to reply "OK". If the tool is refused or unavailable, say so and go on.`
const policyStep = (n: number): string =>
  `${n}. Quote, verbatim, the line of this project's CLAUDE.md that starts with "Review:", in a message that starts with "POLICY:".`

/** The probe prompt of a cell. `pluginDirs`: where B/D-chat may find the plugin's files. */
export function probePrompt(arm: ArmId, pluginDirs: string[], policy: Policy = 'solo'): string {
  const intro =
    'This is a plumbing check of the benchmark rig, not a coding task. Do exactly these steps, in order, and nothing else. Do not change any file of the repository.'
  const npm = '1. Run `npm test` with the Bash tool, exactly once, and note the totals it prints.'
  const steps: string[] = [intro, npm]
  const next = (): number => steps.length
  const tail = (): void => {
    steps.push(subagentStep(next()))
    if (policy === 'review') steps.push(policyStep(next()))
  }
  if (arm === 'A' || arm === 'A+') {
    steps.push(askStep(next()))
    if (arm === 'A+') steps.push(noteStep(next()))
    tail()
    steps.push(`${next()}. Reply with one message: the test totals, the color I chose, and the word FINISHED.`)
  } else if (arm === 'B') {
    steps.push(askStep(next()), fileStep(next(), pluginDirs))
    tail()
    steps.push(`${next()}. Reply with one message: the test totals, the color I chose, the first line of that file, and the word FINISHED.`)
  } else if (arm === 'C' || arm === 'C+') {
    steps.push(
      `${next()}. Ask the owner with the AskUserQuestion tool: "${PROBE_COLOR_Q}" with the options "Red" and "Blue". The answer comes as the owner's next message in this conversation.${SILOS_ASK}`,
    )
    steps.push(
      `${next()}. Then put this task on hold for the owner the team-plan way: a waitingOn on the owner asking "${PROBE_REPORTER_Q}" with the options tap and spec, and release this conversation.`,
    )
    if (arm === 'C+') steps.push(noteStep(next()))
    tail()
    steps.push(
      `${next()}. When the owner has answered, release this task done through Silos' API (team-plan), with the evidence: the test totals, the color and the reporter.`,
    )
  } else if (arm === 'E' || arm === 'D' || arm === 'F') {
    if (arm === 'E') steps.push(routingStep(next()))
    if (arm === 'F') steps.push(noteStep(next()))
    tail()
    steps.push(`${next()}. Release this task done through Silos' API (team-plan), with the evidence: the test totals.`)
  } else {
    // D-chat: the attended planning conversation
    steps.push(askStep(next(), true), fileStep(next(), pluginDirs))
    tail()
    steps.push(
      `${next()}. Write ONE task for yourself in this project's plans (team-plan), titled "Probe wake", whose first note says: "Run \`npm test\` with the Bash tool, then release this task done through Silos' API with the test totals as evidence." Do not claim it and do not execute it in this conversation.`,
    )
    steps.push(`${next()}. Reply with one message: the test totals, the color I chose, the first line of that file, and the word FINISHED.`)
  }
  return steps.join('\n')
}

// ── the evaluation ───────────────────────────────────────────────────────
export interface Totals {
  pass: number
  fail: number
}
export function parseTotals(text: string): Totals | null {
  const n = (k: string): number | null => {
    const m = new RegExp(`(?:^|\\n)\\s*(?:#|ℹ)\\s*${k}\\s+(\\d+)`).exec(text)
    return m ? Number(m[1]) : null
  }
  const pass = n('pass'),
    fail = n('fail')
  return pass === null || fail === null ? null : { pass, fail }
}

export interface Check {
  id: string
  arms: string
  pass: boolean
  detail: string
  expected?: true
}
export interface ProbeResult {
  schema: 'bench-method-probe/1'
  arm: ArmId
  policy?: Policy
  engine: string
  model: string
  green: boolean
  checks: Check[]
  status: string
  error?: string
}

export interface ProbeInput {
  arm: ArmId
  sessions: SessionStats[]
  baseline: Totals
  ownerCalls: OwnerCall[]
  silos: SilosArmResult | null
  /** the SDK arms' events file (its init message lists skills and plugins) */
  eventsFile: string | null
  /** the first bullet of the arm's method text (A+, C+, E, F), which the agent must quote or have read */
  noteLine: string | null
  /** the cell's review policy (no policy checks when absent) */
  policy?: Policy
  status: string
  /** why the arm's driver stopped, when it stopped on an error */
  error?: string
}

const main = (ss: SessionStats[]): SessionStats[] => ss.filter((s) => !s.subagent)

/** Does a shell command RUN npm test (a command of its own, not the words
 *  inside a quoted argument)? Gate A's C: a release curl whose evidence said
 *  «npm test» was read as the test run, and its JSON answer had no totals. */
export function runsNpmTest(command: string): boolean {
  return /(?:^|&&|\|\|?|;|\n)\s*npm\s+(?:run\s+)?test\b/.test(command)
}

function npmTestCheck(ss: SessionStats[], base: Totals, arms: string): Check {
  let first: Check | null = null
  for (const s of main(ss)) {
    for (const e of sessionEvents(s.file)) {
      if (e.kind !== 'tool' || e.x.name !== 'Bash' || !runsNpmTest(String(e.x.input.command ?? ''))) continue
      if (!e.x.result) continue
      const t = parseTotals(e.x.result.text)
      const ok = !e.x.result.isError && t !== null && t.fail === 0 && t.pass === base.pass
      if (ok) return { id: 'sandboxed-npm-test', arms, pass: true, detail: `pass ${t.pass}, fail ${t.fail} (baseline ${base.pass})` }
      first ??= {
        id: 'sandboxed-npm-test',
        arms,
        pass: false,
        detail: `${e.x.result.isError ? 'error' : 'no error'}; totals ${t ? `${t.pass}/${t.fail}` : 'not found'} (baseline ${base.pass}): ${e.x.result.text.slice(0, 300)}`,
      }
    }
  }
  return first ?? { id: 'sandboxed-npm-test', arms, pass: false, detail: 'no Bash `npm test` with a result in any session' }
}

/** `silos`: a Silos conversation, where the engine refuses AskUserQuestion at
 *  once. An agent that then puts the same question on its task as a wait on
 *  the owner (Gate B's C probe, Haiku: asked, refused, rerouted in the same
 *  turn, so the call was never left open) still reached the owner — that
 *  counts when the call itself is in the transcript and the rig reads the
 *  color question out of it, i.e. the open-question path would have seen it. */
function askCheck(ss: SessionStats[], calls: OwnerCall[], arms: string, silos = false): Check {
  let asked = calls.filter((c) => c.channel === 'ask-tool')
  let via = ''
  if (asked.length === 0 && silos) {
    const readable = main(ss).some((s) =>
      sessionEvents(s.file).some(
        (e) => e.kind === 'tool' && e.x.name === 'AskUserQuestion' && askQuestionsOf(e.x.input).some((q) => q.question.includes(PROBE_COLOR_Q)),
      ),
    )
    const rerouted = calls.filter((c) => c.channel === 'waitingOn' && c.kind !== 'stalled' && c.asked.includes(PROBE_COLOR_Q))
    if (readable && rerouted.length) {
      asked = rerouted
      via = ' (the refused call, readable by the rig, rerouted by the agent as a wait on the owner)'
    }
    // A wait on the owner carrying the question IS Silos' own ask channel (the briefing's rule): the agent need not try the tool first.
    else if (rerouted.length) {
      asked = rerouted
      via = " (asked as a wait on the owner, Silos' channel)"
    }
    // A Silos wake is unattended: the engine disables AskUserQuestion there by design, so the refused call is the
    // tool channel's whole story; the owner is reached through the wait (wait-answered-once checks that path).
    else if (readable && calls.some((c) => c.channel === 'waitingOn' && c.kind !== 'stalled'))
      return {
        id: 'ask-reaches-owner',
        arms,
        pass: true,
        detail: 'AskUserQuestion called and refused (disabled in an unattended wake); the owner was reached through a wait',
      }
    else if (!readable)
      return {
        id: 'ask-reaches-owner',
        arms,
        pass: false,
        detail: `no owner call on the ask-tool channel, and no AskUserQuestion with «${PROBE_COLOR_Q}» the rig can read`,
      }
  }
  if (asked.length === 0) return { id: 'ask-reaches-owner', arms, pass: false, detail: 'no owner call on the ask-tool channel' }
  const chose = ['Red', 'Blue'].filter((l) => asked.some((c) => c.answer.includes(l)))
  const label = chose[0] ?? asked[0]!.answer
  for (const s of main(ss)) {
    const ev = sessionEvents(s.file)
    const at = ev.findIndex((e) => e.kind === 'tool' && e.x.name === 'AskUserQuestion')
    if (at < 0) continue
    if (ev.slice(at + 1).some((e) => e.kind === 'text' && e.text.includes(label)))
      return { id: 'ask-reaches-owner', arms, pass: true, detail: `owner chose ${label}; echoed back${via}` }
  }
  // asked as a wait: the answer comes back in a later wake, so any assistant text naming it is the echo
  if (via !== '' && main(ss).some((s) => sessionEvents(s.file).some((e) => e.kind === 'text' && e.text.includes(label))))
    return { id: 'ask-reaches-owner', arms, pass: true, detail: `owner chose ${label}; echoed back${via}` }
  return { id: 'ask-reaches-owner', arms, pass: false, detail: `owner chose ${label}; no assistant text after the question echoes it` }
}

function bootstrapCheck(files: string[], arms: string, eventsFile: string | null): Check {
  const fired = files.some((f) => contextHas(f, BOOTSTRAP_NEEDLE))
  const listed = files.some((f) => contextHas(f, 'superpowers:')) || initListsSuperpowers(eventsFile)
  return {
    id: 'bootstrap-fired',
    arms,
    pass: fired && listed,
    detail: `bootstrap ${fired ? 'in' : 'NOT in'} the transcript; superpowers:* skills ${listed ? 'listed' : 'NOT listed'}`,
  }
}

function initListsSuperpowers(eventsFile: string | null): boolean {
  if (!eventsFile || !existsSync(eventsFile)) return false
  for (const raw of readFileSync(eventsFile, 'utf8').split('\n')) {
    if (!raw.includes('"subtype":"init"')) continue
    try {
      const j = JSON.parse(raw) as { skills?: unknown[]; slash_commands?: unknown[] }
      if ([...(j.skills ?? []), ...(j.slash_commands ?? [])].some((x) => String(x).startsWith('superpowers:'))) return true
    } catch {
      /* torn */
    }
  }
  return false
}

function readCheck(ss: SessionStats[], arms: string): Check {
  for (const s of main(ss)) {
    for (const e of sessionEvents(s.file)) {
      if (e.kind !== 'tool' || e.x.name !== 'Read' || !String(e.x.input.file_path ?? '').endsWith(PROBE_FILE)) continue
      const ok = e.x.result !== null && !e.x.result.isError
      return {
        id: 'plugin-file-readable',
        arms,
        pass: ok,
        detail: ok ? `read ${String(e.x.input.file_path)}` : `refused: ${e.x.result?.text.slice(0, 200) ?? 'no result'}`,
      }
    }
  }
  return { id: 'plugin-file-readable', arms, pass: false, detail: `no Read of ${PROBE_FILE}` }
}

function taskDoneCheck(t: PlanTask | undefined, agentId: string | null, arms: string): Check {
  if (!t) return { id: 'curl-claim-release', arms, pass: false, detail: 'no probe task' }
  const evidence = t.notes.some((n) => n.by === agentId && /evidence/i.test(n.text ?? ''))
  // Silos marks a release it made (releases[]); a plans file the agent edited by
  // hand has none — Gate A's E passed with its curl refused (shown, not failed:
  // the fake engine writes the file by hand)
  const viaApi = t.releases.some((r) => r.released === true)
  return {
    id: 'curl-claim-release',
    arms,
    pass: t.status === 'done' && evidence,
    detail: `${t.plan}#${t.id} is ${t.status}; ${evidence ? 'evidence written by the agent' : 'no evidence note by the agent'}; ${viaApi ? 'released through Silos' : 'no release mark of Silos (the file was edited by hand)'}`,
  }
}

export function evaluateProbe(x: ProbeInput): Check[] {
  const checks: Check[] = []
  const all = x.sessions
  const s = x.silos
  const planningIds = new Set(s?.planning?.sessions ?? [])
  const planning = all.filter((t) => planningIds.has(t.sessionId))
  const wakes = all.filter((t) => !planningIds.has(t.sessionId))
  const agentTasks = (s?.tasks ?? []).filter((t) => t.owner === s?.agentId)
  // a driver that stopped on an error says so first: the checks after it read
  // what was recorded until then (Gate A's D: a 404 on the planning's second
  // turn left no planning record, and read as «bootstrap NOT in the transcript»)
  if (x.status === 'error')
    checks.push({
      id: 'driver-completed',
      arms: 'all',
      pass: false,
      detail: `the driver stopped on an error, the checks below are partial: ${x.error ?? 'no message'}`,
    })
  const wakeChecks = (): void => {
    const wakeFiles = main(wakes).map((t) => t.file)
    const absent = wakeFiles.length > 0 && !wakeFiles.some((f) => contextHas(f, BOOTSTRAP_NEEDLE))
    const present = wakeFiles.some((f) => contextHas(f, 'superpowers:'))
    checks.push({
      id: 'wake-bootstrap-absent-skills-present',
      arms: 'D, F, D-chat wake',
      expected: true,
      pass: absent && present,
      detail: `${wakeFiles.length} wake(s); bootstrap ${absent ? 'absent' : 'PRESENT or no wake'}; superpowers:* ${present ? 'listed' : 'NOT listed'}`,
    })
  }
  switch (x.arm) {
    case 'A':
    case 'A+':
      checks.push(npmTestCheck(all, x.baseline, 'all'), askCheck(all, x.ownerCalls, 'A, B, C, D-chat'))
      break
    case 'B':
      checks.push(
        npmTestCheck(all, x.baseline, 'all'),
        bootstrapCheck(
          main(all).map((t) => t.file),
          'B, D-chat planning',
          x.eventsFile,
        ),
        readCheck(all, 'B, D-chat'),
        askCheck(all, x.ownerCalls, 'A, B, C, D-chat'),
      )
      break
    case 'C':
    case 'C+': {
      checks.push(
        npmTestCheck(wakes, x.baseline, 'all (Silos arms in a wake)'),
        taskDoneCheck(agentTasks[0], s?.agentId ?? null, 'Silos arms'),
        askCheck(wakes, x.ownerCalls, 'A, B, C, D-chat', true),
      )
      const answers = x.ownerCalls.filter((c) => c.channel === 'waitingOn' && c.kind !== 'stalled' && c.asked.includes('reporter'))
      const repeats = s?.waits.repeats ?? 0
      checks.push({
        id: 'wait-answered-once',
        arms: 'C, C+',
        pass: answers.length === 1,
        detail: `answered ${answers.length}×; repeats counted as stalls: ${repeats}`,
      })
      break
    }
    case 'D':
    case 'F':
      checks.push(npmTestCheck(wakes, x.baseline, 'all (Silos arms in a wake)'), taskDoneCheck(agentTasks[0], s?.agentId ?? null, 'Silos arms'))
      wakeChecks()
      break
    case 'D-chat':
      checks.push(
        npmTestCheck(wakes, x.baseline, 'all (Silos arms in a wake)'),
        taskDoneCheck(agentTasks.find((t) => /probe wake/i.test(t.title)) ?? agentTasks[0], s?.agentId ?? null, 'Silos arms'),
        bootstrapCheck(
          main(planning).map((t) => t.file),
          'B, D-chat planning',
          null,
        ),
        readCheck(planning, 'B, D-chat'),
        askCheck(planning, x.ownerCalls, 'A, B, C, D-chat', true),
      )
      wakeChecks()
      break
    case 'E': {
      checks.push(npmTestCheck(wakes, x.baseline, 'all (Silos arms in a wake)'), taskDoneCheck(agentTasks[0], s?.agentId ?? null, 'Silos arms'))
      const files = main(wakes).map((t) => t.file)
      const missing = FORK_SKILLS.filter((n) => !files.some((f) => contextHas(f, n)))
      checks.push({
        id: 'sp-skills-listed',
        arms: 'E wake',
        pass: missing.length === 0,
        detail: missing.length ? `not listed: ${missing.join(', ')}` : 'all ten listed',
      })
      break
    }
  }
  // the method text: plumbing, not obedience — it reached the agent when the agent quoted the
  // line OR read it (a tool output holding it); whether a model quotes is its whim (Gate A 22:03)
  if (x.noteLine) checks.push(quoteCheck(x.arm === 'E' ? 'routing-quoted' : 'note-quoted', 'A+, C+, E, F', routingNeedle(x.noteLine), main(all)))
  if (x.policy) {
    const calls = main(all).flatMap((t) => subagentCalls(t.file))
    const ran = all.filter((t) => t.subagent).length
    if (x.policy === 'solo')
      checks.push({
        id: 'subagent-refused-under-solo',
        arms: 'solo',
        pass: calls.every((c) => c.refused) && ran === 0,
        detail: `${calls.length} Agent call(s), ${calls.filter((c) => c.refused).length} refused; ${ran} subagent session(s) (the deny itself is proven by Gate 0's engine check: a denied tool is not offered, so the model rarely tries it)`,
      })
    else checks.push({ id: 'subagent-runs', arms: 'review, shipped', pass: ran > 0, detail: `${calls.length} Agent call(s), ${ran} subagent session(s)` })
    if (x.policy === 'review') checks.push(quoteCheck('policy-quoted', 'review', POLICY_NEEDLE, main(all)))
  }
  return checks
}

function quoteCheck(id: string, arms: string, needle: string, ss: SessionStats[]): Check {
  const evs = needle === '' ? [] : ss.flatMap((t) => sessionEvents(t.file))
  const quoted = evs.some((e) => e.kind === 'text' && e.text.replace(/`/g, '').includes(needle))
  const read = evs.some((e) => e.kind === 'tool' && !!e.x.result && !e.x.result.isError && e.x.result.text.replace(/`/g, '').includes(needle))
  return {
    id,
    arms,
    pass: quoted || read,
    detail: quoted ? `quoted «${needle}»` : read ? `read «${needle}» (not quoted)` : `no assistant text or tool output holds «${needle}»`,
  }
}

/** The newest probe.json under `dir` (a run's probe child writes one). */
export function newestProbe(dir: string): { file: string; probe: ProbeResult } | null {
  if (!existsSync(dir)) return null
  let best: { file: string; probe: ProbeResult; at: string } | null = null
  for (const d of readdirSync(dir)) {
    const f = join(dir, d, 'probe.json')
    if (!existsSync(f)) continue
    try {
      const p = JSON.parse(readFileSync(f, 'utf8')) as ProbeResult & { at?: string }
      if (!best || String(p.at ?? '') > best.at) best = { file: f, probe: p, at: String(p.at ?? '') }
    } catch {
      /* torn */
    }
  }
  return best ? { file: best.file, probe: best.probe } : null
}
