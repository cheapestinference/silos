// apps/door-pass.ts — the kernel's sign-in in front of an app's door.
//
// The owner signs in to the kernel with a credential a page sends by hand (a
// header), which a frame's own requests — its files, its sockets — never
// carry. So the kernel hands the signed-in owner's BROWSER a pass, in a
// cookie: HttpOnly, SameSite=Strict, good for PASS_MS, signed with a key derived from
// the owner's static token — nothing new is kept on disk, and rotating that
// token ends every pass. A pass handed to a signed-in email names it AND the
// session it was handed under: it never outlives that session, and stops
// admitting when it is signed out or revoked, or the email may no longer sign
// in. Signing out also takes the cookie back. It opens the doors of
// the apps and nothing of the kernel: no route of /api reads it.
import { createHmac, timingSafeEqual } from 'node:crypto'

export const PASS_COOKIE = 'silos_door'
export const PASS_MS = 7 * 24 * 60 * 60 * 1000

// what a pass handed under a sign-in is bound to (session-tokens.ts)
export interface PassHolder {
  email: string
  session: string
  until: number
}

export class DoorPass {
  // `secret`: read at each use — the owner's static token, so rotating it
  // ends every pass handed before
  constructor(
    private secret: () => string,
    private now: () => number = Date.now,
  ) {}

  private get key(): Buffer {
    return createHmac('sha256', this.secret()).update('silos door pass key').digest()
  }

  private sign(what: string): string {
    return createHmac('sha256', this.key).update(`door:${what}`).digest('hex')
  }

  // `holder`: the session it is handed under; none under the owner's static token
  mint(holder?: PassHolder): string {
    const exp = String(Math.min(this.now() + PASS_MS, holder?.until ?? Infinity))
    const what = holder === undefined ? exp : `${exp}.${Buffer.from(holder.email).toString('base64url')}.${holder.session}`
    return `${what}.${this.sign(what)}`
  }

  // the sign-in a genuine pass names; null: it names none; undefined: no pass
  // at all. `expired`: read one past its date too — a connection admitted
  // while it was good must still be found by whose it is
  private read(pass: string | null | undefined, expired = false): { email: string; session: string } | null | undefined {
    const m = /^((\d{1,16})(?:\.([A-Za-z0-9_-]{1,400})\.([0-9a-f]{32}))?)\.([0-9a-f]{64})$/.exec(pass ?? '')
    if (!m || (!expired && Number(m[2]) <= this.now())) return undefined
    if (!timingSafeEqual(Buffer.from(m[5]!, 'hex'), Buffer.from(this.sign(m[1]!), 'hex'))) return undefined
    return m[3] === undefined ? null : { email: Buffer.from(m[3], 'base64url').toString('utf8'), session: m[4]! }
  }

  // `allowed`: does the session still live, under an email that may sign in?
  // Asked on every request, like a session's
  valid(pass: string | null | undefined, allowed: (email: string, session: string) => boolean = () => false): boolean {
    const who = this.read(pass)
    return who !== undefined && (who === null || allowed(who.email, who.session))
  }

  // whose pass it is, expired or not: never an admission (that is `valid`)
  who(pass: string | null | undefined): string | null {
    return this.read(pass, true)?.email ?? null
  }

  // the Set-Cookie that hands it (secure: the owner came over https)
  cookie(secure: boolean, holder?: PassHolder): string {
    const ms = Math.min(PASS_MS, Math.max(0, (holder?.until ?? Infinity) - this.now()))
    return `${PASS_COOKIE}=${this.mint(holder)}; Path=/; Max-Age=${Math.floor(ms / 1000)}; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`
  }

  // …and the one that takes it back from the browser
  static clear(): string {
    return `${PASS_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict`
  }

  static of(cookieHeader: string | undefined): string | null {
    for (const part of (cookieHeader ?? '').split(';')) {
      const i = part.indexOf('=')
      if (i > 0 && part.slice(0, i).trim() === PASS_COOKIE) return part.slice(i + 1).trim()
    }
    return null
  }
}
