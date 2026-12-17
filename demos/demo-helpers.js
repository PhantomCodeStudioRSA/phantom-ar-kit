// Shared bits for the demo pages: an option bar and a ?debug tuning panel for phone testing.

import GUI from 'three/examples/jsm/libs/lil-gui.module.min.js'

export const isDebug = new URLSearchParams(location.search).has('debug')

// Row of pill buttons at the top of the screen, e.g. to switch presets.
export const optionBar = (options, onPick, initial = options[0]) => {
  const bar = document.createElement('div')
  Object.assign(bar.style, {
    position: 'fixed', top: 'calc(16px + env(safe-area-inset-top))', left: '0', right: '0', zIndex: 45,
    display: 'flex', gap: '8px', justifyContent: 'center', flexWrap: 'wrap', padding: '0 12px',
  })
  const buttons = options.map((name) => {
    const b = document.createElement('button')
    b.textContent = name
    Object.assign(b.style, {
      border: 0, borderRadius: '999px', padding: '8px 14px', font: '600 13px system-ui',
      color: '#fff', background: 'rgba(0,0,0,0.45)', backdropFilter: 'blur(8px)',
    })
    b.onclick = () => {
      buttons.forEach((x) => { x.style.background = 'rgba(0,0,0,0.45)' })
      b.style.background = 'var(--pak-primary)'
      onPick(name)
    }
    if (name === initial) b.style.background = 'var(--pak-primary)'
    bar.append(b)
    return b
  })
  document.body.append(bar)
  return bar
}

// Adds a lil-gui panel when the page is opened with ?debug. `params` is
// {name: [min, max, step]} for numbers, or {name: 'color'} for colours.
export const debugPanel = (title, values, params, onChange) => {
  if (!isDebug) return null
  const gui = new GUI({title})
  const state = {...values}
  Object.entries(params).forEach(([key, spec]) => {
    const ctrl = spec === 'color'
      ? gui.addColor(state, key)
      : typeof state[key] === 'boolean'
        ? gui.add(state, key)
        : gui.add(state, key, ...spec)
    ctrl.onChange(v => onChange({[key]: v}))
  })
  gui.add({copy: () => navigator.clipboard.writeText(JSON.stringify(state, null, 2))}, 'copy').name('Copy settings')
  return gui
}
