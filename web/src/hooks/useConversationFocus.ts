// useConversationFocus.ts — the conversation picked from the keyboard (⌘K,
// the sidebar) takes the focus where it is written: its message box, its
// console, or its transcript when it is read-only. Whichever of them is on
// screen for that conversation answers the request, once — unless the owner
// has moved on (typing elsewhere, a dialog open) while it was loading.
import { useEffect } from 'react'
import { useStore } from '../store'

export function useConversationFocus(key: string | null, focus: () => void): void {
  const asked = useStore((s) => key !== null && s.focusConversation === key)
  useEffect(() => {
    if (!asked) return
    useStore.setState({ focusConversation: null })
    const at = document.activeElement
    if (at instanceof HTMLElement && at.matches('input, textarea, select, [contenteditable="true"], [aria-modal="true"], [aria-modal="true"] *')) return
    focus()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the request is the trigger, not the callback
  }, [asked])
}
