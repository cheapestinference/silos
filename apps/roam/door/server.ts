// The Silos door: Silos forwards what reaches its own address at Roam's
// prefixes to Roam's loopback port, saying in X-Forwarded-Host and
// X-Forwarded-Proto where the request came to (any other forwarded header is
// Silos' to drop). This relay admits those requests at that origin, and
// names it as the only one that may frame Roam: Silos' own page.
import { contribute, defineFacet } from '@earendil-works/pi-roam/v1'
import { Http } from '@earendil-works/pi-roam/v1/server'
import { silosDoorPlugin } from './plugin.ts'

export default defineFacet((host) => {
  contribute(host, silosDoorPlugin.id('admission'), (self) => {
    self.contribute(Http, {
      relays: [
        {
          name: 'silos-door',
          verify: (request) => {
            const forwardedHost = request.headers.get('x-forwarded-host')
            const proto = request.headers.get('x-forwarded-proto')
            if (forwardedHost === null || !/^[a-z0-9.:-]+$/.test(forwardedHost)) return undefined
            if (proto !== 'http' && proto !== 'https') return undefined
            const origin = `${proto}://${forwardedHost}`
            return { origin, framer: origin }
          },
        },
      ],
    })
  })
})
