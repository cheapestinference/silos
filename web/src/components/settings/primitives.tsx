// settings/primitives.tsx — the ONE layout every Settings section is built
// from (Page → Section → SettingRow), shared by SettingsPage.tsx and the
// sections that live in their own file (settings/Territory.tsx).
import { createContext, useContext, useEffect, type ReactNode } from 'react'

// Page: the reading column. Sections stack with a hairline between them.
export function Page({ children }: { children: ReactNode }) {
  return <div className="mx-auto w-full max-w-2xl divide-y divide-line px-6 pb-16 md:px-10">{children}</div>
}

// ---- the sub-menu of a long section -------------------------------------------
// A Settings section made of several independent parts (Engines: one per
// engine; Accounts & providers: accounts, providers, defaults…) shows ONE part
// at a time, and the spine lists the parts under the open section — each
// with its own address (/settings/<tab>/<part>). A part announces itself by
// its title (useSubsection); outside a section that has the sub-menu on,
// every part is simply drawn, as before.
export interface SubnavApi {
  /** the part on screen; null until the parts are known */
  active: string | null
  /** announces a part; the return takes it back */
  register(id: string, title: string): () => void
}
export const SubnavContext = createContext<SubnavApi | null>(null)
/** A part's address segment, from its title: "More engines" → "more-engines". */
export function subsectionId(title: string): string {
  return (
    title
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'part'
  )
}
export function useSubsection(title: string): { id: string; shown: boolean } {
  const nav = useContext(SubnavContext)
  // an id that already stands for another part would show both: the spine
  // reads titles, so two parts never share one
  const id = subsectionId(title)
  const register = nav?.register
  useEffect(() => register?.(id, title), [register, id, title])
  return { id, shown: nav === null || nav.active === id }
}
/** A part that draws its own heading (the sections written before the
 *  primitive): the same `<section>`, or — when another part is on screen —
 *  a marker that keeps its place in the order. */
/** `title` is the part's name in the spine — short; its heading is its own. */
export function SubSection({
  title,
  className = 'py-8 first:pt-8',
  testId,
  children,
}: {
  title: string
  className?: string
  testId?: string
  children: ReactNode
}) {
  const { id, shown } = useSubsection(title)
  if (!shown) return <span hidden data-subsection={id} />
  return (
    <section data-subsection={id} data-testid={testId} className={className}>
      {children}
    </section>
  )
}

// Section: a display title, an optional one-line description in the
// muted ink, then the body. The title is the only serif on the page.
export function Section({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  const { id, shown } = useSubsection(title)
  if (!shown) return <span hidden data-subsection={id} />
  return (
    <section data-subsection={id} className="py-8 first:pt-8">
      <header className="mb-4">
        <h2 className="font-display text-[19px] leading-tight text-ink">{title}</h2>
        {description ? <p className="mt-1 max-w-prose text-[13px] leading-relaxed text-ink-2">{description}</p> : null}
      </header>
      <div className="text-sm text-ink-2">{children}</div>
    </section>
  )
}

// SettingRow: a preference — label + hint on the left, its control on the
// right, hairline between rows. The control is whatever the preference
// needs (a switch, a quiet button, a value) — never a black CTA.
export function SettingRow({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 border-t border-line py-3 first:border-t-0 first:pt-0">
      {/* a phone can't hold both: past the label's floor the control drops under it */}
      <div className="min-w-[11rem] flex-1">
        <div className="text-sm text-ink">{label}</div>
        {hint ? <div className="mt-0.5 text-xs leading-relaxed text-ink-2">{hint}</div> : null}
      </div>
      {children ? <div className="flex shrink-0 items-center gap-2">{children}</div> : null}
    </div>
  )
}

// a quiet action: bordered, ink on hover. The page's only button style.
export const QUIET_BTN =
  'rounded-md border border-line bg-panel px-2.5 py-1 text-xs font-medium text-ink transition-colors duration-150 hover:border-ink-2 disabled:opacity-50'

// The upgrade switch of one thing (an engine, a silo, Silos itself): the
// same three words as an app instance's page — manual, auto, pinned. An
// option a thing cannot take is left out, never shown disabled.
export type UpgradeMode = 'manual' | 'auto' | 'pinned'
export function UpgradeSelect({
  value,
  words,
  onChange,
  label,
  testId,
  disabled,
}: {
  value: UpgradeMode
  words: Partial<Record<UpgradeMode, string>>
  onChange: (m: UpgradeMode) => void
  label: string
  testId?: string
  disabled?: boolean
}) {
  return (
    <select
      aria-label={label}
      data-testid={testId}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as UpgradeMode)}
      className="max-w-[18rem] rounded-md border border-line bg-panel px-1.5 py-1 text-xs text-ink disabled:opacity-50"
    >
      {(['manual', 'auto', 'pinned'] as const)
        .filter((m) => words[m] !== undefined)
        .map((m) => (
          <option key={m} value={m}>
            {m} — {words[m]}
          </option>
        ))}
    </select>
  )
}
