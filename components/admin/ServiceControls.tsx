'use client'

import { useEffect,useState } from 'react'
import { Check,RefreshCw,ShieldCheck,SlidersHorizontal } from 'lucide-react'
import { serviceCatalog,type ServiceFlags,type ServiceKey } from '@/lib/service-catalog'

type Model={plans?:Array<{tier:number;features:ServiceFlags;revision:number;restaurants:number}>;restaurantId?:string;name?:string;tier?:number;enabled?:boolean;features?:ServiceFlags;planDefaults?:ServiceFlags;overrides?:Partial<Record<ServiceKey,boolean>>;revision?:number}
export default function ServiceControls({restaurantId,initialTier=1,embedded=false,headingId,onStateChange}:{restaurantId?:string;initialTier?:number;embedded?:boolean;headingId?:string;onStateChange?:(state:{busy:boolean;dirty:boolean})=>void}){
  const [model,setModel]=useState<Model|null>(null),[tier,setTier]=useState(initialTier),[flags,setFlags]=useState<Record<string,boolean|null>>({}),[enabled,setEnabled]=useState(true)
  const [busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState(''),[version,setVersion]=useState(0),[dirty,setDirty]=useState(false)
  useEffect(()=>{onStateChange?.({busy,dirty})},[busy,dirty,onStateChange])
  useEffect(()=>{
    const controller=new AbortController();setLoading(true);setError('')
    fetch('/api/admin/services'+(restaurantId?'?restaurant='+encodeURIComponent(restaurantId):''),{cache:'no-store',signal:controller.signal}).then(async r=>{const d=await r.json();if(!r.ok)throw new Error(d.error||'Could not load service settings.');setModel(d);setDirty(false)}).catch(e=>{if(!controller.signal.aborted)setError(e.message)}).finally(()=>{if(!controller.signal.aborted)setLoading(false)})
    return ()=>controller.abort()
  },[restaurantId,version])
  useEffect(()=>{if(!model)return;setFlags(restaurantId?model.overrides||{}:model.plans?.find(p=>p.tier===tier)?.features||{});setEnabled(model.enabled!==false);setDirty(false)},[model,tier,restaurantId])
  const selected=model?.plans?.find(p=>p.tier===tier)
  const names=['','Free','Standard','Premium']
  async function save(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault();if(busy||!model)return
    const form=event.currentTarget,reason=String(new FormData(form).get('reason')||'').trim()
    setBusy(true);setError('');setNotice('')
    try{
      const data=restaurantId?{restaurant_id:restaurantId,enabled,overrides:flags,revision:model.revision}:{tier,features:flags,revision:selected?.revision}
      const r=await fetch('/api/admin/actions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:restaurantId?'restaurant_services':'plan_services',data,reason})}),body=await r.json()
      if(!r.ok)throw new Error(body.error||'Could not save service settings.')
      setNotice(restaurantId?'Restaurant access updated.':'Services updated for all restaurants using '+names[tier]+'.');form.reset();setDirty(false);setVersion(v=>v+1)
    }catch(e){setError(e instanceof Error?e.message:'Could not save service settings.')}
    finally{setBusy(false)}
  }
  function change(key:ServiceKey,value:boolean|null){setFlags(f=>({...f,[key]:value}));setDirty(true);setNotice('')}
  return <section className={'admin-service-controls '+(!restaurantId&&!embedded?'admin-panel':'')} aria-label={restaurantId?'Restaurant service access':'Plan service controls'}>
    <div className="admin-panel-heading"><div><h2 id={headingId}><SlidersHorizontal size={19}/>{restaurantId?'Restaurant service access':embedded?names[tier]+' services':'Services included in each plan'}</h2><p>{restaurantId?'Inherit the plan, grant an exception, or block a service.':'Choose included services. Pricing and billing are managed separately.'}</p></div><button className="admin-icon" type="button" disabled={busy||loading||dirty} onClick={()=>{setDirty(false);setVersion(v=>v+1)}} aria-label="Reload service settings"><RefreshCw size={17}/></button></div>
    {loading?<p className="admin-service-loading" role="status">Loading service access…</p>:!model?<p className="admin-inline-error" role="alert">{error}</p>:<>
      {!restaurantId&&<div className="admin-service-tabs" aria-label="Plan to configure">{[1,2,3].map(t=>{const count=model.plans?.find(p=>p.tier===t)?.restaurants||0;return <button key={t} type="button" aria-pressed={tier===t} disabled={busy||dirty&&tier!==t} onClick={()=>{setTier(t);setNotice('');setError('')}}>{names[t]}<small>{count} {count===1?'restaurant':'restaurants'}</small></button>})}</div>}
      <form onSubmit={save}>
        <p className="admin-service-impact"><ShieldCheck size={17}/>{restaurantId?'Overrides apply to this restaurant immediately. Its plan and billing stay unchanged.':'Changes apply immediately to existing and future '+names[tier]+' restaurants. Prices and renewal dates stay unchanged.'}</p>
        {restaurantId&&<label className="admin-service-master"><input type="checkbox" checked={enabled} onChange={e=>{setEnabled(e.target.checked);setDirty(true)}} disabled={busy}/><span><strong>Service access active</strong><small>Turn off to suspend all app services and the public menu. Data is retained; subscription billing continues.</small></span><span className={'admin-badge '+(enabled?'good':'bad')}>{enabled?'Active':'Suspended'}</span></label>}
        {['Menu','Restaurant operations','Team & insights'].map(group=><fieldset className="admin-service-group" key={group} disabled={busy}><legend>{group}</legend><div>{serviceCatalog.filter(s=>s.group===group).map(service=>{
          const inherited=model.planDefaults?.[service.key]??false,value=flags[service.key]
          return restaurantId?<div className="admin-service-override" key={service.key}><div><strong>{service.name}</strong><p>{service.description}</p><small>Plan default: {inherited?'included':'not included'}</small></div><select aria-label={service.name+' access'} value={value===true?'allow':value===false?'deny':'inherit'} onChange={e=>change(service.key,e.target.value==='inherit'?null:e.target.value==='allow')}><option value="inherit">Use plan default</option><option value="allow">Grant access</option><option value="deny">Block access</option></select></div>:<label className={'admin-service-option '+(value?'included':'')} key={service.key}><input type="checkbox" checked={value===true} onChange={e=>change(service.key,e.target.checked)}/><span><strong>{service.name}</strong><small>{service.description}</small></span></label>
        })}</div></fieldset>)}
        <p className="admin-form-note">Digital menu must be enabled for menu tools, media and ordering. Guest phone verification also requires ordering. A restaurant suspension takes priority over every service grant.</p>
        <div className="admin-service-save"><label>Reason for access change<textarea name="reason" required minLength={5} maxLength={500} rows={2} placeholder="Explain what access is changing and why." disabled={busy}/></label><label className="admin-checkbox"><input name="reviewed" type="checkbox" required disabled={busy}/>I understand these access changes take effect immediately.</label>
        {error&&<p className="admin-inline-error" role="alert">{error}</p>}{notice&&<p className="admin-service-saved" role="status"><Check size={17}/>{notice}</p>}
        <div className="admin-form-actions"><button className="admin-button secondary" type="button" disabled={busy||!dirty} onClick={()=>{setVersion(v=>v+1);setError('')}}>Discard changes</button><button className="admin-button" disabled={busy||!dirty}>{busy?'Saving access…':restaurantId?'Save restaurant access':'Save '+names[tier]+' services'}</button></div></div>
      </form>
    </>}
  </section>
}
