export type VisitSource = 'qr' | 'nfc' | 'direct' | 'unknown'
export function visitSource(value: unknown): VisitSource {
  if (value === undefined || value === null) return 'direct'
  return value === 'qr' || value === 'nfc' || value === 'direct' ? value : 'unknown'
}
export type MenuSign = {
  id: string; restaurant_id: string; table_id: string | null; table_name: string | null;
  public_code: string; label: string; status: 'unprogrammed' | 'programmed' | 'tested' | 'disabled';
  tested_ios: boolean; tested_android: boolean; last_tested_at: string | null; created_at: string; updated_at: string;
}
export function signBaseUrl() {
  const url = new URL(process.env.NEXT_PUBLIC_BASE_URL || '')
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('Configure NEXT_PUBLIC_BASE_URL with the public website origin.')
  return url.origin
}
export function signUrl(base: string, code: string, source: 'nfc' | 'qr') {
  return `${base}/s/${code}?src=${source}`
}
export function signDestination(resolved: { slug: string; table: string | null }, source: unknown) {
  const query = new URLSearchParams({ src: source === 'qr' || source === 'nfc' ? source : 'unknown' })
  if (resolved.table) query.set('table', resolved.table)
  return `/menu/${encodeURIComponent(resolved.slug)}?${query}`
}
export function signsCsv(signs: MenuSign[], base: string) {
  const cell = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? "'" + v : v).replace(/"/g, '""')}"`
  return [['Label', 'Table', 'NFC URL', 'QR URL'], ...signs.map(s => [s.label, s.table_name || (s.table_id ? 'Deleted table' : 'General'), signUrl(base,s.public_code,'nfc'), signUrl(base,s.public_code,'qr')])].map(row => row.map(cell).join(',')).join('\r\n')
}
