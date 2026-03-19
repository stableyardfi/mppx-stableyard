import { Credential, Method } from 'mppx'
import { charge } from './method.js'
import { StableyardAPI, type StableyardConfig, type Session } from './stableyard-api.js'

/** Deposit info returned by Stableyard for the agent to pay */
export type DepositInfo = {
  /** Deposit type: "direct_transfer" (same-chain) or "gasyard" (cross-chain via gateway) */
  type: string
  /** Address to send funds to (for direct transfer) or gateway address */
  address?: string
  gatewayAddress?: string
  /** Chain ID */
  chainId: number
  /** Token details */
  token: { address: string; symbol: string; decimals: number }
  /** Amount to send */
  amount: { raw: string; formatted: string }
  /** Payment methods — includes gateway calldata for cross-chain */
  methods: Array<{
    type: string
    address?: string
    gatewayAddress?: string
    transactions?: Array<{ type: string; to: string; data: string; value: string; chainId: number }>
    gaslessSupported?: boolean
    gaslessEndpoint?: string
    instructions?: string[]
  }>
}

/**
 * Function that executes the on-chain payment.
 * Receives the full deposit info so the agent can choose the best method
 * (direct transfer, gateway, or gasless).
 */
export type SendPaymentFn = (deposit: DepositInfo, session: Session) => Promise<string | null>

export type ClientConfig = StableyardConfig & {
  /** Preferred chain for payment (e.g., "base", "polygon", "arbitrum") */
  chain?: string
  /** Maximum time to wait for settlement in ms (defaults to 60000) */
  settlementTimeoutMs?: number
  /**
   * Function to execute the on-chain payment.
   * Receives deposit info with address/calldata.
   * Returns tx hash, or null if payment was handled externally (e.g., gasless).
   *
   * If not provided, the client will create the session and wait
   * for external payment (e.g., via checkoutUrl).
   */
  sendPayment?: SendPaymentFn
}

/**
 * Creates a Stableyard charge method for the client side.
 *
 * When the client encounters a 402 with method="stableyard", it automatically:
 * 1. Creates a Stableyard session with sourceChain → gets deposit address inline
 * 2. Calls sendPayment to execute the transfer (if provided)
 * 3. Submits tx hash for faster detection
 * 4. Polls until settled
 * 5. Returns credential with sessionId as proof
 *
 * @example
 * ```ts
 * import { Mppx } from 'mppx/client'
 * import { stableyard } from 'mppx-stableyard/client'
 *
 * Mppx.create({
 *   methods: [
 *     stableyard({
 *       apiKey: 'sy_secret_...',
 *       chain: 'base',
 *       sendPayment: async (deposit) => {
 *         // Direct transfer: send USDC to deposit address
 *         if (deposit.type === 'direct_transfer') {
 *           return await sendERC20(deposit.address, deposit.amount.raw)
 *         }
 *         // Cross-chain: execute gateway transactions
 *         for (const tx of deposit.methods[0].transactions) {
 *           await walletClient.sendTransaction(tx)
 *         }
 *         return txHash
 *       },
 *     }),
 *   ],
 * })
 * ```
 */
export function stableyard(config: ClientConfig) {
  const api = new StableyardAPI({
    apiKey: config.apiKey,
    baseUrl: config.baseUrl,
  })

  const chain = config.chain ?? 'base'
  const settlementTimeoutMs = config.settlementTimeoutMs ?? 60_000

  return Method.toClient(charge, {
    async createCredential({ challenge }) {
      const { amount, currency, destination } = challenge.request

      // 1. Create session with sourceChain → deposit address inline
      const session = await api.createSession({
        amount: Number(amount),
        destination,
        currency: (currency === 'USDC' || currency === 'USDT') ? currency : 'USDC',
        sourceChain: chain,
        resource: `${challenge.realm}/${challenge.intent}`,
        metadata: {
          mpp_challenge_id: challenge.id,
          mpp_method: 'stableyard',
        },
      })

      // 2. Execute payment if sendPayment provided and deposit info available
      if (config.sendPayment && session.deposit) {
        const txHash = await config.sendPayment(session.deposit as unknown as DepositInfo, session)

        // 3. Submit tx hash for faster detection
        if (txHash) {
          await api.submitTx(session.id, txHash, chain).catch(() => {
            // Non-fatal — Stableyard may detect independently
          })
        }
      }

      // 4. Wait for settlement
      await api.waitForSettlement(session.id, settlementTimeoutMs)

      // 5. Return credential with session ID as proof
      return Credential.serialize(
        Credential.from({
          challenge,
          payload: {
            sessionId: session.id,
          },
        }),
      )
    },
  })
}

export { charge } from './method.js'
