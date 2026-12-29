// SecretField.tsx — one Vault entry an app cannot start without and this Silos
// does not hold, given where it is asked for: the add sheet and the app's page.
// The moment: «it needs a key» — typed there, without leaving. The entry is the
// owner's own, for the whole install, under the name the app asks for; the
// value goes to the Vault and is never shown again.
import { useState } from 'react'
import { api } from '../lib/api'
import { FOCUS, LINK } from './AppFacts'

export function SecretField({ name, onAdded }: { name: string; onAdded: () => void }) {
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState<string | null>(null)
  async function add(): Promise<void> {
    setBusy(true)
    setRefused(null)
    try {
      await api.vault.create({ name, value, scope: { type: 'global' } })
      setValue('')
      onAdded()
    } catch (e) {
      setRefused(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form
      className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5"
      onSubmit={(e) => {
        e.preventDefault()
        if (value !== '') void add()
      }}
    >
      <label className="min-w-0 break-all font-mono text-[12px] text-ink" htmlFor={`secret-${name}`}>
        {name}
      </label>
      <input
        id={`secret-${name}`}
        type="password"
        autoComplete="off"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="paste its value"
        className={`min-h-9 min-w-[10rem] flex-1 rounded-lg border border-line bg-surface px-2.5 font-mono text-[12px] text-ink max-md:min-h-11 ${FOCUS}`}
      />
      <button type="submit" disabled={busy || value === ''} className={`text-[13px] font-medium disabled:opacity-50 ${LINK}`}>
        Add to the Vault
      </button>
      {refused ? (
        <p role="alert" className="w-full text-[12.5px] text-terracotta-strong">
          {refused}
        </p>
      ) : null}
    </form>
  )
}
