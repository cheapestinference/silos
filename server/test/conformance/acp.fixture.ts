// The ACP engines' conformance fixture: one engine built from an entry (the
// way the operator's file gives it), its reader over a throwaway folder with
// one conversation Silos kept. It is not a built-in engine: the suite
// registers it for the run (`suiteRegisters`).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { acpHarness } from '../../src/harnesses/acp/index.js'
import { AcpReader } from '../../src/harnesses/acp/reader.js'
import { ClaudeReader } from '../../src/harnesses/claude-code/reader.js'
import { SessionIndex } from '../../src/session-index.js'
import { onCleanup, type ConformanceFixture, type ReaderUnderTest } from './contract.js'

const ID = 'acp-conf'
const harness = acpHarness({ id: ID, label: 'ACP Conf', command: ['acp-conf-agent', 'acp'] })

async function reader(): Promise<ReaderUnderTest> {
  const base = mkdtempSync(join(tmpdir(), 'conf-acp-'))
  const dir = join(base, 'data', 'added-engines', ID)
  mkdirSync(dir, { recursive: true })
  const at = '2026-11-03T10:00:00.000Z'
  writeFileSync(
    join(dir, `acp_${ID}_1.jsonl`),
    [
      { type: 'session', id: `acp_${ID}_1`, engine: ID, cwd: '/home/user/proj', at },
      { type: 'user', text: 'hello', at },
      { type: 'assistant', at, text: 'hi', tools: [], stop: 'end_turn' },
    ]
      .map((l) => JSON.stringify(l))
      .join('\n') + '\n',
  )
  const r = new AcpReader(ID, dir)
  const emptyRoot = join(base, 'projects')
  mkdirSync(emptyRoot)
  const index = new SessionIndex(new ClaudeReader(emptyRoot, join(base, 'cache.json')))
  index.addReader(r)
  await index.init()
  onCleanup(() => {
    index.stopHeartbeat()
    r.stop()
    rmSync(base, { recursive: true, force: true })
  })
  return {
    harness: ID,
    ownsId: (x) => r.ownsId(x),
    index,
    list: () => r.list(),
    victim: { folder: '-home-user-proj', id: `acp_${ID}_1` },
    reader: r,
    unknown: { folder: '-home-user-proj', id: `acp_${ID}_never_seen` },
  }
}

export const fixture: ConformanceFixture = {
  harness,
  suiteRegisters: true,
  provider: { id: 'prov', kind: 'harness-native', label: 'Conf', harness: ID, providerId: 'own' },
  sampleId: `acp_${ID}_x`,
  resumeId: `acp_${ID}_x`,
  reader,
  fileBacked: false,
  unknownRemove: false,
}
