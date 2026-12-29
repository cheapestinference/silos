// useAppsGiven.ts — GET /api/apps, read again whenever a silo's rows change
// (an app started, stopped, was given something). The owner's alone: for
// anybody else it ends in `error` — `refused` when the server said it is not
// theirs (403) —, and the caller draws nothing of it.
import { useEffect, useState } from 'react'
import { useStore } from '../store'
import { api, type ApiError, type AppsGiven } from '../lib/api'

// `current`: the page shows how many things wait on the owner — read again
// when the inbox moves, and every so often
const CURRENT_MS = 20_000

// Home, the rail and a page ask for the same thing at once: one request in
// flight serves every caller that asked at the same ticks
let flying: { key: string; answer: Promise<AppsGiven | null> } | null = null
function readApps(): Promise<AppsGiven | null> {
  const { siloTick, inboxTick } = useStore.getState()
  const key = `${siloTick}:${inboxTick}`
  if (flying?.key === key) return flying.answer
  const answer = Promise.resolve(api.silos.apps())
  const mine = { key, answer }
  flying = mine
  const landed = (): void => {
    if (flying === mine) flying = null
  }
  answer.then(landed, landed)
  return answer
}

export function useAppsGiven(enabled = true, current = false): { data: AppsGiven | null; error: string | null; refused: boolean } {
  const siloTick = useStore((s) => s.siloTick)
  const inboxTick = useStore((s) => (current ? s.inboxTick : 0))
  const [beat, setBeat] = useState(0)
  useEffect(() => {
    if (!enabled || !current) return
    const timer = setInterval(() => setBeat((n) => n + 1), CURRENT_MS)
    return () => clearInterval(timer)
  }, [enabled, current])
  const [data, setData] = useState<AppsGiven | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [refused, setRefused] = useState(false)
  useEffect(() => {
    if (!enabled) return
    let live = true
    readApps()
      .then((d) => {
        if (!live) return
        if (d) {
          setData(d)
          setError(null)
          setRefused(false)
        } else setError('no answer')
      })
      .catch((e: unknown) => {
        if (!live) return
        setError(e instanceof Error ? e.message : String(e))
        setRefused((e as Partial<ApiError> | null)?.status === 403)
      })
    return () => {
      live = false
    }
  }, [enabled, siloTick, inboxTick, beat])
  return { data, error, refused }
}
