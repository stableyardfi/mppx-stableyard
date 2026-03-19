/**
 * Demo MPP agent that pays via Stableyard.
 *
 * This agent calls the demo server's paid endpoints and automatically
 * handles 402 → pay via Stableyard → retry.
 *
 * Usage:
 *   STABLEYARD_API_KEY=sy_secret_... tsx demo/agent.ts
 */

import 'dotenv/config'
import { Mppx } from 'mppx/client'
import { stableyard } from '../src/client.ts'

const stableyardApiKey = process.env.STABLEYARD_API_KEY

if (!stableyardApiKey) {
  console.error('Missing STABLEYARD_API_KEY env var')
  process.exit(1)
}

const SERVER_URL = process.env.SERVER_URL ?? 'http://localhost:3000'

// ─── Setup MPP client with Stableyard method ────────────────────────────────

const mppx = Mppx.create({
  methods: [
    stableyard({
      apiKey: stableyardApiKey,
      chain: process.env.CHAIN ?? 'base',
    }),
  ],
  polyfill: false,
})

// ─── Agent logic ────────────────────────────────────────────────────────────

async function callEndpoint(path: string, description: string) {
  console.log(`\n→ Calling ${path} (${description})...`)

  try {
    const res = await mppx.fetch(`${SERVER_URL}${path}`)

    if (res.ok) {
      const data = await res.json()
      console.log(`← 200 OK ✓`)
      console.log(`  Data:`, JSON.stringify(data, null, 2).split('\n').map(l => `  ${l}`).join('\n'))
    } else {
      console.log(`← ${res.status} ${res.statusText}`)
    }
  } catch (err) {
    console.error(`← Error: ${err instanceof Error ? err.message : err}`)
  }
}

async function main() {
  console.log(`
╔══════════════════════════════════════════════════════════════╗
║  mppx-stableyard Demo Agent                                 ║
╠══════════════════════════════════════════════════════════════╣
║  Server: ${SERVER_URL.padEnd(50)}║
║  Chain: ${(process.env.CHAIN ?? 'base').padEnd(51)}║
║  Method: stableyard (cross-chain via Stableyard)             ║
╚══════════════════════════════════════════════════════════════╝
`)

  // Call each paid endpoint
  await callEndpoint('/api/market-data', 'Market data — $0.01')
  await callEndpoint('/api/analysis', 'AI analysis — $0.05')
  await callEndpoint('/api/premium-image', 'Premium image — $0.10')

  console.log('\n✓ All endpoints called. Check Stableyard dashboard for settlement details.')
}

main().catch(console.error)
