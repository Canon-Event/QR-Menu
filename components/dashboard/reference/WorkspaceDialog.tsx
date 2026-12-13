'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { X } from 'lucide-react'
import NotificationCenter from '@/components/notifications/NotificationCenter'
import { createSupabaseBrowserClient } from '@/lib/supabase-browser'
import { detachNotificationPush } from '@/lib/notification-push-client'
import { templates, type OverviewDish, type WorkspaceIdentity } from './render'

export type WorkspaceDialogState = { kind: 'dish'; dish?: OverviewDish } | { kind: 'stock'; ingredient: {id:string;name:string;quantity:number;unit:string} } | { kind: 'template'; id: string } | { kind: 'notifications' } | { kind: 'profile' }
export default function WorkspaceDialog({ state, identity, onClose, onSaved }: { state: WorkspaceDialogState | null; identity: WorkspaceIdentity; onClose: () => void; onSaved: (message: string) => void }) {
  const modal = useRef<HTMLDialogElement>(null), router = useRouter()
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  useEffect(() => { setError(''); if (state) modal.current?.showModal(); else modal.current?.close() }, [state])
  function close() { if (busy) return; modal.current?.close(); onClose() }
  async function mutate(url: string, method: string, body: object) {
    const response = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const result = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(result.error || 'Could not save changes. Please try again.')
    return result
  }
  async function saveDish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy || state?.kind !== 'dish') return
    const values = new FormData(event.currentTarget)
    setBusy(true); setError('')
    try {
      await mutate('/api/menu/dishes', state.dish ? 'PATCH' : 'POST', { ...(state.dish ? { id: state.dish.id } : {}), name: values.get('name'), description: values.get('description'), price: Number(values.get('price')), categoryId: values.get('category') || null, isVeg: values.get('diet') === 'veg', isAvailable: values.get('available') === 'yes' })
      onSaved(state.dish ? 'Dish updated.' : 'Dish added to your menu.')
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save dish.') } finally { setBusy(false) }
  }
  async function applyTemplate(id: string) {
    if (busy) return
    setBusy(true); setError('')
    try { await mutate('/api/settings', 'PATCH', { section: 'template', template: id }); onSaved('Your menu design has been updated.') }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not update design.') } finally { setBusy(false) }
  }
  async function saveStock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy || state?.kind !== 'stock') return
    const values = new FormData(event.currentTarget)
    setBusy(true); setError('')
    try { await mutate('/api/inventory/ingredients', 'PATCH', { id: state.ingredient.id, expectedQuantity: state.ingredient.quantity, quantity: values.get('quantity') }); onSaved('Stock updated.') }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not update stock.') } finally { setBusy(false) }
  }
  async function signOut() {
    setBusy(true); setError('')
    try { await detachNotificationPush(); const { error: failure } = await createSupabaseBrowserClient().auth.signOut(); if (failure) throw failure; router.push('/login'); router.refresh() }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not sign out.'); setBusy(false) }
  }
  const title = state?.kind === 'dish' ? state.dish ? 'Edit dish' : 'Add a new dish' : state?.kind === 'stock' ? 'Update stock' : state?.kind === 'template' ? templates.find(item => item.id === state.id)?.name : state?.kind === 'notifications' ? 'Notifications' : 'Your restaurant'
  return <dialog id="modal" ref={modal} aria-labelledby="modal-title" onCancel={event => { event.preventDefault(); close() }} onClick={event => { if (event.target === modal.current) { const box = modal.current.getBoundingClientRect(); if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) close() } }}>
    <div className="modal-top"><div suppressHydrationWarning><span className="overline">Your workspace</span><h2 id="modal-title" suppressHydrationWarning>{title}</h2></div><button className="icon-button" type="button" aria-label="Close dialog" disabled={busy} onClick={close}><X size={20} strokeWidth={1.7} /></button></div>
    <div id="modal-body">
      {state?.kind === 'dish' && <form id="workspace-dish-form" key={state.dish?.id || 'new'} onSubmit={saveDish}><fieldset disabled={busy} className="dashboard-dialog-fields">
        <div className="field"><label htmlFor="workspace-dish-name">Dish name</label><input id="workspace-dish-name" name="name" defaultValue={state.dish?.name || ''} maxLength={120} required autoFocus /></div>
        <div className="field"><label htmlFor="workspace-dish-description">Description</label><textarea id="workspace-dish-description" name="description" defaultValue={state.dish?.description || ''} maxLength={500} /></div>
        <div className="form-grid"><div className="field"><label htmlFor="workspace-dish-price">Price (₹)</label><input id="workspace-dish-price" name="price" type="number" min="0" max="1000000" step="0.01" defaultValue={state.dish?.price ?? ''} required /></div><div className="field"><label htmlFor="workspace-dish-category">Category</label><select id="workspace-dish-category" name="category" defaultValue={state.dish?.category_id || ''}><option value="">Uncategorized</option>{identity.categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select></div></div>
        <div className="form-grid"><div className="field"><label htmlFor="workspace-dish-diet">Diet</label><select id="workspace-dish-diet" name="diet" defaultValue={state.dish?.is_veg === false ? 'nonveg' : 'veg'}><option value="veg">Vegetarian</option><option value="nonveg">Non-vegetarian</option></select></div><div className="field"><label htmlFor="workspace-dish-available">Availability</label><select id="workspace-dish-available" name="available" defaultValue={state.dish?.is_available === false ? 'no' : 'yes'}><option value="yes">Available</option><option value="no">Hidden</option></select></div></div>
        <p className="field-error" role="alert">{error}</p><div className="action-row"><button className="button" type="submit">{busy ? 'Saving…' : 'Save dish'}</button><button className="button secondary" type="button" onClick={close}>Cancel</button></div>
      </fieldset></form>}
      {state?.kind === 'template' && <><div className="preview-design-hero" data-design={state.id}><img src={`/assets/dashboard/cover-${state.id}.webp`} alt="" /><div><small>Good food. Good company.</small><h3>{identity.name}</h3><span>Menu</span></div></div><p className="helper-copy">A different look. Still your restaurant, your food, your story.</p><p className="field-error" role="alert">{error}</p><div className="action-row"><button className="button" disabled={busy} onClick={() => applyTemplate(state.id)}>{busy ? 'Saving…' : 'Use this design'}</button><a className="button secondary" href={`/dashboard/menu-preview?template=${state.id}`} target="_blank" rel="noreferrer">View guest menu</a><Link className="text-button" onClick={close} href={`/dashboard/templates/${state.id}/edit`}>Customize design</Link></div></>}
      {state?.kind === 'notifications' && <><NotificationCenter /><Link className="text-button" onClick={close} href="/dashboard/notifications">Open history &amp; notification preferences</Link></>}
      {state?.kind === 'stock' && <form onSubmit={saveStock}><div className="field"><label htmlFor="workspace-stock-quantity">{state.ingredient.name} ({state.ingredient.unit})</label><input id="workspace-stock-quantity" autoFocus required name="quantity" type="number" min="0" max="1000000000" step="0.001" defaultValue={Number(state.ingredient.quantity)} disabled={busy} /></div><p className="field-error" role="alert">{error}</p><div className="action-row"><button className="button" disabled={busy}>{busy ? 'Saving…' : 'Update stock'}</button><button className="button secondary" type="button" disabled={busy} onClick={close}>Cancel</button></div></form>}
      {state?.kind === 'profile' && <><p className="helper-copy">Signed in as {identity.owner}.</p><h3>{identity.name}</h3><p className="helper-copy">{identity.plan} workspace</p><div className="action-row"><Link className="button" onClick={close} href="/dashboard/settings">Restaurant settings</Link><Link className="button secondary" onClick={close} href="/plans">Manage plan</Link><button className="text-button" disabled={busy} onClick={signOut}>{busy ? 'Signing out…' : 'Sign out'}</button></div><p className="field-error" role="alert">{error}</p></>}
    </div>
  </dialog>
}
