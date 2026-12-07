import './signs.css'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getOwnedRestaurant } from '@/lib/menu-api'
import SignsManager from '@/components/dashboard/SignsManager'
export const dynamic = 'force-dynamic'
export default async function SignsPage() {
  const auth = await getOwnedRestaurant('digital_menu')
  if ('error' in auth) {
    if (auth.error?.status === 401) redirect('/login?next=/dashboard/signs')
    return <main className="settings-page"><h1>Signs &amp; NFC</h1><p>Sign setup requires access to your restaurant’s digital menu.</p></main>
  }
  return <main className="settings-page"><header className="settings-header"><div><h1>Signs &amp; NFC</h1><p>Set up a permanent menu link for every table.</p></div><Link href="/dashboard/billing?tab=Tables">Manage tables →</Link></header><SignsManager /></main>
}
