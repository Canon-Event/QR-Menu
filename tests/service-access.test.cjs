const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{randomUUID}=require('node:crypto')
const {platformFixture}=require('./helpers/platform-fixture.cjs'),{posDatabase}=require('./helpers/pos-database.cjs'),{loadServer}=require('./helpers/load-server.cjs')
const access=async(f,id=f.restaurant)=>(await f.rpc('restaurant_service_access',{p_restaurant:id})).data

test('plan services and restaurant overrides enforce inheritance, dependencies, suspension, revision conflicts and audit history',async t=>{
  const f=await platformFixture();t.after(()=>f.close())
  f.setAdmin(f.user);assert.equal((await f.get('services')).status,403)
  assert.equal((await f.post('plan_services',{})).response.status,403);f.setAdmin(f.admin)
  const plans=await(await f.get('services')).json(),free=plans.plans.find(p=>p.tier===1)
  assert.equal((await access(f)).features.orders,true)
  const features={...free.features,orders:false,inventory:false,photos:true}
  const result=await f.post('plan_services',{tier:1,revision:free.revision,features});assert.equal(result.response.status,200,JSON.stringify(result.data))
  assert.equal((await access(f)).features.orders,false);assert.equal((await access(f,f.otherRestaurant)).features.inventory,false)
  assert.equal((await access(f)).features.photos,true);assert.equal((await access(f)).features.table_verification,false)
  assert.equal(f.calls.length,0,'Entitlement changes must not call the billing provider')
  assert.equal((await f.post('plan_services',{tier:1,revision:0,features})).response.status,409)
  assert.equal((await f.post('plan_services',{tier:1,revision:1,features:{...features,unknown:true}})).response.status,400)
  async function set(enabled,overrides,revision){const r=await f.post('restaurant_services',{restaurant_id:f.restaurant,revision,enabled,overrides});assert.equal(r.response.status,200,JSON.stringify(r.data));return r.data.result.revision}
  let revision=await set(true,{orders:true,photos:false},0)
  assert.equal((await access(f)).features.orders,true);assert.equal((await access(f)).features.photos,false)
  assert.equal((await access(f,f.otherRestaurant)).features.orders,false)
  revision=await set(false,{orders:true,photos:false},revision)
  assert.ok(Object.values((await access(f)).features).every(x=>x===false))
  revision=await set(true,{orders:null,photos:null},revision)
  assert.equal((await access(f)).features.orders,false);assert.equal((await access(f)).features.photos,true)
  await set(true,{digital_menu:false,orders:true,photos:true},revision)
  assert.equal((await access(f)).features.photos,false);assert.equal((await access(f)).features.orders,false)
  const audit=await(await f.get('activity')).json();assert.ok(audit.rows.some(x=>x.action==='services.plan_updated'))
  await f.db.exec('reset role');const rows=(await f.db.query("select details from platform_audit where action='services.plan_updated'")).rows
  assert.equal(rows[0].details.before.features.orders,true);assert.equal(rows[0].details.after.features.orders,false)
  await f.db.exec('set role authenticated')
  for(const sql of ['select * from platform_plan_services','update platform_restaurant_services set enabled=true',`select restaurant_service_access('${f.restaurant}')`,`select platform_service_update('${f.admin}','plan','{}','bypass attempt')`])await assert.rejects(()=>f.db.exec(sql),e=>e.code==='42501')
})

test('paid entitlements expire on time without waiting for a worker; data and payment settlement survive suspension',async t=>{
  const f=await platformFixture();t.after(()=>f.close())
  const start=await f.checkout('premium'),p=f.capture(start.data.subscriptionId)
  assert.equal((await f.api.subscriptionVerify(f.request('/verify',p.body))).status,200)
  assert.equal((await access(f)).tier,3)
  const block=await f.post('restaurant_services',{restaurant_id:f.restaurant,revision:0,enabled:false,overrides:{}});assert.equal(block.response.status,200)
  assert.equal((await f.api.subscriptionVerify(f.request('/verify',p.body))).status,200,'Existing signed payments still reconcile')
  await f.db.exec('reset role');await f.db.query("update plan_subscriptions set paid_until=now()-interval '1 minute' where restaurant_id=$1",[f.restaurant])
  assert.equal((await access(f)).tier,1)
  await f.db.exec('reset role');assert.equal((await f.db.query('select count(*) n from plan_subscriptions')).rows[0].n,1)
})

test('installed module SQL blocks direct owner, staff and public RPC bypasses and retains records',async t=>{
  const h=await posDatabase();t.after(()=>h.db.close());await h.db.exec('reset role')
  for(const file of ['supabase/phase-subscriptions.sql','supabase/phase-platform-admin.sql','supabase/phase-service-access.sql','supabase/phase-service-access.sql'])await h.db.exec(fs.readFileSync(file,'utf8'))
  async function override(flags,enabled=true){await h.db.exec('reset role');await h.db.query('select platform_service_update($1,\'restaurant\',$2,\'Service policy integration test\')',[h.owner,JSON.stringify({restaurant_id:h.restaurant,revision:(await h.db.query('select coalesce((select revision from platform_restaurant_services where restaurant_id=$1),0) n',[h.restaurant])).rows[0].n,enabled,overrides:flags})])}
  await h.as(h.owner);await h.ownerAction('settings',h.settings);assert.ok(await h.ownerAction('state'))
  const order=await h.order()
  await override({billing:false,orders:false,analytics:false,notifications:false,photos:false})
  await h.as(h.owner)
  for(const sql of [`select pos_owner_action('${h.restaurant}','state')`,`select orders_page('${h.restaurant}')`,`select notification_feed('${h.restaurant}')`])await assert.rejects(()=>h.db.exec(sql),e=>e.code==='42501'&&/revoked/.test(e.message))
  assert.equal((await h.db.query('select * from orders')).rows.length,0)
  await assert.rejects(()=>h.db.exec(`select pos_owner_action_service_base('${h.restaurant}','state')`),e=>e.code==='42501')
  await h.as(null,'service_role')
  await assert.rejects(()=>h.db.query('select orders_submit_table($1,$2,$3,$4,$5,$6,$7,$8)', ['green-bistro',randomUUID(),'Guest',null,null,'[]','a'.repeat(64),'192.0.2.1']),e=>e.code==='42501')
  await h.db.exec('reset role')
  await assert.rejects(()=>h.db.query('update dishes set image_url=$1 where id=$2',['https://example.test/dish.jpg',h.dish]),e=>e.code==='42501')
  assert.equal((await h.db.query('select count(*) n from orders where id=$1',[order])).rows[0].n,1)
  assert.equal((await h.db.query('select notification_allowed($1,\'order.new\',$2) permitted',[h.restaurant,h.owner])).rows[0].permitted,false)
  // Installing an optional module again replaces its RPCs; applying this migration last must restore the guards.
  await h.db.exec(fs.readFileSync('supabase/phase-pos.sql','utf8'));await h.db.exec(fs.readFileSync('supabase/phase-service-access.sql','utf8'))
  await h.as(h.owner);await assert.rejects(()=>h.ownerAction('state'),e=>e.code==='42501'&&/revoked/.test(e.message))
  await override({});await h.as(h.owner);assert.ok(await h.ownerAction('state'));assert.equal((await h.db.query('select * from orders')).rows.length,1)
})

test('service lookup fails closed; revoked public billing prevents new provider calls',async()=>{
  let enabled=false,calls=0
  const features=Object.fromEntries(['digital_menu','photos','videos','models_3d','menu_design','csv_tools','ai_menu','orders','billing','table_verification','inventory','loyalty','employees','team','analytics','notifications'].map(k=>[k,true]))
  const overrides={'@/lib/supabase':{supabaseAdmin:()=>({rpc:async()=>({data:enabled?{enabled:true,features:{...features,billing:false}}:null,error:enabled?null:{code:'PGRST202'}})})}}
  const lib=loadServer('lib/service-access.ts',overrides)
  assert.equal((await lib.requireService(randomUUID(),'billing')).status,503);enabled=true
  assert.equal((await lib.requireService(randomUUID(),'billing')).status,403)
  const route=loadServer('app/api/public/billing/checkout/route.ts',{
    ...overrides,'@/lib/rate-limit-server':{enforceRateLimit:async()=>null,ipRateRule:()=>({})},
    '@/lib/pos-server':{gateway:async()=>({data:{restaurant_id:randomUUID()},error:null})},
    '@/lib/pos-payments':{merchantFor:()=>{calls++;throw new Error('Provider must not be called')}}
  })
  const response=await route.POST(new Request('https://app.test/api/public/billing/checkout',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({token:randomUUID(),request_key:randomUUID()})}))
  assert.equal(response.status,403);assert.equal(calls,0)
})

test('optional employee, inventory, AI, loyalty and private storage access is denied without deleting stored data',async t=>{
  const h=await posDatabase();t.after(()=>h.db.close());await h.db.exec('reset role')
  await h.db.exec(`create schema storage;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
    alter table storage.objects enable row level security;
    create function storage.foldername(text)returns text[] language sql immutable as $$select string_to_array($1,'/')$$;
    grant usage on schema storage to authenticated;grant all on storage.objects to authenticated;
    create policy fixture_owner_files on storage.objects for all to authenticated using(split_part(name,'/',1)in(select id::text from restaurants where owner_id=auth.uid())) with check(split_part(name,'/',1)in(select id::text from restaurants where owner_id=auth.uid()));
    alter table auth.users add column phone text,add column phone_confirmed_at timestamptz;`)
  for(const file of ['phase-4-ingredients.sql','phase-5-settings.sql','phase-employee-management.sql','phase-loyalty.sql','phase-ai-menu.sql','phase-ai-menu-design.sql','phase-subscriptions.sql','phase-platform-admin.sql','phase-service-access.sql'])await h.db.exec(fs.readFileSync('supabase/'+file,'utf8'))
  const employee=randomUUID(),staff=randomUUID()
  await h.db.query("insert into employees(id,restaurant_id,employee_code,full_name,role) values($1,$2,'E001','Test employee','Waiter')",[employee,h.restaurant])
  await h.db.query("insert into attendance(restaurant_id,employee_id,attendance_date,status) values($1,$2,current_date,'present')",[h.restaurant,employee])
  await h.db.query("insert into auth.users(id,email,email_confirmed_at)values($1,'staff@example.test',now())",[staff])
  await h.db.query("insert into restaurant_team(restaurant_id,user_id,role,display_name)values($1,$2,'manager','Test manager')",[h.restaurant,staff])
  await h.db.query("insert into storage.objects(bucket_id,name)values('employee-photos',$1)",[h.restaurant+'/staff.jpg'])
  await h.db.exec('grant select on employees,attendance to authenticated')
  await h.as(h.owner);assert.equal((await h.db.query('select * from employees')).rows.length,1)
  await h.db.exec('reset role')
  await h.db.query("select platform_service_update($1,'restaurant',$2,'Disable optional modules for access testing')",[h.owner,JSON.stringify({restaurant_id:h.restaurant,revision:0,enabled:true,overrides:{employees:false,ai_menu:false,inventory:false,loyalty:false,team:false,menu_design:false}})])
  await h.as(h.owner)
  for(const table of ['employees','attendance','storage.objects'])assert.equal((await h.db.query('select * from '+table)).rows.length,0,table+' must be filtered')
  await assert.rejects(()=>h.db.query('select ai_menu_state($1)',[h.restaurant]),e=>e.code==='42501')
  await assert.rejects(()=>h.db.query('select loyalty_join($1,$2)',[h.restaurant,'Test Guest']),e=>e.code==='42501')
  await assert.rejects(()=>h.db.query('update restaurants set qr_margin=4 where id=$1',[h.restaurant]),e=>e.code==='42501')
  await assert.rejects(()=>h.db.query("insert into storage.objects(bucket_id,name)values('restaurant-logos',$1)",[h.restaurant+'/templates/hero.jpg']),e=>e.code==='42501')
  await h.as(staff);await assert.rejects(()=>h.db.query('select orders_page($1)',[h.restaurant]),e=>e.code==='42501'&&/Staff workspace/.test(e.message))
  await h.db.exec('reset role');assert.equal((await h.db.query('select * from employees')).rows.length,1);assert.equal((await h.db.query('select * from storage.objects')).rows.length,1)
  assert.equal((await h.db.query("select notification_allowed($1,'order.new',$2) allowed",[h.restaurant,staff])).rows[0].allowed,false,'Revoked staff cannot receive new or queued push content')
  assert.equal((await h.db.query("select notification_allowed($1,'leave.new',$2) allowed",[h.restaurant,h.owner])).rows[0].allowed,false,'Alerts cannot expose revoked services')
})

test('public pricing reflects plan features, including dependencies, and hides unavailable service claims',async t=>{
  const f=await platformFixture();t.after(()=>f.close())
  const lib=loadServer('lib/plan-services.ts',{'@/lib/supabase':{supabaseAdmin:()=>({rpc:f.rpc})}})
  let plans=await lib.publicServicePlans();assert.equal(plans[1].orders,true)
  const free=(await(await f.get('services')).json()).plans.find(p=>p.tier===1)
  await f.post('plan_services',{tier:1,revision:free.revision,features:{...free.features,orders:false,digital_menu:false}})
  plans=await lib.publicServicePlans();assert.equal(lib.includedInPlan(plans[1],'photos'),false)
  assert.equal(lib.planServiceSummary(plans,1).includes('Ordering & order dashboard'),false)
  const {pricingMarkup}=require('./helpers/load-typescript.cjs').loadTypeScript('components/marketing/pricing/pricing-markup.ts')
  const markup=lib.pricingMarkupForServices(pricingMarkup,plans)
  assert.equal((markup.match(/class="plan-features"/g)||[]).length,3)
  assert.equal(markup.includes('Direct bookings'),false)
  assert.ok(markup.includes('Individual restaurant access'))
  const unavailable=lib.pricingMarkupForServices(pricingMarkup,null)
  assert.ok(unavailable.includes('Service list temporarily unavailable.'))
  assert.equal(unavailable.includes('Guests choose dishes and quantities'),false)
})
