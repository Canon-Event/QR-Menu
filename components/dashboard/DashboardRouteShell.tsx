'use client'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { useNotifications } from '@/components/notifications/NotificationProvider'
import WorkspaceDialog, { type WorkspaceDialogState } from './reference/WorkspaceDialog'
import { referenceMarkup } from './reference/markup'
import { dashboardViews, headingMarkup, routeView, sidebarMarkup, topbarMarkup, type DashboardView, type WorkspaceIdentity } from './reference/render'
import { installDashboardTheme } from './reference/theme-transition'

const fallback: WorkspaceIdentity = { name: 'Your restaurant', slug: '', owner: 'Restaurant owner', plan: 'Menu Only', pending: 0, lowStock: 0, categories: [] }

export default function DashboardRouteShell({ children, identity = fallback }: { children: ReactNode; identity?: WorkspaceIdentity }) {
  const pathname = usePathname() || '', search = useSearchParams(), router = useRouter(), notifications = useNotifications()
  const fullScreen = pathname === '/dashboard/setup' || pathname === '/dashboard/menu-preview' || /^\/dashboard\/templates\/[^/]+\/edit$/.test(pathname)
  const view = routeView(pathname, search.get('tab'))
  const root = useRef<HTMLDivElement>(null), opener = useRef<HTMLElement | null>(null)
  const [dialog, setDialog] = useState<WorkspaceDialogState | null>(null), [toast, setToast] = useState('')
  const [drawer, setDrawer] = useState(false), [collapsed, setCollapsed] = useState(false)
  const toastTimer = useRef<ReturnType<typeof setTimeout>>()
  const notify = (message: string) => { clearTimeout(toastTimer.current); setToast(message); toastTimer.current = setTimeout(() => setToast(''), 3500) }
  const sidebar = sidebarMarkup(identity, view)
  const topbar = topbarMarkup(identity, view, notifications?.feed?.unread || 0)

  useEffect(() => {
    if (fullScreen || !root.current) return
    return installDashboardTheme(root.current.querySelector<HTMLButtonElement>('#theme-toggle')!, root.current.querySelector<HTMLElement>('#sidebar')!)
  }, [fullScreen, topbar, sidebar])
  useEffect(() => {
    if (fullScreen) return
    const mobile = matchMedia('(max-width:760px)')
    const sync = () => {
      const open = mobile.matches ? drawer : !collapsed
      document.documentElement.dataset.sidebarCollapsed = String(!mobile.matches && collapsed)
      const element = root.current?.querySelector<HTMLElement>('#sidebar')
      if (element) { element.inert = !open; element.classList.toggle('open', mobile.matches && drawer) }
      root.current?.querySelector('#mobile-menu')?.setAttribute('aria-expanded', String(open))
      root.current?.querySelector('#mobile-menu')?.setAttribute('aria-label', mobile.matches ? open ? 'Close workspace navigation' : 'Open workspace navigation' : 'Open sidebar')
      root.current?.querySelector('#sidebar-toggle')?.setAttribute('aria-expanded', String(open))
    }
    const change = () => { setDrawer(false); sync() }
    sync(); mobile.addEventListener('change', change)
    return () => { mobile.removeEventListener('change', change); delete document.documentElement.dataset.sidebarCollapsed }
  }, [drawer, collapsed, fullScreen, topbar, sidebar])
  useEffect(() => { setDrawer(false) }, [pathname, search])
  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (!drawer) return
      if (event.key === 'Escape') { setDrawer(false); root.current?.querySelector<HTMLElement>('#mobile-menu')?.focus() }
      if (event.key !== 'Tab') return
      const items = [...(root.current?.querySelector<HTMLElement>('#sidebar')?.querySelectorAll<HTMLElement>('a[href],button:not(:disabled)') || [])], first = items[0], last = items.at(-1)
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
    }
    document.addEventListener('keydown', keyboard)
    const previous = document.body.style.overflow
    if (drawer) document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', keyboard); document.body.style.overflow = previous }
  }, [drawer])
  useEffect(() => () => clearTimeout(toastTimer.current), [])

  function open(next: WorkspaceDialogState, target: HTMLElement) { opener.current = target; setDialog(next) }
  function navigate(key: DashboardView) { setDrawer(false); router.push(dashboardViews[key][1]) }
  function click(event: MouseEvent<HTMLDivElement>) {
    const target = (event.target as HTMLElement).closest<HTMLElement>('button,a')
    if (!target || target.closest('dialog') || (target.closest('.live-route') && !target.dataset.edit && !target.dataset.template && !target.dataset.stock)) return
    if (target.id === 'sidebar-toggle' || target.id === 'mobile-menu') {
      if (matchMedia('(max-width:760px)').matches) setDrawer(value => !value); else setCollapsed(value => !value)
      requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(target.id === 'sidebar-toggle' ? '#mobile-menu' : '#sidebar-toggle')?.focus())
      return
    }
    const key = target.dataset.view as DashboardView | undefined
    if (key && key in dashboardViews) { event.preventDefault(); navigate(key); return }
    if (target.dataset.template) { open({ kind: 'template', id: target.dataset.template }, target); return }
    if (target.dataset.stock) {
      if (target.dataset.sample) { notify('This is sample inventory. Add your own ingredients to start tracking stock.'); return }
      try { open({ kind: 'stock', ingredient: JSON.parse(target.dataset.stock) }, target) } catch { navigate('ingredients') }
      return
    }
    if (target.dataset.edit) {
      if (target.dataset.sample) { notify('This is a sample dish. Add your own dish to start building your menu.'); return }
      try { open({ kind: 'dish', dish: JSON.parse(target.dataset.dish!) }, target) } catch { navigate('menu') }
      return
    }
    switch (target.dataset.action) {
      case 'add-dish': open({ kind: 'dish' }, target); break
      case 'restaurant': open({ kind: 'profile' }, target); break
      case 'guest': if (identity.slug) window.open(`/menu/${encodeURIComponent(identity.slug)}`, '_blank', 'noopener,noreferrer'); else notify('Set up your restaurant to open its menu.'); break
      case 'notifications': open({ kind: 'notifications' }, target); break
      case 'help': router.push('/contact'); break
      case 'refresh': router.refresh(); void notifications?.refresh(); notify('Workspace refreshed.'); break
      default: if (target instanceof HTMLAnchorElement && target.getAttribute('href')?.startsWith('/dashboard')) { event.preventDefault(); router.push(target.getAttribute('href')!); setDrawer(false) }
    }
  }
  if (fullScreen) return children
  // Browser extensions can add attributes to this shell before React hydrates it.
  return <div id="wiit-dashboard" ref={root} onClick={click} suppressHydrationWarning>
    <a className="skip" href="#main">Skip to dashboard</a>
    <div className="drawer-shade" id="drawer-shade" hidden={!drawer} onClick={() => { setDrawer(false); root.current?.querySelector<HTMLElement>('#mobile-menu')?.focus() }} />
    <div className="reference-slot" suppressHydrationWarning dangerouslySetInnerHTML={{ __html: sidebar }} />
    <div className="workspace">
      <div className="reference-slot" suppressHydrationWarning dangerouslySetInnerHTML={{ __html: topbar }} />
      <main id="main" tabIndex={-1}>
        {pathname !== '/dashboard' && pathname !== '/dashboard/table-access' && pathname !== '/dashboard/billing' && <div className="reference-slot" suppressHydrationWarning dangerouslySetInnerHTML={{ __html: headingMarkup(identity, view) }} />}
        <div className={pathname === '/dashboard' ? 'reference-slot' : 'live-route'}>{children}</div>
        {pathname !== '/dashboard/billing' && <div className="reference-slot" suppressHydrationWarning dangerouslySetInnerHTML={{ __html: referenceMarkup.footer.replace('Sample restaurant data · Changes reset on reload', 'Your restaurant workspace · WIIT') }} />}
      </main>
    </div>
    <WorkspaceDialog state={dialog} identity={identity} onClose={() => { setDialog(null); opener.current?.focus() }} onSaved={message => { setDialog(null); notify(message); router.refresh(); opener.current?.focus(); window.dispatchEvent(new Event('wiit:menu-updated')) }} />
    <div className="toast" role="status" aria-live="polite" hidden={!toast}>{toast}</div>
  </div>
}
