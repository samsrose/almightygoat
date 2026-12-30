import { createApi, type CreateApiOptions, type ServeSite, type ServerEnv } from '../../src/server/api/index'
import { GameDatabase } from '../../src/server/database'

/** Real SQL on an in-memory SQLite database. */
export function createTestDatabase(): GameDatabase {
  return new GameDatabase(':memory:')
}

export const serveTestSite: ServeSite = async () => new Response('ok')

/** Sends requests to the API built for each configuration, reusing it across calls. */
export function createTestApi(options?: CreateApiOptions) {
  const apis = new WeakMap<ServerEnv, ReturnType<typeof createApi>>()
  return {
    fetch(request: Request, env: ServerEnv) {
      let api = apis.get(env)
      if (!api) {
        api = createApi(env, options)
        apis.set(env, api)
      }
      return api.fetch(request)
    },
  }
}
