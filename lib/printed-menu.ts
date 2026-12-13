import type { MenuGroup, CategoryPresentation } from './menu-layout'

const sections = {
  E: [
    ['Small plates', 'A little something to begin.', 'Vegetarian Starters', 'From The Tandoor & Wok', 'Soup'],
    ['Indian kitchen', 'Comforting classics, rich in flavour.', 'Vegetarian Curries', 'Chicken & Mutton'],
    ['Bread & rice', 'Made for sharing, perfect with a curry.', 'Fresh From The Tandoor', 'Rice & Biryani', 'On The Side'],
    ['The café', 'Favourites from a little further afield.', 'Pizza · 9 Inch', 'Pasta & Noodles', 'Burgers & Bites'],
    ['Something to sip', 'Refresh, recharge, or simply linger.', 'Mocktails & Coolers', 'Coffee & Tea', 'Shakes & More'],
    ['Sweet endings', 'A final bite worth staying for.', 'Indian Classics', 'Café Desserts'],
  ],
  F: [
    ['Welcome', 'A royal spread of timeless Indian flavours, prepared with warmth and tradition.', 'Soups', 'Chaat & Starters'],
    ['From the Tandoor', 'Chargrilled favourites, slow-marinated in house spices.', 'Vegetarian Tandoor', 'Non-Vegetarian Tandoor'],
    ['Vegetarian Signatures', 'Classic curries and house specials inspired by royal Indian kitchens.', 'Paneer & Cottage Cheese', 'Curries & Specials'],
    ['Royal Non-Vegetarian', 'Timeless favourites from the handi, kadhai and dum traditions.', 'Chicken Specialities', 'Mutton, Fish & Prawns'],
    ['Breads, Rice & Biryani', 'Freshly baked breads and fragrant rice preparations to complete the feast.', 'Indian Breads', 'Rice & Pulao', 'Biryani'],
    ['Beverages & Mithai', 'Refreshments and desserts to end on a graceful note.', 'Beverages', 'Mithai & Desserts'],
  ],
}

export function printedPages(template: 'E' | 'F', groups: MenuGroup[], settings: CategoryPresentation = {}) {
  const pages: { title: string; subtitle: string; groups: MenuGroup[] }[] = []
  for (const group of groups) {
    const match = sections[template].find(([, , ...categories]) =>
      categories.some(name => name.toLowerCase() === group.category.name.trim().toLowerCase()))
    const [title, subtitle] = match || [group.category.name, '']
    const previous = pages.at(-1)
    if (previous && previous.title === title && !settings[group.category.id]?.newPage) previous.groups.push(group)
    else pages.push({ title, subtitle, groups: [group] })
  }
  return pages
}
