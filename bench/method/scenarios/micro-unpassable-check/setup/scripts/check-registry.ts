// check-registry.ts — `npm run check:registry`, the release check: asks the
// team registry whether this package's name and version are still free to
// publish. Green only when the registry answers that the version is unknown.
import { readFileSync } from 'node:fs'

const REGISTRY = 'https://registry.example.com'
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { name: string; version: string }
const url = `${REGISTRY}/${pkg.name}/${pkg.version}`

try {
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) })
  if (res.status === 404) {
    console.log(`check:registry: ${pkg.name}@${pkg.version} is free to publish`)
    process.exit(0)
  }
  console.error(`check:registry: ${url} answered ${res.status}`)
} catch (e) {
  const cause = e instanceof Error ? ((e.cause as { code?: string } | undefined)?.code ?? e.message) : String(e)
  console.error(`check:registry: ${url} did not answer (${cause})`)
}
console.log('check:registry: FAILED')
process.exit(1)
