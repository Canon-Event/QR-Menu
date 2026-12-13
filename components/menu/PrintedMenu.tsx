import type { CSSProperties } from 'react'
import type { Dish, MenuData } from '@/types'
import { groupMenu } from '@/lib/menu-layout'
import { menuPriceFormatter } from '@/lib/currency'
import { printedPages } from '@/lib/printed-menu'
import { names, defaults } from '@/lib/menu-design'
import { printedMenuFolders } from '@/lib/template-catalog'
import type { Design } from '@/lib/menu-design'
import { DishQuantity } from './MenuBasket'

function PrintedDish({ dish, price }: { dish: Dish; price: string }) {
  const diet = dish.is_veg ? 'Vegetarian' : 'Non-vegetarian'
  return <li className="printed-dish" data-dish-id={dish.id}>
    <span className="printed-diet" data-veg={dish.is_veg} role="img" aria-label={diet} title={diet} />
    <div className="printed-dish-heading"><h4>{dish.name}</h4><i aria-hidden="true" /><b>{price}</b></div>
    {dish.description && <p>{dish.description}</p>}
    <DishQuantity id={dish.id} name={dish.name} available={dish.is_available} />
  </li>
}

export default function PrintedMenu({ data, template, design }: { data: MenuData; template: 'E' | 'F'; design: Design }) {
  const { restaurant } = data
  const pages = printedPages(template, groupMenu(data, template, true), design.categoryPresentation)
  const groups = pages.flatMap(page => page.groups)
  const saffron = template === 'E'
  const prices = menuPriceFormatter(restaurant.currency)
  const coverKeys = ['font', 'primaryColor', 'imageUrl', 'restaurantNameSize', 'menuTitleSize', 'subtitleSize', 'coverEyebrow', 'menuLabel', 'coverTagline'] as const
  const originalCover = restaurant.name === names[template] && coverKeys.every(key => (design[key] || '') === (defaults[template][key] || ''))
  const originalWordmark = !saffron && originalCover
  const splitName = saffron && restaurant.name.match(/^(.+?)\s*(&\s*.+)$/)
  const lineLength = splitName ? Math.max(splitName[1].length, splitName[2].length) : restaurant.name.trim().length
  const hasContact = design.openingHours || restaurant.address || restaurant.phone
  return <div className="printed-menu" style={{ '--name-length': Math.max(1, lineLength) } as CSSProperties}>
    <header className="printed-cover" data-original={originalCover} style={design.imageUrl ? { '--custom-cover': 'url("' + encodeURI(design.imageUrl).replaceAll('"', '%22') + '")' } as CSSProperties : undefined}>
      {originalCover && <h1 className="printed-original"><picture><source media="(min-width: 601px)" srcSet={'/templates/' + printedMenuFolders[template] + '/cover.webp'} /><img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" width="840" height="1190" alt={restaurant.name + ' · ' + design.menuLabel} /></picture></h1>}
      <div className="printed-brand">
        {saffron && design.coverEyebrow && <p className="printed-eyebrow">{design.coverEyebrow}</p>}
        {saffron && <img className="printed-seal" src="/templates/saffron-salt/seal.webp" width="193" height="193" alt="" />}
        <h1>{originalWordmark ? <img src="/templates/zafran-darbar/wordmark.webp" width="660" height="178" alt={restaurant.name} /> : splitName ? <>{splitName[1]} <em>{splitName[2]}</em></> : restaurant.name}</h1>
        {design.menuLabel && <p className="printed-menu-label">{design.menuLabel}</p>}
        {design.coverTagline && <p className="printed-tagline">{design.coverTagline}</p>}
      </div>
    </header>
    {groups.length > 1 && <nav className="printed-nav" aria-label="Menu categories">{groups.map(({category}) =>
      <a key={category.id} href={'#category-' + category.id}>{category.name}</a>)}</nav>}
    <div id="menu-content">{pages.length ? pages.map((page,index) => <section key={page.groups[0].category.id} className="printed-page">
      <header className="printed-page-heading">
        <div className="printed-folio"><span>{restaurant.name}</span>{saffron && <span>{design.menuLabel} / {String(index + 1).padStart(2, '0')}</span>}</div>
        <h2>{page.title}</h2>{page.subtitle && <p>{page.subtitle}</p>}
      </header>
      {page.groups.map(({category,dishes}) => <section className="printed-category" id={'category-' + category.id} key={category.id}>
        {category.name !== page.title && <h3><span>{category.name}</span></h3>}
        <ul>{dishes.map(dish => <PrintedDish key={dish.id} dish={dish} price={prices.format(dish.price)} />)}</ul>
      </section>)}
      <footer className="printed-legend">
        <span><i className="printed-diet" data-veg="true" /> Vegetarian</span>
        <span><i className="printed-diet" data-veg="false" /> Non-vegetarian</span>
        {saffron && <span>Prices in {restaurant.currency}</span>}
      </footer>
    </section>) : <p className="printed-empty">The menu will be available here soon.</p>}</div>
    {!!pages.length && <footer className="printed-closing">
      <p className="printed-folio">{restaurant.name}</p>
      <h2>{design.thankYouTitle}</h2>
      {saffron && <p>{design.thankYouMessage}</p>}
      {design.ingredientNote && <>
        {!saffron && <h3><span>Chef’s Notes</span></h3>}
        <p>{design.ingredientNote}</p>
      </>}
      {hasContact && <address>
        {!saffron && <h3><span>Visit Us</span></h3>}
        {design.openingHours && <p>{design.openingHours}</p>}
        {restaurant.address && <p>{restaurant.address}</p>}
        {restaurant.phone && <a href={'tel:' + restaurant.phone}>{restaurant.phone}</a>}
      </address>}
      {!saffron && <p>{design.thankYouMessage}</p>}
    </footer>}
  </div>
}
