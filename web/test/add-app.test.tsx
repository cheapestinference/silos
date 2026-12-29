// Adding an app in one gesture (components/AddAppSheet.tsx, lib/add-app.ts):
// which account is proposed, what the one button chains and in which order,
// and what a closed sheet takes back.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { AddAppHost } from '../src/components/AddAppSheet'
import { UpdateAppHost } from '../src/components/UpdateAppSheet'
import { MACHINES_ASK_MS, useMachinesCurrent } from '../src/hooks/useMachinesCurrent'
import { engineOn, needsSignIn, proposedPick } from '../src/lib/add-app'
import { api, ApiError, type EngineOffered } from '../src/lib/api'
import { useStore } from '../src/store'

vi.mock('../src/lib/api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/lib/api')>()
  const mock = (o: object): object =>
    Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'function' ? vi.fn() : typeof v === 'object' && v !== null ? mock(v) : v]))
  return { ...real, api: mock(real.api) }
})
const silos = vi.mocked(api, { deep: true }).silos

const engine = (options: EngineOffered['options'], over: Partial<EngineOffered> = {}): EngineOffered => ({
  app: 'desk',
  target: 'this-machine',
  engine: 'eng',
  label: 'Eng',
  installed: true,
  options,
  ...over,
})
const out = { id: 'default', label: 'Machine', login: 'signed-out' as const }
const ok = { id: 'account:work', label: 'Work', login: 'ok' as const }
const key = { id: 'gw', label: 'Gateway', handsKey: true, models: ['m1', 'm2'] }

describe('the account proposed for an engine', () => {
  it('the first whose login stands; never one that hands its key, nor one signed out or unread', () => {
    expect(proposedPick(engine([out, key, ok]))).toEqual({ account: 'account:work' })
    expect(proposedPick(engine([key, { ...ok, handsKey: true }]))).toEqual({ account: null })
    expect(proposedPick(engine([out, { ...ok, login: 'unknown' }]))).toEqual({ account: null })
    expect(proposedPick(engine([]))).toEqual({ account: null })
  })
  it('a provider picked runs on its first model until another of its own is picked; a pick no longer offered is none', () => {
    expect(engineOn(engine([key]), { account: 'gw' }).runsOn).toMatchObject([{ account: 'gw', model: 'm1' }])
    expect(engineOn(engine([key]), { account: 'gw', model: 'm2' }).runsOn).toMatchObject([{ model: 'm2' }])
    expect(engineOn(engine([key]), { account: 'gw', model: 'gone' }).runsOn).toMatchObject([{ model: 'm1' }])
    expect(engineOn(engine([key]), { account: 'gone' }).runsOn).toEqual([])
  })
  it('signing in is asked for only when it could run on an account and none stands', () => {
    expect(needsSignIn(engineOn(engine([out])))).toBe(true)
    expect(needsSignIn(engineOn(engine([out, ok])))).toBe(false)
    expect(needsSignIn(engineOn(engine([])))).toBe(false)
    expect(needsSignIn(engineOn(engine([out]), { account: 'default' }))).toBe(false)
  })
})

describe('the sheet', () => {
  const order: string[] = []
  const said = (word: string, answer: unknown) => () => {
    order.push(word)
    return Promise.resolve(answer as never)
  }
  const K = 'platform/desk~desk~this-machine'
  beforeEach(() => {
    vi.clearAllMocks()
    order.length = 0
    useStore.setState({
      page: null,
      silos: [],
      siloOffers: [{ id: 'desk', name: 'Desk', description: 'Desk, a place', version: '1.0.0', app: true }],
      addingApp: 'desk',
    })
    silos.list.mockResolvedValue({ silos: [], available: [] })
    silos.installAvailable.mockImplementation(said('submit', { submission: { id: 'desk' } }))
    silos.reject.mockImplementation(said('reject', { rejected: 'desk', reason: null }))
    silos.consequences.mockResolvedValue({
      id: 'desk',
      name: 'Desk',
      submittedBy: 'owner',
      at: '',
      source: 'body',
      catalog: true,
      digest: 'd1',
      kind: 'install',
      version: { from: null, to: '1.0.0' },
      authorSays: { name: 'Desk', description: '', summary: null, protocol: [], sync: null },
      derived: {
        producerRole: 'keeper',
        bindsTo: 'keepers',
        proposedProducers: [],
        forProducers: [],
        reads: [],
        slots: [],
        preview: null,
        requirements: [],
        wants: [],
        notes: [],
        errors: [],
        update: null,
        proposedAutomation: null,
        apps: [],
      },
    })
    silos.enginesOffered.mockResolvedValue({ engines: [engine([out, ok]), engine([ok], { engine: 'absent', installed: false })], secrets: [] })
    silos.approve.mockImplementation(
      said('approve', { kind: 'install', silo: null, apps: [{ id: 'desk~desk~this-machine', app: 'desk', name: 'Desk', key: K, started: true }] }),
    )
    silos.apps.mockResolvedValue({
      accounts: [],
      apps: [
        {
          id: 'desk~desk~this-machine',
          silo: 'desk',
          app: 'desk',
          name: 'Desk',
          where: 'this machine',
          state: 'absent',
          door: true,
          reach: 'owner',
          engines: [],
          providers: null,
          secrets: [],
        },
      ],
    })
    silos.record.mockResolvedValue({ record: { state: 'running' }, fields: [], extra: {} } as never)
  })
  const press = async (): Promise<void> => {
    await waitFor(() => expect(screen.getByTestId('add-and-start')).toBeEnabled())
    fireEvent.click(screen.getByTestId('add-and-start'))
  }

  it('one button, one request: the approval carries the account proposed and asks for the start — and the app opens once it runs', async () => {
    render(<AddAppHost />)
    await press()
    await waitFor(() => expect(useStore.getState().page).toEqual({ kind: 'app', silo: 'desk', app: 'desk' }))
    // asked for again at the press: another tab may have taken it back
    expect(order).toEqual(['submit', 'submit', 'approve'])
    expect(silos.approve).toHaveBeenCalledWith(
      'desk',
      expect.objectContaining({ digest: 'd1', start: true, accounts: { desk: { eng: { account: 'account:work' } } } }),
    )
    expect(silos.setAccount).not.toHaveBeenCalled()
    expect(silos.kernelVerb).not.toHaveBeenCalled()
    await waitFor(() => expect(useStore.getState().addingApp).toBeNull())
  })
  it('closed before the button: the submission it made is taken back, nothing is approved', async () => {
    render(<AddAppHost />)
    await waitFor(() => expect(screen.getByTestId('add-and-start')).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(order).toEqual(['submit', 'reject']))
  })
  it('a submission that was already waiting is not its own to take back', async () => {
    silos.installAvailable.mockRejectedValue(new ApiError('waiting', 409, { submission: { id: 'desk' } }))
    render(<AddAppHost />)
    await waitFor(() => expect(screen.getByTestId('add-and-start')).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(silos.reject).not.toHaveBeenCalled()
  })
  it('added but not started: it stays added, and the way out is the app’s own page', async () => {
    silos.approve.mockResolvedValue({
      kind: 'install',
      silo: null,
      apps: [{ id: 'desk~desk~this-machine', app: 'desk', name: 'Desk', key: K, started: false, refused: 'no room on the disk' }],
    })
    silos.record.mockResolvedValue({ record: { state: 'absent' }, fields: [], extra: {} } as never)
    render(<AddAppHost />)
    await press()
    fireEvent.click(await screen.findByTestId('add-app-its-page'))
    expect(useStore.getState().page).toEqual({ kind: 'silo', id: 'desk', recordKey: K })
    expect(silos.reject).not.toHaveBeenCalled()
  })
  it('a secret it cannot start without and the Vault lacks holds the button until it is given there', async () => {
    silos.enginesOffered
      .mockResolvedValueOnce({ engines: [], secrets: [{ name: 'DESK_KEY', held: false }] })
      .mockResolvedValue({ engines: [], secrets: [{ name: 'DESK_KEY', held: true }] })
    vi.mocked(api, { deep: true }).vault.create.mockResolvedValue({} as never)
    silos.consequences.mockResolvedValue({
      ...(await silos.consequences('desk')),
      derived: {
        ...(await silos.consequences('desk')).derived,
        apps: [
          {
            id: 'desk',
            name: 'Desk',
            upstream: { npm: 'desk' },
            targets: [{ target: 'this-machine', says: [], secrets: [{ name: 'DESK_KEY', optional: false }] }],
          },
        ],
      },
    } as never)
    render(<AddAppHost />)
    const field = await screen.findByLabelText('DESK_KEY')
    expect(screen.getByTestId('add-and-start')).toBeDisabled()
    fireEvent.change(field, { target: { value: 'k-1' } })
    fireEvent.submit(field.closest('form')!)
    await waitFor(() => expect(screen.getByTestId('add-and-start')).toBeEnabled())
    expect(vi.mocked(api, { deep: true }).vault.create).toHaveBeenCalledWith({ name: 'DESK_KEY', value: 'k-1', scope: { type: 'global' } })
  })
  it('a refused approval adds nothing, and closing still takes the submission back', async () => {
    silos.approve.mockRejectedValue(new Error('refused'))
    silos.apps.mockResolvedValue({ accounts: [], apps: [] })
    render(<AddAppHost />)
    await press()
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(silos.reject).toHaveBeenCalled())
  })
  it('added and started from another tab meanwhile: nothing is refused here, it is followed to open', async () => {
    silos.approve.mockRejectedValue(new ApiError('no pending submission', 404, {}))
    silos.record
      .mockResolvedValueOnce({ record: { state: 'starting' }, fields: [], extra: {} } as never)
      .mockResolvedValue({ record: { state: 'running' }, fields: [], extra: {} } as never)
    render(<AddAppHost />)
    await press()
    await waitFor(() => expect(useStore.getState().page).toEqual({ kind: 'app', silo: 'desk', app: 'desk' }))
  })
})

describe('applying an update from the app', () => {
  const order: string[] = []
  const said = (word: string, answer: unknown) => () => {
    order.push(word)
    return Promise.resolve(answer as never)
  }
  const given = (state: string) => ({
    accounts: [],
    apps: [
      {
        id: 'desk~desk~this-machine',
        silo: 'desk',
        app: 'desk',
        name: 'Desk',
        where: 'this machine',
        state,
        door: true,
        reach: 'owner' as const,
        engines: [],
        providers: null,
        secrets: [],
        update: { from: '1.0.0', version: '1.1.0' },
      },
    ],
  })
  beforeEach(() => {
    vi.clearAllMocks()
    order.length = 0
    useStore.setState({ page: null, silos: [], siloOffers: [], updatingApp: { silo: 'desk', id: 'desk~desk~this-machine' } })
    silos.list.mockResolvedValue({ silos: [], available: [] })
    silos.consequences.mockResolvedValue({
      id: 'desk',
      name: 'Desk',
      submittedBy: 'silos',
      at: '',
      source: 'shipped',
      digest: 'd2',
      kind: 'update',
      version: { from: '1.0.0', to: '1.1.0' },
      authorSays: { name: 'Desk', description: '', summary: null, protocol: [], sync: null },
      derived: {
        producerRole: 'keeper',
        bindsTo: 'keepers',
        proposedProducers: [],
        forProducers: [],
        reads: [],
        slots: [],
        preview: null,
        requirements: [],
        wants: [],
        notes: [],
        errors: [],
        update: { from: '1.0.0', lines: ['a step changes'], loosening: [], summary: { widens: false, lines: [] }, off: false },
        proposedAutomation: null,
        apps: [],
      },
    })
    silos.approve.mockImplementation(said('approve', { kind: 'update', silo: null }))
    silos.record.mockImplementation(said('follow', { record: { state: 'running' }, fields: [], extra: {} }))
  })
  const press = async (): Promise<void> => {
    await waitFor(() => expect(screen.getByTestId('update-app-apply')).toBeEnabled())
    fireEvent.click(screen.getByTestId('update-app-apply'))
    await waitFor(() => expect(useStore.getState().updatingApp).toBeNull())
  }

  it('a running app: the owner approves, and it is followed until it runs again — Silos restarts it, the page starts nothing', async () => {
    silos.apps.mockResolvedValue(given('running'))
    render(<UpdateAppHost />)
    await press()
    expect(order).toEqual(['approve', 'follow'])
    expect(silos.kernelVerb).not.toHaveBeenCalled()
  })
  it('a stopped app is approved and left stopped: nothing is started or waited for', async () => {
    silos.apps.mockResolvedValue(given('stopped'))
    render(<UpdateAppHost />)
    await press()
    expect(order).toEqual(['approve'])
    expect(silos.kernelVerb).not.toHaveBeenCalled()
  })
  it('closed without the button, the update stays waiting: nothing is approved or rejected', async () => {
    silos.apps.mockResolvedValue(given('running'))
    render(<UpdateAppHost />)
    await waitFor(() => expect(screen.getByTestId('update-app-apply')).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(order).toEqual([])
    expect(silos.reject).not.toHaveBeenCalled()
  })
})

describe('machines are asked about while a page shows them', () => {
  const visibility = (v: string): void => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v })
  }
  it('once a minute while visible, never while hidden or once the page is gone', () => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    silos.apps.mockResolvedValue({ accounts: [], apps: [] })
    visibility('visible')
    const { unmount } = renderHook(() => useMachinesCurrent(true))
    vi.advanceTimersByTime(MACHINES_ASK_MS * 2)
    expect(silos.apps).toHaveBeenCalledTimes(2)
    visibility('hidden')
    vi.advanceTimersByTime(MACHINES_ASK_MS * 2)
    expect(silos.apps).toHaveBeenCalledTimes(2)
    visibility('visible')
    unmount()
    vi.advanceTimersByTime(MACHINES_ASK_MS * 2)
    expect(silos.apps).toHaveBeenCalledTimes(2)
    vi.useRealTimers()
  })
})
