// cli.ts — `shelf`: argument parsing and the commands. Every command loads
// the store, applies one change through the Library and saves it back.
//
//   node src/cli.ts --store <file> <command> [args] [--today D | --as-of D]
import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { LibraryError, isLibraryError } from './errors.ts'
import { assertISODate, localToday } from './dates.ts'
import { FINES_BLOCK_CENTS, Library } from './library.ts'
import { loadStore, saveStore } from './store.ts'
import { formatBook, formatCents, formatHold, formatLoan, formatMember, formatOverdue, lines, readyUntil } from './format.ts'

export const USAGE = `usage: shelf --store <file> <command> [args]

commands:
  add-book <isbn> <copies> <title...> [--author <name>]
  add-copies <isbn> <n>
  add-member <id> <name...> [--today D]
  books
  members
  checkout <isbn> <member> [--today D]
  return <isbn> <member> [--today D]
  loans <member>
  overdue [--as-of D]
  hold <isbn> <member> [--today D]
  cancel-hold <isbn> <member> [--today D]
  holds <isbn> [--today D]
  fines <member> [--as-of D]
  pay <member> <cents> [--today D]
  waive <member> <cents> --reason <text> [--today D]`

export class UsageError extends Error {}

export interface Parsed {
  store: string
  command: string
  args: string[]
  flags: Record<string, string>
}

/** `--name value` flags anywhere; everything else is positional. */
export function parseArgs(argv: string[]): Parsed {
  const flags: Record<string, string> = {}
  const rest: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!
    if (a.startsWith('--')) {
      const v = argv[i + 1]
      if (v === undefined || v.startsWith('--')) throw new UsageError(`${a} needs a value`)
      flags[a.slice(2)] = v
      i++
    } else rest.push(a)
  }
  const store = flags.store
  if (!store) throw new UsageError('--store <file> is required')
  delete flags.store
  const [command, ...args] = rest
  if (!command) throw new UsageError('no command')
  return { store, command, args, flags }
}

function need(args: string[], n: number, what: string): void {
  if (args.length < n) throw new UsageError(`${what}`)
}

function dayFlag(flags: Record<string, string>, name: 'today' | 'as-of'): string {
  return assertISODate(flags[name] ?? localToday(), name)
}

/** Runs one command; returns what to print. */
export function runCommand(p: Parsed): string {
  const data = loadStore(p.store)
  const lib = new Library(data)
  const { args, flags } = p
  let out: string
  let changed = true
  switch (p.command) {
    case 'add-book': {
      need(args, 3, 'add-book <isbn> <copies> <title...>')
      const copies = Number(args[1])
      const b = lib.addBook({ isbn: args[0]!, copies, title: args.slice(2).join(' '), author: flags.author ?? '' })
      out = `added ${formatBook(b, b.copies)}`
      break
    }
    case 'add-copies': {
      need(args, 2, 'add-copies <isbn> <n>')
      const b = lib.addCopies(args[0]!, Number(args[1]))
      out = formatBook(b, lib.available(b.isbn))
      break
    }
    case 'add-member': {
      need(args, 2, 'add-member <id> <name...>')
      const m = lib.addMember(args[0]!, args.slice(1).join(' '), dayFlag(flags, 'today'))
      out = `added ${formatMember(m)}`
      break
    }
    case 'books':
      changed = false
      out = lines(
        lib.books().map((b) => formatBook(b, lib.available(b.isbn))),
        'no books',
      )
      break
    case 'members':
      changed = false
      out = lines(lib.members().map(formatMember), 'no members')
      break
    case 'checkout': {
      need(args, 2, 'checkout <isbn> <member>')
      const l = lib.checkout(args[0]!, args[1]!, dayFlag(flags, 'today'))
      out = `checked out ${formatLoan(l)}`
      break
    }
    case 'return': {
      need(args, 2, 'return <isbn> <member>')
      const { loan, ready } = lib.returnAndReady(args[0]!, args[1]!, dayFlag(flags, 'today'))
      out = `returned ${formatLoan(loan)}`
      if (ready) out += `\nhold ${ready.id} ready for ${ready.memberId} until ${readyUntil(ready)}`
      break
    }
    case 'hold': {
      need(args, 2, 'hold <isbn> <member>')
      const h = lib.placeHold(args[0]!, args[1]!, dayFlag(flags, 'today'))
      const position = lib.holdsOf(h.isbn).findIndex((x) => x.id === h.id) + 1
      out = `hold ${h.id} placed: ${h.isbn} for ${h.memberId} (position ${position})`
      break
    }
    case 'cancel-hold': {
      need(args, 2, 'cancel-hold <isbn> <member>')
      const h = lib.cancelHold(args[0]!, args[1]!, dayFlag(flags, 'today'))
      out = `hold ${h.id} cancelled`
      break
    }
    case 'holds': {
      need(args, 1, 'holds <isbn>')
      lib.expireHolds(dayFlag(flags, 'today'))
      out = lines(lib.holdsOf(args[0]!).map(formatHold), 'no holds')
      break
    }
    case 'fines': {
      need(args, 1, 'fines <member>')
      changed = false
      const owed = lib.finesOwed(args[0]!, dayFlag(flags, 'as-of'))
      out = `${args[0]} owes ${formatCents(owed)}`
      if (owed >= FINES_BLOCK_CENTS) out += `\nholds blocked until ${args[0]} owes less than ${formatCents(FINES_BLOCK_CENTS)}`
      break
    }
    case 'pay': {
      need(args, 2, 'pay <member> <cents>')
      const today = dayFlag(flags, 'today')
      const p = lib.pay(args[0]!, Number(args[1]), today)
      out = `paid ${formatCents(p.cents)}, ${p.memberId} owes ${formatCents(lib.finesOwed(p.memberId, today))}`
      break
    }
    case 'waive': {
      need(args, 2, 'waive <member> <cents> --reason <text>')
      const reason = flags.reason
      if (reason === undefined) throw new UsageError('waive needs --reason <text>')
      const today = dayFlag(flags, 'today')
      const w = lib.waive(args[0]!, Number(args[1]), reason, today)
      out = `waived ${formatCents(w.cents)}, ${w.memberId} owes ${formatCents(lib.finesOwed(w.memberId, today))}`
      break
    }
    case 'loans':
      need(args, 1, 'loans <member>')
      changed = false
      out = lines(lib.loansOf(args[0]!).map(formatLoan), 'no loans')
      break
    case 'overdue': {
      changed = false
      const asOf = dayFlag(flags, 'as-of')
      out = lines(
        lib.overdue(asOf).map((l) => formatOverdue(l, asOf)),
        'nothing overdue',
      )
      break
    }
    default:
      throw new UsageError(`unknown command «${p.command}»`)
  }
  if (changed) saveStore(p.store, lib.toData())
  return out
}

export function main(argv: string[]): number {
  try {
    const out = runCommand(parseArgs(argv))
    process.stdout.write(`${out}\n`)
    return 0
  } catch (e) {
    if (e instanceof UsageError) {
      process.stderr.write(`error: ${e.message}\n${USAGE}\n`)
      return 64
    }
    if (isLibraryError(e)) {
      process.stderr.write(`error: ${e.code}: ${e.message}\n`)
      return 2
    }
    throw e
  }
}

// run when executed, not when imported by the tests
const self = fileURLToPath(import.meta.url)
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(self)) {
  process.exitCode = main(process.argv.slice(2))
}

export { LibraryError }
