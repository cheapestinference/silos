// ChangedOnDisk.tsx — an editor's save was refused because somebody (an
// agent, another tab) wrote the file since it was opened (409 «file-changed»,
// server file-version.ts). Shown in the editor in the place of its buttons,
// MachineSaveConfirm's shape: keep editing, read what the file holds now, or
// overwrite it on purpose. Overwriting re-sends the version the refusal
// named, so a file that moves once more asks once more.
import { ApiError } from '../lib/api'

/** What the file holds now, when `e` is that refusal; null version = it is gone. */
export function changedOnDisk(e: unknown): { version: string | null } | null {
  if (!(e instanceof ApiError) || e.status !== 409) return null
  const body = e.body as { code?: string; version?: string | null } | null
  return body?.code === 'file-changed' ? { version: body.version ?? null } : null
}

export function ChangedOnDisk({
  gone,
  busy,
  onReload,
  onOverwrite,
  onKeepEditing,
}: {
  gone: boolean
  busy: boolean
  onReload: () => void
  onOverwrite: () => void
  onKeepEditing: () => void
}) {
  return (
    <div role="group" aria-label="The file changed on disk" className="mt-3 rounded-lg border border-line bg-panel px-3 py-2.5">
      <p className="text-sm text-ink">
        {gone
          ? 'This file was removed since you opened it. Nothing was saved.'
          : 'This file changed on disk since you opened it. Nothing was saved — reloading drops your edit, overwriting drops the other change.'}
      </p>
      <div className="mt-2 flex flex-wrap items-center justify-end gap-2 sm:gap-3">
        <button type="button" onClick={onKeepEditing} className="text-sm text-ink-2 hover:text-ink">
          Keep editing
        </button>
        {gone ? null : (
          <button
            type="button"
            onClick={onReload}
            disabled={busy}
            className="rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-sm sm:px-3 font-medium text-ink hover:border-ink-2 disabled:opacity-60"
          >
            Reload the file
          </button>
        )}
        <button
          type="button"
          onClick={onOverwrite}
          disabled={busy}
          className="rounded-lg bg-terracotta-strong px-2.5 py-1.5 text-sm sm:px-3 font-medium text-on-terracotta hover:opacity-90 disabled:opacity-60"
        >
          {busy ? 'Saving…' : gone ? 'Write it again' : 'Overwrite it'}
        </button>
      </div>
    </div>
  )
}
