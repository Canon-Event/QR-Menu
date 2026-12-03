'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Menu, X } from 'lucide-react'
import ThemeToggle from '@/components/ui/ThemeToggle'
import './marketing-font.css'
import './Navbar.css'

const links = [{ label:'Pricing', href:'/plans' },{ label:'Contact', href:'/contact' }]

export default function Navbar({ active }: { active:'Home'|'Pricing'|'Contact' }) {
  const [open,setOpen] = useState(false)
  const header = useRef<HTMLElement>(null)
  const menu = useRef<HTMLButtonElement>(null)
  const navigation = useRef<HTMLElement>(null)

  useEffect(() => {
    const mobile = matchMedia('(max-width:600px)')
    const sync = () => { if(navigation.current)navigation.current.inert = mobile.matches && !open }
    const closeOnResize = () => {setOpen(false);sync()}
    const closeOnEscape = (event:KeyboardEvent) => {
      if(event.key==='Escape' && open){setOpen(false);menu.current?.focus()}
    }
    const closeOutside = (event:PointerEvent) => {if(!header.current?.contains(event.target as Node))setOpen(false)}
    sync()
    mobile.addEventListener('change',closeOnResize)
    document.addEventListener('keydown',closeOnEscape)
    document.addEventListener('pointerdown',closeOutside)
    return () => {
      mobile.removeEventListener('change',closeOnResize)
      document.removeEventListener('keydown',closeOnEscape)
      document.removeEventListener('pointerdown',closeOutside)
    }
  },[open])

  return <>
    {active!=='Contact' && <div className="wiit-navbar-space" aria-hidden="true" />}
    <header className="nav wiit-site-header" id="top" ref={header} data-menu-open={String(open)}>
      <Link className="logo" href="/" aria-label="WIIT home">WIIT<i aria-hidden="true" /></Link>
      <nav className="nav-links" id="site-navigation" aria-label="Main navigation" ref={navigation}>
        {links.map(link=><Link key={link.href} href={link.href} aria-current={active===link.label?'page':undefined} onClick={()=>setOpen(false)}>{link.label}</Link>)}
      </nav>
      <button className="nav-menu-toggle" id="nav-menu-toggle" type="button" ref={menu} aria-label={open?'Close navigation':'Open navigation'} aria-expanded={open} aria-controls="site-navigation" onClick={()=>setOpen(!open)}>
        {open?<X aria-hidden="true" />:<Menu aria-hidden="true" />}
      </button>
      {active==='Home' && <ThemeToggle />}
      <Link className="nav-action" href="/#playground">Try live demo</Link>
    </header>
  </>
}
