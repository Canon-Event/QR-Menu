import type { Metadata, Viewport } from 'next'
import Link from 'next/link'
import { Mail, Clock3, Phone, MapPin, Headset, Crown, QrCode, Plus, ChevronDown } from 'lucide-react'
import Navbar from '@/components/marketing/Navbar'
import ContactForm from '@/components/marketing/ContactForm'
import '@/components/marketing/marketing-font.css'
import './contact-page.css'

export const metadata: Metadata = {
  title: 'Contact us — WIIT',
  description: 'Contact WIIT for help with your restaurant’s digital menu, setup, bookings, team tools and plans.',
  openGraph: { title:'Contact us — WIIT', description:'A question about your menu? A little help getting started? Talk to the WIIT team.', type:'website' },
  icons: { icon:"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 40'%3E%3Crect width='40' height='40' rx='10' fill='%2317283e'/%3E%3Ctext x='5' y='29' fill='white' font-family='Arial' font-size='27' font-weight='bold'%3EW%3C/text%3E%3C/svg%3E" },
}
export const viewport: Viewport = { themeColor:'#0c1523' }

// Generated from the approved Contact HTML by scripts/sync-contact-html.cjs.
export default function ContactPage() {
  return <div id="wiit-contact-page">
    <a className="skip-link" href="#main">Skip to contact</a>
    <Navbar active="Contact" />
    <main id="main">
    <section className="contact-hero" aria-labelledby="contact-heading"><div className="wrap contact-grid">
      <div className="contact-intro" data-enter="">
        <p className="eyebrow">CONTACT US</p>
        <h1 id="contact-heading">Talk to the<br /><span>WIIT team.</span></h1>
        <p className="contact-lead">Menu questions, setup help, or the right plan for your restaurant. Tell us what you need a hand with.</p>
        <a className="button contact-jump" href="#contact-form">Send a message</a>
      </div>
      <div className="contact-form-card" aria-labelledby="form-heading">
        <div className="form-heading"><span className="form-mark" aria-hidden="true"><Mail /></span><p className="eyebrow">LEAVE US A MESSAGE</p></div>
        <h2 id="form-heading">Send us a message.</h2><p className="form-intro">A little context helps us get you to the right person.</p>
        <ContactForm />
      </div>
      <aside className="contact-support" aria-label="Contact details">
        <div className="contact-details">
          <div className="contact-detail"><span className="detail-icon"><Mail aria-hidden="true" /></span><div><h2>Email us</h2><a className="detail-link" href="mailto:support@wiit.app">support@wiit.app</a><p>For setup, menus and plans.</p></div></div>
          <div className="contact-detail"><span className="detail-icon"><Clock3 aria-hidden="true" /></span><div><h2>When we’re here</h2><p className="detail-value">Monday–Saturday<br />9:00 am–7:00 pm IST</p></div></div>
          <div className="contact-detail"><span className="detail-icon"><Phone aria-hidden="true" /></span><div><h2>Prefer to talk?</h2><p>Leave your phone number<br />in the message form.</p><a className="detail-link" href="#contact-phone">Share your number</a></div></div>
          <div className="contact-detail"><span className="detail-icon"><MapPin aria-hidden="true" /></span><div><h2>Our office</h2><p>Business Park, Sector 62<br />Noida, Uttar Pradesh</p><a className="detail-link" href="https://www.google.com/maps/search/?api=1&amp;query=Sector%2062%2C%20Noida%2C%20Uttar%20Pradesh" target="_blank" rel="noopener noreferrer">See the area</a></div></div>
        </div>
        <div className="intro-note"><Headset aria-hidden="true" /><p>From your first QR code to your next service.<br />We’re here to help you get there.</p></div>
      </aside>
    </div></section>
    <section className="contact-shortcuts" aria-label="More ways to explore WIIT"><div className="wrap shortcuts-grid">
      <Link href="/plans"><span className="shortcut-icon"><Crown aria-hidden="true" /></span><span><strong>Find your plan</strong><span>Compare Free, Standard and Premium.</span></span><ChevronDown className="shortcut-chevron" aria-hidden="true" /></Link>
      <Link href="/#workspace-demo"><span className="shortcut-icon"><QrCode aria-hidden="true" /></span><span><strong>Take a look around</strong><span>Explore the restaurant workspace.</span></span><ChevronDown className="shortcut-chevron" aria-hidden="true" /></Link>
    </div></section>
    <section className="contact-faq" id="questions" aria-labelledby="faq-heading"><div className="wrap faq-grid">
      <div className="faq-heading"><p className="eyebrow">A LITTLE HELP, RIGHT HERE</p><h2 id="faq-heading">Your questions.<br /> A good place<br /> to start.</h2><p>A few answers about your menu,<br /> your plan and getting set up.</p><a className="text-link" href="#contact-form">Ask us something else</a></div>
      <div className="faq-list">
        <details open><summary>How does a QR menu work?<Plus aria-hidden="true" /></summary><p>Guests scan your restaurant’s unique QR code with their phone camera to open your digital menu. They can browse dishes and prices without downloading an app.</p></details>
        <details><summary>Can I use my existing menu?<Plus aria-hidden="true" /></summary><p>Yes. WIIT supports menu-photo extraction and CSV import. Review the dishes, categories and prices before publishing your menu.</p></details>
        <details><summary>Can I customize how my menu looks?<Plus aria-hidden="true" /></summary><p>You can update your menu content and, depending on your plan, its branding and template. Premium includes a custom menu design. <Link href="/plans">Compare the plans</Link> to see what’s included.</p></details>
        <details><summary>Can I update my menu anytime?<Plus aria-hidden="true" /></summary><p>Yes. Menu changes are published in real time, so you don’t need to reprint your QR code when a dish or price changes.</p></details>
        <details><summary>What happens if I change my plan?<Plus aria-hidden="true" /></summary><p>Your account updates at the next billing cycle while your existing menu stays available.</p></details>
        <details><summary>Is there a setup fee?<Plus aria-hidden="true" /></summary><p>There’s no setup fee to start a WIIT account. Premium’s first month includes its plan setup: ₹7,999 for month one, then ₹4,599 per month. <Link href="/plans">See the pricing details.</Link></p></details>
        <details><summary>Can you help with setup?<Plus aria-hidden="true" /></summary><p>Our support team can help with getting started, menu updates and plan questions. Send us a message with a little context about your restaurant.</p></details>
        <details><summary>How is my account data protected?<Plus aria-hidden="true" /></summary><p>WIIT uses account access controls and server-side validation to help protect your account data.</p></details>
      </div>
    </div></section>
  </main>
  <footer className="wiit-footer"><div className="wrap">
    <div className="footer-intro"><p className="footer-invitation">From the first scan.<br /> <span>To the next service.</span></p><div className="footer-explore"><nav aria-label="Footer product navigation"><span className="footer-nav-title">Explore WIIT</span><Link href="/#tools">The product</Link><Link href="/#workspace">Your workspace</Link><Link href="/plans">Plans & pricing</Link></nav><nav aria-label="Footer resources"><span className="footer-nav-title">Take a closer look</span><Link href="/contact" aria-current="page">Contact us</Link><a href="#questions">Questions & answers</a><Link href="/#playground">Try the menu</Link></nav></div></div>
    <Link className="footer-wordmark" href="/" aria-label="WIIT home">WIIT<span aria-hidden="true"></span></Link>
    <div className="footer-meta"><p>© 2026 WIIT · Restaurant software</p><p>Made for the people behind the meal.</p><a href="#top">Back to top ↑</a></div>
  </div></footer>
  </div>
}
