// ChangesReview — what ONE turn changed in the conversation's folder, read
// like a review: the files on the left, each file's patch on the right, and
// a comment on any line. The comments go to the agent as one message (typed
// into its console, or sent as a chat message) — the conversation is where a
// review is answered. Reached from the column's «Changes» block.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, X } from 'lucide-react'
import { api } from '../lib/api'
import { useStore } from '../store'
import { useModalBehavior } from './Modal'
import { commentsMessage, parsePatch, type LineComment, type PatchFile, type PatchLine } from '../lib/patch'
import type { ChangedFile, TurnChange, TurnPatch } from '../lib/types'

const STATUS_MARK: Record<ChangedFile['status'], string> = { added: 'A', modified: 'M', deleted: 'D', renamed: 'R' }
const STATUS_TONE: Record<ChangedFile['status'], string> = {
  added: 'text-emerald-600',
  modified: 'text-ink-2',
  deleted: 'text-rose-600',
  renamed: 'text-ink-2',
}

const clock = (ms: number): string => new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
const lineKey = (path: string, l: PatchLine): string => `${path}\u0000${l.kind === 'del' ? 'old' : 'new'}\u0000${l.kind === 'del' ? l.oldNo : l.newNo}`

export function ChangesReview({ folder, id, change, onClose }: { folder: string; id: string; change: TurnChange; onClose: () => void }) {
  const cardRef = useRef<HTMLDivElement>(null)
  useModalBehavior(cardRef, onClose)
  const [data, setData] = useState<TurnPatch | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [comments, setComments] = useState<Record<string, LineComment>>({})
  const [editing, setEditing] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const inConsole = useStore((s) => s.chatMode === 'console')
  useEffect(() => {
    let alive = true
    api
      .changePatch(folder, id, change.key)
      .then((d) => {
        if (alive) setData(d)
      })
      .catch((e: unknown) => {
        if (alive) setError(e instanceof Error ? e.message : String(e))
      })
    return () => {
      alive = false
    }
  }, [folder, id, change.key])
  const files = useMemo(() => (data ? parsePatch(data.patch) : []), [data])
  const byPath = useMemo(() => new Map(files.map((f) => [f.path, f])), [files])
  const list = Object.values(comments).filter((c) => c.text.trim() !== '')

  async function send(): Promise<void> {
    if (list.length === 0) return
    setSending(true)
    setError(null)
    try {
      const text = commentsMessage(list)
      if (inConsole) await api.consoleSend(id, text)
      else await useStore.getState().send(text)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setSending(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-40 bg-ink/15"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-label="Changes of a turn"
        tabIndex={-1}
        data-testid="changes-review"
        className="sheet-in absolute inset-y-0 right-0 flex w-full flex-col border-l border-line bg-canvas outline-none lg:w-[min(84rem,94vw)]"
      >
        <header className="flex shrink-0 items-start gap-3 border-b border-line px-5 pb-3 pt-4">
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-[22px] leading-tight text-ink">Changed in this turn</h2>
            <p className="mt-0.5 font-mono text-[11px] text-ink-2">
              {clock(change.startAt)} → {clock(change.endAt)} · {change.files} {change.files === 1 ? 'file' : 'files'} ·{' '}
              <span className="text-emerald-600">+{change.additions}</span> <span className="text-rose-600">−{change.deletions}</span> · everything written in
              the folder meanwhile
            </p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="mt-1 rounded-md p-1 text-ink-2 hover:bg-panel hover:text-ink">
            <X size={16} />
          </button>
        </header>
        {data === null ? (
          <p className="flex flex-1 items-center justify-center gap-2 text-xs text-ink-2">
            {error ? (
              <span className="text-terracotta-strong">{error}</span>
            ) : (
              <>
                <Loader2 size={13} className="animate-spin" aria-hidden="true" /> Loading…
              </>
            )}
          </p>
        ) : (
          <div className="flex min-h-0 flex-1">
            <nav aria-label="Changed files" className="hidden w-64 shrink-0 overflow-y-auto border-r border-line py-2 md:block">
              {data.changed.map((f) => (
                <a
                  key={f.path}
                  href={`#change-${encodeURIComponent(f.path)}`}
                  title={f.from ? `${f.from} → ${f.path}` : f.path}
                  onClick={(e) => {
                    e.preventDefault()
                    document.getElementById(`change-${f.path}`)?.scrollIntoView({ block: 'start' })
                  }}
                  className="flex items-center gap-2 px-4 py-1 text-[12px] hover:bg-panel"
                >
                  <span className={`w-3 shrink-0 font-mono text-[10px] ${STATUS_TONE[f.status]}`}>{STATUS_MARK[f.status]}</span>
                  <span className="min-w-0 flex-1 truncate text-ink">{f.path}</span>
                  <span className="shrink-0 font-mono text-[10px] text-ink-3">{f.additions === null ? 'bin' : `+${f.additions} −${f.deletions}`}</span>
                </a>
              ))}
            </nav>
            <div className="min-w-0 flex-1 overflow-y-auto pb-10">
              {data.truncated ? (
                <p className="border-b border-line px-5 py-2 text-xs text-terracotta-strong">
                  This change is too large to show whole — the first part is below; every file is listed.
                </p>
              ) : null}
              {data.changed.map((f) => (
                <FileDiff
                  key={f.path}
                  file={f}
                  patch={byPath.get(f.path)}
                  comments={comments}
                  editing={editing}
                  onEdit={setEditing}
                  onComment={(k, c) =>
                    setComments((all) => {
                      const next = { ...all }
                      if (c === null) delete next[k]
                      else next[k] = c
                      return next
                    })
                  }
                />
              ))}
            </div>
          </div>
        )}
        <footer className="flex shrink-0 items-center gap-3 border-t border-line px-5 py-3">
          <p className="min-w-0 flex-1 text-[11px] text-ink-2">
            {list.length === 0
              ? 'Click a line to comment on it.'
              : inConsole
                ? 'Your comments are typed into the console as one message.'
                : 'Your comments are sent as one message.'}
            {error && data !== null ? <span className="ml-2 text-terracotta-strong">{error}</span> : null}
          </p>
          <button
            type="button"
            disabled={list.length === 0 || sending}
            onClick={() => void send()}
            data-testid="changes-send"
            className="rounded-md bg-terracotta-strong px-3 py-1.5 text-xs font-medium text-on-terracotta disabled:opacity-40"
          >
            {sending ? 'Sending…' : list.length === 0 ? 'Send comments' : `Send ${list.length} ${list.length === 1 ? 'comment' : 'comments'} to the agent`}
          </button>
        </footer>
      </div>
    </div>
  )
}

function FileDiff({
  file,
  patch,
  comments,
  editing,
  onEdit,
  onComment,
}: {
  file: ChangedFile
  patch: PatchFile | undefined
  comments: Record<string, LineComment>
  editing: string | null
  onEdit: (k: string | null) => void
  onComment: (k: string, c: LineComment | null) => void
}) {
  return (
    <section id={`change-${file.path}`} className="border-b border-line">
      <h3 className="sticky top-0 z-10 flex items-center gap-2 border-b border-line bg-panel px-5 py-1.5 font-mono text-[12px] text-ink">
        <span className={`text-[10px] ${STATUS_TONE[file.status]}`}>{STATUS_MARK[file.status]}</span>
        <span className="min-w-0 flex-1 truncate">
          {file.from ? `${file.from} → ` : ''}
          {file.path}
        </span>
        <span className="shrink-0 text-[10px] text-ink-3">
          {file.additions === null ? (
            'binary'
          ) : (
            <>
              <span className="text-emerald-600">+{file.additions}</span> <span className="text-rose-600">−{file.deletions}</span>
            </>
          )}
        </span>
      </h3>
      {!patch || patch.hunks.length === 0 ? (
        <p className="px-5 py-2 text-xs text-ink-3">
          {file.additions === null || patch?.binary
            ? 'A binary file — nothing to read.'
            : file.status === 'renamed'
              ? 'Renamed, same content.'
              : patch
                ? 'No lines changed (its mode did).'
                : 'Not shown — the change was cut before this file.'}
        </p>
      ) : (
        <div className="overflow-x-auto font-mono text-[12px] leading-[1.55]">
          {patch.hunks.map((h, hi) => (
            <div key={hi} className="min-w-max">
              <div className="bg-panel/60 px-5 py-0.5 text-[11px] text-ink-3">{h.header}</div>
              {h.lines.map((l, li) => {
                const k = lineKey(file.path, l)
                const c = comments[k]
                const tone = l.kind === 'add' ? 'bg-emerald-500/10' : l.kind === 'del' ? 'bg-rose-500/10' : ''
                return (
                  <div key={li}>
                    <div
                      role="button"
                      tabIndex={0}
                      aria-label={`Comment on line ${l.newNo ?? l.oldNo}`}
                      onClick={() => onEdit(k)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') onEdit(k)
                      }}
                      className={`flex cursor-pointer ${tone} hover:brightness-95`}
                    >
                      <span className="w-12 shrink-0 select-none pr-2 text-right text-ink-3">{l.oldNo ?? ''}</span>
                      <span className="w-12 shrink-0 select-none pr-2 text-right text-ink-3">{l.newNo ?? ''}</span>
                      <span className={`w-4 shrink-0 select-none ${l.kind === 'add' ? 'text-emerald-600' : l.kind === 'del' ? 'text-rose-600' : 'text-ink-3'}`}>
                        {l.kind === 'add' ? '+' : l.kind === 'del' ? '−' : ''}
                      </span>
                      <span className="whitespace-pre pr-6 text-ink">{l.text === '' ? ' ' : l.text}</span>
                    </div>
                    {editing === k || c ? (
                      <CommentBox
                        value={c?.text ?? ''}
                        open={editing === k}
                        onOpen={() => onEdit(k)}
                        onSave={(text) => {
                          onComment(
                            k,
                            text.trim() === ''
                              ? null
                              : {
                                  path: file.path,
                                  line: (l.kind === 'del' ? l.oldNo : l.newNo) ?? 0,
                                  side: l.kind === 'del' ? 'old' : 'new',
                                  quote: l.text,
                                  text,
                                },
                          )
                          onEdit(null)
                        }}
                      />
                    ) : null}
                  </div>
                )
              })}
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

function CommentBox({ value, open, onOpen, onSave }: { value: string; open: boolean; onOpen: () => void; onSave: (text: string) => void }) {
  const [text, setText] = useState(value)
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (open) ref.current?.focus()
  }, [open])
  if (!open) {
    return (
      <button
        type="button"
        onClick={onOpen}
        className="sticky left-0 my-1 ml-28 block max-w-[60ch] whitespace-pre-wrap rounded-md border border-line bg-canvas px-3 py-1.5 text-left font-sans text-[12.5px] text-ink hover:border-terracotta"
      >
        {value}
      </button>
    )
  }
  return (
    <div className="sticky left-0 my-1 ml-28 w-[min(60ch,70vw)] rounded-md border border-terracotta bg-canvas p-2 font-sans">
      <textarea
        ref={ref}
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={2}
        placeholder="What should change here?"
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault()
            onSave(text)
          }
          if (e.key === 'Escape') {
            e.stopPropagation()
            onSave(value)
          }
        }}
        className="block w-full resize-y bg-transparent text-[12.5px] text-ink outline-none placeholder:text-ink-3"
      />
      <div className="mt-1 flex justify-end gap-2 text-[11px]">
        {value !== '' ? (
          <button type="button" onClick={() => onSave('')} className="text-ink-2 hover:text-terracotta-strong">
            Remove
          </button>
        ) : null}
        <button type="button" onClick={() => onSave(value)} className="text-ink-2 hover:text-ink">
          Cancel
        </button>
        <button type="button" onClick={() => onSave(text)} className="font-medium text-terracotta-strong">
          Keep comment
        </button>
      </div>
    </div>
  )
}
