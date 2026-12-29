// store/catalog.ts — what the machine offers, loaded at boot: the model
// catalog, harnesses, providers and installed silos.
import type { StateCreator } from 'zustand'
import { api } from '../lib/api'
import { setHarnessDescriptors } from '../lib/harnesses'
import { reconcileSiloLooks } from '../lib/look'
import type { State } from './state'

export type CatalogSlice = Pick<
  State,
  'catalog' | 'providers' | 'ownLoginEmpty' | 'silos' | 'siloOffers' | 'loadCatalog' | 'loadHarnesses' | 'loadProviders' | 'loadSilos'
>

export const createCatalogSlice: StateCreator<State, [], [], CatalogSlice> = (set) => {
  return {
    silos: [],
    siloOffers: null,
    providers: [],
    ownLoginEmpty: [],
    catalog: [],

    // an honest catalog — boot-only, failure = an honest empty (the chips
    // fall back to "models seen in use" + Custom), never blocks startup.
    async loadCatalog() {
      try {
        const { models } = await api.models()
        set({ catalog: models })
      } catch (e) {
        console.warn('failed to load the model catalog:', e)
      }
    },

    async loadHarnesses() {
      try {
        // Promise.resolve: an automocked api answers undefined, not a promise
        const v = await Promise.resolve(api.harnesses())
        // lib/harnesses.ts holds the list (surfaces read it through
        // descriptorOf/useHarness, which subscribe to the module); the store
        // only triggers the load
        setHarnessDescriptors(v?.harnesses)
      } catch (e) {
        console.warn('failed to load the harnesses:', e)
      }
    },

    async loadProviders() {
      try {
        const providers = await api.providers.list()
        // an automocked api answers undefined
        set({ providers: providers ?? [], ownLoginEmpty: api.providers.ownLoginEmpty() ?? [] })
      } catch (e) {
        console.warn('failed to load providers:', e)
      }
    },

    async loadSilos() {
      try {
        const { silos, available } = await api.silos.list()
        // the app whose sheet is open was submitted by it: its card stays
        // under the sheet until it is added
        set((s) => {
          const adding = s.siloOffers?.find((o) => o.id === s.addingApp)
          const offers = available ?? []
          const waits = adding !== undefined && !offers.some((o) => o.id === adding.id) && !silos.some((x) => x.id === adding.id && x.state === 'active')
          return { silos, siloOffers: waits ? [...offers, adding].sort((a, b) => a.id.localeCompare(b.id)) : offers }
        })
        // a look chosen from a silo was painted from its cache at boot:
        // settle it against what the active silos bring now (lib/look.ts)
        reconcileSiloLooks(silos)
      } catch {
        // best-effort: an unread registry keeps the surface as it was (the
        // next silo event reads it again)
        set((s) => (s.siloOffers === null ? { siloOffers: [] } : {}))
      }
    },
  }
}
