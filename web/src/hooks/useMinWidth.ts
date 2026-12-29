// useMinWidth.ts — is the window at least this wide (one of Tailwind's
// breakpoints)? Reactive, for what must be MOUNTED in one place per width —
// a `hidden lg:flex` twin would still fetch, and a decision taken in one
// would stay open in the other. No matchMedia (jsdom, very old browsers) =
// the desktop semantics.
import { useSyncExternalStore } from 'react'

const QUERY = { sm: '(min-width: 40rem)', md: '(min-width: 48rem)', lg: '(min-width: 64rem)' } as const

function queryOf(width: keyof typeof QUERY): MediaQueryList | null {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(QUERY[width]) : null
}

export function useMinWidth(width: keyof typeof QUERY): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const q = queryOf(width)
      q?.addEventListener('change', onChange)
      return () => q?.removeEventListener('change', onChange)
    },
    () => queryOf(width)?.matches ?? true,
  )
}
