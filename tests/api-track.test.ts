import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash } from 'node:crypto'
import handler from '../api/track.ts'

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')

interface MockResponse {
  headers: Record<string, string>
  statusCode: number
  body: unknown
  setHeader: (key: string, value: string) => void
  status: (code: number) => MockResponse
  json: (body: unknown) => MockResponse
}

function mockRes(): MockResponse {
  const res: MockResponse = {
    headers: {},
    statusCode: 0,
    body: null,
    setHeader: (key, value) => {
      res.headers[key] = value
    },
    status: (code) => {
      res.statusCode = code
      return res
    },
    json: (body) => {
      res.body = body
      return res
    },
  }
  return res
}

function mockReq({
  body,
  headers = {},
  method = 'POST',
}: {
  body?: unknown
  headers?: Record<string, string | undefined>
  method?: string
}) {
  return { method, body, headers, socket: { remoteAddress: '10.0.0.9' } }
}

interface Call {
  url: string
  payload: {
    data: Array<{ event_name: string; event_id?: string; user_data: Record<string, unknown> }>
    access_token?: string
  }
}

async function run(req: ReturnType<typeof mockReq>) {
  const calls: Call[] = []
  const originalFetch = globalThis.fetch
  globalThis.fetch = (async (url: string, options: { body: string }) => {
    calls.push({ url, payload: JSON.parse(options.body) })
    return { ok: true, status: 200, text: async () => '' }
  }) as unknown as typeof fetch
  process.env.META_PIXEL_ID = '2132201073841264'
  process.env.META_ACCESS_TOKEN = 'test-token'
  try {
    const res = mockRes()
    await handler(req as never, res as never)
    return { res, calls }
  } finally {
    globalThis.fetch = originalFetch
    delete process.env.META_PIXEL_ID
    delete process.env.META_ACCESS_TOKEN
  }
}

test('envia identidade completa do visitante para a Meta', async () => {
  const { res, calls } = await run(
    mockReq({
      body: {
        event_name: 'Lead',
        event_id: 'Lead_1700000000000',
        event_source_url: 'https://w3trafegopago.com.br/',
        external_id: '  AAAA-BBBB-CCCC  ',
        fbp: 'fb.1.1700000000000.111',
        fbc: 'fb.1.1700000000000.222',
        em: 'Lead@Example.com ',
        ph: '(11) 99999-8888',
      },
      headers: {
        'x-forwarded-for': '189.1.2.3, 10.0.0.1',
        'user-agent': 'Mozilla/5.0 (Macintosh)',
      },
    })
  )

  assert.equal(res.statusCode, 200)
  assert.equal(calls.length, 1)

  const { user_data: userData, event_id: eventId } = calls[0].payload.data[0]
  assert.equal(userData.external_id, sha256('aaaa-bbbb-cccc'))
  assert.equal(userData.fbp, 'fb.1.1700000000000.111')
  assert.equal(userData.fbc, 'fb.1.1700000000000.222')
  assert.equal(userData.client_ip_address, '189.1.2.3')
  assert.equal(userData.client_user_agent, 'Mozilla/5.0 (Macintosh)')
  // O endpoint da W3 hasheia PII em array (contrato do Meta também aceita assim).
  assert.deepEqual(userData.em, [sha256('lead@example.com')])
  assert.deepEqual(userData.ph, [sha256('11999998888')])
  assert.equal(eventId, 'Lead_1700000000000')
  assert.equal(calls[0].payload.access_token, 'test-token')
})

test('cai para x-real-ip e depois para o socket quando não há x-forwarded-for', async () => {
  const real = await run(
    mockReq({ body: { event_name: 'PageView' }, headers: { 'x-real-ip': '203.0.113.7' } })
  )
  assert.equal(real.calls[0].payload.data[0].user_data.client_ip_address, '203.0.113.7')

  const socket = await run(mockReq({ body: { event_name: 'PageView' } }))
  assert.equal(socket.calls[0].payload.data[0].user_data.client_ip_address, '10.0.0.9')
})

test('omite fbp, fbc e external_id quando não vierem no body', async () => {
  const { calls } = await run(mockReq({ body: { event_name: 'PageView' } }))
  const userData = calls[0].payload.data[0].user_data
  assert.equal('fbp' in userData, false)
  assert.equal('fbc' in userData, false)
  assert.equal('external_id' in userData, false)
  assert.equal(userData.client_user_agent, undefined)
})

test('segue exigindo evento da allowlist', async () => {
  const { res, calls } = await run(mockReq({ body: { event_name: 'Purchase' } }))
  assert.equal(res.statusCode, 400)
  assert.equal(calls.length, 0)
})
