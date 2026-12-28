import assert from 'node:assert/strict'
import test from 'node:test'
import handler from '../api/lead.ts'

const VALID = {
  fullName: ' Maria Silva ',
  email: 'Maria_Silva@Example.com',
  whatsapp: '(47) 99999-8888',
  store: 'minhaloja.com.br',
  revenue: '20k-50k',
  platform: 'nenhum',
}
const SITE = { host: 'w3trafegopago.com.br', origin: 'https://w3trafegopago.com.br' }

interface Options {
  body?: unknown
  headers?: Record<string, string>
  method?: string
  secret?: string
  upstream?: () => { ok: boolean; status: number }
}

async function run({
  body = VALID,
  headers = SITE,
  method = 'POST',
  secret = 'segredo-teste',
  upstream = () => ({ ok: true, status: 200 }),
}: Options = {}) {
  const calls: Array<{ url: string; headers: Record<string, string>; body: Record<string, string>; redirect: string }> = []
  const res = {
    statusCode: 0,
    setHeader: () => {},
    status(code: number) {
      res.statusCode = code
      return res
    },
    json: () => res,
  }
  const originalFetch = globalThis.fetch
  const originalError = console.error
  console.error = () => {}
  globalThis.fetch = (async (
    url: string,
    init: { headers: Record<string, string>; body: URLSearchParams; redirect: string }
  ) => {
    calls.push({ url, headers: init.headers, body: Object.fromEntries(init.body), redirect: init.redirect })
    return upstream()
  }) as unknown as typeof fetch
  if (secret) process.env.N8N_LEAD_WEBHOOK_SECRET = secret
  try {
    await handler({ method, headers, body } as never, res as never)
    return { status: res.statusCode, calls }
  } finally {
    globalThis.fetch = originalFetch
    console.error = originalError
    delete process.env.N8N_LEAD_WEBHOOK_SECRET
  }
}

test('lead válido chega ao n8n com o segredo e no formato do CRM', async () => {
  const { status, calls } = await run()
  assert.equal(status, 200)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].headers['x-webhook-secret'], 'segredo-teste')
  assert.equal(calls[0].redirect, 'error')
  assert.deepEqual(calls[0].body, {
    nome: 'Maria Silva',
    telefone: '+5547999998888',
    site: 'https://minhaloja.com.br',
    faturamento: 'r$20_mil_a_r$50_mil_ao_mês',
    faturamento_faixa: '20k-50k',
    email: 'maria_silva@example.com',
    plataforma: 'nenhum',
    origem: 'Landing W3 Tráfego Pago',
  })
})

test('site escrito de qualquer jeito não derruba lead real', async () => {
  const { status, calls } = await run({ body: { ...VALID, store: 'tenho nao' } })
  assert.equal(status, 200)
  assert.equal(calls[0].body.site, 'https://tenho nao')

  const longo = `https://loja.com.br/p?utm=${'x'.repeat(900)}`
  assert.equal((await run({ body: { ...VALID, store: longo } })).calls[0].body.site, longo)
})

test('chaves desconhecidas não são repassadas', async () => {
  const body = JSON.parse(
    JSON.stringify(VALID).replace('{', '{"__proto__":{"x":1},"origem":"PENTEST","extra":"1",')
  )
  const { calls } = await run({ body })
  assert.equal(calls[0].body.origem, 'Landing W3 Tráfego Pago')
  assert.equal('extra' in calls[0].body, false)
})

test('dados inválidos param antes do n8n', async () => {
  const invalid: unknown[] = [
    null,
    'texto',
    { nome: 'TESTE PENTEST NAO CONTATAR', origem: 'PENTEST-AUDITORIA' },
    { ...VALID, fullName: 'ab' },
    { ...VALID, fullName: 'a'.repeat(201) },
    { ...VALID, fullName: { toString: 'x' } },
    { ...VALID, email: 'sem-arroba' },
    { ...VALID, whatsapp: '99999' },
    { ...VALID, store: '' },
    { ...VALID, revenue: 'constructor' },
    { ...VALID, platform: '__proto__' },
  ]
  for (const body of invalid) {
    const { status, calls } = await run({ body })
    assert.equal(status, 400, JSON.stringify(body))
    assert.equal(calls.length, 0)
  }
})

test('envio de fora da página é recusado', async () => {
  for (const headers of [
    { host: SITE.host },
    { host: SITE.host, origin: 'https://outro.com' },
    { host: SITE.host, origin: 'null' },
  ]) {
    const { status, calls } = await run({ headers: headers as Record<string, string> })
    assert.equal(status, 403)
    assert.equal(calls.length, 0)
  }
})

test('método errado, segredo ausente e falha do n8n não viram sucesso', async () => {
  assert.equal((await run({ method: 'GET' })).status, 405)
  const semSegredo = await run({ secret: '' })
  assert.equal(semSegredo.status, 500)
  assert.equal(semSegredo.calls.length, 0)
  assert.equal((await run({ upstream: () => ({ ok: false, status: 403 }) })).status, 502)
  const caiu = await run({
    upstream: () => {
      throw new Error('timeout')
    },
  })
  assert.equal(caiu.status, 502)
})
