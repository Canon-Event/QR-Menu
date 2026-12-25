const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs')
const { randomUUID } = require('node:crypto')
const { posDatabase } = require('./helpers/pos-database.cjs')
const { loadServer } = require('./helpers/load-server.cjs')
const signs = loadServer('lib/signs.ts', {}, { NEXT_PUBLIC_BASE_URL: 'https://menu.test' })

test('sign URLs, source normalization and CSV escaping', () => {
  assert.equal(signs.visitSource(undefined), 'direct')
  for (const s of ['qr','nfc','direct']) assert.equal(signs.visitSource(s),s)
  assert.equal(signs.visitSource('evil'), 'unknown')
  assert.equal(signs.signDestination({slug:'new-slug',table:'token'},'nfc'), '/menu/new-slug?src=nfc&table=token')
  assert.equal(signs.signDestination({slug:'new-slug',table:null},null), '/menu/new-slug?src=unknown')
  const csv=signs.signsCsv([{label:'=formula,"quoted"',table_id:null,public_code:'abcdefghij'}],'https://menu.test')
  assert.ok(csv.includes('"\'=formula,""quoted"""'))
  assert.ok(csv.includes('/s/abcdefghij?src=nfc'));assert.ok(csv.includes('/s/abcdefghij?src=qr'))
})

test('published menu and NFC URLs share the production origin on Vercel', async () => {
  const hostedEnv = { VERCEL: '1', VERCEL_ENV: 'production', VERCEL_PROJECT_PRODUCTION_URL: 'live-menu.vercel.app', NEXT_PUBLIC_BASE_URL: 'http://localhost:3000' }
  const originFrom = env => loadServer('lib/public-origin.ts', {}, env).publicOrigin()
  assert.equal(originFrom(hostedEnv), 'https://live-menu.vercel.app')
  assert.equal(originFrom({ ...hostedEnv, VERCEL_ENV: 'preview', VERCEL_URL: 'preview-menu.vercel.app' }), 'https://live-menu.vercel.app')
  assert.equal(originFrom({ ...hostedEnv, NEXT_PUBLIC_BASE_URL: 'https://menu.example.com/' }), 'https://menu.example.com')
  assert.equal(originFrom({ NEXT_PUBLIC_BASE_URL: 'http://localhost:3000', NODE_ENV: 'production' }), 'http://localhost:3000')
  assert.throws(() => originFrom({ VERCEL: '1', NEXT_PUBLIC_BASE_URL: 'https://127.0.0.1:3000' }), /public website origin/)

  let qrContent
  const qr = loadServer('lib/qr.ts', { qrcode: { toDataURL: async url => { qrContent = url } } }, hostedEnv)
  assert.equal(qr.menuURL('garden-bistro'), 'https://live-menu.vercel.app/menu/garden-bistro')
  await qr.generateQRDataURL('garden-bistro')
  assert.equal(qrContent, qr.menuURL('garden-bistro'))

  const routes = loadServer('app/s/[code]/route.ts', {
    '@/lib/supabase': { supabaseAdmin: () => ({ rpc: async () => ({ data: { slug: 'garden-bistro', table: null } }) }) },
  }, hostedEnv)
  const result = await routes.GET(new Request('https://alternate.example/s/abcdefghij?src=nfc'), { params: Promise.resolve({ code: 'abcdefghij' }) })
  assert.equal(result.status, 302)
  assert.equal(result.headers.get('location'), 'https://live-menu.vercel.app/menu/garden-bistro?src=nfc')
})

test('permanent signs: database isolation, lifecycle, retries, current slug/token and HTTP resolution', async t => {
  const h=await posDatabase();t.after(()=>h.db.close())
  await h.db.exec('reset role')
  const sql=fs.readFileSync('supabase/phase-nfc.sql','utf8');await h.db.exec(sql);await h.db.exec(sql)
  const codes=(await h.db.query('select sign_code() code from generate_series(1,10000)')).rows.map(r=>r.code)
  assert.equal(new Set(codes).size,10000);for(const code of codes) assert.match(code,/^[A-Za-z0-9_-]{10}$/)
  await h.as(h.owner)
  await h.ownerAction('settings',h.settings)
  const table=await h.ownerAction('table_create',{name:'Table 1',seats:4})
  const manage=async(action,data={},restaurant=h.restaurant)=> (await h.db.query('select signs_manage($1,$2,$3::jsonb) result',[restaurant,action,JSON.stringify(data)])).rows[0].result
  let list=await manage('bulk');assert.equal(list.length,2)
  assert.deepEqual(await manage('bulk'),list)
  const sign=list.find(s=>s.table_id),general=list.find(s=>!s.table_id)
  await assert.rejects(()=>manage('bulk',{},h.otherRestaurant),/denied/)
  await h.as(h.otherOwner);await assert.rejects(()=>manage('state'),/denied/)
  await assert.rejects(()=>manage('update',{id:sign.id,label:'Stolen'}),/denied/)
  await assert.rejects(()=>h.db.query('select * from menu_signs'),/permission denied/)
  await h.as(null);await assert.rejects(()=>manage('state'),/permission denied/)
  await h.as(h.owner)
  list=await manage('update',{id:sign.id,tested_ios:true,tested_android:true});assert.equal(list.find(s=>s.id===sign.id).status,'tested');assert.ok(list.find(s=>s.id===sign.id).last_tested_at)
  const resolve=async code=>{await h.as(null,'service_role');return (await h.db.query('select sign_resolve($1) result',[code])).rows[0].result}
  assert.equal((await resolve(sign.public_code)).slug,'green-bistro')
  await h.db.exec('reset role');const token=randomUUID();await h.db.query("update restaurants set slug='renamed-cafe' where id=$1",[h.restaurant]);await h.db.query('update pos_tables set scan_token=$1 where id=$2',[token,table.id])
  assert.deepEqual(await resolve(sign.public_code),{slug:'renamed-cafe',table:token})
  const handler=loadServer('app/s/[code]/route.ts',{'@/lib/supabase':{supabaseAdmin:()=>({rpc:async(_,{p_code})=>({data:await resolve(p_code)})})}},{NEXT_PUBLIC_BASE_URL:'https://menu.test'})
  for(const source of ['nfc','qr']) {
    const response=await handler.GET(new Request(`https://attacker.test/s/${sign.public_code}?src=${source}`),{params:Promise.resolve({code:sign.public_code})})
    assert.equal(response.status,302);assert.equal(response.headers.get('cache-control'),'no-store')
    const location=new URL(response.headers.get('location'));assert.equal(location.origin,'https://menu.test');assert.equal(location.pathname,'/menu/renamed-cafe');assert.equal(location.searchParams.get('table'),token);assert.equal(location.searchParams.get('src'),source)
  }
  assert.equal((await handler.GET(new Request('https://menu.test/s/0000000000'),{params:Promise.resolve({code:'0000000000'})})).status,404)
  await h.as(h.owner);await manage('update',{id:sign.id,status:'disabled'});assert.equal((await resolve(sign.public_code)).table,null)
  await h.as(h.owner);await manage('update',{id:sign.id,status:'programmed'})
  await h.db.exec('reset role');await h.db.query('delete from pos_tables where id=$1',[table.id]);assert.equal((await resolve(sign.public_code)).table,null)
  await h.as(h.owner);list=await manage('regenerate',{id:general.id});const changed=list.find(s=>s.id===general.id);assert.notEqual(changed.public_code,general.public_code);assert.equal(changed.status,'unprogrammed');assert.equal(await resolve(general.public_code),null)
  // Force one collision, then verify the bounded retry inserts the missing table sign.
  await h.as(h.owner);await h.ownerAction('table_create',{name:'Table 2',seats:2})
  await h.db.exec(`reset role; create sequence sign_test_counter; create or replace function public.sign_code() returns text language sql volatile as $$ select case when nextval('public.sign_test_counter')=1 then '${changed.public_code}' else 'retryCODE1' end $$;`)
  await h.as(h.owner);assert.equal((await manage('bulk')).length,3)
})

test('visit endpoint persists qr/nfc/direct sources while preserving daily deduplication',async()=>{
  const writes=[]
  const route=loadServer('app/api/public/visit/route.ts',{'@/lib/supabase':{supabaseAdmin:()=>({from:table=>table==='restaurants'?{select:()=>({eq:()=>({eq:()=>({maybeSingle:async()=>({data:{id:'restaurant'}})})})})}:{upsert:async(row,options)=>{writes.push({row,options});return {error:null}}}})}},{SUPABASE_SERVICE_ROLE_KEY:'isolated-secret-only'})
  for(const source of ['qr','nfc',undefined,'invalid']) {
    const response=await route.POST(new Request('https://menu.test/api/public/visit',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({slug:'cafe',session:randomUUID(),source})}))
    assert.equal(response.status,200)
  }
  assert.deepEqual(writes.map(w=>w.row.source),['qr','nfc','direct','unknown'])
  assert.ok(writes.every(w=>w.options.ignoreDuplicates && w.options.onConflict==='restaurant_id,session_key,visited_on'))
})

test('sign management API requires ownership, validates edits and ignores supplied tenant IDs',async()=>{
  let actor=false,calls=[]
  const route=loadServer('app/api/signs/route.ts',{
    '@/lib/menu-api': {
      rejectUnsafeRequest: loadServer('lib/menu-api.ts').rejectUnsafeRequest,
      getOwnedRestaurant: async () => actor
        ? { restaurantId: 'owned', supabase: { rpc: async (name,args) => { calls.push(args); return { data: [] } } } }
        : { error: Response.json({ error: 'Sign in' }, { status: 401 }) },
    },
  },{NEXT_PUBLIC_BASE_URL:'https://menu.test'})
  const req=(body,origin='https://menu.test')=>new Request('https://menu.test/api/signs',{method:'POST',headers:{'content-type':'application/json',origin},body:JSON.stringify(body)})
  assert.equal((await route.GET()).status,401)
  assert.equal((await route.POST(req({action:'bulk'}))).status,401)
  actor=true
  assert.equal((await route.POST(req({action:'bulk'},'https://evil.test'))).status,403)
  assert.equal((await route.POST(req({action:'update',data:{id:randomUUID(),tested_ios:'true'}}))).status,400)
  assert.equal((await route.POST(req({action:'bulk',restaurantId:'other',data:{restaurant_id:'other'}}))).status,200)
  assert.equal(calls.length,1);assert.equal(calls[0].p_restaurant_id,'owned')
})
