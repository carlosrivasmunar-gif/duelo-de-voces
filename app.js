/* Duelo de voces — karaoke con puntuación por tono.
   La pantalla (tele/ordenador) hace de anfitrión; los móviles se conectan por WebRTC (PeerJS)
   y envían solo la nota que detectan (~30 veces por segundo). */
{
const $ = s => document.querySelector(s);
const params = new URLSearchParams(location.search);
const LOCAL = params.get('peer') === 'local';
const PEER_OPTS = LOCAL ? { host: location.hostname, port: 9000, path: '/', secure: false, debug: 1 } : { debug: 1 };
const PREFIX = 'duelodevoces-k7-';
const COLORS = ['#36a3ff', '#ff4f8b', '#3ddc84', '#ff9f1c'];
const NOTE_NAMES = ['Do', 'Do#', 'Re', 'Re#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];
const MAX_PLAYERS = 4;

const show = id => { document.querySelectorAll('.screen').forEach(s => s.hidden = s.id !== id); };
let toastT;
function toast(msg, ms = 3500) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, ms); }
const store = { get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const noteName = m => NOTE_NAMES[((Math.round(m) % 12) + 12) % 12];
// Diferencia de tono ignorando la octava, en [-6, 6)
const fold = d => ((d % 12) + 18) % 12 - 6;

/* ---------------- Detección de tono (YIN) ---------------- */
function yin(buf, sr) {
  const n = buf.length, half = n >> 1;
  let rms = 0; for (let i = 0; i < n; i++) rms += buf[i] * buf[i]; rms = Math.sqrt(rms / n);
  const tauMin = Math.floor(sr / 1000), tauMax = Math.min(half - 2, Math.floor(sr / 70));
  const d = new Float32Array(tauMax + 2);
  for (let tau = 1; tau <= tauMax + 1; tau++) { let s = 0; for (let i = 0; i < half; i++) { const x = buf[i] - buf[i + tau]; s += x * x; } d[tau] = s; }
  d[0] = 1; let run = 0;
  for (let tau = 1; tau <= tauMax + 1; tau++) { run += d[tau]; d[tau] = run ? d[tau] * tau / run : 1; }
  let tau = -1;
  for (let t = tauMin; t <= tauMax; t++) { if (d[t] < 0.15) { while (t + 1 <= tauMax && d[t + 1] < d[t]) t++; tau = t; break; } }
  if (tau < 1) return { f: 0, rms };
  const a = d[tau - 1], b = d[tau], c = d[tau + 1], den = a + c - 2 * b;
  const sh = den ? 0.5 * (a - c) / den : 0;
  return { f: sr / (tau + sh), rms };
}

// Abre el micro y llama a onPitch(midi | -1, nivel) unas 30 veces por segundo.
async function openMic(onPitch, gateFn) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  const AC = window.AudioContext || window.webkitAudioContext;
  const ctx = new AC();
  await ctx.resume();
  const src = ctx.createMediaStreamSource(stream);
  const an = ctx.createAnalyser(); an.fftSize = 2048; src.connect(an);
  const buf = new Float32Array(an.fftSize);
  const last = [];
  const tick = () => {
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
    an.getFloatTimeDomainData(buf);
    const r = yin(buf, ctx.sampleRate);
    let m = -1;
    if (r.f > 60 && r.f < 1100 && r.rms > gateFn()) m = 69 + 12 * Math.log2(r.f / 440);
    last.push(m); if (last.length > 3) last.shift();
    const v = last.filter(x => x > 0).sort((x, y) => x - y);
    const out = (m > 0 && v.length >= 2) ? v[v.length >> 1] : -1;
    onPitch(out, r.rms);
  };
  const timer = setInterval(tick, 33);
  return { stop() { clearInterval(timer); stream.getTracks().forEach(t => t.stop()); ctx.close().catch(() => {}); } };
}

/* ---------------- Canciones ---------------- */
const NOTE_IDX = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
function midiOf(n) { const m = n.match(/^([A-G])(#|b)?(-?\d)$/); return 12 * (+m[3] + 1) + NOTE_IDX[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0); }
const CHORDS = { F: [53, 57, 60], F7: [53, 57, 60, 63], C: [48, 52, 55], C7: [48, 52, 55, 58], Bb: [46, 50, 53], G: [43, 47, 50], G7: [43, 47, 50, 53] };

function buildDemo(def) {
  const spb = 60 / def.bpm, off = def.lead * spb;
  const lines = []; let beat = 0;
  for (const ln of def.lines) {
    const notes = [];
    for (const [text, nm, dur, gold] of ln) {
      notes.push({ text, midi: midiOf(nm), start: off + beat * spb, dur: dur * spb * 0.92, gold: !!gold, kind: 'n' });
      beat += dur;
    }
    lines.push(notes);
  }
  const song = finalize({ title: def.title, artist: def.artist, lines });
  song.demo = { def, spb, off, totalBeats: beat };
  song.duration = off + beat * spb + 1.5;
  return song;
}

function finalize(song) {
  song.lines = song.lines.filter(l => l.length).map(notes => {
    notes.forEach(n => n.end = n.start + n.dur);
    const sc = notes.filter(n => n.kind !== 'f');
    const W = sc.reduce((a, n) => a + n.dur * (n.gold ? 2 : 1), 0);
    const ms = notes.map(n => n.midi);
    return { notes, start: notes[0].start, end: notes[notes.length - 1].end, W, lo: Math.min(...ms), hi: Math.max(...ms) };
  });
  song.notes = song.lines.flatMap(l => l.notes);
  song.W = song.lines.reduce((a, l) => a + l.W, 0);
  song.scoredLines = song.lines.filter(l => l.W > 0).length;
  return song;
}

function decodeText(buf) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('windows-1252').decode(buf); }
}

function parseUltraStar(text) {
  const head = {}; const lines = []; let cur = [];
  const raw = [];
  let relBase = 0;
  for (let l of text.split(/\r?\n/)) {
    l = l.replace(/^﻿/, '');
    if (!l.trim()) continue;
    if (l[0] === '#') { const i = l.indexOf(':'); if (i > 0) head[l.slice(1, i).trim().toUpperCase()] = l.slice(i + 1).trim(); continue; }
    const c = l[0];
    if (':*FRG'.includes(c)) {
      const m = l.match(/^[:*FRG]\s*(-?\d+)\s+(\d+)\s+(-?\d+)\s?(.*)$/);
      if (m) cur.push({ c, beat: +m[1] + relBase, len: +m[2], pitch: +m[3], text: m[4].replace(/~/g, '') });
    } else if (c === '-') {
      const m = l.match(/^-\s*(-?\d+)(?:\s+(-?\d+))?/);
      if (cur.length) { raw.push(cur); cur = []; }
      if (m && /^yes$/i.test(head.RELATIVE || '')) relBase += m[2] !== undefined ? +m[2] : +m[1];
    } else if (c === 'E') break;
  }
  if (cur.length) raw.push(cur);
  const bpm = parseFloat(String(head.BPM || '').replace(',', '.'));
  if (!bpm || !raw.length) throw new Error('El .txt no parece una canción de UltraStar válida.');
  const gap = parseFloat(String(head.GAP || '0').replace(',', '.')) / 1000;
  const sb = 60 / (bpm * 4);
  for (const r of raw) lines.push(r.map(n => ({
    text: n.text, midi: n.pitch + 60, start: gap + n.beat * sb, dur: Math.max(n.len, 1) * sb,
    gold: n.c === '*' || n.c === 'G', kind: n.c === 'F' ? 'f' : (n.c === 'R' || n.c === 'G') ? 'r' : 'n',
  })));
  const song = finalize({ title: head.TITLE || 'Sin título', artist: head.ARTIST || '', lines });
  song.audioName = head.MP3 || head.AUDIO || '';
  song.duration = song.lines[song.lines.length - 1].end + 2;
  return song;
}

/* ---------------- Portada ---------------- */
function home() {
  show('home');
  $('#goHost').onclick = () => { history.replaceState(null, '', location.pathname + (LOCAL ? '?peer=local' : '')); startHost(); };
  $('#goMic').onclick = () => {
    show('join');
    $('#joinGo').onclick = () => {
      const c = $('#joinCode').value.trim().toUpperCase();
      if (!/^[A-Z]{4}$/.test(c)) { toast('El código son 4 letras'); return; }
      const q = new URLSearchParams(LOCAL ? { sala: c, peer: 'local' } : { sala: c });
      history.replaceState(null, '', location.pathname + '?' + q);
      startMicClient(c);
    };
  };
}

/* ================= MÓVIL (micro) ================= */
function startMicClient(code) {
  show('mic');
  let cid = store.get('ddv-cid'); if (!cid) { cid = Math.random().toString(36).slice(2, 10); store.set('ddv-cid', cid); }
  $('#nameIn').value = store.get('ddv-name', '');
  $('#sens').value = store.get('ddv-sens', '6');
  $('#sens').oninput = () => store.set('ddv-sens', $('#sens').value);
  // sensibilidad 1..10 -> umbral de volumen
  const gate = () => 0.06 * Math.pow(0.6, +$('#sens').value - 1);
  let peer, conn, mic, wake, color = COLORS[0], ratingT, target = null, targetT = 0;
  const status = s => $('#micStatus').textContent = s;

  async function keepAwake() {
    try { if ('wakeLock' in navigator) { wake = await navigator.wakeLock.request('screen'); } } catch {}
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && mic) { keepAwake(); if (!conn || !conn.open) connect(); } });

  let rt, attempts = 0;
  const retry = ms => { clearTimeout(rt); rt = setTimeout(() => { if (mic && (!conn || !conn.open)) connect(); }, ms); };
  function connect() {
    clearTimeout(rt);
    if (peer && !peer.destroyed) peer.destroy();
    status('Conectando…');
    const me = peer = new Peer(undefined, PEER_OPTS);
    peer.on('open', () => {
      status(`Conectando con la sala ${code}…`);
      attempts++;
      conn = peer.connect(PREFIX + code, { reliable: false, serialization: 'json' });
      let ice = '';
      const pc = conn.peerConnection;
      if (pc) pc.addEventListener('iceconnectionstatechange', () => {
        ice = pc.iceConnectionState;
        if (ice === 'failed') { status('No logro conectar con el portátil por la red. ¿Mismo wifi? ¿VPN o Relay privado activado? Reintentando…'); retry(2000); }
        else if (!conn.open) status(`Conectando con la pantalla… (red: ${ice})`);
      });
      const failT = setTimeout(() => {
        if (conn.open || me !== peer) return;
        status(ice ? `La pantalla responde pero la conexión no se abre (red: ${ice}). Intento ${attempts}, reintentando…` : `Buscando la pantalla (sala ${code})… Intento ${attempts}`);
        retry(500);
      }, 12000);
      conn.on('open', () => { clearTimeout(failT); attempts = 0; status('Conectado ✔'); conn.send({ t: 'hello', name: $('#nameIn').value.trim() || 'Jugador', cid }); });
      conn.on('data', onMsg);
      conn.on('close', () => { if (me !== peer) return; status('Desconectado. Reintentando…'); retry(1500); });
    });
    me.on('error', e => {
      if (me !== peer) return;
      status(e.type === 'peer-unavailable' ? `Buscando la pantalla (sala ${code})…` : 'Error de conexión: ' + e.type + '. Reintentando…');
      // Reintenta solo: así el móvil vuelve a entrar cuando la pantalla se recarga
      if (me === peer) retry(3000);
    });
  }

  function onMsg(d) {
    if (!d || typeof d !== 'object') return;
    if (d.t === 'w') {
      color = COLORS[d.i % COLORS.length];
      document.documentElement.style.setProperty('--pc', color);
      $('#mic').style.background = `linear-gradient(180deg, ${color}33, transparent 60%)`;
      $('#micName').textContent = d.name;
      status(d.full ? 'La sala está llena' : 'Conectado ✔');
    } else if (d.t === 's') {
      $('#micScore').textContent = d.s;
      $('#ring').classList.toggle('hit', !!d.h);
      target = d.n; targetT = performance.now();
    } else if (d.t === 'r') {
      $('#micRating').textContent = d.txt; clearTimeout(ratingT); ratingT = setTimeout(() => $('#micRating').textContent = '', 2500);
    } else if (d.t === 'go') {
      $('#micScore').textContent = '0'; $('#micRating').textContent = '🎶 ' + d.title;
    } else if (d.t === 'end') {
      $('#micRating').textContent = `Final: ${d.s} puntos · ${d.pos}º`; $('#ring').classList.remove('hit'); $('#noteHint').textContent = 'canta algo';
    }
  }

  $('#micGo').onclick = async () => {
    const name = $('#nameIn').value.trim();
    if (!name) { toast('Pon tu nombre'); $('#nameIn').focus(); return; }
    store.set('ddv-name', name);
    $('#micName').textContent = name;
    try {
      mic = await openMic((m, v) => {
        $('#meterBar').style.width = Math.min(100, v * 600) + '%';
        $('#ring').classList.toggle('on', m > 0);
        $('#noteName').textContent = m > 0 ? noteName(m) : '–';
        const tgt = target != null && performance.now() - targetT < 400 ? target : null;
        const hint = $('#noteHint');
        if (tgt == null) { hint.textContent = m > 0 ? '' : 'canta algo'; hint.className = ''; }
        else if (m <= 0) { hint.textContent = 'toca: ' + noteName(tgt); hint.className = ''; }
        else {
          const df = fold(m - tgt);
          if (Math.abs(df) <= 0.7) { hint.textContent = '✓ ¡ahí!'; hint.className = 'ok'; }
          else if (df < 0) { hint.textContent = '▲ más agudo'; hint.className = 'up'; }
          else { hint.textContent = '▼ más grave'; hint.className = 'down'; }
        }
        if (conn && conn.open) { try { conn.send({ t: 'p', m: m > 0 ? Math.round(m * 100) / 100 : -1, v: Math.round(v * 1000) / 1000 }); } catch {} }
      }, gate);
    } catch (e) {
      toast('No se pudo abrir el micrófono. Revisa el permiso en Ajustes › Safari › Micrófono.', 7000);
      return;
    }
    $('#micSetup').hidden = true; $('#micLive').hidden = false;
    keepAwake();
    connect();
  };
}

/* ================= PANTALLA (anfitrión) ================= */
function startHost() {
  show('lobby');
  const players = [];
  let song = null, peer, code;
  let localMic = null;

  /* --- sala --- */
  // La sala conserva su código entre recargas, para que los móviles no tengan que volver a escanear.
  const randomCode = () => Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.random() * 24 | 0]).join('');
  function newRoom(tries = 0, keep = '') {
    const saved = store.get('ddv-room', '');
    code = keep || (/^[A-Z]{4}$/.test(saved) ? saved : randomCode());
    store.set('ddv-room', code);
    $('#roomCode').textContent = code;
    const q = new URLSearchParams(LOCAL ? { sala: code, peer: 'local' } : { sala: code });
    const url = location.origin + location.pathname + '?' + q;
    $('#roomUrl').textContent = url;
    const qr = qrcode(0, 'M'); qr.addData(url); qr.make();
    $('#qr').innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
    peer = new Peer(PREFIX + code, PEER_OPTS);
    peer.on('open', () => $('#netStatus').textContent = 'Listo: escanead el QR con la cámara del móvil.');
    peer.on('error', e => {
      if (e.type === 'unavailable-id') {
        // Tras recargar, el servidor tarda unos segundos en liberar el código anterior
        peer.destroy();
        if (tries < 10) { $('#netStatus').textContent = `Recuperando la sala ${code}…`; setTimeout(() => newRoom(tries + 1, code), 2000); }
        else newRoom(0, randomCode());
        return;
      }
      $('#netStatus').textContent = 'Problema de conexión (' + e.type + '). Reintentando…';
    });
    peer.on('disconnected', () => { setTimeout(() => { if (!peer.destroyed) peer.reconnect(); }, 2000); });
    peer.on('connection', conn => {
      conn.on('data', d => onData(conn, d));
      conn.on('close', () => { const p = players.find(p => p.conn === conn); if (p) { p.conn = null; p.online = false; renderPlayers(); } });
    });
  }

  function onData(conn, d) {
    if (!d || typeof d !== 'object') return;
    if (d.t === 'hello') {
      let p = players.find(p => p.cid === d.cid);
      if (!p) {
        if (players.length >= MAX_PLAYERS) { conn.send({ t: 'w', i: 0, name: String(d.name).slice(0, 14), full: true }); return; }
        p = newPlayer(String(d.name || 'Jugador').slice(0, 14), d.cid);
      }
      p.conn = conn; p.online = true; p.name = String(d.name || p.name).slice(0, 14);
      conn.send({ t: 'w', i: p.i, name: p.name });
      renderPlayers();
    } else if (d.t === 'p') {
      const p = players.find(p => p.conn === conn); if (p) sample(p, +d.m, +d.v);
    }
  }

  function newPlayer(name, cid) {
    const used = new Set(players.map(p => p.i));
    let i = 0; while (used.has(i)) i++;
    const p = { name, cid, i, color: COLORS[i], conn: null, online: true, m: -1, v: 0 };
    players.push(p); players.sort((a, b) => a.i - b.i);
    return p;
  }

  function send(p, msg) { if (p.conn && p.conn.open) { try { p.conn.send(msg); } catch {} } }

  function renderPlayers() {
    $('#players').innerHTML = players.length ? players.map(p => `<div class="pl" data-cid="${esc(p.cid)}" style="color:${p.color}">
      <span class="dot" style="background:${p.color}"></span><span class="nm" style="color:var(--ink)">${esc(p.name)}${p.online ? '' : ' <small>(desconectado)</small>'}</span>
      <span class="nt">–</span><span class="lvl"><i></i></span><button data-kick="${esc(p.cid)}" aria-label="Quitar">✕</button></div>`).join('')
      : '<p class="small">Aún no hay micros conectados.</p>';
    updateStart();
  }
  $('#players').onclick = e => {
    const k = e.target.closest('[data-kick]'); if (!k) return;
    const idx = players.findIndex(p => p.cid === k.dataset.kick); if (idx < 0) return;
    const [p] = players.splice(idx, 1);
    if (p.cid === 'local' && localMic) { localMic.stop(); localMic = null; $('#localMic').hidden = false; }
    if (p.conn) p.conn.close();
    renderPlayers();
  };
  function lobbyMeter(p) {
    const row = document.querySelector(`.pl[data-cid="${CSS.escape(p.cid)}"]`); if (!row) return;
    row.querySelector('.lvl i').style.width = Math.min(100, p.v * 600) + '%';
    row.querySelector('.nt').textContent = p.m > 0 ? noteName(p.m) : '–';
  }

  $('#localMic').onclick = async () => {
    if (players.length >= MAX_PLAYERS) { toast('Máximo 4 jugadores'); return; }
    try {
      const p = newPlayer('Pantalla', 'local');
      localMic = await openMic((m, v) => sample(p, m, v), () => 0.01);
      $('#localMic').hidden = true; renderPlayers();
    } catch { players.splice(players.findIndex(p => p.cid === 'local'), 1); toast('No se pudo abrir el micrófono de este dispositivo'); }
  };

  /* --- canciones --- */
  const demos = window.DEMO_SONGS.map(buildDemo);
  let custom = [];
  /* Canciones propias guardadas en el navegador de este equipo (IndexedDB) */
  const db = (() => {
    let p;
    const open = () => p || (p = new Promise((ok, ko) => {
      const r = indexedDB.open('duelo-de-voces', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('songs', { keyPath: 'id' });
      r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
    }));
    const tx = async (mode, fn) => { const d = await open(); return new Promise((ok, ko) => { const t = d.transaction('songs', mode); const req = fn(t.objectStore('songs')); t.oncomplete = () => ok(req && req.result); t.onerror = () => ko(t.error); }); };
    return { all: () => tx('readonly', st => st.getAll()), put: v => tx('readwrite', st => st.put(v)), del: id => tx('readwrite', st => st.delete(id)) };
  })();
  function songFromRecord(r) {
    const s = parseUltraStar(r.txt);
    s.id = r.id; s.audioUrl = URL.createObjectURL(r.audio); s.added = r.added || 0;
    return s;
  }
  (async () => {
    try {
      const recs = await db.all();
      recs.sort((a, b) => (b.added || 0) - (a.added || 0));
      for (const r of recs) { try { custom.push(songFromRecord(r)); } catch {} }
      if (recs.length) renderSongs();
    } catch {}
  })();
  let delArm = null;
  function renderSongs() {
    const all = [...custom, ...demos];
    $('#songList').innerHTML = all.map((s, i) => `<div class="song${s === song ? ' sel' : ''}" role="button" tabindex="0" data-i="${i}"><b>${esc(s.title)}</b><span>${esc(s.artist)}${s.demo ? ' · demo' : ''} · ${Math.round(s.duration)} s</span>${s.id ? `<button class="del" data-del="${esc(s.id)}" aria-label="Borrar canción">${delArm === s.id ? '¿Borrar?' : '✕'}</button>` : ''}</div>`).join('');
    $('#songList').onclick = async e => {
      const d = e.target.closest('[data-del]');
      if (d) {
        e.stopPropagation();
        const id = d.dataset.del;
        if (delArm !== id) { delArm = id; renderSongs(); return; }
        delArm = null;
        const i = custom.findIndex(c => c.id === id);
        if (i >= 0) { if (custom[i] === song) song = null; custom.splice(i, 1); }
        try { await db.del(id); } catch {}
        renderSongs(); updateStart(); toast('Canción borrada');
        return;
      }
      const b = e.target.closest('.song'); if (!b) return;
      delArm = null; song = all[+b.dataset.i]; renderSongs(); updateStart();
    };
    $('#songList').onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('song')) { e.preventDefault(); e.target.click(); } };
  }
  $('#fileIn').onchange = async e => {
    const files = [...e.target.files]; e.target.value = '';
    const txt = files.find(f => /\.txt$/i.test(f.name));
    const auds = files.filter(f => f.type.startsWith('audio/') || /\.(mp3|m4a|ogg|wav|aac|flac)$/i.test(f.name));
    if (!txt || !auds.length) { toast('Selecciona a la vez el .txt y su archivo de audio'); return; }
    try {
      const text = decodeText(await txt.arrayBuffer());
      const s0 = parseUltraStar(text);
      const aud = auds.find(f => f.name.toLowerCase() === s0.audioName.toLowerCase()) || auds[0];
      const rec = { id: (s0.artist + ' - ' + s0.title).toLowerCase(), txt: text, audio: aud, added: Date.now() };
      const s = songFromRecord(rec);
      const old = custom.findIndex(c => c.id === s.id);
      if (old >= 0) custom.splice(old, 1);
      custom.unshift(s); song = s; renderSongs(); updateStart();
      let saved = true;
      try { await db.put(rec); } catch { saved = false; }
      toast(saved ? `Canción guardada: ${s.title}. Seguirá aquí aunque recargues.` : `Canción cargada: ${s.title} (no se pudo guardar en este navegador)`, 4500);
    } catch (err) { toast(err.message || 'No se pudo leer la canción'); }
  };
  function updateStart() {
    const ok = song && players.length > 0;
    $('#start').disabled = !ok;
    $('#startHint').textContent = !song ? 'Elegid una canción.' : !players.length ? 'Conectad al menos un micro.' : `${players.length} jugador${players.length > 1 ? 'es' : ''} · ${song.title}`;
  }
  $('#lat').value = store.get('ddv-lat', '120');
  const latUpd = () => { $('#latV').textContent = $('#lat').value + ' ms'; store.set('ddv-lat', $('#lat').value); };
  $('#lat').oninput = latUpd; latUpd();
  $('#diff').value = store.get('ddv-diff3', '1.5'); if (!$('#diff').value) $('#diff').value = '1.5';
  $('#diff').onchange = () => store.set('ddv-diff3', $('#diff').value);

  /* --- partida --- */
  let G = null; // estado de la partida
  let actx = null;
  const getCtx = () => { if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)(); return actx; };

  function demoPlayer(s, guide) {
    const ctx = getCtx(); ctx.resume();
    const out = ctx.createGain(); out.gain.value = 0.9; out.connect(ctx.destination);
    const t0 = ctx.currentTime + 0.4;
    const { def, spb, off } = s.demo;
    const tone = (type, f, at, dur, vol) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type; o.frequency.value = f;
      g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(vol, at + 0.02);
      g.gain.setTargetAtTime(vol * 0.6, at + 0.05, 0.2); g.gain.setTargetAtTime(0, at + dur, 0.06);
      o.connect(g); g.connect(out); o.start(at); o.stop(at + dur + 0.4);
    };
    const hz = m => 440 * Math.pow(2, (m - 69) / 12);
    const click = (at, vol) => {
      const len = 0.03, b = ctx.createBuffer(1, ctx.sampleRate * len, ctx.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
      const src = ctx.createBufferSource(), g = ctx.createGain(), hp = ctx.createBiquadFilter();
      hp.type = 'highpass'; hp.frequency.value = 6000; g.gain.value = vol;
      src.buffer = b; src.connect(hp); hp.connect(g); g.connect(out); src.start(at);
    };
    // cuenta atrás + pulso
    const beats = def.lead + s.demo.totalBeats;
    for (let b = 0; b < beats; b++) click(t0 + b * spb, b < def.lead ? 0.5 : (b - def.lead) % def.meter === 0 ? 0.25 : 0.12);
    // acordes y bajo
    def.chords.forEach(([b, name], i) => {
      const nb = i + 1 < def.chords.length ? def.chords[i + 1][0] : s.demo.totalBeats;
      const at = t0 + off + b * spb, dur = (nb - b) * spb;
      CHORDS[name].forEach(m => tone('sine', hz(m + 12), at, dur, 0.05));
      tone('triangle', hz(CHORDS[name][0] - 12), at, Math.min(dur, spb * 1.5), 0.18);
    });
    if (guide) s.notes.forEach(n => tone('triangle', hz(n.midi), t0 + n.start, n.dur, 0.1));
    return { time: () => ctx.currentTime - t0, pause: () => ctx.suspend(), resume: () => ctx.resume(), stop: () => { out.gain.value = 0; out.disconnect(); } };
  }

  function filePlayer(s) {
    const a = new Audio(s.audioUrl);
    a.play().catch(() => toast('Pulsa la pantalla para empezar el audio'));
    return { time: () => a.currentTime, pause: () => a.pause(), resume: () => a.play(), stop: () => { a.pause(); a.src = ''; }, ended: () => a.ended, seek: x => { a.currentTime = x; }, el: a };
  }

  $('#start').onclick = () => {
    if (!song || !players.length) return;
    const tol = +$('#diff').value;
    const lat = +$('#lat').value / 1000;
    const pl = song.demo ? demoPlayer(song, $('#guide').value === '1') : filePlayer(song);
    song.anchors = loadAnchors(song);
    G = { song, tol, lat, pl, paused: false, evalIdx: 0, done: false };
    players.forEach(p => {
      Object.assign(p, { score: 0, notesPts: 0, linePts: 0, lineW: new Float64Array(song.lines.length), fills: new Map(), trail: [], lastT: null, popup: null, hit: false, rLine: -1 });
      send(p, { t: 'go', title: song.title });
    });
    show('game');
    resize();
    requestAnimationFrame(frame);
  };

  const syncKey = s => 'ddv-sync-' + s.title + '|' + s.artist;
  function loadAnchors(s) {
    try { const a = JSON.parse(store.get(syncKey(s), 'null')); if (Array.isArray(a)) return a.filter(x => isFinite(x.at) && isFinite(x.off)); } catch {}
    const old = +(store.get('ddv-off-' + s.title + '|' + s.artist, '0')) || 0; // ajuste de versiones anteriores
    return old ? [{ at: 0, off: old }] : [];
  }
  function saveAnchors(s) { store.set(syncKey(s), JSON.stringify(s.anchors)); }
  function offNow() {
    if (!G || !G.song.anchors) return 0;
    const now = G.pl.time(); let o = 0;
    for (const a of G.song.anchors) { if (a.at <= now) o = a.off; else break; }
    return o;
  }
  function noteAt(t) {
    const L = G.song.lines;
    for (let i = 0; i < L.length; i++) {
      const l = L[i];
      if (t < l.start - 0.001) return { li: i, n: null };
      if (t < l.end) { for (const n of l.notes) if (t >= n.start && t < n.end) return { li: i, n }; return { li: i, n: null }; }
    }
    return { li: L.length, n: null };
  }

  function sample(p, m, v) {
    p.m = m; p.v = v;
    if (!G) { lobbyMeter(p); return; }
    if (G.paused || G.done || !p.lineW) return;
    const t = G.pl.time() - G.lat - offNow();
    const dt = p.lastT == null ? 0 : Math.max(0, Math.min(0.1, t - p.lastT));
    p.lastT = t;
    // Crédito por una nota: 1 si está dentro de la tolerancia, 0,5 si se queda cerca
    const credit = nt => {
      if (!nt || nt.kind === 'f' || m <= 0) return 0;
      if (nt.kind === 'r') return 1;
      const a = Math.abs(fold(m - nt.midi));
      return a <= G.tol ? 1 : a <= G.tol + 0.5 ? 0.3 : 0;
    };
    let { li, n } = noteAt(t);
    let c = credit(n);
    // Margen de tiempo: si entras un poco antes o después de la nota, también cuenta
    if (c < 1 && m > 0) for (const dtt of [-0.15, 0.15]) {
      const o = noteAt(t + dtt), oc = credit(o.n);
      if (oc > c) { c = oc; n = o.n; li = o.li; }
    }
    const hit = c >= 1;
    let disp = null;
    const line = G.song.lines[Math.min(li, G.song.lines.length - 1)];
    if (m > 0) {
      if (n) disp = n.midi + fold(m - n.midi);
      else if (line) { const ce = (line.lo + line.hi) / 2; disp = ce + fold(m - ce); }
    }
    if (c > 0 && dt > 0) {
      const w = (n.gold ? 2 : 1) * c;
      p.notesPts = Math.min(9000, p.notesPts + 9000 * dt * w / G.song.W);
      p.lineW[li] += dt * w;
      if (hit) {
      let f = p.fills.get(n); if (!f) { f = []; p.fills.set(n, f); }
      const last = f[f.length - 1];
      if (last && t - dt - last[1] < 0.08) last[1] = t; else f.push([t - dt, t]);
      }
    }
    p.hit = hit;
    if (p.rLine !== li) { p.trail = []; p.rLine = li; }
    if (disp != null) p.trail.push({ t, p: disp, hit });
    p.score = Math.round(p.notesPts + p.linePts);
    send(p, { t: 's', s: p.score, h: hit ? 1 : 0, n: n && n.kind !== 'f' ? n.midi : null });
  }

  function rating(r) { return r >= 0.9 ? '¡Perfecto!' : r >= 0.7 ? '¡Genial!' : r >= 0.5 ? '¡Bien!' : r >= 0.3 ? 'Regular' : 'Flojito…'; }

  function evaluateLines(t) {
    const L = G.song.lines;
    while (G.evalIdx < L.length && t > L[G.evalIdx].end + 0.15) {
      const i = G.evalIdx++, l = L[i];
      if (!l.W) continue;
      for (const p of players) {
        const r = Math.min(1, p.lineW[i] / l.W / 0.85);
        p.linePts += 1000 / G.song.scoredLines * Math.max(0, Math.min(1, (r - 0.2) / 0.7));
        p.score = Math.round(p.notesPts + p.linePts);
        p.popup = { txt: rating(r), until: performance.now() + 1600, good: r >= 0.7 };
        send(p, { t: 'r', txt: rating(r) });
      }
    }
  }

  /* --- dibujo --- */
  const cv = $('#cv'), cx = cv.getContext('2d');
  const VW = 1920, VH = 1080;
  let scale = 1, offX = 0, offY = 0;
  function resize() {
    const dpr = window.devicePixelRatio || 1;
    cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
    scale = Math.min(innerWidth / VW, innerHeight / VH);
    offX = (innerWidth - VW * scale) / 2; offY = (innerHeight - VH * scale) / 2;
    cx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * offX, dpr * offY);
  }
  addEventListener('resize', () => { if (G) resize(); });

  function rr(x, y, w, h, r) { cx.beginPath(); cx.roundRect ? cx.roundRect(x, y, w, h, r) : cx.rect(x, y, w, h); }
  const FONT = '"Baloo 2", system-ui, sans-serif';

  function frame() {
    if (!G) return;
    const now = G.pl.time();
    const t = now - G.lat - offNow();
    if (!G.paused) evaluateLines(t);
    // fondo
    cx.save(); cx.setTransform(1, 0, 0, 1, 0, 0); cx.fillStyle = '#0b0f26'; cx.fillRect(0, 0, cv.width, cv.height); cx.restore();
    const g = cx.createLinearGradient(0, 0, VW, VH); g.addColorStop(0, '#16205a'); g.addColorStop(1, '#2a1748');
    cx.fillStyle = g; cx.fillRect(0, 0, VW, VH);

    const s = G.song;
    // cabecera
    cx.fillStyle = '#fff'; cx.font = `800 44px ${FONT}`; cx.textBaseline = 'middle'; cx.textAlign = 'left';
    cx.fillText(s.title, 40, 50);
    const tw0 = cx.measureText(s.title).width;
    cx.fillStyle = '#aab0d6'; cx.font = `500 28px ${FONT}`;
    cx.fillText(s.artist, 40 + tw0 + 20, 54);
    const so = offNow(); if (so) { cx.fillStyle = '#ffc93c'; cx.font = `700 24px ${FONT}`; cx.textAlign = 'center'; cx.fillText(`Desfase letra: ${so > 0 ? '+' : ''}${so.toFixed(1).replace('.', ',')} s`, VW / 2, 54); cx.textAlign = 'left'; }
    const prog = Math.max(0, Math.min(1, now / s.duration));
    rr(40, 88, VW - 80, 8, 4); cx.fillStyle = 'rgba(255,255,255,.12)'; cx.fill();
    rr(40, 88, (VW - 80) * prog, 8, 4); cx.fillStyle = '#ffc93c'; cx.fill();

    // línea actual
    let li = s.lines.findIndex(l => t < l.end + 0.1); if (li < 0) li = s.lines.length - 1;
    const line = s.lines[li];
    let lo = line.lo - 2, hi = line.hi + 2;
    if (hi - lo < 12) { const c = (lo + hi) / 2; lo = c - 6; hi = c + 6; }
    const n = players.length || 1;
    const top = 120, bottom = 800, gap = 16;
    const laneH = (bottom - top - gap * (n - 1)) / n;
    const X0 = 330, X1 = VW - 50;
    const span = Math.max(0.5, line.end - line.start);
    const X = tt => X0 + (tt - line.start) / span * (X1 - X0);

    players.forEach((p, k) => {
      const y0 = top + k * (laneH + gap);
      rr(30, y0, VW - 60, laneH, 18); cx.fillStyle = 'rgba(255,255,255,.05)'; cx.fill();
      // nombre y puntos
      cx.fillStyle = p.color; rr(30, y0, 12, laneH, 6); cx.fill();
      cx.textAlign = 'left'; cx.fillStyle = '#fff'; cx.font = `700 ${Math.min(40, laneH * 0.22)}px ${FONT}`;
      cx.fillText(p.name, 62, y0 + laneH * 0.3);
      cx.fillStyle = p.color; cx.font = `800 ${Math.min(64, laneH * 0.32)}px ${FONT}`;
      cx.fillText(String(p.score ?? 0).padStart(4, '0'), 62, y0 + laneH * 0.66);
      if (!p.online) { cx.fillStyle = '#ff8080'; cx.font = `500 22px ${FONT}`; cx.fillText('sin conexión', 62, y0 + laneH * 0.88); }

      const yp = m => y0 + laneH - 14 - (Math.max(lo, Math.min(hi, m)) - lo) / (hi - lo) * (laneH - 28);
      const unit = (laneH - 28) / (hi - lo);
      const bh = Math.max(12, Math.min(34, unit * 0.9));
      // guías
      cx.strokeStyle = 'rgba(255,255,255,.05)'; cx.lineWidth = 1;
      for (let m = Math.ceil(lo); m <= hi; m += 2) { cx.beginPath(); cx.moveTo(X0, yp(m)); cx.lineTo(X1, yp(m)); cx.stroke(); }
      // barras de notas
      for (const nt of line.notes) {
        if (nt.kind === 'f') continue;
        const x = X(nt.start), w = Math.max(6, X(nt.end) - x), y = yp(nt.midi) - bh / 2;
        rr(x, y, w, bh, bh / 2); cx.fillStyle = 'rgba(255,255,255,.14)'; cx.fill();
        cx.lineWidth = nt.gold ? 3 : 2; cx.strokeStyle = nt.gold ? '#ffc93c' : 'rgba(255,255,255,.55)'; cx.stroke();
        const f = p.fills && p.fills.get(nt);
        if (f) {
          cx.save(); rr(x, y, w, bh, bh / 2); cx.clip();
          cx.fillStyle = nt.gold ? '#ffd75e' : p.color;
          for (const [a, b] of f) cx.fillRect(X(a), y, Math.max(2, X(b) - X(a)), bh);
          cx.restore();
        }
      }
      // rastro de la voz
      if (p.trail) {
        for (let i = 1; i < p.trail.length; i++) {
          const A = p.trail[i - 1], B = p.trail[i];
          if (B.t - A.t > 0.15 || Math.abs(B.p - A.p) > 1.5) continue;
          cx.strokeStyle = B.hit ? '#fff' : p.color + '99'; cx.lineWidth = B.hit ? 5 : 3;
          cx.beginPath(); cx.moveTo(X(A.t), yp(A.p)); cx.lineTo(X(B.t), yp(B.p)); cx.stroke();
        }
        const L = p.trail[p.trail.length - 1];
        if (L && t - L.t < 0.15) { cx.fillStyle = p.hit ? '#fff' : p.color; cx.beginPath(); cx.arc(X(L.t), yp(L.p), 9, 0, 7); cx.fill(); }
      }
      // cursor
      if (t >= line.start - 0.3) { const xc = Math.min(X1, Math.max(X0, X(t))); cx.strokeStyle = 'rgba(255,201,60,.55)'; cx.lineWidth = 3; cx.beginPath(); cx.moveTo(xc, y0 + 6); cx.lineTo(xc, y0 + laneH - 6); cx.stroke(); }
      // valoración
      if (p.popup && performance.now() < p.popup.until) {
        const a = Math.min(1, (p.popup.until - performance.now()) / 400);
        cx.globalAlpha = a; cx.textAlign = 'right'; cx.font = `800 ${Math.min(56, laneH * 0.3)}px ${FONT}`;
        cx.fillStyle = p.popup.good ? '#ffc93c' : '#cfd3f5'; cx.fillText(p.popup.txt, X1 - 10, y0 + laneH * 0.2 + 10);
        cx.globalAlpha = 1;
      }
    });

    // letra
    cx.textAlign = 'left';
    const drawLyric = (l, y, size, active) => {
      cx.font = `800 ${size}px ${FONT}`;
      const parts = l.notes.map(nt => ({ nt, w: cx.measureText(nt.text).width }));
      const tw = parts.reduce((a, b) => a + b.w, 0);
      let x = (VW - Math.min(tw, VW - 80)) / 2;
      const sc = tw > VW - 80 ? (VW - 80) / tw : 1;
      cx.save(); cx.translate(x, y); cx.scale(sc, 1); x = 0;
      for (const { nt, w } of parts) {
        cx.fillStyle = active ? '#ffffff' : 'rgba(255,255,255,.45)';
        if (nt.kind === 'f') cx.font = `italic 700 ${size}px ${FONT}`; else cx.font = `800 ${size}px ${FONT}`;
        cx.fillText(nt.text, x, 0);
        if (active && t > nt.start) {
          const fr = Math.min(1, (t - nt.start) / nt.dur);
          cx.save(); cx.beginPath(); cx.rect(x, -size, w * fr, size * 2); cx.clip();
          cx.fillStyle = nt.gold ? '#ffd75e' : '#ffc93c'; cx.fillText(nt.text, x, 0); cx.restore();
        }
        x += w;
      }
      cx.restore();
    };
    rr(30, 830, VW - 60, 220, 22); cx.fillStyle = 'rgba(0,0,0,.28)'; cx.fill();
    drawLyric(line, 905, 76, true);
    if (s.lines[li + 1]) drawLyric(s.lines[li + 1], 995, 50, false);

    // cuenta atrás
    const first = s.lines[0].start;
    if (t < first - 0.2) {
      const left = first - t;
      cx.textAlign = 'center'; cx.fillStyle = '#ffc93c'; cx.font = `800 120px ${FONT}`;
      cx.fillText(left <= 3 ? String(Math.ceil(left)) : `Empieza en ${Math.ceil(left)} s`, VW / 2, 460);
    }

    if (G.paused) { requestAnimationFrame(frame); return; }
    const ended = G.pl.ended ? G.pl.ended() : now > s.duration;
    if (ended && !G.done) { finish(); return; }
    requestAnimationFrame(frame);
  }

  function finish() {
    G.done = true; evaluateLines(1e9); G.pl.stop();
    const ranked = [...players].sort((a, b) => b.score - a.score);
    const title = s => s >= 8000 ? '¡Superestrella!' : s >= 6000 ? 'Estrella' : s >= 4000 ? 'Prometedor' : s >= 2000 ? 'Aficionado' : 'Desafinado';
    ranked.forEach((p, i) => send(p, { t: 'end', s: p.score, pos: i + 1 }));
    $('#resTitle').textContent = ranked.length > 1 ? `¡Gana ${ranked[0].name}!` : 'Resultado';
    $('#resList').innerHTML = ranked.map((p, i) => `<div class="r" style="border-color:${p.color}"><span class="pos">${i + 1}º</span><span class="who"><b>${esc(p.name)}</b><span>${title(p.score)}</span></span><span class="pts" style="color:${p.color}">${p.score}</span></div>`).join('');
    G = null;
    show('results');
  }
  $('#again').onclick = () => { show('lobby'); renderPlayers(); renderSongs(); };

  function pause(on) {
    if (!G || G.done) return;
    G.paused = on; $('#pauseMenu').hidden = !on;
    on ? G.pl.pause() : G.pl.resume();
    players.forEach(p => p.lastT = null);
  }
  $('#pauseBtn').onclick = () => pause(true);
  $('#resume').onclick = () => pause(false);
  $('#quit').onclick = () => { if (G) { G.pl.stop(); G = null; } $('#pauseMenu').hidden = true; show('lobby'); renderPlayers(); };
  $('#fsBtn').onclick = () => { const d = document.documentElement; (document.fullscreenElement ? document.exitFullscreen() : (d.requestFullscreen || d.webkitRequestFullscreen).call(d))?.catch?.(() => {}); };
  // Sincronización de la letra: puntos de ajuste guardados por canción.
  // Cada ajuste vale desde el momento de la canción en que se hizo hasta el siguiente ajuste,
  // así se puede corregir un desfase que aparece a mitad de canción sin estropear el principio.
  function shiftLyrics(d) {
    if (!G) return;
    const s = G.song, now = G.pl.time();
    const nv = Math.round((offNow() + d) * 10) / 10;
    const near = s.anchors.find(a => Math.abs(a.at - now) < 4);
    if (near) near.off = nv; else { s.anchors.push({ at: Math.max(0, Math.round(now * 10) / 10), off: nv }); s.anchors.sort((a, b) => a.at - b.at); }
    saveAnchors(s);
    players.forEach(p => p.lastT = null);
    toast(nv === 0 ? 'Letra sin desfase desde aquí' : `Letra ${nv > 0 ? 'retrasada' : 'adelantada'} ${Math.abs(nv).toFixed(1).replace('.', ',')} s desde aquí`, 1500);
  }
  $('#rewind').onclick = () => rewind();
  function rewind() {
    if (!G || !G.pl.seek) return;
    G.pl.seek(Math.max(0, G.pl.time() - 10));
    players.forEach(p => { p.lastT = null; p.trail = []; });
  }
  $('#resetSync').onclick = () => {
    if (!G) return;
    G.song.anchors = []; saveAnchors(G.song);
    toast('Sincronización borrada: la letra vuelve a ir según el archivo .txt', 2500);
  };
  document.querySelectorAll('[data-shift]').forEach(b => b.onclick = () => shiftLyrics(+b.dataset.shift));
  addEventListener('keydown', e => {
    if (!G) return;
    if (e.key === 'Escape' || e.key === ' ') { e.preventDefault(); pause(!G.paused); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); shiftLyrics(e.shiftKey ? 1 : 0.1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); shiftLyrics(e.shiftKey ? -1 : -0.1); }
    else if (e.key === 'Backspace') { e.preventDefault(); rewind(); }
  });

  newRoom();
  renderPlayers();
  renderSongs();
  // Debug para pruebas automatizadas
  window.__ddv = { players, get G() { return G; } };
}

/* ---------------- arranque ---------------- */
const sala = (params.get('sala') || '').toUpperCase();
if (/^[A-Z]{4}$/.test(sala)) startMicClient(sala);
else if (params.get('modo') === 'pantalla') startHost();
else home();
}
