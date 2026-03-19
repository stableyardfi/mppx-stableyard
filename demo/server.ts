/**
 * Demo MPP server using both tempo() and stableyard() payment methods.
 *
 * Shows how adding stableyard() gives merchants cross-chain settlement
 * with zero code changes to the agent side.
 *
 * Usage:
 *   STABLEYARD_API_KEY=sy_secret_... STABLEYARD_DESTINATION=merchant@stableyard tsx demo/server.ts
 */

import 'dotenv/config'
import { Hono } from 'hono'
import { serve } from '@hono/node-server'
import { Mppx, tempo } from 'mppx/server'
import { stableyard } from '../src/server.ts'

const TEMPO_CURRENCY = '0x20c0000000000000000000000000000000000000' // pathUSD
const TEMPO_RECIPIENT = process.env.TEMPO_RECIPIENT ?? '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266'

const stableyardApiKey = process.env.STABLEYARD_API_KEY
const stableyardDestination = process.env.STABLEYARD_DESTINATION

if (!stableyardApiKey || !stableyardDestination) {
  console.error('Missing STABLEYARD_API_KEY or STABLEYARD_DESTINATION env vars')
  process.exit(1)
}

// ─── Create MPP handler with BOTH methods ───────────────────────────────────

const mppx = Mppx.create({
  methods: [
    tempo.charge({
      currency: TEMPO_CURRENCY,
      recipient: TEMPO_RECIPIENT,
    }),
    stableyard({
      apiKey: stableyardApiKey,
      destination: stableyardDestination,
    }),
  ],
  secretKey: process.env.MPP_SECRET_KEY ?? 'demo-secret-key',
})

// ─── App ────────────────────────────────────────────────────────────────────

const app = new Hono()

// Health check
app.get('/health', (c) => c.json({ ok: true, methods: ['tempo', 'stableyard'] }))

// ─── Paid endpoint: Market Data ($0.01) ─────────────────────────────────────

app.get('/api/market-data', async (c) => {
  // Use stableyard method only for clean demo
  const result = await mppx['stableyard/charge']({
    amount: '100000',
    description: 'Market data feed',
  })(c.req.raw)

  if (result.status === 402) return result.challenge

  return result.withReceipt(
    Response.json({
      data: {
        btc: { price: 98450.23, change24h: 2.1 },
        eth: { price: 3842.67, change24h: -0.5 },
        sol: { price: 187.42, change24h: 4.3 },
      },
      timestamp: new Date().toISOString(),
      source: 'stableyard-demo',
    }),
  )
})

// ─── Paid endpoint: AI Analysis ($0.05) ─────────────────────────────────────

app.get('/api/analysis', async (c) => {
  const result = await mppx['stableyard/charge']({
    amount: '500000',
    description: 'AI-powered market analysis',
  })(c.req.raw)

  if (result.status === 402) return result.challenge

  return result.withReceipt(
    Response.json({
      analysis: {
        summary: 'BTC showing bullish momentum with strong support at $96k. ETH consolidating ahead of upcoming network upgrade.',
        sentiment: 'bullish',
        confidence: 0.78,
        signals: ['RSI oversold bounce', 'Volume spike on support', 'Whale accumulation detected'],
      },
      timestamp: new Date().toISOString(),
    }),
  )
})

// ─── Paid endpoint: Premium Image ($0.10) ───────────────────────────────────

app.get('/api/premium-image', async (c) => {
  const result = await mppx['stableyard/charge']({
    amount: '1000000',
    description: 'Premium stock photo',
  })(c.req.raw)

  if (result.status === 402) return result.challenge

  const imageRes = await fetch('https://picsum.photos/1024/1024')
  return result.withReceipt(
    Response.json({
      imageUrl: imageRes.url,
      resolution: '1024x1024',
      license: 'commercial',
    }),
  )
})

// ─── Multi-method endpoint: shows both tempo + stableyard ───────────────────

app.get('/api/multi', async (c) => {
  const result = await Mppx.compose(
    mppx['tempo/charge']({ amount: '10000' }),
    mppx['stableyard/charge']({ amount: '10000', description: 'Multi-method demo' }),
  )(c.req.raw)

  if (result.status === 402) return result.challenge

  return result.withReceipt(
    Response.json({ message: 'Paid via tempo OR stableyard!', timestamp: new Date().toISOString() }),
  )
})

// ─── Start ──────────────────────────────────────────────────────────────────

const port = Number(process.env.PORT ?? 3000)

serve({ fetch: app.fetch, port }, () => {
  console.log(`
╔══════════════════════════════════════════════════════════════╗
║  mppx-stableyard Demo Server                                ║
╠══════════════════════════════════════════════════════════════╣
║                                                              ║
║  URL: http://localhost:${String(port).padEnd(43)}║
║  Destination: ${(stableyardDestination ?? '').padEnd(43)}║
║                                                              ║
║  Payment Methods:                                            ║
║    • tempo     → Tempo chain only                            ║
║    • stableyard → 7 chains + Solana + Movement + fiat        ║
║                                                              ║
║  Endpoints:                                                  ║
║    GET /api/market-data      $0.10  (stableyard only)        ║
║    GET /api/analysis         $0.50  (stableyard only)        ║
║    GET /api/premium-image    $1.00  (stableyard only)        ║
║    GET /api/multi            $0.10  (tempo + stableyard)     ║
║                                                              ║
╚══════════════════════════════════════════════════════════════╝
`)
})
