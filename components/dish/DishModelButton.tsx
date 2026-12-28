'use client'

import { Component, lazy, Suspense, useId, useRef, useState, type ReactNode } from 'react'

const Dish3DViewer = lazy(() => import('./Dish3DViewer'))

class ViewerBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    return this.state.failed
      ? <p className="dish-model-message" role="status">The 3D view could not load.</p>
      : this.props.children
  }
}

export default function DishModelButton({ name, modelUrl }: { name: string; modelUrl: string }) {
  const titleId = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)

  function openModel() {
    dialog.current?.showModal()
    setOpen(true)
  }

  return <>
    <button type="button" className="dish-model-button" aria-haspopup="dialog"
      aria-label={`View ${name} in 3D`} onClick={openModel}>3D view</button>
    <dialog ref={dialog} className="dish-model-dialog" aria-labelledby={titleId}
      onClose={() => setOpen(false)}
      onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close() }}>
      <div className="dish-model-card">
        <header>
          <h3 id={titleId}>{name}</h3>
          <button type="button" onClick={() => dialog.current?.close()}>Close</button>
        </header>
        <div className="dish-model-stage">
          {open && <ViewerBoundary>
            <Suspense fallback={<p className="dish-model-message" role="status">Loading 3D view…</p>}>
              <Dish3DViewer modelUrl={modelUrl} />
            </Suspense>
          </ViewerBoundary>}
        </div>
      </div>
    </dialog>
  </>
}
