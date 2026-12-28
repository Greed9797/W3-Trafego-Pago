import type { VercelRequest, VercelResponse } from '@vercel/node'

// O webhook exige o segredo no cabeçalho; por isso o envio sai daqui e não do navegador.
const N8N_WEBHOOK_URL = 'https://ia-n8n.nwwqtc.easypanel.host/webhook/trafego-pago'

// O CRM recebe leads do Meta Lead Ads com as faixas em minúsculo e underscore.
// As faixas da landing são mais estreitas que as do CRM, então cada uma cai no
// balde do CRM que contém o seu ponto médio. `faturamento_faixa` leva o slug exato do form.
const CRM_REVENUE = new Map([
  ['ate-20k', 'até_r$20_mil_ao_mês'],
  ['20k-50k', 'r$20_mil_a_r$50_mil_ao_mês'],
  ['50k-100k', 'r$50_mil_a_r$200_mil_ao_mês'],
  ['100k-300k', 'r$50_mil_a_r$200_mil_ao_mês'],
  ['acima-300k', 'r$200_mil_a_r$1_milhão_ao_mês'],
])
const PLATFORMS = new Set(['meta', 'google', 'meta-google', 'nenhum'])

function field(body: Record<string, unknown>, key: string, max: number): string {
  const value = body[key]
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  return trimmed.length <= max ? trimmed : ''
}

function sameOrigin(req: VercelRequest): boolean {
  try {
    return new URL(String(req.headers.origin)).host === req.headers.host
  } catch {
    return false
  }
}

/** Mesmas regras do formulário, mais teto de tamanho e opções fechadas. */
function buildLead(raw: unknown): Record<string, string> | null {
  if (!raw || typeof raw !== 'object') return null
  const body = raw as Record<string, unknown>
  const nome = field(body, 'fullName', 200)
  const email = field(body, 'email', 254).toLowerCase()
  const digits = field(body, 'whatsapp', 30).replace(/\D/g, '')
  const store = field(body, 'store', 2000)
  const revenue = field(body, 'revenue', 20)
  const plataforma = field(body, 'platform', 20)
  const faturamento = CRM_REVENUE.get(revenue)

  if (nome.length < 3 || store.length < 4) return null
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return null
  if (digits.length < 10 || digits.length > 15) return null
  if (!faturamento || !PLATFORMS.has(plataforma)) return null

  return {
    nome,
    // E.164, igual aos leads do Meta: número nacional (10-11 dígitos) recebe o DDI.
    telefone: digits.length >= 12 ? `+${digits}` : `+55${digits}`,
    site: /^https?:\/\//i.test(store) ? store : `https://${store}`,
    faturamento,
    faturamento_faixa: revenue,
    email,
    plataforma,
    origem: 'Landing W3 Tráfego Pago',
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    res.status(405).json({ error: 'Método não permitido' })
    return
  }

  const secret = process.env.N8N_LEAD_WEBHOOK_SECRET
  if (!secret) {
    console.error('[lead] N8N_LEAD_WEBHOOK_SECRET não configurado')
    res.status(500).json({ error: 'Formulário não configurado' })
    return
  }

  if (!sameOrigin(req)) {
    res.status(403).json({ error: 'Origem não permitida' })
    return
  }

  const lead = buildLead(req.body)
  if (!lead) {
    res.status(400).json({ error: 'Dados inválidos' })
    return
  }

  try {
    const response = await fetch(N8N_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'x-webhook-secret': secret },
      body: new URLSearchParams(lead),
      // Seguir um redirecionamento levaria o segredo e os dados do lead a outro host.
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    })
    if (!response.ok) throw new Error(`n8n respondeu ${response.status}`)
    res.status(200).json({ success: true })
  } catch (error: unknown) {
    console.error('[lead] falha ao enviar ao n8n', error)
    res.status(502).json({ error: 'Falha ao enviar' })
  }
}
