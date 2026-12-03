import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Library, RENEWAL_LIMIT } from '../src/library.ts'
import { emptyStore } from '../src/types.ts'
import { parseStore } from '../src/store.ts'
import { LibraryError } from '../src/errors.ts'

const ISBN = '9780141439518'
const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'cli.ts')
const code = (c: string) => (e: unknown) => e instanceof LibraryError && e.code === c

function lib(): Library {
  const l = new Library(emptyStore())
  l.addBook({ isbn: ISBN, title: 'Pride and Prejudice', author: 'Jane Austen', copies: 2 })
  l.addMember('ada', 'Ada Lovelace', '2026-01-01')
  return l
}

test('a renewal counts 21 days from the renewal day', () => {
  const l = lib()
  l.checkout(ISBN, 'ada', '2026-03-01') // due 03-15
  const r = l.renew(ISBN, 'ada', '2026-03-10')
  assert.equal(r.id, 'l1')
  assert.equal(r.out, '2026-03-01')
  assert.equal(r.due, '2026-03-31')
  assert.equal(r.renewals, 1)
})

test('a loan is renewed at most twice', () => {
  const l = lib()
  l.checkout(ISBN, 'ada', '2026-03-01')
  for (let i = 0; i < RENEWAL_LIMIT; i++) l.renew(ISBN, 'ada', '2026-03-05')
  assert.throws(() => l.renew(ISBN, 'ada', '2026-03-05'), code('NOT_RENEWABLE'))
})

test('an overdue loan cannot be renewed; the due day itself is fine', () => {
  const l = lib()
  l.checkout(ISBN, 'ada', '2026-03-01')
  assert.throws(() => l.renew(ISBN, 'ada', '2026-03-16'), code('NOT_RENEWABLE'))
  assert.equal(l.renew(ISBN, 'ada', '2026-03-15').due, '2026-04-05')
})

test('renewal refusals name the reason', () => {
  const l = lib()
  assert.throws(() => l.renew(ISBN, 'ada', '2026-03-01'), code('NOT_ON_LOAN'))
  assert.throws(() => l.renew('9999999999', 'ada', '2026-03-01'), code('NO_SUCH_BOOK'))
  assert.throws(() => l.renew(ISBN, 'nobody', '2026-03-01'), code('NO_SUCH_MEMBER'))
})

test('loans without a renewals count load as 0', () => {
  const s = parseStore(
    JSON.stringify({
      version: 1,
      books: [{ isbn: ISBN, title: 'P', author: '', copies: 1 }],
      members: [{ id: 'ada', name: 'Ada', joined: '2026-01-01' }],
      loans: [{ id: 'l1', isbn: ISBN, memberId: 'ada', out: '2026-03-01', due: '2026-03-15', returned: null }],
      nextLoan: 2,
    }),
  )
  assert.equal(s.loans[0]!.renewals, 0)
})

test('the CLI renews', () => {
  const store = join(mkdtempSync(join(tmpdir(), 'shelf-cli-')), 'lib.json')
  const run = (...a: string[]) => spawnSync(process.execPath, [CLI, '--store', store, ...a], { encoding: 'utf8' })
  run('add-book', ISBN, '1', 'Pride')
  run('add-member', 'ada', 'Ada', '--today', '2026-01-01')
  run('checkout', ISBN, 'ada', '--today', '2026-03-01')
  const r = run('renew', ISBN, 'ada', '--today', '2026-03-12')
  assert.equal(r.status, 0)
  assert.equal(r.stdout.trim(), 'renewed l1  9780141439518  ada  out 2026-03-01  due 2026-04-02')
})
