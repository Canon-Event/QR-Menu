import 'server-only'
import { adminRpc,AdminError } from '@/lib/platform-admin'
import { billingAction,reconcileSubscription,subscriptionAccount,validateProviderPlan,providerPlanId,type PlanSubscription } from '@/lib/subscription-server'
import { getPlanCatalog } from '@/lib/plan-catalog'
import { provider,ProviderError } from '@/lib/pos-payments'

export async function adminSubscription(id:string){
  const record=await billingAction('get',{id})
  if(!record)throw new AdminError('Subscription not found.',404)
  const account=subscriptionAccount()
  if(record.account_key_id!==account.keyId||!record.provider_subscription_id)throw new AdminError('The original WIIT payment account must be connected before this action.',409)
  return {record,account}
}
export async function subscriptionPaymentDetails(id:string){
  const {record,account}=await adminSubscription(id)
  const fresh=await reconcileSubscription(record)
  const invoices=await provider(account,`invoices?subscription_id=${record.provider_subscription_id}&count=10`)
  if(!Array.isArray(invoices.items))throw new AdminError('Could not load provider invoices.')
  const payments=await Promise.all(invoices.items.filter((i:any)=>i.subscription_id===record.provider_subscription_id&&/^pay_[A-Za-z0-9]+$/.test(i.payment_id||'')).slice(0,5).map(async(i:any)=>{
    const p=await provider(account,`payments/${i.payment_id}`)
    if(p.invoice_id!==i.id||p.currency!=='INR')throw new AdminError('Provider payment association could not be verified.')
    return {id:p.id,amount:p.amount,refunded:p.amount_refunded||0,available:Math.max(0,p.amount-(p.amount_refunded||0)),status:p.status,created_at:p.created_at,invoice_id:i.id}
  }))
  return {subscription:fresh,payments}
}
export async function billingOperation(actor:string,kind:'refund'|'plan_change'|'cancel',data:Record<string,any>){
  const {record,account}=await adminSubscription(data.subscription_id)
  const current=await reconcileSubscription(record)
  const previous=await adminRpc('platform_operation_lookup',{p_request_key:data.request_key})
  if(previous&&(previous.subscription_id!==record.id||previous.action!==kind))throw new AdminError('This request key belongs to a different billing operation.',409)
  if(previous&&kind==='refund'&&(previous.payload.payment_id!==data.payment_id||previous.payload.amount_paise!==data.amount_paise))throw new AdminError('A refund retry must keep the original payment and amount.',409)
  if(previous&&kind==='plan_change'&&previous.payload.plan_key!==data.plan)throw new AdminError('A plan-change retry must keep the original target plan.',409)
  if(previous?.state==='processed')return {operation:previous,subscription:current}
  let payload:Record<string,unknown>={},available=0
  if(kind==='refund'){
    const payment=await provider(account,`payments/${data.payment_id}`)
    if(!/^inv_[A-Za-z0-9]+$/.test(payment.invoice_id||''))throw new AdminError('Payment has no subscription invoice.',400)
    const invoice=await provider(account,`invoices/${payment.invoice_id}`)
    if(invoice.subscription_id!==record.provider_subscription_id||invoice.payment_id!==data.payment_id||payment.currency!=='INR'||!['captured','refunded'].includes(payment.status))throw new AdminError('This captured payment does not belong to the selected subscription.',400)
    available=payment.amount-(payment.amount_refunded||0)
    payload={payment_id:data.payment_id,amount_paise:data.amount_paise,payment_amount_paise:payment.amount}
  }else if(kind==='plan_change'){
    if(previous){
      if(previous.payload.plan_key!==data.plan)throw new AdminError('Retry the original target plan with this operation.',409)
      payload=previous.payload
    }else{
    const catalog=await getPlanCatalog(),next=catalog[data.plan as 'standard'|'premium']
    if(!next||!next.versionId)throw new AdminError('Publish or configure the target pricing version first.',409)
    const planId=next.providerPlanId||providerPlanId(data.plan)
    if(planId===record.provider_plan_id)throw new AdminError('This subscription already uses that pricing version.',409)
    await validateProviderPlan(account,data.plan,planId,next.monthlyPaise)
    payload={plan_id:planId,version_id:next.versionId,plan_key:data.plan}
    }
  }
  let operation=await adminRpc('platform_action',{p_actor:actor,p_action:'operation_reserve',p_data:{kind,subscription_id:record.id,request_key:data.request_key,payload,available_paise:available,reason:data.reason}})
  if(operation.state==='processed')return {operation,subscription:current}
  if(operation.state==='failed')throw new AdminError('That request was rejected. Review it before submitting a new request.',409)
  const finish=async(state:string,providerId?:string)=>{
    operation=await adminRpc('platform_action',{p_actor:actor,p_action:'operation_result',p_data:{id:operation.id,state,provider_id:providerId,reason:data.reason}})
  }
  let accepted=false
  try{
    if(kind==='refund'){
      // The provider idempotency key and exact body stay stable even after a lost POST response.
      const refund=await provider(account,`payments/${data.payment_id}/refund`,{amount:data.amount_paise,speed:'normal',notes:{platform_operation_id:operation.id}}, {idempotencyKey:operation.id})
      accepted=true
      if(!/^rfnd_[A-Za-z0-9]+$/.test(refund.id||'')||refund.payment_id!==data.payment_id||refund.amount!==data.amount_paise)throw new AdminError('Refund confirmation needs reconciliation.')
      await finish(refund.status==='processed'?'processed':refund.status==='failed'?'failed':'pending',refund.id)
    }else if(kind==='plan_change'){
      let scheduled:any=null
      if(!operation.fresh){try{scheduled=await provider(account,`subscriptions/${record.provider_subscription_id}/retrieve_scheduled_changes`)}catch(error){if(!(error instanceof ProviderError&&error.rejected))throw error}}
      if(!scheduled&&operation.fresh){
        await provider(account,`subscriptions/${record.provider_subscription_id}`,{plan_id:payload.plan_id,schedule_change_at:'cycle_end',customer_notify:true},{method:'PATCH'})
        accepted=true
        scheduled=await provider(account,`subscriptions/${record.provider_subscription_id}/retrieve_scheduled_changes`)
      }
      if(scheduled?.plan_id===payload.plan_id)await finish('processed',record.provider_subscription_id!)
      else await finish('pending',record.provider_subscription_id!)
    }else{
      if(!['cancelled','completed','expired'].includes(current.status))await provider(account,`subscriptions/${record.provider_subscription_id}/cancel`,{cancel_at_cycle_end:false})
      accepted=true
      await billingAction('cancelled_renewal',{id:record.id,restaurant_id:record.restaurant_id})
      await finish('processed',record.provider_subscription_id!)
    }
    const updated=await billingAction('get',{id:record.id})
    const subscription=updated?await reconcileSubscription(updated):current
    return {operation,subscription}
  }catch(error){
    if(operation.state==='processed')return {operation,subscription:current,message:'The provider action was recorded. Status reconciliation is delayed.'}
    const rejected=error instanceof ProviderError&&error.rejected&&!accepted
    await finish(rejected?'failed':'pending')
    if(rejected)throw new AdminError('Razorpay rejected this action. Check its account status and payment-method support.',400)
    return {operation,subscription:current,pending:true,message:'Provider confirmation is delayed. Retry this same request; do not create a replacement operation.'}
  }
}
