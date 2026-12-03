import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'cli.ts')

function shelf(store: string, ...args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, [CLI, '--store', store, ...args], { encoding: 'utf8' })
  return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim() }
}

test('the CLI adds, lends and returns', () => {
  const store = join(mkdtempSync(join(tmpdir(), 'shelf-cli-')), 'lib.json')
  assert.equal(shelf(store, 'add-book', '9780141439518', '1', 'Pride', 'and', 'Prejudice', '--author', 'Jane Austen').code, 0)
  assert.equal(shelf(store, 'add-member', 'ada', 'Ada', 'Lovelace', '--today', '2026-01-01').code, 0)
  const out = shelf(store, 'checkout', '9780141439518', 'ada', '--today', '2026-03-01')
  assert.equal(out.code, 0)
  assert.equal(out.out, 'checked out l1  9780141439518  ada  out 2026-03-01  due 2026-03-15')
  const again = shelf(store, 'checkout', '9780141439518', 'ada', '--today', '2026-03-02')
  assert.equal(again.code, 2)
  assert.match(again.err, /^error: UNAVAILABLE: /)
  assert.equal(shelf(store, 'return', '9780141439518', 'ada', '--today', '2026-03-20').code, 0)
  assert.equal(shelf(store, 'loans', 'ada').out, 'l1  9780141439518  ada  out 2026-03-01  returned 2026-03-20')
})

test('overdue prints days late', () => {
  const store = join(mkdtempSync(join(tmpdir(), 'shelf-cli-')), 'lib.json')
  shelf(store, 'add-book', '9780141439518', '1', 'Pride')
  shelf(store, 'add-member', 'ada', 'Ada', '--today', '2026-01-01')
  shelf(store, 'checkout', '9780141439518', 'ada', '--today', '2026-03-01')
  assert.equal(shelf(store, 'overdue', '--as-of', '2026-03-16').out, 'l1  9780141439518  ada  due 2026-03-15  1 day late')
  assert.equal(shelf(store, 'overdue', '--as-of', '2026-03-18').out, 'l1  9780141439518  ada  due 2026-03-15  3 days late')
  assert.equal(shelf(store, 'overdue', '--as-of', '2026-03-10').out, 'nothing overdue')
})

test('usage errors exit 64', () => {
  const store = join(mkdtempSync(join(tmpdir(), 'shelf-cli-')), 'lib.json')
  assert.equal(shelf(store, 'frobnicate').code, 64)
  assert.equal(spawnSync(process.execPath, [CLI, 'books'], { encoding: 'utf8' }).status, 64)
})
