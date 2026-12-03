// smoke-signin.ts — is the bench's credential good? Without spending a
// token: one Agent SDK session in a fresh, empty config dir (removed after)
// with CLAUDE_CODE_OAUTH_TOKEN = $BENCH_OAUTH_TOKEN, asked only for its
// initialization and account info (no prompt is ever sent, so no model call
// and no transcript), then closed. The token is never printed.
// Exit 0 = signed in · 2 = BENCH_OAUTH_TOKEN unset · 3 = not signed in.
//
//   node bench/method/smoke-signin.ts [--claude <path>]
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { query, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { dropBedTmp, engineEnv, findRealClaude, makeBed, redact, requireToken } from './lib/env.ts'
import { removeTree } from './lib/fsutil.ts'

const argv = process.argv.slice(2)
const i = argv.indexOf('--claude')
let token: string
try {
  token = requireToken()
} catch (e) {
  console.error((e as Error).message)
  process.exit(2)
}
const dir = mkdtempSync(join(tmpdir(), 'bench-signin-'))
const claude = findRealClaude(i >= 0 ? argv[i + 1] : undefined)
const bed = makeBed(dir, 'bed', claude, { model: 'claude-haiku-5-5', effort: 'low' })

// a prompt stream that never yields: the session initializes and waits
let release: () => void = () => {}
async function* never(): AsyncGenerator<SDKUserMessage> {
  await new Promise<void>((r) => {
    release = r
  })
}
const q = query({
  prompt: never(),
  options: { cwd: bed.tmp, env: engineEnv(bed, token), pathToClaudeCodeExecutable: claude, settingSources: [], persistSession: false },
})
let code = 3
try {
  const timer = setTimeout(() => {
    console.error('no answer from Claude Code in 60 s')
    q.close()
  }, 60_000)
  const init = await q.initializationResult()
  const acct = await q.accountInfo()
  clearTimeout(timer)
  const signedIn = acct.apiProvider === 'firstParty' && (acct.tokenSource !== undefined || acct.subscriptionType !== undefined)
  console.log(
    JSON.stringify({
      signedIn,
      subscriptionType: acct.subscriptionType ?? null,
      tokenSource: acct.tokenSource ?? null,
      organization: acct.organization ? 'set' : null,
      models: Array.isArray((init as { models?: unknown[] }).models) ? (init as { models: unknown[] }).models.length : null,
    }),
  )
  // shape of the token, never its value: setup-token prints a long line a
  // terminal may wrap, and a pasted break or cut makes every call 401
  const shape = { length: token.length, prefix: token.startsWith('sk-ant-oat'), whitespace: /\s/.test(token) }
  // one real call, a few tokens on Haiku: initialization alone accepts a bad token
  let callOk = false
  if (signedIn) {
    const probe = query({
      prompt: 'Reply with the single word OK.',
      options: {
        cwd: bed.tmp,
        env: engineEnv(bed, token),
        pathToClaudeCodeExecutable: claude,
        settingSources: [],
        persistSession: false,
        maxTurns: 1,
        model: 'claude-haiku-5-5',
      },
    })
    for await (const m of probe) {
      if (m.type === 'result') {
        callOk = m.subtype === 'success' && !(m as { is_error?: boolean }).is_error
        if (!callOk) console.error(`real call failed: ${redact(JSON.stringify(m).slice(0, 300))}`)
      }
    }
  }
  console.log(JSON.stringify({ token: shape, callOk }))
  code = signedIn && callOk ? 0 : 3
} catch (e) {
  console.error(`not signed in: ${redact(e instanceof Error ? e.message : String(e))}`)
} finally {
  release()
  q.close()
  dropBedTmp(bed)
  removeTree(dir)
}
process.exit(code)
