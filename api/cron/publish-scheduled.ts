import type { VercelRequest, VercelResponse } from "@vercel/node"
import {
  getAutoblogSettings,
  getSupabaseConfig,
  hasBearerToken,
  supabaseRequest,
  type AutoblogEnvironment,
} from "../_lib/autoblog.js"

type DuePost = {
  id: string
  scheduled_for: string
}

function sendJson(res: VercelResponse, status: number, body: unknown) {
  return res.status(status).json(body)
}

export async function handlePublishScheduled(
  req: Pick<VercelRequest, "method" | "headers">,
  res: VercelResponse,
  env: AutoblogEnvironment = process.env,
  now = new Date(),
) {
  if (req.method !== "GET" && req.method !== "POST") return sendJson(res, 405, { error: "method_not_allowed" })

  const settings = getAutoblogSettings(env)
  if (!hasBearerToken(req.headers, settings.cronSecret)) return sendJson(res, 401, { error: "unauthorized" })

  const config = getSupabaseConfig(settings)
  if (!config) return sendJson(res, 503, { error: "autoblog_not_configured" })

  const asOf = now.toISOString()
  try {
    const rows = await supabaseRequest<DuePost[]>(
      config,
      `blog_posts?status=eq.scheduled&scheduled_for=not.is.null&scheduled_for=lte.${encodeURIComponent(asOf)}&select=id,scheduled_for&order=scheduled_for.asc&limit=100`,
    )
    const due = Array.isArray(rows) ? rows : []

    let published = 0
    for (const post of due) {
      await supabaseRequest(config, `blog_posts?id=eq.${encodeURIComponent(post.id)}&status=eq.scheduled`, {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({
          status: "published",
          published_at: post.scheduled_for,
          updated_at: asOf,
        }),
      })
      published += 1
    }

    return sendJson(res, 200, { published, asOf })
  } catch {
    return sendJson(res, 502, { error: "publish_scheduled_failed" })
  }
}

export default function handler(req: VercelRequest, res: VercelResponse) {
  return handlePublishScheduled(req, res, process.env)
}
