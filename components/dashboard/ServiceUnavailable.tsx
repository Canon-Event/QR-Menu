import Link from 'next/link'
import { ShieldAlert } from 'lucide-react'
import { serviceCatalog,type ServiceKey } from '@/lib/service-catalog'
import './service-unavailable.css'
export default function ServiceUnavailable({service,suspended=false,unavailable=false}:{service?:ServiceKey;suspended?:boolean;unavailable?:boolean}){
  const label=serviceCatalog.find(s=>s.key===service)?.name||'Restaurant services'
  return <main className="service-unavailable"><ShieldAlert size={32}/><p>WORKSPACE ACCESS</p><h1>{unavailable?'Access could not be verified.':suspended?'Restaurant service access is suspended.':label+' is not included in your access.'}</h1><div>{unavailable?'Please try again shortly or contact support if this continues.':'Contact the platform administrator to review your access. Your saved data is retained.'}</div><nav><Link href="/plans">Manage subscription</Link><Link href="/contact">Contact support</Link></nav></main>
}
