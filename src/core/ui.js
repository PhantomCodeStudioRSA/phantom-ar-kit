// Branded loader, camera-permission errors and scan hint.
// Replaces XRExtras.Loading with Phantom Code branding driven by brand.js.

import './ui.css'
import {getBrand, applyBrandCss} from './brand.js'

const el = (tag, className, text) => {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text) node.textContent = text
  return node
}

let loader = null
let hint = null
let status = null

const logoNode = () => {
  const brand = getBrand()
  if (brand.logoUrl) {
    const img = el('img', 'pak-logo')
    img.src = brand.logoUrl
    img.alt = brand.name
    return img
  }
  return el('div', 'pak-logo-text', brand.name)
}

export const showLoader = () => {
  applyBrandCss()
  if (loader) return loader
  loader = el('div', 'pak-overlay')
  loader.append(logoNode(), el('div', 'pak-spinner'))
  document.body.append(loader)
  return loader
}

export const hideLoader = () => {
  if (!loader) return
  loader.classList.add('pak-hidden')
  const node = loader
  loader = null
  setTimeout(() => node.remove(), 500)
}

const ERROR_COPY = {
  DENY_CAMERA: ['Camera access needed', 'Allow camera access in your browser settings, then reload.'],
  NO_CAMERA: ['No camera found', 'Open this link on a phone with a camera.'],
  DEFAULT: ['Something went wrong', 'Reload the page to try again.'],
}

export const showError = (reason) => {
  hideLoader()
  const [title, body] = ERROR_COPY[reason] || ERROR_COPY.DEFAULT
  const box = el('div', 'pak-overlay pak-error')
  const retry = el('button', 'pak-btn', 'Reload')
  retry.onclick = () => window.location.reload()
  box.append(logoNode(), el('h2', '', title), el('p', '', body), retry)
  document.body.append(box)
}

export const showHint = (text = getBrand().scanHint) => {
  if (!hint) {
    hint = el('div', 'pak-hint pak-hidden')
    document.body.append(hint)
  }
  hint.textContent = text
  requestAnimationFrame(() => hint.classList.remove('pak-hidden'))
}

export const hideHint = () => {
  if (hint) hint.classList.add('pak-hidden')
}

// Small status chip near the top, e.g. while tracking models download, or if they fail.
export const showStatus = (text, {error = false} = {}) => {
  if (!status) {
    status = el('div', 'pak-status')
    document.body.append(status)
  }
  status.textContent = text
  status.classList.toggle('pak-status-error', error)
  status.classList.remove('pak-hidden')
}

export const hideStatus = () => {
  if (status) status.classList.add('pak-hidden')
}

// Pipeline module: loader until the camera runs, branded errors if it fails.
export const uiPipelineModule = ({hintText} = {}) => ({
  name: 'pak-ui',
  onBeforeRun: () => {
    showLoader()
  },
  onCameraStatusChange: ({status, reason}) => {
    if (status === 'failed') showError(reason)
  },
  onStart: () => {
    hideLoader()
    if (hintText !== false) showHint(hintText)
  },
  listeners: [
    {event: 'facecontroller.facefound', process: () => hideHint()},
  ],
  onException: (e) => {
    console.error('[phantom-ar-kit]', e)
    showError()
  },
})
