import 'server-only'

function parseOrigin(value?: string) {
  if (!value) return null
  try {
    const url = new URL(value)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) return null
    return url
  } catch {
    return null
  }
}

function isPublicHttps(url: URL | null): url is URL {
  if (url?.protocol !== 'https:') return false
  const host = url.hostname.replace(/\.$/, '')
  return host !== 'localhost' && !host.endsWith('.localhost') && !host.startsWith('127.') && !['0.0.0.0', '[::]', '[::1]'].includes(host)
}

export function publicOrigin() {
  const configured = parseOrigin(process.env.NEXT_PUBLIC_BASE_URL)
  const productionDomain = process.env.VERCEL_PROJECT_PRODUCTION_URL
  const hostedOnVercel = process.env.VERCEL_ENV !== 'development'
    && (process.env.VERCEL === '1' || Boolean(productionDomain))

  if (hostedOnVercel) {
    if (isPublicHttps(configured)) return configured.origin
    // Permanent signs must use the project domain, never an individual preview deployment.
    const stableOrigin = productionDomain && parseOrigin('https://' + productionDomain)
    if (stableOrigin && isPublicHttps(stableOrigin)) return stableOrigin.origin
  } else {
    if (configured) return configured.origin
    if (!process.env.NEXT_PUBLIC_BASE_URL && process.env.NODE_ENV === 'development') return 'http://localhost:3000'
  }

  throw new Error('Configure NEXT_PUBLIC_BASE_URL with the public website origin.')
}
