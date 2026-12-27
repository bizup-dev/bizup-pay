import type {
  BizupPaymentSession,
  BizupTransaction,
  BizupWebhookEvent,
  BizupCustomer,
  CreateSessionParams,
  PaymentMethod,
  TransactionStatus,
} from '@bizup-pay/core'
import type {
  IcountGenerateSaleResponse,
  IcountDocument,
  IcountIpnPayload,
} from './types.js'

export function toGenerateSaleRequest(
  params: CreateSessionParams,
  paypageId: number,
): Record<string, unknown> {
  const request: Record<string, unknown> = {
    paypage_id: paypageId,
    sum: params.amount,
    description: params.description,
    currency_code: params.currency ?? 'ILS',
    success_url: params.successUrl,
    failure_url: params.failureUrl,
    cancel_url: params.cancelUrl,
    ipn_url: params.webhookUrl,
    page_lang: params.language === 'en' ? 'en' : 'he',
  }

  if (params.customer) {
    request.client_name = params.customer.name
    request.email = params.customer.email
    request.phone = params.customer.phone
    request.vat_id = params.customer.taxId
    if (params.customer.address) {
      request.city = params.customer.address.city
      request.zip = params.customer.address.zip
      request.street = params.customer.address.street
      request.country_code = params.customer.address.country
    }
  }

  if (params.installments?.max) {
    request.max_payments = params.installments.max
  }

  if (params.recurring) {
    request.hk_issue_every = params.recurring.interval === 'yearly' ? 12
      : params.recurring.interval === 'weekly' ? 0.25
      : 1
    if (params.recurring.totalPayments) {
      request.hk_payments = params.recurring.totalPayments
    } else {
      request.hk_payments = 0 // unlimited
    }
    if (params.recurring.startDate) {
      request.hk_start_date = params.recurring.startDate
    }
  }

  if (params.metadata) {
    request.custom = JSON.stringify(params.metadata)
  }

  return request
}

export function fromGenerateSaleResponse(
  response: IcountGenerateSaleResponse,
  params: CreateSessionParams,
): BizupPaymentSession {
  return {
    id: response.sale_uniqid ?? '',
    provider: 'icount',
    amount: params.amount,
    currency: params.currency ?? 'ILS',
    description: params.description,
    pageUrl: response.sale_url ?? '',
    successUrl: params.successUrl,
    failureUrl: params.failureUrl,
    cancelUrl: params.cancelUrl,
    webhookUrl: params.webhookUrl,
    metadata: params.metadata ?? {},
    status: 'pending',
    operation: params.recurring ? 'charge_and_tokenize' : 'charge',
  }
}

export function fromIcountDocument(
  doc: IcountDocument,
  pdfLink?: string,
): BizupTransaction {
  const status: TransactionStatus =
    isTrue(doc.is_cancelled) || isTrue(doc.is_cancellation) ? 'refunded' : 'approved'

  const paymentMethod: PaymentMethod = 'credit_card'
  const currency = doc.currency_code ?? 'ILS'
  const total =
    currency === 'ILS'
      ? doc.totalwithvat
      : doc.totalwithvat_currency ?? doc.totalwithvat

  const customer: BizupCustomer | undefined = doc.client_name
    ? {
        name: doc.client_name,
        taxId: doc.client_idno ? String(doc.client_idno) : undefined,
      }
    : undefined

  return {
    id: `${doc.doctype}-${doc.docnum}`,
    providerTransactionId: String(doc.docnum),
    provider: 'icount',
    amount: Number(total ?? 0),
    currency,
    status,
    paymentMethod,
    cardLastFour: toLastFour(doc.cc?.card_number),
    installments: Number(doc.cc?.num_of_payments) || 1,
    documentUrl: pdfLink,
    customer,
    createdAt: toDate(doc.timeissued ?? doc.dateissued),
    icount: {
      doctype: doc.doctype,
      docnum: Number(doc.docnum),
      confirmationCode: doc.cc?.confirmation_code,
    },
    raw: doc,
  }
}

function isTrue(value?: boolean | number | string): boolean {
  return value === true || Number(value) === 1
}

/** card_number is documented as an int, so leading zeros can be lost */
function toLastFour(cardNumber?: number | string): string | undefined {
  if (cardNumber === undefined || cardNumber === null || cardNumber === '') return undefined
  return String(cardNumber).slice(-4).padStart(4, '0')
}

function toDate(value?: string | number): Date {
  if (!value) return new Date()
  const seconds = Number(value)
  const date = new Date(Number.isNaN(seconds) ? value : seconds * 1000)
  return Number.isNaN(date.getTime()) ? new Date() : date
}

export function fromIcountIpn(payload: IcountIpnPayload): BizupWebhookEvent {
  const isSuccess = payload.status === 'success' || !!payload.confirmation_code
  const customerName = payload.customer_name ?? payload.client_name
  const docId = payload.doctype && payload.docnum
    ? `${payload.doctype}-${payload.docnum}`
    : ''

  const transaction: BizupTransaction = {
    // The document id is what getTransaction() and refund() accept
    id: payload.sale_uniqid ?? docId,
    providerTransactionId: payload.docnum ? String(payload.docnum) : '',
    provider: 'icount',
    amount: Number(payload.sum ?? 0),
    currency: payload.currency_code ?? 'ILS',
    status: isSuccess ? 'approved' : 'declined',
    paymentMethod: 'credit_card',
    cardLastFour: payload.cc_last4,
    installments: Number(payload.num_of_payments) || 1,
    customer: customerName ? {
      name: customerName,
      email: payload.customer_email ?? payload.email,
      phone: payload.customer_phone ?? payload.phone,
      taxId: payload.customer_vat_id,
    } : undefined,
    createdAt: new Date(),
    icount: {
      doctype: payload.doctype,
      docnum: payload.docnum ? Number(payload.docnum) : undefined,
      confirmationCode: payload.confirmation_code,
    },
    raw: payload,
  }

  return {
    type: isSuccess ? 'payment.completed' : 'payment.failed',
    transaction,
    timestamp: new Date(),
  }
}
