const {chromium}=require('playwright');
const assert=require('node:assert/strict');

(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];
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
    assert.deepEqual(errors,[]);
    console.log('PASS smooth desktop hover expansion/closing, staged link reveal, both themes, mobile menu and reduced motion.');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
