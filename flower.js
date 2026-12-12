import * as T from 'three'

export function flowerGeometry() {
  const positions = [], colors = [], indices = [], veins = []
  const tint = new T.Color()
  function point(x,y,z,color,u=0,v=0) {
    positions.push(x,y,z)
    veins.push(u,v)
    colors.push(...tint.set(color).toArray())
    return positions.length / 3 - 1
  }
  function join(a,b,count) {
    for (let i=0;i<count;i++) {
      const j = (i+1)%count
      indices.push(a+i,b+i,b+j,a+i,b+j,a+j)
    }
  }

  // The stalk bows away from the heavy head, then curls into its base.
  const tau = Math.PI*2
  let stalk
  for (let i=0;i<=8;i++) {
    const t = i/8, r = .022-.009*t
    const x = .044*Math.sin(t*tau), y = t*1.47, z = .065*t**9
    const ring = positions.length/3
    for (let j=0;j<6;j++) {
      const a = j*tau/6
      point(x+r*Math.cos(a),y,z+r*Math.sin(a),j%2 ? 0x7d992b : 0x57791c)
    }
    if (i) join(stalk,ring,6)
    stalk = ring
    if (i===0 || i===8) continue

    const a = i*2.4, size = 1.15-.55*t
    const leaf = (d,w,h,color) => point(
      x+size*(Math.cos(a)*d-Math.sin(a)*w),y+size*h,
      z+size*(Math.sin(a)*d+Math.cos(a)*w),color,d,w)
    const root = leaf(0,0,0,0x44611a)
    const base = leaf(.12,0,.067,0x839d2c)
    const vein = leaf(.26,0,.065,0x9cae33)
    const tip = leaf(.456,0,-.116,0x557820)
    for (const sign of [-1,1]) {
      const neck = leaf(.09,.014*sign,.044,0x456b18)
      const lobe = leaf(.106,.092*sign,.018,0x244e1e)
      const edge = leaf(.253,.119*sign,-.023,0x407924)
      const taper = leaf(.37,.067*sign,-.069,0x35651a)
      const faces = [root,base,neck,neck,base,lobe,lobe,base,vein,lobe,vein,edge,edge,vein,taper,taper,vein,tip]
      indices.push(...(sign>0 ? faces.reverse() : faces))
    }
  }

  // Local head coordinates keep all the rays and the seed dome on one tilted axis.
  const tilt = .24, c = Math.cos(tilt), s = Math.sin(tilt)
  function head(angle,r,w,d,color) {
    const up = Math.sin(angle)*r+Math.cos(angle)*w
    return point(Math.cos(angle)*r-Math.sin(angle)*w,1.48+c*up+s*d,.117-s*up+c*d,color,-r,w)
  }
  const center = head(0,0,0,.057,0x492010)
  let last
  for (const [radius,depth,dark,light] of [
    [.077,.049,0x361517,0x6f3114], [.119,.036,0x662810,0x924208],
    [.15,.016,0xb14b09,0xff950b], [.138,-.023,0x426317,0x89a626]
  ]) {
    const ring = positions.length/3
    for (let i=0;i<24;i++) {
      head(tau*i/24,radius,0,depth,i%2 ? dark : light)
      if (!last) indices.push(center,ring+i,ring+(i+1)%24)
    }
    if (last) join(last,ring,24)
    last = ring
  }
  const back = head(0,0,0,-.064,0x345421)
  for (let i=0;i<24;i++) {
    indices.push(back,last+(i+1)%24,last+i)
    const a = tau*i/24
    const tip = head(a+.045,.19,0,-.05,0x548321)
    indices.push(last+i,tip,last+(i+1)%24)
  }
  for (let i=0;i<80;i++) {
    const a = i*2.4, r = .127*Math.sqrt((i+.5)/80)
    const z = .059-1.74*r*r
    indices.push(head(a,r-.008,-.006,z,0x462113),
      head(a,r+.008,0,z,0x592516),head(a,r-.006,.007,z+.005,r>.09 ? 0xffb52c : 0xb25b13))
  }

  for (let i=0;i<40;i++) {
    const a = i*tau/40+.019*Math.sin(i*7)
    const d = (i%2 ? .009 : -.035)+.016*Math.sin(i*2.4)
    const r = .309+.018*Math.sin(i*3.7)
    const ray = (l,w,z,color) => head(a,l,w,z,color)
    const root = ray(.118,0,-.004,0xff7705)
    const fold = ray(.211,0,d-.012,0xffb307)
    const end = ray(.273,.008,d+.006,0xffd219)
    const tip = ray(r,.012*Math.cos(i),d+.023*Math.sin(i),0xffed57)
    for (const sign of [-1,1]) {
      const wide = ray(.198,.036*sign,d+.008,i%2 ? 0xffd516 : 0xfa9b01)
      const narrow = ray(.267,.027*sign+.006,d+.013,i%2 ? 0xffed51 : 0xffc509)
      const faces = [root,fold,wide,wide,fold,narrow,fold,end,narrow,narrow,end,tip]
      indices.push(...(sign<0 ? faces.reverse() : faces))
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setIndex(indices)
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  geometry.setAttribute('veins',new T.Float32BufferAttribute(veins,2))
  const heights = positions.filter((_,i)=>i%3===1)
  const top = Math.max(...heights)
  geometry.setAttribute('bend',new T.Float32BufferAttribute(heights.map(y=>y/top),1))
  geometry.computeVertexNormals()
  return geometry
}
