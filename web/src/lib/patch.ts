// lib/patch — a unified git patch read into files, hunks and numbered lines
// (the review of what a turn changed draws it; nothing here touches the DOM).

export interface PatchLine {
  kind: 'context' | 'add' | 'del'
  oldNo: number | null
  newNo: number | null
  text: string
}
export interface PatchHunk {
  header: string
  lines: PatchLine[]
}
export interface PatchFile {
  path: string
  from: string | null
  binary: boolean
  hunks: PatchHunk[]
}

const unquote = (p: string): string => (p.startsWith('"') && p.endsWith('"') ? p.slice(1, -1) : p)
const side = (p: string): string | null => {
  const v = unquote(p.trim())
  return v === '/dev/null' ? null : v.replace(/^[ab]\//, '')
}

export function parsePatch(patch: string): PatchFile[] {
  const files: PatchFile[] = []
  let file: PatchFile | null = null
  let hunk: PatchHunk | null = null
  let oldNo = 0,
    newNo = 0
  for (const line of patch.split('\n')) {
    if (line.startsWith('diff --git ')) {
      // `diff --git a/x b/x` — the path is confirmed by the ---/+++ or rename lines below
      const m = /^diff --git a\/(.*) b\/(.*)$/.exec(line)
      file = { path: m ? m[2]! : '', from: null, binary: false, hunks: [] }
      files.push(file)
      hunk = null
      continue
    }
    if (!file) continue
    if (hunk === null || !/^[ +\-\\]/.test(line)) {
      if (line.startsWith('rename from ')) {
        file.from = unquote(line.slice('rename from '.length))
        continue
      }
      if (line.startsWith('rename to ')) {
        file.path = unquote(line.slice('rename to '.length))
        continue
      }
      if (line.startsWith('Binary files ') || line.startsWith('GIT binary patch')) {
        file.binary = true
        continue
      }
      if (line.startsWith('--- ')) {
        const p = side(line.slice(4))
        if (p !== null && file.from === null && p !== file.path) file.from = p
        continue
      }
      if (line.startsWith('+++ ')) {
        const p = side(line.slice(4))
        if (p !== null) file.path = p
        continue
      }
      const h = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line)
      if (h) {
        oldNo = Number(h[1])
        newNo = Number(h[2])
        hunk = { header: line, lines: [] }
        file.hunks.push(hunk)
      }
      continue
    }
    const text = line.slice(1)
    if (line[0] === '+') hunk.lines.push({ kind: 'add', oldNo: null, newNo: newNo++, text })
    else if (line[0] === '-') hunk.lines.push({ kind: 'del', oldNo: oldNo++, newNo: null, text })
    else if (line[0] === ' ') hunk.lines.push({ kind: 'context', oldNo: oldNo++, newNo: newNo++, text })
    // `\ No newline at end of file` is not a line of the file
  }
  return files
}

export interface LineComment {
  path: string
  line: number
  side: 'old' | 'new'
  quote: string
  text: string
}

/** The comments as one message for the agent: each names its file and line and quotes it. */
export function commentsMessage(comments: readonly LineComment[]): string {
  const body = comments
    .map(
      (c) => `${c.path}:${c.line}${c.side === 'old' ? ' (removed line)' : ''}\n> ${c.quote.trim() === '' ? '(blank line)' : c.quote.trim()}\n${c.text.trim()}`,
    )
    .join('\n\n')
  return `Review of your changes — ${comments.length === 1 ? 'one comment' : `${comments.length} comments`}:\n\n${body}`
}
