import { getOwnedRestaurant } from '@/lib/menu-api'
import { getServiceAccess } from '@/lib/service-access'
import { NextResponse } from 'next/server'
export const dynamic='force-dynamic'
export async function GET(){
  const auth=await getOwnedRestaurant();if(auth.error)return auth.error
  try{return NextResponse.json(await getServiceAccess(auth.restaurantId),{headers:{'Cache-Control':'private, no-store'}})}
  catch{return NextResponse.json({error:'Service access could not be verified.'},{status:503})}
}
