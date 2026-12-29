// focus-return.ts — where the keyboard goes when an overlay closes: back to
// what opened it. The opener is often gone by then — «New agent» is an item
// of a menu that closes as the dialog opens — so the last focused elements
// are remembered with the ancestors they had, and a menu item that no longer
// exists answers with its menu's own button.

interface Mark {
  el: HTMLElement
  path: readonly HTMLElement[]
}
const KEPT = 8
let marks: readonly Mark[] = []

function ancestorsOf(el: HTMLElement): HTMLElement[] {
  const out: HTMLElement[] = []
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) out.push(p)
  return out
}

if (typeof document !== 'undefined') {
  document.addEventListener(
    'focusin',
    (e) => {
      const el = e.target
      if (!(el instanceof HTMLElement) || el === document.body) return
      marks = [{ el, path: ancestorsOf(el) }, ...marks.filter((m) => m.el !== el)].slice(0, KEPT)
    },
    true,
  )
}

const POPUP = '[role="menu"], [role="listbox"], [role="dialog"]'
const TRIGGER = '[aria-haspopup], [aria-expanded]'
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]'

// the element that stands for a mark now: itself, its popup's button, or the
// nearest ancestor still there that takes focus
function standIn(m: Mark): HTMLElement | null {
  if (m.el.isConnected) return m.el
  const home = m.path.findIndex((p) => p.isConnected)
  if (home < 0) return null
  if (m.path.slice(0, home).some((p) => p.matches(POPUP))) {
    const trigger = m.path[home]!.querySelector<HTMLElement>(TRIGGER)
    if (trigger) return trigger
  }
  return m.path.slice(home).find((p) => p.matches(FOCUSABLE)) ?? null
}

/** Called as an overlay opens; the function it returns, called as it closes,
 *  gives the focus back — unless something outside already took it (the
 *  message box of the conversation the overlay opened). */
export function rememberOpener(overlay: HTMLElement | null): () => void {
  const outside = marks.filter((m) => !overlay?.contains(m.el))
  const active = document.activeElement
  // nothing had the focus and nothing that had it was removed: the overlay
  // was opened from no control, and there is none to go back to
  const idle = active === document.body && outside[0]?.el.isConnected === true
  const candidates = idle ? [] : outside
  return () => {
    const now = document.activeElement
    if (now && now !== document.body && now.isConnected && !overlay?.contains(now)) return
    for (const m of candidates) {
      const target = standIn(m)
      if (!target) continue
      target.focus()
      if (document.activeElement === target) return
    }
  }
}

/** Opening a conversation from the keyboard hands it the focus when it is on
 *  screen (store.focusConversation). A finger's tap never does: focusing the
 *  message box would raise the phone's keyboard over the conversation. */
export const touchFirst = (): boolean =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)')?.matches === true
