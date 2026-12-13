import { readJsonBody } from '@/lib/request-security'
import { NextResponse } from 'next/server'
import { getOwnedRestaurant, menuDatabaseError, rejectUnsafeRequest } from '@/lib/menu-api'
import { isUuid, parseQuantity, parseUnit } from '@/lib/menu-validation'

export async function PUT(request: Request) {
  const unsafe = rejectUnsafeRequest(request); if (unsafe) return unsafe
  const auth = await getOwnedRestaurant('inventory'); if ('error' in auth) return auth.error
  const body = (await readJsonBody(request) ?? {})
  if (!isUuid(body?.dishId) || !Array.isArray(body?.items) || body.items.length > 200) return NextResponse.json({ error: 'Invalid recipe.' }, { status: 400 })
  const seen = new Set<string>()
  const items: Array<{ ingredient_id: string; quantity: number; unit: string }> = []
  for (const item of body.items) {
    const quantity = parseQuantity(item?.quantity)
    const unit = parseUnit(item?.unit)
    if (!isUuid(item?.ingredientId) || seen.has(item.ingredientId) || quantity === null || quantity <= 0 || !unit) return NextResponse.json({ error: 'Each recipe item needs a unique ingredient and a quantity greater than zero.' }, { status: 400 })
    seen.add(item.ingredientId)
    items.push({ ingredient_id: item.ingredientId, quantity, unit })
  }
  const { data, error } = await auth.supabase.rpc('stock_recipe_replace', { r: auth.restaurantId, d: body.dishId, items })
  if (error?.code === 'P0404') return NextResponse.json({ error: 'Dish not found.' }, { status: 404 })
  if (error?.code === '22023') return NextResponse.json({ error: 'Choose an ingredient unit compatible with its stock unit.' }, { status: 400 })
  if (error) return menuDatabaseError(error)
  return NextResponse.json({ items: data })
}
