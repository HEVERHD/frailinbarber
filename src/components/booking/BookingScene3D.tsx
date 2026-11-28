"use client"

import { useEffect, useRef, useState } from "react"
import { canUse3D } from "@/components/SnowGlobe3D"
import {
  TOOL_KINDS, buildTool, makeMaterials, disposeTree, applyStudioEnvironment, type ToolKind,
} from "@/lib/three-tools"

export type BookingStage = "barber" | "service" | "datetime" | "info" | "confirm"

interface BookingScene3DProps {
  stage: BookingStage
  /** Tool of the service just picked: it flies to the front and spins */
  focusTool: ToolKind | null
  /** "HH:MM" chosen in the datetime step — the clock hands turn to it */
  time: string | null
  /** Snow (Navidad / Año Nuevo) or gold dust the rest of the year */
  festive: boolean
}

/**
 * Escena 3D detrás del flujo de agendamiento (un solo lienzo para todos los pasos):
 * herramientas flotando en servicio, reloj en horario, calma en datos.
 * Not rendered at all on devices that can't afford it.
 */
export default function BookingScene3D(props: BookingScene3DProps) {
  const [enabled, setEnabled] = useState(false)
  useEffect(() => setEnabled(canUse3D()), [])
  if (!enabled) return null
  return <Scene {...props} />
}

function Scene({ stage, focusTool, time, festive }: BookingScene3DProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const propsRef = useRef({ stage, focusTool, time, festive, focusAt: 0 })
  const [ready, setReady] = useState(false)

  if (propsRef.current.focusTool !== focusTool && focusTool) propsRef.current.focusAt = performance.now()
  Object.assign(propsRef.current, { stage, focusTool, time, festive })

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    let disposed = false
    let cleanup = () => {}
    import("three")
      .then((THREE) => {
        if (disposed) return
        cleanup = build(THREE, host, propsRef, () => setReady(true))
      })
      .catch(() => {})
    return () => {
      disposed = true
      cleanup()
    }
  }, [])

  return (
    <div
      ref={hostRef}
      className="fixed inset-0 z-[5] pointer-events-none"
      style={{ opacity: ready ? 1 : 0, transition: "opacity 1s ease" }}
      aria-hidden
    />
  )
}

// Where each tool rests: the cards are opaque, so the tools live in the free bands —
// beside the step title up top and under the last card at the bottom
const HOMES: Record<ToolKind, { x: number; y: number; z: number; s: number; rz: number }> = {
  tijeras: { x: -1.25, y: 2.2, z: -1.2, s: 0.75, rz: 0.5 },
  peine: { x: 1.3, y: 1.85, z: -1.6, s: 0.7, rz: -0.35 },
  navaja: { x: -1.2, y: -2.85, z: -1.4, s: 0.75, rz: 0.25 },
  maquina: { x: 1.15, y: -3.0, z: -1.2, s: 0.75, rz: -0.6 },
}
const FOCUS_MS = 1600
const MAX_DPR = 1.5
const DUST = 140

function build(
  THREE: typeof import("three"),
  host: HTMLDivElement,
  propsRef: { current: { stage: BookingStage; focusTool: ToolKind | null; time: string | null; festive: boolean; focusAt: number } },
  onFirstFrame: () => void,
): () => void {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_DPR))
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  host.appendChild(renderer.domElement)
  Object.assign(renderer.domElement.style, { width: "100%", height: "100%" })

  const scene = new THREE.Scene()
  scene.fog = new THREE.Fog(0x000a1a, 4, 11)
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 30)
  camera.position.set(0, 0, 6)

  scene.add(new THREE.HemisphereLight(0xffffff, 0x0b1830, 0.8))
  const key = new THREE.DirectionalLight(0xffffff, 1.4)
  key.position.set(3, 4, 5)
  scene.add(key)
  const rim = new THREE.PointLight(0xe84118, 6, 9)
  rim.position.set(-2.5, -1, 1.5)
  scene.add(rim)
  let env: any = null
  applyStudioEnvironment(THREE, renderer, scene).then((e) => { env = e }).catch(() => {})

  const mats = makeMaterials(THREE)
  const root = new THREE.Group()
  scene.add(root)

  // ── Tools ──
  const tools = TOOL_KINDS.map((kind, i) => {
    const obj = buildTool(THREE, kind, mats)
    const h = HOMES[kind]
    obj.position.set(h.x, h.y, h.z)
    obj.scale.setScalar(h.s)
    obj.rotation.z = h.rz
    root.add(obj)
    return { kind, obj, h, phase: i * 1.7, spin: 0 }
  })

  // ── Clock (datetime step) ──
  const clock = new THREE.Group()
  const face = new THREE.Mesh(
    new THREE.CircleGeometry(0.62, 48),
    new THREE.MeshStandardMaterial({ color: 0x0b1630, metalness: 0.2, roughness: 0.6 }),
  )
  clock.add(face)
  const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.64, 0.06, 14, 64), mats.gold)
  clock.add(bezel)
  const tickGeo = new THREE.BoxGeometry(0.025, 0.09, 0.02)
  for (let i = 0; i < 12; i++) {
    const t = new THREE.Mesh(tickGeo, i % 3 === 0 ? mats.gold : mats.steel)
    const a = (i / 12) * Math.PI * 2
    t.position.set(Math.sin(a) * 0.52, Math.cos(a) * 0.52, 0.02)
    t.rotation.z = -a
    if (i % 3 === 0) t.scale.set(1.6, 1.4, 1)
    clock.add(t)
  }
  const makeHand = (len: number, w: number, mat: any) => {
    const pivot = new THREE.Group()
    const hand = new THREE.Mesh(new THREE.BoxGeometry(w, len, 0.02), mat)
    hand.position.y = len / 2 - 0.05
    pivot.add(hand)
    pivot.position.z = 0.04
    clock.add(pivot)
    return pivot
  }
  const hourHand = makeHand(0.32, 0.05, mats.gold)
  const minHand = makeHand(0.46, 0.03, mats.steel)
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 16), mats.brand)
  cap.rotation.x = Math.PI / 2
  cap.position.z = 0.06
  clock.add(cap)
  clock.position.set(1.2, 1.6, -1) // beside the step title
  clock.scale.setScalar(0.001)
  root.add(clock)

  // ── Dust / snow with depth (bokeh) ──
  const dot = document.createElement("canvas")
  dot.width = dot.height = 32
  const dctx = dot.getContext("2d")!
  const grad = dctx.createRadialGradient(16, 16, 0, 16, 16, 16)
  grad.addColorStop(0, "rgba(255,255,255,1)")
  grad.addColorStop(1, "rgba(255,255,255,0)")
  dctx.fillStyle = grad
  dctx.fillRect(0, 0, 32, 32)
  const dotTex = new THREE.CanvasTexture(dot)
  const dustPos = new Float32Array(DUST * 3)
  const dustSpeed = new Float32Array(DUST)
  for (let i = 0; i < DUST; i++) {
    dustPos.set([(Math.random() - 0.5) * 7, (Math.random() - 0.5) * 9, -6 + Math.random() * 7], i * 3)
    dustSpeed[i] = 0.15 + Math.random() * 0.35
  }
  const dustGeo = new THREE.BufferGeometry()
  dustGeo.setAttribute("position", new THREE.BufferAttribute(dustPos, 3))
  const dustMat = new THREE.PointsMaterial({ size: 0.09, map: dotTex, transparent: true, depthWrite: false, opacity: 0.55 })
  const dust = new THREE.Points(dustGeo, dustMat)
  root.add(dust)

  // ── Size + visibility ──
  const resize = () => {
    const w = host.clientWidth || 1
    const h = host.clientHeight || 1
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    // Narrow phones: pull the camera back a bit so the side tools stay on screen
    camera.position.z = w / h < 0.6 ? 6.6 : 6
    camera.updateProjectionMatrix()
  }
  resize()
  window.addEventListener("resize", resize)

  // Gentle parallax from the gyroscope / mouse
  let px = 0, py = 0
  const onOrient = (e: DeviceOrientationEvent) => {
    if (e.gamma == null || e.beta == null) return
    px = Math.max(-1, Math.min(1, e.gamma / 30))
    py = Math.max(-1, Math.min(1, (e.beta - 45) / 30))
  }
  const onMouse = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") return
    px = (e.clientX / window.innerWidth) * 2 - 1
    py = (e.clientY / window.innerHeight) * 2 - 1
  }
  window.addEventListener("deviceorientation", onOrient)
  window.addEventListener("pointermove", onMouse)

  // ── Loop ──
  const lerp = (a: number, b: number, k: number) => a + (b - a) * k
  const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
  const timer = new THREE.Clock()
  let frame = 0
  let drew = false
  let calm = 0 // 0 = lively, 1 = info step (slow, dim)
  let clockIn = 0
  let handH = 0, handM = 0

  const loop = () => {
    frame = requestAnimationFrame(loop)
    // Easing is frame-rate independent, so a slow phone lands in the same place
    const dt = Math.min(timer.getDelta(), 0.25)
    // Typing in the info step: don't spend battery behind the keyboard
    if (document.hidden || document.activeElement?.tagName === "INPUT") return
    const t = timer.elapsedTime
    const { stage, focusTool, time, festive, focusAt } = propsRef.current
    const k = 1 - Math.exp(-dt * 3)

    const toolsBack = stage === "datetime" || stage === "info" || stage === "confirm"
    calm = lerp(calm, stage === "info" ? 1 : 0, k)
    const speed = 1 - calm * 0.75

    const focusP = focusTool ? Math.min(1, (performance.now() - focusAt) / FOCUS_MS) : 1
    for (const tl of tools) {
      const { obj, h } = tl
      const isFocus = tl.kind === focusTool && focusP < 1
      let tx = h.x + Math.sin(t * 0.4 * speed + tl.phase) * 0.12
      let ty = h.y + Math.sin(t * 0.55 * speed + tl.phase) * 0.18
      let tz = h.z - (toolsBack ? 3.5 : 0)
      let ts = h.s
      if (isFocus) {
        // Out to the front and back again
        const e = Math.sin(ease(focusP) * Math.PI)
        tx = lerp(tx, 0, e)
        ty = lerp(ty, 0.9, e)
        tz = lerp(tz, 2.2, e)
        ts = lerp(ts, 1.1, e)
        tl.spin += dt * 9 * e
      }
      obj.position.x = lerp(obj.position.x, tx, isFocus ? 0.35 : k)
      obj.position.y = lerp(obj.position.y, ty, isFocus ? 0.35 : k)
      obj.position.z = lerp(obj.position.z, tz, isFocus ? 0.35 : k)
      obj.scale.setScalar(lerp(obj.scale.x, ts, isFocus ? 0.35 : k))
      obj.rotation.y = t * 0.5 * speed + tl.phase + tl.spin
      obj.rotation.x = Math.sin(t * 0.3 + tl.phase) * 0.35
      // Scissors snip now and then
      const halves = obj.userData.halves as any[] | undefined
      if (halves) {
        const open = 0.12 + Math.max(0, Math.sin(t * 2.2 * speed)) * 0.32
        halves[0].rotation.z = open
        halves[1].rotation.z = -open
      }
    }

    // Clock: grows in on the datetime step; hands turn to the chosen slot (or now)
    clockIn = lerp(clockIn, stage === "datetime" ? 1 : 0, k)
    clock.scale.setScalar(Math.max(0.001, clockIn * 0.62))
    clock.rotation.y = Math.sin(t * 0.5) * 0.35 + (1 - clockIn) * 2
    clock.position.y = 1.6 + Math.sin(t * 0.8) * 0.06
    let hh: number, mm: number
    if (time) {
      ;[hh, mm] = time.split(":").map(Number)
    } else {
      const d = new Date()
      hh = d.getHours()
      mm = d.getMinutes() + d.getSeconds() / 60
    }
    const targetM = -(mm / 60) * Math.PI * 2
    const targetH = -(((hh % 12) + mm / 60) / 12) * Math.PI * 2
    handM = lerp(handM, targetM, k)
    handH = lerp(handH, targetH, k)
    minHand.rotation.z = handM
    hourHand.rotation.z = handH

    // Dust drifts down (snow) or floats up (gold dust)
    dustMat.color.setHex(festive ? 0xffffff : 0xf5c842)
    dustMat.opacity = 0.55 - calm * 0.3
    const dir = festive ? -1 : 1
    for (let i = 0; i < DUST; i++) {
      const iy = i * 3 + 1
      dustPos[iy] += dir * dustSpeed[i] * dt * speed
      dustPos[i * 3] += Math.sin(t * 0.5 + i) * 0.002
      if (dustPos[iy] < -4.5) dustPos[iy] = 4.5
      if (dustPos[iy] > 4.5) dustPos[iy] = -4.5
    }
    dustGeo.attributes.position.needsUpdate = true

    root.rotation.y = lerp(root.rotation.y, px * 0.12, k)
    root.rotation.x = lerp(root.rotation.x, py * 0.08, k)
    renderer.toneMappingExposure = 1 - calm * 0.35

    renderer.render(scene, camera)
    if (!drew) {
      drew = true
      onFirstFrame()
    }
  }
  loop()

  return () => {
    cancelAnimationFrame(frame)
    window.removeEventListener("resize", resize)
    window.removeEventListener("deviceorientation", onOrient)
    window.removeEventListener("pointermove", onMouse)
    disposeTree(root)
    Object.values(mats).forEach((m) => m.dispose())
    dotTex.dispose()
    env?.dispose()
    renderer.dispose()
    renderer.domElement.remove()
  }
}
