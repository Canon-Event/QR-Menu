// Isolated real PostgreSQL + route handlers + provider HTTP client. No external services or money.
const http=require('node:http'),fs=require('node:fs'),{randomUUID,createHmac}=require('node:crypto')
const {PGlite}=require('@electric-sql/pglite'),{loadServer}=require('./load-server.cjs')
async function subscriptionFixture(){
  const db=new PGlite()
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
    create schema auth;create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    grant usage on schema public,auth to anon,authenticated,service_role;`)
  await db.exec(fs.readFileSync('supabase/schema.sql','utf8'))
  for(const f of ['supabase/phase-rate-limiting.sql','supabase/phase-subscriptions.sql','supabase/phase-subscriptions.sql'])await db.exec(fs.readFileSync(f,'utf8'))
  const restaurant=randomUUID(),otherRestaurant=randomUUID(),user=randomUUID(),otherUser=randomUUID()
  await db.query('insert into auth.users(id) values($1),($2)',[user,otherUser])
  await db.query("insert into restaurants(id,owner_id,name,slug) values($1,$2,'Cafe','cafe'),($3,$4,'Other','other')",[restaurant,user,otherRestaurant,otherUser])
  await db.exec('grant select,insert,update on restaurants,subscriptions to authenticated')
  const account={keyId:'rzp_test_subscription',keySecret:'fixture-subscription-secret-only',webhookSecret:'fixture-webhook-secret-only'}
  const subscriptions=new Map(),invoices=new Map(),payments=new Map(),refunds=new Map(),refundKeys=new Map(),planAmounts=new Map([['plan_Standard',149900],['plan_Premium',299900]]),calls=[]
  let loseRefund=false,rejectPatch=false
  let actor=restaurant,loseCreate=false,rejectCreate=false,badPlan=false,databaseAvailable=true,queue=Promise.resolve()
  const server=http.createServer(async(req,res)=>{
    try{
      if(req.headers.authorization!==`Basic ${Buffer.from(`${account.keyId}:${account.keySecret}`).toString('base64')}`){res.writeHead(401);return res.end('{}')}
      const url=new URL(req.url,'http://fixture'),chunks=[];for await(const c of req)chunks.push(c)
      const body=chunks.length?JSON.parse(Buffer.concat(chunks).toString()):null
      calls.push({method:req.method,path:url.pathname,query:url.search,body})
      let data
      if(url.pathname.startsWith('/v1/plans/'))data={id:url.pathname.split('/').at(-1),period:'monthly',interval:1,item:{currency:'INR',amount:badPlan?1:planAmounts.get(url.pathname.split('/').at(-1))||149900}}
      else if(url.pathname==='/v1/plans')data={items:[]}
      else if(req.method==='POST'&&url.pathname==='/v1/subscriptions'){
        if(rejectCreate){rejectCreate=false;res.writeHead(400);return res.end('{}')}
        data={...body,id:'sub_'+randomUUID().replaceAll('-',''),status:'created',paid_count:0,current_start:null,current_end:null,created_at:Math.floor(Date.now()/1000)}
        subscriptions.set(data.id,data)
        if(loseCreate){loseCreate=false;return req.socket.destroy()}
      }else if(req.method==='GET'&&url.pathname==='/v1/subscriptions')data={items:[...subscriptions.values()].slice(Number(url.searchParams.get('skip')||0),Number(url.searchParams.get('skip')||0)+100)}
      else if(req.method==='PATCH'&&url.pathname.startsWith('/v1/subscriptions/')){
        if(rejectPatch){rejectPatch=false;res.writeHead(400);return res.end('{}')}
        data=subscriptions.get(url.pathname.split('/').at(-1));if(data)data.scheduled={plan_id:body.plan_id}
      }else if(url.pathname.endsWith('/retrieve_scheduled_changes'))data=subscriptions.get(url.pathname.split('/')[3])?.scheduled
      else if(req.method==='POST'&&url.pathname.endsWith('/refund')){
        const key=req.headers['x-refund-idempotency'],p=payments.get(url.pathname.split('/')[3])
        if(refundKeys.has(key))data=refundKeys.get(key)
        else if(p&&body.amount<=p.amount-p.amount_refunded){data={id:'rfnd_'+randomUUID().replaceAll('-',''),payment_id:p.id,amount:body.amount,status:'processed',notes:body.notes};refunds.set(data.id,data);refundKeys.set(key,data);p.amount_refunded+=body.amount;if(p.amount_refunded===p.amount)p.status='refunded'}
        else {res.writeHead(400);return res.end('{}')}
        if(loseRefund){loseRefund=false;return req.socket.destroy()}
      }else if(req.method==='POST'&&url.pathname.endsWith('/cancel')){
        data=subscriptions.get(url.pathname.split('/')[3]);if(data){if(body.cancel_at_cycle_end)data.has_scheduled_changes=true;else data.status='cancelled'}
      }else if(url.pathname.startsWith('/v1/subscriptions/'))data=subscriptions.get(url.pathname.split('/').at(-1))
      else if(url.pathname==='/v1/invoices')data={items:[...invoices.values()].filter(i=>i.subscription_id===url.searchParams.get('subscription_id')).sort((a,b)=>b.created_at-a.created_at)}
      else if(url.pathname.startsWith('/v1/invoices/'))data=invoices.get(url.pathname.split('/').at(-1))
      else if(url.pathname.startsWith('/v1/payments/'))data=payments.get(url.pathname.split('/').at(-1))
      else if(url.pathname.startsWith('/v1/refunds/'))data=refunds.get(url.pathname.split('/').at(-1))
      if(!data){res.writeHead(404);return res.end('{}')}
      res.setHeader('content-type','application/json');res.end(JSON.stringify(data))
    }catch{res.writeHead(500);res.end('{}')}
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const nativeFetch=global.fetch
  global.fetch=(url,options)=>{
    if(!String(url).startsWith('https://api.razorpay.com/v1/'))throw new Error('External requests are disabled in subscription tests')
    return nativeFetch(String(url).replace('https://api.razorpay.com',`http://127.0.0.1:${server.address().port}`),options)
  }
  async function rpc(name,args={}){
    const run=queue.then(async()=>{
      if(!databaseAvailable)return {data:null,error:{code:'unavailable'}}
      try{
        await db.exec('reset role;set role service_role')
        const names=Object.keys(args),values=Object.values(args).map(v=>v&&typeof v==='object'?JSON.stringify(v):v)
        return {data:(await db.query(`select public.${name}(${names.map((n,i)=>n+' => $'+(i+1)).join(',')}) result`,values)).rows[0].result,error:null}
      }catch(error){return {data:null,error:{code:error.code,message:error.message}}}
    });queue=run.catch(()=>{});return run
  }
  const auth={auth:{getUser:async()=>({data:{user:actor?{id:actor===restaurant?user:otherUser}:null}})},from:()=>({select:()=>({eq:()=>({limit:()=>({maybeSingle:async()=>({data:actor==='missing'?null:actor?{id:actor}:null,error:null})})})})})}
  const subscriptionQuery={select(){return this},not(){return this},or(){return this},order(){return this},async limit(n){
    await queue;await db.exec('reset role;set role service_role')
    return {data:(await db.query("select * from plan_subscriptions where provider_subscription_id is not null and (status not in ('cancelled','completed','expired','failed') or paid_until>now()) order by synced_at limit $1",[n])).rows,error:null}
  }}
  const overrides={'@/lib/supabase':{supabaseAdmin:()=>({rpc,from:()=>subscriptionQuery})},'@/lib/supabase-server':{createSupabaseServerClient:async()=>auth}}
  const env={RAZORPAY_KEY_ID:account.keyId,RAZORPAY_KEY_SECRET:account.keySecret,RAZORPAY_WEBHOOK_SECRET:account.webhookSecret,
    RAZORPAY_STANDARD_PLAN_ID:'plan_Standard',RAZORPAY_PREMIUM_PLAN_ID:'plan_Premium',SUPABASE_SERVICE_ROLE_KEY:'fixture-service-secret',TABLE_ACCESS_TRUSTED_IP_HEADER:'x-proxy-ip',CRON_SECRET:'fixture-only-scheduler-secret-of-at-least-32-characters'}
  const instance=(change={})=>loadServer('lib/subscription-api.ts',overrides,{...env,...change})
  const api=instance()
  const request=(path,body,ip='192.0.2.1',headers={})=>new Request('https://app.test/api/subscriptions'+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json','x-proxy-ip':ip,...headers},...(body===undefined?{}:{body:JSON.stringify(body)})})
  async function resetRates(){await queue;await db.exec('reset role;delete from request_rate_limits')}
  async function checkout(plan='standard',extra={}){const response=await api.subscriptionCheckout(request('/checkout',{plan,...extra}));return {response,data:await response.json()}}
  function capture(id,change={}){
    const sub=subscriptions.get(id),now=Math.floor(Date.now()/1000),first=sub.paid_count===0
    sub.status='active';sub.current_start=now-5;sub.current_end=now+30*86400;sub.paid_count++
    const amount=(planAmounts.get(sub.plan_id)||149900)+(first?(sub.addons||[]).reduce((n,a)=>n+a.item.amount,0):0),invoiceId='inv_'+randomUUID().replaceAll('-',''),paymentId='pay_'+randomUUID().replaceAll('-',''),orderId='order_'+randomUUID().replaceAll('-','')
    const payment={id:paymentId,invoice_id:invoiceId,order_id:orderId,amount,currency:'INR',captured:true,status:'captured',amount_refunded:0,created_at:now,...change}
    const invoice={id:invoiceId,subscription_id:id,payment_id:paymentId,order_id:orderId,amount_paid:amount,currency:'INR',status:'paid',created_at:now+sub.paid_count,issued_at:now+sub.paid_count}
    payments.set(paymentId,payment);invoices.set(invoiceId,invoice)
    return {payment,invoice,body:{subscriptionId:id,paymentId,signature:createHmac('sha256',account.keySecret).update(paymentId+'|'+id).digest('hex')}}
  }
  async function webhook(id,event='subscription.charged',signature=true){
    const raw=JSON.stringify({event,payload:{subscription:{entity:subscriptions.get(id)}}})
    return api.subscriptionWebhook(new Request('https://app.test/api/subscriptions/webhook',{method:'POST',body:raw,headers:{'x-razorpay-signature':signature?createHmac('sha256',account.webhookSecret).update(raw).digest('hex'):'0'.repeat(64)}}))
  }
  async function tier(){await queue;await db.exec('reset role');return (await db.query('select tier from restaurants where id=$1',[restaurant])).rows[0].tier}
  return {db,restaurant,otherRestaurant,user,otherUser,api,instance,request,account,subscriptions,invoices,payments,refunds,planAmounts,calls,rpc,checkout,capture,webhook,tier,resetRates,env,
    loseRefund:()=>{loseRefund=true},rejectPatch:()=>{rejectPatch=true},
    actor:value=>{actor=value},loseCreate:()=>{loseCreate=true},rejectCreate:()=>{rejectCreate=true},badPlan:value=>{badPlan=value},databaseAvailable:value=>{databaseAvailable=value},
    close:async()=>{global.fetch=nativeFetch;server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await db.close()}}
}
module.exports={subscriptionFixture}
