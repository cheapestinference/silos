// segmented.ts — the ONE look of a quiet switch: a small group where exactly
// one option is on and the choice changes how the same things are read (a
// period, a layout, a sort, a quick filter). Not for moving between a page's
// views — those are the header's underlined tabs (HeaderTabs).
//
// Classes, not a component: each switch keeps its own markup and roles
// (radio / pressed), so nothing about what it does changes.

/** The group: a hairline box on the page's quiet ground. */
export const SEG_GROUP = 'inline-flex items-center gap-0.5 rounded-md border border-line bg-panel p-0.5'
/** One option; `on` is the chosen one — the lit cell. */
export const segItem = (on: boolean): string =>
  `flex items-center gap-1 whitespace-nowrap rounded px-2 py-0.5 text-[11.5px] transition-colors duration-150 ${on ? 'bg-canvas font-medium text-ink' : 'text-ink-2 hover:text-ink'}`
