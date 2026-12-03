'use client'

import { useEffect,useRef,useState } from 'react'
import { Plus,SlidersHorizontal,Store,X } from 'lucide-react'
import { serviceKeys } from '@/lib/service-catalog'
import ServiceControls from './ServiceControls'

type Price={id:string;plan_key:string;monthly_paise:number;setup_paise:number;provider_plan_id:string|null;current_version:boolean}
type Summary={tier:number;features:Record<string,boolean>;restaurants:number}
const names=['','Free','Standard','Premium']
const money=(value:number)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:value%100?2:0}).format(value/100)

export default function PlanOverview({rows,onPublish,onEditorOpenChange}:{rows:Record<string,any>[];onPublish:(plan:Price)=>void;onEditorOpenChange:(open:boolean)=>void}){
  const [summaries,setSummaries]=useState<Summary[]|null>(null),[summaryError,setSummaryError]=useState(false),[activeTier,setActiveTier]=useState<number|null>(null),[revision,setRevision]=useState(0)
  useEffect(()=>{onEditorOpenChange(activeTier!==null);return ()=>onEditorOpenChange(false)},[activeTier,onEditorOpenChange])
  useEffect(()=>{
    const controller=new AbortController();setSummaryError(false)
    fetch('/api/admin/services',{cache:'no-store',signal:controller.signal}).then(async response=>{const data=await response.json();if(!response.ok||!Array.isArray(data.plans))throw new Error('Unavailable');setSummaries(data.plans)}).catch(()=>{if(!controller.signal.aborted)setSummaryError(true)})
    return ()=>controller.abort()
  },[revision])
  return <>
    <div className="admin-plan-grid admin-plan-overview" aria-label="Plans and pricing">
      {[1,2,3].map(tier=>{
        const plan=tier===1?null:rows.find(row=>row.plan_key===(tier===2?'standard':'premium')&&row.current_version) as Price|undefined
        if(tier!==1&&!plan)return null
        const summary=summaries?.find(row=>row.tier===tier),selected=summary?serviceKeys.filter(key=>summary.features[key]).length:null
        return <section className="admin-panel admin-plan-card" key={tier} aria-label={names[tier]+' plan'}>
          <div className="admin-panel-heading"><h2>{names[tier]}</h2><span className="admin-badge good"><i/>Active</span></div>
          <div className="admin-plan-price">{money(plan?.monthly_paise||0)}<span>/ month</span></div>
          <p className="admin-plan-terms">{!plan?'No monthly subscription':plan.setup_paise?money(plan.setup_paise)+' setup · '+money(plan.monthly_paise+plan.setup_paise)+' initially':'No setup charge'}</p>
          <div className="admin-plan-service-summary"><div><SlidersHorizontal size={16}/><span>{summaryError?'Service settings unavailable':selected===null?'Loading services…':selected+' of '+serviceKeys.length+' services selected'}</span></div><div><Store size={16}/><span>{summary?summary.restaurants+' '+(summary.restaurants===1?'restaurant':'restaurants'):'Restaurant count unavailable'}</span></div></div>
          <div className="admin-plan-actions"><button className="admin-button" aria-label={'Manage '+names[tier]+' services'} onClick={()=>setActiveTier(tier)}><SlidersHorizontal size={16}/>Manage services</button>{plan&&<button className="admin-button secondary" onClick={()=>onPublish(plan)}><Plus size={16}/>Publish pricing version</button>}</div>
          <code className="admin-plan-provider">{plan?plan.provider_plan_id||'Uses configured Razorpay plan':'Billing is managed without a monthly subscription.'}</code>
        </section>
      })}
    </div>
    {activeTier!==null&&<PlanServicesDialog initialTier={activeTier} onClose={()=>{setActiveTier(null);setRevision(value=>value+1)}}/>}
  </>
}

function PlanServicesDialog({initialTier,onClose}:{initialTier:number;onClose:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null),opener=useRef<HTMLElement|null>(null),[editor,setEditor]=useState({busy:false,dirty:false}),[discard,setDiscard]=useState(false)
  useEffect(()=>{const element=dialog.current;opener.current=document.activeElement instanceof HTMLElement?document.activeElement:null;element?.showModal();return ()=>element?.close()},[])
  function finishClose(){dialog.current?.close();onClose();opener.current?.focus()}
  function requestClose(){if(editor.busy)return;if(editor.dirty)setDiscard(true);else finishClose()}
  return <dialog ref={dialog} className="admin-dialog admin-service-dialog" aria-labelledby={discard?'admin-service-discard-heading':'admin-service-dialog-heading'} onCancel={event=>{event.preventDefault();requestClose()}} onClick={event=>{if(event.target===dialog.current){const box=dialog.current.getBoundingClientRect();if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)requestClose()}}}>
    <div className="admin-dialog-top"><span className="admin-eyebrow">PLAN SERVICES</span><button className="admin-icon" aria-label="Close service settings" disabled={editor.busy} onClick={requestClose}><X size={20}/></button></div>
    {discard&&<div className="admin-service-discard"><h2 id="admin-service-discard-heading">Discard unsaved changes?</h2><p>Your service changes have not been saved.</p><div className="admin-form-actions"><button className="admin-button secondary" autoFocus onClick={()=>setDiscard(false)}>Keep editing</button><button className="admin-button" onClick={finishClose}>Discard and close</button></div></div>}
    <div className="admin-service-dialog-body" hidden={discard}><ServiceControls initialTier={initialTier} embedded headingId="admin-service-dialog-heading" onStateChange={setEditor}/></div>
  </dialog>
}
