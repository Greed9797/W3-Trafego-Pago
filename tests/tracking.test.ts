import assert from 'node:assert/strict'
import test from 'node:test'
import { capiTrack, initTracking } from '../src/lib/tracking.ts'

type Sent = Record<string, unknown>

interface Setup {
  sent: Sent[]
  fbq: Array<{ args: unknown[] }>
  setFbp: (value: string) => void
  restore: () => void
}

function setup({ fbp = '', fbc = '' }: { fbp?: string; fbc?: string } = {}): Setup {
  const sent: Sent[] = []
  const fbq: Array<{ args: unknown[] }> = []
  const originalFetch = globalThis.fetch
  const originalWindow = (globalThis as Record<string, unknown>).window
  const originalDocument = (globalThis as Record<string, unknown>).document
  const originalLocation = (globalThis as Record<string, unknown>).location

  globalThis.fetch = (async (_url: string, options: { body: string }) => {
    sent.push(JSON.parse(options.body) as Sent)
    return { ok: true, status: 200 }
  }) as unknown as typeof fetch

  let currentFbp = fbp
  ;(globalThis as Record<string, unknown>).window = {
    _pvId: 'PageView_1',
    fbq: (...args: unknown[]) => fbq.push({ args }),
    w3Meta: {
      externalId: 'uuid-test',
      fbp: () => currentFbp,
      fbc: () => fbc,
    },
  }
  ;(globalThis as Record<string, unknown>).document = { cookie: '', addEventListener: () => {} }
  ;(globalThis as Record<string, unknown>).location = { href: 'https://w3trafegopago.com.br/' }

  return {
    sent,
    fbq,
    setFbp: (value) => {
      currentFbp = value
    },
    restore: () => {
      globalThis.fetch = originalFetch
      ;(globalThis as Record<string, unknown>).window = originalWindow
      ;(globalThis as Record<string, unknown>).document = originalDocument
      ;(globalThis as Record<string, unknown>).location = originalLocation
    },
  }
}

test('PageView server-side sai na hora quando o _fbp já está no cookie', () => {
  const env = setup({ fbp: 'fb.1.1.111', fbc: 'fb.1.2.222' })
  try {
    initTracking()
    assert.equal(env.sent.length, 1)
    assert.deepEqual(env.sent[0], {
      event_name: 'PageView',
      event_id: 'PageView_1',
      event_source_url: 'https://w3trafegopago.com.br/',
      external_id: 'uuid-test',
      fbp: 'fb.1.1.111',
      fbc: 'fb.1.2.222',
    })
  } finally {
    env.restore()
  }
})

test('PageView espera o _fbp e envia uma única vez', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const env = setup()
  try {
    initTracking()
    assert.equal(env.sent.length, 0)

    t.mock.timers.tick(100)
    env.setFbp('fb.1.1700000000000.999')
    t.mock.timers.tick(100)

    assert.equal(env.sent.length, 1)
    assert.equal(env.sent[0].fbp, 'fb.1.1700000000000.999')
    assert.equal(env.sent[0].event_id, 'PageView_1')

    t.mock.timers.tick(60_000)
    assert.equal(env.sent.length, 1)
  } finally {
    env.restore()
  }
})

test('PageView desiste após 5s sem _fbp e ainda assim envia', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const env = setup()
  try {
    initTracking()
    t.mock.timers.tick(4_900)
    assert.equal(env.sent.length, 0)

    t.mock.timers.tick(100)
    assert.equal(env.sent.length, 1)
    assert.equal(env.sent[0].fbp, '')
    assert.equal(env.sent[0].external_id, 'uuid-test')
  } finally {
    env.restore()
  }
})

test('Lead usa o mesmo event_id no pixel e na CAPI', () => {
  const env = setup({ fbp: 'fb.1.1.111', fbc: 'fb.1.2.222' })
  try {
    capiTrack('Lead', { em: 'lead@example.com' })
    assert.equal(env.fbq.length, 1)
    assert.equal(env.sent.length, 1)
    assert.equal(env.fbq[0].args[1], 'Lead')

    const pixelEventId = (env.fbq[0].args[3] as { eventID: string }).eventID
    assert.equal(env.sent[0].event_id, pixelEventId)
    assert.equal(env.sent[0].external_id, 'uuid-test')
    assert.equal(env.sent[0].em, 'lead@example.com')
  } finally {
    env.restore()
  }
})
