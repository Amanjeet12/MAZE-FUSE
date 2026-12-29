# Maze Fuse

First-person 3D bomber maze game. This local source edition uses the same Three.js renderer, game rules and UI as the hosted private test version, with a portable Node.js HTTP server for multiplayer rooms.

## Run on Windows

Install Node.js 22 or 24. Extract the ZIP, open the `maze-fuse-source` folder in VS Code, and open the integrated terminal. Run:

```powershell
npm run dev
```

Open http://localhost:5173. No npm dependencies or external API keys are needed. The Three.js ES modules (r188) are included in public/vendor with their MIT license. For PowerShell execution-policy errors, use `npm.cmd run dev`. Stop the server with Ctrl+C.

To use another port:

```powershell
$env:PORT = "5174"
npm run dev
```

## Controls

- WASD: move
- Mouse: look (click in the arena to capture it)
- Arrow keys: turn or move forward/back
- Space: place bomb
- Escape: pause/release the mouse
- Touch devices: swipe to look and use the direction buttons and BOMB button.

Select Classic Ruins, Labyrinth or Neon Maze, then Play solo or Escape maze. Use Create room and Join room to test multiplayer in separate browser tabs at the same localhost URL. The local server stores rooms in memory. Restarting it clears active rooms. It binds to 127.0.0.1 by default and is intended for local development.

## Source structure

- public/play.html — game menus and HUD
- public/game.css — interface and responsive controls
- public/scene.mjs — Three.js camera, 3D materials, meshes, effects and rendering
- public/engine.mjs — maze generation, movement, collision detection, bomb countdown/chain explosions, pickups, bots, and match rules (shared by browser and server)
- public/client.mjs — input handling, game loop, minimap, sound effects and HTTP multiplayer client
- public/vendor/ — Three.js and its license
- server/rooms.mjs — room state and server-side simulation
- server/index.mjs — local static HTTP server and POST /api/room
- tests/ — automated gameplay and API tests

## Make changes

Edit the map generation function `makeField` in engine.mjs for new maze layouts. The tile values are 0 = floor, 1 = permanent wall, 2 = destructible crate, 3 = bomb pickup, 4 = blast-range pickup, 5 = speed pickup. Each level is a 15 x 13 grid. See scene.mjs for the appearance and rendering of those tiles. Browser rendering uses WebGL 2.

Run automated checks:

```powershell
npm test
```

The tests cover maze connectivity, collisions, bombs, chain reactions, escape, AI rounds, two-player room synchronization and HTTP delivery. Interactive hardware-accelerated browser rendering still needs a playtest on your machine.

This project uses plain JavaScript modules with Three.js plus a small Node server. The original hosted Site uses Vinext and a persistent D1 room store. The portable local server replaces that hosted infrastructure; the game source itself is retained. For public deployment add secure access, rate limiting, reconnect handling, and operational monitoring as appropriate.
