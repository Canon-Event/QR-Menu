import { requireService } from '@/lib/service-access'
import ServiceUnavailable from '@/components/dashboard/ServiceUnavailable'
import { redirect } from 'next/navigation'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import PosDashboard from '@/components/billing/PosDashboard'

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const client = await createSupabaseServerClient()
  const { data: { user } } = await client.auth.getUser()
  if (!user) redirect('/login?next=/dashboard/billing')
  const { data: restaurant } = await client.from('restaurants').select('id,name,address,currency').eq('owner_id', user.id).limit(1).maybeSingle()
  if (!restaurant) redirect('/dashboard/setup')
  if(await requireService(restaurant.id,'billing'))return <ServiceUnavailable service="billing"/>
  const [menu, categories] = await Promise.all([
    client.from('dishes').select('id,name,price,category_id,image_url,is_veg').eq('restaurant_id', restaurant.id).eq('is_available', true).not('price', 'is', null).order('name').limit(1000),
    client.from('categories').select('id,name').eq('restaurant_id', restaurant.id).order('sort_order').order('name'),
  ])
  if (menu.error || categories.error) throw new Error('Could not load the billing catalogue.')
  return <PosDashboard restaurant={restaurant} dishes={menu.data || []} categories={categories.data || []} initialTab={(await searchParams).tab} />
}
