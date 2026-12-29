// frame-src.ts — where an app's frame opens the next time its page mounts:
// the one-use sign-in link handed by signin-instance (a path of Silos' own
// address, its secret in the fragment). Kept in memory alone, taken once:
// never in the URL, the history or storage.
const pending = new Map<string, string>()

export function setFrameSrc(silo: string, app: string, src: string): void {
  pending.set(`${silo}~${app}`, src)
}

export function takeFrameSrc(silo: string, app: string): string | null {
  const k = `${silo}~${app}`
  const v = pending.get(k) ?? null
  pending.delete(k)
  return v
}

// what an app holds on Silos' own address, as its silo declares it
export interface FrameDoor {
  prefixes: readonly string[]
  paths: readonly string[]
  page: string
}

// `raw` as an address the app's frame may open, or null. Resolved the way a
// browser would, it must stay on `origin` and be one of the app's declared
// addresses (dot segments already folded). Refused before resolving: `//…`
// and `/\…` (another host), a backslash or a control character anywhere (a
// browser rewrites or drops them).
export function frameAddress(door: FrameDoor, raw: string, origin: string): string | null {
  if (!raw.startsWith('/') || raw.startsWith('//') || /[\\\u0000-\u0020\u007f]/.test(raw)) return null
  let url: URL
  try {
    url = new URL(raw, origin)
  } catch {
    return null
  }
  if (url.origin !== origin) return null
  if (!door.prefixes.some((p) => url.pathname.startsWith(p)) && !door.paths.includes(url.pathname)) return null
  return `${url.pathname}${url.search}${url.hash}`
}

// the app's page: the root when its door says exactly that, else one of its own addresses
export function framePageOf(door: FrameDoor, origin: string): string | null {
  return door.page === '/' ? '/' : frameAddress(door, door.page, origin)
}

// Whether this browser session has been signed in to an app already: «Open»
// signs the owner in the first time (AppFramePage). Forgotten, the next
// opening signs in again.
export const signedKey = (silo: string, app: string): string => `silos-app-signed:${silo}/${app}`
export const forgetSignIn = (silo: string, app: string): void => {
  try {
    sessionStorage.removeItem(signedKey(silo, app))
  } catch {
    /* private mode: nothing kept */
  }
}
