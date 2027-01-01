# Changelog

All notable changes to Adventures of the Almighty are listed here.
The live game is the build on `main`.

## Unreleased

### Added

- `CHANGELOG.md` records notable changes.
- Experience and leveling. Players start at level 1 and can reach level 9. Hostile kills grant XP that grows with your level: 5 at level 1, 7 at level 2, 10 at level 3, and more after that. Later levels still take more kills, and a bar in the upper left shows level and progress. Other players see the level beside the name. Hostile mobs match the nearest player's level. Bosses are level 10.
- Cave -3 now starts with 3 knights in different spots.
- Level gates for deeper caves, the sky, and the final boss. Cave -1 needs level 1, Cave -2 needs level 2, and each deeper cave needs that cave's number. The sky needs level 5. Abyss -5 needs level 9.
- Unstuck button beside Help. It teleports you two squares to the right, and can be used once every 10 minutes.
- Hovering an item in the bag or hotbar shows a tooltip with its name, description, and stats.
- Press B to open or close the backpack. I and Tab still work too.
- When all five hunger icons are full, health regenerates 0.5 HP every second.
- Custom gold and purple pixel cursors for the pointer, buttons, and text fields.
- Terms of Service at `/tos` and a Privacy Policy at `/pp`. The landing screen links to both.
- Visiting the game in a web browser shows “Please use discord”. Play from the Discord Activity.

### Changed

- The landing screen lists five public Survival realms with live player counts. Hover a realm and choose Join. The old Join Public Realm button is gone.
- The private-room button on the landing screen says Join Private Room.
- The crafting menu shows recipes as a grid of item icons. Select a recipe to see its ingredients and craft it.
- Lapis is now **Gems**. The Cave -2 plane name, quest text, item name, and pickup labels use the new name.
- Starsteel is now **Goatsteel**. Bars, tools, and station descriptions use the new name.

### Fixed

- The goat player sprite no longer leaves unused tunic and hair values, so the project typechecks again.

### Removed

- Creative and Score Rush are gone. Every game is Survival.
- Leaderboards no longer appear on the landing screen. They are still in the in-game menu.
- The Score Rush leaderboard is gone.
- Creepers are gone. They no longer spawn, explode, or drop loot.

## 2026-12-30

### Added

- Crafting menu search. Type a recipe or item name to filter the list.
- Leaderboards show each player's display name.

### Changed

- Air Wizard is now **Arch Mage**. Magma Wyrm is now **Dire Great Wolf**. Quest text, the Totem of Air, and boss announcements use the new names.
- Crafting ingredient costs and trader prices are 1.5× the previous values, rounded to whole numbers. Crafted amounts and score rewards are unchanged.
- Resource, creature, and boss drops are smaller. Trees, rocks, and most ores yield fewer items. Creature loot is chance-based. Bosses still drop their unique rewards, in smaller stacks.
- Tutorial steps and on-screen hints match the new crafting costs.
- Leaderboards show at most 10 names, so the Discord Activity view needs less scrolling.
- Discord Activity sign-in uses the server profile nickname as the in-game name when Discord provides one.
- Overworld music uses a new melody.

## 2026-12-29 — Music and README

### Changed

- Overworld music was replaced.
- The public README is shorter and written for players and self-hosters.

## 2026-12-29 — Beta

### Added

- Fantasy title-screen background (`public/backdrop.png`).

### Changed

- Menus and the title screen use a purple theme.
- Gem items, tools, armor, and quest text now say **Almighty**.
- The title screen no longer shows the goat-head mark above the logo.

## 2026-12-29 — Shared worlds

### Changed

- Shared public worlds and private rooms run on a Colyseus game server. The server decides movement, blocks, creatures, bosses, crafting, and scores.
- The app runs as one Bun process with SQLite saves, behind the production site.

### Fixed

- Discord Activity launch, interactions, and reconnects after the shared-world rewrite.

## 2026-12-29 — Discord Activity

### Added

- Discord Activity support, so a voice channel can share one private room.
- Sign in with Discord on the website. Guest progress carries over once.
- Discord App Launcher entry point and signed interaction handling.

### Changed

- Production deploys from `main` to the Vultr host.
