// useMachinesCurrent.ts — while a page that shows an app's machines is open
// and visible, the apps are asked about again once a minute: the server reads
// an app's machines only when a page asks (GET /api/apps), and a list that
// moved tells every page by itself. Hidden or closed, nothing asks.
import { useEffect } from 'react'
import { api } from '../lib/api'

export const MACHINES_ASK_MS = 60_000

export function useMachinesCurrent(shown: boolean): void {
  useEffect(() => {
    if (!shown) return
    const ask = (): void => {
      if (document.visibilityState === 'visible')
        void Promise.resolve(api.silos.apps()).catch(() => {
          /* asked again in a minute */
        })
    }
    const timer = setInterval(ask, MACHINES_ASK_MS)
    document.addEventListener('visibilitychange', ask)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', ask)
    }
  }, [shown])
}
