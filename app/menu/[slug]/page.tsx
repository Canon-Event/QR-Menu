import { menuTemplateIds } from '@/lib/template-catalog'
import { notFound } from 'next/navigation'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import type { MenuData } from '@/types'
import MenuTier1 from './components/MenuTier1'
import MenuTier2 from './components/MenuTier2'
import MenuTier3 from './components/MenuTier3'
import { MenuBasketProvider } from '@/components/menu/MenuBasket'
import CustomerMenuActions from '@/components/menu/CustomerMenuActions'
import { googleFontStylesheetUrl, menuDesignVariables } from '@/lib/menu-fonts'
import MenuDocument from '@/components/menu/MenuDocument'
import BasicMenu from '@/components/menu/BasicMenu'
import CustomerRewards from '@/components/loyalty/CustomerRewards'
import type { LoyaltyProgram } from '@/lib/loyalty'
import { getServiceAccess } from '@/lib/service-access'

interface Props {
  params: Promise<{ slug: string }>
  searchParams?: Promise<{ table?: string; src?: string }>
}

async function getMenuData(slug: string): Promise<MenuData | null> {
  const supabase = await createSupabaseServerClient()
  const { data: restaurant } = await supabase
    .from('restaurants')
    .select('*')
    .eq('slug', slug)
    .eq('is_active', true)
    .single()

  if (!restaurant) return null
  const access=await getServiceAccess(restaurant.id)
  if(!access.enabled||!access.features.digital_menu)return null
  if(!access.features.orders)restaurant.menu_mode='view_only'

  const [{ data: categories }, { data: dishes }, { data: addons }, { data: soldOut }] =
    await Promise.all([
      supabase
        .from('categories')
        .select('*')
        .eq('restaurant_id', restaurant.id)
        .order('sort_order'),
      supabase
        .from('dishes')
        .select('*')
        .eq('restaurant_id', restaurant.id)
        .eq('is_available', true)
        .order('sort_order'),
      supabase
        .from('addons')
        .select('addon_key')
        .eq('restaurant_id', restaurant.id),
      supabase.rpc('stock_sold_out', { p_slug: slug }),
    ])

  const unavailable = new Set(soldOut || [])
  return {
    restaurant,
    categories: categories ?? [],
    dishes: (dishes ?? []).map(d=>({...d,is_available:!unavailable.has(d.id),image_url:access.features.photos?d.image_url:null,video_url:access.features.videos?d.video_url:null,model_url:access.features.models_3d?d.model_url:null})),
    addons: (addons ?? []).map((a) => a.addon_key),
  }
}

export default async function MenuPage({ params, searchParams }: Props) {
  const data = await getMenuData((await params).slug)
  if (!data) notFound()

  const { restaurant } = data
  const loyaltyClient = await createSupabaseServerClient()
  const { data: loyaltyProgram } = await loyaltyClient.from('loyalty_programs').select('*').eq('restaurant_id', restaurant.id).maybeSingle()
  const design = restaurant.template_settings?.[restaurant.template] || {}

  const menu = restaurant.menu_presentation === 'basic' ? <BasicMenu data={data} /> : menuTemplateIds.includes(restaurant.template) ? <MenuDocument data={data} /> : restaurant.tier === 3 ? <MenuTier3 data={data} /> : restaurant.tier === 2 ? <MenuTier2 data={data} /> : <MenuTier1 data={data} />
  const fontStylesheet = googleFontStylesheetUrl(design.font)
  const tableScan = (await searchParams)?.table || null
  const rewards = loyaltyProgram && (loyaltyProgram.enabled || loyaltyProgram.launched_at) &&
    <CustomerRewards restaurant={restaurant} initialProgram={loyaltyProgram as LoyaltyProgram} />
  const actions = <CustomerMenuActions restaurant={restaurant} dishes={data.dishes} tableScan={tableScan} source={(await searchParams)?.src} />
  const illustrated = restaurant.menu_presentation !== 'basic' && menuTemplateIds.includes(restaurant.template)
  const printed = illustrated && (restaurant.template === 'E' || restaurant.template === 'F')
  const page = <div className={`menu-theme menu-theme-${restaurant.template.toLowerCase()}`} style={menuDesignVariables(design, restaurant.template) as React.CSSProperties}>
    {fontStylesheet && <link rel="stylesheet" href={fontStylesheet} />}
    {illustrated ? <>
      <main className="menu-reading-pane" tabIndex={0} aria-label={`${restaurant.name} menu`}>{printed ? <>{menu}{rewards}</> : <>{rewards}{menu}</>}</main>
      <div className="menu-service-bar">{actions}</div>
    </> : <>{rewards}{menu}{actions}</>}
  </div>
  return printed && restaurant.menu_mode === 'ordering' ? <MenuBasketProvider key={restaurant.id}>{page}</MenuBasketProvider> : page
}

export async function generateMetadata({ params }: Props) {
  const supabase = await createSupabaseServerClient()
  const { data: restaurant } = await supabase
    .from('restaurants')
    .select('name')
    .eq('slug', (await params).slug)
    .single()

  return {
    title: restaurant?.name ? `${restaurant.name} — Menu` : 'Menu',
  }
}
