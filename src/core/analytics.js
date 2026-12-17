// Lightweight event tracking for campaign reporting.
// Sends to GA4 (if gtag is on the page), to your own endpoint via sendBeacon, or both.
//
//   initAnalytics({experience: 'lacoste-tryon', endpoint: 'https://example.com/collect'})
//   track('effect_triggered', {effect: 'ripple'})

const state = {
  experience: 'unnamed',
  endpoint: null,
  sessionId: Math.random().toString(36).slice(2, 10),
  startedAt: performance.now(),
  debug: false,
  sentEnd: false,
}

export const initAnalytics = ({experience, endpoint = null, debug = false} = {}) => {
  if (experience) state.experience = experience
  state.endpoint = endpoint
  state.debug = debug
  state.startedAt = performance.now()

  // Session length is reported once, when the page is hidden or closed.
  const end = () => {
    if (state.sentEnd) return
    state.sentEnd = true
    track('session_end', {seconds: Math.round((performance.now() - state.startedAt) / 1000)})
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') end()
  })
  window.addEventListener('pagehide', end)

  track('session_start', {
    ua: navigator.userAgent,
    lang: navigator.language,
    referrer: document.referrer || null,
  })
}

export const track = (event, params = {}) => {
  const payload = {
    event,
    experience: state.experience,
    session: state.sessionId,
    t: Math.round(performance.now() - state.startedAt),
    ...params,
  }

  if (state.debug) console.log('[analytics]', payload)

  if (typeof window.gtag === 'function') {
    window.gtag('event', event, {experience: state.experience, ...params})
  }

  if (state.endpoint) {
    const body = JSON.stringify(payload)
    if (!(navigator.sendBeacon && navigator.sendBeacon(state.endpoint, body))) {
      fetch(state.endpoint, {method: 'POST', body, keepalive: true}).catch(() => {})
    }
  }
}

// Pipeline module: reports camera start, permission failures and tracking events.
export const analyticsPipelineModule = () => {
  const seen = new Set()
  const once = (key, event, params) => {
    if (seen.has(key)) return
    seen.add(key)
    track(event, params)
  }
  return {
    name: 'pak-analytics',
    onStart: () => track('camera_started'),
    onCameraStatusChange: ({status, reason}) => {
      if (status === 'failed') track('camera_failed', {reason})
    },
    listeners: [
      {event: 'facecontroller.facefound', process: () => once('face', 'face_found')},
      {event: 'reality.imagefound', process: ({detail}) => track('target_found', {target: detail.name})},
      {event: 'reality.imagelost', process: ({detail}) => track('target_lost', {target: detail.name})},
    ],
  }
}
