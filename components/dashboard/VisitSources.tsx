import { createSupabaseServerClient } from '@/lib/supabase-server'
export default async function VisitSources({ restaurantId, from, to }: { restaurantId: string; from?: string; to?: string }) {
  const today = new Date().toISOString().slice(0,10)
  const valid = (s?: string): s is string => Boolean(s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0,10) === s)
  const end = valid(to) ? to : today
  const start = valid(from) && from <= end ? from : new Date(Date.parse(end) - 29 * 86400000).toISOString().slice(0,10)
  const client = await createSupabaseServerClient()
  const sources = ['qr','nfc','direct','unknown'] as const
  const counts = await Promise.all(sources.map(source => client.from('menu_visits').select('*', { count: 'exact', head: true }).eq('restaurant_id', restaurantId).eq('source', source).gte('visited_on',start).lte('visited_on',end)))
  return <section className="analytics-panel"><h2>How guests opened the menu</h2><form style={{ display: 'flex', gap: 16, flexWrap: 'wrap', margin: '16px 0' }} method="get"><label>From <input type="date" name="from" defaultValue={start} required /></label><label>To <input type="date" name="to" defaultValue={end} required /></label><button type="submit">Apply dates</button></form><p>First recorded source per visitor per UTC day. This date range applies to the source breakdown below.</p>{counts.some(r => r.error) ? <p role="alert">Source reporting is unavailable. Check the NFC migration.</p> : <div className="analytics-metrics">{sources.map((source,i) => <div key={source}><small>{source === 'qr' ? 'QR' : source === 'nfc' ? 'NFC' : source === 'direct' ? 'Direct' : 'Unknown / historical'}</small><b>{counts[i].count || 0}</b></div>)}</div>}</section>
}
