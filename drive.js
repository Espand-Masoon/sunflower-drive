import { height, roadDistance, roadX, roadS } from './world.js'

const wheelbase = 2.42
const limit = (v, max) => Math.max(-max,Math.min(v,max))

export function start() {
  return { x: 0, s: 0, angle: 0, speed: 0, side: 0, yaw: 0, steer: 0, distance: 0,
    acceleration: 0, grass: 0, cruise: false, braking: false }
}

// Pursue a point ahead on the current lane. Off the lane, cruise holds speed only.
function cruiseSteer(x,s,sin,cos) {
  const across = Math.abs(sin)>Math.abs(cos)
  const road = across ? roadS : roadX
  const spacing = across ? 160 : 192
  const along = across ? x : s, lateral = across ? s : x
  const lane = spacing*Math.round((lateral-road(along))/spacing)
  const ahead = (across ? sin : cos)>0 ? 7 : -7
  const correction = lane+road(along+ahead)-lateral
  const dx = across ? ahead : correction, ds = across ? correction : ahead
  if (Math.abs(lateral-road(along)-lane)>4 || dx*sin+ds*cos<4) return 0
  return Math.atan(2*wheelbase*(dx*cos-ds*sin)/(dx*dx+ds*ds))
}

function step(car,dt,gas,brake,turn,obstacles) {
  const { x, s, speed } = car
  const grass = car.grass = Math.max(0,Math.min(1,roadDistance(x,s)-2.85))
  const sin = Math.sin(car.angle), cos = Math.cos(car.angle)
  const grade = (height(x+sin,s+cos)-height(x-sin,s-cos))*.5
  const grip = 10.4-3.8*grass
  const drag = .009+grass*.022
  const stopping = (brake && speed > 0) || (gas && speed < 0)
  car.braking = brake && speed > 0
  if (stopping || (gas && brake)) {
    car.speed -= limit(speed,grip*dt)
  } else if (car.cruise) {
    car.speed += limit(12-speed,5*dt)
  } else if (gas || brake) {
    const power = gas ? 5.9-1.6*grass : -3.8
    car.speed += (power - 9.81*grade - speed*Math.abs(speed)*(brake ? .11 : drag))*dt
  } else {
    const coast = 1.85+1.6*grass+drag*speed*speed+9.81*grade*Math.sign(speed)
    car.speed -= limit(speed,Math.max(.7,coast)*dt)
  }

  // Bicycle steering with a finite lateral grip budget on each surface.
  const lock = Math.min(.51,Math.atan(wheelbase*grip/(speed*speed+5)))
  const target = car.cruise ? limit(cruiseSteer(x,s,sin,cos),lock) : turn*lock
  car.steer += (target-car.steer)*(1-Math.exp(-11*dt))
  car.yaw += (car.speed*Math.tan(car.steer)/wheelbase-car.yaw)*(1-Math.exp(-14*dt))
  const rotation = car.yaw*dt
  car.angle += rotation
  car.side -= car.speed*rotation
  const tire = (car.yaw*wheelbase*.5-car.side)*(1-Math.exp(-(21-10*grass)*dt))
  car.side += limit(tire,grip*dt)

  const fx = Math.sin(car.angle), fs = Math.cos(car.angle)
  let vx = fx*car.speed+fs*car.side, vs = fs*car.speed-fx*car.side
  car.x += vx*dt
  car.s += vs*dt
  // Three overlapping discs cover the body. Remove only velocity into the obstacle.
  for (const box of obstacles) {
    if (Math.abs(car.x-box.x) > box.w/2+2 || Math.abs(car.s-box.s) > box.d/2+2) continue
    for (let i=-1;i<=1;i++) {
      const dx = car.x+i*fx-box.x, ds = car.s+i*fs-box.s
      const px = dx-limit(dx,box.w/2), ps = ds-limit(ds,box.d/2)
      const length = Math.hypot(px,ps)
      if (length >= .94 || !length) continue
      const nx = px/length, ns = ps/length
      car.x += (.94-length)*nx
      car.s += (.94-length)*ns
      const inward = Math.min(0,vx*nx+vs*ns)
      vx -= inward*nx
      vs -= inward*ns
      car.speed = vx*fx+vs*fs
      car.side = vx*fs-vs*fx
      car.cruise = false
    }
  }
  car.distance += Math.hypot(car.x-x,car.s-s)
}

export function drive(car,dt,gas,brake,turn,obstacles=[]) {
  if (gas || brake || turn) car.cruise = false
  const speed = car.speed
  const steps = Math.ceil(dt*120)
  for (let i=0;i<steps;i++) step(car,dt/steps,gas,brake,turn,obstacles)
  car.acceleration = dt ? limit((car.speed-speed)/dt,15) : 0
}
