import type {
  BizupProvider,
  CreateSessionParams,
  RefundParams,
  BizupPaymentSession,
  BizupTransaction,
  BizupRefund,
  BizupWebhookEvent,
} from '@bizup-pay/core'
import { BizupPayError } from '@bizup-pay/core'
import type {
  MorningConfig,
  MorningCreateDocumentResponse,
  MorningDocument,
  MorningDownloadLinks,
  MorningPaymentFormResponse,
  MorningTokenResponse,
} from './types.js'
import {
  toMorningPaymentFormRequest,
  fromMorningPaymentFormResponse,
  fromMorningDocument,
  fromMorningWebhook,
  toMorningRefundRequest,
  toDate,
} from './mapper.js'

export type HttpClient = (
  url: string,
  options: {
    method: string
    headers: Record<string, string>
    body?: string
  },
) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>

const TOKEN_PATH = '/idp/v1/oauth/token'
const TOKEN_EXPIRY_BUFFER_MS = 60_000

const RECEIPT_TYPES = [400, 405, 600]

const AUTH_ORIGINS: Record<string, string> = {
  'api.greeninvoice.co.il': 'https://api.morning.co',
  'sandbox.d.greeninvoice.co.il': 'https://api.sandbox.morning.dev',
}

function resolveAuthUrl(baseUrl: string): string {
  const { hostname, origin } = new URL(baseUrl)
  return `${AUTH_ORIGINS[hostname] ?? origin}${TOKEN_PATH}`
}

export class MorningProvider implements BizupProvider {
  readonly name = 'morning' as const

  private readonly baseUrl: string
  private readonly authUrl: string
  private readonly formOptions: Pick<MorningConfig, 'pluginId' | 'documentType' | 'paymentGroup'>
  private readonly apiKey: string
  private readonly apiSecret: string
  private readonly httpClient: HttpClient

  private accessToken: string | null = null
  private tokenExpiresAt = 0
  private pendingToken: Promise<string> | null = null

  constructor(config: MorningConfig, httpClient?: HttpClient) {
    if (!config.apiKey || !config.apiSecret) {
      throw new BizupPayError(
        'Morning provider requires apiKey and apiSecret',
        'INVALID_CONFIG',
        'morning',
      )
    }

    this.apiKey = config.apiKey
    this.apiSecret = config.apiSecret
    this.baseUrl = config.baseUrl ?? 'https://api.greeninvoice.co.il/api/v1'
    this.authUrl = config.authUrl ?? resolveAuthUrl(this.baseUrl)
    this.formOptions = {
      pluginId: config.pluginId,
      documentType: config.documentType,
      paymentGroup: config.paymentGroup,
    }
    this.httpClient = httpClient ?? (globalThis.fetch as unknown as HttpClient)
  }

  private async getAccessToken(): Promise<string> {
    if (this.accessToken && Date.now() < this.tokenExpiresAt - TOKEN_EXPIRY_BUFFER_MS) {
      return this.accessToken
    }
    // Share one token request between concurrent calls
    this.pendingToken ??= this.fetchAccessToken().finally(() => {
      this.pendingToken = null
    })
    return this.pendingToken
  }

  private async fetchAccessToken(): Promise<string> {
    const response = await this.send(this.authUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'client_credentials',
        client_id: this.apiKey,
        client_secret: this.apiSecret,
      }),
    })

    const data = (await response.json().catch(() => ({}))) as Partial<MorningTokenResponse> & {
      error?: string
      error_description?: string
    }
    if (!response.ok || !data.accessToken) {
      const reason = data.error_description ?? data.error ?? 'no access token returned'
      throw new BizupPayError(
        `Morning auth failed (${response.status}): ${reason}`,
        response.status === 400 || response.status === 401 ? 'INVALID_CONFIG' : 'PROVIDER_ERROR',
        'morning',
        // Never attach a successful token response, it may hold credentials
        { error: data.error, error_description: data.error_description },
      )
    }

    this.accessToken = data.accessToken
    this.tokenExpiresAt = (data.expiresAt ?? 0) * 1000
    return data.accessToken
  }

  private send(url: string, options: Parameters<HttpClient>[1]): ReturnType<HttpClient> {
    return this.httpClient(url, options).catch((error) => {
      throw new BizupPayError(
        `Network error calling Morning API: ${error}`,
        'NETWORK_ERROR',
        'morning',
        error,
      )
    })
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<T> {
    const sendWithToken = (token: string) =>
      this.send(`${this.baseUrl}${path}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: body ? JSON.stringify(body) : undefined,
      })

    const token = await this.getAccessToken()
    let response = await sendWithToken(token)

    // The token was rejected before its expiry (e.g. revoked): get a new one and retry once
    if (response.status === 401) {
      if (this.accessToken === token) this.accessToken = null
      response = await sendWithToken(await this.getAccessToken())
    }

    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({}))
      throw new BizupPayError(
        `Morning API error (${response.status})`,
        'PROVIDER_ERROR',
        'morning',
        errorBody,
      )
    }

    return (await response.json()) as T
  }

  async createSession(params: CreateSessionParams): Promise<BizupPaymentSession> {
    const requestBody = toMorningPaymentFormRequest(params, this.formOptions)
    const response = await this.request<MorningPaymentFormResponse>(
      'POST',
      '/payments/form',
      requestBody,
    )

    if (response.errorCode !== 0) {
      throw new BizupPayError(
        `Morning createSession failed with errorCode ${response.errorCode}${
          response.errorDescription ? `: ${response.errorDescription}` : ''
        }`,
        'PROVIDER_ERROR',
        'morning',
        response,
      )
    }

    return fromMorningPaymentFormResponse(response, params)
  }

  async getTransaction(id: string): Promise<BizupTransaction> {
    const [doc, links] = await Promise.all([
      this.request<MorningDocument>('GET', `/documents/${id}`),
      this.request<MorningDownloadLinks>(
        'GET',
        `/documents/${id}/download/links`,
      ).catch(() => undefined),
    ])

    return fromMorningDocument(doc, links)
  }

  async refund(params: RefundParams): Promise<BizupRefund> {
    const doc = await this.request<MorningDocument>(
      'GET',
      `/documents/${params.transactionId}`,
    )

    if (RECEIPT_TYPES.includes(doc.type)) {
      throw new BizupPayError(
        `Morning document type ${doc.type} is a receipt and cannot be refunded with a credit note. Cancel it in Morning.`,
        'UNSUPPORTED_OPERATION',
        'morning',
      )
    }

    const refundBody = toMorningRefundRequest(doc, params.amount)
    const creditNote = await this.request<MorningCreateDocumentResponse>(
      'POST',
      '/documents',
      refundBody,
    )

    return {
      id: creditNote.id,
      transactionId: params.transactionId,
      amount: params.amount ?? doc.amount,
      status: 'completed',
      createdAt: toDate(creditNote.creationDate),
    }
  }

  async parseWebhook(
    body: unknown,
    _headers?: Record<string, string>,
  ): Promise<BizupWebhookEvent> {
    if (!body || typeof body !== 'object') {
      throw new BizupPayError(
        'Invalid webhook payload',
        'WEBHOOK_PARSE_ERROR',
        'morning',
        body,
      )
    }

    const doc = body as MorningDocument
    if (!doc.id || doc.amount === undefined) {
      throw new BizupPayError(
        'Missing required fields in Morning webhook payload',
        'WEBHOOK_PARSE_ERROR',
        'morning',
        body,
      )
    }

    return fromMorningWebhook(doc)
  }
}
