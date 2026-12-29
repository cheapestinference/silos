import { describe, expect, it } from 'vitest'
import { commentsMessage, parsePatch } from '../src/lib/patch'

const PATCH = `diff --git a/a.txt b/a.txt
index 111..222 100644
--- a/a.txt
+++ b/a.txt
@@ -1,3 +1,4 @@
 one
-two
+TWO
+three
 four
\\ No newline at end of file
diff --git a/new.txt b/new.txt
new file mode 100644
--- /dev/null
+++ b/new.txt
@@ -0,0 +1 @@
+--- not a header
diff --git a/old name.txt b/new name.txt
similarity index 100%
rename from old name.txt
rename to new name.txt
diff --git a/pic.png b/pic.png
Binary files a/pic.png and b/pic.png differ
`

describe('parsePatch', () => {
  it('numbers each line on its side; a content line that looks like a header stays content; renames and binaries are named', () => {
    const files = parsePatch(PATCH)
    expect(files.map((f) => [f.path, f.from, f.binary, f.hunks.length])).toEqual([
      ['a.txt', null, false, 1],
      ['new.txt', null, false, 1],
      ['new name.txt', 'old name.txt', false, 0],
      ['pic.png', null, true, 0],
    ])
    expect(files[0]!.hunks[0]!.lines.map((l) => `${l.kind}:${l.oldNo ?? '-'}:${l.newNo ?? '-'}:${l.text}`)).toEqual([
      'context:1:1:one',
      'del:2:-:two',
      'add:-:2:TWO',
      'add:-:3:three',
      'context:3:4:four',
    ])
    expect(files[1]!.hunks[0]!.lines).toEqual([{ kind: 'add', oldNo: null, newNo: 1, text: '--- not a header' }])
  })
  it('comments become one message that names file and line and quotes it', () => {
    const msg = commentsMessage([
      { path: 'a.txt', line: 2, side: 'new', quote: 'TWO', text: 'lower case, please' },
      { path: 'a.txt', line: 2, side: 'old', quote: 'two', text: 'why removed?' },
    ])
    expect(msg).toContain('a.txt:2\n> TWO\nlower case, please')
    expect(msg).toContain('a.txt:2 (removed line)\n> two\nwhy removed?')
  })
})
