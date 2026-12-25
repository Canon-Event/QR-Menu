'use client'

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import QRCode from 'qrcode'

type Table = {
  id: string
  name: string
  scan_token: string
  visit_id: string | null
  nfc_url?: string | null
  approved: { id: string; approved_at: string }[]
}

type TableAccessState = {
  enabled: boolean
  can_configure: boolean
  slug: string
  tables: Table[]
}

type PhoneMatch = {
  session_id: string
  table_name: string
  visit_id: string | null
  state: 'approved' | 'pending'
  code_expires_at: string
  code: string
}

type AccessError = { message: string; status?: number; code?: string }

type ApprovalRequest =
  | { action: 'settings'; data: { enabled: boolean } }
  | { action: 'find'; data: { code: string } }
  | { action: 'approve'; data: { session_id: string; visit_id: string; code: string } }
  | { action: 'revoke'; data: { session_id: string } }

export default function TableAccessPanel({ restaurantId }: { restaurantId: string }) {
  const url = `/api/table-access?restaurant=${restaurantId}`
  const codeId = useId()
  const [data, setData] = useState<TableAccessState | null>(null)
  const [code, setCode] = useState('')
  const [match, setMatch] = useState<PhoneMatch | null>(null)
  const [loadError, setLoadError] = useState<AccessError | null>(null)
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState<ApprovalRequest['action'] | null>(null)
  const [retryAt, setRetryAt] = useState(0)
  const [now, setNow] = useState(Date.now())
  const version = useRef(0)
  const saving = useRef(false)

  const load = useCallback(async () => {
    const request = ++version.current
    try {
      const response = await fetch(url, { cache: 'no-store' })
      const result = await response.json()
      if (request !== version.current) return
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          setData(null)
          setMatch(null)
          setActionError('')
          setNotice('')
        }
        setLoadError({ message: result.error || 'Could not load table access.', status: response.status, code: result.code })
        return
      }
      setData(result)
      setLoadError(null)
    } catch (error) {
      if (request === version.current) setLoadError({ message: error instanceof Error ? error.message : 'Could not load table access.' })
    }
  }, [url])

  useEffect(() => {
    const invalidate = () => { version.current += 1 }
    void load()
    const refresh = setInterval(() => { if (!document.hidden) void load() }, 15000)
    return () => {
      clearInterval(refresh)
      invalidate()
    }
  }, [load])

  useEffect(() => {
    if (!match && !retryAt) return
    const tick = () => {
      const time = Date.now()
      setNow(time)
      if (retryAt && retryAt <= time) setRetryAt(0)
    }
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [match, retryAt])

  async function act<T = object>(request: ApprovalRequest): Promise<T | null> {
    if (saving.current || (request.action === 'find' && Date.now() < retryAt)) return null
    saving.current = true
    setBusy(request.action)
    setActionError('')
    setNotice('')
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      })
      const result = await response.json()
      if (!response.ok) {
        if (response.status === 429 && (request.action === 'find' || request.action === 'approve')) {
          const wait = Number(response.headers.get('Retry-After'))
          setRetryAt(Date.now() + (wait > 0 ? wait : 60) * 1000)
          setMatch(null)
        }
        throw new Error(result.error || 'Could not update table access.')
      }
      if (request.action !== 'find') await load()
      return result
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Could not update table access.')
      return null
    } finally {
      saving.current = false
      setBusy(null)
    }
  }

  const retrySeconds = Math.max(0, Math.ceil((retryAt - now) / 1000))
  const expired = match && Date.parse(match.code_expires_at) <= now
  const accessDenied = loadError?.status === 403

  return (
    <section className="table-access-panel" aria-label="Guest phone access">
      {accessDenied ? (
        <section className="table-access-surface table-access-unavailable" role="status">
          <h2>Guest phone approval is unavailable</h2>
          <p>{loadError.code === 'SERVICE_ACCESS_DENIED'
            ? 'Contact your platform administrator to check whether this restaurant has access to waiter approval.'
            : 'Your account does not have permission to approve phones. Ask your restaurant manager for access.'}</p>
        </section>
      ) : loadError && (
        <div className="table-access-feedback table-access-error" role="alert">
          <span>{loadError.message}</span>
          <button className="table-access-button" type="button" onClick={() => void load()}>Reload</button>
        </div>
      )}
      {actionError && <p className="table-access-feedback table-access-error" role="alert">{actionError}</p>}
      {notice && <p className="table-access-feedback table-access-success" role="status">{notice}</p>}
      {!data ? (
        !loadError && <p className="table-access-surface" role="status">Loading table verification…</p>
      ) : (
        <>
          <div className="table-access-overview">
            <section className="table-access-surface table-access-approval" data-enabled={data.enabled}>
              <h2>Approve a guest phone</h2>
              {data.enabled ? (
                <>
                  <p id={codeId + '-help'}>Ask the guest to tap or scan their table sign and show you the 4-digit code on their phone.</p>
                  <form onSubmit={async event => {
                    event.preventDefault()
                    if (code.length !== 4 || busy || retrySeconds) return
                    setMatch(null)
                    const result = await act<Omit<PhoneMatch, 'code'>>({ action: 'find', data: { code } })
                    if (result) setMatch({ ...result, code })
                  }}>
                    <label htmlFor={codeId}>Guest four-digit code</label>
                    <div className="table-access-code-row">
                      <input
                        id={codeId}
                        className="table-access-code"
                        aria-describedby={codeId + '-help'}
                        placeholder="0000"
                        required
                        inputMode="numeric"
                        autoComplete="off"
                        pattern="[0-9]{4}"
                        value={code}
                        disabled={Boolean(busy)}
                        onChange={event => {
                          setCode(event.target.value.replace(/\D/g, '').slice(0, 4))
                          setMatch(null)
                          setActionError('')
                          setNotice('')
                        }}
                      />
                      <button className="table-access-button table-access-primary" type="submit" disabled={Boolean(busy) || code.length !== 4 || retrySeconds > 0}>
                        {retrySeconds > 0 ? `Try again in ${retrySeconds}s` : busy === 'find' ? 'Finding phone…' : 'Find phone code'}
                      </button>
                    </div>
                  </form>
                  {match && (
                    <div className="table-access-match">
                      <div role="status">
                        <h3>{match.table_name}</h3>
                        <p>{match.state === 'approved' ? 'This phone is already approved.' :
                          expired ? 'This code has expired. Ask the guest for a new code.' :
                          !match.visit_id ? 'Open a visit for this table in Manage tables, then look up the code again.' :
                          'Check that the guest is at this table and the code matches their phone.'}</p>
                      </div>
                      {match.state === 'pending' && match.visit_id && !expired && (
                        <button className="table-access-button table-access-primary" type="button" disabled={Boolean(busy) || retrySeconds > 0} onClick={async () => {
                          if (!match.visit_id) return
                          const result = await act({ action: 'approve', data: { session_id: match.session_id, visit_id: match.visit_id, code: match.code } })
                          if (result) {
                            setMatch(null)
                            setCode('')
                            setNotice(`Phone approved for ${match.table_name}.`)
                          }
                        }}>{busy === 'approve' ? 'Approving…' : 'Approve this phone'}</button>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <p>{data.can_configure
                  ? 'Turn on waiter approval in Verification settings to approve guest phones here.'
                  : 'Ask the owner to turn on waiter approval to approve guest phones here.'}</p>
              )}
            </section>
            <section className="table-access-surface table-access-settings">
              <div className="table-access-card-heading">
                <h2>Verification settings</h2>
                <span className="table-access-status" data-active={data.enabled}>{data.enabled ? 'On' : 'Off'}</span>
              </div>
              <p>{data.enabled ? 'Guests need waiter approval before ordering from their phones.' :
                'Phone orders can proceed without waiter approval when phone ordering is enabled.'}</p>
              {data.can_configure && (
                <>
                  <label className="table-access-toggle">
                    <input type="checkbox" checked={data.enabled} disabled={Boolean(busy)} onChange={async event => {
                      if (await act({ action: 'settings', data: { enabled: event.target.checked } })) {
                        setMatch(null)
                        setCode('')
                        setNotice('Waiter verification setting saved.')
                      }
                    }} />
                    <span>Require waiter approval for phone orders</span>
                  </label>
                  {!data.enabled && <p className="table-access-small">To turn this on, enable phone ordering and add at least one table.</p>}
                  {data.enabled && <p className="table-access-small">Turning this off clears current phone approvals.</p>}
                </>
              )}
            </section>
          </div>
          <section className="table-access-surface table-access-tables">
            <div className="table-access-card-heading">
              <h2>Tables</h2>
              <span className="table-access-count">{data.tables.length} {data.tables.length === 1 ? 'table' : 'tables'}</span>
            </div>
            {data.tables.length ? (
              <>
                <p>Open a table to see its QR code, menu link, and approved phones.</p>
                <div className="table-access-table-list">
                  {data.tables.map(table => (
                    <TableAccessRow
                      key={table.id}
                      table={table}
                      slug={data.slug}
                      canConfigure={data.can_configure}
                      busy={Boolean(busy)}
                      onCopy={async () => {
                        if (!table.nfc_url) return
                        setActionError('')
                        try {
                          await navigator.clipboard.writeText(table.nfc_url)
                          setNotice('NFC link copied.')
                        } catch {
                          setNotice('')
                          setActionError('Could not copy the NFC link. Use Signs & NFC to copy it.')
                        }
                      }}
                      onRevoke={async sessionId => {
                        if (await act({ action: 'revoke', data: { session_id: sessionId } })) setNotice('Phone access revoked.')
                      }}
                    />
                  ))}
                </div>
              </>
            ) : <p>No tables yet. {data.can_configure ? 'Add a table in Manage tables to get its menu link.' : 'Ask a manager to add a table.'}</p>}
          </section>
        </>
      )}
    </section>
  )
}

function TableAccessRow({ table, slug, canConfigure, busy, onCopy, onRevoke }: {
  table: Table
  slug: string
  canConfigure: boolean
  busy: boolean
  onCopy: () => Promise<void>
  onRevoke: (id: string) => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const phones = table.approved.length
  const qrUrl = table.nfc_url ? new URL(table.nfc_url) : null
  if (qrUrl) qrUrl.searchParams.set('src', 'qr')

  return (
    <details className="table-access-table" onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>
        <strong>{table.name}</strong>
        <span className="table-access-table-meta">
          <span className="table-access-status" data-active={Boolean(table.visit_id)}>{table.visit_id ? 'Guests seated' : 'No open visit'}</span>
          <span>{phones} approved {phones === 1 ? 'phone' : 'phones'}</span>
        </span>
      </summary>
      {open && (
        <div className="table-access-table-detail">
          <div>
            <h3>Table sign</h3>
            <TableScanQr slug={slug} scanToken={table.scan_token} permanentUrl={qrUrl?.href} />
            <div className="table-access-links">
              {table.nfc_url ? (
                <button className="table-access-button" type="button" onClick={() => void onCopy()}>Copy NFC link</button>
              ) : canConfigure && <a className="table-access-button" href="/dashboard/signs">Set up permanent sign</a>}
            </div>
          </div>
          <div>
            <h3>Approved phones</h3>
            {phones > 0 ? (
              <ul className="table-access-phones">
                {table.approved.map((phone, index) => (
                  <li key={phone.id}>
                    <span><strong>Phone {index + 1}</strong><small>Approved at {new Date(phone.approved_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small></span>
                    <button className="table-access-button" type="button" disabled={busy} aria-label={`Revoke phone ${index + 1} at ${table.name}`} onClick={() => void onRevoke(phone.id)}>Revoke access</button>
                  </li>
                ))}
              </ul>
            ) : <p>No approved phones at this table.</p>}
            {table.visit_id && <p className="table-access-small">Closing the visit removes ordering access for all phones at this table.</p>}
          </div>
        </div>
      )}
    </details>
  )
}

function TableScanQr({ slug, scanToken, permanentUrl }: { slug: string; scanToken: string; permanentUrl?: string }) {
  const [src, setSrc] = useState('')
  const [qrError, setQrError] = useState(false)
  const menuUrl = permanentUrl || `/menu/${encodeURIComponent(slug)}?table=${encodeURIComponent(scanToken)}`

  useEffect(() => {
    let active = true
    setSrc('')
    setQrError(false)
    const value = new URL(menuUrl, window.location.origin).href
    QRCode.toDataURL(value, { width: 400, margin: 4 }).then(result => {
      if (active) setSrc(result)
    }).catch(() => { if (active) setQrError(true) })
    return () => { active = false }
  }, [menuUrl])

  return (
    <>
      {src && <img className="table-access-qr" width={144} height={144} src={src} alt="Scan this table to request waiter approval" />}
      {qrError && <p>Could not make the QR code. You can still open the table menu below.</p>}
      <div className="table-access-links">
        <a className="table-access-button" href={menuUrl} target="_blank" rel="noreferrer">Open table menu</a>
        {src && <a className="table-access-button" href={src} download={`${slug}-table-${scanToken.slice(0, 6)}.png`}>Save QR</a>}
      </div>
    </>
  )
}
