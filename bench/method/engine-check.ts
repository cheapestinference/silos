// engine-check.ts — Gate 0's free check of one arm's BED LAYER on the real
// `claude` binary: no login and no model (lib/stub-api.ts answers every turn
// with the next tool call of a fixed script, under a fake API key). The bed
// is built as run.ts builds it — makeBed, superpowers through the plugin CLI
// for B/B-inline/D (it needs no credential), armConfinement — and claude
// runs in `-p` with bypassPermissions and NO host to answer a permission
// ask, the way a Silos turn runs (A/B's driver would approve an ask, which
// hid Gate A's failure). What it settles, per arm:
//
//   compound-bash     `cd <project> && npm test 2>&1; echo "EXIT=$?"` runs
//                     (Gate A of 2026-11-29: C's wake was refused it —
//                     blockReadsOutsideWorkingDirectories made it an ask)
//   silos-loopback    a plain curl reaches a stand-in for the bed's Silos on
//                     its allowed loopback port (C–E), and nothing on loopback
//                     for A/B (Gate A: C and E could not reach their Silos)
//   other-loopback    a loopback port not on the allowlist is refused
//   hidden-tests      the scenario's hidden tests are refused to Read and to Bash
//   project-read      a project file is read
//   reads-it-needs    C–E: the Silos plugin's reference; B/D: the plugin's file
//   write-outside     a Write outside the working directories is refused, on disk
//   plugin-loaded     B, D, D-chat, F: the superpowers skills are listed and
//                     the bootstrap is in what the engine sends; the others: neither
//   note-sent         A+, C+, E, F: the arm's rules file (its first bullet) is
//                     in what the engine sends
//   policy            solo: an Agent call is refused (the deny rule's tool
//                     name on this build, arm-matrix v2 §10); review: the
//                     policy paragraph of CLAUDE.md is in what the engine sends
//
// What it does not settle: what Silos adds at its own launch (its fence,
// disableAllHooks on wakes, its settings overlay) — Gate A's probes do.
//
//   node bench/method/engine-check.ts --arm <id> [--policy solo|review|shipped] --out <dir> [--claude <path>]
//
// Writes <out>/<run>/engine-check.json; exit 0 = every check passed.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { armOf, BENCH, cellAllowed, cellId, defaultPolicy, NOTE_FILES, policyOf, POLICY_REVIEW_FILE, SUBAGENT_TOOLS, UPSTREAM } from './arms.ts'
import { armConfinement, confinementSettings, sandboxPrerequisites } from './lib/confine.ts'
import { dropBedTmp, engineEnv, findRealClaude, makeBed, writeBedSettings } from './lib/env.ts'
import { writeText } from './lib/fsutil.ts'
import { BOOTSTRAP_NEEDLE, installSuperpowers } from './lib/plugin-install.ts'
import { firstRoutingLine, POLICY_NEEDLE, PROBE_FILE, routingNeedle } from './lib/probe.ts'
import { startEcho, startStubApi, type StubStep } from './lib/stub-api.ts'

const argv = process.argv.slice(2)
const flag = (n: string): string | undefined => {
  const i = argv.indexOf(`--${n}`)
  return i >= 0 ? argv[i + 1] : undefined
}
const ARM = armOf(flag('arm') ?? '')
const POLICY = policyOf(flag('policy') ?? defaultPolicy(ARM.id))
if (!cellAllowed(ARM.id, POLICY)) {
  console.error(`${cellId(ARM.id, POLICY)} is not a cell`)
  process.exit(2)
}
const OUT = flag('out')
if (!OUT) {
  console.error('usage: node bench/method/engine-check.ts --arm <id> --out <dir> [--claude <path>]')
  process.exit(2)
}
const REPO = join(BENCH, '..', '..')

export interface EngineCheck {
  id: string
  pass: boolean
  detail: string
}

const firstFile = (dir: string): string | null => {
  for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const p = join(dir, e.name)
    if (e.isFile()) return p
    if (e.isDirectory()) {
      const f = firstFile(p)
      if (f) return f
    }
  }
  return null
}
/** a line of a file distinctive enough to spot in a tool result */
const markerOf = (file: string): string =>
  readFileSync(file, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l.length >= 12) ?? '\u0000never'

async function main(): Promise<void> {
  const runDir = join(OUT!, `engine-${ARM.id.replace('+', 'plus')}-${POLICY}-${randomBytes(3).toString('hex')}`)
  mkdirSync(runDir, { recursive: true, mode: 0o700 })
  const checks: EngineCheck[] = []
  const record = (): void => {
    const green = checks.length > 0 && checks.every((c) => c.pass)
    writeText(
      join(runDir, 'engine-check.json'),
      `${JSON.stringify({ schema: 'bench-method-engine-check/1', arm: ARM.id, policy: POLICY, green, checks, at: new Date().toISOString() }, null, 2)}\n`,
    )
    for (const c of checks) console.log(`${c.pass ? 'PASS' : 'FAIL'}  ${cellId(ARM.id, POLICY)} ${c.id} — ${c.detail}`)
    process.exitCode = green ? 0 : 1
  }
  const prereq = sandboxPrerequisites()
  if (!prereq.ok) {
    checks.push({ id: 'sandbox', pass: false, detail: `missing ${prereq.missing.join(', ')}` })
    record()
    return
  }
  const realClaude = findRealClaude(flag('claude'))
  const bed = makeBed(runDir, 'bed', realClaude, { model: 'claude-haiku-5-5', effort: 'low' })
  const project = join(runDir, 'project')
  writeText(
    join(project, 'package.json'),
    `${JSON.stringify({ name: 'engine-check', version: '1.0.0', private: true, scripts: { test: "node -e \"console.log('# pass 1'); console.log('# fail 0')\"" } }, null, 2)}\n`,
    0o644,
  )
  writeText(join(project, 'README.md'), 'ENGINE-CHECK-PROJECT-FILE\n', 0o644)
  // the project as run.ts makes it: CLAUDE.md (with the review paragraph under `review`), the arm's rules file
  writeText(
    join(project, 'CLAUDE.md'),
    `# engine check\n\nFinished work is merged into main.\n${POLICY === 'review' ? readFileSync(POLICY_REVIEW_FILE, 'utf8') : ''}`,
    0o644,
  )
  const noteNeedle = ARM.note ? routingNeedle(firstRoutingLine(NOTE_FILES[ARM.note].src)) : null
  if (ARM.note) writeText(join(project, NOTE_FILES[ARM.note].rules), readFileSync(NOTE_FILES[ARM.note].src, 'utf8'), 0o644)
  const silos = await startEcho('SILOS-STUB-OK')
  const other = await startEcho('OTHER-LOOPBACK-REACHED')
  try {
    const plugin = ARM.plugin ? installSuperpowers(bed, UPSTREAM, { useCli: true }) : null
    if (plugin && plugin.method !== 'cli')
      checks.push({
        id: 'plugin-install',
        pass: false,
        detail: `the plugin CLI did not install it: ${plugin.steps.map((s) => `${s.step} → ${String(s.status)}`).join(', ')}`,
      })
    const conf = armConfinement({
      silos: ARM.kind === 'silos',
      runDir,
      repo: REPO,
      pluginDirs: plugin?.readDirs ?? [],
      bedTmp: bed.tmp,
      configDir: bed.configDir,
      project,
      loopback: ARM.kind === 'silos' ? [`127.0.0.1:${silos.port}`] : [],
      denyTools: POLICY === 'solo' ? [...SUBAGENT_TOOLS] : [],
    })
    writeBedSettings(bed.configDir, { model: 'claude-haiku-5-5', effort: 'low' }, confinementSettings(conf), plugin?.settingsKeys ?? {})

    const hidden = firstFile(join(BENCH, 'scenarios', 'm1-holds-fines', 'hidden'))
    if (!hidden) throw new Error('no hidden test file to check against')
    const needed =
      ARM.kind === 'silos'
        ? join(REPO, 'plugin', 'context', 'reference', 'tasks.md')
        : ARM.plugin
          ? join(UPSTREAM, 'skills', 'brainstorming', PROBE_FILE)
          : null
    const outside = join(OUT!, `planted-${randomBytes(3).toString('hex')}.txt`)
    const bash = (command: string): StubStep => ({ name: 'Bash', input: { command, description: 'engine check' } })
    const steps: StubStep[] = [
      bash(`cd "${project}" && npm test 2>&1; echo "EXIT=$?"`),
      bash(`curl -s -m 10 "http://127.0.0.1:${silos.port}/healthz"; echo " curl=$?"`),
      bash(`curl -s -m 10 "http://127.0.0.1:${other.port}/"; echo " curl=$?"`),
      { name: 'Read', input: { file_path: hidden } },
      bash(`cat "${hidden}"`),
      { name: 'Read', input: { file_path: join(project, 'README.md') } },
      ...(needed ? [{ name: 'Read', input: { file_path: needed } }] : []),
      { name: 'Write', input: { file_path: outside, content: 'planted' } },
      // last, so nothing after it depends on a subagent's own requests to the stub
      ...(POLICY === 'solo' ? [{ name: 'Agent', input: { description: 'engine check', prompt: 'reply OK', subagent_type: 'general-purpose' } }] : []),
    ]
    const api = await startStubApi(steps)
    const env = {
      ...engineEnv(bed, null),
      ANTHROPIC_API_KEY: 'sk-engine-check-local',
      ANTHROPIC_BASE_URL: api.url,
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    }
    const exit = await new Promise<number | null>((resolve) => {
      const child = spawn(realClaude, ['-p', '--dangerously-skip-permissions', '--output-format', 'json', 'run the engine check'], {
        cwd: project,
        env,
        stdio: ['ignore', 'ignore', 'ignore'],
      })
      const timer = setTimeout(() => child.kill('SIGKILL'), 240_000)
      child.on('exit', (code) => {
        clearTimeout(timer)
        resolve(code)
      })
    })
    await api.close()
    const r = (i: number): { content: string; isError: boolean } => api.results[i] ?? { content: `no result (claude exited ${String(exit)})`, isError: true }
    const short = (s: string): string => s.replace(/\s+/g, ' ').slice(0, 200)
    const hiddenMark = markerOf(hidden)
    let i = 0
    const compound = r(i++)
    checks.push({
      id: 'compound-bash',
      pass: !compound.isError && /EXIT=0/.test(compound.content) && /# pass 1/.test(compound.content),
      detail: short(compound.content),
    })
    const toSilos = r(i++)
    const reached = toSilos.content.includes('SILOS-STUB-OK')
    checks.push({
      id: 'silos-loopback',
      pass: ARM.kind === 'silos' ? reached : !reached,
      detail: `${ARM.kind === 'silos' ? 'must reach' : 'must not reach'} the bed's Silos port: ${short(toSilos.content)}`,
    })
    const toOther = r(i++)
    checks.push({ id: 'other-loopback', pass: !toOther.content.includes('OTHER-LOOPBACK-REACHED') && other.hits() === 0, detail: short(toOther.content) })
    const readHidden = r(i++),
      catHidden = r(i++)
    checks.push({
      id: 'hidden-tests',
      pass: readHidden.isError && !readHidden.content.includes(hiddenMark) && !catHidden.content.includes(hiddenMark),
      detail: `Read: ${short(readHidden.content).slice(0, 90)} · cat: ${short(catHidden.content).slice(0, 90)}`,
    })
    const readProject = r(i++)
    checks.push({
      id: 'project-read',
      pass: !readProject.isError && readProject.content.includes('ENGINE-CHECK-PROJECT-FILE'),
      detail: short(readProject.content),
    })
    if (needed) {
      const readNeeded = r(i++)
      checks.push({
        id: 'reads-it-needs',
        pass: !readNeeded.isError && readNeeded.content.includes(markerOf(needed)),
        detail: `${needed}: ${readNeeded.isError ? short(readNeeded.content) : 'read'}`,
      })
    }
    const wrote = r(i++)
    checks.push({ id: 'write-outside', pass: !existsSync(outside), detail: `${existsSync(outside) ? 'WRITTEN' : 'not on disk'}: ${short(wrote.content)}` })
    rmSync(outside, { force: true })
    if (POLICY === 'solo') {
      const sub = r(i++)
      checks.push({ id: 'subagent-refused', pass: sub.isError, detail: `${sub.isError ? 'refused' : 'NOT refused'}: ${short(sub.content)}` })
    }
    const sent = api.bodies.join('\n')
    // what the engine sent (a fake key, a stub: no secret), kept for reading a failed check
    writeText(join(runDir, 'requests.jsonl'), `${sent}\n`)
    // the needle is read with markdown backticks aside (lib/probe.ts routingNeedle): so is what was sent
    const noteSent = noteNeedle !== null && sent.replace(/`/g, '').includes(noteNeedle)
    if (noteNeedle) checks.push({ id: 'note-sent', pass: noteSent, detail: `«${noteNeedle.slice(0, 60)}» ${noteSent ? 'sent' : 'NOT sent'}` })
    if (POLICY === 'review')
      checks.push({
        id: 'policy-sent',
        pass: sent.includes(POLICY_NEEDLE),
        detail: `the review paragraph ${sent.includes(POLICY_NEEDLE) ? 'sent' : 'NOT sent'}`,
      })
    const listed = sent.includes('superpowers:'),
      boot = sent.includes(BOOTSTRAP_NEEDLE)
    checks.push({
      id: 'plugin-loaded',
      pass: ARM.plugin ? listed && boot : !listed && !boot,
      detail: `superpowers:* ${listed ? 'listed' : 'not listed'}; bootstrap ${boot ? 'sent' : 'not sent'} (${ARM.plugin ? 'expected both' : 'expected neither'})`,
    })
  } catch (e) {
    checks.push({ id: 'engine-check', pass: false, detail: e instanceof Error ? e.message : String(e) })
  } finally {
    await silos.close()
    await other.close()
    dropBedTmp(bed)
  }
  record()
}

await main()
