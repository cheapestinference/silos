// errors.ts — every refusal of the library is a LibraryError with a code.

export const ERROR_CODES = [
  'NO_SUCH_BOOK',
  'NO_SUCH_MEMBER',
  'DUPLICATE',
  'UNAVAILABLE',
  'LIMIT_REACHED',
  'NOT_ON_LOAN',
  'NOT_RENEWABLE',
  'INVALID_DATE',
  'INVALID_ARGUMENT',
  'INVALID_STORE',
] as const

export type ErrorCode = (typeof ERROR_CODES)[number]

export class LibraryError extends Error {
  readonly code: ErrorCode

  constructor(code: ErrorCode, message: string) {
    super(message)
    this.name = 'LibraryError'
    this.code = code
  }
}

export function isLibraryError(e: unknown): e is LibraryError {
  return e instanceof LibraryError
}
