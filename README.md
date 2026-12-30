# Adventures of the Almighty

Top-down survival crafting in a 16x16 pixel world. Chop, mine and craft better
tools, build with ladders across 9 stacked planes (from the Abyss at -5 up to
the Citadel at +3) and beat four multi-phase bosses. Modes: a tutorial,
survival, creative and a 10-minute Score Rush, played solo, in the shared public
world or in a private room with friends. Canvas rendering with React for the
menus. One Bun server runs the website and API (Hono), the database (SQLite)
and the shared worlds (Colyseus).

## Run it

```sh
bun install
bun run dev   # the page and the game server at http://127.0.0.1:5189
```

`scripts/dev.ts` starts Vite and the real game server together; Vite passes
`/api` and `/colyseus` on to it. The local database is `data/game.sqlite`. Open
the address with `127.0.0.1`, not `localhost`: the server accepts writes only
from its own address. A development run never registers commands with Discord.

```sh
bun run test        # bun test tests: world, crafting, bosses, bots, saves, leaderboards, API, shared worlds
bun run typecheck
bun run bench
bun run build       # dist/client
```

## Remix it: where to change things

Start with `src/game/engine.ts` (the game loop and rules) and
`src/game/worldgen.ts` (how each plane is generated from a seed).

- **Name and branding**: `index.html` (title, description, `theme-color`,
  Open Graph tags), the title lockup in `src/ui/TitleOverlay.tsx` (`mb-logo`),
  and the two UI themes (Forest and Meadow) as tokens at the top of
  `src/index.css`.
- **Content**: tiles, planes and world size in `src/game/types.ts`; items and
  tool tiers in `src/game/items.ts`; recipes in `src/game/recipes.ts`; bosses
  and their drops in `src/game/bosses.ts`; quests in `src/game/quests.ts`; bot
  roster and trader offers in `src/game/bots.ts`.
- **Balance**: tool damage, mining speed and durability (`TIER_STATS` in
  `src/game/items.ts`), stamina and the Score Rush length
  (`SCORE_RUSH_DURATION_SEC`) in `src/game/engine.ts`.
- **Art and sound**: every sprite is drawn in code in `src/assets/sprites.ts`
  from the colours in `src/assets/palette.ts`; sounds are synthesised in
  `src/assets/audio.ts`. Fonts are in `public/fonts/`. The title screen
  background is `public/title-backdrop.jpg`.

## Saves, leaderboards and accounts

The database (`src/server/database.ts`) creates its tables when it opens:
`player_profiles`, `world_saves` (up to 16 world slots a player, 600 KB each),
`worlds`, `world_chunks` and `world_state` (shared worlds), `scores`,
`guest_merges`, `feedback`, `telemetry_events` and `bot_stats`, and
`fb_game_sessions`, used by `src/server/api/sessions.ts`. Saves are kept in
localStorage as well and the two copies merge (`src/net/progress.ts`).

Boards are defined in `src/game/leaderboards.ts`, read by both the server and
the home screen: best survival score (`global`, up to 2,000,000), best Score
Rush (`score_rush`, up to 60,000), bosses defeated (`bosses`, up to 4), deepest
plane (`depth`, up to 5) and days survived (`days`, up to 20,000). Values out
of range are refused; each player keeps one best row per board.

Accounts come from Discord only (`src/sdk/player-account.ts`). Inside a Discord
Activity, or after signing in with Discord on the website, the server checks the
Discord token and the player is `discord:<id>` under their Discord name. Otherwise
the player is a guest whose session token is stored in localStorage and renewed on each
visit (30 days), so the guest keeps the same id. The first time that browser
plays signed in, `/api/session` merges the guest into the account once
(`src/server/api/merge-guest.ts`): the profile merges, each world keeps the
longer-played copy, and leaderboard bests move over.

`GET /api/admin/metrics` answers only when the `ADMIN_METRICS_SECRET` secret is set
and the request's `x-admin-secret` header matches it; otherwise it returns 401.

## Multiplayer

Shared worlds are Colyseus rooms (`src/server/world-room.ts`), one per world and
mode: the public world is `world-main` and private worlds are `room-<CODE>`. The
server runs the same `GameEngine` as solo play and decides everything: movement,
blocks, creatures, bosses, drops, bags, crafting, chests, quests and scores.
Browsers only send what the player is trying to do.

- `src/net/world-state.ts`: what everyone sees, synchronized 20 times a second.
- `src/net/room-protocol.ts`: messages, limits and room options. The server
  checks every message against these shapes.
- `src/session/room-session.ts`: the browser's side. It predicts the player's own
  walking with the server's movement code (`src/game/movement.ts`), smooths
  everything else, and reconnects by itself after a dropped connection or a
  deploy.
- `src/session/local-session.ts`: solo worlds and the tutorial, which run in the
  browser and save through `/api/save`.
- `src/server/world-store.ts`: saving. Blocks are written every 5 seconds,
  players and world state every 20 seconds, on leaving, and at shutdown.

A dropped player keeps their place for 30 seconds. Joining the same world from a
second window moves the player there. Bosses in shared worlds come back about 10
minutes after they fall, and everyone on that plane gets credit. Score Rush
worlds start fresh and are not saved.

## Deploying

### Docker on Vultr (self-hosted)

`Dockerfile` builds the client and runs a Bun server (`src/server/index.ts`)
that serves `dist/client`, the API with SQLite (`src/server/database.ts`), and
the Colyseus rooms in the same process (`src/server/game-server.ts`). The SQLite
file lives in `/data`.

```sh
docker build \
  --build-arg VITE_DISCORD_CLIENT_ID=<client id or empty> \
  --build-arg VITE_SITE_URL=https://game.example.com/ \
  -t almighty-game .

docker run -d --name almighty-game --restart unless-stopped \
  -p 127.0.0.1:3000:3000 \
  -v almighty-data:/data \
  -e APP_ORIGIN=https://game.example.com \
  -e DISCORD_CLIENT_ID=<client id or empty> \
  -e DISCORD_CLIENT_SECRET=<client secret or empty> \
  almighty-game
```

Set `APP_ORIGIN` to your public HTTPS origin. The server refuses writes from
other origins. Put Caddy in front for HTTPS (`/etc/caddy/Caddyfile`):

```
game.example.com {
	reverse_proxy 127.0.0.1:3000
}
```

On Vultr, create a server, install Docker and Caddy, open ports 80 and 443 in
the Vultr firewall, and point your domain at the server IP. For Discord
Activity, set the URL Mapping target to `game.example.com` (no `https://`).
`vultr/setup-debian-docker.sh` does the base setup on a fresh Debian server:
Docker, Caddy, ufw (22/80/443 only), fail2ban, automatic updates, SSH key-only
login and a non-root `deploy` user.

Notes: rooms live in the memory of one container, so run one container for
live multiplayer. Local check: `bun run build && bun run start`, then open
`http://127.0.0.1:3000`. Inside the Discord Activity proxy, API writes and
room connections are allowed from `https://<client id>.discordsays.com` when
`DISCORD_CLIENT_ID` is set on the server.

### Deploy from GitHub with GitHub Actions

The server pulls code only from GitHub (`https://github.com/samsrose/almightygoat.git`,
public). Pushing to `main` on GitHub runs `.github/workflows/deploy.yml`:

1. **build** (on GitHub): `bun install --frozen-lockfile`, `bun run typecheck`,
   `bun run test`, `bun run build`. If any step fails, nothing deploys.
2. **deploy**: logs in to the server as `deploy` with a restricted SSH key and
   runs `deploy <commit-sha>`. `/usr/local/bin/almighty-deploy` (a root-owned
   copy of `vultr/deploy-on-server.sh`) then fetches `main` from GitHub, checks
   that the commit is the head of `origin/main`, checks it out in
   `/srv/almighty-game`, rebuilds the image with `compose.yaml` and waits until
   the app answers. If the build or start fails, the old container keeps
   running and the checkout moves back. If the new container starts but does not
   answer within 40 s, the deploy exits with a warning and the new checkout
   stays.

`compose.yaml` runs the container on `127.0.0.1:3000` with a named volume for
`/data`. There is no push-to-deploy git repo on the server: the only deploy
path is the pull script, which always points `origin` at the GitHub URL.

One-time setup, run on your computer. It needs SSH root access with the key
`~/.ssh/vultr_debian` (or set `SSH_KEY=...`), Docker and Caddy on the server
(`vultr/setup-debian-docker.sh` installs them), and a local `.env`:

```sh
# The site address defaults to https://webprojecthosting.com:
vultr/setup-git-deploy.sh
# or for another server and a domain whose DNS points at it:
SITE_URL=https://game.example.com vultr/setup-git-deploy.sh 203.0.113.10
```

The script creates an SSH key pair `~/.ssh/almighty_actions`, clones the GitHub
repo into `/srv/almighty-game`, installs the root-owned deploy command, adds
the public key to `deploy`'s `authorized_keys` with a forced command (it can
only run `deploy`), writes `/srv/almighty-game/.env` (from your local `.env`
plus `APP_ORIGIN` and `VITE_SITE_URL`, see `vultr/server.env.example`), writes
`/etc/caddy/Caddyfile`, and removes the old push remote. Running it again with
another `SITE_URL` updates Caddy, the two site lines in the server `.env` and
rebuilds the app if the address changed.

Then add the private key as a repository secret named `VULTR_SSH_KEY`:

```sh
gh secret set VULTR_SSH_KEY -R samsrose/almightygoat < ~/.ssh/almighty_actions
```

or on GitHub: **Settings > Secrets and variables > Actions > New repository
secret**. The value is the whole file `~/.ssh/almighty_actions`, from the line
`-----BEGIN OPENSSH PRIVATE KEY-----` to the line
`-----END OPENSSH PRIVATE KEY-----`. It must be the private key, not
`~/.ssh/almighty_actions.pub`.

Before SSH, the deploy job cleans common paste damage from the secret (line
endings, literal `\n`, spaces, wrapping quotes, code fences), checks that it
parses as a passphrase-free OpenSSH private key with `ssh-keygen -y`, and
checks that its fingerprint is the server deploy key (`DEPLOY_KEY_FPR` in the
workflow). A malformed or wrong secret fails with a clear message instead of
only `Permission denied (publickey)`. If you rotate the deploy key, update
`DEPLOY_KEY_FPR` in the workflow too. Re-running an old failed workflow run
uses the old workflow file, so push a commit to run the checks again.

Push to `main` to deploy. The workflow pins the server's SSH host
key, and the repo is public, so the server needs no GitHub credentials. If the
secret is missing, the deploy job fails with a clear message; the build job
still runs. Bun is pinned to 1.4.5 in both the workflow and the `Dockerfile`,
so CI compiles with the same version the image uses.

Anyone who can push to `main` can run code on the server with root-equivalent
power through Docker (a `Dockerfile` or `compose.yaml` change is built and run
by the Docker daemon), so turn on branch protection for `main` if other people
can write to the repo. Editing `vultr/deploy-on-server.sh` in git does not
change what the SSH key runs: re-run `vultr/setup-git-deploy.sh` to install the
new copy as `/usr/local/bin/almighty-deploy`.

Caddy serves HTTPS on port 443 and proxies to `127.0.0.1:3000`. With only an IP
address, Caddy gets a 6-day Let's Encrypt certificate for that IP and renews it
automatically; keep ports 80 and 443 open so renewal works. To deploy by hand
(without CI), run `ssh vultr-docker almighty-deploy`; it pulls `origin/main`.
Edit `/srv/almighty-game/.env` by hand to change secrets, then push to GitHub
or run the manual deploy.

## Discord Activity

The game runs as a Discord Embedded App (Activity). When the page is loaded
inside Discord (the URL has a `frame_id` param), `src/sdk/discord.ts` connects
with the Discord Embedded App SDK, signs the player in with the `identify`
scope and plays under their Discord name and avatar:

- **The Discord name is the game name.** After the OAuth code swap, the server
  checks the access token with Discord (`GET /users/@me`) and issues a session
  for `discord:<user id>` with the display name (`global_name`, else
  `username`) and the handle taken from Discord. Inside Discord the name field
  is read-only, the start buttons wait for sign-in, and rename requests for a
  Discord session are ignored. Saves and leaderboard rows belong to the
  Discord user (leaderboards show the handle derived from the Discord
  username), and progress made as a guest in that browser moves over on the
  first Discord sign-in. If an automatic step takes over 12 seconds, the
  permission popup gets no answer for 5 minutes, or sign-in fails, the game
  falls back to a normal guest who can pick a name.
  Outside Discord the game works as before, plus the optional **Sign in with
  Discord** link described below.
- **Private rooms from the voice channel.** The room code comes from the
  Discord channel id, so friends in the same voice channel land in one world.
- **Shared worlds through the Discord proxy.** The server accepts API writes and
  room connections from `https://<client id>.discordsays.com`, and the browser
  opens its WebSocket (`/colyseus`) on that same address.
- `POST /api/discord/token` swaps the OAuth code for an access token on the
  server, so the client secret never reaches the browser. The page then posts
  the token to `/api/session`, which accepts a Discord token only from the
  Discord proxy origin and checks it with Discord.

#### Website sign-in and adding the app to a server

Redirecting to the site root does not add the app to a server and does not
sign anyone in. Use the redirect routes instead:

- `GET /api/discord/login` sends the browser to Discord with the `identify`,
  `applications.commands` and `bot` scopes, `integration_type=0` (guild
  install) and `prompt=consent`, plus a random `state` in an HttpOnly
  `SameSite=Lax` cookie (`discord_oauth_state`). Discord shows the server
  picker and adds the app's bot user to the chosen server.
  `applications.commands` is the install an Activity needs.
- `GET /api/discord/callback` checks `state` against the cookie, swaps the
  `code` with the same `redirect_uri`, reads `GET /users/@me`, issues a
  `discord:<id>` session and redirects to `/#discord_session=<token>`. The
  page takes the token out of the URL fragment, adopts the session through
  `/api/session` (Discord name locked, guest progress carried over once) and
  saves it in `localStorage` (`minicraft_skyward_discord_v1`). On later visits
  outside the Activity the page renews that saved session, so the Discord
  name stays after a reload. When Discord refuses the saved session, the page
  drops it and returns to a normal guest.

Start the sign-in only through `/api/discord/login` or the title screen's
**Sign in with Discord** link. An authorize URL made by hand or with the
Developer Portal's URL tool has no `state` value and no sign-in cookie; when
Discord returns to `/api/discord/callback`, the callback redirects to
`/api/discord/login`, which runs the proper flow with one more Discord
approval screen (a short-lived `discord_oauth_retry` cookie stops a redirect
loop if a stateless callback comes back again). A portal Install Link without
`redirect_uri`/`response_type` stays inside Discord and never reaches the
callback. The callback logs each rejection reason (cancelled, missing cookie,
state mismatch, missing code, failed exchange) and its error pages tell them
apart, clear the sign-in cookies, and contain a **Try Discord sign-in again**
link.

The redirect URI `<APP_ORIGIN>/api/discord/callback` must be listed under
**OAuth2 > Redirects** in the Discord Developer Portal. Outside Discord and
outside embedded iframes, the title screen shows a **Sign in with Discord**
link to `/api/discord/login`.

#### Launching from Discord (App Launcher and `/goat`)

Players start the Activity with Discord application commands:

- **App Launcher.** An app with Activities enabled has one Entry Point command
  (`type: 4`, `PRIMARY_ENTRY_POINT`). Discord creates a default one when
  Activities are enabled; the server renames and updates it to `launch`
  ("Launch Adventures of the Almighty") with handler `DISCORD_LAUNCH_ACTIVITY`
  (`2`), or creates it if missing. When a player picks the app in the App
  Launcher (the Apps menu of a text channel, or Activities in a voice channel),
  Discord opens the Activity itself and posts a follow-up message in the
  channel. This path sends no interaction request to the server.
- **`/goat` slash command.** A chat command (`type: 1`, `CHAT_INPUT`) for any
  server channel the app can see. Discord sends the interaction to
  `POST /api/discord/interactions`. The server checks the Ed25519 signature
  (`X-Signature-Ed25519` and `X-Signature-Timestamp` over timestamp plus the
  raw body, using `DISCORD_PUBLIC_KEY`) and answers `LAUNCH_ACTIVITY`
  (`type: 12`). Discord then opens the Activity for that player in that
  channel.
- **Interaction endpoint.** `POST /api/discord/interactions` receives every
  Discord interaction. Its code lives in `src/server/discord-interactions/`
  and is independent of Discord login: it needs no `Origin` header and never
  reads player sessions. Missing or wrong signatures get `401`, and the
  endpoint returns `503` while `DISCORD_PUBLIC_KEY` is empty. A signed `PING`
  gets `PONG` (`{ "type": 1 }`), which is what the Developer Portal checks
  when the Interactions Endpoint URL is saved. Other interactions go to the
  handler registered for them:

  | Interaction | Handled by | Without a handler |
  | --- | --- | --- |
  | Application command (`2`): chat input, user, message, entry point | `/goat` and the entry point answer `LAUNCH_ACTIVITY` (`12`) | Private hint to use `/goat` |
  | Message component (`3`) | Handler for its `custom_id` | Private notice |
  | Autocomplete (`4`) | Handler for the command name | No suggestions (`8`) |
  | Modal submit (`5`) | Handler for its `custom_id` | Private notice |

  A handler that throws, takes longer than 2.5 seconds, or returns a response
  type Discord does not accept for that interaction is logged as
  `[discord-interactions]` with only the error class and source location.
  Discord still gets a private error reply, or no suggestions for
  autocomplete.

  To add a handler, register it in
  `src/server/discord-interactions/handlers.ts` with `chatInput`,
  `userCommand`, `messageCommand`, `autocomplete`, `component` or `modal`.
  Response builders such as `privateMessage` and `openModal` are in
  `responses.ts`. Component and modal handlers also match `id:details`
  custom IDs. Registering a handler does not create a command on Discord;
  commands are registered separately through `src/server/discord-commands.ts`.

  ```ts
  registry.component('example', () => privateMessage('Hello'))
  ```

The client keeps using `@discord/embedded-app-sdk` (`DiscordSDK`, `ready()`,
`authorize`, `authenticate`). The SDK has no call that opens the App Launcher,
so the commands above are the launch trigger.

To check the live App Launcher entry without starting the server, set
`VITE_DISCORD_CLIENT_ID` and `DISCORD_BOT_TOKEN` in `.env`. The command and
the Bun server use `DISCORD_CLIENT_ID` when set. With Node 22.17+ run

```sh
# Create or update only the launch entry
npm run discord:entry-point
# Read-only check for type 4 with handler 2
node --env-file-if-exists=.env --experimental-strip-types src/server/discord-entry-point.ts
```

The check accepts Discord's default launch description. Registration applies
the project's name, description and handler. Neither command changes `/goat`.
`bun run dev` does not run registration on startup.

When the Bun server starts with an application ID and `DISCORD_BOT_TOKEN`, it
runs `syncDiscordCommands` (`src/server/discord-commands.ts`). It lists the
app's global commands, creates the Entry Point command or patches it to
handler `2`, and creates `/goat` or updates its description. The result is
logged as `[discord-commands] App Launcher entry point: ...; /goat: ...`.
A failed sync (bad token, network error) logs a warning and the server keeps
running. Global commands can take a few minutes (sometimes up to an hour) to
appear in Discord.

### Vultr deployment

The server `.env` (`/srv/almighty-game/.env`) needs:

- `VITE_DISCORD_CLIENT_ID` — Discord Client ID; baked into the browser bundle
  at Docker build time (also passed as the build arg in `compose.yaml`).
- `DISCORD_CLIENT_ID` — the same Client ID, used at runtime to accept the
  Discord proxy origin.
- `DISCORD_CLIENT_SECRET` — Discord Client Secret, used by `/api/discord/token`
  and `/api/discord/callback`.
- `DISCORD_PUBLIC_KEY` — Discord Public Key (hex, General Information), used to
  verify signed `POST /api/discord/interactions` requests.
- `DISCORD_BOT_TOKEN` — Discord Bot token; at server start it registers the App
  Launcher entry point command and the `/goat` slash command with Discord.
- `APP_ORIGIN` — public HTTPS origin (`https://webprojecthosting.com`). The redirect
  routes build the OAuth `redirect_uri` from it.

`vultr/setup-git-deploy.sh` writes these from your local `.env` (it copies
`VITE_DISCORD_CLIENT_ID` into both ID variables, and adds
`DISCORD_BOT_TOKEN`/`DISCORD_PUBLIC_KEY` to the server `.env` when those keys
are missing or empty there, then restarts the container). After changing the Client ID,
public key or bot token, redeploy (push to `main`, rerun the setup script, or
run `ssh vultr-docker almighty-deploy`).

### Discord Developer Portal

1. Create an application (or open the existing one) and note its Client ID and
   Client Secret. Put them in `.env` as shown in `.env.example`.
2. Under **Activities > Settings**, turn on **Enable Activities**. Discord
   creates the default **Launch** Entry Point command. Under **Activities >
   URL Mappings**, map `/` to the game's public HTTPS hostname without the
   scheme (for example `game.example.com`). If the Discord proxy returns
   Cloudflare error 1003, check for a raw IP address in this mapping.
3. Under **General Information**, copy the **Public Key** into `.env` as
   `DISCORD_PUBLIC_KEY`. Under **Bot**, copy the bot token into `.env` as
   `DISCORD_BOT_TOKEN` (reset it first only if you do not have it). Keep both
   on the server only.
4. Under **OAuth2 > Redirects**, add
   `https://webprojecthosting.com/api/discord/callback` (replace the host with your
   domain if you use one). This makes the `/api/discord/login` redirect work.
5. Deploy, and make sure the server has `DISCORD_PUBLIC_KEY` and
   `DISCORD_BOT_TOKEN` (push to `main`, then rerun `vultr/setup-git-deploy.sh`
   with the values in your local `.env`). `docker logs almighty-game` shows
   `DISCORD_PUBLIC_KEY: set`, `DISCORD_BOT_TOKEN: set` and a
   `[discord-commands]` line with the command sync result.
6. Under **General Information > Interactions Endpoint URL**, enter
   `https://webprojecthosting.com/api/discord/interactions` and save. Discord sends a
   signed PING and only saves the URL when the server has the matching
   `DISCORD_PUBLIC_KEY`.
7. Run `npm run discord:entry-point` to register the global entry point. This
   covers registration only. Test the URL mapping by opening the
   Activity in Discord.
8. Add the app to your server: open `https://webprojecthosting.com/api/discord/login`
   in a browser (or click **Sign in with Discord** on the title screen), pick
   your server, and approve. The bot joins that server (with the
   `applications.commands` scope that `/goat` and the App Launcher need) and
   you return to the game signed in with your Discord name. The portal's
   Install Link is optional for this.
9. Launch the Activity in Discord: open the **App Launcher** in a channel of
   that server and pick the app (its `launch` entry point), or type `/goat` in
   a server channel. The game opens inside Discord and each player's Discord
   name becomes their character name.

Discord embeds the page from `https://<client id>.discordsays.com` inside
`discord.com`; the server sends `frame-ancestors` for `discord.com` and
`*.discordsays.com` and no `X-Frame-Options`.
