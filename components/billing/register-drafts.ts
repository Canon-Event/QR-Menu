import { useEffect, useRef, useState } from 'react'
import { paise } from '@/lib/pos'

export type RegisterDish = { id: string; name: string; price: number | null; category_id?: string | null; is_veg?: boolean | null; image_url?: string | null }
export type Category = { id: string; name: string }
export type Draft = {
  number: number
  items: { dish_id: string; quantity: number }[]
  orderIds: string[]
  tableId: string
  mode: 'Counter' | 'Table'
  customer_name: string
  customer_address: string
  customer_gstin: string
  note: string
  discount: string
}
function blank(number: number): Draft {
  return { number, items: [], orderIds: [], tableId: '', mode: 'Counter', customer_name: '', customer_address: '', customer_gstin: '', note: '', discount: '' }
}
export function hasDetails(draft: Draft) {
  return Boolean(draft.items.length || draft.orderIds.length || draft.tableId || draft.note || draft.customer_name || draft.customer_address || draft.customer_gstin || draft.discount)
}
export function billPayload(draft: Draft, tableName?: string) {
  return { items: draft.items, order_ids: draft.orderIds, customer_name: draft.customer_name, customer_address: draft.customer_address, customer_gstin: draft.customer_gstin.trim().toUpperCase(), note: [tableName, draft.note].filter(Boolean).join('\n'), discount_paise: paise(draft.discount || '0') }
}
export function useRegisterDrafts() {
  const next = useRef(2)
  const [drafts, setDrafts] = useState<Draft[]>(() => [blank(1)])
  const [active, select] = useState(1)
  const draft = drafts.find(entry => entry.number === active) || drafts[0]
  const unsaved = drafts.some(hasDetails)
  useEffect(() => {
    if (!unsaved) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [unsaved])
  function update(change: Partial<Draft>) {
    setDrafts(current => current.map(entry => entry.number === draft.number ? { ...entry, ...change } : entry))
  }
  function create(change: Partial<Draft> = {}) {
    const fresh = { ...blank(next.current++), ...change }
    setDrafts(current => [...current, fresh])
    select(fresh.number)
  }
  function close() {
    const remaining = drafts.filter(entry => entry.number !== draft.number)
    if (!remaining.length) remaining.push(blank(next.current++))
    setDrafts(remaining)
    select(remaining[0].number)
  }
  return { drafts, draft, select, update, create, close }
}
export type Register = ReturnType<typeof useRegisterDrafts>

