import Link from 'next/link'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { getServiceAccess } from '@/lib/service-access'
import { generateQRDataURL } from '@/lib/qr'
import { TIER_FEATURES } from '@/lib/tier'
import { createDashboardSampleData } from '@/lib/dashboard-demo-data'
import { financialSummary } from '@/lib/reporting'
import { money } from '@/lib/pos'
import type { Tier } from '@/types'
import ServiceUnavailable from '@/components/dashboard/ServiceUnavailable'
import { headingMarkup, overviewMarkup, type OverviewDish } from '@/components/dashboard/reference/render'

export default async function DashboardPage() {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data: restaurants } = await supabase.from('restaurants').select('id,name,slug,tier,template,is_active').eq('owner_id', user.id).limit(1)
  const restaurant = restaurants?.[0]
  if (!restaurant) return <section className="detail-panel"><h1>Your restaurant workspace</h1><p className="helper-copy">Set up your restaurant to get started.</p><Link className="button" href="/dashboard/setup">Set up restaurant</Link></section>
  const access = await getServiceAccess(restaurant.id)
  if (!access.enabled) return <ServiceUnavailable suspended />
  const [qr, dishResult, categoryResult, recentResult, visitResult, orderResult, ingredientResult, payments] = await Promise.all([
    generateQRDataURL(restaurant.slug),
    supabase.from('dishes').select('*', { count: 'exact', head: true }).eq('restaurant_id', restaurant.id),
    supabase.from('categories').select('*', { count: 'exact', head: true }).eq('restaurant_id', restaurant.id),
    supabase.from('dishes').select('id,name,description,category_id,price,is_veg,is_available,created_at').eq('restaurant_id', restaurant.id).order('created_at', { ascending: false }).limit(4),
    supabase.from('menu_visits').select('*', { count: 'exact', head: true }).eq('restaurant_id', restaurant.id),
    supabase.from('orders').select('status').eq('restaurant_id', restaurant.id),
    supabase.from('ingredients').select('name,quantity,low_stock_threshold', { count: 'exact' }).eq('restaurant_id', restaurant.id),
    financialSummary(supabase, restaurant.id),
  ])
  const sample = createDashboardSampleData()
  const samplePreview = access.features.digital_menu && access.features.orders && access.features.analytics && access.features.inventory && !dishResult.count && !categoryResult.count && !orderResult.data?.length && !visitResult.count && !ingredientResult.count
  const orders = samplePreview ? sample.orders : orderResult.data || []
  const ingredients = samplePreview ? sample.ingredients : ingredientResult.data || []
  const plan = TIER_FEATURES[(restaurant.tier as Tier) || 1]?.label || 'Menu Only'
  const owner = user.user_metadata?.full_name || user.user_metadata?.name || user.email?.split('@')[0] || 'Restaurant owner'
  const header = headingMarkup({ name: restaurant.name, slug: restaurant.slug, owner, plan, pending: 0, lowStock: 0, categories: [] }, 'overview', samplePreview)
  const overview = overviewMarkup({
    name: restaurant.name, slug: restaurant.slug, template: restaurant.template || 'A', plan,
    dishCount: samplePreview ? sample.dishCount : dishResult.count || 0,
    categoryCount: samplePreview ? sample.categories.length : categoryResult.count || 0,
    ingredientCount: samplePreview ? sample.ingredientCount : ingredientResult.count || 0,
    visitors: samplePreview ? sample.visits : visitResult.count || 0,
    pending: orders.filter(order => order.status === 'pending').length,
    netPayments: payments.summary ? money(payments.summary.net_collected_paise) : '—', hasPayments: Boolean(payments.summary),
    qr, menuUrl: `${process.env.NEXT_PUBLIC_BASE_URL || 'http://localhost:3000'}/menu/${restaurant.slug}`,
    dishes: (samplePreview ? sample.recentDishes : recentResult.data || []) as OverviewDish[],
    lowStockNames: ingredients.filter(item => Number(item.quantity) < Number(item.low_stock_threshold)).map(item => item.name), sample: samplePreview,
  })
  return <div className="reference-slot" suppressHydrationWarning dangerouslySetInnerHTML={{ __html: header + overview }} />
}
