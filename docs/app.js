import { HillRenderer } from './renderer.js?v=4';
import { SoundEngine } from './audio.js?v=4';
import { P2PNetworkClient } from './net.js?v=4';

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
    this.net = new P2PNetworkClient((msg) => this._handleServerMsg(msg));

    this.roomCode = null;
    this.mySlot = -1;
    this.isReady = false;
    this.roomState = null;

    // Interpolated game state
    this.mode = 'home'; // home | lobby | playing | result
    this.prevSnap = null;
    this.currSnap = null;
    this.snapReceivedAt = 0;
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

    // Auto-join if opened via ?room=XXXX invite link
    const params = new URLSearchParams(window.location.search);
    const inviteCode = params.get('room');
    if (inviteCode) {
      const cleaned = inviteCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
      if (cleaned.length === 4) {
        this.el.inputCode.value = cleaned;
        this._setConnectingState(true, `ルーム「${cleaned}」へ接続中...`);
        this.net.joinRoom(cleaned, this.records.name);
      }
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
      btnSolo: $('btn-solo'),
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
      this._saveName();
    });

    this.el.btnCreate.addEventListener('click', () => {
      this.sound.unlock();
      this._saveName();
      this._hideHomeError();
      this._setConnectingState(true, 'ルームを作成中...');
      this.net.createRoom(this.records.name);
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
      this._setConnectingState(true, `ルーム「${code}」へ接続中...`);
      this.net.joinRoom(code, this.records.name);
    });

    this.el.btnSolo.addEventListener('click', () => {
      this.sound.unlock();
      this._saveName();
      this._hideHomeError();
      this.isSolo = true;
      this.net.startSolo(this.records.name);
    });

    this.el.btnLeave.addEventListener('click', () => {
      this.sound.stopBgm();
      this.net.leaveRoom();
      this.isSolo = false;
      this._clearRoomUrl();
      this._setScreen('home');
    });

    this.el.btnReady.addEventListener('click', () => {
      this.sound.unlock();
      this.isReady = !this.isReady;
      this.net.sendReady(this.isReady);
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
      if (this.isSolo) {
        this.net.sendReady(true);
        return;
      }
      this._setScreen('lobby');
      this.isReady = true;
      this.net.sendReady(true);
      this._updateReadyButton();
    });

    this.el.btnBackLobby.addEventListener('click', () => {
      this.el.screenResult.hidden = true;
      if (this.isSolo) {
        this.net.leaveRoom();
        this.isSolo = false;
        this._setScreen('home');
      } else {
        this._setScreen('lobby');
      }
    });
  }

  _setConnectingState(busy, label) {
    this.el.btnCreate.disabled = busy;
    this.el.btnJoin.disabled = busy;
    this.el.btnCreate.textContent = busy ? `⏳ ${label}` : '🧀 ルームを作って招待する';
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
    }, 2800);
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

  _handleServerMsg(msg) {
    if (msg.type === 'error') {
      this._setConnectingState(false);
      this._showHomeError(msg.message || 'エラーが発生しました');
      this._showToast(msg.message || 'エラーが発生しました');
      return;
    }

    if (msg.type === 'joined') {
      this._setConnectingState(false);
      this.roomCode = msg.code;
      this.mySlot = msg.slot;
      this.isReady = false;
      this.isSolo = Boolean(msg.solo);
      if (this.isSolo) {
        return;
      }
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
      this._setConnectingState(false);
      this.sound.stopBgm();
      this._showToast(msg.message);
      this.isReady = false;
      if (msg.forceHome) {
        this._clearRoomUrl();
        this._setScreen('home');
      } else {
        this._setScreen('lobby');
      }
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
      } else if (ev.type === 'human_domino') {
        this.renderer.spawnBurst(ev.x, ev.z, 0.8, '#fde047', 14, 2.5);
        if (ev.blockerSlot === this.mySlot) {
          this.renderer.triggerShake(5, 0.14);
          this.renderer.spawnPopup('DOMINO!! 巻き込み!', ev.x, ev.z, '#fde047', 1.2);
          this.sound.playHumanBlock();
        } else {
          this.renderer.spawnPopup('巻き込み!', ev.x, ev.z, '#fca5a5', 0.95);
        }
      } else if (ev.type === 'player_caught') {
        this.renderer.triggerShake(12, 0.32);
        this.sound.playCaught();
        if (ev.lastSpurt) {
          this.el.hudPhasePill.hidden = false;
          this.sound.startBgm(true);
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
    this.el.btnRematch.textContent = this.isSolo ? '🔥 もう1回遊ぶ！（1人）' : '🔥 もう1回対戦する！';
    this.el.btnBackLobby.textContent = this.isSolo ? 'ホームへ戻る' : 'ロビーへ戻る';

    const myWon = summary.winnerSlot === this.mySlot;
    const winner = summary.players[summary.winnerSlot];
    const me = summary.players[this.mySlot];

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
      this.el.resultSub.textContent = '次は障害物と体当たりで逆転しよう！';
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

    // Map iPhone screen X (with 10% comfortable thumb padding on each side) directly to hill X [-1, 1]
    const screenXToTarget = (clientX) => {
      const w = Math.max(240, window.innerWidth);
      const pad = w * 0.10;
      const norm = (clientX - pad) / (w - pad * 2);
      return Math.max(-1, Math.min(1, norm * 2 - 1));
    };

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
      this.pendingTargetX = screenXToTarget(x);
      this.net.sendInput({ targetX: this.pendingTargetX });
      this.renderer.addSwipePoint(x, y);
    };

    const onMove = (x, y) => {
      if (!this.touchActive || this.mode !== 'playing') return;
      const totalDx = x - this.touchStartX;
      const totalDy = y - this.touchStartY;

      this.touchLastX = x;
      this.touchLastY = y;
      this.renderer.addSwipePoint(x, y);

      // Update direct finger X-position target for rapid physical acceleration
      this.pendingTargetX = screenXToTarget(x);

      // Vertical swipe detection for subtle speed boost (up) / brake (down)
      if (!this.verticalTrimTriggered && Math.abs(totalDy) > 36 && Math.abs(totalDy) > Math.abs(totalDx) * 1.1) {
        this.verticalTrimTriggered = true;
        const trim = totalDy < 0 ? 1 : -1;
        this.net.sendInput({ speedTrim: trim });
        this.sound.playTrim(trim);
      }
    };

    const onEnd = () => {
      if (!this.touchActive) return;
      this.touchActive = false;
      this.touchId = null;
      this.pendingTargetX = null;
      this.net.sendInput({ release: true });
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

    canvas.addEventListener('mousedown', (e) => onStart(e.clientX, e.clientY, 'mouse'));
    window.addEventListener('mousemove', (e) => {
      if (this.touchId === 'mouse') onMove(e.clientX, e.clientY);
    });
    window.addEventListener('mouseup', () => {
      if (this.touchId === 'mouse') onEnd();
    });

    window.addEventListener('keydown', (e) => {
      if (this.mode !== 'playing') return;
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault();
      }
      this.keys.add(e.key.toLowerCase());
      if (e.key === 'ArrowUp' || e.key.toLowerCase() === 'w') {
        this.net.sendInput({ speedTrim: 1 });
      } else if (e.key === 'ArrowDown' || e.key.toLowerCase() === 's') {
        this.net.sendInput({ speedTrim: -1 });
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

    return { ...b, p: players, h: humans };
  }

  _updateHud(state, focusSlot, dt) {
    const me = state.p[this.mySlot] || state.p[0];
    const rival = state.p[1 - this.mySlot];
    const focus = state.p[focusSlot] || me;

    this.el.hudDistance.innerHTML = `${focus.z.toFixed(1)}<span class="unit">m</span>`;
    this.el.hudSpeed.textContent = `${Math.round(focus.vz * 3.6)} km/h`;
    this.el.hudBlocks.textContent = `💥 ${me.bl}`;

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

    this.el.trimUp.classList.toggle('active-up', me.tr > 0.2);
    this.el.trimDown.classList.toggle('active-down', me.tr < -0.2);
    this.el.trimMid.classList.toggle('active', Math.abs(me.tr) <= 0.2);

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

    if (this.hudBannerTimer > 0) {
      this.hudBannerTimer -= dt;
      if (this.hudBannerTimer <= 0) {
        this.el.centerBanner.hidden = true;
      }
    }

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

    if (this.mode === 'playing' && now - this.lastInputSend >= 30) {
      if (this.touchActive && typeof this.pendingTargetX === 'number') {
        this.net.sendInput({ targetX: this.pendingTargetX });
      } else {
        let steer = 0;
        if (this.keys.has('arrowleft') || this.keys.has('a')) steer -= 0.48;
        if (this.keys.has('arrowright') || this.keys.has('d')) steer += 0.48;
        if (steer !== 0) {
          this.net.sendInput({ steer });
        }
      }
      this.lastInputSend = now;
    }

    if (this.mode === 'playing' && this.currSnap) {
      const interp = this._buildInterpolatedState(now);
      let focusSlot = this.mySlot >= 0 ? this.mySlot : 0;
      if (interp.p[focusSlot] && !interp.p[focusSlot].al) {
        const other = 1 - focusSlot;
        if (interp.p[other] && interp.p[other].al) {
          focusSlot = other;
        }
      }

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
