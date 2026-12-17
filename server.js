import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { CheeseMatch, TICK_RATE } from './game/engine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.join(__dirname, 'public');

const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const rooms = new Map();

function generateRoomCode() {
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return String(Date.now()).slice(-4);
}

function sanitizeName(raw, fallback) {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.trim().slice(0, 12);
  return cleaned || fallback;
}

function sendJson(ws, payload) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

class Room {
  constructor(code) {
    this.code = code;
    this.slots = [null, null]; // { ws, name, ready }
    this.match = null;
    this.loopTimer = null;
    this.stats = {
      wins: [0, 0],
      bestDistance: 0,
      bestHolder: '',
      matchesPlayed: 0,
    };
    this.createdAt = Date.now();
    this.lastActivity = Date.now();
  }

  touch() {
    this.lastActivity = Date.now();
  }

  broadcast(payload) {
    const str = JSON.stringify(payload);
    for (const member of this.slots) {
      if (member && member.ws && member.ws.readyState === WebSocket.OPEN) {
        member.ws.send(str);
      }
    }
  }

  getLobbyState() {
    return {
      type: 'room_state',
      code: this.code,
      inMatch: Boolean(this.match && this.match.phase !== 'finished'),
      players: this.slots.map((m, idx) =>
        m
          ? { slot: idx, name: m.name, ready: m.ready, connected: true }
          : { slot: idx, name: null, ready: false, connected: false }
      ),
      stats: this.stats,
    };
  }

  addPlayer(ws, name) {
    this.touch();
    const emptySlot = this.slots.findIndex((m) => m === null);
    if (emptySlot === -1) return -1;

    const fallback = emptySlot === 0 ? 'レッドチーズ' : 'ブルーチーズ';
    this.slots[emptySlot] = {
      ws,
      name: sanitizeName(name, fallback),
      ready: false,
    };
    ws.roomCode = this.code;
    ws.slot = emptySlot;

    sendJson(ws, {
      type: 'joined',
      code: this.code,
      slot: emptySlot,
    });
    this.broadcast(this.getLobbyState());
    return emptySlot;
  }

  removePlayer(slot) {
    this.touch();
    if (slot < 0 || slot > 1) return;
    const leaving = this.slots[slot];
    if (!leaving) return;
    this.slots[slot] = null;

    if (this.match && this.match.phase !== 'finished') {
      this.stopMatch();
      this.broadcast({
        type: 'opponent_left',
        message: '相手が退出したため対戦を終了しました',
      });
    }

    // Reset ready states for remaining player
    for (const m of this.slots) {
      if (m) m.ready = false;
    }

    if (this.slots.every((m) => m === null)) {
      this.stopMatch();
      rooms.delete(this.code);
    } else {
      this.broadcast(this.getLobbyState());
    }
  }

  setReady(slot, ready) {
    this.touch();
    const m = this.slots[slot];
    if (!m) return;
    if (this.match && this.match.phase !== 'finished') return;
    m.ready = Boolean(ready);
    this.broadcast(this.getLobbyState());

    if (this.slots[0]?.ready && this.slots[1]?.ready) {
      this.startMatch();
    }
  }

  updateName(slot, name) {
    const m = this.slots[slot];
    if (!m) return;
    const fallback = slot === 0 ? 'レッドチーズ' : 'ブルーチーズ';
    m.name = sanitizeName(name, fallback);
    this.broadcast(this.getLobbyState());
  }

  startMatch() {
    this.touch();
    this.stopMatch();
    if (!this.slots[0] || !this.slots[1]) return;

    this.slots[0].ready = false;
    this.slots[1].ready = false;

    this.match = new CheeseMatch([
      { name: this.slots[0].name },
      { name: this.slots[1].name },
    ]);

    this.broadcast({
      type: 'match_start',
      snapshot: this.match.getSnapshot(),
    });

    this.loopTimer = setInterval(() => {
      if (!this.match) return;
      const snap = this.match.step();
      this.broadcast({ type: 'tick', d: snap });

      if (this.match.phase === 'finished') {
        const summary = this.match.getResultSummary();
        this.stats.matchesPlayed += 1;
        if (summary.winnerSlot === 0 || summary.winnerSlot === 1) {
          this.stats.wins[summary.winnerSlot] += 1;
        }
        for (const pr of summary.players) {
          if (pr.distance > this.stats.bestDistance) {
            this.stats.bestDistance = pr.distance;
            this.stats.bestHolder = pr.name;
          }
        }
        this.stopMatch();
        this.broadcast({
          type: 'match_result',
          summary,
          stats: this.stats,
        });
        this.broadcast(this.getLobbyState());
      }
    }, Math.round(1000 / TICK_RATE));
  }

  stopMatch() {
    if (this.loopTimer) {
      clearInterval(this.loopTimer);
      this.loopTimer = null;
    }
  }
}

// Cleanup stale empty/idle rooms every 5 minutes
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms.entries()) {
    if (now - room.lastActivity > 30 * 60 * 1000) {
      room.stopMatch();
      rooms.delete(code);
    }
  }
}, 5 * 60 * 1000).unref();

const server = http.createServer((req, res) => {
  const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  let pathname = decodeURIComponent(urlObj.pathname);

  if (pathname === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
    return;
  }

  if (pathname === '/') pathname = '/index.html';

  const safePath = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.join(PUBLIC_DIR, safePath);

  if (!fullPath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.stat(fullPath, (err, stat) => {
    if (err || !stat.isFile()) {
      // Fallback to index.html for SPA/invite URLs
      const fallbackPath = path.join(PUBLIC_DIR, 'index.html');
      fs.readFile(fallbackPath, (fbErr, data) => {
        if (fbErr) {
          res.writeHead(404);
          res.end('Not Found');
          return;
        }
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-cache',
        });
        res.end(data);
      });
      return;
    }

    const ext = path.extname(fullPath);
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
    });
    fs.createReadStream(fullPath).pipe(res);
  });
});

const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.roomCode = null;
  ws.slot = -1;

  ws.on('pong', () => {
    ws.isAlive = true;
  });

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (msg.type === 'ping') {
      sendJson(ws, { type: 'pong', ts: msg.ts });
      return;
    }

    if (msg.type === 'create_room') {
      leaveCurrentRoom(ws);
      const code = generateRoomCode();
      const room = new Room(code);
      rooms.set(code, room);
      room.addPlayer(ws, msg.name);
      return;
    }

    if (msg.type === 'join_room') {
      leaveCurrentRoom(ws);
      const code = String(msg.code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      const room = rooms.get(code);
      if (!room) {
        sendJson(ws, { type: 'error', message: `ルーム「${code || '----'}」が見つかりません` });
        return;
      }
      const slot = room.addPlayer(ws, msg.name);
      if (slot === -1) {
        sendJson(ws, { type: 'error', message: 'このルームはすでに2人満員です' });
      }
      return;
    }

    if (msg.type === 'leave_room') {
      leaveCurrentRoom(ws);
      sendJson(ws, { type: 'left_room' });
      return;
    }

    const room = ws.roomCode ? rooms.get(ws.roomCode) : null;
    if (!room) return;

    if (msg.type === 'ready') {
      room.setReady(ws.slot, msg.ready);
      return;
    }

    if (msg.type === 'update_name') {
      room.updateName(ws.slot, msg.name);
      return;
    }

    if (msg.type === 'input') {
      if (room.match && (room.match.phase === 'playing' || room.match.phase === 'last_spurt')) {
        room.match.applyInput(ws.slot, msg);
      }
    }
  });

  ws.on('close', () => {
    leaveCurrentRoom(ws);
  });
});

function leaveCurrentRoom(ws) {
  if (!ws.roomCode) return;
  const room = rooms.get(ws.roomCode);
  const slot = ws.slot;
  ws.roomCode = null;
  ws.slot = -1;
  if (room) {
    room.removePlayer(slot);
  }
}

// Keep-alive ping for mobile networks & Cloud Run WebSocket idle timeout
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 25000);

wss.on('close', () => clearInterval(heartbeat));

server.listen(PORT, HOST, () => {
  console.log(`Cheese Rolling server listening on http://localhost:${PORT}`);
});
