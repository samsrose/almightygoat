import { describe, expect, test } from 'bun:test'
import { emptyProfile } from '../src/game/profile'
import type { ServerEnv } from '../src/server/api/index'
import { createTestApi, createTestDatabase, serveTestSite } from './support/server'

const SITE = 'https://webprojecthosting.com'

const DISCORD_APP = '1585867497284968541'
const ACTIVITY = `https://${DISCORD_APP}.discordsays.com`
const DISCORD_USERS: Record<string, { id: string; username: string; global_name: string }> = {
  kairo: { id: '100000000000000001', username: 'kairo_99', global_name: 'Kairo' },
  nova: { id: '100000000000000002', username: 'nova', global_name: 'Nova' },
}

const GUILD_ID = '900000000000000001'
const GUILD_NICKS: Record<string, string> = {
  kairo: 'Dyno',
}

/** Stands in for Discord's /users/@me and guild member endpoints. */
const fakeDiscord = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  const token = new Headers(init?.headers).get('authorization')?.replace(/^Bearer\s+/i, '') ?? ''
  const user = DISCORD_USERS[token]
  if (url === 'https://discord.com/api/users/@me') {
    return user ? Response.json(user) : new Response('no', { status: 401 })
  }
  const memberMatch = url.match(/^https:\/\/discord\.com\/api\/users\/@me\/guilds\/(\d+)\/member$/)
  if (memberMatch) {
    if (!user) return new Response('no', { status: 401 })
    if (memberMatch[1] !== GUILD_ID) return new Response('missing', { status: 404 })
    return Response.json({ nick: GUILD_NICKS[token] ?? null, user })
  }
  return new Response('unexpected', { status: 500 })
}) as unknown as typeof fetch

function setup() {
  const app = createTestApi({ fetchImpl: fakeDiscord })
  const env: ServerEnv = {
    APP_ORIGIN: SITE,
    DISCORD_CLIENT_ID: DISCORD_APP,
    db: createTestDatabase(),
    serveSite: serveTestSite,
  }
  const call = async (method: string, path: string, opts: { token?: string; body?: unknown; origin?: string } = {}) => {
    const headers: Record<string, string> = { Origin: opts.origin ?? SITE }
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
    const origin = body.discordAccessToken ? ACTIVITY : SITE
    const res = await call('POST', '/api/session', { body, token, origin })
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
  return { call, session, board, db: env.db }
}

describe('Discord accounts', () => {
  test('a Discord player gets their own profile, saves and board rows under their Discord name', async () => {
    const { call, session, board } = setup()
    const discord = 'kairo'
    const acct = await session({ discordAccessToken: discord, handle: 'crafter_1234', displayName: 'Crafter_1234' })
    expect(acct.playerId).toBe('discord:100000000000000001')
    expect(acct.authenticated).toBe(true)
    expect([acct.handle, acct.displayName]).toEqual(['kairo_99', 'Kairo'])

    const named = await session({ discordAccessToken: discord, discordGuildId: GUILD_ID })
    expect([named.handle, named.displayName]).toEqual(['kairo_99', 'Dyno'])
    await call('POST', '/api/leaderboard', { token: named.token, body: { board: 'depth', score: 2 } })
    const depthBoard = (await call('GET', '/api/leaderboard?board=depth')).json.entries as Array<{
      rank: number
      handle: string
      displayName: string
      score: number
      isYou: boolean
    }>
    expect(depthBoard).toEqual([{ rank: 1, handle: 'kairo_99', displayName: 'Dyno', score: 2, isYou: false }])

    const profile = emptyProfile()
    profile.bests.depth = 2
    await call('POST', '/api/profile', { token: acct.token, body: profile })
    await call('PUT', '/api/save/survival.solo', { token: acct.token, body: { v: 1, slot: 'survival.solo', playSec: 30 } })
    await call('POST', '/api/leaderboard', { token: acct.token, body: { board: 'depth', score: 2 } })
    expect(await board('depth')).toEqual(['kairo_99:2'])

    // Renewing the session keeps the account and its Discord name.
    const renewed = await session({ handle: 'Impostor', displayName: 'Impostor' }, acct.token)
    expect([renewed.playerId, renewed.handle, renewed.displayName]).toEqual(['discord:100000000000000001', 'kairo_99', 'Kairo'])
    expect((await call('GET', '/api/profile', { token: renewed.token })).json.profile.bests.depth).toBe(2)
    expect((await call('GET', '/api/save/survival.solo', { token: renewed.token })).json.save.playSec).toBe(30)

    // Another Discord player is a different identity with an empty profile.
    const other = await session({ discordAccessToken: 'nova' })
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
    const discord = 'kairo'
    const before = await session({ discordAccessToken: discord })
    const ap = emptyProfile()
    ap.bests.days = 9
    await call('POST', '/api/profile', { token: before.token, body: ap })
    await call('PUT', '/api/save/creative.solo', { token: before.token, body: { v: 1, slot: 'creative.solo', playSec: 400, who: 'account' } })
    await call('POST', '/api/leaderboard', { token: before.token, body: { board: 'days', score: 9 } })

    // Signing in on the guest's browser merges the guest into the account.
    const acct = await session({ discordAccessToken: discord, mergeGuestToken: guest.token })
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
    expect((await session({ discordAccessToken: discord, mergeGuestToken: guest.token })).mergedGuest).toBe(false)

    // Later guest scores go to the account's row, not a second row for the same person.
    await call('POST', '/api/leaderboard', { token: guest.token, body: { board: 'global', score: 800 } })
    expect(await board('global')).toEqual(['kairo_99:800'])
    const mine = await call('GET', '/api/leaderboard?board=global', { token: guest.token })
    expect(mine.json.self).toEqual({ rank: 1, score: 800 })
  })

  test('only a guest session can be merged, and never into another guest', async () => {
    const { session } = setup()
    const discordA = 'kairo'
    const discordB = 'nova'
    const accountB = await session({ discordAccessToken: discordB })
    expect((await session({ discordAccessToken: discordA, mergeGuestToken: accountB.token })).mergedGuest).toBe(false)
    expect((await session({ discordAccessToken: discordA, mergeGuestToken: 'fbs_not_a_session' })).mergedGuest).toBe(false)
    const guest = await session({ handle: 'Solo' })
    const otherGuest = await session({ handle: 'Two', mergeGuestToken: guest.token })
    expect(otherGuest.mergedGuest).toBe(false)
  })

  test('sessions from the retired Community sign-in are no longer accepted', async () => {
    const { call, session, db } = setup()
    const old = await session({ handle: 'Legacy' })
    await db.prepare("UPDATE fb_game_sessions SET player_id = 'fb:legacy', authenticated = 1").run()
    expect((await call('GET', '/api/profile', { token: old.token })).status).toBe(401)
  })
})
