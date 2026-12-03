const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs')
const appURL=process.env.WIIT_APP_URL||'http://127.0.0.1:3000'
;(async()=>{
  const browser=await chromium.launch({channel:'chrome'})
  try{
    const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage(),errors=[],sent=[]
    page.on('pageerror',e=>errors.push(e.message))
    let current=null,mode='success',auth=200,checkoutCalls=0,verifyCalls=0
    await context.addInitScript(()=>{
      window.__checkoutOpens=[]
      window.Razorpay=class{
        constructor(options){this.options=options;this.handlers={}}
        on(name,fn){this.handlers[name]=fn}
        close(){document.querySelector('#test-provider')?.remove()}
        open(){
          window.__checkoutOpens.push({key:this.options.key,subscription:this.options.subscription_id,nativeDialogOpen:document.querySelector('#plan-dialog').open})
          const el=document.createElement('section');el.id='test-provider';el.setAttribute('role','dialog');el.setAttribute('aria-label','Test payment checkout')
          el.style.cssText='position:fixed;inset:20%;z-index:99999;background:white;color:black;padding:30px'
          for(const [label,action] of [['Complete test payment',()=>{this.close();this.options.handler({razorpay_payment_id:'pay_Test',razorpay_subscription_id:this.options.subscription_id,razorpay_signature:'fixture-signature'})}],['Dismiss test payment',()=>{this.close();this.options.modal.ondismiss()}],['Fail test payment',()=>{this.close();this.handlers['payment.failed']()}]]){
            const button=document.createElement('button');button.textContent=label;button.onclick=action;button.style.cssText='display:block;margin:20px;padding:12px';el.append(button)
          }
          document.body.append(el)
        }
      }
    })
    await context.route('**/api/subscriptions{,/**}',async route=>{
      const req=route.request(),path=new URL(req.url()).pathname,body=req.method()==='POST'?req.postDataJSON():null
      sent.push({path,body})
      let code=auth,data={error:auth===401?'You must be signed in.':'Set up your restaurant first.'}
      if(auth===200){
        if(path.endsWith('/checkout')){
          checkoutCalls++;await new Promise(r=>setTimeout(r,180))
          if(mode==='rate') {code=429;data={error:'Too many checkout requests.'}}
          else if(mode==='unconfigured'){code=503;data={error:'Plan payments are not configured yet. Please contact the WIIT team.'}}
          else{code=200;data={keyId:'rzp_test_browser',subscriptionId:'sub_Test',plan:body.plan,name:'WIIT',description:'Test subscription'}}
        }else if(path.endsWith('/verify')){
          verifyCalls++
          current=mode==='pending'?null:{id:'record',plan:'premium',status:'active',active:true,paidUntil:'2027-01-03T00:00:00Z',renewalCancelled:false}
          code=mode==='pending'?202:200;data={confirmed:!!current,subscription:current,message:current?'Your plan is active.':'Payment is awaiting confirmation.'}
        }else if(path.endsWith('/cancel')){current={...current,renewalCancelled:true};code=200;data={subscription:current,message:'Renewal cancelled. Your paid access continues until the end of the paid period.'}}
        else{code=200;data={subscription:current}}
      }
      await route.fulfill({status:code,contentType:'application/json',headers:code===429?{'Retry-After':'45'}:{},body:JSON.stringify(data)})
    })
    async function open(plan='premium'){
      await page.goto(appURL+'/plans?plan='+plan)
      await page.waitForSelector('#wiit-pricing-page[data-enhanced=true]')
      await page.waitForFunction(()=>document.querySelector('#plan-dialog').open)
      await page.waitForTimeout(100)
    }
    await open()
    assert.equal(await page.locator('#dialog-description').innerText(),await page.locator('[data-pricing-content]').getAttribute('data-premium-services'),'Plan review must show current configured services')
    // Published admin prices can differ from fresh-install defaults; checkout must honor the displayed catalog.
    const premium=await page.locator('#wiit-pricing-page').evaluate(el=>({monthly:Number(el.dataset.premiumMonthly),setup:Number(el.dataset.premiumSetup)}))
    const money=paise=>'₹'+new Intl.NumberFormat('en-IN',{maximumFractionDigits:2}).format(paise/100)
    const terms=await page.locator('.checkout-terms').innerText()
    assert.ok(terms.includes(money(premium.monthly+premium.setup)+' today'),terms)
    assert.ok(terms.includes('Then '+money(premium.monthly)+'/month'),terms)
    assert.equal(await page.locator('.plan-premium .price-followup').innerText(),'Then '+money(premium.monthly)+' / month from month two.')
    console.log('Published Premium catalog: '+money(premium.monthly+premium.setup)+' initially; '+money(premium.monthly)+'/month thereafter.')
    assert.equal(checkoutCalls,0,'Query parameter must only open a review, never start a charge')
    await page.locator('#plan-checkout-start').click()
    await page.locator('#plan-checkout-start').evaluate(el=>el.click())
    await page.getByRole('button',{name:'Complete test payment',exact:true}).waitFor()
    assert.equal(checkoutCalls,1,'Double clicks cannot open two checkouts')
    assert.deepEqual(sent.find(s=>s.path.endsWith('/checkout')).body,{plan:'premium'})
    assert.equal(await page.evaluate(()=>window.__checkoutOpens[0].nativeDialogOpen),false)
    await page.getByRole('button',{name:'Complete test payment',exact:true}).click()
    await page.getByRole('button',{name:'Go to dashboard',exact:true}).waitFor()
    assert.equal(verifyCalls,1)
    assert.match(await page.locator('#plan-checkout-status').innerText(),/active/)
    await page.getByRole('button',{name:'Cancel renewal',exact:true}).click()
    assert.equal(sent.filter(s=>s.path.endsWith('/cancel')).length,0)
    await page.getByRole('button',{name:'Confirm cancellation of renewal',exact:true}).click()
    await page.waitForFunction(()=>document.querySelector('#plan-checkout-status').textContent.includes('Renewal cancelled'))
    current=null;mode='pending';await open('standard')
    await page.locator('#plan-checkout-start').click();await page.getByRole('button',{name:'Complete test payment',exact:true}).click()
    await page.getByRole('button',{name:'Check payment status',exact:true}).waitFor()
    current={id:'record',plan:'standard',status:'active',active:true,paidUntil:'2027-01-03T00:00:00Z',renewalCancelled:false}
    await page.getByRole('button',{name:'Check payment status',exact:true}).click()
    await page.getByRole('button',{name:'Go to dashboard',exact:true}).waitFor()
    current=null;mode='success';await open('standard')
    await page.locator('#plan-checkout-start').click();await page.getByRole('button',{name:'Dismiss test payment',exact:true}).click()
    await page.getByRole('button',{name:'Continue with Standard',exact:true}).waitFor()
    assert.match(await page.locator('#plan-checkout-status').innerText(),/Checkout closed/)
    await page.locator('#plan-checkout-start').click();await page.getByRole('button',{name:'Fail test payment',exact:true}).click()
    await page.getByRole('button',{name:'Continue with Standard',exact:true}).waitFor()
    assert.match(await page.locator('#plan-checkout-status').innerText(),/did not complete/)
    mode='rate';await page.locator('#plan-checkout-start').click()
    await page.waitForFunction(()=>document.querySelector('#plan-checkout-status').textContent.includes('45 seconds'))
    mode='unconfigured';await page.locator('#plan-checkout-start').click()
    await page.waitForFunction(()=>document.querySelector('#plan-checkout-status').textContent.includes('not configured'))
    await page.setViewportSize({width:390,height:844});await page.evaluate(()=>document.documentElement.dataset.theme='dark')
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false)
    const bounds=await page.locator('#plan-dialog').boundingBox();assert.ok(bounds.width<=390)
    fs.mkdirSync('artifacts/subscriptions-qa',{recursive:true})
    await page.screenshot({path:'artifacts/subscriptions-qa/mobile-dialog.png'})
    mode='success';auth=401;await open('premium');await page.locator('#plan-checkout-start').click()
    await page.waitForURL('**/login?next=*')
    assert.equal(new URL(page.url()).searchParams.get('next'),'/plans?plan=premium')
    auth=200;await open('free');assert.equal(await page.locator('#plan-checkout-start').innerText(),'Get started free')
    assert.deepEqual(errors,[])
    console.log('PASS plan review, explicit consent, duplicate clicks, hosted checkout visibility, verification, pending recovery, cancellation, failure/dismissal, Retry-After, configuration errors, mobile dark mode and login return path. No real payment or OTP sent.')
  }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1})
