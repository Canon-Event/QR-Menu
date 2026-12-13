'use client'

import { templateCard, templates } from './reference/render'

export default function MenuTemplateGallery({ restaurant }: { restaurant: { name: string; slug: string; template: string; template_settings?: unknown } }) {
  return <div className="reference-surface template-gallery-container"><div className="template-gallery" dangerouslySetInnerHTML={{ __html: templates.map(item => templateCard(item, restaurant.template, restaurant.name)).join('') }} /></div>
}
