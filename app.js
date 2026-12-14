/* Faísca English — app de estudo de inglês (funciona offline, dados ficam só no celular) */
'use strict';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pick = a => a[Math.floor(Math.random() * a.length)];
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const words = s => s.toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9' ]/g, ' ').split(/\s+/).filter(Boolean);
const dayStr = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const DAY = 86400000;

/* ---------------- ESTADO ---------------- */
const KEY = 'faisca-english-v1';
const LEVEL_WINDOW = 25, LEVEL_UP_HITS = 20;
const defaults = () => ({
  name: '', onboarded: false, level: 2, xp: 0, streak: 0, lastDay: null,
  days: {}, lessons: 0, answered: 0, correct: 0, speaks: 0, perfects: 0, reviews: 0,
  win: [], stats: {}, skills: {}, known: [], badges: [], levelUps: 0,
  settings: { goal: 50, accent: 'en-GB', rate: 0.9, sound: true, autoplay: true, speakLesson: true }
});
let S = load();
function load() {
  try { const d = JSON.parse(localStorage.getItem(KEY)); if (d) return { ...defaults(), ...d, settings: { ...defaults().settings, ...d.settings } }; } catch (e) {}
  return defaults();
}
function save() { localStorage.setItem(KEY, JSON.stringify(S)); }
const qid = q => q.t + '|' + (q.q || q.pt) + '|' + (q.o ? q.o.join('/') : q.en);
BANK.forEach(q => { q.id = qid(q); });

/* ---------------- VOZ (falar e ouvir) ---------------- */
const TTS = 'speechSynthesis' in window;
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let voices = [];
function loadVoices() { if (TTS) voices = speechSynthesis.getVoices(); }
if (TTS) { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }
function voiceFor(lang) {
  const en = voices.filter(v => v.lang && v.lang.replace('_', '-').toLowerCase().startsWith('en'));
  const exact = en.filter(v => v.lang.replace('_', '-').toLowerCase() === lang.toLowerCase());
  const pref = exact.find(v => /google|natural|online/i.test(v.name)) || exact[0];
  return pref || en[0] || null;
}
function say(text, slow = false) {
  if (!TTS || !text) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = S.settings.accent;
  const v = voiceFor(S.settings.accent); if (v) u.voice = v;
  u.rate = slow ? Math.max(0.5, S.settings.rate - 0.35) : S.settings.rate;
  speechSynthesis.speak(u);
}
let rec = null;
function listen(onResult, onEnd) {
  if (!SR) return false;
  try { if (rec) rec.abort(); } catch (e) {}
  rec = new SR();
  rec.lang = S.settings.accent; rec.interimResults = false; rec.maxAlternatives = 4; rec.continuous = false;
  rec.onresult = e => { const alts = [...e.results[0]].map(a => a.transcript); onResult(alts); };
  rec.onerror = e => onEnd(e.error);
  rec.onend = () => onEnd(null);
  rec.start();
  return true;
}
// compara o que foi dito com a frase-alvo, palavra por palavra (em ordem)
function compare(target, heard) {
  const t = words(target), h = words(heard);
  const dp = Array.from({ length: t.length + 1 }, () => Array(h.length + 1).fill(0));
  for (let i = 1; i <= t.length; i++) for (let j = 1; j <= h.length; j++)
    dp[i][j] = t[i - 1] === h[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
  const hit = Array(t.length).fill(false);
  let i = t.length, j = h.length;
  while (i > 0 && j > 0) { if (t[i - 1] === h[j - 1]) { hit[i - 1] = true; i--; j--; } else if (dp[i - 1][j] >= dp[i][j - 1]) i--; else j--; }
  return { score: t.length ? dp[t.length][h.length] / t.length : 0, hit };
}

/* ---------------- SONS ---------------- */
let actx;
function tone(freqs, dur = 0.12, type = 'sine', gap = 0.09) {
  if (!S.settings.sound) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    freqs.forEach((f, i) => {
      const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime + i * gap;
      o.type = type; o.frequency.value = f; o.connect(g); g.connect(actx.destination);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.start(t); o.stop(t + dur + 0.02);
    });
  } catch (e) {}
}
const sfx = {
  ok: () => tone([660, 880], 0.14, 'triangle'),
  no: () => { tone([220, 180], 0.18, 'sawtooth', 0.12); if (navigator.vibrate) navigator.vibrate(120); },
  win: () => tone([523, 659, 784, 1047], 0.18, 'triangle', 0.12),
  tap: () => tone([520], 0.05, 'sine')
};

/* ---------------- CONFETES ---------------- */
const cv = $('#confetti'), cx = cv.getContext('2d'); let parts = [], raf;
function confetti(n = 140) {
  cv.width = innerWidth; cv.height = innerHeight;
  const colors = ['#7C3AED', '#EC4899', '#F97316', '#FACC15', '#14B8A6', '#3B82F6', '#22C55E'];
  for (let i = 0; i < n; i++) parts.push({ x: innerWidth / 2 + (Math.random() - .5) * 120, y: innerHeight * .35, vx: (Math.random() - .5) * 14, vy: -Math.random() * 14 - 4, r: Math.random() * 6 + 4, c: pick(colors), a: Math.random() * 6, va: (Math.random() - .5) * .3, life: 0 });
  cancelAnimationFrame(raf); (function f() {
    cx.clearRect(0, 0, cv.width, cv.height);
    parts.forEach(p => { p.x += p.vx; p.y += p.vy; p.vy += .35; p.vx *= .99; p.a += p.va; p.life++; cx.save(); cx.translate(p.x, p.y); cx.rotate(p.a); cx.fillStyle = p.c; cx.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2); cx.restore(); });
    parts = parts.filter(p => p.y < cv.height + 20 && p.life < 300);
    if (parts.length) raf = requestAnimationFrame(f); else cx.clearRect(0, 0, cv.width, cv.height);
  })();
}

/* ---------------- MASCOTE (dragão Faísca) ---------------- */
const MASCOT = `<svg class="mascot" viewBox="0 0 120 120" aria-hidden="true">
  <defs>
    <linearGradient id="mb" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#34D399"/><stop offset="1" stop-color="#0EA5E9"/></linearGradient>
    <linearGradient id="mw" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F472B6"/><stop offset="1" stop-color="#A855F7"/></linearGradient>
    <radialGradient id="mf"><stop offset="0" stop-color="#FDE68A"/><stop offset=".6" stop-color="#FB923C"/><stop offset="1" stop-color="#F43F5E"/></radialGradient>
  </defs>
  <path class="wing-l" d="M44 62 C20 40 8 58 14 72 C22 66 30 72 44 74 Z" fill="url(#mw)"/>
  <path class="wing-r" d="M76 62 C100 40 112 58 106 72 C98 66 90 72 76 74 Z" fill="url(#mw)"/>
  <path d="M84 96 C100 100 108 92 104 82 C110 88 112 100 98 106 C90 108 84 104 80 100 Z" fill="url(#mb)"/>
  <ellipse cx="60" cy="84" rx="28" ry="26" fill="url(#mb)"/>
  <ellipse cx="60" cy="90" rx="17" ry="16" fill="#FEF3C7"/>
  <path d="M50 84 h20 M49 91 h22 M51 98 h18" stroke="#FCD34D" stroke-width="2" stroke-linecap="round"/>
  <ellipse cx="46" cy="108" rx="9" ry="5" fill="#0EA5E9"/><ellipse cx="74" cy="108" rx="9" ry="5" fill="#0EA5E9"/>
  <path d="M42 30 L38 14 L50 26 Z M78 30 L82 14 L70 26 Z" fill="#FACC15"/>
  <circle cx="60" cy="48" r="27" fill="url(#mb)"/>
  <ellipse cx="60" cy="60" rx="14" ry="9" fill="#A7F3D0"/>
  <circle cx="55" cy="59" r="1.8" fill="#047857"/><circle cx="65" cy="59" r="1.8" fill="#047857"/>
  <g class="eyes"><circle cx="49" cy="46" r="8" fill="#fff"/><circle cx="71" cy="46" r="8" fill="#fff"/>
    <circle cx="50" cy="47" r="4.6" fill="#2E1065"/><circle cx="72" cy="47" r="4.6" fill="#2E1065"/>
    <circle cx="51.6" cy="45" r="1.6" fill="#fff"/><circle cx="73.6" cy="45" r="1.6" fill="#fff"/></g>
  <circle cx="40" cy="56" r="4" fill="#F9A8D4" opacity=".8"/><circle cx="80" cy="56" r="4" fill="#F9A8D4" opacity=".8"/>
  <path d="M54 65 Q60 70 66 65" stroke="#047857" stroke-width="2.4" fill="none" stroke-linecap="round"/>
  <path class="flame" d="M60 4 C66 12 66 18 60 22 C54 18 54 12 60 4 Z" fill="url(#mf)"/>
</svg>`;
let mascotN = 0;
function mountMascots() {
  $$('[data-mascot]').forEach(el => { const n = ++mascotN; el.innerHTML = MASCOT.replace(/id="(m[bwf])"/g, `id="$1${n}"`).replace(/url\(#(m[bwf])\)/g, `url(#$1${n})`); });
}
function mascotMood(mood) {
  $$('.mascot').forEach(m => { m.classList.remove('happy', 'sad'); void m.offsetWidth; m.classList.add(mood); });
}

/* ---------------- NAVEGAÇÃO ---------------- */
let current = 'home';
function go(name) {
  if (rec) try { rec.abort(); } catch (e) {}
  if (TTS) speechSynthesis.cancel();
  if (current === 'lesson' && name !== 'lesson') { $('#lesson-body').innerHTML = ''; $('#feedback').className = 'feedback'; }
  if (name !== 'speak') $('#speak-body').innerHTML = '';
  current = name;
  $$('.screen').forEach(s => s.classList.toggle('active', s.id === 'screen-' + name));
  $$('#tabbar button').forEach(b => b.classList.toggle('on', b.dataset.go === name));
  document.body.classList.toggle('no-nav', ['onboard', 'lesson', 'result'].includes(name));
  scrollTo(0, 0);
  ({ home: renderHome, speak: renderSpeak, words: renderWords, progress: renderProgress }[name] || (() => {}))();
}
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(t._h); t._h = setTimeout(() => { t.hidden = true; }, 2600); }

/* ---------------- XP, SEQUÊNCIA, CONQUISTAS ---------------- */
function addXP(n) {
  S.xp += n; const d = dayStr(); S.days[d] = (S.days[d] || 0) + n;
  if (S.lastDay !== d) {
    const y = dayStr(new Date(Date.now() - DAY));
    S.streak = S.lastDay === y ? S.streak + 1 : 1; S.lastDay = d;
  }
  save();
}
function streakNow() { const y = dayStr(new Date(Date.now() - DAY)); return (S.lastDay === dayStr() || S.lastDay === y) ? S.streak : 0; }
const BADGES = [
  { id: 'first', ico: '🎉', name: 'Primeira lição', ok: () => S.lessons >= 1 },
  { id: 'st3', ico: '🔥', name: '3 dias seguidos', ok: () => S.streak >= 3 },
  { id: 'st7', ico: '☄️', name: '7 dias seguidos', ok: () => S.streak >= 7 },
  { id: 'xp100', ico: '⭐', name: '100 XP', ok: () => S.xp >= 100 },
  { id: 'xp500', ico: '🌟', name: '500 XP', ok: () => S.xp >= 500 },
  { id: 'xp1000', ico: '💫', name: '1000 XP', ok: () => S.xp >= 1000 },
  { id: 'sp1', ico: '🎤', name: 'Primeira fala', ok: () => S.speaks >= 1 },
  { id: 'sp25', ico: '🎙️', name: '25 falas', ok: () => S.speaks >= 25 },
  { id: 'perfect', ico: '💯', name: 'Lição perfeita', ok: () => S.perfects >= 1 },
  { id: 'lvl', ico: '🚀', name: 'Subiu de nível', ok: () => S.levelUps >= 1 },
  { id: 'words', ico: '📚', name: '15 palavras', ok: () => S.known.length >= 15 },
  { id: 'review', ico: '🔁', name: 'Revisou erros', ok: () => S.reviews >= 1 }
];
function checkBadges() {
  const fresh = BADGES.filter(b => !S.badges.includes(b.id) && b.ok());
  fresh.forEach(b => S.badges.push(b.id)); if (fresh.length) save();
  return fresh;
}

/* ---------------- MOTOR ADAPTATIVO ---------------- */
function skillErr(sk) { const s = S.skills[sk]; if (!s || s.r + s.w < 3) return 0.5; return s.w / (s.r + s.w); }
function weightOf(q) {
  const st = S.stats[q.id];
  let w = 1 + 2 * skillErr(q.sk);
  if (!st) w += 1.2;                           // nunca vista
  else if (st.due > Date.now()) w *= 0.15;     // acertou recentemente, pode esperar
  return w;
}
function weightedPick(pool, n, taken) {
  const out = []; let cand = pool.filter(q => !taken.has(q.id));
  while (out.length < n && cand.length) {
    const tot = cand.reduce((s, q) => s + weightOf(q), 0); let r = Math.random() * tot;
    const i = cand.findIndex(q => (r -= weightOf(q)) <= 0);
    const q = cand.splice(i < 0 ? 0 : i, 1)[0]; out.push(q); taken.add(q.id);
  }
  return out;
}
function dueMistakes(maxLv = S.level + 1) {
  return BANK.filter(q => { const s = S.stats[q.id]; return s && s.w > 0 && s.box < 3 && s.due <= Date.now() && q.lv <= maxLv; })
    .sort((a, b) => S.stats[a.id].box - S.stats[b.id].box);
}
function asStep(q, kind) {
  if (q.t === 'mc') return { kind: 'mc', q };
  if (kind) return { kind, q };
  return { kind: TTS && Math.random() < 0.35 ? 'listen' : 'build', q };
}
function buildLesson(mode) {
  const L = S.level, taken = new Set(); let items = [];
  if (mode === 'review') {
    items = dueMistakes(5).slice(0, 10);
    if (!items.length) items = BANK.filter(q => S.stats[q.id] && S.stats[q.id].w > 0).sort((a, b) => S.stats[a.id].box - S.stats[b.id].box).slice(0, 10);
    return shuffle(items).map(q => asStep(q));
  }
  if (mode === 'listen') {
    const pool = BANK.filter(q => q.t === 'build' && q.lv <= L + 1 && q.lv >= L - 1);
    return weightedPick(pool, 8, taken).map(q => asStep(q, 'listen'));
  }
  const due = dueMistakes().slice(0, 3); due.forEach(q => taken.add(q.id)); items.push(...due);
  const need = 10 - items.length;
  const cur = BANK.filter(q => q.lv === L), low = BANK.filter(q => q.lv < L), high = BANK.filter(q => q.lv === L + 1);
  let nHigh = high.length ? Math.round(need * 0.15) : 0, nLow = low.length ? Math.round(need * 0.25) : 0;
  items.push(...weightedPick(high, nHigh, taken), ...weightedPick(low, nLow, taken));
  items.push(...weightedPick(cur, 10 - items.length, taken));
  if (items.length < 10) items.push(...weightedPick(BANK.filter(q => q.lv <= L + 1), 10 - items.length, taken));
  // garante pelo menos 4 exercícios de montar frase (a maior dificuldade dela)
  let nb = items.filter(q => q.t === 'build').length;
  if (nb < 4) {
    const extra = weightedPick(BANK.filter(q => q.t === 'build' && q.lv <= L && q.lv >= L - 1), 4 - nb, taken);
    extra.forEach(b => { const i = items.map(q => q.t).lastIndexOf('mc'); if (i >= due.length) items[i] = b; });
  }
  const steps = shuffle(items).map(q => asStep(q));
  if (S.settings.speakLesson && SR) {
    const sp = BANK.filter(q => q.t === 'build' && q.lv <= L && !taken.has(q.id));
    if (sp.length) steps.splice(Math.min(6, steps.length), 0, { kind: 'speak', q: pick(sp) });
  }
  return steps;
}
function record(q, ok) {
  const st = S.stats[q.id] || { s: 0, r: 0, w: 0, box: 0, due: 0 };
  st.s++; if (ok) { st.r++; st.box = Math.min(st.box + 1, 5); st.due = Date.now() + [0, 1, 2, 4, 8, 16][st.box] * DAY; }
  else { st.w++; st.box = 0; st.due = Date.now(); }
  S.stats[q.id] = st;
  const sk = S.skills[q.sk] || { r: 0, w: 0 }; ok ? sk.r++ : sk.w++; S.skills[q.sk] = sk;
  S.answered++; if (ok) S.correct++;
  if (q.lv === S.level) { S.win.push(ok ? 1 : 0); if (S.win.length > LEVEL_WINDOW) S.win.shift(); }
  save();
}
function levelCheck() {
  const hits = S.win.reduce((a, b) => a + b, 0);
  if (S.level < 5 && hits >= LEVEL_UP_HITS) { S.level++; S.win = []; S.levelUps++; save(); return 'up'; }
  if (S.level > 1 && S.win.length >= 15 && hits / S.win.length < 0.4) { S.level--; S.win = []; save(); return 'down'; }
  return null;
}

/* ---------------- LIÇÃO ---------------- */
let L = null;
const PRAISE = ['Great job! 🎉', 'Awesome! ✨', 'Perfect! 💯', 'You rock! 🤘', 'Amazing! 🌟', 'Well done! 👏', 'Brilliant! 💜', 'Nailed it! 🔥'];
const OOPS = ['Quase! 💪', 'Não foi dessa vez 🙈', 'Errar faz parte! 🌱', 'Vamos de novo? 💜'];
function startLesson(mode) {
  const steps = buildLesson(mode);
  if (!steps.length) { toast(mode === 'review' ? 'Nenhum erro para revisar! 🎉' : 'Sem exercícios agora'); return; }
  L = { mode, steps, i: 0, ok: 0, total: 0, xp: 0, combo: 0, retried: new Set(), level0: S.level };
  go('lesson'); renderStep();
}
function renderStep() {
  const st = L.steps[L.i]; const body = $('#lesson-body');
  $('#lesson-bar').style.width = (L.i / L.steps.length * 100) + '%';
  $('#feedback').className = 'feedback';
  const theme = THEMES[st.q.th] || THEMES.daily;
  const chip = (txt) => `<span class="q-kind">${theme.icon} ${txt}</span>`;
  if (st.kind === 'mc') {
    const q = st.q, isBlank = q.q.includes('___');
    const opts = q.o.map((o, i) => ({ o, i }));
    const order = shuffle(opts);
    body.innerHTML = `<div class="q-card">${chip(isBlank ? 'Complete a frase' : 'Escolha a resposta')}
      <p class="q-text">${esc(q.q).replace('___', '<span class="blank">?</span>')}</p>
      <p class="q-sub">${theme.name}</p>
      <div class="options">${order.map(x => `<button class="opt" data-i="${x.i}">${esc(x.o)}</button>`).join('')}</div></div>`;
    $$('.opt', body).forEach(b => b.onclick = () => {
      const i = +b.dataset.i, ok = i === q.a;
      $$('.opt', body).forEach(x => { x.disabled = true; if (+x.dataset.i === q.a) x.classList.add('right'); });
      if (!ok) b.classList.add('wrong');
      if (isBlank) $('.blank', body).textContent = q.o[q.a];
      const full = isBlank && !q.o[q.a].startsWith('(') ? q.q.replace('___', q.o[q.a]) : (isBlank ? q.q.replace(' ___', '') : '');
      answer(ok, ok ? q.ex : `Resposta certa: <b>${esc(q.o[q.a])}</b>`, ok ? '' : q.ex, full);
    });
  } else if (st.kind === 'build' || st.kind === 'listen') {
    const q = st.q, target = q.en.replace(/[.,?!]/g, '').split(' ');
    const tiles = shuffle([...target, ...q.x]).map((w, k) => ({ w, k }));
    const listenMode = st.kind === 'listen';
    body.innerHTML = `<div class="q-card">${chip(listenMode ? 'Escute e monte a frase' : 'Monte a frase em inglês')}
      ${listenMode ? `<div class="say-btns" style="justify-content:center;margin-top:18px"><button class="say big" id="play">🔊</button><button class="say big slow" id="play-slow">🐢</button></div>
        <p class="q-sub center">Toque para ouvir de novo</p>`
      : `<p class="q-text">${esc(q.pt)}</p><p class="q-sub">${theme.name}</p>`}
      <div class="answer-zone" id="zone"></div>
      <div class="bank" id="bank">${tiles.map(t => `<button class="tile" data-k="${t.k}">${esc(t.w)}</button>`).join('')}</div></div>
      <div class="check-wrap"><button class="btn btn-big btn-primary" id="check" disabled>Verificar</button></div>`;
    if (listenMode) { $('#play').onclick = () => say(q.en); $('#play-slow').onclick = () => say(q.en, true); setTimeout(() => say(q.en), 400); }
    const chosen = [];
    const refresh = () => {
      $('#zone').innerHTML = chosen.map(t => `<button class="tile" data-k="${t.k}">${esc(t.w)}</button>`).join('');
      $$('#zone .tile').forEach(b => b.onclick = () => { sfx.tap(); const k = +b.dataset.k; chosen.splice(chosen.findIndex(c => c.k === k), 1); $(`#bank .tile[data-k="${k}"]`).classList.remove('used'); refresh(); });
      $('#check').disabled = !chosen.length;
    };
    $$('#bank .tile').forEach(b => b.onclick = () => { if (b.classList.contains('used')) return; sfx.tap(); b.classList.add('used'); chosen.push(tiles.find(t => t.k === +b.dataset.k)); refresh(); });
    $('#check').onclick = () => {
      const ok = words(chosen.map(c => c.w).join(' ')).join(' ') === words(q.en).join(' ');
      $('.check-wrap').remove();
      answer(ok, listenMode ? `<b>${esc(q.en)}</b><br>${esc(q.pt)}` : (ok ? esc(q.en) : `Resposta certa: <b>${esc(q.en)}</b>`), '', q.en);
    };
  } else if (st.kind === 'speak') {
    const q = st.q;
    body.innerHTML = `<div class="q-card speak-card">${chip('Fale em voz alta')}
      <p class="speak-en" id="sp-en">${q.en.split(' ').map(w => `<span class="w">${esc(w)}</span>`).join(' ')}</p>
      <p class="speak-pt">${esc(q.pt)}</p>
      <div class="say-btns" style="justify-content:center"><button class="say" id="play">🔊 Ouvir</button><button class="say slow" id="play-slow">🐢 Devagar</button></div>
      <button class="mic" id="mic">🎤</button><p class="mic-hint" id="mic-hint">Toque no microfone e leia a frase</p>
      <div id="sp-res"></div>
      <button class="link-btn" id="skip">Agora não posso falar</button></div>`;
    $('#play').onclick = () => say(q.en); $('#play-slow').onclick = () => say(q.en, true);
    $('#skip').onclick = () => { L.i++; next(); };
    let tries = 0;
    $('#mic').onclick = () => doListen(q.en, $('#mic'), $('#mic-hint'), $('#sp-en'), (score) => {
      tries++;
      if (score >= 0.7 || tries >= 3) {
        S.speaks++; const ok = score >= 0.7;
        answer(true, ok ? 'Sua pronúncia está ótima! 🗣️' : 'Muito bom você ter tentado! A prática leva à perfeição 💜', '', '', true);
      } else { $('#sp-res').innerHTML = `<p class="score-msg">Quase! Tenta de novo 💪</p>`; }
    });
  }
}
function answer(ok, msg, extra, sentence, isSpeak = false) {
  const st = L.steps[L.i];
  if (!isSpeak) { record(st.q, ok); L.total++; }
  let gain = isSpeak ? 15 : ok ? 10 : 2;
  if (ok) { L.ok += isSpeak ? 0 : 1; L.combo++; if (L.combo >= 3) gain += 2; sfx.ok(); mascotMood('happy'); }
  else { L.combo = 0; sfx.no(); mascotMood('sad'); if (!L.retried.has(st.q.id) && st.kind !== 'speak') { L.retried.add(st.q.id); L.steps.push({ ...st }); } }
  L.xp += gain; addXP(gain);
  const c = $('#combo'); c.textContent = L.combo >= 2 ? `🔥${L.combo}` : ''; c.classList.remove('bump'); void c.offsetWidth; c.classList.add('bump');
  const fb = $('#feedback');
  fb.className = 'feedback show ' + (ok ? 'ok' : 'no');
  fb.innerHTML = `<div class="fb-in"><h3>${ok ? pick(PRAISE) : pick(OOPS)} <small style="margin-left:auto;font-size:1rem">+${gain} XP</small></h3>
    ${msg ? `<p class="${ok ? '' : 'fb-answer'}">${msg}</p>` : ''}${extra ? `<p>💡 ${esc(extra)}</p>` : ''}
    ${sentence ? `<button class="say" style="margin-top:10px" id="fb-say">🔊 Ouvir</button>` : ''}
    <button class="btn ${ok ? 'btn-green' : 'btn-red'}" id="fb-next">Continuar</button></div>`;
  if (sentence) { $('#fb-say').onclick = () => say(sentence); if (S.settings.autoplay && st.kind !== 'listen') setTimeout(() => say(sentence), 250); }
  $('#fb-next').onclick = () => { L.i++; next(); };
}
function next() { if (L.i >= L.steps.length) finishLesson(); else renderStep(); }
function finishLesson() {
  $('#lesson-bar').style.width = '100%';
  S.lessons++; if (L.mode === 'review') S.reviews++;
  const acc = L.total ? L.ok / L.total : 1, perfect = L.total > 0 && L.ok === L.total && !L.retried.size;
  if (perfect) S.perfects++;
  save();
  const lv = L.mode === 'normal' ? levelCheck() : null;
  const fresh = checkBadges();
  const stars = acc >= .9 ? 3 : acc >= .6 ? 2 : 1;
  const today = S.days[dayStr()] || 0, goalHit = today >= S.settings.goal && today - L.xp < S.settings.goal;
  const titles = { 3: 'Incrível! 🎉', 2: 'Muito bem! 👏', 1: 'Você conseguiu! 💪' };
  $('#result-body').innerHTML = `<div class="mascot-wrap big" data-mascot></div>
    <h1 class="grad-text">${titles[stars]}</h1>
    <div class="stars">${[1, 2, 3].map(n => `<span class="${n <= stars ? '' : 'off'}">⭐</span>`).join('')}</div>
    <div class="res-grid">
      <div class="res-box" style="background:linear-gradient(135deg,#FACC15,#F97316)"><b>+${L.xp}</b><small>XP</small></div>
      <div class="res-box" style="background:linear-gradient(135deg,#22C55E,#14B8A6)"><b>${Math.round(acc * 100)}%</b><small>acertos</small></div>
      <div class="res-box" style="background:linear-gradient(135deg,#F43F5E,#EC4899)"><b>🔥${streakNow()}</b><small>dias</small></div>
    </div>
    ${lv === 'up' ? `<div class="levelup">🚀 Você subiu de nível!<br>Agora: ${LEVELS[S.level].icon} ${LEVELS[S.level].name} (${LEVELS[S.level].tag})</div>` : ''}
    ${lv === 'down' ? `<div class="badge-new">🌱 Vou trazer exercícios um pouquinho mais leves para fortalecer a base. Logo você sobe de novo!</div>` : ''}
    ${goalHit ? `<div class="badge-new">🎯 Meta do dia batida! Arrasou!</div>` : ''}
    ${fresh.map(b => `<div class="badge-new">${b.ico} Nova conquista: <b>${b.name}</b></div>`).join('')}
    <button class="btn btn-big btn-primary" id="res-ok">Continuar</button>`;
  go('result'); mountMascots(); setTimeout(() => mascotMood('happy'), 100);
  sfx.win(); confetti(lv === 'up' ? 260 : 140); if (lv === 'up') setTimeout(() => confetti(200), 900);
  $('#res-ok').onclick = () => go('home');
}

/* microfone compartilhado */
function doListen(target, micEl, hintEl, enEl, done) {
  if (!SR) { hintEl.textContent = 'Seu navegador não reconhece voz. Use o Google Chrome.'; return; }
  if (micEl.classList.contains('listening')) { try { rec.stop(); } catch (e) {} return; }
  micEl.classList.add('listening'); hintEl.textContent = 'Estou ouvindo... 👂';
  let got = false;
  listen(alts => {
    got = true;
    const best = alts.map(a => ({ a, ...compare(target, a) })).sort((x, y) => y.score - x.score)[0];
    if (enEl) $$('.w', enEl).forEach((w, i) => { w.classList.remove('hit', 'miss'); w.classList.add(best.hit[i] ? 'hit' : 'miss'); });
    hintEl.innerHTML = `Eu ouvi: <b>"${esc(best.a)}"</b>`;
    done(best.score, best.a);
  }, err => {
    micEl.classList.remove('listening');
    if (err === 'not-allowed' || err === 'service-not-allowed') hintEl.textContent = 'Preciso da permissão do microfone. Toque no cadeado do navegador e permita. 🎤';
    else if (err === 'network') hintEl.textContent = 'O reconhecimento de voz precisa de internet. 📶';
    else if (!got && err !== 'aborted') hintEl.textContent = 'Não consegui ouvir. Fale mais perto do celular 😊';
  });
}

/* ---------------- INÍCIO ---------------- */
const BUBBLES = ['Ready to learn? 🔥', "Let's practice! 💜", 'You can do it! 💪', 'Practice makes perfect ✨', 'Hello, friend! 👋', 'One step at a time 🌱'];
const TIPS = [
  ['🔤', 'He / she / it', 'No presente, he/she/it ganha -s: she works, he lives, it makes.'],
  ['⏪', 'Passado em toda a frase', 'I went to church and rested. Todos os verbos no passado!'],
  ['📍', 'Preposições', 'Go TO England · married TO · work AT a factory.'],
  ['⚠️', 'Falso cognato', 'Fabric = tecido. Fábrica = factory!'],
  ['🔀', 'Ordem das palavras', 'O que descreve vem antes: process quality, safety gloves, a red dragon.'],
  ['🇬🇧', 'Inglês britânico', 'Na Inglaterra: queue (fila), the tube (metrô), lift (elevador), flat (apartamento).'],
  ['🎤', 'Vergonha de falar?', 'Fale com o Faísca! Ninguém está ouvindo e errar faz parte do caminho.'],
  ['📺', 'Dica de série', 'Assista sitcoms com legenda em inglês: as frases são curtas e do dia a dia.']
];
function renderHome() {
  const hour = new Date().getHours();
  const hi = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  $('#home-hi').textContent = `${hi}, ${S.name || 'friend'}!`;
  $('#home-bubble').textContent = pick(BUBBLES);
  $('#home-streak').textContent = streakNow();
  $('#home-xp').textContent = S.xp;
  $('#home-level').textContent = LEVELS[S.level].tag;
  $('#home-level-ico').textContent = LEVELS[S.level].icon;
  const today = S.days[dayStr()] || 0, goal = S.settings.goal, pct = Math.min(1, today / goal);
  $('#goal-pct').textContent = Math.round(pct * 100) + '%';
  $('#goal-label').textContent = pct >= 1 ? `Meta batida! ${today} XP hoje 🎉` : `${today} de ${goal} XP`;
  requestAnimationFrame(() => { $('#goal-ring-fg').style.strokeDashoffset = 113 * (1 - pct); });
  const hits = S.win.reduce((a, b) => a + b, 0);
  requestAnimationFrame(() => { $('#lvl-fill').style.width = (S.level >= 5 ? 100 : hits / LEVEL_UP_HITS * 100) + '%'; });
  $('#lvl-label').textContent = S.level >= 5 ? 'Nível máximo do app! 🐉' : `${hits}/${LEVEL_UP_HITS} acertos para o ${LEVELS[S.level + 1].tag}`;
  const rc = dueMistakes(5).length;
  $('#review-count').textContent = rc ? `${rc} para revisar` : 'Tudo em dia ✓';
  const t = TIPS[(new Date().getDate()) % TIPS.length];
  $('#tip-card').innerHTML = `<span class="tip-ico">${t[0]}</span><div><b>Dica: ${t[1]}</b><p>${t[2]}</p></div>`;
}

/* ---------------- FALA ---------------- */
let speakTab = 'repeat';
function speakPool() {
  const fromBank = BANK.filter(q => q.t === 'build' && q.lv <= S.level + 1).map(q => ({ en: q.en, pt: q.pt }));
  const fromPrompts = PROMPTS.filter(p => p.lv <= S.level + 1).map(p => ({ en: p.model, pt: p.pt }));
  return [...fromBank, ...fromPrompts];
}
function renderSpeak() {
  $$('#speak-tabs .tab').forEach(t => { t.classList.toggle('on', t.dataset.tab === speakTab); t.onclick = () => { speakTab = t.dataset.tab; renderSpeak(); }; });
  const box = $('#speak-body');
  const warn = !SR ? `<div class="warn">⚠️ Este navegador não reconhece voz. Abra o app pelo <b>Google Chrome</b> para usar o microfone. Você ainda pode ouvir e repetir em voz alta!</div>` : '';
  if (speakTab === 'repeat') {
    const item = pick(speakPool());
    box.innerHTML = `${warn}<div class="card speak-card">
      <p class="speak-en" id="sp-en">${item.en.split(' ').map(w => `<span class="w">${esc(w)}</span>`).join(' ')}</p>
      <p class="speak-pt">${esc(item.pt)}</p>
      <div class="say-btns" style="justify-content:center"><button class="say" id="play">🔊 Ouvir</button><button class="say slow" id="play-slow">🐢 Devagar</button></div>
      <button class="mic" id="mic">🎤</button><p class="mic-hint" id="mic-hint">${SR ? 'Ouça, depois toque no microfone e repita' : 'Ouça e repita em voz alta'}</p>
      <div id="sp-res"></div>
      <div class="next-row">${SR ? '' : '<button class="btn btn-soft" id="said">✅ Já falei</button>'}<button class="btn btn-primary" id="sp-next">Próxima frase ›</button></div></div>`;
    $('#play').onclick = () => say(item.en); $('#play-slow').onclick = () => say(item.en, true);
    $('#sp-next').onclick = renderSpeak;
    if ($('#said')) $('#said').onclick = () => { S.speaks++; addXP(5); checkBadges(); toast('+5 XP · Muito bem! 💜'); renderSpeak(); };
    let rewarded = false;
    $('#mic').onclick = () => doListen(item.en, $('#mic'), $('#mic-hint'), $('#sp-en'), score => {
      const msg = score >= 0.9 ? 'Perfeito! 🌟' : score >= 0.7 ? 'Muito bom! 👏' : score >= 0.4 ? 'Quase lá! As palavras em vermelho precisam de atenção 💪' : 'Vamos de novo? Ouça devagar 🐢 e tente outra vez 💜';
      $('#sp-res').innerHTML = `<p class="score-msg">${msg}</p>`;
      if (score >= 0.7) { sfx.ok(); if (!rewarded) { rewarded = true; S.speaks++; addXP(score >= 0.9 ? 10 : 6); const b = checkBadges(); b.forEach(x => toast(`${x.ico} Nova conquista: ${x.name}`)); } if (score >= 0.9) confetti(60); }
      else sfx.no();
    });
  } else {
    const pool = PROMPTS.filter(p => p.lv <= S.level + 1);
    const p = pick(pool);
    box.innerHTML = `${warn}<div class="card speak-card">
      <span class="q-kind">💬 Responda falando</span>
      <p class="speak-en">${esc(p.q)}</p>
      <p class="speak-pt">${esc(p.pt)}</p>
      <div class="say-btns" style="justify-content:center"><button class="say" id="play">🔊 Ouvir pergunta</button></div>
      <button class="mic" id="mic">🎤</button><p class="mic-hint" id="mic-hint">${SR ? 'Toque e responda do seu jeito' : 'Responda em voz alta'}</p>
      <div id="sp-res"></div>
      <button class="link-btn" id="show-model">Ver um exemplo de resposta</button>
      <div id="model"></div>
      <div class="next-row">${SR ? '' : '<button class="btn btn-soft" id="said">✅ Já respondi</button>'}<button class="btn btn-primary" id="sp-next">Outra pergunta ›</button></div></div>`;
    $('#play').onclick = () => say(p.q); setTimeout(() => say(p.q), 350);
    $('#sp-next').onclick = renderSpeak;
    $('#show-model').onclick = () => { $('#model').innerHTML = `<div class="model"><b>Exemplo:</b> ${esc(p.model)} <button class="say" style="margin-top:8px" id="model-say">🔊</button></div>`; $('#model-say').onclick = () => say(p.model); };
    if ($('#said')) $('#said').onclick = () => { S.speaks++; addXP(8); checkBadges(); toast('+8 XP · Arrasou! 💜'); renderSpeak(); };
    let rewarded = false;
    $('#mic').onclick = () => doListen(p.model, $('#mic'), $('#mic-hint'), null, (score, heard) => {
      const n = words(heard).length;
      const msg = n >= 6 ? 'Uau, que resposta completa! 🌟' : n >= 3 ? 'Muito bem! Tente acrescentar mais um detalhe 😉' : 'Boa! Tente responder com uma frase inteira 💪';
      $('#sp-res').innerHTML = `<p class="score-msg">${msg}</p>`;
      if (n >= 3 && !rewarded) { rewarded = true; sfx.ok(); S.speaks++; addXP(n >= 6 ? 15 : 10); checkBadges().forEach(x => toast(`${x.ico} Nova conquista: ${x.name}`)); if (n >= 6) confetti(60); }
    });
  }
}

/* ---------------- PALAVRAS ---------------- */
let wordTheme = 'all', wordIdx = 0;
function renderWords() {
  const f = $('#words-filter');
  const opts = [['all', '✨ Todas'], ...Object.entries(THEMES).map(([k, v]) => [k, `${v.icon} ${v.name}`])];
  f.innerHTML = opts.map(([k, n]) => `<button class="chip ${k === wordTheme ? 'on' : ''}" data-t="${k}">${n}</button>`).join('');
  $$('.chip', f).forEach(c => c.onclick = () => { wordTheme = c.dataset.t; wordIdx = 0; renderWords(); });
  const list = VOCAB.filter(v => wordTheme === 'all' || v.th === wordTheme);
  const unknown = list.filter(v => !S.known.includes(v.en));
  const deck = unknown.length ? unknown : list;
  const w = deck[wordIdx % deck.length];
  $('#words-sub').textContent = `Você já sabe ${S.known.length} de ${VOCAB.length} palavras. Toque no cartão para virar.`;
  $('#words-body').innerHTML = `<div class="flash-wrap"><div class="flash" id="flash">
      <div class="face front"><div class="fw">${esc(w.en)}</div><small>${THEMES[w.th].icon} toque para ver o significado</small><button class="say" id="w-say">🔊</button></div>
      <div class="face back"><div class="fpt">${esc(w.pt)}</div><div class="fex">"${esc(w.ex)}"</div><button class="say" id="w-ex">🔊 Ouvir exemplo</button></div>
    </div></div>
    <div class="next-row"><button class="btn btn-soft" id="w-no">🤔 Ainda não sei</button><button class="btn btn-green" id="w-yes">✅ Já sei</button></div>
    <p class="word-count">${unknown.length ? `${unknown.length} para aprender neste tema` : 'Você já sabe todas deste tema! 🎉 Revisando...'}</p>`;
  $('#flash').onclick = e => { if (e.target.closest('.say')) return; $('#flash').classList.toggle('flip'); };
  $('#w-say').onclick = () => say(w.en.split(' / ')[0]);
  $('#w-ex').onclick = () => say(w.ex);
  setTimeout(() => say(w.en.split(' / ')[0]), 300);
  $('#w-no').onclick = () => { wordIdx++; renderWords(); };
  $('#w-yes').onclick = () => {
    if (!S.known.includes(w.en)) { S.known.push(w.en); addXP(3); sfx.ok(); checkBadges().forEach(x => toast(`${x.ico} Nova conquista: ${x.name}`)); }
    else wordIdx++;
    save(); renderWords();
  };
}

/* ---------------- PROGRESSO ---------------- */
function renderProgress() {
  const hits = S.win.reduce((a, b) => a + b, 0);
  const acc = S.answered ? Math.round(S.correct / S.answered * 100) : 0;
  const days = [...Array(7)].map((_, i) => { const d = new Date(Date.now() - (6 - i) * DAY); return { k: dayStr(d), l: ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'][d.getDay()] }; });
  const max = Math.max(S.settings.goal, ...days.map(d => S.days[d.k] || 0));
  const sk = Object.entries(S.skills).filter(([, v]) => v.r + v.w >= 2).map(([k, v]) => ({ k, p: v.r / (v.r + v.w), n: v.r + v.w })).sort((a, b) => a.p - b.p);
  $('#progress-body').innerHTML = `
    <div class="card lv-card"><h3>${LEVELS[S.level].icon} ${LEVELS[S.level].name} · ${LEVELS[S.level].tag}</h3>
      <small>${S.level >= 5 ? 'Você chegou ao nível máximo do app! 🐉' : `${hits} de ${LEVEL_UP_HITS} acertos para subir (nas últimas ${LEVEL_WINDOW} questões do seu nível)`}</small>
      <div class="lvl-bar"><div style="width:${S.level >= 5 ? 100 : hits / LEVEL_UP_HITS * 100}%"></div></div>
      <div class="lv-path">${[1, 2, 3, 4, 5].map(n => `<div class="lv-dot ${n < S.level ? 'done' : n === S.level ? 'now' : ''}" title="${LEVELS[n].name}">${LEVELS[n].icon}</div>`).join('')}</div></div>
    <div class="kpis" style="margin-top:14px">
      <div class="kpi"><b>⭐ ${S.xp}</b><small>XP total</small></div>
      <div class="kpi"><b>🔥 ${streakNow()}</b><small>dias seguidos</small></div>
      <div class="kpi"><b>🎯 ${S.lessons}</b><small>lições feitas</small></div>
      <div class="kpi"><b>✅ ${acc}%</b><small>de acertos (${S.answered} questões)</small></div>
      <div class="kpi"><b>🎤 ${S.speaks}</b><small>vezes que você falou</small></div>
      <div class="kpi"><b>📚 ${S.known.length}</b><small>palavras que você sabe</small></div>
    </div>
    <h3 class="sec-title">📅 Últimos 7 dias</h3>
    <div class="card"><div class="week">${days.map(d => { const v = S.days[d.k] || 0; return `<div class="d"><small>${v || ''}</small><div class="col" style="height:${Math.max(4, v / max * 80)}%"></div><small>${d.l}</small></div>`; }).join('')}</div></div>
    <h3 class="sec-title">🧠 Suas habilidades</h3>
    <div class="card">${sk.length ? sk.map((s, i) => `<div class="skill ${i < 3 && s.p < .75 ? 'weak' : ''}"><div class="skill-top"><span>${i < 3 && s.p < .75 ? '🎯 ' : ''}${SKILLS[s.k] || s.k}</span><span>${Math.round(s.p * 100)}%</span></div><div class="lvl-bar"><div style="width:${s.p * 100}%"></div></div></div>`).join('')
      + '<p class="muted small">🎯 = o app vai trazer mais exercícios disso pra você.</p>'
      : '<p class="muted">Faça algumas lições e eu mostro aqui no que você manda bem e o que vale treinar. 😉</p>'}</div>
    <h3 class="sec-title">🏅 Conquistas</h3>
    <div class="badges">${BADGES.map(b => `<div class="badge ${S.badges.includes(b.id) ? '' : 'locked'}"><span>${b.ico}</span>${b.name}</div>`).join('')}</div>`;
}

/* ---------------- CONFIGURAÇÕES ---------------- */
function openSettings() {
  const st = S.settings, m = $('#settings'); m.hidden = false;
  $('#set-name').value = S.name;
  const chipSet = (sel, attr, val) => $$(sel + ' .chip').forEach(c => c.classList.toggle('on', c.dataset[attr] == val));
  chipSet('#set-goal', 'goal', st.goal); chipSet('#set-accent', 'accent', st.accent);
  $('#set-level').innerHTML = [1, 2, 3, 4, 5].map(n => `<button class="chip ${n === S.level ? 'on' : ''}" data-level="${n}">${LEVELS[n].icon} ${LEVELS[n].tag}</button>`).join('');
  $('#set-rate').value = st.rate; $('#rate-val').textContent = st.rate;
  $('#set-sound').checked = st.sound; $('#set-autoplay').checked = st.autoplay; $('#set-speaklesson').checked = st.speakLesson;
  $$('#set-goal .chip').forEach(c => c.onclick = () => { st.goal = +c.dataset.goal; chipSet('#set-goal', 'goal', st.goal); save(); });
  $$('#set-accent .chip').forEach(c => c.onclick = () => { st.accent = c.dataset.accent; chipSet('#set-accent', 'accent', st.accent); save(); say('Hello! This is my voice.'); });
  $$('#set-level .chip').forEach(c => c.onclick = () => { S.level = +c.dataset.level; S.win = []; save(); $$('#set-level .chip').forEach(x => x.classList.toggle('on', x === c)); });
}
function bindSettings() {
  const st = () => S.settings;
  $('#open-settings').onclick = openSettings;
  $('#close-settings').onclick = () => { $('#settings').hidden = true; renderHome(); };
  $('#settings').onclick = e => { if (e.target.id === 'settings') { $('#settings').hidden = true; renderHome(); } };
  $('#set-name').oninput = e => { S.name = e.target.value.trim(); save(); };
  $('#set-rate').oninput = e => { st().rate = +e.target.value; $('#rate-val').textContent = st().rate; save(); };
  $('#set-rate').onchange = () => say('This is how fast I speak.');
  $('#set-sound').onchange = e => { st().sound = e.target.checked; save(); };
  $('#set-autoplay').onchange = e => { st().autoplay = e.target.checked; save(); };
  $('#set-speaklesson').onchange = e => { st().speakLesson = e.target.checked; save(); };
  $('#backup-export').onclick = () => {
    const blob = new Blob([JSON.stringify(S)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `faisca-english-backup-${dayStr()}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000); toast('Cópia salva na pasta Downloads 💾');
  };
  $('#backup-import').onclick = () => $('#backup-file').click();
  $('#backup-file').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try { const d = JSON.parse(await f.text()); if (typeof d.xp !== 'number') throw 0; S = { ...defaults(), ...d, settings: { ...defaults().settings, ...d.settings } }; save(); toast('Progresso restaurado! 🎉'); openSettings(); }
    catch (err) { toast('Esse arquivo não é uma cópia válida 😕'); }
    e.target.value = '';
  };
  $('#reset-all').onclick = () => {
    if (confirm('Tem certeza? Todo o seu progresso (XP, nível, conquistas) será apagado.')) { localStorage.removeItem(KEY); S = defaults(); $('#settings').hidden = true; start(); }
  };
}

/* ---------------- INICIALIZAÇÃO ---------------- */
function bindGlobal() {
  $$('[data-go]').forEach(b => b.addEventListener('click', () => go(b.dataset.go)));
  $$('[data-start]').forEach(b => b.addEventListener('click', () => startLesson(b.dataset.start)));
  $('#lesson-close').onclick = () => { if (confirm('Sair da lição? O que você já respondeu fica salvo.')) go('home'); };
  let goal = 50;
  $$('#ob-goal .chip').forEach(c => c.onclick = () => { goal = +c.dataset.goal; $$('#ob-goal .chip').forEach(x => x.classList.toggle('on', x === c)); });
  $('#ob-start').onclick = () => {
    S.name = $('#ob-name').value.trim(); S.settings.goal = goal; S.onboarded = true; save();
    say(`Hello${S.name ? ', ' + S.name : ''}! Let's learn English together!`); confetti(100); go('home');
  };
  bindSettings();
}
function start() { mountMascots(); go(S.onboarded ? 'home' : 'onboard'); }
bindGlobal(); start();

if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
