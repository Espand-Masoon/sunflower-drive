import * as T from 'three'

const width = 4096, height = 480
const scale = width / (2 * Math.PI)
const sunX = Math.atan(0.46) * scale
const sunY = Math.atan(0.265 / Math.hypot(1, 0.46)) * scale

const clamp = x => Math.max(0, Math.min(1, x))
const mix = (a, b, t) => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
]

// Twist the cloud bands and their brush direction together.
function clouds(x, y) {
  const cell = Math.round((x + 176) / 512)
  const dx = x + 176 - 512 * cell
  const dy = y - 141 - 30 * Math.sin(cell * Math.PI / 2)
  const turn = (cell % 2 ? -8 : 10) * Math.exp(-(dx * dx + dy * dy) / 7900)
  const u = x + dx * (Math.cos(turn) - 1) - dy * Math.sin(turn)
  const v = y + dy * (Math.cos(turn) - 1) + dx * Math.sin(turn)
  const band = v - 25 * Math.sin(u * 8 / scale) - 9 * Math.sin(u * 22 / scale)
  const size = 17 + 14 * Math.cos(u * 7 / scale + 2.4) + 6 * Math.cos(u * 40 / scale)
  const main = (size - Math.abs(band - 132)) / 17
  const wisp = (7 - Math.abs(band - 57)) / 12
  return { band, light: clamp(0.5 + Math.max(main, wisp)) }
}

function paintSky() {
  const pixels = new Uint8ClampedArray(width * height * 4)
  let seed = 41
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
  const colors = Array.from({ length: height }, (_, y) => y < 50
    ? mix([114,159,194], [37,113,168], y / 50)
    : mix([37,113,168], [11,21,82], clamp((y - 50) / 285) ** 0.7))
  const rows = new Uint32Array(pixels.buffer)
  for (let y = 0; y < height; y++) {
    const [r, g, b] = colors[y]
    rows.fill(0xff000000 | b << 16 | g << 8 | r, y * width, (y + 1) * width)
  }

  function stroke(x, y, angle, length, radius, color, opacity) {
    const c = Math.cos(angle), s = Math.sin(angle)
    // Fill each elliptical dab in horizontal spans, wrapping at the panorama seam.
    const h = Math.sqrt((length * s) ** 2 + (radius * c) ** 2)
    const skew = (length ** 2 - radius ** 2) * c * s / (h * h)
    const value = 35 * random() - 18
    for (let j = Math.max(0, Math.ceil(y - h)); j <= Math.min(height - 1, y + h); j++) {
      const center = x + width / 2 + (j - y) * skew
      const extent = length * radius / h * Math.sqrt(1 - ((j - y) / h) ** 2)
      const shade = value + 9 * random() - 4 + (j > y + h - 1 ? 17 : 0)
      const r = color[0] + shade, g = color[1] + shade, b = color[2] + shade
      for (let i = Math.ceil(center - extent); i < center + extent; i++) {
        const p = 4 * (j * width + (i + width) % width)
        pixels[p] += opacity * (r - pixels[p])
        pixels[p + 1] += opacity * (g - pixels[p + 1])
        pixels[p + 2] += opacity * (b - pixels[p + 2])
      }
    }
  }

  for (const [step, gap] of [[4, 11], [2, 7], [1, 5]]) {
    for (let n = 0; n < width * (height - 24) / (gap * gap); n++) {
      const x = (n * gap % width) - width / 2 + gap * random()
      const y = 12 + gap * (Math.floor(n * gap / width) + random())
      const { band, light } = clouds(x, y)
      const dx = clouds(x + 1, y).band - band
      const dy = clouds(x, y + 1).band - band
      const r = Math.hypot(x - sunX, y - sunY)
      const line = Math.sin(band * 0.4 + 0.8 * Math.cos(x * 0.045))
      const brightness = random() * .32 + .16 * line - .08
      const color = mix(colors[Math.round(y)], [150,218,222], clamp(light*.76 + brightness))
      const angle = Math.atan2(-dx, dy) + (random() - 0.5) * 0.18
      stroke(x, y, angle, step * (4 + 4 * random()), step, mix(color, [255, 217, 67], clamp(1 - r / 154)), 0.85)
    }
  }
  // Broken concentric strokes leave flecks of blue between the gold halos.
  function star(x,y,size) {
    for (let i=0;i<80*size;i++) {
      const r = 3.6*size*random(), a = 2*Math.PI*random()
      const ring = .5+.5*Math.sin(r*.8+Math.sin(a*3))
      const color = mix([255,255,202],[255,182+60*ring,32],clamp(r/size))
      stroke(x+r*Math.cos(a),y+r*Math.sin(a),a+Math.PI/2,
        Math.min(r+2,3+random()*8),1+random()*1.7,color,
        r<size ? .95 : (.25+.67*ring)*(1-r/(3.6*size)))
    }
  }
  for (let i=-16;i<16;i++) {
    const x = (i+random()*.65)*128, y = 55+random()*265
    if (Math.hypot(x-sunX,y-sunY)>134) star(x,y,5+random()*10)
  }
  star(sunX,sunY,31)
  return pixels
}

function stormNoise() {
  const size = 64
  const bytes = new Uint8Array(size ** 3)
  let seed = 937
  for (let i=0;i<bytes.length;i++) {
    seed = Math.imul(seed,1664525)+1013904223
    bytes[i] = seed >>> 24
  }
  const noise = new T.Data3DTexture(bytes,size,size,size)
  noise.format = T.RedFormat
  noise.wrapS = noise.wrapT = noise.wrapR = T.RepeatWrapping
  noise.magFilter = noise.minFilter = T.LinearFilter
  noise.needsUpdate = true
  return noise
}

const storm = `
  varying vec3 skyRay;
  uniform float rain, skyTime;
  uniform highp sampler3D cloudNoise;

  float noiseAt(vec3 p) {
    return textureLod(cloudNoise,p/64.,0.).r;
  }
  float cloudShape(vec3 p) {
    return .53*noiseAt(p) + .27*noiseAt(2.07*p) + .13*noiseAt(4.23*p)
         + .07*noiseAt(8.67*p);
  }

  vec3 shower(vec3 ray) {
    vec3 sun = normalize(vec3(.46,.265,-1.));
    float r = length(ray-sun);
    float forwardGlow = exp(-r*3.4);
    float gap = exp(-r*r*50.);
    vec3 amber = vec3(1.,.49,.14);
    vec3 blue = mix(vec3(.25,.36,.48),vec3(.025,.073,.15),smoothstep(.0,.42,ray.y));
    vec3 sky = blue + amber*(forwardGlow*.83+gap*1.2);
    sky += vec3(1.,.89,.61)*(16.*(1.-smoothstep(.013,.016,r)) + 2.4*exp(-r*35.));

    // Integrate light through a shallow cloud deck with a break around the sun.
    float transmission = 1.;
    vec3 cloud = vec3(0.);
    float path = 1./max(.16,ray.y+.126);
    vec3 drift = vec3(-.032,0.,.011)*skyTime;
    for (int i=0;i<8;i++) {
      float h = float(i)/7.;
      vec3 p = ray*(2.5+.88*h)*path+drift;
      p.y *= 1.5;
      float density = cloudShape(p) + .054*noiseAt(17.*p)+.025*noiseAt(34.*p);
      float cutoff = .444 + .26*gap + .24*(h-.52)*(h-.52);
      float opacity = smoothstep(cutoff,cutoff+.155,density);
      vec3 towardSun = p+sun*.34;
      float shade = .66*noiseAt(towardSun) + .34*noiseAt(2.07*towardSun);
      float lit = smoothstep(-.04,.21,density-shade);
      float thin = 1.-smoothstep(.02,.23,density-cutoff);
      vec3 light = mix(vec3(.013,.025,.042),vec3(.143,.195,.267),.72*thin+.28*h);
      light += (vec3(.14,.15,.17)+amber*forwardGlow*1.95)*lit*thin;
      cloud += transmission*opacity*light;
      transmission *= 1.-opacity;
    }
    vec3 mist = vec3(.22,.29,.35)+amber*forwardGlow*.87;
    float haze = smoothstep(-.01,.205,ray.y);
    return mix(mist,cloud+sky*transmission,haze);
  }
`

export function createSky(weather) {
  // Only the visible band above the horizon needs the full brush detail.
  const map = new T.DataTexture(new Uint8Array(paintSky().buffer), width, height)
  map.colorSpace = T.SRGBColorSpace
  map.magFilter = map.minFilter = T.LinearFilter
  map.repeat.set(-1, width / (2 * height))
  map.offset.set(1, -width / (4 * height))
  map.needsUpdate = true
  const material = new T.MeshBasicMaterial({ map, side: T.BackSide, depthWrite: false, fog: false })
  const noise = stormNoise()
  material.onBeforeCompile = shader => {
    shader.uniforms.rain = weather.rain
    shader.uniforms.skyTime = weather.time
    shader.uniforms.cloudNoise = {value:noise}
    shader.vertexShader = 'varying vec3 skyRay;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nskyRay = position;')
    shader.fragmentShader = storm + shader.fragmentShader.replace(
      '#include <opaque_fragment>', `
        vec3 ray = normalize(skyRay);
        if (ray.y<.09) {
          float a = atan(ray.x,-ray.z);
          float ridge = .024*sin(9.*a)+.014*sin(21.*a)+.005*sin(66.*a);
          float v = ray.y-ridge;
          float stroke = sin(511.*v+sin(93.*a)*2.)*.012;
          vec3 hills = mix(vec3(.045,.14,.33)+stroke,vec3(.168,.347,.54),smoothstep(.0,.18,-v));
          outgoingLight = mix(hills,outgoingLight,smoothstep(.021,.027,v));
        }
        if (rain>.001) outgoingLight = mix(outgoingLight,shower(ray),rain*.78);
        #include <opaque_fragment>
      `)
  }
  const sky = new T.Mesh(new T.SphereGeometry(400,96,48,Math.PI/2),material)
  sky.renderOrder = 10
  return sky
}
