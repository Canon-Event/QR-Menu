import 'server-only'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'
import { serviceKeys,type ServiceFlags,type ServiceKey } from '@/lib/service-catalog'

export type ServiceAccess={restaurantId:string;tier:number;enabled:boolean;features:ServiceFlags}
export async function getServiceAccess(restaurantId:string):Promise<ServiceAccess>{
  const {data,error}=await supabaseAdmin().rpc('restaurant_service_access',{p_restaurant:restaurantId})
  if(error||!data||!data.features||!serviceKeys.every(key=>typeof data.features[key]==='boolean'))throw new Error('Service access could not be verified. Check the service-access migration.')
  return data
}
export async function requireService(restaurantId:string,service:ServiceKey){
  try{
    const access=await getServiceAccess(restaurantId)
    if(!access.enabled||!access.features[service])return NextResponse.json({error:'This service is not available for this restaurant. Contact the platform administrator.',code:'SERVICE_ACCESS_DENIED',service},{status:403,headers:{'Cache-Control':'private, no-store'}})
    return null
  }catch{return NextResponse.json({error:'Service access is temporarily unavailable. Please try again shortly.',code:'SERVICE_ACCESS_UNAVAILABLE'},{status:503,headers:{'Cache-Control':'private, no-store'}})}
}
