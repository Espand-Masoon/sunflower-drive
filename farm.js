import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { height, roadDistance, roadX, roadS } from './world.js'
import { lane, grasses, evergreen } from './paint.js'
import { flowerGeometry } from './flower.js'

const size = 32
function terrain(x0,s0,material) {
  const geo = new T.PlaneGeometry(size,size,size,size)
  const { position, uv } = geo.attributes
  for (let i=0;i<position.count;i++) {
    const x = x0+position.getX(i), s = s0+position.getY(i)
    position.setXYZ(i,x,height(x,s),-s)
    uv.setXY(i,x-roadX(s),s-roadS(x))
  }
  geo.computeVertexNormals()
  const mesh = new T.Mesh(geo,material)
  mesh.receiveShadow = true
  return mesh
}

function groundMaterial(car,weather) {
  const road = new T.MeshLambertMaterial({map:lane()})
  road.onBeforeCompile = shader => {
    Object.assign(shader.uniforms,weather)
    shader.uniforms.car = {value: car}
    shader.vertexShader = 'varying vec3 groundPos;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\ngroundPos = position;')
    shader.fragmentShader = `
      varying vec3 groundPos;
      uniform vec4 car;
      uniform mat4 mirrorVP;
      uniform sampler2D reflection;
      uniform float time, rain, brakeLight, contact;
      float hashCell(vec2 p) {
        vec3 h = fract(p.xyx*vec3(.1031,.103,.0973));
        h += dot(h,h.yzx+33.33);
        return fract((h.x+h.y)*h.z);
      }
      float soil(vec2 p) {
        vec2 i=floor(p), u=fract(p);
        u=u*u*(3.-2.*u);
        return mix(mix(hashCell(i),hashCell(i+vec2(1.,0.)),u.x),
                   mix(hashCell(i+vec2(0.,1.)),hashCell(i+1.),u.x),u.y);
      }
      vec2 ripple(vec2 p) {
        vec2 id = floor(p);
        float seed = hashCell(id);
        float age = fract(time*1.63+seed);
        vec2 v = fract(p)-.5 + .31*vec2(sin(seed*54.),cos(seed*94.));
        float r=length(v);
        float ring = r-age*.35;
        return v/(r+.01)*sin(107.*ring)*exp(-125.*ring*ring)*(1.-age)
          *(1.-smoothstep(.28,.44,r));
      }
    ` + shader.fragmentShader.replace(
      '#include <map_fragment>', `
        vec2 worldXZ = groundPos.xz;
        vec2 d = mod(vMapUv+vec2(96.,80.),vec2(192.,160.))-vec2(96.,80.);
        vec2 a = vec2(.5+d.x/14.,-worldXZ.y/32.);
        vec2 b = vec2(.5+d.y/14.,worldXZ.x/32.);
        vec3 track = mix(texture2D(map,a).rgb,texture2D(map,b).rgb,
          smoothstep(-1.,1.,abs(d.x)-abs(d.y)));
        float field = smoothstep(4.5,6.8,min(abs(d.x),abs(d.y)));
        vec3 grass = texture2D(map,vec2(.02+.14*abs(fract(worldXZ.x/5.)-.5),worldXZ.y/12.)).rgb;
        float shade = .83+.22*sin(worldXZ.x*.5)*sin(worldXZ.y*.27);
        diffuseColor.rgb *= mix(track,grass*shade,field);
        float wheel = abs(min(abs(d.x),abs(d.y))-1.);
        float rut = 1.-smoothstep(.05,.46,wheel);
        float grit = soil(worldXZ*43.)-.5;
        float mud = soil(worldXZ*.8)*.58+soil(worldXZ*2.7)*.29+soil(worldXZ*11.)*.13;
        float water = smoothstep(.49,.65,mud+rut*.15+grit*.083)*(1.-field);
        diffuseColor.rgb *= mix(1.,(.29+mud*.16+grit*.18)*(1.-.52*water),rain);
        diffuseColor.rgb *= mix(vec3(1.),vec3(.78,.89,1.04),rain);
      `).replace('#include <opaque_fragment>', `
        vec2 p = mat2(car.z,-car.w,car.w,car.z) * (worldXZ-car.xy);
        if(rain>.001) {
          vec3 eye = normalize(cameraPosition-groundPos);
          float nearRoad = 1.-smoothstep(8.,32.,length(cameraPosition-groundPos));
          vec2 drops = ripple(worldXZ*2.1)+ripple(worldXZ.yx*3.3+4.4).yx;
          vec2 grain = vec2(grit,soil(worldXZ*29.)-.5);
          vec2 wave = grain*mix(.047,.004,water) + drops*.013*nearRoad;
          vec4 clip = mirrorVP*vec4(groundPos,1.);
          vec2 uv = clip.xy/clip.w*.5+.5+wave;
          vec3 reflected = texture2D(reflection,clamp(uv,.002,.998)).rgb;
          float fresnel = pow(1.-clamp(eye.y,.0,1.),3.);
          float gloss = mix(.055,.48,water)+fresnel*.36;
          float strength = rain*gloss*(1.-field*.95)*nearRoad;
          outgoingLight = mix(outgoingLight,min(reflected,vec3(4.)),strength);
          float rear = abs(abs(p.x+wave.x*5.)-.72);
          float strip = exp(-rear*9.-abs(p.y-2.25)*1.24)*smoothstep(1.25,2.,p.y);
          outgoingLight += vec3(1.,.026,.006)*strip*(.18+water)*rain*brakeLight*contact;
          outgoingLight += .08*length(drops)*rain*water*nearRoad;
        }
        vec2 edge = max(abs(p) - vec2(.68,1.15),0.);
        outgoingLight *= 1. - .86 * contact * exp(-4. * dot(edge,edge));
        #include <opaque_fragment>
      `)
  }
  return road
}

// Bake the actual flower at 16 angles so even distant fields have fronts and backs.
function flowerViews(renderer,geometry) {
  const views = new T.Scene()
  const material = new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide})
  const light = new T.DirectionalLight(0xffedc4,1.35)
  light.position.set(.5,.8,.25)
  views.add(light,new T.HemisphereLight(0xfffaff,0xe6d6c6,3))
  for(let i=0;i<16;i++) {
    const mesh = new T.Mesh(geometry,material)
    mesh.rotation.y = i*Math.PI/8
    mesh.position.x = i-7.5
    views.add(mesh)
  }
  const target = new T.WebGLRenderTarget(2048,256,{
    generateMipmaps:true,minFilter:T.LinearMipMapLinearFilter
  })
  const view = new T.OrthographicCamera(-8,8,2,0,.1,5)
  view.position.z=2
  renderer.setRenderTarget(target)
  renderer.setClearAlpha(0)
  renderer.render(views,view)
  renderer.setRenderTarget(null)
  renderer.setClearAlpha(1)
  material.dispose()
  return target.texture
}

// Use the same wind and wheel displacement in the lit pass and the shadow map.
function foliage(map, uniforms, mode) {
  const options = map ? {map,alphaTest:.37,emissiveMap:map,emissive:0x98835f} :
    {vertexColors:true}
  const material = mode==='DISTANT' ? new T.MeshBasicMaterial({map,alphaTest:.31,side:T.DoubleSide}) :
    new T.MeshLambertMaterial({...options,side:T.DoubleSide})
  const depth = new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking,side:T.DoubleSide})
  material.defines = depth.defines = {[mode]:1}
  material.onBeforeCompile = depth.onBeforeCompile = shader => {
    Object.assign(shader.uniforms,uniforms)
    if(!map) shader.fragmentShader = 'varying vec3 botanical; uniform float rain;\n' + shader.fragmentShader.replace('#include <opaque_fragment>', `
      float u = botanical.x, v = abs(botanical.y);
      float height = botanical.z;
      float leaf = step(.001,u);
      float vein = (1.-smoothstep(.0,.009,v)) + .38*pow(max(0.,cos((u-v*.86)*94.)),8.);
      float petal = smoothstep(.145,.195,-u);
      float fiber = sin(v*620.+u*17.)*.085;
      float facing = abs(dot(normal,normalize(vViewPosition)));
      float wet = pow(1.-facing,3.)*rain;
      vec3 backlight = mix(vec3(.4,.36,.15),vec3(.39,.21,.045),rain);
      outgoingLight += diffuseColor.rgb*backlight*(.28+petal*.85);
      outgoingLight *= mix(vec3(1.),vec3(.40,.69,.65)+vein*.32,leaf);
      outgoingLight *= .54+.46*height+fiber*petal;
      outgoingLight += vec3(.12,.17,.19)*wet;
      #include <opaque_fragment>
    `)
    shader.vertexShader = `
      uniform float seconds, contact, detailRadius;
      uniform float capture;
      uniform float rain;
      uniform vec4 car;
      uniform vec2 boom;
      #ifdef BLOOM
        attribute float bend;
        attribute vec2 veins;
        varying vec3 botanical;
      #endif
    ` + shader.vertexShader.replace('#include <begin_vertex>', `
      vec3 transformed = position;
      vec2 p = instanceMatrix[3].xz;
      vec2 delta = p-car.xy;
      float r = length(delta);
      float cutoff = detailRadius + 2. * sin(p.x*21.+p.y*7.);
      float yaw = atan(instanceMatrix[2].x,instanceMatrix[2].z);
      mat2 inverseYaw = mat2(cos(yaw),sin(yaw),-sin(yaw),cos(yaw));
      #ifdef BLOOM
        float t = bend;
        botanical = vec3(veins,bend);
      #else
        float t = uv.y;
        vec2 face = normalize(cameraPosition.xz-p);
        transformed.xz = inverseYaw * vec2(face.y,-face.x)*position.x;
        #ifdef DISTANT
          float viewAngle = yaw-atan(face.x,face.y);
          float frame = mod(floor(viewAngle*2.546479+.5),16.);
          vMapUv.x = (uv.x+frame)/16.;
        #endif
      #endif
      float gust = sin(dot(p,vec2(.52,.17))-seconds*2.7)
                 + .48*sin(dot(p,vec2(1.3,-.38))-seconds*4.3);
      gust = gust*(1.+rain*.6)+rain*.65;
      float flutter = sin(p.x*7.+p.y*9.+seconds*6.);
      vec2 shift = vec2(.05+.105*gust+.022*flutter,.05*gust);
      vec2 local = mat2(car.z,-car.w,car.w,car.z)*delta;
      float tire = 1.-smoothstep(.0,.8,length(max(abs(local)-vec2(.89,1.85),0.)));
      float behind = dot(delta,boom);
      float clear = (1.-smoothstep(.85,2.1,abs(dot(delta,vec2(boom.y,-boom.x)))))
                    *smoothstep(.4,2.,behind)*(1.-smoothstep(8.,10.,behind));
      shift += contact*tire*sign(local.x)*vec2(car.z,car.w)*.75;
      transformed.xz += t*t*(inverseYaw*shift);
      transformed.y *= 1.-contact*max(.94*tire,.86*clear)-.014*gust*gust;
      #ifdef BLOOM
        if(r>=cutoff) transformed = vec3(0.);
      #elif defined(DISTANT)
        if(r<cutoff && capture<.5) transformed = vec3(0.);
      #endif
    `)
  }
  return {material,depth}
}

function cypress() {
  const parts = []
  for (let j=0;j<84;j++) {
    const a=j*2.4, t=j/84, size=1-.6*t
    const h=2+Math.random()*1.7-t*.85
    const geo = new T.PlaneGeometry(size*2.35,h,1,2).translate(0,h*.5,0)
    geo.rotateX(.07+Math.random()*.28).rotateY(a)
    geo.translate(Math.sin(a)*size*.6,-.3+t*8.6,Math.cos(a)*size*.6)
    const color = new T.Color().setScalar(.65+t*.38+Math.random()*.39)
    const colors = new Float32Array(geo.attributes.position.count*3)
    for (let i=0;i<colors.length;i+=3) color.toArray(colors,i)
    geo.setAttribute('color',new T.BufferAttribute(colors,3))
    parts.push(geo)
  }
  return mergeGeometries(parts)
}

// Bake the farm buildings and fences into one draw call per stretch of road.
function scenery(x,s,kind,group,material,random) {
  let parts = []
  function shape(geo, color, x,y,z, rx=0, ry=0, rz=0) {
    geo.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x,y,z)
    const count = geo.attributes.position.count
    const colors = new Float32Array(count*3)
    const tint = new T.Color(color)
    for (let i=0;i<count;i++) tint.toArray(colors,3*i)
    geo.setAttribute('color',new T.BufferAttribute(colors,3))
    parts.push(geo.index ? geo.toNonIndexed() : geo)
  }
  function box(color,x,y,z,w,h,d,...angles) {
    shape(new T.BoxGeometry(w,h,d),color,x,y,z,...angles)
  }
  function collect() {
    const mesh = new T.Mesh(mergeGeometries(parts),material)
    mesh.castShadow = mesh.receiveShadow = true
    group.add(mesh)
    parts = []
    return mesh
  }
  const wood = 0x874624, trim = 0xffdc92, roof = 0xae321d, dark = 0x382738
  const y = height(x,s)-.55
  if (kind===1) {
    shape(new T.CylinderGeometry(1.84,3.05,9,16),0xffe6ac,x,y+4.5,-s)
    shape(new T.ConeGeometry(2.4,3.1,16),roof,x,y+10.5,-s)
    box(wood,x,y+1.55,-s+2.85,1.35,2.7,.45)
    box(0x235065,x,y+5,-s+2.45,.82,1.25,.25)
    box(wood,x,y+5,-s+2.59,.07,1.28,.08)
    box(wood,x,y+5,-s+2.59,.85,.07,.08)
    for(let i=0;i<18;i++) {
      const a=i*Math.PI/9
      box(wood,x+Math.sin(a)*2.98,y+4.14,-s+Math.cos(a)*2.98,.09,1,.09)
    }
    shape(new T.TorusGeometry(2.98,.063,5,36),wood,x,y+4.61,-s,Math.PI/2)
    shape(new T.CylinderGeometry(3.12,3.12,.17,24),wood,x,y+3.65,-s)
    for (const h of [3.65,8.85]) shape(new T.CylinderGeometry(3-h*.12,3.1-h*.12,.21,16),wood,x,y+h,-s)
    collect()
    for (let j=0;j<4;j++) {
      const a=j*Math.PI/2
      box(wood,-Math.sin(a)*3.4,Math.cos(a)*3.4,0,.2,6.8,.22,0,0,a)
      box(trim,-Math.sin(a)*4.65+.65*Math.cos(a),Math.cos(a)*4.65+.65*Math.sin(a),0,1.12,4.42,.09,0,0,a)
      box(wood,-Math.sin(a)*4.65+1.23*Math.cos(a),Math.cos(a)*4.65+1.23*Math.sin(a),0,.085,4.47,.12,0,0,a)
      for (let k=2.5;k<7;k+=.64) box(wood,-Math.sin(a)*k+.65*Math.cos(a),Math.cos(a)*k+.65*Math.sin(a),.06,1.3,.07,.07,0,0,a)
    }
    shape(new T.SphereGeometry(.48),wood,0,0,0)
    const rotor = collect()
    rotor.position.set(x,y+8.6,-s+2.95)
    rotor.name = 'rotor'
  } else if (kind===2) {
    box(random()>.65 ? 0xd3542d : 0xffda8d,x,y+1.5,-s,10,6,6)
    for (const sign of [-1,1]) {
      box(roof,x,y+5.33,-s+sign*1.76,11,.36,4.22,sign*.51)
      for(let j=0;j<2;j++) {
        const wx=x+sign*(2+j*1.96)
        box(0x235065,wx,y+2.65,-s+3.06,1.25,1.5,.15)
        box(trim,wx,y+2.65,-s+3.16,.09,1.55,.09)
      }
    }
    box(wood,x,y+1.53,-s+3.08,1.6,3,.2)
    box(0xbb623e,x+3,y+6,-s,.85,3,.9)
  } else if (kind===3) {
    for (const dx of [-2.35,2.35]) {
      shape(new T.CylinderGeometry(2,2,8,18),0xadb4b0,x+dx,y+3.6,-s)
      shape(new T.ConeGeometry(2.2,2,18),roof,x+dx,y+8.6,-s)
      for(let j=1;j<=7;j+=2) shape(new T.CylinderGeometry(2.05,2.05,.14,18),dark,x+dx,y+j,-s)
    }
  } else {
    for(let j=0;j<3;j++) {
      const bx = x+(j-1)*2.5, by = y+1.22
      shape(new T.CylinderGeometry(1.15,1.15,2.25,20),0xeaa02d,bx,by,-s,Math.PI/2)
      for(let r=.12;r<1.1;r+=.165) shape(new T.TorusGeometry(r,.025,4,22),0xb76913,bx,by,-s+1.13)
    }
  }
  if (parts.length) collect()
}

export function farm(scene,renderer,weather,mobile) {
  const radius = mobile ? 3 : 4
  const detailRadius = mobile ? 7 : 14
  const car = new T.Vector4(), boom = new T.Vector2()
  const uniforms = {seconds:weather.time,car:{value:car},boom:{value:boom},rain:weather.rain,capture:weather.capture,contact:weather.contact}
  uniforms.detailRadius = {value:detailRadius}
  const road = groundMaterial(car,weather)
  const structures = new T.MeshLambertMaterial({vertexColors:true})
  structures.onBeforeCompile = shader => {
    shader.uniforms.rain = weather.rain
    shader.vertexShader = 'varying vec3 surface;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nsurface=position;')
    shader.fragmentShader = `
      varying vec3 surface;
      uniform float rain;
      float fleck(vec2 p) {
        vec3 h=fract(vec3(p.xyx)*.1031);
        h+=dot(h,h.yzx+33.33);
        return fract((h.x+h.y)*h.z);
      }
    `+shader.fragmentShader.replace('#include <opaque_fragment>', `
      vec2 wall=vec2(surface.x+surface.z*.71,surface.y);
      float patina=fleck(floor(wall*23.))*.19+fleck(floor(wall*4.))*.11;
      float brick=fleck(floor(wall*vec2(1.8,4.)+vec2(.5*mod(floor(wall.y*4.),2.),0.)));
      outgoingLight *= .64+patina+brick*.25;
      if(vColor.b>vColor.r*3. && vColor.g>vColor.r*2.){
        outgoingLight+=vec3(2.4,1.08,.27)*rain;
      }
      #include <opaque_fragment>
    `)
  }
  const tree = cypress()
  const needles = new T.MeshLambertMaterial({map:evergreen(),vertexColors:true,
    alphaTest:.32,side:T.DoubleSide})
  const flower = foliage(null,uniforms,'BLOOM')
  const near = new T.InstancedMesh(flowerGeometry(),flower.material,2100)
  near.castShadow = !mobile
  near.receiveShadow = true
  near.customDepthMaterial = flower.depth
  near.frustumCulled = false
  const far = foliage(flowerViews(renderer,near.geometry),uniforms,'DISTANT')
  const grass = foliage(grasses(),uniforms,'GRASS')
  const card = new T.PlaneGeometry(1,2,1,2).translate(0,1,0)
  const tuft = new T.PlaneGeometry(1.45,.53).translate(0,.265,0)
  const dummy = new T.Object3D(), tint = new T.Color()
  const petals = new T.InstancedMesh(
    new T.SphereGeometry(1,6,4).scale(.077,.024,.008),
    new T.MeshBasicMaterial({color:0xffd534}), 96)
  petals.frustumCulled = false
  scene.add(petals,near)
  const tiles = new Map(), obstacles = []
  function tile(i,j) {
    const x0=i*size, s0=j*size
    const group = new T.Group(), blocks = [], blooms = [], blades = []
    let seed = Math.imul(i,73856093)^Math.imul(j,19349663)^1135
    const random = () => (seed = (Math.imul(seed,1664525)+1013904223)>>>0) / 4294967296
    group.add(terrain(x0,s0,road))
    let bx = x0+random()*14-7, bs = s0+random()*14-7
    let kind = Math.floor(random()*4)
    if(i===0 && j===1) { bx=13; bs=44; kind=1 }
    if(i===0 && j===3) { bx=-12; bs=90; kind=2 }
    if ((i===0 && (j===1 || j===3)) || (random()<.32 && roadDistance(bx,bs)>12)) {
      scenery(bx,bs,kind,group,structures,random)
      blocks.push({x:bx,s:bs,w:[7.4,5.7,10,8.7][kind],d:[2.3,5.7,6,4][kind],h:[3,17,9,11][kind]})
    }
    const grove = new T.InstancedMesh(tree,needles,6)
    grove.count=0
    grove.castShadow=grove.receiveShadow=true
    for(let k=0;k<6;k++) {
      const x=x0+(random()-.5)*size, s=s0+(random()-.5)*size
      if(roadDistance(x,s)<9 || Math.hypot(x-bx,s-bs)<9 || random()<.32) continue
      const h=4+random()*7, r=h*(.057+random()*.04)
      dummy.position.set(x,height(x,s),-s)
      dummy.rotation.set(0,random()-.5,0)
      dummy.scale.set(r,h*.1,r)
      dummy.updateMatrix()
      grove.setMatrixAt(grove.count++,dummy.matrix)
      blocks.push({x,s,w:r*2,d:r*2,h:h+1})
    }
    group.add(grove)
    // Keep broad meadows between the denser patches of flowers.
    for(let a=0;a<37;a++) for(let b=0;b<37;b++) {
      const x=x0+((a+random()*.84)/37-.5)*size
      const s=s0+((b+random()*.84)/37-.5)*size
      const d=roadDistance(x,s)
      if(d<3.36) continue
      const y=height(x,s)-.045
      const field = Math.cos(x/27)+Math.sin(s/22)+Math.sin((x+s)/12)*.48
      if(d<4.64+random()*.45 || field<-.45+random()*.29) {
        if(d<5 || random()<.22) blades.push({x,y,s,scale:.39+random()*.66})
        continue
      }
      const yaw = (random()-.5)*1.95 - .33*Math.sign(x-roadX(s))
      blooms.push({x,y,s,scale:.78+random()*.52,yaw,light:.72+random()*.5})
    }
    for (const [list,geo,material] of [[blooms,card,far.material],[blades,tuft,grass.material]]) {
      if(!list.length) continue
      const mesh=new T.InstancedMesh(geo,material,list.length)
      list.forEach(({x,y,s,scale,light,yaw=0},n)=>{
        dummy.rotation.set(0,yaw,0)
        dummy.position.set(x,y,-s)
        dummy.scale.setScalar(scale)
        dummy.updateMatrix()
        mesh.setMatrixAt(n,dummy.matrix)
        if(light) mesh.setColorAt(n,tint.setScalar(light))
      })
      group.add(mesh)
    }
    for (const mesh of group.children) {
      if(mesh.material!==road) mesh.layers.enable(1)
      mesh.layers.enable(2)
    }
    scene.add(group)
    tiles.set(i+','+j,{i,j,group,blocks,blooms,rotor:group.getObjectByName('rotor')})
  }

  let lastX=Infinity,lastS=Infinity
  const pending = []
  let gridX,gridS
  function update(x,s,angle,yaw,t) {
    car.set(x,-s,Math.cos(angle),Math.sin(angle))
    boom.set(-Math.sin(yaw),Math.cos(yaw))
    petals.visible=weather.rain.value<.55
    far.material.color.setScalar(.9-.57*weather.rain.value)
    const cx=Math.round(x/size), cs=Math.round(s/size)
    const changed = gridX!==cx || gridS!==cs
    if(changed) {
      gridX=cx
      gridS=cs
      pending.length=0
      for(let i=cx-radius;i<=cx+radius;i++) for(let j=cs-radius;j<=cs+radius;j++) {
        if(tiles.has(i+','+j)) continue
        if(Math.max(Math.abs(cx-i),Math.abs(cs-j))<=2) tile(i,j)
        else pending.push([i,j])
      }
    }
    if(pending.length) tile(...pending.shift())
    const refresh = changed || (x-lastX)**2+(s-lastS)**2>1
    if(refresh) {
      lastX=x
      lastS=s
      obstacles.length=0
      near.count=0
    }
    for (const [key,{i,j,group,blocks,blooms,rotor}] of tiles) {
      if(rotor) rotor.rotation.z=.56-t*.43
      if(!refresh) continue
      if(Math.abs(cx-i)>radius || Math.abs(cs-j)>radius) {
        scene.remove(group)
        for(const m of group.children) {
          if(m.isInstancedMesh) m.dispose()
          else m.geometry.dispose()
        }
        tiles.delete(key)
        continue
      }
      if(Math.abs(i*size-x)>34 || Math.abs(j*size-s)>34) continue
      obstacles.push(...blocks)
      for(const plant of blooms) {
        if((plant.x-x)**2+(plant.s-s)**2>(detailRadius+4)**2) continue
        dummy.position.set(plant.x,plant.y,-plant.s)
        dummy.rotation.set(0,plant.yaw,0)
        dummy.scale.setScalar(plant.scale)
        dummy.updateMatrix()
        near.setMatrixAt(near.count,dummy.matrix)
        near.setColorAt(near.count++,tint.setScalar(plant.light))
      }
    }
    if(refresh) {
      near.instanceMatrix.needsUpdate=true
      if(near.instanceColor) near.instanceColor.needsUpdate=true
    }
    for(let i=0;i<petals.count;i++) {
      const px=i*17.29+t*2.15, ps=i*13.73+t*.7
      const dx=px-x-32*Math.round((px-x)/32), ds=ps-s-32*Math.round((ps-s)/32)
      const lift=1.65+1.34*Math.sin(i*42+t*1.1)+.21*Math.sin(i+t*4)
      dummy.position.set(x+dx,height(x+dx,s+ds)+lift,-s-ds)
      dummy.rotation.set(i+t*3,i+t*2,i+t*4)
      dummy.scale.setScalar(Math.min(1,(16-Math.max(Math.abs(dx),Math.abs(ds)))*.5))
      dummy.updateMatrix()
      petals.setMatrixAt(i,dummy.matrix)
    }
    petals.instanceMatrix.needsUpdate=true
  }
  return {update,obstacles}
}
