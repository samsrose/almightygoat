// Discord signs each interaction request with Ed25519 over X-Signature-Timestamp + raw body.
// Docs: https://docs.discord.com/developers/interactions/overview#setting-up-an-endpoint-validating-security-request-headers

const textEncoder = new TextEncoder()

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> | null {
  if (hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) return null
  const bytes = new Uint8Array(hex.length / 2)
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  }
  return bytes
}

/** Checks the Ed25519 signature Discord puts on each interaction request. */
export async function verifyDiscordInteractionSignature(options: {
  publicKeyHex: string
  signatureHex: string
  timestamp: string
  body: Uint8Array
}): Promise<boolean> {
  if (!options.timestamp) return false
  const publicKey = hexToBytes(options.publicKeyHex.trim())
  const signature = hexToBytes(options.signatureHex.trim())
  // Raw Ed25519 keys are 32 bytes; signatures are 64 bytes.
  if (!publicKey || publicKey.length !== 32 || !signature || signature.length !== 64) return false
  const timestamp = textEncoder.encode(options.timestamp)
  const signed = new Uint8Array(timestamp.length + options.body.length)
  signed.set(timestamp)
  signed.set(options.body, timestamp.length)
  try {
    const key = await crypto.subtle.importKey('raw', publicKey, { name: 'Ed25519' }, false, ['verify'])
    return await crypto.subtle.verify('Ed25519', key, signature, signed)
  } catch {
    return false
  }
}
