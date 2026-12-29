// useDraftGuard.tsx — no silent loss: a panel whose editor holds an unsaved
// draft asks before it closes. The editor reports through `onDirty`; a step
// that would drop the draft goes through `guard`, which parks it and asks
// inline (`banner`) — Esc while asking means «keep editing».
import { useCallback, useRef, useState, type ReactNode } from 'react'

export interface DraftGuard {
  onDirty: (dirty: boolean) => void
  guard: (leave: () => void) => void
  /** the panel's own close (Esc, ✕) */
  close: () => void
  /** is it asking right now? (read in handlers, not in render) */
  asking: () => boolean
  banner: ReactNode
}

export function useDraftGuard(onClose: () => void): DraftGuard {
  const dirtyRef = useRef(false)
  const onDirty = useCallback((d: boolean) => {
    dirtyRef.current = d
  }, [])
  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null)
  const pendingRef = useRef(false)
  pendingRef.current = pendingLeave !== null
  const guard = useCallback((leave: () => void) => {
    if (dirtyRef.current) setPendingLeave(() => leave)
    else leave()
  }, [])
  // Esc while asking = "keep editing", never a second-press discard
  const close = useCallback(() => {
    if (pendingRef.current) setPendingLeave(null)
    else guard(onClose)
  }, [guard, onClose])
  const discard = (): void => {
    const leave = pendingLeave
    dirtyRef.current = false
    setPendingLeave(null)
    leave?.()
  }
  const banner = pendingLeave ? (
    <div role="alertdialog" aria-label="Unsaved changes" className="flex shrink-0 items-center gap-3 border-b border-line bg-panel px-4 py-2 text-sm">
      <span className="min-w-0 flex-1 text-ink">Discard unsaved changes?</span>
      <button type="button" autoFocus onClick={() => setPendingLeave(null)} className="shrink-0 text-ink-2 hover:text-ink">
        Keep editing
      </button>
      <button type="button" onClick={discard} className="shrink-0 rounded-md px-2 py-0.5 font-medium text-terracotta-strong hover:bg-canvas">
        Discard
      </button>
    </div>
  ) : null
  return { onDirty, guard, close, asking: () => pendingRef.current, banner }
}
