'use client'
import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { MenuSign, signsCsv, signUrl } from '@/lib/signs'
function download(value: string, type: string, name: string) {
  const url = URL.createObjectURL(new Blob([value], { type }))
  const a = document.createElement('a'); a.href = url; a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
function SignQr({ url, code }: { url: string; code: string }) {
  const [png, setPng] = useState(''), [svg, setSvg] = useState(''), [error, setError] = useState('')
  useEffect(() => {
    let active = true
    setPng(''); setSvg(''); setError('')
    Promise.all([QRCode.toDataURL(url, { width: 400, margin: 4 }), QRCode.toString(url, { type: 'svg', margin: 4 })]).then(([p,s]) => { if (active) { setPng(p); setSvg(s) } }).catch(() => { if (active) setError('QR generation failed. Reload to try again.') })
    return () => { active = false }
  }, [url])
  return <div>{png && <img src={png} alt="Menu sign QR preview" width={160} height={160} />}{error && <p role="alert">{error}</p>}<div className="sign-actions">{png && <a href={png} download={`sign-${code}.png`}>Download PNG</a>}{svg && <button type="button" onClick={() => download(svg, 'image/svg+xml', `sign-${code}.svg`)}>Download SVG</button>}</div></div>
}
export default function SignsManager() {
  const [signs, setSigns] = useState<MenuSign[]>([]), [base, setBase] = useState(''), [busy, setBusy] = useState(true), [error, setError] = useState(''), [notice, setNotice] = useState('')
  async function request(action?: string, data?: object) {
    setBusy(true); setError(''); setNotice('')
    try {
      const response = await fetch('/api/signs', action ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, data }) } : { cache: 'no-store' })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Could not load signs.')
      setSigns(result.signs); setBase(result.baseUrl)
      if (action) setNotice('Signs saved.')
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load signs.') } finally { setBusy(false) }
  }
  useEffect(() => { void request() }, [])
  const update = (sign: MenuSign, values: object) => void request('update', { id: sign.id, ...values })
  return <><section className="settings-card"><h2>Set up your signs</h2><p>Write the NFC link as an NDEF Website/URL record. Test on iPhone and Android. Only lock tags read-only after the URLs are final; NTAG locking can be permanent.</p><div className="sign-summary"><span>{signs.filter(s => ['programmed','tested'].includes(s.status)).length} of {signs.length} programmed</span><span>{signs.filter(s => s.tested_ios).length} of {signs.length} tested on iOS</span><span>{signs.filter(s => s.tested_android).length} of {signs.length} tested on Android</span></div><div className="sign-actions"><button disabled={busy} onClick={() => void request('bulk')}>Create missing table and general signs</button><button disabled={busy || !signs.length} onClick={() => download(signsCsv(signs, base), 'text/csv;charset=utf-8', 'menu-signs.csv')}>Export CSV</button><button disabled={busy} onClick={() => void request()}>Refresh</button></div></section>
    {error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}{busy && <p role="status">Saving or loading signs…</p>}
    {!busy && !error && !signs.length && <p>Create your signs after adding tables. Running setup again adds only missing signs.</p>}
    <div className="sign-list">{signs.map(sign => <article className="settings-card sign-row" key={sign.id}><SignQr url={signUrl(base, sign.public_code, 'qr')} code={sign.public_code} /><div><h2>{sign.label}</h2><p>{sign.table_name || (sign.table_id ? 'Deleted table · opens general menu' : 'General menu')} · {sign.status}</p><form onSubmit={e => { e.preventDefault(); const label = String(new FormData(e.currentTarget).get('label') || '').trim(); if (label && label !== sign.label) update(sign, { label }) }}><label>Sign label<input name="label" key={sign.label} defaultValue={sign.label} maxLength={100} required disabled={busy} /></label><button disabled={busy} type="submit">Save label</button></form><div className="sign-actions"><button disabled={busy} onClick={async () => { try { await navigator.clipboard.writeText(signUrl(base, sign.public_code, 'nfc')); setNotice('NFC link copied.') } catch { setError('Clipboard unavailable. Copy the NFC URL shown below.') } }}>Copy NFC link</button><a href={signUrl(base,sign.public_code,'nfc')} target="_blank" rel="noreferrer">Open link</a><button disabled={busy || sign.status === 'disabled' || sign.status === 'tested'} onClick={() => update(sign, { status: sign.status === 'programmed' ? 'unprogrammed' : 'programmed' })}>{sign.status === 'programmed' ? 'Mark unprogrammed' : 'Mark programmed'}</button></div><code className="sign-url">{signUrl(base,sign.public_code,'nfc')}</code><div className="sign-actions">{(['ios','android'] as const).map(platform => <label key={platform}><input type="checkbox" checked={sign[`tested_${platform}`]} disabled={busy || sign.status === 'disabled'} onChange={e => update(sign, { [`tested_${platform}`]: e.target.checked })} /> Tested on {platform === 'ios' ? 'iOS' : 'Android'}</label>)}</div><p>Last tested: {sign.last_tested_at ? new Date(sign.last_tested_at).toLocaleString() : 'Not yet tested'}</p><div className="sign-actions"><button disabled={busy} onClick={() => update(sign, { status: sign.status === 'disabled' ? 'unprogrammed' : 'disabled' })}>{sign.status === 'disabled' ? 'Enable' : 'Disable'}</button><button disabled={busy} onClick={() => { if (window.confirm('Regenerate this sign code? Existing printed QR codes and NFC tags will stop working. You must reprint and rewrite them.')) void request('regenerate', { id: sign.id }) }}>Regenerate code</button></div></div></article>)}</div></>
}
