const CAPI_ENDPOINT = '/api/track'

/** Teto de espera pelo cookie _fbp: depois disso o PageView vai sem ele. */
const FBP_TIMEOUT_MS = 5000
const FBP_POLL_MS = 100

type PixelExtra = Record<string, string | undefined>

declare global {
  interface Window {
    fbq?: (...args: unknown[]) => void
    _pvId?: string
    w3Meta?: {
      externalId: string
      fbp: () => string
      fbc: () => string
    }
  }
}

function getCookie(name: string): string {
  const match = document.cookie.match('(^|;)\\s*' + name + '\\s*=\\s*([^;]+)')
  return match ? (match.pop() ?? '') : ''
}

/** fbc: cookie do pixel → valor persistido da primeira visita → '' (sem clique de anúncio). */
function getFbc(): string {
  return window.w3Meta?.fbc() || getCookie('_fbc')
}

function sendToServer(payload: Record<string, unknown>): void {
  const json = JSON.stringify(payload)
  if (navigator.sendBeacon) {
    navigator.sendBeacon(CAPI_ENDPOINT, new Blob([json], { type: 'application/json' }))
    return
  }
  // keepalive garante o envio mesmo se a navegação começar (clique no CTA sai do site).
  fetch(CAPI_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: json,
    keepalive: true,
  }).catch(() => {})
}

/** Dispara o evento no pixel e na CAPI com o MESMO event_id — é o que faz a Meta deduplicar. */
export function capiTrack(eventName: string, extra?: PixelExtra): void {
  const eventId = `${eventName}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  window.fbq?.('track', eventName, {}, { eventID: eventId })
  sendToServer({
    event_name: eventName,
    event_id: eventId,
    event_source_url: location.href,
    external_id: window.w3Meta?.externalId,
    fbp: window.w3Meta?.fbp() || getCookie('_fbp'),
    fbc: getFbc(),
    ...extra,
  })
}

export function initTracking(): void {
  // PageView server-side reusando o event_id que o pixel gerou no index.html.
  // Espera o _fbp (o fbevents.js o grava depois do load) sem atrasar o pixel.
  let sent = false
  const sendPageView = (): void => {
    if (sent) return
    sent = true
    sendToServer({
      event_name: 'PageView',
      event_id: window._pvId,
      event_source_url: location.href,
      external_id: window.w3Meta?.externalId,
      fbp: window.w3Meta?.fbp() || getCookie('_fbp'),
      fbc: getFbc(),
    })
  }

  const deadline = Date.now() + FBP_TIMEOUT_MS
  const waitForFbp = (): void => {
    if (window.w3Meta?.fbp() || Date.now() >= deadline) {
      sendPageView()
      return
    }
    setTimeout(waitForFbp, FBP_POLL_MS)
  }
  waitForFbp()

  // Todos os CTAs são links de WhatsApp — o clique é o Lead. Listener delegado
  // cobre qualquer CTA novo sem precisar tocar em cada componente.
  document.addEventListener('click', (event) => {
    const target = event.target
    if (!(target instanceof Element)) return
    const link = target.closest('a[href*="api.whatsapp.com"], a[href*="wa.me"]')
    if (link) capiTrack('Lead')
  })
}
