// AppFramePage.tsx — an app that answers on Silos' own address, shown inside
// Silos (the door: catalogs.md «Targets», `this-machine`, «The door»). The
// moment: the owner opened its instance («Open», «Sign in» on the instance's
// page, /silo/<id>/r/<key>) and works in the app without leaving Silos. The
// apps rail stays beside it (AppRail) and the app's page fills the rest, with
// nothing of Silos above it: what it runs on is in the app's panel, opened
// from its entry in the rail (AppPanel). The frame's first address is the
// app's page — or, right after «Sign in», the one-use link (lib/frame-src.ts).
// An app whose page is the root has no page outside this frame: the root in a
// tab of its own is Silos' home, so no «new tab» door is offered — the page
// says why.
// The frame stands only in front of something that answers: an app that is
// stopped, failed or starting says so here, with the way to start it, and one
// that stopped answering says it over the frame (the kernel restarts it) —
// read from the instance's own state (GET /api/apps, the owner's; for anybody
// else the frame is drawn as before and the door says what is wrong).
import { useEffect, useState } from 'react'
import { useStore } from '../../store'
import { stateWord } from '../../lib/apps'
import { api } from '../../lib/api'
import { siloName } from '../../lib/silo-view'
import { useAppsGiven } from '../../hooks/useAppsGiven'
import { Failure, StartStages } from '../AppStages'
import { frameAddress, framePageOf, signedKey as signedKeyOf, takeFrameSrc } from '../../lib/frame-src'

// no process to frame: its own page would only say it is not running
const DOWN: ReadonlySet<string> = new Set(['absent', 'stopped', 'failed', 'retired'])
const COMING: ReadonlySet<string> = new Set(['starting', 'upgrading'])

export function AppFramePage({ silo, app }: { silo: string; app: string }) {
  const changePage = useStore((s) => s.changePage)
  const descriptor = useStore((s) => s.silos.find((x) => x.id === silo))
  const label = descriptor ? siloName(descriptor) : silo
  // where the frame may point comes from the app's declared door alone
  const door = descriptor?.doors?.find((d) => d.app === app)
  // a silo updated since this tab loaded: read it again before saying it has no door
  const loadSilos = useStore((s) => s.loadSilos)
  useEffect(() => {
    if (!door) void loadSilos()
  }, [door, loadSilos])
  const home = door ? framePageOf(door, window.location.origin) : null
  const apps = useAppsGiven()
  // the place of it that has a door: the one the frame shows
  const given = apps.data?.apps.find((a) => a.silo === silo && a.app === app && a.door)
  // until its state is known (or known not to be readable) nothing is framed
  const known = apps.data !== null || apps.error !== null
  const down = given !== undefined && DOWN.has(given.state)
  const coming = given !== undefined && COMING.has(given.state)
  const key = `platform/${given?.id ?? `${silo}~${app}~this-machine`}`
  const [refused, setRefused] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function start(): Promise<void> {
    setBusy(true)
    setRefused(null)
    try {
      await api.silos.kernelVerb(silo, { key, name: 'start-instance' })
      useStore.setState((s) => ({ siloTick: s.siloTick + 1 }))
    } catch (e) {
      setRefused(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  // taken once, at mount: a reload opens the app's page, never the spent link
  const [link, setLink] = useState(() => takeFrameSrc(silo, app))
  // Opened without a link, the first time in this browser session: the owner
  // is signed in for them (the kernel's one-use link, owner-only) — the app's
  // «signed out» page is not what «Open» means. Asked once per session; a
  // refusal (not the owner, not running) falls back to the app's own page.
  const signedKey = signedKeyOf(silo, app)
  // (the door may arrive after mount — a tab opened on this address: asked when it does)
  const [unasked, setAsking] = useState(() => link === null && sessionStorage.getItem(signedKey) === null)
  const asking = unasked && door !== undefined && known && !down && !coming
  // a link signed in to is spent once the app has gone down
  useEffect(() => {
    if (down || coming) setLink(null)
  }, [down, coming])
  useEffect(() => {
    if (!asking) return
    let live = true
    // only a sign-in that happened is remembered: after a refusal (the app was
    // not up yet) the next opening asks again
    api.silos
      .kernelVerb(silo, { key, name: 'signin-instance' })
      .then((r) => {
        if (!r.url?.startsWith('/')) return
        sessionStorage.setItem(signedKey, '1')
        if (live) setLink(r.url)
      })
      .catch(() => {
        /* its own page says what is wrong */
      })
      .finally(() => {
        if (live) setAsking(false)
      })
    return () => {
      live = false
    }
  }, [asking, silo, key, signedKey])
  useEffect(() => {
    if (link !== null) sessionStorage.setItem(signedKey, '1')
  }, [link, signedKey])
  // the door's pass: from outside this machine an app opens only in a browser
  // the owner signed in to Silos — handed before the frame asks for anything
  const [passed, setPassed] = useState(false)
  useEffect(() => {
    let live = true
    api.silos
      .doorPass()
      .catch(() => {
        /* the door says what is wrong */
      })
      .finally(() => {
        if (live) setPassed(true)
      })
    return () => {
      live = false
    }
  }, [])
  const src = asking || !passed || !known || down || coming ? null : ((door && link !== null ? frameAddress(door, link, window.location.origin) : null) ?? home)
  const name = given?.name ?? label
  const itsPage = (): void => changePage({ kind: 'silo', id: silo, recordKey: key })
  return (
    <div className="flex flex-1 flex-col overflow-hidden" data-testid="app-frame-page">
      {given && (down || coming) ? (
        <div className="mx-auto w-full max-w-[34rem] px-5 py-10" data-testid="app-frame-state" data-state={given.state}>
          <h1 className="font-display text-[24px] leading-tight text-ink">
            {coming
              ? `${name} is ${stateWord(given)}`
              : given.state === 'failed'
                ? `${name} could not start`
                : given.state === 'stopped'
                  ? `${name} is stopped`
                  : given.state === 'retired'
                    ? `${name} was retired`
                    : `${name} is not installed`}
          </h1>
          {coming ? (
            <ol className="mt-5">
              <StartStages
                name={name}
                {...(given.since ? { since: Date.parse(given.since) } : {})}
                at={{
                  ...(given.stage !== undefined ? { stage: given.stage } : {}),
                  ...(given.stageDone !== undefined && given.stageTotal ? { done: given.stageDone, total: given.stageTotal } : {}),
                }}
              />
            </ol>
          ) : (
            <>
              {given.state === 'retired' ? (
                <p className="mt-3 text-[14px] leading-relaxed text-ink-2">
                  {given.dataKept
                    ? 'Its data is still on this machine, and adding it again uses it.'
                    : 'None of its data is left: adding it again starts fresh.'}
                </p>
              ) : given.why ? (
                <Failure why={given.why} testId="app-frame-why" className="mt-3 text-[14px] leading-relaxed text-ink-2" />
              ) : null}
              {refused ? (
                <p role="alert" className="mt-3 text-[13px] text-terracotta-strong">
                  {refused}
                </p>
              ) : null}
              <div className="mt-5 flex flex-wrap items-center gap-4">
                {given.startable ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void start()}
                    className="rounded-lg bg-ink px-4 py-2 text-[13.5px] font-medium text-canvas hover:bg-ink/85 disabled:opacity-50"
                  >
                    {given.state === 'failed' ? 'Try again' : given.state === 'retired' ? 'Add it again' : 'Start'}
                  </button>
                ) : null}
                <button type="button" onClick={itsPage} className="text-[13.5px] text-terracotta hover:underline">
                  Its page
                </button>
              </div>
            </>
          )}
        </div>
      ) : null}
      {given?.state === 'unhealthy' ? (
        <p
          role="status"
          data-testid="app-frame-unhealthy"
          className="flex flex-wrap items-center gap-x-3 border-b border-line bg-terracotta-soft px-4 py-2 text-[13px] text-ink"
        >
          {name} stopped answering — Silos is restarting it.
          <button type="button" onClick={itsPage} className="font-medium text-terracotta-strong hover:underline">
            Its page
          </button>
        </p>
      ) : null}
      {home === null && !asking && !down && !coming ? (
        <p className="p-6 text-[13.5px] text-ink-2">
          {descriptor ? <>No app here opens inside Silos under this address. </> : null}
          <button type="button" className="text-terracotta hover:underline" onClick={() => changePage({ kind: 'silo', id: silo })}>
            Back to {label}
          </button>
        </p>
      ) : null}
      {src !== null ? (
        <iframe
          key={`${src}#${given?.state === 'unhealthy' ? 'away' : 'up'}`}
          src={src}
          title={label}
          data-testid="app-frame"
          allow="clipboard-read; clipboard-write; fullscreen"
          className="min-h-0 w-full flex-1 border-0"
        />
      ) : null}
    </div>
  )
}
