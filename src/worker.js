// 워드클라우드 라이브 — API (Cloudflare Worker + D1)
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
const err = (msg, status = 400) => json({ error: msg }, status);

const now = () => Date.now();
const rand = (n) => {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const buf = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(buf, (b) => abc[b % abc.length]).join('');
};
const cleanText = (s, max) => String(s ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').slice(0, max);

// 슬라이도 기준 값
const QUESTION_MAX = 256; // 질문 최대 글자
const DESC_MAX = 256; // 설명 최대 글자
const CHAR_LIMIT_MAX = 1000; // 답변 글자 수 제한 최댓값
const CHAR_LIMIT_DEFAULT = 25;
const MULTI_SAFETY_CAP = 100; // '여러 개 허용' 시 도배 방지용 안전 상한 (슬라이도는 숫자 제한 없음)
const IMAGE_MAX = 900_000; // data URL 길이
const THEMES = ['a', 'b', 'c', 'blue']; // 색 테마 (진행자가 질문마다 고름)
const cleanTheme = (t) => (THEMES.includes(t) ? t : 'a');

// 특수문자 → 기본 글자 (æ ø å š č → ae o a s c). 한글은 NFD→NFC 로 원복됨
const SPECIAL = { æ: 'ae', Æ: 'AE', ø: 'o', Ø: 'O', ß: 'ss', œ: 'oe', Œ: 'OE', đ: 'd', Đ: 'D', ł: 'l', Ł: 'L', ı: 'i' };
function simplify(s) {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
    .replace(/[æÆøØßœŒđĐłŁı]/g, (c) => SPECIAL[c]);
}
const normWord = (w) => simplify(w).trim().replace(/\s+/g, ' ').toLowerCase();

// 연결어: 이 단어만으로 된 답은 클라우드에서 뺌 (슬라이도: 'However', 'Ok', 'This' 등)
const CONNECTORS = new Set(
  'however ok okay this that these those the a an and or but so then of to in on at by for with from as is are was were be been it its i you we they he she very really just also too well yes no not'.split(' ')
);
const isConnectorOnly = (norm) => norm.split(' ').every((t) => CONNECTORS.has(t.replace(/[^\p{L}\p{N}]/gu, '')));

// 욕설 필터 (슬라이도는 영어만 — 여기선 한국어도 막음)
const BAD_EN = /\b(fuck\w*|shit\w*|bitch\w*|asshole\w*|cunt\w*|dick|dickhead|bastard\w*|motherfuck\w*|nigg\w*|fag\w*|slut\w*|whore\w*|cock\w*|pussy|wank\w*|twat\w*)\b/i;
const BAD_KO = ['씨발', '시발', '씨바', '씨빨', 'ㅅㅂ', 'ㅆㅂ', '병신', 'ㅂㅅ', '븅신', '좆', '개새끼', '개새', '개색', '지랄', 'ㅈㄹ', '미친놈', '미친년', '닥쳐', '꺼져', '니미', '느금', '썅', '존나', '졸라', 'ㅈㄴ', '엿먹', '애미', '애비', '창녀', '걸레년', '빡대가리'];
function isProfane(word) {
  const s = simplify(word).toLowerCase();
  if (BAD_EN.test(s)) return true;
  const ko = s.replace(/[^\p{L}\p{N}]/gu, '');
  return BAD_KO.some((b) => ko.includes(b));
}

async function body(req) {
  try { return await req.json(); } catch { return {}; }
}
async function getEvent(db, code) {
  return db.prepare('SELECT * FROM events WHERE code = ?').bind(code).first();
}
function isHost(req, ev) {
  const key = req.headers.get('x-host-key') || '';
  return ev && key.length > 0 && key === ev.host_key;
}

// image 컬럼은 크니까 목록에서는 빼고 has_image 만
const POLL_COLS = `id, event_id, question, description, multiple, char_limit, profanity, show_results, theme, status,
  created_at, started_at, closed_at, (image IS NOT NULL) AS has_image`;

function pollOut(p) {
  if (!p) return null;
  return {
    id: p.id,
    question: p.question,
    description: p.description || '',
    multiple: !!p.multiple,
    charLimit: p.char_limit,
    profanity: !!p.profanity,
    showResults: !!p.show_results,
    theme: p.theme || 'a',
    hasImage: !!p.has_image,
    status: p.status,
    createdAt: p.created_at,
    startedAt: p.started_at,
    closedAt: p.closed_at,
    answers: p.answers ?? undefined,
    participants: p.participants ?? undefined,
  };
}
const getPoll = (db, id) => db.prepare(`SELECT ${POLL_COLS} FROM polls WHERE id = ?`).bind(id).first();

async function results(db, pollId) {
  const words = await db
    .prepare(
      `SELECT norm, MIN(word) AS word, COUNT(*) AS count FROM answers
       WHERE poll_id = ? AND hidden = 0 GROUP BY norm ORDER BY count DESC, MIN(id) ASC LIMIT 1000`
    )
    .bind(pollId)
    .all();
  const totals = await db
    .prepare(
      `SELECT COUNT(*) AS answers, COUNT(DISTINCT participant_id) AS participants
       FROM answers WHERE poll_id = ? AND hidden = 0`
    )
    .bind(pollId)
    .first();
  return {
    words: words.results.filter((w) => !isConnectorOnly(w.norm)),
    answers: totals.answers,
    participants: totals.participants,
  };
}

function readSettings(b, stmts, db, pollId) {
  // PATCH 용 — 들어온 값만 반영
  const set = (col, val) => stmts.push(db.prepare(`UPDATE polls SET ${col}=? WHERE id=?`).bind(val, pollId));
  if (b.question !== undefined) { const q = cleanText(b.question, QUESTION_MAX); if (q) set('question', q); }
  if (b.description !== undefined) set('description', cleanText(b.description, DESC_MAX) || null);
  if (b.multiple !== undefined) set('multiple', b.multiple ? 1 : 0);
  if (b.charLimit !== undefined) set('char_limit', clampLimit(b.charLimit));
  if (b.profanity !== undefined) set('profanity', b.profanity ? 1 : 0);
  if (b.showResults !== undefined) set('show_results', b.showResults ? 1 : 0);
  if (b.theme !== undefined) set('theme', cleanTheme(b.theme));
  if (b.image !== undefined) {
    const img = validImage(b.image);
    if (img === false) throw Object.assign(new Error('이미지가 너무 크거나 형식이 맞지 않습니다'), { status: 400 });
    set('image', img);
  }
}
const clampLimit = (n) => Math.min(CHAR_LIMIT_MAX, Math.max(1, parseInt(n) || CHAR_LIMIT_DEFAULT));
function validImage(v) {
  if (v === null || v === '') return null;
  if (typeof v !== 'string' || !/^data:image\/(png|jpeg|webp|gif);base64,/.test(v) || v.length > IMAGE_MAX) return false;
  return v;
}

async function handle(req, env) {
  const url = new URL(req.url);
  const parts = url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean);
  const m = req.method;
  const db = env.DB;

  // POST /api/events — 새 이벤트
  if (parts[0] === 'events' && parts.length === 1 && m === 'POST') {
    const b = await body(req);
    const name = cleanText(b.name, 60) || '새 이벤트';
    let code;
    for (let i = 0; i < 10; i++) {
      const c = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
      if (!(await getEvent(db, c))) { code = c; break; }
    }
    if (!code) return err('코드 생성 실패, 다시 시도해 주세요', 500);
    const hostKey = rand(24);
    await db
      .prepare('INSERT INTO events (id, code, name, host_key, created_at) VALUES (?,?,?,?,?)')
      .bind(crypto.randomUUID(), code, name, hostKey, now())
      .run();
    return json({ code, name, hostKey });
  }

  if (parts[0] === 'events' && parts[1]) {
    const ev = await getEvent(db, parts[1]);
    if (!ev) return err('없는 참여 코드입니다', 404);
    const host = isHost(req, ev);

    if (parts.length === 2 && m === 'GET') {
      const active = ev.active_poll_id ? await getPoll(db, ev.active_poll_id) : null;
      return json({ code: ev.code, name: ev.name, isHost: host, activePoll: pollOut(active) });
    }

    if (parts.length === 2 && m === 'PATCH') {
      if (!host) return err('진행자 권한이 없습니다', 403);
      const name = cleanText((await body(req)).name, 60);
      if (name) await db.prepare('UPDATE events SET name = ? WHERE id = ?').bind(name, ev.id).run();
      return json({ ok: true });
    }

    // DELETE /api/events/:code — 이벤트 통째로 삭제 (질문·답변 모두)
    if (parts.length === 2 && m === 'DELETE') {
      if (!host) return err('진행자 권한이 없습니다', 403);
      await db.batch([
        db.prepare('DELETE FROM answers WHERE poll_id IN (SELECT id FROM polls WHERE event_id=?)').bind(ev.id),
        db.prepare('DELETE FROM polls WHERE event_id=?').bind(ev.id),
        db.prepare('DELETE FROM events WHERE id=?').bind(ev.id),
      ]);
      return json({ ok: true });
    }

    // 히스토리
    if (parts[2] === 'polls' && parts.length === 3 && m === 'GET') {
      if (!host) return err('진행자 권한이 없습니다', 403);
      const rows = await db
        .prepare(
          `SELECT ${POLL_COLS},
             (SELECT COUNT(*) FROM answers a WHERE a.poll_id = polls.id AND a.hidden = 0) AS answers,
             (SELECT COUNT(DISTINCT participant_id) FROM answers a WHERE a.poll_id = polls.id AND a.hidden = 0) AS participants
           FROM polls WHERE event_id = ? ORDER BY created_at DESC`
        )
        .bind(ev.id)
        .all();
      return json({ activePollId: ev.active_poll_id, polls: rows.results.map(pollOut) });
    }

    // 새 워드클라우드 (기존 것은 그대로 보존)
    if (parts[2] === 'polls' && parts.length === 3 && m === 'POST') {
      if (!host) return err('진행자 권한이 없습니다', 403);
      const b = await body(req);
      const question = cleanText(b.question, QUESTION_MAX);
      if (!question) return err('질문을 입력해 주세요');
      const image = validImage(b.image ?? null);
      if (image === false) return err('이미지가 너무 크거나 형식이 맞지 않습니다');
      const id = crypto.randomUUID();
      const t = now();
      const startNow = b.start !== false;
      const stmts = [];
      if (startNow && ev.active_poll_id) {
        stmts.push(db.prepare(`UPDATE polls SET status='closed', closed_at=? WHERE id=? AND status='live'`).bind(t, ev.active_poll_id));
      }
      stmts.push(
        db
          .prepare(
            `INSERT INTO polls (id, event_id, question, description, multiple, char_limit, profanity, show_results, image,
               max_per_user, status, created_at, started_at, theme)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
          )
          .bind(
            id, ev.id, question, cleanText(b.description, DESC_MAX) || null,
            b.multiple === false ? 0 : 1, clampLimit(b.charLimit ?? CHAR_LIMIT_DEFAULT),
            b.profanity === false ? 0 : 1, b.showResults === false ? 0 : 1, image,
            0, startNow ? 'live' : 'draft', t, startNow ? t : null, cleanTheme(b.theme)
          )
      );
      if (startNow) stmts.push(db.prepare('UPDATE events SET active_poll_id=? WHERE id=?').bind(id, ev.id));
      await db.batch(stmts);
      return json({ id });
    }
  }

  // DELETE /api/answers/:id — 답변 하나 삭제 (진행자)
  if (parts[0] === 'answers' && parts[1] && m === 'DELETE') {
    const row = await db
      .prepare('SELECT a.id, e.host_key FROM answers a JOIN polls p ON p.id = a.poll_id JOIN events e ON e.id = p.event_id WHERE a.id = ?')
      .bind(parseInt(parts[1]) || 0)
      .first();
    if (!row) return err('없는 답변입니다', 404);
    if ((req.headers.get('x-host-key') || '') !== row.host_key) return err('진행자 권한이 없습니다', 403);
    await db.prepare('DELETE FROM answers WHERE id=?').bind(row.id).run();
    return json({ ok: true });
  }

  if (parts[0] === 'polls' && parts[1]) {
    const poll = await getPoll(db, parts[1]);
    if (!poll) return err('없는 질문입니다', 404);
    const ev = await db.prepare('SELECT * FROM events WHERE id = ?').bind(poll.event_id).first();
    const host = isHost(req, ev);

    if (parts.length === 2 && m === 'GET') {
      const out = { poll: pollOut(poll), eventName: ev.name, code: ev.code, isActive: ev.active_poll_id === poll.id };
      if (host || poll.show_results || url.searchParams.get('present') === '1') out.results = await results(db, poll.id);
      return json(out);
    }

    // 이미지
    if (parts[2] === 'image' && m === 'GET') {
      const r = await db.prepare('SELECT image FROM polls WHERE id=?').bind(poll.id).first();
      const mm = r?.image && r.image.match(/^data:(image\/[a-z]+);base64,(.*)$/);
      if (!mm) return err('이미지 없음', 404);
      const bin = Uint8Array.from(atob(mm[2]), (c) => c.charCodeAt(0));
      return new Response(bin, { headers: { 'content-type': mm[1], 'cache-control': 'public, max-age=60' } });
    }

    if (parts.length === 2 && m === 'PATCH') {
      if (!host) return err('진행자 권한이 없습니다', 403);
      const b = await body(req);
      const t = now();
      const stmts = [];
      readSettings(b, stmts, db, poll.id);
      if (b.status === 'live') {
        if (ev.active_poll_id && ev.active_poll_id !== poll.id) {
          stmts.push(db.prepare(`UPDATE polls SET status='closed', closed_at=? WHERE id=? AND status='live'`).bind(t, ev.active_poll_id));
        }
        stmts.push(db.prepare(`UPDATE polls SET status='live', started_at=COALESCE(started_at, ?), closed_at=NULL WHERE id=?`).bind(t, poll.id));
        stmts.push(db.prepare('UPDATE events SET active_poll_id=? WHERE id=?').bind(poll.id, ev.id));
      } else if (b.status === 'closed') {
        stmts.push(db.prepare(`UPDATE polls SET status='closed', closed_at=? WHERE id=?`).bind(t, poll.id));
      }
      if (b.detach === true && ev.active_poll_id === poll.id) {
        stmts.push(db.prepare('UPDATE events SET active_poll_id=NULL WHERE id=?').bind(ev.id));
      }
      if (stmts.length) await db.batch(stmts);
      return json({ ok: true });
    }

    if (parts.length === 2 && m === 'DELETE') {
      if (!host) return err('진행자 권한이 없습니다', 403);
      const stmts = [
        db.prepare('DELETE FROM answers WHERE poll_id=?').bind(poll.id),
        db.prepare('DELETE FROM polls WHERE id=?').bind(poll.id),
      ];
      if (ev.active_poll_id === poll.id) stmts.push(db.prepare('UPDATE events SET active_poll_id=NULL WHERE id=?').bind(ev.id));
      await db.batch(stmts);
      return json({ ok: true });
    }

    // 결과 초기화 — 이 질문의 답변만 지움 (질문은 남음)
    if (parts[2] === 'reset' && m === 'POST') {
      if (!host) return err('진행자 권한이 없습니다', 403);
      await db.prepare('DELETE FROM answers WHERE poll_id=?').bind(poll.id).run();
      return json({ ok: true });
    }

    if (parts[2] === 'mine' && m === 'GET') {
      const pid = url.searchParams.get('pid') || '';
      const rows = await db.prepare('SELECT word FROM answers WHERE poll_id=? AND participant_id=? ORDER BY id').bind(poll.id, pid).all();
      return json({ words: rows.results.map((r) => r.word) });
    }

    // 단어 제출
    if (parts[2] === 'answers' && m === 'POST') {
      if (poll.status !== 'live') return err('지금은 답변을 받지 않습니다', 409);
      const b = await body(req);
      const pid = cleanText(b.participantId, 64);
      if (pid.length < 8) return err('잘못된 요청입니다');
      const raw = cleanText(b.word, 5000);
      if (!raw) return err('답변을 입력해 주세요');
      if ([...raw].length > poll.char_limit) return err(`${poll.char_limit}자까지 입력할 수 있습니다`);
      const word = raw;
      if (poll.profanity && isProfane(word)) return err('부적절한 표현이 포함되어 보낼 수 없습니다', 422);
      const cap = poll.multiple ? MULTI_SAFETY_CAP : 1;
      const mine = await db.prepare('SELECT COUNT(*) AS n FROM answers WHERE poll_id=? AND participant_id=?').bind(poll.id, pid).first();
      if (mine.n >= cap) return err(poll.multiple ? '더 이상 보낼 수 없습니다' : '이미 답변을 보냈습니다', 409);
      await db
        .prepare('INSERT INTO answers (poll_id, participant_id, word, norm, created_at) VALUES (?,?,?,?,?)')
        .bind(poll.id, pid, word, normWord(word), now())
        .run();
      return json({ ok: true, canSendMore: mine.n + 1 < cap });
    }

    // 단어 숨기기/되살리기
    if (parts[2] === 'hide' && m === 'POST') {
      if (!host) return err('진행자 권한이 없습니다', 403);
      const b = await body(req);
      await db.prepare('UPDATE answers SET hidden=? WHERE poll_id=? AND norm=?').bind(b.hidden === false ? 0 : 1, poll.id, String(b.norm || '')).run();
      return json({ ok: true });
    }
    if (parts[2] === 'hidden' && m === 'GET') {
      if (!host) return err('진행자 권한이 없습니다', 403);
      const rows = await db
        .prepare('SELECT norm, MIN(word) AS word, COUNT(*) AS count FROM answers WHERE poll_id=? AND hidden=1 GROUP BY norm')
        .bind(poll.id)
        .all();
      return json({ words: rows.results });
    }

    // 답변 검토 — 개별 답변 최신순
    if (parts[2] === 'entries' && m === 'GET') {
      if (!host) return err('진행자 권한이 없습니다', 403);
      const rows = await db
        .prepare('SELECT id, word, hidden, created_at FROM answers WHERE poll_id=? ORDER BY id DESC LIMIT 500')
        .bind(poll.id)
        .all();
      return json({ entries: rows.results });
    }

    // CSV
    if (parts[2] === 'export' && m === 'GET') {
      if ((url.searchParams.get('key') || '') !== ev.host_key) return err('진행자 권한이 없습니다', 403);
      const rows = await db.prepare('SELECT word, participant_id, hidden, created_at FROM answers WHERE poll_id=? ORDER BY id').bind(poll.id).all();
      const esc = (s) => `"${String(s).replace(/"/g, '""')}"`;
      const pids = new Map();
      const lines = ['제출시각,참여자,답변,숨김'];
      for (const r of rows.results) {
        if (!pids.has(r.participant_id)) pids.set(r.participant_id, `참여자${pids.size + 1}`);
        const t = new Date(r.created_at + 9 * 3600 * 1000).toISOString().replace('T', ' ').slice(0, 19);
        lines.push([t, pids.get(r.participant_id), esc(r.word), r.hidden ? 'Y' : ''].join(','));
      }
      return new Response('\uFEFF' + lines.join('\r\n'), {
        headers: {
          'content-type': 'text/csv; charset=utf-8',
          'content-disposition': `attachment; filename="wordcloud-${ev.code}-${poll.id.slice(0, 8)}.csv"`,
        },
      });
    }
  }

  return err('Not found', 404);
}

// 화면은 GitHub Pages(rtdodo.github.io)에 있고 API 만 여기서 응답 → 그 주소만 허용
const ALLOWED_ORIGINS = ['https://rtdodo.github.io', 'http://localhost:8799', 'http://localhost:8080'];
function withCors(req, res) {
  const o = req.headers.get('origin');
  if (!o || !ALLOWED_ORIGINS.includes(o)) return res;
  const r = new Response(res.body, res);
  r.headers.set('access-control-allow-origin', o);
  r.headers.set('vary', 'origin');
  return r;
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) {
      if (req.method === 'OPTIONS') {
        return withCors(req, new Response(null, {
          status: 204,
          headers: {
            'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS',
            'access-control-allow-headers': 'content-type, x-host-key',
            'access-control-max-age': '86400',
          },
        }));
      }
      let res;
      try {
        res = await handle(req, env);
      } catch (e) {
        res = err(e.status ? e.message : '서버 오류: ' + (e && e.message), e.status || 500);
      }
      return withCors(req, res);
    }
    const res = await env.ASSETS.fetch(req);
    if (res.status !== 404) return res;
    // 화면 주소(/123456, /host/…, /present/…)는 index.html 로
    return env.ASSETS.fetch(new Request(new URL('/', url), req));
  },
};
