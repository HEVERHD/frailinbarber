// Herramientas de barbería modeladas con código (sin archivos .glb): tijeras, peine,
// navaja y máquina. Cada una mide ~1 unidad de largo y se centra en el origen.
// Only ever called client-side, after `import("three")`.

export type ToolKind = "tijeras" | "peine" | "navaja" | "maquina"
export const TOOL_KINDS: readonly ToolKind[] = ["tijeras", "peine", "navaja", "maquina"]

/** Qué herramienta representa un servicio, por palabras de su nombre */
export function toolForService(name: string): ToolKind {
  const n = name.toLowerCase()
  if (n.includes("barba") || n.includes("afeit")) return "navaja"
  if (n.includes("cerquillo") || n.includes("contorno") || n.includes("diseño") || n.includes("rapado")) return "maquina"
  if (n.includes("niño") || n.includes("nino") || n.includes("peinado")) return "peine"
  return "tijeras"
}

type Three = typeof import("three")

export function makeMaterials(THREE: Three) {
  return {
    steel: new THREE.MeshStandardMaterial({ color: 0xd6dae0, metalness: 0.95, roughness: 0.22 }),
    darkSteel: new THREE.MeshStandardMaterial({ color: 0x9aa1ab, metalness: 0.9, roughness: 0.35 }),
    brand: new THREE.MeshStandardMaterial({ color: 0xe84118, metalness: 0.2, roughness: 0.35 }),
    black: new THREE.MeshStandardMaterial({ color: 0x18181b, metalness: 0.3, roughness: 0.4 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.95, roughness: 0.25 }),
    comb: new THREE.MeshStandardMaterial({ color: 0x1f2937, metalness: 0.1, roughness: 0.3 }),
  }
}
export type ToolMaterials = ReturnType<typeof makeMaterials>

function bladeShape(THREE: Three) {
  const s = new THREE.Shape()
  s.moveTo(0, 0)
  s.quadraticCurveTo(0.32, 0.07, 0.62, 0.012)
  s.lineTo(0.62, -0.004)
  s.quadraticCurveTo(0.3, -0.02, 0, -0.05)
  s.closePath()
  return s
}

function scissors(THREE: Three, m: ToolMaterials) {
  const g = new THREE.Group()
  const bladeGeo = new THREE.ExtrudeGeometry(bladeShape(THREE), { depth: 0.02, bevelEnabled: false })
  const ringGeo = new THREE.TorusGeometry(0.11, 0.028, 10, 28)
  const armGeo = new THREE.BoxGeometry(0.22, 0.04, 0.025)
  // Two halves hinged at the origin; userData.halves lets the scene snip them
  const halves: any[] = []
  for (const side of [1, -1]) {
    const half = new THREE.Group()
    const blade = new THREE.Mesh(bladeGeo, m.steel)
    blade.scale.y = side
    blade.position.z = side * 0.012
    half.add(blade)
    const arm = new THREE.Mesh(armGeo, m.darkSteel)
    arm.position.set(-0.11, side * -0.02, 0)
    half.add(arm)
    const ring = new THREE.Mesh(ringGeo, m.brand)
    ring.position.set(-0.3, side * -0.07, 0)
    half.add(ring)
    halves.push(half)
    g.add(half)
  }
  const pivot = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.07, 12), m.gold)
  pivot.rotation.x = Math.PI / 2
  g.add(pivot)
  g.userData.halves = halves
  g.position.x = -0.12
  const wrap = new THREE.Group()
  wrap.add(g)
  wrap.userData.halves = halves
  return wrap
}

function comb(THREE: Three, m: ToolMaterials) {
  const g = new THREE.Group()
  const spine = new THREE.Mesh(new THREE.BoxGeometry(1, 0.12, 0.04), m.comb)
  spine.position.y = 0.1
  g.add(spine)
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(1, 0.018, 0.042), m.brand)
  stripe.position.y = 0.13
  g.add(stripe)
  const TEETH = 22
  const toothGeo = new THREE.BoxGeometry(0.018, 0.2, 0.03)
  const teeth = new THREE.InstancedMesh(toothGeo, m.comb, TEETH)
  const mtx = new THREE.Matrix4()
  for (let i = 0; i < TEETH; i++) {
    // Fine teeth on one half, wide on the other, like a real comb
    const x = -0.47 + (i / (TEETH - 1)) * 0.94
    const len = i < TEETH / 2 ? 1 : 0.8
    mtx.makeScale(1, len, 1)
    mtx.setPosition(x, -0.06 + (1 - len) * 0.1, 0)
    teeth.setMatrixAt(i, mtx)
  }
  g.add(teeth)
  return g
}

function razor(THREE: Three, m: ToolMaterials) {
  const g = new THREE.Group()
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.1, 0.05), m.black)
  handle.position.x = -0.22
  g.add(handle)
  const inlay = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.025, 0.052), m.gold)
  inlay.position.x = -0.22
  g.add(inlay)
  const s = new THREE.Shape()
  s.moveTo(0, -0.05)
  s.lineTo(0.48, -0.06)
  s.quadraticCurveTo(0.56, 0, 0.5, 0.08)
  s.lineTo(0.02, 0.06)
  s.closePath()
  const blade = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 0.015, bevelEnabled: false }), m.steel)
  blade.position.set(0.06, 0, -0.008)
  g.add(blade)
  const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.07, 12), m.gold)
  pin.rotation.x = Math.PI / 2
  pin.position.x = 0.06
  g.add(pin)
  return g
}

function clipper(THREE: Three, m: ToolMaterials) {
  const g = new THREE.Group()
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.55, 6, 16), m.black)
  body.rotation.z = Math.PI / 2
  body.position.x = -0.1
  g.add(body)
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.152, 0.02, 8, 24), m.brand)
  band.rotation.y = Math.PI / 2
  band.position.x = 0.02
  g.add(band)
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.3, 0.2), m.steel)
  head.position.x = 0.33
  g.add(head)
  const TEETH = 9
  const teeth = new THREE.InstancedMesh(new THREE.BoxGeometry(0.06, 0.02, 0.02), m.darkSteel, TEETH)
  const mtx = new THREE.Matrix4()
  for (let i = 0; i < TEETH; i++) {
    mtx.makeTranslation(0.41, -0.13 + (i / (TEETH - 1)) * 0.26, 0.06)
    teeth.setMatrixAt(i, mtx)
  }
  g.add(teeth)
  const button = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 0.04), m.gold)
  button.position.set(-0.15, 0, 0.15)
  g.add(button)
  return g
}

export function buildTool(THREE: Three, kind: ToolKind, m: ToolMaterials) {
  switch (kind) {
    case "tijeras": return scissors(THREE, m)
    case "peine": return comb(THREE, m)
    case "navaja": return razor(THREE, m)
    case "maquina": return clipper(THREE, m)
  }
}

/** Free every geometry/material under a group (call on unmount) */
export function disposeTree(root: any) {
  const seen = new Set<any>()
  root.traverse((o: any) => {
    for (const x of [o.geometry, ...(Array.isArray(o.material) ? o.material : [o.material])]) {
      if (x && !seen.has(x)) {
        seen.add(x)
        x.dispose()
      }
    }
  })
}

/** Soft studio reflections so the metal reads as metal (one-time, cheap) */
export async function applyStudioEnvironment(THREE: Three, renderer: any, scene: any) {
  const { RoomEnvironment } = await import("three/examples/jsm/environments/RoomEnvironment.js")
  const pmrem = new THREE.PMREMGenerator(renderer)
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  scene.environment = env
  pmrem.dispose()
  return env
}
