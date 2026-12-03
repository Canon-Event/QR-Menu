const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const url=process.env.WIIT_APP_URL||'http://127.0.0.1:3000';
const shots=path.resolve(__dirname,'../artifacts/live-home-qa');

(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const page=await browser.newPage({reducedMotion:'reduce'}),errors=[];
    page.setDefaultTimeout(10000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(url);
    await page.waitForFunction(()=>typeof window.wiitNativePhone==='object');
    await page.evaluate(()=>document.fonts.ready);
    for(const [width,height] of [[1920,1080],[1440,900],[1366,768],[1024,900],[390,844],[320,740]]){
      await page.setViewportSize({width,height});
      for(const theme of ['light','dark']){
        await page.evaluate(theme=>{if(document.documentElement.dataset.theme!==theme)document.querySelector('#hero-theme-toggle').click();document.querySelector('#reset-demo').click();},theme);
        await page.locator('#phone-feature-select').selectOption('menus');
        await page.locator('#tab-breads').click();
        await page.locator('#cart-add-naan').click();
        await page.locator('#pocket-tab-breads').click();
        await page.waitForFunction(()=>document.querySelector('#pocket-review-order .ios-order-total').textContent.includes('60'));
        const hero=await page.evaluate(()=>{
          const h=document.querySelector('#hospitality').getBoundingClientRect(),a=document.querySelector('.hospitality-art').getBoundingClientRect(),f=document.querySelector('.hospitality-foot').getBoundingClientRect();
          return {art:a.bottom<=h.bottom-12,caption:f.top>=a.bottom+12&&f.bottom<=h.bottom-12};
        });
        assert.deepEqual(hero,{art:true,caption:true},width+'px hero caption stays inside its own section');
        for(const name of ['.demo-phone','.tour-native-phone']){
          const phone=page.locator(name);
          await phone.locator('.phone-viewport').evaluate(el=>el.scrollTop=el.scrollHeight);
          const spacing=await phone.evaluate(el=>{
            const screen=el.querySelector('.phone-glass'),v=el.querySelector('.phone-viewport').getBoundingClientRect(),dock=el.querySelector('.ios-order-dock').getBoundingClientRect(),clear=el.querySelector('.clear-order').getBoundingClientRect(),bar=el.querySelector('.order-bar').getBoundingClientRect();
            const scale=el.getBoundingClientRect().width/415;
            const cards=[...el.querySelectorAll('.guest-item')].map(e=>e.getBoundingClientRect()).filter(r=>r.height);
            const last=cards.at(-1),review=el.querySelector('.order-button,#review-order,.ios-review-order').getBoundingClientRect();
            return {screen:[screen.offsetWidth,screen.offsetHeight],safe:v.bottom<=dock.top-10*scale,last:last.bottom<=v.bottom-12*scale,center:Math.abs((clear.left+clear.right)-(bar.left+bar.right))<2,compact:clear.top-review.bottom<2};
          });
          assert.deepEqual(spacing,{screen:[393,852],safe:true,last:true,center:true,compact:true},width+'px '+theme+' '+name+' menu/dock spacing');
          if([1440,390].includes(width))await phone.screenshot({path:path.join(shots,'spacing-'+name.slice(1)+'-'+theme+'-'+width+'.png'),style:'header.nav{visibility:hidden}',animations:'disabled'});
        }
        await page.locator('#phone-feature-select').selectOption('pos');
        const bill=await page.locator('.tour-native-phone').evaluate(el=>{
          const scale=el.getBoundingClientRect().width/415;
          return [...el.querySelectorAll('.tour-phone-bill-line')].map(row=>{
            const name=row.querySelector('[data-tour-dish-name]').getBoundingClientRect(),unit=row.querySelector('[data-tour-dish-unit]').getBoundingClientRect(),amount=row.querySelector('[data-tour-dish-amount]').getBoundingClientRect(),step=row.querySelector('.tour-phone-stepper').getBoundingClientRect(),bounds=row.getBoundingClientRect();
            return {aligned:Math.abs(name.top-amount.top)<1,unitBelow:unit.top>=name.bottom+3*scale,stepBelow:step.top>=unit.bottom+10*scale,padded:step.bottom<=bounds.bottom-14*scale};
          });
        });
        assert.deepEqual(bill,[{aligned:true,unitBelow:true,stepBelow:true,padded:true},{aligned:true,unitBelow:true,stepBelow:true,padded:true}],width+'px '+theme+' bill rows do not overlap');
        if([1440,390].includes(width))await page.locator('.tour-native-phone').screenshot({path:path.join(shots,'spacing-bill-'+theme+'-'+width+'.png'),style:'header.nav{visibility:hidden}',animations:'disabled'});
        await page.evaluate(()=>document.querySelector('#clear-order').click());
        await page.waitForFunction(()=>document.querySelector('#pocket-review-order').disabled);
        for(const name of ['.demo-phone','.tour-native-phone'])assert.equal(await page.locator(name+' .order-meta').isVisible(),false,'No empty row below an empty cart');
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
      }
      console.log('PASS '+width+'px hero boundary, both phones, cart spacing and bill alignment in both themes.');
    }
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
