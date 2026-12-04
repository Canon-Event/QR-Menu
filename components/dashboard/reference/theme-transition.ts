/* Native ink reveal from the approved HTML. Timing/shape adapted from Codemure
 * Ink Bleed (MIT); notice: /assets/dashboard/ink-bleed-license.txt. */
export function installDashboardTheme(button: HTMLButtonElement, sidebar: HTMLElement) {
  const root = document.documentElement
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const supported = () => typeof document.startViewTransition === 'function' && new URLSearchParams(location.search).get('gl') !== '0'
  let transition: ViewTransition | null = null, animation: Animation | null = null, generation = 0, fadeTimer: ReturnType<typeof setTimeout> | undefined
  let desired = root.classList.contains('dark') ? 'dark' : 'light'
  try { desired = localStorage.getItem('qrmenu-theme') === 'dark' ? 'dark' : 'light' } catch { /* Browser storage can be disabled. */ }
  function apply(to: string) {
    root.dataset.theme = to; root.classList.toggle('dark', to === 'dark')
    button.setAttribute('aria-pressed', String(to === 'dark'))
    button.setAttribute('aria-label', to === 'dark' ? 'Switch to light appearance' : 'Switch to dark appearance')
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    if (meta) meta.content = to === 'dark' ? '#0b1220' : '#f5f8fd'
    try { localStorage.setItem('qrmenu-theme', to) } catch { /* Keep the in-tab preference. */ }
  }
  function stop(commit = true) {
    generation++; animation?.cancel(); transition?.skipTransition(); animation = null; transition = null
    root.dataset.inkAnimating = 'false'
    if (commit) apply(desired)
  }
  function inkFrames(center: { x: number; y: number }) {
    const reach = Math.max(...[[0, 0], [innerWidth, 0], [0, innerHeight], [innerWidth, innerHeight]].map(([x, y]) => Math.hypot(x - center.x, y - center.y))) + 8
    const seed = Math.random() * Math.PI * 2, segments = 80, steps = 48, frames: Keyframe[] = []
    for (let step = 0; step <= steps; step++) {
      const t = step / steps, progress = 1 - Math.pow(1 - t, 4), ramp = Math.max(0, (t - .45) / .55)
      const cleanup = ramp * ramp * reach * .4 + Math.max(0, (t - .97) / .03) * reach
      const points = Array.from({ length: segments }, (_, i) => {
        const angle = i / segments * Math.PI * 2
        const lobes = .16 * Math.sin(angle * 3 + seed) + .1 * Math.sin(angle * 7 - seed * .7) + .035 * Math.sin(angle * 17 + seed * 2 + t * .7)
        const radius = progress * reach * .7 * (1 + lobes) + cleanup
        return [center.x + Math.cos(angle) * radius, center.y + Math.sin(angle) * radius]
      })
      const mid = (a: number[], b: number[]) => `${((a[0] + b[0]) / 2).toFixed(2)} ${((a[1] + b[1]) / 2).toFixed(2)}`
      let path = 'M ' + mid(points[segments - 1], points[0])
      points.forEach((point, i) => { path += ` Q ${point[0].toFixed(2)} ${point[1].toFixed(2)} ${mid(point, points[(i + 1) % segments])}` })
      frames.push({ offset: t, clipPath: `path('${path} Z')` })
    }
    return frames
  }
  function toggle(event: MouseEvent) {
    desired = desired === 'dark' ? 'light' : 'dark'; const to = desired
    stop(false); clearTimeout(fadeTimer); root.classList.remove('theme-fade')
    if (reduced.matches || !supported()) {
      if (!reduced.matches) { root.classList.add('theme-fade'); fadeTimer = setTimeout(() => root.classList.remove('theme-fade'), 260) }
      apply(to); return
    }
    const token = generation, rect = button.getBoundingClientRect()
    const frames = inkFrames(event.detail ? { x: event.clientX, y: event.clientY } : { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 })
    root.dataset.inkAnimating = 'true'
    const current = document.startViewTransition(() => { if (token === generation) apply(to) })
    transition = current
    current.ready.then(() => {
      if (token !== generation) return
      animation = root.animate(frames, { duration: 1000, easing: 'linear', fill: 'both', pseudoElement: '::view-transition-new(root)' })
      animation.finished.catch(() => {})
    }).catch(() => { if (token === generation) { apply(to); root.dataset.inkAnimating = 'false' } })
    current.finished.then(() => { if (token === generation) { animation?.cancel(); animation = null; transition = null; root.dataset.inkAnimating = 'false' } }).catch(() => {})
  }
  const cancel = () => { if (transition) stop() }, visibility = () => { if (document.hidden) stop() }, motion = () => { stop(); root.classList.remove('theme-fade') }
  button.addEventListener('click', toggle)
  window.addEventListener('scroll', cancel, { passive: true }); window.addEventListener('resize', cancel, { passive: true })
  sidebar.addEventListener('scroll', cancel, { passive: true }); document.addEventListener('visibilitychange', visibility); reduced.addEventListener('change', motion)
  root.dataset.ink = supported() ? 'native' : 'css'; root.dataset.inkReady = String(supported()); root.dataset.inkAnimating = 'false'
  apply(desired)
  return () => {
    stop(); clearTimeout(fadeTimer); root.classList.remove('theme-fade'); delete root.dataset.theme
    button.removeEventListener('click', toggle); window.removeEventListener('scroll', cancel); window.removeEventListener('resize', cancel)
    sidebar.removeEventListener('scroll', cancel); document.removeEventListener('visibilitychange', visibility); reduced.removeEventListener('change', motion)
  }
}
