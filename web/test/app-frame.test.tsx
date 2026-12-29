// @vitest-environment jsdom
// The app frame (lib/frame-src.ts, AppFramePage, routes.ts): where it points
// comes from the app's declared door alone — a URL never puts an address,
// least of all another origin's, in the frame or in a link.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { api } from '../src/lib/api'
import { AppFramePage } from '../src/components/silo/AppFramePage'
import { frameAddress, framePageOf, setFrameSrc } from '../src/lib/frame-src'
import { routeToState } from '../src/lib/routes'
import { useStore } from '../src/store'
import type { SiloDescriptor } from '../src/lib/types'

const ORIGIN = 'https://silos.example.com'
const door = { prefixes: ['/x/'], paths: ['/socket'], page: '/' }
const FOREIGN = [
  '//evil.example',
  '/\\evil.example',
  '/\t/evil.example',
  '/\n/evil.example',
  '/x/\\evil',
  'https://evil.example/x/',
  'javascript:alert(1)',
  '',
  'x/',
]
const NOT_ITS_OWN = ['/', '/api/agents', '/x', '/x/../api/agents', '/x/%2e%2e/api/agents', '/x/..//evil.example', '/socket/more', '/?next=/x/']

describe('an address the frame may open', () => {
  it('is one of the declared ones, on this origin; everything else is refused', () => {
    expect(frameAddress(door, '/x/sign-in/#tok', ORIGIN)).toBe('/x/sign-in/#tok')
    expect(frameAddress(door, '/socket?a=1', ORIGIN)).toBe('/socket?a=1')
    for (const bad of [...FOREIGN, ...NOT_ITS_OWN]) expect(frameAddress(door, bad, ORIGIN), JSON.stringify(bad)).toBeNull()
  })
  it('the declared page passes the same check; the root only when declared exactly', () => {
    expect(framePageOf(door, ORIGIN)).toBe('/')
    expect(framePageOf({ ...door, page: '/x/home' }, ORIGIN)).toBe('/x/home')
    for (const bad of [...FOREIGN, '/api/agents']) expect(framePageOf({ ...door, page: bad }, ORIGIN), JSON.stringify(bad)).toBeNull()
  })
})

describe('the app page', () => {
  const silo = (page: string): void =>
    useStore.setState({ silos: [{ id: 'notes', name: 'Notes', doors: [{ app: 'main', ...door, page }] } as unknown as SiloDescriptor] })
  const src = (): string | null => screen.queryByTestId('app-frame')?.getAttribute('src') ?? null
  let pass: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    silo('/x/home')
    sessionStorage.setItem('silos-app-signed:notes/main', '1')
    // the door's pass is asked before the frame shows; what its engines run on, beside it
    pass = vi.spyOn(api.silos, 'doorPass').mockResolvedValue({ ok: true })
    vi.spyOn(api.silos, 'offers').mockResolvedValue({ offers: [], engines: [] })
    vi.spyOn(api.silos, 'apps').mockResolvedValue({ accounts: [], apps: [] })
  })
  afterEach(() => {
    cleanup()
    useStore.setState({ silos: [] })
    sessionStorage.clear()
    vi.restoreAllMocks()
  })

  it('opened without a link, the first time in a browser session, it asks the kernel for the owner sign-in once — and only an address of the app is framed', async () => {
    sessionStorage.clear()
    const verb = vi.spyOn(api.silos, 'kernelVerb').mockResolvedValue({ says: 'ok', url: '/x/sign-in/one' } as never)
    const first = render(<AppFramePage silo="notes" app="main" />)
    await waitFor(() => expect(src()).toBe('/x/sign-in/one'))
    expect(verb).toHaveBeenCalledWith('notes', { key: 'platform/notes~main~this-machine', name: 'signin-instance' })
    first.unmount()
    // the same session again: not asked twice, the declared page
    render(<AppFramePage silo="notes" app="main" />)
    await waitFor(() => expect(src()).toBe('/x/home'))
    expect(verb).toHaveBeenCalledTimes(1)
    cleanup()
    sessionStorage.clear()
    // a refusal, or an answer that is not the app's address: the declared page
    verb.mockResolvedValueOnce({ says: 'ok', url: '//evil.example/x' } as never)
    render(<AppFramePage silo="notes" app="main" />)
    await waitFor(() => expect(src()).toBe('/x/home'))
  })

  it('a `page` in the URL is nothing: the route drops it and the frame opens the declared page', async () => {
    for (const bad of ['//evil.example', '/\\evil.example', '/x/other'])
      expect(routeToState(`/app/notes/main?page=${encodeURIComponent(bad)}`).page).toEqual({ kind: 'app', silo: 'notes', app: 'main' })
    render(<AppFramePage silo="notes" app="main" />)
    // nothing is framed before the door's pass was asked for
    expect(src()).toBeNull()
    await waitFor(() => expect(src()).toBe('/x/home'))
    expect(pass).toHaveBeenCalledTimes(1)
  })
  it("the sign-in link opens once when it is the app's own; a foreign one is dropped for the declared page", async () => {
    setFrameSrc('notes', 'main', '/x/sign-in/#tok')
    render(<AppFramePage silo="notes" app="main" />)
    await waitFor(() => expect(src()).toBe('/x/sign-in/#tok'))
    cleanup()
    for (const bad of [...FOREIGN, ...NOT_ITS_OWN]) {
      setFrameSrc('notes', 'main', bad)
      render(<AppFramePage silo="notes" app="main" />)
      await waitFor(() => expect(src(), JSON.stringify(bad)).toBe('/x/home'))
      cleanup()
    }
  })
  it('a stopped app is not framed: it is started from here, and nobody is signed in to it until it is up', async () => {
    sessionStorage.clear()
    vi.spyOn(api.silos, 'apps').mockResolvedValue({
      accounts: [],
      apps: [
        {
          id: 'notes~main~this-machine',
          silo: 'notes',
          app: 'main',
          name: 'Notes',
          where: 'this machine',
          state: 'stopped',
          startable: true,
          door: true,
          reach: 'owner',
          engines: [],
          providers: null,
          secrets: [],
        },
      ],
    })
    const verb = vi.spyOn(api.silos, 'kernelVerb').mockResolvedValue({ says: 'starting' } as never)
    render(<AppFramePage silo="notes" app="main" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Start' }))
    await waitFor(() => expect(verb).toHaveBeenCalledWith('notes', { key: 'platform/notes~main~this-machine', name: 'start-instance' }))
    expect(verb).toHaveBeenCalledTimes(1)
    expect(src()).toBeNull()
    expect(sessionStorage.getItem('silos-app-signed:notes/main')).toBeNull()
  })
  it('no frame at all for an app the silo does not declare', () => {
    render(<AppFramePage silo="notes" app="other" />)
    expect(src()).toBeNull()
  })
})
