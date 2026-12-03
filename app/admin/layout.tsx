import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ShieldCheck } from 'lucide-react'
import { getSuperAdmin } from '@/lib/platform-admin'
import '@/components/marketing/marketing-font.css'
import './platform-admin.css'

export const metadata:Metadata={title:'WIIT Admin',robots:{index:false,follow:false}}
export const dynamic='force-dynamic'
export default async function AdminLayout({children}:{children:React.ReactNode}){
  const auth=await getSuperAdmin()
  if(auth.error?.status===401)redirect('/login?next=/admin')
  if(auth.error)return <main className="admin-denied"><ShieldCheck size={32}/><h1>Admin access is restricted.</h1><p>Sign in with an account approved by the platform administrator.</p><Link href="/login?next=/admin">Switch account</Link><Link href="/">Return to WIIT</Link></main>
  return children
}
