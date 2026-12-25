// Compare the approved HTML with the actual React shell/server overview under
// the production CSS cascade. All authentication/data/API writes are isolated fixtures.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),ts=require('typescript');
const React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
const {chromium}=require('playwright'),postcss=require('postcss'),tailwind=require('tailwindcss');
const {loadServer}=require('./helpers/load-server.cjs');
const out=path.resolve('artifacts/dashboard-reference-qa'),modules=new Map();
const stubs=new Set(['@/components/notifications/NotificationProvider','@/lib/supabase-browser','@/lib/notification-push-client']);
function bundle(file){
 let name=path.resolve(file);if(!path.extname(name))name=['.ts','.tsx'].map(ext=>name+ext).find(fs.existsSync);
 const id=path.relative(process.cwd(),name).replaceAll('\\','/');if(modules.has(id))return id;modules.set(id,'');
 let code=ts.transpileModule(fs.readFileSync(name,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText;
 code=code.replace(/require\("([^"]+)"\)/g,(all,n)=>stubs.has(n)?all:n.startsWith('@/')?`require(${JSON.stringify(bundle(n.slice(2)))})`:n.startsWith('.')?`require(${JSON.stringify(bundle(path.resolve(path.dirname(name),n)))})`:all);
 modules.set(id,code);return id;
}
async function main(){
 fs.mkdirSync(out,{recursive:true});
 const referenceFile=path.resolve('artifacts/dashboard-hydrilla-v1/index.html');
 assert.ok(fs.existsSync(referenceFile),'The approved reference is required for this manual visual comparison.');
 const reference=fs.readFileSync(referenceFile,'utf8'),{data,assets}=JSON.parse(reference.match(/<script id="preview-data" type="application\/json">([\s\S]*?)<\/script>/)[1]);
 const restaurant={id:'10000000-0000-4000-8000-000000000001',name:'The Courtyard',slug:'the-courtyard',tier:1,template:'A'};
 const liveDish={...data.dishes[0],id:'20000000-0000-4000-8000-000000000001',category_id:null};
 const recent=[liveDish,...data.dishes.slice(1,4)];
 const query=table=>{const result={data:table==='restaurants'?[restaurant]:table==='dishes'?recent:table==='orders'?data.orders:table==='ingredients'?data.ingredients:[],count:{dishes:6,categories:3,menu_visits:1287,ingredients:4}[table]||0};const q={select:()=>q,eq:()=>q,order:()=>q,limit:()=>q,then:(yes,no)=>Promise.resolve(result).then(yes,no)};return q};
 const Page=loadServer('app/dashboard/page.tsx',{
  './service-unavailable.css':{},
  '@/lib/supabase-server':{createSupabaseServerClient:async()=>({auth:{getUser:async()=>({data:{user:{id:'fixture-owner',email:'owner@example.test',user_metadata:{full_name:'Restaurant owner'}}}})},from:query})},
  '@/lib/service-access':{getServiceAccess:async()=>({enabled:true,features:{digital_menu:true,orders:true,analytics:true,inventory:true,models_3d:false}})},
  '@/lib/reporting':{financialSummary:async()=>({summary:null})},'@/lib/qr':{generateQRDataURL:async()=>assets.qr,menuURL:slug=>'https://dashboard.test/menu/'+slug},
 },{NEXT_PUBLIC_BASE_URL:'https://dashboard.test'}).default;
 const home=renderToStaticMarkup(await Page()),shell=bundle('components/dashboard/DashboardRouteShell.tsx');
 const menu=bundle('components/dashboard/MenuManager.tsx'),ingredients=bundle('components/dashboard/IngredientsManager.tsx'),orders=bundle('components/dashboard/OrdersBoard.tsx'),billing=bundle('components/billing/PosDashboard.tsx'),gallery=bundle('components/dashboard/MenuTemplateGallery.tsx');
 const identity={name:restaurant.name,slug:restaurant.slug,owner:'Restaurant owner',plan:'Menu Only',pending:1,lowStock:2,categories:[{id:'30000000-0000-4000-8000-000000000001',name:'Starters'}]};
 const runtime=`const modules={${[...modules].map(([id,code])=>`${JSON.stringify(id)}:function(module,exports,require){${code}\n}`).join(',')}};const cache={};function require(id){
 if(id==='react')return React;
 if(id==='next/link')return p=>React.createElement('a',p,p.children);
 if(id==='next/script')return ()=>null;
 if(id==='qrcode')return {toDataURL:async()=>''};
 if(id==='next/navigation')return {usePathname:()=>location.pathname,useSearchParams:()=>React.useMemo(()=>new URLSearchParams(location.search),[]),useRouter:()=>({push:p=>location.assign(p),refresh:()=>window.__refreshes=(window.__refreshes||0)+1})};
 if(id==='lucide-react')return {X:p=>React.createElement('svg',{viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',width:20,height:20,strokeWidth:1.7,'aria-hidden':true},React.createElement('path',{d:'M18 6 6 18M6 6l12 12'}))};
 if(id==='@/components/notifications/NotificationProvider')return {useNotifications:()=>null};
 if(id==='@/lib/supabase-browser')return {createSupabaseBrowserClient:()=>({auth:{signOut:async()=>({error:null})}})};
 if(id==='@/lib/notification-push-client')return {detachNotificationPush:async()=>{},pushSupported:()=>false};
 if(cache[id])return cache[id].exports;const m={exports:{}};cache[id]=m;modules[id](m,m.exports,require);return m.exports;}`;
 const styles=['globals','employee-operations','templates','responsive','menu-modes','category-layouts','dashboard-shell','menu-design-system','menu-editor','loyalty','pos','notifications','ai-menu','menu-studio'];
 const legacy=(await postcss([tailwind(loadServer('tailwind.config.ts').default)]).process(styles.map(n=>fs.readFileSync(`app/${n}.css`,'utf8')).join('\n'),{from:undefined})).css;
 const fonts=fs.readFileSync('components/marketing/marketing-font.css','utf8')+'\n'+fs.readFileSync('app/dashboard/dashboard-reference.css','utf8').match(/@font-face\{font-family:Newsreader[^}]+\}/g).join('\n');
 const css=legacy+'\n'+fs.readFileSync('app/dashboard/dashboard-reference.css','utf8').replace(/^@import[^;]+;/gm,'')+'\n'+fs.readFileSync('app/dashboard/dashboard-live.css','utf8');
 const react=fs.readFileSync(path.join(path.dirname(require.resolve('react/package.json')),'umd/react.development.js'),'utf8'),dom=fs.readFileSync(path.join(path.dirname(require.resolve('react-dom/package.json')),'umd/react-dom.development.js'),'utf8');
 const browser=await chromium.launch({channel:'chrome',headless:true});
 const context=await browser.newContext({viewport:{width:1440,height:1000}}),errors=[],requests=[],checks=[],differences=[];
 context.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
 let failSave=false;
 await context.route('**/*',async route=>{
  const url=new URL(route.request().url()),p=url.pathname;if(url.hostname!=='dashboard.test')return route.abort();
  const asset={'/style.css':['text/css',css],'/fonts.css':['text/css',fonts],'/react.js':['text/javascript',react],'/dom.js':['text/javascript',dom],'/runtime.js':['text/javascript',runtime]}[p];
  if(asset)return route.fulfill({contentType:asset[0],body:asset[1]});
  if(/^\/(assets|fonts)\//.test(p)){const file=path.resolve('public','.'+p);if(file.startsWith(path.resolve('public')+path.sep)&&fs.existsSync(file))return route.fulfill({path:file});return route.fulfill({status:404,body:''})}
  if(p==='/api/billing'&&route.request().method()==='GET')return route.fulfill({contentType:'application/json',body:JSON.stringify({settings:null,bills:[],orders:[],tables:[],kitchen:[],report:{},gatewayReady:false,restaurantId:restaurant.id})});
  if(p.startsWith('/api/')){const body=route.request().postDataJSON();requests.push({path:p,method:route.request().method(),body});return route.fulfill({status:failSave?403:200,contentType:'application/json',body:JSON.stringify(failSave?{error:'This service is disabled for your restaurant.'}:{dish:{...liveDish,name:body.name??liveDish.name,is_available:body.isAvailable??liveDish.is_available},success:true})})}
  if(p==='/reference')return route.fulfill({contentType:'text/html',body:reference.replace(/<link[^>]*href="https:\/\/fonts.googleapis.com\/css2[^>]+>/,'<link rel="stylesheet" href="/fonts.css">')});
  const content=p==='/dashboard'?home:'<section class="detail-panel"><h2>Existing restaurant tools</h2><p class="helper-copy">Fixture content retained inside the real dashboard shell.</p><button class="button">Existing action</button></section>';
  const menuProps={initialCategories:data.categories,initialDishes:[liveDish,...data.dishes.slice(1)],restaurantName:restaurant.name,menuUrl:'/menu/the-courtyard',demoMode:false};
  const component=p==='/dashboard/menu'?(url.searchParams.get('tab')==='ingredients'?{id:ingredients,props:{initialIngredients:data.ingredients,initialLinks:[],dishes:data.dishes,restaurantName:restaurant.name,demoMode:false}}:{id:menu,props:menuProps}):p==='/dashboard/orders'?{id:orders,props:{initialOrders:data.orders,demoMode:true,appearance:'reference'}}:p==='/dashboard/billing'?{id:billing,props:{restaurant:{...restaurant,currency:'INR'},dishes:data.dishes}}:p==='/dashboard/templates'?{id:gallery,props:{restaurant}}:null;
  const child=component?`React.createElement(require(${JSON.stringify(component.id)}).default,${JSON.stringify(component.props)})`:`React.createElement('div',{className:'reference-slot',dangerouslySetInnerHTML:{__html:${JSON.stringify(content).replaceAll('<','\\u003c')}}})`;
  const props=JSON.stringify(identity).replaceAll('<','\\u003c');
  return route.fulfill({contentType:'text/html',body:`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#f5f8fd"><link rel="stylesheet" href="/fonts.css"><link rel="stylesheet" href="/style.css"></head><body class="font-sans bg-cream text-ink antialiased"><div id="app"></div><script src="/react.js"></script><script src="/dom.js"></script><script src="/runtime.js"></script><script>ReactDOM.createRoot(document.getElementById('app')).render(React.createElement(require(${JSON.stringify(shell)}).default,{identity:${props}},${child}));</script></body></html>`});
 });
 const live=await context.newPage(),ref=await context.newPage();
 const targets=['.sidebar','.sidebar-heading','.brand','.restaurant-switch','.nav-link.selected','.topbar','.breadcrumb','.profile','.page-header','#page-title','.metrics','.metric','.metric-blue','.menu-strip','.main-columns','.templates-panel','.template-card','.template-art','.template-cover-text b','.stock-panel','.inventory-row','.stock-alert','.lower-columns','.recent-row','.model-panel','.model-art','.plan-panel','.page-footer'];
 const measure=async p=>p.evaluate(selectors=>Object.fromEntries(selectors.map(selector=>{const el=document.querySelector(selector);if(!el)return [selector,null];const r=el.getBoundingClientRect(),s=getComputedStyle(el);return [selector,{x:r.x,y:r.y,width:r.width,height:r.height,font:s.fontFamily,size:s.fontSize,lineHeight:s.lineHeight,weight:s.fontWeight,letterSpacing:s.letterSpacing,color:s.color,background:s.backgroundColor,border:s.borderColor,radius:s.borderRadius,padding:s.padding,gap:s.gap,boxShadow:s.boxShadow}]})),targets);
 try{
  for(const width of [1440,1024,768,640,390,320]){
   await live.setViewportSize({width,height:1000});await ref.setViewportSize({width,height:1000});await live.goto('https://dashboard.test/dashboard');await ref.goto('https://dashboard.test/reference');
   await live.locator('#wiit-dashboard').waitFor();await Promise.all([live.evaluate(()=>document.fonts.ready),ref.evaluate(()=>document.fonts.ready)]);
   await Promise.all([live,ref].map(p=>p.evaluate(async()=>{await Promise.all([...document.images].map(img=>{img.loading='eager';return img.decode().catch(()=>{})}))})));
   // Text is dynamic in production; match these labels only for geometric comparison.
   await live.evaluate(()=>{document.querySelector('.preview-label').textContent='Design preview';document.querySelector('.date-label').lastChild.textContent='Thu, 26 Nov';document.querySelector('.menu-strip-copy .mini-chip').textContent='Preview';document.querySelector('.menu-strip-copy p').textContent='wiit.example/menu/the-courtyard';document.querySelector('.metric:nth-child(3) .metric-detail>span:last-child').textContent='Sample visits';document.querySelector('.sidebar-bottom small').textContent='Design preview';document.querySelector('.page-footer>span:last-child').textContent='Sample restaurant data · Changes reset on reload'});
   for(const theme of ['light','dark']){
    await live.evaluate(t=>{document.documentElement.dataset.theme=t;document.documentElement.classList.toggle('dark',t==='dark')},theme);await ref.evaluate(t=>document.documentElement.dataset.theme=t,theme);
    await live.waitForTimeout(350);const [actual,expected]=await Promise.all([measure(live),measure(ref)]);
    for(const selector of targets){for(const [key,value]of Object.entries(expected[selector]||{})){const other=actual[selector]?.[key];if(typeof value==='number'?Math.abs(value-other)>.75:value!==other)differences.push({width,theme,selector,key,expected:value,actual:other})}}
    fs.writeFileSync(path.join(out,'differences.json'),JSON.stringify(differences,null,2));
    const overflow=await live.evaluate(()=>({scroll:document.documentElement.scrollWidth,width:innerWidth,elements:[...document.querySelectorAll('#wiit-dashboard *')].filter(e=>!e.closest('.sidebar')&&e.getBoundingClientRect().right>innerWidth+1).map(e=>({tag:e.tagName,cls:e.className,right:e.getBoundingClientRect().right})).slice(0,15)}));
    assert.equal(overflow.scroll>overflow.width,false,`${width}/${theme}: horizontal overflow ${JSON.stringify(overflow)}`);
    assert.equal(await live.locator('img').evaluateAll(items=>items.every(i=>i.complete&&i.naturalWidth>0)),true,'All reference artwork must load');
    await live.screenshot({path:path.join(out,`live-${width}-${theme}.png`),fullPage:true});
    if(width===1440||width===390)await ref.screenshot({path:path.join(out,`reference-${width}-${theme}.png`),fullPage:true});
    checks.push(`${width}/${theme}: complete artwork, no page overflow, reference geometry/colors measured`);
   }
  }
  fs.writeFileSync(path.join(out,'differences.json'),JSON.stringify(differences,null,2));
  await live.setViewportSize({width:1440,height:1000});await live.goto('https://dashboard.test/dashboard');
  await live.locator('#sidebar-toggle').click();await live.waitForTimeout(300);assert.equal(await live.locator('#sidebar').evaluate(e=>e.inert),true);await live.locator('#mobile-menu').click();assert.equal(await live.locator('#sidebar').evaluate(e=>e.inert),false);
  await live.locator('[data-action="add-dish"]').click();await live.getByRole('dialog').waitFor();await live.locator('#workspace-dish-name').fill('Live test dish');await live.locator('#workspace-dish-price').fill('250');await live.getByRole('button',{name:'Save dish',exact:true}).click();await live.getByRole('dialog').waitFor({state:'hidden'});
  assert.equal(requests.at(-1).method,'POST');assert.equal(requests.at(-1).body.name,'Live test dish');assert.equal(requests.at(-1).body.price,250);
  await live.locator(`[data-edit="${liveDish.id}"]`).click();assert.equal(await live.locator('#workspace-dish-name').inputValue(),liveDish.name);await live.locator('#workspace-dish-name').fill('Edited live dish');failSave=true;await live.getByRole('button',{name:'Save dish',exact:true}).click();await live.getByRole('alert').filter({hasText:'This service is disabled'}).waitFor();assert.equal(await live.getByRole('dialog').evaluate(e=>e.open),true);failSave=false;await live.getByRole('button',{name:'Save dish',exact:true}).click();await live.getByRole('dialog').waitFor({state:'hidden'});assert.equal(requests.at(-1).method,'PATCH');assert.equal(requests.at(-1).body.id,liveDish.id);
  await live.getByRole('button',{name:'Preview Green Bistro',exact:true}).click();await live.getByRole('button',{name:'Use this design'}).click();await live.getByRole('dialog').waitFor({state:'hidden'});assert.deepEqual(requests.at(-1).body,{section:'template',template:'B'});
  await live.locator('#theme-toggle').click();await live.waitForTimeout(1200);assert.equal(await live.evaluate(()=>localStorage.getItem('qrmenu-theme')),'dark');await live.reload();assert.equal(await live.evaluate(()=>document.documentElement.dataset.theme),'dark');
  await live.setViewportSize({width:390,height:844});await live.locator('#mobile-menu').click();assert.equal(await live.locator('#sidebar').evaluate(e=>e.inert),false);await live.keyboard.press('Escape');assert.equal(await live.locator('#sidebar').evaluate(e=>e.inert),true);await live.locator('#mobile-menu').click();await live.locator('.sidebar [data-view="orders"]').click();await live.waitForURL('**/dashboard/orders');assert.equal(await live.locator('#breadcrumb').textContent(),'Orders');assert.equal(await live.locator('.sidebar [aria-current="page"]').textContent(),'Orders1');
  checks.push('Desktop collapse, mobile drawer/Escape/navigation, real dish POST/PATCH payloads, denied writes stay open, template API, ink theme/persistence.');
  for(const route of ['/dashboard/menu','/dashboard/menu?tab=ingredients','/dashboard/orders','/dashboard/billing','/dashboard/templates'])for(const width of [1440,390]){
   await live.setViewportSize({width,height:1000});await live.goto('https://dashboard.test'+route);await live.locator('#wiit-dashboard').waitFor();await live.waitForTimeout(350);
   assert.equal(await live.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`${route}/${width} overflow`);
   await live.screenshot({path:path.join(out,`tool-${route.replace('/dashboard/','').replace('?tab=','-')}-${width}.png`),fullPage:true});
   checks.push(`${route}/${width}: existing tool renders inside approved navigation without overflow`);
  }
  await live.goto('https://dashboard.test/dashboard/menu');await live.getByRole('searchbox').count();await live.getByRole('textbox',{name:'Search dishes'}).fill('Paneer');assert.equal(await live.locator('tbody tr').count(),1);
  await live.getByRole('button',{name:'Hide Paneer Tikka',exact:true}).click();await live.getByRole('button',{name:'Show Paneer Tikka',exact:true}).waitFor();assert.equal(requests.at(-1).body.isAvailable,false);
  await live.getByRole('button',{name:'Edit Paneer Tikka',exact:true}).click();assert.equal(await live.locator('#workspace-dish-name').inputValue(),'Paneer Tikka');await live.keyboard.press('Escape');
  await live.locator('.workspace-more>summary').click();assert.equal(await live.locator('.workspace-more').getAttribute('open'),'');await live.getByRole('button',{name:'CSV template',exact:true}).waitFor();
  await live.goto('https://dashboard.test/dashboard/menu?tab=ingredients');await live.getByRole('button',{name:'Update stock for Paneer',exact:true}).click();await live.locator('#workspace-stock-quantity').fill('5.25');await live.getByRole('dialog').getByRole('button',{name:'Update stock',exact:true}).click();await live.getByRole('dialog').waitFor({state:'hidden'});assert.equal(requests.at(-1).path,'/api/inventory/ingredients');assert.equal(requests.at(-1).body.quantity,'5.25');
  await live.goto('https://dashboard.test/dashboard/templates');await live.getByRole('button',{name:'Preview Italian',exact:true}).click();assert.equal(await live.getByRole('link',{name:'Customize design',exact:true}).getAttribute('href'),'/dashboard/templates/C/edit');await live.keyboard.press('Escape');
  checks.push('Menu search, availability API, table-to-editor dialog, retained CSV/category tools, inventory PATCH, template customization link.');
  assert.deepEqual(errors,[],'No browser exceptions');
  fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({checks,differences,requests,errors},null,2));
  console.log(JSON.stringify({checks:checks.length,differences:differences.length,firstDifferences:differences.slice(0,20),errors},null,2));
  assert.equal(differences.length,0,'Reference style/geometry mismatches. See artifacts/dashboard-reference-qa/differences.json');
 }finally{await browser.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1});
