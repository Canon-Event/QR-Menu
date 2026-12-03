'use client'

import { useRef, useState, type FormEvent } from 'react'
import { ChevronDown } from 'lucide-react'

type FieldName = 'name'|'email'|'phone'|'subject'|'message'
type ContactData = Record<FieldName|'website',string>
type Status = { text:string; state?:'info'|'error'|'success'|'warning' }
const empty:ContactData={name:'',email:'',phone:'',subject:'',message:'',website:''}
const fields:FieldName[]=['name','email','phone','subject','message']

function emailDraft(data:ContactData) {
  const subject='WIIT enquiry'+(data.subject?': '+data.subject:'')
  const body=[data.message,'','Name: '+data.name,'Email: '+data.email,'Phone: '+(data.phone||'Not provided')].join('\r\n')
  return 'mailto:support@wiit.app?subject='+encodeURIComponent(subject)+'&body='+encodeURIComponent(body)
}

export default function ContactForm() {
  const form = useRef<HTMLFormElement>(null)
  const inFlight = useRef(false)
  const [sending,setSending]=useState(false)
  const [errors,setErrors]=useState<Partial<Record<FieldName,string>>>({})
  const [status,setStatus]=useState<Status>({text:''})
  const [count,setCount]=useState(0)
  const [draft,setDraft]=useState(emailDraft(empty))

  function values():ContactData {
    const data=new FormData(form.current!)
    return Object.fromEntries([...fields,'website'].map(name=>[name,String(data.get(name)||'').trim()])) as ContactData
  }
  function updateDraft() {
    setDraft(emailDraft(values()))
    setCount((form.current!.elements.namedItem('message') as HTMLTextAreaElement).value.length)
  }
  function validate(data:ContactData) {
    const next:Partial<Record<FieldName,string>>={}
    if(!data.name||data.name.length>120)next.name='Enter your name, up to 120 characters.'
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)||data.email.length>254)next.email='Enter a valid email address.'
    if(data.phone&&(!/^[+\d\s().-]+$/.test(data.phone)||data.phone.replace(/\D/g,'').length<7||data.phone.length>40))next.phone='Enter a valid phone number, or leave it empty.'
    if(!data.subject||data.subject.length>120)next.subject='Choose a topic for your message.'
    if(data.message.length<10||data.message.length>2000)next.message='Write a message between 10 and 2,000 characters.'
    setErrors(next)
    const names=Object.keys(next) as FieldName[]
    if(names.length){
      setStatus({text:'Please check '+names.length+(names.length===1?' field':' fields')+' above.',state:'error'})
      ;(form.current!.elements.namedItem(names[0]) as HTMLElement).focus()
    }
    return names.length===0
  }
  async function handleSubmit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if(inFlight.current)return
    const data=values()
    if(!validate(data))return
    updateDraft()
    inFlight.current=true;setSending(true)
    setStatus({text:'Sending your message…',state:'info'})
    const controller=new AbortController()
    const timeout=setTimeout(()=>controller.abort(),12000)
    try{
      const response=await fetch('/api/contact',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify(data),signal:controller.signal})
      const result=await response.json().catch(()=>null)
      if(!response.ok||result?.ok!==true)throw new Error(result?.error||'We couldn’t send your message here. You can open an email draft instead.')
      form.current!.reset();setCount(0);setDraft(emailDraft(empty))
      setStatus(result.notificationSent===false
        ?{text:'Your message was saved, but the team’s email notification wasn’t delivered. You can also email support@wiit.app directly.',state:'warning'}
        :{text:'Thanks. We received your message and will be in touch.',state:'success'})
    }catch(error){
      setStatus({text:error instanceof Error&&error.name==='AbortError'
        ?'This is taking longer than expected. Your details are still here; please try again or open an email draft.'
        :error instanceof Error?error.message:'We couldn’t send your message. Please try again or open an email draft.',state:'error'})
    }finally{clearTimeout(timeout);inFlight.current=false;setSending(false)}
  }
  const fieldProps=(name:FieldName)=>({'aria-invalid':errors[name]?'true' as const:undefined,'aria-describedby':name+'-error'})

  return <form id="contact-form" ref={form} onSubmit={handleSubmit} onChange={updateDraft} noValidate aria-busy={sending?'true':undefined}>
    <div className="form-row">
      <div className="field"><label htmlFor="contact-name">Your name</label><input id="contact-name" name="name" type="text" autoComplete="name" placeholder="Full name" maxLength={120} required {...fieldProps('name')} /><p className="field-error" id="name-error">{errors.name}</p></div>
      <div className="field"><label htmlFor="contact-email">Email address</label><input id="contact-email" name="email" type="email" autoComplete="email" placeholder="you@restaurant.com" maxLength={254} required {...fieldProps('email')} /><p className="field-error" id="email-error">{errors.email}</p></div>
    </div>
    <div className="form-row">
      <div className="field"><label htmlFor="contact-phone">Phone number <span>Optional</span></label><input id="contact-phone" name="phone" type="tel" autoComplete="tel" placeholder="Country code + number" maxLength={40} {...fieldProps('phone')} /><p className="field-error" id="phone-error">{errors.phone}</p></div>
      <div className="field"><label htmlFor="contact-subject">What’s it about?</label><div className="select-wrap"><select id="contact-subject" name="subject" required {...fieldProps('subject')} defaultValue=""><option value="">Choose a topic</option><option>Menu &amp; setup</option><option>Orders &amp; bookings</option><option>Plans &amp; billing</option><option>Team &amp; employee tools</option><option>Something else</option></select><ChevronDown aria-hidden="true" /></div><p className="field-error" id="subject-error">{errors.subject}</p></div>
    </div>
    <div className="field message-field"><label htmlFor="contact-message">Your message</label><textarea id="contact-message" name="message" rows={5} minLength={10} maxLength={2000} required placeholder="Tell us a little about your restaurant and what you need help with." aria-invalid={errors.message?'true':undefined} aria-describedby="message-error message-count" /><div className="message-meta"><p className="field-error" id="message-error">{errors.message}</p><span id="message-count">{new Intl.NumberFormat('en-IN').format(count)} / 2,000</span></div></div>
    <div hidden aria-hidden="true"><label htmlFor="contact-website">Leave this field empty</label><input id="contact-website" name="website" type="text" tabIndex={-1} autoComplete="off" /></div>
    <button className="button form-submit" id="send-message" type="submit" disabled={sending}>{sending?'Sending message…':'Send message'}</button>
    <p className="form-note" id="form-note">We’ll use your details to reply to your message.</p>
    <p className="form-status" id="form-status" role="status" aria-live="polite" aria-atomic="true" data-state={status.state}>{status.text}</p>
    <a className="email-alternative" id="email-draft" href={draft}>Prefer your email app? Open a draft.</a>
  </form>
}
