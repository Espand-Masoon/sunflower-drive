import test from 'node:test'
import assert from 'node:assert/strict'
import { drive, start } from './drive.js'
import { roadX, roadS } from './world.js'
import { createCar } from './car.js'

test('cruise tracks bends for 2 km in either direction on parallel roads', () => {
  for (const dir of [-1,1]) {
    const lane = dir > 0 ? 0 : -192
    const car = { ...start(), x: lane, angle: dir > 0 ? 0 : Math.PI, cruise: true }
    for (let i=0;i<12000;i++) {
      drive(car,1/60,false,false,0)
      assert.ok(Math.abs(car.x-roadX(car.s)-lane) < 1)
    }
    assert.ok(dir*car.s > 2000 && car.distance >= Math.abs(car.s))
    drive(car,1/60,false,true,0)
    assert.ok(car.braking && !car.cruise && car.speed > 0)
  }
})

test('cruise follows a crossroad through intersections', () => {
  const car = { ...start(), angle: Math.PI/2, s: roadS(0), cruise: true }
  for (let i=0;i<6000;i++) {
    drive(car,1/60,false,false,0)
    assert.ok(Math.abs(car.s-roadS(car.x))<2)
  }
  assert.ok(car.x>1000)
})

test('reverse crosses the start and steering changes the heading without a lane limit', () => {
  const car = start()
  for (let i=0;i<120;i++) drive(car,1/60,false,true,0)
  assert.ok(car.s < -5 && car.speed < 0 && car.distance > 5)
  for (let i=0;i<360;i++) drive(car,1/60,true,false,car.angle < 1.4 ? 1 : 0)
  assert.ok(car.x > 25 && car.angle > 1.3)
})

test('grass slows the vehicle, coasting stops it, and steering cancels cruise', () => {
  const dirt = { ...start(), speed: 18 }
  const grass = { ...dirt, x: 45, cruise: true }
  drive(grass,1/60,false,false,1)
  assert.ok(!grass.cruise)
  for (let i=0;i<60;i++) {
    drive(dirt,1/60,true,false,0)
    drive(grass,1/60,true,false,0)
  }
  assert.ok(dirt.speed > grass.speed + 3)
  for (let i=0;i<600;i++) drive(grass,1/60,false,false,0)
  assert.equal(grass.speed,0)
})

test('uphill acceleration is slower and steering at rest does not rotate the car', () => {
  const uphill = start(), downhill = { ...start(), angle: Math.PI }
  drive(uphill,.08,false,false,1)
  assert.equal(uphill.angle,0)
  drive(uphill,.08,true,false,0)
  drive(downhill,.08,true,false,0)
  assert.ok(uphill.speed < downhill.speed)
})

test('flight banks into a turn and crosses a windmill without slowing', () => {
  const car = { ...start(), flying:true }
  drive(car,3,false,false,0)
  drive(car,2,true,false,0,[{x:0,s:10,w:6,d:6,h:17}])
  assert.ok(car.s>18 && car.speed>19)
  drive(car,1,true,false,1)
  assert.ok(car.angle>.7 && car.x>4 && !car.grass)
})

test('flight clears obstacles, waits for a safe landing and restores collisions', () => {
  const car = { ...start(), flying:true }
  const roof = [{x:0,s:0,w:8,d:8,h:10}]
  drive(car,3,false,false,0)
  assert.ok(car.altitude > 16)
  car.flying = false
  drive(car,3,false,false,0,roof)
  assert.ok(car.altitude > 10)
  drive(car,4,true,false,0,roof)
  assert.ok(car.s > 10)
  assert.equal(car.altitude,0)
  const wall = [{x:car.x,s:car.s+6,w:12,d:.1,h:4}]
  drive(car,.5,true,false,0,wall)
  assert.ok(car.s < wall[0].s-1.8)
})

test('full throttle reaches 90 km/h within three seconds', () => {
  const car = start()
  drive(car,3,true,false,0)
  assert.ok(car.speed*3.6 >= 90)
})

test('fast turns slide outward, stay controlled and regain grip when released', () => {
  for (const turn of [-1,1]) {
    const car = { ...start(), speed: 25 }
    drive(car,.8,true,false,turn)
    assert.ok(car.x*turn > 0 && car.side*turn < -4)
    drive(car,2,true,false,turn)
    assert.ok(Math.abs(car.side) < car.speed*.5)
    drive(car,1,true,false,0)
    assert.ok(Math.abs(car.side) < .1)
  }
})

test('thin obstacles stop high-speed travel even at low frame rates and allow reversing away', () => {
  const car = { ...start(), speed: 42, cruise: true }
  const wall = [{x:0,s:6,w:12,d:.1}]
  for (let i=0;i<15;i++) drive(car,.08,false,false,0,wall)
  assert.ok(car.s > 3 && car.s < 4.2 && !car.cruise)
  for (let i=0;i<20;i++) drive(car,.08,false,true,0,wall)
  assert.ok(car.s < 2)
})

test('glancing contact keeps velocity along a wall', () => {
  const car = { ...start(), angle: .38, speed: 22 }
  const wall = [{x:0,s:6,w:50,d:.1}]
  for (let i=0;i<60;i++) drive(car,1/60,true,false,0,wall)
  assert.ok(car.s < 4.2 && car.x > 5)
})

test('steering and body suspension animate on the car mesh', () => {
  const car = start(), model = createCar()
  for (let i=0;i<45;i++) {
    drive(car,1/60,true,false,1)
    model.update(1/60,car)
  }
  const [body,front,rear] = model.group.children
  assert.ok(body.rotation.z > 0 && front.rotation.y < 0 && !rear.rotation.y)
})
