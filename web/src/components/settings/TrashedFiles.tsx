// Settings › Maintenance › Trashed files — the one house of what the trash
// door moved (server/src/trash-door.ts): an agent asked, the server moved it
// to ~/.silos/trash, kept 30 days. Each row: what, from where, who and in
// which conversation (a door to it), when, when it empties, Restore. This
// list is also the audit trail: it lasts as long as the thing. Restore never
// replaces what is at the original name — the server says why when it can't.
import { useEffect, useState } from 'react'
import { ChevronRight, RotateCcw } from 'lucide-react'
import { useStore } from '../../store'
import { api } from '../../lib/api'
import { relTime } from '../../lib/rel-time'
import type { TrashedFile } from '../../lib/types'

const DAY = 86_400_000
const dirOf = (p: string): string => p.slice(0, Math.max(1, p.lastIndexOf('/')))
const HOW = { own: 'from its own project', approved: 'you approved it', desk: 'from your desk' } as const

export function TrashedFiles() {
  const [files, setFiles] = useState<TrashedFile[] | null>(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [said, setSaid] = useState<{ id: string; text: string } | null>(null)
  const [again, setAgain] = useState(0)
  const openSession = useStore((s) => s.openSession)
  useEffect(() => {
    let cancelled = false
    Promise.resolve(api.trashDoor?.files())
      .then((f) => {
        if (!cancelled) setFiles(f ?? [])
      })
      .catch(() => {
        if (!cancelled) setFiles([])
      })
    return () => {
      cancelled = true
    }
  }, [again])
  if (files === null) return null
  const now = Date.now()
  const restore = async (f: TrashedFile): Promise<void> => {
    setBusy(f.id)
    try {
      await api.trashDoor.restore(f.id)
      setSaid({ id: '', text: `${f.name} is back in ${dirOf(f.path)}.` })
    } catch (e) {
      setSaid({ id: f.id, text: e instanceof Error ? e.message : String(e) })
    }
    setBusy(null)
    setAgain((n) => n + 1)
  }
  return (
    <div className="mt-2 text-[12px] text-ink-2" data-testid="trashed-files">
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex items-center gap-1 text-left hover:text-ink">
        <ChevronRight size={12} aria-hidden="true" className={`shrink-0 transition-transform duration-150 ${open ? 'rotate-90' : ''}`} />
        {files.length === 0 ? 'No trashed files' : `${files.length} trashed ${files.length === 1 ? 'file' : 'files'}`} — what agents moved to the trash,
        restorable for 30 days
      </button>
      {open ? (
        <div className="mt-1.5 pl-4">
          {said && said.id === '' ? (
            <p className="mb-1.5 text-ink" role="status">
              {said.text}
            </p>
          ) : null}
          {files.length === 0 ? (
            <p className="max-w-prose leading-relaxed">
              When an agent asks Silos to delete something of value, it lands here for 30 days instead of being gone.
            </p>
          ) : (
            <ul role="list" className="divide-y divide-line/70 border-y border-line/70">
              {files.map((f) => {
                const days = Math.max(0, Math.ceil((Date.parse(f.keptUntil) - now) / DAY))
                return (
                  <li key={f.id} className="flex items-start gap-3 py-2" data-testid={`trashed-${f.id}`}>
                    <div className="min-w-0 flex-1">
                      <p className="flex items-baseline gap-2">
                        <span className="truncate font-mono text-[12.5px] text-ink" title={f.path}>
                          {f.name}
                          {f.type === 'dir' ? '/' : ''}
                        </span>
                        {f.type === 'link' ? <span className="shrink-0 rounded border border-line px-1 font-mono text-[10px]">link</span> : null}
                        {f.changed ? (
                          <span className="shrink-0 text-[11px] text-terracotta-strong" title="What is in the trash is not the file that was approved">
                            not what was approved
                          </span>
                        ) : null}
                      </p>
                      <p className="truncate font-mono text-[10.5px]" title={dirOf(f.path)}>
                        {dirOf(f.path)}
                      </p>
                      <p className="mt-0.5 leading-snug">
                        <span className="text-ink">{f.byName}</span> · {HOW[f.how]}
                        {f.session && f.sessionFolder ? (
                          <>
                            {' '}
                            ·{' '}
                            <button
                              type="button"
                              onClick={() => void openSession(f.sessionFolder!, f.session!)}
                              className="underline decoration-line underline-offset-2 hover:text-terracotta-strong"
                            >
                              its conversation ›
                            </button>
                          </>
                        ) : null}
                        {' · '}
                        {relTime(Date.parse(f.at), now)}
                      </p>
                      <p className="italic leading-snug">“{f.reason}”</p>
                      {said?.id === f.id ? (
                        <p className="mt-0.5 text-terracotta-strong" role="alert">
                          {said.text}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className="whitespace-nowrap font-mono text-[11px] tabular-nums">
                        {days === 0 ? 'empties today' : `empties in ${days} ${days === 1 ? 'day' : 'days'}`}
                      </span>
                      <button
                        type="button"
                        disabled={busy === f.id}
                        onClick={() => void restore(f)}
                        className="inline-flex items-center gap-1 rounded-full border border-line px-2 py-0.5 text-[11px] text-ink hover:border-terracotta hover:text-terracotta-strong disabled:opacity-50"
                      >
                        <RotateCcw size={11} aria-hidden="true" />
                        {busy === f.id ? 'Restoring…' : 'Restore'}
                      </button>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  )
}
