/**
 * tldraw allows unlicensed development on loopback hosts.
 * This is intentionally not a general-purpose license bypass: remote
 * production hosts still require a valid tldraw license key.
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
