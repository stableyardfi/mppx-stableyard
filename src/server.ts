import { Method } from 'mppx'
import { charge } from './method.js'
import { StableyardAPI, type StableyardConfig } from './stableyard-api.js'

export type ServerConfig = StableyardConfig & {
  /** Stableyard destination for receiving payments (e.g., "merchant@stableyard" or wallet address) */
  destination: string
  /** Default currency (defaults to "USDC") */
  currency?: string
  /** Number of decimal places (defaults to 6 for USDC) */
  decimals?: number
  /** Maximum time to wait for settlement verification in ms (defaults to 30000) */
  verifyTimeoutMs?: number
}

/**
 * Creates a Stableyard charge method for the server side.
 *
 * Accepts payments from any chain supported by Stableyard (Base, Arbitrum,
 * Polygon, BNB, Ethereum, Solana, Movement) and settles to the merchant's
 * preferred chain/token/fiat.
 *
 * @example
 * ```ts
 * import { Mppx } from 'mppx/server'
 * import { stableyard } from 'mppx-stableyard/server'
 *
 * const mppx = Mppx.create({
 *   methods: [
 *     stableyard({
 *       apiKey: 'sy_secret_...',
 *       destination: 'merchant@stableyard',
 *     }),
 *   ],
 * })
 * ```
 */
export function stableyard(config: ServerConfig) {
  const api = new StableyardAPI({
    apiKey: config.apiKey,
    baseUrl: config.baseUrl,
  })

  const currency = config.currency ?? 'USDC'
  const decimals = config.decimals ?? 6
  const verifyTimeoutMs = config.verifyTimeoutMs ?? 30_000

  return Method.toServer(charge, {
    defaults: {
      currency,
      decimals,
      destination: config.destination,
    },

    async verify({ credential, request }) {
      const { sessionId, txHash } = credential.payload

      // Submit tx hash for faster detection if provided
      if (txHash) {
        await api.submitTx(sessionId, txHash, 'auto').catch(() => {
          // Non-fatal — Stableyard may detect it independently
        })
      }

      // Verify the session payment
      const verification = await api.verifySession(sessionId)

      if (!verification.verified) {
        // If not yet verified, poll for settlement
        try {
          await api.waitForSettlement(sessionId, verifyTimeoutMs)
        } catch {
          throw new Error(`Payment verification failed for session ${sessionId}`)
        }
      }

      return {
        method: 'stableyard' as const,
        status: 'success' as const,
        reference: sessionId,
        timestamp: new Date().toISOString(),
      }
    },
  })
}

export { charge } from './method.js'
