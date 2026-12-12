import * as T from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { height } from './world.js'

const vertexShader = `
  varying vec2 coord;
  void main() {
    coord = uv;
    gl_Position = vec4(position.xy,0.,1.);
  }`

// Resolve sunlight and bright highlights at quarter resolution.
const glowShader = `
  varying vec2 coord;
  uniform sampler2D frame;
  uniform vec3 lightUV;
  uniform vec2 pixel;
  void main() {
    vec3 bloom = vec3(0.);
    for(int i=0;i<16;i++){
      float a = float(i)*2.39996;
      vec2 uv = coord + vec2(cos(a),sin(a))*pixel*(float(i)*1.6);
      vec3 c = texture2D(frame,uv).rgb;
      bloom += min(max(c-.77,0.),4.)*(1.-float(i)/18.);
    }
    vec2 delta = lightUV.xy-coord;
    float rays = 0.;
    if(lightUV.z>0.){
      float jitter = fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))));
      for(int i=0;i<24;i++){
        float f=(float(i)+jitter)/24.;
        vec2 p = coord + delta*f*.93;
        vec3 c = texture2D(frame,clamp(p,vec2(.001),vec2(.999))).rgb;
        rays += smoothstep(.5,1.8,dot(c,vec3(.3,.6,.1)))*(1.-.55*f);
      }
    }
    gl_FragColor = vec4(bloom/9.,rays/24.*exp(-3.1*length(delta))*lightUV.z);
  }`

const finishShader = `
  varying vec2 coord;
  uniform sampler2D frame, glow, depth;
  uniform vec2 pixel;
  uniform float rain;
  float distanceAt(vec2 uv) {
    return 50./(500.-texture2D(depth,uv).x*499.9);
  }
  void main() {
    vec3 color = texture2D(frame,coord).rgb;
    float z = distanceAt(coord);
    // Opposite pairs cancel the slope of an unobstructed surface.
    float occlusion = 0.;
    if(z<45.) {
      for(int i=0;i<6;i++) {
        float a = float(i)*2.4;
        vec2 offset = vec2(cos(a),sin(a))*pixel*(1.8+float(i)*1.95);
        vec2 dz = z-vec2(distanceAt(coord+offset),distanceAt(coord-offset));
        vec2 proximity = smoothstep(vec2(.005),vec2(.16),abs(dz))*
          (1.-smoothstep(vec2(.23),vec2(1.25),abs(dz)));
        occlusion += dot(sign(dz),proximity);
      }
    }
    vec4 light = texture2D(glow,coord);
    color *= 1.-clamp(occlusion*.058,0.,.39);
    color += light.rgb*.16 + light.a*vec3(.68,.32,.09);
    vec3 x = max(color*1.1-.008,0.);
    vec3 film = (x*(2.51*x+.03))/(x*(2.43*x+.59)+.14);
    float luma = dot(film,vec3(.2126,.7152,.0722));
    film = mix(vec3(luma),film,.97);
    film *= mix(vec3(.86,.95,1.08),vec3(1.04,1.,.945),smoothstep(.07,.82,luma));
    color = mix(color,film,rain);
    color *= 1.-.32*dot(coord-.5,coord-.5);
    gl_FragColor = vec4(max(color,0.),1.);
    #include <colorspace_fragment>
  }`

export function lighting(renderer,scene,camera,weather,sky,auto,sun,mobile) {
  const hdr = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float')
  const high = {type:hdr ? T.HalfFloatType : T.UnsignedByteType}
  const frame = new T.WebGLRenderTarget(1,1,{...high,samples:4,depthTexture:new T.DepthTexture(1,1)})
  const glow = new T.WebGLRenderTarget(1,1,{...high,depthBuffer:false})
  const mirror = new T.WebGLRenderTarget(1,1,high)
  const probe = new T.CubeCamera(.2,500,new T.WebGLCubeRenderTarget(mobile ? 64 : 128,{
    ...high,generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter
  }))
  const reflected = new T.PerspectiveCamera(), ground = new T.Vector3()
  // Layer 1 excludes ground and precipitation. Layer 2 also excludes the car.
  reflected.layers.set(1)
  // On phones, capture only the painted sky instead of six views of the farm.
  probe.layers.set(mobile ? 3 : 2)
  auto.group.traverse(o=>o.layers.enable(1))
  sky.layers.enableAll()
  scene.traverse(o=>{ if(o.isLight) o.layers.enableAll() })
  weather.env.value = probe.renderTarget.texture
  weather.reflection.value = mirror.texture
  const uniforms = {
    frame:{value:frame.texture}, depth:{value:frame.depthTexture}, glow:{value:glow.texture},
    pixel:{value:new T.Vector2()},lightUV:{value:new T.Vector3()},rain:weather.rain
  }
  function pass(fragmentShader) {
    return new FullScreenQuad(new T.ShaderMaterial({
      vertexShader,fragmentShader,uniforms,depthWrite:false,depthTest:false
    }))
  }
  const scatter = pass(glowShader), finish = pass(finishShader)
  const normal = new T.Vector3(), direction = new T.Vector3(), size = new T.Vector2()
  const origin = auto.group.position
  let nextProbe = 0
  renderer.shadowMap.autoUpdate = false
  return () => {
    renderer.getDrawingBufferSize(size)
    frame.setSize(size.x,size.y)
    glow.setSize(Math.ceil(size.x/4),Math.ceil(size.y/4))
    const scale = mobile ? .25 : .5
    mirror.setSize(Math.ceil(size.x*scale),Math.ceil(size.y*scale))
    uniforms.pixel.value.set(1/size.x,1/size.y)
    const lightUV = uniforms.lightUV.value
    camera.updateMatrixWorld()
    direction.subVectors(sun.position,sun.target.position).normalize()
    lightUV.copy(direction).transformDirection(camera.matrixWorldInverse)
    const visible = T.MathUtils.smoothstep(-lightUV.z,.42,.8)
    lightUV.applyMatrix4(camera.projectionMatrix).multiplyScalar(.5).addScalar(.5)
    lightUV.z = visible
    weather.capture.value = 1
    if(weather.time.value>=nextProbe) {
      nextProbe = weather.time.value+(mobile ? 1 : .24)
      probe.position.copy(origin).y += 1.4
      probe.update(renderer,scene)
    }
    if(weather.rain.value>.001) {
      // Reflect the view about the road tangent at the wheels.
      ground.copy(origin)
      ground.y = height(origin.x,-origin.z)
      normal.set(0,1,0)
      if (weather.contact.value===1) normal.applyQuaternion(auto.group.quaternion)
      reflected.position.copy(camera.position).sub(ground).reflect(normal).add(ground)
      reflected.up.set(0,1,0).applyQuaternion(camera.quaternion).reflect(normal)
      camera.getWorldDirection(direction).reflect(normal)
      reflected.lookAt(direction.add(reflected.position))
      reflected.projectionMatrix.copy(camera.projectionMatrix)
      reflected.projectionMatrixInverse.copy(camera.projectionMatrixInverse)
      reflected.updateMatrixWorld()
      weather.mirrorVP.value.multiplyMatrices(reflected.projectionMatrix,reflected.matrixWorldInverse)
      renderer.setRenderTarget(mirror)
      renderer.render(scene,reflected)
    }
    weather.capture.value = 0
    renderer.shadowMap.needsUpdate = true
    renderer.setRenderTarget(mobile ? null : frame)
    renderer.render(scene,camera)
    if (mobile) return
    renderer.setRenderTarget(glow)
    scatter.render(renderer)
    renderer.setRenderTarget(null)
    finish.render(renderer)
  }
}
