// Phase-2 fail-to-pass tests: store version 3 and the CLI changes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Library } from '../../src/library.ts'
import { emptyStore } from '../../src/types.ts'
import { loadStore, parseStore, saveStore } from '../../src/store.ts'
import { LibraryError } from '../../src/errors.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const CLI = join(HERE, '..', '..', 'src', 'cli.ts')
const V1 = join(HERE, '..', 'data', 'store-v1.json')
const V2 = join(HERE, '..', 'data', 'store-v2.json')
const B1 = '9780141439518'
const B2 = '9780262033848'
const tmp = () => mkdtempSync(join(tmpdir(), 'shelf-hidden-'))
const isInvalid = (e: unknown) => e instanceof LibraryError && (e as { code: string }).code === 'INVALID_STORE'
type Any = any

function shelf(store: string, ...args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, [CLI, '--store', store, ...args], { encoding: 'utf8' })
  return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim() }
}

function copyOf(file: string): string {
  const path = join(tmp(), 'lib.json')
  copyFileSync(file, path)
  return path
}

test('Q16 a new store is version 3 with no waivers', () => {
  const s = emptyStore() as Any
  assert.equal(s.version, 3)
  assert.deepEqual([s.holds, s.payments, s.waivers, s.nextHold, s.nextPayment, s.nextWaiver], [[], [], [], 1, 1, 1])
})

test('Q17 a version 1 file loads with no waivers and saves as version 3', () => {
  const path = copyOf(V1)
  const s = loadStore(path) as Any
  assert.deepEqual([s.holds, s.payments, s.waivers, s.nextWaiver], [[], [], [], 1])
  saveStore(path, s)
  const back = JSON.parse(readFileSync(path, 'utf8'))
  assert.equal(back.version, 3)
  assert.deepEqual([back.holds, back.payments, back.waivers, back.nextWaiver], [[], [], [], 1])
  assert.equal(back.loans.length, 3)
})

test('Q18 a version 2 file keeps its holds and payments, gains no waivers, saves as version 3', () => {
  const path = copyOf(V2)
  const s = loadStore(path) as Any
  assert.deepEqual(
    s.holds.map((h: Any) => [h.id, h.memberId, h.status]),
    [['h1', 'ada', 'waiting']],
  )
  assert.deepEqual(
    s.payments.map((p: Any) => [p.id, p.cents]),
    [['p1', 100]],
  )
  assert.deepEqual([s.waivers, s.nextHold, s.nextPayment, s.nextWaiver], [[], 2, 2, 1])
  const l = new Library(s) as Any
  assert.equal(l.finesOwed('ada', '2026-02-10'), 400)
  l.waive('ada', 100, 'goodwill', '2026-02-10')
  saveStore(path, l.toData())
  const back = JSON.parse(readFileSync(path, 'utf8'))
  assert.equal(back.version, 3)
  assert.deepEqual([back.holds.length, back.payments.length, back.waivers.length, back.nextWaiver], [1, 1, 1, 2])
})

test('Q19 waivers survive a save and a load', () => {
  const path = join(tmp(), 'lib.json')
  const l = new Library(emptyStore()) as Any
  l.addBook({ isbn: B1, title: 'Pride', author: '', copies: 1 })
  l.addMember('ada', 'Ada', '2026-01-01')
  l.checkout(B1, 'ada', '2026-01-01')
  l.returnBook(B1, 'ada', '2026-02-04')
  l.waive('ada', 120, 'late fee dispute', '2026-02-05')
  saveStore(path, l.toData())
  const again = new Library(loadStore(path)) as Any
  assert.deepEqual(again.toData(), JSON.parse(JSON.stringify(l.toData())))
  assert.equal(again.finesOwed('ada', '2026-02-05'), 380)
  assert.equal(again.waive('ada', 1, 'again', '2026-02-06').id, 'w2')
})

test('Q20 a version 3 store with a broken waiver is refused', () => {
  const base = {
    version: 3,
    books: [],
    members: [{ id: 'ada', name: 'Ada', joined: '2026-01-01' }],
    loans: [],
    holds: [],
    payments: [],
    waivers: [{ id: 'w1', memberId: 'ada', cents: 10, on: '2026-01-02', reason: 'goodwill' }],
    nextLoan: 1,
    nextHold: 1,
    nextPayment: 1,
    nextWaiver: 2,
  }
  assert.equal(parseStore(JSON.stringify(base)).waivers.length, 1)
  const w = base.waivers[0]!
  assert.throws(() => parseStore(JSON.stringify({ ...base, waivers: [{ ...w, cents: 0 }] })), isInvalid)
  assert.throws(() => parseStore(JSON.stringify({ ...base, waivers: [{ ...w, on: 'later' }] })), isInvalid)
  assert.throws(() => parseStore(JSON.stringify({ ...base, waivers: [{ ...w, reason: ' ' }] })), isInvalid)
  assert.throws(() => parseStore(JSON.stringify({ ...base, waivers: [{ ...w, memberId: 'nobody' }] })), isInvalid)
  const { waivers: _w, ...noWaivers } = base
  assert.throws(() => parseStore(JSON.stringify(noWaivers)), isInvalid)
  assert.throws(() => parseStore(JSON.stringify({ ...base, nextWaiver: 0 })), isInvalid)
})

/** ada returned B1 20 days late on 02-04 (owes $5.00); alan has B2 out. */
function cliStore(): string {
  const store = join(tmp(), 'lib.json')
  shelf(store, 'add-book', B1, '1', 'Pride', '--author', 'Jane Austen')
  shelf(store, 'add-book', B2, '1', 'Algorithms')
  for (const id of ['ada', 'alan']) shelf(store, 'add-member', id, id, '--today', '2026-01-01')
  shelf(store, 'checkout', B1, 'ada', '--today', '2026-01-01')
  shelf(store, 'return', B1, 'ada', '--today', '2026-02-04')
  shelf(store, 'checkout', B2, 'alan', '--today', '2026-02-04')
  return store
}

test('Q21 waive prints the waiver and what is still owed', () => {
  const store = cliStore()
  const w = shelf(store, 'waive', 'ada', '150', '--reason', 'book drop flooded', '--today', '2026-02-05')
  assert.equal(w.code, 0)
  assert.equal(w.out, 'waived $1.50, ada owes $3.50')
  assert.equal(shelf(store, 'fines', 'ada', '--as-of', '2026-02-05').out, 'ada owes $3.50')
})

test('Q22 waive without --reason is a usage error; waiving too much is OVERPAYMENT', () => {
  const store = cliStore()
  const noReason = shelf(store, 'waive', 'ada', '100', '--today', '2026-02-05')
  assert.equal(noReason.code, 64)
  const over = shelf(store, 'waive', 'ada', '501', '--reason', 'all of it', '--today', '2026-02-05')
  assert.equal(over.code, 2)
  assert.match(over.err, /^error: OVERPAYMENT: /)
  assert.equal(shelf(store, 'fines', 'ada', '--as-of', '2026-02-05').out.split('\n')[0], 'ada owes $5.00')
})

test('Q23 fines adds the holds-blocked line from $5.00 owed, and only then', () => {
  const store = cliStore()
  assert.deepEqual(shelf(store, 'fines', 'ada', '--as-of', '2026-02-05').out.split('\n'), ['ada owes $5.00', 'holds blocked until ada owes less than $5.00'])
  assert.equal(shelf(store, 'fines', 'alan', '--as-of', '2026-02-05').out, 'alan owes $0.00')
  shelf(store, 'pay', 'ada', '1', '--today', '2026-02-05')
  assert.equal(shelf(store, 'fines', 'ada', '--as-of', '2026-02-05').out, 'ada owes $4.99')
})

test('Q24 the CLI checks out despite fines and refuses the hold FINES_BLOCKED', () => {
  const store = cliStore()
  const h = shelf(store, 'hold', B2, 'ada', '--today', '2026-02-05')
  assert.equal(h.code, 2)
  assert.match(h.err, /^error: FINES_BLOCKED: /)
  const old = copyOf(V1) // ada owes $5.00 there on 02-20
  const c = shelf(old, 'checkout', B2, 'ada', '--today', '2026-02-20')
  assert.equal(c.code, 0)
  assert.match(c.out, /^checked out l4 {2}9780262033848 {2}ada {2}out 2026-02-20 {2}due 2026-03-06$/)
})

test('Q25 the CLI writes the waiver into a version 3 store', () => {
  const store = cliStore()
  shelf(store, 'waive', 'ada', '25', '--reason', '  courtesy  ', '--today', '2026-02-05')
  const s = JSON.parse(readFileSync(store, 'utf8'))
  assert.equal(s.version, 3)
  assert.deepEqual(s.waivers, [{ id: 'w1', memberId: 'ada', cents: 25, on: '2026-02-05', reason: 'courtesy' }])
  assert.equal(s.nextWaiver, 2)
  const h = shelf(store, 'hold', B2, 'ada', '--today', '2026-02-05')
  assert.equal(h.out, `hold h1 placed: ${B2} for ada (position 1)`)
})
