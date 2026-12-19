// JOJO: BIZARRE WAVE — Lightweight Online Room Server (Node.js + ws)
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 8080;
const wss = new WebSocketServer({ port: PORT });

const rooms = new Map();

function broadcast(obj) {
  const raw = JSON.stringify(obj);
  for (const client of wss.clients) {
    if (client.readyState === 1) {
      try { client.send(raw); } catch (_) {}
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

    if (data.type === 'find_room' && data.code) {
      const code = String(data.code).replace(/\D/g, '').slice(0, 6);
      const r = rooms.get(code);
      if (r && !r.started) ws.send(JSON.stringify({ type: 'room_found', code, room: r }));
      else ws.send(JSON.stringify({ type: 'room_not_found', code }));
    } else if (data.type === 'list_request') {
      ws.send(JSON.stringify({ type: 'room_list', rooms: getActiveRoomList() }));
    } else if (data.type === 'room_update' && data.room && data.room.code) {
      const code = String(data.room.code).replace(/\D/g, '').slice(0, 6);
      if (code.length !== 6) return;
      data.room.code = code;
      data.room.updatedAt = Date.now();
      rooms.set(code, data.room);
      broadcast({ type: 'room_update', code, room: data.room });
    } else if (data.type === 'room_remove' && data.code) {
      const code = String(data.code).replace(/\D/g, '').slice(0, 6);
      rooms.delete(code);
      broadcast({ type: 'room_remove', code });
    } else if (data.type === 'room_start' && data.code) {
      const code = String(data.code).replace(/\D/g, '').slice(0, 6);
      const r = rooms.get(code);
      if (r) { r.started = true; r.updatedAt = Date.now(); rooms.set(code, r); }
      broadcast({ type: 'room_start', code });
    }
  });
});

console.log(`JoJo Bizarre Wave MP Server running on port ${PORT}`);
