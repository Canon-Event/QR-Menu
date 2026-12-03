import 'server-only'
import { supabaseAdmin } from '@/lib/supabase'
export async function recordPlatformEvent(service:string,code:string,level:'info'|'warning'|'error'='info',restaurantId?:string){
  try{await supabaseAdmin().rpc('platform_record',{p_kind:'event',p_data:{service,code,level,...(restaurantId?{restaurant_id:restaurantId}:{})}})}catch{/* Operational telemetry never changes a customer's payment result. */}
}
