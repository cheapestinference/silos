// A kernel-verb whose answer is an address (catalogs.md «Kernel-verbs»:
// open-instance, signin-instance — `opens` on the verb): the tab is opened
// at the click, before the kernel answers (a tab opened after an await is a
// popup the browser blocks), then sent to the answer's address or closed
// when the kernel answered with words only (a refusal, nothing to open).
import { useStore } from '../store'
import { setFrameSrc } from './frame-src'

export interface VerbTab {
  go(url: string | undefined): void
  close(): void
}

export function verbTab(opens: boolean | undefined): VerbTab {
  const w = opens ? window.open('about:blank', '_blank') : null
  if (w) w.opener = null
  return {
    go: (url) => {
      if (!w) return
      if (url && /^https?:\/\//.test(url)) w.location.href = url
      else w.close()
    },
    close: () => {
      w?.close()
    },
  }
}

// A verb whose answer is an address of Silos' OWN (it starts with «/», never
// http…): an app with a door — it opens INSIDE Silos, in this window, on the
// app's page. One rule for every place a verb is run (a record's page, a
// silo's list): no tab is opened for a silo that declares a door, a tab
// opened anyway is closed, and the one-use sign-in link goes to the frame.
// true = this window went to the app's page.

export function siloVerbTab(silo: string, opens: boolean | undefined): VerbTab {
  const hasDoor = (useStore.getState().silos.find((x) => x.id === silo)?.doors?.length ?? 0) > 0
  return verbTab(hasDoor ? false : opens)
}

// the app an instance's record is of (platform/<silo>~<app>~<target>)
export const appOfKey = (key: string): string | null => key.split('/').pop()?.split('~')[1] ?? null

export function openInsideSilos(tab: VerbTab, silo: string, name: string, url: string | undefined, app?: string | null): boolean {
  if (!url || !url.startsWith('/') || url.startsWith('//')) return false
  const framed = url.startsWith('/app/') ? url.split('/')[3] : undefined
  const inApp = app ?? (framed ? decodeURIComponent(framed) : null) ?? useStore.getState().silos.find((x) => x.id === silo)?.doors?.[0]?.app ?? null
  if (inApp === null) return false
  tab.close()
  if (name === 'signin-instance') setFrameSrc(silo, inApp, url)
  useStore.getState().changePage({ kind: 'app', silo, app: inApp })
  return true
}
