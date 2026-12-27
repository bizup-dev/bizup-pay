import { describe, it, expect, vi } from 'vitest'
import { IcountProvider } from '../provider.js'
import docInfoResponse from '../__fixtures__/doc-info-response.json'

function setup() {
  const http = vi.fn(async (url: string) => ({
    ok: true,
    status: 200,
    json: async () => {
      if (url.endsWith('/auth/login')) return { status: true, reason: 'OK', sid: 'sid' }
      if (url.endsWith('/doc/info')) return docInfoResponse
      return {
        status: true,
        reason: 'OK',
        cancellation_doctype: 'refund',
        cancellation_docnum: 7,
      }
    },
  }))
  const provider = new IcountProvider({ cid: 'test', accessToken: 'tok', paypageId: 2 }, http)
  const cancelCalls = () => http.mock.calls.filter(([url]) => url.endsWith('/doc/cancel'))
  return { provider, cancelCalls }
}

describe('IcountProvider.refund', () => {
  it.each([undefined, 79.9])('refunds the full transaction (amount: %s)', async (amount) => {
    const { provider, cancelCalls } = setup()
    const refund = await provider.refund({ transactionId: 'invrec-1001', amount })

    expect(cancelCalls()).toHaveLength(1)
    expect(refund.id).toBe('refund-7')
    expect(refund.amount).toBe(79.9)
  })

  it('refuses a partial refund without cancelling the document', async () => {
    const { provider, cancelCalls } = setup()

    await expect(
      provider.refund({ transactionId: 'invrec-1001', amount: 10 }),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_OPERATION' })
    expect(cancelCalls()).toHaveLength(0)
  })
})
