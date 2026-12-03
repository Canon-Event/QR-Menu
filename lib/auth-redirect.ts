// Return to our owner or staff workspace, retaining the origin allowlist.
export function dashboardReturnPath(value: string | null, origin: string) {
  if (!value) return '/dashboard'
  try {
    const url = new URL(value, origin)
    if (url.origin === origin && url.pathname === '/plans') {
      const plan = url.searchParams.get('plan')
      return plan === 'standard' || plan === 'premium' || plan === 'free' ? '/plans?plan=' + plan : '/plans'
    }
    if (url.origin === origin && (url.pathname === '/admin' || url.pathname.startsWith('/admin/') || url.pathname === '/dashboard' || url.pathname.startsWith('/dashboard/') || url.pathname === '/staff' || url.pathname.startsWith('/staff/'))) return url.pathname + url.search
  } catch { /* Invalid return links go to the dashboard home. */ }
  return '/dashboard'
}
