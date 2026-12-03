'use client'

import { useEffect } from 'react'
import { initializeHome } from './home-behavior'

// The approved demos own this static HTML subtree. React owns its route lifecycle.
export default function HomeRuntime() {
  useEffect(() => {
    const root = document.getElementById('wiit-home-page')
    if (!root) return
    const originalMarkup = root.innerHTML
    const cleanups: Array<() => void> = []
    const frames = new Set<number>()
    const timers = new Set<number>()
    let active = true
    const previousTheme = document.documentElement.getAttribute('data-theme')
    const previousScroll = document.documentElement.getAttribute('data-scroll-motion')
    const globals = window as unknown as Record<string, unknown>
    const keys = ['wiitScrollTo', 'wiitPreviewState', 'wiitNativePhone']
    const previousGlobals = keys.map(key => globals[key])
    const scopedDocument = new Proxy(document, {
      get(target, key) {
        if (key === 'body') return root
        if (key === 'querySelector') return (selector: string) => selector.startsWith('meta[') ? document.querySelector(selector) : root.querySelector(selector)
        if (key === 'querySelectorAll') return root.querySelectorAll.bind(root)
        if (key === 'getElementById') return (id: string) => root.querySelector('#' + CSS.escape(id))
        const value = Reflect.get(target, key, target)
        return typeof value === 'function' ? value.bind(target) : value
      },
    })
    const scope = {
      document: scopedDocument,
      window,
      listen(target: EventTarget, type: string, listener: EventListener, options?: boolean | AddEventListenerOptions) {
        target.addEventListener(type, listener, options)
        cleanups.push(() => target.removeEventListener(type, listener, options))
      },
      setTimeout(callback: () => void, delay?: number) {
        const id = window.setTimeout(() => { timers.delete(id); if (active) callback() }, delay)
        timers.add(id)
        return id
      },
      clearTimeout(id: number) { window.clearTimeout(id); timers.delete(id) },
      requestAnimationFrame(callback: FrameRequestCallback) {
        const id = window.requestAnimationFrame(time => { frames.delete(id); if (active) callback(time) })
        frames.add(id)
        return id
      },
      cancelAnimationFrame(id: number) { window.cancelAnimationFrame(id); frames.delete(id) },
      queueMicrotask(callback: () => void) { window.queueMicrotask(() => { if (active) callback() }) },
      MutationObserver: class extends MutationObserver {
        constructor(callback: MutationCallback) { super(callback); cleanups.push(() => this.disconnect()) }
      },
      ResizeObserver: class extends ResizeObserver {
        constructor(callback: ResizeObserverCallback) { super(callback); cleanups.push(() => this.disconnect()) }
      },
      IntersectionObserver: class extends IntersectionObserver {
        constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
          super(callback, options); cleanups.push(() => this.disconnect())
        }
      },
    }
    const dispose = () => {
      active = false
      cleanups.reverse().forEach(cleanup => cleanup())
      frames.forEach(id => cancelAnimationFrame(id))
      timers.forEach(id => clearTimeout(id))
      root.querySelectorAll('dialog[open]').forEach(dialog => HTMLDialogElement.prototype.close.call(dialog))
      root.getAnimations({ subtree: true }).forEach(animation => animation.cancel())
      keys.forEach((key, index) => {
        if (previousGlobals[index] === undefined) delete globals[key]
        else globals[key] = previousGlobals[index]
      })
      if (previousTheme === null) document.documentElement.removeAttribute('data-theme')
      else document.documentElement.setAttribute('data-theme', previousTheme)
      if (previousScroll === null) document.documentElement.removeAttribute('data-scroll-motion')
      else document.documentElement.setAttribute('data-scroll-motion', previousScroll)
      // Strict Mode runs setup/cleanup/setup. Reinitialize from untouched source.
      root.innerHTML = originalMarkup
    }
    try { initializeHome(scope) } catch (error) { dispose(); throw error }
    return dispose
  }, [])
  return null
}
