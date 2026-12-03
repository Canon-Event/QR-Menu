import 'server-only'
import { supabaseAdmin } from '@/lib/supabase'
import { serviceCatalog,validServiceFlags,type ServiceFlags,type ServiceKey } from '@/lib/service-catalog'

export type PublicServicePlans=Record<number,ServiceFlags>
export async function publicServicePlans():Promise<PublicServicePlans|null>{
  try{
    const {data,error}=await supabaseAdmin().rpc('platform_public_services')
    if(error||!Array.isArray(data)||data.length!==3)return null
    const plans:PublicServicePlans={}
    for(const plan of data){if(![1,2,3].includes(plan.tier)||!validServiceFlags(plan.features))return null;plans[plan.tier]=plan.features}
    return Object.keys(plans).length===3?plans:null
  }catch{return null}
}
export function includedInPlan(flags:ServiceFlags,key:ServiceKey){
  return flags[key]&&(!['photos','videos','models_3d','orders','menu_design','csv_tools','ai_menu','table_verification'].includes(key)||flags.digital_menu)&&(key!=='table_verification'||flags.orders)
}
export function planServiceSummary(plans:PublicServicePlans|null,tier:number){
  if(!plans)return 'The current service list is temporarily unavailable. Please contact us before choosing a plan.'
  const names=serviceCatalog.filter(s=>includedInPlan(plans[tier],s.key)).map(s=>s.name)
  return names.length?'Includes '+names.join(', ')+'.':'No application services are currently included in this plan. Contact us for help choosing a plan.'
}
// Keep the approved card/table structure, icons and styling while publishing the actual policy.
export function pricingMarkupForServices(markup:string,plans:PublicServicePlans|null){
  let tier=0
  const check='<svg aria-hidden="true"><use href="#icon-check"/></svg>'
  markup=markup.replace(/<ul class="plan-features">[\s\S]*?<\/ul>/g,()=>{
    tier++;const included=plans?serviceCatalog.filter(s=>includedInPlan(plans[tier],s.key)):[]
    const items=included.slice(0,5).map(s=>`<li>${check}<span>${s.name.replace(/&/g,'&amp;')}</span></li>`)
    if(included.length>5)items.push(`<li>${check}<span>${included.length-5} more services<small>See the full comparison below.</small></span></li>`)
    if(!included.length)items.push(`<li><span>${plans?'No services currently included.':'Service list temporarily unavailable.'} <a href="/contact">Contact us</a></span></li>`)
    return '<ul class="plan-features">'+items.join('')+'</ul>'
  })
  markup=markup.replace(/(<table class="comparison-table">[\s\S]*?<tbody>)[\s\S]*?(<\/tbody>)/,(_,start,end)=>start+serviceCatalog.map(s=>`<tr><th scope="row">${s.name.replace(/&/g,'&amp;')}</th>`+[1,2,3].map(t=>plans?(includedInPlan(plans[t],s.key)?`<td data-included>${check}<span class="sr-only">Included</span></td>`:'<td><span class="not-included" aria-label="Not included">—</span></td>'):'<td>Check with us</td>').join('')+'</tr>').join('')+end)
  markup=markup.replace(/<p class="feature-label">[\s\S]*?<\/p>/g,'<p class="feature-label">Included services</p>')
    .replace(/<p class="plan-description">[\s\S]*?<\/p>/g,'<p class="plan-description">Restaurant tools, with the services<br> listed below.</p>')
    .replace(/<p class="hero-lead">[\s\S]*?<\/p>/,'<p class="hero-lead">Find the menu, operations and team services<br class="desktop-break"> that fit your restaurant.</p>')
    .replace(/<p class="table-note">[\s\S]*?<\/p>/,'<p class="table-note">These are the current plan inclusions. Individual restaurant access may have administrator-approved exceptions.</p>')
    .replace(/Want a custom look\? Menu design is available as a paid add-on\./,'See the comparison below for the current services in each plan.')
    .replace(/With Free, guests can choose[\s\S]*?running your restaurant\./,'Each plan includes the services shown in the comparison above. Ordering, media and team tools depend on the current plan configuration.')
    .replace(/Everything in Standard, plus a custom menu design[\s\S]*?analytics\./,'See the Premium column in the comparison above for its current services. Plan services can be configured independently, so check the list before choosing.')
  return markup
}
