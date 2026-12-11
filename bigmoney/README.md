# Big Money

A third-person online casino you walk around in. Play money only.

- **Slots** – 20 machines, five bet sizes.
- **Blackjack** – two tables ($10 and $100 minimum), five seats each, shared with whoever else is in the room. Six-deck shoe,
  dealer stands on 17 and peeks; double, split to four hands, surrender, insurance, and Perfect Pairs and 21+3 side bets.
  Cards and chips are dealt onto the felt in 3D. Chip rack betting with undo, rebet, 2× and auto-rebet; optional basic-strategy
  hints; keyboard keys; your own stats and hand history.
- **Texas Hold'em** – two no-limit tables ($5/$10 and $50/$100). House players fill empty seats and leave as friends sit down.
- **Bar** – drinks with timed perks, champagne confetti, a round for the house.
- **Style Shop** – outfits, hats, eyewear, chains, capes and wings that other players see.
- **Guns** – the armory is a glass case in the corner by the range gate. Your bag holds two guns (assault rifle, SMG,
  pump shotgun, scoped sniper, RPG or pistol); draw one anywhere with 1 or 2, put it away with H. Two grenades (G) always
  come along and come back over time. Anyone can shoot anyone outside the 1v1, explosives hurt whoever set them off
  too, and the room keeps everyone's health (it slowly comes back after a few quiet seconds). Die and it's WASTED;
  Respawn puts you at the front door. The test range is through the yellow door. Shift sprints, right-click or Q aims.
- **1v1** – pick a map (The Vault or the Oil Yard, both original) and get in the 1v1 line. Two players with matching
  picks are teleported in with the same random gun plus a pistol, 100 health each, 90 seconds. Headshots do 1.6× damage.
  Die and it's WASTED (red screen, Respawn at the entrance). Wins and losses are kept per opponent; others can watch from
  each arena's pressbox. The room referee holds the health, so a client can't heal itself.
- **Fishing** – cast, hook, fight the line, then hold your catch up for the camera. Fish go in your bag and sell at the
  Tackle Shop (worth ten times what they used to be). A 20-node upgrade tree and a 16-fish log.
- **Open rooms** – rooms run on a Cloudflare Worker (`worker/`). Turn on "Show this room on the home screen" in the ☰
  menu and your room is listed on the title screen, with a Join button, for as long as you're in it.
- **Cashier** – new players start with $10,000; daily bonus, and a $2,500 house comp when you're under $1,000.
- **Chat and emotes** – a chat dock (Enter), quick phrases, speech bubbles over heads, and 16 emotes (G, then 1–0).
- **Regulars** – a few people who wander the floor and talk to you when you walk up.
- **Hide mode** – the 🙈 button (always on screen) or **Esc** at any time covers the game with a spreadsheet that types
  down a column, renames the tab and mutes the sound. Esc again (or the Sheet2 tab) brings the game back.

## Run it

```
python bigmoney/scripts/serve.py
```

Then open http://localhost:8141. Controls: WASD or the on-screen stick to move, drag to look, **E** or the gold button to use things, **Enter** to chat.

## Playing together

Type the same room name on the title screen (or share the link in the ☰ menu).

Two ways a room can run:

- **Cloudflare (preferred, once deployed).** `worker/` is a Cloudflare Worker with one Durable Object per room code. It runs
  the table logic (`js/room.js`) on Cloudflare and every player connects to it over a WebSocket, so no one hosts from their
  own browser. Deploy with `npm install` then `npx wrangler deploy` in `bigmoney/worker/`, and put the printed address
  (as `wss://…`) in `ROOMS_URL` in `js/net.js`. Test locally with `npm run dev` there and `?local` on the game's URL;
  `?worker=<url>` tries another Worker, `?p2p` forces the fallback.
- **Peer-to-peer (fallback).** Players find each other through the public PeerJS broker and the first one in hosts the room
  in their browser. If the host leaves, someone else takes over; chips still on a table go back to their owners. With no
  internet you get a private room. Used when `ROOMS_URL` is empty or the Worker can't be reached.

Money, clothes, upgrades and the fish log are saved in the browser (`localStorage`), per device.

## Models

Everything 3D is built in Blender by `blender/build_assets.py`, and every texture is rendered in Blender by
`blender/textures.py` (procedural shaders on a 4D torus so they tile seamlessly, normal maps from a height pass, and flat
"vector" scenes for the printed table felts, the playing cards and the chip faces):

```
blender --background --python bigmoney/blender/build_assets.py
blender --background --python bigmoney/blender/build_assets.py -- --retex    # also re-render every texture
```

Textures are cached in `blender/tex/` (not committed) and baked into the .glb files as JPEGs. `www/assets/cards.png` and
`www/assets/chips.png` are used both on the felt and on the blackjack screen.

It writes `www/assets/casino.glb` (the building), `www/assets/props.glb` (avatar parts, clothes, rifle, rod, fish, targets),
`www/assets/layout.json` (walls, seats, machines, spawn points) and `blender/bigmoney.blend` to open and edit by hand.
Re-run it after changing the script; the game picks up the new files on refresh.

## Code map

| File | What it does |
| --- | --- |
| `js/main.js` | boot, input, camera, multiplayer sync, chat |
| `js/room.js`, `js/cards.js` | the referee: blackjack and poker rules, house players (runs in Node too) |
| `js/net.js`, `worker/worker.js` | rooms: the Cloudflare Worker over WebSockets, or peer-to-peer with host hand-over |
| `js/npcs.js` | the regulars who wander the floor and talk |
| `js/hide.js` | hide mode: the fake spreadsheet |
| `js/world.js`, `js/avatar.js` | loading the Blender exports, collisions, people |
| `js/blackjack.js`, `js/bj3d.js` | the blackjack screen (betting, play, stats, rules) and its cards and chips on the felt |
| `js/tables.js`, `js/slots.js`, `js/bar.js` | sitting down, poker UI, slots, bar / shop / cashier / menu |
| `js/range.js`, `js/fishing.js` | the range (armory, guns, reloads, the course) and the pond |
| `js/state.js` | save data and the catalogues (clothes, upgrades, fish) |
