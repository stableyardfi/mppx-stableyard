import { Method, z } from 'mppx'

/**
 * Stableyard charge method definition for MPP.
 *
 * Enables cross-chain payments via Stableyard's settlement network.
 * Agent pays from any supported chain → Stableyard routes → merchant
 * receives on their preferred chain/token or fiat to bank.
 */
export const charge = Method.from({
  name: 'stableyard',
  intent: 'charge',
  schema: {
    credential: {
      payload: z.object({
        /** Stableyard session ID proving payment */
        sessionId: z.string(),
        /** Transaction hash (optional, for faster detection) */
        txHash: z.optional(z.string()),
      }),
    },
    request: z.object({
      /** Amount in smallest unit (e.g., "1000000" for $1 USDC with 6 decimals) */
      amount: z.string(),
      /** Currency identifier (e.g., "USDC", "USDT") */
      currency: z.string(),
      /** Number of decimal places for the currency */
      decimals: z.number(),
      /** Stableyard destination — username (merchant@stableyard) or wallet address */
      destination: z.string(),
      /** Human-readable description */
      description: z.optional(z.string()),
      /** External reference ID for merchant reconciliation */
      externalId: z.optional(z.string()),
    }),
  },
})
