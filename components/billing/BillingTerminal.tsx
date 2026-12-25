'use client'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Drumstick, Leaf } from 'lucide-react'
import { money, type Bill } from '@/lib/pos'
import type { State, Mutate } from './PosDashboard'
import { billPayload, hasDetails, type Category, type RegisterDish, type Register } from './register-drafts'

type Quote = Pick<Bill, 'gross_paise' | 'discount_paise' | 'cgst_paise' | 'state_tax_paise' | 'rounding_paise' | 'total_paise' | 'price_mode'>
type Props = {
  register: Register; dishes: RegisterDish[]; categories: Category[]; data: State; apiUrl: string
  busy: boolean; mutate: Mutate; canSend: boolean
  checkout: (payload: ReturnType<typeof billPayload>, cash: boolean, expected: number) => Promise<void>
}
function Sheet({ title, close, children, locked = false }: { title: string; close: () => void; children: ReactNode; locked?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog ref={ref} aria-label={title} className="register-dialog" onCancel={event => { event.preventDefault(); if (!locked) close() }}>
    <div className="register-dialog-head"><h2>{title}</h2><button type="button" aria-label={'Close ' + title} disabled={locked} onClick={close}>Close</button></div>
    {children}
  </dialog>
}

export default function BillingTerminal({ register, dishes, categories, data, apiUrl, busy, mutate, canSend, checkout }: Props) {
  const { draft, drafts, select, update, create, close } = register
  const root = useRef<HTMLDivElement>(null), search = useRef<HTMLInputElement>(null)
  const [small, setSmall] = useState(false), [cartOpen, setCartOpen] = useState(false)
  const [dialog, setDialog] = useState<'' | 'orders' | 'checkout' | 'tickets' | 'discard'>('')
  const [query, setQuery] = useState(''), [category, setCategory] = useState('*'), [list, setList] = useState(false)
  const [response, setResponse] = useState<{ key: string; quote?: Quote; error?: string } | null>(null)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const narrow = entry.contentRect.width < 820
      setSmall(narrow)
      if (!narrow) setCartOpen(false)
    })
    observer.observe(root.current!)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    function shortcuts(event: KeyboardEvent) {
      if (busy || dialog || document.querySelector('dialog[open]') || event.altKey || event.ctrlKey || event.metaKey || event.repeat) return
      if (event.key === 'F2' || (event.key === '/' && !(event.target as HTMLElement).closest('input,textarea,select,[contenteditable=true]'))) {
        event.preventDefault(); search.current?.focus()
      }
      if (event.key === 'F4' && data.settings?.enabled) { event.preventDefault(); create() }
    }
    document.addEventListener('keydown', shortcuts)
    return () => document.removeEventListener('keydown', shortcuts)
  })
  const menu = useMemo(() => dishes.filter(d => d.price != null), [dishes])
  const menuById = useMemo(() => new Map(menu.map(d => [d.id, d])), [menu])
  const groups = useMemo(() => {
    const known = new Set(categories.map(c => c.id)), counts = new Map<string, number>()
    for (const dish of menu) {
      const id = dish.category_id && known.has(dish.category_id) ? dish.category_id : '-'
      counts.set(id, (counts.get(id) || 0) + 1)
    }
    const values = [...categories]
    if (counts.has('-')) values.push({ id: '-', name: 'Uncategorised' })
    return [{ id: '*', name: 'All items', count: menu.length }, ...values.map(c => ({ ...c, count: counts.get(c.id) || 0 }))]
  }, [menu, categories])
  const filtered = menu.filter(d => (category === '*' || (category === '-' ? !categories.some(c => c.id === d.category_id) : category === d.category_id)) && d.name.toLowerCase().includes(query.trim().toLowerCase()))
  const quantity = new Map(draft.items.map(item => [item.dish_id, item.quantity]))
  const orders = data.orders.filter(o => !o.bill_id && o.status !== 'cancelled')
  const reserved = new Set(drafts.filter(entry => entry !== draft).flatMap(entry => entry.orderIds))
  const table = data.tables.find(t => t.id === draft.tableId)
  const sourceOrders = draft.orderIds.map(id => data.orders.find(o => o.id === id))
  const ticketOrders = orders.filter(o => draft.orderIds.includes(o.id) && !data.kitchen.some(t => t.order_number === o.order_number))
  const lines = [...quantity.values()].reduce((sum, q) => sum + q, 0) + sourceOrders.reduce((sum, o) => sum + (o?.items.reduce((n, item) => n + item.quantity, 0) || 0), 0)
  const filled = draft.items.length > 0 || draft.orderIds.length > 0
  let payload: ReturnType<typeof billPayload> | undefined
  let problem = ''
  try { payload = billPayload(draft, table?.name) } catch (err) { problem = (err as Error).message }
  if (draft.mode === 'Table' && !table?.visit) problem = 'Choose an open table visit.'
  if (draft.orderIds.some(id => !orders.some(o => o.id === id))) problem = 'Remove any orders that are no longer available.'
  const request = payload ? JSON.stringify({ action: 'preview', data: payload }) : ''
  const quoteKey = JSON.stringify([draft.number, request, data.settings?.tax_status, data.settings?.restaurant_class, data.settings?.price_mode])
  useEffect(() => {
    if (!filled || !request || problem || !data.settings?.enabled) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(apiUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: request, signal: controller.signal })
        const value = await res.json()
        if (!res.ok) throw new Error(value.error || 'Could not calculate total.')
        if (!controller.signal.aborted) setResponse({ key: quoteKey, quote: value.result })
      } catch (err) {
        if (!controller.signal.aborted) setResponse({ key: quoteKey, error: (err as Error).message })
      }
    }, 160)
    return () => { clearTimeout(timer); controller.abort() }
  }, [request, quoteKey, apiUrl, problem, filled, data.settings?.enabled, retry])
  const quote = !problem && response?.key === quoteKey ? response.quote : undefined
  const quoteError = problem || (response?.key === quoteKey && response.error)
  const amount = (key: keyof Omit<Quote, 'price_mode'>) => quote ? money(quote[key]) : filled ? '…' : money(0)
  function changeQuantity(id: string, delta: number) {
    const count = Math.min(99, (quantity.get(id) || 0) + delta)
    const items = draft.items.filter(item => item.dish_id !== id)
    if (quantity.has(id) && count > 0) update({ items: draft.items.map(item => item.dish_id === id ? { ...item, quantity: count } : item) })
    else update({ items: count > 0 ? [...items, { dish_id: id, quantity: count }] : items })
  }
  function chooseTable(id: string) {
    const visit = data.tables.find(t => t.id === id)?.visit
    const oldIds = new Set(data.orders.filter(o => table?.visit && o.visit_id === table.visit.id).map(o => o.id))
    const attached = visit ? orders.filter(o => o.visit_id === visit.id && !reserved.has(o.id)).map(o => o.id) : []
    update({ tableId: id, orderIds: [...new Set([...draft.orderIds.filter(order => !oldIds.has(order)), ...attached])], customer_name: visit?.guest_name || draft.customer_name })
  }
  async function submit(cash: boolean) {
    if (!payload || !quote || busy) return
    setDialog(''); setCartOpen(false)
    await checkout(payload, cash, Number(quote.total_paise))
  }
  const cart = <>
    <div className="register-cart-head"><h2>Order {draft.number}</h2><div className="register-types">
      <label>Order type<select value={draft.mode} onChange={e => { const mode = e.target.value as 'Counter' | 'Table'; if (mode === 'Counter') chooseTable(''); update({ mode }) }}><option>Counter</option><option>Table</option></select></label>
      {draft.mode === 'Table' && <label>Open table<select value={draft.tableId} onChange={e => chooseTable(e.target.value)}><option value="">Select table</option>{data.tables.filter(t => t.visit).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}
    </div></div>
    <div className="register-cart-body">
      {!filled && <p className="register-empty">Add a dish or include a QR order to start this bill.</p>}
      {draft.items.map(item => { const dish = menuById.get(item.dish_id), name = dish?.name || 'Unavailable dish'
        return <div className="register-line" key={item.dish_id}><div><b>{name}</b><strong>{dish && money(Math.round(Number(dish.price) * 100) * item.quantity)}</strong></div>
          <div><span className="register-step"><button aria-label={'Decrease ' + name} disabled={item.quantity === 1} onClick={() => changeQuantity(item.dish_id, -1)}>−</button><output>{item.quantity}</output><button aria-label={'Increase ' + name} disabled={item.quantity >= 99} onClick={() => changeQuantity(item.dish_id, 1)}>+</button></span><button className="register-link" onClick={() => update({ items: draft.items.filter(i => i !== item) })} aria-label={'Remove ' + name}>Remove</button></div>
        </div>
      })}
      {draft.orderIds.map((id, i) => <div className="register-line" key={id}><div><b>{sourceOrders[i] ? 'QR #' + sourceOrders[i]!.order_number : 'Unavailable QR order'}</b><button className="register-link" onClick={() => update({ orderIds: draft.orderIds.filter(value => value !== id) })}>Unlink</button></div><small>{sourceOrders[i]?.items.map(item => item.quantity + ' × ' + item.name).join(', ')}</small></div>)}
      <details key={draft.number}><summary>Customer, discount & notes</summary>
        <label>Guest / business name<input maxLength={100} value={draft.customer_name} onChange={e => update({ customer_name: e.target.value })} /></label>
        <label>Discount (₹)<input inputMode="decimal" value={draft.discount} onChange={e => update({ discount: e.target.value })} /></label>
        <label>Bill note<textarea maxLength={500 - (table ? table.name.length + 1 : 0)} value={draft.note} onChange={e => update({ note: e.target.value })} /></label>
        <details><summary>Business invoice details</summary><label>Recipient GSTIN<input maxLength={15} value={draft.customer_gstin} onChange={e => update({ customer_gstin: e.target.value.toUpperCase() })} /></label>
        <label>Recipient address<textarea maxLength={500} value={draft.customer_address} onChange={e => update({ customer_address: e.target.value })} /></label></details>
      </details>
      {drafts.length > 1 || hasDetails(draft) ? <button className="register-link" onClick={() => hasDetails(draft) ? setDialog('discard') : close()}>Discard draft</button> : null}
    </div>
    <footer className="register-totals">
      {quoteError && <p role="alert">{quoteError} {!problem && <button onClick={() => setRetry(r => r + 1)}>Retry</button>}</p>}
      <dl><div><dt>Subtotal</dt><dd>{amount('gross_paise')}</dd></div>
        {!!quote?.discount_paise && <div><dt>Discount</dt><dd>−{amount('discount_paise')}</dd></div>}
        <div><dt>GST{quote?.price_mode === 'inclusive' ? ' (included)' : ''}</dt><dd>{quote ? money(Number(quote.cgst_paise) + Number(quote.state_tax_paise)) : filled ? '…' : money(0)}</dd></div>
        {!!quote?.rounding_paise && <div><dt>Rounding</dt><dd>{amount('rounding_paise')}</dd></div>}
        <div className="register-payable"><dt>Payable</dt><dd>{amount('total_paise')}</dd></div></dl>
      <div className="register-actions"><button disabled={!hasDetails(draft)} onClick={() => { create(); setCartOpen(false) }}>Hold</button>
        {canSend && data.settings?.kitchen_enabled && <button disabled={!ticketOrders.length} title="Send an included order to the kitchen" onClick={() => setDialog('tickets')}>KOT</button>}
        <button className="pos-primary" disabled={!quote || !!quoteError} onClick={() => setDialog('checkout')}>Pay & print</button></div>
    </footer>
  </>
  return <div className="register" ref={root}>
    <fieldset className="register-orders" disabled={busy}><label>Active order<select aria-label="Active order" value={draft.number} onChange={e => select(Number(e.target.value))}>{drafts.map(d => <option key={d.number} value={d.number}>Order {d.number}{d.tableId ? ' · ' + (data.tables.find(t => t.id === d.tableId)?.name || 'Table') : d.customer_name ? ' · ' + d.customer_name : ''}</option>)}</select></label>
      <button onClick={() => create()} title="New order (F4)">+ New order</button><button onClick={() => setDialog('orders')}>QR orders ({orders.length})</button></fieldset>
    <fieldset className="register-work" disabled={busy}>
      {!small && <nav className="register-categories" aria-label="Menu categories"><h2>Categories</h2>{groups.map(c => <button key={c.id} aria-pressed={category === c.id} onClick={() => setCategory(c.id)}>{c.name}<span>{c.count}</span></button>)}</nav>}
      <section className="register-catalog"><header><div className="register-search"><input ref={search} type="search" aria-label="Search dishes" placeholder="Search dishes" value={query} onChange={e => setQuery(e.target.value)} /><kbd>F2</kbd></div>
        <button aria-label="List view" aria-pressed={list} onClick={() => setList(!list)}>{list ? 'Grid view' : 'List view'}</button>
        {small && <select aria-label="Menu category" value={category} onChange={e => setCategory(e.target.value)}>{groups.map(c => <option key={c.id} value={c.id}>{c.name} ({c.count})</option>)}</select>}</header>
        <div className="register-results"><div className={'register-dishes' + (list ? ' is-list' : '')}>{filtered.map(d => {
          const count = quantity.get(d.id) || 0
          const diet = typeof d.is_veg === 'boolean' ? (d.is_veg ? 'Vegetarian' : 'Non-vegetarian') : undefined
          const DietIcon = d.is_veg ? Leaf : Drumstick
          return <button className="register-dish" key={d.id} aria-label={'Add ' + d.name} aria-description={diet} disabled={count >= 99} data-selected={count > 0} onClick={() => changeQuantity(d.id, 1)}>
            {d.image_url && <img src={d.image_url} alt="" loading="lazy" decoding="async" />}
            <span className="register-dish-info"><strong>{d.name}</strong><small>{diet && <span className="register-diet" data-veg={d.is_veg} title={diet} aria-hidden="true"><DietIcon size={17} strokeWidth={2.25} /></span>}{money(Math.round(Number(d.price) * 100))}</small></span>
            <span className="register-add">{count ? count + ' ×' : '+'}</span></button>
        })}</div>{!filtered.length && <p>{menu.length ? 'No dishes match this filter.' : 'No available dishes with prices.'}</p>}</div>
      </section>
      {!small && <aside className="register-cart" aria-label="Current bill">{cart}</aside>}
    </fieldset>
    {small && <button className="register-cart-toggle pos-primary" disabled={busy} onClick={() => setCartOpen(true)}>View bill · {lines} items <strong>{amount('total_paise')}</strong></button>}
    {small && cartOpen && <Sheet title="Current bill" close={() => setCartOpen(false)}><div className="register-cart">{cart}</div></Sheet>}
    {dialog === 'orders' && <Sheet title="Unbilled QR orders" close={() => setDialog('')}><div className="register-dialog-body">{orders.length ? orders.map(o => <label key={o.id} className="pos-choice"><input type="checkbox" checked={draft.orderIds.includes(o.id)} disabled={reserved.has(o.id)} onChange={e => update({ orderIds: e.target.checked ? [...draft.orderIds, o.id] : draft.orderIds.filter(id => id !== o.id) })} /><span><b>#{o.order_number} · {o.customer_name}</b><small>{reserved.has(o.id) ? 'In another draft' : o.items.map(i => i.quantity + ' × ' + i.name).join(', ')}</small></span><span>{money(Math.round(Number(o.total) * 100))}</span></label>) : <p>No unbilled orders.</p>}</div><button className="pos-primary" onClick={() => setDialog('')}>Done</button></Sheet>}
    {dialog === 'tickets' && <Sheet title="Send kitchen ticket" locked={busy} close={() => setDialog('')}>{ticketOrders.map(o => <button key={o.id} disabled={busy} onClick={async () => { await mutate('kitchen_send', { order_id: o.id }); setDialog('') }}>Send QR #{o.order_number}</button>)}</Sheet>}
    {dialog === 'discard' && <Sheet title={'Discard order ' + draft.number + '?'} close={() => setDialog('')}><p>This clears the draft from this terminal.</p><button onClick={() => setDialog('')}>Keep order</button><button onClick={() => { close(); setDialog(''); setCartOpen(false) }}>Discard order</button></Sheet>}
    {dialog === 'checkout' && <Sheet title="Checkout" close={() => setDialog('')}><p className="register-checkout-total">Payable <strong>{amount('total_paise')}</strong></p><button disabled={busy || !quote} className="pos-primary" onClick={() => void submit(true)}>Confirm cash received & print</button><button disabled={busy || !quote} onClick={() => void submit(false)}>Issue invoice only</button><p>For UPI, card or split payments, issue the invoice and open its payment record.</p></Sheet>}
  </div>
}

