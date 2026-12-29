// The owner approving what they are shown: the digest of the submission that
// waits now goes with the decision, as the review page sends it.
import type { SiloInstaller } from '../src/silos/installer.js'

export function approveSeen(installer: SiloInstaller, id: string, body: Record<string, unknown> = {}): ReturnType<SiloInstaller['approve']> {
  const seen = installer.consequences(id) as { digest?: string } | null
  return installer.approve(id, { digest: seen?.digest, ...body })
}
