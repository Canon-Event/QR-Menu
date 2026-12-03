const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const url=process.env.WIIT_APP_URL||'http://127.0.0.1:3000';

(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'}),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(url);
    await page.waitForFunction(()=>typeof window.wiitNativePhone==='object');
    await page.locator('#phone-feature-select').selectOption('loyalty');
    const card=page.locator('.tour-reward-card'),stamps=card.locator('#tour-phone-stamps>span');
    assert.equal(await stamps.count(),5);
    assert.equal(await card.locator('.reward-stamp-seal svg.lucide').count(),5);
    assert.equal(await card.locator('.reward-goal svg.lucide-gift').count(),1);
    assert.equal(await card.locator('.reward-card-emblem svg.lucide').count(),1);
    for(const [width,height] of [[1440,900],[1024,900],[390,844],[320,740]]){
      await page.setViewportSize({width,height});
      for(const theme of ['light','dark']){
        await page.evaluate(theme=>{if(document.documentElement.dataset.theme!==theme)document.querySelector('#hero-theme-toggle').click();document.querySelector('#reset-stamps').click();},theme);
        await page.waitForFunction(()=>document.querySelectorAll('#tour-phone-stamps>span.collected').length===3);
        const bounds=await card.evaluate(el=>{
          const r=el.getBoundingClientRect();
          const seals=[...el.querySelectorAll('.reward-stamp-seal')].map(e=>e.getBoundingClientRect());
          const footer=el.querySelector('.tour-reward-foot').getBoundingClientRect();
          return {overflow:el.scrollWidth>el.clientWidth,inside:seals.every(s=>s.left>=r.left&&s.right<=r.right),separate:seals.every((s,i)=>!i||s.left>=seals[i-1].right+2),footer:footer.top>Math.max(...seals.map(s=>s.bottom))+10};
        });
        assert.deepEqual(bounds,{overflow:false,inside:true,separate:true,footer:true},width+'px '+theme+' reward layout');
        await page.locator('[data-tour-action=stamp]').click();
        await page.waitForFunction(()=>document.querySelectorAll('#tour-phone-stamps>span.collected').length===4);
        await page.locator('[data-tour-action=stamp]').click();
        await page.waitForFunction(()=>document.querySelector('.tour-reward-card').dataset.rewardReady==='true');
        assert.equal(await card.locator('.collected').count(),5);
        assert.equal(await page.locator('[data-tour-action=stamp]').isDisabled(),true);
        assert.equal(await card.locator('#tour-reward-progress').innerText(),'Your reward is ready.');
        assert.equal(await card.locator('.reward-card-perk>b').innerText(),'Your dessert is waiting.');
        assert.equal(await page.evaluate(()=>window.wiitPreviewState().stamps),5);
        assert.equal(await card.evaluate(el=>el.getAnimations({subtree:true}).filter(a=>a.playState==='running').length),0,'Reduced motion has no stamping animation');
        await page.locator('[data-tour-action=reset-stamps]').click();
        await page.waitForFunction(()=>document.querySelectorAll('#tour-phone-stamps>span.collected').length===3);
        assert.equal(await card.getAttribute('data-reward-ready'),'false');
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
      }
    }
    await page.setViewportSize({width:1440,height:900});
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.evaluate(()=>{const picker=document.querySelector('#phone-feature-select');picker.value='loyalty';picker.dispatchEvent(new Event('change',{bubbles:true}));});
    await page.locator('[data-tour-action=stamp]').click();
    await page.waitForFunction(()=>document.querySelectorAll('#tour-phone-stamps>span.collected').length===4);
    assert.ok(await stamps.nth(3).locator('.reward-stamp-seal').evaluate(el=>el.getAnimations().some(a=>a.playState==='running')),'The newly earned stamp animates');
    await page.waitForTimeout(500);
    assert.equal(await card.evaluate(el=>el.getAnimations({subtree:true}).filter(a=>a.playState==='running').length),0,'Stamping is a one-shot animation');
    for(const theme of ['light','dark']){
      await page.evaluate(theme=>{if(document.documentElement.dataset.theme!==theme)document.querySelector('#hero-theme-toggle').click();},theme);
      await card.screenshot({path:path.resolve(__dirname,'../artifacts/live-home-qa/loyalty-final-'+theme+'.png'),style:'header.nav{visibility:hidden}',animations:'disabled'});
    }
    assert.deepEqual(errors,[]);
    console.log('PASS Lucide stamps, gift goal, both themes, four widths, shared progress, reward completion, reset, one-shot stamping and reduced motion.');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
