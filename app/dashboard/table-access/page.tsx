import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createSupabaseServerClient } from '@/lib/supabase-server'
import TableAccessPanel from '@/components/staff/TableAccessPanel'
export const dynamic = 'force-dynamic'
export default async function TableAccessPage() {
  const client = await createSupabaseServerClient()
  const { data: { user } } = await client.auth.getUser()
  if (!user) redirect('/login?next=/dashboard/table-access')
  const { data } = await client.from('restaurants').select('id').eq('owner_id', user.id).limit(1).maybeSingle()
  if (!data) redirect('/dashboard/setup')
  return (
    <div className="table-access-workspace">
      <header className="table-access-header">
        <div>
          <h1>Table verification</h1>
          <p>Approve guest phones for ordering and see which tables have access.</p>
        </div>
        <nav className="table-access-links" aria-label="Table setup">
          <Link className="table-access-button table-access-nfc" href="/dashboard/signs">Set up NFC &amp; QR signs</Link>
          <Link className="table-access-button" href="/dashboard/billing?tab=Tables">Manage tables</Link>
        </nav>
      </header>
      <TableAccessPanel restaurantId={data.id} />
    </div>
  )
}
