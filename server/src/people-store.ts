// people-store.ts — <dataDir>/people.json: the people the owner added. Each
// email may sign in through Silos ID as the owner does (the allow-list is the
// owner's emails ∪ these, server.ts); only the owner adds or removes them
// (routes/people.ts). Sealed `restore` (seal-regimes.ts): the server is its
// one writer.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { atomicWriteJson, backupCorruptJson } from './json-store.js'
import { SIGN_IN_EMAIL } from './silos-id.js'

export const PEOPLE_FILE = 'people.json'
export const PEOPLE_MAX = 50

export interface Person {
  email: string
  addedAt: string
}

/** why an address was not added — the route says it as is */
export class PeopleError extends Error {}

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()

/** One plausible address, trimmed — else null. A comma would make it a list
 *  (SILOS_OWNER_EMAIL's own separator). */
export function personEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const email = raw.trim()
  return email.length <= 254 && !email.includes(',') && SIGN_IN_EMAIL.test(email) ? email : null
}

export class PeopleStore {
  private readonly file: string
  private people: Person[] = []

  constructor(
    dataDir: string,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.file = join(dataDir, PEOPLE_FILE)
    if (!existsSync(this.file)) return
    const text = readFileSync(this.file, 'utf8')
    try {
      const raw = (JSON.parse(text) as { people?: unknown }).people
      if (!Array.isArray(raw)) throw new Error('shape')
      for (const p of raw as Array<Partial<Person> | null>) {
        const email = personEmail(p?.email)
        if (email !== null && !this.has(email) && this.people.length < PEOPLE_MAX)
          this.people.push({ email, addedAt: typeof p?.addedAt === 'string' ? p.addedAt : '' })
      }
    } catch {
      // unreadable = nobody added: access fails shut
      backupCorruptJson(this.file, text, 'people', { mode: 0o600 })
    }
  }

  list(): Person[] {
    return this.people.map((p) => ({ ...p }))
  }

  has(email: string): boolean {
    return this.people.some((p) => same(p.email, email))
  }

  /** Adds one address; the same one again (any case) is a no-op. */
  add(raw: unknown, ownerEmails: readonly string[]): Person {
    const email = personEmail(raw)
    if (email === null) throw new PeopleError('that doesn’t look like one email address')
    if (ownerEmails.some((o) => same(o, email))) throw new PeopleError(`${email} is the owner’s own email — it already signs in`)
    const known = this.people.find((p) => same(p.email, email))
    if (known) return { ...known }
    if (this.people.length >= PEOPLE_MAX) throw new PeopleError(`${PEOPLE_MAX} people is the most one Silos takes — remove one first`)
    const person = { email, addedAt: this.now().toISOString() }
    this.save([...this.people, person])
    return { ...person }
  }

  remove(email: string): boolean {
    const left = this.people.filter((p) => !same(p.email, email.trim()))
    if (left.length === this.people.length) return false
    this.save(left)
    return true
  }

  // the disk first: memory never says what a failed write did not keep
  private save(people: Person[]): void {
    atomicWriteJson(this.file, { people }, { mode: 0o600 })
    this.people = people
  }
}
