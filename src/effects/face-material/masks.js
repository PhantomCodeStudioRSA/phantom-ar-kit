// Procedural masks drawn on 8th Wall's face texture layout (public/templates/face-template.png):
// a selfie (mirror) view with the forehead at the top. White = effect, black = skin.
// Coordinates below are fractions of the template (x right, y down), measured from the mesh.

import * as THREE from 'three'

export const FACE = {
  forehead: [0.5, 0.19], browMid: [0.5, 0.27],
  eyeL: [0.343, 0.38], eyeR: [0.657, 0.38],
  noseBridge: [0.5, 0.4], noseMid: [0.5, 0.44], noseTip: [0.5, 0.527], noseBase: [0.5, 0.6],
  nostrilL: [0.423, 0.586], nostrilR: [0.578, 0.586],
  upperLip: [0.5, 0.66], lips: [0.5, 0.692], lowerLip: [0.5, 0.725],
  cheekL: [0.277, 0.532], cheekR: [0.723, 0.532], chin: [0.5, 0.9],
}

const seeded = (seed) => () => {
  seed = (seed * 16807) % 2147483647
  return (seed - 1) / 2147483646
}

// Soft radial blob; overlapping blobs add up and the shader thresholds them into
// smooth metaball shapes.
const blob = (ctx, size, [x, y], rx, ry = rx, strength = 0.6) => {
  ctx.save()
  ctx.translate(x * size, y * size)
  ctx.scale(1, ry / rx)
  const r = rx * size
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r)
  g.addColorStop(0, `rgba(255,255,255,${strength})`)
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

// A chain of blobs along a path, for stripes and bands.
const stroke = (ctx, size, from, to, r0, r1, steps = 8, strength = 0.55) => {
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    blob(ctx, size, [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t], r0 + (r1 - r0) * t, undefined, strength)
  }
}

const SHAPES = {
  // VENENO: chrome band across both eyes, the nose bridge to the tip, upper and lower lip,
  // nostrils, and a few cheek drops.
  patches: (ctx, size, rand) => {
    const j = a => [a[0] + (rand() - 0.5) * 0.02, a[1] + (rand() - 0.5) * 0.02]
    stroke(ctx, size, [0.19, 0.4], [0.46, 0.41], 0.085, 0.07, 10)
    stroke(ctx, size, [0.54, 0.41], [0.81, 0.4], 0.07, 0.085, 10)
    blob(ctx, size, FACE.eyeL, 0.1, 0.065, 0.5)
    blob(ctx, size, FACE.eyeR, 0.1, 0.065, 0.5)
    blob(ctx, size, j([0.3, 0.48]), 0.07, 0.04)
    blob(ctx, size, j([0.69, 0.47]), 0.06, 0.035)
    stroke(ctx, size, [0.5, 0.33], FACE.noseTip, 0.045, 0.055, 10, 0.6)
    blob(ctx, size, FACE.nostrilL, 0.035)
    blob(ctx, size, FACE.nostrilR, 0.035)
    stroke(ctx, size, [0.41, 0.655], [0.59, 0.655], 0.035, 0.035, 8, 0.7)
    stroke(ctx, size, [0.42, 0.728], [0.6, 0.725], 0.04, 0.045, 8, 0.7)
    blob(ctx, size, j([0.62, 0.6]), 0.03)
    blob(ctx, size, j([0.36, 0.62]), 0.025)
    blob(ctx, size, j([0.55, 0.8]), 0.03)
  },
  // Mirror melt: one irregular liquid-mirror hole over the eyes and nose bridge,
  // bigger on one side.
  melt: (ctx, size, rand) => {
    for (let i = 0; i < 18; i++) {
      const x = 0.26 + rand() * 0.48
      const y = 0.27 + rand() * 0.28
      blob(ctx, size, [x, y], 0.06 + rand() * 0.07, 0.05 + rand() * 0.06, 0.55)
    }
    stroke(ctx, size, [0.2, 0.38], [0.45, 0.42], 0.08, 0.07, 8)
    stroke(ctx, size, [0.55, 0.42], [0.8, 0.38], 0.07, 0.06, 8)
    blob(ctx, size, [0.5, 0.52], 0.07, 0.06)
    blob(ctx, size, [0.42, 0.5], 0.06, 0.05)
  },
}

export const proceduralMask = (kind, seed = 1, size = 512) => {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, size, size)
  ctx.globalCompositeOperation = 'lighter'
  SHAPES[kind](ctx, size, seeded(seed * 9973 + 1))
  // Template layout has the forehead at the top, so the default flipY = true is correct.
  return new THREE.CanvasTexture(canvas)
}

export const loadMask = async (mask, seed) => {
  if (!mask) return null
  if (SHAPES[mask]) return proceduralMask(mask, seed)
  return new THREE.TextureLoader().loadAsync(mask)
}

export const MASK_SHAPES = Object.keys(SHAPES)
