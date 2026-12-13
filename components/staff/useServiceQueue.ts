'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

/** Poll one visible service screen. A write supersedes any older read. */
export function useServiceQueue<T>(url: string, readBody?: () => object) {
  const [data, setData] = useState<T | null>(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const active = useRef(false)
  const writing = useRef(false)
  const retryAt = useRef(0)
  const current = useRef<AbortController | null>(null)
  const send = useCallback(async (body?: object) => {
    current.current?.abort()
    const controller = new AbortController()
    current.current = controller
    const timer = setTimeout(() => controller.abort(), 12000)
    try {
      const response = await fetch(url, {
        method: body ? 'POST' : 'GET', cache: 'no-store', signal: controller.signal,
        ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
      })
      const result = await response.json()
      if (!active.current || current.current !== controller) return null
      if (response.status === 429) retryAt.current = Date.now() + Number(response.headers.get('Retry-After') || 60) * 1000
      if ([401,403].includes(response.status)) setData(null)
      if (!response.ok) throw new Error(result.error || 'Unable to update service.')
      setMessage('')
      return result
    } catch (error) {
      if (active.current && current.current === controller) setMessage(controller.signal.aborted ? 'Connection timed out. Retrying.' : error instanceof Error ? error.message : 'Check your connection.')
      return null
    } finally { clearTimeout(timer); if (current.current === controller) current.current = null }
  }, [url])
  const refresh = useCallback(async () => {
    if (document.hidden || writing.current || current.current || Date.now() < retryAt.current) return
    const result = await send(readBody?.())
    if (result && active.current) setData(result)
  }, [send, readBody])
  useEffect(() => {
    active.current = true
    void refresh()
    const timer = setInterval(refresh, 5000)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('online', refresh)
    return () => {
      active.current = false
      clearInterval(timer)
      current.current?.abort()
      current.current = null
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('online', refresh)
    }
  }, [refresh])
  async function act(body: object) {
    if (writing.current || Date.now() < retryAt.current) return
    writing.current = true
    setBusy(true)
    try {
      const result = await send(body)
      if (result && active.current) {
        if (readBody) setData(result)
        else {
          const fresh = await send()
          if (fresh && active.current) setData(fresh)
        }
      }
    } finally { writing.current = false; if (active.current) setBusy(false) }
  }
  return { data, busy, message, act }
}

