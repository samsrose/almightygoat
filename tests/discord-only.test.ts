import { afterEach, describe, expect, test } from 'bun:test'
import { isInDiscordActivity } from '../src/sdk/discord'

const originalWindow = globalThis.window

function stubSearch(search: string) {
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { location: { search } },
  })
}

afterEach(() => {
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: originalWindow,
  })
})

describe('browser visits', () => {
  test('treats a normal browser URL as outside Discord', () => {
    stubSearch('')
    expect(isInDiscordActivity()).toBe(false)
    stubSearch('?mode=survival&world=world-main')
    expect(isInDiscordActivity()).toBe(false)
  })

  test('treats a Discord Activity URL as inside Discord', () => {
    stubSearch('?frame_id=abc123')
    expect(isInDiscordActivity()).toBe(true)
  })
})
