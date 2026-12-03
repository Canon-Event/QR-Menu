'use client'

import { useEffect, useState } from 'react'
import { Moon, Sun } from 'lucide-react'

type Theme = 'light' | 'dark'
const storageKey = 'wiit-home-theme'

// Marketing pages share the Home HTML's theme preference and CSS attribute.
export default function MarketingThemeToggle() {
  const [theme, setTheme] = useState<Theme>('light')

  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey)
      if (saved === 'dark' || saved === 'light') document.documentElement.dataset.theme = saved
    } catch { /* Keep the initial theme when storage is unavailable. */ }
    const sync = () => {
      const current = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
      setTheme(current)
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', current === 'dark' ? '#0c1523' : '#eef4fd')
    }
    const stored = (event: StorageEvent) => {
      if (event.key !== storageKey && event.key !== null) return
      document.documentElement.dataset.theme = event.newValue === 'dark' ? 'dark' : 'light'
    }
    const observer = new MutationObserver(sync)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    sync()
    window.addEventListener('storage', stored)
    return () => { observer.disconnect(); window.removeEventListener('storage', stored) }
  }, [])

  function toggle() {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'
    document.documentElement.dataset.theme = next
    setTheme(next)
    try { localStorage.setItem(storageKey, next) } catch { /* Theme still works when storage is unavailable. */ }
  }

  const label = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'
  return <button id="hero-theme-toggle" className="hero-theme-toggle" type="button" aria-label={label} title={label} aria-pressed={theme === 'dark'} onClick={toggle}>
    <Moon aria-hidden="true" /><Sun aria-hidden="true" />
    <span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
  </button>
}
