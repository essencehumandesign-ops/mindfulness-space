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
  const [t, f, st, v, w] = await Promise.all([
    sb.from('practice_types').select('*').order('sort'),
    sb.from('families').select('*').order('sort'),
    sb.from('family_stages').select('*'),
    sb.from('creature_variants').select('*').order('sort'),
    sb.from('course_weeks').select('*').order('week')
  ]);
  for (const r of [t, f, st, v, w]) if (r.error) throw r.error;
  S.types = t.data;
  S.families = Object.fromEntries(f.data.map(x => [x.id, x]));
  S.stages = {}; for (const x of st.data) S.stages[x.family_id + ':' + x.stage] = x;
  S.variants = Object.fromEntries(v.data.map(x => [x.id, x]));
  S.weeks = w.data;
  S.contentLoaded = true;
}

async function loadMe() {
  const uid = S.session.user.id;
  const [p, m, c] = await Promise.all([
    sb.from('profiles').select('*').eq('id', uid).single(),
    sb.from('class_members').select('class_id,nickname,classes(*)').eq('user_id', uid),
    sb.from('classes').select('*').eq('teacher_id', uid).order('starts_on', { ascending: false })
  ]);
  if (p.error) throw p.error;
  S.profile = p.data;
  const mem = (m.data || []).filter(x => x.classes).sort((a, b) => String(b.classes.starts_on).localeCompare(String(a.classes.starts_on)));
  S.member = mem[0] || null; S.klass = S.member ? S.member.classes : null;
  S.teaching = c.data || [];
}

async function loadGame() {
  const uid = S.session.user.id;
  const [s, cr, e] = await Promise.all([
    sb.from('practice_sessions').select('*').eq('user_id', uid).eq('practiced_on', todayTW()).order('created_at'),
    sb.from('creatures').select('*').eq('user_id', uid).eq('location', 'house').order('hatched_at'),
    sb.from('eggs').select('*').eq('user_id', uid).in('status', ['basket', 'incubating']).order('created_at')
  ]);
  for (const r of [s, cr, e]) if (r.error) throw r.error;
  S.todaySessions = s.data; S.creatures = cr.data; S.eggs = e.data;
}

// ---------- creatures ----------
const STAGE_AT = [0, 0, 80, 240, 560]; // cumulative minutes where stage n starts
const STAGE_WORD = ['', '寶寶', '少年', '成年', ''];
function creatureInfo(c) {
  const fam = S.families[c.family_id] || { name_zh: '念獸', color: '#b3c4c2' };
  if (c.stage >= 4 && c.variant_id && S.variants[c.variant_id]) {
    const v = S.variants[c.variant_id];
    return { name: v.name_zh, img: v.image_url, fam, next: null };
  }
  const st = S.stages[c.family_id + ':' + c.stage];
  const name = st ? st.name_zh : (c.stage === 3 ? fam.name_zh : STAGE_WORD[c.stage] + fam.name_zh);
  const g = Number(c.growth_min) || 0;
  const goal = STAGE_AT[Math.min(c.stage + 1, 4)];
  const from = STAGE_AT[c.stage];
  return { name, img: st && st.image_url, fam, next: { left: Math.max(0, Math.ceil(goal - g)), pct: Math.min(100, Math.round((g - from) / (goal - from) * 100)) } };
}
function creatureImg(c, size) {
  const i = creatureInfo(c);
  if (i.img) return `<img src="${esc(i.img.replace(/^\//, ''))}" alt="${esc(i.name)}">`;
  return `<div class="ph" style="background:${esc(i.fam.color)};width:${size}px;height:${size}px;font-size:${Math.round(size / 3)}px" role="img" aria-label="${esc(i.name)}">${esc(i.fam.name_zh.slice(0, 1))}</div>`;
}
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
  try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === 'suspended') audio.resume(); } catch {}
}
function bell() {
  if (!audio) return;
  const t0 = audio.currentTime;
  [0, 2.2, 4.4].forEach(d => [[528, .5], [1056, .18], [1584, .08]].forEach(([f, g]) => {
    const o = audio.createOscillator(), v = audio.createGain();
    o.type = 'sine'; o.frequency.value = f;
    v.gain.setValueAtTime(0, t0 + d); v.gain.linearRampToValueAtTime(g, t0 + d + .02); v.gain.exponentialRampToValueAtTime(.0001, t0 + d + 4);
    o.connect(v).connect(audio.destination); o.start(t0 + d); o.stop(t0 + d + 4.1);
  }));
}
async function keepAwake(on) {
  try {
    if (on && 'wakeLock' in navigator && !wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => wake = null); }
    if (!on && wake) { await wake.release(); wake = null; }
  } catch {}
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && T.run === 'on') keepAwake(true); });
function startTick() {
  clearInterval(tick);
  tick = setInterval(() => {
    if (T.run === 'idle') return clearInterval(tick);
    const sec = elapsed();
    if (T.run === 'on' && !T.off && !T.alerted && sec >= T.min * 60) {
      T.alerted = true; saveT();
      if (T.bell) bell();
      if (T.buzz && navigator.vibrate) navigator.vibrate([400, 200, 400, 200, 400]);
    }
    const clock = document.getElementById('clock');
    if (clock && location.hash.startsWith('#/today')) updateTimerUI(); else if (!location.hash.startsWith('#/today')) {/* keep counting */}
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
  const isTeacher = S.profile.role === 'teacher';
  let r = name;
  if (!['teacher', 'teacher-key', 'join'].includes(r) && !S.member) r = isTeacher ? 'teacher' : 'join';
  if (r === '' ) r = 'today';
  const fn = routes[r] || routes.today;
  try { const out = await fn(); if (out != null) show(out, !['join', 'teacher', 'teacher-key', 'done', 'result'].includes(r), r); }
  catch (e) { show(`<div class="soon">出了點問題：${esc(niceErr(e))}<br><button class="btn" data-act="reload">再試一次</button></div>`); }
}
function show(html, nav = false, active = '') {
  $app.classList.toggle('no-nav', !nav);
  $app.innerHTML = html + (nav ? navBar(active) : '');
  if (active === 'today') { updateTimerUI(); maybeTour(); }
  window.scrollTo(0, 0);
}
function navBar(a) {
  const t = [['today', '今天', icon.today], ['course', '課程', icon.course], ['log', '紀錄', icon.log], ['group', '大家', icon.group], ['chat', '老師', icon.chat]];
  const cur = { companion: 'today', rules: 'today', ws: 'log', wsview: 'log' }[a] || a;
  return `<nav class="tabs" aria-label="主要選單">${t.map(([k, l, i]) => `<a href="#/${k}" class="${cur === k ? 'on' : ''}" ${cur === k ? 'aria-current="page"' : ''}>${i}${l}</a>`).join('')}</nav>`;
}

// ---------- login ----------
let loginMode = 'login', loginMsg = '';
function viewLogin() {
  $app.classList.add('no-nav');
  const signup = loginMode === 'signup';
  return `
  <div class="band center"><img class="logo big" src="img/logo.png" alt="mindfulness space 正念空間"><h1>${signup ? '建立帳號' : '歡迎回來'}</h1><div class="sub">八週正念課程 · 一起練習</div></div>
  <form class="form" data-form="login" novalidate>
    ${loginMsg}
    <label class="lab" for="em">Email</label>
    <input class="input" id="em" name="email" type="email" autocomplete="email" inputmode="email" required>
    <label class="lab" for="pw">密碼</label>
    <input class="input" id="pw" name="pw" type="password" autocomplete="${signup ? 'new-password' : 'current-password'}" minlength="6" required>
    ${signup ? '<div class="hint">密碼至少 6 個字元。</div>' : ''}
    <button class="btn block" type="submit">${signup ? '註冊' : '登入'}</button>
    <button class="link" type="button" data-act="toggle-login">${signup ? '已經有帳號了？登入' : '第一次使用？建立帳號'}</button>
    ${signup ? '' : '<button class="link" type="button" data-act="forgot">忘記密碼</button>'}
  </form>`;
}

// ---------- join a class ----------
routes.join = () => `
  <div class="band center"><img class="logo big" src="img/logo.png" alt="mindfulness space 正念空間"><h1>歡迎來到八週正念課程</h1><div class="sub">輸入老師給的班級代碼，和同學一起練習。</div></div>
  <form class="form" data-form="join">
    <label class="lab" for="code">班級代碼</label>
    <input class="input code" id="code" name="code" autocomplete="off" autocapitalize="characters" maxlength="10" required>
    <label class="lab" for="nick">在班上的稱呼</label>
    <input class="input" id="nick" name="nick" maxlength="20" value="${esc(S.profile.display_name || '')}" required>
    <div class="card hint" style="color:var(--ink2)"><b style="color:var(--ink)">誰看得到我的練習？</b><br>上課期間，只有同班同學和老師看得到。<br>結業後，你會加入校友圈，和所有結業學員一起練習。<br>每一筆紀錄，你都可以選擇「只給老師看」。</div>
    <button class="btn block" type="submit">加入班級</button>
    <div class="between"><button class="link" type="button" data-act="logout">登出</button>${S.profile.role === 'teacher' ? '<a class="link" href="#/teacher">老師後台</a>' : '<a class="link" href="#/teacher-key">我是老師</a>'}</div>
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
routes.teacher = async () => {
  if (S.profile.role !== 'teacher') return go('#/teacher-key');
  const d = new Date(); const iso = x => x.toISOString().slice(0, 10);
  const end = new Date(d.getTime() + 55 * 864e5);
  return `
  <div class="band"><div class="toprow"><img class="logo" src="img/logo.png" alt="正念空間"><button class="pill" data-act="logout" style="padding:0 14px">登出</button></div><h1>老師後台</h1><div class="sub">建立班級後，把代碼給學生就能加入。</div></div>
  <div class="sec"><h2>我的班級</h2>
    ${S.teaching.length ? S.teaching.map(c => `<div class="card"><div class="between"><b>${esc(c.name)}</b><span class="badge" style="font-size:16px;letter-spacing:.12em">${esc(c.code)}</span></div><div class="hint">${esc(c.schedule || '')} · ${esc(c.starts_on || '')} 到 ${esc(c.ends_on || '')}</div>
      ${S.member && S.member.class_id === c.id ? '' : `<button class="link" data-act="teacher-join" data-code="${esc(c.code)}">我也想用這個帳號加入練習</button>`}</div>`).join('') : '<div class="empty">還沒有班級</div>'}
    ${S.member ? '<a class="btn soft block" href="#/today">回到我的練習</a>' : ''}
  </div>
  <form class="sec" data-form="new-class" style="padding-bottom:20px">
    <h2>建立新班級</h2>
    <label class="lab" for="cn">班級名稱</label><input class="input" id="cn" name="name" placeholder="例如：2027 一月班" required>
    <label class="lab" for="cs">上課時間</label><input class="input" id="cs" name="schedule" placeholder="例如：每週六上午">
    <div class="grid2"><div><label class="lab" for="c1">開課</label><input class="input" id="c1" name="starts" type="date" value="${iso(d)}" required></div>
    <div><label class="lab" for="c2">結業</label><input class="input" id="c2" name="ends" type="date" value="${iso(end)}" required></div></div>
    <div class="hint">結業日之後，學生會自動進入校友圈。</div>
    <button class="btn block" type="submit">建立班級</button>
  </form>`;
};

// ---------- today ----------
routes.today = async () => {
  await loadGame();
  if (!T.type) { T.type = S.types[0].id; T.min = S.types[0].suggested_min; saveT(); }
  const nick = (S.member && S.member.nickname) || S.profile.display_name || '';
  const hr = new Date().getHours();
  const hi = hr < 11 ? '早安' : hr < 18 ? '午安' : '晚安';
  const p = partner();
  const pill = p ? `<a class="pill" href="#/companion" aria-label="我的小念獸 ${esc(creatureInfo(p).name)}">${creatureImg(p, 36)}${esc(creatureInfo(p).name)}</a>`
    : `<a class="pill" href="#/companion"><img src="img/egg.png" alt="">我的蛋</a>`;
  const kinds = new Set(S.todaySessions.map(s => s.practice_type)).size;
  const badge = kinds >= 3 ? '今天已做 ' + kinds + ' 種 · 每次 ×1.5' : kinds === 2 ? '已做 2 種，再 1 種 ×1.5' : '做 3 種不同練習 ×1.5';
  return `
  <div class="band">
    <div class="toprow"><img class="logo" src="img/logo.png" alt="mindfulness space 正念空間"><span data-tour="pill">${pill}</span></div>
    <h1>${hi}${nick ? '，' + esc(nick) : ''}</h1>
    <div class="orbrow">
      <div class="orb" id="orb"><div class="clock" id="clock">00:00</div><div class="what" id="what"></div><div class="state" id="state"></div></div>
      <div><div class="bandtext" id="bandtext"></div><div class="btnrow" id="tbtns"></div></div>
    </div>
  </div>
  <div class="sec">
    <h2>今天想練習什麼？</h2>
    <div class="chips" role="group" aria-label="選擇練習" data-tour="chips">
      ${S.types.map(t => `<button class="chip ${T.type === t.id ? 'on' : ''}" aria-pressed="${T.type === t.id}" data-act="pick" data-id="${t.id}" ${T.run !== 'idle' ? 'disabled' : ''}>${t.id === 'custom' ? '＋ 自訂' : esc(t.name_zh)}</button>`).join('')}
    </div>
    ${T.type === 'custom' ? `<label class="lab" for="cname" style="font-weight:500;font-size:13px;color:var(--muted)">練習名稱（自己取）</label><input class="input" id="cname" data-bind="custom" maxlength="30" placeholder="例如：正念洗碗" value="${esc(T.custom)}">` : ''}
    <div data-tour="remind" style="display:flex;flex-direction:column;gap:10px"><div style="font-size:14px;font-weight:700">設定提醒時間 <span class="hint" style="font-weight:400">按 − ＋ 調整</span></div>
    <div class="row">
      <button class="round" data-act="minus" aria-label="減少時間">−</button>
      <div class="minbox"><span>提醒</span><b id="minv">${T.off ? '—' : T.min}</b><span>${T.off ? '' : '分鐘'}</span></div>
      <button class="round" data-act="plus" aria-label="增加時間">+</button>
      <button class="chip sm ${T.off ? 'on' : ''}" aria-pressed="${T.off}" data-act="off">不提醒</button>
    </div>
    <div class="row" style="gap:6px"><span class="hint">時間到</span>
      <button class="chip sm ${T.bell ? 'on' : ''}" aria-pressed="${T.bell}" data-act="bell">${T.bell ? '✓ ' : ''}鐘聲</button>
      <button class="chip sm ${T.buzz ? 'on' : ''}" aria-pressed="${T.buzz}" data-act="buzz">${T.buzz ? '✓ ' : ''}震動</button>
      <button class="link" data-act="test-bell" style="font-size:13px;margin-left:auto">試聽</button>
    </div></div>
    <div class="hint">${T.off ? '不設提醒，碼錶會一直計時。' : T.min + ' 分鐘時提醒，想繼續就繼續。'}停下來時記錄實際時間。<button class="link" data-tour="direct" data-act="direct" style="font-size:13px;min-height:0">已經練完了？直接記錄</button></div>
    <div class="between" style="margin-top:6px"><h2>今天的練習</h2><span class="badge" data-tour="badge">${badge}</span></div>
    ${S.todaySessions.length ? S.todaySessions.map(s => `<div class="item"><div class="check">${icon.check}</div><div style="flex:1;font-size:15px">${esc(s.custom_name || typeName(s.practice_type))}${s.practice_type === 'custom' ? ' <span class="tag">自訂</span>' : ''}</div><span class="hint" style="white-space:nowrap">${s.actual_min} 分鐘${Number(s.credited_min) > s.actual_min ? ' ×1.5' : ''}</span></div>`).join('') : '<div class="empty">今天還沒有練習，從一個小小的開始就好。</div>'}
    <div style="height:8px"></div>
  </div>`;
};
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
function currentWeek() {
  if (!S.klass || !S.klass.starts_on) return null;
  const days = Math.floor((new Date(todayTW()) - new Date(S.klass.starts_on)) / 864e5);
  const w = Math.floor(days / 7) + 1;
  return w >= 1 && w <= 8 ? S.weeks.find(x => x.week === w) : null;
}

// ---------- done (record) ----------
let D = store.get('pending', null);
routes.done = () => {
  if (!D) return go('#/today');
  const t = S.types.find(x => x.id === D.type);
  const name = D.type === 'custom' ? (D.custom || '自訂練習') : t.name_zh;
  const p = partner();
  const timed = D.timedSec != null ? Math.floor(D.timedSec / 60) + ' 分 ' + (D.timedSec % 60) + ' 秒' : null;
  return `
  <div class="band" style="flex-direction:row;align-items:center;gap:16px;padding-top:calc(28px + env(safe-area-inset-top))">
    <div class="orb" style="width:80px;height:80px;box-shadow:none"><svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#2f3320" stroke-width="2.5" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg></div>
    <div><h1 style="font-size:25px">練習完成</h1><div class="sub" style="font-size:14px">${esc(name)}${timed ? ' · 碼錶 ' + timed : ''}</div></div>
  </div>
  <form class="form" data-form="done">
    ${p ? `<div class="sandcard">${creatureImg(p, 56)}<div style="font-size:14px;line-height:1.5"><b>${esc(creatureInfo(p).name)}會一起長大</b><br><span style="font-size:13px;color:var(--olive)">所有住在家裡的念獸，都會吃到這次的分鐘</span></div></div>`
      : `<div class="sandcard"><img src="img/egg.png" alt=""><div style="font-size:14px;line-height:1.5"><b>蛋正在等你</b><br><span style="font-size:13px;color:var(--olive)">這次練習會放進「${esc(t.name_zh)}巢」孵蛋</span></div></div>`}
    <div class="between"><h2 style="margin:0;font-size:17px">實際練習時間</h2>${D.timedSec != null ? `<span class="hint">碼錶：${Math.max(1, Math.round(D.timedSec / 60))} 分鐘</span>` : ''}</div>
    <div class="row">
      <button type="button" class="round" data-act="dminus" aria-label="減少一分鐘">−</button>
      <div class="minbox big"><b id="dmin">${D.min}</b><span>分鐘</span></div>
      <button type="button" class="round" data-act="dplus" aria-label="增加一分鐘">+</button>
    </div>
    <div class="hint">${D.timedSec != null ? '碼錶已經記下實際時間。忘了按停止，或中間被打斷？可以在這裡修改。' : '直接記錄：填上你實際練習的分鐘數。'}</div>
    ${D.type === 'custom' ? `<label class="lab" for="dcname">練習名稱</label><input class="input" id="dcname" data-bind-d="custom" maxlength="30" value="${esc(D.custom || '')}" placeholder="例如：正念洗碗">` : ''}
    ${D.timedSec == null ? `<label class="lab" for="dtype">練習</label><select class="input" id="dtype" data-bind-d="type">${S.types.map(x => `<option value="${x.id}" ${x.id === D.type ? 'selected' : ''}>${esc(x.name_zh)}</option>`).join('')}</select>` : ''}
    <label class="lab" for="note" style="font-size:17px;margin-top:4px">一句觀察</label>
    <textarea class="input" id="note" data-bind-d="note" maxlength="500" placeholder="例如：伸展到左邊時，發現肩膀一直在用力。">${esc(D.note || '')}</textarea>
    <div style="font-size:17px;font-weight:700;margin-top:4px">誰可以看到</div>
    <div class="seg">
      <button type="button" class="chip ${D.vis === 'class' ? 'on' : ''}" aria-pressed="${D.vis === 'class'}" data-act="vis" data-v="class">分享給同班同學</button>
      <button type="button" class="chip ${D.vis === 'teacher' ? 'on' : ''}" aria-pressed="${D.vis === 'teacher'}" data-act="vis" data-v="teacher">只給老師看</button>
    </div>
    <div class="hint">${D.vis === 'class' ? '時間和觀察會出現在「大家的練習」。' : '只有老師看得到這則觀察；練習時間仍會算進全班的分鐘數。'}</div>
    <button class="btn block" type="submit" style="margin-top:6px">儲存紀錄</button>
    <button class="link" type="button" data-act="discard" style="text-align:center">先不記錄</button>
  </form>`;
};

// ---------- result ----------
routes.result = () => {
  const r = S.lastResult; if (!r) return go('#/today');
  const parts = [];
  if (r.hatched) {
    const c = S.creatures.find(x => x.id === r.hatched.creature_id) || { family_id: r.hatched.family_id, stage: 1, growth_min: 0 };
    const i = creatureInfo(c);
    parts.push(`<div class="reveal">${creatureImg(c, 180)}<h3>孵出來了！${esc(i.name)}</h3><div class="hint">${esc(i.fam.name_zh)}家族 · ${esc(i.fam.meaning || '')}</div>${r.hatched.golden ? '<span class="badge">金蛋孵出 · 稀有款機率更高</span>' : ''}</div>`);
  }
  for (const u of r.stage_ups || []) {
    const c = S.creatures.find(x => x.id === u.creature_id);
    if (!c) continue;
    const i = creatureInfo(c);
    const final = u.to === 4;
    parts.push(`<div class="reveal">${creatureImg(c, 180)}<h3>${final ? '最終型態！' : '長大了！'}${esc(i.name)}</h3>${final && S.variants[c.variant_id] ? `<div class="hint">${esc(S.variants[c.variant_id].concept)} · ${({ common: '普通', uncommon: '少見', rare: '稀有' })[S.variants[c.variant_id].rarity]}</div>` : ''}</div>`);
  }
  const egg = r.egg ? `<div class="card"><div class="between"><b>${esc(typeName(r.egg.nest))}巢的蛋</b><span class="hint">${r.hatched ? '已孵化' : Math.floor(r.egg.progress_min) + '／40 分鐘'}</span></div><div class="bar" style="margin-top:8px"><i style="width:${Math.min(100, r.egg.progress_min / 40 * 100)}%"></i></div></div>`
    : `<div class="card hint">籃子裡沒有蛋了。完成任務、或每練習 2 天，就會拿到新的蛋。</div>`;
  return `
  <div class="band center"><h1>${r.multiplier > 1 ? '×1.5 加成！' : '記錄好了'}</h1><div class="sub">這次算 ${Number(r.credited_min)} 分鐘${r.multiplier > 1 ? '（今天做了 ' + r.types_today + ' 種練習）' : ''}</div></div>
  <div class="sec">
    ${parts.join('')}
    ${egg}
    ${r.new_eggs ? `<div class="sandcard"><img src="img/egg.png" alt=""><div><b>拿到 ${r.new_eggs} 顆新蛋</b><br><span style="font-size:13px">練習滿 2 天的獎勵，已放進籃子</span></div></div>` : ''}
    ${!parts.length && partner() ? `<div class="sandcard">${creatureImg(partner(), 56)}<div style="font-size:14px"><b>${esc(creatureInfo(partner()).name)}吃飽了 +${Number(r.credited_min)} 分鐘</b>${creatureInfo(partner()).next ? `<br><span style="font-size:13px">再 ${creatureInfo(partner()).next.left} 分鐘就會長大</span>` : ''}</div></div>` : ''}
    <a class="btn block" href="#/today">回到今天</a>
    <a class="btn soft block" href="#/companion">看我的念獸</a>
    <div style="height:16px"></div>
  </div>`;
};

// ---------- companion ----------
routes.companion = async () => {
  await loadGame();
  const p = partner();
  const nests = S.eggs.filter(e => e.status === 'incubating');
  const basket = S.eggs.filter(e => e.status === 'basket');
  const pi = p && creatureInfo(p);
  return `
  <div class="band"><div class="toprow"><a class="pill" href="#/today" style="padding:0 14px">‹ 今天</a><a class="pill" href="#/rules" style="padding:0 14px">怎麼玩？</a></div><h1>我的念獸</h1></div>
  <div class="sec">
    ${hint('companion', '這裡是你的念獸、正在孵的蛋，和本週任務。完成任務記得按「領取」拿蛋。看不懂規則，點右上角「怎麼玩？」。')}
    ${p ? `<div class="reveal" style="padding:0">${creatureImg(p, 180)}<h3>${esc(pi.name)}</h3><div class="hint">我的夥伴 · ${esc(pi.fam.name_zh)}家族</div>
      ${pi.next ? `<div style="width:100%;max-width:280px"><div class="bar"><i style="width:${pi.next.pct}%"></i></div><div class="hint" style="margin-top:4px">再 ${pi.next.left} 分鐘長大</div></div>` : '<span class="badge">最終型態</span>'}</div>`
      : '<div class="empty">還沒有念獸。練習會幫蛋保溫，滿 40 分鐘就會孵化。</div>'}
    <h2>孵蛋中</h2>
    ${nests.length ? nests.map(e => `<div class="nest"><img src="img/${e.progress_min > 20 ? 'egg-crack' : 'egg'}.png" alt=""><div class="nm">${esc(typeName(e.nest_practice_type))}巢${e.golden ? ' ✦' : ''}</div><div class="bar"><i style="width:${Math.min(100, e.progress_min / 40 * 100)}%"></i></div><span class="hint">${Math.floor(e.progress_min)}/40</span></div>`).join('') : '<div class="hint">做任何一種練習，蛋就會自動放進那個練習的巢。</div>'}
    <div class="hint">籃子裡還有 ${basket.length} 顆蛋${basket.some(e => e.golden) ? '（含金蛋）' : ''}。</div>
    <h2>住在家裡的念獸</h2>
    ${S.creatures.length ? `<div class="grid2">${S.creatures.map(c => { const i = creatureInfo(c); return `<button class="cre ${c.is_partner ? 'partner' : ''}" data-act="partner" data-id="${c.id}" aria-label="${esc(i.name)}${c.is_partner ? '，目前的夥伴' : '，設為夥伴'}">${creatureImg(c, 100)}<b>${esc(i.name)}</b><small>${c.is_partner ? '夥伴' : i.next ? '再 ' + i.next.left + ' 分鐘長大' : '最終型態'}</small></button>`; }).join('')}</div><div class="hint">點一下，換一位夥伴陪你練習。所有念獸都會一起長大。</div>` : ''}
    ${await tasksHTML()}
    <div class="hint" style="margin-top:4px">圖鑑、巢、森林會在下一批開放。</div>
    <div style="height:12px"></div>
  </div>`;
};

// ---------- rules (怎麼養念獸) ----------
routes.rules = () => {
  const fams = S.types.map(t => `<div class="item"><div style="flex:1">${esc(t.name_zh)}</div><b>${esc((S.families[t.family_id] || {}).name_zh || '')}</b></div>`).join('');
  const rows = (a) => a.map(([k, v]) => `<div class="between" style="padding:6px 0;border-bottom:1px solid var(--line)"><span>${k}</span><b>${v}</b></div>`).join('');
  return `
  <div class="band"><div class="toprow"><a class="pill" href="#/companion" style="padding:0 14px">‹ 我的念獸</a></div><h1>怎麼養小念獸</h1><div class="sub">練習本身才是重點，念獸只是陪你一起長大。</div></div>
  <div class="sec">
    <h2>1. 蛋從哪裡來</h2>
    <div class="card" style="font-size:14px">${rows([['第一次加入班級', '3 顆'], ['每練習 2 天（不用連續）', '+1 顆'], ['完成一個本週任務', '+1 顆'], ['完成本月任務', '大多是金蛋'], ['邀請朋友一起練習', '你和朋友各 +1 顆']])}</div>

    <h2>2. 孵蛋</h2>
    <div class="hint" style="color:var(--ink2)">做哪一種練習，蛋就會自動放進那種練習的巢，不用自己選。每個巢一次孵一顆蛋，七個巢可以同時孵。<br>同一個巢累積 <b>40 分鐘</b>就會孵化，孵出哪個家族，由練習決定：</div>
    ${fams}

    <h2>3. 長大</h2>
    <div class="hint" style="color:var(--ink2)">每次練習的分鐘數，會餵給<b>所有住在家裡的念獸</b>，大家一起長大。所以多做幾種練習、多孵幾隻，不會讓任何一隻長得比較慢。</div>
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

    <h2>6. 重複了怎麼辦</h2>
    <div class="hint" style="color:var(--ink2)">拿到重複的最終款，可以把牠放回班級的森林，留一句話給大家。森林是全班一起看的地方。念獸不能送給同學，每一隻都是你自己練出來的。</div>

    <button class="btn soft block" data-act="replay-tour">重看操作教學</button>
    <h2>7. 夥伴</h2>
    <div class="hint" style="color:var(--ink2)">第一隻孵出來的念獸會自動成為夥伴，出現在「今天」頁右上角。在「我的念獸」點一下，就能換一位夥伴。</div>
    <div style="height:16px"></div>
  </div>`;
};

// ---------- shared bits for batch 2 ----------
const STICKERS = ['陪伴', '加油', '抱抱', '感恩'];
const WS = {
  pleasant: { title: '愉悅事件紀錄', q: ['發生了什麼事？', '當下有察覺到愉悅的感受嗎？', '身體有什麼感覺？', '當時有什麼情緒和念頭？', '現在寫下來時，有什麼念頭？'] },
  unpleasant: { title: '不愉快事件紀錄', q: ['發生了什麼事？', '當下有察覺到不愉快的感受嗎？', '身體有什麼感覺？', '當時有什麼情緒和念頭？', '現在寫下來時，有什麼念頭？'] },
  communication: { title: '困難溝通紀錄', q: ['和誰？發生了什麼事？', '你真正想要的是什麼？', '對方想要的可能是什麼？', '實際發生了什麼？', '當時和現在，你的感受是什麼？'] },
  nourishing: { title: '滋養與消耗', q: ['一天裡，哪些事滋養你？', '哪些事消耗你？', '這週想調整的一件事'] },
  plan: { title: '課後練習計畫', q: ['我的正式練習（做什麼、多久、什麼時候）', '我的非正式練習', '練不下去的時候，我會…'] },
  reflection: { title: '本週反思', q: [] }
};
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
routes.course = async () => {
  const cur = currentWeek(); const curN = cur ? cur.week : 1;
  const n = Number(qs().get('w')) || curN;
  const w = S.weeks.find(x => x.week === n) || S.weeks[0];
  const { data: audio } = await sb.from('audio_tracks').select('*').eq('week', w.week).order('sort');
  const tabs = S.weeks.map(x => `<a class="chip ${x.week === w.week ? 'on' : ''}" href="#/course?w=${x.week}" ${x.week === w.week ? 'aria-current="page"' : ''} style="min-width:44px;display:flex;align-items:center;justify-content:center;text-decoration:none">${x.week}</a>`).join('');
  return `
  <div class="band"><h1>八週課程</h1><div class="chips" style="margin:0 -22px">${tabs}</div></div>
  <div class="sec">
    ${hint('course', '每週上完課，回來這裡看本週重點和回家練習。目前是第 <b>' + curN + '</b> 週，也可以點上面的數字看其他週。')}
    <div class="row" style="align-items:flex-start"><div class="orb" style="width:52px;height:52px;box-shadow:none;font-size:22px;font-weight:700">${w.week}</div><div><h2 style="font-size:20px">${esc(w.theme)}</h2><div class="hint">${esc(w.subtitle || '')}</div></div></div>
    <div class="card"><b style="font-size:15px">本週重點</b><div style="font-size:15px;line-height:1.7;margin-top:6px">${esc(w.focus || '')}</div></div>
    <div class="card"><b style="font-size:15px">回家練習</b>
      ${(w.home_practices || []).map(([name, freq, len]) => `<div class="between" style="padding:10px 0;border-bottom:1px solid var(--line);gap:12px"><span style="font-size:15px">${esc(name)}</span><span class="hint" style="white-space:nowrap;text-align:right">${esc(freq)}<br>${esc(len)}</span></div>`).join('')}
      ${(audio || []).length ? (audio.map(a => `<div style="margin-top:10px"><div style="font-size:14px;font-weight:700">${esc(a.title)}${a.minutes ? ' · ' + a.minutes + ' 分鐘' : ''}</div><audio controls preload="none" src="${esc(a.url)}" style="width:100%;margin-top:4px"></audio></div>`).join('')) : '<div class="hint" style="margin-top:8px">引導音檔由老師錄製，上架後會出現在這裡。</div>'}
      <a class="btn soft block" href="#/today" style="margin-top:10px">去練習</a>
    </div>
    <div class="card"><b style="font-size:15px">生活中的練習</b><div style="font-size:15px;line-height:1.7;margin-top:6px">${esc(w.informal || '')}</div>
      ${w.worksheet_kind ? `<a class="btn block" href="#/ws?kind=${w.worksheet_kind}&w=${w.week}" style="margin-top:10px">寫${WS[w.worksheet_kind].title}</a>` : ''}</div>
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
    ${qList.map((q, i) => `<label class="lab" for="q${i}">${esc(q)}</label><textarea class="input" id="q${i}" name="a${i}" data-q="${esc(q)}" maxlength="1000"></textarea>`).join('')}
    <div style="font-size:16px;font-weight:700;margin-top:4px">誰可以看到</div>
    <div class="seg"><label class="chip on" style="display:flex;align-items:center;justify-content:center;gap:6px"><input type="radio" name="vis" value="teacher" checked style="accent-color:var(--teal-d)">只給老師看</label><label class="chip" style="display:flex;align-items:center;justify-content:center;gap:6px"><input type="radio" name="vis" value="class" style="accent-color:var(--teal-d)">分享給同學</label></div>
    <button class="btn block" type="submit">儲存</button>
  </form>`;
};

// ---------- my log ----------
routes.log = async () => {
  const uid = S.session.user.id; const t = todayTW(); const since = addDays(t, -60);
  const [s, w] = await Promise.all([
    sb.from('practice_sessions').select('*').eq('user_id', uid).gte('practiced_on', since).order('created_at', { ascending: false }),
    sb.from('worksheet_entries').select('*').eq('user_id', uid).gte('created_at', since).order('created_at', { ascending: false })
  ]);
  if (s.error) throw s.error; if (w.error) throw w.error;
  const f = qs().get('f') || 'all';
  const ws0 = weekStart(t);
  const wkS = s.data.filter(x => x.practiced_on >= ws0);
  const mins = wkS.reduce((a, x) => a + x.actual_min, 0);
  const days = new Set(wkS.map(x => x.practiced_on));
  const dots = [...'一二三四五六日'].map((l, i) => { const d = addDays(ws0, i); const on = days.has(d); return `<div style="display:flex;flex-direction:column;align-items:center;gap:4px;font-size:12px;color:#f4f8f7"><span style="width:26px;height:26px;border-radius:50%;${on ? 'background:#ecebc9' : 'border:2px solid rgba(255,255,255,.45)'};${d === t ? 'outline:2px solid #fff;outline-offset:2px' : ''}"></span>${l}</div>`; }).join('');
  const items = [];
  if (f === 'all' || f === 'p') for (const x of s.data) items.push({ d: x.practiced_on, at: x.created_at, html: `<div class="card"><div class="between"><b>${esc(x.custom_name || typeName(x.practice_type))}</b><span class="hint">${x.actual_min} 分鐘${Number(x.credited_min) > x.actual_min ? ' ×1.5' : ''}</span></div>${x.note ? `<div style="font-size:15px;line-height:1.6;margin-top:4px">${esc(x.note)}</div>` : ''}<div class="hint" style="margin-top:4px">${x.visibility === 'class' ? '分享給同學' : '只給老師看'}</div></div>` });
  for (const x of w.data) {
    const isR = x.kind === 'reflection';
    if (f === 'all' || (f === 'w' && !isR) || (f === 'r' && isR)) {
      const a = x.answers || {}; const first = (a.a || []).find(v => v) || '';
      items.push({ d: twDate(x.created_at), at: x.created_at, html: `<div class="card"><div class="between"><b>${esc((WS[x.kind] || { title: x.kind }).title)}${a.week ? ` <span class="hint">第 ${a.week} 週</span>` : ''}</b><span class="tag">${isR ? '反思' : '學習單'}</span></div><div style="font-size:15px;line-height:1.6;margin-top:4px">${esc(first.slice(0, 80))}${first.length > 80 ? '…' : ''}</div><div class="between"><span class="hint">${x.visibility === 'class' ? '分享給同學' : '只給老師看'}</span><a class="link" href="#/wsview?id=${x.id}" style="font-size:13px">看全部</a></div></div>` });
    }
  }
  items.sort((a, b) => b.at.localeCompare(a.at));
  let last = '', list = '';
  for (const it of items) { if (it.d !== last) { list += `<div class="hint" style="margin-top:6px;font-weight:700">${dayLabel(it.d)}</div>`; last = it.d; } list += it.html; }
  const fil = [['all', '全部'], ['p', '練習'], ['w', '學習單'], ['r', '反思']].map(([k, l]) => `<a class="chip sm ${f === k ? 'on' : ''}" href="#/log?f=${k}" style="text-decoration:none;display:flex;align-items:center">${l}</a>`).join('');
  return `
  <div class="band">
    <div class="toprow"><h1>我的紀錄</h1><button class="btn white" data-act="direct" style="min-height:40px;font-size:14px;padding:0 16px">＋ 記錄練習</button></div>
    <div class="between"><span class="sub">這一週</span><span><b style="font-size:26px">${mins}</b> 分鐘</span></div>
    <div style="display:flex;justify-content:space-between">${dots}</div>
    <div class="sub" style="font-size:13px">練習 ${days.size}／7 天 · 沒練習的那天也沒關係，回來就好</div>
  </div>
  <div class="sec">
    ${hint('log', '這裡是你自己的練習、學習單和反思。只有你和老師看得到全部；選「分享給同學」的才會出現在「大家」。')}
    <div class="chips">${fil}</div>
    ${f === 'w' || f === 'r' || f === 'all' ? `<div class="row" style="gap:8px;flex-wrap:wrap">${['pleasant', 'unpleasant', 'communication', 'nourishing', 'plan'].map(k => `<a class="chip sm" href="#/ws?kind=${k}" style="text-decoration:none;display:flex;align-items:center">＋ ${WS[k].title}</a>`).join('')}</div>` : ''}
    ${list || '<div class="empty">還沒有紀錄。</div>'}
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
    <div class="hint">${x.visibility === 'class' ? '分享給同學' : '只給老師看'}</div>
    ${x.user_id === S.session.user.id ? `<button class="link" data-act="ws-del" data-id="${x.id}" style="color:#9b3b2e">刪除這份</button>` : ''}
  </div>`;
};

// ---------- everyone ----------
routes.group = async () => {
  if (!S.klass) return go('#/join');
  const cid = S.klass.id;
  const [sum, feed, ws] = await Promise.all([
    sb.rpc('class_summary', { p_class: cid }),
    sb.from('practice_sessions').select('*').eq('class_id', cid).eq('visibility', 'class').order('created_at', { ascending: false }).limit(40),
    sb.from('worksheet_entries').select('*').eq('class_id', cid).eq('visibility', 'class').order('created_at', { ascending: false }).limit(20)
  ]);
  for (const r of [sum, feed, ws]) if (r.error) throw r.error;
  const sm = sum.data;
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
      <div class="between"><span style="font-size:14px"><b>${esc(memberName[x.user_id] || '同學')}</b> · ${esc(x.custom_name || typeName(x.practice_type))} ${x.actual_min} 分鐘</span><span class="hint" style="white-space:nowrap">${ago(x.created_at)}</span></div>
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
    ${hint('group', '同學選「分享給同學」的練習會出現在這裡。可以給一個貼圖或留言，彼此陪伴。')}
    <div class="between"><h2>今天練習了</h2><span class="hint">${todayN}／${sm.members.length} 位</span></div>
    <div class="row" style="flex-wrap:wrap;gap:10px">${sm.members.map(m => `<div style="display:flex;flex-direction:column;align-items:center;gap:3px;width:52px;font-size:12px;text-align:center"><span class="av ${m.today ? 'on' : ''}">${esc(m.nickname.slice(0, 1))}</span><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;width:100%">${esc(m.nickname)}</span></div>`).join('')}</div>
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
    ${t.claimed ? '<span class="hint">已領取</span>' : done ? `<button class="btn" data-act="claim" data-id="${t.id}" style="min-height:40px;padding:0 14px;font-size:14px">領取</button>` : ''}</div>`; };
  const wk = data.filter(t => t.period === 'weekly'), mo = data.filter(t => t.period === 'monthly');
  return `<h2>本週任務</h2><div class="hint">每週一更新 · 完成一個 +1 蛋</div>${wk.map(row).join('')}<h2>本月任務</h2>${mo.map(row).join('')}`;
}

// ---------- coming next ----------
const soon = (title, what) => () => `<div class="band"><h1>${title}</h1></div><div class="soon">${what}<br><br>這一頁會在下一批開放。</div>`;
routes.chat = soon('老師', '和老師的私密對話');

// ---------- first-time walkthrough (操作教學) ----------
const TOUR = [
  { t: null, h: '歡迎來到正念空間', b: '花 30 秒，帶你看一下怎麼用。隨時可以按「略過」。' },
  { t: '[data-tour=chips]', h: '1. 選今天的練習', b: '左右滑動，選你想做的練習。清單裡沒有的，按「＋ 自訂」自己取名字，任何正念的事都算。' },
  { t: '[data-tour=remind]', h: '2. 設定提醒', b: '按 − ＋ 調整提醒時間。時間到會響鐘（Android 手機也會震動），想繼續就繼續。不想被打擾，就選「不提醒」。' },
  { t: '#tbtns', h: '3. 開始練習', b: '按「開始練習」，碼錶會從 0 開始計時。練完按「結束」，再確認實際分鐘、寫一句觀察。' },
  { t: '[data-tour=direct]', h: '練完才想到要記？', b: '沒有用碼錶也沒關係，按這裡直接記錄分鐘數。' },
  { t: '[data-tour=badge]', h: '4. 多做幾種，×1.5', b: '同一天做到第 3 種不同的練習，之後每次的分鐘都 ×1.5。' },
  { t: '[data-tour=pill]', h: '5. 你的小念獸', b: '每次練習都會幫蛋保溫，滿 40 分鐘就孵化，之後一起長大。點這裡看念獸和「怎麼玩」規則。' },
  { t: 'nav.tabs', h: '6. 其他地方', b: '下面可以看課程、自己的紀錄、同學的練習，還有和老師私下說話。' },
  { t: null, h: '準備好了', b: '從一個小小的練習開始就好。三分鐘呼吸空間，也是很好的開始。', last: true }
];
const tourKey = () => 'tour.' + (S.session ? S.session.user.id : '');
let tourI = -1;
function maybeTour() { if (store.get(tourKey(), null) || T.run !== 'idle' || tourI >= 0) return; setTimeout(() => { if (location.hash.startsWith('#/today') || !location.hash || location.hash === '#/') startTour(); }, 500); }
function startTour() { tourI = 0; drawTour(); window.addEventListener('resize', drawTour); }
function endTour() { tourI = -1; store.set(tourKey(), 1); document.getElementById('tour')?.remove(); window.removeEventListener('resize', drawTour); }
function drawTour() {
  if (tourI < 0) return;
  const st = TOUR[tourI];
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
  const dots = TOUR.map((_, i) => `<i class="${i === tourI ? 'on' : ''}"></i>`).join('');
  o.innerHTML = `${hole}<div class="tour-card" role="dialog" aria-modal="true" aria-labelledby="tour-h" style="${pos}left:${(vw - cardW) / 2}px;width:${cardW}px">
    <h3 id="tour-h">${esc(st.h)}</h3><p>${esc(st.b)}</p>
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
const step = (m, d) => Math.max(1, Math.min(180, d > 0 ? (m < 10 ? m + 1 : m + 5) : (m <= 10 ? m - 1 : m - 5)));
$app.addEventListener('input', e => {
  const k = e.target.dataset.bind; if (k) { T[k] = e.target.value; saveT(); updateTimerUI(); }
  const d = e.target.dataset.bindD; if (d && D) { D[d] = e.target.value; store.set('pending', D); }
});
$app.addEventListener('change', e => {
  if (e.target.name === 'vis' && e.target.type === 'radio') e.target.closest('.seg').querySelectorAll('label').forEach(l => l.classList.toggle('on', l.contains(e.target))); if (e.target.dataset.bindD === 'type' && D) { D.type = e.target.value; store.set('pending', D); render(); } });

$app.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act;
  const rerender = () => render();
  switch (a) {
    case 'reload': location.reload(); break;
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
    case 'replay-tour': store.set(tourKey(), null); go('#/today'); break;
    case 'toggle-login': loginMode = loginMode === 'login' ? 'signup' : 'login'; loginMsg = ''; show(viewLogin()); break;
    case 'forgot': {
      const em = document.getElementById('em').value.trim();
      if (!em) { toast('請先填上 Email'); break; }
      const { error } = await sb.auth.resetPasswordForEmail(em, { redirectTo: location.origin + location.pathname });
      toast(error ? niceErr(error) : '重設密碼的信已寄出');
      break;
    }
    case 'logout': await sb.auth.signOut(); break;
    case 'pick': { const t = S.types.find(x => x.id === b.dataset.id); T.type = t.id; T.min = t.suggested_min; T.off = false; saveT(); rerender(); break; }
    case 'minus': T.min = step(T.min, -1); T.off = false; saveT(); rerender(); break;
    case 'plus': T.min = step(T.min, 1); T.off = false; saveT(); rerender(); break;
    case 'off': T.off = !T.off; saveT(); rerender(); break;
    case 'bell': T.bell = !T.bell; saveT(); rerender(); break;
    case 'buzz': T.buzz = !T.buzz; saveT(); rerender(); if (T.buzz && !navigator.vibrate) toast('這支手機的瀏覽器不支援震動（iPhone 不支援）'); break;
    case 'test-bell': unlockAudio(); bell(); if (navigator.vibrate) navigator.vibrate(300); break;
    case 'start':
      if (T.type === 'custom' && !T.custom.trim()) { toast('先幫自訂練習取個名字'); document.getElementById('cname')?.focus(); break; }
      unlockAudio(); T.run = 'on'; T.startedAt = Date.now(); T.pausedTotal = 0; T.pausedAt = null; T.alerted = false; saveT();
      keepAwake(true); startTick(); rerender(); break;
    case 'pause':
      if (T.run === 'on') { T.run = 'paused'; T.pausedAt = Date.now(); }
      else { T.pausedTotal += Date.now() - T.pausedAt; T.pausedAt = null; T.run = 'on'; unlockAudio(); }
      saveT(); updateTimerUI(); break;
    case 'cancel':
      if (!confirm('取消這次計時？（不會記錄）')) break;
      T.run = 'idle'; saveT(); keepAwake(false); rerender(); break;
    case 'finish': {
      const sec = elapsed();
      D = { type: T.type, custom: T.custom, planned: T.off ? null : T.min, timedSec: sec, min: Math.max(1, Math.round(sec / 60)), note: '', vis: 'class' };
      store.set('pending', D); T.run = 'idle'; saveT(); keepAwake(false); go('#/done'); break;
    }
    case 'direct': {
      const t = S.types.find(x => x.id === T.type);
      D = { type: T.type, custom: T.custom, planned: null, timedSec: null, min: t ? t.suggested_min : 10, note: '', vis: 'class' };
      store.set('pending', D); go('#/done'); break;
    }
    case 'dminus': D.min = Math.max(1, D.min - 1); store.set('pending', D); document.getElementById('dmin').textContent = D.min; break;
    case 'dplus': D.min = Math.min(600, D.min + 1); store.set('pending', D); document.getElementById('dmin').textContent = D.min; break;
    case 'vis': D.vis = b.dataset.v; store.set('pending', D); rerender(); break;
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
      const email = String(fd.get('email')).trim(), password = String(fd.get('pw'));
      if (!email || password.length < 6) throw new Error(password.length < 6 ? 'Password should be at least 6' : 'invalid format');
      if (loginMode === 'signup') {
        const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } });
        if (error) throw error;
        if (!data.session) { loginMode = 'login'; loginMsg = '<div class="ok">確認信已寄到你的信箱，點信裡的連結後，再回來登入。</div>'; show(viewLogin()); }
      } else {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
    } else if (kind === 'join') {
      const { error } = await sb.rpc('join_class', { p_code: String(fd.get('code')).trim(), p_nickname: String(fd.get('nick')).trim() });
      if (error) throw error;
      await loadMe(); toast('歡迎！籃子裡有 3 顆蛋等你孵'); go('#/today');
    } else if (kind === 'teacher-key') {
      const { error } = await sb.rpc('become_teacher', { p_key: String(fd.get('key')) });
      if (error) throw error;
      await loadMe(); go('#/teacher');
    } else if (kind === 'new-class') {
      const { data, error } = await sb.rpc('create_class', { p_name: String(fd.get('name')).trim(), p_schedule: String(fd.get('schedule')).trim(), p_starts: fd.get('starts'), p_ends: fd.get('ends') });
      if (error) throw error;
      await loadMe(); toast('班級代碼：' + data.code); render();
    } else if (kind === 'ws') {
      const qa = [...f.querySelectorAll('textarea')]; const a = qa.map(t => t.value.trim());
      if (!a.some(v => v)) throw new Error('至少寫一題');
      const wk = f.dataset.week ? Number(f.dataset.week) : null;
      const { error } = await sb.from('worksheet_entries').insert({ user_id: S.session.user.id, class_id: S.member ? S.member.class_id : null, kind: f.dataset.kind, visibility: fd.get('vis'), answers: { week: wk, q: qa.map(t => t.dataset.q), a } });
      if (error) throw error;
      toast('已儲存'); go('#/log');
    } else if (kind === 'comment') {
      const body = String(fd.get('body')).trim(); if (!body) return;
      const { error } = await sb.from('comments').insert({ session_id: f.dataset.sid, user_id: S.session.user.id, body });
      if (error) throw error;
      await render(); document.getElementById('p-' + f.dataset.sid)?.scrollIntoView({ block: 'center' });
    } else if (kind === 'done') {
      if (D.type === 'custom' && !(D.custom || '').trim()) throw new Error('先幫自訂練習取個名字');
      const { data, error } = await sb.rpc('complete_practice', {
        p_type: D.type, p_actual: D.min, p_planned: D.planned, p_custom: D.type === 'custom' ? D.custom : null,
        p_note: D.note || null, p_visibility: D.vis, p_class: S.member ? S.member.class_id : null
      });
      if (error) throw error;
      D = null; store.set('pending', null);
      S.lastResult = data; await loadGame(); go('#/result');
    }
  } catch (err) {
    const box = f.querySelector('.err') || Object.assign(document.createElement('div'), { className: 'err', role: 'alert' });
    box.textContent = niceErr(err); if (!box.parentNode) f.prepend(box);
  } finally { busy = false; if (btn) btn.disabled = false; }
});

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
