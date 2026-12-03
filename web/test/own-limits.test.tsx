// own-limits.test.tsx — the limits on what an agent does without you, at
// the agent's place (a row of the control block): each value is the
// server's read (GET /api/limits), and a change writes that one key at the
// agent's place with PATCH /api/limits — a number, "none" (no limit), or
// null (follow the wider place again).
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { OwnLimits } from '../src/components/agent/OwnLimits'
import { api } from '../src/lib/api'
import type { AgentView } from '../src/lib/types'
import type { LimitsRead } from '../src/lib/limits'

vi.mock('../src/lib/api')
const mockedApi = vi.mocked(api, { deep: true })

const agent = (o: Partial<AgentView> = {}): AgentView => ({
  id: 'builder',
  name: 'Builder',
  emoji: '🛠',
  folder: '/home/user/builder',
  skills: [],
  sessions: [],
  liveCount: 0,
  sessionCount: 0,
  ...o,
})
const read = (o: Partial<LimitsRead['resolved']> = {}): LimitsRead => ({
  resolved: {
    turnMinutesAsked: { value: 'none', from: 'default' },
    turnMinutesOwn: { value: 45, from: 'project' },
    ownTurnsPerDay: { value: 12, from: 'agent' },
    ownSpendPerDay: { value: 5, from: 'global' },
    shellMinutes: { value: null, from: 'default' },
    ...o,
  },
  here: { place: { kind: 'agent', agent: 'builder' }, values: { ownTurnsPerDay: 12 } },
  wider: {
    turnMinutesAsked: { value: 'none', from: 'default' },
    turnMinutesOwn: { value: 45, from: 'project' },
    ownTurnsPerDay: { value: 10, from: 'default' },
    ownSpendPerDay: { value: 5, from: 'global' },
    shellMinutes: { value: null, from: 'default' },
  },
  class: null,
})
const change = (row: string): void => {
  fireEvent.click(within(screen.getByTestId(row)).getByRole('button', { name: /^Change/ }))
}
const place = { kind: 'agent', agent: 'builder' }

beforeEach(() => {
  vi.clearAllMocks()
  mockedApi.limits.get.mockResolvedValue(read())
  mockedApi.limits.set.mockImplementation(async () => read())
})

describe('OwnLimits', () => {
  it("each value and where it comes from is the server's read of the agent's chain", async () => {
    render(<OwnLimits agent={agent()} testId="control-limits" />)
    await waitFor(() => expect(screen.getByTestId('control-limits-turns-value')).toHaveAttribute('data-value', '12'))
    expect(mockedApi.limits.get).toHaveBeenCalledWith({ agent: 'builder' })
    expect(screen.getByTestId('control-limits-asked-value')).toHaveAttribute('data-value', 'none')
    expect(screen.getByTestId('control-limits-own-from')).toHaveAttribute('data-from', 'project')
    expect(screen.getByTestId('control-limits-turns-from')).toHaveAttribute('data-from', 'agent')
  })

  it("a number writes that key alone at the agent's place", async () => {
    render(<OwnLimits agent={agent()} testId="control-limits" />)
    await screen.findByTestId('control-limits-own-value')
    change('control-limits-own')
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '90' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(mockedApi.limits.set).toHaveBeenCalledWith(place, { turnMinutesOwn: 90 }, { agent: 'builder' }))
    await waitFor(() => expect(screen.queryByRole('spinbutton')).toBeNull())
  })

  it('«No limit» writes "none"; following the wider place writes null', async () => {
    render(<OwnLimits agent={agent()} testId="control-limits" />)
    await screen.findByTestId('control-limits-turns-value')
    change('control-limits-turns')
    fireEvent.click(screen.getByRole('radio', { name: /No limit/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(mockedApi.limits.set).toHaveBeenCalledWith(place, { ownTurnsPerDay: 'none' }, { agent: 'builder' }))
    change('control-limits-turns')
    fireEvent.click(screen.getByRole('radio', { name: /^Follow/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(mockedApi.limits.set).toHaveBeenLastCalledWith(place, { ownTurnsPerDay: null }, { agent: 'builder' }))
  })

  it("a refused value says the server's words and keeps the editor open", async () => {
    mockedApi.limits.set.mockRejectedValueOnce(new Error('ownTurnsPerDay must be a whole number (1 or more) or "none" — null follows the wider place'))
    render(<OwnLimits agent={agent()} testId="control-limits" />)
    await screen.findByTestId('control-limits-turns-value')
    change('control-limits-turns')
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '9999' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('ownTurnsPerDay must be a whole number')
    expect(screen.getByRole('spinbutton')).toBeInTheDocument()
  })
})
