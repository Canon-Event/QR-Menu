import 'server-only'
import { timingSafeEqual } from 'node:crypto'
import { requireSuperAdmin,adminReply,adminRpc,AdminError,uuid } from '@/lib/platform-admin'
import { rejectUnsafeRequest } from '@/lib/menu-api'
import { readJsonBody } from '@/lib/request-security'
import { enforceRateLimit } from '@/lib/rate-limit-server'
import { subscriptionAccount,validateProviderPlan } from '@/lib/subscription-server'
import { isPaidPlan } from '@/lib/subscription-plans'
import { billingOperation,subscriptionPaymentDetails } from '@/lib/platform-billing'
import { checkPlatformHealth } from '@/lib/platform-health'
import { validServiceFlags } from '@/lib/service-catalog'

const resources=['overview','restaurants','subscriptions','plans','refunds','inbox','activity','health']
const fail=(error:unknown)=>adminReply({error:error instanceof AdminError?error.message:'The admin request could not be completed. Check the connection and retry.'},error instanceof AdminError?error.status:503)
export async function platformGet(request:Request,resource:string){
  try{
    const auth=await requireSuperAdmin(request);if(auth.error)return auth.error
    const q=new URL(request.url).searchParams
    if(resource==='session')return adminReply({user:auth.user})
    if(resource==='services'){
      const restaurant=q.get('restaurant')
      if(restaurant&&!uuid(restaurant))return adminReply({error:'Invalid restaurant.'},400)
      return adminReply(await adminRpc('platform_service_admin_read',{p_actor:auth.user.id,p_restaurant:restaurant||null}))
    }
    if(resource==='detail'){
      if(!uuid(q.get('id')))return adminReply({error:'Invalid record reference.'},400)
      const kind=q.get('kind')
      if(kind==='subscription'){
        const stored=await adminRpc('platform_detail',{p_actor:auth.user.id,p_kind:kind,p_id:q.get('id')})
        try{return adminReply({...stored,...await subscriptionPaymentDetails(q.get('id')!)})}
        catch{return adminReply({...stored,payments:[],providerError:'Provider details are unavailable. Connect the original WIIT payment credentials to manage billing.'})}
      }
      if(!['restaurant','contact','incident'].includes(kind||''))return adminReply({error:'Unknown record type.'},400)
      return adminReply(await adminRpc('platform_detail',{p_actor:auth.user.id,p_kind:kind,p_id:q.get('id')}))
    }
    if(!resources.includes(resource))return adminReply({error:'Not found.'},404)
    const page=Number(q.get('page')||1),query=q.get('q')||'',filter=q.get('filter')||''
    if(!Number.isInteger(page)||page<1||page>10000||query.length>100||filter.length>40)return adminReply({error:'Invalid list filters.'},400)
    return adminReply(await adminRpc('platform_read',{p_actor:auth.user.id,p_resource:resource,p_query:query,p_filter:filter,p_page:page}))
  }catch(error){return fail(error)}
}
export async function platformPost(request:Request){
  const unsafe=rejectUnsafeRequest(request,false,12000);if(unsafe)return unsafe
  try{
    const auth=await requireSuperAdmin(request,true);if(auth.error)return auth.error
    const body=await readJsonBody(request,12000)
    if(!body||typeof body.reason!=='string'||body.reason.trim().length<5||body.reason.length>500)return adminReply({error:'Add an action reason of 5–500 characters.'},400)
    const action=body.action,data=body.data
    if(!data||typeof data!=='object'||Array.isArray(data))return adminReply({error:'Invalid action data.'},400)
    const reason=body.reason.trim()
    if(action==='plan_services'||action==='restaurant_services'){
      if(!Number.isInteger(data.revision)||data.revision<0)return adminReply({error:'Reload the service settings before saving.'},400)
      if(action==='plan_services'&&(![1,2,3].includes(data.tier)||!validServiceFlags(data.features)))return adminReply({error:'Choose a valid plan and service configuration.'},400)
      if(action==='restaurant_services'&&(!uuid(data.restaurant_id)||typeof data.enabled!=='boolean'||!validServiceFlags(data.overrides,true)))return adminReply({error:'Choose a valid restaurant and access overrides.'},400)
      return adminReply({result:await adminRpc('platform_service_update',{p_actor:auth.user.id,p_kind:action==='plan_services'?'plan':'restaurant',p_data:data,p_reason:reason})})
    }
    if(['refund','plan_change','cancel'].includes(action)){
      if(!uuid(data.subscription_id)||!uuid(data.request_key))return adminReply({error:'A valid subscription and request key are required.'},400)
      if(action==='refund'&&(!/^pay_[A-Za-z0-9]+$/.test(data.payment_id||'')||!Number.isSafeInteger(data.amount_paise)||data.amount_paise<1||data.amount_paise>100000000))return adminReply({error:'Choose a valid payment and refund amount.'},400)
      if(action==='plan_change'&&!isPaidPlan(data.plan))return adminReply({error:'Choose Standard or Premium.'},400)
      const limit=await enforceRateLimit([{scope:'platform-admin:billing',subject:auth.user.id,limit:10,window:600}]);if(limit)return limit
      return adminReply(await billingOperation(auth.user.id,action,{...data,reason}))
    }
    if(action==='health_check'){
      const limited=await enforceRateLimit([{scope:'platform-health',subject:'global',limit:1,window:60}]);if(limited)return limited
      return adminReply({checks:await checkPlatformHealth()})
    }
    if(action==='publish_plan'){
      if(!isPaidPlan(data.plan)||!Number.isSafeInteger(data.monthly_paise)||data.monthly_paise<100||data.monthly_paise>10000000||!Number.isSafeInteger(data.setup_paise)||data.setup_paise<0||data.setup_paise>10000000||(data.plan==='standard'&&data.setup_paise!==0)||!/^plan_[A-Za-z0-9]+$/.test(data.provider_plan_id||''))return adminReply({error:'Enter valid prices and a Razorpay plan ID. Standard has no setup charge.'},400)
      await validateProviderPlan(subscriptionAccount(),data.plan,data.provider_plan_id,data.monthly_paise)
    }else if(action==='restaurant_status'){
      if(!uuid(data.id)||typeof data.active!=='boolean')return adminReply({error:'Choose a restaurant and its status.'},400)
    }else if(action==='contact_update'){
      if(!uuid(data.id)||!['new','open','resolved','spam'].includes(data.status)||typeof data.assign_to_me!=='boolean'||(data.note&&typeof data.note!=='string')||(data.note?.length||0)>2000)return adminReply({error:'Invalid contact update.'},400)
    }else if(action==='incident_create'){
      if(typeof data.title!=='string'||data.title.length<5||data.title.length>140||!['minor','major','critical'].includes(data.severity)||!['platform','database','payments','email','workers'].includes(data.service))return adminReply({error:'Enter an incident title, service and severity.'},400)
    }else if(action==='incident_update'){
      if(!uuid(data.id)||!['investigating','identified','monitoring','resolved'].includes(data.status))return adminReply({error:'Invalid incident update.'},400)
    }else return adminReply({error:'Unknown administrator action.'},400)
    return adminReply({result:await adminRpc('platform_action',{p_actor:auth.user.id,p_action:action,p_data:{...data,reason}})})
  }catch(error){return fail(error)}
}
export async function platformJobs(request:Request){
  const secret=process.env.CRON_SECRET||'',actual=request.headers.get('authorization')||'',expected='Bearer '+secret
  if(secret.length<32||Buffer.byteLength(actual)!==Buffer.byteLength(expected)||!timingSafeEqual(Buffer.from(actual),Buffer.from(expected)))return adminReply({error:'Unauthorized.'},401)
  try{
    const limited=await enforceRateLimit([{scope:'platform-health',subject:'global',limit:1,window:60}]);if(limited)return limited
    return adminReply({checks:await checkPlatformHealth()})
  }catch(error){return fail(error)}
}
