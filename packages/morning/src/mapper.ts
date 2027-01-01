import type {
  BizupPaymentSession,
  BizupTransaction,
  BizupRefund,
  BizupWebhookEvent,
  BizupCustomer,
  CreateSessionParams,
  RefundParams,
  PaymentMethod,
  CardBrand,
  TransactionStatus,
} from '@bizup-pay/core'
import type {
  MorningConfig,
  MorningPaymentFormRequest,
  MorningPaymentFormResponse,
  MorningDocument,
  MorningDownloadLinks,
} from './types.js'

const MORNING_PAYMENT_TYPE_MAP: Record<number, PaymentMethod> = {
  1: 'bank_transfer',
  2: 'bank_transfer',
  3: 'credit_card',
  4: 'bank_transfer',
  5: 'paypal',
}

const MORNING_PAYMENT_APP = 10
const MORNING_APP_TYPE_MAP: Record<number, PaymentMethod> = {
  1: 'bit',
  5: 'google_pay',
  6: 'apple_pay',
}

const MORNING_CARD_CODE_MAP: Record<number, CardBrand> = {
  1: 'isracard',
  2: 'visa',
  3: 'mastercard',
  4: 'amex',
  5: 'diners',
}

const TAX_INVOICE_RECEIPT = 320
const DONATION_RECEIPT = 405
// 330 = credit note, 410 = donation cancellation
const REVERSAL_DOCUMENT_TYPES = [330, 410]

// Document VAT types
const DOCUMENT_VAT_DEFAULT = 0
const DOCUMENT_VAT_EXEMPT = 1

// Income row VAT types
const VAT_INCLUDED = 1
const VAT_EXEMPT = 2

const MORNING_CARD_BRAND_MAP: Record<string, CardBrand> = {
  visa: 'visa',
  mastercard: 'mastercard',
  amex: 'amex',
  isracard: 'isracard',
  diners: 'diners',
  discover: 'discover',
  jcb: 'jcb',
}

export function toMorningPaymentFormRequest(
  params: CreateSessionParams,
  {
    pluginId,
    documentType = TAX_INVOICE_RECEIPT,
    paymentGroup,
  }: Pick<MorningConfig, 'pluginId' | 'documentType' | 'paymentGroup'> = {},
): MorningPaymentFormRequest {
  const request: MorningPaymentFormRequest = {
    description: params.description,
    type: documentType,
    lang: params.language ?? 'he',
    currency: params.currency ?? 'ILS',
    vatType: documentType === DONATION_RECEIPT ? DOCUMENT_VAT_EXEMPT : DOCUMENT_VAT_DEFAULT,
    amount: params.amount,
    pluginId,
    group: paymentGroup,
    client: {
      name: params.customer?.name ?? '',
      emails: params.customer?.email ? [params.customer.email] : undefined,
      taxId: params.customer?.taxId,
      address: params.customer?.address?.street,
      city: params.customer?.address?.city,
      zip: params.customer?.address?.zip,
      country: params.customer?.address?.country ?? 'IL',
      phone: params.customer?.phone,
      add: true,
    },
    successUrl: params.successUrl,
    failureUrl: params.failureUrl,
    notifyUrl: params.webhookUrl,
    custom: params.metadata ? JSON.stringify(params.metadata) : undefined,
  }

  // Receipts have no income rows
  if (documentType === TAX_INVOICE_RECEIPT) {
    request.income = [
      {
        description: params.description,
        quantity: 1,
        price: params.amount,
        currency: params.currency ?? 'ILS',
        // `amount` is what the customer pays, so the row price already includes VAT
        vatType: VAT_INCLUDED,
      },
    ]
  }

  if (params.installments?.max) {
    request.maxPayments = params.installments.max
  } else if (params.installments?.fixed) {
    request.maxPayments = params.installments.fixed
  }

  return request
}

export function fromMorningPaymentFormResponse(
  response: MorningPaymentFormResponse,
  params: CreateSessionParams,
): BizupPaymentSession {
  return {
    id: '',
    provider: 'morning',
    amount: params.amount,
    currency: params.currency ?? 'ILS',
    description: params.description,
    pageUrl: response.url,
    successUrl: params.successUrl,
    failureUrl: params.failureUrl,
    cancelUrl: params.cancelUrl,
    webhookUrl: params.webhookUrl,
    metadata: params.metadata ?? {},
    status: 'pending',
  }
}

export function fromMorningDocument(
  doc: MorningDocument,
  downloadLinks?: MorningDownloadLinks,
): BizupTransaction {
  const payment = doc.payment?.[0]
  const paymentMethod = resolvePaymentMethod(payment)
  const cardBrand = resolveCardBrand(payment?.cardType)

  const status = resolveTransactionStatus(doc)

  const customer: BizupCustomer | undefined = doc.client
    ? {
        name: doc.client.name,
        email: doc.client.emails?.[0],
        phone: doc.client.phone,
        taxId: doc.client.taxId,
        address: doc.client.city
          ? {
              street: doc.client.address,
              city: doc.client.city,
              zip: doc.client.zip,
              country: doc.client.country,
            }
          : undefined,
      }
    : undefined

  return {
    id: doc.id,
    providerTransactionId: doc.id,
    provider: 'morning',
    amount: doc.amount,
    currency: doc.currency,
    status,
    paymentMethod,
    cardBrand,
    cardLastFour: payment?.cardNum,
    installments: payment?.numPayments ?? 1,
    documentUrl: downloadLinks?.origin ?? downloadLinks?.he,
    customer,
    createdAt: toDate(doc.creationDate),
    morning: {
      documentId: doc.id,
      documentType: doc.type,
      documentNumber: String(doc.number),
      vatType: doc.vatType,
      linkedDocuments: (doc.linkedDocuments ?? []).map((linked) =>
        typeof linked === 'string' ? linked : linked.id,
      ),
    },
    raw: doc,
  }
}

function resolveTransactionStatus(doc: MorningDocument): TransactionStatus {
  // status 3 = cancelling document, 4 = cancelled
  if (REVERSAL_DOCUMENT_TYPES.includes(doc.type) || doc.status === 3 || doc.status === 4) return 'refunded'
  // Morning only issues the document once the payment succeeds. Open (0) and
  // closed (1, 2) describe its bookkeeping state, not whether the charge went through.
  return 'approved'
}

function resolvePaymentMethod(
  payment?: { type: number; appType?: number },
): PaymentMethod {
  if (!payment) return 'credit_card'
  if (payment.type === MORNING_PAYMENT_APP) {
    return MORNING_APP_TYPE_MAP[payment.appType ?? 1] ?? 'bit'
  }
  return MORNING_PAYMENT_TYPE_MAP[payment.type] ?? 'credit_card'
}

function resolveCardBrand(cardType?: number | string): CardBrand | undefined {
  if (cardType === undefined || cardType === null) return undefined
  return (
    MORNING_CARD_CODE_MAP[Number(cardType)] ??
    MORNING_CARD_BRAND_MAP[String(cardType).toLowerCase()]
  )
}

export function toDate(unixSeconds?: number): Date {
  return unixSeconds ? new Date(unixSeconds * 1000) : new Date()
}

export function fromMorningWebhook(doc: MorningDocument): BizupWebhookEvent {
  const transaction = fromMorningDocument(doc)

  return {
    type:
      transaction.status === 'approved'
        ? 'payment.completed'
        : 'payment.failed',
    transaction,
    timestamp: toDate(doc.creationDate),
  }
}

export function toMorningRefundRequest(
  doc: MorningDocument,
  amount?: number,
): {
  description: string
  type: number
  lang: string
  currency: string
  vatType: number
  client: { name: string; emails?: string[]; taxId?: string }
  income: Array<{
    description: string
    quantity: number
    price: number
    currency: string
    vatType: number
  }>
} {
  const refundAmount = amount ?? doc.amount

  return {
    description: `Credit note for ${doc.number}`,
    type: 330,
    lang: doc.lang,
    currency: doc.currency,
    vatType: doc.vatType,
    client: {
      name: doc.client?.name ?? '',
      emails: doc.client?.emails,
      taxId: doc.client?.taxId,
    },
    income: [
      {
        description: `Refund: ${doc.description}`,
        quantity: 1,
        price: refundAmount,
        currency: doc.currency,
        // refundAmount is VAT-inclusive, unless the whole document is VAT-exempt (1)
        vatType: doc.vatType === DOCUMENT_VAT_EXEMPT ? VAT_EXEMPT : VAT_INCLUDED,
      },
    ],
  }
}
