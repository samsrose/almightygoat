import { describe, expect, test } from 'bun:test'
import { discordApplicationId, syncDiscordCommands } from '../src/server/discord-commands'
import { DISCORD_ENTRY_POINT_COMMAND, DISCORD_LAUNCH_COMMAND } from '../src/discord/commands'
import {
  acknowledgeUpdate,
  autocompleteResult,
  createDiscordInteractionsRoute,
  createGameInteractions,
  InteractionRegistry,
  openModal,
  privateMessage,
  updateMessage,
  type CommandResponse,
} from '../src/server/discord-interactions'
import type { ServerEnv } from '../src/server/api/index'
import { createTestApi, createTestDatabase, serveTestSite } from './support/server'

const APP_ID = '1585867497284968541'
const SITE = 'https://95.179.178.176'
const TIMESTAMP = '1767225600'

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function createDiscordKeys() {
  const pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
  const privateKey = pair.privateKey
  return {
    publicKeyHex: toHex(raw),
    sign: async (message: string) =>
      toHex(
        new Uint8Array(
          await crypto.subtle.sign('Ed25519', privateKey, new TextEncoder().encode(message)),
        ),
      ),
  }
}

function interactionEnv(publicKeyHex: string): ServerEnv {
  return {
    APP_ORIGIN: SITE,
    DISCORD_CLIENT_ID: APP_ID,
    DISCORD_PUBLIC_KEY: publicKeyHex,
    db: createTestDatabase(),
    serveSite: serveTestSite,
  }
}

async function postInteraction(
  env: ServerEnv,
  body: string,
  signature?: { signatureHex: string; timestamp: string },
) {
  const app = createTestApi()
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (signature) {
    headers['X-Signature-Ed25519'] = signature.signatureHex
    headers['X-Signature-Timestamp'] = signature.timestamp
  }
  // No Origin header, like the requests Discord sends.
  return app.fetch(new Request(`${SITE}/api/discord/interactions`, { method: 'POST', headers, body }), env)
}

describe('Discord interactions endpoint (Activity launch)', () => {
  test('a signed PING returns PONG even without an Origin header', async () => {
    const keys = await createDiscordKeys()
    const env = interactionEnv(keys.publicKeyHex)
    const body = JSON.stringify({ type: 1 })
    const response = await postInteraction(env, body, {
      timestamp: TIMESTAMP,
      signatureHex: await keys.sign(`${TIMESTAMP}${body}`),
    })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ type: 1 })
    expect(response.headers.get('x-frame-options')).toBeNull()
  })

  test('missing, tampered or wrong-key signatures get 401', async () => {
    const keys = await createDiscordKeys()
    const env = interactionEnv(keys.publicKeyHex)
    const body = JSON.stringify({ type: 1 })

    const unsigned = await postInteraction(env, body)
    expect(unsigned.status).toBe(401)

    const signatureHex = await keys.sign(`${TIMESTAMP}${body}`)
    const flipped = signatureHex.slice(0, 10) + (signatureHex[10] === '0' ? '1' : '0') + signatureHex.slice(11)
    const tampered = await postInteraction(env, body, { timestamp: TIMESTAMP, signatureHex: flipped })
    expect(tampered.status).toBe(401)

    const otherKeys = await createDiscordKeys()
    const wrongKey = await postInteraction(env, body, {
      timestamp: TIMESTAMP,
      signatureHex: await otherKeys.sign(`${TIMESTAMP}${body}`),
    })
    expect(wrongKey.status).toBe(401)

    const staleTimestamp = await postInteraction(env, body, {
      timestamp: TIMESTAMP,
      signatureHex: await keys.sign(`999${body}`),
    })
    expect(staleTimestamp.status).toBe(401)
  })

  test('/goat and the entry point command answer LAUNCH_ACTIVITY (type 12)', async () => {
    const keys = await createDiscordKeys()
    const env = interactionEnv(keys.publicKeyHex)
    const signed = async (payload: unknown) => {
      const body = JSON.stringify(payload)
      return postInteraction(env, body, {
        timestamp: TIMESTAMP,
        signatureHex: await keys.sign(`${TIMESTAMP}${body}`),
      })
    }

    const slash = await signed({ type: 2, data: { id: '1', name: 'goat', type: 1 } })
    expect(slash.status).toBe(200)
    expect(await slash.json()).toEqual({ type: 12 })

    const entryPoint = await signed({ type: 2, data: { id: '2', name: 'launch', type: 4 } })
    expect(entryPoint.status).toBe(200)
    expect(await entryPoint.json()).toEqual({ type: 12 })
  })

  test('other commands get a private hint; malformed payloads are rejected', async () => {
    const keys = await createDiscordKeys()
    const env = interactionEnv(keys.publicKeyHex)
    const signed = async (body: string) =>
      postInteraction(env, body, {
        timestamp: TIMESTAMP,
        signatureHex: await keys.sign(`${TIMESTAMP}${body}`),
      })

    const other = await signed(JSON.stringify({ type: 2, data: { id: '3', name: 'other', type: 1 } }))
    expect(other.status).toBe(200)
    const hint = (await other.json()) as { type: number; data: { content: string; flags: number } }
    expect(hint.type).toBe(4)
    expect(hint.data.flags).toBe(64)
    expect(hint.data.content).toContain('/goat')

    const notJson = await signed('not json')
    expect(notJson.status).toBe(400)

    for (const malformed of ['[]', 'null', '{}', '{"type":"2"}']) {
      expect((await signed(malformed)).status).toBe(400)
    }
  })

  test('the endpoint answers 503 when DISCORD_PUBLIC_KEY is not set', async () => {
    const env = interactionEnv('')
    const response = await postInteraction(env, JSON.stringify({ type: 1 }))
    expect(response.status).toBe(503)
  })

  test('the endpoint ignores Origin and never looks up a player session', async () => {
    const keys = await createDiscordKeys()
    const env = interactionEnv(keys.publicKeyHex)
    const app = createTestApi()
    // Build the API before the database starts refusing queries.
    await app.fetch(new Request(`${SITE}/healthz`), env)
    env.db.prepare = () => {
      throw new Error('unexpected database access')
    }

    const body = JSON.stringify({ type: 1 })
    const response = await app.fetch(
      new Request(`${SITE}/api/discord/interactions`, {
        method: 'POST',
        body,
        headers: {
          Origin: 'https://elsewhere.example',
          Authorization: 'Bearer fbs_some-session',
          'X-Signature-Timestamp': TIMESTAMP,
          'X-Signature-Ed25519': await keys.sign(`${TIMESTAMP}${body}`),
        },
      }),
      env,
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ type: 1 })
    expect(response.headers.get('cache-control')).toBe('private, no-store')
  })

  test('interaction payloads may be larger than other API bodies, up to 256 KB', async () => {
    const keys = await createDiscordKeys()
    const env = interactionEnv(keys.publicKeyHex)
    const body = JSON.stringify({ type: 1, padding: 'x'.repeat(64_000) })
    const large = await postInteraction(env, body, {
      timestamp: TIMESTAMP,
      signatureHex: await keys.sign(`${TIMESTAMP}${body}`),
    })
    expect(large.status).toBe(200)

    const tooLarge = await postInteraction(env, 'x'.repeat(300_000))
    expect(tooLarge.status).toBe(413)
  })
})

async function interactionClient(registry: InteractionRegistry = createGameInteractions()) {
  const keys = await createDiscordKeys()
  const logs: string[] = []
  const route = createDiscordInteractionsRoute({
    publicKey: keys.publicKeyHex,
    registry,
    log: { warn: (message: string) => void logs.push(message) },
    handlerTimeoutMs: 50,
  })
  const send = async (payload: unknown) => {
    const body = JSON.stringify(payload)
    const response = await route.fetch(
      new Request('http://localhost/', {
        method: 'POST',
        body,
        headers: {
          'X-Signature-Timestamp': TIMESTAMP,
          'X-Signature-Ed25519': await keys.sign(`${TIMESTAMP}${body}`),
        },
      }),
    )
    expect(response.status).toBe(200)
    return (await response.json()) as {
      type: number
      data?: { content?: string; flags?: number; choices?: unknown[]; custom_id?: string }
    }
  }
  return { send, logs }
}

describe('Discord interaction dispatch', () => {
  test('routes each command type, autocomplete, components and modals to their handlers', async () => {
    const registry = createGameInteractions()
      .chatInput('menu', () => openModal({ custom_id: 'form', title: 'Form', components: [] }))
      .userCommand('Inspect', (interaction) => privateMessage(`user ${interaction.data.target_id}`))
      .messageCommand('Inspect', (interaction) => privateMessage(`message ${interaction.data.target_id}`))
      .autocomplete('menu', async () => autocompleteResult([{ name: 'Oak', value: 'oak' }]))
      .component('pick', (interaction) => updateMessage({ content: interaction.data.values?.join(',') }))
      .modal('form', () => acknowledgeUpdate())
    const { send, logs } = await interactionClient(registry)

    expect((await send({ type: 2, data: { name: 'menu', type: 1 } })).data?.custom_id).toBe('form')
    expect((await send({ type: 2, data: { name: 'Inspect', type: 2, target_id: '7' } })).data?.content).toBe(
      'user 7',
    )
    expect((await send({ type: 2, data: { name: 'Inspect', type: 3, target_id: '8' } })).data?.content).toBe(
      'message 8',
    )
    expect(await send({ type: 4, data: { name: 'menu', type: 1 } })).toEqual({
      type: 8,
      data: { choices: [{ name: 'Oak', value: 'oak' }] },
    })
    expect(await send({ type: 3, data: { custom_id: 'pick:42', component_type: 3, values: ['a', 'b'] } })).toEqual({
      type: 7,
      data: { content: 'a,b' },
    })
    expect(await send({ type: 5, data: { custom_id: 'form', components: [] } })).toEqual({ type: 6 })
    expect(await send({ type: 2, data: { name: 'Launch', type: 4 } })).toEqual({ type: 12 })
    expect(logs).toEqual([])
  })

  test('unhandled interactions get a safe reply for their type', async () => {
    const { send, logs } = await interactionClient()

    for (const payload of [
      { type: 2, data: { name: 'goat', type: 2 } },
      { type: 2, data: { name: 'goat', type: 3 } },
      { type: 2, data: { name: 'goat', type: 99 } },
      { type: 2 },
      { type: 3, data: { custom_id: 'gone', component_type: 2 } },
      { type: 5, data: { custom_id: 'gone', components: [] } },
      { type: 99 },
    ]) {
      const answer = await send(payload)
      expect(answer.type).toBe(4)
      expect(answer.data?.flags).toBe(64)
      expect(answer.data?.content).toContain('/goat')
    }
    expect(await send({ type: 4, data: { name: 'goat', type: 1 } })).toEqual({ type: 8, data: { choices: [] } })
    expect(logs).toEqual(['[discord-interactions] unhandled interaction type 99'])
  })

  test('failing handlers still reply and log without secrets', async () => {
    const token = 'interaction-secret-token'
    const registry = new InteractionRegistry()
      .chatInput('throws', (interaction) => {
        throw new TypeError(`bad ${interaction.token}\n    at ${interaction.token}.ts:1:1`)
      })
      .chatInput('rejects', async () => {
        throw new Error(token)
      })
      .chatInput('hangs', () => new Promise<CommandResponse>(() => {}))
      .chatInput('wrong', () => updateMessage({ content: 'x' }) as unknown as CommandResponse)
      .autocomplete('throws', () => {
        throw new Error(token)
      })
      .component('throws', () => {
        throw new Error(token)
      })
      .modal('throws', () => {
        throw new Error(token)
      })
    const { send, logs } = await interactionClient(registry)

    for (const payload of [
      { type: 2, data: { name: 'throws', type: 1 } },
      { type: 2, data: { name: 'rejects', type: 1 } },
      { type: 2, data: { name: 'hangs', type: 1 } },
      { type: 2, data: { name: 'wrong', type: 1 } },
      { type: 3, data: { custom_id: 'throws', component_type: 2 } },
      { type: 5, data: { custom_id: 'throws', components: [] } },
    ]) {
      const answer = await send({ ...payload, token })
      expect(answer.type).toBe(4)
      expect(answer.data?.flags).toBe(64)
      expect(answer.data?.content).toBe('Something went wrong. Try again.')
    }
    expect(await send({ type: 4, token, data: { name: 'throws', type: 1 } })).toEqual({
      type: 8,
      data: { choices: [] },
    })

    expect(logs).toHaveLength(7)
    expect(logs[0]).toContain('command handler "throws" failed: TypeError at discord-launch.test.ts:')
    expect(logs[2]).toContain('HandlerTimeoutError')
    expect(logs[3]).toContain('InvalidResponseError')
    expect(logs.join('\n')).not.toContain(token)
  })

  test('registering the same handler key twice fails', () => {
    const registry = createGameInteractions()
    expect(() => registry.chatInput('goat', () => privateMessage('x'))).toThrow(/already registered/)
  })

  test('autocomplete results are capped at 25 choices', () => {
    const choices = Array.from({ length: 30 }, (_, i) => ({ name: `c${i}`, value: i }))
    expect(autocompleteResult(choices).data.choices).toHaveLength(25)
  })
})

interface RecordedCall {
  method: string
  url: string
  authorization: string | null
  body: unknown
}

function recordingFetch(handler: (method: string, url: string) => Response | Promise<Response>) {
  const calls: RecordedCall[] = []
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    const method = init?.method ?? 'GET'
    const headers = new Headers(init?.headers)
    calls.push({
      method,
      url,
      authorization: headers.get('authorization'),
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : null,
    })
    return handler(method, url)
  }) as typeof fetch
  return { calls, fetchImpl }
}

describe('Discord command sync (App Launcher entry point and /goat)', () => {
  const commandsUrl = `https://discord.com/api/v10/applications/${APP_ID}/commands`

  test('uses the local Vite ID unless a server application ID is configured', () => {
    expect(discordApplicationId({ VITE_DISCORD_CLIENT_ID: APP_ID })).toBe(APP_ID)
    expect(discordApplicationId({ DISCORD_CLIENT_ID: ' ', VITE_DISCORD_CLIENT_ID: APP_ID })).toBe(APP_ID)
    expect(discordApplicationId({ DISCORD_CLIENT_ID: ' 123 ', VITE_DISCORD_CLIENT_ID: APP_ID })).toBe('123')
    expect(discordApplicationId({})).toBeUndefined()
  })

  test('checks the Discord-created launcher without changing its description or adding /goat', async () => {
    const { calls, fetchImpl } = recordingFetch(() =>
      Response.json([{ id: '42', type: 4, name: 'launch', description: 'Launch an activity', handler: 2 }]),
    )
    await syncDiscordCommands({ applicationId: APP_ID, botToken: 'test', fetchImpl, mode: 'check-entry-point' })
    expect(calls.map(({ method, url }) => [method, url])).toEqual([['GET', commandsUrl]])
  })

  test('a read-only check fails when the direct launcher is missing or app-handled', async () => {
    for (const commands of [[], [{ id: '42', type: 4, name: 'launch', handler: 1 }]]) {
      const { calls, fetchImpl } = recordingFetch(() => Response.json(commands))
      await expect(
        syncDiscordCommands({ applicationId: APP_ID, botToken: 'test', fetchImpl, mode: 'check-entry-point' }),
      ).rejects.toThrow(/entry point/i)
      expect(calls.map(({ method }) => method)).toEqual(['GET'])
    }
  })

  test('standalone registration creates only the global Activity entry point', async () => {
    const { calls, fetchImpl } = recordingFetch(() => Response.json([]))
    const result = await syncDiscordCommands({
      applicationId: APP_ID, botToken: 'test', fetchImpl, mode: 'entry-point',
    })
    expect(result).toEqual({ entryPoint: 'created', launchCommand: 'skipped' })
    expect(calls.map(({ method, url }) => [method, url])).toEqual([['GET', commandsUrl], ['POST', commandsUrl]])
    expect(calls[1].body).toMatchObject({ name: 'launch', type: 4, handler: 2 })
  })

  test('creates the entry point (type 4, handler 2) and /goat when the app has no commands', async () => {
    const { calls, fetchImpl } = recordingFetch(() => Response.json([]))
    const result = await syncDiscordCommands({ applicationId: APP_ID, botToken: 'bot-token', fetchImpl })

    expect(result).toEqual({ entryPoint: 'created', launchCommand: 'created' })
    expect(calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      `GET ${commandsUrl}`,
      `POST ${commandsUrl}`,
      `POST ${commandsUrl}`,
    ])
    expect(calls.every((call) => call.authorization === 'Bot bot-token')).toBe(true)
    expect(calls[1].body).toEqual({
      name: 'launch',
      description: DISCORD_ENTRY_POINT_COMMAND.description,
      type: 4,
      handler: 2,
    })
    expect(calls[2].body).toEqual({
      name: 'goat',
      description: DISCORD_LAUNCH_COMMAND.description,
      type: 1,
    })
  })

  test('updates a customized entry point and a stale /goat description, leaving other commands alone', async () => {
    const { calls, fetchImpl } = recordingFetch(() =>
      Response.json([
        { id: 'entry-1', name: 'Launch', description: 'Launch', type: 4, handler: 1 },
        { id: 'goat-1', name: 'goat', description: 'Old description', type: 1 },
        { id: 'help-1', name: 'help', description: 'Help', type: 1 },
      ]),
    )
    const result = await syncDiscordCommands({ applicationId: APP_ID, botToken: 'bot-token', fetchImpl })

    expect(result).toEqual({ entryPoint: 'updated', launchCommand: 'updated' })
    expect(calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      `GET ${commandsUrl}`,
      `PATCH ${commandsUrl}/entry-1`,
      `PATCH ${commandsUrl}/goat-1`,
    ])
    expect(calls[1].body).toEqual({
      name: 'launch',
      description: DISCORD_ENTRY_POINT_COMMAND.description,
      handler: 2,
    })
    expect(calls[2].body).toEqual({
      name: 'goat',
      description: DISCORD_LAUNCH_COMMAND.description,
    })
  })

  test('does nothing when both commands already match', async () => {
    const { calls, fetchImpl } = recordingFetch(() =>
      Response.json([
        {
          id: 'entry-1',
          name: 'launch',
          description: DISCORD_ENTRY_POINT_COMMAND.description,
          type: 4,
          handler: 2,
        },
        { id: 'goat-1', name: 'goat', description: DISCORD_LAUNCH_COMMAND.description, type: 1 },
      ]),
    )
    const result = await syncDiscordCommands({ applicationId: APP_ID, botToken: 'bot-token', fetchImpl })

    expect(result).toEqual({ entryPoint: 'unchanged', launchCommand: 'unchanged' })
    expect(calls.map((call) => `${call.method} ${call.url}`)).toEqual([`GET ${commandsUrl}`])
  })

  test('throws with the Discord status when the bot token is rejected', async () => {
    const { fetchImpl } = recordingFetch(() =>
      Response.json({ message: '401: Unauthorized', code: 0 }, { status: 401 }),
    )
    await expect(
      syncDiscordCommands({ applicationId: APP_ID, botToken: 'bad-token', fetchImpl }),
    ).rejects.toThrow('401')
  })
})
