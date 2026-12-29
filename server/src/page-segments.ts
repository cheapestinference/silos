// page-segments.ts — the first segments of the web UI's own pages
// (/agent/…, /project/…, /settings…). ONE list, read by both sides: the web
// router (web/src/lib/routes.ts) routes only a path whose first segment is
// here — a page added there without its segment here does not open — and
// the kernel counts each as an address of its own, which no app's door may
// hold (apps/door.ts, catalogs.md «Targets», the door). The server's own
// routes and the files of the built UI are read from what really exists
// (apps/door.ts kernelSegments); these are the pages the server only knows
// as «the SPA's».
export const PAGE_SEGMENTS = [
  'agent',
  'project',
  'settings',
  'automation',
  'automations',
  'tasks',
  'task',
  'background',
  'usage',
  'map',
  'system',
  'files',
  'vault',
  'silo',
  'app',
  'console',
] as const
