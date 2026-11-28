"use client"

import { useEffect, useRef, useState } from "react"
import { applyStudioEnvironment } from "@/lib/three-tools"

const XMAS = [0xdc2626, 0x16a34a, 0xfacc15, 0xf8fafc, 0xef4444]
const BRAND = [0xe84118, 0x10b981, 0xf59e0b, 0x3b82f6, 0x8b5cf6, 0xffffff]
const PIECES = 260
const MAX_DPR = 1.5
const DURATION = 4.6 // s — then the canvas fades out and is torn down
const BASE_Y = 2.2 // gift sits up top, over the success check
const GIFT_S = 0.7

interface GiftBurst3DProps {
  festive: boolean
  /** Called when the show is over (or couldn't start), so the parent can unmount it */
  onDone: () => void
}

/**
 * Celebración al confirmar la cita: una caja de regalo cae, se sacude, la tapa
 * sale volando y explota confeti 3D con física. Dura ~4,5 s.
 */
export default function GiftBurst3D({ festive, onDone }: GiftBurst3DProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const [fading, setFading] = useState(false)
  const doneRef = useRef(onDone)
  doneRef.current = onDone

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    let disposed = false
    let cleanup = () => {}
    import("three")
      .then((THREE) => {
        if (disposed) return
        cleanup = build(THREE, host, festive, () => setFading(true), () => doneRef.current())
      })
      .catch(() => doneRef.current())
    return () => {
      disposed = true
      cleanup()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div
      ref={hostRef}
      className="fixed inset-0 z-50 pointer-events-none"
      style={{ opacity: fading ? 0 : 1, transition: "opacity 0.8s ease" }}
      aria-hidden
    />
  )
}

function build(
  THREE: typeof import("three"),
  host: HTMLDivElement,
  festive: boolean,
  onFade: () => void,
  onEnd: () => void,
): () => void {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_DPR))
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  host.appendChild(renderer.domElement)
  Object.assign(renderer.domElement.style, { width: "100%", height: "100%" })

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 40)
  camera.position.set(0, 0.6, 7)
  camera.lookAt(0, 0.4, 0)
  scene.add(new THREE.HemisphereLight(0xffffff, 0x223344, 1.1))
  const key = new THREE.DirectionalLight(0xffffff, 1.8)
  key.position.set(3, 5, 4)
  scene.add(key)
  let env: any = null
  applyStudioEnvironment(THREE, renderer, scene).then((e) => { env = e }).catch(() => {})

  const palette = festive ? XMAS : BRAND
  const boxColor = festive ? 0xb91c1c : 0xe84118
  const ribbonColor = festive ? 0xfacc15 : 0xffffff

  // ── Gift box ──
  const disposables: any[] = []
  const t = <T,>(x: T) => (disposables.push(x), x)
  const boxMat = t(new THREE.MeshStandardMaterial({ color: boxColor, roughness: 0.45, metalness: 0.1 }))
  const ribbonMat = t(new THREE.MeshStandardMaterial({ color: ribbonColor, roughness: 0.3, metalness: 0.6 }))
  const gift = new THREE.Group()
  scene.add(gift)
  const body = new THREE.Mesh(t(new THREE.BoxGeometry(1.2, 1, 1.2)), boxMat)
  gift.add(body)
  for (const rotY of [0, Math.PI / 2]) {
    const band = new THREE.Mesh(t(new THREE.BoxGeometry(0.2, 1.01, 1.21)), ribbonMat)
    band.rotation.y = rotY
    gift.add(band)
  }
  const lid = new THREE.Group()
  const lidBox = new THREE.Mesh(t(new THREE.BoxGeometry(1.32, 0.24, 1.32)), boxMat)
  lid.add(lidBox)
  for (const rotY of [0, Math.PI / 2]) {
    const band = new THREE.Mesh(t(new THREE.BoxGeometry(0.2, 0.25, 1.33)), ribbonMat)
    band.rotation.y = rotY
    lid.add(band)
  }
  const loopGeo = t(new THREE.TorusGeometry(0.2, 0.06, 10, 24))
  for (const s of [1, -1]) {
    const bow = new THREE.Mesh(loopGeo, ribbonMat)
    bow.position.set(s * 0.18, 0.28, 0)
    bow.rotation.set(0, 0, s * 0.6)
    lid.add(bow)
  }
  lid.position.y = 0.62
  gift.add(lid)

  // ── Confetti: one instanced mesh, per-piece color and physics ──
  const conf = new THREE.InstancedMesh(
    t(new THREE.PlaneGeometry(0.09, 0.16)),
    t(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.4, metalness: 0.3 })),
    PIECES,
  )
  conf.frustumCulled = false
  scene.add(conf)
  const color = new THREE.Color()
  const p = new Float32Array(PIECES * 3)
  const v = new Float32Array(PIECES * 3)
  const rot = new Float32Array(PIECES * 3)
  const spin = new Float32Array(PIECES * 3)
  for (let i = 0; i < PIECES; i++) {
    conf.setColorAt(i, color.setHex(palette[i % palette.length]))
    const a = Math.random() * Math.PI * 2
    // A wide, low fountain: it spreads across the screen and rains over the card
    const up = 2 + Math.random() * 3
    const out = 1.2 + Math.random() * 3
    v.set([Math.cos(a) * out, up, Math.sin(a) * out], i * 3)
    spin.set([(Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14], i * 3)
    rot.set([Math.random() * 6, Math.random() * 6, Math.random() * 6], i * 3)
  }
  conf.instanceColor!.needsUpdate = true
  const dummy = new THREE.Object3D()
  const hideAll = () => {
    dummy.scale.setScalar(0)
    dummy.updateMatrix()
    for (let i = 0; i < PIECES; i++) conf.setMatrixAt(i, dummy.matrix)
    conf.instanceMatrix.needsUpdate = true
  }
  hideAll()

  const resize = () => {
    const w = host.clientWidth || 1
    const h = host.clientHeight || 1
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.position.z = w / h < 0.6 ? 9 : 7
    camera.updateProjectionMatrix()
  }
  resize()
  window.addEventListener("resize", resize)

  // Timeline (s): 0–0.6 drop in · 0.6–1.2 shake · 1.2 pop · then confetti falls
  const POP = 1.2
  const timer = new THREE.Clock()
  let frame = 0
  let popped = false
  let faded = false
  const loop = () => {
    // Physics runs in fixed 1/60 s substeps so a slow phone (few frames) still
    // gets the same burst, just less smooth
    const dt = Math.min(timer.getDelta(), 0.25)
    const time = timer.elapsedTime

    if (time < 0.6) {
      const e = 1 - Math.pow(1 - time / 0.6, 3)
      gift.position.y = BASE_Y + 3 * (1 - e)
      gift.scale.setScalar(GIFT_S * (0.6 + e * 0.4))
    } else if (time < POP) {
      gift.position.y = BASE_Y
      const k = (time - 0.6) / (POP - 0.6)
      gift.rotation.z = Math.sin(time * 40) * 0.08 * k
      gift.scale.setScalar(GIFT_S * (1 + Math.sin(k * Math.PI) * 0.06))
    } else {
      gift.rotation.z *= 0.8
      // Lid flies off spinning; box shrinks away behind the confetti
      const k = time - POP
      lid.position.y = 0.62 + k * 4.5 - k * k * 3
      lid.position.x = k * 1.2
      lid.rotation.x = k * 5
      lid.rotation.z = -k * 3
      gift.scale.setScalar(Math.max(0.001, GIFT_S * (1 - Math.max(0, k - 0.8) * 1.2)))
    }
    gift.rotation.y = time * 0.8

    if (time >= POP) {
      if (!popped) popped = true
      // First frame after the pop only simulates the time since the pop
      let remaining = Math.min(dt, time - POP)
      while (remaining > 1e-4) {
        const h = Math.min(remaining, 1 / 60)
        remaining -= h
        const drag = Math.exp(-h * 1.6)
        for (let i = 0; i < PIECES; i++) {
          const ix = i * 3
          // Gravity + air drag; paper flutters as it falls
          v[ix + 1] -= 6.5 * h
          v[ix] *= drag; v[ix + 1] *= drag; v[ix + 2] *= drag
          p[ix] += v[ix] * h + Math.sin(time * 6 + i) * 0.004
          p[ix + 1] += v[ix + 1] * h
          p[ix + 2] += v[ix + 2] * h
          rot[ix] += spin[ix] * h; rot[ix + 1] += spin[ix + 1] * h; rot[ix + 2] += spin[ix + 2] * h
        }
      }
      for (let i = 0; i < PIECES; i++) {
        const ix = i * 3
        dummy.position.set(p[ix], p[ix + 1] + BASE_Y + 0.5, p[ix + 2])
        dummy.rotation.set(rot[ix], rot[ix + 1], rot[ix + 2])
        dummy.scale.setScalar(1)
        dummy.updateMatrix()
        conf.setMatrixAt(i, dummy.matrix)
      }
      conf.instanceMatrix.needsUpdate = true
    }

    renderer.render(scene, camera)

    if (time > DURATION - 0.8 && !faded) {
      faded = true
      onFade()
    }
    if (time > DURATION) {
      onEnd()
      return
    }
    frame = requestAnimationFrame(loop)
  }
  frame = requestAnimationFrame(loop)

  return () => {
    cancelAnimationFrame(frame)
    window.removeEventListener("resize", resize)
    disposables.forEach((d) => d.dispose())
    conf.dispose()
    env?.dispose()
    renderer.dispose()
    renderer.domElement.remove()
  }
}
