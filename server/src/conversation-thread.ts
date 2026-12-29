// conversation-thread.ts — ONE conversation as the processes of the System
// silo see it (silos/processes.ts): a `/clear` rotates the session id, so a
// conversation is its THREAD — the tip it continues at now (the most
// recently active descendant, lineage.recentTipOf) and every id the tip
// descends from. The process records attribute by any of those ids (the
// session a process inherited at its birth). Read by the engine's
// conversation lookup (index.ts), a conversation's processes route and the
// trash's «also stop» (server.ts) — one rule for all three.
import type { Ancestry } from './ancestry.js'
import type { LineageStore } from './lineage.js'
import type { SessionMeta } from './types.js'

export interface ThreadDeps {
  /** The indexed session with this id (the index's own O(1) read): a
   *  thread is resolved for every conversation of a pass, so it never
   *  walks the whole index. */
  metaById: (id: string) => SessionMeta | null | undefined
  lineage: Pick<LineageStore, 'recentTipOf'> | null | undefined
  ancestry: Pick<Ancestry, 'ancestorIdsOf'>
}

export function conversationThread(meta: SessionMeta, d: ThreadDeps): { tip: SessionMeta; ids: string[] } {
  // a lineage key is `<folder>/<id>`: the session with that id, when it is
  // indexed under that folder
  const byKey = (k: string): SessionMeta | null => {
    const m = d.metaById(k.slice(k.lastIndexOf('/') + 1))
    return m && `${m.folder}/${m.id}` === k ? m : null
  }
  const tip = d.lineage ? (byKey(d.lineage.recentTipOf(`${meta.folder}/${meta.id}`, (k) => byKey(k)?.mtime ?? null)) ?? meta) : meta
  return { tip, ids: [...new Set([meta.id, tip.id, ...d.ancestry.ancestorIdsOf(tip, true)])] }
}
