// 대기자 명단 접수. GET: 양식 토큰 발급, POST: 저장.
// 로봇 방지: 같은 사이트 요청만 + 서명 토큰(3초~2시간) + 숨은 칸 + 접속당 하루 5회.
export const CONSENT_VERSION = '2026-12-31';
export const FIELDS = {
  client: ['블로그·콘텐츠 자동화', '업무 보고·데이터 자동화', '앱·웹 제작', '영상·쇼츠 제작', '기타'],
  expert: ['자동화·AI 에이전트', '앱·웹 개발', '영상·콘텐츠 제작', '마케팅·데이터', '기타'],
};
const MIN_MS = 3000, MAX_MS = 2 * 3600 * 1000, DAILY = 5;
const EMAIL = /^[^\s@<>"'(),;:\\]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i;

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' },
});

async function hmac(secret, text) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const ready = (env) => env.DB && env.WAITLIST_SECRET;

export async function onRequestGet({ env }) {
  if (!ready(env)) return json({ ok: false }, 503);
  const ts = String(Date.now());
  return json({ ok: true, token: `${ts}.${await hmac(env.WAITLIST_SECRET, 'form:' + ts)}` });
}

export async function onRequestPost({ request, env }) {
  if (!ready(env)) return json({ ok: false, error: '지금은 신청을 받을 수 없어요. 잠시 뒤 다시 시도해 주세요.' }, 503);
  if (request.headers.get('origin') !== new URL(request.url).origin) return json({ ok: false, error: '잘못된 요청이에요.' }, 403);

  const raw = await request.text();
  if (raw.length > 4000) return json({ ok: false, error: '내용이 너무 길어요.' }, 413);
  let b;
  try { b = JSON.parse(raw); } catch { b = null; }
  if (!b || typeof b !== 'object') return json({ ok: false, error: '잘못된 요청이에요.' }, 400);

  // 사람에게는 보이지 않는 칸이 채워져 있으면 저장하지 않고 정상처럼 응답한다.
  if (b.website) return json({ ok: true });

  const [ts, sig] = String(b.token || '').split('.');
  const age = Date.now() - Number(ts);
  if (!sig || !(age >= MIN_MS && age <= MAX_MS) || sig !== await hmac(env.WAITLIST_SECRET, 'form:' + ts)) {
    return json({ ok: false, code: 'token', error: '확인 시간이 지났어요. 한 번 더 눌러 주세요.' }, 400);
  }

  const kind = String(b.kind || '');
  const email = String(b.email || '').trim().toLowerCase();
  const field = String(b.field || '');
  const memo = String(b.memo || '').trim();
  if (!Object.hasOwn(FIELDS, kind)) return json({ ok: false, error: '잘못된 요청이에요.' }, 400);
  if (email.length > 254 || !EMAIL.test(email)) return json({ ok: false, field: 'email', error: '이메일 주소를 다시 확인해 주세요.' }, 400);
  if (!FIELDS[kind].includes(field)) return json({ ok: false, field: 'field', error: '분야를 골라 주세요.' }, 400);
  if (memo.length > 300) return json({ ok: false, field: 'memo', error: '메모는 300자까지 쓸 수 있어요.' }, 400);
  if (b.agree_privacy !== true || b.agree_mail !== true) return json({ ok: false, field: 'agree', error: '두 가지 동의가 모두 필요해요.' }, 400);

  const now = new Date().toISOString();
  const day = now.slice(0, 10);
  const ip = await hmac(env.WAITLIST_SECRET, 'ip:' + (request.headers.get('cf-connecting-ip') || 'none'));
  try {
    const rate = await env.DB.prepare(
      'INSERT INTO waitlist_rate (day, ip_hash, n) VALUES (?1, ?2, 1) ON CONFLICT (day, ip_hash) DO UPDATE SET n = n + 1 RETURNING n'
    ).bind(day, ip).first();
    if (rate.n > DAILY) return json({ ok: false, error: '오늘은 더 신청할 수 없어요. 내일 다시 시도해 주세요.' }, 429);
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO waitlist (kind, email, field, memo, consent_version, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)
         ON CONFLICT (kind, email) DO UPDATE SET field = excluded.field, memo = excluded.memo, consent_version = excluded.consent_version, updated_at = excluded.updated_at`
      ).bind(kind, email, field, memo || null, CONSENT_VERSION, now),
      env.DB.prepare("DELETE FROM waitlist WHERE julianday(updated_at) < julianday('now', '-1 year')"),
      env.DB.prepare("DELETE FROM waitlist_rate WHERE day < date('now', '-2 days')"),
    ]);
  } catch (e) {
    console.error('waitlist save failed', e && e.message);
    return json({ ok: false, error: '저장하지 못했어요. 잠시 뒤 다시 시도해 주세요.' }, 500);
  }
  return json({ ok: true });
}
