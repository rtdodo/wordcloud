'use strict';
/* 워드클라우드 라이브 — 화면 */

// ───────── 공통 도구 ─────────
const $app = document.getElementById('app');
// 배포 위치 설정 — GitHub Pages 에서는 config.js 가 base·api 를 채움 (로컬·Worker 직접 접속 때는 비어 있음)
const CFG = window.WC_CONFIG || {};
const BASE = CFG.base || '/'; // 예: '/wordcloud/'
const API_BASE = CFG.api || ''; // 예: 'https://wordcloud-live.kdohi3328.workers.dev'
const ORIGIN = location.origin + BASE.replace(/\/$/, ''); // 참여 주소 앞부분
const HOST_LABEL = location.host + BASE.replace(/\/$/, '');
const U = (path) => BASE + path.replace(/^\//, ''); // 화면 주소

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'html') el.innerHTML = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  for (const k of kids.flat()) {
    if (k == null || k === false) continue;
    el.append(k.nodeType ? k : document.createTextNode(String(k)));
  }
  return el;
}

async function api(path, opts = {}) {
  const headers = { 'content-type': 'application/json' };
  if (opts.key) headers['x-host-key'] = opts.key;
  const res = await fetch(API_BASE + '/api' + path, {
    method: opts.method || 'GET',
    headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    cache: 'no-store',
  });
  let data = {};
  try { data = await res.json(); } catch {}
  if (!res.ok) throw Object.assign(new Error(data.error || '요청 실패'), { status: res.status });
  return data;
}

let toastTimer;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 2400);
}

const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { localStorage.setItem(k, JSON.stringify(v)); },
};
function participantId() {
  let id = store.get('wc.pid');
  if (!id) { id = crypto.randomUUID(); store.set('wc.pid', id); }
  return id;
}
function hosts() { return store.get('wc.hosts', {}); }
function saveHost(code, key, name) {
  const all = hosts();
  all[code] = { key, name: name || all[code]?.name || '', at: Date.now() };
  store.set('wc.hosts', all);
}

function qrSvg(text, cell = 4) {
  if (!window.qrcode) return h('span');
  const q = qrcode(0, 'M');
  q.addData(text); q.make();
  return h('div', { class: 'qr', html: q.createSvgTag({ cellSize: cell, margin: 0, scalable: true }) });
}
function whenQr(fn) {
  if (window.qrcode) return fn();
  window.addEventListener('load', fn, { once: true });
}

async function copy(text, msg = '복사했습니다') {
  try { await navigator.clipboard.writeText(text); toast(msg); }
  catch { prompt('복사해서 쓰세요', text); }
}

const fmtTime = (ms) => {
  if (!ms) return '';
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};
const STATUS = { live: '진행 중', draft: '대기', closed: '마감' };
const badge = (s) => h('span', { class: 'badge ' + s }, STATUS[s] || s);

let timers = [];
function every(ms, fn) { fn(); const id = setInterval(fn, ms); timers.push(id); return id; }
function clearTimers() { timers.forEach(clearInterval); timers = []; }

// ───────── 워드클라우드 ─────────
// 색 테마 — 진행자가 워드클라우드마다 고르고, 참여·발표 화면이 그 질문의 색을 따라감
const THEMES = {
  a: { name: '딥 청록', sw: ['#0f6b63', '#b8902f'],
       pal: ['#0f6b63', '#13877c', '#0e4f5c', '#b8902f', '#1f7a8c', '#2f4858', '#8a6d1f', '#3f8f80'],
       dark: ['#5fc9b9', '#9adbd0', '#e8c66a', '#f2a65a', '#7fc8d9', '#cdebe5', '#b7d9a8', '#f5e6b8'], bg: '#0a2421' },
  b: { name: '옥색', sw: ['#2a9d8f', '#e76f51'],
       pal: ['#1f7a6e', '#2a9d8f', '#264653', '#d99a2b', '#e76f51', '#3d8b7d', '#577590', '#b5651d'],
       dark: ['#6fd3c4', '#a8e6dc', '#f4c86a', '#f4a261', '#8fc1e3', '#e9f5f2', '#f6b8a5', '#c7e8b0'], bg: '#0f2f2b' },
  c: { name: '청녹 크림', sw: ['#145c5a', '#c8a45a'],
       pal: ['#145c5a', '#1e7a76', '#2b4a4f', '#a8843a', '#8c4a2f', '#3b6e6a', '#5a6b4f', '#6b5a3a'],
       dark: ['#7cc7bf', '#b4e0da', '#e2c27c', '#e8a87c', '#a9cfc6', '#f3ead3', '#c9d8a8', '#d9c4a0'], bg: '#0c2b2a' },
  blue: { name: '파랑', sw: ['#2563eb', '#db2777'],
       pal: ['#1d4ed8', '#2563eb', '#7c3aed', '#db2777', '#ea580c', '#0369a1', '#4f46e5', '#334155'],
       dark: ['#60a5fa', '#93c5fd', '#c4b5fd', '#f9a8d4', '#fdba74', '#7dd3fc', '#a5b4fc', '#f1f5f9'], bg: '#0b1220' },
};
const DEFAULT_THEME = 'a';
let THEME = DEFAULT_THEME;
const themeListeners = new Set();
let themeApplied = false;
function applyTheme(t) {
  if (!THEMES[t]) t = DEFAULT_THEME;
  if (t === THEME && themeApplied) return;
  THEME = t; themeApplied = true;
  if (t === 'blue') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
  themeListeners.forEach((fn) => fn());
}
applyTheme(DEFAULT_THEME);
const pal = (dark) => (dark ? THEMES[THEME].dark : THEMES[THEME].pal);
// 색 고르기 칸 (모달·설정에서 씀)
function themePicker(value, onPick) {
  const wrap = h('div', { class: 'theme-pick' });
  const draw = (v) => wrap.replaceChildren(...Object.entries(THEMES).map(([k, t]) =>
    h('button', { type: 'button', class: 'tp' + (k === v ? ' on' : ''), title: t.name, onclick: () => { draw(k); onPick(k); } },
      h('span', { class: 'tp-sw' }, h('i', { style: { background: t.sw[0] } }), h('i', { style: { background: t.sw[1] } })),
      t.name)));
  draw(value);
  return wrap;
}
function hash(s) { let x = 0; for (const c of s) x = (x * 31 + c.codePointAt(0)) >>> 0; return x; }

const measureCtx = document.createElement('canvas').getContext('2d');
const FONT = 'Pretendard, -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';

function layoutCloud(words, W, H) {
  const list = words.slice(0, 50); // 슬라이도: 가장 많은 50개만 표시
  if (!list.length || W < 20 || H < 20) return [];
  const max = list[0].count, min = list[list.length - 1].count;
  let maxF = Math.min(H / 3, W / 5, 140);
  let minF = Math.max(12, maxF / 7);
  const cx = W / 2, cy = H / 2, aspect = W / H;

  for (let attempt = 0; attempt < 8; attempt++) {
    const placed = [];
    let fail = false;
    for (let i = 0; i < list.length; i++) {
      const w = list[i];
      const ratio = max === min ? (list.length === 1 ? 1 : 0.55) : (w.count - min) / (max - min);
      const fs = minF + (maxF - minF) * Math.pow(ratio, 0.75);
      measureCtx.font = `800 ${fs}px ${FONT}`;
      const tw = measureCtx.measureText(w.word).width + 2;
      const th = fs * 1.08;
      const pad = Math.max(2, fs * 0.08);
      let spot = null;
      if (tw > W) { fail = i < 3; if (fail) break; continue; }
      for (let t = 0; t < 4000; t++) {
        const a = t * 0.12;
        const r = 1.6 * a;
        const x = cx + r * Math.cos(a) * Math.sqrt(aspect);
        const y = cy + r * Math.sin(a) / Math.sqrt(aspect);
        const L = x - tw / 2, T = y - th / 2;
        if (L < 0 || T < 0 || L + tw > W || T + th > H) {
          if (r * Math.min(Math.sqrt(aspect), 1 / Math.sqrt(aspect)) > Math.hypot(W, H)) break;
          continue;
        }
        let hit = false;
        for (const p of placed) {
          if (L < p.x + p.w + pad && L + tw + pad > p.x && T < p.y + p.h + pad && T + th + pad > p.y) { hit = true; break; }
        }
        if (!hit) { spot = { x: L, y: T }; break; }
      }
      if (!spot) {
        if (i < Math.max(3, list.length * 0.6)) { fail = true; break; }
        continue; // 작은 단어는 자리가 없으면 생략
      }
      placed.push({ ...w, x: spot.x, y: spot.y, w: tw, h: th, fs, rank: i });
    }
    if (!fail) return placed;
    maxF *= 0.86; minF = Math.max(10, minF * 0.92);
  }
  return [];
}

class Cloud {
  constructor(el, opts = {}) {
    this.el = h('div', { class: 'cloud' });
    this.emptyEl = h('div', { class: 'cloud-empty' }, opts.emptyText || '아직 답변이 없습니다');
    el.append(this.el, this.emptyEl);
    this.opts = opts;
    this.nodes = new Map();
    this.words = [];
    this.ro = new ResizeObserver(() => this.render());
    this.ro.observe(this.el);
    this.onTheme = () => this.render();
    themeListeners.add(this.onTheme);
  }
  setDark(d) { this.opts.dark = d; this.render(true); }
  update(words) {
    const sig = JSON.stringify(words.map((w) => [w.norm, w.count]));
    if (sig === this.sig) return;
    this.sig = sig;
    this.words = words;
    this.render();
  }
  render() {
    const W = this.el.clientWidth, H = this.el.clientHeight;
    const placed = layoutCloud(this.words, W, H);
    this.placed = placed; this.W = W; this.H = H;
    this.emptyEl.hidden = this.words.length > 0;
    const colors = pal(this.opts.dark);
    const seen = new Set();
    for (const p of placed) {
      seen.add(p.norm);
      let n = this.nodes.get(p.norm);
      const fresh = !n;
      if (fresh) {
        n = h('div', { class: 'wd new' }, p.word);
        if (this.opts.onClick) { n.style.cursor = 'pointer'; n.addEventListener('click', () => this.opts.onClick(n._w)); }
        this.el.append(n);
        this.nodes.set(p.norm, n);
      }
      n._w = p;
      n.classList.remove('gone');
      n.title = `${p.word} · ${p.count}`;
      n.style.color = colors[p.rank === 0 ? 0 : hash(p.norm) % colors.length];
      n.style.fontSize = p.fs + 'px';
      n.style.transform = `translate(${p.x}px, ${p.y}px)`;
      if (fresh) requestAnimationFrame(() => requestAnimationFrame(() => n.classList.remove('new')));
    }
    for (const [k, n] of this.nodes) {
      if (!seen.has(k)) {
        n.classList.add('gone');
        setTimeout(() => { if (n.classList.contains('gone')) { n.remove(); this.nodes.delete(k); } }, 500);
      }
    }
  }
  destroy() { this.ro.disconnect(); themeListeners.delete(this.onTheme); }
  toPNG(title, filename) {
    const scale = 2, top = title ? 90 : 20;
    const c = document.createElement('canvas');
    c.width = (this.W + 40) * scale; c.height = (this.H + top + 20) * scale;
    const x = c.getContext('2d');
    x.scale(scale, scale);
    x.fillStyle = this.opts.dark ? THEMES[THEME].bg : '#ffffff';
    x.fillRect(0, 0, c.width, c.height);
    const colors = pal(this.opts.dark);
    if (title) {
      x.fillStyle = this.opts.dark ? '#ffffff' : '#0f172a';
      x.font = `800 28px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText(title, (this.W + 40) / 2, 50, this.W);
    }
    x.textAlign = 'left'; x.textBaseline = 'top';
    for (const p of this.placed || []) {
      x.font = `800 ${p.fs}px ${FONT}`;
      x.fillStyle = colors[p.rank === 0 ? 0 : hash(p.norm) % colors.length];
      x.fillText(p.word, 20 + p.x + 1, top + p.y + p.fs * 0.04);
    }
    const a = document.createElement('a');
    a.download = filename || 'wordcloud.png';
    a.href = c.toDataURL('image/png');
    a.click();
  }
}

// 이미지 파일 → 줄인 data URL
function readImage(file) {
  return new Promise((ok, no) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1200 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      let q = 0.85, url = c.toDataURL('image/jpeg', q);
      while (url.length > 850000 && q > 0.3) { q -= 0.15; url = c.toDataURL('image/jpeg', q); }
      URL.revokeObjectURL(img.src);
      url.length > 850000 ? no(new Error('이미지가 너무 큽니다')) : ok(url);
    };
    img.onerror = () => no(new Error('이미지를 읽을 수 없습니다'));
    img.src = URL.createObjectURL(file);
  });
}

// ───────── 라우터 ─────────
function route() {
  clearTimers();
  $app.innerHTML = '';
  document.body.style.background = '';
  applyTheme(store.get('wc.lastTheme', DEFAULT_THEME));
  let p = location.pathname;
  if (BASE !== '/' && p.startsWith(BASE)) p = '/' + p.slice(BASE.length);
  else if (BASE !== '/' && p + '/' === BASE) p = '/';
  let m;
  if ((m = p.match(/^\/host\/(\d{6})\/?$/))) return hostPage(m[1]);
  if ((m = p.match(/^\/present\/(\d{6})\/?$/))) return presentPage(m[1]);
  if ((m = p.match(/^\/(?:j\/)?(\d{6})\/?$/))) return joinPage(m[1]);
  return homePage();
}
function go(path) { history.pushState(null, '', U(path)); route(); }
window.addEventListener('popstate', route);

// ───────── 첫 화면 ─────────
function homePage() {
  document.title = '워드클라우드 라이브';
  const codeIn = h('input', { class: 'input', inputmode: 'numeric', maxlength: 6, placeholder: '참여 코드 6자리', autocomplete: 'off' });
  const enter = () => {
    const c = codeIn.value.replace(/\D/g, '');
    if (c.length !== 6) return toast('참여 코드 6자리를 입력해 주세요');
    go('/' + c);
  };
  codeIn.addEventListener('keydown', (e) => e.key === 'Enter' && enter());

  const nameIn = h('input', { class: 'input', placeholder: '예) 12월 전사 워크숍', maxlength: 60 });
  const create = async (e) => {
    const btn = e.currentTarget; btn.disabled = true;
    try {
      const r = await api('/events', { method: 'POST', body: { name: nameIn.value } });
      saveHost(r.code, r.hostKey, r.name);
      go('/host/' + r.code);
    } catch (err) { toast(err.message); btn.disabled = false; }
  };

  const my = Object.entries(hosts()).sort((a, b) => b[1].at - a[1].at);
  $app.append(
    h('div', { class: 'home' },
      h('div', { class: 'logo' }, h('i', null, 'W'), '워드클라우드 라이브'),
      h('h1', null, '참여하기'),
      h('div', { class: 'muted' }, '진행자가 알려준 코드를 입력하세요.'),
      h('div', { class: 'card' }, h('div', { class: 'codebox' }, codeIn, h('button', { class: 'btn primary lg', onclick: enter }, '입장'))),
      h('h1', null, '진행하기'),
      h('div', { class: 'muted' }, '이벤트 하나에 워드클라우드를 몇 개든 만들 수 있고, 지난 결과는 모두 남습니다.'),
      h('div', { class: 'card' },
        h('label', { class: 'label' }, '이벤트 이름'),
        nameIn,
        h('button', { class: 'btn primary lg', style: { width: '100%', marginTop: '12px' }, onclick: create }, '새 이벤트 만들기')),
      my.length ? h('div', { class: 'card myevents' },
        h('label', { class: 'label' }, '내가 만든 이벤트 (이 브라우저)'),
        my.map(([code, v]) => h('a', { href: U('/host/' + code), onclick: (e) => { e.preventDefault(); go('/host/' + code); } },
          h('span', null, v.name || '이벤트', ' ', h('small', null, '#' + code)),
          h('span', { style: { display: 'flex', alignItems: 'center', gap: '8px' } }, h('small', null, fmtTime(v.at)),
            h('button', { class: 'btn sm ghost danger', onclick: async (e) => {
              e.preventDefault(); e.stopPropagation();
              if (!confirm(`"${v.name || '이벤트'}" (#${code}) 이벤트를 삭제할까요?\n워드클라우드와 답변이 모두 지워지고 되돌릴 수 없습니다.`)) return;
              try { await api('/events/' + code, { method: 'DELETE', key: v.key }); }
              catch (er) { if (er.status !== 404) return toast(er.message); }
              const all = hosts(); delete all[code]; store.set('wc.hosts', all);
              toast('삭제했습니다'); route();
            } }, '삭제'))))) : null,
    )
  );
  setTimeout(() => codeIn.focus(), 50);
}

// ───────── 참여자 화면 ─────────
function joinPage(code) {
  const pid = participantId();
  let ev = null, pollId = null, mine = [], cloud = null, lastKey = '';
  const head = h('div', { class: 'join-head' }, h('b', null, '…'), h('span', { class: 'faint' }, '#' + code));
  const bodyEl = h('div', { class: 'join-body' });
  $app.append(h('div', { class: 'join' }, head, bodyEl));

  async function loadMine() {
    try { mine = (await api(`/polls/${pollId}/mine?pid=${encodeURIComponent(pid)}`)).words; } catch { mine = []; }
  }

  async function tick() {
    try { ev = await api('/events/' + code); }
    catch (e) {
      if (e.status === 404) { bodyEl.replaceChildren(h('div', { class: 'waiting' }, h('div', { class: 'big' }, '없는 참여 코드입니다'), h('p', null, h('a', { href: U('/') }, '처음으로')))); clearTimers(); }
      return;
    }
    head.firstChild.textContent = ev.name;
    document.title = ev.name;
    const p = ev.activePoll;
    if (p) applyTheme(p.theme);
    if (p && p.id !== pollId) { pollId = p.id; await loadMine(); }
    if (!p) pollId = null;
    const key = p ? [p.id, p.status, p.question, p.description, p.multiple, p.charLimit, p.hasImage, p.showResults, mine.length].join('|') : 'none';
    if (key !== lastKey) { lastKey = key; draw(p); }
    if (cloud && p && p.showResults) {
      try { const r = await api('/polls/' + p.id); if (r.results) cloud.update(r.results.words); } catch {}
    }
  }

  function draw(p) {
    if (cloud) { cloud.destroy(); cloud = null; }
    if (!p) {
      bodyEl.replaceChildren(h('div', { class: 'waiting' },
        h('div', { class: 'dots' }, h('span'), h('span'), h('span')),
        h('div', null, '진행자가 질문을 시작하면 여기에 나타납니다.')));
      return;
    }
    const canSend = p.multiple ? mine.length < 100 : mine.length < 1;
    const kids = [h('div', null, badge(p.status)), h('div', { class: 'question' }, p.question)];
    if (p.description) kids.push(h('div', { class: 'desc' }, p.description));
    if (p.hasImage) kids.push(h('img', { class: 'poll-img', src: `${API_BASE}/api/polls/${p.id}/image?v=${p.id}`, alt: '' }));
    if (p.status === 'live' && canSend) {
      const lim = p.charLimit;
      const inp = h(lim > 40 ? 'textarea' : 'input', { class: 'input', maxlength: lim, rows: lim > 40 ? 3 : null, placeholder: '답변을 입력하세요', enterkeyhint: 'send', autocomplete: 'off' });
      const cnt = h('span', null, `0/${lim}`);
      inp.addEventListener('input', () => (cnt.textContent = `${[...inp.value].length}/${lim}`));
      const send = async () => {
        const w = inp.value.trim();
        if (!w) return;
        btn.disabled = true;
        try {
          await api(`/polls/${p.id}/answers`, { method: 'POST', body: { participantId: pid, word: w } });
          mine.push(w);
          toast('보냈습니다');
          lastKey = ''; tick();
        } catch (e) { toast(e.message); btn.disabled = false; }
      };
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
      const btn = h('button', { class: 'btn primary lg', onclick: send }, '보내기');
      kids.push(h('div', { class: 'sendrow' }, inp, btn),
        h('div', { class: 'counter' }, h('span', null, p.multiple ? '여러 개 보낼 수 있어요' : '한 번만 보낼 수 있어요'), cnt));
      setTimeout(() => inp.focus(), 50);
    } else if (p.status === 'live') {
      kids.push(h('div', { class: 'muted' }, '답변을 보냈습니다. 감사합니다!'));
    } else if (p.status === 'closed') {
      kids.push(h('div', { class: 'muted' }, '답변이 마감되었습니다.'));
    } else {
      kids.push(h('div', { class: 'muted' }, '곧 시작합니다.'));
    }
    if (mine.length) kids.push(h('div', { class: 'chips' }, mine.map((w) => h('span', { class: 'chip' }, w))));
    if (p.showResults && (mine.length || p.status === 'closed')) {
      const box = h('div', { class: 'card mini-cloud', style: { position: 'relative' } });
      kids.push(box);
      bodyEl.replaceChildren(...kids);
      cloud = new Cloud(box);
      return;
    }
    bodyEl.replaceChildren(...kids);
  }

  every(3000, tick);
}

// ───────── 진행자 화면 ─────────
function hostPage(code) {
  // #k=키 로 들어오면 이 브라우저에 저장하고 주소창에서 지움
  const hk = location.hash.match(/k=([A-Za-z0-9]+)/);
  if (hk) { saveHost(code, hk[1]); history.replaceState(null, '', location.pathname); }
  const key = hosts()[code]?.key;
  if (!key) return hostKeyPrompt(code);

  let ev = null, polls = [], activeId = null, selId = null, cloud = null, selSig = '';
  const joinUrl = `${HOST_LABEL}/${code}`;
  const hostLink = `${ORIGIN}/host/${code}#k=${key}`;

  const evName = h('div', { class: 'evname', title: '눌러서 이름 바꾸기' }, '…');
  evName.addEventListener('click', async () => {
    const n = prompt('이벤트 이름', ev?.name || '');
    if (!n) return;
    await api('/events/' + code, { method: 'PATCH', key, body: { name: n } });
    saveHost(code, key, n); refresh();
  });
  const listEl = h('div');
  const side = h('div', { class: 'host-side' },
    h('div', { class: 'top' },
      h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } },
        h('a', { href: U('/'), class: 'logo', style: { fontSize: '15px', color: 'inherit' }, onclick: (e) => { e.preventDefault(); go('/'); } }, h('i', { style: { width: '26px', height: '26px', fontSize: '13px' } }, 'W'), '워드클라우드 라이브'),
        h('button', { class: 'btn sm', onclick: () => keyModal() }, '진행자 링크')),
      evName,
      h('div', { class: 'evcode' }, '참여 코드 ', h('b', null, '#' + code), ' · ', joinUrl),
      h('button', { class: 'btn primary', style: { width: '100%', marginTop: '14px' }, onclick: () => newPollModal() }, '+ 새 워드클라우드')),
    h('div', { class: 'polls' }, h('div', { class: 'polls-title' }, h('span', null, '히스토리'), h('span', { class: 'faint', id: 'pcount' })), listEl),
    h('div', { class: 'side-foot' }, h('button', { class: 'btn sm ghost danger', onclick: () => deleteEvent() }, '이벤트 삭제')));
  const main = h('div', { class: 'host-main' });
  $app.append(h('div', { class: 'host' }, side, main));

  async function refresh() {
    try {
      const [e, pl] = await Promise.all([api('/events/' + code, { key }), api(`/events/${code}/polls`, { key })]);
      ev = e; polls = pl.polls; activeId = pl.activePollId;
    } catch (err) {
      if (err.status === 403) { const all = hosts(); delete all[code]; store.set('wc.hosts', all); return hostKeyPrompt(code, true); }
      if (err.status === 404) { main.replaceChildren(h('div', { class: 'empty' }, h('div', { class: 'big' }, '없는 이벤트입니다'))); return; }
      return;
    }
    evName.textContent = ev.name;
    document.title = `진행 · ${ev.name}`;
    saveHost(code, key, ev.name);
    document.getElementById('pcount').textContent = polls.length ? `${polls.length}개` : '';
    if (!selId || !polls.find((p) => p.id === selId)) selId = activeId || polls[0]?.id || null;
    drawList();
    drawMain();
  }

  function drawList() {
    listEl.replaceChildren(...(polls.length ? polls.map((p) =>
      h('div', { class: 'poll-item' + (p.id === selId ? ' sel' : ''), onclick: () => { selId = p.id; selSig = ''; drawList(); drawMain(); } },
        h('div', { class: 'q' }, p.question),
        h('div', { class: 'meta' }, badge(p.status), p.id === activeId ? h('span', null, '화면 표시 중') : null, h('span', null, `답변 ${p.answers}`), h('span', null, fmtTime(p.createdAt))))
    ) : [h('div', { class: 'faint', style: { padding: '20px 8px', fontSize: '14px' } }, '아직 만든 워드클라우드가 없습니다.')]));
  }

  function drawMain() {
    const p = polls.find((x) => x.id === selId);
    applyTheme(p ? p.theme : store.get('wc.lastTheme', DEFAULT_THEME));
    const sig = p ? [p.theme, p.id, p.status, p.question, p.description, p.multiple, p.charLimit, p.profanity, p.showResults, p.hasImage, p.id === activeId].join('|') : 'none';
    if (sig === selSig) return;
    selSig = sig;
    if (cloud) { cloud.destroy(); cloud = null; }
    if (!p) {
      main.replaceChildren(h('div', { class: 'inner' },
        h('div', { class: 'card empty' }, h('div', { class: 'big' }, '첫 워드클라우드를 만들어 보세요'),
          h('div', null, '질문을 만들면 바로 참여자 화면에 나타납니다.'),
          h('button', { class: 'btn primary lg', style: { marginTop: '18px' }, onclick: () => newPollModal() }, '+ 새 워드클라우드')),
        shareBox()));
      return;
    }
    const isActive = p.id === activeId;
    const patch = async (b, msg) => {
      try { await api('/polls/' + p.id, { method: 'PATCH', key, body: b }); if (msg) toast(msg); selSig = ''; refresh(); }
      catch (e) { toast(e.message); }
    };
    const tools = [];
    if (p.status !== 'live') tools.push(h('button', { class: 'btn primary', onclick: () => patch({ status: 'live' }, p.status === 'closed' ? '다시 열었습니다' : '시작했습니다') }, p.status === 'closed' ? '다시 열기' : '시작'));
    if (p.status === 'live') tools.push(h('button', { class: 'btn', onclick: () => patch({ status: 'closed' }, '마감했습니다') }, '답변 마감'));
    if (isActive) tools.push(h('button', { class: 'btn', onclick: () => patch({ detach: true }, '참여 화면에서 내렸습니다') }, '참여 화면에서 내리기'));
    else if (p.status === 'closed') tools.push(h('button', { class: 'btn', onclick: () => patch({ status: 'live' }) }, '참여 화면에 띄우기'));
    tools.push(
      h('button', { class: 'btn', onclick: () => window.open(U(isActive ? `/present/${code}` : `/present/${code}?poll=${p.id}`), '_blank') }, '발표 화면 ↗'),
      h('button', { class: 'btn', onclick: () => window.open(U(`/${code}`), '_blank') }, '참여자 화면 보기 ↗'),
      h('button', { class: 'btn', onclick: () => newPollModal(p) }, '복제해서 새로'),
      h('button', { class: 'btn', onclick: () => newPollModal(p, true) }, '설정'));
    const tools2 = [
      h('button', { class: 'btn sm', onclick: () => cloud && cloud.toPNG(p.question, `wordcloud-${code}.png`) }, '클라우드 이미지 저장'),
      h('button', { class: 'btn sm', onclick: () => (location.href = `${API_BASE}/api/polls/${p.id}/export?key=${key}`) }, 'CSV 내려받기'),
      h('button', { class: 'btn sm', onclick: async () => {
        if (!confirm('이 질문의 답변을 모두 지우고 처음부터 받을까요? 질문은 남고 답변만 지워집니다. 되돌릴 수 없습니다.')) return;
        await api(`/polls/${p.id}/reset`, { method: 'POST', key }); toast('결과를 초기화했습니다'); selSig = ''; refresh();
      } }, '결과 초기화'),
      h('button', { class: 'btn sm ghost danger', onclick: async () => {
        if (!confirm('이 워드클라우드와 답변을 모두 삭제할까요? 되돌릴 수 없습니다.')) return;
        await api('/polls/' + p.id, { method: 'DELETE', key }); toast('삭제했습니다'); selId = null; selSig = ''; refresh();
      } }, '삭제')];

    const q = h('div', { class: 'pq', title: '눌러서 질문 수정' }, p.question);
    q.addEventListener('click', () => { const n = prompt('질문 수정', p.question); if (n && n !== p.question) patch({ question: n }, '수정했습니다'); });
    const stats = h('div', { class: 'stats' });
    const cloudBox = h('div', { class: 'card cloud-card' });
    const wl = h('div', { class: 'card wordlist' });
    const review = h('div', { class: 'card wordlist', style: { marginTop: '14px' } });
    const sw = (label, checked, field) => h('label', { class: 'switch' }, h('input', { type: 'checkbox', checked, onchange: (e) => patch({ [field]: e.target.checked }) }), label);
    const limIn = h('input', { class: 'input', type: 'number', min: 1, max: 1000, value: p.charLimit, style: { height: '32px', width: '84px', padding: '0 8px' },
      onchange: (e) => patch({ charLimit: +e.target.value }, '글자 수 제한을 바꿨습니다') });
    const tags = [];
    tags.push(`색상 ${THEMES[p.theme]?.name || ''}`);
    tags.push(p.multiple ? '여러 개 허용' : '1인 1개');
    tags.push(`${p.charLimit}자 제한`);
    if (p.profanity) tags.push('욕설 필터');
    tags.push(p.showResults ? '결과 공개' : '결과 숨김');

    main.replaceChildren(h('div', { class: 'inner' },
      h('div', { class: 'toolbar' }, badge(p.status), isActive ? h('span', { class: 'faint', style: { fontSize: '13px' } }, '참여 화면에 표시 중') : null),
      q,
      p.description ? h('div', { class: 'desc' }, p.description) : null,
      p.hasImage ? h('img', { class: 'poll-img sm', src: `${API_BASE}/api/polls/${p.id}/image?t=${Date.now()}`, alt: '' }) : null,
      h('div', { class: 'faint', style: { fontSize: '13px', marginBottom: '12px' } },
        `만든 시각 ${fmtTime(p.createdAt)}` + (p.closedAt && p.status === 'closed' ? ` · 마감 ${fmtTime(p.closedAt)}` : '') + ' · ' + tags.join(' · ')),
      h('div', { class: 'toolbar', style: { marginBottom: '12px' } }, tools),
      h('div', { class: 'toolbar', style: { marginBottom: '14px', gap: '16px' } },
        sw('여러 개 허용', p.multiple, 'multiple'),
        sw('욕설 필터', p.profanity, 'profanity'),
        sw('참여자에게 결과 공개', p.showResults, 'showResults'),
        h('label', { class: 'switch' }, '글자 수 제한', limIn)),
      h('div', { class: 'toolbar', style: { marginBottom: '14px', gap: '10px' } },
        h('span', { class: 'label', style: { margin: 0 } }, '색상'),
        themePicker(p.theme, (t) => { store.set('wc.lastTheme', t); patch({ theme: t }, `색상을 '${THEMES[t].name}'(으)로 바꿨습니다. 발표·참여 화면에 바로 반영됩니다`); })),
      h('div', { class: 'toolbar', style: { marginBottom: '14px' } }, tools2),
      stats,
      h('div', { class: 'grid2' }, cloudBox, h('div', null, wl, review, shareBox()))));

    cloud = new Cloud(cloudBox, { onClick: (w) => hideWord(p, w) });
    let reviewOpen = false;
    const load = async () => {
      if (selId !== p.id) return;
      try {
        const [r, hid, ent] = await Promise.all([
          api('/polls/' + p.id, { key }), api(`/polls/${p.id}/hidden`, { key }),
          reviewOpen ? api(`/polls/${p.id}/entries`, { key }) : Promise.resolve(null)]);
        if (selId !== p.id) return;
        const res = r.results;
        cloud.update(res.words);
        stats.replaceChildren(
          h('span', null, '답변 ', h('b', null, res.answers)),
          h('span', null, '참여자 ', h('b', null, res.participants)),
          h('span', null, '단어 ', h('b', null, res.words.length)),
          ...(res.words.length > 50 ? [h('span', { class: 'faint' }, '클라우드에는 많은 순 50개만 표시')] : []));
        wl.replaceChildren(
          h('h4', null, h('span', null, '단어별'), h('span', { class: 'faint', style: { fontWeight: 400 } }, '같은 단어끼리 묶음')),
          ...(res.words.length ? res.words.map((w) => h('div', { class: 'row' },
            h('span', { class: 'w', title: w.word }, w.word), h('span', { class: 'n' }, w.count),
            h('button', { class: 'btn sm ghost x', onclick: () => hideWord(p, w) }, '숨기기'))) : [h('div', { class: 'row faint' }, '아직 답변이 없습니다')]),
          ...(hid.words.length ? [h('h4', null, h('span', null, `숨긴 단어 ${hid.words.length}`)),
            ...hid.words.map((w) => h('div', { class: 'row faint' }, h('span', { class: 'w' }, w.word), h('span', null, w.count),
              h('button', { class: 'btn sm ghost', onclick: async () => { await api(`/polls/${p.id}/hide`, { method: 'POST', key, body: { norm: w.norm, hidden: false } }); load(); } }, '되살리기')))] : []));
        review.replaceChildren(
          h('h4', { style: { cursor: 'pointer' }, onclick: () => { reviewOpen = !reviewOpen; load(); } },
            h('span', null, `답변 검토 (${res.answers})`), h('span', { class: 'faint', style: { fontWeight: 400 } }, reviewOpen ? '접기 ▲' : '펼치기 ▼')),
          ...(reviewOpen && ent ? (ent.entries.length ? ent.entries.map((a) => h('div', { class: 'row' + (a.hidden ? ' faint' : '') },
            h('span', { class: 'w', title: a.word }, a.word), h('span', { class: 'faint', style: { fontSize: '12px' } }, fmtTime(a.created_at).slice(11)),
            h('button', { class: 'btn sm ghost x danger', onclick: async () => {
              if (!confirm(`"${a.word}" 답변 하나를 삭제할까요?`)) return;
              await api('/answers/' + a.id, { method: 'DELETE', key }); toast('삭제했습니다'); load();
            } }, '삭제'))) : [h('div', { class: 'row faint' }, '아직 답변이 없습니다')]) : []));
      } catch {}
    };
    load();
    clearInterval(drawMain.timer);
    drawMain.timer = setInterval(load, 2000);
    timers.push(drawMain.timer);
  }

  async function hideWord(p, w) {
    if (!confirm(`"${w.word}" (${w.count}개)를 숨길까요? 발표 화면에서도 사라집니다.`)) return;
    await api(`/polls/${p.id}/hide`, { method: 'POST', key, body: { norm: w.norm, hidden: true } });
    toast('숨겼습니다'); selSig = ''; drawMain();
  }

  function shareBox() {
    const box = h('div', { class: 'card share' });
    whenQr(() => box.replaceChildren(qrSvg(`${ORIGIN}/${code}`),
      h('div', null, h('div', { class: 'faint', style: { fontSize: '12px' } }, '참여 주소'), h('div', { class: 'url' }, joinUrl),
        h('button', { class: 'btn sm', style: { marginTop: '8px' }, onclick: () => copy(`${ORIGIN}/${code}`) }, '주소 복사'))));
    return box;
  }

  function closeModal() {
    if (!document.querySelector('.modal-bg')) return;
    document.querySelector('.modal-bg').remove();
    const p = polls.find((x) => x.id === selId);
    applyTheme(p ? p.theme : store.get('wc.lastTheme', DEFAULT_THEME));
  }
  function modal(title, ...kids) {
    closeModal();
    const bg = h('div', { class: 'modal-bg', onclick: (e) => e.target === bg && closeModal() }, h('div', { class: 'modal' }, h('h3', null, title), ...kids));
    document.body.append(bg);
    return bg;
  }

  // from 이 있으면 복제, edit=true 면 그 질문의 설정 수정
  function newPollModal(from, edit) {
    const qIn = h('textarea', { class: 'input', maxlength: 256, rows: 2, placeholder: '예) 올해를 한 단어로 표현한다면?' }, from ? from.question : '');
    const dIn = h('textarea', { class: 'input', maxlength: 256, rows: 2, style: { minHeight: '56px' }, placeholder: '필요하면 질문에 덧붙일 설명 (선택)' }, from ? from.description : '');
    const multi = h('input', { type: 'checkbox', checked: from ? from.multiple : true });
    const prof = h('input', { type: 'checkbox', checked: from ? from.profanity : true });
    const showRes = h('input', { type: 'checkbox', checked: from ? from.showResults : true });
    const lim = h('input', { class: 'input', type: 'number', min: 1, max: 1000, value: from ? from.charLimit : 25, style: { width: '110px' } });
    const startNow = h('input', { type: 'checkbox', checked: true });
    let theme = from ? from.theme : store.get('wc.lastTheme', DEFAULT_THEME);
    const picker = themePicker(theme, (t) => { theme = t; applyTheme(t); });
    let image; // undefined=그대로, null=삭제, string=새 이미지
    const imgPrev = h('img', { class: 'poll-img sm', alt: '', hidden: !(from && from.hasImage), src: from && from.hasImage ? `${API_BASE}/api/polls/${from.id}/image?t=${Date.now()}` : null });
    const imgDel = h('button', { class: 'btn sm ghost danger', hidden: !(from && from.hasImage), onclick: () => { image = null; imgPrev.hidden = true; imgDel.hidden = true; } }, '이미지 빼기');
    const file = h('input', { type: 'file', accept: 'image/*', style: { fontSize: '13px' }, onchange: async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try { image = await readImage(f); imgPrev.src = image; imgPrev.hidden = false; imgDel.hidden = false; } catch (er) { toast(er.message); }
    } });
    const save = async (e) => {
      const q = qIn.value.trim();
      if (!q) return toast('질문을 입력해 주세요');
      const btn = e.currentTarget; btn.disabled = true;
      store.set('wc.lastTheme', theme);
      const body = { theme, question: q, description: dIn.value.trim(), multiple: multi.checked, profanity: prof.checked, showResults: showRes.checked, charLimit: +lim.value || 25 };
      try {
        if (edit) {
          if (image !== undefined) body.image = image;
          await api('/polls/' + from.id, { method: 'PATCH', key, body });
          closeModal(); selSig = ''; toast('저장했습니다'); refresh();
        } else {
          // 복제 때 이미지를 따로 안 고르면 원본 이미지를 가져옴
          if (image === undefined && from && from.hasImage) {
            const blob = await (await fetch(`${API_BASE}/api/polls/${from.id}/image`)).blob();
            image = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(blob); });
          }
          if (image) body.image = image;
          body.start = startNow.checked;
          const r = await api(`/events/${code}/polls`, { method: 'POST', key, body });
          closeModal(); selId = r.id; selSig = ''; toast(startNow.checked ? '시작했습니다' : '만들었습니다'); refresh();
        }
      } catch (err) { toast(err.message); btn.disabled = false; }
    };
    modal(edit ? '워드클라우드 설정' : from ? '복제해서 새 워드클라우드' : '새 워드클라우드',
      h('div', { class: 'row' }, h('label', { class: 'label' }, '질문'), qIn),
      h('div', { class: 'row' }, h('label', { class: 'label' }, '설명'), dIn),
      h('div', { class: 'row' }, h('label', { class: 'label' }, '이미지 (선택)'), file, h('div', { style: { display: 'flex', alignItems: 'end', gap: '8px' } }, imgPrev, imgDel)),
      h('div', { class: 'row' }, h('label', { class: 'label' }, '색상'), picker),
      h('div', { class: 'row' }, h('label', { class: 'switch' }, multi, '여러 개 허용 (끄면 1인 1개)')),
      h('div', { class: 'row', style: { display: 'flex', alignItems: 'center', gap: '10px' } }, h('span', { class: 'label', style: { margin: 0 } }, '글자 수 제한'), lim, h('span', { class: 'faint', style: { fontSize: '13px' } }, '1~1000자')),
      h('div', { class: 'row' }, h('label', { class: 'switch' }, prof, '욕설 필터')),
      h('div', { class: 'row' }, h('label', { class: 'switch' }, showRes, '참여자에게 결과 공개')),
      edit ? null : h('div', { class: 'row' }, h('label', { class: 'switch' }, startNow, '바로 시작 (진행 중인 질문은 자동 마감)')),
      edit ? null : h('div', { class: 'faint', style: { fontSize: '13px' } }, '기존 워드클라우드와 답변은 지워지지 않고 히스토리에 남습니다.'),
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: closeModal }, '취소'), h('button', { class: 'btn primary', onclick: save }, edit ? '저장' : '만들기')));
    setTimeout(() => qIn.focus(), 50);
  }

  async function deleteEvent() {
    const name = ev?.name || '';
    const n = polls.length, a = polls.reduce((t, p) => t + (p.answers || 0), 0);
    if (!confirm(`"${name}" (#${code}) 이벤트를 삭제할까요?\n\n워드클라우드 ${n}개와 답변 ${a}개가 모두 지워지고 되돌릴 수 없습니다.`)) return;
    try {
      await api('/events/' + code, { method: 'DELETE', key });
      const all = hosts(); delete all[code]; store.set('wc.hosts', all);
      toast('이벤트를 삭제했습니다');
      go('/');
    } catch (e) { toast(e.message); }
  }

  function keyModal() {
    modal('진행자 링크',
      h('div', { class: 'muted', style: { fontSize: '14px', lineHeight: 1.6 } }, '이 링크로 들어오면 다른 PC·브라우저에서도 이 이벤트를 관리할 수 있습니다. 로그인이 없으니 링크를 잃어버리면 관리할 수 없습니다.'),
      h('div', { class: 'keybox' }, '북마크나 메모에 보관하고, 참여자에게는 절대 보내지 마세요.', h('br'), h('code', null, hostLink)),
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: closeModal }, '닫기'), h('button', { class: 'btn primary', onclick: () => copy(hostLink, '진행자 링크를 복사했습니다') }, '링크 복사')));
  }

  every(3000, refresh);
  if (!store.get('wc.keyShown.' + code)) { store.set('wc.keyShown.' + code, 1); setTimeout(keyModal, 600); }
}

function hostKeyPrompt(code, wrong) {
  clearTimers();
  $app.innerHTML = '';
  const inp = h('input', { class: 'input', placeholder: '진행자 링크 전체를 붙여넣으세요' });
  const ok = () => {
    const m = inp.value.match(/k=([A-Za-z0-9]+)/) || inp.value.trim().match(/^([A-Za-z0-9]{24})$/);
    if (!m) return toast('진행자 링크가 올바르지 않습니다');
    saveHost(code, m[1]); route();
  };
  $app.append(h('div', { class: 'home' },
    h('div', { class: 'logo' }, h('i', null, 'W'), '워드클라우드 라이브'),
    h('h1', null, `#${code} 진행자 확인`),
    h('div', { class: 'muted' }, wrong ? '진행자 링크가 맞지 않습니다. 다시 붙여넣어 주세요.' : '이 브라우저에서 처음 여는 이벤트입니다. 만들 때 받은 진행자 링크를 붙여넣어 주세요.'),
    h('div', { class: 'card' }, inp, h('button', { class: 'btn primary lg', style: { width: '100%', marginTop: '12px' }, onclick: ok }, '확인')),
    h('p', { class: 'faint', style: { fontSize: '14px' } }, '참여자라면 ', h('a', { href: U('/' + code) }, '여기로 입장'), '하세요.')));
}

// ───────── 발표 화면 ─────────
function presentPage(code) {
  const fixed = new URLSearchParams(location.search).get('poll');
  let dark = store.get('wc.dark', false);
  let showJoin = true;
  const root = h('div', { class: 'present' + (dark ? ' dark' : '') });
  const joinEl = h('div', { class: 'present-join' });
  const qEl = h('div', { class: 'present-q' });
  const cloudEl = h('div', { class: 'present-cloud' });
  const descEl = h('div', { class: 'present-desc' });
  const imgEl = h('img', { class: 'present-img', alt: '', hidden: true });
  const rowEl = h('div', { class: 'present-row' }, imgEl, cloudEl);
  const info = h('div');
  const ctrl = h('div', { class: 'present-ctrl' },
    h('button', { class: 'btn sm', onclick: () => { dark = !dark; store.set('wc.dark', dark); root.classList.toggle('dark', dark); cloud.setDark(dark); } }, '배경 전환'),
    h('button', { class: 'btn sm', onclick: () => { showJoin = !showJoin; joinEl.style.visibility = showJoin ? '' : 'hidden'; } }, '참여 안내 숨기기'),
    h('button', { class: 'btn sm', onclick: () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()) }, '전체화면'));
  root.append(
    h('div', { class: 'present-top' }, joinEl, h('div', { class: 'faint', id: 'pstatus' })),
    qEl, descEl, rowEl,
    h('div', { class: 'present-bottom' }, info, ctrl));
  $app.append(root);
  const cloud = new Cloud(cloudEl, { dark, emptyText: '답변을 기다리는 중…' });

  whenQr(() => joinEl.replaceChildren(qrSvg(`${ORIGIN}/${code}`),
    h('div', null, h('div', null, h('b', null, HOST_LABEL + '/' + code)), h('div', null, '휴대폰으로 접속하거나 QR을 찍어 참여하세요'))));

  async function tick() {
    try {
      let pid = fixed;
      if (!pid) {
        const ev = await api('/events/' + code);
        document.title = ev.name;
        if (!ev.activePoll) {
          qEl.textContent = ''; descEl.textContent = ''; imgEl.hidden = true; imgEl.dataset.src = ''; info.textContent = ''; cloud.update([]);
          cloud.emptyEl.textContent = '진행자가 질문을 시작하면 여기에 표시됩니다';
          document.getElementById('pstatus').replaceChildren();
          return;
        }
        pid = ev.activePoll.id;
      }
      const r = await api(`/polls/${pid}?present=1`);
      applyTheme(r.poll.theme);
      cloud.emptyEl.textContent = '답변을 기다리는 중…';
      qEl.textContent = r.poll.question;
      descEl.textContent = r.poll.description || '';
      const isrc = r.poll.hasImage ? `${API_BASE}/api/polls/${r.poll.id}/image` : '';
      if (imgEl.dataset.src !== isrc) { imgEl.dataset.src = isrc; imgEl.hidden = !isrc; if (isrc) imgEl.src = isrc + '?t=' + Date.now(); }
      document.getElementById('pstatus').replaceChildren(badge(r.poll.status));
      cloud.update(r.results.words);
      info.textContent = `답변 ${r.results.answers} · 참여자 ${r.results.participants}`;
    } catch (e) {
      if (e.status === 404) qEl.textContent = '없는 이벤트 또는 질문입니다';
    }
  }
  every(1500, tick);
}

// 시작
(document.fonts ? document.fonts.ready : Promise.resolve()).then(route);
