// Browsers name the page's site on every request; Bun does not. Import this before the
// Colyseus SDK so local requests carry the `Origin` the server checks.

function originOf(url: string | URL): string | null {
  const { protocol, host, hostname } = new URL(url)
  return hostname === '127.0.0.1' ? `${protocol.replace('ws', 'http')}//${host}` : null
}

const plainFetch = globalThis.fetch
globalThis.fetch = Object.assign(
  (input: RequestInfo | URL, init?: RequestInit) => {
    const origin = originOf(input instanceof Request ? input.url : input)
    if (!origin) return plainFetch(input, init)
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
    if (!headers.has('origin')) headers.set('origin', origin)
    return plainFetch(input, { ...init, headers })
  },
  { preconnect: plainFetch.preconnect },
)

const PlainWebSocket = globalThis.WebSocket
globalThis.WebSocket = class extends PlainWebSocket {
  constructor(url: string | URL) {
    const origin = originOf(url)
    // Bun accepts headers here, which the browser typings do not know about.
    super(url, (origin ? { headers: { origin } } : undefined) as unknown as string[])
  }
}
