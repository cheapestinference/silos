import { describe, expect, it, vi } from 'vitest'
import { openInsideSilos } from '../src/lib/verb-tab'
import { useStore } from '../src/store'

// An app with a door opens inside Silos' own window from EVERY place a verb
// runs: an address of Silos' own never leaves in a tab.
describe('openInsideSilos', () => {
  const tab = () => ({ go: vi.fn(), close: vi.fn() })
  it('an address of Silos goes to the app page in this window and closes any tab; an outside address is left to the tab', () => {
    const changePage = vi.fn()
    useStore.setState({ changePage, silos: [{ id: 'notes', doors: [{ app: 'pad', prefixes: ['/_pad/'], paths: [], page: '/' }] }] as never })
    const t = tab()
    expect(openInsideSilos(t, 'notes', 'open-instance', '/app/notes/pad')).toBe(true)
    expect(t.close).toHaveBeenCalled()
    expect(changePage).toHaveBeenLastCalledWith({ kind: 'app', silo: 'notes', app: 'pad' })
    // the sign-in link names no app: the silo's declared door does
    expect(openInsideSilos(tab(), 'notes', 'signin-instance', '/_pad/sign-in/x')).toBe(true)
    for (const url of ['http://127.0.0.1:4000/', '//evil.example/x', undefined]) {
      const o = tab()
      changePage.mockClear()
      expect(openInsideSilos(o, 'notes', 'open-instance', url)).toBe(false)
      expect(o.close).not.toHaveBeenCalled()
      expect(changePage).not.toHaveBeenCalled()
    }
    // a silo with no door and an address that names no app: not ours to open
    expect(openInsideSilos(tab(), 'other', 'signin-instance', '/x/y')).toBe(false)
  })
})
