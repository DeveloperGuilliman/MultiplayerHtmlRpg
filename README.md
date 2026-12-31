# Dungeon Together

A small, browser-based cooperative dungeon RPG. The host's browser runs the game simulation and advances it every 500 ms; connected players send actions to the host and receive the same authoritative dungeon state over WebRTC data channels.

## Run locally

Serve this directory over HTTP (or deploy it to any static web host), then open `index.html` in a modern browser:

```sh
python3 -m http.server 8000
```

Visit `http://localhost:8000`. WebRTC generally requires HTTPS outside localhost.

## Play together

1. The host clicks **Start a new game**. A new invite code is created for the first player.
2. The host copies and sends the invite code to a friend.
3. The friend clicks **Join session**, pastes the invite, and selects **Create reply code**.
4. The friend sends the reply code to the host, who pastes it into **Reply code from player** and selects **Connect player**.
5. To invite more players, the host selects **New invite** and repeats the exchange.

The invite/reply exchange is manual WebRTC signaling; no accounts or application server are used. A public STUN server helps peers establish direct connections, but some restrictive networks require a TURN relay and may not connect. Keep invite and reply codes private while connecting.

## Publish with GitHub Pages

The workflow in `.github/workflows/pages.yml` deploys the repository root whenever a commit is pushed to `main`. Enable it once in the repository's **Settings → Pages → Build and deployment → Source** by selecting **GitHub Actions**. The site will then be available at `https://developerguilliman.github.io/MultiplayerHtmlRpg/` after the workflow completes.

## Controls

- **W A S D** or **arrow keys**: move one tile (takes effect on the next 500 ms host tick).
- **Space**: attack an adjacent creature.

The game generates a 40 × 40 dungeon with moss slimes, bone walkers, and gloom wraiths. The camera follows the local player. The host is authoritative for movement, monster behavior, combat, and tick progression.
