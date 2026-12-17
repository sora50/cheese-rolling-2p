import { HillRenderer } from './renderer.js?v=7';
import { SoundEngine } from './audio.js?v=7';
import { P2PNetworkClient } from './net.js?v=7';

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
    this.isSolo = false;
    this.roomState = null;

    this.mode = 'home'; // home | lobby | playing | result
    this.prevSnap = null;
    this.currSnap = null;
    this.snapReceivedAt = 0;
    this.hudBannerTimer = 0;
    this.swipeHintTimer = 0;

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
      hudRival: $('hud-rival'),
      hudPhasePill: $('hud-phase-pill'),
      spectateBanner: $('spectate-banner'),
      spectateText: $('spectate-text'),
      dangerVignette: $('danger-vignette'),
      centerBanner: $('center-banner'),
      swipeHint: $('swipe-hint'),
      joy: $('joy'),
      knob: $('knob'),
      resultCrown: $('result-crown'),
      resultBigDist: $('result-big-dist'),
      resultSub: $('result-sub'),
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

    this.el.btnCreate.addEventListener('click', () => {
      this.sound.unlock();
      this._saveName();
      this._hideHomeError();
      this._setConnectingState(true, 'ルーム作成中...');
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
      this._setConnectingState(true, `接続中 (${code})...`);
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
    this.el.btnCreate.textContent = busy ? `⏳ ${label}` : '🧀 2人対戦ルームを作る';
  }

  _saveName() {
    this.records.name = this.el.inputName.value.trim().slice(0, 12);
    saveRecords(this.records);
  }

  _renderPersonalStats() {
    this.el.statBest.textContent = `${Math.round(this.records.bestDistance)} m`;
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
      this.renderer.resetTrails();
      this.swipeHintTimer = 3.8;
      this.el.screenResult.hidden = true;
      this.el.spectateBanner.hidden = true;
      this.el.hudPhasePill.hidden = true;
      this.el.dangerVignette.classList.remove('warn');
      this._setScreen('playing');
      this._showCenterBanner('3', false, 0.8);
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
      this.el.roomBest.textContent = `${Math.round(state.stats.bestDistance)} m`;
    } else {
      this.el.roomStatsBar.hidden = true;
    }

    if (this.mySlot >= 0 && state.players[this.mySlot]) {
      this.isReady = state.players[this.mySlot].ready;
    }

    this.el.btnReady.disabled = !bothConnected;
    this.el.lobbyHint.textContent = bothConnected
      ? '2人とも「準備OK！」を押すとスタートします'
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
        this._showCenterBanner(String(ev.count), false, 0.8);
        this.sound.playCountdown(ev.count);
      } else if (ev.type === 'go') {
        this._showCenterBanner('GO!!', false, 0.7);
        this.sound.playGo();
        this.sound.startBgm(false);
      } else if (ev.type === 'humans_released') {
        const focus = snap.p[this.mySlot] || snap.p[0];
        this.renderer.spawnPopup('追っ手スタート!!', focus.x, focus.z + 2.5, '#ffd23f', 1.05);
      } else if (ev.type === 'chaser_added') {
        const focus = snap.p[this.mySlot] || snap.p[0];
        this.renderer.spawnPopup(`${ev.milestone}m! 追っ手+1人`, focus.x, focus.z + 4, '#ffd23f', 1.1);
      } else if (ev.type === 'cheese_hit') {
        this.renderer.spawnBurst(ev.x, ev.z, 0.4, '#cbd5e1', 10, 1.8);
        if (ev.slot === this.mySlot) {
          this.renderer.triggerShake(8, 0.22);
          this.sound.playRockHit();
        }
      } else if (ev.type === 'cheese_bounce') {
        this.renderer.spawnBurst(ev.x, ev.z, 0.45, '#fef08a', 10, 1.8);
        if (ev.slot === this.mySlot) {
          this.sound.playHayBounce();
        }
      } else if (ev.type === 'cheese_bush') {
        this.renderer.spawnBurst(ev.x, ev.z, 0.4, '#efc72c', 9, 1.4);
        if (ev.slot === this.mySlot) {
          this.sound.playMud();
        }
      } else if (ev.type === 'cheese_mud') {
        this.renderer.spawnBurst(ev.x, ev.z, 0.15, '#7c4d2b', 12, 1.4);
        if (ev.slot === this.mySlot) {
          this.sound.playMud();
        }
      } else if (ev.type === 'cheese_bump') {
        this.renderer.spawnBurst(ev.x, ev.z, 0.4, '#ffd23f', 12, 2.0);
        this.renderer.triggerShake(6, 0.16);
        this.renderer.spawnPopup('ドンッ!', ev.x, ev.z, '#fb923c', 1.05);
        this.sound.playCheeseBump();
      } else if (ev.type === 'human_crash') {
        this.renderer.spawnBurst(ev.x, ev.z, 0.65, '#ffffff', 10, 2.0);
        if (ev.blockerSlot === this.mySlot) {
          this.renderer.spawnPopup('BLOCK!', ev.x, ev.z, '#4ade80', 1.1);
          this.sound.playHumanBlock();
        }
      } else if (ev.type === 'human_domino') {
        this.renderer.spawnBurst(ev.x, ev.z, 0.75, '#ffd23f', 12, 2.2);
        if (ev.blockerSlot === this.mySlot) {
          this.renderer.triggerShake(5, 0.14);
          this.renderer.spawnPopup('DOMINO!!', ev.x, ev.z, '#ffd23f', 1.18);
          this.sound.playHumanBlock();
        }
      } else if (ev.type === 'player_caught') {
        this.renderer.triggerShake(11, 0.3);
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

    this.el.resultBigDist.textContent = `${Math.round(me ? me.distance : 0)} m`;
    this.el.newRecordBadge.hidden = !isNewBest;

    if (myWon) {
      this.sound.playVictory();
      this.el.resultCrown.textContent = '🏆 あなたの勝ち！';
      this.el.resultSub.textContent = '最後まで見事に逃げ切った！';
    } else {
      this.el.resultCrown.textContent = `🧀 ${winner.name} の勝ち`;
      this.el.resultSub.textContent = '障害物をうまく使って追っ手を転ばせよう！';
    }

    summary.players.forEach((p, idx) => {
      this.el.resCards[idx].classList.toggle('winner', p.won);
      this.el.resNames[idx].textContent = p.name + (idx === this.mySlot ? ' (あなた)' : '');
      this.el.resDists[idx].textContent = `${Math.round(p.distance)} m`;
      this.el.resMetas[idx].textContent = `ブロック ${p.blocks} / 体当たり ${p.bumps}`;
    });

    if (stats && !this.isSolo) {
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

  _setupJoystickControls() {
    const canvas = this.el.canvas;

    const onStart = (x, y, id) => {
      if (this.mode !== 'playing') return;
      this.sound.unlock();
      this.joyActive = true;
      this.joyTouchId = id;
      this.joyOriginX = x;
      this.joyOriginY = y;
      this.joyX = 0;
      this.joyY = 0;
      this._showJoystick(x, y);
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

    // Keyboard support (Arrow keys / WASD)
    window.addEventListener('keydown', (e) => {
      if (this.mode !== 'playing') return;
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault();
      }
      this.keys.add(e.key.toLowerCase());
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

    this.el.hudDistance.textContent = `${Math.floor(focus.z)} m`;

    if (rival) {
      if (!rival.al) {
        this.el.hudRival.textContent = `相手捕獲 (${Math.floor(rival.cz)}m)`;
      } else {
        const diff = rival.z - me.z;
        const sign = diff >= 0 ? '+' : '';
        this.el.hudRival.textContent = `相手 ${sign}${Math.round(diff)}m`;
      }
    }

    let closestGap = 999;
    if (focus.al) {
      for (const h of state.h) {
        if (h.s !== 'chasing' && h.s !== 'diving') continue;
        const gap = focus.z - h.z;
        if (gap > -0.5 && gap < closestGap) closestGap = gap;
      }
    }
    const danger = focus.al && closestGap < 3.0 && state.ph !== 'countdown';
    this.el.dangerVignette.classList.toggle('warn', danger);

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

    // Stream joystick or keyboard axes at ~30Hz
    if (this.mode === 'playing' && now - this.lastInputSend >= 30) {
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

      this.net.sendInput({ joyX: jx, joyY: jy });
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
          if (pl.al && pl.y < 0.08 && Math.random() < 0.28) {
            const ptCol = pl.md ? '#7c4d2b' : pl.bs ? '#efc72c' : '#cde8a0';
            this.renderer.spawnBurst(pl.x, pl.z - 0.3, 0.05, ptCol, 1, 0.45);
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
