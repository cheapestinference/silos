// Who else may sign in to this Silos (GET /api/people), read once and shared:
// Settings › People writes it, every «Reached by» line reads it.
import { useEffect } from 'react'
import { create } from 'zustand'
import { api, type PeopleView } from '../lib/api'

interface PeopleState {
  view: PeopleView | null
  error: string | null
  load(): Promise<void>
  set(view: PeopleView): void
}

export const usePeopleStore = create<PeopleState>((set) => ({
  view: null,
  error: null,
  async load() {
    try {
      const view = await Promise.resolve(api.people?.list())
      if (view && Array.isArray(view.people)) set({ view, error: null })
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) })
    }
  },
  set(view) {
    set({ view, error: null })
  },
}))

export function usePeople(): PeopleState {
  const state = usePeopleStore()
  const { load } = state
  useEffect(() => {
    void load()
  }, [load])
  return state
}

/** how many people besides the one looking reach this Silos from outside: 0
 *  while remote sign-in is off, whatever is on the list */
export function useOtherPeople(): number {
  const { view } = usePeople()
  return view?.remoteSignIn ? view.people.length : 0
}
