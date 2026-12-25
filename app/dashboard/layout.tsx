import type { ReactNode } from 'react'
import DashboardRouteShell from '@/components/dashboard/DashboardRouteShell'
import NotificationProvider from '@/components/notifications/NotificationProvider'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { getServiceAccess } from '@/lib/service-access'
import ServiceUnavailable from '@/components/dashboard/ServiceUnavailable'
import { membershipPlanName } from '@/lib/subscription-plans'
import './dashboard-reference.css'
import './dashboard-live.css'

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const client = await createSupabaseServerClient()
  const { data: { user } } = await client.auth.getUser()
  const { data: restaurant } = user ? await client.from('restaurants').select('id,name,slug').eq('owner_id', user.id).limit(1).maybeSingle() : { data: null }
  let notificationsEnabled = true
  let plan = 'Unavailable'
  if (restaurant) {
    try {
      const access = await getServiceAccess(restaurant.id)
      if (!access.enabled) return <ServiceUnavailable suspended />
      notificationsEnabled = access.features.notifications
      plan = membershipPlanName(access.tier)
    } catch {
      return <ServiceUnavailable unavailable />
    }
  }
  const [categories, orders, ingredients] = restaurant ? await Promise.all([
    client.from('categories').select('id,name').eq('restaurant_id', restaurant.id).order('sort_order'),
    client.from('orders').select('id', {count:'exact',head:true}).eq('restaurant_id',restaurant.id).eq('status','pending'),
    client.from('ingredients').select('quantity,low_stock_threshold').eq('restaurant_id',restaurant.id),
  ]) : [{data:[]},{count:0},{data:[]}]
  const owner = user?.user_metadata?.full_name || user?.user_metadata?.name || user?.email?.split('@')[0] || 'Restaurant owner'
  const identity = restaurant ? {name:restaurant.name,slug:restaurant.slug,owner:String(owner),plan,pending:orders.count||0,lowStock:(ingredients.data||[]).filter(item=>Number(item.quantity)<Number(item.low_stock_threshold)).length,categories:categories.data||[]} : undefined
  const content = <DashboardRouteShell identity={identity}>{children}</DashboardRouteShell>
  const workspace = user && restaurant && notificationsEnabled ? <NotificationProvider key={`${user.id}:${restaurant.id}`} userId={user.id} restaurantId={restaurant.id} toolbar={false}>{content}</NotificationProvider> : content
  return <>
    <script id="wiit-dashboard-theme-init" dangerouslySetInnerHTML={{ __html: "(()=>{let theme='dark';try{if(localStorage.getItem('qrmenu-theme')==='light')theme='light'}catch{}document.documentElement.dataset.theme=theme;document.documentElement.classList.toggle('dark',theme==='dark')})()" }} />
    {workspace}
  </>
}
