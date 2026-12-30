import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test'
import { signInToDiscord } from '../src/sdk/discord'

const LIMITS = { automaticMs: 40, permissionMs: 400 }
const NEVER = new Promise<never>(() => {})
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** What the fake Discord client does at each step; tests override single steps. */
let discord: {
  ready: () => Promise<void>
  authorize: () => Promise<{ code: string }>
}
let tokenSwap: () => Promise<Response>
let calls: string[]

mock.module('@discord/embedded-app-sdk', () => ({
  DiscordSDK: class {
    channelId = '987654321098765432'
    ready = () => {
      calls.push('ready')
      return discord.ready()
    }
    commands = {
      authorize: () => {
        calls.push('authorize')
        return discord.authorize()
      },
      authenticate: async () => {
        calls.push('authenticate')
        return { user: { id: '123456789012345678', username: 'goat', global_name: 'Goat', avatar: null } }
      },
    }
  },
}))

describe('Discord Activity sign-in limits', () => {
  const realFetch = globalThis.fetch

  beforeEach(() => {
    calls = []
    discord = { ready: async () => {}, authorize: async () => ({ code: 'code' }) }
    tokenSwap = async () => Response.json({ access_token: 'token' })
    globalThis.fetch = (async () => {
      calls.push('token')
      return tokenSwap()
    }) as unknown as typeof fetch
  })

  afterEach(() => {
    globalThis.fetch = realFetch
  })

  test('a player who is slow on the permission popup is still signed in', async () => {
    discord.authorize = async () => {
      await wait(LIMITS.automaticMs * 3)
      return { code: 'code' }
    }
    const identity = await signInToDiscord('1', LIMITS)
    expect(identity).toMatchObject({ name: 'Goat', accessToken: 'token', channelId: '987654321098765432' })
    expect(calls).toEqual(['ready', 'authorize', 'token', 'authenticate'])
  })

  test('declining the popup falls back to a guest at once', async () => {
    discord.authorize = async () => {
      throw new Error('OAuth2 authorization was denied')
    }
    expect(await signInToDiscord('1', LIMITS)).toBeNull()
    expect(calls).toEqual(['ready', 'authorize'])
  })

  test('a popup that never answers stops at the permission limit', async () => {
    discord.authorize = () => NEVER
    expect(await signInToDiscord('1', { automaticMs: 40, permissionMs: 60 })).toBeNull()
  })

  test('the automatic steps keep the short limit', async () => {
    discord.ready = () => NEVER
    expect(await signInToDiscord('1', LIMITS)).toBeNull()
    expect(calls).toEqual(['ready'])

    calls = []
    discord.ready = async () => {}
    tokenSwap = () => NEVER
    expect(await signInToDiscord('1', LIMITS)).toBeNull()
    expect(calls).toEqual(['ready', 'authorize', 'token'])
  })
})
