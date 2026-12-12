import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// Each section gives height, half-width, nose and tail along the chassis.
function shell(sections, start = 0, end = 2 * Math.PI) {
  const positions = [], indices = []
  const steps = Math.ceil(12 * (end - start))
  const curve = x => Math.sign(x) * Math.pow(Math.abs(x), 0.46)
  for (const [y, width, nose, tail, inset = 0] of sections) {
    for (let i = 0; i <= steps; i++) {
      const a = start + inset + (end - start - 2 * inset) * i / steps
      const k = positions.length / 3
      positions.push(width * curve(Math.sin(a)), y, (nose + tail + (tail - nose) * curve(Math.cos(a))) / 2)
      if (k > steps && i) {
        indices.push(k - steps - 2, k - steps - 1, k, k - steps - 2, k, k - 1)
      }
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

export function createCar(weather) {
  const group = new THREE.Group()
  const body = new THREE.Group()
  group.add(body)
  const red = 0xf02815, cream = 0xffedc4, black = 0x19171c, brass = 0xffc15e
  const metal = 0xffffff
  const trim = new THREE.MeshPhongMaterial({ vertexColors: true, specular: 0x373231 })
  const lamp = new THREE.MeshPhongMaterial({ vertexColors: true, emissive: 0xff1402, shininess: 90 })
  const headlight = new THREE.MeshPhongMaterial({ vertexColors: true, emissive: 0xffdda1 })
  const paint = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 135, specular: 0xa2a19f })
  const chrome = paint.clone()
  const glass = paint.clone()

  for (const [material, strength] of [[paint,.065], [chrome,.91], [glass,.31]]) {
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

  add(shell([
    [.24,.63,-1.58,1.56], [.28,.72,-1.71,1.69], [.4,.80,-1.78,1.76],
    [.7,.81,-1.78,1.78], [.85,.81,-1.73,1.75], [.94,.80,-1.61,1.65],
    [1,.78,-1.35,1.48], [1.035,.76,-1.08,1.36], [1.49,.665,-.76,1.05],
    [1.56,.63,-.69,.99]
  ]), red, 0, 0, 0, paint)
  add(shell([[1.007,.79,-1.31,1.485], [1.033,.775,-1.12,1.391]]), metal, 0, 0, 0, chrome)
  add(shell([[1.49,.69,-.79,1.09], [1.53,.71,-.81,1.11], [1.59,.66,-.74,1.04],
    [1.63,.55,-.61,.91], [1.656,.29,-.31,.61], [1.66,0,.15,.15]]), cream, 0, 0, 0, paint)

  for (let i = 0; i < 4; i++) {
    const angle = i * Math.PI / 2
    const span = i % 2 ? .72 : .57
    const panel = [
      [1.064,.766,-1.081,1.36,.1], [1.077,.765,-1.074,1.352,.04],
      [1.105,.76,-1.061,1.34,0], [1.29,.726,-.94,1.22,0],
      [1.425,.692,-.84,1.121,.02], [1.46,.681,-.81,1.092,.07],
      [1.471,.675,-.796,1.079,.16],
    ]
    const seal = panel.map(([y,w,nose,tail,inset]) =>
      [1.27+(y-1.27)*1.047,w-.004,nose+.006,tail-.006,inset])
    add(shell(seal, angle-span-.032, angle+span+.032),black)
    add(shell(panel, angle - span, angle + span), 0x0c2131, 0, 0, 0, glass)
  }
  box(1.48,.21,2.7,.1,black,0,.295,0)
  for (const side of [-1, 1]) {
    box(.062,.44,.066,.015,red,side*.73,1.26,.19,paint)
    box(.10,.31,.13,.03,black,side*.52,.45,1.823)
    box(.08,.285,.10,.032,metal,side*.52,.457,1.856,chrome)
    box(.042,.034,.195,.015,metal,side*.82,.929,-.03,chrome)
    box(.15,.037,.04,.015,metal,side*.80,1.104,-.33,chrome)
    oval(.096,.088,.064,red,side*.879,1.154,-.335,paint)
    oval(.083,.078,.031,metal,side*.879,1.154,-.293,chrome)

    for (const end of [-1,1]) {
      add(shell([[.29,.17,-.55,.55],[.38,.22,-.62,.62],[.68,.22,-.61,.61],
        [.84,.19,-.525,.525],[.925,.13,-.41,.41],[.956,0,0,0]]),
        red,side*.727,0,end*1.1,paint)
      oval(.07,.198,.39,black,side*.893,.405,end*1.1)
    }
    const x = side*.712
    box(.201,.317,.103,.051,metal,x,.719,1.712,chrome)
    box(.17,.28,.085,.039,black,x,.72,1.739)
    box(.155,.091,.084,.033,0xee7909,x,.805,1.753)
    box(.155,.145,.091,.031,0xab0602,x,.679,1.753,lamp)
    box(.155,.012,.013,.005,metal,x,.755,1.795,chrome)
    for (let j=-2;j<=2;j++) {
      box(.11,.005,.006,.002,0x851010,x,.68+j*.021,1.798)
    }
    oval(.033,.033,.009,0xff5d19,x,.68,1.802,lamp)
    oval(.132,.132,.068,metal,x,.717,-1.71,chrome)
    oval(.113,.113,.065,cream,x,.717,-1.738,headlight)
    oval(.008,.008,.004,metal,side*.286,.636,1.815,chrome)
    for (let j = 0; j < 5; j++) {
      box(.025,.088,.02,.008,0x79231c,side*(.21+j*.053),.869,1.744-.004*j)
    }
  }
  for (const end of [-1,1]) {
    box(1.852,.134,.159,.069,metal,0,.425,end*1.795,chrome)
    box(1.75,.026,.018,.006,black,0,.42,end*1.87)
  }
  oval(.066,.066,.136,metal,-.581,.247,1.762,chrome)
  oval(.051,.051,.035,black,-.581,.247,1.872)
  oval(.157,.036,.036,metal,0,.805,1.776,chrome)
  oval(.059,.057,.032,metal,0,.876,1.754,chrome)
  oval(.043,.043,.03,0x92311a,0,.876,1.767)
  oval(.023,.023,.02,brass,0,.876,1.784)

  box(.638,.193,.045,.02,black,0,.636,1.786)
  box(.61,.167,.044,.017,0xffe6a4,0,.636,1.791)
  const letters = [
    [[1,1],[0,1],[0,.5],[1,.5],[1,0],[0,0]],
    [[0,1],[0,0],[1,0],[1,1]],
    [[0,0],[0,1],[1,0],[1,1]],
    [[0,1],[.5,.5],[.5,0],[.5,.5],[1,1]]
  ]
  for (const [index, letter] of [0,1,2,2,3].entries()) {
    const line = letters[letter]
    for (let i = 1; i < line.length; i++) {
      const [x,y] = line[i-1], [u,v] = line[i]
      const dx = (u-x)*.061, dy = (v-y)*.102
      add(new THREE.BoxGeometry(Math.hypot(dx,dy)+.015,.017,.007).rotateZ(Math.atan2(dy,dx)),
        black,(index-2)*.098+(x+u-1)*.0305,.636+(y+v-1)*.051,1.816)
    }
  }

  // Roof rails, brass-cornered leather case and two buckled straps.
  for (const side of [-1,1]) {
    box(1.25,.04,.054,.018,metal,0,1.689,.15+side*.393,chrome)
    box(.041,.042,1.061,.014,metal,side*.564,1.73,.15,chrome)
    for (const end of [-1,1]) {
      box(.042,.154,.052,.016,metal,side*.565,1.629,.15+end*.393,chrome)
    }
  }
  box(1.092,.273,.771,.055,0xc96a2b,0,1.855,.15)
  box(1.096,.022,.777,.01,0x793d25,0,1.875,.15)
  for (const side of [-1,1]) {
    box(.069,.309,.805,.023,0x61311f,side*.338,1.857,.15)
    box(.098,.071,.022,.008,brass,side*.338,1.865,.562)
    box(.06,.039,.018,.005,0x61311f,side*.338,1.865,.569)
    box(.04,.053,.062,.015,brass,side*.1,1.85,.54)
    for (const end of [-1,1]) {
      box(.093,.066,.086,.02,brass,side*.507,1.855+end*.11,.499)
    }
  }
  box(.213,.043,.048,.02,0x532519,0,1.847,.58)
  assemble(body)

  const wheels = []
  for (const side of [-1,1]) {
    const wheel = new THREE.Group()
    add(new THREE.CylinderGeometry(.339,.339,.232,28).rotateZ(Math.PI / 2),black)
    add(new THREE.TorusGeometry(.296,.042,8,28).rotateY(Math.PI / 2),black,side*.096)
    add(new THREE.TorusGeometry(.231,.029,8,28).rotateY(Math.PI / 2),cream,side*.114)
    oval(.052,.209,.209,metal,side*.119,0,0,chrome)
    assemble(wheel)
    for (const end of [-1,1]) {
      const tire = wheel.clone()
      tire.position.set(side*.803,.339,end*1.21)
      group.add(tire)
      wheels.push(tire)
    }
  }

  function update(dt, { speed, steer, yaw, distance, acceleration, grass, braking }) {
    const motion = Math.min(1, Math.abs(speed) / 10)
    for (const wheel of wheels) {
      const {x,z} = wheel.position
      const angle = z < 0 ? Math.atan2(2.42*Math.tan(steer),2.42-x*Math.tan(steer)) : 0
      const travel = (speed-yaw*x)*dt/Math.cos(angle)
      wheel.rotation.set(wheel.rotation.x-travel/.339,-angle,0,'YXZ')
    }
    const bounce = motion*(.006+.021*grass)*(Math.sin(distance*1.72)+.4*Math.sin(distance*3.13))
    body.position.y = THREE.MathUtils.damp(body.position.y,bounce,24,dt)
    body.rotation.z = THREE.MathUtils.damp(body.rotation.z,speed*yaw*.006,7,dt)
    body.rotation.x = THREE.MathUtils.damp(body.rotation.x,acceleration*.004,9,dt)
    const rain = weather?.rain.value ?? 0
    lamp.emissiveIntensity = braking ? 6.5 : .16+1.85*rain
    headlight.emissiveIntensity = 4*rain
  }
  lamp.emissiveIntensity = .16
  headlight.emissiveIntensity = 0
  return { group, update }
}
