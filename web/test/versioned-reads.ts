// versioned-reads.ts — the editors open a file with its version
// (api.file.open, api.memory.open). Tests that hold a file as TEXT bridge
// the automocked api with this: the opened text is whatever the mocked
// file.text / memory.read returns, at version 'v1'. A file no test wrote is
// an EMPTY one: the automock's undefined is no text the server can answer, and
// an editor that opens by itself (the library's first row) crashed on it —
// before or after the test's own assertions, whichever came first.
interface Mockable<F> {
  mockImplementation: (f: F) => unknown
}
type OpenFile = (path: string) => Promise<{ text: string; version: string | null }>
type OpenMemory = (path: string, folder?: string) => Promise<{ content: string; version: string }>

export function bridgeVersionedReads(api: {
  file: { text: (p: string) => Promise<string>; open: Mockable<OpenFile> }
  memory: { read: (p: string, folder?: string) => Promise<string>; open: Mockable<OpenMemory> }
}): void {
  api.file.open.mockImplementation(async (path) => ({ text: (await api.file.text(path)) ?? '', version: 'v1' }))
  api.memory.open.mockImplementation(async (...args) => ({ content: (await api.memory.read(...args)) ?? '', version: 'v1' }))
}
