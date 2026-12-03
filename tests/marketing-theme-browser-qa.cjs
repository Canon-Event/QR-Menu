const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');

const appURL=process.env.WIIT_APP_URL||'http://127.0.0.1:3000';
const output='artifacts/marketing-theme-qa';
const selectors=['header.nav','.logo','.nav-action','#hero-theme-toggle','#nav-menu-toggle'];
const snapshot=page=>page.evaluate(selectors=>Object.fromEntries(selectors.map(selector=>{
  const el=document.querySelector(selector),r=el.getBoundingClientRect(),s=getComputedStyle(el);
  return [selector,{box:[r.x,r.y,r.width,r.height],font:[s.fontSize,s.fontWeight,s.lineHeight,s.letterSpacing],background:s.backgroundColor,color:s.color,radius:s.borderRadius,padding:s.padding,display:s.display}];
})),selectors);

(async()=>{
  fs.mkdirSync(output,{recursive:true});
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const context=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});
    const errors=[];
    context.on('page',page=>page.on('pageerror',e=>errors.push(e.message)));
    const pages=[];
    for(const path of ['/','/plans','/contact']){
      const page=await context.newPage();
      await page.goto(appURL+path);
      await page.evaluate(()=>document.fonts.ready);
      if(path==='/')await page.waitForFunction(()=>typeof window.wiitNativePhone==='object');
      if(path==='/plans')await page.waitForSelector('#wiit-pricing-page[data-enhanced=true]');
      pages.push(page);
    }
    for(const theme of ['light','dark']){
      await pages[0].evaluate(theme=>{if(document.documentElement.dataset.theme!==theme)document.querySelector('#hero-theme-toggle').click()},theme);
      for(const page of pages)await page.waitForFunction(theme=>document.documentElement.dataset.theme===theme,theme);
      for(const [width,height] of [[1440,900],[1024,900],[820,1180],[768,1024],[390,844],[320,740]]){
        const states=[];
        for(const page of pages){
          await page.bringToFront();
          await page.setViewportSize({width,height});
          await page.mouse.move(0,height-10);
          await page.evaluate(()=>{document.activeElement.blur();scrollTo({top:0,behavior:'instant'})});
          await page.waitForTimeout(60);
          const toggle=page.locator('#hero-theme-toggle');
          await page.waitForFunction(theme=>document.querySelector('#hero-theme-toggle').getAttribute('aria-pressed')===String(theme==='dark'),theme);
          assert.equal(await toggle.getAttribute('aria-label'),theme==='dark'?'Switch to light mode':'Switch to dark mode');
          assert.equal(await toggle.locator(theme==='dark'?'.lucide-sun':'.lucide-moon').isVisible(),true);
          assert.equal(await toggle.locator(theme==='dark'?'.lucide-moon':'.lucide-sun').isVisible(),false);
          assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
          states.push(await snapshot(page));
        }
        for(const actual of states.slice(1))for(const selector of selectors){
          const a=actual[selector],b=states[0][selector];
          assert.ok(a.box.every((v,i)=>Math.abs(v-b.box[i])<.65),theme+' '+width+'px '+selector+' matches Home geometry');
          for(const key of ['font','background','color','radius','padding','display'])assert.deepEqual(a[key],b[key],theme+' '+width+'px '+selector+' '+key);
        }
      }
    }
    for(const [index,path] of [[1,'plans'],[2,'contact']]){
      const page=pages[index];
      await page.bringToFront();
      for(const width of [390,320]){
        await page.setViewportSize({width,height:844});
        await page.locator('#nav-menu-toggle').click();
        assert.equal(await page.locator('#site-navigation').evaluate(el=>el.inert),false);
        assert.equal(await page.locator('#site-navigation a[href="/contact"]').isVisible(),true);
        await page.locator('#hero-theme-toggle').click();
        assert.equal(await page.locator('#hero-theme-toggle').getAttribute('aria-pressed'),'false');
        await page.locator('#hero-theme-toggle').click();
        await page.keyboard.press('Escape');
        assert.equal(await page.locator('#nav-menu-toggle').getAttribute('aria-expanded'),'false');
        assert.equal(await page.locator('#site-navigation').evaluate(el=>el.inert),true);
      }
      await page.setViewportSize({width:1440,height:900});
      await page.reload();
      await page.waitForFunction(()=>document.querySelector('#hero-theme-toggle').getAttribute('aria-pressed')==='true');
      assert.equal(await page.locator('#wiit-'+(index===1?'pricing':'contact')+'-page').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(12, 21, 35)');
      if(index===1){
        await page.locator('[data-choose=standard]').click();
        assert.equal(await page.locator('#plan-dialog').evaluate(el=>el.open),true);
        assert.equal(await page.locator('#plan-dialog').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(20, 34, 54)');
        await page.keyboard.press('Escape');
      }else{
        await page.locator('#send-message').click();
        assert.equal(await page.locator('[aria-invalid=true]').count(),4);
        assert.equal(await page.locator('#name-error').evaluate(el=>getComputedStyle(el).color),'rgb(255, 190, 203)');
      }
      await page.evaluate(()=>{document.activeElement.blur();scrollTo({top:1100,behavior:'instant'})});
      await page.mouse.move(0,850);
      await page.waitForFunction(()=>document.querySelector('.nav').dataset.compact==='true');
      assert.equal(await page.locator('#hero-theme-toggle').isVisible(),true,'Theme button remains visible in compact '+path+' header');
      await page.locator('header.nav').hover();
      await page.waitForFunction(()=>document.querySelector('.nav').dataset.compact==='false');
      await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));
      await page.addStyleTag({content:'nextjs-portal{display:none!important}'});
      await page.screenshot({path:output+'/'+path+'-dark-desktop.png',fullPage:true});
      await page.setViewportSize({width:390,height:844});
      await page.screenshot({path:output+'/'+path+'-dark-mobile.png'});
    }
    // Client navigation, full navigation and reload all keep the same preference.
    const page=pages[2];
    await page.setViewportSize({width:1440,height:900});
    await page.locator('#site-navigation a[href="/plans"]').click();
    await page.waitForSelector('#wiit-pricing-page[data-enhanced=true]');
    assert.equal(await page.locator('#hero-theme-toggle').getAttribute('aria-pressed'),'true');
    await page.locator('.logo').click();
    await page.waitForFunction(()=>typeof window.wiitNativePhone==='object');
    assert.equal(await page.locator('#hero-theme-toggle').getAttribute('aria-pressed'),'true');
    await page.locator('#hero-theme-toggle').click();
    await page.locator('#site-navigation a[href="/contact"]').click();
    await page.waitForSelector('#wiit-contact-page');
    await page.waitForFunction(()=>document.querySelector('#hero-theme-toggle').getAttribute('aria-pressed')==='false');
    await page.reload();
    await page.waitForFunction(()=>document.querySelector('#hero-theme-toggle').getAttribute('aria-pressed')==='false');
    assert.deepEqual(errors,[]);
    console.log('PASS identical Home/Pricing/Contact headers at six widths in both themes; visible Lucide controls, mobile menus, compact headers, dark form/dialog and saved theme across tabs, navigation and reload.');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
