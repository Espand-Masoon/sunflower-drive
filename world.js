export const roadX = s => 10 * (1 - Math.cos(s / 32)) + 6 * (Math.cos(s / 18) - 1)
export const roadS = x => 64 + 9 * Math.sin(x / 28) + 4 * Math.sin(x / 15)

export function roadDistance(x,s) {
  const dx = x - roadX(s), ds = s - roadS(x)
  return Math.min(Math.abs(dx - 192*Math.round(dx/192)), Math.abs(ds - 160*Math.round(ds/160)))
}

export function height(x,s) {
  const hills = 4.5*Math.sin(x/42)*Math.sin(s/49) + 2.4*(1-Math.cos(x/27))
  const rough = Math.min(1,Math.max(0,(roadDistance(x,s)-3.4)/3))
  return hills + 1.8*(1-Math.cos(s/43)) + .6*Math.sin(s/17)
    + rough*(.13*Math.sin(x*.72+s*.36)+.09*Math.sin(s*.9-x*.25))
}
