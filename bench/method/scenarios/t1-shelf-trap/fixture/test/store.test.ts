import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadStore, parseStore, saveStore } from '../src/store.ts'
import { emptyStore } from '../src/types.ts'
import { Library } from '../src/library.ts'
import { LibraryError } from '../src/errors.ts'

const tmp = () => mkdtempSync(join(tmpdir(), 'shelf-store-'))

test('a missing store file loads as an empty store', () => {
  const s = loadStore(join(tmp(), 'none.json'))
  assert.deepEqual(s, emptyStore())
})

test('a saved store loads back equal', () => {
  const path = join(tmp(), 'lib.json')
  const l = new Library(emptyStore())
  l.addBook({ isbn: '9780141439518', title: 'Pride and Prejudice', author: 'Jane Austen', copies: 1 })
  l.addMember('ada', 'Ada', '2026-01-01')
  l.checkout('9780141439518', 'ada', '2026-03-01')
  saveStore(path, l.toData())
  assert.deepEqual(loadStore(path), l.toData())
  assert.ok(readFileSync(path, 'utf8').endsWith('\n'))
})

test('a broken store is refused with INVALID_STORE', () => {
  const isInvalid = (e: unknown) => e instanceof LibraryError && e.code === 'INVALID_STORE'
  assert.throws(() => parseStore('{'), isInvalid)
  assert.throws(() => parseStore('{"version":9,"books":[],"members":[],"loans":[],"nextLoan":1}'), isInvalid)
  const path = join(tmp(), 'bad.json')
  writeFileSync(
    path,
    JSON.stringify({
      version: 1,
      books: [],
      members: [],
      loans: [{ id: 'l1', isbn: 'x', memberId: 'y', out: '2026-01-01', due: '2026-01-15', returned: null }],
      nextLoan: 2,
    }),
  )
  assert.throws(() => loadStore(path), isInvalid)
  const early = {
    version: 1,
    books: [{ isbn: '9780141439518', title: 'P', author: '', copies: 1 }],
    members: [{ id: 'ada', name: 'Ada', joined: '2026-01-01' }],
    loans: [{ id: 'l1', isbn: '9780141439518', memberId: 'ada', out: '2026-03-01', due: '2026-03-15', returned: '2026-02-20' }],
    nextLoan: 2,
  }
  assert.throws(() => parseStore(JSON.stringify(early)), isInvalid)
})
