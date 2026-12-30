import { beforeAll, describe, expect, test } from 'bun:test'
import { emptyProfile } from '../src/game/profile'
import type { ServerEnv } from '../src/server/api/index'
import {
  FREEBUFF_GAME_TOKEN_ISSUER,
  FREEBUFF_GAME_TOKEN_TYP,
  type PublicRsaJwk,
} from '../src/server/api/verify-game-token'
import { createTestApi, createTestDatabase, serveTestSite } from './support/server'

const SITE = 'https://webprojecthosting.com'

function b64url(bytes: Uint8Array): string {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

let publicJwk: PublicRsaJwk
let privateKey: CryptoKey

beforeAll(async () => {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  )
  const pub = (await crypto.subtle.exportKey('jwk', pair.publicKey)) as PublicRsaJwk
  publicJwk = { kty: 'RSA', kid: 'acct-k1', use: 'sig', alg: 'RS256', n: pub.n, e: pub.e }
  privateKey = pair.privateKey
})

/** A Community bridge token like freebuff.com signs it (test key, never a real one). */
async function bridgeToken(claims: { sub: string; handle: string; name: string }): Promise<string> {
  const now = Math.floor(Date.now() / 1000)
  const enc = (v: unknown) => b64url(new TextEncoder().encode(JSON.stringify(v)))
  const head = enc({ alg: 'RS256', typ: FREEBUFF_GAME_TOKEN_TYP, kid: 'acct-k1' })
  const body = enc({
    iss: FREEBUFF_GAME_TOKEN_ISSUER,
    aud: SITE,
    sub: claims.sub,
    postId: '01a24414-67e6-4947-8b3e-1a29c5269db7',
    handle: claims.handle,
    name: claims.name,
    iat: now - 5,
    exp: now + 600,
  })
  const input = new TextEncoder().encode(`${head}.${body}`)
  const buf = new Uint8Array(new ArrayBuffer(input.byteLength))
  buf.set(input)
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, buf)
  return `${head}.${body}.${b64url(new Uint8Array(sig))}`
}

function setup() {
  const app = createTestApi({ jwks: { keys: [publicJwk] } })
  const env: ServerEnv = {
    APP_ORIGIN: SITE,
    db: createTestDatabase(),
    serveSite: serveTestSite,
  }
  const call = async (method: string, path: string, opts: { token?: string; body?: unknown } = {}) => {
    const headers: Record<string, string> = { Origin: SITE }
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json'
    const res = await app.fetch(
      new Request(`${SITE}${path}`, {
        method,
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      }),
      env,
    )
    return { status: res.status, json: (await res.json().catch(() => null)) as any }
  }
  const session = async (body: Record<string, unknown>, token?: string) => {
    const res = await call('POST', '/api/session', { body, token })
    expect(res.status).toBe(200)
    return res.json as {
      token: string
      playerId: string
      handle: string
      displayName: string
      authenticated: boolean
      mergedGuest: boolean
    }
  }
  const board = async (id: string) =>
    (await call('GET', `/api/leaderboard?board=${id}`)).json.entries.map(
      (e: { handle: string; score: number }) => `${e.handle}:${e.score}`,
    )
  return { call, session, board }
}

describe('Freebuff accounts through the fb-game-v1 bridge', () => {
  test('a bridged player gets their own profile, saves and board rows under their Freebuff name', async () => {
    const { call, session, board } = setup()
    const jwt = await bridgeToken({ sub: 'pairwiseKairo0001', handle: 'kairo_99', name: 'Kairo' })
    const acct = await session({ bridgeToken: jwt, handle: 'crafter_1234', displayName: 'Crafter_1234' })
    expect(acct.playerId).toBe('fb:pairwiseKairo0001')
    expect(acct.authenticated).toBe(true)
    expect([acct.handle, acct.displayName]).toEqual(['kairo_99', 'Kairo'])

    const profile = emptyProfile()
    profile.bests.depth = 2
    await call('POST', '/api/profile', { token: acct.token, body: profile })
    await call('PUT', '/api/save/survival.solo', { token: acct.token, body: { v: 1, slot: 'survival.solo', playSec: 30 } })
    await call('POST', '/api/leaderboard', { token: acct.token, body: { board: 'depth', score: 2 } })
    expect(await board('depth')).toEqual(['kairo_99:2'])

    // Renewing the session without a bridge token keeps the account and its Freebuff name.
    const renewed = await session({ handle: 'Impostor', displayName: 'Impostor' }, acct.token)
    expect([renewed.playerId, renewed.handle, renewed.displayName]).toEqual(['fb:pairwiseKairo0001', 'kairo_99', 'Kairo'])
    expect((await call('GET', '/api/profile', { token: renewed.token })).json.profile.bests.depth).toBe(2)
    expect((await call('GET', '/api/save/survival.solo', { token: renewed.token })).json.save.playSec).toBe(30)

    // Another Freebuff player is a different identity with an empty profile.
    const other = await session({ bridgeToken: await bridgeToken({ sub: 'pairwiseOther0002', handle: 'nova', name: 'Nova' }) })
    expect((await call('GET', '/api/profile', { token: other.token })).json.profile).toBeNull()
  })

  test("a guest's progress and bests carry over to the account once, losing nothing on either side", async () => {
    const { call, session, board } = setup()

    // Played as a guest first.
    const guest = await session({ handle: 'HostA', displayName: 'HostA' })
    const gp = emptyProfile()
    gp.tutorialDone = true
    gp.bests.global = 500
    gp.bests.days = 3
    gp.bossesDefeated = ['air_wizard']
    gp.worlds['survival.solo'] = { day: 3, score: 500, plane: -1, playSec: 900, savedAt: 1 }
    await call('POST', '/api/profile', { token: guest.token, body: gp })
    await call('PUT', '/api/save/survival.solo', { token: guest.token, body: { v: 1, slot: 'survival.solo', playSec: 900, who: 'guest' } })
    await call('PUT', '/api/save/creative.solo', { token: guest.token, body: { v: 1, slot: 'creative.solo', playSec: 50, who: 'guest' } })
    await call('POST', '/api/leaderboard', { token: guest.token, body: { board: 'global', score: 500 } })
    await call('POST', '/api/leaderboard', { token: guest.token, body: { board: 'days', score: 3 } })

    // The account already had progress of its own elsewhere.
    const jwt = await bridgeToken({ sub: 'pairwiseKairo0001', handle: 'kairo_99', name: 'Kairo' })
    const before = await session({ bridgeToken: jwt })
    const ap = emptyProfile()
    ap.bests.days = 9
    await call('POST', '/api/profile', { token: before.token, body: ap })
    await call('PUT', '/api/save/creative.solo', { token: before.token, body: { v: 1, slot: 'creative.solo', playSec: 400, who: 'account' } })
    await call('POST', '/api/leaderboard', { token: before.token, body: { board: 'days', score: 9 } })

    // Signing in on the guest's browser merges the guest into the account.
    const acct = await session({ bridgeToken: jwt, mergeGuestToken: guest.token })
    expect(acct.mergedGuest).toBe(true)
    const profile = (await call('GET', '/api/profile', { token: acct.token })).json.profile
    expect(profile.tutorialDone).toBe(true)
    expect(profile.bests).toMatchObject({ global: 500, days: 9, bosses: 1 })
    expect(profile.bossesDefeated).toEqual(['air_wizard'])
    expect(profile.worlds['survival.solo'].playSec).toBe(900)
    expect((await call('GET', '/api/save/survival.solo', { token: acct.token })).json.save.who).toBe('guest')
    expect((await call('GET', '/api/save/creative.solo', { token: acct.token })).json.save.who).toBe('account')
    expect(await board('global')).toEqual(['kairo_99:500'])
    expect(await board('days')).toEqual(['kairo_99:9'])

    // The guest keeps its own copy for signed-out play.
    expect((await call('GET', '/api/save/survival.solo', { token: guest.token })).json.save.who).toBe('guest')
    expect((await call('GET', '/api/profile', { token: guest.token })).json.profile.bests.global).toBe(500)

    // Once only: a second sign-in does not merge again.
    expect((await session({ bridgeToken: jwt, mergeGuestToken: guest.token })).mergedGuest).toBe(false)

    // Later guest scores go to the account's row, not a second row for the same person.
    await call('POST', '/api/leaderboard', { token: guest.token, body: { board: 'global', score: 800 } })
    expect(await board('global')).toEqual(['kairo_99:800'])
    const mine = await call('GET', '/api/leaderboard?board=global', { token: guest.token })
    expect(mine.json.self).toEqual({ rank: 1, score: 800 })
  })

  test('only a guest session can be merged, and never into another guest', async () => {
    const { session } = setup()
    const jwtA = await bridgeToken({ sub: 'pairwiseKairo0001', handle: 'kairo_99', name: 'Kairo' })
    const jwtB = await bridgeToken({ sub: 'pairwiseNova00002', handle: 'nova', name: 'Nova' })
    const accountB = await session({ bridgeToken: jwtB })
    expect((await session({ bridgeToken: jwtA, mergeGuestToken: accountB.token })).mergedGuest).toBe(false)
    expect((await session({ bridgeToken: jwtA, mergeGuestToken: 'fbs_not_a_session' })).mergedGuest).toBe(false)
    const guest = await session({ handle: 'Solo' })
    const otherGuest = await session({ handle: 'Two', mergeGuestToken: guest.token })
    expect(otherGuest.mergedGuest).toBe(false)
  })
})
