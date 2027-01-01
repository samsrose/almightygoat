import { describe, expect, test } from 'bun:test'
import { legalPageFromPath } from '../src/ui/LegalPages'

describe('legal page paths', () => {
  test('maps /tos and /pp, including a trailing slash', () => {
    expect(legalPageFromPath('/tos')).toBe('tos')
    expect(legalPageFromPath('/tos/')).toBe('tos')
    expect(legalPageFromPath('/pp')).toBe('pp')
    expect(legalPageFromPath('/pp/')).toBe('pp')
  })

  test('leaves the game on every other path', () => {
    expect(legalPageFromPath('/')).toBeNull()
    expect(legalPageFromPath('/privacy')).toBeNull()
    expect(legalPageFromPath('/tos/extra')).toBeNull()
  })
})
