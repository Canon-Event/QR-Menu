import { notFound } from 'next/navigation'
import AdminWorkspace from '@/components/admin/AdminWorkspace'
export const dynamic='force-dynamic'
export default async function AdminPage({params}:{params:Promise<{section?:string[]}>}){
  const parts=(await params).section||[],section=parts[0]||'overview'
  if(parts.length>1||!['overview','restaurants','subscriptions','plans','refunds','inbox','activity','health'].includes(section))notFound()
  return <AdminWorkspace section={section}/>
}
