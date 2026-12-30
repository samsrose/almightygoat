import { describe, expect, test } from 'bun:test'
import { takeDiscordSessionToken } from '../src/sdk/discord'
import type { ServerEnv } from '../src/server/api/index'
import {
  FREEBUFF_GAME_TOKEN_ISSUER,
  FREEBUFF_GAME_TOKEN_TYP,
  type PublicRsaJwk,
} from '../src/server/api/verify-game-token'
import { createTestApi, createTestDatabase, serveTestSite } from './support/server'

describe('API Bearer Auth, Framing Headers, Discord Sign-in & Leaderboards', () => {
  test('API enforces Bearer auth, omits X-Frame-Options, and sets CSP frame-ancestors', async () => {
    const app = createTestApi()
    const env: ServerEnv = {
      APP_ORIGIN: 'http://127.0.0.1:5189',
      db: createTestDatabase(),
      serveSite: serveTestSite,
    }

    // 1. Health check, website responses & Framing headers
    const healthRes = await app.fetch(new Request('http://127.0.0.1:5189/healthz'), env)
    expect(healthRes.status).toBe(200)
    expect(healthRes.headers.get('X-Frame-Options')).toBeNull()
    expect(healthRes.headers.get('Content-Security-Policy')).toContain('frame-ancestors')
    expect(healthRes.headers.get('Content-Security-Policy')).toContain('https://freebuff.com')

    // Framing headers are replaced on the website's own responses.
    const siteEnv: ServerEnv = {
      ...env,
      serveSite: async () =>
        new Response('<html></html>', {
          headers: { 'Content-Type': 'text/html', 'X-Frame-Options': 'SAMEORIGIN' },
        }),
    }
    const pageRes = await app.fetch(new Request('http://127.0.0.1:5189/'), siteEnv)
    expect(pageRes.status).toBe(200)
    expect(pageRes.headers.get('X-Frame-Options')).toBeNull()
    expect(pageRes.headers.get('Content-Security-Policy')).toContain('frame-ancestors')

    // 2. Unauthenticated write refused (401)
    const unauth = await app.fetch(
      new Request('http://127.0.0.1:5189/api/leaderboard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1:5189' },
        body: JSON.stringify({ board: 'global', score: 10 }),
      }),
      env,
    )
    expect(unauth.status).toBe(401)

    // 3. Mint Bearer session token (zero cookies!)
    const sessRes = await app.fetch(
      new Request('http://127.0.0.1:5189/api/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1:5189' },
        body: JSON.stringify({ handle: 'ladder_hero', displayName: 'Ladder Hero' }),
      }),
      env,
    )
    expect(sessRes.status).toBe(200)
    const sess = (await sessRes.json()) as { token: string; playerId: string; authenticated: boolean }
    expect(sess.token.startsWith('fbs_')).toBe(true)
    expect(sess.playerId.startsWith('guest:')).toBe(true)
    expect(sess.authenticated).toBe(false)

    // 4. Submit score & feedback -> verify leaderboard & admin metrics
    const scoreRes = await app.fetch(
      new Request('http://127.0.0.1:5189/api/leaderboard', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'http://127.0.0.1:5189',
          Authorization: `Bearer ${sess.token}`,
        },
        body: JSON.stringify({ board: 'global', score: 9999 }),
      }),
      env,
    )
    expect(scoreRes.status).toBe(200)

    const lbRes = await app.fetch(
      new Request('http://127.0.0.1:5189/api/leaderboard?board=global'),
      env,
    )
    const lb = (await lbRes.json()) as { entries: Array<{ handle: string; score: number }> }
    expect(lb.entries[0].handle).toBe('ladder_hero')
    expect(lb.entries[0].score).toBe(9999)
  })

  test('GET /api/admin/metrics answers only when ADMIN_METRICS_SECRET is set and x-admin-secret matches it', async () => {
    const app = createTestApi()
    const read = (env: ServerEnv, secret?: string) =>
      app.fetch(
        new Request('http://127.0.0.1:5189/api/admin/metrics', {
          headers: secret ? { 'x-admin-secret': secret } : {},
        }),
        env,
      )
    const unset: ServerEnv = {
      APP_ORIGIN: 'http://127.0.0.1:5189',
      db: createTestDatabase(),
      serveSite: serveTestSite,
    }
    expect((await read(unset)).status).toBe(401)
    expect((await read(unset, 'anything')).status).toBe(401)

    const env: ServerEnv = { ...unset, ADMIN_METRICS_SECRET: 'metrics-secret' }
    expect((await read(env)).status).toBe(401)
    expect((await read(env, 'wrong-secret')).status).toBe(401)
    expect((await read(env, 'metrics-secre')).status).toBe(401)
    const ok = await read(env, 'metrics-secret')
    expect(ok.status).toBe(200)
    expect(((await ok.json()) as { worlds: number }).worlds).toBe(0)
  })

  test('takeDiscordSessionToken reads and removes the Discord web login token from the URL fragment', () => {
    const holder = globalThis as unknown as { window?: unknown }
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'window')
    const replaced: string[] = []
    const stubWindow = (hash: string) => ({
      location: { hash, pathname: '/', search: '?room=ABCD' },
      history: {
        replaceState: (_data: unknown, _unused: string, url: string) => {
          replaced.push(url)
        },
      },
    })
    const setWindow = (value: unknown) => {
      Object.defineProperty(globalThis, 'window', {
        value,
        configurable: true,
        writable: true,
      })
    }
    try {
      const token = `fbs_${'a'.repeat(32)}`
      setWindow(stubWindow(`#discord_session=${token}`))
      expect(takeDiscordSessionToken()).toBe(token)
      expect(replaced).toEqual(['/?room=ABCD'])

      replaced.length = 0
      setWindow(stubWindow('#discord_session=not-a-session'))
      expect(takeDiscordSessionToken()).toBeNull()
      expect(replaced).toEqual(['/?room=ABCD'])

      replaced.length = 0
      setWindow(stubWindow(''))
      expect(takeDiscordSessionToken()).toBeNull()
      expect(replaced).toEqual([])
    } finally {
      if (descriptor) Object.defineProperty(globalThis, 'window', descriptor)
      else delete holder.window
    }
  })

  test('Discord OAuth: /api/discord/login installs the app to a server; callback signs the browser in with the Discord name', async () => {
    const CLIENT_ID = '1585867497284968541'
    const SITE = 'https://95.179.178.176'
    const tokenRequests: URLSearchParams[] = []
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url === 'https://discord.com/api/oauth2/token') {
        const form = new URLSearchParams(String(init?.body ?? ''))
        tokenRequests.push(form)
        if (init?.method === 'POST' && form.get('code') === 'web-code') {
          return Response.json({ access_token: 'web-access-token', token_type: 'Bearer' })
        }
        return Response.json({ error: 'invalid_grant' }, { status: 400 })
      }
      if (url === 'https://discord.com/api/users/@me') {
        const auth = new Headers(init?.headers).get('authorization')
        if (auth === 'Bearer web-access-token') {
          return Response.json({ id: '424242', username: 'webgoat', global_name: 'Web Goat' })
        }
        return Response.json({ message: '401: Unauthorized' }, { status: 401 })
      }
      return Response.json({ message: 'unexpected url' }, { status: 500 })
    }) as typeof fetch
    const app = createTestApi({ fetchImpl })
    const env: ServerEnv = {
      APP_ORIGIN: SITE,
      DISCORD_CLIENT_ID: CLIENT_ID,
      DISCORD_CLIENT_SECRET: 'secret',
      db: createTestDatabase(),
      serveSite: serveTestSite,
    }

    // 1. Login sends the browser to Discord with the server-install scope and a CSRF state cookie.
    const loginRes = await app.fetch(new Request(`${SITE}/api/discord/login`), env)
    expect(loginRes.status).toBe(302)
    const loginUrl = new URL(loginRes.headers.get('location') ?? '')
    expect(loginUrl.origin + loginUrl.pathname).toBe('https://discord.com/oauth2/authorize')
    expect(loginUrl.searchParams.get('client_id')).toBe(CLIENT_ID)
    expect(loginUrl.searchParams.get('response_type')).toBe('code')
    expect(loginUrl.searchParams.get('redirect_uri')).toBe(`${SITE}/api/discord/callback`)
    expect(loginUrl.searchParams.get('scope')).toBe('identify applications.commands bot')
    expect(loginUrl.searchParams.get('integration_type')).toBe('0')
    expect(loginUrl.searchParams.get('prompt')).toBe('consent')
    const state = loginUrl.searchParams.get('state') ?? ''
    expect(state).toMatch(/^[0-9a-f]{32}$/)
    const loginCookie = loginRes.headers.get('set-cookie') ?? ''
    expect(loginCookie).toContain(`discord_oauth_state=${state}`)
    expect(loginCookie).toContain('HttpOnly')
    expect(loginCookie).toContain('SameSite=Lax')
    expect(loginCookie).toContain('Secure')

    // 2. Callback refuses a missing cookie, a wrong state, a cancelled consent and a missing code,
    //    and sends an authorize link built outside the game (no state) to /api/discord/login.
    const callback = (query: string, cookie?: string) =>
      app.fetch(
        new Request(`${SITE}/api/discord/callback?${query}`, {
          headers: cookie ? { Cookie: cookie } : {},
        }),
        env,
      )
    const missingState = await callback(`code=web-code&state=${state}`)
    expect(missingState.status).toBe(400)
    expect(missingState.headers.get('set-cookie') ?? '').toContain('Max-Age=0')
    expect(await missingState.text()).toContain(`${SITE}/api/discord/login`)
    expect((await callback(`code=web-code&state=${state}`, 'discord_oauth_state=other')).status).toBe(400)
    const denied = await callback(`error=access_denied&state=${state}`, `discord_oauth_state=${state}`)
    expect(denied.status).toBe(400)
    expect(denied.headers.get('set-cookie') ?? '').toContain('Max-Age=0')
    expect(await denied.text()).toContain('Try Discord sign-in again')
    const setCookies = (res: Response) =>
      typeof res.headers.getSetCookie === 'function'
        ? res.headers.getSetCookie().join('\n')
        : (res.headers.get('set-cookie') ?? '')
    const noState = await callback('code=web-code')
    expect(noState.status).toBe(302)
    expect(noState.headers.get('location')).toBe(`${SITE}/api/discord/login`)
    expect(setCookies(noState)).toContain('discord_oauth_state=; ')
    expect(setCookies(noState)).toContain('discord_oauth_retry=1; ')
    const bare = await callback('')
    expect(bare.status).toBe(302)
    expect(bare.headers.get('location')).toBe(`${SITE}/api/discord/login`)
    // A second stateless callback with the retry marker stops instead of looping.
    const looped = await callback('code=web-code', 'discord_oauth_retry=1')
    expect(looped.status).toBe(400)
    expect(await looped.text()).toContain('Try Discord sign-in again')
    expect(setCookies(looped)).toContain('discord_oauth_retry=; ')
    const noCode = await callback(`state=${state}`, `discord_oauth_state=${state}`)
    expect(noCode.status).toBe(400)
    expect(noCode.headers.get('set-cookie') ?? '').toContain('Max-Age=0')

    // 3. A valid callback swaps the code with the matching redirect URI and returns signed in.
    const okRes = await callback(`code=web-code&state=${state}`, `discord_oauth_state=${state}`)
    expect(okRes.status).toBe(302)
    const returnUrl = okRes.headers.get('location') ?? ''
    expect(returnUrl.startsWith(`${SITE}/#discord_session=fbs_`)).toBe(true)
    expect(okRes.headers.get('set-cookie') ?? '').toContain('Max-Age=0')
    const exchanged = tokenRequests.at(-1)
    expect(exchanged?.get('redirect_uri')).toBe(`${SITE}/api/discord/callback`)
    expect(exchanged?.get('client_secret')).toBe('secret')
    expect(exchanged?.get('grant_type')).toBe('authorization_code')
    const sessionToken = decodeURIComponent(returnUrl.split('#discord_session=')[1] ?? '')

    // 4. Guest progress from this browser merges into the Discord account; the page renews the
    //    session at /api/session: the player stays the Discord account and name.
    const guestRes = await app.fetch(
      new Request(`${SITE}/api/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: SITE },
        body: JSON.stringify({ handle: 'guestweb', displayName: 'Guest Web' }),
      }),
      env,
    )
    expect(guestRes.status).toBe(200)
    const guest = (await guestRes.json()) as { token: string }
    const adoptRes = await app.fetch(
      new Request(`${SITE}/api/session`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: SITE,
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({
          handle: 'chosen',
          displayName: 'Chosen Name',
          mergeGuestToken: guest.token,
        }),
      }),
      env,
    )
    expect(adoptRes.status).toBe(200)
    const player = (await adoptRes.json()) as {
      playerId: string
      displayName: string
      handle: string
      authenticated: boolean
      mergedGuest: boolean
    }
    expect(player.playerId).toBe('discord:424242')
    expect(player.displayName).toBe('Web Goat')
    expect(player.handle).toBe('webgoat')
    expect(player.authenticated).toBe(true)
    expect(player.mergedGuest).toBe(true)

    // 5. A code Discord refuses gives a failed-login page, not a session.
    const badRes = await callback('code=bad-code&state=' + state, `discord_oauth_state=${state}`)
    expect(badRes.status).toBe(502)

    // 6. Without Discord credentials the route explains the setup instead of redirecting.
    const unconfigured = await app.fetch(new Request(`${SITE}/api/discord/login`), {
      ...env,
      DISCORD_CLIENT_SECRET: '',
    })
    expect(unconfigured.status).toBe(503)
  })

  test('Discord Activity: server binds session to the Discord user and name; proxy origin gets writes', async () => {
    const CLIENT_ID = '1585867497284968541'
    const SITE = 'https://95.179.178.176'
    const DISCORD_ORIGIN = `https://${CLIENT_ID}.discordsays.com`
    const discordCalls: string[] = []
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url === 'https://discord.com/api/users/@me') {
        const auth = new Headers(init?.headers).get('authorization') ?? ''
        discordCalls.push(auth)
        if (auth === 'Bearer good-discord-token') {
          return Response.json({
            id: CLIENT_ID,
            username: 'goatlord',
            global_name: 'Goat Lord',
            avatar: 'a_abcdef123456',
          })
        }
        return Response.json({ message: '401: Unauthorized' }, { status: 401 })
      }
      return Response.json({ message: 'unexpected url' }, { status: 500 })
    }) as typeof fetch
    const app = createTestApi({ fetchImpl })
    const env: ServerEnv = {
      APP_ORIGIN: SITE,
      DISCORD_CLIENT_ID: CLIENT_ID,
      DISCORD_CLIENT_SECRET: 'secret',
      db: createTestDatabase(),
      serveSite: serveTestSite,
    }
    const postSession = (origin: string, body: Record<string, unknown>, token?: string) =>
      app.fetch(
        new Request(`${SITE}/api/session`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: origin,
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify(body),
        }),
        env,
      )

    // 0. A browser that played as a guest before (stored guest session).
    const guestRes = await postSession(DISCORD_ORIGIN, { handle: 'guestguy', displayName: 'Guest Guy' })
    expect(guestRes.status).toBe(200)
    const guest = (await guestRes.json()) as { token: string }

    // 1. Discord sign-in: the access token is checked with Discord, and the Discord account
    //    decides the player id, handle and game name. Client-sent names are ignored.
    const sessRes = await postSession(DISCORD_ORIGIN, {
      discordAccessToken: 'good-discord-token',
      handle: 'chosen',
      displayName: 'Chosen Name',
      mergeGuestToken: guest.token,
    })
    expect(sessRes.status).toBe(200)
    const sess = (await sessRes.json()) as {
      token: string
      playerId: string
      handle: string
      displayName: string
      authenticated: boolean
      mergedGuest: boolean
    }
    expect(sess.playerId).toBe(`discord:${CLIENT_ID}`)
    expect(sess.displayName).toBe('Goat Lord')
    expect(sess.handle).toBe('goatlord')
    expect(sess.authenticated).toBe(true)
    expect(sess.mergedGuest).toBe(true)
    expect(discordCalls).toEqual(['Bearer good-discord-token'])
    const auth = { Authorization: `Bearer ${sess.token}`, 'Content-Type': 'application/json' }

    // 2. A Discord session cannot be renamed, even when a new token is minted.
    const renameRes = await postSession(
      DISCORD_ORIGIN,
      { handle: 'hacker', displayName: 'Hacker' },
      sess.token,
    )
    expect(renameRes.status).toBe(200)
    const renamed = (await renameRes.json()) as { playerId: string; handle: string; displayName: string }
    expect(renamed.playerId).toBe(`discord:${CLIENT_ID}`)
    expect(renamed.handle).toBe('goatlord')
    expect(renamed.displayName).toBe('Goat Lord')

    // 3. A refused Discord token and a Discord token sent outside the Activity are rejected.
    const badToken = await postSession(DISCORD_ORIGIN, { discordAccessToken: 'bad-discord-token' })
    expect(badToken.status).toBe(401)
    const wrongOrigin = await postSession(SITE, { discordAccessToken: 'good-discord-token' })
    expect(wrongOrigin.status).toBe(403)

    // 4. Writes through the Discord proxy are accepted; other origins are refused.
    const postScore = (origin: string, siteEnv = env) =>
      app.fetch(
        new Request(`${SITE}/api/leaderboard`, {
          method: 'POST',
          headers: { ...auth, Origin: origin },
          body: JSON.stringify({ board: 'global', score: 120 }),
        }),
        siteEnv,
      )
    expect((await postScore(DISCORD_ORIGIN)).status).toBe(200)
    expect((await postScore('https://999999999999999999.discordsays.com')).status).toBe(403)
    const evilRes = await postSession('https://evil.example', { displayName: 'Mallory' })
    expect(evilRes.status).toBe(403)

    // 5. Without a configured Discord client id the proxy origin is just another origin.
    const withoutDiscord = { ...env, DISCORD_CLIENT_ID: undefined }
    expect((await postScore(DISCORD_ORIGIN, withoutDiscord)).status).toBe(403)
  })

  test('verifies RS256 bridge JWTs locked strictly to minicraft-skyward origin and rejects forged/other-site tokens', async () => {
    const SITE_ORIGIN = 'https://webprojecthosting.com'
    const OTHER_ORIGIN = 'https://other.example.com'
    const toB64Url = (bytes: Uint8Array) => {
      let s = ''
      for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]!)
      return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    }
    const pair = await crypto.subtle.generateKey(
      {
        name: 'RSASSA-PKCS1-v1_5',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256',
      },
      true,
      ['sign', 'verify'],
    )
    const pub = (await crypto.subtle.exportKey('jwk', pair.publicKey)) as PublicRsaJwk
    const publicJwk: PublicRsaJwk = { kty: 'RSA', kid: 'mc-k1', use: 'sig', alg: 'RS256', n: pub.n, e: pub.e }

    const signForAud = async (aud: string) => {
      const nowSec = Math.floor(Date.now() / 1000)
      const head = toB64Url(
        new TextEncoder().encode(JSON.stringify({ alg: 'RS256', typ: FREEBUFF_GAME_TOKEN_TYP, kid: 'mc-k1' })),
      )
      const body = toB64Url(
        new TextEncoder().encode(
          JSON.stringify({
            iss: FREEBUFF_GAME_TOKEN_ISSUER,
            aud,
            sub: 'pairwiseSub_Mini001',
            postId: '33333333-3333-4333-8333-333333333333',
            handle: 'sky_victor',
            name: 'Sky Victor',
            iat: nowSec - 10,
            exp: nowSec + 890,
          }),
        ),
      )
      const input = new TextEncoder().encode(`${head}.${body}`)
      const buf = new Uint8Array(new ArrayBuffer(input.byteLength))
      buf.set(input)
      const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, buf)
      return `${head}.${body}.${toB64Url(new Uint8Array(sig))}`
    }

    const app = createTestApi({ jwks: { keys: [publicJwk] } })
    const env: ServerEnv = {
      APP_ORIGIN: SITE_ORIGIN,
      db: createTestDatabase(),
      serveSite: serveTestSite,
    }

    const validToken = await signForAud(SITE_ORIGIN)
    const wrongSiteToken = await signForAud(OTHER_ORIGIN)

    const okRes = await app.fetch(
      new Request(`${SITE_ORIGIN}/api/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: SITE_ORIGIN },
        body: JSON.stringify({ bridgeToken: validToken }),
      }),
      env,
    )
    expect(okRes.status).toBe(200)
    const ok = (await okRes.json()) as { playerId: string; authenticated: boolean; token: string }
    expect(ok.playerId).toBe('fb:pairwiseSub_Mini001')
    expect(ok.authenticated).toBe(true)
    expect(ok.token.startsWith('fbs_')).toBe(true)

    const wrongRes = await app.fetch(
      new Request(`${SITE_ORIGIN}/api/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: SITE_ORIGIN },
        body: JSON.stringify({ bridgeToken: wrongSiteToken }),
      }),
      env,
    )
    expect(wrongRes.status).toBe(401)

    const forgedRes = await app.fetch(
      new Request(`${SITE_ORIGIN}/api/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: SITE_ORIGIN },
        body: JSON.stringify({ bridgeToken: 'a'.repeat(30) }),
      }),
      env,
    )
    expect(forgedRes.status).toBe(401)
  })
})
