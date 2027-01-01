import { describe, it, expect, vi } from 'vitest'
import { MorningProvider } from '../provider.js'
import { withAuth } from './with-auth.js'
import getDocumentResponse from '../__fixtures__/get-document-response.json'

const defaultConfig = {
  apiKey: 'test-key',
  apiSecret: 'test-secret',
  baseUrl: 'https://sandbox.d.greeninvoice.co.il/api/v1',
}

// POST /documents returns a summary without amount or creationDate
const creditNoteResponse = {
  id: 'cn-new-uuid-001',
  number: 43,
  type: 330,
  signed: true,
  lang: 'he',
  client: { id: 'c7b3d8e0-5772-4b34-8f52-cc3b0a3b4e57' },
  url: { origin: 'https://example.com/origin' },
}

describe('MorningProvider.refund', () => {
  it('should fetch original document then create credit note', async () => {
    const httpClient = vi.fn().mockImplementation((url: string, options: { method: string }) => {
      if (options.method === 'GET') {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve(getDocumentResponse),
        })
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(creditNoteResponse),
      })
    })
    const provider = new MorningProvider(defaultConfig, withAuth(httpClient))

    const refund = await provider.refund({
      transactionId: 'd290f1ee-6c54-4b01-90e6-d701748f0851',
    })

    expect(httpClient).toHaveBeenCalledTimes(2)

    // First call: GET document
    expect(httpClient.mock.calls[0][1].method).toBe('GET')

    // Second call: POST credit note
    const [postUrl, postOptions] = httpClient.mock.calls[1]
    expect(postUrl).toContain('/documents')
    expect(postOptions.method).toBe('POST')

    const body = JSON.parse(postOptions.body)
    expect(body.type).toBe(330)
    expect(body.income[0].price).toBe(100)
    expect(body.income[0].vatType).toBe(1) // VAT included
  })

  it('should return BizupRefund on full refund', async () => {
    const httpClient = vi.fn().mockImplementation((_url: string, options: { method: string }) => {
      if (options.method === 'GET') {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve(getDocumentResponse),
        })
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(creditNoteResponse),
      })
    })
    const provider = new MorningProvider(defaultConfig, withAuth(httpClient))

    const refund = await provider.refund({
      transactionId: 'd290f1ee-6c54-4b01-90e6-d701748f0851',
    })

    expect(refund.id).toBe('cn-new-uuid-001')
    expect(refund.transactionId).toBe('d290f1ee-6c54-4b01-90e6-d701748f0851')
    expect(refund.amount).toBe(100)
    expect(refund.status).toBe('completed')
    expect(refund.createdAt.getTime()).not.toBeNaN()
  })

  it('should support partial refund', async () => {
    const httpClient = vi.fn().mockImplementation((_url: string, options: { method: string }) => {
      if (options.method === 'GET') {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve(getDocumentResponse),
        })
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(creditNoteResponse),
      })
    })
    const provider = new MorningProvider(defaultConfig, withAuth(httpClient))

    const refund = await provider.refund({
      transactionId: 'd290f1ee-6c54-4b01-90e6-d701748f0851',
      amount: 50,
    })

    const body = JSON.parse(httpClient.mock.calls[1][1].body)
    expect(body.income[0].price).toBe(50)
    expect(refund.amount).toBe(50)
  })

  it.each([400, 405, 600])('refuses to credit a receipt of type %i', async (type) => {
    const httpClient = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ ...getDocumentResponse, type }),
    })
    const provider = new MorningProvider(defaultConfig, withAuth(httpClient))

    await expect(provider.refund({ transactionId: 'receipt-1' })).rejects.toMatchObject({
      code: 'UNSUPPORTED_OPERATION',
    })
    expect(httpClient.mock.calls.every(([, options]) => options.method === 'GET')).toBe(true)
  })
})
