const {chromium}=require('playwright');
const assert=require('node:assert/strict');

(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const context=await browser.newContext({viewport:{width:1440,height:900}});
    const page=await context.newPage(),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(process.env.WIIT_APP_URL||'http://127.0.0.1:3000');
    await page.waitForFunction(()=>typeof window.wiitNativePhone==='object');
    await page.evaluate(()=>document.fonts.ready);
    const header=page.locator('header.nav'),nav=page.locator('#site-navigation');
    for(const theme of ['light','dark']){
      await page.evaluate(theme=>{if(document.documentElement.dataset.theme!==theme)document.querySelector('#hero-theme-toggle').click();document.activeElement.blur();scrollTo({top:1100,behavior:'instant'});},theme);
      await page.mouse.move(0,500);
      await page.waitForFunction(()=>document.querySelector('header.nav').dataset.compact==='true');
      await page.waitForTimeout(550);
      const initial=await header.boundingBox();
      assert.ok(initial.width<=701);
      assert.equal(await nav.evaluate(e=>e.inert),true);
      // Sample painted frames from the actual pointer-triggered expansion.
      await header.evaluate(el=>{
        window.__headerFrames=[];
        el.addEventListener('pointerenter',()=>{
          const start=performance.now();
          const sample=()=>{const nav=el.querySelector('.nav-links'),s=getComputedStyle(nav);window.__headerFrames.push({time:performance.now()-start,width:el.getBoundingClientRect().width,opacity:Number(s.opacity)});if(performance.now()-start<600)requestAnimationFrame(sample)};
          requestAnimationFrame(sample);
        },{once:true});
      });
      await page.mouse.move(initial.x+30,initial.y+25);
      await page.waitForTimeout(650);
      const frames=await page.evaluate(()=>window.__headerFrames);
      const early=frames.find(frame=>frame.time>=80);
      assert.ok(early.width>700&&early.width<900,'Header begins smoothly instead of jumping to almost full width');
      assert.ok(early.opacity<.8,'Links fade in after expansion starts');
      assert.ok(frames.some(f=>f.width>800&&f.width<1000),'Expansion includes intermediate widths');
      assert.ok((await header.boundingBox()).width>=1019);
      assert.equal(await nav.evaluate(e=>e.inert),false);
      assert.equal(await nav.evaluate(e=>getComputedStyle(e).opacity),'1');
      await page.mouse.move(0,500);
      await page.waitForTimeout(100);
      const closing=await header.boundingBox();
      assert.ok(closing.width>700&&closing.width<1020,'Closing also eases through intermediate widths');
      await page.waitForTimeout(500);
      assert.ok((await header.boundingBox()).width<=701);
    }
    await page.setViewportSize({width:390,height:844});
    await page.locator('#nav-menu-toggle').click();
    await page.waitForTimeout(60);
    const openingOpacity=await nav.evaluate(e=>Number(getComputedStyle(e).opacity));
    assert.ok(openingOpacity>0&&openingOpacity<1,'Mobile menu fades in');
    await page.waitForTimeout(350);
    assert.equal(await nav.evaluate(e=>e.inert),false);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(350);
    assert.equal(await nav.evaluate(e=>e.inert),true);
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.setViewportSize({width:1440,height:900});
    await page.mouse.move(0,500);
    await page.evaluate(()=>{document.activeElement.blur();scrollTo({top:1100,behavior:'instant'});});
    await page.waitForFunction(()=>document.querySelector('header.nav').dataset.compact==='true');
    assert.equal(await header.evaluate(e=>getComputedStyle(e).transitionDuration),'0s');
    // Pricing uses the current Home header design with a React-owned menu.
    const pricing=await page.context().newPage();
    pricing.on('pageerror',e=>errors.push(e.message));
    const appURL=process.env.WIIT_APP_URL||'http://127.0.0.1:3000';
    await pricing.goto(appURL+'/plans');
    await pricing.waitForSelector('#wiit-pricing-page[data-enhanced=true]');
    await pricing.emulateMedia({reducedMotion:'reduce'});
    await page.evaluate(()=>{if(document.documentElement.dataset.theme!=='light')document.querySelector('#hero-theme-toggle').click();document.activeElement.blur();});
    const headerSnapshot=p=>p.evaluate(()=>Object.fromEntries(['header.nav','.logo','.nav-links','.nav-links a','.nav-action'].map(selector=>{
      const e=document.querySelector(selector),r=e.getBoundingClientRect(),s=getComputedStyle(e);
      return [selector,{box:[r.x,r.y,r.width,r.height],font:[s.fontSize,s.fontWeight,s.lineHeight,s.letterSpacing],background:s.backgroundColor,color:s.color,radius:s.borderRadius,padding:s.padding}];
    })));
    for(const [width,height] of [[1440,900],[1024,900],[820,1180],[768,1024]]){
      await Promise.all([page.setViewportSize({width,height}),pricing.setViewportSize({width,height})]);
      for(const p of [page,pricing]){await p.bringToFront();await p.mouse.move(0,0);await p.evaluate(()=>{document.activeElement.blur();scrollTo({top:0,behavior:'instant'});});await p.waitForTimeout(80);}
      const actual=await headerSnapshot(pricing),expected=await headerSnapshot(page);
      for(const selector of Object.keys(expected)){
        assert.ok(actual[selector].box.every((v,i)=>Math.abs(v-expected[selector].box[i])<.65),width+'px shared '+selector+' geometry');
        for(const key of ['font','background','color','radius','padding'])assert.deepEqual(actual[selector][key],expected[selector][key],width+'px shared '+selector+' '+key);
      }
      assert.equal(await pricing.locator('#site-navigation a[href="/contact"]').isVisible(),true);
    }
    assert.equal(await pricing.locator('header.nav').count(),1);
    assert.equal(await pricing.locator('#site-navigation a[href="/plans"]').getAttribute('aria-current'),'page');
    await pricing.setViewportSize({width:1440,height:900});
    await pricing.emulateMedia({reducedMotion:'no-preference'});
    await pricing.mouse.move(0,500);
    await pricing.evaluate(()=>scrollTo({top:1100,behavior:'instant'}));
    await pricing.waitForFunction(()=>document.querySelector('header.nav').dataset.compact==='true');
    await pricing.waitForTimeout(500);
    assert.ok((await pricing.locator('header.nav').boundingBox()).width<=701);
    await pricing.locator('header.nav').hover();
    await pricing.waitForFunction(()=>document.querySelector('header.nav').dataset.compact==='false');
    await pricing.waitForTimeout(90);
    const expanding=await pricing.locator('header.nav').boundingBox();
    assert.ok(expanding.width>700&&expanding.width<1020,'Pricing expands smoothly on hover');
    await pricing.waitForTimeout(500);
    assert.ok((await pricing.locator('header.nav').boundingBox()).width>=1019);
    for(const width of [390,320]){
      await pricing.setViewportSize({width,height:844});
      await pricing.locator('#nav-menu-toggle').click();
      await pricing.waitForTimeout(350);
      assert.equal(await pricing.locator('#site-navigation').evaluate(e=>e.inert),false);
      assert.equal(await pricing.locator('#site-navigation a[href="/contact"]').isVisible(),true);
      await pricing.keyboard.press('Escape');
      assert.equal(await pricing.locator('#nav-menu-toggle').getAttribute('aria-expanded'),'false');
      await pricing.waitForTimeout(350);
      assert.equal(await pricing.locator('#site-navigation').evaluate(e=>e.inert),true);
    }
    await pricing.close();
    assert.deepEqual(errors,[]);
    console.log('PASS Home/Pricing header consistency, smooth desktop expansion/closing, staged links, both themes, mobile menus and reduced motion.');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
