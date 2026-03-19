/**
 * Stableyard API client — thin wrapper around api.stableyard.fi/v2
 *
 * Handles session creation, verification, payment, and status polling.
 * Based on OpenAPI spec at https://api.stableyard.fi/sdk.json
 */

const PRODUCTION_URL = 'https://api.stableyard.fi/v2'
const SANDBOX_URL = 'https://api-staging.stableyard.fi/v2'

export type StableyardConfig = {
  /** Stableyard API key (sy_secret_* for server, sy_pub_* for client) */
  apiKey: string
  /** Base URL override. Auto-detected from key prefix (sy_test_* → sandbox) */
  baseUrl?: string
}

export type CreateSessionParams = {
  /** Amount in smallest unit (6 decimals). 10000000 = $10.00 USDC */
  amount: number
  /** Destination — username@stableyard or wallet address */
  destination: string
  /** Currency: "USDC" or "USDT". Defaults to "USDC" */
  currency?: 'USDC' | 'USDT'
  /** Human-readable description (max 500 chars) */
  description?: string
  /** Metadata (max 20 keys, 500 chars each) */
  metadata?: Record<string, string>
  /** Redirect URL on success */
  successUrl?: string
  /** API path for x402/paywall use case */
  resource?: string
  /** Restrict payer chains. Default: all supported */
  acceptedChains?: string[]
  /** Generate QR codes for POS */
  qrFormats?: ('universal' | 'solana' | 'evm')[]
  /** Revenue splits (basis points, must total 10000) */
  splits?: Array<{ destination: string; percentage: number }>
  /** TTL in seconds. Default: 900 */
  expiresIn?: number
  /** Source chain — if provided, calls Intent Engine inline and returns deposit address */
  sourceChain?: string
  /** Source token — defaults to session currency */
  sourceToken?: string
}

export type Session = {
  object: 'session'
  id: string
  type: 'checkout' | 'deposit' | 'transfer'
  status: 'open' | 'pending' | 'routing' | 'settled' | 'failed' | 'expired' | 'refunded'
  livemode: boolean
  amount: number
  currency: 'USDC' | 'USDT'
  amountFormatted: string
  destination: {
    accountId: string
    paymentAddress: string | null
    wallet: string
    chain: string
    token: string
  }
  source: {
    wallet: string
    chain: string
    token: string
  } | null
  fees: {
    total: number
    totalFormatted: string
    stableyard: number
    partner: number
  }
  checkoutUrl: string | null
  clientSecret: string | null
  paymentMethods: Array<{
    type: 'wallet_direct' | 'vault_balance'
    depositAddress: string | null
    chain?: string
  }> | null
  /** Deposit info — populated when sourceChain is provided in creation */
  deposit?: {
    /** "direct_transfer" (same-chain) or "gasyard" (cross-chain via gateway) */
    type: string
    /** Deposit address (for direct transfer) */
    address?: string
    /** Gateway contract address (for cross-chain) */
    gatewayAddress?: string
    /** Chain ID for payment */
    chainId: number
    /** Token details */
    token: { address: string; symbol: string; decimals: number }
    /** Amount to send */
    amount: { raw: string; formatted: string }
    /** Payment methods with calldata */
    methods: Array<{
      type: string
      address?: string
      gatewayAddress?: string
      transactions?: Array<{ type: string; to: string; data: string; value: string; chainId: number }>
      gaslessSupported?: boolean
      gaslessEndpoint?: string
      instructions?: string[]
    }>
  } | null
  metadata: Record<string, string>
  refundedAmount: number
  createdAt: number
  updatedAt: number
  expiresAt: number
  settledAt: number | null
  requestId: string
}

export type QuoteResponse = {
  fees: {
    total: number
    stableyard: number
  }
  merchantReceives: number
  route: {
    sourceChain: string
    destChain: string
    estimatedSeconds: number
  }
  intentOrderId?: string
  deposit?: {
    address: string
    gatewayAddress: string
    methods: Array<{
      type: 'gateway' | 'deposit_address'
      transactions?: Array<{ type: string; to: string; data: string }>
      address?: string
    }>
  }
}

export type VerifyResponse = {
  verified: boolean
  status: string
  sessionId: string
  [key: string]: unknown
}

function detectBaseUrl(apiKey: string): string {
  if (apiKey.startsWith('sy_test_')) return SANDBOX_URL
  return PRODUCTION_URL
}

export class StableyardAPI {
  private readonly apiKey: string
  private readonly baseUrl: string

  constructor(config: StableyardConfig) {
    this.apiKey = config.apiKey
    this.baseUrl = config.baseUrl ?? detectBaseUrl(config.apiKey)
  }

  private async request<T>(path: string, options: RequestInit = {}): Promise<T> {
    const url = `${this.baseUrl}${path}`
    const res = await fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.apiKey}`,
        ...options.headers,
      },
    })

    if (!res.ok) {
      const body = await res.text().catch(() => '')
      throw new Error(`Stableyard API error ${res.status} on ${path}: ${body}`)
    }

    return res.json() as Promise<T>
  }

  /** Create a payment session */
  async createSession(params: CreateSessionParams): Promise<Session> {
    return this.request<Session>('/sessions', {
      method: 'POST',
      body: JSON.stringify({
        amount: params.amount,
        destination: params.destination,
        currency: params.currency,
        description: params.description,
        metadata: params.metadata,
        successUrl: params.successUrl,
        resource: params.resource,
        acceptedChains: params.acceptedChains,
        qrFormats: params.qrFormats,
        splits: params.splits,
        expiresIn: params.expiresIn,
        sourceChain: params.sourceChain,
        sourceToken: params.sourceToken,
      }),
    })
  }

  /** Get session details */
  async getSession(sessionId: string): Promise<Session> {
    return this.request<Session>(`/sessions/${sessionId}`)
  }

  /** Get a quote for a specific source chain (preview without commit) */
  async getQuote(sessionId: string, sourceChain: string, commit?: boolean): Promise<QuoteResponse> {
    return this.request<QuoteResponse>(`/sessions/${sessionId}/quote`, {
      method: 'POST',
      body: JSON.stringify({ sourceChain, commit }),
    })
  }

  /** Verify a payment session (for x402/MPP use case) */
  async verifySession(sessionId: string): Promise<VerifyResponse> {
    return this.request<VerifyResponse>(`/sessions/${sessionId}/verify`, {
      method: 'POST',
    })
  }

  /** Submit transaction hash for faster detection */
  async submitTx(sessionId: string, txHash: string, chain: string): Promise<{ status: string }> {
    return this.request(`/sessions/${sessionId}/submit-tx`, {
      method: 'POST',
      body: JSON.stringify({ txHash, chain }),
    })
  }

  /** Pay a session from vault (gasless EIP-712) */
  async payFromVault(
    sessionId: string,
    params: { method: 'vault_balance'; signedMessage: string; signerAddress: string },
  ): Promise<{ status: string }> {
    return this.request(`/sessions/${sessionId}/pay`, {
      method: 'POST',
      body: JSON.stringify(params),
    })
  }

  /** Cancel a session */
  async cancelSession(sessionId: string): Promise<void> {
    await this.request(`/sessions/${sessionId}/cancel`, { method: 'POST' })
  }

  /** Resolve a wallet/username/ID to account details */
  async resolveAccount(query: string): Promise<Record<string, unknown>> {
    return this.request(`/accounts/resolve?q=${encodeURIComponent(query)}`)
  }

  /** Check multi-chain portfolio balances (no auth required) */
  async getPortfolio(address: string): Promise<Record<string, unknown>> {
    return this.request(`/network/portfolio?address=${encodeURIComponent(address)}`)
  }

  /** Poll session until settled or timeout */
  async waitForSettlement(
    sessionId: string,
    timeoutMs: number = 60_000,
    pollIntervalMs: number = 2_000,
  ): Promise<Session> {
    const deadline = Date.now() + timeoutMs

    while (Date.now() < deadline) {
      const session = await this.getSession(sessionId)

      if (session.status === 'settled') return session
      if (session.status === 'failed' || session.status === 'expired' || session.status === 'refunded') {
        throw new Error(`Session ${sessionId} ${session.status}`)
      }

      await new Promise(resolve => setTimeout(resolve, pollIntervalMs))
    }

    throw new Error(`Session ${sessionId} timed out waiting for settlement`)
  }
}
