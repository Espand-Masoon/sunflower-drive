// Smooth, warm 4-cylinder engine synthesizer using a custom Fourier PeriodicWave.
export function createEngineSound(ctx, noiseBuffer, destination) {
  const master = ctx.createGain()
  master.gain.value = 0.22
  master.connect(destination)

  // Soft combustion saturation for organic exhaust warmth.
  const curve = new Float32Array(256)
  for (let i = 0; i < 256; i++) {
    curve[i] = Math.tanh(1.6 * ((i / 127.5) - 1))
  }
  const shaper = ctx.createWaveShaper()
  shaper.curve = curve

  const muffler = ctx.createBiquadFilter()
  muffler.type = 'lowpass'
  muffler.frequency.value = 155
  muffler.Q.value = 1.9
  shaper.connect(muffler).connect(master)

  // Custom 4-stroke inline-4 harmonic spectrum (crankshaft 1x..8x, zero harsh high harmonics).
  const real = new Float32Array([0, 0.28, 0.92, 0.20, 0.45, 0.10, 0.16, 0.04, 0.07])
  const imag = new Float32Array([0, 0.14, 0.38, -0.12, 0.26, 0.06, -0.08, 0.02, 0.03])
  const wave = ctx.createPeriodicWave(real, imag)

  const oscA = ctx.createOscillator()
  oscA.setPeriodicWave(wave)
  const gainA = ctx.createGain()
  gainA.gain.value = 0.52
  oscA.connect(gainA).connect(shaper)

  const oscB = ctx.createOscillator()
  oscB.setPeriodicWave(wave)
  const gainB = ctx.createGain()
  gainB.gain.value = 0.34
  oscB.connect(gainB).connect(shaper)

  const oscSub = ctx.createOscillator()
  oscSub.type = 'triangle'
  const gainSub = ctx.createGain()
  gainSub.gain.value = 0.36
  oscSub.connect(gainSub).connect(shaper)

  // Soft low-frequency tire/road rolling rumble when moving (no harsh high hiss).
  const roadSrc = ctx.createBufferSource()
  roadSrc.buffer = noiseBuffer
  roadSrc.loop = true
  const roadFilter = ctx.createBiquadFilter()
  roadFilter.type = 'lowpass'
  roadFilter.frequency.value = 140
  roadFilter.Q.value = 0.8
  const roadGain = ctx.createGain()
  roadGain.gain.value = 0
  roadSrc.connect(roadFilter).connect(roadGain).connect(master)

  // Subtle reverse-gear whine when backing up.
  const revOsc = ctx.createOscillator()
  revOsc.type = 'sine'
  const revGain = ctx.createGain()
  revGain.gain.value = 0
  revOsc.connect(revGain).connect(master)

  for (const node of [oscA, oscB, oscSub, roadSrc, revOsc]) node.start()

  // 5-speed gearbox [upKmh, downKmh, rpmPerKmh]
  const gears = [
    [32, 0, 125],
    [62, 22, 72],
    [94, 46, 48],
    [126, 76, 35],
    [999, 104, 28]
  ]
  let gear = 0
  let rpm = 820
  let load = 0

  function update(speed, acceleration, dt) {
    const kmh = Math.abs(speed) * 3.6
    const reversing = speed < -0.15

    if (reversing) {
      gear = 0
    } else {
      while (gear < gears.length - 1 && kmh > gears[gear][0]) gear++
      while (gear > 0 && kmh < gears[gear][1]) gear--
    }

    const ratio = reversing ? 130 : gears[gear][2]
    const targetRpm = Math.min(5600, Math.max(820, 820 + kmh * ratio * 0.85))
    const targetLoad = Math.max(0, Math.min(1, (acceleration + 1.0) / 6.0))
    const rate = targetRpm > rpm ? 9.5 : 5.0
    rpm += (targetRpm - rpm) * (1 - Math.exp(-rate * dt))
    load += (targetLoad - load) * (1 - Math.exp(-7 * dt))

    const t = ctx.currentTime
    const fCrank = rpm / 60
    oscA.frequency.setTargetAtTime(fCrank, t, 0.035)
    oscB.frequency.setTargetAtTime(fCrank * 1.006, t, 0.035)
    oscSub.frequency.setTargetAtTime(fCrank * 2, t, 0.035)

    const rpmNorm = (rpm - 820) / 4780
    muffler.frequency.setTargetAtTime(145 + rpmNorm * 230 + load * 110, t, 0.06)
    roadFilter.frequency.setTargetAtTime(135 + Math.min(1, kmh / 110) * 85, t, 0.08)
    roadGain.gain.setTargetAtTime(0.045 * Math.min(1, kmh / 45), t, 0.08)
    master.gain.setTargetAtTime(0.20 + 0.07 * load + 0.05 * rpmNorm, t, 0.06)

    if (reversing) {
      revOsc.frequency.setTargetAtTime(220 + kmh * 28, t, 0.04)
      revGain.gain.setTargetAtTime(0.032 * Math.min(1, kmh / 8), t, 0.05)
    } else {
      revGain.gain.setTargetAtTime(0, t, 0.05)
    }
  }

  return { update }
}
