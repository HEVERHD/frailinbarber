"use client"

import { useEffect, useRef, useState } from "react"

/**
 * ¿Vale la pena el 3D en este equipo? Sin WebGL, con ahorro de datos, movimiento
 * reducido o gama baja se queda la bola en CSS.
 */
export function canUse3D(): boolean {
  if (typeof window === "undefined") return false
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } }
  if (nav.connection?.saveData) return false
  if (nav.hardwareConcurrency && nav.hardwareConcurrency < 4) return false
  if (nav.deviceMemory && nav.deviceMemory < 3) return false
  try {
    const c = document.createElement("canvas")
    return !!(c.getContext("webgl2") || c.getContext("webgl"))
  } catch {
    return false
  }
}

const SNOW_COUNT = 220
const GLOBE_R = 1
const GROUND_Y = -0.6
const MAX_DPR = 1.5

interface SnowGlobe3DProps {
  /** Pause the render loop when the globe isn't on screen (other HUD phase) */
  active: boolean
  /** Increment to shake the globe */
  shakeKey: number
  logoSrc: string
  onError?: () => void
  /** Fires once the first frame is drawn, so the parent can cross-fade */
  onReady?: () => void
}

export default function SnowGlobe3D({ active, shakeKey, logoSrc, onError, onReady }: SnowGlobe3DProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const activeRef = useRef(active)
  const shakeRef = useRef<(() => void) | null>(null)
  const [ready, setReady] = useState(false)

  activeRef.current = active

  useEffect(() => {
    if (shakeKey > 0) shakeRef.current?.()
  }, [shakeKey])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    let disposed = false
    let cleanup = () => {}

    import("three")
      .then((THREE) => {
        if (disposed) return
        cleanup = buildScene(THREE, host, logoSrc, activeRef, shakeRef, () => {
          setReady(true)
          onReady?.()
        })
      })
      .catch(() => onError?.())

    return () => {
      disposed = true
      cleanup()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [logoSrc])

  return (
    <div
      ref={hostRef}
      className="absolute inset-0"
      style={{ opacity: ready ? 1 : 0, transition: "opacity 0.6s ease" }}
      aria-hidden
    />
  )
}

function buildScene(
  THREE: typeof import("three"),
  host: HTMLDivElement,
  logoSrc: string,
  activeRef: { current: boolean },
  shakeRef: { current: (() => void) | null },
  onFirstFrame: () => void,
): () => void {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_DPR))
  renderer.outputColorSpace = THREE.SRGBColorSpace
  host.appendChild(renderer.domElement)
  renderer.domElement.style.width = "100%"
  renderer.domElement.style.height = "100%"

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 20)
  // Framed so the whole globe + base fit inside the HUD square
  camera.position.set(0, 0.2, 5.6)
  camera.lookAt(0, -0.22, 0)

  // ── Lights ──
  scene.add(new THREE.HemisphereLight(0xfff4e0, 0x1b2a1f, 1.4))
  const key = new THREE.DirectionalLight(0xffffff, 1.6)
  key.position.set(2, 3, 3)
  scene.add(key)
  const warm = new THREE.PointLight(0xff3b3b, 1.2, 3)
  warm.position.set(-0.5, 0.2, 0.6)
  scene.add(warm)
  const cool = new THREE.PointLight(0x22c55e, 0.9, 3)
  cool.position.set(0.6, -0.1, 0.5)
  scene.add(cool)

  const disposables: Array<{ dispose: () => void }> = []
  const track = <T extends { dispose: () => void }>(x: T) => (disposables.push(x), x)

  // Everything that rocks together on shake
  const globe = new THREE.Group()
  scene.add(globe)

  // ── Base: dark lacquer with gold rings ──
  const baseMat = track(new THREE.MeshStandardMaterial({ color: 0x7f1d1d, roughness: 0.45, metalness: 0.2 }))
  const goldMat = track(new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.25, metalness: 0.9 }))
  const base = new THREE.Mesh(track(new THREE.CylinderGeometry(0.82, 1.0, 0.42, 48)), baseMat)
  base.position.y = -0.98
  globe.add(base)
  const ringTop = new THREE.Mesh(track(new THREE.TorusGeometry(0.82, 0.035, 12, 64)), goldMat)
  ringTop.rotation.x = Math.PI / 2
  ringTop.position.y = -0.77
  globe.add(ringTop)
  const ringBottom = new THREE.Mesh(track(new THREE.TorusGeometry(1.0, 0.03, 12, 64)), goldMat)
  ringBottom.rotation.x = Math.PI / 2
  ringBottom.position.y = -1.19
  globe.add(ringBottom)

  // ── Inside: snow ground, little pines, the logo ──
  const groundR = Math.sqrt(GLOBE_R * GLOBE_R - GROUND_Y * GROUND_Y) - 0.02
  const snowMat = track(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }))
  const ground = new THREE.Mesh(track(new THREE.CylinderGeometry(groundR, groundR, 0.04, 48)), snowMat)
  ground.position.y = GROUND_Y
  globe.add(ground)
  const moundGeo = track(new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2))
  for (const [x, z, s] of [[-0.35, 0.25, 0.28], [0.4, 0.1, 0.22], [0.05, -0.35, 0.3], [-0.1, 0.45, 0.16]]) {
    const m = new THREE.Mesh(moundGeo, snowMat)
    m.scale.set(s, s * 0.35, s)
    m.position.set(x, GROUND_Y + 0.02, z)
    globe.add(m)
  }

  const pineMat = track(new THREE.MeshStandardMaterial({ color: 0x166534, roughness: 0.7 }))
  const pineGeo = track(new THREE.ConeGeometry(0.11, 0.32, 10))
  const capGeo = track(new THREE.ConeGeometry(0.05, 0.09, 10))
  const starMat = track(new THREE.MeshStandardMaterial({ color: 0xfde047, emissive: 0xfacc15, emissiveIntensity: 1.2 }))
  const starGeo = track(new THREE.OctahedronGeometry(0.035))
  const PINES = 7
  for (let i = 0; i < PINES; i++) {
    const a = (i / PINES) * Math.PI * 2 + 0.4
    const r = 0.5 + (i % 2) * 0.12
    const s = 0.8 + (i % 3) * 0.2
    const pine = new THREE.Group()
    const body = new THREE.Mesh(pineGeo, pineMat)
    body.position.y = 0.16 * s
    body.scale.setScalar(s)
    pine.add(body)
    const cap = new THREE.Mesh(capGeo, snowMat)
    cap.position.y = 0.29 * s
    cap.scale.setScalar(s)
    pine.add(cap)
    if (i % 3 === 0) {
      const star = new THREE.Mesh(starGeo, starMat)
      star.position.y = 0.35 * s
      pine.add(star)
    }
    pine.position.set(Math.cos(a) * r, GROUND_Y, Math.sin(a) * r * 0.7 - 0.1)
    globe.add(pine)
  }

  const logoTex = track(new THREE.TextureLoader().load(logoSrc))
  logoTex.colorSpace = THREE.SRGBColorSpace
  const logo = new THREE.Mesh(
    track(new THREE.PlaneGeometry(1.1, 1.1)),
    track(new THREE.MeshBasicMaterial({ map: logoTex, transparent: true, alphaTest: 0.05, side: THREE.DoubleSide })),
  )
  logo.position.set(0, -0.02, 0.05)
  globe.add(logo)

  // ── Snow particles (round sprite drawn on a canvas, no image download) ──
  const flakeCanvas = document.createElement("canvas")
  flakeCanvas.width = flakeCanvas.height = 32
  const fctx = flakeCanvas.getContext("2d")!
  const grad = fctx.createRadialGradient(16, 16, 0, 16, 16, 16)
  grad.addColorStop(0, "rgba(255,255,255,1)")
  grad.addColorStop(0.5, "rgba(255,255,255,0.8)")
  grad.addColorStop(1, "rgba(255,255,255,0)")
  fctx.fillStyle = grad
  fctx.fillRect(0, 0, 32, 32)
  const flakeTex = track(new THREE.CanvasTexture(flakeCanvas))

  const pos = new Float32Array(SNOW_COUNT * 3)
  const vel = new Float32Array(SNOW_COUNT * 3)
  const INNER = GLOBE_R - 0.06
  const spawn = (i: number, anywhere: boolean) => {
    // Random point inside the sphere above the ground
    for (;;) {
      const x = (Math.random() * 2 - 1) * INNER
      const z = (Math.random() * 2 - 1) * INNER
      const y = anywhere ? GROUND_Y + Math.random() * (INNER - GROUND_Y) : INNER * (0.55 + Math.random() * 0.4)
      if (x * x + y * y + z * z < INNER * INNER) {
        pos.set([x, y, z], i * 3)
        vel.set([0, 0, 0], i * 3)
        return
      }
    }
  }
  for (let i = 0; i < SNOW_COUNT; i++) spawn(i, true)
  const snowGeo = track(new THREE.BufferGeometry())
  snowGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3))
  const snow = new THREE.Points(
    snowGeo,
    track(new THREE.PointsMaterial({ size: 0.075, map: flakeTex, transparent: true, depthWrite: false, color: 0xffffff })),
  )
  globe.add(snow)

  // ── Glass: fresnel rim + specular highlight, drawn last ──
  const glassMat = track(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uTint: { value: new THREE.Color(0xdff6ff) } },
      vertexShader: `
        varying vec3 vN; varying vec3 vV;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal);
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform vec3 uTint; varying vec3 vN; varying vec3 vV;
        void main() {
          float f = pow(1.0 - max(dot(vN, vV), 0.0), 2.6);
          vec3 L = normalize(vec3(-0.5, 0.8, 0.6));
          float spec = pow(max(dot(reflect(-L, vN), vV), 0.0), 60.0);
          float a = 0.05 + f * 0.55 + spec * 0.9;
          gl_FragColor = vec4(uTint + spec, a);
        }`,
    }),
  )
  const glass = new THREE.Mesh(track(new THREE.SphereGeometry(GLOBE_R, 48, 32)), glassMat)
  glass.renderOrder = 10
  globe.add(glass)

  // ── Physics state ──
  let swirl = 0 // energy from a shake, decays
  let rock = 0 // visual rock of the whole globe
  let tiltX = 0 // gravity tilt from the gyroscope (-1..1)
  shakeRef.current = () => {
    swirl = 1
    rock = 1
    // Kick resting flakes back into the water
    for (let i = 0; i < SNOW_COUNT; i++) {
      vel[i * 3] += (Math.random() - 0.5) * 1.2
      vel[i * 3 + 1] += 0.6 + Math.random() * 1.4
      vel[i * 3 + 2] += (Math.random() - 0.5) * 1.2
    }
  }
  // Start mid-swirl so it's already snowing when it appears
  swirl = 0.5

  const onOrient = (e: DeviceOrientationEvent) => {
    if (e.gamma != null) tiltX = Math.max(-1, Math.min(1, e.gamma / 45))
  }
  // Android fires devicemotion freely; a hard shake of the phone shakes the globe
  let lastMotionShake = 0
  const onMotion = (e: DeviceMotionEvent) => {
    const a = e.acceleration
    if (!a || a.x == null || a.y == null || a.z == null) return
    if (Math.hypot(a.x, a.y, a.z) > 14 && performance.now() - lastMotionShake > 1200) {
      lastMotionShake = performance.now()
      shakeRef.current?.()
    }
  }
  window.addEventListener("deviceorientation", onOrient)
  window.addEventListener("devicemotion", onMotion)

  // ── Size + visibility ──
  const resize = () => {
    const w = host.clientWidth || 1
    const h = host.clientHeight || 1
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }
  resize()
  const ro = new ResizeObserver(resize)
  ro.observe(host)

  let onScreen = true
  const io = new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting })
  io.observe(host)

  // ── Loop ──
  const clock = new THREE.Clock()
  let frame = 0
  let drew = false
  const loop = () => {
    frame = requestAnimationFrame(loop)
    const dt = Math.min(clock.getDelta(), 0.05)
    if (!activeRef.current || !onScreen || document.hidden) return
    const t = clock.elapsedTime

    swirl = Math.max(0, swirl - dt * 0.35)
    rock = Math.max(0, rock - dt * 1.6)

    const gx = tiltX * 0.08
    for (let i = 0; i < SNOW_COUNT; i++) {
      const ix = i * 3
      let x = pos[ix], y = pos[ix + 1], z = pos[ix + 2]
      let vx = vel[ix], vy = vel[ix + 1], vz = vel[ix + 2]

      // Swirl around the vertical axis while energy lasts
      if (swirl > 0) {
        vx += -z * swirl * 2.2 * dt
        vz += x * swirl * 2.2 * dt
        vy += (Math.sin(t * 3 + i) * 0.5) * swirl * dt
      }
      // Gentle gravity (snow in liquid) + gyroscope drift + water drag
      vy -= 0.35 * dt
      vx += gx * dt
      const drag = Math.exp(-dt * 2.2)
      vx *= drag; vy *= drag; vz *= drag

      x += vx * dt; y += vy * dt; z += vz * dt

      // Stay inside the glass
      const r = Math.hypot(x, y, z)
      if (r > INNER) {
        const k = INNER / r
        x *= k; y *= k; z *= k
        vx *= -0.3; vy *= -0.3; vz *= -0.3
      }
      // Settle on the ground; now and then a flake respawns up top so it keeps snowing
      if (y < GROUND_Y + 0.02) {
        y = GROUND_Y + 0.02
        vx = vy = vz = 0
        if (Math.random() < dt * 0.25) {
          spawn(i, false)
          continue
        }
      }
      pos[ix] = x; pos[ix + 1] = y; pos[ix + 2] = z
      vel[ix] = vx; vel[ix + 1] = vy; vel[ix + 2] = vz
    }
    snowGeo.attributes.position.needsUpdate = true

    // Logo sways a little; the globe rocks when shaken
    logo.rotation.y = Math.sin(t * 0.7) * 0.32
    globe.rotation.z = Math.sin(t * 18) * 0.06 * rock + tiltX * 0.05
    globe.rotation.y = Math.sin(t * 0.25) * 0.15
    globe.position.y = Math.sin(t * 1.2) * 0.025

    renderer.render(scene, camera)
    if (!drew) {
      drew = true
      onFirstFrame()
    }
  }
  loop()

  return () => {
    cancelAnimationFrame(frame)
    shakeRef.current = null
    window.removeEventListener("deviceorientation", onOrient)
    window.removeEventListener("devicemotion", onMotion)
    ro.disconnect()
    io.disconnect()
    disposables.forEach((d) => d.dispose())
    renderer.dispose()
    renderer.domElement.remove()
  }
}
