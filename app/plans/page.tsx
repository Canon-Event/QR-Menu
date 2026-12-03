import type { Metadata, Viewport } from 'next'
import Navbar from '@/components/marketing/Navbar'
import PricingRuntime from '@/components/marketing/pricing/PricingRuntime'
import { pricingMarkup } from '@/components/marketing/pricing/pricing-markup'
import '@/components/marketing/marketing-font.css'
import './pricing-page.css'

export const metadata: Metadata = {
  title: 'Restaurant plans & pricing — WIIT',
  description: 'Compare WIIT Free, Standard and Premium plans for restaurant QR menus, bookings, employee tools and custom menu design.',
  openGraph: { title: 'Restaurant plans & pricing — WIIT', description: 'Start with a free QR ordering menu. Find the WIIT plan for your restaurant.', type: 'website' },
  icons: { icon: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 40'%3E%3Crect width='40' height='40' rx='10' fill='%2317283e'/%3E%3Ctext x='5' y='29' fill='white' font-family='Arial' font-size='27' font-weight='bold'%3EW%3C/text%3E%3C/svg%3E" },
  other: { 'page-type': 'software', 'site-kind': 'software' },
}
export const viewport: Viewport = { themeColor: '#eef4fd' }

// Server-rendered approved HTML; the imported runtime owns its interactive subtree.
export default function PlansPage() {
  return <>
    <div id="wiit-pricing-page">
      <a className="skip-link" href="#main">Skip to pricing</a>
      <Navbar active="Pricing" />
      <div data-pricing-content dangerouslySetInnerHTML={{ __html: pricingMarkup }} />
    </div>
    <PricingRuntime />
  </>
}
