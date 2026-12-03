import type { Metadata, Viewport } from 'next'
import HomeRuntime from '@/components/marketing/home/HomeRuntime'
import { homeMarkup } from '@/components/marketing/home/home-markup'
import '@/components/marketing/marketing-font.css'
import './home-page.css'

export const metadata: Metadata = {
  title: 'Restaurant QR Menus & Management Software | WIIT',
  description: 'Try WIIT’s live restaurant QR menu. Explore orders, billing, team and loyalty tools, then compare Free, Standard and Premium plans.',
  openGraph: { title: 'Restaurant QR Menus & Management Software | WIIT', type: 'website' },
  other: { 'page-type': 'software', 'site-kind': 'software' },
}
export const viewport: Viewport = { themeColor: '#eef4fd' }

// Server rendered approved HTML; the imported runtime enhances the original demos.
export default function HomePage() {
  return <>
    <script id="wiit-home-theme-init" dangerouslySetInnerHTML={{ __html: "(()=>{let theme='light';try{if(localStorage.getItem('wiit-home-theme')==='dark')theme='dark'}catch{}document.documentElement.dataset.theme=theme})()" }} />
    <div id="wiit-home-page" className="hydrilla-design" data-hero-theme="light" dangerouslySetInnerHTML={{ __html: homeMarkup }} />
    <HomeRuntime />
  </>
}
