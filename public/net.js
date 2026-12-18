/**
 * Serverless P2P WebRTC Multiplayer Transport (PeerJS DataChannel) — v13
 *
 * - Supports both 'classic' (通常) and 'fragile' (欠けチーズ耐久) modes in 1P Solo & 2P Online!
 * - Pure Solo Mode: 1-cheese survival launching straight from 'wait_input' on first touch
 * - Online 2P Mode: Host (1P) creates 4-char room code (`chz2p-<CODE>`), selects game mode,
 *   and runs authoritative 30Hz CheeseMatch synced directly to requestAnimationFrame (zero stutter!)
 */

import { CheeseMatch, DT } from './engine.js?v=14';

const PEER_PREFIX = 'chz2p-';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const RTC_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun3.l.google.com:19302' },
    { urls: 'stun:stun4.l.google.com:19302' },
    { urls: 'stun:global.stun.twilio.com:3478' },
  ],
};

function generateCode() {
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return code;
}

function cleanName(raw, fallback) {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim().slice(0, 12);
  return trimmed || fallback;
}

function cleanMode(raw) {
  return raw === 'fragile' ? 'fragile' : 'classic';
}

export class P2PNetworkClient {
  constructor(onMessage) {
    this.onMessage = onMessage;
    this.peer = null;
    this.conn = null;
    this.role = null; // 'host' | 'guest' | 'solo'
    this.roomCode = null;
    this.gameMode = 'classic'; // 'classic' | 'fragile'

    // Host authoritative state
    this.slots = [null, null]; // { name, ready }
    this.match = null;
    this.loopTimer = null;
    this._lastTickTime = 0;
    this._accum = 0;
    this.stats = { wins: [0, 0], bestDistance: 0, bestHolder: '', matchesPlayed: 0 };

    // Timers
    this.joinTimeout = null;
    this.heartbeatTimer = null;
    this.lastPongAt = 0;
  }

  _emitLocal(msg) {
    this.onMessage(msg);
  }

  _sendPeer(msg) {
    if (this.conn && this.conn.open) {
      try {
        this.conn.send(msg);
      } catch {}
    }
  }

  _broadcast(msg) {
    this._emitLocal(msg);
    this._sendPeer(msg);
  }

  _stopLoop() {
    if (this.loopTimer) {
      clearInterval(this.loopTimer);
      this.loopTimer = null;
    }
    this._accum = 0;
  }

  _cleanup() {
    this._stopLoop();
    if (this.joinTimeout) {
      clearTimeout(this.joinTimeout);
      this.joinTimeout = null;
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.conn) {
      try {
        this.conn.close();
      } catch {}
      this.conn = null;
    }
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {}
      this.peer = null;
    }
    this.role = null;
    this.roomCode = null;
    this.slots = [null, null];
    this.match = null;
    this.stats = { wins: [0, 0], bestDistance: 0, bestHolder: '', matchesPlayed: 0 };
  }

  createRoom(name, mode = 'classic', retryCount = 0) {
    this._cleanup();
    if (typeof window.Peer !== 'function') {
      this._emitLocal({ type: 'error', message: '通信ライブラリの読み込みに失敗しました。ページを再読み込みしてください。' });
      return;
    }

    const code = generateCode();
    const peerId = `${PEER_PREFIX}${code}`;
    this.role = 'host';
    this.roomCode = code;
    this.gameMode = cleanMode(mode);
    this.slots = [
      { name: cleanName(name, 'レッドチーズ'), ready: false },
      null,
    ];

    const peer = new window.Peer(peerId, {
      debug: 0,
      config: RTC_CONFIG,
    });
    this.peer = peer;

    peer.on('open', () => {
      if (this.peer !== peer) return;
      this._emitLocal({ type: 'joined', code, slot: 0 });
      this._emitLocal(this._buildRoomState());
    });

    peer.on('connection', (conn) => {
      if (this.peer !== peer) return;

      if (this.conn && this.conn.open) {
        conn.on('open', () => {
          conn.send({ type: 'error', message: 'このルームはすでに2人満員です' });
          setTimeout(() => conn.close(), 200);
        });
        return;
      }

      this.conn = conn;
      this.lastPongAt = Date.now();

      conn.on('open', () => {
        if (this.conn !== conn) return;
        this._startHeartbeat();
      });

      conn.on('data', (msg) => {
        if (this.conn !== conn || !msg || typeof msg !== 'object') return;
        this._handleHostIncoming(msg);
      });

      conn.on('close', () => {
        if (this.conn !== conn) return;
        this._handleGuestDisconnected();
      });

      conn.on('error', () => {
        if (this.conn !== conn) return;
        this._handleGuestDisconnected();
      });
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      if (err && err.type === 'unavailable-id' && retryCount < 4) {
        this.createRoom(name, this.gameMode, retryCount + 1);
        return;
      }
      this._cleanup();
      this._emitLocal({
        type: 'error',
        message: 'ルーム作成に失敗しました。通信環境を確認してもう一度お試しください。',
      });
    });
  }

  joinRoom(rawCode, name) {
    this._cleanup();
    if (typeof window.Peer !== 'function') {
      this._emitLocal({ type: 'error', message: '通信ライブラリの読み込みに失敗しました。ページを再読み込みしてください。' });
      return;
    }

    const code = String(rawCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length !== 4) {
      this._emitLocal({ type: 'error', message: '4文字のルームコードを入力してください' });
      return;
    }

    this.role = 'guest';
    this.roomCode = code;
    const guestName = cleanName(name, 'ブルーチーズ');

    const peer = new window.Peer({
      debug: 0,
      config: RTC_CONFIG,
    });
    this.peer = peer;

    this.joinTimeout = setTimeout(() => {
      if (!this.conn || !this.conn.open) {
        this._cleanup();
        this._emitLocal({
          type: 'error',
          message: `ルーム「${code}」に接続できませんでした。ホストが画面を開いているか確認してください。`,
        });
      }
    }, 12000);

    peer.on('open', () => {
      if (this.peer !== peer) return;
      const conn = peer.connect(`${PEER_PREFIX}${code}`, {
        reliable: true,
        serialization: 'json',
      });
      this.conn = conn;

      conn.on('open', () => {
        if (this.conn !== conn) return;
        clearTimeout(this.joinTimeout);
        this.joinTimeout = null;
        this.lastPongAt = Date.now();
        this._startHeartbeat();
        this._sendPeer({ type: 'hello', name: guestName });
      });

      conn.on('data', (msg) => {
        if (this.conn !== conn || !msg || typeof msg !== 'object') return;
        if (msg.type === 'ping') {
          this._sendPeer({ type: 'pong', ts: msg.ts });
          return;
        }
        if (msg.type === 'pong') {
          this.lastPongAt = Date.now();
          return;
        }
        if (msg.type === 'room_state' && msg.gameMode) {
          this.gameMode = cleanMode(msg.gameMode);
        }
        this._emitLocal(msg);
      });

      conn.on('close', () => {
        if (this.conn !== conn) return;
        this._cleanup();
        this._emitLocal({
          type: 'opponent_left',
          message: 'ホストとの接続が切れました',
          forceHome: true,
        });
      });

      conn.on('error', () => {
        if (this.conn !== conn) return;
        this._cleanup();
        this._emitLocal({
          type: 'error',
          message: 'ホストとの通信でエラーが発生しました',
        });
      });
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      clearTimeout(this.joinTimeout);
      this.joinTimeout = null;
      const notFound = err && err.type === 'peer-unavailable';
      this._cleanup();
      this._emitLocal({
        type: 'error',
        message: notFound
          ? `ルーム「${code}」が見つかりません。コードを確認してください。`
          : '接続に失敗しました。もう一度お試しください。',
      });
    });
  }

  startSolo(name, mode = 'classic') {
    this._cleanup();
    this.role = 'solo';
    this.roomCode = 'SOLO';
    this.gameMode = cleanMode(mode);
    this.slots = [
      { name: cleanName(name, 'チーズ'), ready: false },
      null,
    ];
    this._emitLocal({ type: 'joined', code: 'SOLO', slot: 0, solo: true, gameMode: this.gameMode });
    this._startHostMatch();
  }

  setGameMode(mode) {
    const next = cleanMode(mode);
    if (this.role === 'solo') {
      this.gameMode = next;
      return;
    }
    if (this.role !== 'host') return;
    if (this.match && this.match.phase !== 'finished') return;
    if (this.gameMode === next) return;
    this.gameMode = next;
    // Reset ready flags cleanly whenever host switches rule mode so both players confirm
    if (this.slots[0]) this.slots[0].ready = false;
    if (this.slots[1]) this.slots[1].ready = false;
    this._broadcast(this._buildRoomState());
  }

  leaveRoom() {
    if (this.conn && this.conn.open) {
      this._sendPeer({ type: 'bye' });
    }
    this._cleanup();
    this._emitLocal({ type: 'left_room' });
  }

  sendReady(ready) {
    if (this.role === 'solo') {
      if (ready) this._startHostMatch();
      return;
    }
    if (this.role === 'host') {
      this._setHostSlotReady(0, ready);
    } else if (this.role === 'guest') {
      this._sendPeer({ type: 'ready', ready: Boolean(ready) });
    }
  }

  sendInput(input) {
    if (this.role === 'host' || this.role === 'solo') {
      if (!this.match) return;
      const ph = this.match.phase;
      if (ph === 'wait_input' || ph === 'playing' || ph === 'last_spurt') {
        const wasWaiting = ph === 'wait_input';
        this.match.applyInput(0, input);
        // Zero-latency instant launch on first touch in Solo mode!
        if (wasWaiting && this.match.phase === 'playing') {
          this._lastTickTime = performance.now();
          this._accum = 0;
          const snap = this.match.step();
          this._broadcast({ type: 'tick', d: snap });
        }
      }
    } else if (this.role === 'guest') {
      this._sendPeer({ type: 'input', ...input });
    }
  }

  _startHeartbeat() {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = setInterval(() => {
      if (!this.conn || !this.conn.open) return;
      if (Date.now() - this.lastPongAt > 11000) {
        if (this.role === 'host') {
          this._handleGuestDisconnected();
        } else {
          this._cleanup();
          this._emitLocal({
            type: 'opponent_left',
            message: 'ホストからの応答が途切れました',
            forceHome: true,
          });
        }
        return;
      }
      this._sendPeer({ type: 'ping', ts: Date.now() });
    }, 3500);
  }

  _buildRoomState() {
    return {
      type: 'room_state',
      code: this.roomCode,
      gameMode: this.gameMode,
      inMatch: Boolean(this.match && this.match.phase !== 'finished'),
      players: this.slots.map((m, idx) =>
        m
          ? { slot: idx, name: m.name, ready: m.ready, connected: true }
          : { slot: idx, name: null, ready: false, connected: false }
      ),
      stats: this.stats,
    };
  }

  _handleHostIncoming(msg) {
    if (msg.type === 'ping') {
      this._sendPeer({ type: 'pong', ts: msg.ts });
      return;
    }
    if (msg.type === 'pong') {
      this.lastPongAt = Date.now();
      return;
    }
    if (msg.type === 'bye') {
      this._handleGuestDisconnected();
      return;
    }
    if (msg.type === 'hello') {
      this.slots[1] = {
        name: cleanName(msg.name, 'ブルーチーズ'),
        ready: false,
      };
      this._sendPeer({ type: 'joined', code: this.roomCode, slot: 1 });
      this._broadcast(this._buildRoomState());
      return;
    }
    if (msg.type === 'ready') {
      this._setHostSlotReady(1, msg.ready);
      return;
    }
    if (msg.type === 'input') {
      if (this.match && (this.match.phase === 'playing' || this.match.phase === 'last_spurt')) {
        this.match.applyInput(1, msg);
      }
    }
  }

  _handleGuestDisconnected() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.conn) {
      try {
        this.conn.close();
      } catch {}
      this.conn = null;
    }
    this.slots[1] = null;
    if (this.slots[0]) this.slots[0].ready = false;

    if (this.match && this.match.phase !== 'finished') {
      this._stopLoop();
      this.match = null;
      this._emitLocal({
        type: 'opponent_left',
        message: '相手が退出したため対戦を終了しました',
      });
    }
    this._emitLocal(this._buildRoomState());
  }

  _setHostSlotReady(slot, ready) {
    if (!this.slots[slot]) return;
    if (this.match && this.match.phase !== 'finished') return;
    this.slots[slot].ready = Boolean(ready);
    this._broadcast(this._buildRoomState());

    if (this.slots[0]?.ready && this.slots[1]?.ready) {
      this._startHostMatch();
    }
  }

  isLocalHost() {
    return (this.role === 'solo' || this.role === 'host') && Boolean(this.match);
  }

  getInterpAlpha() {
    if (!this.match || this.match.phase === 'wait_input' || this.match.phase === 'finished') {
      return 1;
    }
    return Math.min(1, Math.max(0, this._accum / DT));
  }

  advanceHost(now = performance.now()) {
    if (!this.match || (this.role !== 'solo' && this.role !== 'host')) return;
    if (this.match.phase === 'finished') return;

    // In Solo wait_input, stay frozen cleanly until first touch/key launches the run
    if (this.match.phase === 'wait_input') {
      this._lastTickTime = now;
      this._accum = 0;
      return;
    }

    const rawDt = Math.min(0.1, Math.max(0, (now - this._lastTickTime) / 1000));
    this._lastTickTime = now;
    this._accum += rawDt;

    const mergedEvents = [];
    let lastSnap = null;
    let steps = 0;

    while (this._accum >= DT && steps < 4) {
      this._accum -= DT;
      const snap = this.match.step();
      if (snap.e && snap.e.length > 0) {
        mergedEvents.push(...snap.e);
      }
      // Emit each step locally so prevSnap -> currSnap are always exact adjacent ticks
      this._emitLocal({ type: 'tick', d: snap });
      lastSnap = snap;
      steps += 1;
      if (this.match.phase === 'finished') {
        this._accum = 0;
        break;
      }
    }

    // Clamp excess accumulator after max-steps catchup so motion never rubber-bands
    if (this._accum >= DT) {
      this._accum = DT * 0.99;
    }

    if (lastSnap && this.role === 'host' && this.conn && this.conn.open) {
      this._sendPeer({
        type: 'tick',
        d: steps > 1 ? { ...lastSnap, e: mergedEvents } : lastSnap,
      });
    }

    if (this.match && this.match.phase === 'finished') {
      const summary = this.match.getResultSummary();
      if (!summary.solo) {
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
      }
      this._stopLoop();
      this._broadcast({
        type: 'match_result',
        summary,
        stats: this.stats,
      });
      if (!summary.solo) {
        this._broadcast(this._buildRoomState());
      }
    }
  }

  _startHostMatch() {
    this._stopLoop();

    const isSolo = this.role === 'solo';
    const fragile = this.gameMode === 'fragile';
    if (isSolo) {
      if (!this.slots[0]) return;
      this.slots[0].ready = false;
      this.match = new CheeseMatch(
        [{ name: this.slots[0].name }],
        { soloSingleCheese: true, fragile }
      );
    } else {
      if (!this.slots[0] || !this.slots[1]) return;
      this.slots[0].ready = false;
      this.slots[1].ready = false;
      this.match = new CheeseMatch(
        [
          { name: this.slots[0].name },
          { name: this.slots[1].name },
        ],
        { fragile }
      );
    }

    this._broadcast({
      type: 'match_start',
      snapshot: this.match.getSnapshot(),
    });

    // Driven directly inside requestAnimationFrame via advanceHost(now) for zero-stutter 60/120fps!
    this._lastTickTime = performance.now();
    this._accum = 0;

    // Gentle background safety fallback ONLY for 2P host if host's browser tab is temporarily hidden
    if (!isSolo) {
      this.loopTimer = setInterval(() => {
        if (!this.match || this.match.phase === 'finished') return;
        const now = performance.now();
        if (now - this._lastTickTime > 120) {
          this.advanceHost(now);
        }
      }, 100);
    }
  }
}
