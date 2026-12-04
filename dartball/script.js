(() => {
  'use strict';

  const APP = window.DARTBALL_APP || {};
  const API = '/cloud-storage.php';
  const AUDIO_URLS = Object.freeze({
    'crowd-base-sound-1.mp3': 'https://raw.githubusercontent.com/Chruste/DartPortal/refs/heads/main/dartball/mp3/crowd-base-sound-1.mp3',
    'crowd-base-sound-2.mp3': 'https://raw.githubusercontent.com/Chruste/DartPortal/refs/heads/main/dartball/mp3/crowd-base-sound-2.mp3',
    'crowd-base-sound-3.mp3': 'https://raw.githubusercontent.com/Chruste/DartPortal/refs/heads/main/dartball/mp3/crowd-base-sound-3.mp3',
    'crowd-base-sound-4.mp3': 'https://raw.githubusercontent.com/Chruste/DartPortal/refs/heads/main/dartball/mp3/crowd-base-sound-4.mp3',
    'crowd-base-sound-5.mp3': 'https://raw.githubusercontent.com/Chruste/DartPortal/refs/heads/main/dartball/mp3/crowd-base-sound-5.mp3',
    'crowd-base-sound-6.mp3': 'https://raw.githubusercontent.com/Chruste/DartPortal/refs/heads/main/dartball/mp3/crowd-base-sound-6.mp3',
    'crowd-cheering-long.mp3': 'https://raw.githubusercontent.com/Chruste/DartPortal/refs/heads/main/dartball/mp3/crowd-cheering-long.mp3',
    'crowd-cheering-short.mp3': 'https://raw.githubusercontent.com/Chruste/DartPortal/refs/heads/main/dartball/mp3/crowd-cheering-short.mp3',
    'crowd-cheering-tackle-1.mp3': 'https://raw.githubusercontent.com/Chruste/DartPortal/refs/heads/main/dartball/mp3/crowd-cheering-tackle-1.mp3',
    'crowd-cheering-tackle-2.mp3': 'https://raw.githubusercontent.com/Chruste/DartPortal/refs/heads/main/dartball/mp3/crowd-cheering-tackle-2.mp3',
    'crowd-cheering-tackle-3.mp3': 'https://raw.githubusercontent.com/Chruste/DartPortal/refs/heads/main/dartball/mp3/crowd-cheering-tackle-3.mp3',
    'referee-whistle-blow-long.mp3': 'https://raw.githubusercontent.com/Chruste/DartPortal/refs/heads/main/dartball/mp3/referee-whistle-blow-long.mp3',
    'referee-whistle-blow-short.mp3': 'https://raw.githubusercontent.com/Chruste/DartPortal/refs/heads/main/dartball/mp3/referee-whistle-blow-short.mp3',
    'soccer-kick.mp3': 'https://raw.githubusercontent.com/Chruste/DartPortal/refs/heads/main/dartball/mp3/soccer-kick.mp3',
  });
  const HALF_MS = 4 * 60 * 1000 + 30 * 1000;
  const MAX_TIME_MS = 99 * 60 * 1000 + 59 * 1000;
  const THROW_GRACE_MS = 2000;
  const STORAGE_KEY = 'dartball:local-state';
  const TEAM = { ORANGE: 'orange', BLUE: 'blue' };
  let scoliaSocket = null;
  let lastScoliaDetection = '';
  const $ = id => document.getElementById(id);
  let state;
  let undoStack = [];
  let timerHandle = null;
  let audioContext = null;
  let pendingPeriodWhistle = false;
  let pendingGoalWhistle = false;
  let persistQueue = Promise.resolve();
  let savedGames = [];
  let activeSaveId = null;
  let storageEnabled = false;
  let archived = false;
  const DARTBOARD_ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
  const SVG_NS = 'http://www.w3.org/2000/svg';

  function initialState() {
    return {
      gameType: 'dartball', half: 1, status: 'ready', halfStartedAt: null,
      halfStartTimes: { 1: null, 2: null },
      timeRemainingMs: HALF_MS, timeout: false, periodEndSignaled: false, lastTakeoutAt: 0,
      scores: { orange: 0, blue: 0 }, activeTeam: TEAM.ORANGE,
      possession: null, ballField: 'bull', ballPosition: 'bull', ballCoordinates: null, dartInTurn: 0, awaitingTakeout: false,
      history: [], eventNo: 0,
    };
  }

  function cleanState(raw) {
    const base = initialState();
    if (!raw || typeof raw !== 'object') return base;
    const half = Number(raw.half);
    const team = raw.activeTeam === TEAM.BLUE ? TEAM.BLUE : TEAM.ORANGE;
    const ball = raw.ballField;
    const normalizedBallField = ball === 'bull' || (Number.isInteger(Number(ball)) && Number(ball) >= 1 && Number(ball) <= 20)
      ? (ball === 'bull' ? 'bull' : Number(ball))
      : 'bull';
    const rawBallPosition = typeof raw.ballPosition === 'string' && /^(?:bull|25|[sSDT](?:20|1[0-9]|[1-9]))$/.test(raw.ballPosition)
      ? raw.ballPosition
      : null;
    const ballPosition = normalizedBallField === 'bull'
      ? (rawBallPosition === '25' ? '25' : 'bull')
      : rawBallPosition && Number(rawBallPosition.slice(1)) === normalizedBallField
        ? rawBallPosition
        : `S${normalizedBallField}`;
    const coordinates = Array.isArray(raw.ballCoordinates) && raw.ballCoordinates.length >= 2
      && raw.ballCoordinates.slice(0, 2).every(value => Number.isFinite(Number(value)) && Math.abs(Number(value)) <= 250)
      ? raw.ballCoordinates.slice(0, 2).map(Number)
      : null;
    return {
      ...base, ...raw,
      half: half === 2 ? 2 : 1,
      status: ['ready', 'playing', 'half-time', 'finished'].includes(raw.status) ? raw.status : 'ready',
      halfStartedAt: typeof raw.halfStartedAt === 'string' ? raw.halfStartedAt : null,
      timeRemainingMs: Math.max(0, Math.min(MAX_TIME_MS, Number.isFinite(Number(raw.timeRemainingMs)) ? Number(raw.timeRemainingMs) : HALF_MS)),
      timeout: Boolean(raw.timeout),
      periodEndSignaled: Boolean(raw.periodEndSignaled),
      lastTakeoutAt: Math.max(0, Number(raw.lastTakeoutAt) || 0),
      halfStartTimes: {
        1: typeof raw.halfStartTimes?.[1] === 'string' ? raw.halfStartTimes[1] : null,
        2: typeof raw.halfStartTimes?.[2] === 'string' ? raw.halfStartTimes[2] : null,
      },
      scores: { orange: Math.max(0, Number(raw.scores?.orange) || 0), blue: Math.max(0, Number(raw.scores?.blue) || 0) },
      activeTeam: team,
      possession: raw.possession === TEAM.ORANGE || raw.possession === TEAM.BLUE ? raw.possession : null,
      ballField: normalizedBallField,
      ballPosition,
      ballCoordinates: coordinates,
      dartInTurn: Math.min(3, Math.max(0, Number(raw.dartInTurn) || 0)),
      awaitingTakeout: Boolean(raw.awaitingTakeout),
      history: Array.isArray(raw.history) ? raw.history.filter(item => item && typeof item.text === 'string').slice(-200) : [],
      eventNo: Math.max(0, Number(raw.eventNo) || 0),
    };
  }

  function goalFor(team) {
    // End switch: Orange attacks D6 / Blue attacks D11 in the first half.
    if (state.half === 1) return team === TEAM.ORANGE ? 6 : 11;
    return team === TEAM.ORANGE ? 11 : 6;
  }
  function teamName(team) { return team === TEAM.ORANGE ? 'Team Orange' : 'Team Blau'; }
  function fieldName(field) { return field === 'bull' ? 'Mittelkreis' : String(field); }
  function ballPositionName() { return state.ballPosition === '25' ? '25 (Single Bull)' : state.ballPosition === 'bull' ? 'Bull (50)' : state.ballPosition; }
  function goalName(field) { return `Doppel ${field}`; }
  function possessionText() {
    if (!state.possession) return `Ball liegt auf ${ballPositionName()}`;
    return `Ballbesitz ${teamName(state.possession)} auf ${ballPositionName()}`;
  }
  function targetLabel(team) {
    if (state.possession !== team) return state.ballField === 'bull' ? 'Mittelkreis' : fieldName(state.ballField);
    return goalName(goalFor(team));
  }
  function targetHitCodes() {
    if (state.possession === state.activeTeam) return [`D${goalFor(state.activeTeam)}`];
    if (state.ballField === 'bull') return ['25', 'Bull'];
    return [`s${state.ballField}`, `S${state.ballField}`, `D${state.ballField}`, `T${state.ballField}`];
  }

  function parseHit(raw) {
    const original = String(raw ?? '').trim().replace(/\s+/g, '');
    const value = original.toUpperCase();
    if (!value || ['MISS', 'M', '0', 'NONE'].includes(value)) return { kind: 'miss', label: 'Fehlwurf' };
    if (['BULL', 'DBULL', 'BULLSEYE', '50'].includes(value)) return { kind: 'bull', field: 'bull', label: 'Bull', position: 'Bull' };
    if (['25', 'SBULL', 'S25', 'SINGLEBULL'].includes(value)) return { kind: 'bull', field: 'bull', label: 'Single Bull', position: '25' };
    const match = original.match(/^([sSDT]?)(20|1[0-9]|[1-9])$/);
    if (!match) return null;
    const multiplier = match[1] || 'S';
    return { kind: 'number', field: Number(match[2]), multiplier: multiplier.toUpperCase(), label: `${multiplier}${match[2]}` };
  }

  function snapshot() {
    undoStack.push(JSON.stringify(state));
    if (undoStack.length > 100) undoStack.shift();
  }

  function addHistory(text, type = 'event', team = null) {
    state.eventNo += 1;
    const entryTeam = team || state.activeTeam;
    state.history.unshift({ no: state.eventNo, text, type, team: entryTeam, at: new Date().toISOString() });
    state.history = state.history.slice(0, 200);
  }

  function remainingMs() {
    if (state.status === 'half-time' || state.status === 'finished') return 0;
    if (state.status !== 'playing' || state.timeout || !state.halfStartedAt) return state.timeRemainingMs;
    const started = Date.parse(state.halfStartedAt);
    if (!Number.isFinite(started)) return state.timeRemainingMs;
    return state.timeRemainingMs - (Date.now() - started);
  }

  function secondsLeft() { return Math.ceil(remainingMs() / 1000); }

  function checkpointClock() {
    if (state.status === 'playing' && !state.timeout && state.halfStartedAt) {
      state.timeRemainingMs = remainingMs();
      state.halfStartedAt = new Date().toISOString();
      state.halfStartTimes[state.half] = state.halfStartedAt;
    }
  }

  function unlockAudio() {
    try {
      if (!audioContext) {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) return;
        audioContext = new AudioContextClass();
      }
      if (audioContext.state === 'running') {
        if (pendingPeriodWhistle) playGeneratedWhistle([0.5, 0.5, 1], 'period');
        if (pendingGoalWhistle) playGeneratedWhistle([0.5], 'goal');
        return;
      }
      audioContext.resume().then(() => {
        if (audioContext.state === 'running' && pendingPeriodWhistle) playGeneratedWhistle([0.5, 0.5, 1], 'period');
        if (audioContext.state === 'running' && pendingGoalWhistle) playGeneratedWhistle([0.5], 'goal');
      }).catch(() => { /* audio is optional; the game must continue */ });
    } catch (_) { /* Web Audio may be unavailable or disabled */ }
  }

  function playGeneratedWhistle(durations, type) {
    if (!audioContext || audioContext.state !== 'running') {
      if (type === 'period') pendingPeriodWhistle = true;
      else pendingGoalWhistle = true;
      return;
    }
    if (type === 'period') pendingPeriodWhistle = false;
    else pendingGoalWhistle = false;
    try {
      const startAt = audioContext.currentTime + 0.02;
      const whistleGap = 0.5;
      const totalDuration = durations.reduce((total, duration) => total + duration, 0) + whistleGap * (durations.length - 1);
      const masterGain = audioContext.createGain();
      const voices = [
        { frequency: 4000, volume: 0.72 },
        { frequency: 3500, volume: 0.24 },
        { frequency: 3000, volume: 0.18 },
      ].map(({ frequency, volume }) => {
        const oscillator = audioContext.createOscillator();
        const gain = audioContext.createGain();
        oscillator.type = 'triangle';
        oscillator.frequency.setValueAtTime(frequency, startAt);
        gain.gain.setValueAtTime(0.0001, startAt);
        oscillator.connect(gain);
        gain.connect(masterGain);
        return { oscillator, gain, volume };
      });
      masterGain.gain.setValueAtTime(0.72, startAt);
      masterGain.connect(audioContext.destination);

      let whistleStart = startAt;
      for (const duration of durations) {
        const whistleEnd = whistleStart + duration;
        const attackEnd = whistleStart + 0.012;
        const releaseStart = whistleEnd - 0.035;
        for (const { gain, volume } of voices) {
          gain.gain.setValueAtTime(0.0001, whistleStart);
          gain.gain.exponentialRampToValueAtTime(volume, attackEnd);
          for (let pulseAt = whistleStart + 0.045; pulseAt < releaseStart; pulseAt += 1 / 22) {
            gain.gain.setValueAtTime(volume * 0.22, pulseAt);
            gain.gain.linearRampToValueAtTime(volume, pulseAt + 0.018);
          }
          gain.gain.setValueAtTime(volume, releaseStart);
          gain.gain.exponentialRampToValueAtTime(0.0001, whistleEnd);
        }
        whistleStart = whistleEnd + whistleGap;
      }

      for (const { oscillator } of voices) {
        oscillator.start(startAt);
        oscillator.stop(startAt + totalDuration + 0.02);
      }
    } catch (_) { /* sound failure must not interrupt the match */ }
  }

  function playMp3(file, onFailure, onEnded = () => {}) {
    let completed = false;
    const fail = () => {
      if (completed) return;
      completed = true;
      onFailure();
    };
    try {
      const audioUrl = AUDIO_URLS[file];
      if (!audioUrl) {
        fail();
        return;
      }
      const audio = new Audio(audioUrl);
      audio.preload = 'auto';
      audio.addEventListener('ended', () => {
        if (completed) return;
        completed = true;
        onEnded();
      }, { once: true });
      audio.addEventListener('error', fail, { once: true });
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') playPromise.catch(fail);
    } catch (_) {
      fail();
    }
  }

  function playPeriodWhistle(index = 0) {
    const parts = [
      { file: 'referee-whistle-blow-short.mp3', duration: 0.5 },
      { file: 'referee-whistle-blow-short.mp3', duration: 0.5 },
      { file: 'referee-whistle-blow-long.mp3', duration: 1 },
    ];
    if (index === 0) playLongCrowdCheering();
    if (index >= parts.length) return;
    const part = parts[index];
    const next = () => window.setTimeout(() => playPeriodWhistle(index + 1), 500);
    playMp3(part.file, () => {
      playGeneratedWhistle([part.duration], 'period');
      next();
    }, next);
  }

  function playGoalWhistle() {
    playMp3('referee-whistle-blow-short.mp3', () => playGeneratedWhistle([0.5], 'goal'));
  }

  function playKickSound() {
    playMp3('soccer-kick.mp3', () => {});
  }

  function playRandomTackleSound() {
    const tackleSounds = [
      'crowd-cheering-tackle-1.mp3',
      'crowd-cheering-tackle-2.mp3',
      'crowd-cheering-tackle-3.mp3',
    ];
    const selectedSound = tackleSounds[Math.floor(Math.random() * tackleSounds.length)];
    playMp3(selectedSound, () => {});
  }

  function playRandomBaseCrowdSound() {
    const baseSounds = [
      'crowd-base-sound-1.mp3',
      'crowd-base-sound-2.mp3',
      'crowd-base-sound-3.mp3',
      'crowd-base-sound-4.mp3',
      'crowd-base-sound-5.mp3',
      'crowd-base-sound-6.mp3',
    ];
    const selectedSound = baseSounds[Math.floor(Math.random() * baseSounds.length)];
    playMp3(selectedSound, () => {});
  }

  function playCrowdCheering() {
    playMp3('crowd-cheering-short.mp3', () => {});
  }

  function playLongCrowdCheering() {
    playMp3('crowd-cheering-long.mp3', () => {});
  }

  function endHalf() {
    if (state.status !== 'playing') return;
    state.status = state.half === 1 ? 'half-time' : 'finished';
    if (!state.periodEndSignaled) playPeriodWhistle();
    state.periodEndSignaled = true;
    state.awaitingTakeout = false;
    state.timeout = false;
    state.timeRemainingMs = 0;
    state.halfStartedAt = null;
    state.dartInTurn = 0;
    state.possession = null;
    state.ballField = 'bull';
    state.ballPosition = 'bull';
    state.ballCoordinates = null;
    addHistory(state.half === 1 ? 'Halbzeit. Seitenwechsel, es geht am Mittelkreis weiter.' : 'Spielende. Die zweite Halbzeit ist abgelaufen.', 'period');
    setStatus(state.half === 1 ? 'Halbzeit beendet. Nach dem Seitenwechsel die zweite Halbzeit starten.' : 'Spiel beendet.');
    render();
    void persist('half_end');
  }

  function updateClock() {
    if (state.status === 'playing' && !state.timeout) {
      const remainingTimeMs = remainingMs();
      if (remainingTimeMs <= 0 && !state.periodEndSignaled) {
        state.periodEndSignaled = true;
        playPeriodWhistle();
        addHistory('Die reguläre Spielzeit ist abgelaufen. Scolia-Nachmeldungen werden noch 2 Sekunden angenommen.', 'period');
        void persist('period_expired');
      }
      if (remainingTimeMs <= -THROW_GRACE_MS) endHalf();
    }
    const remaining = Math.max(0, secondsLeft());
    const minutes = Math.floor(remaining / 60).toString().padStart(2, '0');
    const seconds = (remaining % 60).toString().padStart(2, '0');
    const clock = $('clock');
    clock.textContent = `${minutes}:${seconds}`;
    clock.classList.toggle('clock-expired', state.status === 'finished');
    const warning = state.status === 'playing' && remaining <= 30;
    clock.classList.toggle('clock-warning', warning);
    if (warning) clock.style.setProperty('--clock-blink-duration', `${Math.max(0.18, remaining / 30 * 1.2)}s`);
    else clock.style.removeProperty('--clock-blink-duration');
  }

  function render() {
    buildDartboard();
    $('orangeScore').textContent = String(state.scores.orange);
    $('blueScore').textContent = String(state.scores.blue);
    $('orangeScorePanel').classList.toggle('team-active', state.activeTeam === TEAM.ORANGE);
    $('blueScorePanel').classList.toggle('team-active', state.activeTeam === TEAM.BLUE);
    $('halfLabel').textContent = state.half === 1 ? 'Halbzeit 1' : 'Halbzeit 2';
    renderRemainingDarts();
    $('possessionBanner').textContent = possessionText();
    $('possessionBanner').classList.toggle('orange', state.possession === TEAM.ORANGE);
    $('possessionBanner').classList.toggle('blue', state.possession === TEAM.BLUE);
    $('matchStatus').textContent = state.timeout ? 'TIMEOUT · Uhr angehalten' : state.status === 'ready' ? 'Anstoß: Mittelkreis' : state.status === 'playing' ? 'Spiel läuft' : state.status === 'half-time' ? 'Halbzeitpause · Seitenwechsel' : 'Spiel beendet';
    const ticker = $('eventTicker');
    ticker.replaceChildren();
    if (!state.history.length) {
      const empty = document.createElement('li'); empty.className = 'ticker-empty'; empty.textContent = 'Der Spielverlauf erscheint hier.'; ticker.appendChild(empty);
    } else {
      state.history.forEach(entry => {
        const row = document.createElement('li');
        const entryTeam = entry.team || (typeof entry.playerIndex === 'number' ? (entry.playerIndex === 0 ? TEAM.ORANGE : TEAM.BLUE) : null);
        if (entryTeam === TEAM.ORANGE) row.classList.add('team-orange-event');
        if (entryTeam === TEAM.BLUE) row.classList.add('team-blue-event');
        if (entry.type === 'goal') row.classList.add(entryTeam === TEAM.ORANGE ? 'goal-orange' : 'goal-blue');
        const text = document.createElement('span'); text.textContent = entry.text; row.appendChild(text);
        const time = document.createElement('span'); time.className = 'event-time';
        const date = new Date(entry.at); time.textContent = Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' }); row.appendChild(time);
        ticker.appendChild(row);
      });
    }
    $('startNextHalfBtn').hidden = state.status !== 'half-time';
    $('timeoutBtn').disabled = archived || state.status !== 'playing';
    $('timeoutBtn').textContent = state.timeout ? 'Timeout beenden' : 'Timeout';
    document.querySelectorAll('[data-time-adjust]').forEach(button => { button.disabled = archived || !['playing', 'ready'].includes(state.status); });
    $('applyTimeAdjustBtn').disabled = archived || !['playing', 'ready'].includes(state.status);
    const throwsDisabled = archived || state.timeout || state.awaitingTakeout || state.status === 'half-time' || state.status === 'finished';
    document.querySelectorAll('.dartboard-svg [data-hit]').forEach(field => {
      field.classList.toggle('is-disabled', throwsDisabled);
      field.setAttribute('aria-disabled', String(throwsDisabled));
      field.setAttribute('tabindex', throwsDisabled ? '-1' : '0');
    });
    const missDisabled = throwsDisabled;
    const undoDisabled = archived || undoStack.length === 0;
    $('resetBtn').disabled = archived;
    updateClock();
  }

  function renderRemainingDarts() {
    const dartsRemaining = state.awaitingTakeout ? 0 : Math.max(0, 3 - state.dartInTurn);
    const teamBySide = state.half === 1
      ? { left: TEAM.BLUE, right: TEAM.ORANGE }
      : { left: TEAM.ORANGE, right: TEAM.BLUE };
    document.querySelectorAll('[data-darts-quadrant]').forEach(container => {
      const side = container.getAttribute('data-darts-quadrant');
      const team = teamBySide[side];
      container.classList.toggle('team-orange', team === TEAM.ORANGE);
      container.classList.toggle('team-blue', team === TEAM.BLUE);
      container.classList.toggle('team-active', team === state.activeTeam);
    });
    document.querySelectorAll('[data-darts-indicator]').forEach(container => {
      const side = container.getAttribute('data-darts-indicator');
      const team = teamBySide[side];
      container.replaceChildren();
      const count = team === state.activeTeam ? dartsRemaining : 0;
      const dartWidth = 32;
      const outerGap = dartWidth / 4;
      for (let index = 0; index < count; index += 1) {
        const x = side === 'left'
          ? outerGap + index * (dartWidth + 8)
          : 500 - outerGap - dartWidth - index * (dartWidth + 8);
        const dart = svgElement('image', { x, y: outerGap, width: dartWidth, height: dartWidth, href: 'img/dart-symbol.png', class: 'board-quadrant-dart', preserveAspectRatio: 'xMidYMid meet' });
        dart.setAttribute('aria-hidden', 'true');
        container.appendChild(dart);
      }
      container.setAttribute('aria-label', `${count} verbleibende Darts für ${teamName(team)}`);
    });
    document.querySelectorAll('[data-goal-display]').forEach(label => {
      const side = label.getAttribute('data-goal-display');
      label.textContent = targetLabel(teamBySide[side]);
    });
  }

  function setStatus(message, error = false) {
    const status = $('actionStatus');
    if (!status) return;
    status.textContent = message;
    status.style.color = error ? '#ff8989' : '';
  }

  function startClockIfNeeded() {
    if (state.status === 'ready') {
      state.status = 'playing';
      state.timeRemainingMs = state.timeRemainingMs ?? HALF_MS;
      state.periodEndSignaled = false;
      state.halfStartedAt = new Date().toISOString();
      state.halfStartTimes[state.half] = state.halfStartedAt;
      addHistory(`${teamName(state.activeTeam)} nimmt am Mittelkreis den Ball auf. Die Uhr läuft.`, 'period');
      setStatus('Die Halbzeit läuft.');
    }
  }

  function processThrow(raw, eventMeta = {}) {
    if (archived || state.timeout || state.awaitingTakeout || ['half-time', 'finished'].includes(state.status)) return false;
    const hit = parseHit(raw);
    if (!hit) { setStatus('Ungültiger Wurf. Beispiele: S20, D6, T19, Bull, 25 oder Miss.', true); $('throwInput').focus(); return false; }
    if (state.status === 'playing' && remainingMs() <= -THROW_GRACE_MS) { endHalf(); return false; }
    const isScoliaGraceHit = eventMeta.source === 'scolia_ws' && state.status === 'playing' && remainingMs() <= 0;
    snapshot();
    const team = state.activeTeam;
    const manualThrow = eventMeta.source !== 'scolia_ws';
    const normalizedSector = hit.kind === 'miss' ? 'Miss' : hit.label;
    const dart = state.dartInTurn + 1;
    const isFirstDartOfHalf = state.status === 'ready' && state.dartInTurn === 0;
    const previousBallField = state.ballField;
    let eventText = `${teamName(team)} · Dart ${dart}: ${hit.label}.`;

    let possessionTaken = false;
    if (hit.kind !== 'miss') {
      if (!state.possession) {
        const matchesBall = state.ballField === 'bull' ? hit.kind === 'bull' : hit.kind === 'number' && hit.field === state.ballField;
        if (matchesBall) {
          if (hit.kind === 'number') state.ballPosition = hit.label;
          if (hit.kind === 'bull') state.ballPosition = hit.position === '25' ? '25' : 'bull';
          state.ballCoordinates = eventMeta.coordinates || null;
          state.possession = team;
          possessionTaken = true;
          startClockIfNeeded();
          eventText += ` Ballbesitz ${teamName(team)} auf ${ballPositionName()}.`;
        } else {
          eventText += ` Ball bleibt auf ${ballPositionName()}.`;
        }
      } else if (state.possession !== team) {
        const takesBall = state.ballField === 'bull' ? hit.kind === 'bull' : hit.kind === 'number' && hit.field === state.ballField;
        if (takesBall) {
          if (hit.kind === 'number') state.ballPosition = hit.label;
          if (hit.kind === 'bull') state.ballPosition = hit.position === '25' ? '25' : 'bull';
          state.ballCoordinates = eventMeta.coordinates || null;
          state.possession = team;
          possessionTaken = true;
          eventText += ` ${teamName(team)} erobert den Ball auf ${ballPositionName()}.`;
        } else {
          eventText += ` Ballbesitz bleibt bei ${teamName(state.possession)} auf ${ballPositionName()}.`;
        }
      } else {
        const goal = goalFor(team);
        const opposingGoal = goalFor(team === TEAM.ORANGE ? TEAM.BLUE : TEAM.ORANGE);
        if (hit.kind === 'number' && hit.multiplier === 'D' && (hit.field === goal || hit.field === opposingGoal)) {
          const ownGoal = hit.field === opposingGoal;
          const scorer = ownGoal ? (team === TEAM.ORANGE ? TEAM.BLUE : TEAM.ORANGE) : team;
          state.scores[scorer] += 1;
          eventText += ` ${ownGoal ? 'Eigentor!' : 'TOR!'} Punkt für ${teamName(scorer)}.`;
          addHistory(eventText, 'goal', scorer);
          playKickSound();
          playGoalWhistle();
          playCrowdCheering();
          state.possession = null;
          state.ballField = 'bull';
          state.ballPosition = 'bull';
          state.ballCoordinates = null;
          setStatus(`${ownGoal ? 'Eigentor' : 'Tor'} für ${teamName(scorer)}! Ball zurück am Mittelkreis.`);
          advanceDart(manualThrow);
          if (state.status === 'ready') startClockIfNeeded();
          render();
          void persist('goal', { ...eventMeta, sectorResult: eventMeta.sectorResult || normalizedSector });
          return true;
        }
        state.ballField = hit.kind === 'bull' ? 'bull' : hit.field;
        state.ballPosition = hit.kind === 'bull' ? (hit.position === '25' ? '25' : 'bull') : hit.label;
        state.ballCoordinates = eventMeta.coordinates || null;
        eventText += ` Ball liegt jetzt auf ${hit.kind === 'bull' && hit.position === '25' ? '25 (Single Bull)' : ballPositionName()}; ${teamName(team)} bleibt im Ballbesitz.`;
      }
    } else {
      eventText += ' Kein Treffer; Ballbesitz unverändert.';
    }

    if (isScoliaGraceHit) {
      playGoalWhistle();
      playCrowdCheering();
    }
    if (isFirstDartOfHalf) playRandomBaseCrowdSound();
    if (possessionTaken) playRandomTackleSound();
    if (state.ballField !== previousBallField) playKickSound();
    addHistory(eventText);
    if (state.status === 'ready' && state.possession === team) startClockIfNeeded();
    if (remainingMs() <= -THROW_GRACE_MS && state.status === 'playing') { endHalf(); return; }
    advanceDart(manualThrow);
    setStatus(state.possession === team ? `${teamName(team)} ist am Ball.` : state.possession ? `Ballbesitz ${teamName(state.possession)}.` : `Ball liegt auf ${ballPositionName()}.`);
    render();
    void persist('throw', { ...eventMeta, sectorResult: eventMeta.sectorResult || normalizedSector });
    return true;
  }

  function hasLiveScoliaOnlineGame() {
    return Boolean(storageEnabled && activeSaveId && scoliaSocket && scoliaSocket.readyState === WebSocket.OPEN);
  }

  function switchTeamAfterTurn() {
    state.awaitingTakeout = false;
    state.dartInTurn = 0;
    state.activeTeam = state.activeTeam === TEAM.ORANGE ? TEAM.BLUE : TEAM.ORANGE;
    addHistory(`Rundenwechsel: ${teamName(state.activeTeam)} wirft.`);
    playRandomBaseCrowdSound();
  }

  function advanceDart(manualThrow = false) {
    state.dartInTurn += 1;
    if (state.dartInTurn >= 3) {
      if (manualThrow || !hasLiveScoliaOnlineGame()) switchTeamAfterTurn();
      else state.awaitingTakeout = true;
    }
  }

  function handleScoliaTakeoutFinished(message = {}) {
    if (!hasLiveScoliaOnlineGame() || archived || state.timeout || !['ready', 'playing'].includes(state.status)) return;
    const payload = message.payload && typeof message.payload === 'object' ? message.payload : {};
    const eventKey = String(payload.detectionTime || payload.eventId || payload.id || '');
    const now = Date.now();
    if ((eventKey && eventKey === state.lastTakeoutEventKey) || (!eventKey && now - state.lastTakeoutAt < 900)) return;
    state.lastTakeoutAt = now;
    state.lastTakeoutEventKey = eventKey;

    if (state.awaitingTakeout) {
      // The final dart was detected, but the team switch waits until physical takeout.
      snapshot();
      const finishedTeam = state.activeTeam;
      state.awaitingTakeout = false;
      state.lastTakeoutEventKey = eventKey;
      addHistory(`${teamName(finishedTeam)} hat die Pfeile aufgenommen.`);
      switchTeamAfterTurn();
      setStatus(`Rundenwechsel: ${teamName(state.activeTeam)} ist am Zug.`);
      render();
      void persist('scolia_takeout_finished', { source: 'scolia_ws', payload: { finishedTeam, missingDarts: 0 } });
      return;
    }

    // A takeout after at least one detected dart closes the turn, including a missed dart 3.
    // Ignore stale/duplicate takeout notifications after the turn has already advanced.
    if (state.dartInTurn === 0) return;
    snapshot();
    const finishedTeam = state.activeTeam;
    const missingDarts = Math.max(0, 3 - state.dartInTurn);
    state.awaitingTakeout = false;
    state.lastTakeoutEventKey = eventKey;
    switchTeamAfterTurn();
    addHistory(`${teamName(finishedTeam)} hat die Pfeile aufgenommen${missingDarts ? ` (${missingDarts} nicht erkannte Fehlwürfe)` : ''}.`);
    setStatus(`Rundenwechsel: ${teamName(state.activeTeam)} ist am Zug.`);
    render();
    void persist('scolia_takeout_finished', { source: 'scolia_ws', payload: { finishedTeam, missingDarts } });
  }

  function startSecondHalf() {
    if (state.status !== 'half-time' || archived) return;
    snapshot();
    state.half = 2;
    state.status = 'ready';
    state.timeRemainingMs = HALF_MS;
    state.timeout = false;
    state.periodEndSignaled = false;
    state.halfStartedAt = null;
    state.possession = null;
    state.ballField = 'bull';
    state.ballPosition = 'bull';
    state.ballCoordinates = null;
    state.activeTeam = TEAM.BLUE;
    state.dartInTurn = 0;
    state.awaitingTakeout = false;
    addHistory('Seitenwechsel abgeschlossen. Zweite Halbzeit startet am Mittelkreis, die Uhr beginnt mit der Ballaufnahme.');
    setStatus('Zweite Halbzeit: Ballaufnahme am Mittelkreis startet die Uhr.');
    render();
    void persist('half_start');
  }

  function resetGame() {
    if (archived) return;
    if ((state.history.length || state.scores.orange || state.scores.blue) && !window.confirm('Das Dartball-Spiel wirklich zurücksetzen?')) return;
    state = initialState(); undoStack = [];
    state.awaitingTakeout = false;
    addHistory('Neues Spiel bereit. Team Orange beginnt am Mittelkreis.');
    setStatus('Spiel bereit. Treffer am Mittelkreis starten die Uhr.');
    render();
    void persist('reset');
  }

  function toggleTimeout() {
    if (archived || state.status !== 'playing') return;
    if (!state.timeout) checkpointClock();
    state.timeout = !state.timeout;
    state.halfStartedAt = state.timeout ? null : new Date().toISOString();
    if (!state.timeout) {
      if (state.timeRemainingMs <= 0) { endHalf(); return; }
      state.halfStartTimes[state.half] = state.halfStartedAt;
    }
    addHistory(state.timeout ? `${teamName(state.activeTeam)} nahm ein Timeout. Die Uhr ist angehalten.` : `Timeout beendet. ${teamName(state.activeTeam)} setzt fort.`, 'period');
    setStatus(state.timeout ? 'Timeout aktiv. Die Spielzeit steht.' : 'Timeout beendet. Die Uhr läuft weiter.');
    render();
    void persist(state.timeout ? 'timeout_start' : 'timeout_end');
  }

  function adjustTime(deltaSeconds) {
    if (archived || !['playing', 'ready'].includes(state.status) || !Number.isFinite(deltaSeconds) || deltaSeconds === 0) return;
    checkpointClock();
    const before = state.timeRemainingMs;
    state.timeRemainingMs = Math.max(0, Math.min(MAX_TIME_MS, before + deltaSeconds * 1000));
    if (state.status === 'playing' && !state.timeout) {
      state.halfStartedAt = new Date().toISOString();
      state.halfStartTimes[state.half] = state.halfStartedAt;
    }
    const appliedSeconds = Math.round((state.timeRemainingMs - before) / 1000);
    addHistory(`Zeitkorrektur: ${appliedSeconds > 0 ? '+' : ''}${appliedSeconds} s.`);
    setStatus(`Spielzeit um ${appliedSeconds > 0 ? '+' : ''}${appliedSeconds} Sekunden angepasst.`);
    if (state.status === 'playing' && state.timeRemainingMs <= 0 && !state.timeout) { render(); endHalf(); return; }
    render();
    void persist('time_adjust');
  }

  function undo() {
    if (archived || !undoStack.length) return;
    state = cleanState(JSON.parse(undoStack.pop()));
    setStatus('Letzter Dart wurde zurückgenommen.');
    render();
    void persist('undo');
  }

  function formatDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
  }
  async function fetchJson(url, options = {}) {
    const response = await fetch(url, { cache: 'no-store', ...options });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) throw new Error(data.message || 'Speicherstand konnte nicht verarbeitet werden.');
    return data;
  }
  function setSaveInfo(text, error = false) { const el = $('saveStateInfo'); if (el) { el.textContent = text; el.classList.toggle('error', error); } }
  function stateForSave() { return { ...state, players: [{ index: 0, name: 'Team Orange' }, { index: 1, name: 'Team Blau' }] }; }
  function saveIdKey() { return `dartball:last-save:${APP.userId || 'guest'}`; }

  function persist(eventType, eventMeta = {}) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (_) { /* storage may be disabled */ }
    if (!APP.isAuthenticated || !storageEnabled || !activeSaveId || archived) return Promise.resolve();
    const id = activeSaveId;
    const stateCopy = stateForSave();
    const eventNo = state.eventNo;
    const activeTeam = state.activeTeam;
    const eventSnapshot = {
      eventNo, eventType, source: eventMeta.source || 'ui',
      playerIndex: activeTeam === TEAM.ORANGE ? 0 : 1,
      playerName: teamName(activeTeam), targetLabel: targetLabel(activeTeam),
      sectorResult: eventMeta.sectorResult || '', scoreDelta: 0,
      scoreAfter: state.scores[activeTeam],
      detectedAt: eventMeta.detectedAt || new Date().toISOString(),
      payload: { ...(eventMeta.payload || {}), half: state.half, possession: state.possession, ballField: state.ballField },
    };
    persistQueue = persistQueue.catch(() => undefined).then(async () => {
      if (!storageEnabled || activeSaveId !== id) return;
      const result = await fetchJson(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'update', csrfToken: APP.csrfToken, gameType: 'dartball', saveId: id, state: stateCopy, event: eventSnapshot }) });
      if (result.save) setSaveInfo(`Cloud-Spiel aktiv: ${result.save.saveName || 'Dartball'}`);
    }).catch(error => setSaveInfo(`Cloud-Speichern fehlgeschlagen: ${error.message}`, true));
    return persistQueue;
  }

  async function enableStorage() {
    if (!APP.isAuthenticated) return;
    try {
      state.awaitingTakeout = false;
      const data = await fetchJson(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'create', csrfToken: APP.csrfToken, gameType: 'dartball', saveName: 'Dartball', state: stateForSave() }) });
      activeSaveId = Number(data.save?.id) || null; storageEnabled = Boolean(activeSaveId); archived = false;
      if (storageEnabled) localStorage.setItem(saveIdKey(), JSON.stringify({ saveId: activeSaveId }));
      setSaveInfo(storageEnabled ? `Cloud-Spiel aktiv: ${data.save?.saveName || 'Dartball'}` : 'Cloud-Spiel konnte nicht aktiviert werden.');
      await refreshSaves();
      render();
    } catch (error) { setSaveInfo(error.message, true); }
  }

  async function refreshSaves() {
    if (!APP.isAuthenticated) return;
    const params = new URLSearchParams({ action: 'list', gameType: 'dartball', page: '1', pageSize: '50' });
    const data = await fetchJson(`${API}?${params}`);
    savedGames = data.saves || [];
    renderSaves();
  }

  function renderSaves() {
    const list = $('savedGamesList'); if (!list) return;
    list.replaceChildren();
    if (!savedGames.length) { const li = document.createElement('li'); li.textContent = 'Keine Spielstände vorhanden.'; list.appendChild(li); return; }
    savedGames.forEach(save => {
      const li = document.createElement('li');
      const label = document.createElement('span'); label.textContent = `${save.saveName || 'Dartball'} · ${save.updatedAt || ''}`;
      const actions = document.createElement('span'); actions.className = 'save-actions';
      const load = document.createElement('button'); load.type = 'button'; load.textContent = 'Laden'; load.onclick = () => void loadSave(save.id);
      actions.appendChild(load);
      if (save.isOwner !== false) {
        const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = 'Löschen'; remove.onclick = () => void deleteSave(save.id); actions.appendChild(remove);
      }
      li.append(label, actions); list.appendChild(li);
    });
  }

  async function loadSave(id) {
    try {
      const data = await fetchJson(`${API}?action=load&gameType=dartball&saveId=${encodeURIComponent(id)}`);
      state = cleanState(data.save?.state || {});
      activeSaveId = Number(data.save?.id) || Number(id); storageEnabled = true; archived = Boolean(data.save?.isArchived); undoStack = [];
      try { localStorage.setItem(saveIdKey(), JSON.stringify({ saveId: activeSaveId })); } catch (_) { /* ignore */ }
      if (state.status === 'playing' && remainingMs() <= -THROW_GRACE_MS) endHalf();
      setSaveInfo(archived ? 'Archivierter Spielstand (schreibgeschützt).' : `Spielstand geladen: ${data.save?.saveName || 'Dartball'}`);
      render();
    } catch (error) { setSaveInfo(error.message, true); }
  }

  async function deleteSave(id) {
    if (!window.confirm('Diesen Dartball-Spielstand löschen?')) return;
    try {
      await fetchJson(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'delete', csrfToken: APP.csrfToken, gameType: 'dartball', saveId: id }) });
      if (activeSaveId === Number(id)) { activeSaveId = null; storageEnabled = false; }
      await refreshSaves(); setSaveInfo('Spielstand gelöscht.');
    } catch (error) { setSaveInfo(error.message, true); }
  }

  async function renameSave() {
    if (!activeSaveId || !storageEnabled) { setSaveInfo('Zuerst einen Cloud-Spielstand laden oder anlegen.', true); return; }
    const saveName = $('saveNameInput').value.trim();
    try {
      await fetchJson(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'rename', csrfToken: APP.csrfToken, gameType: 'dartball', saveId: activeSaveId, saveName }) });
      setSaveInfo(`Spielstand umbenannt: ${saveName || 'Dartball'}`); await refreshSaves();
    } catch (error) { setSaveInfo(error.message, true); }
  }

  async function initializeStorage() {
    if (!APP.isAuthenticated) return;
    $('toggleStorageBtn')?.addEventListener('click', () => void enableStorage());
    $('loadGamesBtn')?.addEventListener('click', async () => {
      $('savedGamesPanel').hidden = !$('savedGamesPanel').hidden;
      if (!$('savedGamesPanel').hidden) { try { await refreshSaves(); } catch (error) { setSaveInfo(error.message, true); } }
    });
    $('renameSaveBtn')?.addEventListener('click', () => void renameSave());
    try {
      const persisted = JSON.parse(localStorage.getItem(saveIdKey()) || '{}');
      if (Number(persisted.saveId)) await loadSave(Number(persisted.saveId));
      else await refreshSaves();
    } catch (error) { setSaveInfo(error.message, true); }
  }

  function handleScoliaMessage(message) {
    if (!message || typeof message !== 'object' || archived) return;
    if (message.type === 'TAKEOUT_FINISHED') {
      handleScoliaTakeoutFinished(message);
      return;
    }
    if (message.type !== 'THROW_DETECTED') return;
    const payload = message.payload && typeof message.payload === 'object' ? message.payload : {};
    const detectionId = String(payload.detectionTime || payload.detectionId || '');
    if (detectionId && detectionId === lastScoliaDetection) return;
    if (detectionId) lastScoliaDetection = detectionId;
    const sector = String(payload.sector || '').trim();
    const normalizedSector = sector.toUpperCase();
    const isMiss = Boolean(payload.bounceout) || !sector || ['NONE', 'MISS', '0'].includes(normalizedSector);
    const hitSector = /^[sSDT](?:20|1[0-9]|[1-9])$/.test(sector) ? sector : normalizedSector;
    const coordinates = Array.isArray(payload.coordinates) && payload.coordinates.length >= 2
      && payload.coordinates.slice(0, 2).every(value => Number.isFinite(Number(value)) && Math.abs(Number(value)) <= 250)
      ? payload.coordinates.slice(0, 2).map(Number)
      : null;
    const result = processThrow(isMiss ? 'Miss' : hitSector, {
      eventType: 'throw_detected', source: 'scolia_ws', sectorResult: isMiss ? 'Miss' : sector,
      detectionId, detectedAt: payload.detectionTime || new Date().toISOString(), payload, coordinates,
    });
    if (result === false && !archived) setStatus(`Scolia-Wurf ignoriert (Spiel pausiert oder ungültiges Feld): ${sector || 'Miss'}`, true);
  }

  function initDartballScolia() {
    const status = $('status');
    const { serialNumber, accessToken } = window.SCOLIA_CONFIG || {};
    if (!serialNumber || !accessToken) {
      if (status) status.textContent = 'Board-Status: Keine Scolia-Konfiguration';
      return;
    }
    try {
      const url = `wss://game.scoliadarts.com/api/v1/social?serialNumber=${encodeURIComponent(serialNumber)}&accessToken=${encodeURIComponent(accessToken)}`;
      scoliaSocket = new WebSocket(url);
      if (status) status.textContent = 'Board-Status: Verbinde…';
      scoliaSocket.onopen = () => { if (status) status.textContent = 'Board-Status: Ready'; };
      scoliaSocket.onclose = () => { if (status) status.textContent = 'Board-Status: Offline'; };
      scoliaSocket.onerror = () => { if (status) status.textContent = 'Board-Status: Fehler'; };
      scoliaSocket.onmessage = event => {
        try { handleScoliaMessage(JSON.parse(event.data)); }
        catch (error) { console.error('Ungültige Scolia-Nachricht', error); }
      };
    } catch (error) {
      console.error('Scolia WebSocket konnte nicht gestartet werden.', error);
      if (status) status.textContent = 'Board-Status: Fehler';
    }
  }

  function svgElement(tag, attributes = {}) {
    const element = document.createElementNS(SVG_NS, tag);
    Object.entries(attributes).forEach(([name, value]) => element.setAttribute(name, String(value)));
    return element;
  }

  function polarPoint(radius, angleDegrees) {
    const angle = angleDegrees * Math.PI / 180;
    return { x: 250 + radius * Math.sin(angle), y: 250 - radius * Math.cos(angle) };
  }
  function sectorCenterAngle(index) { return index * 18; }

  function virtualRadiusFromScolia(mmRadius) {
    const radiusMap = [
      [0, 0], [6.35, 18], [15.9, 42], [99, 96],
      [107, 132], [162, 196], [170, 224],
    ];
    const radius = Math.max(0, Math.min(170, mmRadius));
    for (let index = 1; index < radiusMap.length; index += 1) {
      const [toMm, toSvg] = radiusMap[index];
      const [fromMm, fromSvg] = radiusMap[index - 1];
      if (radius <= toMm) return fromSvg + ((radius - fromMm) / (toMm - fromMm)) * (toSvg - fromSvg);
    }
    return 224;
  }

  function sectorPath(innerRadius, outerRadius, startAngle, endAngle) {
    const outerStart = polarPoint(outerRadius, startAngle);
    const outerEnd = polarPoint(outerRadius, endAngle);
    const innerEnd = polarPoint(innerRadius, endAngle);
    const innerStart = polarPoint(innerRadius, startAngle);
    return [
      `M ${outerStart.x} ${outerStart.y}`,
      `A ${outerRadius} ${outerRadius} 0 0 1 ${outerEnd.x} ${outerEnd.y}`,
      `L ${innerEnd.x} ${innerEnd.y}`,
      `A ${innerRadius} ${innerRadius} 0 0 0 ${innerStart.x} ${innerStart.y}`,
      'Z',
    ].join(' ');
  }

  function addBoardRing(svg, ring, ringIndex) {
    const innerRadius = ring.radii[0];
    const outerRadius = ring.radii[1];
    const targetCodes = new Set(targetHitCodes());
    DARTBOARD_ORDER.forEach((field, index) => {
      const centerAngle = sectorCenterAngle(index);
      const startAngle = centerAngle - 9;
      const endAngle = centerAngle + 9;
      const hitTeam = state.activeTeam === TEAM.ORANGE ? 'team-orange-target' : 'team-blue-target';
      const path = svgElement('path', {
        d: sectorPath(innerRadius, outerRadius, startAngle, endAngle),
        class: `board-wedge ${ring.classes[index % 2]}${targetCodes.has(ring.multiplier + field) ? ` target-highlight ${hitTeam}` : ''}`,
        tabindex: '0', role: 'button',
        'aria-label': `${ring.label} ${field}`,
        'data-hit': ring.multiplier + field,
        'data-field': field,
        'data-ring': ringIndex,
      });
      path.appendChild(svgElement('title')).textContent = `${ring.label} ${field}`;
      svg.appendChild(path);
    });
  }

  function buildDartboard() {
    const svg = $('dartboardSvg');
    svg.replaceChildren();
    const defs = svgElement('defs');
    const clip = svgElement('clipPath', { id: 'boardCircleClip' });
    clip.appendChild(svgElement('circle', { cx: 250, cy: 250, r: 238 }));
    defs.appendChild(clip);
    [
      { id: 'orangeGoalGlow', color: '#f28c28' },
      { id: 'blueGoalGlow', color: '#2585e8' },
    ].forEach(({ id, color }) => {
      const gradient = svgElement('radialGradient', { id, cx: '50%', cy: '50%', r: '50%' });
      gradient.appendChild(svgElement('stop', { offset: '0%', 'stop-color': color, 'stop-opacity': '.42' }));
      gradient.appendChild(svgElement('stop', { offset: '48%', 'stop-color': color, 'stop-opacity': '.18' }));
      gradient.appendChild(svgElement('stop', { offset: '100%', 'stop-color': color, 'stop-opacity': '0' }));
      defs.appendChild(gradient);
    });
    svg.appendChild(defs);

    const appClip = svgElement('clipPath', { id: 'boardContainerClip' });
    appClip.appendChild(svgElement('rect', { x: 0, y: 0, width: 500, height: 500, rx: 12, ry: 12 }));
    defs.appendChild(appClip);
    const quadrants = svgElement('g', { class: 'board-quadrants', 'clip-path': 'url(#boardContainerClip)' });
    [
      { x: 0, y: 0, side: 'left', label: 'Darts für linkes Team' },
      { x: 250, y: 0, side: 'right', label: 'Darts für rechtes Team' },
      { x: 0, y: 250, action: 'undo', label: 'Rückgängig' },
      { x: 250, y: 250, action: 'miss', label: 'Fehlwurf' },
    ].forEach(item => {
      const group = svgElement('g', {
        class: item.action ? `board-quadrant board-quadrant-${item.action}` : 'board-quadrant board-quadrant-team',
        ...(item.action ? { role: 'button', tabindex: '0', 'aria-label': item.label, 'aria-disabled': 'false', 'data-board-action': item.action } : { 'data-darts-quadrant': item.x === 0 ? 'left' : 'right' }),
      });
      if (!item.action) {
        group.appendChild(svgElement('rect', { x: item.x, y: item.y, width: 250, height: 250, class: 'board-quadrant-face' }));
      }
      if (item.action) {
        group.appendChild(svgElement('rect', { x: item.x, y: item.y, width: 250, height: 250, class: 'board-quadrant-face' }));
        const isMiss = item.action === 'miss';
        const textX = item.x + (isMiss ? 238 : 12);
        const text = svgElement('text', {
          x: textX, y: 470,
          class: 'board-quadrant-label', 'text-anchor': isMiss ? 'end' : 'start', 'dominant-baseline': 'central',
          'font-size': '23', 'font-weight': '700',
        });
        text.textContent = item.label;
        group.appendChild(text);
      } else {
        const darts = svgElement('g', { class: 'board-quadrant-darts', 'data-darts-indicator': item.side });
        group.appendChild(darts);
        const goalHeading = svgElement('text', {
          x: item.side === 'left' ? 8 : 492,
          y: 62,
          class: 'board-quadrant-goal-heading',
          'text-anchor': item.side === 'left' ? 'start' : 'end',
        });
        goalHeading.textContent = 'Aktuelles Ziel:';
        group.appendChild(goalHeading);
        const goalLabel = svgElement('text', {
          x: item.side === 'left' ? 8 : 492,
          y: 82,
          class: 'board-quadrant-goal',
          'data-goal-display': item.side,
          'text-anchor': item.side === 'left' ? 'start' : 'end',
        });
        group.appendChild(goalLabel);
      }
      quadrants.appendChild(group);
    });
    svg.appendChild(quadrants);

    const surface = svgElement('g', { 'clip-path': 'url(#boardCircleClip)' });
    surface.appendChild(svgElement('circle', { cx: 250, cy: 250, r: 238, class: 'board-back' }));
    const rings = [
      { radii: [196, 224], multiplier: 'D', label: 'Double', classes: ['board-red', 'board-green'] },
      { radii: [132, 196], multiplier: 'S', label: 'Single', classes: ['board-black', 'board-cream'] },
      { radii: [96, 132], multiplier: 'T', label: 'Triple', classes: ['board-red', 'board-green'] },
      { radii: [42, 96], multiplier: 's', label: 'Single', classes: ['board-black', 'board-cream'] },
    ];
    rings.forEach((ring, index) => addBoardRing(surface, ring, index));
    svg.appendChild(surface);

    const floodlights = svgElement('g', { 'clip-path': 'url(#boardCircleClip)' });
    [
      { goal: goalFor(TEAM.ORANGE), gradient: 'orangeGoalGlow' },
      { goal: goalFor(TEAM.BLUE), gradient: 'blueGoalGlow' },
    ].forEach(({ goal, gradient }) => {
      const point = polarPoint(252, sectorCenterAngle(DARTBOARD_ORDER.indexOf(goal)));
      floodlights.appendChild(svgElement('circle', { cx: point.x, cy: point.y, r: 210, class: 'goal-floodlight', fill: `url(#${gradient})` }));
    });
    svg.appendChild(floodlights);

    const targetCodes = new Set(targetHitCodes());
    const activeTeamClass = state.activeTeam === TEAM.ORANGE ? 'team-orange-target' : 'team-blue-target';
    const outerBullClass = targetCodes.has('25') ? ` target-highlight ${activeTeamClass}` : '';
    const bullClass = targetCodes.has('Bull') ? ` target-highlight ${activeTeamClass}` : '';
    quadrants.querySelectorAll('[data-board-action="miss"]').forEach(button => {
      const disabled = archived || state.timeout || state.awaitingTakeout || state.status === 'half-time' || state.status === 'finished';
      button.classList.toggle('is-disabled', disabled);
      button.setAttribute('aria-disabled', String(disabled));
      button.setAttribute('tabindex', disabled ? '-1' : '0');
    });
    quadrants.querySelectorAll('[data-board-action="undo"]').forEach(button => {
      const disabled = archived || undoStack.length === 0;
      button.classList.toggle('is-disabled', disabled);
      button.setAttribute('aria-disabled', String(disabled));
      button.setAttribute('tabindex', disabled ? '-1' : '0');
    });

    const outerBull = svgElement('circle', { cx: 250, cy: 250, r: 42, class: `board-outer-bull${outerBullClass}`, tabindex: '0', role: 'button', 'aria-label': 'Single Bull 25', 'data-hit': '25' });
    outerBull.appendChild(svgElement('title')).textContent = 'Single Bull · 25';
    svg.appendChild(outerBull);
    const bull = svgElement('circle', { cx: 250, cy: 250, r: 18, class: `board-bull${bullClass}`, tabindex: '0', role: 'button', 'aria-label': 'Bull 50', 'data-hit': 'Bull' });
    bull.appendChild(svgElement('title')).textContent = 'Bull · 50';
    svg.appendChild(bull);

    DARTBOARD_ORDER.forEach((field, index) => {
      const point = polarPoint(232, sectorCenterAngle(index));
      const label = svgElement('text', { x: point.x, y: point.y, class: 'board-number', 'text-anchor': 'middle', 'dominant-baseline': 'central', 'data-number': 'true' });
      label.textContent = String(field);
      svg.appendChild(label);
    });


    let ballX = 250;
    let ballY = 250;
    if (state.ballCoordinates) {
      const [x, y] = state.ballCoordinates;
      const physicalRadius = Math.hypot(x, y);
      if (physicalRadius > 0) {
        let virtualRadius = virtualRadiusFromScolia(physicalRadius);
        const positionMatch = state.ballPosition.match(/^([sSDT])(20|1[0-9]|[1-9])$/);
        const ringBounds = positionMatch ? {
          D: [196, 224], S: [132, 196], T: [96, 132], s: [42, 96],
        }[positionMatch[1]] : state.ballPosition === '25' ? [18, 42] : state.ballPosition === 'bull' ? [0, 18] : null;
        if (ringBounds) {
          const [innerRadius, outerRadius] = ringBounds;
          const markerMargin = Math.min(4, (outerRadius - innerRadius) / 4);
          virtualRadius = Math.max(innerRadius + markerMargin, Math.min(outerRadius - markerMargin, virtualRadius));
        }
        ballX = 250 + (x / physicalRadius) * virtualRadius;
        ballY = 250 - (y / physicalRadius) * virtualRadius;
      }
    } else if (state.ballPosition === '25') {
      const point = polarPoint(30, sectorCenterAngle(DARTBOARD_ORDER.indexOf(3)));
      ballX = point.x;
      ballY = point.y;
    } else if (state.ballPosition !== 'bull') {
      const positionMatch = state.ballPosition.match(/^([sSDT])(20|1[0-9]|[1-9])$/);
      if (positionMatch) {
        const fieldIndex = DARTBOARD_ORDER.indexOf(Number(positionMatch[2]));
        const ringRadius = { D: 210, S: 164, T: 114, s: 69 }[positionMatch[1]];
        const point = polarPoint(ringRadius, sectorCenterAngle(fieldIndex));
        ballX = point.x;
        ballY = point.y;
      }
    }
    const ballMarker = svgElement('text', {
      x: ballX, y: ballY, class: 'ball-marker', 'text-anchor': 'middle',
      'dominant-baseline': 'central', role: 'img', 'aria-label': `Fußball auf ${ballPositionName()}`,
    });
    ballMarker.textContent = '⚽';
    svg.appendChild(ballMarker);
  }

  function bind() {
    document.addEventListener('pointerdown', unlockAudio, true);
    document.addEventListener('keydown', unlockAudio, true);
    buildDartboard();
    $('dartboardSvg').addEventListener('click', event => {
      const boardAction = event.target.closest('[data-board-action]');
      if (boardAction) {
        if (boardAction.dataset.boardAction === 'miss' && boardAction.getAttribute('aria-disabled') !== 'true') processThrow('Miss');
        if (boardAction.dataset.boardAction === 'undo' && boardAction.getAttribute('aria-disabled') !== 'true') undo();
        return;
      }
      if (event.target.matches('[data-number]')) return;
      const field = event.target.closest('[data-hit]');
      if (field && !field.classList.contains('is-disabled')) processThrow(field.dataset.hit);
    });
    $('dartboardSvg').addEventListener('keydown', event => {
      const boardAction = event.target.closest('[data-board-action]');
      if (boardAction && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault();
        if (boardAction.dataset.boardAction === 'miss' && boardAction.getAttribute('aria-disabled') !== 'true') processThrow('Miss');
        if (boardAction.dataset.boardAction === 'undo' && boardAction.getAttribute('aria-disabled') !== 'true') undo();
      }
    });
    $('dartboardSvg').addEventListener('keydown', event => {
      if ((event.key === 'Enter' || event.key === ' ') && event.target.matches('[data-hit]')) {
        event.preventDefault();
        processThrow(event.target.dataset.hit);
      }
    });
    $('timeoutBtn').addEventListener('click', toggleTimeout);
    document.querySelectorAll('[data-time-adjust]').forEach(button => button.addEventListener('click', () => adjustTime(Number(button.dataset.timeAdjust))));
    $('applyTimeAdjustBtn').addEventListener('click', () => {
      const value = Number($('customTimeAdjust').value);
      if (!Number.isFinite(value) || value === 0) { setStatus('Zeitkorrektur als von 0 verschiedene Sekundenanzahl eingeben.', true); return; }
      adjustTime(value);
      $('customTimeAdjust').value = '0';
    });
    $('customTimeAdjust').addEventListener('keydown', event => { if (event.key === 'Enter') $('applyTimeAdjustBtn').click(); });
    $('resetBtn').addEventListener('click', resetGame);
    $('startNextHalfBtn').addEventListener('click', startSecondHalf);
    $('newGameBtn')?.addEventListener('click', () => {
      if (state.history.length && !window.confirm('Neues Spiel starten? Der aktuelle Stand bleibt gespeichert, falls er in der Cloud liegt.')) return;
      activeSaveId = null; storageEnabled = false; archived = false; undoStack = []; state = initialState(); addHistory('Neues Spiel bereit. Team Orange beginnt am Mittelkreis.');
      try { localStorage.removeItem(saveIdKey()); } catch (_) { /* ignore */ }
      setStatus('Spiel bereit. Treffer am Mittelkreis starten die Uhr.'); render(); void persist('new_game');
    });
  }

  function recoverExpiredHalf() {
    if (state.status !== 'playing' || state.timeout || remainingMs() > -THROW_GRACE_MS) return false;
    state.status = state.half === 1 ? 'half-time' : 'finished';
    if (!state.periodEndSignaled) playPeriodWhistle();
    state.periodEndSignaled = true;
    state.timeout = false;
    state.timeRemainingMs = 0;
    state.halfStartedAt = null;
    state.dartInTurn = 0;
    state.possession = null;
    state.ballField = 'bull';
    state.ballPosition = 'bull';
    state.ballCoordinates = null;
    addHistory(state.half === 1 ? 'Halbzeit lief während der Abwesenheit ab. Seitenwechsel erforderlich.' : 'Spielende: Die zweite Halbzeit lief während der Abwesenheit ab.', 'period');
    return true;
  }

  function init() {
    try { state = cleanState(JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')); } catch (_) { state = initialState(); }
    if (state.status === 'playing' && !state.timeout) state.halfStartedAt = state.halfStartedAt || state.halfStartTimes[state.half];
    recoverExpiredHalf();
    if (!state.history.length) addHistory('Neues Spiel bereit. Team Orange beginnt am Mittelkreis.');
    bind(); render();
    timerHandle = window.setInterval(() => { updateClock(); }, 250);
    void initializeStorage();
  }
  window.initDartballScolia = initDartballScolia;
  document.addEventListener('DOMContentLoaded', init, { once: true });
})();
