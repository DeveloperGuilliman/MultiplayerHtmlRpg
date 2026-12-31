"use strict";

(() => {
  const MAP_SIZE = 40;
  const TICK_MS = 200;
  const TILE_SIZE = 32;
  const MAX_HEALTH = 5;
  const ATTRIBUTE_KEYS = ["might", "vitality", "agility"];
  const MONSTERS = {
    slime: { name: "Moss slime", hp: 2, damage: 1, xp: 10, color: "#9bc866", range: 7, step: 2 },
    skeleton: { name: "Bone walker", hp: 3, damage: 1, xp: 15, color: "#ddd5b9", range: 9, step: 1 },
    wraith: { name: "Gloom wraith", hp: 2, damage: 2, xp: 20, color: "#b5a0e8", range: 11, step: 1 }
  };
  const COLORS = ["#b4e17c", "#e3bd72", "#8bc4e7", "#d5a5df", "#e78f82", "#86d3b2"];
  const canvas = document.querySelector("#game");
  const ctx = canvas.getContext("2d");
  const byId = (id) => document.getElementById(id);
  const ui = {
    overlay: byId("welcome-overlay"),
    joinFlow: byId("join-flow"),
    joinInputStep: byId("join-input-step"),
    joinReplyFlow: byId("join-reply-flow"),
    answerFlow: byId("answer-flow"),
    inviteFlow: byId("invite-flow"),
    offerInput: byId("offer-input"),
    answerInput: byId("answer-input"),
    inviteOutput: byId("invite-output"),
    replyOutput: byId("reply-output"),
    name: byId("player-name"),
    note: byId("session-note"),
    toast: byId("game-toast")
  };

  let game = null;
  let localPlayerId = null;
  let isHost = false;
  let tickTimer = null;
  let pendingActions = new Map();
  let peers = new Map();
  let toastTimer = null;
  let toastQueue = [];
  let seedCounter = 0;

  function randomInt(max) {
    return Math.floor(Math.random() * max);
  }

  function generateDungeon() {
    const map = Array.from({ length: MAP_SIZE }, () => Array(MAP_SIZE).fill(1));
    const rooms = [];
    for (let attempt = 0; attempt < 120 && rooms.length < 10; attempt += 1) {
      const width = 5 + randomInt(5);
      const height = 5 + randomInt(5);
      const x = 1 + randomInt(MAP_SIZE - width - 2);
      const y = 1 + randomInt(MAP_SIZE - height - 2);
      const room = { x, y, width, height, cx: Math.floor(x + width / 2), cy: Math.floor(y + height / 2) };
      if (rooms.some((other) =>
        x < other.x + other.width + 2 && x + width + 2 > other.x &&
        y < other.y + other.height + 2 && y + height + 2 > other.y
      )) continue;
      rooms.push(room);
      for (let row = y; row < y + height; row += 1) {
        for (let col = x; col < x + width; col += 1) map[row][col] = 0;
      }
    }

    for (let i = 1; i < rooms.length; i += 1) {
      const from = rooms[i - 1];
      const to = rooms[i];
      const horizontalFirst = randomInt(2) === 0;
      const carveHorizontal = (x1, x2, y) => {
        for (let x = Math.min(x1, x2); x <= Math.max(x1, x2); x += 1) map[y][x] = 0;
      };
      const carveVertical = (y1, y2, x) => {
        for (let y = Math.min(y1, y2); y <= Math.max(y1, y2); y += 1) map[y][x] = 0;
      };
      if (horizontalFirst) {
        carveHorizontal(from.cx, to.cx, from.cy);
        carveVertical(from.cy, to.cy, to.cx);
      } else {
        carveVertical(from.cy, to.cy, from.cx);
        carveHorizontal(from.cx, to.cx, to.cy);
      }
    }
    return { map, rooms };
  }

  function startGame(name) {
    const { map, rooms } = generateDungeon();
    const first = rooms[0] || { cx: 2, cy: 2 };
    const players = [{
      id: "p1",
      name: cleanName(name),
      x: first.cx,
      y: first.cy,
      hp: MAX_HEALTH,
      color: COLORS[0],
      host: true,
      level: 1,
      experience: 0,
      attributePoints: 0,
      attributes: { might: 1, vitality: 1, agility: 1 }
    }];
    const used = new Set([`${first.cx},${first.cy}`]);
    const monsters = [];
    const kinds = Object.keys(MONSTERS);
    for (let i = 0; i < 12; i += 1) {
      const kind = kinds[i % kinds.length];
      let position = null;
      for (let tries = 0; tries < 200; tries += 1) {
        const room = rooms[1 + randomInt(Math.max(1, rooms.length - 1))] || first;
        const x = room.x !== undefined ? room.x + randomInt(room.width) : room.cx;
        const y = room.y !== undefined ? room.y + randomInt(room.height) : room.cy;
        const key = `${x},${y}`;
        if (map[y]?.[x] === 0 && !used.has(key)) {
          position = { x, y };
          used.add(key);
          break;
        }
      }
      if (!position) continue;
      monsters.push({
        id: `m${i + 1}`,
        kind,
        x: position.x,
        y: position.y,
        hp: MONSTERS[kind].hp
      });
    }
    game = { map, players, monsters, tick: 0, seed: ++seedCounter };
    localPlayerId = "p1";
    pendingActions = new Map();
    ui.overlay.classList.add("hidden");
    render();
    if (isHost) startTicks();
  }

  function cleanName(value) {
    const name = String(value || "").trim().slice(0, 18);
    return name || "Adventurer";
  }

  function playerById(id) {
    return game?.players.find((player) => player.id === id);
  }

  function attributeValue(player, attribute) {
    return player.attributes?.[attribute] || 1;
  }

  function maxHealth(player) {
    return MAX_HEALTH + (attributeValue(player, "vitality") - 1) * 2;
  }

  function experienceForNextLevel(level) {
    return 100 + (level - 1) * 50;
  }

  function occupied(x, y, exceptId) {
    return game.players.some((player) => player.id !== exceptId && player.x === x && player.y === y);
  }

  function monsterAt(x, y) {
    return game.monsters.find((monster) => monster.x === x && monster.y === y);
  }

  function queueLocalAction(action) {
    if (!game || !localPlayerId) return;
    if (isHost) {
      pendingActions.set(localPlayerId, action);
      return;
    }
    for (const peer of peers.values()) {
      if (peer.channel?.readyState === "open" && peer.role === "guest") {
        peer.channel.send(JSON.stringify({ type: "action", action }));
        return;
      }
    }
  }

  function applyAction(player, action) {
    if (!player || player.hp <= 0 || !action) return;
    if (action.type === "move") {
      const x = player.x + action.dx;
      const y = player.y + action.dy;
      if (game.map[y]?.[x] === 0 && !occupied(x, y, player.id)) {
        player.x = x;
        player.y = y;
      }
    } else if (action.type === "attack") {
      const target = game.monsters
        .filter((monster) => Math.abs(monster.x - player.x) + Math.abs(monster.y - player.y) <= 1)
        .sort((a, b) => (Math.abs(a.x - player.x) + Math.abs(a.y - player.y)) -
          (Math.abs(b.x - player.x) + Math.abs(b.y - player.y)))[0];
      if (!target) return;
      target.hp -= attributeValue(player, "might");
      if (target.hp <= 0) {
        game.monsters = game.monsters.filter((monster) => monster.id !== target.id);
        awardExperience(player, MONSTERS[target.kind].xp, MONSTERS[target.kind].name);
      } else {
        showToast(`${MONSTERS[target.kind].name} hit`);
      }
    }
  }

  function awardExperience(player, amount, monsterName) {
    player.experience += amount;
    let levelsGained = 0;
    while (player.experience >= experienceForNextLevel(player.level)) {
      player.experience -= experienceForNextLevel(player.level);
      player.level += 1;
      player.attributePoints += 1;
      levelsGained += 1;
    }
    if (levelsGained) {
      const points = levelsGained === 1 ? "attribute point" : "attribute points";
      showToast(`${monsterName} defeated · Level ${player.level}! +${levelsGained} ${points}`);
    } else {
      showToast(`${monsterName} defeated · +${amount} XP`);
    }
  }

  function assignAttribute(playerId, attribute) {
    const player = playerById(playerId);
    if (!player || !ATTRIBUTE_KEYS.includes(attribute) || player.attributePoints < 1) return false;
    player.attributes ||= { might: 1, vitality: 1, agility: 1 };
    player.attributes[attribute] = attributeValue(player, attribute) + 1;
    player.attributePoints -= 1;
    if (attribute === "vitality") {
      player.hp = Math.min(maxHealth(player), player.hp + 2);
    }
    showToast(`${player.name}'s ${attribute} increased`);
    return true;
  }

  function requestAttribute(attribute) {
    if (!ATTRIBUTE_KEYS.includes(attribute) || !localPlayerId) return;
    if (isHost) {
      if (assignAttribute(localPlayerId, attribute)) {
        render();
        broadcast({ type: "state", state: game });
      }
      return;
    }
    for (const peer of peers.values()) {
      if (peer.channel?.readyState === "open" && peer.role === "guest") {
        peer.channel.send(JSON.stringify({ type: "allocate", attribute }));
        return;
      }
    }
  }

  function hostTick() {
    if (!game || !isHost) return;
    game.tick += 1;
    for (const player of game.players) {
      applyAction(player, pendingActions.get(player.id));
    }
    pendingActions.clear();
    moveMonsters();
    for (const player of game.players) {
      if (player.hp <= 0) {
        player.hp = maxHealth(player);
        const spawn = findSpawn();
        player.x = spawn.x;
        player.y = spawn.y;
        showToast(`${player.name} was revived`);
      }
    }
    render();
    broadcast({ type: "state", state: game });
  }

  function moveMonsters() {
    for (const monster of game.monsters) {
      const stats = MONSTERS[monster.kind];
      if (game.tick % stats.step !== 0) continue;
      const targets = game.players.filter((player) => player.hp > 0)
        .sort((a, b) => (Math.abs(a.x - monster.x) + Math.abs(a.y - monster.y)) -
          (Math.abs(b.x - monster.x) + Math.abs(b.y - monster.y)));
      const target = targets[0];
      if (!target) continue;
      const distance = Math.abs(target.x - monster.x) + Math.abs(target.y - monster.y);
      if (distance <= 1) {
        const dodgeChance = Math.min(0.5, (attributeValue(target, "agility") - 1) * 0.1);
        if (Math.random() < dodgeChance) {
          showToast(`${target.name} dodged the ${stats.name}'s attack`);
          continue;
        }
        target.hp = Math.max(0, target.hp - stats.damage);
        continue;
      }
      if (distance > stats.range) continue;
      const options = [
        { x: monster.x + Math.sign(target.x - monster.x), y: monster.y },
        { x: monster.x, y: monster.y + Math.sign(target.y - monster.y) }
      ];
      if (Math.random() < 0.5) options.reverse();
      const next = options.find((position) =>
        game.map[position.y]?.[position.x] === 0 &&
        !occupied(position.x, position.y, null) &&
        !game.monsters.some((other) => other.id !== monster.id && other.x === position.x && other.y === position.y)
      );
      if (next) {
        monster.x = next.x;
        monster.y = next.y;
      }
    }
  }

  function startTicks() {
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = setInterval(hostTick, TICK_MS);
  }

  function broadcast(message) {
    const payload = JSON.stringify(message);
    for (const peer of peers.values()) {
      if (peer.channel?.readyState === "open" && peer.role === "host") peer.channel.send(payload);
    }
  }

  function showToast(message) {
    toastQueue.push(message);
    if (toastQueue.length === 1) displayToast();
  }

  function displayToast() {
    if (!toastQueue.length) return;
    ui.toast.textContent = toastQueue[0];
    ui.toast.classList.add("visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      ui.toast.classList.remove("visible");
      toastQueue.shift();
      setTimeout(displayToast, 220);
    }, 1400);
  }

  function render() {
    drawMap();
    renderHud();
  }

  function drawMap() {
    if (!game) {
      ctx.fillStyle = "#111813";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      drawIdlePattern();
      return;
    }
    const me = playerById(localPlayerId) || game.players[0];
    const viewTilesX = canvas.width / TILE_SIZE;
    const viewTilesY = canvas.height / TILE_SIZE;
    const cameraX = Math.max(0, Math.min(MAP_SIZE - viewTilesX, me.x - viewTilesX / 2));
    const cameraY = Math.max(0, Math.min(MAP_SIZE - viewTilesY, me.y - viewTilesY / 2));
    ctx.fillStyle = "#121913";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const startX = Math.floor(cameraX);
    const startY = Math.floor(cameraY);
    const endX = Math.ceil(cameraX + viewTilesX);
    const endY = Math.ceil(cameraY + viewTilesY);
    for (let y = startY; y < endY; y += 1) {
      for (let x = startX; x < endX; x += 1) {
        const px = Math.floor((x - cameraX) * TILE_SIZE);
        const py = Math.floor((y - cameraY) * TILE_SIZE);
        if (game.map[y]?.[x] === 1) {
          ctx.fillStyle = "#29352c";
          ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
          ctx.fillStyle = "#354338";
          ctx.fillRect(px + 1, py + 1, TILE_SIZE - 2, 2);
          ctx.fillStyle = "#232d25";
          ctx.fillRect(px + 2, py + 6, 2, TILE_SIZE - 7);
        } else {
          ctx.fillStyle = ((x * 7 + y * 13) % 4 === 0) ? "#1b251e" : "#1d2820";
          ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
          if ((x * 11 + y * 3) % 17 === 0) {
            ctx.fillStyle = "#334034";
            ctx.fillRect(px + 8, py + 10, 2, 2);
            ctx.fillRect(px + 20, py + 22, 2, 2);
          }
        }
        ctx.strokeStyle = "rgba(10, 17, 12, .16)";
        ctx.strokeRect(px, py, TILE_SIZE, TILE_SIZE);
      }
    }
    for (const monster of game.monsters) {
      const x = (monster.x - cameraX + 0.5) * TILE_SIZE;
      const y = (monster.y - cameraY + 0.5) * TILE_SIZE;
      if (x < -TILE_SIZE || y < -TILE_SIZE || x > canvas.width + TILE_SIZE || y > canvas.height + TILE_SIZE) continue;
      const stats = MONSTERS[monster.kind];
      drawMonsterSprite(monster, x, y, stats);
      drawHealthDots(x, y + 14, monster.hp, stats.hp, stats.color);
    }
    for (const player of game.players) {
      const x = (player.x - cameraX + 0.5) * TILE_SIZE;
      const y = (player.y - cameraY + 0.5) * TILE_SIZE;
      if (x < -TILE_SIZE || y < -TILE_SIZE || x > canvas.width + TILE_SIZE || y > canvas.height + TILE_SIZE) continue;
      drawPlayerSprite(player, x, y, player.id === localPlayerId);
    }
  }

  function drawMonsterSprite(monster, x, y, stats) {
    ctx.save();
    const float = Math.sin(game.tick * 0.18 + Number(monster.id.slice(1)) * 0.8) * 1.1;
    ctx.translate(x, y + float);
    ctx.beginPath();
    ctx.fillStyle = "rgba(7, 11, 8, .72)";
    ctx.ellipse(0, 9 - float, 10, 3.5, 0, 0, Math.PI * 2);
    ctx.fill();

    if (monster.kind === "slime") {
      drawSlime(stats.color);
    } else if (monster.kind === "skeleton") {
      drawSkeleton(stats.color);
    } else {
      drawWraith(stats.color);
    }
    ctx.restore();
  }

  function drawSlime(color) {
    const body = ctx.createLinearGradient(0, -11, 0, 9);
    body.addColorStop(0, "#d0ee8a");
    body.addColorStop(0.35, color);
    body.addColorStop(1, "#527d3e");
    ctx.beginPath();
    ctx.moveTo(-11, 7);
    ctx.bezierCurveTo(-14, 3, -11, -7, -5, -8);
    ctx.quadraticCurveTo(-1, -13, 4, -8);
    ctx.bezierCurveTo(11, -7, 13, 1, 10, 7);
    ctx.quadraticCurveTo(1, 11, -7, 9);
    ctx.closePath();
    ctx.fillStyle = body;
    ctx.strokeStyle = "#2b4730";
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(-7, -4);
    ctx.quadraticCurveTo(-3, -8, 1, -7);
    ctx.strokeStyle = "rgba(238, 255, 187, .72)";
    ctx.lineWidth = 1.5;
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.fillStyle = "#193326";
    ctx.beginPath();
    ctx.ellipse(-4, -1, 1.5, 2, 0, 0, Math.PI * 2);
    ctx.ellipse(4, -1, 1.5, 2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#e9f9bd";
    ctx.fillRect(-4.5, -1.5, 1, 1);
    ctx.fillRect(3.5, -1.5, 1, 1);
    ctx.beginPath();
    ctx.moveTo(-2, 4);
    ctx.quadraticCurveTo(0, 5.5, 2, 4);
    ctx.strokeStyle = "#36532f";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.quadraticCurveTo(1, -14, 5, -13);
    ctx.quadraticCurveTo(4, -9, 0, -9);
    ctx.fillStyle = "#b7df71";
    ctx.fill();
  }

  function drawSkeleton(color) {
    const bone = (x1, y1, x2, y2) => {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.lineCap = "round";
      ctx.strokeStyle = "#514734";
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.beginPath();
      ctx.fillStyle = "#c5b999";
      ctx.arc(x2, y2, 2.2, 0, Math.PI * 2);
      ctx.fill();
    };

    bone(-4, 3, -6, 10);
    bone(4, 3, 6, 10);
    bone(-5, -3, -9, 1);
    bone(5, -3, 9, 1);
    ctx.beginPath();
    ctx.moveTo(0, -1);
    ctx.lineTo(0, 7);
    ctx.strokeStyle = "#554936";
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.stroke();
    for (let rib = 0; rib < 3; rib += 1) {
      ctx.beginPath();
      ctx.moveTo(-4, rib * 3);
      ctx.quadraticCurveTo(0, rib * 3 + 3, 4, rib * 3);
      ctx.strokeStyle = "#8f8263";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.ellipse(0, -7, 7, 7, 0, 0, Math.PI * 2);
    ctx.fillStyle = "#ddd5b9";
    ctx.strokeStyle = "#514734";
    ctx.lineWidth = 1.5;
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(-2.7, -7, 1.8, 2.2, 0, 0, Math.PI * 2);
    ctx.ellipse(2.7, -7, 1.8, 2.2, 0, 0, Math.PI * 2);
    ctx.fillStyle = "#403829";
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0, -5);
    ctx.lineTo(-1, -3);
    ctx.lineTo(1, -3);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-3, -1);
    ctx.lineTo(3, -1);
    ctx.strokeStyle = "#8e8162";
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  function drawWraith(color) {
    const robe = ctx.createLinearGradient(-8, -13, 8, 11);
    robe.addColorStop(0, "#dfd3ff");
    robe.addColorStop(0.32, color);
    robe.addColorStop(1, "#594789");
    ctx.beginPath();
    ctx.moveTo(-7, -7);
    ctx.quadraticCurveTo(-10, -12, -3, -14);
    ctx.quadraticCurveTo(4, -16, 8, -9);
    ctx.quadraticCurveTo(11, -4, 8, 2);
    ctx.lineTo(10, 8);
    ctx.quadraticCurveTo(6, 6, 3, 10);
    ctx.quadraticCurveTo(0, 6, -3, 10);
    ctx.quadraticCurveTo(-6, 6, -10, 8);
    ctx.lineTo(-8, 1);
    ctx.quadraticCurveTo(-11, -3, -7, -7);
    ctx.closePath();
    ctx.fillStyle = robe;
    ctx.strokeStyle = "#413657";
    ctx.lineWidth = 1.8;
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(0, -6, 5.7, 5.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = "#201a31";
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(-2.2, -6, 1.1, 1.4, 0, 0, Math.PI * 2);
    ctx.ellipse(2.2, -6, 1.1, 1.4, 0, 0, Math.PI * 2);
    ctx.fillStyle = "#b8fbf2";
    ctx.shadowColor = "#91f4e8";
    ctx.shadowBlur = 5;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.moveTo(-8, -2);
    ctx.quadraticCurveTo(-12, 1, -10, 4);
    ctx.moveTo(8, -1);
    ctx.quadraticCurveTo(12, 2, 10, 5);
    ctx.strokeStyle = "rgba(199, 183, 255, .75)";
    ctx.lineWidth = 1.4;
    ctx.lineCap = "round";
    ctx.stroke();
  }

  function drawPlayerSprite(player, x, y, isLocal) {
    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.fillStyle = "rgba(7, 11, 8, .78)";
    ctx.ellipse(0, 10, 11, 4, 0, 0, Math.PI * 2);
    ctx.fill();

    if (isLocal) {
      ctx.beginPath();
      ctx.ellipse(0, 5, 14, 7, 0, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(180, 225, 124, .68)";
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    ctx.fillStyle = "#263127";
    ctx.strokeStyle = "#172019";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-5, 2);
    ctx.lineTo(5, 2);
    ctx.lineTo(6, 10);
    ctx.lineTo(1, 10);
    ctx.lineTo(0, 7);
    ctx.lineTo(-2, 10);
    ctx.lineTo(-6, 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.quadraticCurveTo(9, -9, 8, -2);
    ctx.lineTo(11, 8);
    ctx.lineTo(4, 7);
    ctx.lineTo(0, 10);
    ctx.lineTo(-4, 7);
    ctx.lineTo(-11, 8);
    ctx.lineTo(-8, -2);
    ctx.quadraticCurveTo(-9, -9, 0, -10);
    ctx.closePath();
    ctx.fillStyle = player.color;
    ctx.strokeStyle = "#202a21";
    ctx.lineWidth = 1.7;
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(0, 7);
    ctx.strokeStyle = "rgba(255, 255, 255, .28)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = "#d8bc8d";
    ctx.fillRect(-4, 3, 8, 2);
    ctx.fillStyle = "#f0d7a8";
    ctx.fillRect(-1, 3, 2, 2);

    ctx.beginPath();
    ctx.moveTo(-6, -9);
    ctx.quadraticCurveTo(-6, -15, 0, -15);
    ctx.quadraticCurveTo(7, -14, 7, -8);
    ctx.lineTo(4, -5);
    ctx.lineTo(-4, -5);
    ctx.closePath();
    ctx.fillStyle = player.color;
    ctx.strokeStyle = "#202a21";
    ctx.lineWidth = 1.4;
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(0, -7, 4.5, 4.8, 0, 0, Math.PI * 2);
    ctx.fillStyle = "#e7c99b";
    ctx.fill();
    ctx.fillStyle = "#573d31";
    ctx.beginPath();
    ctx.moveTo(-4, -9);
    ctx.quadraticCurveTo(0, -12, 4, -9);
    ctx.lineTo(2, -7);
    ctx.lineTo(-2, -8);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#273023";
    ctx.fillRect(-2.5, -7, 1, 1);
    ctx.fillRect(1.5, -7, 1, 1);

    ctx.beginPath();
    ctx.moveTo(6, 0);
    ctx.lineTo(11, -5);
    ctx.strokeStyle = "#5b422b";
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(10, -5);
    ctx.lineTo(15, -12);
    ctx.lineTo(14, -5);
    ctx.lineTo(11, -3);
    ctx.closePath();
    ctx.fillStyle = "#dce8de";
    ctx.strokeStyle = "#657873";
    ctx.lineWidth = 1;
    ctx.fill();
    ctx.stroke();

    ctx.font = "9px 'DM Sans', sans-serif";
    const nameWidth = Math.max(25, ctx.measureText(player.name).width + 10);
    ctx.fillStyle = "rgba(12, 17, 13, .92)";
    ctx.fillRect(-nameWidth / 2, -31, nameWidth, 13);
    ctx.strokeStyle = isLocal ? "#7f9b5b" : "#536054";
    ctx.lineWidth = 1;
    ctx.strokeRect(-nameWidth / 2, -31, nameWidth, 13);
    ctx.fillStyle = "#e8eee7";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(player.name, 0, -24.5);
    ctx.restore();
  }

  function drawHealthDots(x, y, health, max, color) {
    const width = max * 5 - 1;
    for (let i = 0; i < max; i += 1) {
      ctx.fillStyle = i < health ? color : "#4c5043";
      ctx.fillRect(x - width / 2 + i * 5, y, 3, 2);
    }
  }

  function drawIdlePattern() {
    for (let y = 0; y < canvas.height; y += TILE_SIZE) {
      for (let x = 0; x < canvas.width; x += TILE_SIZE) {
        const edge = x < 42 || y < 42 || x > canvas.width - 75 || y > canvas.height - 70;
        ctx.fillStyle = edge ? "#202b23" : ((x + y) % 3 ? "#1c271f" : "#202a22");
        ctx.fillRect(x, y, TILE_SIZE - 1, TILE_SIZE - 1);
        if ((x * 5 + y * 7) % 11 === 0) {
          ctx.fillStyle = "#2d392f";
          ctx.fillRect(x + 8, y + 8, 2, 2);
          ctx.fillRect(x + 21, y + 18, 2, 2);
        }
      }
    }
  }

  function renderHud() {
    const me = playerById(localPlayerId);
    const health = me ? maxHealth(me) : MAX_HEALTH;
    byId("tick-count").textContent = String(game?.tick || 0).padStart(4, "0");
    byId("health-value").textContent = me ? `${me.hp} / ${health}` : "— / —";
    byId("health-fill").style.width = me ? `${(me.hp / health) * 100}%` : "0";
    byId("health-fill").style.background = me && me.hp / health <= 0.4 ? "#e78f82" : "";
    byId("enemy-count").textContent = game ? String(game.monsters.length) : "—";
    for (const kind of Object.keys(MONSTERS)) {
      byId(`${kind}-count`).textContent = game ? String(game.monsters.filter((monster) => monster.kind === kind).length) : "0";
    }
    const players = game?.players || [];
    byId("party-count").textContent = String(players.length);
    byId("party-list").innerHTML = players.map((player) =>
      `<span class="party-avatar" title="${escapeHtml(player.name)}">${escapeHtml(player.name.slice(0, 1).toUpperCase())}</span>`
    ).join("");
    byId("party-members").innerHTML = players.length ? players.map((player) =>
      `<div class="party-member"><span class="member-avatar">${escapeHtml(player.name.slice(0, 1).toUpperCase())}</span><span class="member-info"><b>${escapeHtml(player.name)}${player.id === localPlayerId ? " (you)" : ""}</b><small>${player.host ? "Party host" : "Adventurer"} · Level ${player.level || 1}</small></span><span class="member-health"><i style="width:${Math.max(0, (player.hp / maxHealth(player)) * 100)}%"></i></span></div>`
    ).join("") : '<div class="empty-party">No adventurers yet</div>';
    renderCharacter(me);
  }

  function renderCharacter(player) {
    const points = player?.attributePoints || 0;
    byId("player-level").textContent = player ? String(player.level) : "—";
    byId("attribute-points").textContent = String(points);
    for (const attribute of ATTRIBUTE_KEYS) {
      byId(`${attribute}-value`).textContent = player ? String(attributeValue(player, attribute)) : "1";
    }

    const needed = player ? experienceForNextLevel(player.level) : 100;
    const experience = player?.experience || 0;
    const progress = player ? Math.min(100, (experience / needed) * 100) : 0;
    byId("experience-label").textContent = player ? `${experience} / ${needed} XP` : "— / —";
    byId("experience-fill").style.width = `${progress}%`;
    byId("experience-track").setAttribute("aria-valuemax", String(needed));
    byId("experience-track").setAttribute("aria-valuenow", String(experience));
    byId("attribute-note").textContent = !player
      ? "Start or join a game to begin leveling."
      : points
        ? `Spend ${points} point${points === 1 ? "" : "s"} to improve an attribute.`
        : `${needed - experience} XP until level ${player.level + 1}.`;
    document.querySelectorAll(".attribute-button").forEach((button) => {
      button.disabled = !player || points < 1;
    });
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char]);
  }

  function setConnectionStatus(connected, message, role) {
    byId("connection-status").textContent = message;
    byId("status-dot").classList.toggle("online", connected);
    byId("role-badge").textContent = role;
    byId("role-badge").classList.toggle("active", connected);
    document.querySelector(".live-label i").classList.toggle("online", connected);
    byId("join-toggle").hidden = role !== "OFFLINE";
  }

  function getPeer(peerId, role) {
    let peer = peers.get(peerId);
    if (peer) return peer;
    const connection = new RTCPeerConnection({
      iceServers: [{ urls: "stun:stun.l.google.com:19302" }]
    });
    peer = { id: peerId, role, connection, channel: null, playerId: null };
    peers.set(peerId, peer);
    connection.onconnectionstatechange = () => {
      if (connection.connectionState === "connected") {
        setConnectionStatus(true, `${peers.size} peer${peers.size === 1 ? "" : "s"} connected`, isHost ? "HOST" : "GUEST");
      } else if (connection.connectionState === "failed" || connection.connectionState === "closed") {
        if (peer.role === "host" && peer.playerId && game) {
          game.players = game.players.filter((player) => player.id !== peer.playerId);
          render();
        }
        peers.delete(peerId);
        if (!peers.size) setConnectionStatus(false, "Peer disconnected", "OFFLINE");
      }
    };
    if (role === "guest") {
      connection.ondatachannel = (event) => attachChannel(peer, event.channel);
    }
    return peer;
  }

  function attachChannel(peer, channel) {
    peer.channel = channel;
    channel.onopen = () => {
      if (peer.role === "guest") {
        channel.send(JSON.stringify({ type: "join", name: cleanName(ui.name.value) }));
        setConnectionStatus(true, "Connected to host", "GUEST");
      }
    };
    channel.onmessage = (event) => {
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (peer.role === "host") handleHostMessage(peer, message);
      else handleGuestMessage(peer, message);
    };
    channel.onclose = () => setConnectionStatus(false, "Peer disconnected", "OFFLINE");
  }

  function handleHostMessage(peer, message) {
    if (message.type === "join") {
      if (!game) startGame(ui.name.value);
      const id = `p${Math.max(1, ...game.players.map((player) => Number(player.id.slice(1)) || 1)) + 1}`;
      const spawn = findSpawn();
      const player = {
        id,
        name: cleanName(message.name),
        x: spawn.x,
        y: spawn.y,
        hp: MAX_HEALTH,
        color: COLORS[game.players.length % COLORS.length],
        host: false,
        level: 1,
        experience: 0,
        attributePoints: 0,
        attributes: { might: 1, vitality: 1, agility: 1 }
      };
      peer.playerId = id;
      game.players.push(player);
      peer.channel.send(JSON.stringify({ type: "welcome", playerId: id, state: game }));
      render();
      showToast(`${player.name} joined the party`);
    } else if (message.type === "action" && peer.playerId && validAction(message.action)) {
      pendingActions.set(peer.playerId, message.action);
    } else if (message.type === "allocate" && peer.playerId && ATTRIBUTE_KEYS.includes(message.attribute)) {
      if (assignAttribute(peer.playerId, message.attribute)) {
        render();
        broadcast({ type: "state", state: game });
      }
    }
  }

  function findSpawn() {
    const host = game.players[0];
    for (let radius = 1; radius < MAP_SIZE; radius += 1) {
      for (let y = Math.max(1, host.y - radius); y <= Math.min(MAP_SIZE - 2, host.y + radius); y += 1) {
        for (let x = Math.max(1, host.x - radius); x <= Math.min(MAP_SIZE - 2, host.x + radius); x += 1) {
          if (game.map[y][x] === 0 && !occupied(x, y, null) && !monsterAt(x, y)) return { x, y };
        }
      }
    }
    return { x: host.x, y: host.y };
  }

  function validAction(action) {
    return action && (
      (action.type === "move" && Math.abs(action.dx) + Math.abs(action.dy) === 1) ||
      action.type === "attack"
    );
  }

  function handleGuestMessage(peer, message) {
    if (message.type === "welcome") {
      localPlayerId = message.playerId;
      game = message.state;
      ui.overlay.classList.add("hidden");
      render();
      showToast("You've joined the party");
    } else if (message.type === "state") {
      game = message.state;
      render();
    }
  }

  function waitForIceGathering(connection) {
    if (connection.iceGatheringState === "complete") return Promise.resolve();
    return new Promise((resolve) => {
      const timeout = setTimeout(() => {
        connection.removeEventListener("icegatheringstatechange", check);
        resolve();
      }, 10000);
      function check() {
        if (connection.iceGatheringState === "complete") {
          clearTimeout(timeout);
          connection.removeEventListener("icegatheringstatechange", check);
          resolve();
        }
      }
      connection.addEventListener("icegatheringstatechange", check);
    });
  }

  async function createInvite() {
    if (!isHost) {
      isHost = true;
      startGame(ui.name.value);
      ui.answerFlow.classList.remove("hidden");
      ui.inviteFlow.classList.remove("hidden");
      ui.joinFlow.classList.add("hidden");
      setConnectionStatus(true, "Hosting locally", "HOST");
      ui.note.textContent = "Your game is ready. Share the invite link with a friend.";
    }
    const peerId = `guest-${Date.now()}-${randomInt(100000)}`;
    const peer = getPeer(peerId, "host");
    peer.channel = peer.connection.createDataChannel("dungeon", { ordered: true });
    attachChannel(peer, peer.channel);
    const offer = await peer.connection.createOffer();
    await peer.connection.setLocalDescription(offer);
    await waitForIceGathering(peer.connection);
    const inviteUrl = new URL(window.location.href);
    inviteUrl.hash = `join=${JSON.stringify({ peerId, description: peer.connection.localDescription })}`;
    ui.inviteOutput.value = inviteUrl.toString();
    ui.inviteFlow.classList.remove("hidden");
    ui.answerFlow.classList.remove("hidden");
    ui.note.textContent = "Invite link ready. Your friend can open it directly.";
  }

  function parseInvite(value) {
    let payload = value.trim();
    if (/^https?:\/\//i.test(payload)) {
      const inviteUrl = new URL(payload);
      if (!inviteUrl.hash.startsWith("#join=")) throw new Error("Missing invite data");
      payload = decodeURIComponent(inviteUrl.hash.slice("#join=".length));
    } else if (payload.startsWith("#join=")) {
      payload = decodeURIComponent(payload.slice("#join=".length));
    }
    return JSON.parse(payload);
  }

  async function createAnswer() {
    let invite;
    try {
      invite = parseInvite(ui.offerInput.value);
      if (!invite?.peerId || invite.description?.type !== "offer") throw new Error("invalid");
    } catch {
      ui.note.textContent = "That invite isn't valid. Paste the full link or code from your friend.";
      return;
    }
    const peer = getPeer(invite.peerId, "guest");
    try {
      await peer.connection.setRemoteDescription(invite.description);
      const answer = await peer.connection.createAnswer();
      await peer.connection.setLocalDescription(answer);
      await waitForIceGathering(peer.connection);
      ui.replyOutput.value = JSON.stringify({ peerId: invite.peerId, description: peer.connection.localDescription });
      ui.joinInputStep.classList.add("hidden");
      ui.joinReplyFlow.classList.remove("hidden");
      ui.inviteFlow.classList.add("hidden");
      ui.overlay.classList.add("hidden");
      ui.note.textContent = "Reply code ready. Send it back to your friend to finish joining.";
      setConnectionStatus(false, "Waiting for host", "JOINING");
    } catch (error) {
      peers.delete(invite.peerId);
      ui.note.textContent = `Couldn't connect using that invite: ${error.message}`;
    }
  }

  async function applyAnswer() {
    let answer;
    try {
      answer = JSON.parse(ui.answerInput.value.trim());
      if (!answer?.peerId || answer.description?.type !== "answer") throw new Error("invalid");
    } catch {
      ui.note.textContent = "That reply code isn't valid. Paste the player's complete reply code.";
      return;
    }
    const peer = peers.get(answer.peerId);
    if (!peer || peer.role !== "host") {
      ui.note.textContent = "No matching invite found. Create a new invite and ask the player to reconnect.";
      return;
    }
    try {
      await peer.connection.setRemoteDescription(answer.description);
      ui.note.textContent = "Connecting to your player…";
    } catch (error) {
      ui.note.textContent = `Couldn't apply that reply: ${error.message}`;
    }
  }

  async function copyInvite() {
    if (!ui.inviteOutput.value) return;
    try {
      await navigator.clipboard.writeText(ui.inviteOutput.value);
      ui.note.textContent = "Invite link copied. Send it to a friend to play together.";
    } catch {
      ui.inviteOutput.select();
      document.execCommand("copy");
      ui.note.textContent = "Invite link selected. Copy it and send it to a friend.";
    }
  }

  async function copyReply() {
    if (!ui.replyOutput.value) return;
    try {
      await navigator.clipboard.writeText(ui.replyOutput.value);
      ui.note.textContent = "Reply code copied. Send it back to the host.";
    } catch {
      ui.replyOutput.select();
      document.execCommand("copy");
      ui.note.textContent = "Reply code selected. Copy it and send it to the host.";
    }
  }

  function setupEvents() {
    document.querySelectorAll(".panel-toggle").forEach((button) => {
      const content = byId(button.getAttribute("aria-controls"));
      button.addEventListener("click", () => {
        const expanded = button.getAttribute("aria-expanded") === "true";
        const label = `${expanded ? "Expand" : "Collapse"} ${button.dataset.panelName}`;
        button.setAttribute("aria-expanded", String(!expanded));
        button.setAttribute("aria-label", label);
        button.title = label;
        content.hidden = expanded;
        button.closest(".panel").classList.toggle("panel-collapsed", expanded);
      });
    });
    byId("start-button").addEventListener("click", createInvite);
    byId("new-invite-button").addEventListener("click", createInvite);
    byId("join-toggle").addEventListener("click", () => {
      isHost = false;
      ui.joinFlow.classList.remove("hidden");
      ui.joinInputStep.classList.remove("hidden");
      ui.joinReplyFlow.classList.add("hidden");
      ui.answerFlow.classList.add("hidden");
      ui.inviteFlow.classList.add("hidden");
      ui.note.textContent = "Paste your friend's invite link. If they sent you a link, it may already be filled in.";
    });
    byId("make-answer-button").addEventListener("click", createAnswer);
    byId("apply-answer-button").addEventListener("click", applyAnswer);
    byId("copy-invite-button").addEventListener("click", copyInvite);
    byId("copy-reply-button").addEventListener("click", copyReply);
    document.querySelectorAll(".attribute-button").forEach((button) => {
      button.addEventListener("click", () => requestAttribute(button.dataset.attribute));
    });

    window.addEventListener("keydown", (event) => {
      if (event.repeat || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      const keys = {
        ArrowUp: [0, -1], w: [0, -1], W: [0, -1],
        ArrowDown: [0, 1], s: [0, 1], S: [0, 1],
        ArrowLeft: [-1, 0], a: [-1, 0], A: [-1, 0],
        ArrowRight: [1, 0], d: [1, 0], D: [1, 0]
      };
      if (keys[event.key]) {
        event.preventDefault();
        queueLocalAction({ type: "move", dx: keys[event.key][0], dy: keys[event.key][1] });
      } else if (event.code === "Space") {
        event.preventDefault();
        queueLocalAction({ type: "attack" });
      }
    });
  }

  function initialize() {
    drawMap();
    renderHud();
    setupEvents();
    if (window.location.hash.startsWith("#join=")) {
      isHost = false;
      ui.joinFlow.classList.remove("hidden");
      ui.joinInputStep.classList.add("hidden");
      ui.joinReplyFlow.classList.remove("hidden");
      ui.overlay.classList.add("hidden");
      ui.offerInput.value = window.location.href;
      ui.note.textContent = "Invite link opened. Preparing your reply code…";
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
      createAnswer();
    }
  }

  initialize();
})();
