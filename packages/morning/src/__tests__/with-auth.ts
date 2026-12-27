import type { HttpClient } from '../provider.js'

/** Answers the OAuth token request and passes every other call to `api` */
export function withAuth(api: HttpClient): HttpClient {
  return async (url, options) => {
    if (url.endsWith('/idp/v1/oauth/token')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          accessToken: 'test-access-token',
          tokenType: 'Bearer',
          expiresAt: Math.floor(Date.now() / 1000) + 3600,
        }),
      }
    }
    return api(url, options)
  }
}
