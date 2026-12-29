// TrustedProxy.tsx — Settings › Access: the address of the proxy this Silos is
// installed behind (server platform-settings.ts `trustedProxies`). The moment:
// an operator putting Silos behind their own proxy, in a container, where
// every visitor arrives from the proxy's address and would share one sign-in
// budget. Only drawn where there is a sign-in to count. A tunnel on this
// machine needs none.
import { useEffect, useState } from 'react'
import { api } from '../../lib/api'
import { QUIET_BTN, SettingRow } from './primitives'

export function TrustedProxyRow({ signIn }: { signIn: boolean }) {
  // null: not read, or a server without the setting — no row
  const [saved, setSaved] = useState<string[] | null>(null)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let cancelled = false
    Promise.resolve(api.platformSettings.get())
      .then((v) => {
        if (!cancelled) setSaved(v?.trustedProxies ?? null)
      })
      .catch(() => {
        /* no row */
      })
    return () => {
      cancelled = true
    }
  }, [])
  if (saved === null || (!signIn && saved.length === 0)) return null

  async function save(): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      const v = await api.platformSettings.setTrustedProxies(draft.split(/[\s,]+/).filter((x) => x !== ''))
      setSaved(v.trustedProxies ?? [])
      setEditing(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="border-t border-line pt-3" data-testid="trusted-proxy">
      <SettingRow
        label="Trusted proxy"
        hint="Behind your own proxy on another address (a container install), name it here: sign-in attempts are then counted per visitor, by the address it reports, instead of all together. It changes nothing about who gets in."
      >
        {editing ? null : (
          <>
            <span className="max-w-[16rem] break-words text-right font-mono text-xs text-ink">{saved.length > 0 ? saved.join(', ') : 'None'}</span>
            <button
              type="button"
              className={QUIET_BTN}
              onClick={() => {
                setDraft(saved.join(', '))
                setError(null)
                setEditing(true)
              }}
            >
              Change
            </button>
          </>
        )}
      </SettingRow>
      {editing ? (
        <form
          className="mt-1"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <label htmlFor="trusted-proxy-addresses" className="sr-only">
            The proxy’s IP addresses or CIDR ranges
          </label>
          <input
            id="trusted-proxy-addresses"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            autoFocus
            spellCheck={false}
            placeholder="203.0.113.7, 2001:db8::/64"
            className="w-full rounded-md border border-line bg-panel px-2.5 py-1.5 font-mono text-xs text-ink outline-none focus:border-ink-2"
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button type="submit" className={QUIET_BTN} disabled={busy}>
              {busy ? 'Saving…' : 'Save'}
            </button>
            <button type="button" className={QUIET_BTN} disabled={busy} onClick={() => setEditing(false)}>
              Cancel
            </button>
            <span className="text-[11px] text-ink-3">
              IP addresses or CIDR ranges; empty for none. The proxy must add each visitor’s address to X-Forwarded-For, as proxies do by default; with several
              in a row, name them all. A proxy on this same machine that is not a Cloudflare tunnel: declare 127.0.0.1.
            </span>
          </div>
        </form>
      ) : null}
      {error ? (
        <p role="alert" className="mt-2 text-[11px] text-terracotta">
          {error}
        </p>
      ) : null}
    </div>
  )
}
