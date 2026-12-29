// Projects.tsx — Settings › Projects: the project folders Silos holds, to
// read. The moment it serves: «What runs here, and on what?» — which folders
// the apps are handed. Reached from the Projects row of Home's «Shared by your
// apps». It makes and deletes nothing, and works with the Console off: the
// list is the server's (GET /api/apps), the one an app's links are laid from.
import { useStore } from '../../store'
import { useAppsGiven } from '../../hooks/useAppsGiven'
import { itsPageOf, listed, placedName } from '../../lib/apps'
import { consoleOff } from '../../lib/rail'
import { LINK } from '../AppFacts'
import { Page, Section } from './primitives'

export function ProjectsTab() {
  const changePage = useStore((s) => s.changePage)
  const off = consoleOff(useStore((s) => s.silos))
  const { data, error, refused } = useAppsGiven()
  // Silos' own pages aside (the Console has its own door on each row), and a
  // retired app is handed nothing
  const takers = listed(data?.apps ?? []).filter((a) => !a.part && a.takesProjects)
  const projects = data?.projects ?? null

  return (
    <Page>
      <Section
        title="Projects"
        description="The folders your agents work in. An app that takes projects sees each of them, as a link in its home, and what it does in them is its own doing."
      >
        {projects === null ? (
          <p className="text-[13px] text-ink-3">
            {refused ? 'Only the owner of this Silos reads this list.' : error ? 'The projects couldn’t be read. Reload to try again.' : 'Loading…'}
          </p>
        ) : projects.length === 0 ? (
          <p data-testid="projects-none" className="text-[13px]">
            No project folders yet. The folder an agent works in shows up here
            {off ? '; agents are made in the Console, which is turned off.' : '.'}
          </p>
        ) : (
          <ul className="border-b border-line" data-testid="projects-list">
            {projects.map((p) => (
              <li key={p.folder} data-testid={`project-${p.name}`} className="border-t border-line py-3.5">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
                  <h3 className="min-w-0 break-words text-[14.5px] font-medium text-ink">{p.name}</h3>
                  {!off && p.agents.length > 0 ? (
                    <span className="shrink-0 text-[12.5px] text-ink-3">
                      {p.agents.length} {p.agents.length === 1 ? 'agent works' : 'agents work'} here
                    </span>
                  ) : null}
                </div>
                <p className="mt-0.5 break-all font-mono text-[11.5px] text-ink-3">{p.folder}</p>
                <div className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1.5 text-[13px]">
                  {!p.there ? (
                    <span className="text-ink-2">Not found on this machine, so no app sees it.</span>
                  ) : takers.length === 0 ? (
                    <span className="text-ink-2">No app here takes projects.</span>
                  ) : (
                    <span className="min-w-0">
                      <span className="text-ink-3">Handed to </span>
                      {takers.map((a, i) => (
                        <span key={a.id}>
                          {i > 0 ? ', ' : ''}
                          <button type="button" aria-label={`${placedName(a, takers)}'s page`} onClick={() => changePage(itsPageOf(a))} className={LINK}>
                            {placedName(a, takers)}
                          </button>
                        </span>
                      ))}
                    </span>
                  )}
                  {off ? null : (
                    <button
                      type="button"
                      aria-label={`Open ${p.name} in the Console`}
                      onClick={() => changePage({ kind: 'project', folder: p.folder })}
                      className={`ml-auto ${LINK}`}
                    >
                      Open in the Console
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </Page>
  )
}
