import { describe, it, expect } from 'vitest'
import { fromMorningDocument } from '../mapper.js'
import type { MorningDocument } from '../types.js'
import fixture from '../__fixtures__/get-document-response.json'

const doc = fixture as MorningDocument
const withPayment = (payment: object) =>
  fromMorningDocument({ ...doc, payment: [{ type: 3, price: 100, ...payment }] })

describe('fromMorningDocument', () => {
  it.each([
    [0, 'approved'],
    [1, 'approved'],
    [2, 'approved'],
    [3, 'refunded'],
    [4, 'refunded'],
  ])('maps document status %i to %s', (status, expected) => {
    expect(fromMorningDocument({ ...doc, status }).status).toBe(expected)
  })

  it.each([330, 410])('maps reversal document type %i to refunded', (type) => {
    expect(fromMorningDocument({ ...doc, type }).status).toBe('refunded')
  })

  it.each([
    [{ type: 3 }, 'credit_card'],
    [{ type: 4 }, 'bank_transfer'],
    [{ type: 5 }, 'paypal'],
    [{ type: 10, appType: 1 }, 'bit'],
    [{ type: 10, appType: 5 }, 'google_pay'],
    [{ type: 10, appType: 6 }, 'apple_pay'],
  ])('maps payment %o to %s', (payment, expected) => {
    expect(withPayment(payment).paymentMethod).toBe(expected)
  })

  it.each([
    [0, undefined],
    [1, 'isracard'],
    [2, 'visa'],
    [4, 'amex'],
    ['visa', 'visa'],
  ])('maps card type %s to %s', (cardType, expected) => {
    expect(withPayment({ cardType }).cardBrand).toBe(expected)
  })

  it('returns the ids of linked documents', () => {
    const tx = fromMorningDocument({ ...doc, linkedDocuments: [{ id: 'linked-1' }] })
    expect(tx.morning?.linkedDocuments).toEqual(['linked-1'])
  })
})
