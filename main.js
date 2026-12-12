import * as T from 'three'
import { createSky } from './sky.js'
import { createCar } from './car.js'
import { farm } from './farm.js'
import { start, drive } from './drive.js'
import { height } from './world.js'
import { createRain } from './rain.js'
import { lighting } from './lighting.js'
import { createEngineSound } from './sound.js'

const $ = id => document.getElementById(id)
const mobile = matchMedia('(pointer:coarse)').matches
const renderer = new T.WebGLRenderer({canvas:document.querySelector('canvas')})
renderer.shadowMap.enabled = true
renderer.shadowMap.type = T.PCFShadowMap
const scene = new T.Scene()
scene.fog = new T.FogExp2(0xffe6bc,.013)
const camera = new T.PerspectiveCamera(55,1,.1,500)
function resize() {
  camera.aspect = innerWidth/innerHeight
  camera.fov = camera.aspect < 1 ? 66 : 55
  camera.updateProjectionMatrix()
  const budget = mobile ? 480000 : 3000000
  renderer.setPixelRatio(Math.min(mobile ? 1.15 : 1.5,devicePixelRatio,Math.sqrt(budget/(innerWidth*innerHeight))))
  renderer.setSize(innerWidth,innerHeight,false)
}
resize()
addEventListener('resize',resize)
const weather = {
  rain:{value:0}, time:{value:0}, env:{value:null}, capture:{value:0}, contact:{value:1},
  reflection:{value:null}, mirrorVP:{value:new T.Matrix4()}, brakeLight:{value:1}
}
const sky = createSky(weather)
const auto = createCar(weather)
const sun = new T.DirectionalLight(0xffe4ae,3.05)
sun.castShadow = true
sun.shadow.mapSize.setScalar(mobile ? 768 : 2048)
Object.assign(sun.shadow.camera,{left:-22,right:22,top:22,bottom:-22,near:1,far:100})
sun.shadow.camera.updateProjectionMatrix()
sun.shadow.normalBias = .025
sun.shadow.bias = -.00025
sun.shadow.radius = 3
const ambient = new T.HemisphereLight(0xfffaff,0x9987a3,1.45)
scene.add(sky,auto.group,sun,sun.target,ambient)
const lamps = [-1,1].map(side=>{
  const lamp = new T.SpotLight(0xffedc4,0,24,.46,.74,1.7)
  lamp.position.set(side*.56,.678,-2.06)
  lamp.target.position.set(side*1.35,-.4,-10)
  auto.group.add(lamp,lamp.target)
  return lamp
})
const landscape = farm(scene,renderer,weather,mobile)
const precipitation = createRain(scene,weather,mobile)
const render = lighting(renderer,scene,camera,weather,sky,auto,sun,mobile)

const car = start()
const keys = new Set()
const dialog = document.querySelector('dialog')
let sound, engine, wind, windGain, shower
function toggleRain() {
  $('rain').ariaPressed = String($('rain').ariaPressed!=='true')
}
$('rain').onclick = toggleRain
function toggleSound() {
  if (!sound) {
    sound = new AudioContext()
    const buffer = sound.createBuffer(1,sound.sampleRate*4,sound.sampleRate)
    const channel = buffer.getChannelData(0)
    for (let i=0;i<channel.length;i++) channel[i] = Math.random()*2-1
    engine = createEngineSound(sound, buffer, sound.destination)
    const noise = sound.createBufferSource()
    noise.buffer = buffer
    noise.loop = true
    wind = sound.createBiquadFilter()
    windGain = sound.createGain()
    windGain.gain.value = .005
    noise.connect(wind).connect(windGain).connect(sound.destination)
    shower = sound.createGain()
    shower.gain.value = 0
    const hiss = sound.createBiquadFilter()
    hiss.frequency.value = 5400
    noise.connect(hiss).connect(shower).connect(sound.destination)
    noise.start()
  }
  $('sound').ariaPressed = String($('sound').ariaPressed !== 'true')
  if ($('sound').ariaPressed === 'true') sound.resume()
  else sound.suspend()
}
function pause() {
  keys.clear()
  if (dialog.open) {
    dialog.close()
    if ($('sound').ariaPressed === 'true') sound.resume()
  } else {
    dialog.showModal()
    sound?.suspend()
  }
}
function cruise() {
  car.cruise = !car.cruise
}
$('cruise').onclick = cruise
function toggleFlight() {
  car.flying = !car.flying
}
$('fly').onclick = toggleFlight
$('pause').onclick = $('resume').onclick = pause
$('restart').onclick = () => {
  Object.assign(car,start())
  yaw = slope = roll = lift = 0
  landscape.update(0,0,0,0,elapsed)
  pause()
}
$('sound').onclick = toggleSound
dialog.oncancel = e => { e.preventDefault(); pause() }
addEventListener('keydown', e => {
  if (e.repeat || e.altKey || e.ctrlKey || e.metaKey) return
  if (e.code === 'KeyP' || (e.code === 'Escape' && !dialog.open)) {
    e.preventDefault()
    pause()
  } else if (!dialog.open) {
    if (e.code === 'KeyC') cruise()
    if (e.code === 'KeyF') toggleFlight()
    if (e.code === 'KeyM') toggleSound()
    if (e.code === 'KeyR') toggleRain()
    keys.add(e.code)
  }
})
addEventListener('keyup', e => keys.delete(e.code))
addEventListener('blur', () => {
  keys.clear()
  if (!dialog.open && (car.speed || car.cruise || car.altitude)) pause()
})
for (const button of document.querySelectorAll('[data-key]')) {
  button.onpointerdown = e => {
    button.setPointerCapture(e.pointerId)
    keys.add(button.dataset.key)
  }
  button.onlostpointercapture = () => keys.delete(button.dataset.key)
  button.oncontextmenu = e => e.preventDefault()
}

let last = performance.now(), elapsed = 0
let yaw = 0, slope = 0, roll = 0, lift = 0, flightGround = 0
function follow(dt) {
  const {x,s,angle} = car
  const sin = Math.sin(angle), cos = Math.cos(angle)
  const air = T.MathUtils.smoothstep(car.altitude,0,12)
  const ground = height(x,s)
  // Follow rolling hills without carrying each bump into the air.
  flightGround = air ? T.MathUtils.damp(flightGround,ground,3,dt) : ground
  const y = ground + car.altitude + air*T.MathUtils.clamp(flightGround-ground,-1,1)
  weather.contact.value = 1-T.MathUtils.smoothstep(car.altitude,0,2)
  const grade = (height(x+sin,s+cos)-height(x-sin,s-cos))*.5
  const bank = (height(x+cos,s-sin)-height(x-cos,s+sin))*.5
  const pitch = car.flying ? .21*(1-car.altitude/21) : -.14*air
  slope = T.MathUtils.damp(slope,grade*weather.contact.value+pitch,12,dt)
  roll = T.MathUtils.damp(roll,bank*(1-air)-air*car.yaw*.45,12,dt)
  auto.group.position.set(x,y,-s)
  auto.group.rotation.set(Math.atan(slope),-angle,Math.atan(roll),'YXZ')
  auto.update(dt,car)
  // Follow the direction of travel so the tail swinging out stays visible.
  const slip = Math.atan2(car.side,Math.max(10,car.speed))
  yaw = T.MathUtils.damp(yaw,angle+slip,7,dt)
  landscape.update(x,s,angle,yaw,elapsed)

  const dx = Math.sin(yaw), ds = Math.cos(yaw)
  const back = (camera.aspect<1 ? 8.5 : 7.3)+air*2
  // Swing up when a building or a cypress comes between the car and camera.
  let blocked = 0
  for (const box of landscape.obstacles) {
    if (car.altitude>box.h) continue
    for(let i=1;i<=back+1;i+=.5) {
      const gap = Math.max(Math.abs(x-dx*i-box.x)-box.w/2,Math.abs(s-ds*i-box.s)-box.d/2)
      blocked = Math.max(blocked,1-T.MathUtils.smoothstep(gap,.35,2.4))
    }
  }
  lift = T.MathUtils.damp(lift,blocked,blocked>lift ? 18 : 4,dt)
  const range = back*(1-.89*lift)
  const rise = 2.48 + car.grass*.8 + lift*5.2 + air*1.95
  const climb = (1-air)*.4*(height(x+dx*4,s+ds*4)-height(x-dx*4,s-ds*4))/8
  camera.position.set(x-dx*range,y+rise-climb*range,-s+ds*range)
  camera.rotation.set(-Math.atan2(rise-climb*range-.85,range)+.115*(1-lift),-yaw,0,'YXZ')
  sky.position.copy(camera.position)
  sun.target.position.set(x+dx*7,y,-s-ds*7)
  sun.position.set(sun.target.position.x+18.4,y+10.6,sun.target.position.z-40)
}
const held = (a,b) => keys.has(a) || keys.has(b)
function frame(now) {
  const dt = T.MathUtils.clamp((now-last)/1000,0,.08)
  last = now
  if (dialog.open) return
  elapsed += dt
  weather.time.value=elapsed
  const rain = weather.rain.value = T.MathUtils.clamp(weather.rain.value+dt*($('rain').ariaPressed==='true' ? .85 : -.85),0,1)
  scene.fog.color.setHex(0x729fc2).lerp(stormFog,rain)
  scene.fog.density=(mobile ? .018 : .013)+.001*rain
  ambient.color.setHex(0x94baff).lerp(stormSky,rain)
  ambient.groundColor.setHex(0x66649d).lerp(stormGround,rain)
  sun.intensity=2.15+.55*rain
  for(const lamp of lamps) lamp.intensity = 62*rain
  drive(car,dt,held('KeyW','ArrowUp'),held('KeyS','ArrowDown'),held('KeyD','ArrowRight')-held('KeyA','ArrowLeft'),landscape.obstacles)
  follow(dt)
  precipitation(camera,car,dt)
  weather.brakeLight.value = car.braking ? 3.2 : .95
  const {speed} = car
  if (sound) {
    shower.gain.setTargetAtTime(rain*.085,sound.currentTime,.08)
    engine.update(speed,car.acceleration,dt)
    wind.frequency.setTargetAtTime(200+Math.abs(speed)*23+45*Math.sin(elapsed),sound.currentTime,.12)
    windGain.gain.setTargetAtTime(.005+.04*Math.min(1,Math.abs(speed)/30),sound.currentTime,.12)
  }
  $('speed').textContent = Math.round(Math.abs(speed)*3.6)
  $('distance').textContent = (car.distance/1000).toFixed(2)+' km'
  $('cruise').ariaPressed = String(car.cruise)
  if ($('fly').ariaPressed !== String(car.flying)) {
    $('fly').ariaPressed = String(car.flying)
    $('fly').textContent = car.flying ? 'Land' : 'Fly'
  }
  render()
}
const stormFog = new T.Color(0x81949e), stormSky = new T.Color(0xb4cdee), stormGround = new T.Color(0x695851)
renderer.setAnimationLoop(frame)
