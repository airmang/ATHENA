// 아테나의 개인정보 처리방침을 보여 주고, 문의와 AI 답 신고를 받는 곳(Cloudflare Worker). 앱 묶음에는 들어가지 않는다.
// 받은 글은 접수 번호, 받은 날짜, 종류, 글, 적어 준 메일 주소만 둔다. 접속 주소와 받은 시각은 적지 않는다. 90일이 지나면 스스로 지운다.
import policy from '../app/store/개인정보 처리방침.md'

const KINDS = {ask: '문의', report: 'AI의 답이 부적절함', idea: '불편한 점이나 바라는 기능'}
const LONG = 4000, DAILY = 200, KEEP = 90 // 글 길이, 하루에 받는 수(마구 보내는 것을 막는다), 두는 날 수

// 받은 날부터 한국 날짜로 90일이 되면 목록에서 빼고 지운다.
const koreanDay = (now, ago = 0) => new Date(now + 9 * 3600000 - ago * 86400000).toISOString().slice(0, 10)
const expired = now => koreanDay(now, KEEP)
const removeExpired = (db, now) => db.prepare('DELETE FROM notes WHERE day <= ?').bind(expired(now))

const esc = text => text.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
const inline = text => esc(text).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`(.+?)`/g, '<code>$1</code>')

// 처리방침 글(제목, 문단, 목록, 굵은 글만 쓴다)을 화면 글로 바꾼다.
export function show(text) {
  const out = []; let list = false
  for (const line of text.split(/\r?\n/)) {
    const item = line.match(/^- (.*)/), head = line.match(/^(#{1,2}) (.*)/)
    if (list && !item) { out.push('</ul>'); list = false }
    if (item) { if (!list) { out.push('<ul>'); list = true } out.push(`<li>${inline(item[1])}</li>`) }
    else if (head) out.push(`<h${head[1].length}>${inline(head[2])}</h${head[1].length}>`)
    else if (line.trim()) out.push(`<p>${inline(line)}</p>`)
  }
  if (list) out.push('</ul>')
  return out.join('\n')
}

const page = (title, body, status = 200) => new Response(`<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
<style>body{font:16px/1.7 system-ui,sans-serif;color:#1c2b24;max-width:42rem;margin:0 auto;padding:2rem 1.25rem}h1{font-size:1.5rem}h2{font-size:1.1rem;margin-top:2rem}a{color:#1f5a41}textarea,input,select{font:inherit;width:100%;box-sizing:border-box;padding:.5rem;border:1px solid #9aa8a0}label{display:block;margin-top:1rem}button{font:inherit;margin-top:1rem;padding:.5rem 1.25rem;background:#1f5a41;color:#fff;border:0}.off{position:absolute;left:-99rem}nav{margin-bottom:2rem}</style>
<nav><a href="/">개인정보 처리방침</a> · <a href="/tell">문의와 신고</a></nav>
${body}</html>`, {status, headers: {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'", 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff'}})

const form = (note = '', {kind, text = '', reply = ''} = {}) => page('아테나 에이전트에 문의하거나 알리기', `<h1>문의와 신고</h1>
<p>아테나 에이전트에 대한 문의, AI가 만든 글이 부적절하거나 해롭다는 신고, 불편한 점을 적어 보내는 곳입니다.</p>
<p><b>이 화면에는 자동 개인정보 가리기가 적용되지 않으므로 학생의 실제 이름이나 연락처, 문서의 내용은 적지 말아 주세요.</b></p>
<p>저장하는 것은 고른 종류, 적은 글, 받은 날짜, 그리고 적었을 때만 메일 주소입니다. 메일 주소는 답을 드리는 데만 쓰고 적지 않아도 보낼 수 있습니다. 접속 주소(IP)와 받은 시각은 저장하지 않습니다. 일을 마치면 지우고, 늦어도 ${KEEP}일 뒤에는 저절로 지워집니다. 먼저 지워 달라는 요청도 여기에 적어 보내면 됩니다.</p>
${note ? `<p><b>${esc(note)}</b></p>` : ''}
<form method="post" action="/tell">
<label>무엇을 알리시나요<select name="kind">${Object.entries(KINDS).map(([k, v]) => `<option value="${esc(k)}"${k === kind ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
<label>내용 (${LONG}자까지)<textarea name="text" rows="10" maxlength="${LONG}" required>
${esc(text)}</textarea></label>
<label>답을 받으려면 연락받을 메일 주소 (적지 않아도 됩니다)<input name="reply" type="email" maxlength="120" autocomplete="off" value="${esc(reply)}"></label>
<label class="off" aria-hidden="true">이 칸은 비워 두세요<input name="site" tabindex="-1" autocomplete="off"></label>
<button type="submit">보내기</button>
</form>`)

// 정한 모양이 아니면 받지 않는다. 받을 줄(종류, 글, 연락처)이나 까닭을 돌려준다.
export function accept(fields) {
  const kind = fields.get('kind'), text = (fields.get('text') || '').trim(), reply = (fields.get('reply') || '').trim()
  if (fields.get('site')) return {skip: true} // 사람 눈에 안 보이는 칸을 채운 것은 자동으로 보낸 것
  if (!Object.hasOwn(KINDS, kind)) return {why: '무엇을 알리는지 골라 주세요.'}
  if (!text) return {why: '내용을 적어 주세요.'}
  if (text.length > LONG) return {why: `내용은 ${LONG}자까지 받습니다.`}
  if (reply && (reply.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(reply))) return {why: '메일 주소를 다시 확인해 주세요.'}
  return {row: [kind, text, reply]}
}

// 길이 머리말이 없거나 틀려도 한도를 넘는 순간 읽기를 중단한다.
async function readLimited(request, maxBytes) {
  if (Number(request.headers.get('content-length')) > maxBytes) {
    request.body?.cancel().catch(() => {})
    return null
  }
  const reader = request.body?.getReader()
  if (!reader) return ''
  const bytes = new Uint8Array(maxBytes)
  let size = 0
  try {
    while (true) {
      const {done, value} = await reader.read()
      if (done) return new TextDecoder().decode(bytes.subarray(0, size))
      if (size + value.byteLength > maxBytes) {
        reader.cancel().catch(() => {})
        return null
      }
      bytes.set(value, size)
      size += value.byteLength
    }
  } finally {
    reader.releaseLock()
  }
}

// 열쇠를 견줄 때 걸리는 시간으로 글자를 짐작하지 못하게 한다.
async function same(a, b) {
  const [x, y] = await Promise.all([a, b].map(text => crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))))
  const p = new Uint8Array(x), q = new Uint8Array(y); let diff = 0
  for (let i = 0; i < p.length; i++) diff |= p[i] ^ q[i]
  return diff === 0
}

export default {
  async scheduled(event, env) {
    await removeExpired(env.DB, Date.now()).run()
  },
  async fetch(request, env) {
    const {pathname, searchParams} = new URL(request.url)
    if (request.method === 'GET' && pathname === '/') return page('아테나 에이전트 개인정보 처리방침', show(policy))
    if (request.method === 'GET' && pathname === '/tell') return form()
    // 받은 글 보기. 주소가 아니라 머리말의 열쇠로 연다.
    if (request.method === 'GET' && pathname === '/notes') {
      if (!env.KEY || !(await same(request.headers.get('authorization') || '', `Bearer ${env.KEY}`))) return new Response(null, {status: 404})
      const after = Number(searchParams.get('after')), limit = Number(searchParams.get('limit'))
      const {results} = await env.DB.prepare('SELECT id, day, kind, text, reply FROM notes WHERE day > ? AND id > ? ORDER BY id LIMIT ?')
        .bind(expired(Date.now()), Number.isSafeInteger(after) && after > 0 ? after : 0,
          Number.isSafeInteger(limit) && limit > 0 ? Math.min(limit, 500) : 500).run()
      return new Response(JSON.stringify(results, null, 1), {headers: {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'"}})
    }
    if (request.method === 'POST' && pathname === '/tell') {
      if (!/^application\/x-www-form-urlencoded\b/i.test(request.headers.get('content-type') || '')) return new Response(null, {status: 415})
      let fields
      try {
        const body = await readLimited(request, 65536)
        if (body === null) return new Response(null, {status: 413})
        fields = new URLSearchParams(body)
      } catch { return new Response(null, {status: 400}) }
      const got = accept(fields)
      if (got.why) return form(got.why, {kind: fields.get('kind'), text: fields.get('text') || '', reply: fields.get('reply') || ''})
      if (got.row) {
        const now = Date.now(), today = koreanDay(now)
        // 오래된 글 지우기와, 하루 한도 안일 때만 넣기를 한 묶음으로 한다. 한도는 한 문장 안에서 세어 겹쳐 와도 넘지 않는다.
        const [, put] = await env.DB.batch([
          removeExpired(env.DB, now),
          env.DB.prepare('INSERT INTO notes (day, kind, text, reply) SELECT ?1, ?2, ?3, ?4 WHERE (SELECT COUNT(*) FROM notes WHERE day = ?1) < ?5').bind(today, ...got.row, DAILY)])
        if (!put.meta.changes) return page('잠시 뒤에 다시', '<h1>오늘은 더 받지 못합니다</h1><p>오늘 받을 수 있는 수를 넘어 저장하지 못했습니다. 내일 다시 보내 주세요.</p>', 429)
      }
      return page('받았습니다', '<h1>받았습니다</h1><p>알려 주셔서 고맙습니다. 메일 주소를 적으셨으면 그 주소로 답을 드립니다.</p>')
    }
    return new Response(null, {status: ['GET', 'POST'].includes(request.method) ? 404 : 405})
  }
}
