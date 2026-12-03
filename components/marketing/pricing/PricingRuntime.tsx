'use client'

import { useEffect } from 'react'
import { initializePricing } from './pricing-behavior'

export default function PricingRuntime() {
  useEffect(() => {
    const root = document.getElementById('wiit-pricing-page')
    if (!root) return
    const markup = root.innerHTML
    const cleanups: Array<() => void> = []
    const timers = new Set<number>(), frames = new Set<number>()
    let active = true
    const scopedDocument = new Proxy(document, {
      get(target, key) {
        if (key === 'body') return root
        if (key === 'querySelector') return root.querySelector.bind(root)
        if (key === 'querySelectorAll') return root.querySelectorAll.bind(root)
        if (key === 'getElementById') return (id: string) => root.querySelector('#' + CSS.escape(id))
        const value = Reflect.get(target, key, target)
        return typeof value === 'function' ? value.bind(target) : value
      },
    })
    const scope = {
      document: scopedDocument,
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
    }
    const dispose = () => {
      active = false
      cleanups.reverse().forEach(cleanup => cleanup())
      timers.forEach(id => window.clearTimeout(id))
      frames.forEach(id => window.cancelAnimationFrame(id))
      root.querySelectorAll('dialog[open]').forEach(dialog => HTMLDialogElement.prototype.close.call(dialog))
      root.getAnimations({ subtree: true }).forEach(animation => animation.cancel())
      root.innerHTML = markup
      delete root.dataset.enhanced
    }
    try {
      initializePricing(scope)
      root.dataset.enhanced = 'true'
    } catch (error) { dispose(); throw error }
    return dispose
  }, [])
  return null
}
