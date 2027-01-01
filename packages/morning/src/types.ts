import type { MorningExtras } from '@bizup-pay/core'

/** Documents Morning can issue for a payment: tax invoice/receipt, receipt, donation receipt, deposit receipt */
export type MorningPaidDocumentType = 320 | 400 | 405 | 600

export interface MorningConfig {
  apiKey: string
  apiSecret: string
  baseUrl?: string
  /**
   * Full URL of the OAuth token endpoint. Defaults to the one matching `baseUrl`
   * (production or sandbox), or `/idp/v1/oauth/token` on the same origin for any other host.
   */
  authUrl?: string
  /** Clearing plugin to charge with. Defaults to the business's default payment plugin. */
  pluginId?: string
  /** Document issued once the customer pays. Use 405 (קבלה על תרומה) for donations. Defaults to 320. */
  documentType?: MorningPaidDocumentType
  /**
   * Payment method shown on the form: 100 credit card, 110 PayPal, 120 Bit, 150 Google Pay, 160 Apple Pay.
   * Morning requires it with the Digital Payments (Grow) plugin.
   */
  paymentGroup?: number
}

export interface MorningTokenResponse {
  accessToken: string
  tokenType: string
  /** Unix timestamp in seconds */
  expiresAt: number
}

export interface MorningPaymentFormRequest {
  description: string
  type: number
  lang: 'he' | 'en'
  currency: string
  vatType: number
  amount: number
  maxPayments?: number
  pluginId?: string
  group?: number
  client: {
    name: string
    emails?: string[]
    taxId?: string
    address?: string
    city?: string
    zip?: string
    country?: string
    phone?: string
    add?: boolean
  }
  income?: Array<{
    catalogNum?: string
    description: string
    quantity: number
    price: number
    currency: string
    vatType: number
  }>
  successUrl: string
  failureUrl?: string
  notifyUrl: string
  custom?: string
}

export interface MorningPaymentFormResponse {
  success?: boolean
  errorCode: number
  errorDescription?: string
  url: string
}

export interface MorningDocument {
  id: string
  description: string
  type: number
  number: number | string
  documentDate: string
  creationDate?: number
  /** 0 open, 1 closed, 2 manually closed, 3 cancelling document, 4 cancelled */
  status: number
  lang: string
  amountDueVat?: number
  amountExemptVat?: number
  amountExcludedVat?: number
  amountLocal?: number
  amountOpened?: number
  vat?: number
  amount: number
  currency: string
  currencyRate?: number
  linkedDocuments?: Array<string | { id: string }>
  vatType: number
  income?: Array<{
    catalogNum?: string
    description: string
    quantity: number
    price: number
    currency: string
    vatType: number
  }>
  payment?: Array<{
    type: number
    date?: string
    dealType?: number
    cardNum?: string
    cardType?: number | string
    /** Payment app, when type is 10: 1 Bit, 2 Pay, 3 PayBox, 5 Google Pay, 6 Apple Pay */
    appType?: number
    numPayments?: number
    firstPayment?: number
    price: number
    currency?: string
  }>
  client?: {
    id?: string
    name: string
    taxId?: string
    address?: string
    city?: string
    zip?: string
    country?: string
    phone?: string
    emails?: string[]
  }
  data?: {
    taxAuthorityConfirmationNumber?: string
    taxAuthorityConfirmationInitiated?: boolean
    taxAuthorityConfirmationLastError?: number
  }
  custom?: string
}

export interface MorningDownloadLinks {
  he: string
  en: string
  origin: string
}

/** `POST /documents` returns a summary, not the full document */
export interface MorningCreateDocumentResponse {
  id: string
  number: number | string
  type: number
  creationDate?: number
}

export interface MorningCreateDocumentRequest {
  description: string
  type: number
  lang: string
  currency: string
  vatType: number
  client: {
    name: string
    emails?: string[]
    taxId?: string
  }
  income: Array<{
    description: string
    quantity: number
    price: number
    currency: string
    vatType: number
  }>
}

export type { MorningExtras }
