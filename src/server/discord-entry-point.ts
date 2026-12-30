import { discordApplicationId, syncDiscordCommands } from './discord-commands.ts'

async function main() {
  // Node (and some script runners) pass a literal `--` separator through; ignore it.
  const args = process.argv.slice(2).filter((arg) => arg !== '--')
  if (args.some((arg) => arg !== '--register')) {
    throw new Error('Usage: npm run discord:entry-point [-- --register]')
  }
  const applicationId = discordApplicationId(process.env)
  const botToken = process.env.DISCORD_BOT_TOKEN?.trim()
  if (!applicationId || !botToken) {
    throw new Error('Set DISCORD_BOT_TOKEN and either DISCORD_CLIENT_ID or VITE_DISCORD_CLIENT_ID in .env.')
  }

  const register = args.includes('--register')
  const result = await syncDiscordCommands({
    applicationId,
    botToken,
    mode: register ? 'entry-point' : 'check-entry-point',
  })
  console.log(`Discord application ${applicationId} — Activity entry point ${register ? result.entryPoint : 'verified'} (type 4, handler 2).`)
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
