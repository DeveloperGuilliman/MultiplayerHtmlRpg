# Dungeon Together

Dungeon Together is a small, browser-based cooperative dungeon RPG. Explore a procedurally generated dungeon, fight monsters, and share the adventure with friends.

## Features

- 40 × 40 tile dungeon with a camera centered on your character
- Three enemy types: moss slimes, bone walkers, and gloom wraiths
- Real-time play with synchronized 200 ms game ticks
- Earn experience, level up, and improve player attributes
- Host-authoritative game simulation shared over WebRTC data channels
- Independently collapsible right-side panels
- No build step, dependencies, accounts, or application server

## Run the game

Serve the repository directory over HTTP:

```sh
python3 -m http.server 8000
```

Open [http://localhost:8000](http://localhost:8000) in a modern browser. For other hosts, serve the files over HTTPS; WebRTC requires a secure context except on localhost.

## Play together

1. The host selects **Start a new game**, then **Copy invite link**, and sends that link to a friend.
2. The friend opens the link. The game prepares a reply code automatically; they copy it and send it back.
3. The host pastes the reply code and selects **Connect player**.
4. To invite another player, the host selects **Invite another** and repeats the exchange.

Each player needs a separate invite. The invite/reply exchange is manual WebRTC signaling, so the host must be available to connect each guest. A public STUN server is used for direct connections; some networks may require a TURN relay, which this project does not currently provide. Keep invite links and reply codes private while connecting.

## Controls

| Input | Action |
| --- | --- |
| **W A S D** or **arrow keys** | Move one tile on the next game tick |
| **Space** | Attack an adjacent monster |
| Panel chevron buttons | Collapse or expand each right-side panel independently |

## Experience and attributes

The player who lands the finishing blow earns experience: slimes give 10 XP, bone walkers 15 XP, and wraiths 20 XP. Level 2 requires 100 XP; each later level requires 50 more than the previous one. Every level grants one attribute point, which can be spent in the **Your Adventurer** panel:

- **Might**: +1 damage per point
- **Vitality**: +2 maximum health per point, and restores 2 health when increased
- **Agility**: +10% chance to dodge monster attacks per point, up to 50%

## How multiplayer works

The host's browser owns the game state and advances the world every 200 ms. Guests send their actions and attribute upgrades to the host, and the host broadcasts the authoritative state to all connected players. Monster movement, combat, experience, levels, and attributes are resolved by the host, keeping the party synchronized.
