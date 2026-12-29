// ip-range.ts — IP addresses and CIDR ranges as numbers: what a trusted-proxy
// list is written in (platform-settings.ts `trustedProxies`) and how a visitor
// is counted (silos-id.ts signInClientKey). A v4 carried in a v6
// (`::ffff:a.b.c.d`, what a dual-stack socket reports) IS that v4, everywhere:
// one address never has two answers.
import { isIP } from 'node:net'
import { hextets } from './net-guard.js'

interface Ip {
  bits: 32 | 128
  value: bigint
}
interface IpRange extends Ip {
  prefix: number
}

const MAPPED = 0xffffn // the top 96 bits of ::ffff:0:0/96

function parseIp(text: string): Ip | null {
  const kind = isIP(text)
  if (kind === 4) return { bits: 32, value: text.split('.').reduce((n, x) => (n << 8n) | BigInt(x), 0n) }
  // a zone (`fe80::1%eth0`) names an interface of one machine, not an address
  const h = kind === 6 && !text.includes('%') ? hextets(text.toLowerCase()) : null
  if (h === null) return null
  const value = h.reduce((n, x) => (n << 16n) | BigInt(x), 0n)
  return value >> 32n === MAPPED ? { bits: 32, value: value & 0xffff_ffffn } : { bits: 128, value }
}

/** One address (a range of one) or `address/prefix`; null when it is neither. */
function parseRange(text: string): IpRange | null {
  const [address, prefixText, ...rest] = text.split('/')
  const ip = parseIp(address!)
  if (ip === null || rest.length > 0) return null
  if (prefixText === undefined) return { ...ip, prefix: ip.bits }
  if (!/^(0|[1-9]\d{0,2})$/.test(prefixText)) return null
  // written over a mapped v4, the prefix counts from the v6's first bit
  const prefix = Number(prefixText) - (ip.bits === 32 && address!.includes(':') ? 96 : 0)
  return prefix >= 0 && prefix <= ip.bits ? { ...ip, prefix } : null
}

/** Why `text` can't be trusted as a proxy, or null: an IP or a CIDR range
 *  that is not every address. */
export function proxyRangeError(text: string): string | null {
  const r = parseRange(text)
  if (r === null) return `"${text}" is not an IP address or a CIDR range (such as 203.0.113.7 or 203.0.113.0/24)`
  if (r.prefix === 0) return `"${text}" is every address: any visitor could choose who their attempts are counted against — name your proxy's own`
  return null
}

/** Whether an address is in one of the ranges. Nothing that is not an address,
 *  and no range that is not one, ever matches. */
export function ipInRanges(address: string, ranges: readonly string[]): boolean {
  const ip = parseIp(withoutZone(address))
  if (ip === null) return false
  return ranges.some((text) => {
    const r = parseRange(text)
    if (r === null || r.bits !== ip.bits) return false
    const host = BigInt(r.bits - r.prefix)
    return r.value >> host === ip.value >> host
  })
}

/** The client an address stands for: a v4 is itself; a v6 is its /64, what one
 *  customer is handed whole. Null when it is no address. */
export function clientOf(address: string): string | null {
  const ip = parseIp(withoutZone(address))
  if (ip === null) return null
  if (ip.bits === 32) return [24n, 16n, 8n, 0n].map((s) => String((ip.value >> s) & 0xffn)).join('.')
  return `${[112n, 96n, 80n, 64n].map((s) => ((ip.value >> s) & 0xffffn).toString(16)).join(':')}::/64`
}

// a socket reports a link-local peer with its interface
const withoutZone = (address: string): string => address.split('%')[0]!
