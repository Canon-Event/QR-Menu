const fs=require('node:fs'),{randomUUID}=require('node:crypto'),{loadServer}=require('./load-server.cjs'),{subscriptionFixture}=require('./subscription-fixture.cjs')
async function platformFixture(){
  const f=await subscriptionFixture(),admin=randomUUID();let actor=admin
  await f.db.exec('reset role;alter table auth.users add column email text')
  await f.db.exec("update auth.users set email='owner@example.test'")
  await f.db.query("insert into auth.users(id,email) values($1,'admin@example.test')",[admin])
  const sql=fs.readFileSync('supabase/phase-platform-admin.sql','utf8');await f.db.exec(sql);await f.db.exec(sql)
  const services=fs.readFileSync('supabase/phase-service-access.sql','utf8');await f.db.exec(services);await f.db.exec(services)
  const message=randomUUID()
  await f.db.query("insert into contact_messages(id,name,email,subject,message) values($1,'Test owner','guest@example.test','Menu setup help','Please help us set up the restaurant menu.')",[message])
  const auth={auth:{getUser:async()=>({data:{user:actor?{id:actor,email:'admin@example.test',user_metadata:{super_admin:true}}:null},error:null})}}
  const from=()=>({select(){return this},eq(){return this},order(){return this},limit(){return this},async maybeSingle(){await f.db.exec('reset role');return {data:(await f.db.query("select created_at from platform_events where code='subscription_worker_completed' order by created_at desc limit 1")).rows[0]||null,error:null}}})
  const overrides={'@/lib/supabase':{supabaseAdmin:()=>({rpc:f.rpc,from})},'@/lib/supabase-server':{createSupabaseServerClient:async()=>auth}}
  const env={...f.env,SUPER_ADMIN_USER_IDS:admin}
  const api=loadServer('lib/platform-api.ts',overrides,env)
  const request=(path,body,headers={})=>new Request('https://app.test/api/admin/'+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json','x-proxy-ip':'192.0.2.10',...headers},...(body===undefined?{}:{body:JSON.stringify(body)})})
  const get=(resource,params={})=>api.platformGet(request(resource+'?'+new URLSearchParams(params)),resource)
  async function post(action,data,reason='Reviewed by administrator for a fixture test.'){const response=await api.platformPost(request('actions',{action,data,reason}));return {response,data:await response.json()}}
  return {...f,admin,message,adminApi:api,adminRequest:request,get,post,setAdmin:value=>{actor=value},adminEnv:env}
}
module.exports={platformFixture}
