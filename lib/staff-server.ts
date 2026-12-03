import { NextResponse } from 'next/server'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import { UUID } from '@/lib/pos'
import { requireService } from '@/lib/service-access'
import type { ServiceKey } from '@/lib/service-catalog'
export async function staffAuth(request: Request,service?:ServiceKey) {
  const supabase = await createSupabaseServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: NextResponse.json({ error: 'Sign in with your staff email.' }, { status: 401 }) }
  const restaurantId = new URL(request.url).searchParams.get('restaurant') || ''
  if (!UUID.test(restaurantId)) return { error: NextResponse.json({ error: 'Choose a restaurant.' }, { status: 400 }) }
  const denied=await requireService(restaurantId,'team');if(denied)return {error:denied}
  if(service){const denied=await requireService(restaurantId,service);if(denied)return {error:denied}}
  // Every database entry point checks the current membership; no cached role claims.
  return { supabase, restaurantId }
}
