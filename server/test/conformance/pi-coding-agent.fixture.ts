// Pi's conformance fixture: a PiReader over a throwaway sessions folder with
// one session file, joined to a SessionIndex behind an empty Claude reader,
// the way compose.ts joins every non-fallback reader.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { piCodingAgent } from '../../src/harnesses/pi-coding-agent/index.js'
import { PiReader } from '../../src/harnesses/pi-coding-agent/reader.js'
import { ClaudeReader } from '../../src/harnesses/claude-code/reader.js'
import { SessionIndex } from '../../src/session-index.js'
import { onCleanup, type ConformanceFixture, type ReaderUnderTest } from './contract.js'

/** One Pi session file (format v3) as its lines. */
export function piSessionLines(id: string, cwd: string): string {
  const at = '2026-11-03T10:00:00.000Z'
  return (
    [
      { type: 'session', version: 3, id, timestamp: at, cwd },
      { type: 'message', id: 'a1', parentId: null, timestamp: at, message: { role: 'user', content: [{ type: 'text', text: 'hello' }], timestamp: 1 } },
      {
        type: 'message',
        id: 'a2',
        parentId: 'a1',
        timestamp: at,
        message: {
          role: 'assistant',
          content: [{ type: 'text', text: 'hi' }],
          provider: 'example',
          model: 'model-1',
          usage: { input: 10, output: 2, cacheRead: 0, cacheWrite: 0, cost: { total: 0.001 } },
          stopReason: 'stop',
          timestamp: 2,
        },
      },
    ]
      .map((l) => JSON.stringify(l))
      .join('\n') + '\n'
  )
}

async function piReader(): Promise<ReaderUnderTest> {
  const base = mkdtempSync(join(tmpdir(), 'conf-pi-'))
  const sessions = join(base, 'sessions', '--home-user-proj--')
  mkdirSync(sessions, { recursive: true })
  writeFileSync(join(sessions, '2026-11-03T10-00-00-000Z_pi_conf1.jsonl'), piSessionLines('pi_conf1', '/home/user/proj'))
  const reader = new PiReader({ sessionsDir: join(base, 'sessions'), dataDir: join(base, 'data') })
  const emptyRoot = join(base, 'projects')
  mkdirSync(emptyRoot)
  const index = new SessionIndex(new ClaudeReader(emptyRoot, join(base, 'cache.json')))
  index.addReader(reader)
  await index.init()
  onCleanup(() => {
    index.stopHeartbeat()
    reader.stop()
    rmSync(base, { recursive: true, force: true })
  })
  return {
    harness: 'pi-coding-agent',
    ownsId: (x) => reader.ownsId(x),
    index,
    list: () => reader.list(),
    victim: { folder: '-home-user-proj', id: 'pi_conf1' },
    reader,
    unknown: { folder: '-home-user-proj', id: 'pi_never_seen' },
  }
}

export const fixture: ConformanceFixture = {
  harness: piCodingAgent,
  provider: { id: 'prov', kind: 'harness-native', label: 'Conf', harness: 'pi-coding-agent', providerId: 'example' },
  sampleId: 'pi_x',
  resumeId: 'pi_x',
  reader: piReader,
  fileBacked: false,
  // an id it never knew: remove() says so, the index stays silent
  unknownRemove: false,
}
