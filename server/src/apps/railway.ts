// apps/railway.ts — the `railway` target's hands (catalogs.md «Targets»,
// `railway`): one service with one volume, running the image the manifest
// names, on the Railway account RAILWAY_TOKEN belongs to. Driven through
// Railway's public GraphQL API with fetch, from the server — never a CLI.
//
// RAILWAY_TOKEN (a workspace token) is read from the Vault by the kernel and
// rides in the Authorization header of each call to the platform, nowhere
// else: never a service variable, never a record, never a log or an error.
//
// START (run): creates — or reuses, by the ids the record keeps
// (`platform`) — project → service → volume at the declared mount → the
// service's public domain (so `{host}` is known before the first deploy) →
// its variables (the declared values resolved, PORT, the delivered secrets;
// `replace`, so the kernel sets nothing else) → the image as its source with
// the declared health path → one deployment. Each id is recorded the moment
// the platform gives it: a step that fails leaves nothing unrecorded, and the
// next start goes on from there. Health: the NEW deployment's status is
// SUCCESS and a GET of the health path at https://<domain> answers below 400
// (during an upgrade the old deployment still serves the domain: its answer
// alone proves nothing). A start that does not come up within the window has
// its deployment removed.
//
// The deployment's log is read through the API for the `signin` step's match
// (handed to the engine's sink: memory alone) and the masked tail.
//
// STOP (halt): every live deployment of the service removed — the service,
// its volume and its address stay, and the volume keeps being billed.
// RETIRE (takeDown): its domain given up; the volume stays, and so do the
// project and service it hangs from (what the platform needs kept for it to
// survive). UPGRADE and ROLLBACK: the engine runs the same image again with
// another `{version}` over the same volume and address.
//
// Railway's refusals become the record's `why` in plain words.
import type { InstanceRecord } from './instances.js'
import { imageEnv, withinMs, type ApprovedSteps } from './steps.js'
import type { StepFailure, TargetContext, TargetHands, TargetJob } from './target.js'

type Json = Record<string, unknown>
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
const isStr = (v: unknown): v is string => typeof v === 'string'

export const RAILWAY_API = 'https://backboard.railway.com/graphql/v2'
const CREDENTIAL = 'RAILWAY_TOKEN'
const POLL_MS = 5_000
const LOG_LIMIT = 500
const RATE_RETRIES = 3
const SIGNIN_WINDOW_MS = 10 * 60_000 // the log is read for the link this long after a deploy

// statuses of a deployment that still runs, or is on its way to
const ALIVE = ['BUILDING', 'DEPLOYING', 'INITIALIZING', 'QUEUED', 'WAITING', 'SUCCESS', 'SLEEPING', 'NEEDS_APPROVAL']
// a deployment that will not come up by itself
const ENDED = ['FAILED', 'CRASHED', 'REMOVED', 'REMOVING', 'SKIPPED']
const ENDED_WORDS: Record<string, string> = { FAILED: 'failed', CRASHED: 'crashed', REMOVED: 'was removed', REMOVING: 'was removed', SKIPPED: 'was skipped' }

export interface RailwayOptions {
  // the upstream's newest stable release (the same anonymous registry read
  // as on a machine: the release reaches the image as {version})
  newest: (pkg: string, line?: string) => Promise<string | null>
  fetch?: typeof fetch
  api?: string // the GraphQL endpoint (a test bench's fake one)
  sleep?: (ms: number) => Promise<void>
  pollMs?: number
}

// a refusal of the platform's, already in the owner's words
export class RailwayRefused extends Error {}

// Railway's own message → the owner's words
export function railwayWords(message: string): string {
  const m = message.trim()
  if (/trial has expired/i.test(m)) return 'Railway refused: your trial has expired — choose a plan at railway.com'
  if (/not authori[sz]ed|unauthori[sz]ed|invalid token|token.*(invalid|expired)/i.test(m))
    return 'Railway refused RAILWAY_TOKEN — it is not a workspace token, or it was revoked; put a workspace token from railway.com in the Vault'
  if (/rate limit|too many requests/i.test(m)) return 'Railway is limiting how often Silos may call it — try again in a few minutes'
  if (/usage limit|plan limit|exceeded/i.test(m)) return `Railway refused: ${m.slice(0, 200)} — see your plan at railway.com`
  return `Railway refused: ${m.slice(0, 300)}`
}

interface Watch {
  deployment: string
  out: (line: string) => void
  seen: Set<string>
  until: number
}

export function railwayTarget(o: RailwayOptions): (ctx: TargetContext) => TargetHands {
  const doFetch = o.fetch ?? fetch
  const api = o.api ?? RAILWAY_API
  const sleep =
    o.sleep ??
    ((ms: number) =>
      new Promise<void>((res) => {
        setTimeout(res, ms).unref()
      }))
  const pollMs = o.pollMs ?? POLL_MS

  return (ctx) => {
    const watches = new Map<string, Watch>() // instance → the deployment whose log is read

    async function gql<T = Json>(token: string, query: string, variables: Json = {}): Promise<T> {
      for (let attempt = 0; ; attempt++) {
        let res: Response
        try {
          res = await doFetch(api, {
            method: 'POST',
            headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
            body: JSON.stringify({ query, variables }),
            signal: AbortSignal.timeout(30_000),
          })
        } catch (e) {
          throw new RailwayRefused(`Railway could not be reached (${e instanceof Error ? e.name : 'network'}) — try again in a moment`)
        }
        if (res.status === 429) {
          if (attempt >= RATE_RETRIES) throw new RailwayRefused(railwayWords('rate limit'))
          const after = Number(res.headers.get('retry-after'))
          await sleep(Number.isFinite(after) && after > 0 ? Math.min(after, 60) * 1000 : 2000 * 2 ** attempt)
          continue
        }
        let body: unknown = null
        try {
          body = await res.json()
        } catch {
          /* said below */
        }
        const errors = isObj(body) && Array.isArray(body.errors) ? body.errors : []
        const first = errors.find(isObj)
        if (first && isStr(first.message)) throw new RailwayRefused(railwayWords(first.message))
        if (res.status === 401 || res.status === 403) throw new RailwayRefused(railwayWords('not authorized'))
        if (!res.ok || !isObj(body) || !isObj(body.data)) throw new RailwayRefused(`Railway answered HTTP ${res.status} — try again in a moment`)
        return body.data as T
      }
    }

    const tokenOf = (): string | null => {
      const t = ctx.secret(CREDENTIAL)
      return t && t !== '' ? t : null
    }
    const ids = (r: InstanceRecord): Record<string, string> => ({ ...(r.platform ?? {}) })
    const keep = (r: InstanceRecord, patch: Record<string, string | undefined>): void => {
      const p = ids(r)
      for (const [k, v] of Object.entries(patch)) {
        if (v === undefined) delete p[k]
        else p[k] = v
      }
      ctx.set(r, { platform: p })
    }
    const s = (steps: ApprovedSteps): { image: string; env: Json; port: number; path: string; within: unknown; mount: string; signin: string | null } => {
      const t = steps.steps
      const health = isObj(t.health) ? t.health : {}
      return {
        image: String(t.image),
        env: isObj(t.env) ? t.env : {},
        port: Number(t.port),
        path: isStr(health.http) ? health.http : '/',
        within: health.within,
        mount: isObj(t.data) && isStr(t.data.mount) ? t.data.mount : '/data',
        signin: isObj(t.signin) && isStr(t.signin.match) ? t.signin.match : null,
      }
    }

    async function getOk(url: string): Promise<boolean> {
      try {
        const res = await doFetch(url, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(10_000) })
        try {
          await res.body?.cancel()
        } catch {
          /* nothing to read */
        }
        return res.status < 400
      } catch {
        return false
      }
    }

    async function status(token: string, deployment: string): Promise<string | null> {
      try {
        const d = await gql<{ deployment?: { status?: unknown } }>(token, 'query($id: String!) { deployment(id: $id) { id status } }', { id: deployment })
        return isStr(d.deployment?.status) ? d.deployment.status : null
      } catch {
        return null
      }
    }

    // the deployment's log, the lines not read yet, into the engine's sink
    async function readLog(token: string, w: Watch): Promise<void> {
      let logs: unknown[] = []
      try {
        const d = await gql<{ deploymentLogs?: unknown }>(
          token,
          'query($id: String!, $limit: Int) { deploymentLogs(deploymentId: $id, limit: $limit) { timestamp message } }',
          { id: w.deployment, limit: LOG_LIMIT },
        )
        logs = Array.isArray(d.deploymentLogs) ? d.deploymentLogs : []
      } catch {
        return
      }
      for (const l of logs) {
        if (!isObj(l) || !isStr(l.message)) continue
        const key = `${String(l.timestamp)}\0${l.message}`
        if (w.seen.has(key)) continue
        w.seen.add(key)
        w.out(l.message)
      }
    }

    async function removeLive(token: string, r: InstanceRecord): Promise<number> {
      const p = ids(r)
      if (!p.serviceId || !p.environmentId) return 0
      const d = await gql<{ deployments?: { edges?: Array<{ node?: { id?: unknown } }> } }>(
        token,
        'query($input: DeploymentListInput!) { deployments(first: 20, input: $input) { edges { node { id status } } } }',
        { input: { projectId: p.projectId, environmentId: p.environmentId, serviceId: p.serviceId, status: { in: ALIVE } } },
      )
      const live = (d.deployments?.edges ?? []).map((e) => e.node?.id).filter(isStr)
      for (const id of live) await gql(token, 'mutation($id: String!) { deploymentRemove(id: $id) }', { id })
      return live.length
    }

    // the project, service, volume and domain — each made once, recorded the
    // moment the platform gives its id, reused by every later start
    async function provision(token: string, r: InstanceRecord, x: ReturnType<typeof s>, step: { now: string }): Promise<Record<string, string>> {
      let p = ids(r)
      if (!p.projectId) {
        step.now = 'image'
        const t = await gql<{ apiToken?: { workspaces?: Array<{ id?: unknown }> } }>(token, '{ apiToken { workspaces { id } } }')
        const ws = (t.apiToken?.workspaces ?? []).map((w) => w.id).filter(isStr)
        if (ws.length === 0) throw new RailwayRefused('RAILWAY_TOKEN reaches no Railway workspace — put a workspace token from railway.com in the Vault')
        if (ws.length > 1)
          throw new RailwayRefused('RAILWAY_TOKEN reaches several Railway workspaces — put a token of the one workspace that should bill this in the Vault')
        const d = await gql<{ projectCreate: { id: string; environments?: { edges?: Array<{ node?: { id?: unknown; name?: unknown } }> } } }>(
          token,
          'mutation($input: ProjectCreateInput!) { projectCreate(input: $input) { id name environments { edges { node { id name } } } } }',
          { input: { name: `${r.name} (Silos)`, description: `${r.name}, kept by Silos (${r.id})`, workspaceId: ws[0] } },
        )
        const envs = (d.projectCreate.environments?.edges ?? []).map((e) => e.node).filter(isObj)
        const env = envs.find((e) => e.name === 'production') ?? envs[0]
        keep(r, { projectId: d.projectCreate.id, ...(env && isStr(env.id) ? { environmentId: env.id } : {}) })
        p = ids(r)
      }
      if (!p.environmentId) {
        step.now = 'image'
        const d = await gql<{ environments?: { edges?: Array<{ node?: { id?: unknown; name?: unknown } }> } }>(
          token,
          'query($projectId: String!) { environments(projectId: $projectId) { edges { node { id name } } } }',
          { projectId: p.projectId },
        )
        const envs = (d.environments?.edges ?? []).map((e) => e.node).filter(isObj)
        const env = envs.find((e) => e.name === 'production') ?? envs[0]
        if (!env || !isStr(env.id)) throw new RailwayRefused('Railway answered no environment for the project Silos made')
        keep(r, { environmentId: env.id })
        p = ids(r)
      }
      if (!p.serviceId) {
        step.now = 'image'
        // made bare: the image becomes its source only once its variables are
        // set, so the platform never runs it unconfigured
        const d = await gql<{ serviceCreate: { id: string } }>(token, 'mutation($input: ServiceCreateInput!) { serviceCreate(input: $input) { id name } }', {
          input: { projectId: p.projectId, environmentId: p.environmentId, name: r.app },
        })
        keep(r, { serviceId: d.serviceCreate.id })
        p = ids(r)
      }
      if (!p.volumeId) {
        step.now = 'data'
        const d = await gql<{ volumeCreate: { id: string; name?: unknown } }>(
          token,
          'mutation($input: VolumeCreateInput!) { volumeCreate(input: $input) { id name } }',
          { input: { projectId: p.projectId, environmentId: p.environmentId, serviceId: p.serviceId, mountPath: x.mount } },
        )
        const name = isStr(d.volumeCreate.name) ? d.volumeCreate.name : d.volumeCreate.id
        keep(r, { volumeId: d.volumeCreate.id, volumeName: name })
        ctx.set(r, { data: `the volume ${name} of the service ${r.app} in the Railway project «${r.name} (Silos)»` })
        p = ids(r)
      }
      if (!p.domainId || !p.domain) {
        step.now = 'port'
        const d = await gql<{ serviceDomainCreate: { id: string; domain: string } }>(
          token,
          'mutation($input: ServiceDomainCreateInput!) { serviceDomainCreate(input: $input) { id domain } }',
          { input: { environmentId: p.environmentId, serviceId: p.serviceId, targetPort: x.port } },
        )
        keep(r, { domainId: d.serviceDomainCreate.id, domain: d.serviceDomainCreate.domain })
        p = ids(r)
      }
      return p
    }

    const hands: TargetHands = {
      localOnly: false,
      // the credential is checked with the other secrets before anything moves
      prepare: async () => (tokenOf() === null ? { ok: false, refused: `add ${CREDENTIAL} to the Vault first` } : { ok: true, ctx: null }),
      newest: (pkg, line) => o.newest(pkg, line),
      // the same image for every release: any version can be deployed again
      hasRelease: () => true,
      put: async () => null,

      async run(r: InstanceRecord, steps: ApprovedSteps, _c: unknown, version: string, job: TargetJob): Promise<StepFailure | null> {
        const token = tokenOf()
        if (token === null) return { step: 'secrets', words: `${CREDENTIAL} left the Vault` }
        const x = s(steps)
        const step = { now: 'image' }
        let deployment: string
        let url: string
        try {
          const p = await provision(token, r, x, step)
          if (job.cancelled) return null
          url = `https://${p.domain!}`
          ctx.set(r, { url })
          step.now = 'env'
          const env = imageEnv({ env: x.env, port: x.port, mount: x.mount, version, host: p.domain!, secrets: steps.secrets, valueOf: (n) => ctx.secret(n) })
          if (env.missing.length > 0) return { step: 'secrets', words: `${env.missing.join(' and ')} left the Vault` }
          await gql(token, 'mutation($input: VariableCollectionUpsertInput!) { variableCollectionUpsert(input: $input) }', {
            input: { projectId: p.projectId, environmentId: p.environmentId, serviceId: p.serviceId, variables: env.env, replace: true, skipDeploys: true },
          })
          step.now = 'image'
          await gql(
            token,
            'mutation($serviceId: String!, $environmentId: String, $input: ServiceInstanceUpdateInput!) { serviceInstanceUpdate(serviceId: $serviceId, environmentId: $environmentId, input: $input) }',
            { serviceId: p.serviceId, environmentId: p.environmentId, input: { source: { image: x.image }, healthcheckPath: x.path } },
          )
          if (job.cancelled) return null
          const d = await gql<{ serviceInstanceDeployV2?: unknown }>(
            token,
            'mutation($serviceId: String!, $environmentId: String!) { serviceInstanceDeployV2(serviceId: $serviceId, environmentId: $environmentId) }',
            { serviceId: p.serviceId, environmentId: p.environmentId },
          )
          if (!isStr(d.serviceInstanceDeployV2)) throw new RailwayRefused('Railway started no deployment')
          deployment = d.serviceInstanceDeployV2
          keep(r, { deploymentId: deployment })
        } catch (e) {
          return {
            step: step.now,
            words: e instanceof RailwayRefused ? e.message : `the call to Railway failed (${e instanceof Error ? e.message : String(e)})`,
          }
        }
        // health within the window: the new deployment SUCCESS and the address answering
        const w: Watch = { deployment, out: ctx.output(r, x.signin, url), seen: new Set(), until: ctx.now() + SIGNIN_WINDOW_MS }
        watches.set(r.id, w)
        const deadline = ctx.now() + withinMs(x.within)
        let last: string | null = null
        while (!job.cancelled && ctx.now() < deadline) {
          last = (await status(token, deployment)) ?? last
          await readLog(token, w)
          if (last !== null && ENDED.includes(last)) break
          if (last === 'SUCCESS' && (await getOk(`${url}${x.path}`))) {
            await readLog(token, w)
            return null
          }
          await sleep(pollMs)
        }
        if (job.cancelled) return null
        // what this start deployed is taken off again
        try {
          await gql(token, 'mutation($id: String!) { deploymentRemove(id: $id) }', { id: deployment })
        } catch {
          /* said by the record: failed */
        }
        watches.delete(r.id)
        keep(r, { deploymentId: undefined })
        if (last !== null && ENDED.includes(last))
          return { step: 'image', words: `its deployment on Railway ${ENDED_WORDS[last] ?? last.toLowerCase()} before it answered ${x.path}` }
        return {
          step: 'health',
          words: `${r.name} did not answer ${x.path} within ${String(x.within ?? '60s')}${last ? ` (its deployment was ${last.toLowerCase()})` : ''}`,
        }
      },

      // a new deployment replaces the old one by itself, the old serving until the new answers
      switchOver: async () => {},

      async halt(r: InstanceRecord): Promise<'stopped' | 'gone' | 'stuck'> {
        watches.delete(r.id)
        const token = tokenOf()
        if (!r.platform?.serviceId) return 'gone'
        if (token === null) return 'stuck'
        try {
          const n = await removeLive(token, r)
          keep(r, { deploymentId: undefined })
          return n > 0 ? 'stopped' : 'gone'
        } catch {
          return 'stuck'
        }
      },

      async live(r: InstanceRecord): Promise<boolean> {
        const token = tokenOf()
        const deployment = r.platform?.deploymentId
        if (!deployment) return false
        if (token === null) return true // unknown: health decides
        const w = watches.get(r.id)
        if (w && w.deployment === deployment && ctx.now() < w.until) await readLog(token, w)
        const st = await status(token, deployment)
        return st === null || !ENDED.includes(st)
      },

      healthy: async (r) =>
        r.url !== undefined && (await getOk(`${r.url}${isObj(r.steps.steps.health) && isStr(r.steps.steps.health.http) ? r.steps.steps.health.http : '/'}`)),

      async takeDown(r: InstanceRecord): Promise<{ data?: string }> {
        const token = tokenOf()
        const domainId = r.platform?.domainId
        if (domainId) {
          if (token === null) throw new Error(`its address on Railway stays: ${CREDENTIAL} is not in the Vault`)
          try {
            await gql(token, 'mutation($id: String!) { serviceDomainDelete(id: $id) }', { id: domainId })
          } catch (e) {
            throw new Error(`its address on Railway could not be given up (${e instanceof Error ? e.message : String(e)})`)
          }
          keep(r, { domainId: undefined, domain: undefined })
        }
        return r.data ? { data: r.data } : {}
      },

      // the volume stays on Railway until the owner deletes it there: Silos cannot see it go
      dataGone: () => false,

      ran: (r, v) => {
        const env = isObj(r.steps.steps.env) ? r.steps.steps.env : {}
        const key = Object.entries(env).find(([, val]) => val === '{version}')?.[0]
        return `deploy ${String(r.steps.steps.image)}${key ? ` with ${key}=${v}` : ''} on Railway`
      },
    }
    return hands
  }
}
