import 'server-only'
import { supabaseAdmin } from '@/lib/supabase'
import { subscriptionPlans, type PaidPlan } from '@/lib/subscription-plans'

export type CatalogPlan = { name: string; tier: number; monthlyPaise: number; setupPaise: number; versionId: string|null; providerPlanId: string|null }
export type PlanCatalog = Record<PaidPlan,CatalogPlan>
export async function getPlanCatalog(): Promise<PlanCatalog> {
  const catalog: PlanCatalog = {
    standard:{...subscriptionPlans.standard,versionId:null,providerPlanId:null},
    premium:{...subscriptionPlans.premium,versionId:null,providerPlanId:null},
  }
  const {data,error}=await supabaseAdmin().rpc('platform_catalog')
  // Keeps the existing subscription installation compatible until the admin migration is installed.
  if(error){if(['42883','PGRST202'].includes(error.code))return catalog;throw new Error('Plan catalog is unavailable.')}
  if(!Array.isArray(data)||data.length!==2)throw new Error('Plan catalog is invalid.')
  for(const p of data){
    if(!(p.plan_key==='standard'||p.plan_key==='premium')||!Number.isSafeInteger(p.monthly_paise)||p.monthly_paise<100||!Number.isSafeInteger(p.setup_paise)||p.setup_paise<0)throw new Error('Plan catalog is invalid.')
    const key=p.plan_key as PaidPlan
    catalog[key]={...catalog[key],monthlyPaise:p.monthly_paise,setupPaise:p.setup_paise,versionId:p.id,providerPlanId:p.provider_plan_id}
  }
  return catalog
}
export async function publicPlanCatalog(){try{return await getPlanCatalog()}catch{return {
  standard:{...subscriptionPlans.standard,versionId:null,providerPlanId:null},premium:{...subscriptionPlans.premium,versionId:null,providerPlanId:null},
} as PlanCatalog}}
export function pricingMarkupForCatalog(markup:string,catalog:PlanCatalog){
  // These are the source HTML's original price literals, not current defaults.
  // Replace in one pass so a new first-month price matching an old recurring price is not replaced twice.
  const money=(n:number)=>new Intl.NumberFormat('en-IN',{maximumFractionDigits:2}).format(n/100)
  const prices:Record<string,number>={'1,499':catalog.standard.monthlyPaise,'1499':catalog.standard.monthlyPaise,'4,599':catalog.premium.monthlyPaise,'4599':catalog.premium.monthlyPaise,'7,999':catalog.premium.monthlyPaise+catalog.premium.setupPaise,'7999':catalog.premium.monthlyPaise+catalog.premium.setupPaise}
  return markup.replace(/1,499|1499|4,599|4599|7,999|7999/g,value=>value.includes(',')?money(prices[value]):money(prices[value]).replace(/,/g,''))
}
