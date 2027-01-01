# Adventures of the Almighty

Top-down survival crafting in a 16×16 pixel world. Chop, mine, and craft better
tools, build with ladders across nine stacked planes (from the Abyss up to the
Citadel), and beat four multi-phase bosses.

Play a tutorial or survival, solo or with friends in one of five public realms
or a private room.

Play from Discord. Opening [webprojecthosting.com](https://webprojecthosting.com)
in a web browser shows “Please use discord”.
[Terms of Service](https://webprojecthosting.com/tos) and the
[Privacy Policy](https://webprojecthosting.com/pp) stay on the same site.

## Features

- Canvas world with React menus
- Solo play, five public realms, and private rooms
- Saved worlds, guest progress, and Discord sign-in
- Leaderboards for score, bosses, depth, and days survived
- Discord Activity play, so a voice channel can share one private room

## Run locally

You need [Bun](https://bun.sh).

```sh
bun install
bun run dev
```

A normal browser visit to [http://127.0.0.1:5189](http://127.0.0.1:5189) shows
“Please use discord”. To play locally, open
[http://127.0.0.1:5189/?frame_id=local](http://127.0.0.1:5189/?frame_id=local).
The local server accepts writes only from its own address, so use `127.0.0.1`.

`bun run dev` starts the page and the game server together. The page proxies
`/api` and `/colyseus` to that server. Local data is stored under `data/`.

Copy `.env.example` to `.env` if you want Discord sign-in while testing.

```sh
bun run test
bun run typecheck
bun run build
bun run start
```

After `bun run build && bun run start`, the production-style server listens on
[http://127.0.0.1:3000](http://127.0.0.1:3000).

## Project layout

- `src/game/` — rules, world generation, items, recipes, bosses, and quests
- `src/ui/` — title screen, HUD, and menus
- `src/assets/` — sprites, palette, and sound
- `src/net/` and `src/session/` — shared-world client code
- `src/server/` — website, API, saves, and shared worlds
- `public/` — fonts and the title-screen background (`backdrop.png`)

UI themes are Dusk (dark, default) and Dawn (light). Tokens live at the top of
`src/index.css`.

## Saves and accounts

Progress is saved in the browser and on the server, then merged. Guests keep a
local session. Signing in with Discord, or playing inside a Discord Activity,
uses the Discord name and carries guest progress over once.

Leaderboards keep one best row per player per board. The server rejects values
outside each board’s range.

## Multiplayer

Shared worlds run on the server. Browsers send player actions; the server
decides movement, blocks, creatures, bosses, crafting, and scores. A dropped
player can reconnect for a short time.

## Discord

The game is meant to be played as a Discord Activity. A web browser visit
shows “Please use discord”. Discord credentials belong in `.env` (see
`.env.example`) and stay on the server.

To enable Discord for your own copy:

1. Create a Discord application and turn on Activities.
2. Map the Activity URL to your public HTTPS hostname.
3. Add your site’s Discord callback URL under OAuth2 redirects.
4. Set the Interactions Endpoint URL if you use slash commands or the App
   Launcher.
5. Put the client ID, client secret, public key, and bot token in the server
   environment, then deploy.

## Self-hosting

The app is one Bun process: static files, API, SQLite, and shared worlds.
SQLite lives on a volume. Put HTTPS in front of the app, set `APP_ORIGIN` to
your public origin, and run a single instance if you want live multiplayer
(rooms are kept in memory).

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

Keep secrets in the server environment.
