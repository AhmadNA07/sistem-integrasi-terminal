import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'

const LENGTH = 9   // panjang bus di dunia 3D (satuan bebas)

/**
 * Bus 3D "Adiputro Jetbus" (CC BY 4.0, Muhamad Mirza Arrafi) dari /models/bus.glb.
 * Bisa diputar dengan menyeret, lalu pelan-pelan kembali ke sudut tiga perempat.
 */
export function Bus3D({ className = '' }: { className?: string }) {
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = host.current
    if (!el) return
    let renderer: THREE.WebGLRenderer
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' }) } catch { return }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 0.82
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    el.appendChild(renderer.domElement)
    renderer.domElement.style.cssText = 'width:100%;height:100%;display:block;touch-action:pan-y;cursor:grab;opacity:0;transition:opacity 1.2s ease'

    const scene = new THREE.Scene()
    const pmrem = new THREE.PMREMGenerator(renderer)
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environment = envTex
    scene.environmentIntensity = 0.7
    const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 100)

    const key = new THREE.DirectionalLight('#fff4e0', 2.0); key.position.set(-6, 10, 8); key.castShadow = true
    key.shadow.mapSize.set(2048, 2048); Object.assign(key.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9 }); key.shadow.radius = 7; key.shadow.bias = -0.0004
    const rim = new THREE.DirectionalLight('#f0b44c', 3); rim.position.set(8, 4, -7)
    const fill = new THREE.DirectionalLight('#7fa8ff', 1.1); fill.position.set(8, 3, 8)
    scene.add(key, rim, fill)

    // bayangan lembut di lantai (lantai sendiri transparan, menyatu dengan latar halaman)
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ opacity: 0.55 }))
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true
    scene.add(floor)

    const stage = new THREE.Group()
    scene.add(stage)

    const loader = new GLTFLoader()
    let disposed = false
    loader.load('/models/bus.glb', gltf => {
      if (disposed) return
      const model = gltf.scene
      // panjang bus ada di sumbu Z → putar agar memanjang di sumbu X (depan ke kanan layar)
      const pivot = new THREE.Group(); pivot.add(model)
      pivot.rotation.y = FRONT_TO_RIGHT
      pivot.updateMatrixWorld(true)
      const box = new THREE.Box3().setFromObject(pivot)
      const size = box.getSize(new THREE.Vector3())
      const s = LENGTH / size.x
      model.scale.setScalar(s)
      pivot.updateMatrixWorld(true)
      const b2 = new THREE.Box3().setFromObject(pivot)
      const c = b2.getCenter(new THREE.Vector3())
      model.position.set(-c.x, -b2.min.y, -c.z)   // pusatkan, taruh roda di lantai
      // cat bodi silver metalik + ban hitam mengilap (bukan dof); material lain tetap bawaan model
      const silver = new THREE.MeshPhysicalMaterial({ color: '#e3e7ee', metalness: 0.65, roughness: 0.19, envMapIntensity: 1.75, clearcoat: 1, clearcoatRoughness: 0.08, side: THREE.DoubleSide })
      const tire = new THREE.MeshPhysicalMaterial({ color: '#0b0d11', metalness: 0.35, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 2.6, side: THREE.DoubleSide })
      const rimChrome = new THREE.MeshPhysicalMaterial({ color: '#f4f7fc', metalness: 1, roughness: 0.07, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 2.8, side: THREE.DoubleSide })
      model.traverse(o => {
        const m = o as THREE.Mesh
        if (!m.isMesh) return
        const name = (m.material as THREE.Material).name
        if (name === 'BODI' || name === 'BODI_ao.png') m.material = silver
        else if (name === 'material') m.material = tire
        else if (name === 'PELEK1') m.material = rimChrome
        m.castShadow = true; m.receiveShadow = false
      })
      stage.add(pivot)
      renderer.domElement.style.opacity = '1'
    })

    // --- interaksi: seret untuk memutar, parallax halus mengikuti kursor
    let dragging = false, lastX = 0, drag = 0
    const down = (e: PointerEvent) => { dragging = true; lastX = e.clientX; renderer.domElement.style.cursor = 'grabbing'; renderer.domElement.setPointerCapture(e.pointerId) }
    const move = (e: PointerEvent) => { if (dragging) { drag += (e.clientX - lastX) * 0.008; lastX = e.clientX } }
    const up = () => { dragging = false; renderer.domElement.style.cursor = 'grab' }
    renderer.domElement.addEventListener('pointerdown', down)
    renderer.domElement.addEventListener('pointermove', move)
    renderer.domElement.addEventListener('pointerup', up)
    renderer.domElement.addEventListener('pointercancel', up)
    const target = { x: 0, y: 0 }, cur = { x: 0, y: 0 }
    const onMove = (e: PointerEvent) => { target.x = (e.clientX / window.innerWidth - 0.5) * 2; target.y = (e.clientY / window.innerHeight - 0.5) * 2 }
    window.addEventListener('pointermove', onMove, { passive: true })

    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let aspect = 1
    const resize = () => {
      const w = el.clientWidth, h = el.clientHeight
      if (!w || !h) return
      aspect = w / h
      renderer.setSize(w, h, false)
      camera.aspect = aspect
      camera.updateProjectionMatrix()
      // geser bus: ke kanan di layar lebar, ke bawah di layar sempit (teks tetap di atas)
      if (aspect < 1) camera.setViewOffset(w, h, 0, -h * 0.25, w, h)
      else camera.setViewOffset(w, h, -w * 0.15, -h * (w < 1280 ? 0.2 : 0.12), w, h)   // laptop kecil: turunkan agar tidak menutupi teks
    }
    const ro = new ResizeObserver(resize); ro.observe(el); resize()

    let visible = true, raf = 0
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting }, { threshold: 0 }); io.observe(el)
    const clock = new THREE.Clock()
    const frame = () => {
      raf = requestAnimationFrame(frame)
      if (!visible || document.hidden) return
      const t = clock.getElapsedTime()
      cur.x += (target.x - cur.x) * 0.04; cur.y += (target.y - cur.y) * 0.04
      if (!dragging) drag *= 0.97   // kembali pelan ke sudut awal
      const sway = reduce ? 0 : Math.sin(t * 0.3) * 0.2
      stage.rotation.y = -0.85 + sway + drag + cur.x * 0.12
      // jarak kamera: makin kecil angkanya, makin besar bus. HP (layar tegak) dan desktop diatur terpisah
      const fov = THREE.MathUtils.degToRad(camera.fov)
      const narrow = aspect < 1
      const needW = LENGTH * (narrow ? 1.2 : 1.6)
      const needH = LENGTH * (narrow ? 0.62 : 0.42)
      const dist = Math.max(needW / aspect / 2, needH) / Math.tan(fov / 2)
      camera.position.set(0, dist * 0.2 - cur.y * 0.4, dist)
      camera.lookAt(0, 1.3, 0)
      renderer.render(scene, camera)
    }
    frame()

    return () => {
      disposed = true
      cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); window.removeEventListener('pointermove', onMove)
      scene.traverse(o => {
        const m = o as THREE.Mesh
        m.geometry?.dispose()
        const mat = m.material as THREE.Material | THREE.Material[] | undefined
        if (mat) (Array.isArray(mat) ? mat : [mat]).forEach(x => { Object.values(x).forEach(v => { if (v instanceof THREE.Texture) v.dispose() }); x.dispose() })
      })
      envTex.dispose(); pmrem.dispose(); renderer.dispose(); renderer.domElement.remove()
    }
  }, [])
  return <div ref={host} className={className} role="img" aria-label="Bus Adiputro Jetbus 3D yang dapat diputar" />
}

// Arah depan bus: +π/2 = depan menghadap kanan layar. Ubah ke -π/2 bila model terbalik.
const FRONT_TO_RIGHT = Math.PI / 2
