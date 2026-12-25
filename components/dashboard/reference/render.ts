import { menuTemplates } from '@/lib/template-catalog'
import { referenceMarkup } from './markup'

export const dashboardViews = {
  signs: ['Signs & NFC', '/dashboard/signs'], overview: ['Overview', '/dashboard'], tables: ['Table verification', '/dashboard/table-access'],
  billing: ['Billing & POS', '/dashboard/billing'], import: ['Menu photo import', '/dashboard/ai-menu'],
  orders: ['Orders', '/dashboard/orders'], loyalty: ['Loyalty & rewards', '/dashboard/loyalty'],
  analytics: ['Analytics', '/dashboard/analytics'], templates: ['Menu templates', '/dashboard/templates'],
  menu: ['Dishes & categories', '/dashboard/menu'], ingredients: ['Ingredients', '/dashboard/menu?tab=ingredients'],
  models: ['3D models', '/dashboard/menu?tab=models'], media: ['Media library', '/dashboard/menu?tab=media'],
  restaurant: ['Restaurant details', '/dashboard/settings'], qr: ['QR settings', '/dashboard/settings?tab=qr'],
  domain: ['Custom domain', '/dashboard/settings?tab=domain'], employees: ['Employees', '/dashboard/employees'],
  subscription: ['Subscription', '/plans'], team: ['Team members', '/dashboard/team'], settings: ['Settings', '/dashboard/settings'],
} as const
export type DashboardView = keyof typeof dashboardViews
export type WorkspaceIdentity = { name: string; slug: string; owner: string; plan: string; pending: number; lowStock: number; categories: { id: string; name: string }[] }
export type OverviewDish = { id: string; name: string; price: number; description?: string | null; category_id?: string | null; is_veg: boolean; is_available: boolean }
export const templates = menuTemplates
export const escapeHtml = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]!))
export const displayMoney = (value: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(value).replace(/\.00$/, '')
export function routeView(path: string, tab?: string | null): DashboardView {
  if (path === '/dashboard/menu' && ['ingredients', 'models', 'media'].includes(tab || '')) return tab as DashboardView
  if (path === '/dashboard/settings' && ['qr', 'domain'].includes(tab || '')) return tab as DashboardView
  return (Object.keys(dashboardViews) as DashboardView[]).find(key => dashboardViews[key][1] === path && key !== 'restaurant') || 'overview'
}
function initials(name: string) { return name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase() || 'RO' }
export function sidebarMarkup(identity: WorkspaceIdentity, active: DashboardView) {
  return referenceMarkup.sidebar
    .replace('href="#overview" aria-label="WIIT dashboard"', 'href="/dashboard" aria-label="WIIT dashboard"')
    .replace(/<a href="#[^"]+" class="nav-link(?: selected)?" data-view="([^"]+)"(?: aria-current="page")?>/g, (_, key: DashboardView) => `<a href="${dashboardViews[key][1]}" class="nav-link${key === active ? ' selected' : ''}" data-view="${key}"${key === active ? ' aria-current="page"' : ''}>`)
    .replaceAll('The Courtyard', escapeHtml(identity.name))
    .replace('>C</span>', `>${escapeHtml(identity.name[0]?.toUpperCase() || 'R')}</span>`)
    .replace('Menu Only workspace', `${escapeHtml(identity.plan)} plan`)
    .replace('data-pending>1', `data-pending>${identity.pending}`)
    .replace('<i class="stock-notice" aria-label="Low stock"></i>', identity.lowStock ? '<i class="stock-notice" aria-label="Low stock"></i>' : '')
    .replace('>RO</span>', `>${escapeHtml(initials(identity.owner))}</span>`)
    .replace('Restaurant owner</b>', `${escapeHtml(identity.owner)}</b>`)
    .replace('Design preview</small>', 'Restaurant owner</small>')
    .replace('data-action="reset" aria-label="Reset preview"', 'data-action="refresh" aria-label="Refresh workspace"')
}
export function topbarMarkup(identity: WorkspaceIdentity, active: DashboardView, unread: number) {
  return referenceMarkup.topbar.replace('id="breadcrumb">Overview', `id="breadcrumb">${dashboardViews[active][0]}`)
    .replace('>RO</span>', `>${escapeHtml(initials(identity.owner))}</span>`)
    .replace('<span>Restaurant owner</span>', `<span>${escapeHtml(identity.owner)}</span>`)
    .replace('Notifications, 2 unread', `Notifications${unread ? `, ${unread} unread` : ''}`)
    .replace('<i></i></button><span class="header-divider">', `${unread ? '<i></i>' : ''}</button><span class="header-divider">`)
}
export function headingMarkup(identity: WorkspaceIdentity, view: DashboardView, sample = false) {
  const descriptions: Partial<Record<DashboardView, string>> = {
    menu: 'A place for every dish, and every detail.', ingredients: 'Keep an eye on the ingredients behind your menu.', orders: 'Follow each order from the table to the kitchen.', templates: 'Find a look that belongs with your food.', settings: 'The details that make this restaurant yours.', analytics: 'A closer look at your restaurant’s menu activity.', billing: 'Bring the table, the order, and the bill together.',
  }
  const date = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }).format(new Date())
  const planLink = view === 'overview' && identity.slug
    ? `<a class="current-plan-link" href="${dashboardViews.subscription[1]}">Current plan <strong>${escapeHtml(identity.plan)}</strong></a>`
    : ''
  return referenceMarkup.pageHeader.replace('Design preview', sample ? 'Sample data' : 'Live workspace')
    .replace('</span></div><h1', `</span>${planLink}</div><h1`)
    .replace('A good day starts here.', view === 'overview' ? 'A good day starts here.' : dashboardViews[view][0])
    .replace(/<p id="page-description">[\s\S]*?<\/p>/, `<p id="page-description">${view === 'overview' ? `Here’s what’s happening at <span data-restaurant>${escapeHtml(identity.name)}</span>.` : descriptions[view] || 'The tools behind a good restaurant experience.'}</p>`)
    .replace('Thu, 26 Nov', escapeHtml(date))
}
export function templateCard(item: typeof templates[number], design: string, name: string) {
  const current = design === item.id
  const height = ({ A: 660, B: 622, C: 569, D: 587, E: 624, F: 622 } as Record<string,number>)[item.id]
  const captionName = Array.from(name).length > 26
  return `<button class="template-card ${current ? 'active' : ''}" data-template="${item.id}" aria-label="Preview ${escapeHtml(item.name)}${current ? ', current design' : ''}">
    <span class="gallery-proof" aria-hidden="true">
      <span class="gallery-sheet" style="aspect-ratio:440/${height}">
        <img src="/assets/dashboard/cover-${item.id}.webp" width="440" height="${height}" alt="">
        ${['E','F'].includes(item.id) ? '' : `<span class="gallery-lettering">${captionName ? '' : `<b>${escapeHtml(name)}</b>`}<span>Menu</span></span>`}
      </span>
    </span>
    <span class="template-copy"><span><b>${escapeHtml(item.name)}</b><small>${escapeHtml(item.detail)}</small>${captionName ? `<small>${escapeHtml(name)}</small>` : ''}</span>${current ? '<span class="template-in-use">In use</span>' : '<span aria-hidden="true">›</span>'}</span>
  </button>`
}
export type OverviewData = {
  name: string; slug: string; template: string; plan: string; dishCount: number; categoryCount: number; ingredientCount: number; visitors: number;
  pending: number; netPayments: string; hasPayments: boolean; qr: string; menuUrl: string; dishes: OverviewDish[]; lowStockNames: string[]; sample: boolean;
}
export function overviewMarkup(data: OverviewData) {
  const design = templates.find(item => item.id === data.template) || templates[0]
  const cards = [design, ...templates.filter(item => item.id !== design.id)].slice(0, 3).map(item => templateCard(item, design.id, data.name)).join('')
  const recent = data.dishes.map(dish => `<div class="recent-row"><span class="dish-initial" aria-hidden="true">${escapeHtml(dish.name[0])}</span><div><b>${escapeHtml(dish.name)}</b><small><i class="veg-dot ${dish.is_veg ? '' : 'nonveg'}" aria-hidden="true"></i>${dish.is_veg ? 'Vegetarian' : 'Non-vegetarian'}</small></div><span class="availability-chip ${dish.is_available ? 'available' : ''}">${dish.is_available ? 'Available' : 'Hidden'}</span><span class="dish-cost">${displayMoney(Number(dish.price))}</span><button class="edit-button" data-edit="${escapeHtml(dish.id)}" data-dish="${escapeHtml(JSON.stringify(dish))}"${data.sample ? ' data-sample="true"' : ''} aria-label="Edit ${escapeHtml(dish.name)}">Edit</button></div>`).join('')
  return referenceMarkup.overview
    .replaceAll('data-dish-count>6', `data-dish-count>${data.dishCount}`)
    .replaceAll('3 categories', `${data.categoryCount} categories`)
    .replace('<strong>—</strong>', `<strong>${escapeHtml(data.netPayments)}</strong>`)
    .replace('Set up billing', data.hasPayments ? 'View billing' : 'Set up billing')
    .replace('<strong>1,287</strong>', `<strong>${data.visitors.toLocaleString('en-IN')}</strong>`)
    .replace('Sample visits', data.sample ? 'Sample visits' : 'Menu visits')
    .replaceAll('data-pending>1', `data-pending>${data.pending}`)
    .replace('id="qr-image" width=', `id="qr-image" src="${escapeHtml(data.qr)}" width=`)
    .replace('QR code for the demonstration menu URL', 'QR code for your restaurant menu')
    .replace('>Preview</span>', data.sample ? '>Sample data</span>' : '>Live</span>')
    .replace('wiit.example/menu/the-courtyard', escapeHtml(data.menuUrl))
    .replace('id="download-qr" download="the-courtyard-demo-qr.png"', `id="download-qr" href="${escapeHtml(data.qr)}" download="${escapeHtml(data.slug)}-qr.png"`)
    .replace('<div id="template-cards" class="template-cards"></div>', `<div id="template-cards" class="template-cards">${cards}</div>`)
    .replace('data-current-template>Heritage', `data-current-template>${design.name}`)
    .replace('<b>4<small>in your inventory', `<b>${data.ingredientCount}<small>in your inventory`)
    .replace('2 ingredients running low', data.lowStockNames.length ? `${data.lowStockNames.length} ingredient${data.lowStockNames.length === 1 ? '' : 's'} running low` : 'Your stock is looking good')
    .replace('Fresh cream and mango pulp', escapeHtml(data.lowStockNames.length ? data.lowStockNames.join(' and ') : 'Your stock is above its thresholds'))
    .replace('<div id="recent-dishes" class="recent-dishes"></div>', `<div id="recent-dishes" class="recent-dishes">${recent || '<p class="helper-copy">Your newest dishes will appear here. Add your first dish to get started.</p>'}</div>`)
    .replace('Menu Only <span class="mini-chip">Current plan', `${escapeHtml(data.plan)} <span class="mini-chip">Current plan`)
    .replace('Digital menus, four templates, and a place for every dish.', 'View WIIT plans and manage your membership.')
    .replace('<button class="button secondary" data-view="subscription">Manage plan</button>', `<a class="button secondary" href="${dashboardViews.subscription[1]}">Manage plan</a>`)
}
