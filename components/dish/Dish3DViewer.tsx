'use client'

import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

function disposeModel(model: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>()
  const materials = new Set<THREE.Material>()
  const textures = new Set<THREE.Texture>()
  model.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return
    geometries.add(object.geometry)
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      materials.add(material)
      for (const value of Object.values(material)) if (value instanceof THREE.Texture) textures.add(value)
    }
  })
  for (const geometry of geometries) geometry.dispose()
  for (const material of materials) material.dispose()
  for (const texture of textures) {
    texture.dispose()
    if (typeof ImageBitmap !== 'undefined' && texture.image instanceof ImageBitmap) texture.image.close()
  }
}

export default function Dish3DViewer({ modelUrl }: { modelUrl: string }) {
  const viewport = useRef<HTMLDivElement>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading')

  useEffect(() => {
    const host = viewport.current
    if (!host) return
    setStatus('loading')
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    } catch {
      setStatus('failed')
      return
    }

    let model: THREE.Object3D | undefined
    let disposed = false
    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(34, 1, 0.01, 24)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.domElement.setAttribute('aria-label', 'Interactive 3D model of the dish')
    host.appendChild(renderer.domElement)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enablePan = false
    controls.minDistance = 1.6
    controls.maxDistance = 7
    const render = () => renderer.render(scene, camera)
    controls.addEventListener('change', render)

    const pmrem = new THREE.PMREMGenerator(renderer)
    const room = new RoomEnvironment()
    const environment = pmrem.fromScene(room, 0.03)
    scene.environment = environment.texture
    room.dispose()
    pmrem.dispose()
    const keyLight = new THREE.DirectionalLight(0xfff4e3, 1.45)
    keyLight.position.set(-3, 5, 4)
    scene.add(keyLight)

    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.1, 2.1),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        vertexShader: 'varying vec2 p; void main() { p = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
        fragmentShader: 'varying vec2 p; void main() { float a = .24 * (1. - smoothstep(.17, .48, length(p - .5))); gl_FragColor = vec4(.17, .12, .08, a); }',
      }),
    )
    shadow.rotation.x = -Math.PI / 2
    shadow.visible = false
    scene.add(shadow)

    const fit = () => {
      const { clientWidth, clientHeight } = host
      if (!clientWidth || !clientHeight) return
      renderer.setSize(clientWidth, clientHeight)
      camera.aspect = clientWidth / clientHeight
      camera.updateProjectionMatrix()
      camera.position.set(0.20, 0.70, 1).normalize()
        .multiplyScalar(3.5 / Math.min(camera.aspect, 1))
      controls.update()
      render()
    }
    const observer = new ResizeObserver(fit)
    observer.observe(host)
    fit()

    const showError = () => { if (!disposed) setStatus('failed') }
    new GLTFLoader().load(modelUrl, ({ scene: loaded }) => {
      if (disposed) {
        disposeModel(loaded)
        return
      }
      const bounds = new THREE.Box3().setFromObject(loaded)
      const size = bounds.getSize(new THREE.Vector3())
      const span = Math.max(size.x, size.y, size.z)
      if (!Number.isFinite(span) || span <= 0) {
        disposeModel(loaded)
        showError()
        return
      }
      const center = bounds.getCenter(new THREE.Vector3())
      const scale = 1.7 / span
      model = new THREE.Group()
      model.add(loaded)
      loaded.position.sub(center)
      model.scale.setScalar(scale)
      scene.add(model)
      shadow.position.y = -size.y * scale / 2 - 0.008
      shadow.visible = true
      render()
      setStatus('ready')
    }, undefined, showError)

    return () => {
      disposed = true
      observer.disconnect()
      controls.dispose()
      if (model) disposeModel(model)
      shadow.geometry.dispose()
      shadow.material.dispose()
      environment.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      renderer.domElement.remove()
    }
  }, [modelUrl])

  return <div className="dish-model-canvas">
    <div ref={viewport} className="dish-model-viewport" />
    {status !== 'ready' && <p className="dish-model-message" role="status">
      {status === 'loading' ? 'Loading 3D view…' : 'The 3D view could not load.'}
    </p>}
  </div>
}
