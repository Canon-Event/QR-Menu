'use client'

import { useCallback, useEffect, useRef } from 'react'
import { useServiceQueue } from '@/components/staff/useServiceQueue'

type Kind = 'waiter' | 'water' | 'bill'
type Call = { state: 'idle' | 'requested' | 'acknowledged' | 'resolved' | 'unavailable'; detailed?: boolean; requests?: Partial<Record<Kind, { state: Call['state']; call?: string }>>; visit?: string; call?: string }
export default function WaiterButton({ slug, table, order }: { slug: string; table?: string | null; order?: string }) {
  const visit = useRef<string | undefined>(undefined)
  const read = useCallback(() => ({ slug, table, order, visit: visit.current, action: 'status' }), [slug, table, order])
  const { data, busy, message, act } = useServiceQueue<Call>('/api/public/waiter', read)
  useEffect(() => { if (data?.visit) visit.current = data.visit }, [data])
  if (!data || data.state === 'unavailable') return null
  const kinds: Kind[] = data.detailed ? ['waiter','water','bill'] : ['waiter']
  const labels = { waiter: 'Call waiter', water: 'Request water', bill: 'Request bill' }
  return <aside className="waiter-call" aria-label="Table service">
    {kinds.map(kind => {
      const request = data.requests?.[kind] || data
      const waiting = request.state === 'requested' || request.state === 'acknowledged'
      return <div key={kind}><button type="button" disabled={busy || waiting}
        onClick={() => void act({ ...read(), visit: data.visit, previous: request.call, action: kind === 'waiter' ? 'call' : kind })}>
        {waiting && kind === 'waiter' ? 'Waiter called' : labels[kind]}
      </button><span role="status">{request.state === 'requested' ? 'Request sent.' : request.state === 'acknowledged'
        ? 'Your waiter is on the way.' : request.state === 'resolved' ? 'Your request was handled.' : ''}</span></div>
    })}
    {message && <span role="alert">{message}</span>}
  </aside>
}
