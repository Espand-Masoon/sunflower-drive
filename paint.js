import * as T from 'three'

function canvas(w, h) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c.getContext('2d')
}

function texture(ctx) {
  const map = new T.CanvasTexture(ctx.canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return map
}

function dab(c, color, x, y, w, h, a = 0) {
  c.fillStyle = color
  c.beginPath()
  c.ellipse(x, y, w, h, a, 0, Math.PI * 2)
  c.fill()
}

const rand = Math.random
const pick = colors => colors[Math.floor(rand() * colors.length)]

export function lane() {
  const c = canvas(1024, 2048)
  const g = c.createLinearGradient(0, 0, 1024, 0)
  for (const [pos, color] of [[0,'#677531'],[.18,'#969833'],[.24,'#c7a041'],[.27,'#cd8945'],[.34,'#efb967'],[.405,'#ba713e'],[.45,'#e9ad5d'],[.5,'#da9f4f']]) {
    g.addColorStop(pos, color)
    if (pos < .5) g.addColorStop(1 - pos, color)
  }
  c.fillStyle = g
  c.fillRect(0, 0, 1024, 2048)
  for (let i = 0; i < 54000; i++) {
    const x = rand() * 1024, y = rand() * 2048
    const edge = Math.abs(x - 512) + Math.sin(y * Math.PI / 256) * 6 + rand() * 45
    const grass = edge > 272
    c.globalAlpha = grass ? .52 : rand() * .28
    const tint = grass ? pick(['#3c5427','#ecbf32','#a6b432','#75822a']) :
      pick(['#8b4628','#ffedac','#ffcf81','#cc733b','#ffe6a3'])
    dab(c, tint, x, y, 1 + rand() * 4, 2 + rand() ** 3 * 28, .12 * Math.sin(y / 65) + rand() * .35)
    if (!grass && rand() < .05) {
      c.globalAlpha = .6
      const r = rand() * 3 + .8
      dab(c, '#7f442b', x, y, r * 1.4, r)
      dab(c, '#f8ce90', x + .6, y - 1.8, r, r * .8)
    }
  }
  const map = texture(c)
  map.wrapT = T.RepeatWrapping
  return map
}

export function evergreen() {
  const c = canvas(256,512)
  c.lineCap='round'
  function branch(x,y,angle,length,width) {
    const dx=Math.sin(angle)*length, dy=-Math.cos(angle)*length
    c.beginPath()
    c.moveTo(x,y)
    c.lineTo(x+dx,y+dy)
    c.strokeStyle = width>4 ? '#424126' : pick(['#315137','#495837','#506732'])
    c.lineWidth=width
    c.stroke()
    for(let i=0;i<24;i++) {
      const t=(i+1)/25, a=angle+(i%2 ? 1 : -1)*(.35+rand()*.61)
      const px=x+t*dx, py=y+t*dy
      if(width>4) branch(px,py,a,(1.15-t)*68+62,3)
      else {
        const r=(1-t)*19+rand()*12
        dab(c,pick(['#14382b','#254731','#304e2b','#426131']),px,py,6,r,a)
        for(let j=0;j<20;j++) {
          const off=rand()*r*1.3
          dab(c,pick(['#203c25','#436430','#597037','#81944c']),px+off*Math.sin(a)+rand()*12-6,py-off*Math.cos(a)+rand()*8-4,1.3,4+rand()*5,a+rand()-.5)
        }
      }
    }
  }
  branch(128,512,0,410,8)
  return texture(c)
}

export function grasses() {
  const c = canvas(512, 220)
  for (let i = 0; i < 290; i++) {
    const x = 56+rand()*400, h = (25 + rand()**2 * 165)*Math.sin(Math.PI*x/512)
    const blade = c.createLinearGradient(0,220,0,220-h)
    blade.addColorStop(0,'#1b281b')
    blade.addColorStop(.68,pick(['#416233','#8b983b','#587233','#3f642b','#bd9638']))
    blade.addColorStop(1,pick(['#aac453','#87a34b','#d9be62']))
    c.fillStyle = blade
    c.beginPath()
    c.moveTo(x,220)
    const tip = x+(rand()-.5)*140
    c.quadraticCurveTo(x,220-h*.69,tip,220-h)
    c.quadraticCurveTo(x+2,220-h*.69,x+2+rand()*4,220)
    c.fill()
    if (i%74===0) {
      dab(c,pick(['#f44009','#fcf6c3','#ffbb00']),tip,220-h,7,5)
      dab(c,'#742716',tip,221-h,2,2)
    }
  }
  return texture(c)
}
