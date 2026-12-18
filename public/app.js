import { HillRenderer } from './renderer.js?v=14';
import { SoundEngine } from './audio.js?v=14';
import { P2PNetworkClient } from './net.js?v=14';

const STORAGE_KEY = 'cheese_rolling_records_v1';

function loadRecords() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        name: parsed.name || '',
        bestDistance: Number(parsed.bestDistance) || 0,
        bestFragileDistance: Number(parsed.bestFragileDistance) || 0,
        wins: Number(parsed.wins) || 0,
        losses: Number(parsed.losses) || 0,
        maxBlocks: Number(parsed.maxBlocks) || 0,
        lastMode: parsed.lastMode === 'fragile' ? 'fragile' : 'classic',
      };
    }
  } catch {}
  return {
    name: '',
    bestDistance: 0,
    bestFragileDistance: 0,
    wins: 0,
    losses: 0,
    maxBlocks: 0,
    lastMode: 'classic',
  };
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
    this.selectedMode = this.records.lastMode || 'classic'; // 'classic' | 'fragile'
    this.sound = new SoundEngine();
    this.renderer = new HillRenderer(document.getElementById('game-canvas'));
    this.net = new P2PNetworkClient((msg) => this._handleServerMsg(msg));

    this.roomCode = null;
    this.mySlot = -1;
    this.isReady = false;
    this.isSolo = false;
    this.roomState = null;

    this.mode = 'home'; // home | lobby | playing | result
    this.prevSnap = null;
    this.currSnap = null;
    this.snapReceivedAt = 0;
    this.guestTickIntervalMs = 1000 / 30;
    this.hudBannerTimer = 0;
    this.swipeHintTimer = 0;
    this.hasTouchedInMatch = false;

    // Reusable zero-GC interpolation buffers & HUD DOM dirty cache
    this._prevHumanMap = new Map();
    this._interpPlayers = [];
    this._interpHumans = [];
    this._interpState = { p: this._interpPlayers, h: this._interpHumans };
    this._hudCache = {
      dist: '',
      rivalHidden: null,
      rivalText: '',
      danger: false,
      startHidden: null,
      swipeHidden: null,
      bannerCd: -1,
    };

    // Floating Virtual Joystick state (Runaway Cheese #joy + #knob!)
    this.joyActive = false;
    this.joyTouchId = null;
    this.joyOriginX = 0;
    this.joyOriginY = 0;
    this.joyMaxRadius = 46;
    this.joyX = 0;
    this.joyY = 0;
    this.lastInputSend = 0;

    // Desktop keyboard fallback (Arrow keys / WASD)
    this.keys = new Set();

    this._bindDom();
    this._applyHomeModeUi();
    this._renderPersonalStats();
    this._updateMuteIcons();
    this._setupJoystickControls();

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
      modeClassic: $('mode-classic'),
      modeFragile: $('mode-fragile'),
      modeDesc: $('mode-desc'),
      btnCreate: $('btn-create'),
      btnJoin: $('btn-join'),
      btnSolo: $('btn-solo'),
      homeError: $('home-error'),
      statBestLabel: $('stat-best-label'),
      statBest: $('stat-best'),
      statRecord: $('stat-record'),
      statBlocks: $('stat-blocks'),
      btnLeave: $('btn-leave'),
      btnLobbyMute: $('btn-lobby-mute'),
      btnHudMute: $('btn-hud-mute'),
      lobbyCode: $('lobby-code'),
      lobbyModeClassic: $('lobby-mode-classic'),
      lobbyModeFragile: $('lobby-mode-fragile'),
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
      hudRival: $('hud-rival'),
      hudPhasePill: $('hud-phase-pill'),
      spectateBanner: $('spectate-banner'),
      spectateText: $('spectate-text'),
      dangerVignette: $('danger-vignette'),
      centerBanner: $('center-banner'),
      startPrompt: $('start-prompt'),
      swipeHint: $('swipe-hint'),
      joy: $('joy'),
      knob: $('knob'),
      resultCrown: $('result-crown'),
      resultBigDist: $('result-big-dist'),
      resultSub: $('result-sub'),
      resultPlayers: $('result-players'),
      resCards: [$('res-card-0'), $('res-card-1')],
      resNames: [$('res-name-0'), $('res-name-1')],
      resDists: [$('res-dist-0'), $('res-dist-1')],
      resMetas: [$('res-meta-0'), $('res-meta-1')],
      newRecordBadge: $('new-record-badge'),
      resRoomRow: $('res-room-row'),
      resH2H: $('res-h2h'),
      resRoomBest: $('res-room-best'),
      btnRematch: $('btn-rematch'),
      btnBackLobby: $('btn-back-lobby'),
      toast: $('toast'),
    };

    this.el.inputName.value = this.records.name;
    this.el.inputName.addEventListener('change', () => this._saveName());

    const onSelectHomeMode = (mode) => {
      this.selectedMode = mode === 'fragile' ? 'fragile' : 'classic';
      this.records.lastMode = this.selectedMode;
      saveRecords(this.records);
      this._applyHomeModeUi();
      this._renderPersonalStats();
    };
    this.el.modeClassic.addEventListener('click', () => onSelectHomeMode('classic'));
    this.el.modeFragile.addEventListener('click', () => onSelectHomeMode('fragile'));

    this.el.lobbyModeClassic.addEventListener('click', () => {
      if (this.mySlot === 0) this.net.setGameMode('classic');
    });
    this.el.lobbyModeFragile.addEventListener('click', () => {
      if (this.mySlot === 0) this.net.setGameMode('fragile');
    });

    this.el.btnCreate.addEventListener('click', () => {
      this.sound.unlock();
      this._saveName();
      this._hideHomeError();
      this._setConnectingState(true, 'ルーム作成中...');
      this.net.createRoom(this.records.name, this.selectedMode);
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
      this._setConnectingState(true, `接続中 (${code})...`);
      this.net.joinRoom(code, this.records.name);
    });

    this.el.btnSolo.addEventListener('click', () => {
      this.sound.unlock();
      this._saveName();
      this._hideHomeError();
      this.isSolo = true;
      this.net.startSolo(this.records.name, this.selectedMode);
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
      if (
        !this.sound.muted &&
        this.mode === 'playing' &&
        (this.currSnap?.ph === 'playing' || this.currSnap?.ph === 'last_spurt')
      ) {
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

  _applyHomeModeUi() {
    const isFragile = this.selectedMode === 'fragile';
    this.el.modeClassic.classList.toggle('active', !isFragile);
    this.el.modeFragile.classList.toggle('active', isFragile);
    this.el.modeDesc.textContent = isFragile
      ? '岩・丸太・体当たりで欠けていき、粉々で即終了！'
      : '障害物を避けて追っ手を振り切れ！';
  }

  _setConnectingState(busy, label) {
    this.el.btnCreate.disabled = busy;
    this.el.btnJoin.disabled = busy;
    this.el.btnCreate.textContent = busy ? `⏳ ${label}` : '🧀 2人対戦ルームを作る';
  }

  _saveName() {
    this.records.name = this.el.inputName.value.trim().slice(0, 12);
    saveRecords(this.records);
  }

  _renderPersonalStats() {
    const isFragile = this.selectedMode === 'fragile';
    this.el.statBestLabel.textContent = isFragile ? '欠けベスト' : '通常ベスト';
    const best = isFragile ? this.records.bestFragileDistance : this.records.bestDistance;
    this.el.statBest.textContent = `${Math.round(best)} m`;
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
    if (mode !== 'playing') {
      this._hideJoystick();
      this.el.startPrompt.hidden = true;
      this.el.swipeHint.hidden = true;
    }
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
          title: '転がりチーズ 2人対戦！',
          text: `ルームコード【${this.roomCode}】でチーズ転がし対戦しよう！`,
          url,
        });
        return;
      } catch {}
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
      if (this.isSolo) return;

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
      this.guestTickIntervalMs = 1000 / 30;
      this.renderer.resetTrails();
      this._hideJoystick();
      this.keys.clear();
      this.hasTouchedInMatch = false;
      this.hudBannerTimer = 0;

      // Full immediate HUD reset so ZERO stale numbers from the previous run ever flash!
      const soloMode = Boolean(msg.snapshot.so) || this.isSolo;
      this.el.hudDistance.textContent = '0 m';
      this.el.hudRival.hidden = soloMode;
      this.el.hudRival.textContent = '相手 同距離';
      this.el.hudPhasePill.hidden = true;
      this.el.spectateBanner.hidden = true;
      this.el.dangerVignette.classList.remove('warn');
      this.el.centerBanner.hidden = true;
      this.el.screenResult.hidden = true;

      this._hudCache.dist = '0 m';
      this._hudCache.rivalHidden = soloMode;
      this._hudCache.rivalText = '相手 同距離';
      this._hudCache.danger = false;
      this._hudCache.startHidden = msg.snapshot.ph !== 'wait_input';
      this._hudCache.swipeHidden = true;
      this._hudCache.bannerCd = -1;

      this._setScreen('playing');

      if (msg.snapshot.ph === 'wait_input') {
        this.swipeHintTimer = 0;
        this.el.swipeHint.hidden = true;
        this.el.startPrompt.hidden = false;
      } else {
        this.swipeHintTimer = 3.5;
        this.el.startPrompt.hidden = true;
        this.el.swipeHint.hidden = true;
        const firstCount = Math.max(1, msg.snapshot.cd || 3);
        this.el.centerBanner.textContent = String(firstCount);
        this.el.centerBanner.className = 'center-banner';
        this.el.centerBanner.hidden = false;
        this._hudCache.bannerCd = firstCount;
        this.sound.playCountdown(firstCount);
      }
      return;
    }

    if (msg.type === 'tick') {
      const now = performance.now();
      if (!this.net.isLocalHost() && this.snapReceivedAt > 0) {
        const dtMs = now - this.snapReceivedAt;
        if (dtMs >= 14 && dtMs <= 90) {
          this.guestTickIntervalMs = this.guestTickIntervalMs * 0.8 + dtMs * 0.2;
        }
      }
      this.prevSnap = this.currSnap || msg.d;
      this.currSnap = msg.d;
      this.snapReceivedAt = now;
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
    const isFragile = state.gameMode === 'fragile';
    const isHost = this.mySlot === 0;

    this.el.lobbyModeClassic.classList.toggle('active', !isFragile);
    this.el.lobbyModeFragile.classList.toggle('active', isFragile);
    this.el.lobbyModeClassic.disabled = !isHost;
    this.el.lobbyModeFragile.disabled = !isHost;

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
      this.el.roomBest.textContent = `${Math.round(state.stats.bestDistance)} m`;
    } else {
      this.el.roomStatsBar.hidden = true;
    }

    if (this.mySlot >= 0 && state.players[this.mySlot]) {
      this.isReady = state.players[this.mySlot].ready;
    }

    this.el.btnReady.disabled = !bothConnected;
    this.el.lobbyHint.textContent = bothConnected
      ? (isFragile
          ? '欠けチーズルール：先に捕まるか粉々になった方が負け！'
          : '2人とも「準備OK！」を押すとスタートします')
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
      this.el.btnReady.textContent = '✅ 準備OK！（相手待ち）';
      this.el.btnReady.classList.add('ready-active');
    } else {
      this.el.btnReady.textContent = '🧀 準備OK！スタート';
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
        this.sound.playCountdown(ev.count);
      } else if (ev.type === 'go') {
        this.el.startPrompt.hidden = true;
        this.sound.playGo();
        this.sound.startBgm(false);
        if (!snap.so && !this.isSolo) {
          this._showCenterBanner('GO!!', false, 0.65);
        }
      } else if (ev.type === 'humans_released') {
        const focus = snap.p[this.mySlot] || snap.p[0];
        if (focus) {
          this.renderer.spawnPopup('追っ手スタート!!', focus.x, focus.z + 2.2, '#ffd23f', 1.0);
        }
      } else if (ev.type === 'chaser_added') {
        const focus = snap.p[this.mySlot] || snap.p[0];
        if (focus) {
          this.renderer.spawnPopup(`${ev.milestone}m! 追っ手+1人`, focus.x, focus.z + 3.8, '#ffd23f', 1.08);
        }
      } else if (ev.type === 'human_dive') {
        this.renderer.spawnBurst(ev.x, ev.z, 0.25, '#cde8a0', 4, 1.0);
      } else if (ev.type === 'human_dive_whiff') {
        // Pure physical feedback only (zero UI popup text): grass skid puff + soft turf thud!
        this.renderer.spawnBurst(ev.x, ev.z, 0.14, '#cde8a0', 7, 1.45);
        this.renderer.spawnBurst(ev.x, ev.z, 0.10, '#8d6e4c', 3, 1.1);
        this.sound.playDiveWhiff();
      } else if (ev.type === 'cheese_hit') {
        this.renderer.spawnBurst(ev.x, ev.z, 0.4, '#cbd5e1', 7, 1.5);
        if (ev.slot === this.mySlot) {
          this.renderer.triggerShake(7, 0.20);
          this.sound.playRockHit();
        }
      } else if (ev.type === 'cheese_chip') {
        const chunks = Math.max(4, Math.min(11, Math.round((ev.dmg || 20) / 4.2)));
        this.renderer.spawnCheeseChunks(ev.x, ev.z, ev.y || 0.35, chunks, false);
        if (ev.slot === this.mySlot) {
          this.renderer.triggerShake(ev.dmg >= 28 ? 9 : 6, 0.22);
          this.sound.playCheeseChip(ev.dmg >= 28);
        }
      } else if (ev.type === 'cheese_bounce') {
        this.renderer.spawnBurst(ev.x, ev.z, 0.45, '#fef08a', 7, 1.5);
        if (ev.slot === this.mySlot) {
          this.sound.playHayBounce();
        }
      } else if (ev.type === 'cheese_land') {
        this.renderer.spawnBurst(ev.x, ev.z, 0.08, '#cde8a0', 4, 0.85);
      } else if (ev.type === 'cheese_bush') {
        this.renderer.spawnBurst(ev.x, ev.z, 0.4, '#efc72c', 6, 1.2);
        if (ev.slot === this.mySlot) {
          this.sound.playMud();
        }
      } else if (ev.type === 'cheese_mud') {
        this.renderer.spawnBurst(ev.x, ev.z, 0.15, '#7c4d2b', 8, 1.2);
        if (ev.slot === this.mySlot) {
          this.sound.playMud();
        }
      } else if (ev.type === 'cheese_bump') {
        this.renderer.spawnBurst(ev.x, ev.z, 0.4, '#ffd23f', 8, 1.6);
        this.renderer.triggerShake(6, 0.16);
        this.renderer.spawnPopup('ドンッ!', ev.x, ev.z, '#fb923c', 1.05);
        this.sound.playCheeseBump();
      } else if (ev.type === 'human_crash') {
        this.renderer.spawnBurst(ev.x, ev.z, 0.65, '#e2e8f0', 7, 1.6);
        if (ev.blockerSlot === this.mySlot) {
          this.renderer.spawnPopup('BLOCK!', ev.x, ev.z, '#4ade80', 1.1);
          this.sound.playHumanBlock();
        }
      } else if (ev.type === 'human_domino') {
        this.renderer.spawnBurst(ev.x, ev.z, 0.75, '#ffd23f', 9, 1.8);
        if (ev.blockerSlot === this.mySlot) {
          this.renderer.triggerShake(5, 0.14);
          this.renderer.spawnPopup('DOMINO!!', ev.x, ev.z, '#ffd23f', 1.18);
          this.sound.playHumanBlock();
        }
      } else if (ev.type === 'player_shattered') {
        this.renderer.spawnCheeseChunks(ev.x, ev.z, ev.y || 0.35, 32, true);
        this.renderer.spawnBurst(ev.x, ev.z, 0.35, '#fef08a', 12, 2.0);
        this.renderer.triggerShake(13, 0.36);
        this.sound.playCheeseShatter();
        if (ev.lastSpurt) {
          this.el.hudPhasePill.hidden = false;
          this.sound.startBgm(true);
          if (ev.winnerSlot === this.mySlot) {
            this._showCenterBanner('💥 相手が粉々！勝利確定！\nラストスパートで記録を伸ばせ！', true, 2.2);
          } else {
            this._showCenterBanner('💥 粉々になった！\n勝者のラストスパートを観戦中', true, 2.2);
            this.el.spectateBanner.hidden = false;
            this.el.spectateText.textContent = `観戦中 — あなたの記録 ${Math.round(ev.distance)} m`;
          }
        } else {
          this._hideJoystick();
          this.el.dangerVignette.classList.remove('warn');
          this.el.swipeHint.hidden = true;
          this.el.startPrompt.hidden = true;
        }
      } else if (ev.type === 'player_caught') {
        this.renderer.triggerShake(10, 0.28);
        this.sound.playCaught();
        if (ev.lastSpurt) {
          this.el.hudPhasePill.hidden = false;
          this.sound.startBgm(true);
          if (ev.winnerSlot === this.mySlot) {
            this._showCenterBanner('🏆 勝利確定！\nラストスパートで記録を伸ばせ！', true, 2.2);
          } else {
            this._showCenterBanner('😱 捕まった！\n勝者のラストスパートを観戦中', true, 2.2);
            this.el.spectateBanner.hidden = false;
            this.el.spectateText.textContent = `観戦中 — あなたの記録 ${Math.round(ev.distance)} m`;
          }
        } else {
          this._hideJoystick();
          this.el.dangerVignette.classList.remove('warn');
          this.el.swipeHint.hidden = true;
          this.el.startPrompt.hidden = true;
        }
      }
    }
  }

  _showMatchResult(summary, stats) {
    this.mode = 'result';
    this._hideJoystick();
    this.el.hud.hidden = true;
    this.el.screenResult.hidden = false;
    this.el.btnRematch.textContent = 'もう一回';
    this.el.btnBackLobby.textContent = summary.solo || this.isSolo ? 'ホームへ戻る' : 'ロビーへ戻る';

    const isSolo = Boolean(summary.solo) || this.isSolo;
    const isFragile = Boolean(summary.fragile);
    const me = summary.players[this.mySlot] || summary.players[0];

    let isNewBest = false;
    if (me) {
      if (isFragile) {
        if (me.distance > this.records.bestFragileDistance) {
          this.records.bestFragileDistance = me.distance;
          isNewBest = true;
        }
      } else {
        if (me.distance > this.records.bestDistance) {
          this.records.bestDistance = me.distance;
          isNewBest = true;
        }
      }
      if (me.blocks > this.records.maxBlocks) {
        this.records.maxBlocks = me.blocks;
      }
      if (!isSolo) {
        const myWon = summary.winnerSlot === this.mySlot;
        if (myWon) this.records.wins += 1;
        else this.records.losses += 1;
      }
      saveRecords(this.records);
      this._renderPersonalStats();
    }

    this.el.resultBigDist.textContent = `${Math.round(me ? me.distance : 0)} m`;
    this.el.newRecordBadge.hidden = !isNewBest;

    if (isSolo) {
      this.el.resultPlayers.hidden = true;
      this.el.resRoomRow.hidden = true;
      const shattered = me && me.endReason === 'shattered';
      if (isNewBest && me && me.distance >= 10) {
        this.sound.playVictory();
        this.el.resultCrown.textContent = shattered
          ? '🏆 新記録！（💥 粉々になった）'
          : isFragile
            ? '🏆 欠けチーズ 新記録！'
            : '🏆 自己ベスト更新！';
      } else {
        this.el.resultCrown.textContent = shattered
          ? '💥 粉々になった！'
          : isFragile
            ? '🧀 捕まった（欠けチーズ）'
            : '🧀 記録';
      }
      if (shattered) {
        this.el.resultSub.textContent =
          me.blocks > 0
            ? `岩や丸太を避けて守ろう！（ブロック ${me.blocks} 回）`
            : '岩・丸太・柵への激突を避けてチーズを守り抜こう！';
      } else {
        this.el.resultSub.textContent =
          me && me.blocks > 0
            ? `追っ手ブロック ${me.blocks} 回！ナイス誘導！`
            : '障害物の裏に追っ手を誘導して距離を伸ばそう！';
      }
      return;
    }

    // Online 2-player competitive summary
    this.el.resultPlayers.hidden = false;
    const myWon = summary.winnerSlot === this.mySlot;
    const winner = summary.players[summary.winnerSlot];
    const rival = summary.players[1 - this.mySlot];

    if (myWon) {
      this.sound.playVictory();
      this.el.resultCrown.textContent = '🏆 あなたの勝ち！';
      if (rival && rival.endReason === 'shattered') {
        this.el.resultSub.textContent = 'ライバルのチーズが粉々になって勝利！';
      } else {
        const margin = Math.max(0, Math.round((me?.distance || 0) - (rival?.distance || 0)));
        this.el.resultSub.textContent =
          margin > 0
            ? `ライバルより +${margin}m 先まで逃げ切って勝利！`
            : 'ライバルより長く逃げ切って勝利！';
      }
    } else {
      const iShattered = me && me.endReason === 'shattered';
      this.el.resultCrown.textContent = iShattered
        ? `💥 粉々になった！ — ${winner ? winner.name : '相手'} の勝ち`
        : `🧀 ${winner ? winner.name : '相手'} の勝ち`;
      this.el.resultSub.textContent = iShattered
        ? '岩や体当たりで欠けすぎないようライン取りしよう！'
        : '障害物をうまく使って追っ手を転ばせよう！';
    }

    summary.players.forEach((p, idx) => {
      if (!this.el.resCards[idx]) return;
      this.el.resCards[idx].classList.toggle('winner', p.won);
      this.el.resNames[idx].textContent = p.name + (idx === this.mySlot ? ' (あなた)' : '');
      this.el.resDists[idx].textContent = `${Math.round(p.distance)} m`;
      const reasonTag = p.endReason === 'shattered' ? '💥粉々' : '🏃捕獲';
      this.el.resMetas[idx].textContent = isFragile
        ? `${reasonTag} / ブロック ${p.blocks}`
        : `ブロック ${p.blocks} / 体当たり ${p.bumps}`;
    });

    if (stats) {
      this.el.resRoomRow.hidden = false;
      this.el.resH2H.textContent = `${stats.wins[0]}勝 - ${stats.wins[1]}勝`;
      this.el.resRoomBest.textContent = `${Math.round(stats.bestDistance)} m`;
    } else {
      this.el.resRoomRow.hidden = true;
    }
  }

  _showJoystick(x, y) {
    this.el.joy.style.left = `${x}px`;
    this.el.joy.style.top = `${y}px`;
    this.el.knob.style.transform = 'translate(0px, 0px)';
    this.el.joy.hidden = false;
  }

  _updateJoystickVisual(dx, dy) {
    this.el.knob.style.transform = `translate(${dx}px, ${dy}px)`;
  }

  _hideJoystick() {
    this.joyActive = false;
    this.joyTouchId = null;
    this.joyX = 0;
    this.joyY = 0;
    if (this.el?.joy) this.el.joy.hidden = true;
  }

  _onFirstActionInMatch() {
    this.hasTouchedInMatch = true;
    this.swipeHintTimer = 0;
    this.el.swipeHint.hidden = true;
    this.el.startPrompt.hidden = true;
    if (this.currSnap && this.currSnap.ph === 'wait_input') {
      this.net.sendInput({ start: true, joyX: this.joyX, joyY: this.joyY });
    }
  }

  _setupJoystickControls() {
    const canvas = this.el.canvas;

    const onStart = (x, y, id) => {
      if (this.mode !== 'playing') return;
      if (this.currSnap && (this.currSnap.ph === 'capturing' || this.currSnap.ph === 'finished')) return;
      this.sound.unlock();
      this.joyActive = true;
      this.joyTouchId = id;
      this.joyOriginX = x;
      this.joyOriginY = y;
      this.joyX = 0;
      this.joyY = 0;
      this._showJoystick(x, y);
      this._onFirstActionInMatch();
    };

    const onMove = (x, y) => {
      if (!this.joyActive || this.mode !== 'playing') return;
      const rawDx = x - this.joyOriginX;
      const rawDy = y - this.joyOriginY;
      const dist = Math.hypot(rawDx, rawDy);
      const maxR = this.joyMaxRadius;
      const clampedDist = Math.min(dist, maxR);
      const scale = dist > 0.001 ? clampedDist / dist : 0;
      const dx = rawDx * scale;
      const dy = rawDy * scale;

      this._updateJoystickVisual(dx, dy);
      this.joyX = dx / maxR;
      this.joyY = -dy / maxR; // Up = +1 (accel), Down = -1 (brake)
    };

    const onEnd = () => {
      if (!this.joyActive) return;
      this._hideJoystick();
      this.net.sendInput({ release: true });
    };

    canvas.addEventListener('touchstart', (e) => {
      if (this.mode !== 'playing') return;
      e.preventDefault();
      if (!this.joyActive && e.changedTouches.length > 0) {
        const t = e.changedTouches[0];
        onStart(t.clientX, t.clientY, t.identifier);
      }
    }, { passive: false });

    canvas.addEventListener('touchmove', (e) => {
      if (this.mode !== 'playing') return;
      e.preventDefault();
      for (const t of e.changedTouches) {
        if (t.identifier === this.joyTouchId) {
          onMove(t.clientX, t.clientY);
          break;
        }
      }
    }, { passive: false });

    canvas.addEventListener('touchend', (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === this.joyTouchId) {
          onEnd();
          break;
        }
      }
    }, { passive: true });

    canvas.addEventListener('touchcancel', () => onEnd(), { passive: true });

    // Mouse drag fallback for desktop testing
    canvas.addEventListener('mousedown', (e) => onStart(e.clientX, e.clientY, 'mouse'));
    window.addEventListener('mousemove', (e) => {
      if (this.joyTouchId === 'mouse') onMove(e.clientX, e.clientY);
    });
    window.addEventListener('mouseup', () => {
      if (this.joyTouchId === 'mouse') onEnd();
    });

    // Keyboard support (Arrow keys / WASD / Space)
    window.addEventListener('keydown', (e) => {
      if (this.mode !== 'playing') return;
      const lower = e.key.toLowerCase();
      if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown', ' '].includes(lower)) {
        e.preventDefault();
      }
      if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'a', 'd', 'w', 's', ' '].includes(lower)) {
        this.sound.unlock();
        this.keys.add(lower);
        this._onFirstActionInMatch();
      }
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.key.toLowerCase());
    });
  }

  _buildInterpolatedState(now) {
    if (!this.currSnap) return null;
    if (!this.prevSnap || this.currSnap.ph === 'wait_input') return this.currSnap;

    let alpha;
    if (this.net.isLocalHost()) {
      // Exact Glenn Fiedler sub-frame remainder (0..1) -> zero beat stutter at 60Hz/120Hz!
      alpha = this.net.getInterpAlpha();
    } else {
      const interval = Math.min(52, Math.max(26, this.guestTickIntervalMs));
      alpha = Math.min(1.12, Math.max(0, (now - this.snapReceivedAt) / interval));
    }

    const a = this.prevSnap;
    const b = this.currSnap;

    const pOut = this._interpPlayers;
    pOut.length = b.p.length;
    for (let i = 0; i < b.p.length; i++) {
      const bp = b.p[i];
      const ap = a.p[i] || bp;
      let dst = pOut[i];
      if (!dst) {
        dst = {};
        pOut[i] = dst;
      }
      dst.s = bp.s;
      dst.x = lerp(ap.x, bp.x, alpha);
      dst.z = lerp(ap.z, bp.z, alpha);
      dst.y = Math.max(0, lerp(ap.y, bp.y, alpha));
      dst.sp = lerp(ap.sp, bp.sp, alpha);
      dst.tl = lerp(ap.tl, bp.tl, alpha);
      dst.al = bp.al;
      dst.md = bp.md;
      dst.bs = bp.bs;
      dst.st = bp.st;
      dst.vz = lerp(ap.vz, bp.vz, alpha);
      dst.jy = bp.jy;
      dst.hp = bp.hp;
      dst.sh = bp.sh;
      dst.cz = bp.cz;
    }

    // Match humans by stable ID so 100m reinforcements never cause a 1-frame index swap jump!
    const prevMap = this._prevHumanMap;
    prevMap.clear();
    for (let i = 0; i < a.h.length; i++) {
      const ah = a.h[i];
      prevMap.set(ah.id, ah);
    }

    const hOut = this._interpHumans;
    hOut.length = b.h.length;
    for (let i = 0; i < b.h.length; i++) {
      const bh = b.h[i];
      const ah = prevMap.get(bh.id) || bh;
      let dst = hOut[i];
      if (!dst) {
        dst = {};
        hOut[i] = dst;
      }
      dst.id = bh.id;
      dst.x = lerp(ah.x, bh.x, alpha);
      dst.z = lerp(ah.z, bh.z, alpha);
      dst.y = Math.max(0, lerp(ah.y, bh.y, alpha));
      dst.s = bh.s;
      dst.ya = lerp(ah.ya || 0, bh.ya || 0, alpha);
      dst.r = lerp(ah.r, bh.r, alpha);
      dst.ph = lerp(ah.ph, bh.ph, alpha);
      dst.c = bh.c;
    }

    const st = this._interpState;
    st.so = b.so;
    st.fg = b.fg;
    st.ph = b.ph;
    st.cd = b.cd;
    st.cp = b.cp;
    st.o = b.o;
    st.p = pOut;
    st.h = hOut;
    return st;
  }

  _updateHud(state, focusSlot, dt) {
    const me = state.p[this.mySlot] || state.p[0];
    const rival = state.p.length === 2 ? state.p[1 - this.mySlot] : null;
    const focus = state.p[focusSlot] || me;
    const cache = this._hudCache;

    const distText = `${Math.floor(focus.z)} m`;
    if (distText !== cache.dist) {
      cache.dist = distText;
      this.el.hudDistance.textContent = distText;
    }

    const hideRival = !(rival && !state.so);
    if (hideRival !== cache.rivalHidden) {
      cache.rivalHidden = hideRival;
      this.el.hudRival.hidden = hideRival;
    }
    if (!hideRival) {
      let rivalText;
      if (!rival.al) {
        rivalText = rival.sh
          ? `相手粉々 (${Math.floor(rival.cz)}m)`
          : `相手捕獲 (${Math.floor(rival.cz)}m)`;
      } else {
        const diff = Math.round(rival.z - me.z);
        if (diff === 0) {
          rivalText = '相手 同距離';
        } else {
          rivalText = `相手 ${diff > 0 ? '+' : ''}${diff}m`;
        }
      }
      if (rivalText !== cache.rivalText) {
        cache.rivalText = rivalText;
        this.el.hudRival.textContent = rivalText;
      }
    }

    let closestGap = 999;
    if (focus.al) {
      for (let i = 0; i < state.h.length; i++) {
        const h = state.h[i];
        if (h.s !== 'chasing' && h.s !== 'diving') continue;
        const gap = focus.z - h.z;
        if (gap > -0.5 && gap < closestGap) closestGap = gap;
      }
    }
    const danger = focus.al && closestGap < 3.0 && (state.ph === 'playing' || state.ph === 'last_spurt');
    if (danger !== cache.danger) {
      cache.danger = danger;
      this.el.dangerVignette.classList.toggle('warn', danger);
    }

    // Seamless countdown digit (zero blank gap frames between 3, 2, 1!)
    if (state.ph === 'countdown') {
      const cd = Math.max(1, state.cd || 1);
      if (cache.bannerCd !== cd) {
        cache.bannerCd = cd;
        this.el.centerBanner.textContent = String(cd);
        this.el.centerBanner.className = 'center-banner';
        this.el.centerBanner.hidden = false;
      }
    } else if (this.hudBannerTimer > 0) {
      cache.bannerCd = -1;
      this.hudBannerTimer -= dt;
      if (this.hudBannerTimer <= 0 && !this.el.centerBanner.hidden) {
        this.el.centerBanner.hidden = true;
      }
    } else if (cache.bannerCd !== 0) {
      cache.bannerCd = 0;
      if (!this.el.centerBanner.hidden) this.el.centerBanner.hidden = true;
    }

    // Solo start prompt stays visible only while waiting for first touch
    const hideStart = state.ph !== 'wait_input';
    if (hideStart !== cache.startHidden) {
      cache.startHidden = hideStart;
      this.el.startPrompt.hidden = hideStart;
    }

    // 2P joystick hint dismisses immediately on first touch or after timer
    let hideSwipe = true;
    if (!state.so && !this.hasTouchedInMatch && this.swipeHintTimer > 0 && state.ph === 'playing') {
      this.swipeHintTimer -= dt;
      hideSwipe = this.swipeHintTimer <= 0;
    }
    if (hideSwipe !== cache.swipeHidden) {
      cache.swipeHidden = hideSwipe;
      this.el.swipeHint.hidden = hideSwipe;
    }
  }

  _collectLocalInput() {
    let jx = this.joyX;
    let jy = this.joyY;
    if (!this.joyActive) {
      jx = 0;
      jy = 0;
      if (this.keys.has('arrowleft') || this.keys.has('a')) jx -= 1;
      if (this.keys.has('arrowright') || this.keys.has('d')) jx += 1;
      if (this.keys.has('arrowup') || this.keys.has('w')) jy += 1;
      if (this.keys.has('arrowdown') || this.keys.has('s')) jy -= 1;
    }
    return { joyX: jx, joyY: jy };
  }

  _loop() {
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.0005, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;

    if (this.mode === 'playing' && this.currSnap) {
      const isLocal = this.net.isLocalHost();
      const activePhase = this.currSnap.ph === 'playing' || this.currSnap.ph === 'last_spurt';
      if (isLocal) {
        // Apply local input immediately BEFORE advancing physics (0ms input lag!)
        if (activePhase) {
          this.net.sendInput(this._collectLocalInput());
        }
        this.net.advanceHost(now);
      } else if (activePhase && now - this.lastInputSend >= 30) {
        this.net.sendInput(this._collectLocalInput());
        this.lastInputSend = now;
      }
    }

    if ((this.mode === 'playing' || this.mode === 'result') && this.currSnap) {
      const interp = this.mode === 'playing' ? this._buildInterpolatedState(now) : this.currSnap;
      let focusSlot = this.mySlot >= 0 ? this.mySlot : 0;
      if (interp.p[focusSlot] && !interp.p[focusSlot].al) {
        const other = 1 - focusSlot;
        if (interp.p[other] && interp.p[other].al) {
          focusSlot = other;
        }
      }

      // Soft translucent dust puffs + diegetic crumbling warning flakes when critically chipped (hp <= 30)!
      if (this.mode === 'playing' && (interp.ph === 'playing' || interp.ph === 'last_spurt')) {
        const dtScale = dt * 60;
        for (let i = 0; i < interp.p.length; i++) {
          const pl = interp.p[i];
          if (!pl.al) continue;
          if (interp.fg && pl.hp <= 30 && Math.random() < 0.085 * dtScale) {
            this.renderer.spawnCheeseChunks(pl.x, pl.z - 0.14, pl.y + 0.24, 1, false);
          }
          if (pl.y >= 0.08) continue;
          if ((pl.md || pl.bs) && Math.random() < 0.14 * dtScale) {
            const ptCol = pl.md ? '#7c4d2b' : '#efc72c';
            this.renderer.spawnBurst(pl.x, pl.z - 0.3, 0.06, ptCol, 1, 0.45);
          } else if (Math.abs(pl.tl) > 0.34 && Math.random() < 0.12 * dtScale) {
            this.renderer.spawnBurst(pl.x, pl.z - 0.3, 0.05, '#cde8a0', 1, 0.4);
          }
        }
      }

      this.renderer.render(interp, focusSlot, dt);
      if (this.mode === 'playing') {
        this._updateHud(interp, focusSlot, dt);
      }
    } else {
      this.renderer.renderIdle(dt);
    }

    requestAnimationFrame(() => this._loop());
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new CheeseRollingApp();
});
