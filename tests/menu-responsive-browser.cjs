// Render the public document, gallery cards and editor preview with the production styles.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const postcss = require('postcss')
const { loadTypeScript } = require('./helpers/load-typescript.cjs')
const { menuFixture } = require('./helpers/menu-fixture.cjs')
const Menu = loadTypeScript('components/menu/MenuDocument.tsx').default
const Preview = loadTypeScript('components/dashboard/TemplateEditorPreviewBridge.tsx').default
const Gallery = loadTypeScript('components/dashboard/MenuTemplateGallery.tsx').default
const { names } = loadTypeScript('lib/menu-design.ts')
const { headingMarkup, sidebarMarkup, topbarMarkup } = loadTypeScript('components/dashboard/reference/render.ts')
const output = path.resolve(process.env.MENU_QA_OUTPUT || 'artifacts/menu-responsive')
const widths = [320,360,390,430,620,768,1024,1440]
const templates = {
  E: [['Vegetarian Starters','Paneer Tikka'],['From The Tandoor & Wok','Chicken Tikka'],['A new category','House special']],
  F: [['Soups','Tamatar Dhaniya Shorba'],['Chaat & Starters','Dahi Bhalla Papdi Chaat'],['House additions','Seasonal special']],
  A: [['Chaat','Tamarind potato chaat'],['South Indian','Masala dosa'],['Drinks','Cardamom chai']],
  B: [['Starters','Burrata with tomatoes'],['Pasta','Garden herb linguine'],['Drinks','Lemon verbena fizz']],
  C: [['Pasta','Wild mushroom pappardelle'],['Grill','Herb-roasted vegetables'],['Desserts','Espresso tiramisu']],
  D: [['Signature Platters','Countryside breakfast'],['Pancakes','Lemon ricotta pancakes'],['Waffles','Classic Belgian waffles'],['Mocktails','Blood orange spritz'],['Iced Tea','Lemon iced tea']],
}
function fixture(template,stress) {
  const groups = templates[template]
  const data = menuFixture(groups.map(([category])=>category))
  data.restaurant.template = template
  data.restaurant.name = names[template]
  data.restaurant.description = 'Seasonal kitchen'
  data.dishes.forEach((dish,i)=>{
    const categoryIndex = data.categories.findIndex(category=>category.id===dish.category_id)
    dish.name = groups[categoryIndex][1] + (i%3===1?' · Half':i%3===2?' · Full':'')
  })
  if(stress) {
    data.restaurant.name = 'सुगंध ' + 'LongRestaurantName'.repeat(6)
    data.restaurant.currency = 'AED'
    data.restaurant.address = 'GardenMarketRoad'.repeat(12)
    data.categories[0].name = 'SeasonalSpecialities'.repeat(4)
    data.dishes[0].name = 'RoastedGardenVegetables'.repeat(4)
    data.dishes[0].price = 1234567.89
    data.dishes[0].description = 'Prepared with seasonal ingredients and fragrant herbs. '.repeat(7)
    data.restaurant.template_settings[template] = { categorySize:48, dishNameSize:26, priceSize:28, restaurantNameSize:96,
      coverEyebrow:'MarketKitchen'.repeat(7),coverSideNote:'SeasonalCuisine'.repeat(6),coverTagline:'Warm hospitality. '.repeat(5) }
  }
  return data
}
function measure() {
  const issues = []
  const nodes = document.querySelectorAll('.printed-brand,.printed-dish,.printed-category,.printed-page-heading,.printed-closing,.md-cover-identity,.md-dish,.md-category,.md-paper-heading,.md-closing-copy,.md-qr,.template-copy,.md-cover-notes')
  for (const node of nodes) {
    if (node.scrollWidth>node.clientWidth+1) issues.push('overflow in '+node.className)
  }
  // Range bounds measure painted text, even when an ancestor clips overflow.
  for (const parent of document.querySelectorAll('.printed-dish-heading,.printed-brand,.printed-page-heading,.md-cover-sheet,.md-cover-identity,.md-dish-heading,.md-dish,.md-category > header,.md-closing-copy,.md-cover-notes,.template-copy')) {
    const boxes=[]
    for(const child of parent.children) {
      const range = new Range()
      range.selectNodeContents(child)
      const rects = [...range.getClientRects()].filter(r=>r.width && r.height)
      const bounds=parent.getBoundingClientRect()
      if(rects.some(r=>r.left<bounds.left-1 || r.right>bounds.right+1)) issues.push('text outside '+parent.className)
      if(rects.some(r=>boxes.some(b=>Math.min(r.right,b.right)-Math.max(r.left,b.left)>1 && Math.min(r.bottom,b.bottom)-Math.max(r.top,b.top)>2))) issues.push('collision in '+parent.className)
      boxes.push(...rects)
    }
  }
  if(document.documentElement.scrollWidth>innerWidth+1) issues.push('horizontal page overflow')
  return [...new Set(issues)]
}
async function main() {
  fs.mkdirSync(output,{recursive:true})
  const styles=[...fs.readFileSync('app/layout.tsx','utf8').matchAll(/import '\.\/(.+?\.css)'/g)].map(m=>fs.readFileSync('app/'+m[1],'utf8'))
  styles.push(fs.readFileSync('app/dashboard/dashboard-reference.css','utf8'))
  const config=loadTypeScript('tailwind.config.ts').default
  let css=(await postcss([require('tailwindcss')(config)]).process(styles.join('\n'),{from:undefined})).css
  // Load the same Next font faces used by this checkout when a compiled build is available.
  const bundle=['.next-dev/static/css/app/layout.css','.next/static/css/app/layout.css'].find(f=>fs.existsSync(f))
  if(bundle) {
    const root=postcss.parse(fs.readFileSync(bundle,'utf8'))
    root.walkAtRules('font-face',rule=>{css+='\n'+rule.toString()})
    root.walkRules(rule=>{if(rule.nodes?.some(n=>n.prop?.startsWith('--font-'))) {
      const declarations=rule.nodes.filter(n=>n.prop?.startsWith('--font-')).map(n=>n.toString())
      css+='\n:root{'+declarations.join(';')+'}'
    }})
  }
  const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH && {executablePath:process.env.CHROMIUM_PATH})})
  try {
    const page=await browser.newPage()
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url())
      if(url.host!=='menu.test')return route.abort()
      if(url.pathname==='/styles.css')return route.fulfill({contentType:'text/css',body:css})
      if(url.pathname.startsWith('/templates/') || url.pathname.startsWith('/assets/'))return route.fulfill({path:path.join('public',url.pathname)})
      if(url.pathname.includes('/media/') && bundle)return route.fulfill({path:path.join(bundle.split('/static/')[0],'static/media',path.basename(url.pathname))})
      const template=url.searchParams.get('t') || 'A', data=fixture(template,url.searchParams.has('stress'))
      if(url.searchParams.has('custom')) data.restaurant.name='THE BEST RESTAURANT'
      const gallery=url.pathname==='/gallery', preview=url.pathname==='/preview'
      if(gallery && !url.searchParams.has('stress')) data.restaurant.name='The Best Restaurant'
      const component=gallery?Gallery:preview?Preview:Menu
      const content=renderToStaticMarkup(React.createElement(component,gallery?{restaurant:data.restaurant}:{data}))
      const dock='<div class="menu-service-bar"><div class="menu-waiter"><aside class="waiter-call">'+
        ['Call waiter','Request water','Request bill'].map(label=>'<div><button>'+label+'</button></div>').join('')+
        '</aside></div><button class="customer-order-button">Order now</button></div>'
      const identity={name:data.restaurant.name,slug:'sample',owner:'Owner',plan:'Menu',categories:[],pending:0,lowStock:0}
      const body=gallery?'<div id="wiit-dashboard"><div class="reference-slot">'+sidebarMarkup(identity,'templates')+'</div><div class="workspace"><div class="reference-slot">'+topbarMarkup(identity,'templates',0)+'</div><main id="main"><div class="reference-slot">'+headingMarkup(identity,'templates')+'</div><div class="live-route">'+content+'</div></main></div></div>':preview?'<main class="dashboard-menu-preview is-embedded">'+content+'</main>':
        '<div class="menu-theme"><main class="menu-reading-pane">'+content+'</main>'+dock+'</div>'
      return route.fulfill({contentType:'text/html; charset=utf-8',body:'<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link href="/styles.css" rel="stylesheet"></head><body>'+body+'</body></html>'})
    })
    let checks=0
    for(const template of Object.keys(templates)) for(const variant of ['normal','stress']) {
      for(const view of ['public','preview']) {
        await page.goto('http://menu.test/'+view+'?t='+template+(variant==='stress'?'&stress':''))
        await page.evaluate(()=>document.fonts.ready)
        for(const width of widths) {
          await page.setViewportSize({width,height:844})
          assert.deepEqual(await page.evaluate(measure),[],[template,variant,view,width].join('/'))
          if(view==='public') assert.ok(await page.evaluate(()=>{
            const reading=document.querySelector('.menu-reading-pane').getBoundingClientRect()
            const controls=document.querySelector('.menu-service-bar').getBoundingClientRect()
            return reading.bottom<=controls.top+1 && controls.bottom<=innerHeight+1
          }), 'Table service controls must have their own space')
          checks++
          if(width===390 && view==='public' && variant==='normal') {
            await page.locator('.md-cover-sheet,.printed-cover').screenshot({path:path.join(output,template+'-cover.png')})
            await page.locator('.md-paper,.printed-page').first().evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}))
            const paper=await page.locator('.md-paper,.printed-page').first().boundingBox()
            const pane=await page.locator('.menu-reading-pane').boundingBox()
            await page.screenshot({path:path.join(output,template+'-menu.png'),
              clip:{x:paper.x,y:Math.max(paper.y,0),width:paper.width,height:Math.min(pane.height,paper.height)-2}})
            if(template==='D') {
              await page.locator('.bloom-drinks').first().evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}))
              await page.screenshot({path:path.join(output,'D-drinks.png'),clip:{x:0,y:0,width,height:pane.height-2}})
            }
          }
        }
      }
    }
    // Owner branding should fit in the actual frame, including the narrower phone view.
    for(const template of Object.keys(templates)) {
      for(const width of [320,390,840]) {
        await page.setViewportSize({width,height:1200})
        await page.goto('http://menu.test/preview?t='+template+'&custom')
        await page.evaluate(()=>document.fonts.ready)
        assert.deepEqual(await page.evaluate(measure),[],template+'/custom/'+width)
        const title=page.locator('.md-cover h1,.printed-brand h1')
        assert.equal(await title.textContent(),'THE BEST RESTAURANT')
        const lines=await title.evaluate(node=>Math.round(node.offsetHeight/parseFloat(getComputedStyle(node).lineHeight)))
        assert.ok(lines>=1 && lines<=(template==='D'?2:1),template+' brand wrapping at '+width)
        assert.ok(await page.locator('.md-price,.printed-dish-heading b').evaluateAll(nodes=>nodes.every(node=>
          node.offsetHeight<=parseFloat(getComputedStyle(node).lineHeight)+1)),template+' price wrapping at '+width)
        if(template==='F') {
          const sheets=width<=600?'.printed-menu':'.printed-cover,.printed-page,.printed-closing'
          const frames=await page.locator(sheets).evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node,'::before').borderImageSource))
          assert.equal(frames.length,width<=600?1:4)
          assert.ok(frames.every((src,index)=>src.includes(width===840 && !index?'front-frame.webp':'inside-frame.webp')))
        }
        if(template==='D') {
          assert.equal(await page.locator('.bloom-footnote').count(),0)
          assert.equal(await page.locator('.md-closing .md-closing-note').count(),1)
        }
        checks++
      }
    }
    for(const stress of [false,true]) {
      await page.goto('http://menu.test/gallery?t=B'+(stress?'&stress':''))
      const images=page.locator('.gallery-sheet img')
      assert.equal(await images.count(),Object.keys(templates).length)
      await images.evaluateAll(nodes=>Promise.all(nodes.map(img=>img.decode())))
      for(const theme of ['dark','light']) {
        await page.evaluate(theme=>{document.documentElement.dataset.theme=theme;document.documentElement.classList.toggle('dark',theme==='dark')},theme)
        for(const width of [...widths,1527,1920]) {
          await page.setViewportSize({width,height:900})
          assert.deepEqual(await page.evaluate(measure),[],'gallery/'+width)
          const rows = await page.locator('.template-gallery .template-card').evaluateAll(cards => {
            const counts = new Map()
            for (const card of cards) counts.set(card.offsetTop, (counts.get(card.offsetTop) || 0) + 1)
            return [...counts.values()]
          })
          assert.ok(rows.every(count=>count===rows[0]), 'Each gallery row should be full at '+width+'px')
          if (width===1920) assert.equal(rows.length,1,'The wide gallery should fit all six covers')
          assert.ok(await images.evaluateAll(nodes=>nodes.every(img=>{
            const r=img.getBoundingClientRect(),title=img.nextElementSibling?.getBoundingClientRect() || r
            const frame=img.closest('.gallery-proof').getBoundingClientRect()
            return r.width>=frame.width*.72 && r.height>=frame.height*.88 &&
              title.left>=r.left-1 && title.right<=r.right+1 && title.top>=r.top-1 && title.bottom<=r.bottom+1
          })), 'All template cards need visible artwork and lettering inside the paper')
          const lastCard = page.locator('.template-gallery .template-card').last()
          await lastCard.scrollIntoViewIfNeeded()
          assert.ok(await lastCard.evaluate(card=>{
            const box=card.querySelector('.template-copy').getBoundingClientRect()
            return card.contains(document.elementFromPoint(box.left+box.width/2,box.top+box.height/2))
          }), 'Last template caption must be reachable at '+width+'px')
          if(!stress && [390,1440,1527].includes(width)) {
            const gallery=page.locator('.template-gallery')
            const height=(await gallery.boundingBox()).height
            await page.setViewportSize({width,height:Math.max(900,Math.ceil(height)+500)})
            await gallery.screenshot({path:path.join(output,'gallery-'+theme+'-'+width+'.png')})
          }
          checks++
        }
      }
    }
    console.log(checks+' responsive layout checks passed.')
  } finally { await browser.close() }
}
main().catch(error=>{console.error(error);process.exitCode=1})

