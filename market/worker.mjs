// 서식 마켓: 교사들이 만든 문서 서식(모양 값)을 나누는 곳(Cloudflare Worker). 앱 묶음에는 들어가지 않는다.
// 받는 것은 이름, 설명, 올린 사람으로 적은 말, 모양 값(app/look.cjs)과 받은 날짜뿐이다. 문서, 그림, 접속 주소, 받은 시각은 두지 않는다. 맡은 사람이 보고 실은 것만 보인다.
import look from '../app/look.cjs'

const BODY = 4096, DAILY = 100, WAITING = 300, SHOWN = 300 // 받는 글의 길이, 하루에 받는 수, 싣기를 기다리는 수, 한 번에 보이는 수
const TELL = 'https://athena-info.athena-school.workers.dev/tell'
const json = (value, status = 200, cache = 'no-store') => new Response(JSON.stringify(value), {status, headers: {'content-type': 'application/json; charset=utf-8', 'cache-control': cache, 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'"}})
const none = status => new Response(null, {status})
const esc = text => String(text).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
const page = (title, body, status = 200) => new Response(`<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
<style>body{font:16px/1.7 system-ui,sans-serif;color:#1c1c1c;max-width:42rem;margin:0 auto;padding:2rem 1.25rem}h1{font-size:1.5rem}h2{font-size:1.1rem;margin-top:2rem}input[type=password]{font:inherit;width:100%;box-sizing:border-box;padding:.5rem;border:1px solid #999}label{margin-left:.5rem}button{font:inherit;margin:.5rem .5rem 0 0;padding:.3rem 1rem}.papers{list-style:none;padding:0}.papers li{padding:1rem 0;border-top:1px solid #ccc}.papers p{margin:0}</style>${body}</html>`, {status, headers: {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'", 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff'}})
const KEY_FORM = '<h1>서식 살펴보기</h1><form method="post" action="/keep"><label>열쇠<input name="key" type="password" autocomplete="current-password" required></label><button>열기</button></form>'
const koreanDay = now => new Date(now + 9 * 3600000).toISOString().slice(0, 10)

async function same(a, b) { // 열쇠를 견줄 때 걸리는 시간으로 글자를 짐작하지 못하게 한다
  const [x, y] = (await Promise.all([a, b].map(text => crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))))).map(hash => new Uint8Array(hash))
  return x.reduce((diff, byte, n) => diff | byte ^ y[n], 0) === 0
}
async function read(request, parse = JSON.parse) { // 길이 머리말이 틀려도 한도를 넘으면 그만 읽는다
  const parts = []; let size = 0
  for await (const part of request.body ?? []) { if ((size += part.byteLength) > BODY) return undefined; parts.push(part) }
  return parse(await new Blob(parts).text())
}
const rows = async statement => (await statement.all()).results.map(row => ({...row, look: JSON.parse(row.look)}))

export default {
  async fetch(request, env) {
    const {pathname} = new URL(request.url), at = `${request.method} ${pathname}`
    if (at === 'GET /list') return json(await rows(env.DB.prepare("SELECT id, name, about, by, look FROM papers WHERE shown = 1 AND kind = 'hwpx' ORDER BY id DESC LIMIT ?").bind(SHOWN)), 200, 'public, max-age=300')
    if (at === 'POST /add') {
      let paper
      try { const given = await read(request); if (given === undefined) return none(413); paper = look.paperOf(given) } catch (error) { return json({why: error instanceof SyntaxError ? '글을 읽지 못했다.' : error.message}, 400) }
      // 이름, 설명, 올린 사람, 모양이 모두 같은 서식은 한 번만 받는다. 하나라도 고쳐 다시 올린 것은 새로 받고, 앞의 것은 덮지 않는다(누가 올렸는지 몰라 남의 것일 수 있다). 세는 것과 넣는 것을 한 문장으로 해 겹쳐 와도 한도를 넘지 않는다.
      const {meta} = await env.DB.prepare(`INSERT INTO papers (day, name, about, by, look) SELECT ?1, ?2, ?3, ?4, ?5
        WHERE (SELECT COUNT(*) FROM papers WHERE day = ?1) < ?6 AND (SELECT COUNT(*) FROM papers WHERE shown = 0) < ?7 AND NOT EXISTS (SELECT 1 FROM papers WHERE name = ?2 AND about = ?3 AND by = ?4 AND look = ?5)`)
        .bind(koreanDay(Date.now()), paper.name, paper.about, paper.by || '', JSON.stringify(paper.look), DAILY, WAITING).run()
      if (meta.changes) return none(204)
      const {results} = await env.DB.prepare('SELECT EXISTS (SELECT 1 FROM papers WHERE name = ? AND about = ? AND by = ? AND look = ?) AS here, (SELECT COUNT(*) FROM papers WHERE shown = 0) AS waiting').bind(paper.name, paper.about, paper.by || '', JSON.stringify(paper.look)).all()
      return none(results[0].here ? 204 : results[0].waiting >= WAITING ? 503 : 429) // 기다리는 줄이 찼으면 내일도 받지 못해 따로 알린다
    }
    if (at === 'POST /flag') {
      let given; try { given = await read(request) } catch { return none(400) }
      if (!Number.isSafeInteger(given?.id) || typeof given.why !== 'string' || !Object.hasOwn(look.WHYS, given.why)) return none(400)
      // 같은 서식의 같은 까닭은 한 번만 둔다. 한 사람이 되풀이해 보내 다른 신고를 막지 못한다.
      await env.DB.prepare(`INSERT INTO flags (day, paper, why) SELECT ?1, ?2, ?3
        WHERE EXISTS (SELECT 1 FROM papers WHERE id = ?2 AND shown = 1) AND NOT EXISTS (SELECT 1 FROM flags WHERE paper = ?2 AND why = ?3)`).bind(koreanDay(Date.now()), given.id, given.why).run()
      return none(204)
    }
    if (at === 'GET /') return page('아테나 서식 마켓', `<h1>아테나 서식 마켓</h1><p>아테나를 쓰는 선생님들이 한글 문서의 모양을 나누는 곳입니다. 아테나의 학교 양식 화면에서 보고 받을 수 있습니다. 서식은 올린 분이 만든 것입니다.</p><h2>나누기 규칙</h2><ul>${look.MANNERS.map(line => `<li>${esc(line)}</li>`).join('')}</ul><p><a href="${TELL}">문의와 신고</a></p>`)
    if (at === 'GET /keep') return page('서식 살펴보기', KEY_FORM)
    if (at === 'POST /keep') { // 맡은 사람만. 열쇠는 주소가 아니라 폼에 담아 보낸다
      let form; try { form = new URLSearchParams(await read(request, text => text)) } catch { return none(400) }
      const key = form.get('key') || '', id = Number(form.get('id')), act = form.get('act')
      if (!env.KEY || !(await same(key, env.KEY))) return page('서식 살펴보기', `<p><b>열쇠가 다릅니다.</b></p>${KEY_FORM}`, 403)
      if (act && Number.isSafeInteger(id)) {
        if (act === 'show') await env.DB.prepare('UPDATE papers SET shown = 1 WHERE id = ?').bind(id).run()
        if (act === 'hide') await env.DB.prepare('UPDATE papers SET shown = 0 WHERE id = ?').bind(id).run()
        if (act === 'drop') await env.DB.prepare('DELETE FROM papers WHERE id = ?').bind(id).run()
        if (['hide', 'drop', 'calm'].includes(act)) await env.DB.prepare('DELETE FROM flags WHERE paper = ?').bind(id).run()
      }
      const papers = await rows(env.DB.prepare('SELECT id, day, name, about, by, look, shown FROM papers ORDER BY shown, id')), flags = (await env.DB.prepare('SELECT paper, why FROM flags').all()).results
      const button = (id, act, label) => `<button name="act" value="${act}" form="f${id}">${label}</button>`
      const row = p => { const told = flags.filter(f => f.paper === p.id); const form = to => `<form id="${to}${p.id}" method="post" action="/keep"><input type="hidden" name="key" value="${esc(key)}"><input type="hidden" name="id" value="${p.id}"></form>`; return `<li>${form('f')}${p.shown ? '' : form('d')}<b style="color:${esc(p.look.ink)}">${esc(p.name)}</b> <small>${esc(p.day)}</small><br>${esc(p.about) || '설명 없음'}<br>올린 사람: ${esc(p.by) || '적지 않음'}${told.map(f => `<br><b>신고: ${esc(look.WHYS[f.why] || f.why)}</b>`).join('')}<p>${p.shown ? '' : button(p.id, 'show', '싣기')}${told.length ? button(p.id, 'calm', '신고 지우기') : ''}${p.shown ? button(p.id, 'hide', '내리기') : `<label><input type="checkbox" name="sure" value="1" form="d${p.id}" required> 되돌릴 수 없음</label> <button name="act" value="drop" form="d${p.id}">지우기</button>`}</p></li>` }
      const told = new Set(flags.map(f => f.paper)), part = (title, list) => `<h2>${title} ${list.length}개</h2>${list.length ? `<ul class="papers">${list.map(row).join('')}</ul>` : '<p>없습니다.</p>'}`
      return page('서식 살펴보기', `<h1>서식 살펴보기</h1>${part('신고 받은 서식', papers.filter(p => told.has(p.id)))}${part('기다리는 서식', papers.filter(p => !p.shown && !told.has(p.id)))}${part('실은 서식', papers.filter(p => p.shown && !told.has(p.id)))}<p>싣거나 내린 것은 앱에 5분쯤 뒤에 보입니다. 내린 서식은 기다리는 서식으로 돌아갑니다.</p>`)
    }
    return none(['GET', 'POST'].includes(request.method) ? 404 : 405)
  }
}
