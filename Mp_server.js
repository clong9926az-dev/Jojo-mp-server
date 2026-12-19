// JOJO: BIZARRE WAVE — Online Room & Real-Time Co-op Server (Node.js + ws)
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 8080;
const wss = new WebSocketServer({ port: PORT });

// Map<roomCode, roomObject>
const rooms = new Map();
// Map<roomCode, Set<ws>>
const roomSockets = new Map();

function broadcast(obj) {
  const raw = JSON.stringify(obj);
  for (const client of wss.clients) {
    if (client.readyState === 1) {
      try { client.send(raw); } catch (_) {}
    }
  }
}

function joinSocketRoom(ws, code) {
  if (!code || code.length !== 6) return;
  if (ws._roomCode && ws._roomCode !== code) leaveSocketRoom(ws);
  ws._roomCode = code;
  let set = roomSockets.get(code);
  if (!set) { set = new Set(); roomSockets.set(code, set); }
  set.add(ws);
}

function leaveSocketRoom(ws) {
  const code = ws._roomCode;
  if (!code) return;
  const set = roomSockets.get(code);
  if (set) {
    set.delete(ws);
    if (set.size === 0) roomSockets.delete(code);
  }
  if (ws._playerId) {
    broadcastToRoom(code, { type: 'coop_leave', code, playerId: ws._playerId }, ws);
  }
  ws._roomCode = null;
}

function broadcastToRoom(code, obj, excludeWs) {
  const set = roomSockets.get(code);
  const raw = JSON.stringify(obj);
  if (set && set.size > 0) {
    for (const client of set) {
      if (client !== excludeWs && client.readyState === 1) {
        try { client.send(raw); } catch (_) {}
      }
    }
  } else {
    for (const client of wss.clients) {
      if (client !== excludeWs && client.readyState === 1 && client._roomCode === code) {
        try { client.send(raw); } catch (_) {}
      }
    }
  }
}

function getActiveRoomList() {
  const now = Date.now();
  const out = [];
  for (const [code, room] of rooms.entries()) {
    if (now - (room.updatedAt || now) > 2 * 60 * 60 * 1000) {
      rooms.delete(code);
      continue;
    }
    if (!room.started && Array.isArray(room.players) && room.players.length > 0) {
      out.push(room);
    }
  }
  return out;
}

wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'room_list', rooms: getActiveRoomList() }));

  ws.on('message', (msg) => {
    let data;
    try { data = JSON.parse(String(msg)); } catch (_) { return; }
    if (!data || !data.type) return;

    const cleanCode = (v) => String(v || '').replace(/\D/g, '').slice(0, 6);

    if (data.type === 'find_room' && data.code) {
      const code = cleanCode(data.code);
      const r = rooms.get(code);
      if (r && !r.started) ws.send(JSON.stringify({ type: 'room_found', code, room: r }));
      else ws.send(JSON.stringify({ type: 'room_not_found', code }));
    } else if (data.type === 'list_request') {
      ws.send(JSON.stringify({ type: 'room_list', rooms: getActiveRoomList() }));
    } else if (data.type === 'room_update' && data.room && data.room.code) {
      const code = cleanCode(data.room.code);
      if (code.length !== 6) return;
      data.room.code = code;
      data.room.updatedAt = Date.now();
      joinSocketRoom(ws, code);
      if (data.playerId) ws._playerId = String(data.playerId);
      rooms.set(code, data.room);
      broadcast({ type: 'room_update', code, room: data.room });
    } else if (data.type === 'room_remove' && data.code) {
      const code = cleanCode(data.code);
      rooms.delete(code);
      broadcast({ type: 'room_remove', code });
    } else if (data.type === 'room_start' && data.code) {
      const code = cleanCode(data.code);
      const r = rooms.get(code);
      if (r) { r.started = true; r.updatedAt = Date.now(); rooms.set(code, r); }
      joinSocketRoom(ws, code);
      broadcast({ type: 'room_start', code });
    } else if (data.type === 'coop_join' && data.code) {
      const code = cleanCode(data.code);
      if (data.playerId) ws._playerId = String(data.playerId);
      joinSocketRoom(ws, code);
    } else if (data.type === 'coop_state' && data.code && data.player) {
      const code = cleanCode(data.code);
      if (data.player.id) ws._playerId = String(data.player.id);
      joinSocketRoom(ws, code);
      broadcastToRoom(code, { type: 'coop_state', code, player: data.player }, ws);
    } else if (data.type === 'coop_wave' && data.code) {
      const code = cleanCode(data.code);
      joinSocketRoom(ws, code);
      broadcastToRoom(code, {
        type: 'coop_wave',
        code,
        wave: data.wave,
        score: data.score,
        kills: data.kills,
        enemies: data.enemies
      }, ws);
    } else if (data.type === 'coop_hit' && data.code) {
      const code = cleanCode(data.code);
      joinSocketRoom(ws, code);
      broadcastToRoom(code, {
        type: 'coop_hit',
        code,
        cid: data.cid,
        dmg: data.dmg,
        fromId: data.fromId,
        fromName: data.fromName
      }, ws);
    } else if (data.type === 'coop_leave' && data.code) {
      const code = cleanCode(data.code);
      broadcastToRoom(code, { type: 'coop_leave', code, playerId: data.playerId || ws._playerId }, ws);
      leaveSocketRoom(ws);
    }
  });

  ws.on('close', () => {
    leaveSocketRoom(ws);
  });
});

console.log(`JoJo Bizarre Wave MP + Co-op Server running on port ${PORT}`);
