import type { IcountExtras } from '@bizup-pay/core'

export interface IcountConfig {
  cid: string
  accessToken?: string
  user?: string
  pass?: string
  paypageId: number
  baseUrl?: string
}

export interface IcountAuthResponse {
  status: boolean
  reason: string
  sid?: string
  cid?: string
  user?: string
}

export interface IcountGenerateSaleResponse {
  status: boolean
  reason: string
  paypage_id?: string
  sale_uniqid?: string
  sale_sid?: string
  sale_url?: string
}

export interface IcountDocInfoResponse {
  status: boolean
  reason: string
  doctype?: string
  docnum?: number
  doc_info?: IcountDocument
  /** Only returned when `get_pdf_link` is passed */
  pdf_link?: string
}

export interface IcountDocument {
  doctype: string
  docnum: number
  dateissued?: string
  timeissued?: string | number
  client_id?: number
  client_name?: string
  client_idno?: string | number
  currency_id?: number
  currency_code?: string
  /** Total including VAT, in ILS */
  totalwithvat?: number | string
  /** Total including VAT, in the document currency (when not ILS) */
  totalwithvat_currency?: number | string
  /** 0 open, 1 closed, 2 partially closed */
  status?: number
  is_cancelled?: boolean | number | string
  is_cancellation?: boolean | number | string
  items?: Array<{
    description: string
    unitprice: number
    quantity: number
  }>
  cc?: {
    sum?: number
    num_of_payments?: number | string
    card_number?: number | string
    card_type?: string
    confirmation_code?: string
  }
}

export interface IcountCancelResponse {
  status: boolean
  reason: string
  cancellation_doctype?: string
  cancellation_docnum?: number
}

/** Fields iCount POSTs to `ipn_url`. Numbers may arrive as strings. */
export interface IcountIpnPayload {
  /** PayPage ID */
  cp?: number | string
  confirmation_code?: string
  sum?: number | string
  currency_code?: string
  customer_id?: number | string
  customer_name?: string
  customer_email?: string
  customer_phone?: string
  customer_vat_id?: string
  doctype?: string
  docnum?: number | string
  cc_last4?: string
  cc_type?: string
  num_of_payments?: number | string
  hk_id?: number | string
  cc_token_id?: number | string

  // Not part of the documented IPN message; still accepted when present
  sale_sid?: string
  sale_uniqid?: string
  status?: string
  client_name?: string
  email?: string
  phone?: string
}

export type { IcountExtras }
