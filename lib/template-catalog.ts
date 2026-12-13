export const menuTemplates = [
  { id: 'A', name: 'Heritage', detail: 'Warm & timeless' },
  { id: 'B', name: 'Green Bistro', detail: 'Fresh & botanical' },
  { id: 'C', name: 'Italian', detail: 'Classic & elegant' },
  { id: 'D', name: 'Bloom & Brunch', detail: 'Bright & playful' },
  { id: 'E', name: 'Saffron & Salt', detail: 'Forest green, cream & copper' },
  { id: 'F', name: 'Zafran Darbar', detail: 'Royal arches & painted florals' },
]
export const menuTemplateIds = menuTemplates.map(template => template.id)
export const printedMenuFolders: Record<string, string | undefined> = {
  E: 'saffron-salt', F: 'zafran-darbar',
}
