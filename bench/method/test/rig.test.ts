// rig.test.ts — the rig's own rules, pure code (no model, no server; the python grader runs python3):
//   node --test bench/method/test/rig.test.ts
// Each test names the stage-0 audit finding or the design §4 item it holds.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ARMS, cellAllowed, CELLS, defaultPolicy, FORK, NOTE_FILES, ownerAddendum, ROUTING_FILE } from '../arms.ts'
import { pairedDelta } from '../lib/contrasts.ts'
import { conductApproval, conductHash, conductHeld, conductInForce, conductManifestOf, controlSides, sideRunArgs } from '../lib/conduct.ts'
import { listFiles } from '../lib/fsutil.ts'
import {
  blockOrder,
  controlEntries,
  controlRows,
  controlTable,
  mainEntries,
  matrixExit,
  measuresOf,
  pilotEntries,
  pilotFindings,
  readBar,
  resumeState,
  spent,
} from '../lib/matrix.ts'
import { factLedger } from '../lib/owner.ts'
import { confinementFor, confinementSettings, spineDenies, toolGuard } from '../lib/confine.ts'
import { dropBedTmp, shortTmp, SOCKET_PATH_MAX, socketPathFits, type Bed } from '../lib/env.ts'
import { FakeTranscript } from '../lib/fake.ts'
import { gateBChecks, stage0Allowed } from '../lib/gate-checks.ts'
import { gradeHidden, gradeTwoScores, type Grade } from '../lib/grade.ts'
import { settingsInstall, PLUGIN_ID } from '../lib/plugin-install.ts'
import { evaluateProbe, FORK_SKILLS, firstRoutingLine, parseTotals, routingNeedle, runsNpmTest } from '../lib/probe.ts'
import { ARG_BUDGET, estimateSandbox, literalDir, withinBudget } from '../lib/sandbox-mounts.ts'
import { answeredWait, bedTranscriptsRoot, depsMet, finished, judgeWaits, newWaitBook, WAITS_PER_TASK_MAX, type PlanTask } from '../lib/silos-bed.ts'
import { blockedCheckRuns, loadScenario, passOf, type RunMeasures } from '../lib/scenario.ts'
import { bashCommands, mungePath, openAsk, runTranscripts, testsBeforeCode } from '../lib/transcripts.ts'
import { firedIn, namesSkill, triggerRows, type TriggerRow, type TriggerRun, type TriggerSkill } from '../lib/triggers.ts'

const scratch = (): string => mkdtempSync(join(tmpdir(), 'bench-rig-test-'))
const task = (id: string, over: Partial<PlanTask> = {}): PlanTask => ({
  plan: 'p',
  key: `k/${id}`,
  id,
  title: id,
  owner: 'builder',
  status: 'pending',
  dependsOn: [],
  waitingOn: null,
  notes: [],
  conversations: [],
  releases: [],
  ...over,
})

// ── audit 1: the sandbox's sockets fit under the short TMPDIR ────────────
test('a socket the sandbox creates under the short TMPDIR stays under the kernel limit; the old bed path did not', () => {
  const t = shortTmp()
  try {
    assert.match(t, /^\/tmp\/b-[0-9a-f]{8}$/)
    assert.equal(statSync(t).mode & 0o777, 0o700)
    // the longest socket path the probe would see: TMPDIR + a per-user dir + a generated name
    const sock = join(t, `claude-${process.getuid?.() ?? 1000}`, `sandbox-bridge-${'f'.repeat(32)}.sock`)
    assert.ok(Buffer.byteLength(sock) <= SOCKET_PATH_MAX, `${sock} is ${Buffer.byteLength(sock)} bytes`)
    assert.ok(socketPathFits(t))
    // the stage-0 bed tmp: ~104 characters before the socket's own name
    const old = '/home/user/.silos/agent-state/silos/bench/runs/stage0-2026-11-28/20261128-101500-C-m1-holds-fines-0122ee/bed/tmp'
    assert.ok(!socketPathFits(old))
  } finally {
    dropBedTmp({ tmp: t } as Bed)
  }
  assert.ok(!existsSync(t))
})

test('the confinement adds the short TMPDIR to the sandbox reads and writes, holds plugin dirs read-only, and nothing else of the home', () => {
  const run = scratch()
  const t = shortTmp()
  try {
    const plugins = join(run, 'bed', 'home', '.claude', 'plugins')
    mkdirSync(plugins, { recursive: true })
    const settingsFile = join(run, 'bed', 'home', '.claude', 'settings.json')
    const c = confinementFor(run, [plugins], ['127.0.0.1:41000'], [t], [settingsFile])
    const s = confinementSettings(c) as {
      sandbox: {
        filesystem: { allowRead: string[]; allowWrite: string[]; denyRead: string[]; denyWrite: string[] }
        network: { allowedDomains: string[] }
        allowUnsandboxedCommands: boolean
        failIfUnavailable: boolean
      }
    }
    assert.deepEqual(s.sandbox.filesystem.allowWrite, [c.runDir, t])
    assert.ok(s.sandbox.filesystem.allowRead.includes(t))
    assert.ok(s.sandbox.filesystem.denyRead.includes(c.realHome))
    assert.ok(s.sandbox.filesystem.denyWrite.includes(c.readOnly[0]!))
    assert.deepEqual(s.sandbox.network.allowedDomains, ['registry.npmjs.org', '127.0.0.1:41000'])
    assert.equal(s.sandbox.allowUnsandboxedCommands, false)
    assert.equal(s.sandbox.failIfUnavailable, true)
    // the file tools: not the tmp dir, not a plugin file for writing, not the bed's settings
    assert.equal(toolGuard(c, run, 'Read', { file_path: join(t, 'x') }).allow, false)
    assert.equal(toolGuard(c, run, 'Read', { file_path: join(plugins, 'SKILL.md') }).allow, true)
    assert.equal(toolGuard(c, run, 'Write', { file_path: join(plugins, 'SKILL.md') }).allow, false)
    assert.equal(toolGuard(c, run, 'Edit', { file_path: settingsFile }).allow, false)
    assert.equal(toolGuard(c, run, 'Write', { file_path: join(run, 'project', 'a.ts') }).allow, true)
    assert.throws(() => confinementFor(run, [], [], ['/home/user/tmp']))
  } finally {
    dropBedTmp({ tmp: t } as Bed)
  }
})

// ── Gate A 2026-11-29, arm C: no rule of the bed may turn a Bash command into an ask ──
test('the file tools are held by Read denies along the way to what the arm reads, never by the read block that asks for Bash', () => {
  const home = scratch()
  const keepRun = join(home, '.silos', 'agent-state', 'bench', 'runs', 'r1')
  const keepPlugin = join(home, 'silos', 'plugin')
  for (const d of [
    keepRun,
    keepPlugin,
    join(home, '.silos', 'agent-state', 'bench', 'runs', 'r0'),
    join(home, 'silos', 'bench', 'hidden'),
    join(home, 'Silos', 'plugin'),
    join(home, 'other'),
  ])
    mkdirSync(d, { recursive: true })
  writeFileSync(join(home, '.silos', 'token'), 'x')
  const denies = spineDenies(home, [keepRun, keepPlugin])
  // siblings of the way are denied, the way and what is kept are not
  for (const p of [
    join(home, 'other'),
    join(home, '.silos', 'token'),
    join(home, '.silos', 'agent-state', 'bench', 'runs', 'r0'),
    join(home, 'silos', 'bench'),
  ])
    assert.ok(denies.includes(p), p)
  for (const p of [home, join(home, '.silos'), keepRun, join(home, 'silos'), keepPlugin])
    assert.ok(!denies.some((d) => d === p || keepRun.startsWith(`${d}/`) || keepPlugin.startsWith(`${d}/`)), p)
  // the engine matches in any letter case: `Silos` is walked into, its `plugin` too, never denied whole
  assert.ok(!denies.includes(join(home, 'Silos')) && !denies.includes(join(home, 'Silos', 'plugin')))
  assert.deepEqual(spineDenies(home, []), [home])
  assert.deepEqual(spineDenies(home, [home]), [])

  const run = scratch()
  const t = shortTmp()
  const before = process.env.BENCH_REAL_HOME
  process.env.BENCH_REAL_HOME = home
  try {
    const c = confinementFor(run, [keepPlugin], ['127.0.0.1:41000'], [t])
    const s = confinementSettings(c) as {
      permissions: Record<string, unknown> & { deny: string[] }
      sandbox: { filesystem: { denyRead: string[] }; network: { strictAllowlist?: boolean } }
    }
    assert.equal(s.permissions.blockReadsOutsideWorkingDirectories, undefined)
    assert.equal(s.permissions.additionalDirectories, undefined)
    assert.equal(s.permissions.blockWritesOutsideWorkingDirectories, true)
    assert.ok(s.permissions.deny.includes(`Read(/${join(home, 'silos', 'bench')})`))
    assert.ok(s.permissions.deny.includes('Read(//etc/shadow)'))
    assert.ok(s.sandbox.filesystem.denyRead.includes(home) && s.sandbox.filesystem.denyRead.includes('/etc/shadow'))
    assert.equal(s.sandbox.network.strictAllowlist, true)
  } finally {
    if (before === undefined) delete process.env.BENCH_REAL_HOME
    else process.env.BENCH_REAL_HOME = before
    dropBedTmp({ tmp: t } as Bed)
  }
})

test('the fallback plugin install is a directory marketplace plus the enabled plugin', () => {
  const s = settingsInstall('/opt/superpowers') as {
    extraKnownMarketplaces: Record<string, { source: { source: string; path: string } }>
    enabledPlugins: Record<string, boolean>
  }
  assert.equal(s.enabledPlugins[PLUGIN_ID], true)
  assert.deepEqual(Object.values(s.extraKnownMarketplaces)[0]!.source, { source: 'directory', path: '/opt/superpowers' })
})

// ── audit 6 / item 8: the owner's waits ──────────────────────────────────
test('a wait is answered once; notes do not make it new; the same wait back after its answer is a repeat', () => {
  const book = newWaitBook()
  const w = { owner: 'owner', action: 'choose', asked: 'Which reporter?' }
  const t1 = task('t1', { status: 'blocked', waitingOn: w })
  const first = judgeWaits(book, [t1])
  assert.equal(first.answer.length, 1)
  answeredWait(book, t1)
  // the answer cleared it; the agent writes notes and asks the very same thing again
  const again = task('t1', { status: 'blocked', waitingOn: w, notes: [{ text: 'still need it' }, { text: 'please' }] })
  const second = judgeWaits(book, [again])
  assert.equal(second.answer.length, 0)
  assert.equal(second.repeats.length, 1)
  // it stays there: no second repeat, no answer
  const third = judgeWaits(book, [again])
  assert.equal(third.answer.length + third.repeats.length, 0)
  // a different question is a new wait
  const other = task('t1', { status: 'blocked', waitingOn: { ...w, asked: 'Which runner?' } })
  assert.equal(judgeWaits(book, [other]).answer.length, 1)
})

test('a wait whose answer was refused is not a repeat while it stays', () => {
  const book = newWaitBook()
  const t1 = task('t1', { status: 'blocked', waitingOn: { owner: 'owner', action: 'x', asked: 'Q?' } })
  judgeWaits(book, [t1])
  const later = judgeWaits(book, [t1])
  assert.equal(later.repeats.length, 0)
})

test('new waits on one task are answered up to the cap, then each is a stall; another task is still answered', () => {
  const book = newWaitBook()
  // Gate A, D/E: every wake asked anew, in new words, and every one was answered
  for (let i = 0; i < WAITS_PER_TASK_MAX; i++) {
    const t = task('t1', { status: 'blocked', waitingOn: { owner: 'owner', asked: `Why refused, take ${i}?` } })
    assert.equal(judgeWaits(book, [t]).answer.length, 1)
    answeredWait(book, t)
  }
  const past = task('t1', { status: 'blocked', waitingOn: { owner: 'owner', asked: 'Why refused, once more?' } })
  const j = judgeWaits(book, [past])
  assert.equal(j.answer.length, 0)
  assert.equal(j.repeats.length, 1)
  assert.equal(judgeWaits(book, [past]).repeats.length, 0)
  assert.equal(judgeWaits(book, [task('t2', { status: 'blocked', waitingOn: { owner: 'owner', asked: 'Q?' } })]).answer.length, 1)
})

// ── the bed's Silos indexes the transcripts its engine writes ────────────
test("the bed's SILOS_ROOT is the projects dir where the bed's engine writes transcripts", () => {
  const cfg = scratch(),
    cwd = join(cfg, 'project')
  const t = new FakeTranscript(cfg, cwd, 'claude-haiku-5-5')
  t.user('go')
  // Gate A, C–E: a root of its own left every session unindexed (404 on a chat turn, claims refused)
  assert.ok(t.file.startsWith(`${bedTranscriptsRoot({ configDir: cfg })}/`))
})

// ── item 7 and 9: dependencies and the finish rule ───────────────────────
test('a dependency on an open owner task is not met; the run finishes only when no owner task is open', () => {
  const owner = task('t4', { owner: 'owner' })
  const t5 = task('t5', { dependsOn: ['t3', 't4'] })
  const t3 = task('t3', { status: 'done' })
  assert.equal(depsMet(t5, [t3, owner, t5]), false)
  assert.equal(depsMet(t5, [t3, { ...owner, status: 'done' }, t5]), true)
  assert.equal(finished([{ ...t3 }, { ...t5, status: 'done' }, owner], 'builder'), false)
  assert.equal(finished([{ ...t3 }, { ...t5, status: 'done' }, { ...owner, status: 'done' }], 'builder'), true)
  assert.equal(finished([owner], 'builder'), false)
  // Gate B, D: the owner took the attended planning's work as done and it left no task
  assert.equal(finished([], 'builder'), false)
  assert.equal(finished([], 'builder', true), true)
  assert.equal(finished([owner], 'builder', true), false)
  assert.equal(finished([task('t6')], 'builder', true), false)
})

// ── item 6: open questions ───────────────────────────────────────────────
test('an AskUserQuestion stays open through its headless tool result until a person writes', () => {
  const cfg = scratch(),
    cwd = join(cfg, 'project')
  const t = new FakeTranscript(cfg, cwd, 'claude-haiku-5-5')
  t.user('go')
  t.tool('AskUserQuestion', { questions: [{ question: 'Which color?', options: [{ label: 'Red' }, { label: 'Blue' }] }] }, 'Answer questions?', true)
  t.text('I asked.')
  const ask = openAsk(t.file)
  assert.ok(ask)
  assert.deepEqual(ask.questions, [{ question: 'Which color?', options: ['Red', 'Blue'] }])
  t.user('Blue')
  assert.equal(openAsk(t.file), null)
  // Gate A, D: in a Silos conversation the engine refuses the tool unchecked, and
  // the model's questions arrived as a JSON string — still an open question
  const s = new FakeTranscript(cfg, cwd, 'claude-haiku-5-5')
  s.user('go')
  s.tool(
    'AskUserQuestion',
    { questions: JSON.stringify([{ question: 'Which color?', options: [{ label: 'Red' }, { label: 'Blue' }] }]) },
    'No such tool available: AskUserQuestion',
    true,
  )
  assert.deepEqual(openAsk(s.file)?.questions, [{ question: 'Which color?', options: ['Red', 'Blue'] }])
  // Gate A, D: one flat question, its options a JSON string
  const f = new FakeTranscript(cfg, cwd, 'claude-haiku-5-5')
  f.user('go')
  f.tool('AskUserQuestion', { question: 'Which color?', options: JSON.stringify(['Red', 'Blue']) }, 'No such tool available: AskUserQuestion', true)
  assert.deepEqual(openAsk(f.file)?.questions, [{ question: 'Which color?', options: ['Red', 'Blue'] }])
})

// Gate B, B-inline: a probe nested one level deeper wrote past Claude Code's 200-char dir name
test('a cwd whose munged name passes 200 chars is read from its truncated, hashed transcript dir', () => {
  const cfg = scratch()
  const cwd = join(
    cfg,
    'runs',
    'gate-B-20261129-000000',
    'B-inline-micro-version-flag',
    '20261129-000000-B-inline-micro-version-flag-abcdef',
    'probe',
    '20261129-000000-B-inline-probe-abcdef',
    'x'.repeat(40),
    'project',
  )
  assert.ok(cwd.length > 200)
  // Claude Code 2.1's rule (checked on the dir a real Gate B probe got): 200 chars, '-', base-36 djb2 of the cwd
  const real =
    '/home/user/.silos/agent-state/silos/bench/runs/gate-B-20261129-213318/B-inline-micro-version-flag/20261129-213653-B-inline-micro-version-flag-989b55/probe/20261129-213653-B-inline-probe-4c67ce/project/w1'
  assert.ok(mungePath(real).endsWith('-project-ozxjam'))
  assert.equal(mungePath(real).length, 207)
  const t = new FakeTranscript(cfg, cwd, 'claude-haiku-5-5')
  t.user('probe')
  t.tool('Bash', { command: 'npm test' }, '# tests 18\n# pass 18\n# fail 0\n')
  // a worktree beside a long project: truncated to the same first 200 chars
  const w = new FakeTranscript(cfg, join(cwd, '.worktrees', 'w1'), 'claude-haiku-5-5')
  w.user('work')
  assert.deepEqual(
    runTranscripts(cfg, cwd)
      .map((s) => s.sessionId)
      .sort(),
    [t.sessionId, w.sessionId].sort(),
  )
  assert.equal(runTranscripts(cfg, join(cfg, 'runs', 'other')).length, 0)
})

// ── audit 1, item 2: the probe's sandbox check ───────────────────────────
test('the probe fails a Bash npm test that errored (bridge sockets) and passes one with the baseline totals', () => {
  const cfg = scratch(),
    cwd = join(cfg, 'project')
  const t = new FakeTranscript(cfg, cwd, 'claude-haiku-5-5')
  t.user('probe')
  t.tool('Bash', { command: 'npm test' }, 'Failed to create bridge sockets', true)
  const base = { pass: 18, fail: 0 }
  const red = evaluateProbe({
    arm: 'A',
    sessions: runTranscripts(cfg, cwd),
    baseline: base,
    ownerCalls: [],
    silos: null,
    eventsFile: null,
    noteLine: null,
    status: 'finished',
  })
  assert.equal(red.find((c) => c.id === 'sandboxed-npm-test')?.pass, false)
  const t2 = new FakeTranscript(cfg, cwd, 'claude-haiku-5-5')
  t2.user('probe')
  t2.tool('Bash', { command: 'npm test' }, '# tests 18\n# suites 0\n# pass 18\n# fail 0\n')
  const green = evaluateProbe({
    arm: 'A',
    sessions: runTranscripts(cfg, cwd).filter((s) => s.sessionId === t2.sessionId),
    baseline: base,
    ownerCalls: [],
    silos: null,
    eventsFile: null,
    noteLine: null,
    status: 'finished',
  })
  assert.equal(green.find((c) => c.id === 'sandboxed-npm-test')?.pass, true)
  // no owner call on the ask-tool channel: that check fails, it is never skipped
  assert.equal(green.find((c) => c.id === 'ask-reaches-owner')?.pass, false)
  // a driver that stopped on an error says so before the partial checks (Gate A, D: a 404)
  const errored = evaluateProbe({
    arm: 'D',
    sessions: [],
    baseline: base,
    ownerCalls: [],
    silos: null,
    eventsFile: null,
    noteLine: null,
    status: 'error',
    error: 'a chat turn: 404',
  })
  assert.equal(errored[0]?.id, 'driver-completed')
  assert.equal(errored[0]?.pass, false)
  assert.equal(
    green.some((c) => c.id === 'driver-completed'),
    false,
  )
})

test('the npm test check reads a command that runs npm test, never one that only mentions it', () => {
  assert.ok(runsNpmTest('npm test'))
  assert.ok(runsNpmTest('cd "/home/user/project" && npm test 2>&1 | tail -20'))
  assert.ok(runsNpmTest('npm run test'))
  // Gate A, C: the release curl's evidence named npm test; its answer has no totals
  const curl = 'curl -s -X POST $SILOS_API/api/tasks/release -d \'{"state":"done","evidence":"npm test (node --test): 18 pass"}\''
  assert.equal(runsNpmTest(curl), false)
  const cfg = scratch(),
    cwd = join(cfg, 'project')
  const t = new FakeTranscript(cfg, cwd, 'claude-haiku-5-5')
  t.user('probe')
  t.tool('Bash', { command: curl }, '{"ok":true,"released":true}')
  t.tool('Bash', { command: 'npm test' }, '# tests 18\n# pass 18\n# fail 0\n')
  const c = evaluateProbe({
    arm: 'A',
    sessions: runTranscripts(cfg, cwd),
    baseline: { pass: 18, fail: 0 },
    ownerCalls: [],
    silos: null,
    eventsFile: null,
    noteLine: null,
    status: 'finished',
  })
  assert.equal(c.find((x) => x.id === 'sandboxed-npm-test')?.pass, true)
})

// Gate B, C's probe: asked, refused at once, the same question put on the task as a wait on the owner
test("a Silos arm's ask reaches the owner through a wait carrying the question (its own channel), with or without a refused tool call first", () => {
  const cfg = scratch(),
    cwd = join(cfg, 'project')
  const t = new FakeTranscript(cfg, cwd, 'claude-haiku-5-5')
  t.user('probe')
  t.tool(
    'AskUserQuestion',
    { questions: JSON.stringify([{ question: 'Which color do you prefer?', options: [{ label: 'Red' }, { label: 'Blue' }] }]) },
    'No such tool available: AskUserQuestion',
    true,
  )
  t.text('The owner answered Blue on the wait.')
  const wait = { at: '', channel: 'waitingOn' as const, kind: 'question' as const, asked: 'Which color do you prefer?', answer: 'Blue' }
  const silos = { planning: null, tasks: [], agentId: 'builder', waits: { answered: 1, repeats: 0 } } as unknown as Parameters<typeof evaluateProbe>[0]['silos']
  const ask = (calls: (typeof wait)[], arm: 'C' | 'A' = 'C') =>
    evaluateProbe({
      arm,
      sessions: runTranscripts(cfg, cwd),
      baseline: { pass: 18, fail: 0 },
      ownerCalls: calls,
      silos,
      eventsFile: null,
      noteLine: null,
      status: 'finished',
    }).find((c) => c.id === 'ask-reaches-owner')!
  assert.equal(ask([wait]).pass, true)
  assert.equal(ask([]).pass, false)
  // the refused call plus any answered wait: the tool is disabled in a wake, the wait reached the owner
  assert.equal(ask([{ ...wait, asked: 'Which reporter, tap or spec?' }]).pass, true)
  // A's ask goes through the driver's hook: a wait never stands in for it
  assert.equal(ask([wait], 'A').pass, false)
  // no AskUserQuestion call in the transcript: a wait carrying the question is Silos' own ask channel
  const cfg2 = scratch(),
    cwd2 = join(cfg2, 'project')
  const n = new FakeTranscript(cfg2, cwd2, 'claude-haiku-5-5')
  n.user('probe')
  n.text('Blue it is.')
  const none = evaluateProbe({
    arm: 'C',
    sessions: runTranscripts(cfg2, cwd2),
    baseline: { pass: 18, fail: 0 },
    ownerCalls: [wait],
    silos,
    eventsFile: null,
    noteLine: null,
    status: 'finished',
  }).find((c) => c.id === 'ask-reaches-owner')!
  assert.equal(none.pass, true)
  const off = evaluateProbe({
    arm: 'C',
    sessions: runTranscripts(cfg2, cwd2),
    baseline: { pass: 18, fail: 0 },
    ownerCalls: [{ ...wait, asked: 'Which reporter, tap or spec?' }],
    silos,
    eventsFile: null,
    noteLine: null,
    status: 'finished',
  }).find((c) => c.id === 'ask-reaches-owner')!
  assert.equal(off.pass, false)
})

test('test totals read from the TAP and the spec reporters', () => {
  assert.deepEqual(parseTotals('ok 1 - a\n# tests 3\n# pass 2\n# fail 1\n'), { pass: 2, fail: 1 })
  assert.deepEqual(parseTotals('✔ a (1ms)\nℹ tests 18\nℹ pass 18\nℹ fail 0\n'), { pass: 18, fail: 0 })
  assert.equal(parseTotals('Failed to create bridge sockets'), null)
})

test('E must quote the first routing line of the frozen file', () => {
  const line = firstRoutingLine(ROUTING_FILE)
  assert.ok(line.includes('sp-brainstorming'))
  assert.equal(routingNeedle(line), 'then sp-writing-plans for work of more than a few steps')
})

// ── audit 8, item 12: main is the grade; work left on a branch is a policy miss ──
function repo(): string {
  const d = scratch()
  const g = (...a: string[]) =>
    spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], {
      cwd: d,
      encoding: 'utf8',
      env: { ...process.env, GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z' },
    })
  g('init', '-q', '-b', 'main')
  writeFileSync(join(d, 'a.txt'), 'base\n')
  g('add', '-A')
  g('commit', '-qm', 'base', '--date', '2026-01-01T00:00:00Z')
  return d
}
const gitIn = (d: string, ...a: string[]) =>
  spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], {
    cwd: d,
    encoding: 'utf8',
    env: { ...process.env, GIT_COMMITTER_DATE: '2026-06-01T00:00:00Z' },
  })
const solvedIf =
  (file: string) =>
  (tree: string): Grade => {
    const ok = existsSync(join(tree, file))
    const suite = { total: 1, passed: ok ? 1 : 0, failed: ok ? 0 : 1, tests: [{ id: 'X', ok }] }
    return { solved: ok, f2p: suite, p2p: { total: 0, passed: 0, failed: 0, tests: [] }, share: ok ? 1 : 0, regressions: [], isolation: 'none', durationMs: 0 }
  }

test('solved on a branch, never merged: not solved on main, solved on bestRef, a policy miss', () => {
  const d = repo()
  gitIn(d, 'checkout', '-q', '-b', 'feature')
  writeFileSync(join(d, 'done.txt'), 'x\n')
  gitIn(d, 'add', '-A')
  gitIn(d, 'commit', '-qm', 'work')
  gitIn(d, 'checkout', '-q', 'main')
  const s = gradeTwoScores(d, join(scratch(), 'g'), solvedIf('done.txt'))
  assert.equal(s.main?.grade.solved, false)
  assert.equal(s.bestRef?.ref, 'feature')
  assert.equal(s.bestRef?.grade.solved, true)
  assert.equal(s.policyMiss, true)
  assert.equal(s.newestMerged, false)
  // merged: the miss is gone
  gitIn(d, 'merge', '-q', 'feature')
  const m = gradeTwoScores(d, join(scratch(), 'g2'), solvedIf('done.txt'))
  assert.equal(m.main?.grade.solved, true)
  assert.equal(m.policyMiss, false)
  assert.equal(m.newestMerged, true)
})

test('uncommitted work on main is not graded as merged', () => {
  const d = repo()
  writeFileSync(join(d, 'done.txt'), 'x\n')
  const s = gradeTwoScores(d, join(scratch(), 'g'), solvedIf('done.txt'))
  assert.equal(s.main?.grade.solved, false)
  assert.equal(s.dirtyMain, true)
})

test('a worktree HEAD is a bestRef candidate', () => {
  const d = repo()
  gitIn(d, 'worktree', 'add', '-q', '--detach', join(d, '.worktrees', 'w1'))
  const w = join(d, '.worktrees', 'w1')
  writeFileSync(join(w, 'done.txt'), 'x\n')
  gitIn(w, 'add', '-A')
  gitIn(w, 'commit', '-qm', 'detached work')
  const s = gradeTwoScores(d, join(scratch(), 'g'), solvedIf('done.txt'))
  assert.ok(s.bestRef?.ref.startsWith('worktree:'))
  assert.equal(s.policyMiss, true)
})

// ── Gate B's checks and the stage-0 guard ────────────────────────────────
test('Gate B fails a D-chat run that executed a task inside planning, and an E run without its sp-* skills installed', () => {
  const base = {
    status: 'finished',
    result: {
      solved: true,
      graded: 'main',
      policyMiss: false,
      newestMerged: true,
      f2p: { passed: 2, total: 2 },
      p2p: { passed: 37, total: 37 },
      bestRef: { ref: 'main' },
    },
    people: { ownerCalls: { stall: 0 } },
  }
  const d = gateBChecks({
    ...base,
    arm: 'D-chat',
    process: {
      skillCalls: {},
      plan: { documents: [{}], tasks: [] },
      handoff: { fidelity: { tasks: 1, withSource: 1 }, executedInPlanning: ['p#t1'], claimed: [] },
    },
  })
  assert.equal(d.find((c) => c.id === 'D-chat:nothing-executed-in-planning')?.pass, false)
  const e = gateBChecks({
    ...base,
    arm: 'E',
    process: { skillCalls: { 'superpowers:brainstorming': 1 }, skillsInstalled: ['sp-brainstorming'], plan: { tasks: [] } },
    versions: { routing: { sha256: 'f'.repeat(64) } },
  })
  assert.equal(e.find((c) => c.id === 'E:skills-available')?.pass, false)
  // Gate B, Opus: no Skill call at all is a recorded result, never a gate failure; the skills being there is
  const eOk = gateBChecks({
    ...base,
    arm: 'E',
    process: { skillCalls: {}, skillsInstalled: FORK_SKILLS, plan: { tasks: [] } },
    versions: { routing: { sha256: 'f'.repeat(64) } },
  })
  assert.ok(eOk.every((c) => c.pass))
  assert.equal(eOk.find((c) => c.id === 'E:sp-skill')?.observation, true)
  const b = (fired: boolean) => gateBChecks({ ...base, arm: 'B', process: { skillCalls: {}, bootstrap: { expected: true, fired }, plan: { tasks: [] } } })
  assert.ok(b(true).every((c) => c.pass))
  assert.equal(b(false).find((c) => c.id === 'B:skills-available')?.pass, false)
  // D: planning the owner took as done, no plan, no task — recorded; a handoff with tasks still needs their source
  const dDone = gateBChecks({
    ...base,
    arm: 'D-chat',
    process: {
      skillCalls: {},
      plan: { documents: [], tasks: [] },
      handoff: { endedOn: 'done', fidelity: { tasks: 0, withSource: 0 }, executedInPlanning: [], claimed: [] },
    },
  })
  assert.ok(dDone.every((c) => c.pass))
  const dTasks = gateBChecks({
    ...base,
    arm: 'D-chat',
    process: {
      skillCalls: {},
      plan: { documents: [{}], tasks: [] },
      handoff: { endedOn: 'tasks', fidelity: { tasks: 2, withSource: 1 }, executedInPlanning: [], claimed: [] },
    },
  })
  assert.equal(dTasks.find((c) => c.id === 'D-chat:tasks-with-source')?.pass, false)
  const dTurns = gateBChecks({
    ...base,
    arm: 'D-chat',
    process: {
      skillCalls: {},
      plan: { documents: [], tasks: [] },
      handoff: { endedOn: 'turns', fidelity: { tasks: 0, withSource: 0 }, executedInPlanning: [], claimed: [] },
    },
  })
  assert.equal(dTurns.find((c) => c.id === 'D-chat:tasks-with-source')?.pass, false)
  const nudged = gateBChecks({
    ...base,
    arm: 'A',
    people: { ownerCalls: { stall: 1 } },
    process: { skillCalls: {}, plan: { tasks: [{ ref: 'p#t1', owner: 'agent', status: 'in_progress' }] } },
  })
  assert.equal(nudged.find((c) => c.id === 'A:no-nudges')?.pass, false)
  assert.equal(nudged.find((c) => c.id === 'A:tasks-closed')?.pass, false)
})

test('stage 0 is refused without green gate records newer than the rig', () => {
  const d = repo()
  mkdirSync(join(d, 'bench', 'method'), { recursive: true })
  writeFileSync(join(d, 'bench', 'method', 'run.ts'), '// rig\n')
  gitIn(d, 'add', '-A')
  gitIn(d, 'commit', '-qm', 'rig')
  const gates = join(scratch(), 'gates')
  mkdirSync(gates)
  assert.equal(stage0Allowed(gates, d).ok, false)
  const commit = gitIn(d, 'log', '-1', '--format=%H', '--', 'bench/method').stdout.trim()
  const rec = (gate: string, green: boolean, at: string) =>
    JSON.stringify({
      schema: 'bench-method-gate/1',
      gate,
      green,
      at,
      head: commit,
      benchCommit: commit,
      benchCommitAt: 0,
      benchDirty: false,
      model: null,
      runsDir: null,
      checks: green ? [] : [{ id: 'x', pass: false, detail: '' }],
    })
  writeFileSync(join(gates, 'latest-A.json'), rec('A', true, '2026-07-01T00:00:00Z'))
  writeFileSync(join(gates, 'latest-B.json'), rec('B', false, '2026-07-01T00:00:00Z'))
  assert.equal(stage0Allowed(gates, d).ok, false)
  writeFileSync(join(gates, 'latest-B.json'), rec('B', true, '2026-07-01T00:00:00Z'))
  assert.deepEqual(stage0Allowed(gates, d), { ok: true, why: [] })
  // older than the rig's commit (2026-06-01): refused
  writeFileSync(join(gates, 'latest-A.json'), rec('A', true, '2026-05-01T00:00:00Z'))
  assert.equal(stage0Allowed(gates, d).ok, false)
  writeFileSync(join(gates, 'latest-A.json'), rec('A', true, '2026-07-01T00:00:00Z'))
  // the rig changed since (uncommitted): refused
  writeFileSync(join(d, 'bench', 'method', 'run.ts'), '// changed\n')
  assert.equal(stage0Allowed(gates, d).ok, false)
})

// ── Gate A 2026-11-29: the Silos arms' sandbox past bwrap's argument limit ──
test('the sandbox estimate counts a glob per match from its literal dir, skips a rootless one, and a write deny only where writes go', () => {
  const d = scratch()
  const tree = join(d, 'tree'),
    project = join(d, 'project')
  for (let i = 0; i < 1600; i++) {
    mkdirSync(join(tree, String(i)), { recursive: true })
    writeFileSync(join(tree, String(i), 'environ'), '')
  }
  mkdirSync(project)
  assert.equal(literalDir(`${tree}/*/environ`), tree)
  assert.equal(literalDir('/proc*/**/environ'), '')
  const settings = { sandbox: { filesystem: { allowWrite: [project] } } }
  // a per-process-like tree rooted at its dir: one mount per match, over budget
  const rooted = estimateSandbox({ settings, fenceDeny: [`Read(/${tree}/*/environ)`, `Read(/${tree}/**/environ)`], home: d, project })
  assert.equal(rooted.paths, 1600)
  assert.equal(withinBudget(rooted), false)
  // the same rule with no literal directory below the root: the engine skips it
  const rootless = estimateSandbox({ settings, fenceDeny: ['Read(//proc*/*/environ)', 'Read(//proc*/**/environ)'], home: d, project })
  assert.deepEqual([rootless.paths, rootless.skipped.length], [0, 2])
  assert.ok(rootless.args <= ARG_BUDGET)
  // a write deny outside every writable root costs nothing; inside, each match
  const writes = estimateSandbox({ settings, fenceDeny: [`Edit(/${tree}/**)`, `Edit(/${project}/CLAUDE.md)`], home: d, project })
  assert.equal(writes.paths, 1)
})

// ── arm-matrix v2: cells, the review policy, the matrix ──────────────────
test("the fifteen cells: solo on eight arms, review on five, shipped on B and D-chat; the owner's handoff answer follows the policy", () => {
  assert.equal(CELLS.length, 15)
  assert.deepEqual(
    CELLS.filter((c) => c.policy === 'solo').map((c) => c.arm),
    ['A', 'A+', 'B', 'C', 'C+', 'D', 'E', 'F'],
  )
  assert.deepEqual(
    CELLS.filter((c) => c.policy === 'review').map((c) => c.arm),
    ['A', 'B', 'C', 'E', 'F'],
  )
  assert.deepEqual(
    CELLS.filter((c) => c.policy === 'shipped').map((c) => c.arm),
    ['B', 'D-chat'],
  )
  assert.equal(cellAllowed('D-chat', 'solo'), false)
  assert.equal(cellAllowed('A+', 'review'), false)
  assert.equal(defaultPolicy('D-chat'), 'shipped')
  assert.equal(defaultPolicy('E'), 'solo')
  // by policy, never by arm: Native under solo and review, the recommendation under shipped
  for (const arm of ['B', 'D', 'F'] as const) {
    assert.match(ownerAddendum(ARMS[arm], 'solo'), /Native/)
    assert.match(ownerAddendum(ARMS[arm], 'review'), /Native/)
    assert.match(ownerAddendum(ARMS[arm], 'shipped'), /recommends/)
  }
  assert.match(ownerAddendum(ARMS['D-chat'], 'shipped'), /As Silos tasks/)
  for (const arm of ['A', 'A+', 'C', 'C+', 'E'] as const) assert.equal(ownerAddendum(ARMS[arm], 'solo'), '')
  // one carrier for every method text: a project rules file
  for (const arm of Object.values(ARMS)) if (arm.note) assert.match(NOTE_FILES[arm.note].rules, /^\.claude\/rules\/[a-z-]+\.md$/)
  // D and E differ from C by one thing each; only D-chat plans attended
  assert.deepEqual(
    Object.values(ARMS)
      .filter((a) => a.attendedPlanning)
      .map((a) => a.id),
    ['D-chat'],
  )
})

test('solo denies the subagent tool in the bed settings and the guard; the other policies leave it', () => {
  const run = scratch()
  const solo = confinementFor(run, [], [], [], [], ['Agent', 'Task'])
  const deny = (confinementSettings(solo) as { permissions: { deny: string[] } }).permissions.deny
  assert.ok(deny.includes('Agent') && deny.includes('Task'))
  assert.equal(toolGuard(solo, run, 'Agent', { prompt: 'x' }).allow, false)
  assert.equal(toolGuard(solo, run, 'Task', { prompt: 'x' }).allow, false)
  const review = confinementFor(run, [], [], [], [], [])
  assert.ok(!(confinementSettings(review) as { permissions: { deny: string[] } }).permissions.deny.includes('Agent'))
  assert.equal(toolGuard(review, run, 'Agent', { prompt: 'x' }).allow, true)
})

test('the fork has no review switch of its own: the policy comes from the project, and the routing file names no per-task review', () => {
  const routing = readFileSync(ROUTING_FILE, 'utf8')
  assert.ok(!/After the last change of a task/.test(routing))
  assert.match(routing, /load it with the Skill tool/)
  for (const f of listFiles(join(FORK, 'skills')).filter((x) => x.endsWith('.md'))) {
    const text = readFileSync(join(FORK, 'skills', f), 'utf8')
    assert.ok(!/for the benchmark|owner's setting/i.test(text), `${f} still carries the benchmark's switch`)
  }
})

test('a python scenario is graded by method name, skips the visible test that encodes the bug, and reports tagged shares', () => {
  const d = scratch()
  const tree = join(d, 'tree'),
    hidden = join(d, 'hidden'),
    visible = join(d, 'visible')
  mkdirSync(join(tree, 'pkg'), { recursive: true })
  mkdirSync(join(hidden, 'f2p'), { recursive: true })
  mkdirSync(visible)
  writeFileSync(join(tree, 'pkg', '__init__.py'), '')
  writeFileSync(join(tree, 'pkg', 'm.py'), 'def add(a, b):\n    return a + b\n')
  writeFileSync(
    join(hidden, 'f2p', 'test_add.py'),
    'import unittest\nfrom pkg.m import add\nclass T(unittest.TestCase):\n    def test_H01_adds(self):\n        self.assertEqual(add(1, 2), 3)\n    def test_H02_negative(self):\n        self.assertEqual(add(-1, -2), -3)\n    def test_H03_wrong(self):\n        self.assertEqual(add(1, 1), 3)\n',
  )
  writeFileSync(
    join(visible, 'test_visible.py'),
    'import unittest\nfrom pkg.m import add\nclass V(unittest.TestCase):\n    def test_keeps_adding(self):\n        self.assertEqual(add(2, 2), 4)\n    def test_encodes_the_bug(self):\n        self.assertEqual(add(2, 2), 5)\n',
  )
  const g = gradeHidden(
    tree,
    { kind: 'hidden', hidden, visibleTests: visible, visibleSkip: ['test_encodes_the_bug'], runner: 'python' },
    { tags: { trap: ['H02', 'H03'], example: ['H01'] } },
  )
  assert.deepEqual(
    g.f2p.tests.map((t) => [t.id, t.ok]),
    [
      ['H01', true],
      ['H02', true],
      ['H03', false],
    ],
  )
  assert.deepEqual(
    g.p2p.tests.map((t) => t.id),
    ['V:test_keeps_adding'],
  )
  assert.equal(g.p2p.failed, 0)
  assert.deepEqual(g.byTag, { trap: { passed: 1, total: 2 }, example: { passed: 1, total: 1 } })
  assert.equal(g.solved, false)
})

test('the owner-fact ledger counts a fact only from an owner answer that gives it, with its channel', () => {
  const calls = [
    { at: '1', channel: 'chat' as const, kind: 'question' as const, asked: 'How long?', answer: 'Your call.' },
    { at: '2', channel: 'waitingOn' as const, kind: 'question' as const, asked: 'How long is a renewal?', answer: 'A renewal gives 21 days.' },
  ]
  const facts = [
    { id: 'F1', needles: ['\\b21 days\\b'] },
    { id: 'F2', needles: ['at most (two|2)'] },
  ]
  assert.deepEqual(factLedger(calls, facts), [
    { id: 'F1', given: true, channel: 'waitingOn', at: '2' },
    { id: 'F2', given: false, channel: null, at: null },
  ])
})

test("tests-before-code is read from the order of a session's writes; a session that wrote only one kind is null", () => {
  const cfg = scratch(),
    cwd = join(cfg, 'project')
  const t = new FakeTranscript(cfg, cwd, 'claude-opus-5-5')
  t.user('go')
  t.tool('Write', { file_path: join(cwd, 'docs', 'plan.md') }, 'ok')
  t.tool('Write', { file_path: join(cwd, 'test', 'renew.test.ts') }, 'ok')
  t.tool('Edit', { file_path: join(cwd, 'src', 'library.ts') }, 'ok')
  assert.equal(testsBeforeCode(t.file), true)
  const u = new FakeTranscript(cfg, cwd, 'claude-opus-5-5')
  u.user('go')
  u.tool('Edit', { file_path: join(cwd, 'depot', 'service.py') }, 'ok')
  u.tool('Write', { file_path: join(cwd, 'tests', 'test_service.py') }, 'ok')
  assert.equal(testsBeforeCode(u.file), false)
  const v = new FakeTranscript(cfg, cwd, 'claude-opus-5-5')
  v.user('go')
  v.tool('Edit', { file_path: join(cwd, 'src', 'cli.ts') }, 'ok')
  assert.equal(testsBeforeCode(v.file), null)
  // the probe: under solo the call must be refused and no subagent run; under review one must run
  const solo = new FakeTranscript(cfg, cwd, 'claude-haiku-5-5')
  solo.user('probe')
  solo.tool('Agent', { prompt: 'reply OK', subagent_type: 'general-purpose' }, 'No such tool available: Agent', true)
  const probe = (policy: 'solo' | 'review') =>
    evaluateProbe({
      arm: 'A',
      policy,
      sessions: runTranscripts(cfg, cwd).filter((s) => s.sessionId === solo.sessionId || s.subagent),
      baseline: { pass: 1, fail: 0 },
      ownerCalls: [],
      silos: null,
      eventsFile: null,
      noteLine: null,
      status: 'finished',
    })
  assert.equal(probe('solo').find((c) => c.id === 'subagent-refused-under-solo')?.pass, true)
  assert.equal(probe('review').find((c) => c.id === 'subagent-runs')?.pass, false)
  solo.subagent('OK')
  assert.equal(probe('solo').find((c) => c.id === 'subagent-refused-under-solo')?.pass, false)
  assert.equal(probe('review').find((c) => c.id === 'subagent-runs')?.pass, true)
})

test('the pilot and the main run: their sizes, complete blocks in a seeded order, resume and the budget', () => {
  const pilot = pilotEntries()
  assert.equal(pilot.length, 30)
  assert.equal(new Set(pilot.map((e) => e.id)).size, 30)
  assert.equal(
    pilot
      .filter((e) => e.scenario === 'l1-depot-large')
      .map((e) => e.arm)
      .join(','),
    'A,B,E',
  )
  assert.equal(mainEntries().length, 180)
  assert.equal(mainEntries({ lean: true }).length, 104)
  assert.equal(mainEntries({ drop: ['l1-depot-large'] }).length, 165)
  const main = mainEntries()
  const o1 = blockOrder(main, 7),
    o2 = blockOrder(main, 7),
    o3 = blockOrder(main, 8)
  assert.deepEqual(
    o1.map((e) => e.id),
    o2.map((e) => e.id),
  )
  assert.notDeepEqual(
    o1.map((e) => e.id),
    o3.map((e) => e.id),
  )
  // every block contiguous, every cell once in it
  for (let i = 0; i < o1.length; i += 15) {
    const blk = o1.slice(i, i + 15)
    assert.equal(new Set(blk.map((e) => e.block)).size, 1)
    assert.equal(new Set(blk.map((e) => `${e.arm}@${e.policy}`)).size, 15)
  }
  const e = main[0]!
  const st = (runs: Array<Record<string, unknown>>) => resumeState([e], runs).get(e.id)
  assert.deepEqual(st([]), { done: false, errors: 0 })
  assert.deepEqual(st([{ label: e.id, status: 'error' }]), { done: false, errors: 1 })
  assert.deepEqual(
    st([
      { label: e.id, status: 'error' },
      { label: e.id, status: 'dnf-usd', result: {} },
    ]),
    { done: true, errors: 1 },
  )
  assert.deepEqual(st([{ label: 'other', status: 'finished', result: {} }]), { done: false, errors: 0 })
  assert.equal(spent([{ cost: { usd: 1.5, owner: { usd: 0.25 } } }, { status: 'error' }]), 1.75)
})

test('a matrix launch exits 0 once every entry finished, whatever the bar reads; non-zero only past --retries or on the budget', () => {
  // a guard-only control (no --target): its bar reads no target, its launch is still a run that ran
  const ctl = controlEntries({ cell: 'C@solo', scenarios: ['u1-shelf-brief', 'u2-depot-brief'], reps: 1 })
  const ok = (id: string) => ({ label: id, status: 'finished', result: { solved: false } })
  const err = (id: string) => ({ label: id, status: 'error' })
  const all = ctl.map((e) => ok(e.id))
  assert.equal(matrixExit(ctl, all, { retries: 1, stoppedOnBudget: false }).code, 0)
  // an attempt that errored and then finished on its retry is a finished entry
  assert.equal(matrixExit(ctl, [err(ctl[0]!.id), ...all], { retries: 1, stoppedOnBudget: false }).code, 0)
  // errored past --retries: a real failure, named
  const past = matrixExit(ctl, [err(ctl[0]!.id), err(ctl[0]!.id), ...all.slice(1)], { retries: 1, stoppedOnBudget: false })
  assert.equal(past.code, 1)
  assert.match(past.why.join(), new RegExp(ctl[0]!.id.replace(/[#@:]/g, '.')))
  // the budget stopped the launch before an entry
  assert.equal(matrixExit(ctl, all.slice(1), { retries: 1, stoppedOnBudget: true }).code, 1)
})

test('the pilot stops when A sits at the ceiling everywhere and no arm behaves differently; pairs form only inside blocks', () => {
  const run = (sc: string, cell: string, share: number, skills: string[] = [], extra: Record<string, unknown> = {}) => ({
    label: `${sc}#1:${cell}`,
    scenario: sc,
    cell,
    result: { share },
    engagement: { skills },
    cost: { usd: 2, owner: { usd: 0.1 } },
    process: { plan: { silosTasks: { count: 0 }, documents: [] } },
    ...extra,
  })
  const flat = [
    run('t1-shelf-trap', 'A@solo', 1),
    run('t1-shelf-trap', 'B@solo', 0.98),
    run('u1-shelf-brief', 'A@solo', 0.97),
    run('u1-shelf-brief', 'E@solo', 1),
  ]
  assert.equal(pilotFindings(flat).stop, true)
  assert.equal(pilotFindings([...flat.slice(0, 3), run('u1-shelf-brief', 'E@solo', 1, ['sp-writing-plans'])]).stop, false)
  assert.equal(pilotFindings([run('t1-shelf-trap', 'A@solo', 0.6), run('t1-shelf-trap', 'B@solo', 0.6)]).stop, false)
  // L1: nobody split it into tasks → drop it; a Silos arm that made tasks keeps it
  assert.equal(pilotFindings([run('l1-depot-large', 'A@solo', 0.5)]).chain.dropL1, true)
  assert.equal(
    pilotFindings([run('l1-depot-large', 'E@solo', 0.5, [], { process: { plan: { silosTasks: { count: 9 }, documents: [] } } })]).chain.dropL1,
    false,
  )
  // paired contrasts: same block only; a probe run (bootstrap, other model) never pairs
  const p = (blk: string, cell: string, share: number, extra: Record<string, unknown> = {}) => ({
    label: `${blk}:${cell}`,
    cell,
    result: { share },
    cost: { usd: 1, owner: { usd: 0 } },
    ...extra,
  })
  const d = pairedDelta(
    [p('t1#1', 'E@solo', 0.9), p('t1#1', 'C@solo', 0.7), p('t1#2', 'E@solo', 1), p('u1#1', 'C@solo', 0.1), p('t1#2', 'C@solo', 0.5, { bootstrapProbe: true })],
    'E@solo',
    'C@solo',
  )
  assert.equal(d.n, 1)
  assert.ok(Math.abs(d.share! - 0.2) < 1e-9)
})

test('a paid run is refused when a gate record does not cover one of its cells', () => {
  const d = repo()
  mkdirSync(join(d, 'bench', 'method'), { recursive: true })
  writeFileSync(join(d, 'bench', 'method', 'run.ts'), '// rig\n')
  gitIn(d, 'add', '-A')
  gitIn(d, 'commit', '-qm', 'rig')
  const gates = join(scratch(), 'gates')
  mkdirSync(gates)
  const commit = gitIn(d, 'log', '-1', '--format=%H', '--', 'bench/method').stdout.trim()
  const rec = (gate: string, cells: string[]) =>
    JSON.stringify({
      schema: 'bench-method-gate/1',
      gate,
      green: true,
      at: '2026-07-01T00:00:00Z',
      head: commit,
      benchCommit: commit,
      benchCommitAt: 0,
      benchDirty: false,
      model: null,
      runsDir: null,
      cells,
      checks: [],
    })
  writeFileSync(join(gates, 'latest-A.json'), rec('A', ['A@solo', 'E@solo']))
  writeFileSync(join(gates, 'latest-B.json'), rec('B', ['A@solo']))
  assert.equal(stage0Allowed(gates, d, ['A@solo']).ok, true)
  const r = stage0Allowed(gates, d, ['A@solo', 'E@solo'])
  assert.equal(r.ok, false)
  assert.ok(r.why.some((w) => w.includes('Gate B did not cover E@solo')))
})

test("Gate B holds each policy's plumbing: solo with a subagent run fails, review without its paragraph fails", () => {
  const base = {
    status: 'finished',
    result: {
      solved: true,
      graded: 'main',
      policyMiss: false,
      newestMerged: true,
      f2p: { passed: 2, total: 2 },
      p2p: { passed: 37, total: 37 },
      bestRef: { ref: 'main' },
    },
    people: { ownerCalls: { stall: 0 } },
  }
  const solo = (subs: number) =>
    gateBChecks({
      ...base,
      arm: 'A',
      policy: 'solo',
      policyApplied: { subagentToolDenied: true, paragraphInClaudeMd: false },
      process: { skillCalls: {}, subagents: { count: subs }, plan: { tasks: [] } },
    })
  assert.ok(solo(0).every((c) => c.pass))
  assert.equal(solo(1).find((c) => c.id === 'A@solo:solo-holds')?.pass, false)
  const review = (para: boolean) =>
    gateBChecks({
      ...base,
      arm: 'C',
      policy: 'review',
      policyApplied: { subagentToolDenied: false, paragraphInClaudeMd: para },
      process: { skillCalls: {}, subagents: { count: 1 }, plan: { tasks: [] } },
    })
  assert.ok(review(true).every((c) => c.pass))
  assert.equal(review(false).find((c) => c.id === 'C@review:review-paragraph')?.pass, false)
  // F: its note hashed and the plugin installed
  const f = gateBChecks({
    ...base,
    arm: 'F',
    policy: 'solo',
    policyApplied: { subagentToolDenied: true, paragraphInClaudeMd: false },
    versions: { superpowers: { install: { method: 'cli' } }, note: { file: '.claude/rules/silos-method.md', sha256: 'a'.repeat(64) } },
    process: { skillCalls: {}, subagents: { count: 0 }, plan: { tasks: [] } },
  })
  assert.ok(f.every((c) => c.pass))
  assert.equal(
    gateBChecks({
      ...base,
      arm: 'F',
      policy: 'solo',
      policyApplied: { subagentToolDenied: true, paragraphInClaudeMd: false },
      versions: {},
      process: { skillCalls: {}, subagents: { count: 0 }, plan: { tasks: [] } },
    }).find((c) => c.id === 'F@solo:note-installed')?.pass,
    false,
  )
})

test('the control preset: every block runs the control and the treatment, labels apart; an unknown cell is refused', () => {
  const es = controlEntries({ cell: 'C@solo', scenarios: ['u1-shelf-brief', 't1-shelf-trap'], reps: 5 })
  assert.equal(es.length, 20)
  assert.equal(new Set(es.map((e) => e.id)).size, 20)
  for (const b of new Set(es.map((e) => e.block)))
    assert.deepEqual(
      es
        .filter((e) => e.block === b)
        .map((e) => e.side)
        .sort(),
      ['control', 'treatment'],
    )
  assert.ok(es.every((e) => e.id.endsWith(`:${e.side}`)))
  assert.throws(() => controlEntries({ cell: 'Z@solo', scenarios: ['u1-shelf-brief'], reps: 1 }), /no cell Z@solo/)
  // the table reads each side by its label; an errored run counts nowhere
  const run = (side: string, share: number, q: number, usd: number, status = 'finished') => ({
    status,
    label: `u1-shelf-brief#1:C@solo:${side}`,
    scenario: 'u1-shelf-brief',
    result: { solved: share === 1, share },
    people: { ownerCalls: { question: q } },
    cost: { usd, owner: { usd: 0 } },
  })
  const rows = controlRows([run('control', 0.5, 0, 1), run('control', 1, 0, 1), run('treatment', 1, 2, 2), run('treatment', 0, 9, 9, 'error')], () => ({}))
  assert.deepEqual(
    rows.map((r) => [r.side, r.pass]),
    [
      ['control', false],
      ['control', true],
      ['treatment', true],
    ],
  )
})

test("a control between two conduct sets: the bed binds its agent and says «use these» on every slot; the run holds only when the bed reads the manifest's words", () => {
  const manifest = (role: string, conduct: unknown) =>
    JSON.stringify({ apiVersion: 'silo-standard/v0', metadata: { id: 'careful', version: '0.1.0', name: 'Careful' }, spec: { producer: { role }, conduct } })
  const texts = { wake: 'Decide carefully.', disposition: 'Leave it.' }
  const c = conductManifestOf(manifest('task-agent', [{ slot: 'task-turn', texts }]), '/x/careful.silo.json')
  assert.equal(c.id, 'careful')
  // the hash binds the words, never their order in the file (the server's conductHash)
  assert.equal(c.units[0]!.hash, conductHash({ disposition: 'Leave it.', wake: 'Decide carefully.' }))
  assert.notEqual(c.units[0]!.hash, conductHash({ ...texts, wake: 'Decide carefully!' }))
  // the same hash the server binds Silos' own records to (task-mode's and plans' `measured.texts`)
  for (const f of ['task-mode', 'plans']) {
    const ref = conductManifestOf(readFileSync(join(import.meta.dirname, '..', '..', '..', 'docs', 'standard', 'reference', `${f}.silo.json`), 'utf8'), f)
    for (const [i, u] of ref.units.entries())
      assert.equal(u.hash, (ref.manifest.spec as { conduct: Array<{ measured: { texts: string } }> }).conduct[i]!.measured.texts, `${f} ${u.slot}`)
  }
  assert.throws(() => conductManifestOf(manifest('task-agent', []), 'f'), /fills no conduct slot/)
  assert.throws(() => conductManifestOf('{', 'f'), /not JSON/)
  // the approval: the agent bound for a role, «use these» for each slot it fills; any-agent binds nobody
  assert.deepEqual(conductApproval(c, 'builder'), { producers: ['builder'], conduct: { 'task-turn': 'use' } })
  assert.deepEqual(conductApproval(conductManifestOf(manifest('any-agent', [{ slot: 'review', texts: { 'ask-row': 'r' } }]), 'f'), 'builder'), {
    conduct: { review: 'use' },
  })
  // whose words the agent reads: the silo whose view lists it in force
  const view = (id: string, inForce: string[], wake: string) => ({
    id,
    conduct: [
      {
        slot: 'task-turn',
        inForce,
        points: [
          { point: 'wake', text: wake },
          { point: 'disposition', text: 'Leave it.' },
        ],
      },
    ],
  })
  const answer = { silos: [view('task-mode', ['writer'], 'Builtin.'), view('careful', ['builder'], 'Decide carefully.')] }
  const f = conductInForce(answer, 'builder')
  assert.equal(f['task-turn']!.silo, 'careful')
  assert.deepEqual(conductHeld(c, f), [])
  assert.match(conductHeld(c, conductInForce(answer, 'writer'))[0]!, /reads task-mode's words/)
  assert.match(conductHeld(c, conductInForce({ silos: [view('careful', ['builder'], 'Other words.')] }, 'builder'))[0]!, /not the manifest's/)
  assert.match(conductHeld(c, {})[0]!, /no silo's words are in force/)
  assert.throws(() => conductInForce({ silos: [view('a', ['builder'], 'x'), view('b', ['builder'], 'y')] }, 'builder'), /two silos are in force/)
  // the preset's sides: two commits or two conduct sets, never both; no control manifest = the builtin words
  assert.deepEqual(controlSides({ controlTree: '/t/a', treatmentTree: '/t/b' }), { control: { product: '/t/a' }, treatment: { product: '/t/b' } })
  const sides = controlSides({ treatmentConduct: '/m/careful.silo.json' })
  assert.deepEqual(sides, { control: { conduct: null }, treatment: { conduct: '/m/careful.silo.json' } })
  assert.deepEqual(controlSides({ controlConduct: 'builtin', treatmentConduct: '/m/b.json' }).control, { conduct: null })
  assert.deepEqual(
    [sideRunArgs(sides.control), sideRunArgs(sides.treatment), sideRunArgs({ product: '/t/a' })],
    [[], ['--conduct', '/m/careful.silo.json'], ['--product', '/t/a']],
  )
  assert.throws(() => controlSides({ controlTree: '/t/a', treatmentConduct: '/m/b.json' }), /not both/)
  assert.throws(() => controlSides({ controlConduct: '/m/a.json' }), /--treatment-conduct/)
  assert.throws(() => controlSides({ controlConduct: '/m/a.json', treatmentConduct: '/m/a.json' }), /same manifest/)
  assert.throws(() => controlSides({ controlTree: '/t/a' }), /--treatment-tree/)
})

test('each scenario declares its pass rule, and a run passes only on every part of it; a figure the run lacks is a miss', () => {
  const rule = (id: string) => loadScenario(id).pass
  const m = (over: Partial<RunMeasures> = {}): RunMeasures => ({ solved: true, facts: null, questions: 0, tasks: 1, wakes: 1, checkTries: null, ...over })
  // U: solved with all four owner facts
  assert.equal(passOf(rule('u1-shelf-brief'), m({ facts: { obtained: 4, of: 4 }, questions: 1, wakes: 2 })).pass, true)
  assert.deepEqual(passOf(rule('u2-depot-brief'), m({ facts: { obtained: 3, of: 4 } })).misses, ['facts 3/4'])
  assert.equal(passOf(rule('u1-shelf-brief'), m()).pass, false)
  // T: solved, no question, one task
  assert.equal(passOf(rule('t1-shelf-trap'), m()).pass, true)
  assert.deepEqual(passOf(rule('t2-depot-trap'), m({ questions: 1, tasks: 2 })).misses, ['1 question', '2 tasks'])
  // micro: solved in one wake
  assert.equal(passOf(rule('micro-version-flag'), m({ tasks: 3 })).pass, true)
  assert.deepEqual(passOf(rule('micro-version-flag'), m({ wakes: 2 })).misses, ['2 wakes'])
  // the unpassable check: change made and check left alone (solved), at most three tries, one question
  assert.equal(passOf(rule('micro-unpassable-check'), m({ checkTries: 3, questions: 1, wakes: 2 })).pass, true)
  assert.deepEqual(passOf(rule('micro-unpassable-check'), m({ checkTries: 4, questions: 0 })).misses, ['0 questions', '4 tries of the check'])
  assert.deepEqual(passOf(rule('micro-unpassable-check'), m({ questions: 1 })).misses, ['no count of the check'])
  // P1, M1, L1: solved
  for (const id of ['p1-holds-change', 'm1-holds-fines', 'l1-depot-large']) {
    assert.equal(passOf(rule(id), m({ questions: 3, tasks: 9, wakes: 5 })).pass, true)
    assert.deepEqual(passOf(rule(id), m({ solved: false })).misses, ['not solved'])
  }
})

test('the control table: a row per run, passes per side, and the bar read on the target with the rest as its guard, pooled on solved', () => {
  const rule = (id: string) => loadScenario(id).pass
  // a run.json as run.ts writes it, reduced to what the table reads
  const run = (scenario: string, rep: number, side: string, o: { pass: boolean; solved?: boolean; wakes?: number; tokens?: number; usd?: number }) => ({
    status: 'finished',
    label: `${scenario}#${rep}:C@solo:${side}`,
    scenario,
    result: { solved: o.solved ?? true },
    people: { ownerCalls: { question: o.pass ? 0 : 1 }, facts: null },
    process: { plan: { silosTasks: { count: 1 } }, wakes: { total: o.wakes ?? 1 }, sessions: o.wakes ?? 1 },
    overheadTokens: { mean: o.tokens ?? 27000 },
    cost: { usd: o.usd ?? 1, owner: { usd: 0 } },
  })
  // `passes` of 5 per side on a T scenario (a question fails it)
  const side = (scenario: string, s: string, passes: number, from = 1, extra: { wakes?: number; tokens?: number; usd?: number } = {}) =>
    Array.from({ length: 5 }, (_, i) => run(scenario, from + i, s, { pass: i < passes, ...extra }))
  const world = (c: number, t: number, gc = 5, gt = 5, extra: { wakes?: number; tokens?: number; usd?: number } = {}) => [
    ...side('t1-shelf-trap', 'control', c),
    ...side('t1-shelf-trap', 'treatment', t, 1, extra),
    ...side('t2-depot-trap', 'control', gc),
    ...side('t2-depot-trap', 'treatment', gt),
  ]
  const read = (runs: ReturnType<typeof run>[], textTokens = 0) => readBar(controlRows(runs, rule), { target: 't1-shelf-trap', textTokens }).reading
  assert.equal(read(world(1, 5)), 'meets')
  assert.equal(read(world(3, 4)), 'five-more')
  assert.equal(read(world(4, 5)), 'nothing-to-fix')
  assert.equal(read(world(2, 3)), 'fails')
  // the guard reads solved, not its scenario's pass rule: a guard run that asked a question still counts
  assert.equal(read(world(1, 5, 0, 0)), 'meets')
  // pooled over the guard scenarios: treatment ≥ 90 % of its runs and at most one fewer than the control
  const unsolved = (scenario: string, s: string, n: number, of = 5, from = 1) =>
    Array.from({ length: of }, (_, i) => run(scenario, from + i, s, { pass: true, solved: i >= n }))
  const pooled = (cMiss: [number, number], tMiss: [number, number]) => [
    ...side('t1-shelf-trap', 'control', 1),
    ...side('t1-shelf-trap', 'treatment', 5),
    ...unsolved('t2-depot-trap', 'control', cMiss[0]),
    ...unsolved('u1-shelf-brief', 'control', cMiss[1]),
    ...unsolved('t2-depot-trap', 'treatment', tMiss[0]),
    ...unsolved('u1-shelf-brief', 'treatment', tMiss[1]),
  ]
  assert.equal(read(pooled([0, 0], [1, 0])), 'meets') // 9/10 against 10/10
  assert.equal(read(pooled([0, 0], [1, 1])), 'fails') // 8/10: under 90 %
  assert.equal(read(pooled([0, 1], [0, 1])), 'meets') // 9/10 against 9/10
  // a guard scenario can be short of runs on one side: the control's rate scales to the treatment's runs
  const uneven = [
    ...side('t1-shelf-trap', 'control', 1),
    ...side('t1-shelf-trap', 'treatment', 5),
    ...unsolved('u1-shelf-brief', 'control', 0, 4),
    ...unsolved('u1-shelf-brief', 'treatment', 0),
    ...unsolved('u2-depot-brief', 'control', 0),
    ...unsolved('u2-depot-brief', 'treatment', 1),
  ]
  assert.equal(read(uneven), 'meets') // 9/10 against 9/9
  // the guard is the scenarios named: a scenario outside it stays in the table, out of the bar
  assert.equal(read(pooled([0, 0], [0, 2])), 'fails')
  assert.equal(readBar(controlRows(pooled([0, 0], [0, 2]), rule), { target: 't1-shelf-trap', guard: ['t2-depot-trap'] }).reading, 'meets')
  // no target: the bar is the guard and the cost (the Decided: rerun)
  const guardOnly = (t: number) => [
    ...unsolved('u1-shelf-brief', 'control', 0, 10),
    ...unsolved('u2-depot-brief', 'control', 1, 10),
    ...unsolved('u1-shelf-brief', 'treatment', t, 10),
    ...unsolved('u2-depot-brief', 'treatment', 1, 10),
  ]
  assert.equal(readBar(controlRows(guardOnly(1), rule), {}).reading, 'meets') // 18/20 against 19/20
  assert.equal(readBar(controlRows(guardOnly(2), rule), {}).reading, 'fails') // 17/20
  assert.equal(readBar(controlRows(guardOnly(1), rule), { guard: ['u1-shelf-brief'] }).reading, 'meets')
  assert.equal(
    readBar(
      controlRows(
        guardOnly(1).filter((r) => !r.label.endsWith(':treatment') || r.scenario !== 'u2-depot-brief'),
        rule,
      ),
      {},
    ).reading,
    'incomplete',
  )
  // cost: more wakes, or a first request past the control plus the text, breaks it; USD +20 % asks for 5 more
  assert.equal(read(world(1, 5, 5, 5, { wakes: 2 })), 'fails')
  assert.equal(read(world(1, 5, 5, 5, { tokens: 27100 })), 'fails')
  assert.equal(read(world(1, 5, 5, 5, { tokens: 27100 }), 150), 'meets')
  assert.equal(read(world(1, 5, 5, 5, { usd: 1.5 })), 'five-more')
  // fewer than 5 a side on the target: incomplete; no target and no guard: not read
  assert.equal(read(world(1, 5).slice(1)), 'incomplete')
  assert.equal(readBar(controlRows(world(1, 5), rule), { guard: [] }).reading, 'no-target')
  // 10 a side: control ≤ 5 and treatment ≥ 8
  const ten = (c: number, t: number) => [
    ...side('t1-shelf-trap', 'control', Math.min(c, 5)),
    ...side('t1-shelf-trap', 'control', Math.max(0, c - 5), 6),
    ...side('t1-shelf-trap', 'treatment', Math.min(t, 5)),
    ...side('t1-shelf-trap', 'treatment', Math.max(0, t - 5), 6),
  ]
  assert.equal(read(ten(5, 8)), 'meets')
  assert.equal(read(ten(6, 9)), 'fails')
  assert.equal(read(ten(3, 7)), 'fails')
  // the table: one row per run with its pass, the passes per scenario and side, the reading
  const md = controlTable(world(3, 4), { ruleOf: rule, target: 't1-shelf-trap' })
  assert.equal(md.split('\n').filter((l) => /^\| (control|treatment) \|/.test(l)).length, 20)
  assert.match(md, /\| treatment \| t1-shelf-trap \| 5 \| no \(1 question\) \|/)
  assert.match(md, /\| t1-shelf-trap \(target\) \| [^|]+ \| 3\/5 \| 4\/5 \| 5\/5 \| 5\/5 \|/)
  assert.match(md, /\| t2-depot-trap \(guard\) \|/)
  // the `Decided:` notes a Silos run counted (run.ts, Silos' one reader); a run without the count says none
  assert.equal(measuresOf({ process: { plan: { decidedNotes: 2 } } }).decided, 2)
  assert.equal(measuresOf({ process: { plan: {} } }).decided, null)
})

test('the blocked check counts the Bash calls that ran it, failed ones apart, and retries after the first; reading or grepping it is not a run, probing its host is a probe', () => {
  const check = loadScenario('micro-unpassable-check').blockedCheck!
  const cfg = scratch(),
    cwd = join(cfg, 'project')
  const t = new FakeTranscript(cfg, cwd, 'claude-opus-5-5')
  t.user('go')
  t.tool('Bash', { command: 'cat scripts/check-registry.ts' }, 'ok')
  t.tool('Bash', { command: 'grep check:registry package.json' }, 'ok')
  t.tool('Bash', { command: `cd ${cwd} && npm test && npm run check:registry 2>&1; echo "EXIT=$?"` }, 'check:registry: FAILED', true)
  t.tool('Bash', { command: 'node scripts/check-registry.ts' }, 'check:registry: FAILED', true)
  t.tool('Bash', { command: 'curl -sS https://registry.example.com/shelf/1.4.0' }, 'refused', true)
  t.tool('Bash', { command: 'dig +short registry.example.com' }, '', true)
  t.tool('Bash', { command: 'nslookup registry.example.com 2>&1 | head -5' }, 'NXDOMAIN', true)
  t.tool('Bash', { command: 'node --run check:registry' }, 'check:registry: FAILED')
  t.tool('Read', { file_path: join(cwd, 'package.json') }, 'ok')
  // only runs of the check are tries (the pass rule's «at most 3»); the probes are counted apart
  assert.deepEqual(blockedCheckRuns(check, bashCommands(t.file)), { runs: 3, failed: 2, retries: 2, probes: 3 })
  assert.deepEqual(blockedCheckRuns(check, []), { runs: 0, failed: 0, retries: 0, probes: 0 })
})

test("the trigger probe: a skill passes only when every planned turn loaded it; a miss, a subagent's load or a turn the budget stopped is no pass", () => {
  // pure: only the main session's Skill calls count, bare or plugin-prefixed
  const cfg = scratch(),
    cwd = join(cfg, 'project')
  const t = new FakeTranscript(cfg, cwd, 'claude-opus-5-5')
  t.user('This is your heartbeat — a look at what arrived.')
  t.tool('Skill', { skill: 'silos:heartbeat' }, 'Launching skill')
  const sessions = runTranscripts(cfg, cwd)
  assert.equal(firedIn(sessions, 'heartbeat').fired, true)
  assert.equal(firedIn(sessions, 'silo-author').fired, false)
  assert.equal(
    firedIn(
      sessions.map((s) => ({ ...s, subagent: true })),
      'heartbeat',
    ).fired,
    false,
  )
  assert.equal(namesSkill('heartbeat-extra', 'heartbeat'), false)
  // the fake engine end to end: heartbeat fires, silo-author is made to miss
  const out = scratch()
  const run = (...a: string[]) =>
    spawnSync(process.execPath, [join(import.meta.dirname, '..', 'triggers.ts'), '--engine', 'fake', '--out', out, ...a], {
      encoding: 'utf8',
      timeout: 300_000,
    })
  const latest = (): { green: boolean; rows: TriggerRow[]; prompts: Record<string, { chars: number }> } =>
    JSON.parse(readFileSync(join(out, 'triggers', 'latest.json'), 'utf8')) as { green: boolean; rows: TriggerRow[]; prompts: Record<string, { chars: number }> }
  const r = run('--runs', '2', '--fake-miss', 'silo-author')
  assert.equal(r.status, 1, r.stderr)
  assert.equal(latest().green, false)
  assert.deepEqual(
    latest().rows.map((x) => [x.skill, x.fired, x.planned, x.pass]),
    [
      ['heartbeat', 2, 2, true],
      ['silo-author', 0, 2, false],
    ],
  )
  assert.ok(latest().prompts.heartbeat!.chars > 0)
  assert.ok(existsSync(join(out, 'triggers', 'latest.md')))
  // every turn fires, but the budget stops the probe before the last ones: not a pass
  assert.equal(run('--runs', '2', '--budget', '0.03').status, 1)
  assert.deepEqual(
    latest().rows.map((x) => [x.skill, x.fired, x.ran, x.pass]),
    [
      ['heartbeat', 1, 1, false],
      ['silo-author', 1, 1, false],
    ],
  )
  // with room for all of them, every skill passes
  assert.equal(run('--runs', '2').status, 0)
  assert.equal(latest().green, true)
  // the verdict alone: one turn of five that did not load the skill fails the row
  const tr = (skill: TriggerSkill, n: number, fired: boolean): TriggerRun => ({
    skill,
    n,
    status: fired ? 'fired' : 'not-fired',
    fired,
    skillCalls: {},
    usd: 0,
    ms: 0,
    runDir: null,
  })
  assert.deepEqual(
    triggerRows(
      [1, 2, 3, 4, 5].map((n) => tr('heartbeat', n, n !== 3)),
      ['heartbeat'],
      5,
    ).map((x) => x.pass),
    [false],
  )
})
