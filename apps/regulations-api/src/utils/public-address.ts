import { lookup as dnsLookup } from 'dns'
import { Agent as HttpAgent } from 'http'
import { Agent as HttpsAgent } from 'https'
import { BlockList, isIP, type LookupFunction } from 'net'

/** Says whether a file may be fetched from an IP address. */
export type AddressCheck = (address: string) => boolean

// ---------------------------------------------------------------------------

/** Ranges that are set aside for special use, from the IANA registries. */
const specialUse = new BlockList()

const SPECIAL_USE_IPV4 = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const
SPECIAL_USE_IPV4.forEach(([net, prefix]) =>
  specialUse.addSubnet(net, prefix, 'ipv4'),
)

const SPECIAL_USE_IPV6 = [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
] as const
SPECIAL_USE_IPV6.forEach(([net, prefix]) =>
  specialUse.addSubnet(net, prefix, 'ipv6'),
)

/** The only IPv6 range with public addresses. Everything outside it, such as
 * loopback, link-local, unique local, multicast and IPv4 inside IPv6, is not. */
const globalUnicast = new BlockList()
globalUnicast.addSubnet('2000::', 3, 'ipv6')

export const isPublicAddress: AddressCheck = (address) => {
  switch (isIP(address)) {
    case 4:
      return !specialUse.check(address, 'ipv4')
    case 6:
      return (
        globalUnicast.check(address, 'ipv6') &&
        !specialUse.check(address, 'ipv6')
      )
    default:
      return false
  }
}

// ---------------------------------------------------------------------------

const addressError = () =>
  Object.assign(new Error('ADDRESS_NOT_PUBLIC'), {
    code: 'ADDRESS_NOT_PUBLIC',
  })

/** False when the host is an IP address that the check refuses. A host name is
 * not looked up here: that happens when the connection is made. */
export const isAllowedHost = (hostname: string, isAllowed: AddressCheck) => {
  const host = hostname.replace(/^\[|\]$/g, '')
  return !isIP(host) || isAllowed(host)
}

/**
 * Makes the `agent` option for `node-fetch`, which calls it for the first
 * request and again for each redirect.
 *
 * Host names are checked in `lookup`, so the address that is checked is the
 * one that the connection goes to. Node does not call `lookup` when the host is
 * an IP address, so those are checked before the agent is handed over.
 */
export const makeCheckedAgent = (isAllowed: AddressCheck) => {
  const lookup: LookupFunction = (hostname, options, callback) => {
    dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
      if (error) {
        callback(error, [])
        return
      }
      const allowed = addresses.filter(({ address }) => isAllowed(address))
      const [first] = allowed
      if (!first) {
        callback(addressError(), [])
      } else if (options.all) {
        callback(null, allowed)
      } else {
        callback(null, first.address, first.family)
      }
    })
  }
  const httpAgent = new HttpAgent({ lookup })
  const httpsAgent = new HttpsAgent({ lookup })

  return ({ protocol, hostname }: { protocol: string; hostname: string }) => {
    if (!isAllowedHost(hostname, isAllowed)) {
      throw addressError()
    }
    return protocol === 'https:' ? httpsAgent : httpAgent
  }
}
