// Actual React component and QR encoder; isolated HTTP fixtures, no live writes.
const fs=require('node:fs'),path=require('node:path'),ts=require('typescript'),assert=require('node:assert/strict')
const {chromium}=require('playwright'),QR=require('qrcode')
async function main(){
 const out='artifacts/nfc-browser';fs.mkdirSync(out,{recursive:true})
 const compile=file=>ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText
 const runtime=`const modules={signs:(module,exports)=>{${compile('lib/signs.ts')}},ui:(module,exports,require)=>{${compile('components/dashboard/SignsManager.tsx')}}};function require(n){if(n==='react')return React;if(n==='react/jsx-runtime')return {Fragment:React.Fragment,jsx:(t,p,k)=>React.createElement(t,{...p,key:k}),jsxs:(t,p,k)=>React.createElement(t,{...p,key:k})};if(n==='qrcode')return {toDataURL:(u,o)=>window.encodeQr(u,o,'png'),toString:(u,o)=>window.encodeQr(u,o,'svg')};if(n==='@/lib/signs'){let m={exports:{}};modules.signs(m,m.exports);return m.exports;}throw Error(n)}let m={exports:{}};modules.ui(m,m.exports,require);ReactDOM.createRoot(document.getElementById('app')).render(React.createElement(m.exports.default));`
 const react=fs.readFileSync(path.join(path.dirname(require.resolve('react/package.json')),'umd/react.development.js'),'utf8'),dom=fs.readFileSync(path.join(path.dirname(require.resolve('react-dom/package.json')),'umd/react-dom.development.js'),'utf8')
 const css=['app/globals.css','app/menu-modes.css','app/dashboard/dashboard-reference.css','app/dashboard/dashboard-live.css','app/dashboard/signs/signs.css'].map(f=>fs.readFileSync(f,'utf8').replace(/@import[^;]+;/g,'')).join('\n')
 const browser=await chromium.launch({channel:'chrome',headless:true});try{
 const context=await browser.newContext({permissions:['clipboard-read','clipboard-write']});const page=await context.newPage(),errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
 await page.exposeFunction('encodeQr',(u,o,type)=>type==='png'?QR.toDataURL(u,o):QR.toString(u,o))
 let rows=[],writes=0
 const make=(id,table)=>({id,table_id:table,table_name:table?'Table 1':null,label:table?'Table 1':'Entrance / counter',public_code:table?'tableCODE1':'entryCODE1',status:'unprogrammed',tested_ios:false,tested_android:false,last_tested_at:null})
 await context.route('**/*',async route=>{
 const u=new URL(route.request().url());if(u.hostname!=='menu.test')return route.abort()
 if(u.pathname==='/api/signs'){
  if(route.request().method()==='POST'){const {action,data}=route.request().postDataJSON();writes++
   if(action==='bulk'&&!rows.length)rows=[make('one','table'),make('two',null)]
   if(action==='update'){const s=rows.find(s=>s.id===data.id);Object.assign(s,data);if(data.tested_ios||data.tested_android)s.last_tested_at=new Date().toISOString();if(s.status!=='disabled'&&s.tested_ios&&s.tested_android)s.status='tested'}
   if(action==='regenerate'){const s=rows.find(s=>s.id===data.id);Object.assign(s,{public_code:'newCODE123',status:'unprogrammed',tested_ios:false,tested_android:false,last_tested_at:null})}
  }return route.fulfill({json:{signs:rows,baseUrl:'https://menu.test'}})
 }
 return route.fulfill({contentType:'text/html',body:`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><body><div id="wiit-dashboard"><div class="live-route" style="padding:24px"><main class="settings-page"><h1>Signs &amp; NFC</h1><div id="app"></div></main></div></div><script>${react}</script><script>${dom}</script><script>${runtime}</script></body></html>`})
 })
 await page.goto('https://menu.test/dashboard/signs')
 await page.getByRole('button',{name:'Create missing table and general signs'}).click()
 await page.locator('.sign-row img').first().waitFor();assert.equal(await page.locator('.sign-row').count(),2)
 await page.getByRole('button',{name:'Create missing table and general signs'}).click();assert.equal(await page.locator('.sign-row').count(),2)
 const row=page.locator('.sign-row').first();await row.getByRole('button',{name:'Copy NFC link'}).click();assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'https://menu.test/s/tableCODE1?src=nfc')
 await row.getByRole('button',{name:'Mark programmed',exact:true}).click();await row.getByLabel('Tested on iOS').click();await page.getByText('1 of 2 tested on iOS').waitFor();await row.getByLabel('Tested on Android').click();await page.getByText('1 of 2 tested on Android').waitFor()
 const png=await row.getByRole('link',{name:'Download PNG'}).getAttribute('href');assert.ok(png.startsWith('data:image/png'))
 const svgWait=page.waitForEvent('download');await row.getByRole('button',{name:'Download SVG'}).click();const svg=await svgWait;await svg.saveAs(`${out}/sign.svg`)
 const csvWait=page.waitForEvent('download');await page.getByRole('button',{name:'Export CSV'}).click();const csv=await csvWait;await csv.saveAs(`${out}/signs.csv`);assert.ok(fs.readFileSync(`${out}/signs.csv`,'utf8').includes('?src=nfc'))
 page.once('dialog',d=>d.dismiss());const before=writes;await row.getByRole('button',{name:'Regenerate code'}).click();assert.equal(writes,before)
 page.once('dialog',d=>d.accept());await row.getByRole('button',{name:'Regenerate code'}).click();await row.getByText('https://menu.test/s/newCODE123?src=nfc',{exact:true}).waitFor()
 for(const width of [1440,390]){await page.setViewportSize({width,height:950});await page.screenshot({path:`${out}/${width}.png`,fullPage:true});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no horizontal overflow')}
 assert.deepEqual(errors,[]);console.log('NFC browser checks passed: setup, clipboard, tests, PNG/SVG/CSV, regeneration confirmation, desktop/mobile.')
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
