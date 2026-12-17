import { HillRenderer } from './renderer.js';
import { SoundEngine } from './audio.js';

const STORAGE_KEY = 'cheese_rolling_records_v1';

function loadRecords() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        name: parsed.name || '',
        bestDistance: Number(parsed.bestDistance) || 0,
        wins: Number(parsed.wins) || 0,
        losses: Number(parsed.losses) || 0,
        maxBlocks: Number(parsed.maxBlocks) || 0,
      };
    }
  } catch {}
  return { name: '', bestDistance: 0, wins: 0, losses: 0, maxBlocks: 0 };
}

function saveRecords(rec) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(rec));
  } catch {}
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

class CheeseRollingApp {
  constructor() {
    this.records = loadRecords();
    this.sound = new SoundEngine();
    this.renderer = new HillRenderer(document.getElementById('game-canvas'));

    this.ws = null;
    this.wsReady = false;
    this.pendingAction = null;

    this.roomCode = null;
    this.mySlot = -1;
    this.isReady = false;
    this.roomState = null;

    // Interpolated game state
    this.mode = 'home'; // home | lobby | playing | result
    this.prevSnap = null;
    this.currSnap = null;
    this.snapReceivedAt = 0;
    this.lastRenderedZ = 0;
    this.lastMilestone = 0;
    this.hudBannerTimer = 0;
    this.swipeHintTimer = 0;

    // Swipe gesture state
    this.touchActive = false;
    this.touchId = null;
    this.touchStartX = 0;
    this.touchStartY = 0;
    this.touchLastX = 0;
    this.touchLastY = 0;
    this.touchStartTime = 0;
    this.verticalTrimTriggered = false;
    this.pendingSteer = 0;
    this.lastInputSend = 0;

    // Desktop keyboard fallback
    this.keys = new Set();

    this._bindDom();
    this._renderPersonalStats();
    this._updateMuteIcons();
    this._setupSwipeControls();
    this._connectWebSocket();

    // Check invite link ?room=XXXX
    const params = new URLSearchParams(window.location.search);
    const inviteCode = params.get('room');
    if (inviteCode) {
      const cleaned = inviteCode.trim().toUpperCase().slice(0, 4);
      this.el.inputCode.value = cleaned;
      this.pendingAction = { type: 'join_room', code: cleaned };
    }

    this.lastFrameTime = performance.now();
    requestAnimationFrame((t) => this._loop(t));
  }

  _bindDom() {
    const $ = (id) => document.getElementById(id);
    this.el = {
      canvas: $('game-canvas'),
      screenHome: $('screen-home'),
      screenLobby: $('screen-lobby'),
      screenResult: $('screen-result'),
      hud: $('hud'),
      inputName: $('input-name'),
      inputCode: $('input-code'),
      btnCreate: $('btn-create'),
      btnJoin: $('btn-join'),
      homeError: $('home-error'),
      statBest: $('stat-best'),
      statRecord: $('stat-record'),
      statBlocks: $('stat-blocks'),
      btnLeave: $('btn-leave'),
      btnLobbyMute: $('btn-lobby-mute'),
      btnHudMute: $('btn-hud-mute'),
      lobbyCode: $('lobby-code'),
      btnShare: $('btn-share'),
      btnCopy: $('btn-copy'),
      copyFeedback: $('copy-feedback'),
      slotCards: [$('slot-card-0'), $('slot-card-1')],
      slotNames: [$('slot-name-0'), $('slot-name-1')],
      slotStatuses: [$('slot-status-0'), $('slot-status-1')],
      roomStatsBar: $('room-session-stats'),
      roomH2H: $('room-h2h'),
      roomBest: $('room-best'),
      lobbyHint: $('lobby-hint'),
      btnReady: $('btn-ready'),
      hudDistance: $('hud-distance'),
      hudSpeed: $('hud-speed'),
      hudRival: $('hud-rival'),
      hudPhasePill: $('hud-phase-pill'),
      hudBlocks: $('hud-blocks'),
      spectateBanner: $('spectate-banner'),
      spectateText: $('spectate-text'),
      trimUp: $('trim-up'),
      trimMid: $('trim-mid'),
      trimDown: $('trim-down'),
      dangerVignette: $('danger-vignette'),
      dangerAlert: $('danger-alert'),
      centerBanner: $('center-banner'),
      swipeHint: $('swipe-hint'),
      resultCrown: $('result-crown'),
      resultHeadline: $('result-headline'),
      resultSub: $('result-sub'),
      resCards: [$('res-card-0'), $('res-card-1')],
      resNames: [$('res-name-0'), $('res-name-1')],
      resDists: [$('res-dist-0'), $('res-dist-1')],
      resMetas: [$('res-meta-0'), $('res-meta-1')],
      newRecordBadge: $('new-record-badge'),
      resH2H: $('res-h2h'),
      resRoomBest: $('res-room-best'),
      btnRematch: $('btn-rematch'),
      btnBackLobby: $('btn-back-lobby'),
      toast: $('toast'),
    };

    this.el.inputName.value = this.records.name;
    this.el.inputName.addEventListener('change', () => {
      this.records.name = this.el.inputName.value.trim().slice(0, 12);
      saveRecords(this.records);
    });

    this.el.btnCreate.addEventListener('click', () => {
      this.sound.unlock();
      this._saveName();
      this._hideHomeError();
      this._sendOrQueue({ type: 'create_room', name: this.records.name });
    });

    this.el.btnJoin.addEventListener('click', () => {
      this.sound.unlock();
      this._saveName();
      const code = this.el.inputCode.value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (code.length < 4) {
        this._showHomeError('4文字のルームコードを入力してください');
        return;
      }
      this._hideHomeError();
      this._sendOrQueue({ type: 'join_room', code, name: this.records.name });
    });

    this.el.btnLeave.addEventListener('click', () => {
      this.sound.stopBgm();
      this._send({ type: 'leave_room' });
      this._clearRoomUrl();
      this._setScreen('home');
    });

    this.el.btnReady.addEventListener('click', () => {
      this.sound.unlock();
      this.isReady = !this.isReady;
      this._send({ type: 'ready', ready: this.isReady });
      this._updateReadyButton();
    });

    this.el.btnShare.addEventListener('click', () => this._shareInvite());
    this.el.btnCopy.addEventListener('click', () => this._copyInvite());

    const onMuteClick = () => {
      this.sound.toggleMute();
      this._updateMuteIcons();
      if (!this.sound.muted && this.mode === 'playing' && this.currSnap?.ph !== 'countdown') {
        this.sound.startBgm(this.currSnap?.ph === 'last_spurt');
      }
    };
    this.el.btnLobbyMute.addEventListener('click', onMuteClick);
    this.el.btnHudMute.addEventListener('click', onMuteClick);

    this.el.btnRematch.addEventListener('click', () => {
      this.sound.unlock();
      this.el.screenResult.hidden = true;
      this._setScreen('lobby');
      this.isReady = true;
      this._send({ type: 'ready', ready: true });
      this._updateReadyButton();
    });

    this.el.btnBackLobby.addEventListener('click', () => {
      this.el.screenResult.hidden = true;
      this._setScreen('lobby');
    });
  }

  _saveName() {
    this.records.name = this.el.inputName.value.trim().slice(0, 12);
    saveRecords(this.records);
  }

  _renderPersonalStats() {
    this.el.statBest.textContent = `${this.records.bestDistance.toFixed(1)} m`;
    this.el.statRecord.textContent = `${this.records.wins}勝 ${this.records.losses}敗`;
    this.el.statBlocks.textContent = `${this.records.maxBlocks} 回`;
  }

  _updateMuteIcons() {
    const icon = this.sound.muted ? '🔇' : '🔊';
    this.el.btnLobbyMute.textContent = icon;
    this.el.btnHudMute.textContent = icon;
  }

  _showHomeError(msg) {
    this.el.homeError.textContent = msg;
    this.el.homeError.hidden = false;
  }

  _hideHomeError() {
    this.el.homeError.hidden = true;
  }

  _showToast(msg) {
    this.el.toast.textContent = msg;
    this.el.toast.hidden = false;
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      this.el.toast.hidden = true;
    }, 2400);
  }

  _setScreen(mode) {
    this.mode = mode;
    this.el.screenHome.classList.toggle('active', mode === 'home');
    this.el.screenLobby.classList.toggle('active', mode === 'lobby');
    this.el.hud.hidden = mode !== 'playing';
    if (mode !== 'result') {
      this.el.screenResult.hidden = true;
    }
  }

  _inviteUrl() {
    const url = new URL(window.location.href);
    url.search = `?room=${this.roomCode}`;
    return url.toString();
  }

  _clearRoomUrl() {
    const url = new URL(window.location.href);
    url.search = '';
    window.history.replaceState({}, '', url.toString());
  }

  async _shareInvite() {
    const url = this._inviteUrl();
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'チーズ転がし 2人対戦！',
          text: `ルームコード【${this.roomCode}】でチーズ転がし対戦しよう！`,
          url,
        });
        return;
      } catch {
        // User cancelled or share unavailable -> fallback to copy
      }
    }
    this._copyInvite();
  }

  async _copyInvite() {
    const url = this._inviteUrl();
    try {
      await navigator.clipboard.writeText(url);
      this.el.copyFeedback.textContent = '招待URLをコピーしました！';
    } catch {
      this.el.copyFeedback.textContent = url;
    }
    clearTimeout(this._copyTimer);
    this._copyTimer = setTimeout(() => {
      this.el.copyFeedback.textContent = '';
    }, 2600);
  }

  _connectWebSocket() {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws`;
    this.ws = new WebSocket(wsUrl);

    this.ws.addEventListener('open', () => {
      this.wsReady = true;
      if (this.pendingAction) {
        const act = this.pendingAction;
        this.pendingAction = null;
        this._send({ ...act, name: this.records.name });
      }
    });

    this.ws.addEventListener('message', (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      this._handleServerMsg(msg);
    });

    this.ws.addEventListener('close', () => {
      this.wsReady = false;
      this.sound.stopBgm();
      if (this.mode === 'playing') {
        this._showToast('接続が切れました。再接続します...');
      }
      setTimeout(() => this._connectWebSocket(), 1800);
    });
  }

  _send(payload) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  _sendOrQueue(payload) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this._send(payload);
    } else {
      this.pendingAction = payload;
    }
  }

  _handleServerMsg(msg) {
    if (msg.type === 'error') {
      this._showHomeError(msg.message || 'エラーが発生しました');
      this._showToast(msg.message || 'エラーが発生しました');
      return;
    }

    if (msg.type === 'joined') {
      this.roomCode = msg.code;
      this.mySlot = msg.slot;
      this.isReady = false;
      this.el.lobbyCode.textContent = msg.code;
      const url = new URL(window.location.href);
      url.search = `?room=${msg.code}`;
      window.history.replaceState({}, '', url.toString());
      this._setScreen('lobby');
      return;
    }

    if (msg.type === 'room_state') {
      this.roomState = msg;
      this._updateLobbyUi(msg);
      return;
    }

    if (msg.type === 'opponent_left') {
      this.sound.stopBgm();
      this._showToast(msg.message);
      this.isReady = false;
      this._setScreen('lobby');
      return;
    }

    if (msg.type === 'match_start') {
      this.prevSnap = msg.snapshot;
      this.currSnap = msg.snapshot;
      this.snapReceivedAt = performance.now();
      this.lastMilestone = 0;
      this.swipeHintTimer = 4.2;
      this.el.screenResult.hidden = true;
      this.el.spectateBanner.hidden = true;
      this.el.hudPhasePill.hidden = true;
      this.el.dangerAlert.hidden = true;
      this.el.dangerVignette.classList.remove('warn');
      this._setScreen('playing');
      this._showCenterBanner('3', false, 0.95);
      this.sound.playCountdown(3);
      return;
    }

    if (msg.type === 'tick') {
      this.prevSnap = this.currSnap || msg.d;
      this.currSnap = msg.d;
      this.snapReceivedAt = performance.now();
      this._processTickEvents(msg.d);
      return;
    }

    if (msg.type === 'match_result') {
      this.sound.stopBgm();
      this._showMatchResult(msg.summary, msg.stats);
    }
  }

  _updateLobbyUi(state) {
    const bothConnected = state.players[0].connected && state.players[1].connected;

    for (let i = 0; i < 2; i++) {
      const p = state.players[i];
      const card = this.el.slotCards[i];
      const nameEl = this.el.slotNames[i];
      const statusEl = this.el.slotStatuses[i];

      card.classList.toggle('is-me', i === this.mySlot);

      if (p.connected) {
        nameEl.textContent = p.name + (i === this.mySlot ? ' (あなた)' : '');
        statusEl.textContent = p.ready ? '準備OK!' : '接続中';
        statusEl.className = `slot-badge ${p.ready ? 'ready' : 'waiting'}`;
      } else {
        nameEl.textContent = '相手を待機中...';
        statusEl.textContent = '募集中';
        statusEl.className = 'slot-badge waiting';
      }
    }

    if (state.stats && state.stats.matchesPlayed > 0) {
      this.el.roomStatsBar.hidden = false;
      this.el.roomH2H.textContent = `${state.stats.wins[0]}勝 - ${state.stats.wins[1]}勝`;
      this.el.roomBest.textContent = `${state.stats.bestDistance.toFixed(1)} m`;
    } else {
      this.el.roomStatsBar.hidden = true;
    }

    if (this.mySlot >= 0 && state.players[this.mySlot]) {
      this.isReady = state.players[this.mySlot].ready;
    }

    this.el.btnReady.disabled = !bothConnected;
    this.el.lobbyHint.textContent = bothConnected
      ? '2人とも「準備OK！」を押すとすぐスタートします！'
      : '招待URLをもう1台のiPhoneで開くと参加できます';
    this._updateReadyButton();
  }

  _updateReadyButton() {
    if (this.el.btnReady.disabled) {
      this.el.btnReady.textContent = '相手を待っています...';
      this.el.btnReady.classList.remove('ready-active');
      return;
    }
    if (this.isReady) {
      this.el.btnReady.textContent = '✅ 準備OK！（相手の準備待ち）';
      this.el.btnReady.classList.add('ready-active');
    } else {
      this.el.btnReady.textContent = '🧀 準備OK！スタートする';
      this.el.btnReady.classList.remove('ready-active');
    }
  }

  _showCenterBanner(text, isSmall = false, duration = 1.4) {
    this.el.centerBanner.textContent = text;
    this.el.centerBanner.className = `center-banner${isSmall ? ' small' : ''}`;
    this.el.centerBanner.hidden = false;
    this.hudBannerTimer = duration;
  }

  _processTickEvents(snap) {
    if (!snap.e || snap.e.length === 0) return;

    for (const ev of snap.e) {
      if (ev.type === 'countdown') {
        this._showCenterBanner(String(ev.count), false, 0.95);
        this.sound.playCountdown(ev.count);
      } else if (ev.type === 'go') {
        this._showCenterBanner('GO!!', false, 0.75);
        this.sound.playGo();
        this.sound.startBgm(false);
      } else if (ev.type === 'cheese_hit') {
        this.renderer.spawnBurst(ev.x, ev.z, 0.4, '#cbd5e1', 12, 2.0);
        if (ev.slot === this.mySlot) {
          this.renderer.triggerShake(9, 0.24);
          this.renderer.spawnPopup('ゴツン!', ev.x, ev.z, '#f87171', 1.0);
          this.sound.playRockHit();
        }
      } else if (ev.type === 'cheese_bounce') {
        this.renderer.spawnBurst(ev.x, ev.z, 0.5, '#fef08a', 12, 1.8);
        if (ev.slot === this.mySlot) {
          this.renderer.spawnPopup('BOUNCE!', ev.x, ev.z, '#fde047', 1.05);
          this.sound.playHayBounce();
        }
      } else if (ev.type === 'cheese_mud') {
        this.renderer.spawnBurst(ev.x, ev.z, 0.15, '#7c4d2b', 14, 1.5);
        if (ev.slot === this.mySlot) {
          this.renderer.spawnPopup('泥!', ev.x, ev.z, '#d97706', 0.95);
          this.sound.playMud();
        }
      } else if (ev.type === 'cheese_bump') {
        this.renderer.spawnBurst(ev.x, ev.z, 0.45, '#fde047', 14, 2.2);
        this.renderer.triggerShake(7, 0.18);
        this.renderer.spawnPopup('ドンッ!', ev.x, ev.z, '#fb923c', 1.15);
        this.sound.playCheeseBump();
      } else if (ev.type === 'human_crash') {
        this.renderer.spawnBurst(ev.x, ev.z, 0.7, '#ffffff', 12, 2.2);
        if (ev.blockerSlot === this.mySlot) {
          this.renderer.spawnPopup('BLOCK! ナイス誘導!', ev.x, ev.z, '#4ade80', 1.15);
          this.sound.playHumanBlock();
        } else if (ev.blockerSlot !== null) {
          this.renderer.spawnPopup('BLOCK!', ev.x, ev.z, '#93c5fd', 0.9);
        }
      } else if (ev.type === 'player_caught') {
        this.renderer.triggerShake(12, 0.32);
        this.sound.playCaught();
        if (ev.lastSpurt) {
          this.el.hudPhasePill.hidden = false;
          this.sound.startBgm(true); // faster Last Spurt BGM!
          if (ev.winnerSlot === this.mySlot) {
            this._showCenterBanner('🏆 勝利確定！\nラストスパートで記録を伸ばせ！', true, 2.3);
          } else {
            this._showCenterBanner('😱 人間に捕まった！\n勝者のラストスパートを観戦中', true, 2.3);
            this.el.spectateBanner.hidden = false;
            this.el.spectateText.textContent = `観戦中 — あなたの記録 ${ev.distance.toFixed(1)} m`;
          }
        }
      }
    }
  }

  _showMatchResult(summary, stats) {
    this.mode = 'result';
    this.el.hud.hidden = true;
    this.el.screenResult.hidden = false;

    const myWon = summary.winnerSlot === this.mySlot;
    const winner = summary.players[summary.winnerSlot];
    const me = summary.players[this.mySlot];

    // Update localStorage personal records
    let isNewBest = false;
    if (me) {
      if (me.distance > this.records.bestDistance) {
        this.records.bestDistance = me.distance;
        isNewBest = true;
      }
      if (myWon) this.records.wins += 1;
      else this.records.losses += 1;
      if (me.blocks > this.records.maxBlocks) {
        this.records.maxBlocks = me.blocks;
      }
      saveRecords(this.records);
      this._renderPersonalStats();
    }

    if (myWon) {
      this.sound.playVictory();
      this.el.resultCrown.textContent = '🏆';
      this.el.resultHeadline.textContent = 'あなたの勝ち！';
      this.el.resultSub.textContent = `最高到達距離 ${me.distance.toFixed(1)} m を記録！`;
    } else {
      this.el.resultCrown.textContent = '🧀';
      this.el.resultHeadline.textContent = `${winner.name} の勝ち！`;
      this.el.resultSub.textContent = `次は障害物と体当たりで逆転しよう！`;
    }

    summary.players.forEach((p, idx) => {
      this.el.resCards[idx].classList.toggle('winner', p.won);
      this.el.resNames[idx].textContent = p.name + (idx === this.mySlot ? ' (あなた)' : '');
      this.el.resDists[idx].textContent = `${p.distance.toFixed(1)} m`;
      this.el.resMetas[idx].textContent = `ブロック ${p.blocks}回 / 体当たり ${p.bumps}回`;
    });

    this.el.newRecordBadge.hidden = !isNewBest;

    if (stats) {
      this.el.resH2H.textContent = `${stats.wins[0]}勝 - ${stats.wins[1]}勝`;
      this.el.resRoomBest.textContent = `${stats.bestDistance.toFixed(1)} m`;
    }
  }

  _setupSwipeControls() {
    const canvas = this.el.canvas;

    const onStart = (x, y, id) => {
      if (this.mode !== 'playing') return;
      this.sound.unlock();
      this.touchActive = true;
      this.touchId = id;
      this.touchStartX = x;
      this.touchStartY = y;
      this.touchLastX = x;
      this.touchLastY = y;
      this.touchStartTime = performance.now();
      this.verticalTrimTriggered = false;
      this.renderer.addSwipePoint(x, y);
    };

    const onMove = (x, y) => {
      if (!this.touchActive || this.mode !== 'playing') return;
      const dx = x - this.touchLastX;
      const totalDx = x - this.touchStartX;
      const totalDy = y - this.touchStartY;

      this.touchLastX = x;
      this.touchLastY = y;
      this.renderer.addSwipePoint(x, y);

      // Smooth continuous horizontal lateral steering proportional to iPhone screen width
      const normDx = dx / Math.max(240, window.innerWidth * 0.42);
      this.pendingSteer += normDx * 2.55;

      // Vertical swipe detection for subtle speed boost (up) / brake (down)
      if (!this.verticalTrimTriggered && Math.abs(totalDy) > 38 && Math.abs(totalDy) > Math.abs(totalDx) * 1.15) {
        this.verticalTrimTriggered = true;
        const trim = totalDy < 0 ? 1 : -1;
        this._send({ type: 'input', speedTrim: trim });
        this.sound.playTrim(trim);
      }
    };

    const onEnd = () => {
      if (!this.touchActive) return;
      const dt = Math.max(16, performance.now() - this.touchStartTime);
      const totalDx = this.touchLastX - this.touchStartX;
      // Crisp lateral flick impulse if quick horizontal swipe
      if (dt < 210 && Math.abs(totalDx) > 26 && !this.verticalTrimTriggered) {
        const flick = (totalDx / window.innerWidth) * 2.2;
        this._send({ type: 'input', flickX: flick });
      }
      this.touchActive = false;
      this.touchId = null;
    };

    canvas.addEventListener('touchstart', (e) => {
      if (this.mode !== 'playing') return;
      e.preventDefault();
      if (!this.touchActive && e.changedTouches.length > 0) {
        const t = e.changedTouches[0];
        onStart(t.clientX, t.clientY, t.identifier);
      }
    }, { passive: false });

    canvas.addEventListener('touchmove', (e) => {
      if (this.mode !== 'playing') return;
      e.preventDefault();
      for (const t of e.changedTouches) {
        if (t.identifier === this.touchId) {
          onMove(t.clientX, t.clientY);
          break;
        }
      }
    }, { passive: false });

    canvas.addEventListener('touchend', (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === this.touchId) {
          onEnd();
          break;
        }
      }
    }, { passive: true });

    canvas.addEventListener('touchcancel', () => onEnd(), { passive: true });

    // Mouse drag fallback (for desktop play/testing)
    canvas.addEventListener('mousedown', (e) => onStart(e.clientX, e.clientY, 'mouse'));
    window.addEventListener('mousemove', (e) => {
      if (this.touchId === 'mouse') onMove(e.clientX, e.clientY);
    });
    window.addEventListener('mouseup', () => {
      if (this.touchId === 'mouse') onEnd();
    });

    // Keyboard fallback (Arrow / WASD)
    window.addEventListener('keydown', (e) => {
      if (this.mode !== 'playing') return;
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault();
      }
      this.keys.add(e.key.toLowerCase());
      if (e.key === 'ArrowUp' || e.key.toLowerCase() === 'w') {
        this._send({ type: 'input', speedTrim: 1 });
      } else if (e.key === 'ArrowDown' || e.key.toLowerCase() === 's') {
        this._send({ type: 'input', speedTrim: -1 });
      }
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.key.toLowerCase());
    });
  }

  _buildInterpolatedState(now) {
    if (!this.currSnap) return null;
    if (!this.prevSnap) return this.currSnap;

    const alpha = Math.min(1.2, Math.max(0, (now - this.snapReceivedAt) / (1000 / 30)));
    const a = this.prevSnap;
    const b = this.currSnap;

    const players = b.p.map((bp, i) => {
      const ap = a.p[i] || bp;
      return {
        ...bp,
        x: lerp(ap.x, bp.x, alpha),
        z: lerp(ap.z, bp.z, alpha),
        y: lerp(ap.y, bp.y, alpha),
        sp: lerp(ap.sp, bp.sp, alpha),
        tl: lerp(ap.tl, bp.tl, alpha),
      };
    });

    const humans = b.h.map((bh, i) => {
      const ah = a.h[i] || bh;
      return {
        ...bh,
        x: lerp(ah.x, bh.x, alpha),
        z: lerp(ah.z, bh.z, alpha),
        y: lerp(ah.y, bh.y, alpha),
        r: lerp(ah.r, bh.r, alpha),
        ph: lerp(ah.ph, bh.ph, alpha),
      };
    });

    return {
      ...b,
      p: players,
      h: humans,
    };
  }

  _updateHud(state, focusSlot, dt) {
    const me = state.p[this.mySlot] || state.p[0];
    const rival = state.p[1 - this.mySlot];
    const focus = state.p[focusSlot] || me;

    this.el.hudDistance.innerHTML = `${focus.z.toFixed(1)}<span class="unit">m</span>`;
    this.el.hudSpeed.textContent = `${Math.round(focus.vz * 3.6)} km/h`;
    this.el.hudBlocks.textContent = `💥 ${me.bl}`;

    // Milestone popup every 100m
    const milestone = Math.floor(focus.z / 100) * 100;
    if (milestone >= 100 && milestone > this.lastMilestone) {
      this.lastMilestone = milestone;
      this.renderer.spawnPopup(`${milestone}m 突破!!`, focus.x, focus.z + 2.5, '#fef08a', 1.25);
    }

    if (rival) {
      if (!rival.al) {
        this.el.hudRival.textContent = `ライバル捕獲 (${rival.cz.toFixed(0)}m)`;
      } else {
        const diff = rival.z - me.z;
        const sign = diff >= 0 ? '+' : '';
        this.el.hudRival.textContent = `ライバル ${sign}${diff.toFixed(1)}m`;
      }
    }

    // Speed trim visual indicator
    this.el.trimUp.classList.toggle('active-up', me.tr > 0.2);
    this.el.trimDown.classList.toggle('active-down', me.tr < -0.2);
    this.el.trimMid.classList.toggle('active', Math.abs(me.tr) <= 0.2);

    // Closest chasing human warning
    let closestGap = 999;
    if (focus.al) {
      for (const h of state.h) {
        if (h.s !== 'chasing') continue;
        const gap = focus.z - h.z;
        if (gap > -0.5 && gap < closestGap) closestGap = gap;
      }
    }
    const danger = focus.al && closestGap < 3.6 && state.ph !== 'countdown';
    this.el.dangerVignette.classList.toggle('warn', danger);
    this.el.dangerAlert.hidden = !danger;
    if (danger) {
      this.el.dangerAlert.textContent = `⚠️ 人間接近！ ${Math.max(0.1, closestGap).toFixed(1)}m`;
    }

    // Hide transient center banner
    if (this.hudBannerTimer > 0) {
      this.hudBannerTimer -= dt;
      if (this.hudBannerTimer <= 0) {
        this.el.centerBanner.hidden = true;
      }
    }

    // Brief swipe gesture hint at start of run
    if (this.swipeHintTimer > 0 && state.ph === 'playing') {
      this.swipeHintTimer -= dt;
      this.el.swipeHint.hidden = this.swipeHintTimer <= 0;
    } else if (state.ph !== 'playing') {
      this.el.swipeHint.hidden = true;
    }
  }

  _loop(now) {
    const dt = Math.min(0.05, (now - this.lastFrameTime) / 1000);
    this.lastFrameTime = now;

    // Flush batched swipe / keyboard inputs at ~30Hz
    if (this.mode === 'playing' && now - this.lastInputSend >= 30) {
      let steer = this.pendingSteer;
      this.pendingSteer = 0;

      if (this.keys.has('arrowleft') || this.keys.has('a')) steer -= 0.42;
      if (this.keys.has('arrowright') || this.keys.has('d')) steer += 0.42;

      if (Math.abs(steer) > 0.005) {
        this._send({ type: 'input', steer });
      }
      this.lastInputSend = now;
    }

    if (this.mode === 'playing' && this.currSnap) {
      const interp = this._buildInterpolatedState(now);
      // Camera follows self while alive, or smoothly spectates surviving winner!
      let focusSlot = this.mySlot >= 0 ? this.mySlot : 0;
      if (interp.p[focusSlot] && !interp.p[focusSlot].al) {
        const other = 1 - focusSlot;
        if (interp.p[other] && interp.p[other].al) {
          focusSlot = other;
        }
      }

      // Emit subtle rolling grass particles beneath rolling cheeses
      if (interp.ph === 'playing' || interp.ph === 'last_spurt') {
        for (const pl of interp.p) {
          if (pl.al && pl.y < 0.08 && Math.random() < 0.35) {
            this.renderer.spawnBurst(pl.x, pl.z - 0.3, 0.05, pl.md ? '#7c4d2b' : '#bbf7d0', 1, 0.55);
          }
        }
      }

      this.renderer.render(interp, focusSlot, dt);
      this._updateHud(interp, focusSlot, dt);
    } else {
      this.renderer.renderIdle(dt);
    }

    requestAnimationFrame((t) => this._loop(t));
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new CheeseRollingApp();
});
