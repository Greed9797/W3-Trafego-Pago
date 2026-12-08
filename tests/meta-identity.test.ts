import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const source = html.match(/<script id="w3-meta-identity">([\s\S]*?)<\/script>/)?.[1]

if (!source) throw new Error('script w3-meta-identity não encontrado em index.html')

const BASE = 'https://w3trafegopago.com.br/'
const NOW = 1_790_000_000_000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

interface StorageStub {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

function storage(): StorageStub {
  const data = new Map<string, string>()
  return {
    getItem: (key) => (data.has(key) ? data.get(key)! : null),
    setItem: (key, value) => {
      data.set(key, String(value))
    },
    removeItem: (key) => {
      data.delete(key)
    },
  }
}

function visit(
  url: string,
  { local = storage(), session = storage(), cookie = '' }: { local?: StorageStub; session?: StorageStub; cookie?: string } = {}
) {
  const window: { location: { href: string }; w3Meta?: { externalId: string; fbp: () => string; fbc: () => string } } = {
    location: { href: url },
  }
  runInNewContext(source, {
    window,
    document: { cookie },
    localStorage: local,
    sessionStorage: session,
    Date: { now: () => NOW },
  })
  return window.w3Meta!
}

test('externalId é UUID v4 e estável entre visitas com o mesmo storage', () => {
  const local = storage()
  const first = visit(BASE, { local }).externalId
  const second = visit(BASE, { local }).externalId
  assert.match(first, UUID)
  assert.equal(second, first)
})

test('primeira visita com fbclid monta fbc a partir do clique', () => {
  const meta = visit(BASE + '?fbclid=ABC123')
  assert.equal(meta.fbc(), `fb.1.${NOW}.ABC123`)
  assert.equal(meta.fbp(), '')
})

test('visita seguinte sem fbclid reaproveita o fbc persistido', () => {
  const local = storage()
  const merge = visit(BASE + '?fbclid=ABC123', { local })
  assert.equal(merge.fbc(), `fb.1.${NOW}.ABC123`)
  assert.equal(visit(BASE, { local }).fbc(), `fb.1.${NOW}.ABC123`)
})

test('cookie _fbc tem prioridade sobre o valor persistido', () => {
  const local = storage()
  visit(BASE + '?fbclid=ABC123', { local }).fbc()
  const meta = visit(BASE, { local, cookie: '_fbc=fb.1.1.XYZ' })
  assert.equal(meta.fbc(), 'fb.1.1.XYZ')
})

test('fbp lê o cookie do documento', () => {
  assert.equal(visit(BASE, { cookie: '_fbp=fb.1.1700000000000.999' }).fbp(), 'fb.1.1700000000000.999')
  assert.equal(visit(BASE).fbp(), '')
})

test('localStorage bloqueado cai para sessionStorage e mantém o id', () => {
  const blocked: StorageStub = {
    getItem() {
      throw new Error('SecurityError')
    },
    setItem() {
      throw new Error('SecurityError')
    },
    removeItem() {
      throw new Error('SecurityError')
    },
  }
  const session = storage()
  const first = visit(BASE, { local: blocked, session }).externalId
  assert.match(first, UUID)
  assert.equal(visit(BASE, { local: blocked, session }).externalId, first)
})

test('storage totalmente bloqueado ainda gera id em memória', () => {
  const blocked: StorageStub = {
    getItem() {
      throw new Error('SecurityError')
    },
    setItem() {
      throw new Error('SecurityError')
    },
    removeItem() {
      throw new Error('SecurityError')
    },
  }
  const meta = visit(BASE, { local: blocked, session: blocked })
  assert.match(meta.externalId, UUID)
  assert.equal(meta.fbc(), '')
})
