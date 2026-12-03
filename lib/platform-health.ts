import 'server-only'
import { supabaseAdmin } from '@/lib/supabase'
import { subscriptionAccount } from '@/lib/subscription-server'
export async function checkPlatformHealth(){
  const admin=supabaseAdmin(),results:Array<{service:string;status:string;latency_ms:number|null;summary:string}>=[]
  async function probe(service:string,configured:boolean,fn:()=>Promise<boolean>,summary:string){
    const start=Date.now();let status='not_configured'
    if(configured){try{status=await fn()?'operational':'unavailable'}catch{status='unavailable'}}
    results.push({service,status,latency_ms:configured?Date.now()-start:null,summary:status==='not_configured'?'Required configuration is missing.':status==='operational'?summary:'The read-only check failed. Investigate the service.'})
  }
  await Promise.all([
    probe('database',true,async()=>{const {data,error}=await admin.rpc('platform_database_check');return !error&&data===true},'Database connection and admin schema responded.'),
    probe('payments',Boolean(process.env.RAZORPAY_KEY_ID&&process.env.RAZORPAY_KEY_SECRET),async()=>{
      const a=subscriptionAccount();const res=await fetch('https://api.razorpay.com/v1/plans?count=1',{headers:{Authorization:`Basic ${Buffer.from(a.keyId+':'+a.keySecret).toString('base64')}`},cache:'no-store',signal:AbortSignal.timeout(8000)});return res.ok
    },'Razorpay authenticated API responded. Checkout and webhook delivery need separate verification.'),
    probe('email',Boolean(process.env.BREVO_API_KEY&&process.env.BREVO_SENDER_EMAIL&&process.env.CONTACT_NOTIFICATION_EMAIL),async()=>{
      const res=await fetch('https://api.brevo.com/v3/account',{headers:{'api-key':process.env.BREVO_API_KEY!},cache:'no-store',signal:AbortSignal.timeout(8000)});return res.ok
    },'Email provider authenticated API responded. Inbox delivery was not tested.'),
  ])
  const {data:lastRun}=await admin.from('platform_events').select('created_at').eq('code','subscription_worker_completed').order('created_at',{ascending:false}).limit(1).maybeSingle()
  const age=lastRun?Date.now()-Date.parse(lastRun.created_at):Infinity
  results.push({service:'workers',status:!process.env.CRON_SECRET?'not_configured':age<10*60000?'operational':'degraded',latency_ms:null,summary:age<10*60000?'Subscription worker ran within the last 10 minutes.':'No recent successful subscription worker run has been observed.'})
  for(const result of results){const {error}=await admin.rpc('platform_record',{p_kind:'health',p_data:result});if(error)throw new Error('Could not save health checks.')}
  return results
}
