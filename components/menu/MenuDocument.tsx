'use client'

import { useEffect, useState, type CSSProperties } from 'react'
import PrintedMenu from './PrintedMenu'
import QRCode from 'qrcode'
import type { Dish, MenuData, Restaurant } from '@/types'
import { bloomPages, groupMenu, type MenuGroup } from '@/lib/menu-layout'
import { menuPriceFormatter } from '@/lib/currency'
import { defaults, resolveMenuDesign, type Design } from '@/lib/menu-design'
import { googleFontStylesheetUrl, menuDesignVariables } from '@/lib/menu-fonts'
import DishModelButton from '@/components/dish/DishModelButton'

const art: Record<string, { cover: string; back: string }> = {
  A: { cover: '/templates/heritage/heritage-cover-v1.webp', back: '/templates/heritage/paper.webp' },
  B: { cover: '/templates/green-bistro/cover-background-v2.webp', back: '/templates/green-bistro/back-background-v2.webp' },
  C: { cover: '/templates/italian/italian-cover-background-v1.webp', back: '/templates/italian/closing.webp' },
  D: { cover: '/templates/bloom-brunch/bloom-brunch-cover-v1.webp', back: '/templates/bloom-brunch/bloom-brunch-back-v1.webp' },
}

/** Failed optional artwork collapses gracefully; menu text never depends on an image loading. */
export function MenuImage({ src, className = '', alt = '' }: { src: string; className?: string; alt?: string }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [src])
  return failed ? null : <img className={className} src={src} alt={alt} onError={() => setFailed(true)} loading="lazy" />
}

export function MenuCover({ restaurant, design, template }: { restaurant: Restaurant; design: Design; template: string }) {
  const artwork = art[template] || art.A
  const brand = template === 'D' && restaurant.name.match(/^(.+?)\s*&\s*(.+)$/)
  const nameLength = brand ? Math.max(brand[1].length,brand[2].length) : restaurant.name.trim().length
  const logoText = brand ? <><span>{brand[1]}</span> <em>&amp;</em> <span>{brand[2]}</span></> : restaurant.name
  return <section className="md-cover" aria-label={`${restaurant.name} menu cover`}>
    <div className="md-cover-sheet" data-custom={Boolean(design.imageUrl)}
      style={{ '--md-art': `url("${artwork.cover}")`, '--name-length': Math.max(1,nameLength) } as CSSProperties}>
    {(design.coverEyebrow || design.coverSideNote) && <div className="md-cover-notes"><span>{design.coverEyebrow}</span><span>{design.coverSideNote}</span></div>}
    <header className="md-cover-identity">
      {restaurant.logo_url && <MenuImage className="md-logo" src={restaurant.logo_url} alt={`${restaurant.name} logo`} />}
      <h1 data-split={Boolean(brand)}>{logoText}</h1>
      {restaurant.description && template !== 'D' && <p className="md-subtitle">{restaurant.description}</p>}
      {(template !== 'D' || design.menuLabel?.toLowerCase() !== 'menu') && <p className="md-menu-title">{design.menuLabel ?? 'Menu'}</p>}
      {design.coverTagline && <p className="md-tagline">{design.coverTagline}</p>}
      {design.coverMenuNote && <p className="md-cover-note">{design.coverMenuNote}</p>}
      {design.coverFooter && design.coverFooter !== defaults[template]?.coverFooter && <p className="md-cover-note">{design.coverFooter}</p>}
    </header>
    {design.imageUrl && <MenuImage className="md-custom-cover" src={design.imageUrl} />}
    </div>
  </section>
}

export function MenuDish({ dish, price, inlineDiet = false }: { dish: Dish; price: string; inlineDiet?: boolean }) {
  const dietLabel = dish.is_veg ? 'Vegetarian' : 'Non-vegetarian'
  const diet = <span className={`md-diet ${dish.is_veg ? 'is-veg' : 'is-nonveg'}`} role={inlineDiet ? 'img' : undefined}
    aria-label={inlineDiet ? dietLabel : undefined} title={inlineDiet ? dietLabel : undefined}><i aria-hidden="true" />{!inlineDiet && dietLabel}</span>
  return <li className="md-dish" data-dish-id={dish.id}>
    <div className="md-dish-heading"><h3>{dish.name}</h3>{inlineDiet && diet}<span className="md-price">{price}</span></div>
    {dish.description && <p className="md-description">{dish.description}</p>}
    {!inlineDiet && diet}
    {dish.model_url && <DishModelButton name={dish.name} modelUrl={dish.model_url} />}
  </li>
}

function BloomSheets({ groups, design, prices }: { groups: MenuGroup[]; design: Design; prices: Intl.NumberFormat }) {
  return <>{bloomPages(groups,design.categoryPresentation).map((page,index) => {
    const image = page.kind === 'drinks' ? design.menuImageTwo : design.menuImageOne
    return <section key={page.sections[0].dishes[0].id} className={`md-paper bloom-sheet bloom-${page.kind}`} aria-label={`Menu page ${index + 1}`}>
      {image && <MenuImage className="md-custom-category" src={image} />}
      {page.kind === 'breakfast' && design.sectionKicker && <header className="bloom-sheet-title"><h2>{design.sectionKicker}</h2></header>}
      {page.sections.map(group => <section key={group.category.id} className="md-category"
        id={group.offset === 0 ? `category-${group.category.id}` : undefined}>
        <header><h2>{group.category.name}</h2></header>
        <ol start={group.offset + 1} style={{ '--bloom-start': group.offset } as CSSProperties}>
          {group.dishes.map(dish => <MenuDish key={dish.id} dish={dish} price={prices.format(dish.price)} inlineDiet />)}
        </ol>
      </section>)}
    </section>
  })}
  </>
}

export function MenuContent({ data, template }: { data: MenuData; template: string }) {
  const design = resolveMenuDesign(template, data.restaurant.template_settings?.[template])
  const groups = groupMenu(data, template)
  const prices = menuPriceFormatter(data.restaurant.currency)
  return <div id="menu-content" className="md-content">
    <nav className="md-category-nav" aria-label="Menu categories">
      <a className="md-enter" href="#menu-pages">View menu <span aria-hidden="true">↓</span></a>
      {groups.length > 1 && groups.map(group => <a key={group.category.id} href={`#category-${group.category.id}`}>{group.category.name}</a>)}
    </nav>
    <div id="menu-pages">
    {template === 'D' && groups.length ? <BloomSheets groups={groups} design={design} prices={prices} /> : <section className="md-paper" aria-label="Food and drinks">
      <header className="md-paper-heading"><p>{data.restaurant.name}</p><h2>{template === 'D' ? design.sectionKicker : design.menuLabel || 'Our menu'}</h2>{design.categoryTagline && <p>{design.categoryTagline}</p>}</header>
      {groups.length ? <div className="md-category-grid" data-layout={design.menuPageLayout}>{groups.map(group => <section className={`md-category md-category-${group.kind}`} id={`category-${group.category.id}`} key={group.category.id}>
        <header><h2>{group.category.name}</h2>{['A','C'].includes(template) && <span className="md-category-engraving" aria-hidden="true" />}</header>
        {template === 'B' && group.image && <figure className="md-category-image"><MenuImage src={group.image} alt={`${group.category.name} inspiration`} /><figcaption>{design.sectionKicker}</figcaption></figure>}
        <ul>{group.dishes.map(dish => <MenuDish key={dish.id} dish={dish} price={prices.format(dish.price)} />)}</ul>
      </section>)}</div> : <div className="md-empty"><h2>Something delicious is on its way</h2><p>Our menu will be available here soon. Please ask the team for today’s selection.</p></div>}
      <footer className="md-paper-footer"><span>{design.ingredientNoteTitle || 'Made with care'}</span><p>{design.ingredientNote || 'Please ask our team about ingredients and allergens before ordering.'}</p></footer>
    </section>}
    </div>
  </div>
}

function MenuClosing({ restaurant, design, template }: { restaurant: Restaurant; design: Design; template: string }) {
  const [qr, setQr] = useState('')
  const social = design.socialHandle !== '@yourrestaurant' && design.socialHandle
  const hasContact = restaurant.address || restaurant.phone || social || design.openingHours
  useEffect(() => {
    let active = true
    QRCode.toDataURL(`${window.location.origin}/menu/${restaurant.slug}`, { width: 180, margin: 2, color: { dark: '#203622', light: '#ffffff' } }).then(value => { if (active) setQr(value) }).catch(() => { if (active) setQr('') })
    return () => { active = false }
  }, [restaurant.slug])
  return <section className="md-closing" aria-label="Visit us" data-custom={Boolean(design.backImageUrl)}
    style={art[template]?.back ? { '--md-art': `url("${art[template].back}")` } as CSSProperties : undefined}>
    {design.backImageUrl && <MenuImage className="md-custom-back" src={design.backImageUrl} />}
    <div className="md-closing-copy">
      <p className="md-closing-brand">{restaurant.name}</p>
      <h2>{design.thankYouTitle ?? 'Thank you'}</h2>
      {design.thankYouSubtitle && <h3>{design.thankYouSubtitle}</h3>}
      {design.thankYouMessage && <p>{design.thankYouMessage}</p>}
      {template === 'D' && <div className="md-closing-note">
        {restaurant.description && <p>{restaurant.description}</p>}
        {design.categoryTagline && <p>{design.categoryTagline}</p>}
        {design.ingredientNote && <p>{design.ingredientNote}</p>}
      </div>}
      {template === 'C' && design.sectionKicker && design.sectionKicker !== 'ESTABLISHED' && <p className="md-tagline">{design.sectionKicker}</p>}
      {hasContact && <dl className="md-contact">
        {design.openingHours && <div><dt>Opening hours</dt><dd>{design.openingHours}</dd></div>}
        {restaurant.address && <div><dt>Visit us</dt><dd><address>{restaurant.address}</address></dd></div>}
        {restaurant.phone && <div><dt>Contact</dt><dd><a href={`tel:${restaurant.phone}`}>{restaurant.phone}</a></dd></div>}
        {social && <div><dt>Follow along</dt><dd>{social}</dd></div>}
      </dl>}
      {qr && <div className="md-qr">
        <img src={qr} width="96" height="96" alt={`QR code for ${restaurant.name} menu`} />
        <div><b>{design.reserveLabel}</b><p>{design.reserveMessage}</p></div>
      </div>}
      {design.closingFooter && <p className="md-closing-footer">{design.closingFooter}</p>}
    </div>
  </section>
}

/** The same document is mounted by public, editor, gallery and dashboard previews. */
export default function MenuDocument({ data, template = data.restaurant.template }: { data: MenuData; template?: string }) {
  const design = resolveMenuDesign(template, data.restaurant.template_settings?.[template])
  const fontUrl = googleFontStylesheetUrl(design.font)
  return <div className={`menu-document menu-document-${template.toLowerCase()}`} style={{
    ...menuDesignVariables(design, template),
    ...(template === 'D' && design.font !== 'kalam' ? { '--bloom-script': 'var(--md-heading)' } : {}),
  } as CSSProperties}>
    {fontUrl && <link rel="stylesheet" href={fontUrl} />}
    {template === 'E' || template === 'F' ? <PrintedMenu data={data} template={template} design={design} /> : <>
    <MenuCover restaurant={data.restaurant} design={design} template={template} />
    <MenuContent data={data} template={template} />
    <MenuClosing restaurant={data.restaurant} design={design} template={template} />
    </>}
  </div>
}
