# Dungeon Together

A small, browser-based cooperative dungeon RPG. The host's browser runs the game simulation and advances it every 500 ms; connected players send actions to the host and receive the same authoritative dungeon state over WebRTC data channels.

## Run locally

Serve this directory over HTTP (or deploy it to any static web host), then open `index.html` in a modern browser:

```sh
python3 -m http.server 8000
```

Visit `http://localhost:8000`. WebRTC generally requires HTTPS outside localhost.

## Play together

1. The host clicks **Start a new game**, then **Copy invite link** and sends the link to a friend.
2. The friend opens the link. Their reply code is prepared automatically; they copy it and send it back.
3. The host pastes that reply code and clicks **Connect player**.
4. For another player, the host clicks **Invite another** and repeats the exchange.

Invite links open directly; the host only needs to paste the short reply code. No accounts or application server are used. A public STUN server helps peers establish direct connections, but some restrictive networks require a TURN relay and may not connect. Keep invite links and reply codes private while connecting.

## Publish with GitHub Pages

The workflow in `.github/workflows/pages.yml` deploys the repository root whenever a commit is pushed to `main`. Enable it once in the repository's **Settings → Pages → Build and deployment → Source** by selecting **GitHub Actions**. The site will then be available at `https://developerguilliman.github.io/MultiplayerHtmlRpg/` after the workflow completes.

## Controls

- **W A S D** or **arrow keys**: move one tile (takes effect on the next 500 ms host tick).
- **Space**: attack an adjacent creature.

The game generates a 40 × 40 dungeon with moss slimes, bone walkers, and gloom wraiths. The camera follows the local player. The host is authoritative for movement, monster behavior, combat, and tick progression.
