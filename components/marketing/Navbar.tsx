'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Menu, X } from 'lucide-react'
import MarketingThemeToggle from './MarketingThemeToggle'
import './marketing-font.css'
import './Navbar.css'
import './Navbar-home.css'
import './marketing-theme.css'

const links = [{ label:'Pricing', href:'/plans' },{ label:'Contact', href:'/contact' }]

export default function Navbar({ active }: { active:'Home'|'Pricing'|'Contact' }) {
  const [open,setOpen] = useState(false)
  const [compact,setCompact] = useState(false)
  const hovering = useRef(false)
  const header = useRef<HTMLElement>(null)
  const menu = useRef<HTMLButtonElement>(null)
  const navigation = useRef<HTMLElement>(null)

  useEffect(() => {
    const mobile = matchMedia('(max-width:600px)')
    const sync = () => {
      if(!navigation.current)return
      const hidden=(mobile.matches&&!open)||(!mobile.matches&&compact)
      navigation.current.inert=hidden
      navigation.current.setAttribute('aria-hidden',String(hidden))
    }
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
  },[open,compact,active])

  useEffect(() => {
    const element=header.current
    if(!element)return
    let frame=0
    const update=()=>{frame=0;setCompact(window.scrollY>96&&!hovering.current&&!element.contains(document.activeElement)&&!open)}
    const queue=()=>{if(!frame)frame=requestAnimationFrame(update)}
    const enter=(event:PointerEvent)=>{if(event.pointerType==='mouse'){hovering.current=true;queue()}}
    const leave=()=>{hovering.current=false;queue()}
    window.addEventListener('scroll',queue,{passive:true})
    window.addEventListener('resize',queue)
    element.addEventListener('pointerenter',enter)
    element.addEventListener('pointerleave',leave)
    element.addEventListener('focusin',queue)
    element.addEventListener('focusout',queue)
    update()
    return ()=>{
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll',queue)
      window.removeEventListener('resize',queue)
      element.removeEventListener('pointerenter',enter)
      element.removeEventListener('pointerleave',leave)
      element.removeEventListener('focusin',queue)
      element.removeEventListener('focusout',queue)
    }
  },[active,open])

  return <>
    <script id="wiit-marketing-theme-init" dangerouslySetInnerHTML={{__html:`try{document.documentElement.dataset.theme=localStorage.getItem('wiit-home-theme')==='dark'?'dark':'light'}catch{document.documentElement.dataset.theme=document.documentElement.dataset.theme||'light'}`}} />
    {active==='Home' && <div className="wiit-navbar-space" aria-hidden="true" />}
    <header className="nav wiit-site-header" id="top" ref={header} data-menu-open={String(open)} data-compact={String(compact)}>
      <Link className="logo" href="/" aria-label="WIIT home">WIIT<i aria-hidden="true" /></Link>
      <nav className="nav-links" id="site-navigation" aria-label="Main navigation" ref={navigation}>
        {links.map(link=><Link key={link.href} href={link.href} aria-current={active===link.label?'page':undefined} onClick={()=>setOpen(false)}>{link.label}</Link>)}
      </nav>
      <button className="nav-menu-toggle" id="nav-menu-toggle" type="button" ref={menu} aria-label={open?'Close navigation':'Open navigation'} aria-expanded={open} aria-controls="site-navigation" onClick={()=>setOpen(!open)}>
        {open?<X aria-hidden="true" />:<Menu aria-hidden="true" />}
      </button>
      <MarketingThemeToggle />
      <Link className="nav-action" href="/#playground">Try live demo</Link>
    </header>
  </>
}
