/* 正念空間 學員 App — 第一批：登入、加入班級、今日練習（碼錶）、完成紀錄、孵化結果、我的念獸、老師建立班級 */
(() => {
'use strict';
const sb = window.supabase.createClient(APP_CONFIG.url, APP_CONFIG.key, { auth: { persistSession: true, autoRefreshToken: true } });
const $app = document.getElementById('app');

// ---------- small helpers ----------
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const todayTW = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Taipei' });
const store = {
  get(k, d) { try { const v = localStorage.getItem('ms.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { v == null ? localStorage.removeItem('ms.' + k) : localStorage.setItem('ms.' + k, JSON.stringify(v)); } catch {} }
};
function toast(msg) {
  const t = document.getElementById('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show'), 2600);
}
const ERR = [
  [/rate limit|only request this after|too many/i, '寄太多次了，等一分鐘再試'],
  [/Signups not allowed/i, '目前不開放新帳號，請找老師'],
  [/Invalid login credentials/i, '帳號或密碼不正確'],
  [/already registered|already been registered/i, '這個 Email 已經註冊過，請直接登入'],
  [/Password should be at least|weak/i, '密碼至少要 6 個字元'],
  [/Unable to validate email|invalid format|valid email/i, 'Email 格式不正確'],
  [/Email not confirmed/i, '請先到信箱點確認信，再回來登入'],
  [/rate limit|too many/i, '嘗試太多次了，請過幾分鐘再試'],
  [/Failed to fetch|NetworkError|Load failed/i, '連不上網路，請檢查網路後再試']
];
const niceErr = e => { const m = (e && (e.message || e.error_description)) || String(e); for (const [re, zh] of ERR) if (re.test(m)) return zh; return m; };
const icon = {
  today: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/></svg>',
  course: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 5h6a2 2 0 0 1 2 2v12a2 2 0 0 0-2-2H4zM20 5h-6a2 2 0 0 0-2 2v12a2 2 0 0 1 2-2h6z"/></svg>',
  log: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/></svg>',
  group: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="9" cy="9" r="3"/><circle cx="17" cy="10" r="2.5"/><path d="M3 19c0-3 3-5 6-5s6 2 6 5M15 19c0-2 1.5-3.5 4-3.5"/></svg>',
  chat: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-8l-4 3v-3H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"/></svg>',
  check: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>'
};

// ---------- app state ----------
const S = {
  session: null, profile: null, member: null, klass: null, teaching: [],
  types: [], families: {}, stages: {}, variants: {}, weeks: [],
  todaySessions: [], creatures: [], eggs: [],
  lastResult: null, contentLoaded: false
};

async function loadContent() {
  if (S.contentLoaded) return;
  const [t, f, st, v, w, at] = await Promise.all([
    sb.from('practice_types').select('*').order('sort'),
    sb.from('families').select('*').order('sort'),
    sb.from('family_stages').select('*'),
    sb.from('creature_variants').select('*').order('sort'),
    sb.from('course_weeks').select('*').order('week'),
    sb.from('attitudes').select('*').order('sort')
  ]);
  for (const r of [t, f, st, v, w]) if (r.error) throw r.error;
  S.attitudes = at && Array.isArray(at.data) ? at.data : [];
  S.att = Object.fromEntries(S.attitudes.map(x => [x.id, x]));
  S.types = t.data;
  S.families = Object.fromEntries(f.data.map(x => [x.id, x]));
  S.stages = {}; for (const x of st.data) S.stages[x.family_id + ':' + x.stage] = x;
  S.variants = Object.fromEntries(v.data.map(x => [x.id, x]));
  S.weeks = w.data;
  S.contentLoaded = true;
}

async function loadMe() {
  const uid = S.session.user.id;
  // 老師用 email 登記過的班，登入就自動加入
  try { const cr = await sb.rpc('claim_roster'); if (cr.data > 0) S.justClaimed = cr.data; } catch {}
  const [p, m, c] = await Promise.all([
    sb.from('profiles').select('*').eq('id', uid).single(),
    sb.from('class_members').select('class_id,nickname,classes(*)').eq('user_id', uid),
    sb.from('classes').select('*').eq('teacher_id', uid).order('starts_on', { ascending: false })
  ]);
  if (p.error) throw p.error;
  S.profile = p.data;
  const mem = (m.data || []).filter(x => x.classes).sort((a, b) => String(b.classes.starts_on).localeCompare(String(a.classes.starts_on)));
  const isActive = x => !(x.classes.ends_on && x.classes.ends_on < todayTW());
  mem.sort((a, b) => (isActive(b) - isActive(a)));
  S.myClasses = mem; S.myActive = mem.filter(isActive);
  let pick = null; try { pick = localStorage.getItem('ms_class'); } catch {}
  S.member = S.myActive.find(x => x.class_id === pick) || mem[0] || null; S.klass = S.member ? S.member.classes : null;
  S.myClassIds = mem.map(x => x.class_id);
  S.alumni = mem.some(x => x.classes.alumni_open && x.classes.kind !== 'workshop' && x.classes.ends_on && x.classes.ends_on < todayTW());
  S.teaching = c.data || [];
  // 管理者（創辦人）看得到所有班級
  if (S.profile && S.profile.is_admin) { const all = await sb.from('classes').select('*').order('starts_on', { ascending: false });
    if (!all.error) { const vm = store.get('viewAs', 'admin'), vt = store.get('viewTeacher', null);
      S.teaching = vm === 'teacher' && vt ? (all.data || []).filter(c => c.teacher_id === vt) : vm === 'teacher' ? (all.data || []).filter(c => c.teacher_id !== uid) : (all.data || []); } }
}

async function loadGame() {
  const uid = S.session.user.id;
  const [s, cr, e, nx, rs] = await Promise.all([
    sb.from('practice_sessions').select('*').eq('user_id', uid).eq('practiced_on', todayTW()).order('created_at'),
    sb.from('creatures').select('*').eq('user_id', uid).eq('location', 'house').order('hatched_at'),
    sb.from('eggs').select('*').eq('user_id', uid).in('status', ['basket', 'incubating']).order('created_at'),
    sb.rpc('my_nests'),
    sb.rpc('my_raisins')
  ]);
  for (const r of [s, cr, e]) if (r.error) throw r.error;
  S.nestOpen = Object.fromEntries((nx.data || []).map(x => [x.practice_type, x.open]));
  S.raisins = typeof rs.data === 'number' ? rs.data : 0;
  S.todaySessions = s.data; S.creatures = cr.data; S.eggs = e.data;
}

// ---------- avatars：夥伴就是大頭貼 ----------
const AV = {};   // user_id -> {family_id, stage, variant_id}
let avClass = null, avAt = 0;
async function loadAvatars(cid) {
  if (!cid || (avClass === cid && Date.now() - avAt < 60000)) return;
  const { data } = await sb.rpc('class_avatars', { p_class: cid });
  for (const k in AV) delete AV[k];
  for (const r of Array.isArray(data) ? data : []) AV[r.user_id] = r;
  avClass = cid; avAt = Date.now();
}
// 簡單模式：不想玩念獸的人。念獸、蛋、巢都藏起來，牠們在背後照樣長大
const simple = () => !!(S.session && (S.session.user.user_metadata || {}).simple);
function myAvatarCreature() { if (simple()) return null; const p = partner(); return p ? { family_id: p.family_id, stage: p.stage, variant_id: p.variant_id } : null; }
const isTeacherId = uid => !!uid && ((S.klass && S.klass.teacher_id === uid) || (S.myClasses || []).some(x => x.classes.teacher_id === uid) || (S.profile && S.profile.role === 'teacher' && uid === (S.session && S.session.user.id) && !S.member));
function avatar(uid, name, size = 44, on = false) {
  if (isTeacherId(uid) && uid !== (S.session && S.session.user.id)) return `<span class="av pic ${on ? 'on' : ''}" style="width:${size}px;height:${size}px"><img src="${TEACHER.photo}" alt="" style="object-fit:cover;border-radius:50%"></span>`;
  const c = uid === (S.session && S.session.user.id) ? (myAvatarCreature() || AV[uid]) : AV[uid];
  if (c) { const i = creatureInfo(c);
    if (i.img) return `<span class="av pic ${on ? 'on' : ''}" style="width:${size}px;height:${size}px;background:${esc(i.fam.color)}22"><img src="${esc(i.img.replace(/^\//, ''))}" alt=""></span>`; }
  return `<span class="av ${on ? 'on' : ''}" style="width:${size}px;height:${size}px;font-size:${Math.round(size * .38)}px">${esc(String(name || '同').slice(0, 1))}</span>`;
}

// ---------- creatures ----------
const STAGE_AT = [0, 0, 80, 240, 560]; // cumulative minutes where stage n starts
const STAGE_WORD = ['', '寶寶', '少年', '成年', ''];
function creatureInfo(c) {
  const fam = S.families[c.family_id] || { name_zh: '念獸', color: '#b3c4c2' };
  if (c.stage >= 4 && c.variant_id && S.variants[c.variant_id]) {
    const v = S.variants[c.variant_id];
    return { name: c.nickname || v.name_zh, species: v.name_zh, nick: c.nickname, img: v.image_url, fam, next: null };
  }
  const st = S.stages[c.family_id + ':' + c.stage];
  const name = st ? st.name_zh : (c.stage === 3 ? fam.name_zh : STAGE_WORD[c.stage] + fam.name_zh);
  const g = Number(c.growth_min) || 0;
  const goal = STAGE_AT[Math.min(c.stage + 1, 4)];
  const from = STAGE_AT[c.stage];
  return { name: c.nickname || name, species: name, nick: c.nickname, img: st && st.image_url, fam, next: { left: Math.max(0, Math.ceil(goal - g)), pct: Math.min(100, Math.round((g - from) / (goal - from) * 100)) } };
}
const STAGE_SCALE = { 1: .5, 2: .74, 3: .92, 4: 1 };
function creatureImg(c, size, opt = {}) {
  const i = creatureInfo(c);
  const k = opt.full ? 1 : (STAGE_SCALE[c.stage] || 1);
  const h = Math.round(size * k);
  const inner = i.img
    ? `<img src="${esc(i.img.replace(/^\//, ''))}" alt="${esc(i.name)}" style="width:${h}px;height:${h}px;object-fit:contain">`
    : `<div class="ph" style="background:${esc(i.fam.color)};width:${h}px;height:${h}px;font-size:${Math.round(h / 3)}px" role="img" aria-label="${esc(i.name)}">${esc(i.fam.name_zh.slice(0, 1))}</div>`;
  if (opt.bare) return inner;
  return `<span class="cbox" style="width:${size}px;height:${size}px">${inner}</span>`;
}
const stageOf = c => S.stages[c.family_id + ':' + Math.min(3, c.stage || 1)] || null;
const stageImgUrl = (fam, st) => { const x = S.stages[fam + ':' + st]; return x && x.image_url ? x.image_url.replace(/^\//, '') : null; };
const partner = () => S.creatures.find(c => c.is_partner) || S.creatures[0] || null;
const typeName = id => (S.types.find(t => t.id === id) || {}).name_zh || id;

// ---------- timer (survives refresh / locked phone) ----------
let T = store.get('timer', null) || { type: null, custom: '', min: 20, off: false, bell: true, buzz: true, run: 'idle' };
const saveT = () => store.set('timer', T);
function elapsed() {
  if (T.run === 'idle') return 0;
  const now = T.run === 'paused' ? T.pausedAt : Date.now();
  return Math.max(0, Math.floor((now - T.startedAt - (T.pausedTotal || 0)) / 1000));
}
let audio = null, wake = null, tick = null;
function unlockAudio() {
  try {
    // iPhone：讓網頁聲音走「媒體播放」，靜音鍵打開時也聽得到
    if (navigator.audioSession && navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback';
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') audio.resume();
    if (!audio.__primed) { const b = audio.createBuffer(1, 1, 22050), src = audio.createBufferSource(); src.buffer = b; src.connect(audio.destination); src.start(0); audio.__primed = true; }
    if (!BOWL_BUF) loadBowl();
  } catch {}
  keepMediaSession();
}
// 舊版 iPhone 的做法：播放一段無聲的音訊，讓之後的聲音不被靜音鍵關掉
let silentEl = null;
function keepMediaSession() {
  if (silentEl || !/iP(hone|ad|od)/.test(navigator.userAgent) || navigator.audioSession) return;
  try {
    const n = 2205, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf), w = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 22050, true); v.setUint32(28, 44100, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
    silentEl = new Audio(URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }))); silentEl.loop = true; silentEl.setAttribute('playsinline', ''); silentEl.play().catch(() => { silentEl = null; });
  } catch { silentEl = null; }
}
// 第一次碰到畫面時就把聲音打開（之後在計時器、動畫裡播的聲音才不會被擋掉）
['pointerdown', 'touchend', 'keydown'].forEach(ev => document.addEventListener(ev, () => unlockAudio(), { capture: true, passive: true }));
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && audio && audio.state !== 'running') { try { audio.resume(); } catch {} } });
// ---------- 正念音效（程式合成，輕柔、五聲音階、慢慢消失） ----------
const SFX = (() => {
  const on = () => store.get('sfx', 1) !== 0;
  const ctx = () => { unlockAudio(); return audio; };
  // 一個像頌缽／風鈴的音：主音加幾個不和諧泛音，慢慢淡出
  const tone = (f, t, dur, g, partials = [[1, 1], [2.76, .25], [5.4, .08]]) => {
    const a = audio; partials.forEach(([m, w]) => { const o = a.createOscillator(), v = a.createGain();
      o.type = 'sine'; o.frequency.value = f * m; v.gain.setValueAtTime(0, t); v.gain.linearRampToValueAtTime(g * w, t + .015);
      v.gain.exponentialRampToValueAtTime(.0001, t + dur); o.connect(v).connect(a.destination); o.start(t); o.stop(t + dur + .05); });
  };
  // 很輕的氣音（像吹氣、摸毛）
  const breath = (t, dur, g, freq = 900, q = .7) => { const a = audio; const n = Math.floor(a.sampleRate * dur); const buf = a.createBuffer(1, n, a.sampleRate); const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * i / n);
    const src = a.createBufferSource(), fl = a.createBiquadFilter(), v = a.createGain(); src.buffer = buf; fl.type = 'bandpass'; fl.frequency.value = freq; fl.Q.value = q; v.gain.value = g;
    src.connect(fl).connect(v).connect(a.destination); src.start(t); };
  // 小木頭聲（輕敲）
  const wood = (t, f = 520, g = .12) => { const a = audio; const o = a.createOscillator(), v = a.createGain(); o.type = 'triangle';
    o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * .6, t + .08); v.gain.setValueAtTime(g, t); v.gain.exponentialRampToValueAtTime(.0001, t + .12);
    o.connect(v).connect(a.destination); o.start(t); o.stop(t + .15); };
  const PENTA = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.5];
  const play = fn => { if (!on()) return; try { const a = ctx(); if (!a) return; fn(a.currentTime + .02); } catch {} };
  return {
    tap: () => play(t => tone(1318.5, t, .9, .05, [[1, 1], [2, .15]])),                                  // 水滴般的輕點
    crack: () => play(t => { wood(t, 640, .1); wood(t + .09, 560, .07); }),                                // 蛋殼輕響
    hatch: () => play(t => { breath(t, .6, .05, 1200); [0, 2, 4, 3, 5].forEach((k, j) => tone(PENTA[k], t + .25 + j * .16, 2.6, .07)); }),  // 一串風鈴
    grow: () => play(t => [783.99, 987.77, 1174.66].forEach((f, j) => tone(f, t + j * .22, 2.2, .07))),  // 往上三個音
    final: () => play(t => { tone(196, t, 6, .16); tone(392, t + .02, 5, .05); [4, 5, 6, 7].forEach((k, j) => tone(PENTA[k], t + .6 + j * .2, 3, .045)); }),  // 頌缽加光點
    purr: () => play(t => breath(t, .9, .16, 420, .9)),                                                   // 軟軟的摸摸
    tickle: () => play(t => { [7, 6, 5].forEach((k, j) => tone(PENTA[k], t + j * .07, .5, .035, [[1, 1]])); }),
    pick: () => play(t => tone(659.25, t, .6, .05, [[1, 1], [2, .2]])),
    land: () => play(t => { wood(t, 300, .08); breath(t, .3, .025, 300); }),
    munch: () => play(t => { [0, .22, .44].forEach(d => wood(t + d, 380 + Math.random() * 60, .05)); }),
    yum: () => play(t => [5, 7].forEach((k, j) => tone(PENTA[k], t + j * .15, 1.6, .06))),
    wish: () => play(t => { tone(659.25, t, 3.2, .08); tone(987.77, t + .35, 3, .05); }),                // 一聲溫暖的鈴
    egg: () => play(t => { wood(t, 420, .09); tone(523.25, t + .05, 1.4, .04); }),
    inhale: () => play(t => { const a = audio; const n = Math.floor(a.sampleRate * 4); const buf = a.createBuffer(1, n, a.sampleRate); const d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(Math.sin(Math.PI * i / n * .5), 2);
      const src = a.createBufferSource(), fl = a.createBiquadFilter(), v = a.createGain(); src.buffer = buf; fl.type = 'lowpass'; fl.frequency.setValueAtTime(400, t); fl.frequency.linearRampToValueAtTime(1100, t + 3.8); v.gain.value = .05;
      src.connect(fl).connect(v).connect(a.destination); src.start(t); }),
    exhale: () => play(t => { const a = audio; const n = Math.floor(a.sampleRate * 6); const buf = a.createBuffer(1, n, a.sampleRate); const d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(Math.cos(Math.PI * i / n * .5), 2);
      const src = a.createBufferSource(), fl = a.createBiquadFilter(), v = a.createGain(); src.buffer = buf; fl.type = 'lowpass'; fl.frequency.setValueAtTime(1000, t); fl.frequency.linearRampToValueAtTime(300, t + 5.8); v.gain.value = .05;
      src.connect(fl).connect(v).connect(a.destination); src.start(t); }),
    space: () => play(t => { if (!playBowl(t, .7)) { loadBowl(); tone(261.63, t, 7, .14); tone(392, t + .01, 6, .05); } })                      // 開始與結束的頌缽                         // 放蛋入巢
  };
})();
// 真的頌缽錄音（BigSoundBank #1110，CC0 公眾領域），App 開著時直接播；計時器鎖螢幕用的音軌也用同一個頌缽
let BOWL_BUF = null, BELL_TAIL = null;
const SIL_FRAME = Uint8Array.from(atob('//NExAAAAANIAAAAAExBTUUzLjEwMAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'), c => c.charCodeAt(0)); // 24 毫秒的無聲 MP3 幀
fetch('sounds/bell-tail.mp3').then(r => r.ok ? r.arrayBuffer() : null).then(b => { if (b) BELL_TAIL = new Uint8Array(b); }).catch(() => {});
let bowlRaw = fetch('sounds/bowl.mp3').then(r => r.ok ? r.arrayBuffer() : null).catch(() => null);
async function loadBowl() { if (BOWL_BUF || !audio) return BOWL_BUF; try { const raw = await bowlRaw; if (!raw) return null; BOWL_BUF = await audio.decodeAudioData(raw.slice(0)); } catch {} return BOWL_BUF; }
function playBowl(t, g = .9) { if (!audio || !BOWL_BUF) return false; const src = audio.createBufferSource(), v = audio.createGain(); src.buffer = BOWL_BUF; v.gain.value = g; src.connect(v).connect(audio.destination); src.start(t); return true; }
function bell() {
  if (!audio) return;
  if (BOWL_BUF) { const t = audio.currentTime + .02; playBowl(t); playBowl(t + 5, .8); playBowl(t + 10, .65); return; } // 敲三聲，跟鎖螢幕的鐘聲一樣
  loadBowl();
  const t0 = audio.currentTime;
  [0, 2.2, 4.4].forEach(d => [[528, .5], [1056, .18], [1584, .08]].forEach(([f, g]) => {
    const o = audio.createOscillator(), v = audio.createGain();
    o.type = 'sine'; o.frequency.value = f;
    v.gain.setValueAtTime(0, t0 + d); v.gain.linearRampToValueAtTime(g, t0 + d + .02); v.gain.exponentialRampToValueAtTime(.0001, t0 + d + 4);
    o.connect(v).connect(audio.destination); o.start(t0 + d); o.stop(t0 + d + 4.1);
  }));
}

// 計時器結束的鐘聲：做成一段「無聲＋最後幾秒鐘聲」的音檔，用媒體播放。
// 這樣手機螢幕關掉、切到別的 App 時，時間到了也會響。
let timerEl = null, timerUrl = null;
function buildTrack(sec) {
  if (BELL_TAIL) { // 無聲 MP3 幀接上頌缽，檔案小、聲音好
    const n = Math.max(1, Math.round(sec / .024)), K = 1000, chunk = new Uint8Array(K * SIL_FRAME.length);
    for (let i = 0; i < K; i++) chunk.set(SIL_FRAME, i * SIL_FRAME.length);
    const parts = []; for (let i = 0; i < Math.floor(n / K); i++) parts.push(chunk);
    const rest = n % K; if (rest) parts.push(chunk.subarray(0, rest * SIL_FRAME.length));
    parts.push(BELL_TAIL);
    return URL.createObjectURL(new Blob(parts, { type: 'audio/mpeg' }));
  }
  const sr = sec <= 3600 ? 4000 : 2000, tail = 14, n = Math.ceil((sec + tail) * sr);
  const buf = new ArrayBuffer(44 + n), v = new DataView(buf), w = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); w(36, 'data'); v.setUint32(40, n, true);
  const d = new Uint8Array(buf, 44); d.fill(128);
  const parts = sr >= 4000 ? [[528, .5], [1056, .18], [1584, .08]] : [[528, .55], [792, .12]];
  for (const off of [0, 3, 6]) { const st = Math.floor((sec + off) * sr), len = Math.floor(5 * sr);
    for (let i = 0; i < len && st + i < n; i++) { const t = i / sr, env = Math.min(1, t / .02) * Math.exp(-t * 1.1);
      let x = 0; for (const [f, g] of parts) x += g * Math.sin(2 * Math.PI * f * t); const k = st + i; d[k] = Math.max(0, Math.min(255, d[k] + Math.round(x * env * 110))); } }
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
}
function retrack() { if (T.run === 'on') startTrack(); else if (T.run === 'paused') stopTrack(); }
function togglePause() {
  if (T.run === 'on') { T.run = 'paused'; T.pausedAt = Date.now(); try { timerEl && timerEl.pause(); } catch {} }
  else if (T.run === 'paused') { T.pausedTotal += Date.now() - T.pausedAt; T.pausedAt = null; T.run = 'on'; unlockAudio();
    if (timerEl && !timerEl.ended) timerEl.play().catch(() => {}); else startTrack(); }
  saveT(); try { updateTimerUI(); } catch {}
}
function stopTrack() { try { if (timerEl) { timerEl.pause(); timerEl.removeAttribute('src'); timerEl.load(); } } catch {} if (timerUrl) URL.revokeObjectURL(timerUrl); timerEl = null; timerUrl = null; }
function startTrack() {
  stopTrack(); if (T.off || !T.bell || T.run !== 'on') return;
  const left = T.min * 60 - elapsed(); if (left <= 0) return;
  try { timerUrl = buildTrack(left); timerEl = new Audio(timerUrl); timerEl.setAttribute('playsinline', ''); timerEl.preload = 'auto';
    // 鐘聲響完就收掉，不讓鎖定畫面的播放器停在那裡、或重播一次
    timerEl.addEventListener('ended', () => { if (elapsed() >= T.min * 60 - 20) { T.alerted = true; saveT(); } stopTrack(); if ('mediaSession' in navigator) { try { navigator.mediaSession.metadata = null; navigator.mediaSession.playbackState = 'none'; } catch {} } });
    timerEl.play().catch(() => stopTrack());
    if ('mediaSession' in navigator) { try {
      navigator.mediaSession.setActionHandler('pause', () => { if (T.run === 'on') togglePause(); });
      navigator.mediaSession.setActionHandler('play', () => { if (T.run === 'paused') togglePause(); });
      ['seekbackward', 'seekforward', 'seekto', 'previoustrack', 'nexttrack'].forEach(a => { try { navigator.mediaSession.setActionHandler(a, null); } catch {} });
    } catch {} }
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: '正念計時中', artist: '正念空間', album: T.min + ' 分鐘' });
  } catch { stopTrack(); }
}
async function keepAwake(on) {
  try {
    if (on && 'wakeLock' in navigator && !wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => wake = null); }
    if (!on && wake) { await wake.release(); wake = null; }
  } catch {}
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && T.run === 'on') keepAwake(true); });
// 按「結束練習」：記錄按下那一刻的時間。超過設定時間，先問一次是不是忘了按
function finishPractice() {
  document.getElementById('upsheet')?.remove();
  const sec = elapsed(), min = Math.max(1, Math.round(sec / 60)), planned = T.off ? null : T.min;
  const base = { type: T.type, custom: T.custom, planned, timedSec: sec, note: '', vis: 'class', pre: T.pre || null };
  const done = (m, extra = {}) => { D = Object.assign({}, base, { min: m, maxMin: m, okLong: m }, extra); T.pre = null;
    store.set('pending', D); T.run = 'idle'; saveT(); stopTrack(); keepAwake(false); go('#/done'); };
  const over = planned ? min > planned : min > 120;
  if (!over || T.contd) return done(min);
  const o = document.createElement('div'); o.className = 'sheet-wrap'; o.id = 'sheet';
  o.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-h"><h3 id="sheet-h">這次練了 ${min} 分鐘 🌿</h3>
    <p style="font-size:17px;margin:0;text-align:center">${planned ? '比原本設定的 ' + planned + ' 分鐘久一些。' : '這次的時間比較長。'}<br>幫你確認一下，時間有沒有記對？</p>
    <button class="btn block" data-ov="yes">沒錯，記 ${min} 分鐘</button>
    <button class="btn soft block" data-ov="no">我忘了按結束，調整一下時間</button>
    <button class="link" data-ov="back" style="text-align:center">回去繼續練習</button></div>`;
  document.body.appendChild(o);
  o.addEventListener('click', ev => { const b = ev.target.closest('[data-ov]'); if (!b) return; o.remove();
    if (b.dataset.ov === 'yes') done(min);
    else if (b.dataset.ov === 'no') done(min, { fixing: true });
  });
}
// 時間到：問「還要繼續練習嗎？」。3 分鐘內沒按，就自動停在時間到的那一刻（例如設 30 分鐘，就記 30 分鐘）
// 按「繼續」之後，每 30 分鐘再問一次；沒設定時間（不提醒）的，60 分鐘時第一次問
const ASK_WAIT = 180;
const askAtSec = () => T.askAt != null ? T.askAt : (T.off ? 3600 : T.min * 60);
function autoStop(at) {
  document.getElementById('upsheet')?.remove(); document.getElementById('sheet')?.remove();
  const min = Math.max(1, Math.round(at / 60));
  D = { type: T.type, custom: T.custom, planned: T.off ? null : T.min, timedSec: at, note: '', vis: 'class', pre: T.pre || null, min, maxMin: min, okLong: min, auto: true };
  T.pre = null; store.set('pending', D); T.run = 'idle'; saveT(); stopTrack(); keepAwake(false); go('#/done');
}
function checkAsk() {
  if (T.run !== 'on') return false;
  const sec = elapsed(), at = askAtSec();
  if (sec >= at + ASK_WAIT) { autoStop(at); return true; }
  if (sec >= at && T.upAsked !== at) {
    T.upAsked = at; T.alerted = true; saveT();
    if (T.bell && !(timerEl && !timerEl.paused)) bell();
    if (T.buzz && navigator.vibrate) navigator.vibrate([400, 200, 400, 200, 400]);
  }
  if (sec >= at) timeUpSheet();
  return false;
}
function timeUpSheet() {
  if (T.run !== 'on' || document.getElementById('upsheet') || document.getElementById('sheet') || document.visibilityState !== 'visible') return;
  const at = askAtSec(), m = Math.round(at / 60);
  const o = document.createElement('div'); o.className = 'sheet-wrap'; o.id = 'upsheet';
  o.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="up-h"><h3 id="up-h">${m} 分鐘到了 🌿</h3>
    <p style="font-size:18px;margin:0;text-align:center"><b>還要繼續練習嗎？</b></p>
    <p style="font-size:15px;margin:0;text-align:center;color:var(--muted)"><span id="upcd">3:00</span> 內沒有按，就會自動結束，記錄 ${m} 分鐘。</p>
    <button class="btn block" data-up="go">繼續練習</button><button class="btn soft block" data-up="end">結束練習</button></div>`;
  document.body.appendChild(o); updAskCd();
  o.addEventListener('click', ev => { const b = ev.target.closest('[data-up]'); if (!b) return; o.remove();
    if (b.dataset.up === 'end') return finishPractice();
    T.askAt = elapsed() + 1800; T.contd = true; T.upAsked = null; saveT(); toast('好，繼續陪你練習 ♡'); });
}
function updAskCd() { const el = document.getElementById('upcd'); if (!el) return; const left = Math.max(0, askAtSec() + ASK_WAIT - elapsed()); el.textContent = Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0'); }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') setTimeout(checkAsk, 400); });
function startTick() {
  clearInterval(tick);
  tick = setInterval(() => {
    if (T.run === 'idle') return clearInterval(tick);
    if (checkAsk()) return clearInterval(tick);
    updAskCd();
    // 只要畫面上有碼錶就更新（網址是 #/、空白或 #/today 都算）
    if (document.getElementById('clock')) updateTimerUI();
  }, 500);
}
const fmt = s => String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');

// ---------- router ----------
const routes = {};
let busy = false;
async function go(hash) { if (location.hash !== hash) location.hash = hash; else render(); }
window.addEventListener('hashchange', render);

async function render() {
  const h = location.hash || '#/';
  const name = h.slice(2).split('?')[0] || '';
  if (!S.session) return show(viewLogin());
  try {
    await loadContent();
    if (!S.profile) await loadMe();
  } catch (e) { return show(`<div class="soon">載入失敗：${esc(niceErr(e))}<br><button class="btn" data-act="reload">再試一次</button></div>`); }
  const isTeacher = actsTeacher();
  let r = name;
  if (isAdmin() && viewMode() === 'student' && ['teacher', 'tstudent', 'tguide'].includes(r)) r = 'today';
  if (chatChannel && !['chat', 'tstudent', 'teacher'].includes(r)) { sb.removeChannel(chatChannel); chatChannel = null; }
  if (!['teacher', 'teacher-key', 'join', 'tstudent', 'tguide'].includes(r) && !(r === 'group' && isTeacher) && !S.member && !isSolo()) r = isTeacher ? 'teacher' : 'join';
  if (isSolo() && ['ws', 'wsview', 'group', 'chat', 'forest'].includes(r)) r = 'today';
  if (r === '' ) r = 'today';
  if (S.member && !S.profile.display_name && !isTeacher && !['me'].includes(r)) r = 'hello';
  const fn = routes[r] || routes.today;
  try { const out = await fn(); if (out != null) show(out, !['join', 'hello', 'teacher', 'teacher-key', 'tstudent', 'tguide', 'done', 'result'].includes(r), r); }
  catch (e) { show(`<div class="soon">出了點問題：${esc(niceErr(e))}<br><button class="btn" data-act="reload">再試一次</button></div>`); }
}
function show(html, nav = false, active = '') {
  show.keepY = window.scrollY;
  $app.classList.toggle('no-nav', !nav);
  $app.innerHTML = html + (nav ? navBar(active) : '') + viewPill();
  if (active === 'today') { updateTimerUI(); maybeTour(); setTimeout(() => { if (location.hash.startsWith('#/today') || !location.hash || location.hash === '#/') maybeGreet(); }, 700); }
  if (active === 'result') resultFx();
  if (active === 'companion') startWander();
  const here = location.hash; if (here !== show.last) window.scrollTo(0, 0); else window.scrollTo(0, show.keepY || 0); show.last = here;
  if (nav) refreshBadge();
}
function navBar(a) {
  const t = isSolo() ? [['today', '今天', icon.today], ['course', '課程', icon.course]].concat(simple() ? [] : [['companion', '念獸', icon.group]], [['log', '紀錄', icon.log], ['me', '我的', icon.chat]])
    : [['today', '今天', icon.today], ['course', '課程', icon.course], ['log', '紀錄', icon.log], ['group', '大家', icon.group], actsTeacher() ? ['teacher', '後台', icon.chat] : ['chat', '老師', icon.chat]];
  const cur = (isSolo() ? { rules: 'companion', dex: 'companion', audio: 'course' } : { audio: 'course', companion: 'today', rules: 'today', me: 'today', dex: 'today', forest: 'today', ws: 'log', wsview: 'log' })[a] || a;
  return `<nav class="tabs" aria-label="主要選單">${t.map(([k, l, i]) => `<a href="#/${k}" class="${cur === k ? 'on' : ''}" ${cur === k ? 'aria-current="page"' : ''}>${i}${l}</a>`).join('')}</nav>`;
}

const STATES = [[1, '很緊繃'], [2, '有點緊'], [3, '還好'], [4, '放鬆'], [5, '很平靜']];
const stateName = v => (STATES.find(x => x[0] === v) || [])[1] || '';
const stateRow = (act, cur) => `<div class="stateRow">${STATES.map(([v, l]) => `<button type="button" class="stateBtn s${v} ${cur === v ? 'on' : ''}" aria-pressed="${cur === v}" data-act="${act}" data-v="${v}"><i></i><span>${l}</span></button>`).join('')}</div>`;
// 老師介紹（之後有第二位老師，再改成每班各自的老師）
const TEACHER = { name: '吳佳霖 博士', role: 'Mindfulness Facilitator', photo: 'img/teacher-wu.jpg', link: 'https://mindfulness-space.com/',
  cert: '正念減壓 MBSR 創始人 Jon Kabat-Zinn 博士親筆授權 Taiwan Mindfulness Center 認證師資',
  lines: ['多年在各級學校、醫學中心、企業與社區帶領正念講座、工作坊與 MBSR 課程，被學員親切譽為「最接地氣的正念導師」。',
    '秉持當下、同在、誠心與善意，以溫暖真摯的風格陪伴每一位學員。',
    '也深耕頌缽音波療癒多年，以聲音為引，帶領學員在共振中放鬆、找回內在的和諧。'] };
function teacherStrip() {
  return `<button class="tstrip" data-act="teacher-bio"><img src="${TEACHER.photo}" alt=""><span><small>你的老師</small><b>${esc(TEACHER.name)}</b></span><em>認識老師 ›</em></button>`;
}
function teacherBioSheet() {
  const o = document.createElement('div'); o.className = 'sheet-wrap'; o.id = 'sheet';
  o.innerHTML = `<div class="sheet tbio" role="dialog" aria-modal="true" aria-labelledby="sheet-h">
    <img class="tphoto" src="${TEACHER.photo}" alt="${esc(TEACHER.name)}">
    <h3 id="sheet-h">${esc(TEACHER.name)}</h3><div class="hint" style="font-size:15px;margin:0">${esc(TEACHER.role)}</div>
    <div class="tcert">${esc(TEACHER.cert)}</div>
    ${TEACHER.lines.map(l => `<p>${esc(l)}</p>`).join('')}
    <a class="btn soft block" href="${TEACHER.link}" target="_blank" rel="noopener">看完整介紹 ›</a>
    <button class="btn block" data-sheet="close">關閉</button></div>`;
  document.body.appendChild(o);
  o.addEventListener('click', ev => { if (ev.target === o || ev.target.closest('[data-sheet=close]')) o.remove(); });
}
// 開新一期八週課程時，只要改這兩個網址
const UPCOMING_LINK = 'https://mindfulness-space.com/upcoming/';
const MBSR_SIGNUP_LINK = 'https://mindfulness-space.com/mbsr-20270312/';
const SOCIAL = [
  ['new', '最新開課', '#/course?v=signup', '工作坊、八週課程'],
  ['web', '官方網站', 'https://mindfulness-space.com/', '正念空間'],
  ['line', 'LINE', 'https://line.me/ti/p/HLZmRWNxm4', '直接問我們'],
  ['ig', 'Instagram', 'https://www.instagram.com/mindfulness.space.tw/', '追蹤我們'],
  ['fb', 'Facebook', 'https://www.facebook.com/mindfulness.space.tw/', '粉絲專頁'],
  ['mail', 'Email 聯絡我們', 'mailto:mindfulnessspace.tw@gmail.com', 'mindfulnessspace.tw@gmail.com']];
const SOC_ICON = {
  new: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4M12 13.5l1 2 2.2.3-1.6 1.5.4 2.2-2-1-2 1 .4-2.2-1.6-1.5 2.2-.3z"/></svg>',
  web: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>',
  line: '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M12 3C6.5 3 2 6.6 2 11c0 3.9 3.5 7.2 8.3 7.9.3.1.8.2.9.5.1.3.1.7 0 1l-.1.9c0 .3-.2 1 .9.5s5.8-3.4 7.9-5.9C21.4 14.3 22 12.7 22 11c0-4.4-4.5-8-10-8z"/></svg>',
  ig: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor"/></svg>',
  mail: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>',
  fb: '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M14 8h3V4h-3c-2.8 0-4.5 1.8-4.5 4.6V11H7v4h2.5v6h4v-6H16l.5-4h-3V8.8c0-.5.3-.8.5-.8z"/></svg>' };
const WISHES = ['願你平安', '願你今天輕鬆一點', '願你好好休息', '願你對自己溫柔', '願你感覺被陪伴', '願你健康'];
const ATT_SAY = {
  nonjudging: '只是看見，不用打分數。今天的你，剛剛好。', patience: '慢慢來，山也是一點一點長高的。',
  beginner: '像第一次一樣看，世界又變新了。', trust: '你的身體知道很多事，我相信你。',
  nonstriving: '不用變成什麼，在這裡就很好。', acceptance: '現在是這樣，也沒關係。我陪你。',
  lettinggo: '吐一口氣，讓它飄走吧。', gratitude: '謝謝你今天來練習，也謝謝我們都在這裡。',
  generosity: '你把溫暖分出去了，它也會回到你身上。'
};
const famPractice = fid => S.types.filter(t => t.family_id === fid).map(t => t.name_zh).join('或') || '練習';
const isSolo = () => !S.member && S.profile && S.profile.solo && S.profile.role !== 'teacher';
// 管理者（創辦人）可以切換三種畫面：管理者／老師／學生
const isAdmin = () => !!(S.profile && S.profile.is_admin);
const viewMode = () => isAdmin() ? store.get('viewAs', 'admin') : (S.profile && S.profile.role === 'teacher' ? 'teacher' : 'student');
const actsTeacher = () => !!(S.profile && S.profile.role === 'teacher' && viewMode() !== 'student');
const adminUI = () => isAdmin() && viewMode() === 'admin';
function viewPill() {
  if (!isAdmin()) return '';
  const L = { admin: '管理者', teacher: '老師', student: '學生' };
  return `<button class="viewpill" data-act="view-switch" aria-label="切換畫面，現在是${L[viewMode()]}畫面">👁 ${L[viewMode()]}畫面</button>`;
}
async function viewSheet() {
  const tl = await sb.rpc('teacher_list'); const TL = Array.isArray(tl.data) ? tl.data : [];
  const me = S.session.user.id; const vt = store.get('viewTeacher', null) || (TL.find(t => t.id !== me) || TL[0] || {}).id;
  const cur = viewMode();
  const o = document.createElement('div'); o.className = 'sheet-wrap'; o.id = 'sheet';
  o.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-h"><h3 id="sheet-h">切換畫面</h3>
    <div class="hint" style="font-size:15px;margin:0">只有管理者看得到這個按鈕。切換只改變你看到的畫面，資料都一樣。</div>
    <div class="viewopts">
      <button class="viewopt ${cur === 'admin' ? 'on' : ''}" data-v="admin"><b>管理者</b><span>看得到所有班級，可以建班、選帶課老師</span></button>
      <button class="viewopt ${cur === 'teacher' ? 'on' : ''}" data-v="teacher"><b>老師</b><span>像這位老師一樣，只看他帶的班</span>
        ${TL.length ? `<select class="input" id="vt" aria-label="看哪位老師的畫面" style="margin-top:6px">${TL.map(t => `<option value="${t.id}" ${t.id === vt ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select>` : ''}</button>
      <button class="viewopt ${cur === 'student' ? 'on' : ''}" data-v="student"><b>學生</b><span>用你自己的學生帳號，看學員的畫面${S.member ? '' : '（你要先加入一個班）'}</span></button>
    </div>
    <button class="btn soft block" data-sheet="close">關閉</button></div>`;
  document.body.appendChild(o);
  o.addEventListener('click', async ev => {
    if (ev.target.closest('select')) return;
    const b = ev.target.closest('[data-v]');
    if (b) { const v = b.dataset.v; store.set('viewAs', v); const sel = o.querySelector('#vt'); if (sel) store.set('viewTeacher', sel.value);
      store.set('tc', null); o.remove(); await loadMe(); go(v === 'student' ? '#/today' : '#/teacher'); return; }
    if (ev.target === o || ev.target.closest('[data-sheet=close]')) o.remove(); });
}

// ---------- login ----------
// 登入：大家都一樣，不用密碼。輸入 Email → 收信 → 輸入驗證碼（或點信裡的連結）
let loginEmail = '', loginMsg = '';
function viewLogin() {
  $app.classList.add('no-nav');
  const step2 = !!loginEmail;
  return `
  <div class="band center"><img class="logo big" src="img/logo.png" alt="mindfulness space 正念空間"><h1>${step2 ? '看一下你的信箱' : '歡迎'}</h1><div class="sub">八週正念課程 · 一起練習</div></div>
  ${step2 ? `<form class="form" data-form="otp" novalidate>
    ${loginMsg}
    <p style="font-size:18px;line-height:1.6;margin:0">驗證碼已經寄到<br><b>${esc(loginEmail)}</b></p>
    <label class="lab" for="otp">信裡的驗證碼</label>
    <input class="input code" id="otp" name="otp" inputmode="numeric" autocomplete="one-time-code" maxlength="8" pattern="[0-9]*" required style="font-size:26px;letter-spacing:.3em;text-align:center">
    <button class="btn block" type="submit">登入</button>
    <div class="hint" style="font-size:15px;text-align:center">沒收到？看一下垃圾信件匣，或等一分鐘再寄一次。</div>
    <div class="between"><button class="link" type="button" data-act="otp-back">換一個 Email</button><button class="link" type="button" data-act="otp-again">再寄一次</button></div>
  </form>` : `<form class="form" data-form="login" novalidate>
    ${loginMsg}
    <label class="lab" for="em">你的 Email</label>
    <input class="input" id="em" name="email" type="email" autocomplete="email" inputmode="email" required>
    <button class="btn block" type="submit">寄驗證碼給我</button>
    <div class="hint" style="font-size:16px;text-align:center">不用密碼。我們會寄一組驗證碼到你的信箱，輸入就登入了。第一次用也一樣。</div>
  </form>`}`;
}
async function sendCode(email) {
  const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: true, emailRedirectTo: location.origin + location.pathname } });
  if (error) throw error;
}

// ---------- 老師用 email 登記、自動加入班級的學員：第一次進來先取個稱呼 ----------
routes.hello = () => `
  <div class="band center"><img class="logo big" src="img/logo.png" alt="mindfulness space 正念空間"><h1>歡迎來到${esc(S.klass ? S.klass.name : '正念課程')}</h1><div class="sub">老師已經幫你加入班級了 ♡</div></div>
  <form class="form" data-form="hello">
    <label class="lab" for="hn">同學要怎麼稱呼你？</label>
    <input class="input" id="hn" name="n" maxlength="12" placeholder="例如：小雨" required style="font-size:19px">
    <div class="hint" style="font-size:16px">之後可以在「我的頁面」改。</div>
    <button class="btn block" type="submit">開始練習</button>
  </form>`;

// ---------- join a class ----------
routes.join = () => S.member ? `
  <div class="band"><div class="toprow"><a class="pill" href="#/me" style="padding:0 14px">‹ 我的</a></div><h1>加入另一個班級</h1><div class="sub">報名了新的課程？輸入老師給的班級代碼。</div></div>
  <form class="form" data-form="join">
    <label class="lab" for="code">新班級的代碼</label>
    <input class="input code" id="code" name="code" autocomplete="off" autocapitalize="characters" maxlength="10" required>
    <label class="lab" for="nick">在新班上的稱呼</label>
    <input class="input" id="nick" name="nick" maxlength="20" value="${esc((S.member && S.member.nickname) || S.profile.display_name || '')}" required>
    <div class="card hint" style="font-size:16px;color:var(--ink2)">你的念獸、蛋和所有練習紀錄都會留著。<br>同時在上好幾個班的話，你的練習和分享會出現在每一班。</div>
    <button class="btn block" type="submit">加入這個班級</button>
  </form>` : `
  <div class="band center"><img class="logo big" src="img/logo.png" alt="mindfulness space 正念空間"><h1>歡迎來到八週正念課程</h1><div class="sub">輸入老師給的班級代碼，和同學一起練習。</div></div>
  <form class="form" data-form="join">
    <label class="lab" for="code">班級代碼</label>
    <input class="input code" id="code" name="code" autocomplete="off" autocapitalize="characters" maxlength="10" required>
    <label class="lab" for="nick">在班上的稱呼</label>
    <input class="input" id="nick" name="nick" maxlength="20" value="${esc(S.profile.display_name || '')}" required>
    <div class="card hint" style="color:var(--ink2)"><b style="color:var(--ink)">誰看得到我的練習？</b><br>上課期間，只有同班同學和老師看得到。<br>每一筆紀錄，你都可以選擇「只給老師看」或「只有自己」。</div>
    <button class="btn block" type="submit">加入班級</button>
    <div class="between"><button class="link" type="button" data-act="logout">登出</button>${S.profile.role === 'teacher' ? '<a class="link" href="#/teacher">老師後台</a>' : '<a class="link" href="#/teacher-key">我是老師</a>'}</div>
  </form>
  <form class="form solo-card" data-form="solo">
    <h2 style="margin:0">沒有上課？也可以一起玩</h2>
    <div class="hint" style="font-size:16px;color:var(--ink2)">可以自己練習、孵蛋、養念獸、收集圖鑑。八週課程的內容、和同學的交流，只有上課的同學才看得到。之後拿到班級代碼，隨時可以再加入。</div>
    <label class="lab" for="sname">幫自己取個名字</label>
    <input class="input" id="sname" name="n" maxlength="12" value="${esc(S.profile.display_name || '')}" required>
    <button class="btn soft block" type="submit">我沒有上課，自己練習</button>
  </form>`;

// ---------- teacher (batch 1: become teacher + create class) ----------
routes['teacher-key'] = () => `
  <div class="band center"><h1>老師登入</h1><div class="sub">輸入老師碼，這個帳號就會變成老師帳號。</div></div>
  <form class="form" data-form="teacher-key">
    <label class="lab" for="tk">老師碼</label>
    <input class="input code" id="tk" name="key" autocomplete="off" required>
    <button class="btn block" type="submit">確認</button>
    <a class="link" href="#/join" style="text-align:center">返回</a>
  </form>`;
// ---------- today ----------
routes.today = async () => {
  await loadGame();
  try { const pk = localStorage.getItem('ms.picknext'); if (pk && T.run === 'idle') { const t = S.types.find(x => x.id === pk); if (t) { T.type = t.id; T.min = t.suggested_min; T.off = false; saveT(); } } localStorage.removeItem('ms.picknext'); } catch {}
  if (!T.type) { T.type = S.types[0].id; T.min = S.types[0].suggested_min; saveT(); }
  const nick = (S.member && S.member.nickname) || S.profile.display_name || '';
  const hr = new Date().getHours();
  const hi = hr < 11 ? '早安' : hr < 18 ? '午安' : '晚安';
  const p = partner();
  const pill = p ? `<a class="pill" href="#/companion" aria-label="我的小念獸 ${esc(creatureInfo(p).name)}">${creatureImg(p, 36, { full: true, bare: true })}${esc(creatureInfo(p).name)}</a>`
    : `<a class="pill" href="#/companion"><img src="img/egg.png" alt="">我的蛋</a>`;
  const intentLine = await intentionLine();
  const social = S.klass ? await togetherHTML() : '';
  const kinds = new Set(S.todaySessions.map(s => s.practice_type)).size;
  const badge = kinds >= 3 ? '今天已做 ' + kinds + ' 種 · 每次 ×1.5' : kinds === 2 ? '已做 2 種，再 1 種 ×1.5' : '做 3 種不同練習 ×1.5';
  return `
  <div class="band">
    <div class="toprow"><img class="logo" src="img/logo.png" alt="mindfulness space 正念空間">${simple() ? '' : `<span data-tour="pill">${pill}</span>`}</div>
    <div class="merow"><a class="mehead" href="#/me" aria-label="我的頁面">${avatar(S.session.user.id, nick, 56)}<span><h1>${hi}${nick ? '，' + esc(nick) : ''}</h1><small>我的頁面 ›</small></span></a>${cardIcon()}</div>
    ${intentLine}
    <div class="orbrow">
      <div class="orbwrap"><div class="orb" id="orb"><div class="clock" id="clock">00:00</div><div class="what" id="what"></div><div class="state" id="state"></div></div>${partner() && !simple() ? `<div class="buddy" id="buddy" aria-hidden="true">${creatureImg(partner(), 64, { full: true, bare: true })}<span class="buddy-say" id="buddy-say"></span></div>` : ''}</div>
      <div><div class="bandtext" id="bandtext"></div><div class="btnrow" id="tbtns"></div></div>
    </div>
    ${T.run === 'idle' ? `<button class="spacepill" data-act="space">需要停一下嗎？<b>跟著引導做三分鐘呼吸空間 ›</b></button><a class="spacepill audpill" href="#/audio">想跟著吳老師練習？<b>選一段引導音檔 ›</b></a>` : ''}
  </div>
  <div class="sec">
    ${a2hsBanner()}
    <h2>今天想練習什麼？</h2>
    <div class="chips" role="group" aria-label="選擇練習" data-tour="chips">
      ${S.types.map(t => `<button class="chip ${T.type === t.id ? 'on' : ''}" aria-pressed="${T.type === t.id}" data-act="pick" data-id="${t.id}" ${T.run !== 'idle' ? 'disabled' : ''}>${t.id === 'custom' ? '＋ 自訂' : esc(t.name_zh)}</button>`).join('')}
    </div>
    ${T.type === 'custom' ? `<label class="lab" for="cname" style="font-weight:500;font-size:13px;color:var(--muted)">練習名稱（自己取）</label><input class="input" id="cname" data-bind="custom" maxlength="30" placeholder="例如：正念洗碗" value="${esc(T.custom)}">` : ''}
    <details class="remindbox" data-tour="remind" ${remindOpen ? 'open' : ''}><summary><span>提醒：<b>${T.off ? '不提醒' : T.min + ' 分鐘'}</b>${!T.off && (T.bell || T.buzz) ? ' · ' + [T.bell ? '鐘聲' : '', T.buzz ? '震動' : ''].filter(Boolean).join('、') : ''}</span><em>調整</em></summary>
    <div style="display:flex;flex-direction:column;gap:10px;padding-top:10px"><div style="font-size:14px;font-weight:700">設定提醒時間 <span class="hint" style="font-weight:400">按 − ＋ 調整</span></div>
    <div class="row">
      <button class="round" data-act="minus" aria-label="減少時間">−</button>
      <div class="minbox"><span>提醒</span>${T.off ? '<b id="minv">—</b>' : `<input id="minv" class="mininput" type="number" inputmode="numeric" pattern="[0-9]*" min="1" max="180" value="${T.min}" aria-label="提醒時間幾分鐘（可以直接打字）">`}<span>${T.off ? '' : '分鐘'}</span></div>
      <button class="round" data-act="plus" aria-label="增加時間">+</button>
      <button class="chip sm ${T.off ? 'on' : ''}" aria-pressed="${T.off}" data-act="off">不提醒</button>
    </div>
    <div class="quickmins" role="group" aria-label="快速選擇提醒時間">${QUICK_MIN.map(m => `<button class="chip sm ${!T.off && T.min === m ? 'on' : ''}" aria-pressed="${!T.off && T.min === m}" data-act="setmin" data-m="${m}">${m}</button>`).join('')}</div>
    <div class="row" style="gap:6px"><span class="hint">時間到</span>
      <button class="chip sm ${T.bell ? 'on' : ''}" aria-pressed="${T.bell}" data-act="bell">${T.bell ? '✓ ' : ''}鐘聲</button>
      <button class="chip sm ${T.buzz ? 'on' : ''}" aria-pressed="${T.buzz}" data-act="buzz">${T.buzz ? '✓ ' : ''}震動</button>
      <button class="link" data-act="test-bell" style="font-size:13px;margin-left:auto">試聽</button>
    </div></div></details>
    <div class="hint">${T.off ? '不設提醒，碼錶會一直計時。' : T.min + ' 分鐘時提醒，想繼續就繼續。'}停下來時記錄實際時間。<button class="link" data-tour="direct" data-act="direct" style="font-size:13px;min-height:0">已經練完了？直接記錄</button></div>
    <div class="between" style="margin-top:6px"><h2>今天的練習</h2><span class="badge" data-tour="badge">${badge}</span></div>
    ${S.todaySessions.length ? S.todaySessions.map(s => `<div class="item"><div class="check">${icon.check}</div><div style="flex:1;font-size:15px">${esc(s.custom_name || typeName(s.practice_type))}${s.practice_type === 'custom' ? ' <span class="tag">自訂</span>' : ''}</div><span class="hint" style="white-space:nowrap">${s.actual_min} 分鐘${Number(s.credited_min) > s.actual_min ? ' ×1.5' : ''}</span></div>`).join('') : '<div class="empty">今天還沒有練習，從一個小小的開始就好。</div>'}
    ${social ? `<h2>和同學一起</h2>${social}` : ''}
    <div style="height:8px"></div>
  </div>`;
};
let remindOpen = false;
document.addEventListener('toggle', e => { if (e.target.classList && e.target.classList.contains('remindbox')) remindOpen = e.target.open; }, true);
function updateTimerUI() {
  const sec = elapsed();
  const el = id => document.getElementById(id);
  if (!el('clock')) return;
  el('clock').textContent = fmt(sec);
  const t = S.types.find(x => x.id === T.type);
  el('what').textContent = T.type === 'custom' ? (T.custom || '自訂練習') : (t ? t.name_zh : '');
  const due = !T.off && sec >= T.min * 60;
  el('state').textContent = T.run === 'idle' ? '碼錶 · 正向計時' : T.run === 'paused' ? '暫停中' : due ? '時間到 · 可繼續' : '練習中';
  el('orb').classList.toggle('ring', T.run === 'on' && due);
  const bd = el('buddy');
  if (bd) {
    bd.classList.toggle('sit', T.run === 'on' && !due); bd.classList.toggle('paused', T.run === 'paused');
    bd.classList.toggle('done', T.run === 'on' && due); bd.classList.toggle('show', T.run !== 'idle');
    const bs = el('buddy-say'); const msg = T.run === 'on' && due ? '時間到囉' : T.run === 'paused' ? '休息一下' : T.run === 'on' && sec < 4 ? '我陪你' : '';
    if (bs.textContent !== msg) bs.textContent = msg; bs.classList.toggle('on', !!msg);
  }
  let bt;
  if (T.run === 'idle') {
    const wk = currentWeek();
    const sug = wk && wk.home_practices && wk.home_practices[0] ? wk.home_practices[0][0] : null;
    bt = sug ? '本週建議：' + sug : '準備好了就開始';
  } else if (T.off) bt = '不提醒，想停就按結束';
  else bt = due ? '提醒時間到了' : '距離提醒還有 ' + Math.ceil((T.min * 60 - sec) / 60) + ' 分鐘';
  el('bandtext').textContent = bt;
  const want = T.run === 'idle' ? 'idle' : T.run;
  if (el('tbtns').dataset.s !== want) {
    el('tbtns').dataset.s = want;
    el('tbtns').innerHTML = T.run === 'idle'
      ? '<button class="btn white" data-act="start">開始練習</button>'
      : `<button class="btn ghost" data-act="pause">${T.run === 'paused' ? '繼續' : '暫停'}</button><button class="btn white" data-act="finish">結束</button><button class="link" data-act="cancel" style="color:#e6eeec;font-size:13px">取消</button>`;
  }
}
function currentWeek(k = S.klass) {
  if (!k || !k.starts_on) return null;
  const days = Math.floor((new Date(todayTW()) - new Date(k.starts_on)) / 864e5);
  const w = Math.floor(days / 7) + 1;
  return w >= 1 && w <= 8 ? S.weeks.find(x => x.week === w) : null;
}

// ---------- done (record) ----------
let D = store.get('pending', null);
const QUICK_MIN = [5, 10, 15, 20, 30, 45, 60];
// 練習完成頁的快速選擇：往下修正時只列比碼錶少的時間
const quickD = max => { const xs = QUICK_MIN.filter(m => max == null || m < max); if (max != null) xs.push(max);
  return `<div class="quickmins" role="group" aria-label="快速選擇分鐘">${xs.map(m => `<button type="button" class="chip sm ${D.min === m ? 'on' : ''}" aria-pressed="${D.min === m}" data-act="dset" data-m="${m}">${max != null && m === max ? '原本 ' + m : m}</button>`).join('')}</div>`; };
routes.done = () => {
  if (!D) return go('#/today');
  const t = S.types.find(x => x.id === D.type);
  const name = D.type === 'custom' ? (D.custom || '自訂練習') : t.name_zh;
  const p = partner();
  const growHere = S.creatures.filter(c => c.stage < 4 && c.location !== 'forest' && c.family_id === t.family_id);
  const timed = D.timedSec != null ? Math.floor(D.timedSec / 60) + ' 分 ' + (D.timedSec % 60) + ' 秒' : null;
  return `
  <div class="band" style="flex-direction:row;align-items:center;gap:16px;padding-top:calc(28px + env(safe-area-inset-top))">
    <div class="orb" style="width:80px;height:80px;box-shadow:none"><svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#2f3320" stroke-width="2.5" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg></div>
    <div><h1 style="font-size:25px">練習完成</h1><div class="sub" style="font-size:14px">${esc(name)}${timed ? ' · 碼錶 ' + timed : ''}</div></div>
  </div>
  <form class="form" data-form="done">
    ${D.auto ? `<div class="card" style="background:var(--teal-l,#e6f0ee);border:0;font-size:15px;line-height:1.7">剛剛沒有按「繼續」，計時器在 <b>${D.min} 分鐘</b>時自動停下來了 🌿 這次就記錄 ${D.min} 分鐘。</div>` : ''}
    ${simple() ? '' : growHere.length ? `<div class="sandcard">${creatureImg(growHere[0], 56, { full: true, bare: true })}<div style="font-size:15px;line-height:1.5"><b>${growHere.map(c => esc(creatureInfo(c).name)).join('、')}會長大</b><br><span style="font-size:14px;color:var(--olive)">做${esc(t.name_zh)}，只會養${esc((S.families[t.family_id] || {}).name_zh || '')}家族的念獸</span></div></div>`
      : `<div class="sandcard"><img src="img/egg.png" alt=""><div style="font-size:14px;line-height:1.5"><b>蛋正在等你</b><br><span style="font-size:13px;color:var(--olive)">這次練習會放進「${esc(t.name_zh)}巢」孵蛋</span></div></div>`}
    <div class="between"><h2 style="margin:0;font-size:17px">實際練習時間</h2>${D.timedSec != null ? `<span class="hint">碼錶：${Math.max(1, Math.round(D.timedSec / 60))} 分鐘</span>` : ''}</div>
    ${D.timedSec != null && !D.manual ? `<div class="row">
      <button type="button" class="round" data-act="dminus" aria-label="往下修正一分鐘">−</button>
      <div class="minbox big"><input id="dmin" class="mininput" type="number" inputmode="numeric" pattern="[0-9]*" min="1" max="${dCap()}" value="${D.min}" aria-label="練習幾分鐘（可以直接打字）"><span>分鐘</span></div>
      <span class="round" aria-hidden="true" style="visibility:hidden"></span>
    </div>
    ${quickD(D.maxMin)}
    <div class="hint">${D.fixing ? '忘了按結束沒關係，點中間的數字直接打字，或按下面的數字，改成你實際練習的時間。' : '這是計時器記下的時間。如果中間忘了按結束，可以點數字往下修正，但不能增加。'}</div>` : `<div class="row">
      <button type="button" class="round" data-act="dminus" aria-label="減少一分鐘">−</button>
      <div class="minbox big"><input id="dmin" class="mininput" type="number" inputmode="numeric" pattern="[0-9]*" min="1" max="${dCap()}" value="${D.min}" aria-label="練習幾分鐘（可以直接打字）"><span>分鐘</span></div>
      <button type="button" class="round" data-act="dplus" aria-label="增加一分鐘">+</button>
    </div>
    ${quickD(null)}
    <div class="hint">直接記錄：點中間的數字可以直接打字，也可以按下面的快速選擇。</div>`}
    ${D.type === 'custom' ? `<label class="lab" for="dcname">練習名稱</label><input class="input" id="dcname" data-bind-d="custom" maxlength="30" value="${esc(D.custom || '')}" placeholder="例如：正念洗碗">` : ''}
    ${D.timedSec == null ? `<label class="lab" for="dtype">練習</label><select class="input" id="dtype" data-bind-d="type">${S.types.map(x => `<option value="${x.id}" ${x.id === D.type ? 'selected' : ''}>${esc(x.name_zh)}</option>`).join('')}</select>` : ''}
    <label class="lab" for="note" style="font-size:17px;margin-top:4px">一句觀察</label>
    <textarea class="input" id="note" data-bind-d="note" maxlength="500" placeholder="例如：伸展到左邊時，發現肩膀一直在用力。">${esc(D.note || '')}</textarea>
    <div style="font-size:17px;font-weight:700;margin-top:4px">${D.pre ? `練習前你覺得「${esc(stateName(D.pre))}」，現在呢？` : '練完之後，現在的身體和心'} <span class="hint" style="font-weight:400">（可以不選）</span></div>
    ${stateRow('post', D.post)}
    ${D.pre && D.post ? `<div class="hint" style="font-size:16px">${D.post > D.pre ? '比練習前放鬆了一些。' : D.post === D.pre ? '和練習前差不多，這也很好。' : '比練習前更緊一點。看見了，就已經是練習。'}</div>` : ''}
    ${(S.attitudes || []).length ? `<div style="font-size:17px;font-weight:700;margin-top:4px">今天我注意到…… <span class="hint" style="font-weight:400">（九大態度，可以不選）</span></div>
    <div class="chips wrap att-chips">${S.attitudes.map(a => `<button type="button" class="chip ${D.att === a.id ? 'on' : ''}" aria-pressed="${D.att === a.id}" data-act="attpick" data-v="${a.id}">${esc(a.name_zh)}</button>`).join('')}</div>
    ${D.att && S.att[D.att] ? `<div class="hint" style="font-size:16px">${esc(S.att[D.att].name_zh)}：${esc(S.att[D.att].meaning)}</div>` : ''}` : ''}
    ${isSolo() ? '<div class="hint" style="font-size:16px">這則紀錄只有你自己看得到。</div>' : `<div style="font-size:17px;font-weight:700;margin-top:4px">誰可以看到</div>
    <div class="seg">
      <button type="button" class="chip ${D.vis === 'class' ? 'on' : ''}" aria-pressed="${D.vis === 'class'}" data-act="vis" data-v="class">分享給大家</button>
      <button type="button" class="chip ${D.vis === 'teacher' ? 'on' : ''}" aria-pressed="${D.vis === 'teacher'}" data-act="vis" data-v="teacher">只給老師看</button>
      <button type="button" class="chip ${D.vis === 'private' ? 'on' : ''}" aria-pressed="${D.vis === 'private'}" data-act="vis" data-v="private">只有自己</button>
    </div>
    ${S.alumni && D.vis === 'class' ? `<label class="anonchk big"><input type="checkbox" data-act="alum" ${D.alum ? 'checked' : ''}>也分享到校友圈（所有結業的學長姐都看得到）</label>` : ''}
    <div class="hint" style="font-size:16px">${D.vis === 'class' ? '時間和觀察會出現在「大家」，同學和老師都看得到。' : D.vis === 'teacher' ? '只有老師看得到這則紀錄，同學看不到。' : '只留在你自己的紀錄裡，老師和同學都看不到。念獸一樣會長大。'}</div>`}
    <button class="btn block" type="submit" style="margin-top:6px">儲存紀錄</button>
    <button class="link" type="button" data-act="discard" style="text-align:center">先不記錄</button>
  </form>`;
};

const D_last_type = () => S.lastType || '';
// ---------- result ----------
routes.result = () => {
  const r = S.lastResult; if (!r) return go('#/today');
  if (simple()) return `<div class="band center"><div class="orb" style="width:84px;height:84px;margin:0 auto;box-shadow:none"><svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#2f3320" stroke-width="2.5" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg></div><h1>記錄好了</h1><div class="sub">謝謝你今天花時間陪自己。</div></div>
    <div class="sec"><a class="btn block" href="#/today">回到今天</a><a class="btn soft block" href="#/log">看我的紀錄</a></div>`;
  const parts = [];
  let hatchHTML = '';
  if (r.hatched) {
    const c = S.creatures.find(x => x.id === r.hatched.creature_id) || { family_id: r.hatched.family_id, stage: 1, growth_min: 0 };
    const i = creatureInfo(c);
    hatchHTML = `<div class="hatch fam-${r.hatched.family_id}" id="hatch">
      <div class="hatch-stage">
        <div class="hatch-glow"></div><div class="burst" aria-hidden="true">${Array.from({ length: 14 }, (_, k) => `<i style="--a:${k * 360 / 14}deg;--d:${70 + (k % 3) * 22}px"></i>`).join('')}</div>
        <button class="hatch-egg" id="hatch-egg" aria-label="點蛋，讓牠孵出來"><img src="img/${r.hatched.golden ? 'egg' : 'egg'}.png" alt="" id="hatch-egg-img" ${r.hatched.golden ? 'style="filter:sepia(.6) saturate(2.2)"' : ''}></button>
        <div class="hatch-baby">${creatureImg(c, 200, { bare: true })}</div>
      </div>
      <div class="hatch-text" id="hatch-text"><h3>蛋在動！</h3><div class="hint">輕輕點蛋三下，幫牠出來</div></div>
      <div class="hatch-done"><h3>孵出來了！${esc(i.name)}</h3><div class="hint">${esc(i.fam.name_zh)}家族 · ${esc(i.fam.meaning || '')}</div>${r.hatched.golden ? '<span class="badge">金蛋孵出 · 稀有款機率更高</span>' : ''}<div class="hint" style="margin-top:6px">${esc(famOf(r.hatched.family_id).hatch)}。牠會跟著你的每一次練習慢慢長大。</div></div>
    </div>`;
  }
  for (const u of r.stage_ups || []) {
    const c = S.creatures.find(x => x.id === u.creature_id);
    if (!c) continue;
    const i = creatureInfo(c);
    const final = u.to === 4; const v = final && S.variants[c.variant_id];
    const fromImg = stageImgUrl(c.family_id, u.from);
    const st = S.stages[c.family_id + ':' + u.from]; const oldName = st ? st.name_zh : i.fam.name_zh;
    const fromK = STAGE_SCALE[u.from] || 1, toK = STAGE_SCALE[u.to] || 1;
    const rar = v ? v.rarity : '';
    parts.push(`<div class="grow fam-${c.family_id} ${final ? 'final' : ''} ${rar}" style="--from:${fromK / toK}">
      <div class="grow-stage">
        <div class="hatch-glow"></div><i class="ring"></i>
        <div class="burst" aria-hidden="true">${Array.from({ length: final ? 22 : 16 }, (_, k) => `<i style="--a:${k * 360 / (final ? 22 : 16)}deg;--d:${80 + (k % 4) * 22}px"></i>`).join('')}</div>
        <button class="grow-old" aria-label="點${esc(oldName)}，讓牠長大">${fromImg ? `<img src="${esc(fromImg)}" alt="" style="width:${Math.round(200 * fromK)}px;height:${Math.round(200 * fromK)}px">` : creatureImg({ ...c, stage: u.from }, Math.round(200 * fromK), { bare: true, full: true })}</button>
        <div class="grow-new">${creatureImg(c, 200, { bare: true })}</div>
        <div class="twinkles" aria-hidden="true">${Array.from({ length: 7 }, (_, k) => `<i style="left:${10 + k * 13}%;top:${15 + (k * 37) % 60}%;animation-delay:${(k * .35).toFixed(2)}s">✦</i>`).join('')}</div>
      </div>
      <div class="grow-pre"><h3>咦？${esc(oldName)}在發光…</h3><div class="hint">${final ? '牠好像要變成最後的樣子了！' : ''}點牠一下</div></div>
      <div class="grow-post"><h3>${i.nick ? esc(i.nick) + (final ? ' 變成了' : ' 長成了') + esc(i.species) + '！' : (final ? '最終型態！' : '長大了！') + esc(i.species)}</h3>
        ${v ? `<span class="rarity">${({ common: '普通', uncommon: '少見 ✦', rare: '稀有 ✦✦' })[v.rarity]}</span><div class="hint" style="margin-top:6px">${esc(v.concept)}</div><p style="font-size:15px;line-height:1.7;text-align:left">${esc(v.story)}</p>` : `${stageOf(c) && stageOf(c).story ? `<p style="font-size:15px;line-height:1.7;text-align:left">${esc(stageOf(c).story)}</p>` : `<div class="hint">${esc(famOf(c.family_id).grow)}。</div>`}${i.next ? `<div class="hint">下一次長大，還要 ${i.next.left} 分鐘</div>` : ''}`}</div>
    </div>`);
  }
  const egg = r.egg && !r.hatched ? `<div class="card"><div class="between"><b>${esc(typeName(r.egg.nest))}巢的蛋</b><span class="hint">${Math.floor(r.egg.progress_min)}／40 分鐘</span></div><div class="bar" style="margin-top:8px"><i style="width:${Math.min(100, r.egg.progress_min / 40 * 100)}%"></i></div></div>`
    : !r.egg && r.nest_open && r.basket > 0 ? `<div class="sandcard" style="flex-direction:column;align-items:stretch;text-align:center"><div style="font-size:16px;line-height:1.6"><b>${esc(typeName(r.egg ? r.egg.nest : D_last_type()))}巢</b>是空的，要放一顆蛋進去嗎？<br><span style="font-size:14px">之後每次做這個練習，就會幫牠保溫。</span></div><button class="btn" data-act="place-egg-r" data-id="${esc(D_last_type())}">放一顆蛋</button></div>`
    : '';
  const pi = partner() && creatureInfo(partner());
  return `
  <div class="band center"><h1>${r.multiplier > 1 ? '×1.5 加成！' : '記錄好了'}</h1><div class="sub">這次算 ${Number(r.credited_min)} 分鐘${r.multiplier > 1 ? '（今天做了 ' + r.types_today + ' 種練習）' : ''}</div></div>
  <div class="sec">
    ${hatchHTML}
    <div id="after" ${r.hatched ? 'class="wait"' : ''}>
      ${parts.join('')}
      ${egg}
      ${r.new_eggs ? `<div class="sandcard"><img src="img/egg.png" alt=""><div><b>拿到 ${r.new_eggs} 顆新蛋</b><br><span style="font-size:13px">練習滿 2 天的獎勵，已放進籃子</span></div></div>` : ''}
      ${!parts.length && !r.hatched ? (() => { const tt = S.types.find(x => x.id === S.lastType) || {}; const fc = S.creatures.find(c => c.stage < 4 && c.location !== 'forest' && c.family_id === tt.family_id);
        if (!fc) return ''; const fi = creatureInfo(fc);
        return `<div class="sandcard">${creatureImg(fc, 56, { full: true, bare: true })}<div style="font-size:15px"><b>${esc(fi.name)}吃飽了 +${Number(r.credited_min)} 分鐘</b>${fi.next ? `<br><span style="font-size:14px">再做 ${fi.next.left} 分鐘${esc(famPractice(fc.family_id))}就會長大</span>` : ''}</div></div>`; })() : ''}
      ${S.lastAtt && S.att && S.att[S.lastAtt] ? (() => { const tt = S.types.find(x => x.id === S.lastType) || {}; const sp = S.creatures.find(c => c.family_id === tt.family_id) || partner();
        return `<div class="attcard">${sp ? creatureImg(sp, 64, { full: true, bare: true }) : ''}<div><span class="atttag">${esc(S.att[S.lastAtt].name_zh)}</span><p>「${esc(ATT_SAY[S.lastAtt] || '')}」</p></div></div>`; })() : ''}
      ${S.lastType === 'eating' ? `<div class="sandcard raisin-card">${RAISIN}<div><b>拿到 1 顆葡萄乾</b><br><span style="font-size:15px">到「我的念獸」，可以餵給念獸當點心</span></div></div>` : ''}
      <a class="btn block" href="#/today">回到今天</a>
      <a class="btn soft block" href="#/companion">看我的念獸</a>
      <div style="height:16px"></div>
    </div>
  </div>`;
};
async function togetherResult() {
  await loadTogether();
  const fresh = TOG.filter(t => t.status === 'done' && Date.now() - new Date(t.done_at) < 3 * 60e3);
  if (!fresh.length) return;
  const box = document.createElement('div'); box.className = 'sec';
  box.innerHTML = fresh.map(t => `<div class="tog done big"><div class="tog-b"><b>你和${esc(t.other_name || '同學')}一起完成了${esc(typeName(t.practice_type))}！</b><span>${t.eggs_mine ? '一起練習的蛋 +1，已放進籃子 ♡' : '今天的一起蛋已經拿過了，但一起練習本身就很棒 ♡'}</span></div></div>`).join('');
  const first = document.querySelector('#app .sec'); if (first) first.before(box); else document.getElementById('app').prepend(box);
}
function resultFx() {
  togetherResult();
  const h = document.getElementById('hatch');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const reveal = () => {
    h.classList.add('open'); SFX.hatch();
    if (navigator.vibrate) navigator.vibrate([30, 40, 80]);
    setTimeout(() => { document.getElementById('after')?.classList.remove('wait'); grows(); }, 1400);
  };
  const grows = () => document.querySelectorAll('.grow').forEach((g, k) => {
    g.classList.add('ready');
    if (k === 0) setTimeout(() => g.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' }), 300);
    const go = () => {
      if (g.classList.contains('charge')) return;
      g.classList.add('charge');
      if (navigator.vibrate) navigator.vibrate([20, 60, 20, 60, 20]);
      setTimeout(() => { g.classList.add('pop'); g.classList.contains('final') ? SFX.final() : SFX.grow(); if (navigator.vibrate) navigator.vibrate(g.classList.contains('final') ? [60, 50, 120] : 60); }, reduce ? 0 : 1500);
    };
    g.querySelector('.grow-old').addEventListener('click', go);
  });
  if (h) {
    let taps = 0;
    const egg = document.getElementById('hatch-egg');
    const hintEl = h.querySelector('#hatch-text .hint');
    if (reduce) { reveal(); }
    egg.addEventListener('click', () => {
      if (h.classList.contains('open')) return;
      taps++;
      egg.classList.remove('shake'); void egg.offsetWidth; egg.classList.add('shake');
      egg.style.setProperty('--amp', (4 + taps * 4) + 'deg');
      if (navigator.vibrate) navigator.vibrate(25 * taps);
      SFX.crack();
      if (taps === 1) hintEl.textContent = '再點兩下…';
      if (taps === 2) { document.getElementById('hatch-egg-img').src = 'img/egg-crack.png'; hintEl.textContent = '裂開了！再一下…'; h.classList.add('cracked'); }
      if (taps >= 3) setTimeout(reveal, 350);
    });
    setTimeout(() => { if (!taps) egg.classList.add('idle'); }, 600);
  }
  else grows();
}

// ---------- companion ----------
routes.companion = async () => {
  if (simple()) return go('#/today');
  await loadGame();
  const nests = S.eggs.filter(e => e.status === 'incubating');
  const basket = S.eggs.filter(e => e.status === 'basket');
  const bagN = S.creatures.filter(c => c.shown === false).length;
  return `
  <div class="band"><div class="toprow"><a class="pill" href="#/today" style="padding:0 14px">‹ 今天</a><a class="pill" href="#/rules" style="padding:0 14px">怎麼玩？</a></div><h1>我的念獸</h1></div>
  <div class="sec">
    ${hint('companion', '念獸的家：點一下打招呼，連點兩下看牠的卡片；用手指慢慢摸牠；按住不放可以把牠抓起來換位置。右上角的背包可以看全部念獸；把葡萄乾拖到念獸身上，就能餵牠。')}
    ${S.creatures.length ? homeScene(bagN) : '<div class="empty">孵出來的念獸會住在這裡。先到下面的大巢放一顆蛋吧。</div>'}
    <h2 id="nest-h">孵蛋的大巢</h2>
    <div class="hint">點空的巢放一顆蛋，之後做那種練習就會幫蛋保溫，滿 40 分鐘孵化。</div>
    ${nestScene(nests)}
    <div class="nestlist">${S.types.map(t => { const e = nests.find(x => x.nest_practice_type === t.id); const fam = S.families[t.family_id] || {};
      return `<button class="nrow ${e ? 'on' : ''}" data-act="nest" data-id="${t.id}"><b>${esc(t.name_zh)}巢</b><span class="hint">孵出${esc(fam.name_zh || '')}</span><span class="nrow-v">${e ? Math.floor(e.progress_min) + '／40' : S.nestOpen && S.nestOpen[t.id] === false ? '長大中' : basket.length ? '可放蛋' : '空'}</span></button>`; }).join('')}</div>
    <div class="hint">籃子裡還有 <b>${basket.length}</b> 顆蛋${basket.some(e => e.golden) ? '（含金蛋）' : ''}。${basket.length ? '' : '完成任務、或每練習 2 天，就會拿到新的蛋。'}</div>
    ${await tasksHTML()}
    <div class="dexlinks"><a class="dexlink" href="#/dex"><b>念獸圖鑑</b><span>看你遇到過的念獸和牠們的故事</span></a>${S.alumni ? '<a class="dexlink forest" href="#/forest"><b>老樹下的森林</b><span>校友們放回森林的念獸和留言</span></a>' : ''}</div>
    <div style="height:12px"></div>
  </div>`;
};

// ---------- 葡萄乾點心（MBSR 葡萄乾練習） ----------
const RAISIN = '<svg class="raisin-ic" viewBox="0 0 40 40" aria-hidden="true"><ellipse cx="20" cy="21" rx="15" ry="12" fill="#6b3f4a"/><path d="M9 17c4 2 7-1 11 1s8 3 12 0M8 23c5 1 8-2 12 0s8 2 13-1M12 29c4-1 7 1 10 0s6 0 9-2" stroke="#4a2731" stroke-width="2" fill="none" stroke-linecap="round"/><ellipse cx="14" cy="15" rx="4" ry="2" fill="#a77382" opacity=".7"/></svg>';
const EAT = {
  shishi: '慢慢嚼……好甜，像山上的陽光',
  huhu: '香香的味道，跟著呼吸飄進來了',
  guangguang: '甜甜的，從舌尖一路亮到肚子',
  liuliu: '軟軟皺皺的，跟我一樣會彎',
  gengen: '一口、一口，踏踏實實的甜',
  chacha: '嗯～跟好茶一樣會回甘',
  shuishui: '咕嚕～甜甜的，化成一灘水了'
};
const EAT_STEPS = ['先看一看…皺皺的', '聞一聞…', '放進嘴裡，先不要咬', '慢慢嚼…'];
function raisinSheet() {
  const list = S.creatures.filter(c => c.shown !== false);
  const n = S.raisins || 0;
  const o = document.createElement('div'); o.className = 'sheet-wrap'; o.id = 'sheet';
  o.innerHTML = `<div class="sheet bag" role="dialog" aria-modal="true" aria-labelledby="sheet-h">
    <div class="raisin-big">${RAISIN}</div><h3 id="sheet-h">葡萄乾點心 × ${n}</h3>
    ${n ? `<div class="hint" style="font-size:16px">要給誰吃？牠會像正念飲食一樣，慢慢看、慢慢聞、慢慢吃。</div>
      <div class="baggrid">${list.map(c => { const i = creatureInfo(c);
        return `<div class="bagcell"><button class="bagpic" data-feed="${c.id}" aria-label="給${esc(i.name)}吃">${creatureImg(c, 84)}</button><b>${esc(i.name)}</b><button class="bagtoggle" data-feed="${c.id}">給牠吃</button></div>`; }).join('')}</div>`
      : `<p style="font-size:17px">葡萄乾吃完了。</p>`}
    <div class="card" style="font-size:16px;line-height:1.6;text-align:left">每做一次<b>正念飲食</b>，就會拿到 1 顆葡萄乾。<br>就像課堂上的葡萄乾練習：吃東西的時候，好好看、好好聞、好好嚐。</div>
    <div class="hint">葡萄乾是點心，不會讓念獸長大，是陪牠的小時光。</div>
    ${n && !isSolo() && S.klass ? `<div class="giftbox"><b style="font-size:17px">送一顆給同學 <span class="atttag sm">慷慨</span></b>
      <div class="hint" style="font-size:16px">把點心分給同學的念獸。對方打開 App 時會看到是你送的。</div>
      <div class="tg-mates" id="gift-mates"><div class="hint">讀取中……</div></div></div>` : ''}
    <button class="btn soft block" data-sheet="close">關閉</button></div>`;
  document.body.appendChild(o); o.querySelector('[data-sheet=close]').focus();
  const gm = o.querySelector('#gift-mates');
  if (gm) (async () => {
    const { data } = await sb.from('class_members').select('user_id,nickname').eq('class_id', S.klass.id); await loadAvatars(S.klass.id);
    const mates = (data || []).filter(m => m.user_id !== S.session.user.id && m.user_id !== S.klass.teacher_id);
    gm.innerHTML = mates.length ? mates.map(m => `<button class="tg-mate" data-gift="${m.user_id}" data-name="${esc(m.nickname || '同學')}">${avatar(m.user_id, m.nickname, 56)}<span>${esc(m.nickname || '同學')}</span></button>`).join('') : '<div class="hint">班上還沒有其他同學。</div>';
  })();
  o.addEventListener('click', async ev => {
    const g = ev.target.closest('[data-gift]');
    if (g) { g.disabled = true; const { data, error } = await sb.rpc('give_raisin', { p_to: g.dataset.gift });
      if (error) { g.disabled = false; return toast(niceErr(error)); }
      S.raisins = typeof data === 'number' ? data : Math.max(0, (S.raisins || 1) - 1); o.remove(); toast(`送了一顆葡萄乾給${g.dataset.name} ♡`); render(); return; }
    const t = ev.target.closest('[data-feed]');
    if (t) { t.disabled = true; o.remove(); feedRaisin(t.dataset.feed); return; }
    if (ev.target === o || ev.target.closest('[data-sheet=close]')) o.remove();
  });
}
// 把葡萄乾直接拖到念獸身上
let raisinDrag = null;
document.addEventListener('pointerdown', ev => {
  const b = ev.target.closest('.raisinbtn'); if (!b) return;
  raisinDrag = { x: ev.clientX, y: ev.clientY, ghost: null, moved: false, id: ev.pointerId };
});
document.addEventListener('pointermove', ev => {
  const d = raisinDrag; if (!d || ev.pointerId !== d.id) return;
  if (!d.moved && Math.hypot(ev.clientX - d.x, ev.clientY - d.y) < 10) return;
  if (!d.moved) {
    d.moved = true;
    if (!(S.raisins > 0)) { toast('葡萄乾吃完了，做一次正念飲食就會再拿到'); raisinDrag = null; return; }
    d.ghost = Object.assign(document.createElement('div'), { className: 'raisin-ghost', innerHTML: RAISIN }); document.body.appendChild(d.ghost);
  }
  ev.preventDefault();
  d.ghost.style.left = ev.clientX + 'px'; d.ghost.style.top = ev.clientY + 'px';
  document.querySelectorAll('.hmon.feed-target').forEach(x => x.classList.remove('feed-target'));
  d.ghost.style.display = 'none'; const under = document.elementFromPoint(ev.clientX, ev.clientY); d.ghost.style.display = '';
  const m = under && under.closest('.scene.home .hmon'); if (m) m.classList.add('feed-target');
}, { passive: false });
function endRaisinDrag(ev) {
  const d = raisinDrag; if (!d || (ev && ev.pointerId !== d.id)) return; raisinDrag = null;
  if (!d.moved) return;
  window.__raisinDragged = Date.now();
  const t = document.querySelector('.hmon.feed-target'); document.querySelectorAll('.hmon.feed-target').forEach(x => x.classList.remove('feed-target'));
  if (d.ghost) d.ghost.remove();
  if (t) { if (t.dataset.busy) return toast('牠正在忙，等一下再餵'); feedRaisin(t.dataset.id); }
  else toast('把葡萄乾放到念獸身上，牠就會吃');
}
document.addEventListener('pointerup', endRaisinDrag);
document.addEventListener('pointercancel', endRaisinDrag);
async function feedRaisin(id) {
  const { data, error } = await sb.rpc('feed_raisin', { p_creature: id });
  if (error) return toast(niceErr(error));
  S.raisins = Math.max(0, (S.raisins || 0) - 1);
  const btn = document.querySelector('.raisinbtn b'); if (btn) btn.textContent = S.raisins;
  const c = S.creatures.find(x => x.id === id); const i = creatureInfo(c);
  const el = document.querySelector(`.scene.home .hmon[data-id="${id}"]`);
  const done = () => toast(`${i.name} 吃了${data > 1 ? '第 ' + data + ' 顆' : '第一顆'}葡萄乾 ♡`);
  if (!el) return done();
  el.dataset.busy = '1'; el.classList.remove('walk'); el.classList.add('eating');
  { const cs = getComputedStyle(el); el.style.transition = 'none'; el.style.left = cs.left; el.style.top = cs.top; el.style.height = cs.height; }
  const r = document.createElement('span'); r.className = 'raisin-fly'; r.innerHTML = RAISIN; el.appendChild(r);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const steps = [...EAT_STEPS, famOf(c.family_id) && EAT[c.family_id] || '好甜！'];
  const gap = reduce ? 1200 : 1300;
  steps.forEach((txt, k) => setTimeout(() => {
    bubble(el, txt, k === steps.length - 1 ? 'eat big' : 'eat');
    if (k === 3) { el.classList.add('munch'); r.remove(); SFX.munch(); }
    if (k === steps.length - 1) { el.classList.remove('munch'); SFX.yum(); sparkle(el, 5, '♡'); if (el.dataset.var) emitVfx(el, 4); if (navigator.vibrate) navigator.vibrate([20, 60, 20]); }
  }, k * gap));
  setTimeout(() => { el.classList.remove('eating'); delete el.dataset.busy; done(); }, steps.length * gap + 600);
}

// ---------- 夥伴每天的問候 ----------
const greetKey = () => 'greet.' + S.session.user.id;
// 結業、老師開放校友圈後，第一次打開 App 出現一次
function alumWelcome() {
  store.set('alumwelcome.' + S.session.user.id, todayTW());
  const o = document.createElement('div'); o.className = 'sheet-wrap'; o.id = 'sheet';
  o.innerHTML = `<div class="sheet alumwelcome" role="dialog" aria-modal="true" aria-labelledby="sheet-h">
    <img src="img/alumni-tree.jpg" alt="山丘上的老樹，樹下一圈坐墊">
    <h3 id="sheet-h">恭喜結業 ♡</h3>
    <p>學長姐們在老樹下等你。<br>想回來練習的時候，這裡一直都在。</p>
    <div class="hint" style="font-size:15px">在「大家」裡面，多了一個「校友圈」。你練習之後，你的念獸也會回到樹下坐一下。</div>
    <button class="btn block" data-go>去老樹下看看</button>
    <button class="btn soft block" data-sheet="close">晚一點再去</button></div>`;
  document.body.appendChild(o);
  o.addEventListener('click', ev => {
    if (ev.target.closest('[data-go]')) { o.remove(); return go('#/group?v=alumni'); }
    if (ev.target === o || ev.target.closest('[data-sheet=close]')) o.remove(); });
}
async function maybeGreet() {
  if (!store.get(tourKey(), null) || T.run !== 'idle' || document.getElementById('sheet') || document.getElementById('tour')) return;
  if (S.alumni && !store.get('alumwelcome.' + S.session.user.id, null)) return alumWelcome();
  if (simple()) return;
  const today = todayTW();
  if (store.get(greetKey(), null) === today) return;
  const p = partner(); if (!p) return;
  store.set(greetKey(), today);
  const y = addDays(today, -1);
  const { data } = await sb.from('practice_sessions').select('practiced_on,actual_min,practice_type').eq('user_id', S.session.user.id).lt('practiced_on', today).order('practiced_on', { ascending: false }).limit(30);
  const rows = data || [];
  const yd = rows.filter(r => r.practiced_on === y);
  const ymin = yd.reduce((a, r) => a + (r.actual_min || 0), 0);
  const last = rows[0] && rows[0].practiced_on;
  const gapDays = last ? Math.round((new Date(today) - new Date(last)) / 864e5) : null;
  if (!(location.hash.startsWith('#/today') || !location.hash || location.hash === '#/') || document.getElementById('sheet')) return;
  const i = creatureInfo(p); const fam = famOf(p.family_id);
  const hr = new Date().getHours(); const hi = hr < 11 ? '早安' : hr < 18 ? '午安' : '晚安';
  let line;
  if (yd.length) line = `昨天你練了 <b>${ymin} 分鐘</b>${new Set(yd.map(r => r.practice_type)).size > 1 ? '，還做了 ' + new Set(yd.map(r => r.practice_type)).size + ' 種練習' : ''}。謝謝你，我又長大一點了。`;
  else if (gapDays && gapDays <= 3) line = `昨天休息了一天，沒關係。休息也是照顧自己。`;
  else if (gapDays) line = `好久不見，我好想你！不用補，今天從一分鐘開始就好。`;
  else line = `我是你的夥伴。今天想一起練習嗎？`;
  const v = p.stage >= 4 && S.variants[p.variant_id];
  const ps = !v && stageOf(p);
  const tip = v ? `<div class="greet-tip"><b>今天試試看：</b>${esc(v.try_text)}</div>`
    : (ps && ps.try_text ? `<div class="greet-tip"><b>今天試試看：</b>${esc(ps.try_text)}</div>` : '') + (i.next && i.next.left > 0 ? `<div class="hint" style="font-size:16px">再做 <b>${i.next.left} 分鐘${esc(famPractice(p.family_id))}</b>，我就會長大了。</div>` : '');
  const say = fam.say[Math.floor(Math.random() * fam.say.length)];
  const o = document.createElement('div'); o.className = 'sheet-wrap'; o.id = 'sheet';
  o.innerHTML = `<div class="sheet greet fam-${p.family_id}" role="dialog" aria-modal="true" aria-labelledby="sheet-h">
    <div class="greet-pic">${creatureImg(p, 170, { full: true, bare: true })}<span class="greet-say">${esc(say)}</span></div>
    <h3 id="sheet-h">${hi}！我是${esc(i.name)}</h3>
    <p class="greet-line">${line}</p>
    ${tip}
    <button class="btn block" data-sheet="close">好，今天一起練習</button></div>`;
  document.body.appendChild(o); o.querySelector('[data-sheet=close]').focus();
  if (navigator.vibrate) navigator.vibrate(15);
  o.addEventListener('click', ev => { if (ev.target === o || ev.target.closest('[data-sheet=close]')) o.remove(); });
}

// ---------- 一起練習（邀請同學一起做同一個練習） ----------
let TOG = [];
async function loadTogether() { const { data, error } = await sb.rpc('my_together'); TOG = !error && Array.isArray(data) ? data : []; return TOG; }
const hoursLeft = iso => Math.max(1, Math.ceil((new Date(iso) - Date.now()) / 36e5));
async function togetherHTML() {
  if (!S.klass) return '';
  try {
  await loadTogether(); await loadAvatars(S.klass.id);
  const me = S.session.user.id;
  const kn = await sb.rpc('kind_news'); const news = Array.isArray(kn.data) ? kn.data : [];
  const wq = await sb.rpc('my_wishes'); const wl = Array.isArray(wq.data) ? wq.data : [];
  const wishSeen = store.get('wish.' + me, '') || ''; const wnew = wl.filter(w => w.at > wishSeen);
  const wishLine = wnew.length ? `<div class="wishline"><b>有同學偷偷送你祝福 ♡</b><span>${[...new Set(wnew.map(w => w.wish))].map(esc).join('、')}</span><button class="link" data-act="wish-ok" data-at="${esc(wnew[0].at)}" style="align-self:flex-start">收下了</button></div>` : '';
  const seenKey = 'kind.' + me; const seen = store.get(seenKey, '') || '';
  const fresh = news.filter(x => x.at > seen);
  const newsHTML = fresh.length ? `<div class="tog done kindnews">${partner() ? creatureImg(partner(), 52, { full: true, bare: true }) : ''}<div class="tog-b">${fresh.slice(0, 4).map(x => `<b>${esc(x.from_name)}${x.kind === 'raisin' ? '送你的念獸一顆葡萄乾 ♡' : '對你的練習說了「感恩」 ♡'}</b>`).join('')}
      <span>${fresh.some(x => x.kind === 'raisin') ? '葡萄乾已經放進你的點心裡。' : ''}${fresh.some(x => x.kind === 'thanks') ? '你的練習也溫暖了別人。' : ''}</span><button class="link" data-act="kind-ok" data-at="${esc(fresh[0].at)}" style="align-self:flex-start">知道了</button></div></div>` : '';
  const rows = TOG.map(t => {
    const other = t.from_user === me ? t.to_user : t.from_user; const name = esc(t.other_name || '同學'); const pr = esc(typeName(t.practice_type));
    const pic = avatar(other, t.other_name, 48);
    if (t.status === 'done') return `<div class="tog done">${pic}<div class="tog-b"><b>你和${name}一起完成了${pr} ♡</b><span>${t.eggs_mine ? '你拿到 1 顆蛋，已放進籃子' : '今天的一起蛋已經拿過了，明天再一起吧'}</span></div></div>`;
    const ticks = `<span class="tog-ticks"><i class="${t.i_did ? 'ok' : ''}">${t.i_did ? '✓' : '○'} 你</i><i class="${t.they_did ? 'ok' : ''}">${t.they_did ? '✓' : '○'} ${name}</i></span>`;
    if (t.to_user === me) return `<div class="tog in">${pic}<div class="tog-b"><b>${name}邀請你一起做${pr}</b>${t.message ? `<span class="tog-msg">「${esc(t.message)}」</span>` : ''}${ticks}<span>還有 ${hoursLeft(t.expires_at)} 小時 · 兩個人都做到，各拿 1 顆蛋</span>
      ${t.i_did ? '' : `<div class="row" style="gap:8px;margin-top:6px"><button class="btn" data-act="tog-go" data-type="${esc(t.practice_type)}" style="flex:1">好，現在一起做</button><button class="btn soft" data-act="tog-no" data-id="${t.id}" style="flex:none;padding:0 14px">不方便</button></div>`}</div></div>`;
    return `<div class="tog out">${pic}<div class="tog-b"><b>你邀請${name}一起做${pr}</b>${ticks}<span>還有 ${hoursLeft(t.expires_at)} 小時${t.i_did ? '' : ' · 你也要做喔'}</span>
      ${t.i_did ? '' : `<button class="btn soft" data-act="tog-go" data-type="${esc(t.practice_type)}" style="margin-top:6px">現在做${pr}</button>`}</div></div>`;
  }).join('');
  return `<div class="togbox">${wishLine}${newsHTML}${rows}<button class="btn soft block tog-new" data-act="tog-new">邀請同學或老師一起練習</button></div>`;
  } catch (e) { return ''; }
}
// 老師後台：學生邀請老師一起練習
async function teacherTogetherHTML() {
  await loadTogether(); const me = S.session.user.id;
  const rows = TOG.filter(t => t.status !== 'done' || t.done_at).map(t => {
    const other = t.from_user === me ? t.to_user : t.from_user, name = esc(t.other_name || '同學'), pr = esc(typeName(t.practice_type));
    if (t.status === 'done') return `<div class="tog done">${avatar(other, t.other_name, 44)}<div class="tog-b"><b>你和${name}一起完成了${pr} ♡</b></div></div>`;
    const ticks = `<span class="tog-ticks"><i class="${t.i_did ? 'ok' : ''}">${t.i_did ? '✓' : '○'} 你</i><i class="${t.they_did ? 'ok' : ''}">${t.they_did ? '✓' : '○'} ${name}</i></span>`;
    const go = S.member ? `<button class="btn" data-act="tog-go" data-type="${esc(t.practice_type)}" style="flex:1">好，現在一起做</button>` : `<span class="hint" style="font-size:14px">要一起練習，先在「班級」卡片按「我也想用這個帳號加入練習」。</span>`;
    return `<div class="tog ${t.to_user === me ? 'in' : 'out'}">${avatar(other, t.other_name, 44)}<div class="tog-b"><b>${t.to_user === me ? `${name}邀請你一起做${pr}` : `你邀請${name}一起做${pr}`}</b>${t.message ? `<span class="tog-msg">「${esc(t.message)}」</span>` : ''}${ticks}<span>還有 ${hoursLeft(t.expires_at)} 小時</span>
      ${t.i_did ? '' : `<div class="row" style="gap:8px;margin-top:6px">${go}${t.to_user === me ? `<button class="btn soft" data-act="tog-no" data-id="${t.id}" style="flex:none;padding:0 14px">不方便</button>` : ''}</div>`}</div></div>`; }).join('');
  return rows ? `<h2>一起練習</h2><div class="togbox">${rows}</div>` : '';
}
// 老師邀請某位學生一起練習
function teacherInviteSheet(sid, name) {
  let type = S.types[0].id;
  const o = document.createElement('div'); o.className = 'sheet-wrap'; o.id = 'sheet';
  o.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-h"><h3 id="sheet-h">邀請${esc(name)}一起練習</h3>
    <div class="hint" style="font-size:15px;text-align:left">24 小時內你們都做了這個練習，就完成一次「一起練習」。學生會在 App 裡看到你的邀請。</div>
    <div class="chips wrap">${S.types.map(t => `<button class="chip ${t.id === type ? 'on' : ''}" data-t="${t.id}">${esc(t.name_zh)}</button>`).join('')}</div>
    <input class="input" id="ti-msg" maxlength="60" placeholder="想說的話（可以不寫），例如：今晚一起靜坐吧" style="font-size:17px">
    <button class="btn block" data-ti="send">送出邀請</button><button class="btn soft block" data-sheet="close">取消</button></div>`;
  document.body.appendChild(o);
  o.addEventListener('click', async ev => {
    const tb = ev.target.closest('[data-t]'); if (tb) { type = tb.dataset.t; o.querySelectorAll('[data-t]').forEach(x => x.classList.toggle('on', x === tb)); return; }
    if (ev.target.closest('[data-ti=send]')) { const { error } = await sb.rpc('send_together', { p_to: sid, p_type: type, p_msg: o.querySelector('#ti-msg').value.trim() || null });
      if (error) return toast(niceErr(error)); o.remove(); toast('邀請送出了 ♡'); return; }
    if (ev.target === o || ev.target.closest('[data-sheet=close]')) o.remove(); });
}
async function togetherSheet() {
  if (!S.klass) return toast('加入班級後才能邀請同學');
  const me = S.session.user.id;
  const { data } = await sb.from('class_members').select('user_id,nickname').eq('class_id', S.klass.id);
  const mates = (data || []).filter(m => m.user_id !== me && m.user_id !== S.klass.teacher_id);
  if (S.klass.teacher_id && S.klass.teacher_id !== me) mates.unshift({ user_id: S.klass.teacher_id, nickname: TEACHER.name.replace(/ 博士$/, '') + ' 老師' });
  await loadAvatars(S.klass.id);
  let type = T.type && T.type !== 'custom' ? T.type : S.types[0].id; const pick = new Set();
  const o = document.createElement('div'); o.className = 'sheet-wrap'; o.id = 'sheet';
  o.innerHTML = `<div class="sheet bag" role="dialog" aria-modal="true" aria-labelledby="sheet-h"><h3 id="sheet-h">邀請同學或老師一起練習</h3>
    <div class="hint" style="font-size:16px;text-align:left">24 小時內，你和對方<b>都做了</b>這個練習，就各拿 1 顆蛋（每人每天最多 1 顆）。</div>
    <div class="lab" style="align-self:flex-start;font-size:17px">1. 一起做什麼？</div>
    <div class="chips wrap" id="tg-type">${S.types.map(t => `<button class="chip ${t.id === type ? 'on' : ''}" data-t="${t.id}">${esc(t.name_zh)}</button>`).join('')}</div>
    <div class="lab" style="align-self:flex-start;font-size:17px">2. 邀請誰？（最多 3 位）</div>
    ${mates.length ? `<div class="tg-mates">${mates.map(m => `<button class="tg-mate" data-u="${m.user_id}" aria-pressed="false">${avatar(m.user_id, m.nickname, 60)}<span>${esc(m.nickname || '同學')}</span></button>`).join('')}</div>` : '<div class="empty">班上還沒有其他同學。</div>'}
    <div class="lab" style="align-self:flex-start;font-size:17px">3. 想說的話（可以不寫）</div>
    <input class="input" id="tg-msg" maxlength="60" placeholder="例如：晚上一起呼吸吧" style="font-size:18px">
    <button class="btn block" data-tg="send" disabled>送出邀請</button>
    <button class="btn soft block" data-sheet="close">取消</button></div>`;
  document.body.appendChild(o);
  const sendBtn = o.querySelector('[data-tg=send]');
  o.addEventListener('click', async ev => {
    const tb = ev.target.closest('[data-t]'); if (tb) { type = tb.dataset.t; o.querySelectorAll('[data-t]').forEach(x => x.classList.toggle('on', x === tb)); return; }
    const mb = ev.target.closest('[data-u]');
    if (mb) { const u = mb.dataset.u; if (pick.has(u)) pick.delete(u); else if (pick.size < 3) pick.add(u); else return toast('一次最多邀請 3 位');
      mb.classList.toggle('on', pick.has(u)); mb.setAttribute('aria-pressed', pick.has(u)); sendBtn.disabled = !pick.size; return; }
    if (ev.target.closest('[data-tg=send]')) {
      sendBtn.disabled = true; let ok = 0, last = '';
      for (const u of pick) { const { error } = await sb.rpc('send_together', { p_to: u, p_type: type, p_msg: o.querySelector('#tg-msg').value.trim() || null }); if (error) last = niceErr(error); else ok++; }
      if (ok) { o.remove(); toast(`邀請送出了！你也記得做${typeName(type)}喔`); T.type = type; T.min = (S.types.find(x => x.id === type) || {}).suggested_min || T.min; T.off = false; saveT(); render(); }
      else { toast(last || '沒有送出'); sendBtn.disabled = false; }
      return;
    }
    if (ev.target === o || ev.target.closest('[data-sheet=close]')) o.remove();
  });
}


// ---------- 引導式三分鐘呼吸空間 ----------
const SPACE_STEPS = [
  ['覺察', '停下來。現在身體有什麼感覺？心裡有什麼念頭、什麼情緒？', '不用改變什麼，只是看見它們在這裡。'],
  ['集中', '把注意力收回來，輕輕放在呼吸上。', '感覺肚子隨著吸氣鼓起、吐氣落下。心飄走了，就溫柔地帶回來。'],
  ['擴展', '讓注意力慢慢打開，感覺整個身體一起呼吸。', '帶著這份覺察，等一下回到你的生活。']
];
// 語音引導（用手機內建的中文語音，放慢、放輕）
const VOICE = (() => {
  const ok = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
  const pick = () => { if (!ok) return null; const vs = speechSynthesis.getVoices();
    return vs.find(v => /zh[-_]TW/i.test(v.lang)) || vs.find(v => /zh[-_](HK|Hant)/i.test(v.lang)) || vs.find(v => /^zh/i.test(v.lang)) || null; };
  if (ok) { try { speechSynthesis.getVoices(); speechSynthesis.onvoiceschanged = () => {}; } catch {} }
  return {
    ok, on: () => ok && store.get('spaceVoice', 0) === 1,
    // 排隊說：不會打斷正在說的話；done 在全部說完時呼叫（沒有語音時馬上呼叫）
    say(lines, done) { if (!this.on()) { done && done(); return; } try { const v = pick(); const arr = [].concat(lines); let left = arr.length; let fired = false;
      const fin = () => { if (!fired) { fired = true; done && done(); } };
      arr.forEach(t => { const u = new SpeechSynthesisUtterance(t); u.lang = v ? v.lang : 'zh-TW'; if (v) u.voice = v; u.rate = .78; u.pitch = 1; u.volume = .9;
        u.onend = u.onerror = () => { if (--left <= 0) fin(); }; speechSynthesis.speak(u); });
      if (done) setTimeout(fin, 2500 + arr.join('').length * 380); } catch { done && done(); } },
    busy() { try { return this.on() && (speechSynthesis.speaking || speechSynthesis.pending); } catch { return false; } },
    stop() { try { ok && speechSynthesis.cancel(); } catch {} }
  };
})();
const SPACE_MID = ['注意身體的感覺，也注意心裡的念頭。不用趕走，也不用抓住。', '心飄走了，沒關係。溫柔地，把注意力帶回呼吸。', '感覺整個身體，從頭到腳，一起呼吸。'];
function guidedSpace() {
  unlockAudio();
  const p = simple() ? null : partner(); const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const o = document.createElement('div'); o.className = 'breathe-wrap'; o.id = 'sheet';
  o.innerHTML = `<div class="breathe space" role="dialog" aria-modal="true" aria-label="三分鐘呼吸空間">
    <div class="b-top"><span id="sp-step">準備</span><span style="display:flex;gap:16px">${VOICE.ok ? `<button class="link" data-sp="voice" style="color:#fff">${VOICE.on() ? '語音：開' : '語音：關'}</button>` : ''}<button class="link" data-sp="stop" style="color:#fff">結束</button></span></div>
    <div class="sp-dots">${SPACE_STEPS.map((x, k) => `<i data-k="${k}"><b>${k + 1}</b>${x[0]}</i>`).join('')}</div>
    <div class="b-stage ${reduce ? '' : 'slow'}"><div class="b-halo"></div><div class="b-mon">${p ? creatureImg(p, 180, { full: true, bare: true }) : ''}</div></div>
    <div class="sp-cue" id="sp-cue" aria-hidden="true"></div>
    <div class="sp-main" id="sp-main" aria-live="polite">找一個舒服的姿勢，坐著或站著都可以。</div>
    <div class="sp-sub" id="sp-sub">${VOICE.ok ? '準備好了，可以輕輕閉上眼睛，跟著聲音練習。' : '這支手機沒有中文語音，可以看著畫面練習。鐘聲響起，就是換下一步。'}</div>
    <div class="sp-bar"><i id="sp-bar"></i></div>
    <div class="b-end" id="sp-end"></div></div>`;
  document.body.appendChild(o);
  const STEP = 60000; let k = -1, timers = [], t0 = 0, raf = 0, stopped = false, loop = null;
  const later = (f, ms) => timers.push(setTimeout(f, ms));
  const stage = o.querySelector('.b-stage'), cue = o.querySelector('#sp-cue');
  SFX.space(); stage.classList.add('aware');
  let introDone = false;
  VOICE.say(['找一個舒服的姿勢，坐著或站著都可以。', '準備好了，可以輕輕閉上眼睛，跟著我的聲音。'], () => { introDone = true; });
  // 第一步：念頭像小泡泡飄過；第二步：跟著吸吐；第三步：光圈往外擴散
  const thought = () => { if (stopped || reduce) return; const b = document.createElement('i'); b.className = 'sp-thought';
    b.style.left = (20 + Math.random() * 60) + '%'; b.style.setProperty('--dx', (Math.random() * 60 - 30) + 'px'); b.style.width = b.style.height = (10 + Math.random() * 18) + 'px';
    stage.appendChild(b); setTimeout(() => b.remove(), 7000); };
  let bn = 0;
  const breathLoop = () => { if (stopped || k !== 1) return; bn++; stage.classList.remove('out'); stage.classList.add('in'); cue.textContent = '吸氣……'; SFX.inhale();
    if (bn >= 2 && bn <= 4 && !VOICE.busy()) { VOICE.say('吸氣'); bn = bn === 4 ? 9 : bn; }
    later(() => { if (stopped || k !== 1) return; stage.classList.remove('in'); stage.classList.add('out'); cue.textContent = '吐氣……'; SFX.exhale(); if (bn >= 2 && bn <= 4 && !VOICE.busy()) VOICE.say('吐氣'); }, 4000);
    later(breathLoop, 10000); };
  const ripple = () => { if (stopped || reduce) return; const r = document.createElement('i'); r.className = 'sp-ripple'; stage.appendChild(r); setTimeout(() => r.remove(), 6000); };
  const tickBar = () => { if (stopped) return; const el = (Date.now() - t0) / (STEP * 3); o.querySelector('#sp-bar').style.width = Math.min(100, el * 100) + '%'; raf = requestAnimationFrame(tickBar); };
  const step = () => {
    if (stopped) return; k++;
    if (k >= 3) return finish();
    const [name, main, sub] = SPACE_STEPS[k];
    o.querySelectorAll('.sp-dots i').forEach((d, j) => d.className = j < k ? 'done' : j === k ? 'on' : '');
    o.querySelector('#sp-step').textContent = `第 ${k + 1} 步 · ${name}`;
    o.querySelector('#sp-main').textContent = main; o.querySelector('#sp-sub').textContent = sub;
    clearInterval(loop); stage.classList.remove('aware', 'in', 'out', 'expand'); cue.textContent = '';
    VOICE.say([`第${['一', '二', '三'][k]}步，${name}。`, main, sub]);
    later(() => { if (!stopped && k === kk && !VOICE.busy()) VOICE.say(SPACE_MID[kk]); }, 32000); const kk = k;
    if (k === 0) { stage.classList.add('aware'); thought(); loop = setInterval(thought, 2600); }
    if (k === 1) breathLoop();
    if (k === 2) { stage.classList.add('expand'); ripple(); loop = setInterval(ripple, 2400); }
    if (k > 0) softBell();
    later(step, STEP);
  };
  const finish = () => {
    stopped = true; timers.forEach(clearTimeout); cancelAnimationFrame(raf); clearInterval(loop); SFX.space();
    stage.classList.remove('aware', 'in', 'out', 'expand'); stage.classList.add('happy'); cue.textContent = '';
    o.querySelectorAll('.sp-dots i').forEach(d => d.className = 'done');
    o.querySelector('#sp-step').textContent = '完成';
    VOICE.stop(); VOICE.say(['三分鐘的呼吸空間，結束了。', '慢慢睜開眼睛，感覺一下現在的自己。']);
    o.querySelector('#sp-main').textContent = '三分鐘的呼吸空間，結束了。';
    o.querySelector('#sp-sub').textContent = '慢慢睜開眼睛，感覺一下現在的自己。';
    o.querySelector('#sp-end').innerHTML = `<button class="btn white block" data-sp="log">記錄這次的呼吸空間</button><button class="btn ghost block" data-sp="close">不用記錄</button>`;
  };
  const begin = () => { if (stopped) return; if (!introDone) return later(begin, 300); later(() => { if (stopped) return; t0 = Date.now(); tickBar(); step(); }, 1200); };
  later(begin, reduce ? 800 : 3000);
  o.addEventListener('click', ev => {
    const b = ev.target.closest('[data-sp]'); if (!b) return;
    if (b.dataset.sp === 'voice') { const nv = VOICE.on() ? 0 : 1; store.set('spaceVoice', nv); b.textContent = nv ? '語音：開' : '語音：關'; if (!nv) VOICE.stop(); else VOICE.say('語音引導，打開了。'); return; }
    if (b.dataset.sp !== 'log') VOICE.stop();
    if (b.dataset.sp === 'stop') {
      if (k >= 0 && !stopped) { const m = Math.max(1, Math.round((Date.now() - t0) / 60000)); stopped = true; timers.forEach(clearTimeout); cancelAnimationFrame(raf); clearInterval(loop); cue.textContent = '';
        o.querySelector('#sp-main').textContent = '停在這裡也很好。'; o.querySelector('#sp-sub').textContent = '';
        o.querySelector('#sp-end').innerHTML = `<button class="btn white block" data-sp="log" data-min="${m}">記錄成 ${m} 分鐘的呼吸空間</button><button class="btn ghost block" data-sp="close">不用記錄</button>`; return; }
      stopped = true; timers.forEach(clearTimeout); cancelAnimationFrame(raf); clearInterval(loop); o.remove(); return;
    }
    if (b.dataset.sp === 'close') { o.remove(); return; }
    if (b.dataset.sp === 'log') { const m = +(b.dataset.min || 3);
      D = { type: 'breath', custom: '', planned: 3, timedSec: m * 60, min: m, note: '', vis: 'class', pre: null }; store.set('pending', D); o.remove(); go('#/done'); }
  });
}
function softBell() {
  if (!audio) return; const t0 = audio.currentTime;
  [[528, .35], [1056, .12]].forEach(([f, g]) => { const o = audio.createOscillator(), v = audio.createGain(); o.type = 'sine'; o.frequency.value = f;
    v.gain.setValueAtTime(0, t0); v.gain.linearRampToValueAtTime(g, t0 + .02); v.gain.exponentialRampToValueAtTime(.0001, t0 + 3.5); o.connect(v).connect(audio.destination); o.start(t0); o.stop(t0 + 3.6); });
}

// ---------- 每週的意圖 ----------
const INTENT_IDEAS = ['對自己溫柔一點', '吃飯時慢一點', '先呼吸，再回應', '好好睡覺', '多注意身體的感覺', '每天停下來三次'];
let INT = { cur: null, last: null };
async function intentionLine() {
  const ws0 = weekStart(todayTW()); const prev = addDays(ws0, -7);
  const { data } = await sb.from('weekly_intentions').select('*').eq('user_id', S.session.user.id).in('week_start', [ws0, prev]);
  const rows = Array.isArray(data) ? data : [];
  INT = { cur: rows.find(x => x.week_start === ws0) || null, last: rows.find(x => x.week_start === prev) || null, ws0, prev };
  if (INT.last && !INT.last.noticed && !INT.cur) return `<button class="intentline ask" data-act="int-open">上週的意圖「${esc(INT.last.intention)}」，有注意到嗎？<em>›</em></button>`;
  if (!INT.cur) return store.get('int.later.' + ws0, null) ? `<button class="intentline later" data-act="int-open">寫下這週的意圖 ›</button>` : `<button class="intentline ask" data-act="int-open">這週，想帶著什麼練習？<em>寫一句 ›</em></button>`;
  return `<button class="intentline" data-act="int-open">這週的意圖：<b>「${esc(INT.cur.intention)}」</b></button>`;
}
function wishSheet(to, name) {
  const o = document.createElement('div'); o.className = 'sheet-wrap'; o.id = 'sheet';
  o.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-h">${avatar(to, name, 72)}<h3 id="sheet-h">送給${esc(name)}的祝福</h3>
    <p style="font-size:16px;margin:0;color:var(--ink2)">${esc(name)}會收到這句話，但不會知道是誰送的。</p>
    <div class="wishpick">${WISHES.map(w => `<button class="chip" data-w="${esc(w)}">${esc(w)}</button>`).join('')}</div>
    <button class="btn soft block" data-sheet="close">取消</button></div>`;
  document.body.appendChild(o);
  o.addEventListener('click', async ev => { const w = ev.target.closest('[data-w]');
    if (w) { w.disabled = true; const { error } = await sb.rpc('send_wish', { p_wish: w.dataset.w, p_to: to });
      if (error) { w.disabled = false; return toast(niceErr(error)); } SFX.wish(); o.remove(); toast(`把「${w.dataset.w}」偷偷送給${name}了 ♡`); render(); return; }
    if (ev.target === o || ev.target.closest('[data-sheet=close]')) o.remove(); });
}
function intentSheet() {
  const reflect = INT.last && !INT.last.noticed && !INT.cur;
  const o = document.createElement('div'); o.className = 'sheet-wrap'; o.id = 'sheet';
  o.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-h">${reflect ? `
    <h3 id="sheet-h">上週的意圖</h3><p style="font-size:19px;margin:0">「${esc(INT.last.intention)}」</p>
    <p style="font-size:17px;margin:0">這週回頭看，你有注意到它嗎？</p>
    <div class="row" style="gap:8px;flex-wrap:wrap;justify-content:center">${[['yes', '有'], ['sometimes', '有時候'], ['not_really', '沒什麼注意到']].map(([k, l]) => `<button class="chip" data-noticed="${k}">${l}</button>`).join('')}</div>
    <div class="hint" style="font-size:15px">沒注意到也沒關係，現在注意到了，就是練習。</div>` : `
    <h3 id="sheet-h">這週的意圖</h3><p style="font-size:17px;margin:0">這週，你想帶著什麼練習？一句話就好。</p>
    <form class="intentform" style="width:100%;display:flex;flex-direction:column;gap:8px">
      <input class="input" name="v" maxlength="60" value="${esc(INT.cur ? INT.cur.intention : '')}" placeholder="例如：對自己溫柔一點" style="font-size:18px">
      <div class="row" style="gap:6px;flex-wrap:wrap">${INTENT_IDEAS.map(x => `<button type="button" class="chip sm" data-idea="${esc(x)}">${esc(x)}</button>`).join('')}</div>
      <button class="btn block">這週就帶著它</button></form>`}
    <button class="btn soft block" data-sheet="close">${reflect || INT.cur ? '關閉' : '之後再說'}</button></div>`;
  document.body.appendChild(o);
  o.addEventListener('click', async ev => {
    const id = ev.target.closest('[data-idea]'); if (id) { o.querySelector('input[name=v]').value = id.dataset.idea; return; }
    const nb = ev.target.closest('[data-noticed]');
    if (nb) { const { error } = await sb.from('weekly_intentions').update({ noticed: nb.dataset.noticed }).eq('user_id', S.session.user.id).eq('week_start', INT.prev);
      if (error) return toast(niceErr(error)); o.remove(); toast(nb.dataset.noticed === 'not_really' ? '沒關係，這週再試試看 ♡' : '真好，看見了 ♡'); render(); return; }
    if (ev.target === o || ev.target.closest('[data-sheet=close]')) { if (!INT.cur && !(INT.last && !INT.last.noticed)) store.set('int.later.' + INT.ws0, 1); o.remove(); render(); }
  });
  const f = o.querySelector('.intentform');
  if (f) f.addEventListener('submit', async e => { e.preventDefault(); const v = f.v.value.trim(); if (!v) return toast('寫一句話，或點一個例子');
    const { error } = await sb.from('weekly_intentions').upsert({ user_id: S.session.user.id, week_start: INT.ws0, intention: v });
    if (error) return toast(niceErr(error)); o.remove(); toast('這週就帶著它練習吧'); render(); });
}

// ---------- 需要支持的時候 ----------
routes.help = () => `
  <div class="band"><div class="toprow"><button class="pill" data-act="back" style="padding:0 14px">‹ 返回</button></div><h1>需要支持的時候</h1>
    <div class="sub">練習有時候會碰到很深的情緒。這很正常，但你不用一個人撐著。</div></div>
  <div class="sec">
    <div class="helpwarn"><b>有立即的危險時，請馬上撥 110 或 119。</b></div>
    <div class="card helplist">
      <a href="tel:1925"><b>1925</b><span>安心專線<br><small>24 小時、免付費</small></span></a>
      <a href="tel:1995"><b>1995</b><span>生命線協談專線</span></a>
      <a href="tel:1980"><b>1980</b><span>張老師專線</span></a>
    </div>
    <div class="hint" style="font-size:16px">以上是台灣的免費心理支持專線，點號碼就能直接撥打。在台灣以外，請撥當地的緊急電話。</div>
    <h2>在 App 裡留言的時候</h2>
    <div class="card" style="font-size:17px;line-height:1.7">App 裡的觀察和對話，老師<b>不一定會馬上看到</b>；選「只有自己」的紀錄，沒有人會看到。如果你現在很難受，請不要只寫在這裡，直接打上面的電話，或告訴身邊信任的人。</div>
    <h2>練習時情緒太強烈</h2>
    <div class="card" style="font-size:17px;line-height:1.7">可以隨時停下來。睜開眼睛，看看四周，感覺腳踩在地上、身體坐在椅子上。停下來不是失敗，照顧好自己，也是正念。</div>
    <div style="height:16px"></div>
  </div>`;

// ---------- 我的 ----------

// ---------- 練習提醒／正念鐘（推播） ----------
const VAPID_PUBLIC = 'BOqQ6B_5lRvkecBq2sfErcOBno1fMGDZaxenv1OFvgb_nvsHXzu45iYhNn-teY20lJUdaMxSSoprly7ELT-ATcU';
const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const pushOK = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
const b64u = s => { const p = '='.repeat((4 - s.length % 4) % 4), b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)); };
async function pushSub() { try { const r = await navigator.serviceWorker.ready; return await r.pushManager.getSubscription(); } catch { return null; } }
async function enablePush() {
  if (!pushOK()) throw new Error('這支手機的瀏覽器不支援通知');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error(perm === 'denied' ? '通知被關掉了，要到手機的「設定」裡打開' : '沒有開啟通知');
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(VAPID_PUBLIC) });
  const j = sub.toJSON();
  const { error } = await sb.from('push_subscriptions').upsert({ user_id: S.session.user.id, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, ua: navigator.userAgent.slice(0, 200) }, { onConflict: 'endpoint' });
  if (error) throw error;
}
function a2hsSheet() {
  const ios = isIOS();
  const o = document.createElement('div'); o.className = 'sheet-wrap'; o.id = 'sheet';
  o.innerHTML = `<div class="sheet a2hs" role="dialog" aria-modal="true" aria-labelledby="sheet-h">
    <h3 id="sheet-h">把正念空間加到主畫面</h3>
    <p style="font-size:16px;margin:0">加到主畫面後，正念空間就像一個 App，可以收到練習提醒和正念鐘。</p>
    ${ios ? `<ol class="a2steps">
      <li><b>用 Safari 打開這個網站</b><span>其他瀏覽器（例如 LINE 裡面打開的）沒辦法加。</span></li>
      <li><b>點下方的「分享」按鈕</b><span class="a2icon" aria-hidden="true"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg></span><span>一個方框加一個往上的箭頭。</span></li>
      <li><b>往下滑，點「加入主畫面」</b><span>看不到的話，點最下面的「編輯動作」把它加進來。</span></li>
      <li><b>右上角點「新增」</b></li>
      <li><b>回到手機桌面，從「正念空間」的圖示打開</b><span>以後都從這個圖示打開，才收得到通知。</span></li></ol>
      <div class="hint" style="font-size:15px">需要 iOS 16.4 以上。可以到「設定 › 一般 › 關於本機」看版本。</div>`
    : `<ol class="a2steps">
      <li><b>用 Chrome 打開這個網站</b></li>
      <li><b>點右上角的「⋮」</b></li>
      <li><b>點「加到主畫面」或「安裝應用程式」</b></li>
      <li><b>點「安裝」或「新增」</b></li>
      <li><b>從手機桌面的「正念空間」圖示打開</b></li></ol>`}
    <button class="btn soft block" data-sheet="close">知道了</button></div>`;
  document.body.appendChild(o); o.querySelector('[data-sheet=close]').focus();
  o.addEventListener('click', ev => { if (ev.target === o || ev.target.closest('[data-sheet=close]')) o.remove(); });
}
function a2hsBanner() {
  if (isStandalone() || store.get('a2hs.no', 0) || !pushOK() && !isIOS()) return '';
  return `<div class="a2banner"><span>把正念空間<b>加到主畫面</b>，就能收到練習提醒和正念鐘。</span><div class="row" style="gap:8px"><button class="btn" data-act="a2hs" style="min-height:40px;font-size:15px;flex:1">怎麼加？</button><button class="btn soft" data-act="a2hs-no" style="min-height:40px;font-size:15px;flex:none;padding:0 14px">不用了</button></div></div>`;
}
const HOURS = Array.from({ length: 48 }, (_, i) => String(Math.floor(i / 2)).padStart(2, '0') + ':' + (i % 2 ? '30' : '00'));
const tsel = (name, v) => `<select class="input" name="${name}" style="font-size:18px">${HOURS.map(h => `<option ${String(v || '').slice(0, 5) === h ? 'selected' : ''}>${h}</option>`).join('')}</select>`;
routes.remind = async () => {
  const { data: rs } = await sb.from('reminder_settings').select('*').eq('user_id', S.session.user.id).maybeSingle();
  const r = rs || { daily_on: false, daily_time: '20:00', bell_on: false, bell_from: '09:00', bell_to: '21:00', bell_count: 3 };
  const sub = pushOK() ? await pushSub() : null;
  const perm = 'Notification' in window ? Notification.permission : 'unsupported';
  const needA2 = isIOS() && !isStandalone();
  let status;
  if (needA2) status = `<div class="card warnbox"><b style="font-size:18px">要先把正念空間加到主畫面</b><div style="font-size:16px;line-height:1.6">iPhone 只有從主畫面的圖示打開，才收得到通知。</div><button class="btn block" data-act="a2hs">教我怎麼加</button></div>`;
  else if (!pushOK()) status = `<div class="card warnbox"><b style="font-size:18px">這個瀏覽器收不到通知</b><div style="font-size:16px;line-height:1.6">iPhone 請用 Safari 加到主畫面後打開；Android 請用 Chrome。</div></div>`;
  else if (perm === 'denied') status = `<div class="card warnbox"><b style="font-size:18px">通知被關掉了</b><div style="font-size:16px;line-height:1.6">${isIOS() ? '到手機的「設定 › 通知 › 正念空間」打開「允許通知」。' : '到瀏覽器的網站設定裡，把這個網站的通知改成「允許」。'}</div></div>`;
  else if (!sub) status = `<div class="card"><b style="font-size:18px">第一步：開啟通知</b><div style="font-size:16px;line-height:1.6">按下去後，手機會問你要不要允許通知，請選「允許」。</div><button class="btn block" data-act="push-on">開啟通知</button></div>`;
  else status = `<div class="card okbox"><b style="font-size:18px">✓ 這支手機收得到通知</b><button class="btn soft block" data-act="push-test">傳一則測試通知給自己</button></div>`;
  const dis = needA2 || !sub ? 'disabled' : '';
  return `
  <div class="band"><div class="toprow"><a class="pill" href="#/me" style="padding:0 14px">‹ 我的</a></div><h1>練習提醒</h1><div class="sub">時間到了，輕輕提醒你一下。</div></div>
  <div class="sec">
    ${status}
    <form class="card remform" data-form="remind" ${dis ? 'aria-disabled="true"' : ''}>
      <label class="swrow"><span><b>每天的練習提醒</b><small>到了這個時間，如果今天還沒練習，會提醒你一次。已經練過就不吵你。</small></span><input type="checkbox" name="daily_on" ${r.daily_on ? 'checked' : ''} ${dis}></label>
      <label class="fld">提醒時間 ${tsel('daily_time', r.daily_time)}</label>
      <hr>
      <label class="swrow"><span><b>正念鐘</b><small>在你設定的時段裡，隨機響幾次，提醒你停一下、呼吸一次。每天的時間都不一樣。</small></span><input type="checkbox" name="bell_on" ${r.bell_on ? 'checked' : ''} ${dis}></label>
      <div class="grid2"><label class="fld">從 ${tsel('bell_from', r.bell_from)}</label><label class="fld">到 ${tsel('bell_to', r.bell_to)}</label></div>
      <label class="fld">一天響幾次 <select class="input" name="bell_count" style="font-size:18px">${[1, 2, 3, 4, 5, 6, 8].map(n => `<option value="${n}" ${r.bell_count === n ? 'selected' : ''}>${n} 次</option>`).join('')}</select></label>
      <button class="btn block" ${dis}>儲存</button>
      ${dis ? '<div class="hint" style="font-size:15px">先完成上面的步驟，才能設定提醒。</div>' : ''}
    </form>
    <div class="hint" style="font-size:15px">提醒會在大約 5 分鐘內送到。每支手機都要各自開啟一次通知。</div>
  </div>`;
};
routes.me = async () => {
  await loadGame();
  const me = S.session.user.id;
  const nick = (S.member && S.member.nickname) || S.profile.display_name || '';
  const p = partner();
  return `
  <div class="band center"><div class="toprow" style="width:100%"><a class="pill" href="#/today" style="padding:0 14px">‹ 今天</a></div>
    <button class="mebig" data-act="me-partner" aria-label="換大頭貼（換夥伴）">${avatar(me, nick, 120)}<span class="mebig-tag">換</span></button>
    <h1 id="me-name">${esc(nick || '還沒取名字')}</h1>
    <div class="sub">${esc(S.klass ? S.klass.name : '')}</div></div>
  <div class="sec">
    <h2>我的名字</h2>
    <div class="hint" style="font-size:16px">同學和老師看到的就是這個名字。</div>
    <form class="row" data-form="myname" style="gap:8px"><input class="input" name="n" maxlength="12" value="${esc(nick)}" aria-label="我的名字" style="font-size:19px"><button class="btn" style="flex:none">儲存</button></form>

    <h2>字體大小</h2>
    <div class="seg fzseg">${FONT_SIZES.map(([k, l]) => `<button type="button" class="chip ${(store.get('font', 'n')) === k ? 'on' : ''}" aria-pressed="${store.get('font', 'n') === k}" data-act="font" data-v="${k}" style="font-size:${k === 'n' ? 16 : k === 'l' ? 18 : 20}px">${l}</button>`).join('')}</div>
    <div class="hint" style="font-size:16px">整個 App 的字和按鈕會一起放大，只影響這支手機或這台電腦。</div>
    <h2>音效</h2>
    <div class="seg fzseg" style="grid-template-columns:1fr 1fr">${[[1, '開'], [0, '關']].map(([v, l]) => `<button type="button" class="chip ${store.get('sfx', 1) === v ? 'on' : ''}" aria-pressed="${store.get('sfx', 1) === v}" data-act="sfx" data-v="${v}">${l}</button>`).join('')}</div>
    <button class="btn soft block" data-act="sfx-test" style="margin-top:6px">試聽一下</button>
    <div class="hint" style="font-size:16px">孵蛋、長大、摸念獸、送祝福時的輕柔聲音。練習計時的鐘聲在「今天」頁另外設定。iPhone 開了靜音模式（側邊的靜音鍵）時，可能聽不到聲音。</div>
    ${VOICE.ok ? `<h2>語音引導</h2>
    <div class="seg fzseg" style="grid-template-columns:1fr 1fr">${[[1, '開'], [0, '關']].map(([v, l]) => `<button type="button" class="chip ${(VOICE.on() ? 1 : 0) === v ? 'on' : ''}" aria-pressed="${(VOICE.on() ? 1 : 0) === v}" data-act="voice-set" data-v="${v}">${l}</button>`).join('')}</div>
    <div class="hint" style="font-size:16px">三分鐘呼吸空間、跟念獸一起呼吸時，用聲音說明每一步。用的是手機內建的語音。練習畫面右上角也可以隨時開關。</div>` : ''}
    <h2>念獸遊戲</h2>
    <div class="seg fzseg" style="grid-template-columns:1fr 1fr">${[[0, '開'], [1, '關（簡單模式）']].map(([v, l]) => `<button type="button" class="chip ${(simple() ? 1 : 0) === v ? 'on' : ''}" aria-pressed="${(simple() ? 1 : 0) === v}" data-act="simple-set" data-v="${v}">${l}</button>`).join('')}</div>
    <div class="hint" style="font-size:16px">${simple() ? '現在是簡單模式：只有計時、記錄、心得、課程和同學。念獸還是會在背後默默長大，哪天想看牠們，打開就好。' : '不想玩念獸、孵蛋，只想安靜練習和記錄？可以切到簡單模式。念獸會在背後照樣長大，之後隨時可以再打開。'}</div>
    ${simple() ? '' : `
    <h2>我的大頭貼</h2>
    <div class="card me-av">${p ? `${creatureImg(p, 88, { full: true })}<div><b style="font-size:18px">${esc(creatureInfo(p).name)}</b><div class="hint" style="font-size:16px">你的夥伴就是你的大頭貼。在「大家」、和老師的對話、老師的名單裡，都會看到牠。</div></div>`
      : `<img src="img/egg.png" alt="" style="width:70px"><div class="hint" style="font-size:16px">孵出第一隻念獸後，牠就會成為你的夥伴和大頭貼。</div>`}</div>
    ${S.creatures.length > 1 ? `<button class="btn soft block" data-act="me-partner">換一位夥伴</button>` : ''}
    `}

    ${isSolo() ? `<h2>有班級代碼了嗎？</h2>
    <div class="card"><div style="font-size:17px;line-height:1.6">報名八週課程後，輸入老師給的代碼就能加入班級。你的念獸和紀錄都會留著。</div><a class="btn block" href="#/join" style="margin-top:8px">輸入班級代碼</a></div>` : ''}
    <h2 ${isSolo() ? 'hidden' : ''}>邀請同學或老師一起練習</h2>
    <div class="card invite" ${isSolo() ? 'hidden' : ''}>
      <div style="font-size:17px;line-height:1.6">選一個練習，邀請同學一起做。24 小時內<b>兩個人都做到</b>${simple() ? '，就完成一次「一起練習」。' : '，就各拿 1 顆蛋。'}</div>
      <button class="btn block" data-act="tog-new">邀請同學或老師一起練習</button>
    </div>

    ${!isSolo() && (S.myClasses || []).length ? `<h2>我的班級</h2>
    <div class="card myclasses">${S.myClasses.map(x => { const on = (S.myActive || []).includes(x); return `<div class="between"><b style="font-size:17px">${esc(x.classes.name)}</b><span class="badge ${on ? '' : 'done'}">${on ? '上課中' : '已結業'}</span></div>`; }).join('')}
      <a class="btn soft block" href="#/join" style="margin-top:6px">加入另一個班級</a>
      <div class="hint" style="font-size:15px">報名新的課程後，輸入老師給的代碼就好。念獸和紀錄都會留著。</div></div>` : ''}
    <a class="helplink" href="#/help"><b>需要支持的時候</b><span>心理支持專線、練習時情緒太強烈怎麼辦</span></a>
    <h2>練習提醒</h2>
    <a class="helplink" href="#/remind"><b>練習提醒與正念鐘</b><span>每天提醒練習、一天中隨機響幾次的正念鐘</span></a>
    ${isSolo() ? `<div class="card coursecta"><b style="font-size:18px">想跟老師和同學一起練習？</b>
      <div style="font-size:16px;line-height:1.6;color:var(--ink2)">正念空間的八週正念課程，每週和老師、同學一起練習。報名後，你的念獸和紀錄都會留著。</div>
      ${teacherStrip().replace('你的老師', '帶領老師')}
      <a class="btn block" href="#/course?v=signup">看課程、報名 ›</a></div>` : ''}
    <h2>關注正念空間</h2>
    <div class="sociallinks">${SOCIAL.map(([k, l, u, sub]) => `<a class="soc ${k}" href="${u}" ${u.startsWith('#') ? '' : 'target="_blank" rel="noopener"'}><span class="socic" aria-hidden="true">${SOC_ICON[k]}</span><span><b>${l}</b><small>${sub}</small></span></a>`).join('')}</div>
    <h2>其他</h2>
    ${simple() ? '' : '<a class="btn soft block" href="#/rules">怎麼養念獸（規則）</a>'}
    <button class="btn soft block" data-act="replay-tour">重看操作教學</button>
    <button class="btn soft block" data-act="logout">登出</button>
    <div class="hint" style="text-align:center">${esc(S.session.user.email || '')}</div>
    <div style="height:16px"></div>
  </div>`;
};
function partnerSheet() {
  const all = [...S.creatures].sort((a, b) => (b.is_partner - a.is_partner) || String(a.hatched_at).localeCompare(String(b.hatched_at)));
  if (!all.length) return toast('孵出第一隻念獸後就能選夥伴');
  const o = document.createElement('div'); o.className = 'sheet-wrap'; o.id = 'sheet';
  o.innerHTML = `<div class="sheet bag" role="dialog" aria-modal="true" aria-labelledby="sheet-h"><h3 id="sheet-h">選一位夥伴</h3>
    <div class="hint" style="font-size:16px">夥伴會陪你練習，也是你的大頭貼。</div>
    <div class="baggrid">${all.map(c => { const i = creatureInfo(c);
      return `<div class="bagcell ${c.is_partner ? 'home' : ''}"><button class="bagpic" data-pick="${c.id}" aria-label="選${esc(i.name)}">${creatureImg(c, 84)}</button><b>${esc(i.name)}</b>${c.is_partner ? '<span class="bagtag">現在的夥伴</span>' : `<button class="bagtoggle" data-pick="${c.id}">選牠</button>`}</div>`; }).join('')}</div>
    <button class="btn soft block" data-sheet="close">關閉</button></div>`;
  document.body.appendChild(o); o.querySelector('[data-sheet=close]').focus();
  o.addEventListener('click', async ev => {
    const t = ev.target.closest('[data-pick]');
    if (t) { const c = S.creatures.find(x => x.id === t.dataset.pick); if (c.is_partner) return;
      const { error } = await sb.rpc('set_partner', { p_creature: c.id }); if (error) return toast(niceErr(error));
      S.creatures.forEach(x => x.is_partner = x.id === c.id); c.shown = true; avAt = 0; o.remove(); toast(creatureInfo(c).name + ' 成為你的夥伴'); render(); return; }
    if (ev.target === o || ev.target.closest('[data-sheet=close]')) o.remove();
  });
}

// ---------- 圖鑑 ----------
const RARITY_ZH = { common: '普通', uncommon: '少見', rare: '稀有' };
let DEX = null;
async function loadDex() {
  const { data, error } = await sb.from('creatures').select('family_id,stage,variant_id').eq('user_id', S.session.user.id);
  if (error) throw error;
  const seen = {}, top = {};
  for (const c of data) { top[c.family_id] = Math.max(top[c.family_id] || 0, c.stage); if (c.variant_id && c.stage >= 4) seen[c.variant_id] = (seen[c.variant_id] || 0) + 1; }
  DEX = { seen, top };
}
routes.dex = async () => {
  if (simple()) return go('#/today');
  await loadDex();
  const fams = Object.values(S.families).sort((a, b) => a.sort - b.sort);
  const allV = Object.values(S.variants);
  const got = Object.keys(DEX.seen).length;
  const attGot = new Set(Object.keys(DEX.seen).map(k => (S.variants[k] || {}).attitude).filter(Boolean));
  const claimed = (await sb.rpc('attitude_badge_claimed')).data === true;
  const attGrid = (S.attitudes || []).length ? `<section class="dexfam attfam" style="--fc:#c9b27a"><div class="dexhead"><h2>九大態度</h2><span class="badge">${attGot.size}／9</span></div>
    <div class="hint" style="font-size:16px">卡巴金的九種正念態度。每款最終型態都代表其中一種，九種都遇到，就能拿到一顆金蛋。</div>
    <div class="attgrid">${S.attitudes.map(a => `<button class="attcell ${attGot.has(a.id) ? 'on' : ''}" data-act="att-info" data-id="${a.id}"><b>${esc(a.name_zh)}</b><small>${attGot.has(a.id) ? '已遇到' : '還沒遇到'}</small></button>`).join('')}</div>
    ${attGot.size >= 9 ? (claimed ? '<div class="ok">九種態度的金蛋已經領過了 ✦</div>' : '<button class="btn block" data-act="att-claim">領取金蛋</button>') : ''}</section>` : '';
  const sections = fams.map(f => {
    const vs = allV.filter(v => v.family_id === f.id).sort((a, b) => a.sort - b.sort);
    const top = DEX.top[f.id] || 0;
    const stages = [1, 2, 3].map(n => { const st = S.stages[f.id + ':' + n]; const on = top >= n;
      return `<${on && st ? `button data-act="dex-st" data-id="${esc(f.id + ':' + n)}" aria-label="看${esc(st.name_zh)}的故事"` : 'div'} class="dexstage ${on ? '' : 'locked'}">${st && st.image_url ? `<img src="${esc(st.image_url.replace(/^\//, ''))}" alt="${on ? esc(st.name_zh) : '還沒遇到'}">` : '<div class="dexsoon">…</div>'}<small>${on && st ? esc(st.name_zh) : '？？？'}</small></${on && st ? 'button' : 'div'}>`; }).join('<span class="dexarrow" aria-hidden="true">›</span>');
    const finals = vs.length ? vs.map(v => { const n = DEX.seen[v.id] || 0;
      return `<button class="dexcard r-${v.rarity} ${n ? '' : 'locked'}" data-act="dex-v" data-id="${esc(v.id)}" aria-label="${n ? esc(v.name_zh) : '還沒遇到的' + RARITY_ZH[v.rarity] + '款'}"><span class="dexpic"><img src="${esc(v.image_url.replace(/^\//, ''))}" alt="" loading="lazy"></span><b>${n ? esc(v.name_zh) : '？？？'}</b><span class="dexr">${RARITY_ZH[v.rarity]}${n > 1 ? ' ×' + n : ''}</span>${n && v.attitude && S.att && S.att[v.attitude] ? `<span class="atttag sm">${esc(S.att[v.attitude].name_zh)}</span>` : ''}</button>`; }).join('')
      : '<div class="hint" style="grid-column:1/-1">這個家族的念獸還在路上，敬請期待。</div>';
    const fgot = vs.filter(v => DEX.seen[v.id]).length;
    return `<section class="dexfam" style="--fc:${esc(f.color)}"><div class="dexhead"><h2>${esc(f.name_zh)}家族</h2><span class="badge">${fgot}／${vs.length || '—'}</span></div>
      <div class="hint" style="font-size:16px">${esc(f.meaning)}</div>
      <div class="dexstages">${stages}</div>
      <div class="dexgrid">${finals}</div></section>`;
  }).join('');
  return `
  <div class="band"><div class="toprow"><a class="pill" href="#/companion" style="padding:0 14px">‹ 我的念獸</a></div><h1>念獸圖鑑</h1><div class="sub">你已經遇到 <b>${got}</b> 款最終型態，總共 ${allV.length} 款。</div></div>
  <div class="sec">
    ${hint('dex', '長到最終型態的念獸會出現在這裡。點一下可以看牠的故事，和一個今天就能試的小練習。灰色的是還沒遇到的。')}
    ${attGrid}
    ${sections}
    <div style="height:16px"></div>
  </div>`;
};
function stageSheet(key) {
  const st = S.stages[key]; if (!st) return; const f = S.families[st.family_id] || {};
  const o = document.createElement('div'); o.className = 'sheet-wrap'; o.id = 'sheet';
  o.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-h">
    <div class="mon-big"><img src="${esc((st.image_url || '').replace(/^\//, ''))}" alt="" style="width:200px;height:200px;object-fit:contain"></div>
    <h3 id="sheet-h">${esc(st.name_zh)}</h3><div class="hint" style="font-size:16px">${esc(f.name_zh || '')}家族 · 第 ${st.stage} 階段</div>
    ${st.story ? `<p style="font-size:17px;text-align:left;line-height:1.7">${esc(st.story)}</p>` : ''}${st.try_text ? `<p style="font-size:17px;text-align:left"><b>試試看：</b>${esc(st.try_text)}</p>` : ''}
    <button class="btn soft block" data-sheet="close">知道了</button></div>`;
  document.body.appendChild(o); o.querySelector('[data-sheet=close]').focus();
  o.addEventListener('click', ev => { if (ev.target === o || ev.target.closest('[data-sheet=close]')) o.remove(); });
}
function dexSheet(id) {
  const v = S.variants[id]; if (!v) return;
  const n = (DEX && DEX.seen[id]) || 0; const f = S.families[v.family_id] || {};
  const o = document.createElement('div'); o.className = 'sheet-wrap'; o.id = 'sheet';
  o.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-h">
    <div class="mon-big ${n ? '' : 'dex-shadow'}"><img src="${esc(v.image_url.replace(/^\//, ''))}" alt="" style="width:200px;height:200px;object-fit:contain"></div>
    <h3 id="sheet-h">${n ? esc(v.name_zh) : '還沒遇到'}</h3>
    <div><span class="dexr big r-${v.rarity}">${RARITY_ZH[v.rarity]}</span> <span class="hint" style="font-size:16px">${esc(f.name_zh || '')}家族</span></div>
    ${n && v.attitude && S.att && S.att[v.attitude] ? `<div><span class="atttag">${esc(S.att[v.attitude].name_zh)}</span></div>` : ''}
    ${n ? `<p style="font-size:17px"><b>${esc(v.concept)}</b></p><p style="font-size:17px;text-align:left">${esc(v.story)}</p><p style="font-size:17px;text-align:left"><b>試試看：</b>${esc(v.try_text)}</p><div class="hint" style="font-size:15px">你有 ${n} 隻</div>`
        : `<p style="font-size:17px">繼續做${esc(f.name_zh || '')}家族的練習，把${esc(f.name_zh || '')}養到最終型態，就有機會遇到牠。</p>`}
    <button class="btn soft block" data-sheet="close">知道了</button></div>`;
  document.body.appendChild(o); o.querySelector('[data-sheet=close]').focus();
  o.addEventListener('click', ev => { if (ev.target === o || ev.target.closest('[data-sheet=close]')) o.remove(); });
}

// ---------- 老樹下的森林（只有校友）----------
routes.forest = async () => {
  if (!S.alumni) return go('#/companion');
  const { data, error } = await sb.rpc('alumni_forest'); if (error) throw error;
  const list = Array.isArray(data) ? data : [];
  const cards = list.map((c, k) => { const i = creatureInfo(c);
    return `<article class="fcard" style="--d:${(k % 5) * .7}s"><div class="fpic">${creatureImg(c, 120, { full: true, bare: true })}</div>
      <div class="fbody"><b>${esc(i.name)}</b><small>${c.mine ? '你' : esc(c.owner)}${c.class_name ? '（' + esc(c.class_name) + '）' : ''}放回森林 · ${ago(c.released_at)}</small>
      ${c.message ? `<p class="fmsg">「${esc(c.message)}」</p>` : ''}</div></article>`; }).join('');
  return `
  <div class="band forestband"><div class="toprow"><a class="pill" href="#/group?v=alumni" style="padding:0 14px">‹ 校友圈</a></div><h1>老樹下的森林</h1><div class="sub">${list.length} 隻念獸住在這裡</div></div>
  <div class="sec">
    ${hint('forest2', '長到最終型態的念獸，可以放回老樹下的森林，留一句話給其他校友。在念獸的卡片裡找「放回老樹下的森林」。放回去就不能收回來，怕按錯的話，可以先把牠「鎖起來」。')}
    ${list.length ? `<div class="forest">${cards}</div>` : '<div class="empty">森林還很安靜。第一個把念獸放回來的，會是你嗎？</div>'}
    <div style="height:16px"></div>
  </div>`;
};

// ---------- rules (怎麼養念獸) ----------
routes.rules = () => {
  if (simple()) return go('#/today');
  const fams = S.types.map(t => `<div class="item"><div style="flex:1">${esc(t.name_zh)}</div><b>${esc((S.families[t.family_id] || {}).name_zh || '')}</b></div>`).join('');
  const rows = (a) => a.map(([k, v]) => `<div class="between" style="padding:6px 0;border-bottom:1px solid var(--line)"><span>${k}</span><b>${v}</b></div>`).join('');
  return `
  <div class="band"><div class="toprow"><a class="pill" href="#/companion" style="padding:0 14px">‹ 我的念獸</a></div><h1>怎麼養小念獸</h1><div class="sub">練習本身才是重點，念獸只是陪你一起長大。</div></div>
  <div class="sec">
    <h2>1. 蛋從哪裡來</h2>
    <div class="card" style="font-size:14px">${rows([['第一次加入班級', '3 顆'], ['每練習 2 天（不用連續）', '+1 顆'], ['完成一個本週任務', '+1 顆'], ['完成本月任務', '大多是金蛋'], ['邀請同學一起做同一個練習，24 小時內兩人都做到', '各 +1 顆（每天最多 1 顆）']])}</div>

    <h2>2. 孵蛋</h2>
    <div class="hint" style="color:var(--ink2)">在「我的念獸」點一個空的巢，就能從籃子放一顆蛋進去。之後每次做那種練習，就會幫蛋保溫，累積 <b>40 分鐘</b>就會孵化。孵出哪個家族，由巢決定：</div>
    ${fams}

    <div class="hint" style="color:var(--ink2)">每個巢一次孵一顆蛋。蛋孵出來之後，巢就空出來了，可以馬上再放下一顆。同一個家族可以同時養好幾隻，例如一隻小石子和一隻少年石石，可以幫牠們取不同的名字來分辨。</div>
    <h2>3. 長大</h2>
    <div class="hint" style="color:var(--ink2)"><b>做哪一種練習，就養哪一個家族。</b>靜坐養石石、呼吸空間養呼呼、身體掃描養光光……（對照表在上面）。同一個家族如果有好幾隻，大家會一起長大。想讓每一隻都長大，就要輪流做不同的練習。</div>
    <div class="card" style="font-size:14px">${rows([['蛋 → 寶寶', '孵蛋 40 分鐘'], ['寶寶 → 少年', '再 80 分鐘'], ['少年 → 成年', '再 160 分鐘'], ['成年 → 最終型態', '再 320 分鐘']])}</div>
    <div class="hint">越後面越需要時間，就像真正的練習。</div>

    <h2>4. ×1.5 加成</h2>
    <div class="hint" style="color:var(--ink2)">同一天做到第 3 種不同的練習，從那一次開始，當天每次練習的分鐘都 ×1.5（之前的不會回頭補算）。孵蛋和長大都吃得到加成。</div>

    <h2>5. 最終型態和稀有度</h2>
    <div class="hint" style="color:var(--ink2)">念獸長到最終型態時，會隨機變成這個家族的其中一款。每一款都代表一個正念的態度，都有自己的故事。</div>
    <div class="card" style="font-size:14px">
      <div class="between" style="padding:6px 0;border-bottom:1px solid var(--line)"><span></span><span class="hint">一般蛋</span><span class="hint">金蛋</span></div>
      ${[['普通', '70%', '50%'], ['少見', '25%', '35%'], ['稀有', '5%', '15%']].map(([a, b, c]) => `<div class="between" style="padding:6px 0;border-bottom:1px solid var(--line)"><span>${a}</span><b>${b}</b><b>${c}</b></div>`).join('')}
    </div>
    <div class="hint">同一個稀有度裡，每一款的機會一樣。以石石為例：普通 7 款、少見 4 款、稀有 1 款（金繼石石）。</div>

    <h2>6. 家${S.alumni ? '、背包、森林' : '和背包'}</h2>
    <div class="card" style="font-size:16px">${rows([['家裡', '最多 8 隻'], ['背包', '沒有上限']].concat(S.alumni ? [['老樹下的森林', '所有校友共用，沒有上限']] : []))}</div>
    <div class="hint" style="color:var(--ink2)"><b>家裡</b>：會在畫面上走來走去、可以摸、可以抱起來換位置。最多住 8 隻，夥伴一定在家裡。</div>
    <div class="hint" style="color:var(--ink2)"><b>背包</b>：放不下的念獸收在背包，數量不限。點右上角的背包，可以隨時換誰出來住。住在家裡或背包都一樣會長大。</div>
    ${S.alumni ? `<div class="hint" style="color:var(--ink2)"><b>老樹下的森林</b>：所有校友一起的地方。長到最終型態的念獸，可以放回森林，留一句話給其他校友。放回去之後就不能收回來（圖鑑裡還是有紀錄），所以這幾種念獸不能放：</div>
    <div class="card" style="font-size:16px">${rows([['還沒長到最終型態的', '不能放'], ['鎖起來 🔒 的', '不能放'], ['設成最愛 ♥ 的', '不能放'], ['現在的夥伴', '不能放']])}</div>` : ''}
    <div class="hint" style="color:var(--ink2)">念獸不能送給同學，每一隻都是你自己練出來的。在「我的念獸」下面可以打開<b>念獸圖鑑</b>，看你遇過的每一款和牠們的故事。</div>
    <h2>7. 九大態度</h2>
    <div class="hint" style="color:var(--ink2)">卡巴金說正念有九種態度：${(S.attitudes || []).map(x => esc(x.name_zh)).join('、')}。</div>
    <div class="card" style="font-size:16px">${rows([['練習完選「今天我注意到……」', '紀錄頁會畫出你的態度地圖'], ['每款最終型態代表一種態度', '九種都遇到，送 1 顆金蛋'], ['送葡萄乾給同學', '練習慷慨'], ['對同學的練習按「感恩」', '練習感恩，對方會收到']])}</div>

    <h2>7. 葡萄乾點心</h2>
    <div class="hint" style="color:var(--ink2)">一開始送你 1 顆葡萄乾，之後每做一次<b>正念飲食</b>就多 1 顆。在「我的念獸」點「葡萄乾」，選一隻念獸餵牠，牠會像課堂上的葡萄乾練習一樣，慢慢看、慢慢聞、慢慢吃。葡萄乾是點心，不會讓念獸長大。</div>
    <button class="btn soft block" data-act="replay-tour">重看操作教學</button>
    <h2>8. 夥伴</h2>
    <div class="hint" style="color:var(--ink2)">第一隻孵出來的念獸會自動成為夥伴，出現在「今天」頁右上角。在「我的念獸」點一下，就能換一位夥伴。</div>
    <div style="height:16px"></div>
  </div>`;
};

// ---------- nest scene (大巢) ----------
const SCENE_W = 1122;
const NEST_O = { sitting: [565, 300, 85, 32], breath: [890, 362, 95, 35], bodyscan: [245, 478, 82, 34], custom: [565, 638, 72, 28], stretch: [932, 758, 80, 30], walking: [232, 858, 85, 35], eating: [530, 962, 108, 45] };
const NEST_HIT = { sitting: [430, 240, 280, 160], breath: [760, 290, 270, 180], bodyscan: [130, 410, 240, 170], custom: [400, 560, 330, 190], stretch: [820, 680, 230, 190], walking: [110, 780, 280, 170], eating: [400, 950, 270, 170] };
const cq = v => (v / SCENE_W * 100).toFixed(3) + 'cqw';
function swayLayer(x, y, w, h, cls) {
  return `<div class="sway ${cls}" aria-hidden="true" style="left:${cq(x)};top:${cq(y)};width:${cq(w)};height:${cq(h)};background-position:${cq(-x)} ${cq(-y)}"></div>`;
}
function nestScene(nests) {
  const eggs = S.types.map(t => {
    const e = nests.find(x => x.nest_practice_type === t.id); if (!e) return '';
    const [ox, oy, rx, ry] = NEST_O[t.id]; const base = oy + ry * 1.25; const p = Number(e.progress_min);
    const fx = ox - rx - 30, fw = 2 * rx + 60, fh = ry + 70;
    return `<div class="negg ${p >= 30 ? 'near' : ''}" style="left:${cq(ox)};top:${cq(base)}"><img src="img/${p >= 20 ? 'egg-crack-nest' : 'egg-nest'}.png" alt="" ${e.golden ? 'style="filter:sepia(.6) saturate(2.2) drop-shadow(0 .8cqw .8cqw rgba(60,40,10,.35))"' : ''}></div>
      <div class="nfront" aria-hidden="true" style="left:${cq(fx)};top:${cq(oy)};width:${cq(fw)};height:${cq(fh)};background-position:${cq(-fx)} ${cq(-oy)};--rx:${cq(rx)};--ry:${cq(ry)}"></div>
      <span class="negg-v" style="left:${cq(ox)};top:${cq(base + 8)}"><b>${esc(t.name_zh)}</b> ${Math.floor(p)}／40</span>`;
  }).join('');
  const basketN = S.eggs.filter(x => x.status === 'basket').length;
  const pills = basketN ? S.types.filter(t => !nests.find(x => x.nest_practice_type === t.id) && S.nestOpen && S.nestOpen[t.id]).map(t => { const [ox, oy, , ry] = NEST_O[t.id];
    return `<span class="nplace" style="left:${cq(ox)};top:${cq(oy + ry * .2)}">＋ 放蛋<small>${esc(t.name_zh)}</small></span>`; }).join('') : '';
  const hits = S.types.map(t => { const [x, y, w, h] = NEST_HIT[t.id]; const e = nests.find(z => z.nest_practice_type === t.id);
    return `<button class="nhit" data-act="nest" data-id="${t.id}" aria-label="${esc(t.name_zh)}巢${e ? '，' + Math.floor(e.progress_min) + '／40 分鐘' : '，空巢'}" style="left:${cq(x)};top:${cq(y)};width:${cq(w)};height:${cq(h)}"></button>`; }).join('');
  const flies = [[160, 470], [330, 455], [205, 560], [355, 520], [120, 430], [290, 585], [250, 420], [345, 600]]
    .map(([x, y], k) => `<i class="fly" style="left:${cq(x)};top:${cq(y)};animation-delay:${(k * 0.7).toFixed(1)}s,${(k * 0.45).toFixed(1)}s"></i>`).join('');
  const lamps = [[172, 392], [228, 372], [285, 345]].map(([x, y], k) => `<i class="lamp" style="left:${cq(x)};top:${cq(y)};animation-delay:${k * 1.3}s"></i>`).join('');
  const seeds = [0, 1, 2].map(k => `<i class="seed" style="left:${cq(860 + k * 40)};top:${cq(320 + k * 15)};animation-delay:${k * 3.2}s">✻</i>`).join('');
  const rip = [0, 1, 2].map(k => `<i class="ripple" style="left:${cq(565)};top:${cq(690)};width:${cq(380)};height:${cq(120)};animation-delay:${k * 2.3}s"></i>`).join('');
  return `<div class="scene" role="group" aria-label="大巢，裡面有七個巢">
    ${swayLayer(20, 180, 380, 170, 'tree')}${swayLayer(0, 655, 220, 115, 'tree slow')}${swayLayer(785, 430, 337, 300, 'willow')}
    ${rip}${lamps}${flies}${seeds}${eggs}${pills}${hits}</div>`;
}
function nestSheet(typeId) {
  const t = S.types.find(x => x.id === typeId); const fam = S.families[t.family_id] || {};
  const e = S.eggs.find(x => x.status === 'incubating' && x.nest_practice_type === typeId);
  const basket = S.eggs.filter(x => x.status === 'basket').length;
  const p = e ? Number(e.progress_min) : 0;
  const body = e
    ? `<img src="img/${p >= 20 ? 'egg-crack-nest' : 'egg-nest'}.png" alt="" class="sheet-egg ${p >= 30 ? 'near' : ''}" ${e.golden ? 'style="filter:sepia(.6) saturate(2.2)"' : ''}>
       <div class="sheet-big">${Math.floor(p)}<small>／40 分鐘</small></div>
       <div class="bar" style="height:14px"><i style="width:${Math.min(100, p / 40 * 100)}%"></i></div>
       <p>再做 <b>${Math.max(1, Math.ceil(40 - p))} 分鐘</b>${esc(t.name_zh)}，就會孵出<b>${esc(fam.name_zh || '')}</b>家族的念獸。${e.golden ? '這是金蛋，稀有款機率更高。' : ''}</p>`
    : S.nestOpen && S.nestOpen[typeId] === false
      ? `<div class="sheet-empty"></div><p><b>${esc(fam.name_zh || '')}</b>還在長大中。<br>等牠長到最終型態，這個巢才能再放蛋。</p>`
      : basket
        ? `<div class="sheet-empty"></div><p>這個巢是空的。放一顆蛋進來，之後每次做<b>${esc(t.name_zh)}</b>，就會幫牠保溫。</p><button class="btn block" data-act="place-egg" data-id="${typeId}" style="min-height:56px;font-size:18px">放一顆蛋在這裡</button><div class="hint" style="font-size:15px">籃子裡還有 ${basket} 顆蛋</div>`
        : `<div class="sheet-empty"></div><p>籃子裡沒有蛋了。完成任務、或每練習 2 天，就會拿到新的蛋。</p>`;
  const o = document.createElement('div'); o.className = 'sheet-wrap'; o.id = 'sheet';
  o.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-h"><h3 id="sheet-h">${esc(t.name_zh)}巢</h3><div class="hint" style="font-size:16px">孵出 ${esc(fam.name_zh || '')} · ${esc(fam.meaning || '')}</div>${body}
    ${e ? `<a class="btn block" href="#/today" data-sheet="close" onclick="localStorage.setItem('ms.picknext','${typeId}')">去做${esc(t.name_zh)}</a>` : ''}<button class="btn soft block" data-sheet="close">${e ? '知道了' : '先不要'}</button></div>`;
  document.body.appendChild(o);
  o.querySelector('[data-sheet=close]').focus();
  o.addEventListener('click', async ev => {
    const pb = ev.target.closest('[data-act=place-egg]');
    if (pb) { pb.disabled = true; const { error } = await sb.rpc('place_egg', { p_type: pb.dataset.id }); if (error) { toast(niceErr(error)); pb.disabled = false; return; } o.remove(); SFX.egg(); toast('蛋放好了，做' + t.name_zh + '就會幫牠保溫'); render(); return; }
    if (ev.target === o || ev.target.closest('[data-sheet=close]')) o.remove(); });
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') document.getElementById('sheet')?.remove(); });

// ---------- home scene (念獸的家) ----------
// walkable patches (scene px, 1122 wide): creatures wander inside their own patch
const HOME_ZONES = [
  [[110, 650, 600, 870], [200, 880, 930, 1230]],        // front meadow (two overlapping boxes)
  [[390, 285, 540, 320]],                                  // top middle meadow
  [[690, 370, 900, 420]],                                  // grass by the tea house
  [[830, 605, 1010, 650]]                                  // grass by the stream
];
const ZONE_OF = k => (k < 5 ? 0 : k === 5 ? 1 : k === 6 ? 2 : k === 7 ? 3 : 0);
const depth = y => 0.42 + (Math.min(1240, Math.max(280, y)) - 280) / 960 * 0.6;
const randIn = z => { const r = z[Math.floor(Math.random() * z.length)]; return [r[0] + Math.random() * (r[2] - r[0]), r[1] + Math.random() * (r[3] - r[1])]; };
const SAYS = ['嗨！', '陪你一起', '今天也來了', '慢慢來', '♡'];
// 每個家族的個性：說的話、被摸時的反應、走路方式、速度
const FAM = {
  shishi:     { say: ['穩穩的～', '像山一樣', '坐一下吧', '不急喔'], purr: '好穩、好舒服', tickle: '石頭也會癢！', speed: .7, walk: 'heavy', hatch: '一顆小石子，穩穩地坐好了', grow: '像山一樣，又長高了一點' },
  huhu:       { say: ['吸～吐～', '呼～', '跟著風走', '慢慢呼吸'], purr: '呼嚕～像被風吹', tickle: '哈哈，風在亂吹！', speed: 1.1, walk: 'float', hatch: '一陣小風，輕輕吹出來了', grow: '吸一口氣，變得更大更軟了' },
  guangguang: { say: ['我看見你了', '暖暖的', '從腳趾開始', '感覺一下'], purr: '好溫暖，亮起來了', tickle: '閃閃閃！好癢', speed: .8, walk: 'float', hatch: '一點小光，亮起來了', grow: '光掃過全身，變得更亮了' },
  liuliu:     { say: ['伸～展～', '軟軟的', '彎一彎', '不勉強'], purr: '全身都鬆開了', tickle: '扭來扭去！', speed: 1.2, walk: 'spring', hatch: '一根柔軟的小芽，伸了個懶腰', grow: '伸展開來，長得更高了' },
  gengen:     { say: ['一步、一步', '踩穩了', '腳底好溫暖', '走慢一點'], purr: '腳底好踏實', tickle: '腳底不能摸啦！', speed: .55, walk: 'step', hatch: '一個小小的根，踩到了地面', grow: '根往下扎，長得更穩了' },
  chacha:     { say: ['慢慢品嚐', '好香喔', '一小口就好', '啊～'], purr: '暖呼呼的', tickle: '茶要灑出來了！', speed: .75, walk: 'waddle', hatch: '一片小茶葉，冒出熱氣了', grow: '泡開了，香味更濃了' },
  shuishui:   { say: ['像水一樣', '流過去～', '什麼形狀都可以', '咕嚕'], purr: 'Q 彈 Q 彈', tickle: '水花濺起來了！', speed: 1, walk: 'jelly', hatch: '一滴小水珠，滴出來了', grow: '匯成一條小溪，變大了' }
};
const famOf = id => FAM[id] || FAM.shishi;
const isFloat = c => (c.family_id === 'huhu' && c.stage >= 3) || (c.family_id === 'guangguang' && c.stage !== 2);
// 最終型態各自的小特效（在家裡時偶爾冒出來）
const VFX = {
  shishi_grape: ['●', '#7a4c86'], shishi_tea: ['∿', '#ffffff'], shishi_bowl: ['♪', '#d9b25a'], shishi_snail: ['@', '#c9a26a'], shishi_leaf: ['❧', '#d9822b'], shishi_cloud: ['☁', '#ffffff'],
  shishi_rain: ['💧', null], shishi_butterfly: ['🦋', null], shishi_seed: ['✿', '#8bc34a'], shishi_lake: ['◯', '#9fd3e6'], shishi_hug: ['♥', '#ef8fa5'], shishi_kintsugi: ['✦', '#f0c64a'],
  huhu_bubble: ['○', '#bfe7ff'], huhu_dandelion: ['✻', '#ffffff'], huhu_chime: ['♪', '#a9c9de'], huhu_mist: ['〰', '#fff4d6'], huhu_wave: ['💧', null], huhu_pinwheel: ['✲', '#f2a7c3'],
  huhu_snow: ['❄', '#e6f6ff'], huhu_rainbow: ['✦', '#f6c'], huhu_moon: ['★', '#ffe58a'], huhu_bird: ['〜', '#ffffff'], huhu_blossom: ['❀', '#f5b5c8'], huhu_aurora: ['✧', '#9ff0d0'],
  guangguang_firefly: ['•', '#fff17a'], guangguang_honey: ['●', '#f2b134'], guangguang_heartbeat: ['♥', '#f29aa8'], guangguang_palms: ['✦', '#ffe27a'], guangguang_constellation: ['★', '#fff4b0'], guangguang_onsen: ['∿', '#ffffff'],
  shuishui_dishes: ['○', '#e6f0ff'], shuishui_watering: ['✿', '#f7a8c4'], shuishui_drink: ['💧', null], shuishui_brush: ['○', '#ffffff'], shuishui_bath: ['♨', '#ffd9c2'], shuishui_dog: ['🐾', null],
  shuishui_soup: ['〰', '#f4c27a'], shuishui_umbrella: ['☂', '#c9d8ff'], shuishui_wait: ['⏳', null], shuishui_listen: ['∿', '#ffd6e0'], shuishui_diary: ['✎', '#b8a0e8'], shuishui_life: ['✦', '#ffe08a'],
  guangguang_blanket: ['z', '#fff4b0'], guangguang_lantern: ['❀', '#fff0d0'], guangguang_sunflower: ['✿', '#f5c518'], guangguang_prism: ['✦', '#b8a6ff'], guangguang_candle: ['✧', '#ffb347'], guangguang_sun: ['✺', '#ffd34d']
};
function homeScene(bagN) {
  const eggN = S.eggs.filter(e => e.status === 'basket').length;
  const list = S.creatures.filter(c => c.shown !== false).sort((a, b) => (b.is_partner - a.is_partner) || String(a.hatched_at).localeCompare(String(b.hatched_at))).slice(0, 9);
  const items = list.map((c, k) => {
    const i = creatureInfo(c); const [x, y] = c.is_partner ? [560, 1110] : randIn(HOME_ZONES[ZONE_OF(k)]);
    const img = i.img ? `<img src="${esc(i.img.replace(/^\//, ''))}" alt="">` : `<span class="ph" style="background:${esc(i.fam.color)};font-size:${cq(60)}">${esc(i.fam.name_zh.slice(0, 1))}</span>`;
    return `<button class="hmon fam-${c.family_id} ${isFloat(c) ? 'float' : ''} ${c.is_partner ? 'partner' : ''}" data-act="mon-tap" data-id="${c.id}" data-zone="${ZONE_OF(k)}" data-fam="${c.family_id}" data-var="${c.stage >= 4 ? esc(c.variant_id || '') : ''}" data-k="${STAGE_SCALE[c.stage] || 1}" aria-label="${esc(i.name)}${c.is_partner ? '，夥伴' : ''}，點一下跟牠打招呼" style="left:${cq(x)};top:${cq(y)};height:${cq(300 * depth(y) * (STAGE_SCALE[c.stage] || 1))};z-index:${Math.round(y)}" data-x="${x}" data-y="${y}"><i class="hshadow"></i><span class="hbody">${img}</span></button>`;
  }).join('');
  const water = `<svg class="water" viewBox="0 0 1122 1402" preserveAspectRatio="none" aria-hidden="true">
    <path class="fall" d="M205 250 L210 300 M228 248 L232 302 M252 300 L258 352 M272 300 L276 356 M240 346 L246 392"/>
    <path class="flow" d="M262 402 C300 418 342 440 384 464"/>
    <path class="flow f2" d="M282 432 C318 450 352 468 384 486"/>
    <path class="flow" d="M614 586 C662 590 722 598 772 616 S882 660 962 690 S1062 718 1122 742"/>
    <path class="flow f2" d="M640 604 C690 610 740 618 786 636 S892 676 970 702 S1066 734 1122 758"/>
  </svg>`;
  // 葉子只從樹上落下，飄一小段落到地上
  const petals = [[110, 200, 0], [250, 150, 5.5], [330, 235, 11], [1060, 130, 8]].map(([x, y, d], k) =>
    `<i class="petal" style="left:${cq(x)};top:${cq(y)};animation-delay:${d}s;animation-duration:${9 + k}s"><b style="animation-delay:${d}s"></b></i>`).join('');
  return `<div class="scene home" style="background-image:url(img/home-scene.jpg)" role="group" aria-label="念獸的家">
    ${swayLayerOf('img/home-scene.jpg', 0, 0, 400, 250, 'tree')}${swayLayerOf('img/home-scene.jpg', 360, 55, 220, 160, 'tree slow')}${swayLayerOf('img/home-scene.jpg', 960, 0, 162, 140, 'tree slow')}
    ${water}<i class="lamp" style="left:${cq(676)};top:${cq(200)};animation-delay:.5s"></i>${petals}${items}
    <button class="raisinbtn" data-act="raisin" aria-label="葡萄乾點心，還有 ${S.raisins || 0} 顆">${RAISIN}<span>葡萄乾</span><b>${S.raisins || 0}</b></button>
    <button class="bagbtn" data-act="bag" aria-label="打開背包，看全部念獸和還沒孵的蛋"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 8h12l1 12H5z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/><path d="M9 13h6"/></svg>背包${bagN ? `<b>${bagN}</b>` : ''}${eggN ? `<span class="bagegg"><img src="img/egg.png" alt="">${eggN}</span>` : ''}</button>
  </div>`;
}
function swayLayerOf(img, x, y, w, h, cls) {
  return `<div class="sway ${cls}" aria-hidden="true" style="background-image:url(${img});left:${cq(x)};top:${cq(y)};width:${cq(w)};height:${cq(h)};background-position:${cq(-x)} ${cq(-y)}"></div>`;
}
let wanderTimers = [];
function startWander() {
  wanderTimers.forEach(clearTimeout); wanderTimers = [];
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  document.querySelectorAll('.scene.home .hmon').forEach((el, k) => {
    const step = () => {
      if (!el.isConnected) return;
      if (el.dataset.busy || (+el.dataset.stay || 0) > Date.now()) { wanderTimers.push(setTimeout(step, 3000)); return; }
      if (el.classList.contains('partner') && Math.random() < .5) { wanderTimers.push(setTimeout(step, 4000 + Math.random() * 4000)); return; }
      const z = HOME_ZONES[+el.dataset.zone];
      const [nx, ny] = el.classList.contains('partner') ? [440 + Math.random() * 240, 1040 + Math.random() * 140] : randIn(z);
      const ox = +el.dataset.x, oy = +el.dataset.y; const dist = Math.hypot(nx - ox, ny - oy);
      const dur = Math.max(1.5, dist / (55 * famOf(el.dataset.fam).speed * depth(ny)));
      el.style.transition = `left ${dur}s linear, top ${dur}s linear, height ${dur}s linear`;
      el.classList.toggle('flip', nx < ox); el.classList.add('walk');
      el.style.left = cq(nx); el.style.top = cq(ny); el.style.height = cq(300 * depth(ny) * +el.dataset.k); el.style.zIndex = Math.round(ny);
      el.dataset.x = nx; el.dataset.y = ny;
      wanderTimers.push(setTimeout(() => {
        el.classList.remove('walk');
        if (Math.random() < .35 && !el.dataset.busy) signature(el);
        wanderTimers.push(setTimeout(step, 6500 + Math.random() * 5000));
      }, dur * 1000));
    };
    wanderTimers.push(setTimeout(step, 1500 + k * 900 + Math.random() * 2000));
    if (el.dataset.var && VFX[el.dataset.var]) {
      const fx = () => { if (!el.isConnected) return; emitVfx(el); wanderTimers.push(setTimeout(fx, 3500 + Math.random() * 3000)); };
      wanderTimers.push(setTimeout(fx, 800 + k * 500));
    }
  });
}
function emitVfx(el, n = 3) {
  const v = VFX[el.dataset.var]; if (!v) return;
  for (let k = 0; k < n; k++) {
    const sp = document.createElement('span'); sp.className = 'vfx'; sp.textContent = v[0];
    if (v[1]) sp.style.color = v[1];
    sp.style.left = (20 + Math.random() * 60) + '%'; sp.style.top = (5 + Math.random() * 40) + '%';
    sp.style.animationDelay = (k * .35) + 's'; sp.style.setProperty('--dx', (Math.random() * 40 - 20) + 'px');
    el.appendChild(sp); setTimeout(() => sp.remove(), 2600 + k * 350);
  }
}
function monTap(el) {
  if (el.classList.contains('happy')) { monSheet(el.dataset.id); return; }
  el.classList.add('happy'); SFX.tap();
  const pool = famOf(el.dataset.fam).say.concat(SAYS.slice(0, 2));
  const say = document.createElement('span'); say.className = 'say'; say.textContent = pool[Math.floor(Math.random() * pool.length)];
  if (el.dataset.var) emitVfx(el, 4);
  const heart = document.createElement('span'); heart.className = 'heart'; heart.textContent = '♡';
  el.append(say, heart);
  if (navigator.vibrate) navigator.vibrate(15);
  setTimeout(() => { el.classList.remove('happy'); say.remove(); heart.remove(); }, 2200);
}
function eggBagHTML() {
  const bk = S.eggs.filter(e => e.status === 'basket'), inc = S.eggs.filter(e => e.status === 'incubating');
  const gold = bk.filter(e => e.golden).length;
  return `<div class="eggbag">
    <div class="eggbag-h"><b>還沒孵的蛋</b><span class="eggbag-n">${bk.length} 顆</span></div>
    ${bk.length ? `<div class="eggrow">${bk.map(e => `<img src="img/egg.png" alt="" class="${e.golden ? 'gold' : ''}">`).join('')}</div>
      <div class="hint" style="font-size:16px">${gold ? `其中 ${gold} 顆是金蛋。` : ''}到下面的「孵蛋的大巢」點一個空的巢，就能放一顆進去。</div>
      <button class="btn block" data-bag="nest">去大巢放蛋</button>`
      : `<div class="hint" style="font-size:16px">現在沒有蛋。完成任務、或累積練習天數，就會拿到新的蛋。</div>`}
    ${inc.length ? `<div class="hint" style="font-size:16px">正在巢裡孵的：${inc.length} 顆</div>` : ''}
  </div>`;
}
function bagSheet() {
  const all = [...S.creatures].sort((a, b) => (b.is_partner - a.is_partner) || (b.shown - a.shown) || String(a.hatched_at).localeCompare(String(b.hatched_at)));
  const homeN = all.filter(c => c.shown !== false).length;
  const o = document.createElement('div'); o.className = 'sheet-wrap'; o.id = 'sheet';
  o.innerHTML = `<div class="sheet bag" role="dialog" aria-modal="true" aria-labelledby="sheet-h"><h3 id="sheet-h">我的背包</h3>
    ${eggBagHTML()}
    <div class="lab" style="align-self:flex-start;font-size:17px">念獸</div>
    <div class="hint" style="font-size:16px">家裡住了 ${homeN}／8 隻。點念獸看牠的樣子。</div>
    <div class="baggrid">${all.map(c => { const i = creatureInfo(c); const home = c.shown !== false;
      return `<div class="bagcell ${home ? 'home' : ''}"><button class="bagpic" data-bag="see" data-id="${c.id}" aria-label="看${esc(i.name)}">${creatureImg(c, 84)}</button><b>${c.favorite ? '<span style="color:#d0607a">♥</span> ' : ''}${c.locked && S.alumni ? '🔒 ' : ''}${esc(i.name)}</b>
        <small>${i.nick ? esc(i.species) + ' · ' : ''}${c.is_partner ? '夥伴' : i.next ? esc(famPractice(c.family_id)) + '再 ' + i.next.left + ' 分' : '最終型態'}</small>
        ${c.is_partner ? '<span class="bagtag">在家裡</span>' : `<button class="bagtoggle" data-bag="${home ? 'out' : 'in'}" data-id="${c.id}">${home ? '收進背包' : '放到家裡'}</button>`}</div>`; }).join('')}</div>
    <div class="hint">做哪一種練習，就養哪一個家族的念獸。住在家裡或背包都一樣會長大。</div>
    <button class="btn soft block" data-sheet="close">關閉</button></div>`;
  document.body.appendChild(o);
  o.querySelector('[data-sheet=close]').focus({ preventScroll: true }); o.querySelector('.sheet').scrollTop = 0;
  o.addEventListener('click', async ev => {
    if (ev.target.closest('[data-bag=nest]')) { o.remove(); document.getElementById('nest-h')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    const t = ev.target.closest('[data-bag]');
    if (t && t.dataset.bag === 'see') { o.remove(); monSheet(t.dataset.id); return; }
    if (t) { t.disabled = true; const { error } = await sb.rpc('set_shown', { p_creature: t.dataset.id, p_shown: t.dataset.bag === 'in' });
      if (error) { toast(niceErr(error)); t.disabled = false; return; }
      const c = S.creatures.find(x => x.id === t.dataset.id); c.shown = t.dataset.bag === 'in'; o.remove(); bagSheet(); return; }
    if (ev.target === o || ev.target.closest('[data-sheet=close]')) { o.remove(); render(); }
  });
}
function canRelease(c) {
  return !!S.alumni && c.stage >= 4 && !c.favorite && !c.is_partner && !c.locked;
}
function monSheet(id) {
  const c = S.creatures.find(x => x.id === id); if (!c) return;
  const i = creatureInfo(c); const v = c.stage >= 4 && S.variants[c.variant_id];
  const o = document.createElement('div'); o.className = 'sheet-wrap'; o.id = 'sheet';
  o.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-h">
    <button class="favbtn ${c.favorite ? 'on' : ''}" data-m="fav" aria-pressed="${!!c.favorite}" aria-label="${c.favorite ? '取消最愛' : '設為最愛'}">${c.favorite ? '♥' : '♡'}<span>${c.favorite ? '最愛' : '加入最愛'}</span></button>
    ${S.alumni ? `<button class="lockbtn ${c.locked ? 'on' : ''}" data-m="lock" aria-pressed="${!!c.locked}" aria-label="${c.locked ? '解鎖' : '鎖起來'}">${c.locked ? '🔒' : '🔓'}<span>${c.locked ? '已鎖' : '鎖起來'}</span></button>` : ''}
    <div class="mon-big">${creatureImg(c, 200, { bare: true })}</div>
    <div class="namerow" id="namerow"><h3 id="sheet-h">${esc(i.name)}</h3><button class="link" data-m="rename" style="font-size:15px">${i.nick ? '改名字' : '取名字'}</button></div>
    <div class="hint" style="font-size:16px">${i.nick ? esc(i.species) + ' · ' : ''}${esc(i.fam.name_zh)}家族${c.is_partner ? ' · 我的夥伴' : ''}</div>
    ${c.stage < 4 && stageOf(c) && stageOf(c).story ? `<p style="font-size:16px;text-align:left;line-height:1.7">${esc(stageOf(c).story)}</p>${stageOf(c).try_text ? `<p style="font-size:16px;text-align:left"><b>試試看：</b>${esc(stageOf(c).try_text)}</p>` : ''}` : ''}
    ${i.next ? `<div class="bar" style="height:14px"><i style="width:${i.next.pct}%"></i></div><p>再做 <b>${i.next.left} 分鐘${esc(famPractice(c.family_id))}</b>就會長大。</p>` : v ? `<p style="font-size:16px;text-align:left">${esc(v.story)}</p><p style="font-size:16px;text-align:left"><b>試試看：</b>${esc(v.try_text)}</p>` : ''}
    ${S.alumni && (c.favorite || c.locked) ? `<div class="hint" style="font-size:14px">${c.locked ? '🔒 鎖起來' : '♥ 最愛'}的念獸不會被放回森林。</div>` : ''}
    <button class="btn block" data-m="breathe">跟${esc(i.name)}一起呼吸（1 分鐘）</button>
    ${c.is_partner ? '' : `<button class="btn soft block" data-m="partner">請牠當我的夥伴</button>`}
    ${canRelease(c) ? `<button class="btn soft block" data-m="release">放回老樹下的森林</button>` : ''}
    <button class="btn soft block" data-sheet="close">知道了</button></div>`;
  document.body.appendChild(o);
  o.querySelector('[data-sheet=close]').focus();
  const reopen = () => { o.remove(); monSheet(id); };
  o.addEventListener('click', async ev => {
    const m = ev.target.closest('[data-m]')?.dataset.m;
    if (m === 'breathe') { o.remove(); breatheWith(id); return; }
    if (m === 'release') {
      const b = o.querySelector('[data-m=release]');
      b.outerHTML = `<form class="relform" data-rel style="width:100%"><div class="relwarn"><b>放回去之後，就不能再收回來了。</b><span>${esc(i.name)}會搬到老樹下的森林，所有校友都看得到牠。圖鑑裡還是會留著牠的紀錄。</span></div>
        <div class="hint" style="font-size:16px;text-align:left;margin-top:8px">想留一句話給其他校友嗎？（可以不寫）</div>
        <input class="input" name="m" maxlength="60" placeholder="例如：這隻陪我度過很累的一週，送給也很累的你" style="font-size:18px;margin:8px 0">
        <button class="btn block">確定，放回森林</button><button type="button" class="btn soft block" data-relno style="margin-top:6px">再想想</button></form>`;
      o.querySelector('[data-relno]').addEventListener('click', reopen);
      const f = o.querySelector('[data-rel]'); f.m.focus();
      f.addEventListener('submit', async e2 => { e2.preventDefault(); f.querySelector('button').disabled = true;
        const { error } = await sb.rpc('release_to_forest', { p_creature: id, p_message: f.m.value.trim() || null });
        if (error) { f.querySelector('button').disabled = false; return toast(niceErr(error)); }
        S.creatures = S.creatures.filter(x => x.id !== id); o.remove(); toast(i.name + ' 搬到老樹下的森林了'); go('#/forest'); });
      return;
    }
    if (m === 'partner') { const { error } = await sb.rpc('set_partner', { p_creature: id }); if (error) return toast(niceErr(error)); S.creatures.forEach(x => x.is_partner = x.id === id); c.shown = true; o.remove(); toast(i.name + ' 成為你的夥伴'); render(); return; }
    if (m === 'lock') { const { error } = await sb.rpc('set_creature_lock', { p_creature: id, p_locked: !c.locked }); if (error) return toast(niceErr(error)); c.locked = !c.locked; toast(c.locked ? '🔒 鎖起來了，不會被放回森林' : '解鎖了'); reopen(); return; }
    if (m === 'fav') { const { error } = await sb.rpc('set_favorite', { p_creature: id, p_fav: !c.favorite }); if (error) return toast(niceErr(error)); c.favorite = !c.favorite; toast(c.favorite ? '♥ 加入最愛' : '取消最愛'); reopen(); return; }
    if (m === 'rename') {
      const row = o.querySelector('#namerow');
      row.innerHTML = `<form class="row" data-m-form style="width:100%;gap:8px"><input class="input" name="n" maxlength="12" value="${esc(c.nickname || '')}" placeholder="${esc(i.species)}" aria-label="念獸的名字" style="font-size:18px"><button class="btn" style="flex:none">好</button></form>`;
      const f = row.querySelector('form'); f.querySelector('input').focus();
      f.addEventListener('submit', async e2 => { e2.preventDefault(); const n = f.n.value.trim();
        const { data, error } = await sb.rpc('name_creature', { p_creature: id, p_name: n }); if (error) return toast(niceErr(error));
        c.nickname = data; toast(data ? '你好，' + data + '！' : '名字清掉了'); reopen(); });
      return;
    }
    if (ev.target === o || ev.target.closest('[data-sheet=close]')) { o.remove(); render(); }
  });
}
// ---------- family signature moves (每個家族的招牌動作) ----------
const SIG = {
  shishi: { say: '靜坐中…', ms: 6000, fx: '<i class="aura"></i>' + '<i class="orb-s"></i>'.repeat(5) },
  huhu: { say: '呼～～～', ms: 5000, fx: '<i class="gust"></i><i class="gust g2"></i><i class="gust g3"></i>' },
  guangguang: { say: '從頭頂…到腳底', ms: 5000, fx: '<i class="scan"></i><i class="aura soft"></i>' },
  liuliu: { say: '伸～展～', ms: 5000, fx: '' },
  gengen: { say: '一步、一步', ms: 5000, fx: '<i class="dust"></i><i class="dust d2"></i><i class="sprout"></i>' },
  chacha: { say: '慢慢品嚐～', ms: 5000, fx: '<i class="steam"></i><i class="steam s2"></i><i class="steam s3"></i>' },
  shuishui: { say: '像水一樣', ms: 5000, fx: '<i class="rip"></i><i class="rip r2"></i><i class="rip r3"></i>' }
};
function signature(el) {
  const f = SIG[el.dataset.fam]; if (!f || el.classList.contains('sig')) return;
  el.dataset.busy = '1'; el.classList.add('sig', 'sig-' + el.dataset.fam);
  const fx = document.createElement('span'); fx.className = 'sigfx'; fx.innerHTML = f.fx; el.appendChild(fx);
  bubble(el, f.say);
  setTimeout(() => { el.classList.remove('sig', 'sig-' + el.dataset.fam); fx.remove(); delete el.dataset.busy; }, f.ms);
}

// ---------- touching creatures: tap, stroke (摸摸), long-press to pick up (抓起來) ----------
const sceneXY = (scene, e) => { const r = scene.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * SCENE_W, (e.clientY - r.top) / r.width * SCENE_W]; };
function bubble(el, text, cls = '') {
  el.querySelectorAll('.say').forEach(x => x.remove());
  const say = document.createElement('span'); say.className = 'say ' + cls; say.textContent = text; el.appendChild(say);
  clearTimeout(el._sayT); el._sayT = setTimeout(() => say.remove(), 2000);
}
function sparkle(el, n = 3, ch = '✦') {
  for (let k = 0; k < n; k++) { const sp = document.createElement('span'); sp.className = 'spark'; sp.textContent = ch;
    sp.style.left = (15 + Math.random() * 70) + '%'; sp.style.top = (10 + Math.random() * 50) + '%'; sp.style.animationDelay = (k * .12) + 's';
    el.appendChild(sp); setTimeout(() => sp.remove(), 1400); }
}
document.addEventListener('pointerdown', e => {
  const el = e.target.closest('.scene.home .hmon'); if (!el) return;
  e.preventDefault();
  const scene = el.closest('.scene'); const st = { x: e.clientX, y: e.clientY, t: performance.now(), mode: null, dist: 0, lx: e.clientX, ly: e.clientY, lt: performance.now() };
  el.dataset.busy = '1'; el.classList.remove('walk');
  const cs = getComputedStyle(el); el.style.transition = 'none'; el.style.left = cs.left; el.style.top = cs.top; el.style.height = cs.height;
  const hold = setTimeout(() => {
    if (st.mode || st.dist > 10) return; st.mode = 'hold'; el.classList.add('held'); SFX.pick(); el.style.zIndex = 5000;
    bubble(el, '哇！'); if (navigator.vibrate) navigator.vibrate(20);
  }, 450);
  const move = ev => {
    const dx = ev.clientX - st.lx, dy = ev.clientY - st.ly, dt = Math.max(1, performance.now() - st.lt);
    st.dist += Math.hypot(dx, dy); st.lx = ev.clientX; st.ly = ev.clientY; st.lt = performance.now();
    if (st.mode === 'hold') {
      const [sx, sy] = sceneXY(scene, ev); el.style.left = cq(sx); el.style.top = cq(sy + 60);
      return;
    }
    if (!st.mode && st.dist > 10) { st.mode = 'pet'; clearTimeout(hold); }
    if (st.mode === 'pet') {
      const speed = Math.hypot(dx, dy) / dt;
      if (speed > 1.1) { if (!el.classList.contains('tickle')) { el.classList.remove('purr'); el.classList.add('tickle'); SFX.tickle(); bubble(el, famOf(el.dataset.fam).tickle); } }
      else if (!el.classList.contains('purr')) { el.classList.remove('tickle'); el.classList.add('purr'); SFX.purr(); bubble(el, famOf(el.dataset.fam).purr); }
      if (Math.random() < .08) sparkle(el, 1, el.classList.contains('purr') ? '✦' : '!');
    }
  };
  const up = ev => {
    clearTimeout(hold); document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', up);
    if (st.mode === 'hold') {
      let [sx, sy] = sceneXY(scene, ev); sy = Math.min(1240, Math.max(290, sy + 60)); sx = Math.min(1060, Math.max(60, sx));
      el.classList.remove('held'); el.classList.add('land'); SFX.land();
      el.style.left = cq(sx); el.style.top = cq(sy); el.style.height = cq(300 * depth(sy) * +el.dataset.k); el.style.zIndex = Math.round(sy);
      el.dataset.x = sx; el.dataset.y = sy; el.dataset.stay = Date.now() + 25000;
      setTimeout(() => { el.classList.remove('land'); bubble(el, '這裡不錯！'); }, 450);
    } else if (st.mode === 'pet') {
      const liked = el.classList.contains('purr');
      el.classList.remove('purr', 'tickle');
      if (liked) { sparkle(el, 4, '♡'); if (el.dataset.var) emitVfx(el, 5); bubble(el, '謝謝你～'); }
    } else {
      monTap(el);
    }
    setTimeout(() => { delete el.dataset.busy; }, 1500);
  };
  document.addEventListener('pointermove', move); document.addEventListener('pointerup', up); document.addEventListener('pointercancel', up);
});
document.addEventListener('keydown', e => { const el = e.target.closest && e.target.closest('.scene.home .hmon'); if (el && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); monSheet(el.dataset.id); } });

// ---------- 一起呼吸 ----------
function preCheckSheet() {
  const o = document.createElement('div'); o.className = 'sheet-wrap'; o.id = 'sheet';
  o.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-h"><h3 id="sheet-h">開始之前</h3>
    <p style="font-size:17px;margin:0">先停一下，感覺現在的身體和心。<br>不用改變什麼，只是看見。</p>
    ${stateRow('pre', null)}
    <button class="link" data-pre="skip" style="font-size:16px">跳過，直接開始</button></div>`;
  document.body.appendChild(o);
  const go2 = v => { T.pre = v || null; saveT(); o.remove(); const sb2 = document.querySelector('[data-act=start]'); if (sb2) { sb2.dataset.checked = '1'; sb2.click(); } };
  o.addEventListener('click', ev => { const b2 = ev.target.closest('[data-act=pre]'); if (b2) { b2.classList.add('on'); setTimeout(() => go2(+b2.dataset.v), 250); return; }
    if (ev.target.closest('[data-pre=skip]')) go2(null); else if (ev.target === o) o.remove(); });
}
function breatheWith(id) {
  const c = S.creatures.find(x => x.id === id); if (!c) return;
  const i = creatureInfo(c); const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const o = document.createElement('div'); o.className = 'breathe-wrap'; o.id = 'sheet';
  o.innerHTML = `<div class="breathe" role="dialog" aria-modal="true" aria-label="和${esc(i.name)}一起呼吸">
    <div class="b-top"><span id="b-count">第 1 次 / 共 6 次</span><span style="display:flex;gap:16px">${VOICE.ok ? `<button class="link" data-b="voice" style="color:#fff">${VOICE.on() ? '語音：開' : '語音：關'}</button>` : ''}<button class="link" data-b="stop" style="color:#fff">結束</button></span></div>
    <div class="b-stage"><div class="b-halo"></div><div class="b-mon" id="b-mon">${creatureImg(c, 220, { full: true, bare: true })}</div></div>
    <div class="b-word" id="b-word" aria-live="polite">準備好了嗎？</div>
    <div class="b-sub" id="b-sub">跟著${esc(i.name)}，肚子鼓起來，再慢慢放鬆。</div>
    <div class="b-end" id="b-end"></div></div>`;
  document.body.appendChild(o);
  const word = o.querySelector('#b-word'), mon = o.querySelector('.b-stage'), cnt = o.querySelector('#b-count');
  let n = 0, timers = [], stopped = false; const IN = 4000, OUT = 6000, TOTAL = 6; const t0 = Date.now();
  const later = (f, ms) => timers.push(setTimeout(f, ms));
  const cycle = () => {
    if (stopped) return;
    if (n >= TOTAL) return finish();
    n++; cnt.textContent = `第 ${n} 次 / 共 ${TOTAL} 次`;
    word.textContent = '吸…'; mon.className = 'b-stage in'; SFX.inhale(); if (n <= 2 && !VOICE.busy()) VOICE.say('吸氣');
    if (n === 4 && !VOICE.busy()) VOICE.say('很好，就這樣，跟著自己的節奏。');
    later(() => { if (stopped) return; word.textContent = '吐…'; mon.className = 'b-stage out'; SFX.exhale(); if (n <= 2 && !VOICE.busy()) VOICE.say('吐氣'); }, IN);
    later(cycle, IN + OUT);
  };
  const finish = () => {
    stopped = true; timers.forEach(clearTimeout);
    const mins = Math.max(1, Math.round((Date.now() - t0) / 60000));
    mon.className = 'b-stage happy'; word.textContent = '謝謝你陪我呼吸'; SFX.space(); VOICE.stop(); VOICE.say(['謝謝你陪我呼吸。', '感覺一下，現在的身體。']);
    o.querySelector('#b-sub').textContent = `${i.name}覺得好放鬆。`;
    o.querySelector('#b-end').innerHTML = `<button class="btn white block" data-b="log">記錄成 ${mins} 分鐘的呼吸空間</button><button class="btn ghost block" data-b="close">不用記錄</button>`;
    o.querySelector('#b-end').dataset.min = mins;
  };
  unlockAudio(); SFX.space();
  VOICE.say([`跟著${i.name}，一起呼吸。`, '吸氣的時候，肚子輕輕鼓起來；吐氣的時候，慢慢放鬆。'], () => later(cycle, 600));
  if (!VOICE.on()) {} 
  o.addEventListener('click', ev => {
    const a = ev.target.closest('[data-b]')?.dataset.b; if (!a) return;
    if (a === 'voice') { const nv = VOICE.on() ? 0 : 1; store.set('spaceVoice', nv); ev.target.textContent = nv ? '語音：開' : '語音：關'; if (!nv) VOICE.stop(); return; }
    if (a !== 'log' && a !== 'close') VOICE.stop();
    if (a === 'close') VOICE.stop();
    if (a === 'stop') { if (n < 2) { stopped = true; timers.forEach(clearTimeout); o.remove(); } else finish(); }
    if (a === 'close') o.remove();
    if (a === 'log') { const m = +o.querySelector('#b-end').dataset.min; o.remove();
      D = { type: 'breath', custom: '', planned: null, timedSec: m * 60, min: m, note: '和' + i.name + '一起呼吸', vis: 'class' }; store.set('pending', D); go('#/done'); }
  });
}

// ---------- shared bits for batch 2 ----------
const STICKERS = ['陪伴', '加油', '抱抱', '感恩'];
const WS = {
  pleasant: { title: '愉悅事件紀錄', q: ['發生了什麼事？', '當下有察覺到愉悅的感受嗎？', '身體有什麼感覺？', '當時有什麼情緒和念頭？', '現在寫下來時，有什麼念頭？'] },
  unpleasant: { title: '不愉快事件紀錄', q: ['發生了什麼事？', '當下有察覺到不愉快的感受嗎？', '身體有什麼感覺？', '當時有什麼情緒和念頭？', '現在寫下來時，有什麼念頭？'] },
  communication: { title: '困難溝通紀錄', q: ['和誰？發生了什麼事？', '你真正想要的是什麼？', '對方想要的可能是什麼？', '實際發生了什麼？', '當時和現在，你的感受是什麼？'] },
  nourishing: { title: '滋養與消耗', q: ['一天裡，哪些事滋養你？', '哪些事消耗你？', '這週想調整的一件事'] },
  plan: { title: '課後練習計畫', q: ['我的正式練習（做什麼、多久、什麼時候）', '我的非正式練習', '練不下去的時候，我會…'] },
  eightweek: { title: '八週心得', q: ['這八週，是否合乎你的期待？', '這八週對你有沒有幫助？哪些地方？', '你想給我們什麼建議？'], consent: true },
  reflection: { title: '本週反思', q: [] }
};
const wsShareLine = a => { const sh = a && a.share; if (!sh) return '';
  return sh.ok ? `可以放到網站／FB／IG・署名：${sh.name === 'alias' ? '化名「' + esc(sh.alias || '') + '」' : '本名'}` : '不同意放到網站／FB／IG'; };
const twDate = iso => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Taipei' });
function dayLabel(d) {
  const t = todayTW(); const y = new Date(new Date(t).getTime() - 864e5).toISOString().slice(0, 10);
  const [, m, dd] = d.split('-').map(Number); const wd = '日一二三四五六'[new Date(d + 'T00:00:00Z').getUTCDay()];
  return (d === t ? '今天 · ' : d === y ? '昨天 · ' : '') + `${m}月${dd}日 週${wd}`;
}
function ago(iso) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return '剛剛'; if (s < 3600) return Math.floor(s / 60) + ' 分鐘前'; if (s < 86400) return Math.floor(s / 3600) + ' 小時前';
  return dayLabel(twDate(iso)).replace(/^.* · /, '');
}
function weekStart(d) { const x = new Date(d + 'T00:00:00Z'); const k = (x.getUTCDay() + 6) % 7; return new Date(x.getTime() - k * 864e5).toISOString().slice(0, 10); }
const addDays = (d, n) => new Date(new Date(d + 'T00:00:00Z').getTime() + n * 864e5).toISOString().slice(0, 10);
function hint(key, html) {
  if (store.get('hint.' + key, null)) return '';
  return `<div class="card hintcard" style="background:var(--mist);border:0;display:flex;gap:10px;align-items:flex-start"><div style="flex:1;font-size:14px;line-height:1.6;color:var(--ink2)">${html}</div><button class="link" data-act="hint-x" data-k="${key}" aria-label="知道了" style="min-height:32px;text-decoration:none;font-size:13px">知道了</button></div>`;
}
const qs = () => new URLSearchParams((location.hash.split('?')[1]) || '');
const memberName = {};

// ---------- course ----------
const lines = t => String(t || '').split(/\n+/).map(x => x.trim()).filter(Boolean);
function classInfoCard(k, open) {
  const flow = lines(k.flow);
  return `<details class="card cinfo" ${open ? 'open' : ''}><summary><b>📍 ${k.kind === 'workshop' ? '工作坊資訊' : '課程資訊'}</b><span class="hint">時間、地點、注意事項</span></summary>
    ${k.intro ? `<p class="cintro">${esc(k.intro)}</p>` : ''}
    <div class="cinforows">
      ${k.schedule ? `<div><span>時間</span><b>${esc(k.schedule)}</b></div>` : ''}
      ${k.starts_on ? `<div><span>日期</span><b>${esc(k.starts_on)}${k.kind !== 'workshop' && k.ends_on ? ' 到 ' + esc(k.ends_on) : ''}</b></div>` : ''}
      ${k.location ? `<div><span>地點</span><b>${esc(k.location)}</b></div>` : ''}
    </div>
    ${teacherStrip()}
    ${flow.length ? `<div class="cflow"><b>流程</b><ol>${flow.map(x => `<li>${esc(x)}</li>`).join('')}</ol></div>` : ''}
    ${k.notes ? `<div class="relwarn"><b>參加前請注意</b><span>${esc(k.notes)}</span></div>` : ''}
    ${k.info_link ? `<a class="btn soft block" href="${esc(k.info_link)}" target="_blank" rel="noopener">看官網的完整介紹 ›</a>` : ''}
  </details>`;
}
function workshopPage(k) {
  const after = k.starts_on && todayTW() >= k.starts_on;
  const kp = lines(k.key_points), hw = lines(k.homework);
  const keyCard = `<div class="card"><b style="font-size:17px">✨ 課堂重點</b>${kp.length ? `<ul class="wlist">${kp.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : `<div class="hint" style="font-size:15px;margin-top:6px">${after ? '老師正在整理這次的重點，過幾天再回來看看。' : '工作坊結束後，老師會在這裡整理重點。'}</div>`}</div>`;
  const hwCard = `<div class="card"><b style="font-size:17px">🏠 回家練習</b>${hw.length ? `<ul class="wlist">${hw.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : `<div class="hint" style="font-size:15px;margin-top:6px">${after ? '老師會在這裡放接下來可以做的練習。' : '工作坊結束後，這裡會有回家可以做的練習。'}</div>`}
    <div class="hint" style="font-size:15px;margin-top:6px">工作坊後 30 天，都可以在 App 裡練習、和同學分享、問老師問題。</div>
    <a class="btn block" href="#/today" style="margin-top:10px">開始練習</a></div>`;
  return `<div class="band"><h1>${esc(k.name)}</h1><div class="sub">${after ? '謝謝你來參加。把這份覺察，帶回日常生活。' : '期待和你見面。'}</div></div>
  <div class="sec">${audioEntry()}${after ? keyCard + hwCard + classInfoCard(k, false) : classInfoCard(k, true) + keyCard + hwCard}<div style="height:8px"></div></div>`;
}
// ---------- 報名課程：自動讀官網「最新開課」 ----------
let UPC = null;
async function loadUpcoming() {
  if (UPC && Date.now() - UPC.at < 10 * 60 * 1000) return UPC.items;
  try { const r = await fetch(APP_CONFIG.url + '/functions/v1/upcoming'); const j = await r.json(); UPC = { at: Date.now(), items: Array.isArray(j.items) ? j.items : [] }; }
  catch { UPC = { at: Date.now() - 9 * 60 * 1000, items: (UPC && UPC.items) || [] }; }
  return UPC.items;
}
const courseTabs = v => isSolo() || !S.klass ? '' : `<div class="segtabs" style="grid-template-columns:1fr 1fr;margin-top:10px"><a href="#/course" class="${v ? '' : 'on'}">我的課程</a><a href="#/course?v=signup" class="${v ? 'on' : ''}">報名課程</a></div>`;
async function signupView() {
  const all = await loadUpcoming(); const t = todayTW();
  const items = all.filter(x => !x.date || x.date >= t);
  const card = x => `<article class="card upc ${x.full ? 'full' : ''}">
      ${x.img ? `<a href="${esc(x.link)}" target="_blank" rel="noopener" class="upcimg"><img src="${esc(x.img)}" alt="" loading="lazy"></a>` : ''}
      <div class="upcbody"><div class="row" style="gap:6px"><span class="badge ${x.kind === 'mbsr8' ? '' : 'done'}">${x.kind === 'mbsr8' ? '八週課程' : '工作坊'}</span>${x.full ? '<span class="badge fullb" style="margin:0">已額滿</span>' : ''}</div>
        <b class="upct">${esc(x.title)}</b>
        <div class="upcrow"><span>時間</span><p>${esc(x.when).replace(/\n/g, '<br>')}</p></div>
        ${x.where ? `<div class="upcrow"><span>地點</span><p>${esc(x.where)}</p></div>` : ''}
        <a class="btn ${x.full ? 'soft' : ''} block" href="${esc(x.link)}" target="_blank" rel="noopener">${x.full ? '看介紹（已額滿）' : '看介紹、報名 ›'}</a></div></article>`;
  return `<div class="band"><h1>課程</h1><div class="sub">正念空間接下來的課程和工作坊</div>${courseTabs(1)}</div>
  <div class="sec">
    ${audioEntry()}
    ${items.length ? items.map(card).join('') : '<div class="empty">目前沒有開放報名的課程。可以到官網或 LINE 看看最新消息。</div>'}
    <a class="btn soft block" href="${UPCOMING_LINK}" target="_blank" rel="noopener">到官網看所有課程 ›</a>
    <div class="hint" style="font-size:14px;text-align:center">課程資訊會自動和官網同步。報名在官網完成。</div>
    <div style="height:8px"></div></div>`;
}
// ---------- 今天的正念小卡：一天抽一張（文字來自官網「正念小卡」） ----------
const KZ = '喬．卡巴金博士《當下，繁花盛開》';
const WL = 'Wendy Lu';
const CARDS = [
  {"t": "", "b": "願意擁抱現狀且與之並存，\n即是禪修的核心。", "by": "喬．卡巴金博士《當下，繁花盛開》 P.54", "cr": "gengen/final-earth.png"},
  {"t": "", "b": "有一種「迷失」\n叫做「與自己失聯」。", "by": "Wendy Lu", "cr": "shishi/final-grape.png"},
  {"t": "身體掃描", "b": "練習讓自己將\n此時此刻充分滲入自己，\n練習確確實實去\n感受此刻。", "by": "Wendy Lu", "cr": "gengen/final-sole.png"},
  {"t": "我們常常", "b": "我們常常尋覓一個空間，\n是如此的美好與快樂。\n我們常常陷入已發生的過去，\n未發生的未來。\n我們常常忘記自己身在何處。", "by": "Wendy Lu", "cr": "shishi/final-hug.png"},
  {"t": "正念是什麼？", "b": "我們經常不知不覺地在作夢，\n知覺這種不知不覺，\n就是正念。", "by": "Wendy Lu", "cr": "huhu/final-moon.png"},
  {"t": "當下", "b": "是唯一可以活著、感受、\n成長和改變的時刻。", "by": "喬．卡巴金博士《當下，繁花盛開》 P.24", "cr": "shishi/final-lake.png"},
  {"t": "", "b": "因為正念，\n我們與自己產生聯繫。", "by": "喬．卡巴金博士《當下，繁花盛開》 P.30", "cr": "guangguang/final-candle.png"},
  {"t": "", "b": "正念是個簡單的概念，\n其力量來自修習和應用。", "by": "喬．卡巴金博士《當下，繁花盛開》 P.31", "cr": "gengen/final-balance.png"},
  {"t": "", "b": "我們的恐懼和不安\n來自不知不覺的慣性反射行為，\n也就是我們所謂的\n自動導航。", "by": "Wendy Lu", "cr": "liuliu/final-storm.png"},
  {"t": "", "b": "我是這樣看待正念的：\n它僅僅是一種自覺的\n生活藝術。", "by": "喬．卡巴金博士《當下，繁花盛開》 P.32", "cr": "shuishui/final-brush.png"},
  {"t": "正念是覺悟", "b": "讓我們可以更清楚地看到\n自己生活中的失聯\n或不願注視的地方。", "by": "Wendy Lu", "cr": "guangguang/final-lantern.png"},
  {"t": "正念是欣賞", "b": "欣賞迅速飄逝的情緒，\n像是喜悅、平靜和快樂。", "by": "Wendy Lu", "cr": "guangguang/final-sunflower.png"},
  {"t": "正念是力量", "b": "幫我們造渠疏通，\n引入內在的創造力、思考力、\n想像力、親民、決心、\n抉擇以及智慧的湧源。", "by": "Wendy Lu", "cr": "gengen/final-circle.png"},
  {"t": "", "b": "當你煩躁時，試一試停下來。\n停下來，\n人就在那裡了，\n事情就簡單了。", "by": "Wendy Lu", "cr": "huhu/final-bubble.png"},
  {"t": "正念", "b": "並不要求我們去改變自己，\n也不要求達到哪個境地，\n只是要我們單純地去認識現狀。", "by": "Wendy Lu", "cr": "shishi/final-rain.png"},
  {"t": "正念就是", "b": "別無所求地做一件事，\n單單就為這件事本身而做，\n不為別的。", "by": "Wendy Lu", "cr": "shuishui/final-dishes.png"},
  {"t": "正念是", "b": "保持清明，\n知道自己在做什麼。", "by": "喬．卡巴金博士《當下，繁花盛開》 P.42", "cr": "guangguang/final-constellation.png"},
  {"t": "此時此刻問自己", "b": "「我醒著嗎？」\n「我的心現在在哪？」", "by": "喬．卡巴金博士《當下，繁花盛開》 P.42", "cr": "huhu/final-aurora.png"},
  {"t": "", "b": "入息時，\n與一個完整的入息同在；\n出息時，\n與一個完成的出息同在。", "by": "喬．卡巴金博士《當下，繁花盛開》 P.44", "cr": "huhu/final-wave.png"},
  {"t": "你和出入息成了好朋友了嗎？", "b": "它是不是很難相處？\n因為很多事干擾，\n把我們的心帶走，\n讓我們沒辦法好好與它同在。", "by": "Wendy Lu", "cr": "huhu/final-bird.png"},
  {"t": "壓力", "b": "是生命中\n無可逃避的一部分。", "by": "喬．卡巴金博士《當下，繁花盛開》 P.54", "cr": "liuliu/final-bells.png"},
  {"t": "", "b": "正念是一種「修習」，\n並不是一種「排演」。", "by": "Wendy Lu", "cr": "gengen/final-forest.png"},
  {"t": "正念的修習", "b": "並不是要我們一直去排演，\n然後取得進步、做到最佳的演出，\n以得到我們所想要的結果。", "by": "Wendy Lu", "cr": "liuliu/final-pause.png"},
  {"t": "不必刻意", "b": "我們其實不必刻意地去尋找\n何時何地來修習正念，\n只要在日常中練習靜止\n和所謂的無作為，\n然後調頻進入出入息。", "by": "Wendy Lu", "cr": "shishi/final-tea.png"},
  {"t": "", "b": "禪修僅僅意謂，\n你更清楚自己在做什麼，\n因為你曾停下來，\n去注視、傾聽及理解。", "by": "喬．卡巴金博士《當下，繁花盛開》 P.50", "cr": "shuishui/final-life.png"},
  {"t": "叫醒自己的一個好方法", "b": "就是摘下我們的夢幻眼鏡，\n不再用自己的夢幻想法，\n看待眼前的人事物。", "by": "Wendy Lu", "cr": "huhu/final-blossom.png"},
  {"t": "保持單純", "b": "如果你決定禪修，\n不用急著跟別人說它的好，\n因為這樣只是浪費\n你修行的能量和熱情。\n如果有股衝動想說，\n回去多禪坐，這樣你會更好。", "by": "Wendy Lu", "cr": "shishi/final-bowl.png"},
  {"t": "呼吸", "b": "呼吸一直都在，\n從來不必等你準備好。", "by": "", "cr": "huhu/final-chime.png"},
  {"t": "", "b": "慌亂的時候，\n先找到一次呼吸，\n再找到下一次。", "by": "", "cr": "huhu/final-dandelion.png"},
  {"t": "回家的路", "b": "不管心飄得多遠，\n一次呼吸，\n就能把你帶回來。", "by": "", "cr": "huhu/final-mist.png"},
  {"t": "", "b": "吸氣，知道自己在吸氣；\n吐氣，知道自己在吐氣。\n這樣就夠了。", "by": "", "cr": "huhu/final-pinwheel.png"},
  {"t": "三次呼吸", "b": "回訊息之前、開門之前、\n開口之前，\n先給自己三次呼吸。", "by": "", "cr": "shuishui/final-soup.png"},
  {"t": "", "b": "呼吸不用變得更好，\n只需要被看見。", "by": "", "cr": "huhu/final-rainbow.png"},
  {"t": "長長的吐氣", "b": "吐氣慢一點、長一點，\n身體會聽懂你在說\n「沒事了」。", "by": "", "cr": "huhu/final-snow.png"},
  {"t": "", "b": "每一次呼吸都是新的，\n每一刻都可以重新開始。", "by": "", "cr": "liuliu/final-bridge.png"},
  {"t": "呼吸空間", "b": "停下來三分鐘：\n看看現在，跟著呼吸，\n再把覺察擴展到整個身體。", "by": "", "cr": "shishi/final-butterfly.png"},
  {"t": "身體知道", "b": "頭腦還在解釋，\n身體早就知道了。\n今天聽聽它想說什麼。", "by": "", "cr": "gengen/final-lantern.png"},
  {"t": "", "b": "肩膀是不是\n又悄悄聳起來了？\n讓它慢慢放下來。", "by": "", "cr": "shishi/final-snail.png"},
  {"t": "雙腳", "b": "站著的時候，\n感覺雙腳踩在地上。\n大地一直穩穩地接住你。", "by": "", "cr": "gengen/final-stones.png"},
  {"t": "", "b": "緊繃不是敵人，\n它只是想告訴你：\n你已經撐很久了。", "by": "", "cr": "guangguang/final-firefly.png"},
  {"t": "正念伸展", "b": "伸展到有感覺的地方\n就停下來，\n在那裡呼吸，\n不用再往前推。", "by": "", "cr": "liuliu/final-swing.png"},
  {"t": "", "b": "身體不是需要修理的機器，\n而是陪你走過每一天的家。", "by": "", "cr": "guangguang/final-blanket.png"},
  {"t": "吃一口飯", "b": "今天吃第一口飯時，\n慢下來嚐嚐看：\n它是什麼味道、什麼溫度？", "by": "", "cr": "chacha/final-chew.png"},
  {"t": "走路", "b": "走路的時候，\n就只是走路。\n感覺腳抬起、移動、放下。", "by": "", "cr": "gengen/final-moss.png"},
  {"t": "", "b": "累了就休息，\n不是偷懶，\n是對身體誠實。", "by": "", "cr": "shuishui/final-bath.png"},
  {"t": "此刻", "b": "你正在讀這句話，\n這就是當下。\n歡迎回來。", "by": "", "cr": "guangguang/final-sun.png"},
  {"t": "", "b": "洗碗的時候就洗碗，\n喝水的時候就喝水。\n生活本身就是練習。", "by": "", "cr": "shuishui/final-drink.png"},
  {"t": "自動導航", "b": "今天找一件\n每天都做的小事，\n試著像第一次那樣去做它。", "by": "", "cr": "chacha/final-aftertaste.png"},
  {"t": "", "b": "當下不一定舒服，\n但它是真的，\n也是唯一能好好活著的地方。", "by": "", "cr": "shishi/final-kintsugi.png"},
  {"t": "初心", "b": "用第一次看見的眼睛，\n看看今天的天空、\n身邊的人、手上的杯子。", "by": "", "cr": "gengen/final-butterfly.png"},
  {"t": "", "b": "生活不是等到某一天才開始，\n它就發生在這一刻。", "by": "", "cr": "shuishui/final-umbrella.png"},
  {"t": "慢一點", "b": "慢一點，\n不是為了做得更少，\n而是為了真的在場。", "by": "", "cr": "gengen/final-turtle.png"},
  {"t": "", "b": "一天裡有很多小小的空隙：\n等紅燈、排隊、燒開水。\n都可以用來呼吸。", "by": "", "cr": "shuishui/final-wait.png"},
  {"t": "一次一件事", "b": "今天試著只做一件事，\n把心放在這件事上。", "by": "", "cr": "chacha/final-aroma.png"},
  {"t": "", "b": "不必把每一刻都填滿。\n留一點空白，\n給自己喘口氣。", "by": "", "cr": "liuliu/final-cocoon.png"},
  {"t": "念頭", "b": "念頭只是念頭，\n不一定是事實。", "by": "", "cr": "shishi/final-leaf.png"},
  {"t": "", "b": "像看天上的雲一樣\n看你的念頭：\n來了，停一下，又飄走。", "by": "", "cr": "shishi/final-cloud.png"},
  {"t": "情緒的天氣", "b": "情緒像天氣，有晴有雨。\n你是天空，\n不是那片雲。", "by": "", "cr": "liuliu/final-seasons.png"},
  {"t": "", "b": "生氣的時候，\n先感覺身體哪裡熱了、哪裡緊了，\n再決定要說什麼。", "by": "", "cr": "chacha/final-bittersweet.png"},
  {"t": "說出來", "b": "試著輕輕說：\n「這是擔心。」「這是難過。」\n說出來，就多了一點空間。", "by": "", "cr": "shuishui/final-diary.png"},
  {"t": "", "b": "不需要喜歡每一種感受，\n只要願意讓它來，\n也讓它走。", "by": "", "cr": "liuliu/final-dew.png"},
  {"t": "心又跑走了", "b": "發現心跑走了，\n那一刻就是正念。\n輕輕地把它帶回來，\n不用責備。", "by": "", "cr": "shuishui/final-dog.png"},
  {"t": "", "b": "焦慮常常住在未來，\n後悔常常住在過去。\n回到這一口呼吸吧。", "by": "", "cr": "huhu/final-rainbow.png"},
  {"t": "", "b": "情緒來的時候，\n不急著推開，\n也不急著抓住。\n看看它，就好。", "by": "", "cr": "liuliu/final-fall.png"},
  {"t": "腦袋裡的劇場", "b": "頭腦很會編故事。\n看見故事，\n就不必一直演下去。", "by": "", "cr": "chacha/final-craving.png"},
  {"t": "停一拍", "b": "想反應的那一刻，\n先停一拍。\n那一拍裡，就有選擇。", "by": "", "cr": "chacha/final-full.png"},
  {"t": "", "b": "困難的時候，問問自己：\n此刻我需要的是什麼？", "by": "", "cr": "guangguang/final-honey.png"},
  {"t": "和困難待一會兒", "b": "不舒服來了，\n先別急著逃開。\n和它待一下，\n它可能會慢慢改變。", "by": "", "cr": "shishi/final-lake.png"},
  {"t": "", "b": "你不必一次解決所有的事，\n只要照顧好眼前這一刻。", "by": "", "cr": "gengen/final-mud.png"},
  {"t": "停", "b": "停下來，深呼吸，\n觀察，再繼續。", "by": "", "cr": "liuliu/final-fruit.png"},
  {"t": "", "b": "今天很難的話，\n就只要過好這一個小時。\n這一個小時太難，\n就只要過好這一次呼吸。", "by": "", "cr": "liuliu/final-patchwork.png"},
  {"t": "", "b": "壓力大的時候，\n世界會變得很窄。\n一次深呼吸，讓它寬一點。", "by": "", "cr": "huhu/final-snow.png"},
  {"t": "放慢腳步", "b": "越急的時候越要慢下來，\n慢下來才看得清楚。", "by": "", "cr": "gengen/final-petals.png"},
  {"t": "", "b": "痛是真的，\n但痛上面加上的那些故事，\n可以輕輕放下。", "by": "", "cr": "liuliu/final-rolypoly.png"},
  {"t": "慈心", "b": "願我平安，願我健康，\n願我自在，願我快樂。", "by": "", "cr": "guangguang/final-heartbeat.png"},
  {"t": "", "b": "用你對好朋友說話的語氣，\n對自己說話。", "by": "", "cr": "chacha/final-iced.png"},
  {"t": "已經夠好", "b": "你不需要變成更好的人\n才值得被愛。\n現在的你，已經夠好。", "by": "", "cr": "guangguang/final-onsen.png"},
  {"t": "", "b": "今天辛苦了。\n把手放在胸口，\n謝謝一路撐著的自己。", "by": "", "cr": "guangguang/final-palms.png"},
  {"t": "", "b": "做不到也沒關係。\n明天、下一次呼吸，\n都可以重新開始。", "by": "", "cr": "liuliu/final-rolypoly.png"},
  {"t": "溫柔", "b": "對自己溫柔，不是放縱，\n而是讓心有力氣\n再走下去。", "by": "", "cr": "guangguang/final-prism.png"},
  {"t": "", "b": "你也是\n需要被照顧的人。", "by": "", "cr": "shuishui/final-watering.png"},
  {"t": "不完美", "b": "練習不是為了變得完美，\n而是學會和不完美的自己\n好好相處。", "by": "", "cr": "shishi/final-kintsugi.png"},
  {"t": "", "b": "給自己一點時間。\n花不會因為被催促\n就開得比較快。", "by": "", "cr": "gengen/final-mud.png"},
  {"t": "", "b": "照顧好自己，\n才有力氣照顧你愛的人。", "by": "", "cr": "guangguang/final-onsen.png"},
  {"t": "不評判", "b": "先看見，再說好壞。\n很多時候，\n看見就夠了。", "by": "", "cr": "shishi/final-leaf.png"},
  {"t": "耐心", "b": "種子發芽需要時間，\n心也是。\n給事情它需要的時間。", "by": "", "cr": "shishi/final-seed.png"},
  {"t": "接納", "b": "接納不是放棄，\n而是先承認：\n事情現在就是這樣。", "by": "", "cr": "shishi/final-rain.png"},
  {"t": "放下", "b": "放下不是丟掉，\n而是不再緊緊抓住。", "by": "", "cr": "liuliu/final-seasons.png"},
  {"t": "信任", "b": "相信自己的感受，\n相信身體的智慧。", "by": "", "cr": "gengen/final-petals.png"},
  {"t": "不強求", "b": "練習時不用追求放鬆，\n放鬆常常在不強求的時候\n自己來。", "by": "", "cr": "liuliu/final-storm.png"},
  {"t": "感謝", "b": "今天找三件小事說聲謝謝：\n一杯熱茶、一個微笑、\n一次好好的呼吸。", "by": "", "cr": "chacha/final-thanks.png"},
  {"t": "慷慨", "b": "給出一個微笑、一句問候，\n心也會跟著變得柔軟。", "by": "", "cr": "chacha/final-share.png"},
  {"t": "傾聽", "b": "今天好好聽一個人說話，\n不急著回答，\n不急著給建議。", "by": "", "cr": "shuishui/final-listen.png"},
  {"t": "", "b": "開口之前，\n先感覺一下自己：\n我現在是什麼心情？", "by": "", "cr": "shishi/final-seed.png"},
  {"t": "正念溝通", "b": "說出你的感受和需要，\n而不是對方的錯。", "by": "", "cr": "chacha/final-ichigo.png"},
  {"t": "", "b": "每個人都在面對\n你看不見的辛苦。", "by": "", "cr": "shuishui/final-life.png"},
  {"t": "同在", "b": "陪伴一個人，\n有時候不用說什麼，\n只要在。", "by": "", "cr": "guangguang/final-palms.png"},
  {"t": "", "b": "吵架的時候，先暫停。\n給彼此一次呼吸，\n再決定下一句話。", "by": "", "cr": "liuliu/final-swing.png"},
  {"t": "願你", "b": "想起一個你在乎的人，\n在心裡對他說：\n願你平安，願你快樂。", "by": "", "cr": "guangguang/final-prism.png"},
  {"t": "繼續前行", "b": "練習沒有終點。\n每一天、每一次呼吸，\n都是新的開始。", "by": "", "cr": "liuliu/final-bells.png"}
];
const cardKey = () => 'mcard.' + (S.session ? S.session.user.id : 'x');
const cardState = () => { const st = store.get(cardKey(), null) || {}; st.hist = st.hist || []; st.bag = st.bag || []; return st; };
const todayCard = () => { const h = cardState().hist[0]; return h && h.d === todayTW() && CARDS[h.i] ? h : null; };
function drawCard() {
  const have = todayCard(); if (have) return have;
  const st = cardState();
  if (st.n !== CARDS.length) { const seen = new Set(st.hist.map(x => x.i)); st.bag = [...CARDS.keys()].filter(k => !seen.has(k)); st.n = CARDS.length; for (let i = st.bag.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [st.bag[i], st.bag[j]] = [st.bag[j], st.bag[i]]; } }
  if (!st.bag.length) { st.bag = [...CARDS.keys()]; for (let i = st.bag.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [st.bag[i], st.bag[j]] = [st.bag[j], st.bag[i]]; } }
  const rec = { d: todayTW(), i: st.bag.pop() };
  st.hist = [rec, ...st.hist].slice(0, 400); store.set(cardKey(), st); return rec;
}
// 卡片是做好的圖片（cards/001.webp…），念獸另外疊一層：簡單模式不顯示
const cardSrc = i => `cards/${String(i + 1).padStart(3, '0')}.webp`;
const cardAlt = c => (c.t ? c.t + '：' : '') + c.b.replace(/\n/g, '') + (c.by ? '（' + (c.by === WL ? 'by ' + WL : c.by) + '）' : '');
function cardFace(i, cls = '') {
  const c = CARDS[i];
  return `<div class="mcard img ${cls}"><img class="mc-pic" src="${cardSrc(i)}" alt="${esc(cardAlt(c))}">${!simple() && c.cr ? `<img class="mc-cr" src="creatures/${esc(c.cr)}" alt="" aria-hidden="true">` : ''}</div>`;
}
const cardBack = (cls = '') => `<div class="mcard back ${cls}" aria-hidden="true"><div class="mc-backin"><img src="img/logo.png" alt=""><span>今天的正念小卡</span></div></div>`;
// 今天頁右上角：兩張疊在一起的小卡。還沒抽的話有一個小點提醒
function cardIcon() {
  const h = todayCard();
  return `<a class="cardicon" href="#/card" aria-label="${h ? '看今天的正念小卡' : '抽一張今天的正念小卡（今天還沒抽）'}">
    <span class="ci-back" aria-hidden="true"></span><span class="ci-front" aria-hidden="true"><img src="img/logo.png" alt=""></span>${h ? '' : '<span class="ci-dot" aria-hidden="true"></span>'}<span class="ci-lab">今日小卡</span></a>`;
}
function cardEntry() {
  const h = todayCard();
  return `<a class="spacepill cardpill" href="#/card">${h ? `今天的正念小卡<b>「${esc((CARDS[h.i].t || CARDS[h.i].b).split('\n')[0].slice(0, 14))}」再看一次 ›</b>` : `今天還沒抽小卡<b>抽一張今天的正念小卡 ›</b>`}</a>`;
}
routes.card = () => {
  const h = todayCard();
  const past = cardState().hist.filter(x => x.d !== todayTW() && CARDS[x.i]).slice(0, 30);
  const head = `<div class="band"><div class="toprow"><button class="pill" data-act="back" style="padding:0 14px">‹ 返回</button></div><h1>今天的正念小卡</h1><div class="sub">${dayLabel(todayTW())}</div></div>`;
  if (!h) return head + `<div class="sec cardsec">
    <div class="deck" id="deck">${[0, 1, 2, 3, 4].map(k => cardBack('d' + k)).join('')}</div>
    <p class="cardlead">先停一下，深呼吸一次。<br>準備好了，就抽一張給今天的自己。</p>
    <button class="btn block" data-act="card-draw">抽一張今天的小卡</button>
    <div class="hint" style="text-align:center">一天只能抽一張，明天再來抽新的 🌿</div></div>`;
  return head + `<div class="sec cardsec">
    <div class="flip ${qs().get('new') ? 'turn' : 'shown'}" id="flip"><div class="flip-in">${cardBack('fb')}${cardFace(h.i, 'ff')}</div></div>
    <p class="cardlead">讀一次，再慢慢呼吸三次。<br>今天帶著這句話，過你的一天。</p>
    <button class="btn block" data-act="card-share" data-i="${h.i}">存成圖片／分享</button>
    <div class="hint" style="text-align:center">明天再來抽一張新的 🌿</div>
    ${past.length ? `<h2 style="margin-top:14px">之前抽到的小卡</h2><div class="cardhist">${past.map(x => `<details class="card chist"><summary><span>${dayLabel(x.d).replace(/^.* · /, '')}</span><b>${esc((CARDS[x.i].t || CARDS[x.i].b).split('\n')[0])}</b></summary>${cardFace(x.i, 'small')}</details>`).join('')}</div>` : ''}
    <div style="height:8px"></div></div>`;
};
// 存成圖片：卡片圖＋念獸（簡單模式不加）
async function cardImage(i) {
  const load = src => new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = src; });
  const c = CARDS[i], card = await load(cardSrc(i));
  const cv = document.createElement('canvas'); cv.width = card.naturalWidth; cv.height = card.naturalHeight; const g = cv.getContext('2d');
  g.drawImage(card, 0, 0);
  if (!simple() && c.cr) { try { const cr = await load('creatures/' + c.cr); const W = cv.width, box = W * .21, s = box / Math.max(cr.naturalWidth, cr.naturalHeight), w = cr.naturalWidth * s, h = cr.naturalHeight * s;
    g.drawImage(cr, W - W * .056 - box + (box - w) / 2, cv.height - cv.height * .0368 - h, w, h); } catch {} }
  return await new Promise(r => cv.toBlob(r, 'image/png'));
}
// ---------- 練習音檔：吳老師的引導影片（放在 YouTube，App 不佔空間） ----------
const AUD_ORDER = ['bodyscan', 'sitting', 'breath', 'stretch', 'walking', 'eating', 'sound'];
const ytId = u => { const m = String(u || '').match(/(?:youtu\.be\/|v=|embed\/|shorts\/)([\w-]{11})/); return m ? m[1] : null; };
const audioEntry = () => `<a class="card audentry" href="#/audio"><span class="audic" aria-hidden="true">🎧</span><span><b>練習音檔</b><small>跟著吳老師的引導練習，自己選想練什麼</small></span><em>›</em></a>`;
const audFb = t => `<div class="audthumb audfb" aria-hidden="true"><span>🎧</span><b>${esc(t)}</b></div>`;
// 封面圖載不出來（網路慢、被擋），就換成 App 配色的小卡，不留破圖
document.addEventListener('error', e => { const im = e.target; if (im && im.classList && im.classList.contains('audthumb') && im.tagName === 'IMG') { const d = document.createElement('div'); d.innerHTML = audFb(im.dataset.fb || ''); im.replaceWith(d.firstChild); } }, true);
routes.audio = async () => {
  const { data } = await sb.from('audio_tracks').select('*').not('practice_type', 'is', null).order('sort');
  const rows = (data || []).filter(a => a.url);
  const name = id => (S.types.find(t => t.id === id) || {}).name_zh || (id === 'sound' ? '聲音靜心' : '其他練習');
  const groups = [...new Set(rows.map(a => a.practice_type))].sort((a, b) => (AUD_ORDER.indexOf(a) + 99) % 99 - (AUD_ORDER.indexOf(b) + 99) % 99);
  const item = a => { const id = ytId(a.url);
    return `<div class="card aud">
      ${id ? `<img class="audthumb" src="https://i.ytimg.com/vi/${id}/mqdefault.jpg" alt="" loading="lazy" data-fb="${esc(name(a.practice_type))}">` : audFb(name(a.practice_type))}
      <div class="audbody"><b>${esc(a.title)}</b><small>${a.minutes ? a.minutes + ' 分鐘 · ' : ''}吳佳霖 老師</small>
      <button class="btn block" data-act="aud-go" data-url="${esc(a.url)}" data-type="${esc(a.practice_type)}" data-min="${a.minutes || ''}">▶ 跟著練習</button></div></div>`; };
  return `<div class="band"><div class="toprow"><button class="pill" data-act="back" style="padding:0 14px">‹ 返回</button></div><h1>練習音檔</h1><div class="sub">想練什麼，就選什麼</div></div>
  <div class="sec">
    ${hint('audio', '按「跟著練習」會打開 YouTube，App 也會同時幫你開始計時。練完回到 App 按「結束練習」，就會記錄下來。')}
    ${rows.length ? groups.map(g => `<h2 class="audh">${esc(name(g))}</h2>${rows.filter(a => a.practice_type === g).map(item).join('')}`).join('') : '<div class="empty">老師的引導音檔上架後，會出現在這裡。</div>'}
    <div class="hint" style="font-size:14px;text-align:center">iPhone 小提醒：YouTube 在鎖螢幕時可能會停止播放，練習時可以讓螢幕亮著。</div>
    <div style="height:8px"></div></div>`;
};
// 上過不只一班的人：課程頁最上面列出所有上過的課，點哪班看哪班
function myCoursesHtml(sel) {
  const all = S.myClasses || []; if (all.length < 2) return '';
  const t = todayTW();
  const st = c => c.ends_on && c.ends_on < t ? ['🌱', '已完成', 'done'] : c.starts_on && c.starts_on > t ? ['🗓', '即將開始', 'soon'] : ['🟢', '上課中', 'now'];
  return `<div class="card mycourses"><b class="mych">我的課程</b>${all.map(x => { const c = x.classes, [ic, lab, cls] = st(c);
    return `<a class="mycrow ${x.class_id === sel ? 'on' : ''}" href="#/course?c=${x.class_id}" ${x.class_id === sel ? 'aria-current="page"' : ''}><span aria-hidden="true">${ic}</span><span class="mycname">${esc(c.name)}</span><small class="myc-${cls}">${lab}</small></a>`; }).join('')}</div>`;
}
routes.course = async () => {
  if (isSolo() || !S.klass || qs().get('v') === 'signup') return signupView();
  const pickC = qs().get('c'); const memC = (S.myClasses || []).find(x => x.class_id === pickC);
  const K = memC ? memC.classes : S.klass; const cid = memC ? memC.class_id : S.member.class_id;
  const list = myCoursesHtml(cid);
  if (K.kind === 'workshop') return workshopPage(K).replace('</div></div>\n  <div class="sec">', '</div>' + courseTabs(0) + '</div>\n  <div class="sec">' + list);
  const cur = currentWeek(K); const ended = !!(K.ends_on && K.ends_on < todayTW()); const started = !!(K.starts_on && K.starts_on <= todayTW()); const curN = cur ? cur.week : (ended || started ? 8 : 1);
  const n = Number(qs().get('w')) || curN;
  const w = S.weeks.find(x => x.week === n) || S.weeks[0];
  const audio = ((await sb.from('audio_tracks').select('*').eq('week', w.week).order('sort')).data || []).filter(a => a.week === w.week);
  const { data: lib } = await sb.from('audio_tracks').select('*').not('practice_type', 'is', null).order('sort');
  const trk = t => (lib || []).find(a => a.title === t && a.url);
  const playBtns = ts => { const xs = (Array.isArray(ts) ? ts : []).map(trk).filter(Boolean); return xs.length ? `<div class="hwplay">${xs.map(a => `<button class="chip sm" data-act="aud-go" data-url="${esc(a.url)}" data-type="${esc(a.practice_type)}" data-min="${a.minutes || ''}">▶ ${esc(a.title)}${a.minutes ? ' ' + a.minutes + ' 分' : ''}</button>`).join('')}</div>` : ''; };
  const tabs = S.weeks.map(x => `<a class="chip ${x.week === w.week ? 'on' : ''}" href="#/course?w=${x.week}${memC ? '&c=' + cid : ''}" ${x.week === w.week ? 'aria-current="page"' : ''} style="min-width:44px;display:flex;align-items:center;justify-content:center;text-decoration:none">${x.week}</a>`).join('');
  return `
  <div class="band"><h1>${list ? esc(K.name) : '八週課程'}</h1>${courseTabs(0)}<div class="chips" style="margin:10px -22px 0">${tabs}</div></div>
  <div class="sec">
    ${list}${audioEntry()}
    ${ended ? `<div class="card" style="background:var(--teal-l,#e6f0ee);border:0;font-size:15px;line-height:1.7">你已經完成八週課程 🌱 想複習哪一週，點上面的數字就好。</div>` : hint('course', '每週上完課，回來這裡看本週重點和回家練習。目前是第 <b>' + curN + '</b> 週，也可以點上面的數字看其他週。')}
    ${K.location || K.schedule || K.notes ? classInfoCard(K, false) : ''}
    <div class="row" style="align-items:flex-start"><div class="orb" style="width:52px;height:52px;box-shadow:none;font-size:22px;font-weight:700">${w.week}</div><div><h2 style="font-size:20px">${esc(w.theme)}</h2><div class="hint">${esc(w.subtitle || '')}</div></div></div>
    <div class="card"><b style="font-size:15px">本週重點</b><div style="font-size:15px;line-height:1.7;margin-top:6px">${esc(w.focus || '')}</div></div>
    <div class="card"><b style="font-size:15px">回家練習</b>
      ${(w.home_practices || []).map(([name, freq, len, ts]) => `<div class="hwrow"><div class="between" style="gap:12px"><span style="font-size:15px">${esc(name)}</span><span class="hint" style="white-space:nowrap;text-align:right">${esc(freq)}${len ? '<br>' + esc(len) : ''}</span></div>${playBtns(ts)}</div>`).join('')}
      ${(audio || []).length ? (audio.map(a => `<div style="margin-top:10px"><div style="font-size:14px;font-weight:700">${esc(a.title)}${a.minutes ? ' · ' + a.minutes + ' 分鐘' : ''}</div><audio controls preload="none" src="${esc(a.url)}" style="width:100%;margin-top:4px"></audio></div>`).join('')) : ''}
      <a class="btn soft block" href="#/today" style="margin-top:10px">去練習</a>
    </div>
    ${w.informal || w.worksheet_kind ? `<div class="card"><b style="font-size:15px">生活中的練習</b><div style="font-size:15px;line-height:1.7;margin-top:6px">${esc(w.informal || '')}</div>
      ${w.worksheet_kind && WS[w.worksheet_kind] ? `<a class="btn block" href="#/ws?kind=${w.worksheet_kind}&w=${w.week}" style="margin-top:10px">寫${WS[w.worksheet_kind].title}</a>` : ''}</div>` : ''}
    ${(w.reflections || []).length ? `<div class="card"><b style="font-size:15px">本週反思</b>${w.reflections.map(q => `<div style="font-size:15px;line-height:1.7;margin-top:6px">· ${esc(q)}</div>`).join('')}<a class="btn soft block" href="#/ws?kind=reflection&w=${w.week}" style="margin-top:10px">寫下我的反思</a></div>` : ''}
    <div style="height:8px"></div>
  </div>`;
};

// ---------- worksheet / reflection form ----------
routes.ws = () => {
  const kind = qs().get('kind'); const wk = Number(qs().get('w')) || (currentWeek() || {}).week || null;
  const def = WS[kind]; if (!def) return go('#/course');
  const qList = kind === 'reflection' ? ((S.weeks.find(x => x.week === wk) || {}).reflections || []) : def.q;
  return `
  <div class="band"><div class="toprow"><button class="pill" data-act="back" style="padding:0 14px">‹ 返回</button></div><h1>${def.title}</h1>${wk ? `<div class="sub">第 ${wk} 週</div>` : ''}</div>
  <form class="form" data-form="ws" data-kind="${kind}" data-week="${wk || ''}">
    <div class="hint">不用寫得完整，想到什麼寫什麼。</div>
    ${qList.map((q, i) => `<label class="lab" for="q${i}">${esc(q)}</label><textarea class="input" id="q${i}" name="a${i}" data-q="${esc(q)}" maxlength="${def.consent ? 3000 : 1000}"></textarea>`).join('')}
    ${def.consent ? `<div style="font-size:16px;font-weight:700;margin-top:4px">正念空間可以把你的心得放在網站／FB／IG 上嗎？</div>
    <div class="seg"><label class="chip on" style="display:flex;align-items:center;justify-content:center;gap:6px"><input type="radio" name="share" value="no" checked style="accent-color:var(--teal-d)">不同意</label><label class="chip" style="display:flex;align-items:center;justify-content:center;gap:6px"><input type="radio" name="share" value="yes" style="accent-color:var(--teal-d)">同意</label></div>
    <div class="sharename" hidden><div style="font-size:15px;font-weight:700">文章上的署名</div>
      <div class="seg"><label class="chip on" style="display:flex;align-items:center;justify-content:center;gap:6px"><input type="radio" name="sname" value="real" checked style="accent-color:var(--teal-d)">本名</label><label class="chip" style="display:flex;align-items:center;justify-content:center;gap:6px"><input type="radio" name="sname" value="alias" style="accent-color:var(--teal-d)">化名</label></div>
      <input class="input" name="alias" maxlength="20" placeholder="想用的化名" hidden style="margin-top:8px"></div>
    <input type="hidden" name="vis" value="teacher"><div class="hint" style="font-size:15px">八週心得只有老師看得到。</div>` : `<div style="font-size:16px;font-weight:700;margin-top:4px">誰可以看到</div>
    <div class="seg"><label class="chip on" style="display:flex;align-items:center;justify-content:center;gap:6px"><input type="radio" name="vis" value="teacher" checked style="accent-color:var(--teal-d)">只給老師看</label><label class="chip" style="display:flex;align-items:center;justify-content:center;gap:6px"><input type="radio" name="vis" value="class" style="accent-color:var(--teal-d)">分享給同學</label></div>`}
    <button class="btn block" type="submit">儲存</button>
  </form>`;
};

// ---------- my log ----------
routes.log = async () => {
  const uid = S.session.user.id; const t = todayTW();
  const m = /^\d{4}-\d{2}$/.test(qs().get('m') || '') && qs().get('m') <= t.slice(0, 7) ? qs().get('m') : t.slice(0, 7);
  const selD = /^\d{4}-\d{2}-\d{2}$/.test(qs().get('d') || '') && qs().get('d').startsWith(m) ? qs().get('d') : null;
  const f = qs().get('f') || 'all';
  const [yy, mm] = m.split('-').map(Number);
  const mStart = m + '-01'; const nextM = mm === 12 ? `${yy + 1}-01` : `${yy}-${String(mm + 1).padStart(2, '0')}`;
  const prevM = mm === 1 ? `${yy - 1}-12` : `${yy}-${String(mm - 1).padStart(2, '0')}`;
  const mEnd = addDays(nextM + '-01', -1);
  const isoFrom = new Date(Date.parse(mStart + 'T00:00:00+08:00')).toISOString(), isoTo = new Date(Date.parse(nextM + '-01T00:00:00+08:00')).toISOString();
  const [s, w, cr, ints] = await Promise.all([
    sb.from('practice_sessions').select('*').eq('user_id', uid).gte('practiced_on', mStart).lte('practiced_on', mEnd).order('created_at', { ascending: false }),
    sb.from('worksheet_entries').select('*').eq('user_id', uid).gte('created_at', isoFrom).lt('created_at', isoTo).order('created_at', { ascending: false }),
    sb.from('creatures').select('id,family_id,stage,variant_id,nickname,golden,hatched_at,finalized_at').eq('user_id', uid).or(`and(hatched_at.gte.${isoFrom},hatched_at.lt.${isoTo}),and(finalized_at.gte.${isoFrom},finalized_at.lt.${isoTo})`),
    sb.from('weekly_intentions').select('*').eq('user_id', uid).gte('week_start', addDays(mStart, -6)).lte('week_start', mEnd)
  ]);
  if (s.error) throw s.error; if (w.error) throw w.error;
  const sess = s.data, wsl = w.data, crs = cr.error ? [] : (cr.data || []);
  // 這個月的數字
  const mins = sess.reduce((a, x) => a + x.actual_min, 0);
  const days = new Set(sess.map(x => x.practiced_on));
  const byType = {}; for (const x of sess) byType[x.practice_type] = (byType[x.practice_type] || 0) + 1;
  const topType = Object.entries(byType).sort((a, b) => b[1] - a[1])[0];
  const both = sess.filter(x => x.pre_state && x.post_state); const calmer = both.filter(x => x.post_state > x.pre_state).length;
  // 日曆
  const famOfDay = {};
  for (const x of sess) { const fam = (S.types.find(tt => tt.id === x.practice_type) || {}).family_id; (famOfDay[x.practiced_on] = famOfDay[x.practiced_on] || new Set()).add(fam); }
  const lead = (new Date(mStart + 'T00:00:00Z').getUTCDay() + 6) % 7; const nDays = Number(mEnd.slice(8));
  let cells = '';
  for (let k = 0; k < lead; k++) cells += '<span class="cal-e"></span>';
  for (let dn = 1; dn <= nDays; dn++) {
    const d = `${m}-${String(dn).padStart(2, '0')}`; const fams = [...(famOfDay[d] || [])];
    const fut = d > t;
    cells += fut ? `<span class="cal-d fut"><b>${dn}</b></span>` : `<a class="cal-d ${fams.length ? 'on' : ''} ${d === t ? 'today' : ''} ${d === selD ? 'sel' : ''}" href="#/log?m=${m}&d=${d}${f !== 'all' ? '&f=' + f : ''}" aria-label="${dn} 日${fams.length ? '，有練習' : ''}"><b>${dn}</b><i>${fams.slice(0, 4).map(fm => `<em style="background:${esc((S.families[fm] || {}).color || '#9cc7a3')}"></em>`).join('')}</i></a>`;
  }
  const famKey = [...new Set(Object.values(famOfDay).flatMap(x => [...x]))].map(fm => `<span><em style="background:${esc((S.families[fm] || {}).color || '#ccc')}"></em>${esc((S.families[fm] || {}).name_zh || '')}</span>`).join('');
  // 態度
  const attN = {}; for (const x of sess) if (x.attitude) attN[x.attitude] = (attN[x.attitude] || 0) + 1;
  const attMax = Math.max(1, ...Object.values(attN));
  const attBox = (S.attitudes || []).length && Object.keys(attN).length ? `<div class="card attmonth"><div class="between"><b style="font-size:18px">這個月練到的態度</b><span class="hint">${Object.values(attN).reduce((a, b) => a + b, 0)} 次</span></div>
    <div class="attbars">${S.attitudes.map(a => `<div class="attbar ${attN[a.id] ? '' : 'zero'}"><span>${esc(a.name_zh)}</span><i><b style="width:${(attN[a.id] || 0) / attMax * 100}%"></b></i><em>${attN[a.id] || ''}</em></div>`).join('')}</div></div>` : '';
  // 日記內容
  const vis = v => ({ class: '分享給大家', teacher: '只給老師看', private: '只有自己' }[v] || '');
  const items = [];
  if (f === 'all' || f === 'p') for (const x of sess) items.push({ d: x.practiced_on, at: x.created_at, html: `<div class="card diary-p"><div class="between"><b>${esc(x.custom_name || typeName(x.practice_type))}</b><span class="hint">${x.actual_min} 分鐘${Number(x.credited_min) > x.actual_min ? ' ×1.5' : ''} · ${new Date(x.created_at).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Taipei' })}</span></div>${x.note ? `<div class="diary-note">${esc(x.note)}</div>` : ''}${x.pre_state || x.post_state ? `<div class="stateline">${x.pre_state ? `練習前<b>${esc(stateName(x.pre_state))}</b>` : ''}${x.pre_state && x.post_state ? '<span>→</span>' : ''}${x.post_state ? `練習後<b>${esc(stateName(x.post_state))}</b>` : ''}</div>` : ''}<div class="hint" style="margin-top:4px">${x.attitude && S.att && S.att[x.attitude] ? `<span class="atttag sm">${esc(S.att[x.attitude].name_zh)}</span> ` : ''}${vis(x.visibility)}</div></div>` });
  for (const x of wsl) {
    const isR = x.kind === 'reflection';
    if (f === 'all' || (f === 'w' && !isR) || (f === 'r' && isR)) {
      const a = x.answers || {}; const first = (a.a || []).find(v => v) || '';
      items.push({ d: twDate(x.created_at), at: x.created_at, html: `<div class="card"><div class="between"><b>${esc((WS[x.kind] || { title: x.kind }).title)}${a.week ? ` <span class="hint">第 ${a.week} 週</span>` : ''}</b><span class="tag">${isR ? '反思' : '學習單'}</span></div><div class="diary-note">${esc(first.slice(0, 80))}${first.length > 80 ? '…' : ''}</div><div class="between"><span class="hint">${vis(x.visibility)}</span><a class="link" href="#/wsview?id=${x.id}" style="font-size:14px">看全部</a></div></div>` });
    }
  }
  if (f === 'all' || f === 'c') for (const c of crs) {
    const i = creatureInfo(c);
    if (!simple() && c.hatched_at && c.hatched_at >= isoFrom && c.hatched_at < isoTo) items.push({ d: twDate(c.hatched_at), at: c.hatched_at, html: `<div class="card diary-mon">${creatureImg({ ...c, stage: 1, variant_id: null }, 56, { full: true, bare: true })}<div><b>孵出了一隻${esc((S.stages[c.family_id + ':1'] || {}).name_zh || i.fam.name_zh)}${c.golden ? '（金蛋）' : ''}</b><div class="hint">${esc(i.fam.name_zh)}家族${c.nickname ? '，後來取名叫「' + esc(c.nickname) + '」' : ''}</div></div></div>` });
    if (!simple() && c.finalized_at && c.finalized_at >= isoFrom && c.finalized_at < isoTo) items.push({ d: twDate(c.finalized_at), at: c.finalized_at, html: `<div class="card diary-mon final">${creatureImg(c, 56, { full: true, bare: true })}<div><b>${esc(i.name)}長到最終型態了 ✦</b><div class="hint">${esc(((S.variants[c.variant_id] || {}).concept) || '')}</div></div></div>` });
  }
  if (f === 'all') for (const x of (Array.isArray(ints && ints.data) ? ints.data : [])) {
    const d0 = x.week_start < mStart ? mStart : x.week_start;
    items.push({ d: d0, at: d0 + 'T00:00:00Z', html: `<div class="card diary-int"><span class="hint">這週的意圖</span><b>「${esc(x.intention)}」</b>${x.noticed ? `<span class="hint">週末回頭看：${({ yes: '有注意到', sometimes: '有時候有注意到', not_really: '沒什麼注意到' })[x.noticed]}</span>` : ''}</div>` });
  }
  const shown = selD ? items.filter(x => x.d === selD) : items;
  shown.sort((a, b) => b.at.localeCompare(a.at));
  let last = '', list = '';
  for (const it of shown) { if (it.d !== last) { list += `<div class="diary-day">${dayLabel(it.d)}</div>`; last = it.d; } list += it.html; }
  const fil = [['all', '全部'], ['p', '練習']].concat(simple() ? [] : [['c', '念獸']], [['w', '學習單'], ['r', '反思']]).map(([k, l]) => `<a class="chip sm ${f === k ? 'on' : ''}" href="#/log?m=${m}${selD ? '&d=' + selD : ''}&f=${k}" style="text-decoration:none;display:flex;align-items:center">${l}</a>`).join('');
  return `
  <div class="band">
    <h1>我的練習日記</h1>
    <div class="monthnav"><a href="#/log?m=${prevM}" aria-label="上個月">‹</a><b>${yy} 年 ${mm} 月</b>${m < t.slice(0, 7) ? `<a href="#/log?m=${nextM}" aria-label="下個月">›</a>` : '<span></span>'}</div>
    <div class="monthstat"><div><b>${days.size}</b><small>天有練習</small></div><div><b>${mins}</b><small>分鐘</small></div><div><b>${topType ? esc(typeName(topType[0])) : '—'}</b><small>最常做的練習</small></div></div>
  </div>
  <div class="sec">
    ${hint('log', '這是你的練習日記。點日曆上的某一天，可以看那天做了什麼；按上面的 ‹ › 可以翻到以前的月份。練習請在「今天」記錄。')}
    <div class="card cal"><div class="cal-h">${[...'一二三四五六日'].map(x => `<span>${x}</span>`).join('')}</div><div class="cal-g">${cells}</div>${famKey ? `<div class="cal-key">${famKey}</div>` : ''}</div>
    ${both.length ? `<div class="card stateSum"><b style="font-size:18px">練習前後的自己</b><div style="font-size:17px">這個月有 ${both.length} 次記下了練習前後，其中 <b>${calmer}</b> 次練完比較放鬆。</div><div class="hint" style="font-size:15px">沒有變得更放鬆也沒關係，練習是看見，不是改變。</div></div>` : ''}
    ${attBox}
    <div class="chips">${fil}</div>
    ${selD ? `<div class="between"><b style="font-size:18px">${dayLabel(selD)}</b><a class="link" href="#/log?m=${m}${f !== 'all' ? '&f=' + f : ''}" style="font-size:15px">看整個月</a></div>` : ''}
    ${list || `<div class="empty">${selD ? '這一天沒有紀錄。休息也是照顧自己。' : '這個月還沒有紀錄。'}</div>`}
    <div style="height:8px"></div>
  </div>`;
};
routes.wsview = async () => {
  const { data: x, error } = await sb.from('worksheet_entries').select('*').eq('id', qs().get('id')).single();
  if (error) throw error;
  const a = x.answers || {};
  return `
  <div class="band"><div class="toprow"><button class="pill" data-act="back" style="padding:0 14px">‹ 返回</button></div><h1>${esc((WS[x.kind] || { title: x.kind }).title)}</h1><div class="sub">${dayLabel(twDate(x.created_at))}${a.week ? ' · 第 ' + a.week + ' 週' : ''}</div></div>
  <div class="sec">
    ${(a.q || []).map((q, i) => `<div class="card"><div class="hint" style="font-weight:700">${esc(q)}</div><div style="font-size:15px;line-height:1.7;white-space:pre-wrap;margin-top:4px">${esc((a.a || [])[i] || '—')}</div></div>`).join('')}
    ${wsShareLine(a) ? `<div class="card" style="font-size:15px">${wsShareLine(a)}</div>` : ''}
    <div class="hint">${({ class: '分享給同學', teacher: '只給老師看', private: '只有自己' }[x.visibility] || '')}</div>
    ${x.user_id === S.session.user.id ? `<button class="link" data-act="ws-del" data-id="${x.id}" style="color:#9b3b2e">刪除這份</button>` : ''}
  </div>`;
};

// ---------- everyone ----------
function moodReportSheet(pid) {
  const o = document.createElement('div'); o.className = 'sheet-wrap'; o.id = 'sheet';
  o.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-h"><h3 id="sheet-h">回報這則分享</h3>
    <p style="font-size:16px;margin:0;color:var(--ink2)">老師會收到通知去看。不會讓任何人知道是你回報的。</p>
    <div class="wishpick">${[['worried', '我擔心這位同學'], ['hurtful', '內容讓人不舒服'], ['other', '其他']].map(([k, l]) => `<button class="chip" data-r="${k}">${l}</button>`).join('')}</div>
    <button class="btn soft block" data-sheet="close">取消</button></div>`;
  document.body.appendChild(o);
  o.addEventListener('click', async ev => { const r = ev.target.closest('[data-r]');
    if (r) { const { error } = await sb.rpc('report_mood', { p_post: pid, p_comment: null, p_reason: r.dataset.r }); if (error) return toast(niceErr(error));
      o.remove(); toast(r.dataset.r === 'worried' ? '謝謝你的關心，老師會去看 ♡' : '收到了，老師會去看'); return; }
    if (ev.target === o || ev.target.closest('[data-sheet=close]')) o.remove(); });
}
async function moodView(seg, cid, alumni = false) {
  const { data, error } = alumni ? await sb.rpc('alumni_mood_feed') : await sb.rpc('mood_feed', { p_class: cid }); if (error) throw error;
  const posts = (Array.isArray(data) ? data : []).filter(x => !(alumni && qs().get('f') === 'mine') || (S.myClassIds || []).includes(x.class_id));
  const isT = !alumni && actsTeacher() && (S.teaching || []).some(c => c.id === cid);
  const inClassNow = !alumni && S.klass && !(S.klass.ends_on && S.klass.ends_on < todayTW());
  const who = x => x.mine ? (x.anonymous ? '你（匿名）' : '你') : x.author ? esc(x.author) : '匿名的同學';
  const RR = { hurtful: '讓人不舒服', worried: '擔心這位同學', other: '其他' };
  const cards = posts.map(x => `<div class="card moodpost" id="m-${x.id}">
      <div class="between"><span class="moodwho ${x.author && !x.anonymous ? '' : 'anon'}">${x.author_id && !x.anonymous ? avatar(x.author_id, x.author, 36) : '<span class="av anon">?</span>'}<b>${who(x)}</b>${alumni && x.current_student ? '<span class="atttag sm">正在上課的同學</span>' : ''}</span><span class="hint" style="white-space:nowrap">${ago(x.created_at)}</span></div>
      ${isT && x.reports && x.reports.length ? `<div class="moodflag"><b>有同學回報：${[...new Set(x.reports.map(r => RR[r.reason] || r.reason))].join('、')}</b><span>看一下內容。需要的話可以刪除，或在下面留言關心、提醒大家撥打求助專線。</span><button class="link" data-act="mood-ok" data-id="${x.id}">處理好了</button></div>` : ''}
      <div class="moodbody">${esc(x.body)}</div>
      ${x.comments.length ? `<div class="moodcs">${x.comments.map(c => `<div class="moodc"><b>${c.by_poster && x.anonymous && !c.author ? '分享的人' : who(c)}</b> ${esc(c.body)}${c.mine || isT ? ` <button class="link" data-act="mood-del" data-id="${c.id}" style="font-size:13px">刪除</button>` : ''}</div>`).join('')}</div>` : ''}
      <form class="moodform" data-form="moodc" data-pid="${x.id}"><input class="input" name="body" maxlength="300" placeholder="溫柔地回應…" aria-label="留言" style="min-height:42px;font-size:16px">
        <label class="anonchk"><input type="checkbox" name="anon" checked>匿名留言</label><button class="btn" type="submit" style="min-height:42px;padding:0 14px;flex:none;white-space:nowrap">送出</button></form>
      <div class="moodacts">${!x.mine && !isT ? `<button class="link" data-act="mood-report" data-id="${x.id}" style="font-size:14px">回報</button>` : ''}${x.mine || isT ? `<button class="link" data-act="mood-del" data-id="${x.id}" style="font-size:14px">刪除這則</button>` : ''}</div>
    </div>`).join('');
  return `
  <div class="band"><h1>${alumni ? '校友圈' : '心情分享'}</h1><div class="sub">${alumni ? '結業的學長姐們，在這裡繼續一起練習。' : '今天發生了什麼？說給同學聽。'}</div></div>
  <div class="sec">
    ${seg}
    ${isT ? '<div class="hint" style="font-size:16px">你是這班的老師：可以發文、留言、刪除，或處理同學的回報。選匿名的人是誰，老師也看不到。</div>' : ''}
    ${`<form class="card moodnew" data-form="mood" data-alumni="${alumni ? 1 : ''}">
      <b style="font-size:18px">寫下今天的一件事</b>
      <textarea class="input" name="body" maxlength="500" rows="3" placeholder="例如：今天塞車快遲到，但在車上做了三次呼吸，心慢慢靜下來。" style="font-size:17px"></textarea>
      <div class="anonseg" role="radiogroup" aria-label="要不要讓大家知道是你">
        <label><input type="radio" name="anon" value="1" checked><span>匿名分享</span></label>
        <label><input type="radio" name="anon" value=""><span>顯示我的名字</span></label></div>
      ${!alumni && S.alumni ? '<label class="anonchk big"><input type="checkbox" name="alum">也分享到校友圈（所有結業的學長姐都看得到）</label>' : ''}
      ${alumni ? '<div class="hint" style="font-size:15px">在這裡寫的，所有結業的學長姐都看得到，也會出現在你們班的心情分享。</div>' : ''}
      <div class="hint" style="font-size:15px">選匿名，同學和老師在 App 裡都看不到是你。每一則留言也可以自己選要不要匿名。看到讓人不舒服、或讓你擔心的內容，可以按「回報」，老師會去看。</div>
      <button class="btn block">分享</button>
      <a class="helpmini" href="#/help">很難受的時候，看這裡 ›</a>
    </form>`}
    ${cards || '<div class="empty">還沒有人分享。說說今天的一件小事吧。</div>'}
    <div style="height:16px"></div>
  </div>`;
}
// ---------- 校友圈的老樹：這週有練習的校友，念獸回來坐在坐墊上 ----------
const ALUM_TREE = { img: 'img/alumni-tree.jpg', ratio: '1122/1402', size: 15.5,
  seats: [[21.9, 65.1], [77.9, 65.1], [13.5, 54.4], [86.5, 54.8], [21.2, 45.1], [78.8, 45.4], [36.4, 39.1], [63.5, 39.1]] };
let ALT = [];
async function alumTreeHtml() {
  const { data, error } = await sb.rpc('alumni_tree');
  ALT = !error && Array.isArray(data) ? data : [];
  const T = ALUM_TREE, n = ALT.length;
  const mons = ALT.slice(0, T.seats.length).map((x, k) => { const [l, t] = T.seats[k]; const c = x.creature;
    const i = c ? creatureInfo(c) : null; const img = i && i.img ? i.img.replace(/^\//, '') : 'img/egg.png';
    return `<button class="tmon ${x.mine ? 'me' : ''}" style="left:${l}%;top:${t}%;z-index:${Math.round(t)};--d:${(k % 4) * .6}s" data-act="alum-seat" data-i="${k}" aria-label="${esc(x.mine ? '你' : x.name)}，這週練習了 ${x.days} 天">
      <img src="${esc(img)}" alt="" style="${c && c.golden ? 'filter:sepia(.5) saturate(2)' : ''}">${x.mine ? '<span class="tme">你</span>' : ''}</button>`; }).join('');
  return `<div class="alumtree" style="aspect-ratio:${T.ratio};background-image:url(${T.img});--ms:${T.size}%" role="group" aria-label="校友的老樹">${mons}</div>
    ${n > T.seats.length ? `<button class="treemorebtn" data-act="alum-all">還有 <b>${n - T.seats.length}</b> 位學長姐這週也回來了 ›</button>` : ''}
    <a class="treemorebtn forestlink" href="#/forest">🌳 老樹下的森林：校友們放回來的念獸和留言 ›</a>
    <a class="treemorebtn forestlink" href="#/course?v=signup">🎐 最新工作坊：回來和大家一起練習 ›</a>
    <div class="alumtreecap">${n ? `這週有 <b>${n}</b> 位學長姐回到樹下練習。點一下念獸，看看是誰。` : '這週還沒有人回來坐。練習之後，你的念獸就會坐到樹下。'}${n && !ALT.some(x => x.mine) ? '<br>你練習之後（選「班上同學看得到」），你的念獸也會來坐。' : ''}</div>`;
}
function alumAllSheet() {
  const o = document.createElement('div'); o.className = 'sheet-wrap'; o.id = 'sheet';
  o.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-h"><h3 id="sheet-h">這週回到樹下的學長姐</h3>
    <div class="treelist">${ALT.map((x, k) => { const c = x.creature; const i = c ? creatureInfo(c) : null;
      return `<button class="treeli" data-i="${k}"><img src="${esc(i && i.img ? i.img.replace(/^\//, '') : 'img/egg.png')}" alt=""><b>${esc(x.mine ? '你' : x.name)}</b><span>${x.days} 天</span></button>`; }).join('')}</div>
    <button class="btn soft block" data-sheet="close">關閉</button></div>`;
  document.body.appendChild(o);
  o.addEventListener('click', ev => { const li = ev.target.closest('[data-i]');
    if (li) { o.remove(); return alumSeatSheet(Number(li.dataset.i)); }
    if (ev.target === o || ev.target.closest('[data-sheet=close]')) o.remove(); });
}
function alumSeatSheet(k) {
  const x = ALT[k]; if (!x) return;
  const c = x.creature, i = c ? creatureInfo(c) : null;
  const o = document.createElement('div'); o.className = 'sheet-wrap'; o.id = 'sheet';
  o.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-h">
    ${c ? creatureImg(c, 120, { full: true }) : ''}
    <h3 id="sheet-h">${x.mine ? '你回來坐了' : esc(x.name)}</h3>
    <div class="hint" style="font-size:16px;margin:0">${x.class_name ? esc(x.class_name) + ' · ' : ''}${i ? esc(i.name) + '陪著' : ''}</div>
    <p style="font-size:18px;margin:0">這週練習了 <b>${x.days}</b> 天，一共 <b>${x.minutes}</b> 分鐘</p>
    <div class="row" style="gap:6px;flex-wrap:wrap;justify-content:center">${(x.types || []).map(t => `<span class="chip sm" style="pointer-events:none">${esc(typeName(t))}</span>`).join('')}</div>
    ${x.mine ? '<div class="hint" style="font-size:16px">學長姐們也看得到你回來了 ♡</div>' : `<button class="btn block" data-wishto="${esc(x.user_id)}">送一句祝福給${esc(x.name)}</button>`}
    <button class="btn soft block" data-sheet="close">關閉</button></div>`;
  document.body.appendChild(o);
  o.addEventListener('click', ev => {
    if (ev.target.closest('[data-wishto]')) { o.remove(); return wishSheet(x.user_id, x.name); }
    if (ev.target === o || ev.target.closest('[data-sheet=close]')) o.remove(); });
}
async function alumniView(seg) {
  const sub = qs().get('s') || '';
  const fm = qs().get('f') === 'mine', base = '#/group?v=alumni' + (sub ? '&s=' + sub : '');
  const subseg = (await alumTreeHtml()) + `<div class="segtabs sub"><a href="#/group?v=alumni${fm ? '&f=mine' : ''}" class="${sub ? '' : 'on'}">練習</a><a href="#/group?v=alumni&s=mood${fm ? '&f=mine' : ''}" class="${sub === 'mood' ? 'on' : ''}">心情</a></div>
    <div class="alumfilter" role="group" aria-label="要看哪些人"><a href="${base}" class="chip ${fm ? '' : 'on'}" aria-pressed="${!fm}">全部校友</a><a href="${base}&f=mine" class="chip ${fm ? 'on' : ''}" aria-pressed="${fm}">只看我們班</a></div>`;
  if (sub === 'mood') return (await moodView(seg + subseg, null, true));
  seg = seg + subseg;
  const [f, n] = await Promise.all([sb.rpc('alumni_feed', { p_limit: 40 }), sb.rpc('alumni_count')]);
  if (f.error) throw f.error;
  const mineOnly = qs().get('f') === 'mine';
  const rows = (Array.isArray(f.data) ? f.data : []).filter(x => !mineOnly || (S.myClassIds || []).includes(x.class_id));
  for (const x of rows) { memberName[x.user_id] = x.nickname; if (x.family_id && x.user_id !== S.session.user.id) AV[x.user_id] = { family_id: x.family_id, stage: x.stage, variant_id: x.variant_id }; }
  const ids = rows.map(x => x.id); let reacts = [], comms = [];
  if (ids.length) { const [r, c] = await Promise.all([sb.from('reactions').select('*').in('session_id', ids), sb.from('comments').select('*').in('session_id', ids).order('created_at')]); reacts = r.data || []; comms = c.data || []; }
  const me = S.session.user.id;
  const cards = rows.map(x => { const rs = reacts.filter(r => r.session_id === x.id); const cs = comms.filter(c => c.session_id === x.id);
    return `<div class="card" id="p-${x.id}">
      <div class="between"><span class="postwho">${avatar(x.user_id, x.nickname, 40)}<span style="font-size:15px"><b>${esc(x.nickname)}</b> · ${esc(x.custom_name || typeName(x.practice_type))} ${x.actual_min} 分鐘${x.class_name ? `<br><span class="hint" style="font-size:13px">${esc(x.class_name)}</span>` : ''}${x.current_student ? ' <span class="atttag sm">正在上課的同學</span>' : ''}</span></span><span class="hint" style="white-space:nowrap">${ago(x.created_at)}</span></div>
      ${x.note ? `<div style="font-size:15px;line-height:1.6;margin-top:6px">${esc(x.note)}</div>` : ''}
      ${x.attitude && S.att && S.att[x.attitude] ? `<div style="margin-top:6px"><span class="atttag sm">${esc(S.att[x.attitude].name_zh)}</span></div>` : ''}
      <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:8px">${STICKERS.map(k => { const c = rs.filter(r => r.sticker === k).length; const mine = rs.some(r => r.sticker === k && r.user_id === me); return `<button class="stk ${mine ? 'on' : ''}" aria-pressed="${mine}" data-act="react" data-sid="${x.id}" data-k="${k}">${k}${c ? ' ' + c : ''}</button>`; }).join('')}</div>
      ${cs.length ? `<div style="margin-top:8px;display:flex;flex-direction:column;gap:4px">${cs.map(c => `<div style="font-size:14px;line-height:1.5;background:var(--bg);border-radius:10px;padding:6px 10px"><b>${esc(memberName[c.user_id] || '校友')}</b> ${esc(c.body)}</div>`).join('')}</div>` : ''}
      <form class="row" data-form="comment" data-sid="${x.id}" style="margin-top:8px;gap:6px"><input class="input" name="body" maxlength="300" placeholder="留言給${esc(x.nickname)}…" aria-label="留言" style="min-height:40px;font-size:15px"><button class="btn" type="submit" style="min-height:40px;padding:0 14px;flex:none;white-space:nowrap">送出</button></form>
    </div>`; }).join('');
  return `
  <div class="band"><h1>校友圈</h1><div class="sub">所有結業學員一起練習 · ${n.data || 0} 位校友</div>
    <div class="sub" style="font-size:14px">八週結束了，練習還在繼續。這裡只有結業的學員看得到。</div></div>
  <div class="sec">
    ${seg}
    ${hint('alumni', '老樹下坐著這週有練習的校友，點念獸可以看是誰、送一句祝福。練習完選「分享給大家」，再勾「也分享到校友圈」，所有屆的校友就看得到；沒有勾的，只有你們班的同學看得到。上面可以切換「全部校友」或「只看我們班」。')}
    ${cards || '<div class="empty">校友圈還很安靜。分享一則練習，當第一個吧！</div>'}
    <div style="height:16px"></div>
  </div>`;
}
routes.group = async () => {
  if (!S.klass && actsTeacher() && tcid()) {
    const tb = `<div class="toprow" style="margin-bottom:4px"><a class="pill" href="#/teacher" style="padding:0 14px">‹ 老師後台</a></div>`;
    return (await moodView('', tcid())).replace('<div class="band">', '<div class="band">' + tb);
  }
  if (!S.klass) return go('#/join');
  const cid = S.klass.id;
  const alumniMe = !!S.alumni;
  const v = qs().get('v') || '';
  const tabs = [['', '練習分享'], ['mood', '心情分享']].concat(alumniMe ? [['alumni', '校友圈']] : []);
  const switcher = (S.myActive || []).length > 1 ? `<div class="classpick" role="group" aria-label="看哪一班的同學"><span>看哪一班：</span>${S.myActive.map(x => `<button class="chip ${x.class_id === cid ? 'on' : ''}" aria-pressed="${x.class_id === cid}" data-act="pick-class" data-id="${x.class_id}">${esc(x.classes.name)}</button>`).join('')}</div>
    <div class="hint" style="font-size:15px;margin:0 0 8px">你同時在 ${S.myActive.length} 個班。你的分享會出現在每一班，兩邊的同學都看得到。</div>` : '';
  const seg = switcher + `<div class="segtabs" style="grid-template-columns:repeat(${tabs.length},1fr)">${tabs.map(([k, l]) => `<a href="#/group${k ? '?v=' + k : ''}" class="${v === k ? 'on' : ''}">${l}</a>`).join('')}</div>`;
  if (alumniMe && v === 'alumni') return alumniView(seg);
  if (v === 'mood') return moodView(seg, cid);
  // 同時上好幾班的同學：在這班上課期間做的練習，也會出現在這班
  const [sum, feed, ws] = await Promise.all([
    sb.rpc('class_summary', { p_class: cid }),
    sb.rpc('class_practice_feed', { p_class: cid }),
    sb.rpc('class_worksheet_feed', { p_class: cid })
  ]);
  for (const r of [sum, feed, ws]) if (r.error) throw r.error;
  const sm = sum.data;
  await loadAvatars(cid);
  const sentQ = await sb.rpc('my_sent_wishes_today'); const sentTo = new Set((Array.isArray(sentQ.data) ? sentQ.data : []).map(x => x.to_user));
  const mates = sm.members.filter(m => m.user_id !== S.session.user.id);
  const wishBox = mates.length ? `<div class="card wishbox"><b style="font-size:18px">偷偷送一句祝福 <span class="atttag sm">慈心</span></b>
    <div class="hint" style="font-size:16px">選一位同學，送他一句祝福。對方會收到，但不會知道是誰送的。每天最多送 3 句。</div>
    <div class="tg-mates">${mates.map(m => `<button class="tg-mate ${sentTo.has(m.user_id) ? 'sent' : ''}" data-act="wish-to" data-u="${m.user_id}" data-name="${esc(m.nickname)}">${avatar(m.user_id, m.nickname, 52)}<span>${esc(m.nickname)}${sentTo.has(m.user_id) ? '<br><small>今天送過了 ♡</small>' : ''}</span></button>`).join('')}</div></div>` : '';
  sm.members.forEach(m => memberName[m.user_id] = m.nickname);
  if (sm.teacher) memberName[sm.teacher.user_id] = sm.teacher.name + ' 老師';
  const ids = feed.data.map(x => x.id);
  let reacts = [], comms = [];
  if (ids.length) {
    const [r, c] = await Promise.all([sb.from('reactions').select('*').in('session_id', ids), sb.from('comments').select('*').in('session_id', ids).order('created_at')]);
    reacts = r.data || []; comms = c.data || [];
  }
  const me = S.session.user.id;
  const goal = Math.max(1, sm.members.length) * 150;
  const todayN = sm.members.filter(m => m.today).length;
  const posts = [
    ...feed.data.map(x => ({ at: x.created_at, html: post(x) })),
    ...ws.data.map(x => ({ at: x.created_at, html: `<div class="card"><div class="between"><span style="font-size:14px"><b>${esc(memberName[x.user_id] || '同學')}</b> · ${esc((WS[x.kind] || { title: x.kind }).title)}</span><span class="hint">${ago(x.created_at)}</span></div><div style="font-size:15px;line-height:1.6;margin-top:6px">${esc(((x.answers || {}).a || []).find(v => v) || '')}</div><a class="link" href="#/wsview?id=${x.id}" style="font-size:13px">看全部</a></div>` }))
  ].sort((a, b) => b.at.localeCompare(a.at));
  function post(x) {
    const rs = reacts.filter(r => r.session_id === x.id);
    const cs = comms.filter(c => c.session_id === x.id);
    return `<div class="card" id="p-${x.id}">
      <div class="between"><span class="postwho">${avatar(x.user_id, memberName[x.user_id], 40)}<span style="font-size:15px"><b>${esc(memberName[x.user_id] || '同學')}</b> · ${esc(x.custom_name || typeName(x.practice_type))} ${x.actual_min} 分鐘</span></span><span class="hint" style="white-space:nowrap">${ago(x.created_at)}</span></div>
      ${x.note ? `<div style="font-size:15px;line-height:1.6;margin-top:6px">${esc(x.note)}</div>` : ''}
      <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:8px">${STICKERS.map(k => { const n = rs.filter(r => r.sticker === k).length; const mine = rs.some(r => r.sticker === k && r.user_id === me); return `<button class="stk ${mine ? 'on' : ''}" aria-pressed="${mine}" data-act="react" data-sid="${x.id}" data-k="${k}">${k}${n ? ' ' + n : ''}</button>`; }).join('')}</div>
      ${cs.length ? `<div style="margin-top:8px;display:flex;flex-direction:column;gap:4px">${cs.map(c => `<div style="font-size:14px;line-height:1.5;background:var(--bg);border-radius:10px;padding:6px 10px"><b>${esc(memberName[c.user_id] || '同學')}</b> ${esc(c.body)}${c.user_id === me ? ` <button class="link" data-act="cdel" data-id="${c.id}" style="min-height:0;font-size:12px">刪除</button>` : ''}</div>`).join('')}</div>` : ''}
      <form class="row" data-form="comment" data-sid="${x.id}" style="margin-top:8px;gap:6px"><input class="input" name="body" maxlength="300" placeholder="留言給${esc(memberName[x.user_id] || '同學')}…" aria-label="留言" style="min-height:40px;font-size:15px"><button class="btn" type="submit" style="min-height:40px;padding:0 14px;font-size:14px;flex:none;white-space:nowrap">送出</button></form>
    </div>`;
  }
  return `
  <div class="band">
    <h1>大家的練習</h1>
    <div class="sub" style="font-size:13px">${esc(S.klass.name)} · 只有同班同學和老師看得到</div>
    <div><b style="font-size:26px">${sm.week_total.toLocaleString()}</b> <span class="sub">／ ${goal.toLocaleString()} 分鐘 · 這一週全班</span></div>
    <div class="bar" style="background:rgba(255,255,255,.25)"><i style="width:${Math.min(100, sm.week_total / goal * 100)}%;background:#ecebc9"></i></div>
    <div class="sub" style="font-size:13px">練習沒有比賽，每一分鐘都算進全班的一起。</div>
  </div>
  <div class="sec">
    ${seg}
    ${hint('group', '同學選「分享給大家」的練習會出現在這裡。可以給一個貼圖或留言，彼此陪伴。')}
    <div class="between"><h2>今天練習了</h2><span class="hint">${todayN}／${sm.members.length} 位</span></div>
    <div class="row" style="flex-wrap:wrap;gap:10px">${sm.members.map(m => `<div style="display:flex;flex-direction:column;align-items:center;gap:3px;width:62px;font-size:14px;text-align:center">${avatar(m.user_id, m.nickname, 48, m.today)}<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;width:100%">${esc(m.nickname)}</span></div>`).join('')}</div>
    ${wishBox}
    <h2>大家的分享</h2>
    ${posts.length ? posts.map(p => p.html).join('') : '<div class="empty">還沒有人分享。你可以當第一個！</div>'}
    <div style="height:8px"></div>
  </div>`;
};

// ---------- tasks (shown on companion page) ----------
async function tasksHTML() {
  const { data, error } = await sb.rpc('my_tasks');
  if (error) return '';
  const row = t => { const done = t.progress >= t.target; return `<div class="card" style="display:flex;align-items:center;gap:10px;padding:10px 12px">
    <img src="img/egg.png" alt="" style="width:32px;height:32px;object-fit:contain;${t.golden ? 'filter:sepia(1) saturate(4) hue-rotate(5deg)' : ''}">
    <div style="flex:1"><div style="font-size:15px">${esc(t.title)}</div><div class="bar" style="margin-top:6px;height:6px"><i style="width:${Math.min(100, t.progress / t.target * 100)}%"></i></div><div class="hint" style="font-size:12px;margin-top:2px">${Math.min(t.progress, t.target)}／${t.target} · ${t.golden ? '金蛋' : '+' + t.reward_eggs + ' 顆蛋'}</div></div>
    ${t.claimed ? '<span class="hint">已領取</span>' : done ? `<button class="btn" data-act="claim" data-id="${t.id}" style="min-height:40px;padding:0 14px;font-size:14px">領取</button>` : t.kind === 'intention' ? `<button class="btn soft" data-act="int-open" style="min-height:40px;padding:0 14px;font-size:14px">去寫</button>` : ''}</div>`; };
  const wk = data.filter(t => t.period === 'weekly'), mo = data.filter(t => t.period === 'monthly');
  return `<h2>本週任務</h2><div class="hint">每週一更新 · 完成一個 +1 蛋</div>${wk.map(row).join('')}<h2>本月任務</h2>${mo.map(row).join('')}`;
}

// ---------- messages: shared ----------
let chatChannel = null;
const timeLabel = iso => { const d = twDate(iso); const t = new Date(iso).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Taipei' }); return (d === todayTW() ? '' : dayLabel(d).replace(/^.* · /, '') + ' ') + t; };
async function attachMap(msgs) {
  const sIds = [...new Set(msgs.map(m => m.attached_session_id).filter(Boolean))];
  const wIds = [...new Set(msgs.map(m => m.attached_worksheet_id).filter(Boolean))];
  const [s, w] = await Promise.all([
    sIds.length ? sb.from('practice_sessions').select('*').in('id', sIds) : { data: [] },
    wIds.length ? sb.from('worksheet_entries').select('*').in('id', wIds) : { data: [] }]);
  const map = {}; (s.data || []).forEach(x => map[x.id] = { kind: 's', x }); (w.data || []).forEach(x => map[x.id] = { kind: 'w', x });
  return map;
}
function attHTML(a) {
  if (!a) return '';
  if (a.kind === 's') { const x = a.x; return `<div class="att"><b>${esc(x.custom_name || typeName(x.practice_type))} · ${x.actual_min} 分鐘</b><span>${dayLabel(x.practiced_on)}</span>${x.note ? `<p>${esc(x.note)}</p>` : ''}</div>`; }
  const x = a.x, ans = x.answers || {};
  return `<div class="att"><b>${esc((WS[x.kind] || { title: x.kind }).title)}${ans.week ? ' · 第 ' + ans.week + ' 週' : ''}</b>${(ans.q || []).map((q, i) => ans.a && ans.a[i] ? `<p><small>${esc(q)}</small><br>${esc(ans.a[i])}</p>` : '').join('')}${wsShareLine(ans) ? `<p><small>${wsShareLine(ans)}</small></p>` : ''}</div>`;
}
function msgHTML(m, me, att, otherName) {
  const mine = m.sender_id === me;
  return `<div class="msg ${mine ? 'mine' : ''}" data-mid="${m.id}">${mine ? '' : `<div class="who">${esc(otherName)}</div>`}<div class="bub">${m.body ? esc(m.body).replace(/\n/g, '<br>') : ''}${attHTML(att[m.attached_session_id || m.attached_worksheet_id])}</div><div class="when">${timeLabel(m.created_at)}${mine && m.read_at ? ' · 已讀' : ''}</div></div>`;
}
function listenMessages(filter, onNew) {
  if (chatChannel) sb.removeChannel(chatChannel);
  chatChannel = sb.channel('msgs-' + Date.now()).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter }, p => onNew(p.new)).subscribe();
}
async function appendMsg(m, otherName) {
  const box = document.getElementById('chat'); if (!box || box.querySelector(`[data-mid="${m.id}"]`)) return;
  const att = await attachMap([m]);
  box.querySelector('.empty')?.remove();
  box.insertAdjacentHTML('beforeend', msgHTML(m, S.session.user.id, att, otherName));
  window.scrollTo(0, document.body.scrollHeight);
  if (m.sender_id !== S.session.user.id) sb.from('messages').update({ read_at: new Date().toISOString() }).eq('id', m.id).then(() => refreshBadge());
}
let pendingAtt = null;
function composer(studentId, hintText) {
  pendingAtt = null;
  return `<form class="composer" data-form="msg" data-student="${studentId}">
    <div id="attchip"></div>
    <div class="row" style="gap:8px;align-items:flex-end">
      ${studentId === S.session.user.id ? '<button type="button" class="round" data-act="att" aria-label="附上一筆練習或學習單" style="font-size:20px">＋</button>' : ''}
      <textarea class="input" name="body" rows="1" maxlength="2000" placeholder="${esc(hintText)}" aria-label="訊息"></textarea>
      <button class="btn" type="submit" style="min-height:46px;padding:0 16px;flex:none">送出</button>
    </div></form>`;
}
async function attPicker() {
  const me = S.session.user.id;
  const [s, w] = await Promise.all([
    sb.from('practice_sessions').select('*').eq('user_id', me).order('created_at', { ascending: false }).limit(8),
    sb.from('worksheet_entries').select('*').eq('user_id', me).order('created_at', { ascending: false }).limit(8)]);
  const items = [...(s.data || []).map(x => ({ k: 's', id: x.id, at: x.created_at, t: (x.custom_name || typeName(x.practice_type)) + ' · ' + x.actual_min + ' 分鐘', d: x.note || '' })),
    ...(w.data || []).map(x => ({ k: 'w', id: x.id, at: x.created_at, t: (WS[x.kind] || { title: x.kind }).title, d: ((x.answers || {}).a || []).find(v => v) || '' }))].sort((a, b) => b.at.localeCompare(a.at));
  const o = document.createElement('div'); o.className = 'sheet-wrap'; o.id = 'sheet';
  o.innerHTML = `<div class="sheet bag" role="dialog" aria-modal="true" aria-labelledby="sheet-h"><h3 id="sheet-h">附上一筆紀錄</h3>
    ${items.length ? items.map(i => `<button class="nrow" data-pick="${i.k}:${i.id}" style="flex-direction:column;align-items:flex-start;padding:10px 16px;width:100%"><b style="font-size:16px">${esc(i.t)}</b><span class="hint">${dayLabel(twDate(i.at))}${i.d ? ' · ' + esc(i.d.slice(0, 30)) : ''}</span></button>`).join('') : '<div class="empty">還沒有練習或學習單</div>'}
    <button class="btn soft block" data-sheet="close">取消</button></div>`;
  document.body.appendChild(o);
  o.addEventListener('click', ev => {
    const p = ev.target.closest('[data-pick]');
    if (p) { const [k, id] = p.dataset.pick.split(':'); const it = items.find(i => i.id === id); pendingAtt = { k, id };
      document.getElementById('attchip').innerHTML = `<div class="attchip">附上：${esc(it.t)} <button type="button" class="link" data-act="att-x" style="min-height:0">取消</button></div>`; o.remove(); return; }
    if (ev.target === o || ev.target.closest('[data-sheet=close]')) o.remove();
  });
}
async function refreshBadge() {
  if (!S.session || !S.profile) return;
  const me = S.session.user.id; const isT = actsTeacher();
  let q = sb.from('messages').select('id', { count: 'exact', head: true }).neq('sender_id', me).is('read_at', null);
  q = isT ? q.in('class_id', S.teaching.map(c => c.id).concat(['00000000-0000-0000-0000-000000000000'])) : q.eq('student_id', me);
  const { count } = await q;
  const a = document.querySelector(`nav.tabs a[href="#/${isT ? 'teacher' : 'chat'}"]`);
  if (a) { a.querySelector('.dot')?.remove(); if (count) a.insertAdjacentHTML('beforeend', `<span class="dot" aria-label="${count} 則未讀">${count}</span>`); }
}

// ---------- student: talk to teacher ----------
routes.chat = async () => {
  if (actsTeacher()) return go('#/teacher?tab=inbox');
  if (!S.klass) return go('#/join');
  const me = S.session.user.id, cid = S.klass.id;
  const [ms, tp] = await Promise.all([
    sb.from('messages').select('*').eq('class_id', cid).eq('student_id', me).order('created_at'),
    sb.from('profiles').select('display_name').eq('id', S.klass.teacher_id).maybeSingle()]);
  if (ms.error) throw ms.error;
  const tname = ((tp.data && tp.data.display_name) || '') + ' 老師';
  const att = await attachMap(ms.data);
  sb.from('messages').update({ read_at: new Date().toISOString() }).eq('class_id', cid).eq('student_id', me).neq('sender_id', me).is('read_at', null).then(() => refreshBadge());
  setTimeout(() => { window.scrollTo(0, document.body.scrollHeight); listenMessages(`student_id=eq.${me}`, m => appendMsg(m, tname)); }, 0);
  return `
  <div class="band"><h1>和${esc(tname)}說話</h1><div class="sub" style="font-size:14px">只有你和老師看得到這裡的對話</div></div>
  <div class="sec chatsec">${teacherStrip()}
    ${hint('chat', '練習時的疑問、卡住的地方、想分享的心得，都可以寫給老師。按「＋」可以附上一筆練習或學習單。')}
    <a class="helpmini" href="#/help">老師不一定會馬上看到訊息。很難受的時候，看這裡 ›</a>
    <div class="chat" id="chat">${ms.data.length ? ms.data.map(m => msgHTML(m, me, att, tname)).join('') : '<div class="empty">還沒有對話。寫一句話給老師吧。</div>'}</div>
  </div>
  ${composer(me, '寫給老師…')}`;
};

// ---------- teacher back office ----------
const tcid = () => { let c = store.get('tc', null); if (!S.teaching.find(x => x.id === c)) c = S.teaching[0] && S.teaching[0].id; return c; };
function teacherHeader(tab, extra = '') {
  const cid = tcid(); const cls = S.teaching.find(c => c.id === cid);
  const tabs = [['overview', '全班狀況'], ['students', '學生'], ['inbox', '訊息'], ['audio', '音檔'], ['classes', '班級']];
  return `<div class="band">
    <div class="toprow"><img class="logo" src="img/logo.png" alt="正念空間">${S.member ? '<a class="pill" href="#/today" style="padding:0 14px">我的練習 ›</a>' : '<button class="pill" data-act="logout" style="padding:0 14px">登出</button>'}</div>
    <div class="between" style="align-items:center"><h1>老師後台</h1><a class="pill" href="#/tguide" style="padding:0 14px">使用說明</a></div>
    ${S.teaching.length > 1 ? `<label class="tsellab" for="tsel">現在看的班級</label><select class="input tsel" id="tsel" data-act-change="tc" aria-label="選擇班級">${S.teaching.map(c => `<option value="${c.id}" ${c.id === cid ? 'selected' : ''}>${esc(c.name)}（${esc(c.code)}）</option>`).join('')}</select>` : cls ? `<div class="sub">${esc(cls.name)} · 班級代碼 <b style="letter-spacing:.12em">${esc(cls.code)}</b></div>` : ''}
    <div class="ttabs">${tabs.map(([k, l]) => `<a href="#/teacher?tab=${k}" class="${tab === k ? 'on' : ''}" ${tab === k ? 'aria-current="page"' : ''}>${l}${extra && k === 'inbox' ? extra : ''}</a>`).join('')}</div>
  </div>`;
}
async function classUnread(cid) {
  const { data } = await sb.from('messages').select('student_id').eq('class_id', cid).neq('sender_id', S.session.user.id).is('read_at', null);
  const m = {}; (data || []).forEach(x => m[x.student_id] = (m[x.student_id] || 0) + 1); return m;
}
async function teacherOverview(cid) {
  const [{ data, error }, rc] = await Promise.all([sb.rpc('class_overview', { p_class: cid }), sb.rpc('mood_report_count', { p_class: cid })]);
  if (error) throw error;
  const reportN = typeof rc.data === 'number' ? rc.data : 0;
  const st = data.students || []; const today = todayTW();
  const gap = d => d ? Math.round((new Date(today) - new Date(d)) / 864e5) : null;
  const quiet = st.filter(x => x.last_on == null || gap(x.last_on) >= 3);
  const oneType = st.filter(x => { const t = x.types_14 || {}; const k = Object.keys(t); const n = Object.values(t).reduce((a, b) => a + b, 0); return k.length === 1 && n >= 3; });
  const att = data.attitudes_week || {}; const attMax = Math.max(1, ...Object.values(att));
  const tname = k => esc(typeName(k));
  const row = x => { const g = gap(x.last_on); const types = Object.entries(x.types_week || {});
    return `<div class="ovrow"><a class="ovwho" href="#/tstudent?id=${x.user_id}">${avatar(x.user_id, x.nickname, 44)}<span><b>${esc(x.nickname)}</b><small>${x.last_on == null ? '還沒有練習紀錄' : g === 0 ? '今天有練習' : g + ' 天前練習'}</small></span></a>
      <div class="ovnum"><b>${x.days_week}</b><small>天</small></div><div class="ovnum"><b>${x.min_week}</b><small>分鐘</small></div>
      <div class="ovtypes">${types.length ? types.map(([k, n]) => `<span>${tname(k)}${n > 1 ? ' ×' + n : ''}</span>`).join('') : '<span class="none">這週還沒練</span>'}</div></div>`; };
  return `<div class="sec">
    <div class="hint" style="font-size:15px">這週從 ${esc(data.week_start)} 開始。學生選「只有自己」的練習也算進分鐘數，但看不到內容。</div>
    ${reportN ? `<div class="ovalert"><b>心情分享有 ${reportN} 則被回報</b><small>同學回報了讓人擔心或不舒服的內容，請去看一下。</small><div><a href="#/group?v=mood">去心情分享看看 ›</a></div></div>` : ''}
    ${quiet.length ? `<div class="ovalert"><b>3 天以上沒有練習（${quiet.length} 位）</b><div>${quiet.map(x => `<a href="#/tstudent?id=${x.user_id}&tab=chat">${esc(x.nickname)}${x.last_on ? '（' + gap(x.last_on) + ' 天）' : '（還沒開始）'}</a>`).join('')}</div><small>點名字可以直接傳訊息關心。</small></div>` : '<div class="ok">這週大家都有在練習 ♡</div>'}
    ${oneType.length ? `<div class="ovalert soft"><b>兩週都只做同一種練習（${oneType.length} 位）</b><div>${oneType.map(x => `<a href="#/tstudent?id=${x.user_id}&tab=chat">${esc(x.nickname)}（${tname(Object.keys(x.types_14)[0])}）</a>`).join('')}</div><small>可以邀請他們試試別的練習，念獸也會多一個家族。</small></div>` : ''}
    <h2>每位學生這週</h2>
    <div class="card ovlist">${st.length ? st.map(row).join('') : '<div class="empty">這班還沒有學生。</div>'}</div>
    <h2>全班這週練到的態度</h2>
    <div class="card attmonth">${Object.keys(att).length ? `<div class="attbars">${(S.attitudes || []).map(a => `<div class="attbar ${att[a.id] ? '' : 'zero'}"><span>${esc(a.name_zh)}</span><i><b style="width:${(att[a.id] || 0) / attMax * 100}%"></b></i><em>${att[a.id] || ''}</em></div>`).join('')}</div><div class="hint" style="font-size:15px">上課時可以問問大家：最常練到的態度，在生活裡是什麼樣子？</div>` : '<div class="hint" style="font-size:16px">這週還沒有學生選「今天我注意到……」。</div>'}</div>
    <div style="height:16px"></div></div>`;
}
routes.teacher = async () => {
  if (S.profile.role !== 'teacher') return go('#/teacher-key');
  if (!store.get('tguide.' + S.session.user.id, null)) { store.set('tguide.' + S.session.user.id, 1); return go('#/tguide'); }
  const cid = tcid();
  const tab = qs().get('tab') || (cid ? 'overview' : 'classes');
  const unread = cid ? await classUnread(cid) : {};
  const totalUnread = Object.values(unread).reduce((a, b) => a + b, 0);
  const head = teacherHeader(tab, totalUnread ? ` <span class="dot">${totalUnread}</span>` : '');
  if (tab === 'roster') { const rc = qs().get('c') || cid; if (rc && rc !== cid) { store.set('tc', rc); } return teacherHeader('roster') + await teacherRoster(rc); }
  if (tab === 'classes' || !cid) return head + await teacherClasses();
  await loadAvatars(cid);
  if (tab === 'audio') return head + await teacherAudio();
  if (tab === 'overview') return head + await teacherOverview(cid);
  if (tab === 'inbox') {
    setTimeout(() => listenMessages(`class_id=eq.${cid}`, () => render()), 0);
    const [ms, mem] = await Promise.all([
      sb.from('messages').select('*').eq('class_id', cid).order('created_at', { ascending: false }).limit(400),
      sb.from('class_members').select('user_id,nickname').eq('class_id', cid)]);
    const names = Object.fromEntries((mem.data || []).map(m => [m.user_id, m.nickname || '同學']));
    const threads = []; const seen = new Set();
    for (const m of ms.data || []) if (!seen.has(m.student_id)) { seen.add(m.student_id); threads.push(m); }
    return head + `<div class="sec">${await teacherTogetherHTML()}${hint('tinbox', '學生寫給你的訊息都在這裡，有未讀的會排在最上面。點進去就能回覆。')}
      ${threads.length ? threads.sort((a, b) => (unread[b.student_id] || 0) - (unread[a.student_id] || 0)).map(m => `<a class="trow" href="#/tstudent?id=${m.student_id}&tab=chat">${avatar(m.student_id, names[m.student_id], 44, true)}
        <span class="trow-main"><b>${esc(names[m.student_id] || '同學')}</b><span class="hint">${m.sender_id === S.session.user.id ? '你：' : ''}${esc((m.body || '（附上一筆紀錄）').slice(0, 34))}</span></span>
        <span class="trow-side"><span class="hint">${timeLabel(m.created_at)}</span>${unread[m.student_id] ? `<span class="dot">${unread[m.student_id]}</span>` : ''}</span></a>`).join('') : '<div class="empty">還沒有學生傳訊息給你。</div>'}</div>`;
  }
  // students
  const cls = S.teaching.find(c => c.id === cid);
  const t = todayTW(), ws0 = weekStart(t);
  const [mem, ss] = await Promise.all([
    sb.from('class_members').select('user_id,nickname,joined_at').eq('class_id', cid).order('joined_at'),
    sb.rpc('teacher_minutes', { p_class: cid })]);
  const st = {};
  for (const x of ss.data || []) { const o = st[x.user_id] = st[x.user_id] || { wk: 0, days: new Set(), last: '' , total: 0 };
    o.total += x.actual_min; if (x.practiced_on >= ws0) { o.wk += x.actual_min; o.days.add(x.practiced_on); } if (x.practiced_on > o.last) o.last = x.practiced_on; }
  const pq = (mem.data || []).length ? await sb.from('profiles').select('id,is_admin').in('id', mem.data.map(m => m.user_id)) : { data: [] };
  const adminIds = new Set((pq.data || []).filter(x => x.is_admin).map(x => x.id));
  const mems = (mem.data || []).filter(m => m.user_id !== S.session.user.id && m.user_id !== cls.teacher_id && !adminIds.has(m.user_id));
  const others = S.teaching.filter(c => c.id !== cid);
  const oq = others.length && mems.length ? await sb.from('class_members').select('user_id,class_id').in('class_id', others.map(c => c.id)).in('user_id', mems.map(m => m.user_id)) : { data: [] };
  const alsoIn = {}; for (const x of oq.data || []) (alsoIn[x.user_id] = alsoIn[x.user_id] || []).push((others.find(c => c.id === x.class_id) || {}).name);
  const weekTotal = mems.reduce((a, m) => a + ((st[m.user_id] || {}).wk || 0), 0);
  const todayN = mems.filter(m => (st[m.user_id] || {}).last === t).length;
  const lastTxt = d => { if (!d) return '還沒練習'; const n = Math.round((new Date(t) - new Date(d)) / 864e5); return n === 0 ? '今天' : n === 1 ? '昨天' : n + ' 天前'; };
  const rows = mems.map(m => { const o = st[m.user_id] || { wk: 0, days: new Set(), last: '' }; const quiet = !o.last || (new Date(t) - new Date(o.last)) / 864e5 >= 4;
    return { m, o, quiet, html: `<a class="trow" href="#/tstudent?id=${m.user_id}">
      ${avatar(m.user_id, m.nickname, 44, o.last === t)}
      <span class="trow-main"><b>${esc(m.nickname || '同學')}</b><span class="hint">本週 ${o.wk} 分鐘 · 練了 ${o.days.size} 天</span>${alsoIn[m.user_id] ? `<span class="alsoin">也在：${alsoIn[m.user_id].map(esc).join('、')}</span>` : ''}</span>
      <span class="trow-side"><span class="hint ${quiet ? 'warn' : ''}">${lastTxt(o.last)}</span>${unread[m.user_id] ? `<span class="dot">${unread[m.user_id]}</span>` : ''}</span></a>` }; })
    .sort((a, b) => (unread[b.m.user_id] || 0) - (unread[a.m.user_id] || 0) || (b.quiet - a.quiet));
  return head + `<div class="sec">
    ${hint('tstudents', '每位學生這週練了多少、最近一次是哪天。超過 4 天沒練習的會用橘色標出來，可以傳個訊息關心一下。點學生看完整紀錄。')}
    <div class="grid2"><div class="card"><div class="hint">本週全班</div><b style="font-size:24px">${weekTotal}</b> 分鐘</div><div class="card"><div class="hint">今天練習</div><b style="font-size:24px">${todayN}</b>／${mems.length} 位</div></div>
    ${rows.length ? rows.map(r => r.html).join('') : `<div class="empty">還沒有學生加入。按下面的「學員名單」加入學員的 email，或把班級代碼 <b>${esc(cls.code)}</b> 給學生。</div>`}
    <a class="btn soft block" href="#/teacher?tab=roster&c=${cid}" style="margin-top:14px">學員名單（email）：加入或查看 ›</a>
  </div>`;
};
async function rosterHtml(cid) {
  const { data, error } = await sb.rpc('roster_list', { p_class: cid });
  const L = !error && Array.isArray(data) ? data : [];
  const waiting = L.filter(x => !x.joined).length;
  return `<h2 style="margin-top:12px">學員的 email</h2>
    <div class="hint" style="font-size:16px">把報名學員的 email 貼進來。學員用這個 email 註冊或登入，就會<b>自動加入這班</b>，不用輸入代碼。</div>
    <form class="card" data-form="roster" data-cid="${cid}" style="display:flex;flex-direction:column;gap:8px">
      <textarea class="input" name="emails" rows="3" placeholder="一行一個，或用逗號隔開&#10;amy@gmail.com&#10;ben@yahoo.com.tw" style="font-size:16px"></textarea>
      <button class="btn block">加到名單</button></form>
    ${L.length ? `<div class="hint" style="font-size:15px">名單上 ${L.length} 位，${waiting ? `<b>${waiting} 位還沒登入</b>` : '都已經加入了'}</div>
    <div class="card rosterlist">${L.map(x => `<div class="between rrow"><span><span class="rmail">${esc(x.email)}</span>${x.joined ? `<br><small>${esc(x.nickname || '')}</small>` : ''}</span>
      <span class="row" style="gap:6px;flex:none"><span class="badge ${x.joined ? '' : 'done'}">${x.joined ? '已加入' : '還沒登入'}</span>${x.joined ? '' : `<button class="link" data-act="roster-del" data-cid="${cid}" data-em="${esc(x.email)}" aria-label="從名單移除 ${esc(x.email)}">移除</button>`}</span></div>`).join('')}</div>` : ''}`;
}
// ---------- 老師使用說明 ----------
routes.tguide = () => {
  if (S.profile.role !== 'teacher') return go('#/today');
  const sec = (h, items) => `<h2>${h}</h2><div class="card tg">${items.map(x => `<p>${x}</p>`).join('')}</div>`;
  return `<div class="band"><div class="toprow"><a class="pill" href="#/teacher" style="padding:0 14px">‹ 老師後台</a></div><h1>老師使用說明</h1><div class="sub">花 3 分鐘看一次，之後隨時可以從後台右上角的「使用說明」打開。</div></div>
  <div class="sec tguide">
    ${sec('開一個新班', [
      '<b>1. 建立班級</b>：後台上面的「班級」→ 最下面「建立新班級」。填班級名稱（學員看得到，建議寫課程和期別）、你自己取的班級代碼、上課時間、開課和結業日期。',
      '<b>2. 加入學員 email</b>：建好會直接到這一班的「學員名單」。把報名學員的 email 貼上（一行一個或用逗號隔開都可以）。學員用這個 email 登入，就會<b>自動加入這班</b>。',
      '<b>3. 臨時報名的人</b>：把班級代碼給他，他登入後輸入代碼也能加入。',
      '<b>類型</b>：選「八週課程」或「一日工作坊」。一日工作坊的學員看不到八週的每週內容，結業日預設是工作坊後 30 天，結束後不會進校友圈。',
      '<b>課程資訊</b>：建班時打開「課程資訊」，可以填地點、簡介、流程、參加前請注意，學員會在「課程」看到。工作坊的「課堂重點」和「回家練習」可以上完課再回來填（班級卡片上的「修改」）。',
      '<b>結業日很重要</b>：學員的練習分鐘數算進哪一班、什麼時候變成校友，都是看開課和結業日期。'])}
    ${sec('每週要看的地方', [
      '<b>全班狀況</b>：這週全班練了多少、大家注意到哪些正念態度。',
      '<b>學生</b>：每位學生這週練了幾分鐘、幾天、最近一次是哪天。<b>超過 4 天沒練習的會標成橘色</b>，可以傳個訊息關心一下。點學生可以看他的練習、學習單和對話。',
      '學生選「只有自己」的練習，<b>分鐘數會算進來，但你看不到內容</b>。',
      '同一位學生如果也在你的其他班，名字下面會寫「也在：○○班」。'])}
    ${sec('和學生說話', [
      '<b>訊息</b>：學生寫給你的都在這裡，有未讀的會排在最上面，下方選單也會有紅點。',
      '學生可以附上一筆練習或學習單給你看，你回覆時也一樣。只有你和那位學生看得到。'])}
    ${sec('同學之間的分享', [
      '在「大家」可以看到同學分享的練習和心情。你可以留言、給貼圖鼓勵。',
      '<b>心情分享有人回報時</b>（例如有同學擔心某個人），你會看到提醒。可以去看內容、留言關心，必要時刪除。選匿名的人是誰，你也看不到。',
      '如果有學生看起來狀況很不好，App 裡有「需要支持的時候」頁面，有心理支持專線，可以提醒他去看。'])}
    ${sec('音檔', [
      '<b>音檔</b>：上傳你錄的引導音檔（mp3 或 m4a），選好是第幾週，學生就能在「課程」那一週直接播放。'])}
    ${sec('結業之後', [
      '在「班級」的卡片上，可以決定這班結業後要不要<b>開放校友圈</b>。',
      '開放之後，學員結業那天會看到歡迎畫面，可以進校友圈：老樹下會坐著這週有練習的校友，也可以把長大的念獸放回老樹下的森林。',
      '還在上課的學員<b>不會知道有校友圈</b>，所以上課時不用跟他們提。'])}
    ${sec('你自己也想練習', [
      '在「班級」卡片上按「我也想用這個帳號加入練習」，就可以跟學生一樣練習、養念獸。後台右上角的「我的練習」可以切過去。',
      '你自己的練習紀錄不會出現在學生名單裡。'])}
    ${sec('有問題', [
      '找正念空間：<a href="${SOCIAL.find(x => x[0] === \'line\')[2]}" target="_blank" rel="noopener">LINE</a> 或 <a href="mailto:mindfulnessspace.tw@gmail.com">mindfulnessspace.tw@gmail.com</a>。'])}
    <a class="btn block" href="#/teacher">開始使用後台</a>
    <div style="height:20px"></div>
  </div>`;
};
function classExtraFields(c = {}) {
  const ta = (n, l, ph, v, rows = 3) => `<label class="lab" for="x-${n}">${l}</label><textarea class="input" id="x-${n}" name="${n}" rows="${rows}" placeholder="${ph}" style="font-size:16px">${esc(v || '')}</textarea>`;
  return `<details class="xfields" ${c.id ? '' : ''}><summary>課程資訊（學員會在「課程」看到）</summary>
    <label class="lab" for="x-loc">地點</label><input class="input" id="x-loc" name="location" value="${esc(c.location || '')}" placeholder="例如：正念空間教室｜台南市北區大興街">
    ${ta('intro', '簡介', '一兩句話介紹這堂課', c.intro, 2)}
    ${ta('flow', '流程（一行一步）', '例如：\n安頓｜回到呼吸\n洗禮｜頌缽音景', c.flow, 4)}
    ${ta('notes', '參加前請注意', '例如：懷孕期間請先諮詢醫師', c.notes, 3)}
    ${ta('key_points', '課堂重點（一行一點，上完課再填也可以）', '例如：聲音是回到當下的錨點', c.key_points, 3)}
    ${ta('homework', '回家練習（一行一項）', '例如：每天睡前 5 分鐘，聽一段頌缽聲', c.homework, 3)}
    <label class="lab" for="x-link">官網介紹網址</label><input class="input" id="x-link" name="info_link" value="${esc(c.info_link || '')}" placeholder="https://mindfulness-space.com/...">
  </details>`;
}
const extraVals = fd => Object.fromEntries(['location', 'intro', 'flow', 'notes', 'key_points', 'homework', 'info_link', 'kind'].map(k => [k, String(fd.get(k) || '').trim() || (k === 'kind' ? 'mbsr8' : null)]));
const kindPick = (v = 'mbsr8') => `<label class="lab">類型</label><div class="seg fzseg" style="grid-template-columns:1fr 1fr">${[['mbsr8', '八週課程'], ['workshop', '一日工作坊']].map(([k, l]) => `<label class="chip kindchip ${v === k ? 'on' : ''}"><input type="radio" name="kind" value="${k}" ${v === k ? 'checked' : ''} style="position:absolute;opacity:0">${l}</label>`).join('')}</div>
  <div class="hint" style="font-size:14px">一日工作坊：學員看不到八週的每週內容，「課程」會變成這場工作坊的資訊、重點和回家練習；結業日預設是工作坊後 30 天，結束後不會進校友圈。</div>`;
async function teacherClasses() {
  const d = new Date(); const iso = x => x.toISOString().slice(0, 10); const end = new Date(d.getTime() + 55 * 864e5);
  const edit = qs().get('edit');
  const rq = S.teaching.length ? await sb.from('class_roster').select('class_id,email') : { data: [] };
  const mq = S.teaching.length ? await sb.from('class_members').select('class_id,user_id').in('class_id', S.teaching.map(c => c.id)) : { data: [] };
  const isAdm = adminUI();
  const tl = isAdm ? await sb.rpc('teacher_list') : { data: [] };
  const TL = Array.isArray(tl.data) ? tl.data : [];
  const tName = id => (TL.find(t => t.id === id) || {}).name || '';
  const tPick = (sel, name) => isAdm && TL.length ? `<label class="lab" for="${name}">帶課老師</label><select class="input" id="${name}" name="teacher">${TL.map(t => `<option value="${t.id}" ${t.id === sel ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select>
      <div class="hint" style="font-size:14px">學員在「老師」分頁會看到這位老師的名字，訊息也是傳給這位老師。</div>` : '';
  const rN = id => (rq.data || []).filter(x => x.class_id === id).length;
  const mN = id => (mq.data || []).filter(x => x.class_id === id && x.user_id !== S.session.user.id).length;
  const st = c => c.ends_on && c.ends_on < todayTW() ? '已結業' : (c.starts_on && c.starts_on > todayTW() ? '還沒開課' : '上課中');
  const card = c => edit === c.id ? `<form class="card" data-form="edit-class" data-id="${c.id}" style="display:flex;flex-direction:column;gap:6px">
      <b style="font-size:18px">修改班級</b>
      <label class="lab" for="en">班級名稱</label><input class="input" id="en" name="name" value="${esc(c.name)}" required>
      <label class="lab" for="ec">班級代碼</label><input class="input code" id="ec" name="code" value="${esc(c.code)}" maxlength="16" autocapitalize="characters" required>
      <div class="hint" style="font-size:14px">改代碼不會影響已經加入的學員，只是之後要用新的代碼加入。</div>
      ${tPick(c.teacher_id, 'et')}
      ${kindPick(c.kind)}
      <label class="lab" for="es">上課時間</label><input class="input" id="es" name="schedule" value="${esc(c.schedule || '')}">
      <div class="grid2"><div><label class="lab" for="e1">開課</label><input class="input" id="e1" name="starts" type="date" value="${esc(c.starts_on || '')}" required></div>
      <div><label class="lab" for="e2">結業</label><input class="input" id="e2" name="ends" type="date" value="${esc(c.ends_on || '')}" required></div></div>
      ${classExtraFields(c)}
      <button class="btn block">儲存</button><a class="btn soft block" href="#/teacher?tab=classes">取消</a></form>`
    : `<div class="card clscard">
      <div class="between"><b style="font-size:19px">${esc(c.name)}</b><span class="badge ${st(c) === '已結業' ? 'done' : ''}">${st(c)}</span></div>
      <div class="hint" style="font-size:14px">${c.kind === 'workshop' ? '一日工作坊' : '八週課程'}${c.location ? ' · ' + esc(c.location) : ''}</div>
      <div class="hint" style="font-size:15px">${c.schedule ? esc(c.schedule) + ' · ' : ''}${esc(c.starts_on || '')} 到 ${esc(c.ends_on || '')}</div>
      <div class="hint" style="font-size:15px">班級代碼 <b class="codebig">${esc(c.code)}</b></div>
      ${isAdm && tName(c.teacher_id) ? `<div class="hint" style="font-size:15px">帶課老師：<b style="color:var(--ink)">${esc(tName(c.teacher_id))}</b></div>` : ''}
      <a class="btn block" href="#/teacher?tab=roster&c=${c.id}">學員名單 · 已加入 ${mN(c.id)} 位${rN(c.id) ? `（登記 ${rN(c.id)} 個 email）` : ''} ›</a>
      <a class="btn soft block" href="#/teacher?tab=classes&edit=${c.id}">修改班級和課程資訊</a>
      ${c.kind === 'workshop' ? '' : `<div class="alumrow"><span><b>校友圈</b><br><span class="hint" style="font-size:14px">${c.alumni_open ? '已開放：這班結業後，同學可以進入校友圈' : '還沒開放：這班結業後，同學看不到校友圈'}</span></span><button class="btn ${c.alumni_open ? 'soft' : ''}" data-act="alum-open" data-id="${c.id}" data-v="${c.alumni_open ? '' : '1'}" style="min-height:40px;padding:0 14px;font-size:14px;white-space:nowrap">${c.alumni_open ? '關閉' : '開放'}</button></div>`}
      ${S.member && S.member.class_id === c.id ? '' : `<button class="link" data-act="teacher-join" data-code="${esc(c.code)}">我也想用這個帳號加入練習</button>`}</div>`;
  return `<div class="sec"><h2>我的班級</h2>
    ${S.teaching.length ? S.teaching.map(card).join('') : '<div class="empty">還沒有班級。從下面建立第一個班。</div>'}
  </div>
  <form class="sec" data-form="new-class" style="padding-bottom:20px">
    <h2>建立新班級</h2>
    <div class="steps3"><span class="on">1 建立班級</span><span>2 加入學員 email</span><span>3 學員登入就在班上</span></div>
    <label class="lab" for="cn">班級名稱</label><input class="input" id="cn" name="name" placeholder="例如：MBSR 八週正念 2027 一月班" required>
    <div class="hint" style="font-size:14px">學員會看到這個名稱，建議寫上課程和期別。</div>
    <label class="lab" for="cc">班級代碼</label><input class="input code" id="cc" name="code" placeholder="例如：MBSR2701" maxlength="16" autocapitalize="characters" required>
    <div class="hint" style="font-size:14px">英文字母和數字，4 到 16 個字，好記就好。名單上的學員不用輸入代碼；臨時報名的人才需要。</div>
    ${tPick((TL.find(t => t.id !== S.session.user.id) || TL[0] || {}).id, 'ct')}
    ${kindPick('mbsr8')}
    <label class="lab" for="cs">上課時間</label><input class="input" id="cs" name="schedule" placeholder="例如：每週六上午 9:30">
    <div class="grid2"><div><label class="lab" for="c1">開課</label><input class="input" id="c1" name="starts" type="date" value="${iso(d)}" required></div>
    <div><label class="lab" for="c2">結業</label><input class="input" id="c2" name="ends" type="date" value="${iso(end)}" required></div></div>
    <div class="hint">八週課程結業之後，可以在班級卡片上選擇要不要開放校友圈。</div>
    ${classExtraFields()}
    <button class="btn block" type="submit">建立班級，下一步加入學員</button>
  </form>`;
}
async function teacherRoster(cid) {
  const c = S.teaching.find(x => x.id === cid); if (!c) return '<div class="sec"><div class="empty">找不到這個班級</div></div>';
  return `<div class="sec">
    <a class="link" href="#/teacher?tab=classes" style="font-size:16px">‹ 回到班級</a>
    <div class="card rostertop"><div class="hint" style="font-size:14px">正在加入學員到</div><b style="font-size:20px">${esc(c.name)}</b>
      <div class="hint" style="font-size:15px">${esc(c.starts_on || '')} 到 ${esc(c.ends_on || '')} · 代碼 ${esc(c.code)}</div></div>
    ${await rosterHtml(cid)}</div>`;
}
async function teacherAudio() {
  const { data } = await sb.from('audio_tracks').select('*').order('week').order('sort');
  const byW = {}; (data || []).forEach(a => (byW[a.week] = byW[a.week] || []).push(a));
  return `<div class="sec">
    ${hint('taudio', '上傳你錄的引導音檔，學生就能在「課程」那一週直接播放。mp3 或 m4a 都可以，一個檔案最大 100 MB。')}
    <form class="card" data-form="audio" style="display:flex;flex-direction:column;gap:10px">
      <b style="font-size:16px">上傳新的音檔</b>
      <div class="grid2"><div><label class="lab" for="aw">第幾週</label><select class="input" id="aw" name="week">${S.weeks.map(w => `<option value="${w.week}">第 ${w.week} 週 · ${esc(w.theme)}</option>`).join('')}</select></div>
      <div><label class="lab" for="am">長度（分鐘）</label><input class="input" id="am" name="minutes" type="number" min="1" max="120" placeholder="例如 30"></div></div>
      <label class="lab" for="at">標題</label><input class="input" id="at" name="title" required placeholder="例如：身體掃描（30 分鐘）">
      <label class="lab" for="af">音檔</label><input class="input" id="af" name="file" type="file" accept="audio/*" required style="padding:10px">
      <div class="hint" id="aprog"></div>
      <button class="btn block" type="submit">上傳</button>
    </form>
    ${S.weeks.map(w => byW[w.week] ? `<h2 style="font-size:16px">第 ${w.week} 週 · ${esc(w.theme)}</h2>${byW[w.week].map(a => `<div class="card"><div class="between"><b>${esc(a.title)}</b><button class="link" data-act="aud-del" data-id="${a.id}" data-url="${esc(a.url)}" style="color:#9b3b2e;min-height:0">刪除</button></div><audio controls preload="none" src="${esc(a.url)}" style="width:100%;margin-top:6px"></audio></div>`).join('')}` : '').join('') || '<div class="empty">還沒有上傳音檔</div>'}
    <div style="height:12px"></div></div>`;
}
routes.tstudent = async () => {
  if (S.profile.role !== 'teacher') return go('#/today');
  const sid = qs().get('id'), tab = qs().get('tab') || 'log', cid = tcid(), me = S.session.user.id;
  const [mem, ss, ws, ms] = await Promise.all([
    sb.from('class_members').select('nickname').eq('class_id', cid).eq('user_id', sid).maybeSingle(),
    sb.from('practice_sessions').select('*').eq('user_id', sid).order('created_at', { ascending: false }).limit(120),
    sb.from('worksheet_entries').select('*').eq('user_id', sid).order('created_at', { ascending: false }).limit(60),
    sb.from('messages').select('*').eq('class_id', cid).eq('student_id', sid).order('created_at')]);
  const name = (mem.data && mem.data.nickname) || '同學';
  await loadAvatars(cid);
  const myIds = S.teaching.map(c => c.id);
  const inQ = myIds.length ? await sb.from('class_members').select('class_id').eq('user_id', sid).in('class_id', myIds) : { data: [] };
  const inCls = S.teaching.filter(c => (inQ.data || []).some(x => x.class_id === c.id));
  const stOf = c => c.ends_on && c.ends_on < todayTW() ? '已結業' : (c.starts_on && c.starts_on > todayTW() ? '還沒開課' : '上課中');
  const clsLine = `<div class="stuclasses"><span>${esc(name)}的班級：</span>${inCls.map(c => c.id === cid
      ? `<span class="chip on" aria-current="true">${esc(c.name)} · ${stOf(c)}</span>`
      : `<button class="chip" data-act="tc-go" data-id="${c.id}" data-sid="${sid}">${esc(c.name)} · ${stOf(c)}</button>`).join('')}</div>
    ${inCls.length > 1 ? '<div class="hint" style="font-size:14px;color:#fff;opacity:.85;margin-top:4px">分鐘數和練習會算進每一班的上課期間。點別的班可以切換。</div>' : ''}`;
  const unreadN = (ms.data || []).filter(m => m.sender_id !== me && !m.read_at).length;
  const t = todayTW(), ws0 = weekStart(t);
  const allMin = await sb.rpc('teacher_minutes', { p_class: cid, p_user: sid });
  const wk = (allMin.data || ss.data || []).filter(x => x.practiced_on >= ws0);
  const head = `<div class="band"><div class="toprow"><a class="pill" href="#/teacher?tab=students" style="padding:0 14px">‹ 學生</a></div>
    <h1 class="who">${avatar(sid, name, 52)}${esc(name)}</h1>${clsLine}<button class="pill" data-act="t-invite" data-id="${sid}" data-name="${esc(name)}" style="margin-top:8px;padding:0 14px">邀請${esc(name)}一起練習</button><div class="sub" style="font-size:14px">本週 ${wk.reduce((a, x) => a + x.actual_min, 0)} 分鐘 · 練了 ${new Set(wk.map(x => x.practiced_on)).size} 天 · 總共 ${(allMin.data || ss.data || []).length} 次練習${allMin.data && allMin.data.length > (ss.data || []).filter(x => x.class_id === cid).length ? `<br>其中 ${allMin.data.length - (ss.data || []).filter(x => x.class_id === cid).length} 次學生選了「只有自己」，只算時間，看不到內容` : ''}</div>
    <div class="ttabs">${[['log', '練習'], ['ws', '學習單'], ['chat', '對話']].map(([k, l]) => `<a href="#/tstudent?id=${sid}&tab=${k}" class="${tab === k ? 'on' : ''}">${l}${k === 'chat' && unreadN ? ` <span class="dot">${unreadN}</span>` : ''}</a>`).join('')}</div></div>`;
  if (tab === 'chat') {
    const att = await attachMap(ms.data || []);
    sb.from('messages').update({ read_at: new Date().toISOString() }).eq('class_id', cid).eq('student_id', sid).neq('sender_id', me).is('read_at', null).then(() => {});
    setTimeout(() => { window.scrollTo(0, document.body.scrollHeight); listenMessages(`student_id=eq.${sid}`, m => appendMsg(m, name)); }, 0);
    return head + `<div class="sec chatsec"><div class="chat" id="chat">${(ms.data || []).length ? ms.data.map(m => msgHTML(m, me, att, name)).join('') : `<div class="empty">還沒有對話。可以先問候一下${esc(name)}。</div>`}</div></div>${composer(sid, '回覆' + name + '…')}`;
  }
  if (tab === 'ws') return head + `<div class="sec">${(ws.data || []).length ? ws.data.map(x => { const a = x.answers || {}; return `<div class="card"><div class="between"><b>${esc((WS[x.kind] || { title: x.kind }).title)}${a.week ? ' · 第 ' + a.week + ' 週' : ''}</b><span class="hint">${dayLabel(twDate(x.created_at)).replace(/^.* · /, '')}</span></div>${(a.q || []).map((q, i) => `<div style="margin-top:8px"><div class="hint" style="font-weight:700">${esc(q)}</div><div style="font-size:15px;line-height:1.7;white-space:pre-wrap">${esc((a.a || [])[i] || '—')}</div></div>`).join('')}${wsShareLine(a) ? `<div style="margin-top:8px;font-size:14px;font-weight:700;color:var(--teal-d)">${wsShareLine(a)}</div>` : ''}<div class="hint" style="margin-top:6px">${({ class: '分享給同學', teacher: '只給老師看', private: '只有自己' }[x.visibility] || '')}</div></div>`; }).join('') : '<div class="empty">還沒有學習單。</div>'}<div style="height:12px"></div></div>`;
  let last = '', list = '';
  for (const x of ss.data || []) { if (x.practiced_on !== last) { list += `<div class="hint" style="margin-top:6px;font-weight:700">${dayLabel(x.practiced_on)}</div>`; last = x.practiced_on; }
    list += `<div class="card"><div class="between"><b>${esc(x.custom_name || typeName(x.practice_type))}</b><span class="hint">${x.actual_min} 分鐘${x.planned_min ? '（設定 ' + x.planned_min + '）' : ''}${x.manual ? ' <span class="mtag">手動</span>' : ''}${x.corrected ? ' <span class="mtag">修正</span>' : ''}</span></div>${x.note ? `<div style="font-size:15px;line-height:1.6;margin-top:4px">${esc(x.note)}</div>` : ''}<div class="hint" style="margin-top:4px">${({ class: '分享給同學', teacher: '只給老師看', private: '只有自己' }[x.visibility] || '')}</div></div>`; }
  return head + `<div class="sec">${list || '<div class="empty">還沒有練習紀錄。</div>'}<div style="height:12px"></div></div>`;
};

// ---------- coming next ----------
const soon = (title, what) => () => `<div class="band"><h1>${title}</h1></div><div class="soon">${what}<br><br>這一頁會在下一批開放。</div>`;

// ---------- first-time walkthrough (操作教學) ----------
const TOUR = [
  { t: null, h: '歡迎來到正念空間', b: '花 30 秒，帶你看一下怎麼用。隨時可以按「略過」。' },
  { t: '[data-tour=chips]', h: '1. 選今天的練習', b: '左右滑動，選你想做的練習。清單裡沒有的，按「＋ 自訂」自己取名字，任何正念的事都算。' },
  { t: '[data-tour=remind]', h: '2. 設定提醒', b: '按 − ＋ 調整提醒時間。時間到會響三聲頌缽，手機鎖著也聽得到（Android 手機也會震動）。不想被打擾，就選「不提醒」。' },
  { t: '#tbtns', h: '3. 開始練習', b: '按「開始練習」，碼錶會從 0 開始計時。練完按「結束」，再確認實際分鐘、寫一句觀察，選誰可以看到。' },
  { t: '[data-tour=direct]', h: '練完才想到要記？', b: '沒有用碼錶也沒關係，按這裡直接記錄分鐘數。' },
  { t: '[data-tour=badge]', h: '4. 多做幾種，×1.5', b: '同一天做到第 3 種不同的練習，之後每次的分鐘都 ×1.5。' },
  { t: '[data-tour=pill]', h: '5. 你的小念獸', b: '點這裡進到大巢，把籃子裡的蛋放進巢，每個巢上都寫著是哪種練習。做那種練習就會幫蛋保溫，滿 40 分鐘孵化；之後做同一種練習，牠就會長大。' },
  { t: '.spacepill', h: '6. 需要停一下嗎？', b: '三分鐘呼吸空間會一步一步帶你練習，看文字、聽鐘聲就好。想聽聲音說明，可以在「我的頁面」打開語音引導。' },
  { t: '.mehead', h: '7. 我的頁面', b: '點你的大頭貼和名字，可以改名字、設定每天的練習提醒、調字體大小、開關語音引導，也找得到正念空間的最新課程和聯絡方式。' },
  { t: 'nav.tabs', h: '8. 其他地方', b: '' },
  { t: null, h: '準備好了', b: '從一個小小的練習開始就好。三分鐘呼吸空間，也是很好的開始。', last: true }
];
const tourList = () => simple() ? TOUR.filter(x => x.t !== '[data-tour=pill]') : TOUR;
const tourBody = st => st.t === 'nav.tabs' ? (isSolo() ? '下面可以看你的念獸、自己的練習紀錄，還有我的頁面。' : '下面可以看課程、自己的紀錄、「大家」裡同學的分享，還有和老師私下說話。') : st.b;
const tourKey = () => 'tour.' + ((S.profile && S.profile.id) || (S.session && S.session.user && S.session.user.id) || '');
let tourI = -1;
function maybeTour() { if ((S.session && (S.session.user.user_metadata || {}).tour_done && !store.get('tour.replay', null)) || store.get(tourKey(), null) || T.run !== 'idle' || tourI >= 0) return; store.set('tour.replay', null); setTimeout(() => { if (tourI >= 0 || store.get(tourKey(), null) || T.run !== 'idle') return; if (location.hash.startsWith('#/today') || !location.hash || location.hash === '#/') startTour(); }, 500); }
function startTour() { tourI = 0; drawTour(); window.addEventListener('resize', drawTour); }
function endTour() { tourI = -1; store.set(tourKey(), 1); if (S.session && !(S.session.user.user_metadata || {}).tour_done) sb.auth.updateUser({ data: { tour_done: true } }).catch(() => {}); document.getElementById('tour')?.remove(); window.removeEventListener('resize', drawTour); }
function drawTour() {
  if (tourI < 0) return;
  const TL = tourList(); const st = TL[tourI];
  let o = document.getElementById('tour');
  if (!o) { o = document.createElement('div'); o.id = 'tour'; document.body.appendChild(o); }
  const el = st.t && document.querySelector(st.t);
  let r = null;
  if (el) { el.scrollIntoView({ block: 'center', behavior: 'instant' }); r = el.getBoundingClientRect(); }
  const pad = 6, vh = window.innerHeight, vw = window.innerWidth;
  const hole = r ? `<div class="tour-hole" style="left:${r.left - pad}px;top:${r.top - pad}px;width:${r.width + pad * 2}px;height:${r.height + pad * 2}px"></div>` : '<div class="tour-dim"></div>';
  const cardW = Math.min(340, vw - 32);
  let pos;
  if (!r) pos = `top:50%;transform:translateY(-50%);`;
  else if (r.bottom + 190 < vh) pos = `top:${r.bottom + pad + 12}px;`;
  else pos = `bottom:${vh - r.top + pad + 12}px;`;
  const dots = TL.map((_, i) => `<i class="${i === tourI ? 'on' : ''}"></i>`).join('');
  o.innerHTML = `${hole}<div class="tour-card" role="dialog" aria-modal="true" aria-labelledby="tour-h" style="${pos}left:${(vw - cardW) / 2}px;width:${cardW}px">
    <h3 id="tour-h">${esc(simple() ? st.h.replace(/^\d+\. /, '') : st.h)}</h3><p>${esc(tourBody(st))}</p>
    <div class="tour-dots" aria-hidden="true">${dots}</div>
    <div class="tour-btns">${st.last ? '<span></span>' : '<button class="link" data-tour-act="skip">略過</button>'}
      <span>${tourI > 0 ? '<button class="btn soft" data-tour-act="prev" style="min-height:42px;padding:0 16px">上一步</button>' : ''}
      <button class="btn" data-tour-act="${st.last ? 'end' : 'next'}" style="min-height:42px;padding:0 18px">${st.last ? '開始使用' : tourI === 0 ? '帶我看看' : '下一步'}</button></span></div></div>`;
  o.querySelector('[data-tour-act=next],[data-tour-act=end]').focus({ preventScroll: true });
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-tour-act]'); if (!b) { if (e.target.closest('#tour')) { e.preventDefault(); e.stopPropagation(); } return; }
  const a = b.dataset.tourAct;
  if (a === 'next') { tourI++; drawTour(); } else if (a === 'prev') { tourI--; drawTour(); } else endTour();
}, true);
document.addEventListener('keydown', e => { if (tourI >= 0 && e.key === 'Escape') endTour(); });

// ---------- events ----------
const dCap = () => D && D.timedSec != null && !D.manual && D.maxMin ? D.maxMin : 600;
const setDmin = () => { const el = document.getElementById('dmin'); if (el && +el.value !== D.min) el.value = D.min; syncDset(); };
const syncDset = () => document.querySelectorAll('[data-act=dset]').forEach(x => { const on = +x.dataset.m === D.min; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); });
// 長按 − ＋：0.4 秒後開始連續跳，越按越快
(() => { let t = null, n = 0; const stop = () => { clearTimeout(t); t = null; };
  document.addEventListener('pointerdown', e => { const b = e.target.closest('.round[data-act]'); if (!b || !['minus', 'plus', 'dminus', 'dplus'].includes(b.dataset.act)) return;
    const act = b.dataset.act; n = 0; stop();
    const tick = () => { const el = document.querySelector(`.round[data-act="${act}"]`); if (!el) return stop(); el.click(); n++; t = setTimeout(tick, n < 6 ? 160 : n < 20 ? 90 : 50); };
    t = setTimeout(tick, 400); });
  ['pointerup', 'pointercancel', 'scroll'].forEach(ev => document.addEventListener(ev, stop, true)); })();
const step = (m, d) => Math.max(1, Math.min(180, d > 0 ? (m < 10 ? m + 1 : m + 5) : (m <= 10 ? m - 1 : m - 5)));
$app.addEventListener('input', e => {
  if (e.target.matches('.composer textarea')) { e.target.style.height = 'auto'; e.target.style.height = Math.min(160, e.target.scrollHeight) + 'px'; }
  const k = e.target.dataset.bind; if (k) { T[k] = e.target.value; saveT(); updateTimerUI(); }
  const d = e.target.dataset.bindD; if (d && D) { D[d] = e.target.value; store.set('pending', D); }
  if (e.target.id === 'dmin' && D) { const v = parseInt(e.target.value, 10); if (v >= 1) { D.min = Math.min(dCap(), v); store.set('pending', D); syncDset(); } }
});
// 打完字離開格子：超過上限就拉回來（往下修正不能比碼錶多）
$app.addEventListener('change', e => {
  if (e.target.id === 'dmin' && D) { const v = parseInt(e.target.value, 10), cap = dCap();
    if (v > cap && cap < 600) toast('只能往下修正，最多 ' + cap + ' 分鐘');
    D.min = Math.max(1, Math.min(cap, v || D.min)); store.set('pending', D); setDmin(); }
  if (e.target.id === 'minv') { const v = parseInt(e.target.value, 10); if (v >= 1) { T.min = Math.min(180, v); T.off = false; saveT(); retrack(); } render(); }
});
$app.addEventListener('change', e => {
  if (e.target.dataset.actChange === 'tc') { store.set('tc', e.target.value); render(); return; }
  if (e.target.name === 'kind' || (e.target.name === 'starts' && e.target.form && e.target.form.kind)) {
    const f = e.target.form; f.querySelectorAll('.kindchip').forEach(l => l.classList.toggle('on', l.querySelector('input').checked));
    if (f.kind.value === 'workshop' && f.starts.value && f.ends) { const d = new Date(f.starts.value + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 30); f.ends.value = d.toISOString().slice(0, 10); }
    return; }
  if (['vis', 'share', 'sname'].includes(e.target.name) && e.target.type === 'radio') e.target.closest('.seg').querySelectorAll('label').forEach(l => l.classList.toggle('on', l.contains(e.target)));
  if (e.target.name === 'share') { const fm = e.target.form; const box = fm.querySelector('.sharename'); if (box) box.hidden = e.target.value !== 'yes'; }
  if (e.target.name === 'sname') { const al = e.target.form.querySelector('[name=alias]'); if (al) { al.hidden = e.target.value !== 'alias'; if (!al.hidden) al.focus(); } } if (e.target.dataset.bindD === 'type' && D) { D.type = e.target.value; store.set('pending', D); render(); } });

$app.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act;
  const rerender = () => render();
  switch (a) {
    case 'reload': location.reload(); break;
    case 'nest': nestSheet(b.dataset.id); break;
    case 'mon-tap': break;
    case 'att': attPicker(); break;
    case 'att-x': pendingAtt = null; document.getElementById('attchip').innerHTML = ''; break;
    case 'aud-del': { if (!confirm('刪除這個音檔？學生就聽不到了。')) break; const path = b.dataset.url.split('/audio/')[1];
      if (path) await sb.storage.from('audio').remove([decodeURIComponent(path)]);
      const { error } = await sb.from('audio_tracks').delete().eq('id', b.dataset.id); if (error) toast(niceErr(error)); else { toast('刪除了'); render(); } break; }
    case 'bag': bagSheet(); break;
    case 'raisin': if (Date.now() - (window.__raisinDragged || 0) < 400) break; raisinSheet(); break;
    case 'alum-open': { const { error } = await sb.rpc('set_alumni_open', { p_class: b.dataset.id, p_open: !!b.dataset.v });
      if (error) toast(niceErr(error)); else { await loadMe(); toast(b.dataset.v ? '已開放，這班結業後同學就能進入校友圈' : '已關閉校友圈'); rerender(); } break; }
    case 'a2hs': a2hsSheet(); break;
    case 'a2hs-no': store.set('a2hs.no', 1); b.closest('.a2banner')?.remove(); break;
    case 'push-on': { b.disabled = true; try { await enablePush(); toast('通知開好了'); rerender(); } catch (e) { b.disabled = false; toast(e.message || niceErr(e)); } break; }
    case 'push-test': { b.disabled = true; const { data, error } = await sb.functions.invoke('send-reminders', { body: { mode: 'test' } }); b.disabled = false;
      if (error) toast('沒有送出去，再試一次'); else toast(data && data.sent ? '送出了，看看手機有沒有跳出通知' : '這支手機還沒登記，先按「開啟通知」'); break; }
    case 'dex-st': stageSheet(b.dataset.id); break;
    case 'dex-v': dexSheet(b.dataset.id); break;
    case 'att-info': { const a = S.att[b.dataset.id]; const vs = Object.values(S.variants).filter(v => v.attitude === a.id && DEX && DEX.seen[v.id]);
      toast(`${a.name_zh}：${a.meaning}${vs.length ? '。你遇過：' + vs.map(v => v.name_zh).join('、') : ''}`); break; }
    case 'att-claim': { const { error } = await sb.rpc('claim_attitude_badge'); if (error) toast(niceErr(error)); else { toast('拿到一顆金蛋 ✦ 已放進籃子'); await loadGame(); render(); } break; }
    case 'me-partner': partnerSheet(); break;
    case 'tog-new': togetherSheet(); break;
    case 'space': guidedSpace(); break;
    case 'card-draw': {
      if (todayCard()) { go('#/card'); break; }
      b.disabled = true; const deck = document.getElementById('deck'); if (deck) deck.classList.add('shuffle');
      const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
      setTimeout(() => { drawCard(); go('#/card?new=1'); }, reduce ? 50 : 1500); break;
    }
    case 'card-share': {
      let blob = null; try { blob = await cardImage(Number(b.dataset.i)); } catch {} if (!blob) { toast('圖片還沒準備好，再按一次試試'); break; }
      const file = new File([blob], '正念小卡.png', { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file] }); } catch {} }
      else { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = '正念小卡.png'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); toast('圖片存好了'); }
      break;
    }
    case 'voice-toggle': { const nv = VOICE.on() ? 0 : 1; store.set('spaceVoice', nv); if (!nv) VOICE.stop(); else { unlockAudio(); VOICE.say('語音引導，打開了。'); } rerender(); break; }
    case 'int-open': if (!INT) await intentionLine(); intentSheet(); break;
    case 'int-noticed': { const { error } = await sb.from('weekly_intentions').update({ noticed: b.dataset.v }).eq('user_id', S.session.user.id).eq('week_start', b.dataset.w);
      if (error) toast(niceErr(error)); else { toast(b.dataset.v === 'not_really' ? '沒關係，這週再試試看 ♡' : '真好，看見了 ♡'); render(); } break; }
    case 'wish-to': wishSheet(b.dataset.u, b.dataset.name); break;
    case 'mood-report': moodReportSheet(b.dataset.id); break;
    case 'mood-ok': { const { error } = await sb.rpc('resolve_mood_reports', { p_post: b.dataset.id }); if (error) toast(niceErr(error)); else render(); break; }
    case 'mood-del': { const { error } = await sb.rpc('delete_mood', { p_id: b.dataset.id }); if (error) toast(niceErr(error)); else { toast('刪掉了'); render(); } break; }
    case 'wish-ok': SFX.wish(); store.set('wish.' + S.session.user.id, b.dataset.at); b.closest('.wishline')?.remove(); toast('祝福收下了，也祝福你自己 ♡'); break;
    case 'font': store.set('font', b.dataset.v); applyFont(); render(); break;
    case 'sfx-test': unlockAudio(); SFX.hatch(); setTimeout(() => VOICE.say('聽得到我的聲音嗎？'), 1800); toast('聽不到的話：檢查手機音量、靜音鍵，或藍牙耳機有沒有連著'); break;
    case 'simple-set': { const v = +b.dataset.v === 1; b.disabled = true;
      const { data, error } = await sb.auth.updateUser({ data: { simple: v } }); b.disabled = false;
      if (error) { toast(niceErr(error)); break; }
      if (data && data.user) S.session.user = data.user; else S.session.user.user_metadata = Object.assign({}, S.session.user.user_metadata, { simple: v });
      toast(v ? '切到簡單模式了' : '念獸回來了 ♡'); render(); break; }
    case 'voice-set': { const nv = +b.dataset.v; store.set('spaceVoice', nv); if (!nv) VOICE.stop(); else { unlockAudio(); VOICE.say('語音引導，打開了。'); } render(); break; }
    case 'sfx': store.set('sfx', +b.dataset.v); if (+b.dataset.v) SFX.wish(); render(); break;
    case 'kind-ok': SFX.wish(); store.set('kind.' + S.session.user.id, b.dataset.at); b.closest('.kindnews')?.remove(); break;
    case 'tog-no': { const { error } = await sb.rpc('decline_together', { p_invite: b.dataset.id }); if (error) toast(niceErr(error)); else { toast('沒關係，下次再一起'); render(); } break; }
    case 'tog-go': { if (T.run !== 'idle') { toast('先把現在的練習做完喔'); break; } const t = S.types.find(x => x.id === b.dataset.type); if (t) { T.type = t.id; T.min = t.suggested_min; T.off = false; saveT(); }
      if (!location.hash.startsWith('#/today')) go('#/today'); else { await render(); } setTimeout(() => document.querySelector('[data-tour=chips]')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 300); break; }
    case 'place-egg-r': { b.disabled = true; const { error } = await sb.rpc('place_egg', { p_type: b.dataset.id }); if (error) { toast(niceErr(error)); b.disabled = false; break; } SFX.egg(); b.closest('.sandcard').innerHTML = '<div style="font-size:16px"><b>蛋放好了！</b>下次做' + esc(typeName(b.dataset.id)) + '就會幫牠保溫。</div>'; break; }
    case 'hint-x': store.set('hint.' + b.dataset.k, 1); b.closest('.hintcard').remove(); break;
    case 'back': history.length > 1 ? history.back() : go('#/log'); break;
    case 'react': {
      const me = S.session.user.id, sid = b.dataset.sid, k = b.dataset.k, on = b.classList.contains('on');
      const r = on ? await sb.from('reactions').delete().match({ session_id: sid, user_id: me, sticker: k })
                   : await sb.from('reactions').insert({ session_id: sid, user_id: me, sticker: k });
      if (r.error) { toast(niceErr(r.error)); break; }
      const m = b.textContent.match(/\d+/); const n = (m ? +m[0] : 0) + (on ? -1 : 1);
      b.classList.toggle('on', !on); b.setAttribute('aria-pressed', String(!on)); b.textContent = k + (n > 0 ? ' ' + n : '');
      break;
    }
    case 'cdel': { if (!confirm('刪除這則留言？')) break; const { error } = await sb.from('comments').delete().eq('id', b.dataset.id); if (error) toast(niceErr(error)); else render(); break; }
    case 'ws-del': { if (!confirm('刪除這份學習單？')) break; const { error } = await sb.from('worksheet_entries').delete().eq('id', b.dataset.id); if (error) toast(niceErr(error)); else go('#/log'); break; }
    case 'claim': { const { data, error } = await sb.rpc('claim_task', { p_task: b.dataset.id }); if (error) toast(niceErr(error)); else { toast('拿到 ' + data + ' 顆蛋，已放進籃子'); render(); } break; }
    case 'replay-tour': store.set(tourKey(), null); store.set('tour.replay', 1); go('#/today'); break;
    case 'otp-back': loginEmail = ''; loginMsg = ''; show(viewLogin()); break;
    case 'otp-again': { b.disabled = true; try { await sendCode(loginEmail); toast('驗證碼又寄了一次'); } catch (e) { toast(niceErr(e)); } b.disabled = false; break; }
    case 'logout': await sb.auth.signOut(); break;
    case 'tc-go': store.set('tc', b.dataset.id); go('#/tstudent?id=' + b.dataset.sid); render(); break;
    case 'roster-del': { const { error } = await sb.rpc('roster_remove', { p_class: b.dataset.cid, p_email: b.dataset.em }); if (error) toast(niceErr(error)); else render(); break; }
    case 'teacher-bio': teacherBioSheet(); break;
    case 'view-switch': viewSheet(); break;
    case 't-invite': teacherInviteSheet(b.dataset.id, b.dataset.name); break;
    case 'alum-all': alumAllSheet(); break;
    case 'alum-seat': alumSeatSheet(Number(b.dataset.i)); break;
    case 'pick-class': { try { localStorage.setItem('ms_class', b.dataset.id); } catch {} await loadMe(); render(); break; }
    case 'pick': { const t = S.types.find(x => x.id === b.dataset.id); T.type = t.id; T.min = t.suggested_min; T.off = false; saveT(); rerender(); break; }
    case 'minus': T.min = step(T.min, -1); T.off = false; saveT(); retrack(); rerender(); break;
    case 'plus': T.min = step(T.min, 1); T.off = false; saveT(); retrack(); rerender(); break;
    case 'off': T.off = !T.off; saveT(); retrack(); rerender(); break;
    case 'bell': T.bell = !T.bell; saveT(); retrack(); rerender(); break;
    case 'buzz': T.buzz = !T.buzz; saveT(); rerender(); if (T.buzz && !navigator.vibrate) toast('這支手機的瀏覽器不支援震動（iPhone 不支援）'); break;
    case 'aud-go': {
      const url = b.dataset.url; if (!url) break;
      if (T.run !== 'idle') { window.open(url, '_blank', 'noopener'); toast('計時器已經在跑了，這次的時間會照原本的計時器記錄'); break; }
      window.open(url, '_blank', 'noopener');
      unlockAudio();
      if (S.types.some(t => t.id === b.dataset.type)) { T.type = b.dataset.type; T.custom = ''; } else { T.type = 'custom'; T.custom = b.closest('.aud')?.querySelector('b')?.textContent || '跟著音檔練習'; }
      const m = Number(b.dataset.min); if (m > 0) { T.min = m; T.off = false; }
      T.pre = null; T.run = 'on'; T.startedAt = Date.now(); T.pausedTotal = 0; T.pausedAt = null; T.alerted = false; T.upAsked = null; T.askAt = null; T.contd = false; saveT();
      startTrack(); keepAwake(true); startTick(); go('#/today'); break;
    }
    case 'test-bell': unlockAudio(); bell(); if (navigator.vibrate) navigator.vibrate(300); break;
    case 'start':
      if (T.type === 'custom' && !T.custom.trim()) { toast('先幫自訂練習取個名字'); document.getElementById('cname')?.focus(); break; }
      if (!b.dataset.checked) { unlockAudio(); preCheckSheet(); break; }
      unlockAudio(); T.run = 'on'; T.startedAt = Date.now(); T.pausedTotal = 0; T.pausedAt = null; T.alerted = false; T.upAsked = null; T.askAt = null; T.contd = false; saveT();
      startTrack(); keepAwake(true); startTick(); rerender(); break;
    case 'pause': togglePause(); break;
    case 'cancel':
      if (!confirm('取消這次計時？（不會記錄）')) break;
      T.run = 'idle'; saveT(); stopTrack(); keepAwake(false); rerender(); break;
    case 'finish': finishPractice(); break;
    case 'direct': {
      const t = S.types.find(x => x.id === T.type);
      D = { type: T.type, custom: T.custom, planned: null, timedSec: null, min: t ? t.suggested_min : 10, note: '', vis: 'class' };
      store.set('pending', D); go('#/done'); break;
    }
    case 'setmin': T.min = +b.dataset.m; T.off = false; saveT(); retrack(); rerender(); break;
    case 'dset': { const m = +b.dataset.m, cap = D.timedSec != null && !D.manual && D.maxMin ? D.maxMin : 600; D.min = Math.max(1, Math.min(cap, m)); store.set('pending', D);
      setDmin(); break; }
    case 'dminus': D.min = Math.max(1, D.min - 1); store.set('pending', D); setDmin(); break;
    case 'dplus': D.min = Math.min(D.timedSec != null && !D.manual && D.maxMin ? D.maxMin : 600, D.min + 1); store.set('pending', D); setDmin(); break;
    case 'vis': D.vis = b.dataset.v; store.set('pending', D); rerender(); break;
    case 'post': D.post = D.post === +b.dataset.v ? null : +b.dataset.v; store.set('pending', D); rerender(); break;
    case 'alum': D.alum = b.checked; store.set('pending', D); break;
    case 'attpick': D.att = D.att === b.dataset.v ? null : b.dataset.v; store.set('pending', D); rerender(); break;
    case 'discard': if (confirm('這次練習先不記錄？')) { D = null; store.set('pending', null); go('#/today'); } break;
    case 'partner': {
      const c = S.creatures.find(x => x.id === b.dataset.id); if (!c || c.is_partner) break;
      const { error } = await sb.rpc('set_partner', { p_creature: c.id });
      if (error) toast(niceErr(error)); else { toast(creatureInfo(c).name + ' 成為你的夥伴'); rerender(); }
      break;
    }
    case 'teacher-join': {
      const { error } = await sb.rpc('join_class', { p_code: b.dataset.code, p_nickname: S.profile.display_name || '老師' });
      if (error) toast(niceErr(error)); else { await loadMe(); toast('已加入，可以開始練習了'); go('#/today'); }
      break;
    }
  }
});

$app.addEventListener('submit', async e => {
  e.preventDefault();
  if (busy) return;
  const f = e.target, kind = f.dataset.form, fd = new FormData(f);
  const btn = f.querySelector('[type=submit]'); busy = true; if (btn) btn.disabled = true;
  try {
    if (kind === 'login') {
      const email = String(fd.get('email') || '').trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Email 好像不太對，再看一下');
      await sendCode(email); loginEmail = email; loginMsg = ''; show(viewLogin());
      setTimeout(() => { const o = document.getElementById('otp'); o && o.focus(); }, 50);
    } else if (kind === 'otp') {
      const token = String(fd.get('otp') || '').replace(/\D/g, '');
      if (token.length < 6) throw new Error('驗證碼是 6 位數字');
      const { error } = await sb.auth.verifyOtp({ email: loginEmail, token, type: 'email' });
      if (error) throw new Error('驗證碼不對或已經過期，再試一次，或按「再寄一次」');
      loginEmail = ''; loginMsg = '';
    } else if (kind === 'join') {
      const had = !!S.member;
      const { data: newCid, error } = await sb.rpc('join_class', { p_code: String(fd.get('code')).trim(), p_nickname: String(fd.get('nick')).trim() });
      if (error) throw error;
      try { if (newCid) localStorage.setItem('ms_class', newCid); } catch {}
      await loadMe(); toast(had ? '加入新的班級了，歡迎回來一起練習 ♡' : '歡迎！籃子裡有 3 顆蛋等你孵'); go('#/today');
    } else if (kind === 'solo') {
      const { error } = await sb.rpc('go_solo', { p_name: String(fd.get('n')) });
      if (error) throw error;
      await loadMe(); toast('歡迎！籃子裡有 3 顆蛋等你孵'); go('#/today');
    } else if (kind === 'mood') {
      const body = String(fd.get('body') || '').trim(); if (!body) throw new Error('寫一點點就好');
      const { error } = await sb.rpc('add_mood_post', { p_body: body, p_anonymous: fd.get('anon') === '1', p_alumni: !!f.dataset.alumni || !!fd.get('alum') }); if (error) throw error;
      toast('分享出去了 ♡'); await render();
    } else if (kind === 'moodc') {
      const body = String(fd.get('body') || '').trim(); if (!body) return;
      const { error } = await sb.rpc('add_mood_comment', { p_post: f.dataset.pid, p_body: body, p_anonymous: !!fd.get('anon') }); if (error) throw error;
      await render(); document.getElementById('m-' + f.dataset.pid)?.scrollIntoView({ block: 'center' });
    } else if (kind === 'intent') {
      const v = String(fd.get('v') || '').trim(); if (!v) throw new Error('寫一句話，或點一個例子');
      const { error } = await sb.from('weekly_intentions').upsert({ user_id: S.session.user.id, week_start: weekStart(todayTW()), intention: v });
      if (error) throw error; toast('這週就帶著它練習吧'); render();
    } else if (kind === 'roster') {
      const t = String(fd.get('emails') || '').trim(); if (!t) throw new Error('先貼上學員的 email');
      const { data, error } = await sb.rpc('roster_add', { p_class: f.dataset.cid, p_emails: t }); if (error) throw error;
      toast(data ? `加了 ${data} 位到名單` : '這些 email 已經在名單上了'); render();
    } else if (kind === 'hello') {
      const { data, error } = await sb.rpc('set_my_name', { p_name: String(fd.get('n')) });
      if (error) throw error;
      S.profile.display_name = data; if (S.member) S.member.nickname = data;
      toast('歡迎！籃子裡有 3 顆蛋等你孵'); go('#/today');
    } else if (kind === 'myname') {
      const { data, error } = await sb.rpc('set_my_name', { p_name: String(fd.get('n')) });
      if (error) throw error;
      S.profile.display_name = data; if (S.member) S.member.nickname = data;
      document.getElementById('me-name').textContent = data; toast('名字改好了：' + data);
    } else if (kind === 'teacher-key') {
      const { error } = await sb.rpc('become_teacher', { p_key: String(fd.get('key')) });
      if (error) throw error;
      await loadMe(); go('#/teacher');
    } else if (kind === 'new-class') {
      const { data, error } = await sb.rpc('create_class', { p_name: String(fd.get('name')).trim(), p_schedule: String(fd.get('schedule')).trim(), p_starts: fd.get('starts'), p_ends: fd.get('ends'), p_code: String(fd.get('code') || '').trim() });
      if (error) throw error;
      { const u = await sb.from('classes').update(extraVals(fd)).eq('id', data.id); if (u.error) throw u.error; }
      const tch = fd.get('teacher'); if (tch && tch !== data.teacher_id) { const r2 = await sb.rpc('set_class_teacher', { p_class: data.id, p_teacher: tch }); if (r2.error) throw r2.error; }
      await loadMe(); store.set('tc', data.id); toast('班級建好了，接著加入學員的 email'); go('#/teacher?tab=roster&c=' + data.id);
    } else if (kind === 'edit-class') {
      const { error } = await sb.rpc('update_class', { p_class: f.dataset.id, p_name: String(fd.get('name')), p_code: String(fd.get('code')), p_schedule: String(fd.get('schedule') || ''), p_starts: fd.get('starts'), p_ends: fd.get('ends') });
      if (error) throw error;
      { const u = await sb.from('classes').update(extraVals(fd)).eq('id', f.dataset.id); if (u.error) throw u.error; }
      const tch = fd.get('teacher'); if (tch) { const r2 = await sb.rpc('set_class_teacher', { p_class: f.dataset.id, p_teacher: tch }); if (r2.error) throw r2.error; }
      await loadMe(); toast('改好了'); go('#/teacher?tab=classes');
    } else if (kind === 'ws') {
      const qa = [...f.querySelectorAll('textarea')]; const a = qa.map(t => t.value.trim());
      if (!a.some(v => v)) throw new Error('至少寫一題');
      const wk = f.dataset.week ? Number(f.dataset.week) : null;
      const ans = { week: wk, q: qa.map(t => t.dataset.q), a };
      if (fd.get('share')) { const ok = fd.get('share') === 'yes', nm = fd.get('sname') === 'alias' ? 'alias' : 'real', al = String(fd.get('alias') || '').trim();
        if (ok && nm === 'alias' && !al) throw new Error('請寫下想用的化名');
        ans.share = { ok, name: ok ? nm : null, alias: ok && nm === 'alias' ? al : '' }; }
      const { error } = await sb.from('worksheet_entries').insert({ user_id: S.session.user.id, class_id: S.member ? S.member.class_id : null, kind: f.dataset.kind, visibility: fd.get('vis'), answers: ans });
      if (error) throw error;
      toast('已儲存'); go('#/log');
    } else if (kind === 'msg') {
      const body = String(fd.get('body') || '').trim();
      if (!body && !pendingAtt) return;
      const row = { class_id: actsTeacher() && f.dataset.student !== S.session.user.id ? tcid() : S.klass.id, student_id: f.dataset.student, sender_id: S.session.user.id, body: body || null,
        attached_session_id: pendingAtt && pendingAtt.k === 's' ? pendingAtt.id : null, attached_worksheet_id: pendingAtt && pendingAtt.k === 'w' ? pendingAtt.id : null };
      const { data, error } = await sb.from('messages').insert(row).select().single();
      if (error) throw error;
      f.reset(); pendingAtt = null; document.getElementById('attchip').innerHTML = '';
      appendMsg(data, '');
    } else if (kind === 'audio') {
      const file = fd.get('file'); if (!file || !file.size) throw new Error('請選一個音檔');
      if (file.size > 100 * 1024 * 1024) throw new Error('檔案太大了，最大 100 MB');
      const prog = document.getElementById('aprog'); prog.textContent = '上傳中…大檔案可能要一兩分鐘，請不要關掉畫面';
      const ext = (file.name.split('.').pop() || 'mp3').toLowerCase().replace(/[^a-z0-9]/g, '');
      const path = `w${fd.get('week')}/${Date.now()}.${ext}`;
      const up = await sb.storage.from('audio').upload(path, file, { contentType: file.type || 'audio/mpeg' });
      if (up.error) { prog.textContent = ''; throw up.error; }
      const url = sb.storage.from('audio').getPublicUrl(path).data.publicUrl;
      const { error } = await sb.from('audio_tracks').insert({ week: +fd.get('week'), title: String(fd.get('title')).trim(), url, minutes: fd.get('minutes') ? +fd.get('minutes') : null, sort: Date.now() % 100000 });
      if (error) throw error;
      toast('上傳好了，學生可以在課程頁聽到'); render();
    } else if (kind === 'comment') {
      const body = String(fd.get('body')).trim(); if (!body) return;
      const { error } = await sb.from('comments').insert({ session_id: f.dataset.sid, user_id: S.session.user.id, body });
      if (error) throw error;
      await render(); document.getElementById('p-' + f.dataset.sid)?.scrollIntoView({ block: 'center' });
    } else if (kind === 'remind') {
      const fd2 = new FormData(f); const v = { user_id: S.session.user.id, tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Taipei',
        daily_on: !!fd2.get('daily_on'), daily_time: fd2.get('daily_time'), bell_on: !!fd2.get('bell_on'), bell_from: fd2.get('bell_from'), bell_to: fd2.get('bell_to'),
        bell_count: Number(fd2.get('bell_count')) || 3, bell_day: null, updated_at: new Date().toISOString() };
      if (v.bell_on && v.bell_to <= v.bell_from) throw new Error('正念鐘的「到」要比「從」晚一點');
      const { error } = await sb.from('reminder_settings').upsert(v, { onConflict: 'user_id' }); if (error) throw error;
      toast(v.daily_on || v.bell_on ? '提醒設定好了 ♡' : '提醒都關掉了'); render();
    } else if (kind === 'done') {
      if (D.type === 'custom' && !(D.custom || '').trim()) throw new Error('先幫自訂練習取個名字');
      if (!(D.timedSec != null && !D.manual) && (D.planned ? D.min > D.planned : D.min > 120) && D.okLong !== D.min) {
        f.querySelector('.longask')?.remove();
        const box = Object.assign(document.createElement('div'), { className: 'longask', role: 'alert' });
        box.innerHTML = `<b>這次記錄是 ${D.min} 分鐘 🌿</b><span>${D.planned ? '比原本設定的 ' + D.planned + ' 分鐘久一些，' : '這次的時間比較長，'}幫你確認一下，時間有沒有記對？</span><div class="row" style="gap:8px"><button type="button" class="btn" data-long="yes" style="flex:1;white-space:nowrap">沒錯，存起來</button><button type="button" class="btn soft" data-long="fix" style="flex:1">調整一下</button></div>`;
        f.querySelector('[type=submit]').before(box); box.scrollIntoView({ block: 'center', behavior: 'smooth' });
        box.addEventListener('click', ev => { const k = ev.target.closest('[data-long]'); if (!k) return;
          if (k.dataset.long === 'yes') { D.okLong = D.min; box.remove(); f.requestSubmit(); } else { box.remove(); document.getElementById('dmin')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); } });
        return;
      }
      const { data, error } = await sb.rpc('complete_practice', {
        p_type: D.type, p_actual: D.min, p_planned: D.planned, p_custom: D.type === 'custom' ? D.custom : null,
        p_note: D.note || null, p_visibility: isSolo() ? 'private' : D.vis, p_class: S.member ? S.member.class_id : null,
        p_manual: D.timedSec == null || !!D.manual,
        p_corrected: D.timedSec != null && !D.manual && D.maxMin != null && D.min < D.maxMin
      });
      if (error) throw error;
      if ((D.att || D.pre || D.post || (S.alumni && D.alum && D.vis === 'class')) && data && data.session_id) await sb.rpc('set_session_extras', { p_session: data.session_id, p_attitude: D.att || null, p_pre: D.pre || null, p_post: D.post || null, p_alumni: S.alumni && D.alum && D.vis === 'class' ? true : null });
      S.lastAtt = D.att || null;
      S.lastType = D.type; D = null; store.set('pending', null);
      S.lastResult = data; await loadGame(); go('#/result');
    }
  } catch (err) {
    const box = f.querySelector('.err') || Object.assign(document.createElement('div'), { className: 'err', role: 'alert' });
    box.textContent = niceErr(err); if (!box.parentNode) f.prepend(box);
  } finally { busy = false; if (btn) btn.disabled = false; }
});

// ---------- 字體大小 ----------
const FONT_SIZES = [['n', '標準', 1], ['l', '大', 1.12], ['xl', '特大', 1.25]];
function applyFont() { const k = store.get('font', 'n'); document.body.dataset.fz = k; }
applyFont();

// ---------- start ----------
sb.auth.onAuthStateChange((ev, session) => {
  const was = S.session && S.session.user.id;
  S.session = session;
  if (!session) { Object.assign(S, { profile: null, member: null, klass: null, teaching: [] }); render(); return; }
  if (ev === 'PASSWORD_RECOVERY') {
    setTimeout(async () => {
      const pw = prompt('請輸入新密碼（至少 6 個字元）');
      if (pw && pw.length >= 6) { const { error } = await sb.auth.updateUser({ password: pw }); toast(error ? niceErr(error) : '密碼已更新'); }
    }, 300);
  }
  if (was !== session.user.id) { S.profile = null; setTimeout(render, 0); }
});
if (T.run !== 'idle') startTick();
})();
