import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// Lofts a 2D grid of [x, y, z] points as an indexed mesh so vertex normals are smooth.
function loftGrid(grid, flip = false) {
  const rows = grid.length, cols = grid[0].length
  const pos = [], indices = []
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const p = grid[r][c]
      pos.push(p[0], p[1], p[2])
    }
  }
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c, b = a + 1
      const d = (r + 1) * cols + c, e = d + 1
      if (flip) {
        indices.push(a, d, b, b, d, e)
      } else {
        indices.push(a, b, d, b, e, d)
      }
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

// Mirrors a right-side [x, y, z] grid across X = 0.
function mirrorGrid(grid) {
  return grid.map(row => row.map(([x, y, z]) => [-x, y, z]))
}

// Builds a solid quad panel from 4 corners [x, y, z] with slight thickness.
function quadPanel(p0, p1, p2, p3, thickness = 0.014) {
  const a = new THREE.Vector3(...p0)
  const b = new THREE.Vector3(...p1)
  const c = new THREE.Vector3(...p2)
  const d = new THREE.Vector3(...p3)
  const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(d, a)).normalize()
  const off = n.clone().multiplyScalar(thickness / 2)
  const f = [a, b, c, d].map(p => p.clone().add(off))
  const r = [a, b, c, d].map(p => p.clone().sub(off))
  const pos = []
  const tri = (v0, v1, v2) => pos.push(v0.x, v0.y, v0.z, v1.x, v1.y, v1.z, v2.x, v2.y, v2.z)
  tri(f[0], f[1], f[2]); tri(f[0], f[2], f[3])
  tri(r[0], r[2], r[1]); tri(r[0], r[3], r[2])
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4
    tri(f[i], r[i], r[j]); tri(f[i], r[j], f[j])
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.computeVertexNormals()
  return geo
}

export function createCar(weather) {
  const group = new THREE.Group()
  const body = new THREE.Group()
  group.add(body)

  const white = 0xf2f4f6, black = 0x18181c, darkGray = 0x262930, interiorDark = 0x1e2025
  const silver = 0xd6dbe0, metal = 0xffffff, cream = 0xffedc4
  const amber = 0xee7909, plateWhite = 0xf4f2ea

  const trim = new THREE.MeshPhongMaterial({ vertexColors: true, specular: 0x373231 })
  const lamp = new THREE.MeshPhongMaterial({ vertexColors: true, emissive: 0xff1402, shininess: 90 })
  const reverseLamp = new THREE.MeshPhongMaterial({ vertexColors: true, emissive: 0xffffff, shininess: 90 })
  const headlight = new THREE.MeshPhongMaterial({ vertexColors: true, emissive: 0xffdda1 })
  const paint = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 140, specular: 0xaab0b8 })
  const chrome = paint.clone()
  const glass = paint.clone()
  const lens = new THREE.MeshPhongMaterial({
    vertexColors: true, transparent: true, opacity: 0.30, shininess: 160, specular: 0xffffff, depthWrite: false
  })

  for (const [material, strength] of [[paint, .08], [chrome, .91], [glass, .33]]) {
    material.onBeforeCompile = shader => {
      if (!weather) return
      shader.uniforms.sheen = { value: strength }
      shader.uniforms.carEnv = weather.env
      shader.uniforms.rain = weather.rain
      shader.uniforms.seconds = weather.time
      shader.vertexShader = 'varying vec3 panelPosition;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\npanelPosition=position;')
      shader.fragmentShader = `
        varying vec3 panelPosition;
        uniform samplerCube carEnv;
        uniform float sheen, rain, seconds;
        // Anchor beads to the panel so they move with the car, even during turns.
        float bead(vec2 uv) {
          vec2 cell = floor(uv);
          vec3 seed = fract(vec3(cell.xyx)*vec3(.1031,.11369,.13787));
          seed += dot(seed,seed.yzx+19.19);
          vec3 randoms = fract((seed.xxy+seed.yzz)*seed.zyx);
          float age = fract(seconds*(.11+.17*randoms.y)+randoms.z);
          vec2 d = fract(uv)-.5-(randoms.xy-.5)*.49;
          d.y += age*age*.19-.07;
          float r = .075+.128*randoms.x;
          return max(0.,1.-dot(d,d)/(r*r))*smoothstep(0.,.1,age)*(1.-smoothstep(.72,1.,age));
        }
      ` + shader.fragmentShader.replace('#include <normal_fragment_maps>', `
        #include <normal_fragment_maps>
        vec2 surface = vec2(panelPosition.x+.35*panelPosition.z,panelPosition.y-.72*panelPosition.z);
        float water = rain*(bead(surface*18.)+.31*bead(surface*39.));
        vec2 slope = vec2(dFdx(water),dFdy(water));
        normal = normalize(normal-vec3(slope,0.)*.22);
      `).replace(
        '#include <opaque_fragment>', `
        vec3 eye = normalize(vViewPosition);
        vec3 ray = transformDirectionByInverseViewMatrix(reflect(-eye, normal), viewMatrix);
        vec3 reflection = min(textureCube(carEnv,ray).rgb,vec3(4.));
        float fresnel = pow(1.-clamp(dot(eye,normal),0.,1.),4.);
        float coat = min(.965,sheen+.041*rain+.09*water);
        outgoingLight = mix(outgoingLight,reflection,mix(coat,.98,fresnel));
        outgoingLight += vec3(.105,.128,.145)*max(0.,slope.y-slope.x*.3)*water;
        #include <opaque_fragment>
      `)
    }
  }

  const parts = new Map()
  function add(geometry, color, x = 0, y = 0, z = 0, material = trim) {
    if (geometry.index) geometry = geometry.toNonIndexed()
    geometry.deleteAttribute('uv')
    geometry.translate(x, y, z)
    const tint = new THREE.Color(color)
    const colors = new Float32Array(geometry.attributes.position.count * 3)
    for (let i = 0; i < colors.length; i += 3) tint.toArray(colors, i)
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    if (!parts.has(material)) parts.set(material, [])
    parts.get(material).push(geometry)
  }
  function box(width, height, depth, radius, ...placement) {
    const geometry = radius ? new RoundedBoxGeometry(width, height, depth, 1, radius) :
      new THREE.BoxGeometry(width, height, depth)
    add(geometry, ...placement)
  }
  function oval(width, height, depth, ...placement) {
    add(new THREE.SphereGeometry(1, 16, 10).scale(width, height, depth), ...placement)
  }
  function assemble(parent) {
    for (const [material, geometries] of parts) {
      const mesh = new THREE.Mesh(mergeGeometries(geometries), material)
      mesh.castShadow = mesh.receiveShadow = true
      parent.add(mesh)
    }
    parts.clear()
  }

  // Helper: hollow 3D chrome Renault Diamond (lozenge) emblem with subtle edge shadow.
  function renaultBadge(x, y, z, s = 1, rotX = 0) {
    const w = 0.044 * s, h = 0.066 * s, bar = 0.012 * s
    const segs = [
      [[0, h], [w, 0]], [[w, 0], [0, -h]], [[0, -h], [-w, 0]], [[-w, 0], [0, h]]
    ]
    for (const [[x0, y0], [x1, y1]] of segs) {
      const len = Math.hypot(x1 - x0, y1 - y0)
      const ang = Math.atan2(y1 - y0, x1 - x0)
      const rim = new THREE.BoxGeometry(len + bar * 0.55, bar + 0.004 * s, 0.010 * s)
        .rotateZ(ang)
        .translate((x0 + x1) / 2, (y0 + y1) / 2, 0)
        .rotateX(rotX)
      add(rim, 0x5c626b, x, y, z)
      const face = new THREE.BoxGeometry(len + bar * 0.40, bar, 0.015 * s)
        .rotateZ(ang)
        .translate((x0 + x1) / 2, (y0 + y1) / 2, 0)
        .rotateX(rotX)
      add(face, metal, x, y, z, chrome)
    }
  }

  // Generates a random Iranian "ایران ۵۴" (Yazd) license plate CanvasTexture (520x110mm ratio).
  function iranPlateTexture() {
    if (typeof document === 'undefined') return null
    const c = document.createElement('canvas')
    c.width = 1040
    c.height = 220
    const ctx = c.getContext('2d')
    const faDigits = s => String(s).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d])
    const randNonZero = len => Array.from({ length: len }, () => 1 + Math.floor(Math.random() * 9)).join('')
    const letters = ['ب', 'ج', 'د', 'س', 'ص', 'ط', 'ق', 'ل', 'م', 'ن', 'و', 'ه', 'ی']
    const p1 = faDigits(randNonZero(2))
    const letter = letters[Math.floor(Math.random() * letters.length)]
    const p2 = faDigits(randNonZero(3))

    // White reflective plate background + subtle outer border
    ctx.fillStyle = '#f4f3ee'
    ctx.fillRect(0, 0, c.width, c.height)
    ctx.strokeStyle = '#18181c'
    ctx.lineWidth = 8
    ctx.strokeRect(4, 4, c.width - 8, c.height - 8)

    // Left blue band (Iran flag + I.R. / IRAN)
    ctx.fillStyle = '#0d47a1'
    ctx.fillRect(8, 8, 108, c.height - 16)
    ctx.fillStyle = '#239f40'
    ctx.fillRect(20, 22, 84, 18)
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(20, 40, 84, 18)
    ctx.fillStyle = '#da0000'
    ctx.fillRect(20, 58, 84, 18)
    ctx.beginPath()
    ctx.arc(62, 49, 6, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#ffffff'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = 'bold 26px sans-serif'
    ctx.fillText('I.R.', 62, 126)
    ctx.font = 'bold 24px sans-serif'
    ctx.fillText('IRAN', 62, 166)

    // Divider line for province code box (ایران ۵۴)
    ctx.fillStyle = '#18181c'
    ctx.fillRect(822, 8, 5, c.height - 16)

    // Serial: 2 digits + Persian letter + 3 digits (drawn explicitly left-to-right)
    ctx.fillStyle = '#121216'
    ctx.font = 'bold 124px "Noto Sans Arabic", Tahoma, sans-serif'
    ctx.fillText(p1, 222, 124)
    ctx.font = 'bold 116px "Noto Sans Arabic", Tahoma, sans-serif'
    ctx.fillText(letter, 392, 118)
    ctx.font = 'bold 124px "Noto Sans Arabic", Tahoma, sans-serif'
    ctx.fillText(p2, 628, 124)

    // Right province box: ایران above ۵۴
    ctx.font = 'bold 42px "Noto Sans Arabic", Tahoma, sans-serif'
    ctx.fillText('ایران', 926, 56)
    ctx.font = 'bold 112px "Noto Sans Arabic", Tahoma, sans-serif'
    ctx.fillText('۵۴', 926, 152)

    const tex = new THREE.CanvasTexture(c)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 4
    return tex
  }

  // L90 body dimensions: 4.25m x 1.74m x 1.525m, wheelbase 2.63m.
  const frontAxle = -1.315, rearAxle = 1.315, archR = 0.362, wheelY = 0.311

  // Beltline height along Z (sloped hood meeting grille cleanly at y = 0.725).
  function beltY(z) {
    if (z < -1.00) return 0.725 + 0.180 * ((z + 1.96) / 0.96)
    if (z < 0.05) return 0.905 + 0.01 * ((z + 1.00) / 1.05)
    if (z < 1.38) return 0.915 + 0.105 * Math.pow((z - 0.05) / 1.33, 1.35)
    return 1.02 - 0.018 * ((z - 1.38) / 0.56)
  }

  function sideX(z, y) {
    let base = 0.865
    if (z < -1.68) {
      const u = (-1.68 - z) / 0.27
      base = 0.865 - 0.065 * u * u
    } else if (z > 1.68) {
      const u = (z - 1.68) / 0.26
      base = 0.865 - 0.060 * u * u
    }
    const h = Math.max(0, Math.min(1, (y - 0.175) / (beltY(z) - 0.175)))
    const dF = Math.abs(z - frontAxle), dR = Math.abs(z - rearAxle)
    const flare = (dF < 0.44 ? 0.016 * (1 - dF / 0.44) : 0) + (dR < 0.44 ? 0.016 * (1 - dR / 0.44) : 0)
    const profile = h < 0.40 ? 0.92 + 0.08 * (h / 0.40) : 1.0 - 0.045 * Math.pow((h - 0.40) / 0.60, 1.4)
    return base * profile + flare * (1 - 0.35 * h)
  }

  function bottomY(z) {
    if (z < -1.675) return 0.23 + 0.04 * ((-1.675 - z) / 0.275)
    if (z <= -0.955) {
      const dz = z - frontAxle
      return wheelY + Math.sqrt(Math.max(0, archR * archR - dz * dz))
    }
    if (z < 0.955) return 0.175
    if (z <= 1.675) {
      const dz = z - rearAxle
      return wheelY + Math.sqrt(Math.max(0, archR * archR - dz * dz))
    }
    return 0.21 + 0.04 * ((z - 1.675) / 0.265)
  }

  // 1. Smoothly Lofted Side Body Skins with Real Wheel-Arch Cutouts.
  const zStations = [
    -1.95, -1.82, -1.675,
    -1.66, -1.61, -1.55, -1.48, -1.40, -1.315, -1.23, -1.15, -1.08, -1.02, -0.97, -0.955,
    -0.75, -0.40, 0.00, 0.45, 0.80,
    0.955, 0.97, 1.02, 1.08, 1.15, 1.23, 1.315, 1.40, 1.48, 1.55, 1.61, 1.66, 1.675,
    1.80, 1.94
  ]
  const vSteps = 8
  const sideGridR = zStations.map(z => {
    const y0 = bottomY(z), y1 = beltY(z)
    const row = []
    for (let i = 0; i <= vSteps; i++) {
      const y = y0 + (y1 - y0) * (i / vSteps)
      row.push([sideX(z, y), y, z])
    }
    return row
  })
  add(loftGrid(sideGridR, false), white, 0, 0, 0, paint)
  add(loftGrid(mirrorGrid(sideGridR), true), white, 0, 0, 0, paint)

  // Wheel-arch return flanges & dark inner wheel-well liners.
  for (const side of [-1, 1]) {
    for (const zAxle of [frontAxle, rearAxle]) {
      const flange = []
      const steps = 20
      for (let i = 0; i <= steps; i++) {
        const ang = -0.15 + (Math.PI + 0.30) * (i / steps)
        const z = zAxle - Math.cos(ang) * archR
        const y = Math.max(0.18, wheelY + Math.sin(ang) * archR)
        const xOut = sideX(z, y)
        flange.push([[side * xOut, y, z], [side * (xOut - 0.045), y, z]])
      }
      add(loftGrid(flange, side < 0), white, 0, 0, 0, paint)

      const liner = new THREE.CylinderGeometry(0.356, 0.356, 0.26, 22, 1, false, 0, Math.PI * 1.15)
        .rotateZ(Math.PI / 2)
        .rotateX(-Math.PI * 0.075)
      add(liner, black, side * 0.72, wheelY, zAxle)
    }
  }

  // Dark underbody floorpan strictly inside the body shell (never poking through curved corners).
  box(1.16, 0.48, 3.66, 0.03, black, 0, 0.42, 0)

  const frontZ = (x, xEdge) => -2.12 + 0.17 * Math.pow(Math.abs(x) / xEdge, 2.15)
  const rearZ = (x, xEdge) => 2.11 - 0.17 * Math.pow(Math.abs(x) / xEdge, 2.2)

  // 2. Sculpted Hood & Front Fenders (z = -2.07 to -1.00) watertight with frontGridR & sideGridR.
  const xSteps = 12
  const hoodZ = [-1.95, -1.78, -1.52, -1.25, -1.00]
  const hoodRow0 = (() => {
    const y0 = beltY(-1.95)
    const xEdge = sideX(-1.95, y0)
    const row = []
    for (let i = 0; i <= xSteps; i++) {
      const f = i / xSteps
      const x = f * xEdge
      row.push([x, y0 + 0.008 * (1 - f * f), frontZ(x, xEdge) + 0.024 * (1 - f * f)])
    }
    return row
  })()
  const hoodGridR = [hoodRow0, ...hoodZ.map((z, zi) => {
    const u = (z + 1.95) / 0.95
    const xEdge = sideX(z, beltY(z))
    const row = []
    for (let i = 0; i <= xSteps; i++) {
      const f = i / xSteps
      const x = f * xEdge
      const dome = 0.022 * (1 - f * f) * Math.sin(Math.PI * Math.min(1, u * 0.85 + 0.1))
      const crease = f < 0.56 ? 0.009 * (1 - Math.pow(f / 0.56, 2)) : 0
      const y = beltY(z) + dome + crease
      row.push([x, y, z])
    }
    return row
  })]
  add(loftGrid(hoodGridR, true), white, 0, 0, 0, paint)
  add(loftGrid(mirrorGrid(hoodGridR), false), white, 0, 0, 0, paint)

  // 3. Curved Front End & Wraparound Front Bumper (top edge shares exact hoodRow0 vertices).
  const frontY = [
    [0.27, 0.035],
    [0.37, 0.00],
    [0.49, -0.01],
    [0.57, 0.008],
    [0.655, 0.020]
  ]
  const frontGridR = [...frontY.map(([y, zOff]) => {
    const xEdge = sideX(-1.95, y)
    const row = []
    for (let i = 0; i <= xSteps; i++) {
      const x = (i / xSteps) * xEdge
      const z = frontZ(x, xEdge) + zOff * (1 - Math.pow(i / xSteps, 2))
      row.push([x, y, z])
    }
    return row
  }), hoodRow0]
  add(loftGrid(frontGridR, true), white, 0, 0, 0, paint)
  add(loftGrid(mirrorGrid(frontGridR), false), white, 0, 0, 0, paint)

  // 4. Sculpted Trunk Deck & Wraparound Rear End / Bumper (zero gap along lip & side edges!).
  const rearEdgeRow = (() => {
    const y0 = beltY(1.94)
    const xEdge = sideX(1.94, y0)
    const row = []
    for (let i = 0; i <= xSteps; i++) {
      const f = i / xSteps
      const x = f * xEdge
      row.push([x, y0 + 0.010 * (1 - f * f), rearZ(x, xEdge) + 0.025 * (1 - f * f)])
    }
    return row
  })()
  const trunkZ = [1.38, 1.56, 1.75, 1.94]
  const trunkGridR = [...trunkZ.map(z => {
    const xEdge = sideX(z, beltY(z))
    const row = []
    for (let i = 0; i <= xSteps; i++) {
      const f = i / xSteps
      const x = f * xEdge
      const crown = 0.014 * (1 - f * f)
      row.push([x, beltY(z) + crown, z])
    }
    return row
  }), rearEdgeRow]
  add(loftGrid(trunkGridR, true), white, 0, 0, 0, paint)
  add(loftGrid(mirrorGrid(trunkGridR), false), white, 0, 0, 0, paint)

  const rearY = [
    [0.88, -0.008],
    [0.71, -0.004],
    [0.57, -0.012],
    [0.50, -0.020],
    [0.34, -0.005],
    [0.25, 0.035]
  ]
  const rearGridR = [rearEdgeRow, ...rearY.map(([y, zOff]) => {
    const xEdge = sideX(1.94, y)
    const row = []
    for (let i = 0; i <= xSteps; i++) {
      const x = (i / xSteps) * xEdge
      const z = rearZ(x, xEdge) - zOff * (1 - Math.pow(i / xSteps, 2))
      row.push([x, y, z])
    }
    return row
  })]
  add(loftGrid(rearGridR, true), white, 0, 0, 0, paint)
  add(loftGrid(mirrorGrid(rearGridR), false), white, 0, 0, 0, paint)

  // Continuous wraparound front & rear black bumper rub strips (lofted directly onto bumper curvature!).
  function buildRubStrip(yMid, h, zFn, zOutBase, zSideEnd, flip) {
    const segs = 12
    const rows = [yMid - h / 2, yMid + h / 2].map(y => {
      const pts = []
      const xEdge = sideX(zSideEnd, yMid)
      for (let i = 0; i <= segs; i++) {
        const f = i / segs
        const x = f * (xEdge + 0.008)
        const z = zFn(x, xEdge) + zOutBase * (1 - f * f)
        pts.push([x, y, z])
      }
      // Continue slightly down the side flank of the bumper
      const zSign = zSideEnd > 0 ? -1 : 1
      const zFlank = zSideEnd + zSign * 0.14
      pts.push([sideX(zFlank, yMid) + 0.008, y, zFlank])
      return pts
    })
    add(loftGrid(rows, flip), black)
    add(loftGrid(mirrorGrid(rows), !flip), black)
  }
  buildRubStrip(0.495, 0.050, frontZ, -0.020, -1.95, true)
  buildRubStrip(0.500, 0.050, rearZ, 0.026, 1.94, false)

  // 5. Watertight Tapered Cabin / Greenhouse (Roof height = 1.525m) + Dark Cabin Interior.
  const roofZ = [-0.45, -0.15, 0.20, 0.55, 0.84]
  const roofX = [0, 0.22, 0.45, 0.65]
  const roofGridR = roofZ.map((z, zi) => {
    const longCrown = 0.015 * Math.sin(Math.PI * (zi / 4))
    return roofX.map(x => {
      const latCrown = 0.025 * (1 - Math.pow(x / 0.66, 2))
      return [x, 1.488 + longCrown + latCrown, z]
    })
  })
  add(loftGrid(roofGridR, true), white, 0, 0, 0, paint)
  add(loftGrid(mirrorGrid(roofGridR), false), white, 0, 0, 0, paint)

  // Dark cabin interior (dashboard recessed cleanly inside windshield, seats, headrests, parcel shelf, 3rd brake light).
  box(1.32, 0.12, 0.30, 0.03, interiorDark, 0, 0.87, -0.62)
  add(new THREE.TorusGeometry(0.15, 0.016, 8, 20).rotateX(0.45), black, -0.34, 0.99, -0.50)
  for (const sx of [-0.34, 0.34]) {
    box(0.44, 0.46, 0.14, 0.04, interiorDark, sx, 1.04, 0.02)
    box(0.20, 0.15, 0.10, 0.03, interiorDark, sx, 1.33, 0.04)
    box(0.20, 0.13, 0.09, 0.03, interiorDark, sx, 1.24, 0.72)
  }
  box(1.36, 0.32, 0.18, 0.04, interiorDark, 0, 1.04, 0.74)
  box(1.38, 0.05, 0.56, 0.02, interiorDark, 0, 1.00, 1.10)
  box(0.24, 0.045, 0.05, 0.01, black, 0, 1.045, 1.32)
  box(0.21, 0.026, 0.055, 0.008, 0xb50c06, 0, 1.045, 1.33, lamp)

  // Curved front windshield & rear window.
  const wsGridR = [
    [[0, 0.92, -1.02], [0.42, 0.92, -1.00], [0.76, 0.91, -0.95]],
    [[0, 1.22, -0.74], [0.39, 1.215, -0.72], [0.70, 1.205, -0.68]],
    [[0, 1.495, -0.455], [0.35, 1.49, -0.445], [0.64, 1.482, -0.425]]
  ]
  add(loftGrid(wsGridR, true), 0x0e2233, 0, 0, 0, glass)
  add(loftGrid(mirrorGrid(wsGridR), false), 0x0e2233, 0, 0, 0, glass)

  const rwGridR = [
    [[0, 1.50, 0.84], [0.35, 1.495, 0.83], [0.64, 1.485, 0.81]],
    [[0, 1.27, 1.15], [0.38, 1.265, 1.14], [0.69, 1.255, 1.10]],
    [[0, 1.03, 1.41], [0.41, 1.03, 1.39], [0.74, 1.02, 1.34]]
  ]
  add(loftGrid(rwGridR, true), 0x0e2233, 0, 0, 0, glass)
  add(loftGrid(mirrorGrid(rwGridR), false), 0x0e2233, 0, 0, 0, glass)

  // Side pillars, roof rails, side windows, black B-pillars, C-pillar quarter glass
  for (const side of [-1, 1]) {
    add(quadPanel(
      [side * 0.795, 0.905, -1.01], [side * 0.755, 0.91, -0.92],
      [side * 0.64, 1.49, -0.40], [side * 0.655, 1.49, -0.475], 0.052
    ), white, 0, 0, 0, paint)

    add(quadPanel(
      [side * 0.655, 1.490, -0.46], [side * 0.65, 1.490, 0.84],
      [side * 0.675, 1.442, 0.84], [side * 0.68, 1.442, -0.45], 0.052
    ), white, 0, 0, 0, paint)

    // Wide C-pillar bridging cleanly to rear deck & rear window edge
    add(quadPanel(
      [side * 0.79, 0.98, 1.17], [side * 0.78, 1.02, 1.43],
      [side * 0.645, 1.49, 0.835], [side * 0.67, 1.47, 0.70], 0.068
    ), white, 0, 0, 0, paint)
    add(quadPanel(
      [side * 0.73, 1.015, 1.33], [side * 0.785, 1.02, 1.43],
      [side * 0.645, 1.49, 0.835], [side * 0.635, 1.485, 0.805], 0.044
    ), black)

    add(quadPanel(
      [side * 0.795, 0.905, 0.01], [side * 0.795, 0.905, 0.12],
      [side * 0.675, 1.455, 0.13], [side * 0.675, 1.455, 0.02], 0.044
    ), black)

    add(quadPanel(
      [side * 0.792, 0.905, -0.94], [side * 0.792, 0.96, 1.22],
      [side * 0.785, 0.985, 1.22], [side * 0.785, 0.93, -0.94], 0.028
    ), black)

    add(quadPanel(
      [side * 0.778, 0.92, -0.92], [side * 0.778, 0.92, 0.015],
      [side * 0.672, 1.445, 0.025], [side * 0.672, 1.445, -0.41], 0.014
    ), 0x0e2233, 0, 0, 0, glass)
    add(quadPanel(
      [side * 0.778, 0.925, 0.115], [side * 0.778, 0.955, 0.90],
      [side * 0.672, 1.445, 0.71], [side * 0.672, 1.445, 0.125], 0.014
    ), 0x0e2233, 0, 0, 0, glass)
    add(quadPanel(
      [side * 0.778, 0.955, 0.94], [side * 0.778, 0.975, 1.19],
      [side * 0.672, 1.435, 0.76], [side * 0.672, 1.435, 0.73], 0.014
    ), 0x0e2233, 0, 0, 0, glass)
    add(quadPanel(
      [side * 0.782, 0.95, 0.90], [side * 0.782, 0.955, 0.94],
      [side * 0.676, 1.445, 0.74], [side * 0.676, 1.445, 0.71], 0.024
    ), black)

    box(0.022, 0.012, 1.28, 0.004, black, side * 0.59, 1.506, 0.20)
  }

  // Front-center roof radio whip antenna.
  box(0.032, 0.020, 0.048, 0.008, black, 0, 1.512, -0.34)
  add(new THREE.CylinderGeometry(0.004, 0.008, 0.36, 8).rotateX(-0.62), black, 0, 1.64, -0.22)

  // Low-profile black cowl trim & twin windshield wipers tucked at windshield base.
  box(1.44, 0.018, 0.05, 0.006, black, 0, 0.908, -1.03)
  for (const xWiper of [-0.28, 0.24]) {
    add(new THREE.BoxGeometry(0.44, 0.012, 0.015).rotateY(0.10).rotateZ(0.08),
      black, xWiper, 0.935, -1.00)
  }

  // 6. Side Exterior Details: Rub Strips, Door Seams, 4 Door Handles, Mirrors, Fuel Door & Mudflaps.
  add(new THREE.CylinderGeometry(0.072, 0.072, 0.014, 18).rotateZ(Math.PI / 2), darkGray, 0.844, 0.80, 1.34)
  add(new THREE.CylinderGeometry(0.066, 0.066, 0.016, 18).rotateZ(Math.PI / 2), white, 0.846, 0.80, 1.34, paint)

  for (const side of [-1, 1]) {
    box(0.026, 0.052, 1.76, 0.008, black, side * 0.858, 0.49, 0.02)
    for (const zSeam of [-0.84, 0.06, 0.94]) {
      box(0.010, 0.66, 0.008, 0.002, darkGray, side * 0.850, 0.56, zSeam)
    }
    for (const zHandle of [-0.08, 0.78]) {
      box(0.014, 0.036, 0.145, 0.006, darkGray, side * 0.844, 0.79, zHandle)
      box(0.024, 0.022, 0.125, 0.007, black, side * 0.854, 0.79, zHandle)
    }
    oval(0.012, 0.018, 0.036, amber, side * 0.852, 0.67, -0.94)

    box(0.06, 0.08, 0.09, 0.01, black, side * 0.80, 0.93, -0.84)
    box(0.10, 0.036, 0.045, 0.01, black, side * 0.85, 0.95, -0.80)
    box(0.145, 0.098, 0.082, 0.024, white, side * 0.94, 0.98, -0.78, paint)
    box(0.125, 0.080, 0.016, 0.01, black, side * 0.94, 0.98, -0.742)

    box(0.18, 0.075, 0.016, 0.004, black, side * 0.755, 0.178, -0.94)
    box(0.18, 0.075, 0.016, 0.004, black, side * 0.755, 0.178, 1.70)
  }

  // 7. Front Fascia: Grille, Chrome Bar, Renault Diamond, Flush Trapezoidal Headlights & Fog Lamps.
  box(0.74, 0.12, 0.04, 0.012, black, 0, 0.662, -2.105)
  for (const ySlat of [0.635, 0.662, 0.690]) {
    box(0.72, 0.012, 0.045, 0.004, darkGray, 0, ySlat, -2.108)
  }
  box(0.76, 0.022, 0.046, 0.008, metal, 0, 0.720, -2.106, chrome)
  renaultBadge(0, 0.665, -2.126, 1.0, -0.08)

  box(0.92, 0.13, 0.045, 0.014, black, 0, 0.315, -2.108)
  box(0.88, 0.016, 0.05, 0.004, darkGray, 0, 0.335, -2.112)
  box(0.88, 0.016, 0.05, 0.004, darkGray, 0, 0.295, -2.112)

  // Front license plate frame (Iranian "ایران ۵۴" textured plate added to body after assemble).
  box(0.52, 0.115, 0.024, 0.006, black, 0, 0.415, -2.132)
  box(0.495, 0.094, 0.026, 0.004, plateWhite, 0, 0.415, -2.134)

  for (const side of [-1, 1]) {
    // Flush L90 Trapezoidal Headlights (dark inner housing + dual chrome reflectors + glowing bulb + amber blinker + clear lens).
    const ang = side * -0.25
    const hlZ = frontZ(0.57, 0.81) - 0.016
    add(new THREE.BoxGeometry(0.355, 0.132, 0.020).rotateY(ang), darkGray, side * 0.57, 0.654, hlZ + 0.008)
    // Chrome inner reflector frame + dual round reflector bowls + glowing halogen bulb
    add(new THREE.CylinderGeometry(0.055, 0.042, 0.026, 18).rotateX(Math.PI / 2).rotateY(ang),
      metal, side * 0.49, 0.654, hlZ - 0.012, chrome)
    add(new THREE.CylinderGeometry(0.030, 0.030, 0.030, 16).rotateX(Math.PI / 2).rotateY(ang),
      cream, side * 0.49, 0.654, hlZ - 0.015, headlight)
    add(new THREE.CylinderGeometry(0.036, 0.024, 0.024, 16).rotateX(Math.PI / 2).rotateY(ang),
      metal, side * 0.59, 0.650, hlZ + 0.008, chrome)
    // Outer amber turn-signal corner
    add(new THREE.BoxGeometry(0.072, 0.112, 0.026).rotateY(ang),
      amber, side * 0.69, 0.654, hlZ + 0.032)
    // Semi-transparent clear glass lens cover flush with fender
    add(new THREE.BoxGeometry(0.36, 0.136, 0.010).rotateY(ang),
      0xdde8f0, side * 0.57, 0.654, hlZ - 0.024, lens)

    // Round front fog lamps in black/chrome bezels
    const fogZ = frontZ(0.64, 0.81) - 0.005
    add(new THREE.CylinderGeometry(0.062, 0.062, 0.045, 18).rotateX(Math.PI / 2).rotateY(ang * 0.7),
      black, side * 0.64, 0.325, fogZ)
    add(new THREE.CylinderGeometry(0.048, 0.048, 0.048, 18).rotateX(Math.PI / 2).rotateY(ang * 0.7),
      metal, side * 0.64, 0.325, fogZ - 0.004, chrome)
    add(new THREE.CylinderGeometry(0.038, 0.038, 0.052, 16).rotateX(Math.PI / 2).rotateY(ang * 0.7),
      cream, side * 0.64, 0.325, fogZ - 0.006, headlight)
  }

  // 8. Rear Fascia: Shutlines, Trunk Badge, Plate Pocket, Taillights & Exhaust.
  box(0.010, 0.40, 0.016, 0.002, darkGray, -0.58, 0.78, rearZ(0.58, 0.82) + 0.012)
  box(0.010, 0.40, 0.016, 0.002, darkGray, 0.58, 0.78, rearZ(0.58, 0.82) + 0.012)
  {
    const xEdge = sideX(1.94, 0.575)
    const seamRows = [0.570, 0.580].map(y => {
      const pts = []
      for (let i = -8; i <= 8; i++) {
        const x = (i / 8) * 0.58
        const f = Math.abs(x) / xEdge
        pts.push([x, y, rearZ(x, xEdge) + 0.016 * (1 - f * f)])
      }
      return pts
    })
    add(loftGrid(seamRows, true), darkGray)
  }

  // Recessed plate pocket, frame, black trunk grip garnish, chrome lock & high-contrast Renault badge!
  box(0.58, 0.145, 0.026, 0.008, darkGray, 0, 0.70, 2.118)
  box(0.53, 0.122, 0.028, 0.006, black, 0, 0.70, 2.122)
  box(0.505, 0.100, 0.030, 0.004, plateWhite, 0, 0.70, 2.123)
  box(0.56, 0.032, 0.032, 0.008, black, 0, 0.782, 2.122)
  add(new THREE.CylinderGeometry(0.018, 0.018, 0.025, 14).rotateX(Math.PI / 2), metal, 0, 0.828, 2.122, chrome)
  renaultBadge(0, 0.918, 2.124, 1.05, 0.05)
  box(0.18, 0.020, 0.012, 0.003, darkGray, -0.42, 0.64, 2.094)

  // Single chrome exhaust tip tucked cleanly under left bumper cutout
  add(new THREE.CylinderGeometry(0.032, 0.032, 0.14, 16).rotateX(Math.PI / 2),
    metal, -0.50, 0.23, 1.98, chrome)
  add(new THREE.CylinderGeometry(0.023, 0.023, 0.145, 14).rotateX(Math.PI / 2),
    black, -0.50, 0.23, 1.985)

  for (const side of [-1, 1]) {
    // Rear bumper reflectors seated flush on the curved rear bumper!
    const refZ = rearZ(0.62, 0.81) + 0.006
    add(new THREE.BoxGeometry(0.16, 0.024, 0.024).rotateY(side * 0.24),
      0xc41208, side * 0.62, 0.325, refZ)

    // Vertical Stacked L90 Taillights tucked neatly into rear outer corners
    const tlAng = side * 0.20
    const tlX = side * 0.725
    const tlZ = rearZ(0.725, 0.81) + 0.002
    add(new THREE.BoxGeometry(0.175, 0.33, 0.055).rotateY(tlAng), black, tlX, 0.845, tlZ)
    add(new THREE.BoxGeometry(0.154, 0.112, 0.052).rotateY(tlAng), 0xb50c06, tlX, 0.942, tlZ + 0.014, lamp)
    add(new THREE.CylinderGeometry(0.038, 0.038, 0.056, 16).rotateX(Math.PI / 2).rotateY(tlAng),
      0xd81810, tlX, 0.942, tlZ + 0.017, lamp)
    add(new THREE.BoxGeometry(0.154, 0.070, 0.052).rotateY(tlAng), amber, tlX, 0.85, tlZ + 0.014)
    add(new THREE.BoxGeometry(0.076, 0.066, 0.052).rotateY(tlAng), 0xe8edf2, tlX - side * 0.038, 0.78, tlZ + 0.014, reverseLamp)
    add(new THREE.BoxGeometry(0.076, 0.066, 0.052).rotateY(tlAng), 0xb50c06, tlX + side * 0.038, 0.78, tlZ + 0.014, lamp)
    add(new THREE.BoxGeometry(0.154, 0.050, 0.052).rotateY(tlAng), 0xb50c06, tlX, 0.715, tlZ + 0.014, lamp)
  }

  assemble(body)

  // Mount textured Iranian "ایران ۵۴" plates front and rear (UVs preserved outside mergeGeometries).
  const plateTex = iranPlateTexture()
  if (plateTex) {
    const plateMat = new THREE.MeshPhongMaterial({ map: plateTex, specular: 0x2a2a2a, shininess: 45 })
    const rearPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.505, 0.106), plateMat)
    rearPlate.position.set(0, 0.70, 2.139)
    const frontPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.495, 0.104), plateMat)
    frontPlate.rotation.y = Math.PI
    frontPlate.position.set(0, 0.415, -2.148)
    body.add(rearPlate, frontPlate)
  }

  // 9. 15-inch Wheels (185/65 R15, r = 0.311m) with LatheGeometry curved sidewalls, 8-spoke alloys & brake disc.
  const tireProfile = [
    new THREE.Vector2(0.195, -0.095),
    new THREE.Vector2(0.285, -0.098),
    new THREE.Vector2(0.311, -0.078),
    new THREE.Vector2(0.311, 0.078),
    new THREE.Vector2(0.285, 0.098),
    new THREE.Vector2(0.195, 0.095)
  ]
  const wheels = []
  for (const side of [-1, 1]) {
    const wheel = new THREE.Group()
    add(new THREE.LatheGeometry(tireProfile, 28).rotateZ(Math.PI / 2), black)
    add(new THREE.CylinderGeometry(0.15, 0.15, 0.02, 20).rotateZ(Math.PI / 2), darkGray, side * 0.03)
    add(new THREE.TorusGeometry(0.202, 0.016, 8, 28).rotateY(Math.PI / 2), silver, side * 0.092, 0, 0, chrome)
    for (let s = 0; s < 8; s++) {
      const a = s * Math.PI * 2 / 8
      add(new THREE.BoxGeometry(0.02, 0.38, 0.026).rotateX(a), silver, side * 0.086, 0, 0, chrome)
    }
    add(new THREE.CylinderGeometry(0.054, 0.054, 0.026, 16).rotateZ(Math.PI / 2), silver, side * 0.092, 0, 0, chrome)
    for (let l = 0; l < 4; l++) {
      const a = l * Math.PI / 2
      add(new THREE.CylinderGeometry(0.008, 0.008, 0.028, 8).rotateZ(Math.PI / 2),
        darkGray, side * 0.096, Math.sin(a) * 0.034, Math.cos(a) * 0.034)
    }
    assemble(wheel)
    for (const end of [-1, 1]) {
      const tire = wheel.clone()
      tire.position.set(side * 0.755, wheelY, end * 1.315)
      group.add(tire)
      wheels.push(tire)
    }
  }

  function update(dt, { speed, steer, yaw, distance, acceleration, grass, braking }) {
    const motion = Math.min(1, Math.abs(speed) / 10)
    for (const wheel of wheels) {
      const { x, z } = wheel.position
      const angle = z < 0 ? Math.atan2(2.63 * Math.tan(steer), 2.63 - x * Math.tan(steer)) : 0
      const travel = (speed - yaw * x) * dt / Math.cos(angle)
      wheel.rotation.set(wheel.rotation.x - travel / wheelY, -angle, 0, 'YXZ')
    }
    const bounce = motion * (.006 + .021 * grass) * (Math.sin(distance * 1.72) + .4 * Math.sin(distance * 3.13))
    body.position.y = THREE.MathUtils.damp(body.position.y, bounce, 24, dt)
    body.rotation.z = THREE.MathUtils.damp(body.rotation.z, speed * yaw * .006, 7, dt)
    body.rotation.x = THREE.MathUtils.damp(body.rotation.x, acceleration * .004, 9, dt)
    const rain = weather?.rain.value ?? 0
    lamp.emissiveIntensity = braking ? 6.5 : .16 + 1.85 * rain
    reverseLamp.emissiveIntensity = speed < -0.05 ? 5.5 : 0
    headlight.emissiveIntensity = 4 * rain
  }
  lamp.emissiveIntensity = .16
  reverseLamp.emissiveIntensity = 0
  headlight.emissiveIntensity = 0
  return { group, update }
}
