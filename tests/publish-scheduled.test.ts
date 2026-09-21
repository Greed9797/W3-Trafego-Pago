import assert from "node:assert/strict"
import test from "node:test"
import { handlePublishScheduled } from "../api/cron/publish-scheduled.ts"

type ResponseStub = {
  statusCode: number
  body: unknown
  status: (code: number) => ResponseStub
  json: (body: unknown) => ResponseStub
}

function responseStub(): ResponseStub {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code
      return this
    },
    json(body) {
      this.body = body
      return this
    },
  }
}

const env = {
  cronSecret: "cron-secret",
  supabaseUrl: "https://project.supabase.co",
  supabaseServiceRoleKey: "service-role",
}

test("cron de publicação rejeita pedido sem Bearer", async () => {
  const originalFetch = globalThis.fetch
  let called = false
  globalThis.fetch = async () => {
    called = true
    throw new Error("fetch should not run")
  }

  try {
    const res = responseStub()
    await handlePublishScheduled({ method: "GET", headers: {} }, res as never, env)
    assert.equal(res.statusCode, 401)
    assert.deepEqual(res.body, { error: "unauthorized" })
    assert.equal(called, false)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test("cron de publicação exige banco configurado", async () => {
  const res = responseStub()
  await handlePublishScheduled(
    { method: "GET", headers: { authorization: "Bearer cron-secret" } },
    res as never,
    { cronSecret: "cron-secret" },
  )
  assert.equal(res.statusCode, 503)
  assert.deepEqual(res.body, { error: "autoblog_not_configured" })
})

test("cron publica só o que já venceu e usa a data agendada", async () => {
  const originalFetch = globalThis.fetch
  const calls: Array<{ url: string; method: string; body: string }> = []
  globalThis.fetch = async (input, init) => {
    const url = String(input)
    calls.push({ url, method: String(init?.method ?? "GET"), body: String(init?.body ?? "") })
    if (String(init?.method ?? "GET").toUpperCase() === "PATCH") {
      return new Response("[]", { status: 200 })
    }
    return new Response(JSON.stringify([
      { id: "11111111-1111-4111-8111-111111111111", scheduled_for: "2026-09-17T14:00:00.000Z" },
    ]), { status: 200 })
  }

  try {
    const res = responseStub()
    await handlePublishScheduled(
      { method: "GET", headers: { authorization: "Bearer cron-secret" } },
      res as never,
      env,
      new Date("2026-09-21T18:00:00.000Z"),
    )
    assert.equal(res.statusCode, 200)
    assert.equal((res.body as { published: number }).published, 1)
    assert.match(calls[0].url, /scheduled_for=lte\.2026-09-21T18%3A00%3A00.000Z/)
    assert.equal(calls[1].method, "PATCH")
    assert.match(calls[1].body, /"published_at":"2026-09-17T14:00:00.000Z"/)
    assert.match(calls[1].body, /"status":"published"/)
  } finally {
    globalThis.fetch = originalFetch
  }
})
