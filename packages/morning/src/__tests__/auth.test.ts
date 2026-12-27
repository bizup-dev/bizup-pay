import { describe, it, expect, vi } from 'vitest'
import { MorningProvider, type HttpClient } from '../provider.js'
import getDocumentResponse from '../__fixtures__/get-document-response.json'

const credentials = { apiKey: 'client-id', apiSecret: 'client-secret' }
const PRODUCTION = 'https://api.greeninvoice.co.il/api/v1'
const SANDBOX = 'https://sandbox.d.greeninvoice.co.il/api/v1'

function reply(status: number, body: unknown) {
  return { ok: status < 300, status, json: async () => body }
}

/** Issues token-1, token-2, ...; `api` answers all other calls */
function fakeMorning(
  api: (token: string) => ReturnType<typeof reply> = () => reply(200, getDocumentResponse),
  ttlSeconds = 3600,
) {
  let issued = 0
  const http = vi.fn<HttpClient>(async (url, options) => {
    if (url.endsWith('/idp/v1/oauth/token')) {
      return reply(200, {
        accessToken: `token-${++issued}`,
        tokenType: 'Bearer',
        expiresAt: Math.floor(Date.now() / 1000) + ttlSeconds,
      })
    }
    return api(options.headers.Authorization.replace('Bearer ', ''))
  })
  const tokenCalls = () => http.mock.calls.filter(([url]) => url.endsWith('/oauth/token'))
  return { http, tokenCalls }
}

describe('MorningProvider auth', () => {
  it.each([
    [undefined, 'https://api.morning.co/idp/v1/oauth/token'],
    [PRODUCTION, 'https://api.morning.co/idp/v1/oauth/token'],
    [SANDBOX, 'https://api.sandbox.morning.dev/idp/v1/oauth/token'],
    ['http://localhost:4100/api/v1', 'http://localhost:4100/idp/v1/oauth/token'],
  ])('requests a client_credentials token for baseUrl %s', async (baseUrl, expected) => {
    const { http, tokenCalls } = fakeMorning()
    await new MorningProvider({ ...credentials, baseUrl }, http).getTransaction('doc')

    const [url, options] = tokenCalls()[0]
    expect(url).toBe(expected)
    expect(JSON.parse(options.body!)).toEqual({
      grant_type: 'client_credentials',
      client_id: 'client-id',
      client_secret: 'client-secret',
    })
  })

  it('shares one token between concurrent and later calls', async () => {
    const { http, tokenCalls } = fakeMorning()
    const provider = new MorningProvider(credentials, http)

    await Promise.all([provider.getTransaction('a'), provider.getTransaction('b')])
    await provider.getTransaction('c')

    expect(tokenCalls()).toHaveLength(1)
  })

  it('requests a new token when the current one is about to expire', async () => {
    const { http, tokenCalls } = fakeMorning(undefined, 30)
    const provider = new MorningProvider(credentials, http)

    await provider.getTransaction('a')
    await provider.getTransaction('b')

    expect(tokenCalls().length).toBeGreaterThan(1)
  })

  it('gets a new token and retries once on 401', async () => {
    const { http, tokenCalls } = fakeMorning((token) =>
      token === 'token-1' ? reply(401, {}) : reply(200, getDocumentResponse),
    )
    const tx = await new MorningProvider(credentials, http).getTransaction('doc')

    expect(tx.amount).toBe(100)
    expect(tokenCalls()).toHaveLength(2)
  })

  it('gives up when the new token is rejected too', async () => {
    const { http } = fakeMorning(() => reply(401, {}))
    await expect(
      new MorningProvider(credentials, http).getTransaction('doc'),
    ).rejects.toMatchObject({ code: 'PROVIDER_ERROR' })
  })

  it('reports rejected credentials as INVALID_CONFIG', async () => {
    const http = vi.fn<HttpClient>(async () =>
      reply(401, { error: 'invalid_client', error_description: 'Invalid client credentials' }),
    )
    await expect(
      new MorningProvider(credentials, http).getTransaction('doc'),
    ).rejects.toMatchObject({
      code: 'INVALID_CONFIG',
      message: 'Morning auth failed (401): Invalid client credentials',
    })
  })
})
