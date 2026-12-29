// useTurnOn.ts — the one gesture that turns an app of Silos' own back on (or
// off): the silo's own switch, the owner's alone. What the server refuses is
// said in the app's error strip.
import { useStore } from '../store'
import { api } from '../lib/api'

export function useTurnOn(): (silo: string, on?: boolean) => Promise<void> {
  const loadSilos = useStore((s) => s.loadSilos)
  return async (silo, on = true) => {
    try {
      await api.silos.operator(silo, { disabled: !on })
      await loadSilos()
      // every reader of /api/apps reads again now, not at the next event
      useStore.setState((s) => ({ siloTick: s.siloTick + 1 }))
    } catch (e) {
      useStore.setState({ error: e instanceof Error ? e.message : String(e) })
    }
  }
}
