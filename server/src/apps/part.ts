// apps/part.ts — an app that is PART of Silos (Silo Standard: `spec.apps[].part`):
// the kernel serves it itself, its door is a path of Silos' own, and there is
// nothing to install, run or retire. Only a manifest Silos ships may use the
// form (silos/native.ts shippedPart; the validator and the installer refuse
// every other). Pure: reads a manifest.
type Json = Record<string, unknown>
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)

export const PART_KEYS = ['id', 'name', 'part'] as const
export const PART_PATH = /^\/[a-z][a-z0-9-]*$/

export interface PartApp {
  app: string
  name: string
  path: string
  holds?: string
}

const appsOf = (manifest: unknown): Json[] => {
  const spec = isObj(manifest) && isObj(manifest.spec) ? manifest.spec : null
  return spec && Array.isArray(spec.apps) ? spec.apps.filter(isObj) : []
}

// does this manifest (valid or not) claim to be part of Silos?
export const claimsPart = (manifest: unknown): boolean => appsOf(manifest).some((a) => a.part !== undefined)

// the part app a manifest declares, or null
export function partOf(manifest: unknown): PartApp | null {
  for (const a of appsOf(manifest)) {
    if (!isObj(a.part) || typeof a.part.path !== 'string' || typeof a.id !== 'string') continue
    return {
      app: a.id,
      name: typeof a.name === 'string' ? a.name : a.id,
      path: a.part.path,
      ...(typeof a.part.holds === 'string' ? { holds: a.part.holds } : {}),
    }
  }
  return null
}

export const PART_REFUSAL =
  "an app that is part of Silos (spec.apps[].part) is declared only by the manifest Silos ships: no other silo can claim Silos' own pages, nor take the id of one that does"
