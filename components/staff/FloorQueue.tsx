'use client'

import { useEffect, useRef, useState } from 'react'
import { useServiceQueue } from './useServiceQueue'
import { playNotificationTone } from '@/lib/notification-audio'

type Call = { kind?: 'waiter' | 'water' | 'bill'; id: string; table: string; since: string; state: 'requested' | 'acknowledged' }
type Ticket = { id: string; table: string | null; guest: string; since: string; number: number; version: number; lines: { name: string; quantity: number }[] }
function minutes(since: string) { return Math.max(0, Math.floor((Date.now() - Date.parse(since)) / 60000)) }
export default function FloorQueue({ restaurantId }: { restaurantId: string }) {
  const { data, busy, message, act } = useServiceQueue<{ calls: Call[]; tickets: Ticket[]; cleaning?: { id: string; table: string }[] }>(`/api/staff/floor?restaurant=${restaurantId}`)
  const audio = useRef<AudioContext | null>(null)
  const seen = useRef<Set<string> | null>(null)
  const [sound, setSound] = useState(false)
  const [audioError, setAudioError] = useState('')
  useEffect(() => () => { void audio.current?.close() }, [])
  useEffect(() => {
    if (!data) return
    const ids = data.calls.filter(call => call.state === 'requested').map(call => call.id)
    if (seen.current && sound && audio.current?.state === 'running' && ids.some(id => !seen.current!.has(id))) {
      playNotificationTone(audio.current, 'waiter.call', 0.35)
    }
    seen.current = new Set(ids)
  }, [data, sound])
  async function toggleSound() {
    try {
      if (!sound) {
        audio.current ||= new AudioContext()
        await audio.current.resume()
        playNotificationTone(audio.current, 'waiter.call', 0.35)
      }
      setAudioError('')
      setSound(!sound)
    } catch { setAudioError('Sound is unavailable on this device.') }
  }
  return <section className="pos-panel floor-service"><header className="pos-section-heading"><h2>Floor service</h2>
    <button type="button" aria-pressed={sound} onClick={toggleSound}>Call bell {sound ? 'on' : 'off'}</button></header>
    {(message || audioError) && <p role="alert">{message || audioError}</p>}
    {!data ? <p>Waiting for floor updates…</p> : <div className="floor-columns">
      <section><h3>Table calls ({data.calls.length})</h3>{data.calls.length === 0 && <p>No open calls.</p>}
        {data.calls.map(call => <article key={call.id}><strong>{call.table} · {{ water: 'Water', bill: 'Bill', waiter: 'Waiter' }[call.kind || 'waiter']}</strong><p>{call.state === 'requested' ? 'Waiting for help' : 'Waiter on the way'} · {minutes(call.since)} min</p>
          <button disabled={busy} onClick={() => void act({ id: call.id, action: call.state === 'requested' ? 'acknowledge' : 'resolve' })}>{call.state === 'requested' ? 'On my way' : 'Mark handled'}</button></article>)}</section>
      {Boolean(data.cleaning?.length) && <section><h3>Needs cleaning</h3>
        {data.cleaning?.map(task => <article key={task.id}><strong>{task.table}</strong>
          <button disabled={busy} onClick={() => void act({ action: 'clean', id: task.id })}>Mark clean</button></article>)}</section>}
      <section><h3>Ready to serve ({data.tickets.length})</h3>{data.tickets.length === 0 && <p>No food waiting for pickup.</p>}
        {data.tickets.map(ticket => <article key={ticket.id}><strong>{ticket.table || 'Unassigned'} · #{ticket.number}</strong><p>{ticket.guest} · Ready {minutes(ticket.since)} min ago</p>
          <ul>{ticket.lines.map((line,i) => <li key={i}>{line.quantity} × {line.name}</li>)}</ul>
          <button className="pos-primary" disabled={busy} onClick={() => void act({ id: ticket.id, version: ticket.version, action: 'serve' })}>Mark served</button></article>)}</section>
    </div>}</section>
}
