import { printedMenuFolders } from '@/lib/template-catalog'
import { redirect } from 'next/navigation'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import MenuManager from '@/components/dashboard/MenuManager'
import IngredientsManager from '@/components/dashboard/IngredientsManager'
import { createDashboardSampleData } from '@/lib/dashboard-demo-data'
import type { Category, Dish, DishIngredient, Ingredient } from '@/types'
import { requireService,getServiceAccess } from '@/lib/service-access'
import ServiceUnavailable from '@/components/dashboard/ServiceUnavailable'

export default async function MenuManagementPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login?next=/dashboard/menu')
  const { data: restaurant } = await supabase.from('restaurants').select('id, name, slug, template, currency').eq('owner_id', user.id).limit(1).maybeSingle()
  if (!restaurant) redirect('/dashboard/setup')
  if(await requireService(restaurant.id,'digital_menu'))return <ServiceUnavailable service="digital_menu"/>

  const params = await searchParams
  if(params.tab==='ingredients'&&await requireService(restaurant.id,'inventory'))return <ServiceUnavailable service="inventory"/>
  if(params.tab==='models'&&await requireService(restaurant.id,'models_3d'))return <ServiceUnavailable service="models_3d"/>
  if(params.tab==='media'){const a=await getServiceAccess(restaurant.id);if(!a.features.photos&&!a.features.videos)return <ServiceUnavailable service="photos"/>}
  const showIngredients = params.tab === 'ingredients'
  const [{ data: categories }, { data: dishes }, { data: ingredients }, { data: links }] = await Promise.all([
    supabase.from('categories').select('*').eq('restaurant_id', restaurant.id).order('sort_order').order('name'),
    supabase.from('dishes').select('*').eq('restaurant_id', restaurant.id).order('sort_order').order('created_at'),
    showIngredients ? supabase.from('ingredients').select('*').eq('restaurant_id', restaurant.id).order('name') : Promise.resolve({ data: [] }),
    showIngredients ? supabase.from('dish_ingredients').select('*').eq('restaurant_id', restaurant.id) : Promise.resolve({ data: [] }),
  ])
  const printedFolder = printedMenuFolders[restaurant.template]
  const isSamplePreview = !printedFolder && !categories?.length && !dishes?.length
  const sample = createDashboardSampleData()
  const displayCategories = isSamplePreview
    ? sample.categories.map((category) => ({ ...category, restaurant_id: restaurant.id }))
    : categories ?? []
  const displayDishes = isSamplePreview
    ? sample.dishes.map((dish) => ({ ...dish, restaurant_id: restaurant.id }))
    : dishes ?? []

  if (showIngredients) {
    const createdAt = new Date().toISOString()
    const displayIngredients = isSamplePreview
      ? sample.ingredients.map((ingredient) => ({ ...ingredient, restaurant_id: restaurant.id, created_at: createdAt, updated_at: createdAt }))
      : ingredients ?? []
    const displayLinks = isSamplePreview
      ? sample.links.map((link) => ({ ...link, restaurant_id: restaurant.id }))
      : links ?? []
    return <IngredientsManager initialIngredients={displayIngredients as Ingredient[]} initialLinks={displayLinks as DishIngredient[]} dishes={displayDishes as Dish[]} restaurantName={restaurant.name} demoMode={isSamplePreview} />
  }

  return <MenuManager starterFolder={restaurant.currency === 'INR' ? printedFolder : undefined} initialCategories={displayCategories as Category[]} initialDishes={displayDishes as Dish[]} restaurantName={restaurant.name} menuUrl={`/menu/${restaurant.slug}`} demoMode={isSamplePreview} />
}
