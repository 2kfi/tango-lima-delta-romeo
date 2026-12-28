/**
 * Mirrors tldraw's documented development-mode detection:
 * non-HTTPS origins are development, as are localhost and loopback hosts.
 * This deliberately includes private-LAN HTTP URLs used for team testing.
 */
export function isLoopbackHostname(hostname: string): boolean {
  const normalized = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')

  if (normalized === 'localhost' || normalized === '::1') return true

  const octets = normalized.split('.')
  if (octets.length !== 4 || octets[0] !== '127') return false

  return octets.every((octet) => {
    if (!/^\d{1,3}$/.test(octet)) return false
    const value = Number(octet)
    return value >= 0 && value <= 255
  })
}

export function isTldrawDevelopmentContext(protocol: string, hostname: string): boolean {
  return protocol !== 'https:' || isLoopbackHostname(hostname)
}
