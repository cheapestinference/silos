// fence-of.mts — the deny rules a bed's Silos launches its agent with (its
// territory fence, territory.ts makeTerritory), computed from the bed's data
// dir the way the bed's server computes it, printed as JSON on stdout. The
// rig needs the rules themselves to count the sandbox mounts they cost
// (lib/sandbox-mounts.ts); the server's API reports only how many there are
// (an agent may read its own count, never the map of other projects).
// Runs under tsx (it imports server/src):
//
//   tsx bench/method/fence-of.mts --data <bed>/silos-data --home <bed>/home --agent <id>
//
// Reads only. No server, no engine, no network.
import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import '../../server/src/harnesses/index.js'
import { AgentRegistry } from '../../server/src/agent-registry.js'
import { makeTerritory } from '../../server/src/territory.js'
import { TerritoryStore } from '../../server/src/territory-store.js'
import { projectsFolderOf } from '../../server/src/project-folder.js'

const argv = process.argv.slice(2)
const flag = (n: string): string => {
  const i = argv.indexOf(`--${n}`)
  const v = i >= 0 ? argv[i + 1] : undefined
  if (!v) {
    console.error('usage: tsx bench/method/fence-of.mts --data <dir> --home <dir> --agent <id>')
    process.exit(2)
  }
  return v
}
const dataDir = flag('data'),
  home = flag('home'),
  agentId = flag('agent')
// The registry loads a COPY: AgentRegistry.load() re-saves what it
// normalizes, and a write from this process is not the server's sealed write
// (seals.ts) — the bed's Silos took it for an outside edit and set it aside.
const scratch = mkdtempSync(join(tmpdir(), 'fence-of-'))
if (existsSync(join(dataDir, 'agents.json'))) copyFileSync(join(dataDir, 'agents.json'), join(scratch, 'agents.json'))
const registry = new AgentRegistry(join(scratch, 'agents.json'))
registry.load()
rmSync(scratch, { recursive: true, force: true })
const store = new TerritoryStore(dataDir)
store.load()
const territory = makeTerritory({
  registry,
  store,
  home,
  dataDir,
  agentState: { pathFor: (id: string) => join(dataDir, 'agent-state', id) },
  projectsFolder: () => projectsFolderOf(home),
})
const fence = territory.fenceFor(agentId)
process.stdout.write(`${JSON.stringify({ agentId, deny: fence?.permissions.deny ?? [] })}\n`)
