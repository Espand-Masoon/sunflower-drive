import * as T from 'three'
import { height } from './world.js'

export function createRain(scene, weather, mobile) {
  const drops = mobile ? 5200 : 15600, spray = mobile ? 160 : 480
  const geometry = new T.InstancedBufferGeometry()
  geometry.setIndex([0,1,2,0,2,3])
  geometry.setAttribute('position',new T.Float32BufferAttribute([
    -1,-1,0, 1,-1,0, 1,1,0, -1,1,0
  ],3))
  const anchors = new T.InstancedBufferAttribute(new Float32Array((drops+spray)*4),4)
  for(let i=0;i<anchors.count;i++) {
    anchors.setXYZW(i,Math.random()*28,0,Math.random()*28,Math.random())
  }
  geometry.setAttribute('anchor',anchors)
  geometry.instanceCount = anchors.count
  const axle = new T.Vector3(), forward = new T.Vector2()
  const material = new T.ShaderMaterial({
    transparent:true, depthWrite:false, side:T.DoubleSide,
    uniforms:{
      seconds:weather.time, wet:weather.rain,
      axle:{value:axle}, forward:{value:forward}, speed:{value:0}
    },
    vertexShader:`
      attribute vec4 anchor;
      uniform vec3 axle;
      uniform vec2 forward;
      uniform float seconds, wet, speed;
      varying vec2 coord;
      varying vec4 tint;
      void main() {
        float seed = anchor.w;
        float rand = fract(seed*177.43);
        float other = fract(seed*53.79);
        vec3 p = anchor.xyz;
        vec3 streak = vec3(0.);
        float width = .003;
        float opacity = wet;
        if(gl_InstanceID < ${drops}) {
          float cycle = fract(seed + seconds*(.62 + .22*rand));
          float fall = .88-cycle;
          if(fall > 0.) {
            float lift = max(0.,cameraPosition.y-p.y-6.);
            vec3 path = vec3(-2.2-.55*sin(seconds*1.7),13.+lift*1.2,-.57);
            p += path*fall;
            streak = path*min(fall,.009+.019*other);
            width = .002+.003*rand;
            opacity *= .11+.23*other;
          } else {
            float t = -fall/.12;
            float a = seed*283.;
            p.xz += vec2(cos(a),sin(a))*t*.115;
            p.y += .02 + (.12+.29*rand)*t*(1.-t);
            width = .008;
            opacity *= .56*(1.-t);
          }
        } else {
          float t = fract(seed+seconds*2.35);
          vec2 right = vec2(-forward.y,forward.x);
          float side = gl_InstanceID%2==0 ? -1. : 1.;
          p = axle;
          p.xz += right*side*(.8+t*(other-.24)*1.25) - forward*speed*t*.36;
          p.y += .055+(.7+2.6*other)*t*(1.-t);
          width = mix(.008,.11,step(.6,rand))*(1.+t);
          opacity *= smoothstep(1.,14.,abs(speed))*mix(.34,.029,step(.6,rand))*(1.-t);
        }
        vec3 view = (viewMatrix*vec4(p,1.)).xyz;
        vec3 trail = mat3(viewMatrix)*streak;
        vec2 axis = normalize(trail.xy+vec2(0.,.00001));
        float radius = max(width,-view.z*.00105);
        view.xy += radius*(vec2(axis.y,-axis.x)*position.x + axis*position.y);
        view += .5*position.y*trail;
        float dist = length(view);
        opacity *= smoothstep(.7,2.1,dist)*(1.-smoothstep(8.,14.,dist))*width/radius;
        vec3 ray = normalize(p-cameraPosition);
        float shine = pow(max(dot(ray,normalize(vec3(.46,.265,-1.))),0.),12.);
        tint = vec4(vec3(.64,.81,1.)+shine*vec3(1.8,1.3,.7),opacity);
        coord = position.xy;
        gl_Position = projectionMatrix*vec4(view,1.);
      }
    `,
    fragmentShader:`
      varying vec2 coord;
      varying vec4 tint;
      void main() {
        float fade = 1.-smoothstep(.04,1.,dot(coord,coord));
        gl_FragColor = vec4(tint.rgb,tint.a*fade);
        #include <colorspace_fragment>
      }
    `
  })
  const rain = new T.Mesh(geometry,material)
  rain.frustumCulled = false
  rain.renderOrder = 5
  scene.add(rain)
  let lastX, lastZ
  return function update(camera,car) {
    rain.visible = weather.rain.value>.001
    if(!rain.visible) return
    const x = Math.round(camera.position.x), z = Math.round(camera.position.z)
    // Recycle impact points at the edges so drops stay fixed in world space while driving.
    if(x!==lastX || z!==lastZ) {
      for(let i=0;i<drops;i++) {
        const px = anchors.getX(i), pz = anchors.getZ(i)
        const dx = Math.round((px-x)/28), dz = Math.round((pz-z)/28)
        if(lastX!==undefined && !dx && !dz) continue
        const wx = px-dx*28, wz = pz-dz*28
        anchors.setXYZ(i,wx,height(wx,-wz),wz)
      }
      anchors.needsUpdate = true
      lastX = x
      lastZ = z
    }
    forward.set(Math.sin(car.angle),-Math.cos(car.angle))
    const rear = car.speed<0 ? -1.21 : 1.21
    axle.set(car.x-forward.x*rear,0,-car.s-forward.y*rear)
    axle.y = height(axle.x,-axle.z)
    material.uniforms.speed.value = car.altitude ? 0 : car.speed
  }
}
