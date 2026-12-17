import {Color, LinearSRGBColorSpace} from 'three'

// Brand settings shared by every component. Override per client with setBrand({...}).
// Effects read colours from here, so one call re-skins a whole experience.

const DEFAULT_BRAND = {
  name: 'Phantom Code',
  logoUrl: '',               // Optional image for the loader. Falls back to `name` as text.
  watermark: 'enterphantomcode.com',
  colors: {
    primary: '#7b5cff',
    accent: '#22d3ee',
    background: '#0b0b12',
    text: '#ffffff',
  },
  // Palette used by colour-driven effects (liquid smear edges, ripple tint, etc.).
  palette: ['#0a2a8f', '#1f6bff', '#3fd2ff', '#e8f6ff'],
  fontFamily: '"Inter", system-ui, -apple-system, sans-serif',
  scanHint: 'Point your camera to begin',
}

let brand = structuredClone(DEFAULT_BRAND)

export const getBrand = () => brand

export const setBrand = (overrides = {}) => {
  brand = {
    ...brand,
    ...overrides,
    colors: {...brand.colors, ...(overrides.colors || {})},
    palette: overrides.palette || brand.palette,
  }
  applyBrandCss()
  return brand
}

// Exposes brand colours as CSS variables for the UI layer.
export const applyBrandCss = () => {
  const root = document.documentElement.style
  root.setProperty('--pak-primary', brand.colors.primary)
  root.setProperty('--pak-accent', brand.colors.accent)
  root.setProperty('--pak-bg', brand.colors.background)
  root.setProperty('--pak-text', brand.colors.text)
  root.setProperty('--pak-font', brand.fontFamily)
}

// Hex string -> [r, g, b] in 0..1, for shader uniforms.
export const hexToRgb = (hex) => {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

// THREE.Color holding the hex value as-is (no sRGB -> linear conversion). Use it for colours in
// full-screen camera shaders, which work directly in the camera's sRGB values.
export const rawColor = hex => new Color().setStyle(hex, LinearSRGBColorSpace)
