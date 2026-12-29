// ProjectLimits.tsx — the project's place of the limits on what happens
// without you, on Project › Now: ONE quiet line — «Without you in this
// project: follows your defaults · change ›» — that opens a sheet with
// the four limits (Limits.tsx). Every agent of the project follows what is
// set here unless it sets its own; a task follows its project.
import { useMemo, useState } from 'react'
import { Sheet } from '../Sheet'
import { LimitsTable, placeSummary, useLimits } from './Limits'
import type { LimitsPlace } from '../../lib/limits'

export function ProjectLimits({ folder }: { folder: string }) {
  const place = useMemo<LimitsPlace>(() => ({ kind: 'project', folder }), [folder])
  const handle = useLimits(place, { folder })
  const [open, setOpen] = useState(false)
  if (!handle.read) return null
  const at = { kind: 'project' as const, folder }
  return (
    <>
      <p data-testid="project-limits" className="text-[12.5px] text-ink-2">
        Without you in this project:{' '}
        <span data-testid="project-limits-summary" className="text-ink">
          {placeSummary(handle.read, at)}
        </span>
        {' · '}
        <button type="button" data-testid="project-limits-open" onClick={() => setOpen(true)} className="text-ink-2 hover:text-terracotta-strong">
          change ›
        </button>
      </p>
      {open ? (
        <Sheet title="Without you in this project" sub={folder} onClose={() => setOpen(false)} testId="project-limits-sheet">
          <div className="max-w-xl pt-3">
            <p className="mb-4 text-[13px] leading-relaxed text-ink-2">
              Every agent here follows these unless it sets its own; a task follows its project. Following your defaults again lets the value go here.
            </p>
            <LimitsTable handle={handle} testId="project-limits-table" at={at} />
          </div>
        </Sheet>
      ) : null}
    </>
  )
}
