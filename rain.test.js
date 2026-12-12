import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene, PerspectiveCamera } from 'three'
import { start } from './drive.js'
import { height } from './world.js'
import { createRain } from './rain.js'

test('mobile rain uses fewer particles and stops wheel spray in flight', () => {
  const scene = new Scene(), camera = new PerspectiveCamera()
  const weather = {rain:{value:1},time:{value:0}}
  createRain(scene,weather)
  const update = createRain(scene,weather,true)
  const [desktop,mobile] = scene.children
  assert.ok(mobile.geometry.instanceCount < desktop.geometry.instanceCount/2)
  update(camera,{...start(),speed:22,altitude:21})
  assert.equal(mobile.material.uniforms.speed.value,0)
  assert.equal(mobile.visible,true)
})

test('rain tracks terrain after travelling, hides in clear weather and moves spray when reversing', () => {
  const scene = new Scene(), camera = new PerspectiveCamera()
  const car = start(), weather = {rain:{value:1},time:{value:0}}
  const update = createRain(scene,weather)
  const [rain] = scene.children
  update(camera,car)
  const {axle} = rain.material.uniforms
  assert.ok(axle.value.z>0)
  weather.rain.value = 0
  update(camera,car)
  assert.equal(rain.visible,false)
  camera.position.set(-323,6,412)
  weather.rain.value = 1
  car.speed = -4
  update(camera,car)
  assert.ok(rain.visible && axle.value.z<0)
  const anchors = rain.geometry.attributes.anchor
  for(let i=0;i<1000;i+=17) {
    const x = anchors.getX(i), z = anchors.getZ(i)
    assert.ok(Math.abs(x-camera.position.x)<=14 && Math.abs(z-camera.position.z)<=14)
    assert.ok(Math.abs(anchors.getY(i)-height(x,-z))<.0001)
  }
})
