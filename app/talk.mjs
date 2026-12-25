// 일의 대화를 파일 하나(html)로 적는다. 브라우저로 열어 읽고 인쇄하며, 표와 굵은 글은 화면과 같은 모양이다(rich.mjs). 바깥에서 불러오는 것은 없다.
import {rich} from './rich.mjs'
const el = (tag, text, props = {}) => Object.assign(document.createElement(tag), {textContent: text ?? '', ...props})
const WHO = {teacher: '선생님', agent: '아테나', via: '아테나(메인 대화에서 전한 말)'}
// from: 앱이 스스로 이은 까닭이나, 메인 대화에 온 결과가 어느 일의 것인지(옆 창이 제목을 붙여 준다). 앱이 AI에게 보낸 지시문(passed가 있는 말)은 화면처럼 알림으로 적는다.
// words를 주면(가린 글, wordsOf와 같은 차례) 글을 그것으로 바꾼다.
export function talkOf(w, words) {
  const left = words && [...words], put = text => left ? left.shift() : text
  return {title: put(w.title), project: put(w.project || ''), setuk: (w.documents || []).some(d => d.versions.some(v => v.setuk)), lines: w.messages.map(m => ({who: m.passed ? 'app' : m.via ? 'via' : m.who, from: m.passed ? '' : m.auto || m.title, at: m.at, text: put([m.fail?.head, m.passed || m.text].filter(Boolean).join('\n').trim()),
    notes: [...(m.spot ? [m.spot, ...m.spot.more || []] : []).map(p => `고른 곳: ${p.text || '(빈칸)'}`), ...(m.added || []).map(text => `덧붙인 말: ${text}`), ...(m.files?.length ? [`넣은 자료: ${m.files.join(', ')}`] : []),
      ...(m.asks || []).map(a => `정할 것: ${a.ask}`), ...(m.documents || []).map(d => `문서: ${d.name} (버전 ${d.version})`)].map(put)}))}
}
export const wordsOf = talk => [talk.title, talk.project, ...talk.lines.flatMap(line => [line.text, ...line.notes])]
const STYLE = 'body{max-width:760px;margin:40px auto;padding:0 20px;color:#222;background:#fff;font:16px/1.7 "Malgun Gothic",sans-serif;overflow-wrap:anywhere}h1{font-size:24px;line-height:1.4}h2{margin:28px 0 4px;font-size:15px}h2 small,.note{color:#666;font-size:14px;font-weight:400}h3{margin:16px 0 4px;font-size:17px}p,pre,div{margin:4px 0;white-space:pre-wrap}pre{padding:12px;border:1px solid #ccc;font:inherit}table{border-collapse:collapse}td,th{padding:4px 8px;border:1px solid #999;text-align:left}.right{text-align:right}.center{text-align:center}ul,ol{padding:0;list-style:none}li{display:flex;gap:8px}li>div{margin:0}h2{break-after:avoid}tr{break-inside:avoid}@media print{body{margin:0;max-width:none;padding:0}}'
export function talkPage(talk, masked = false) {
  const page = el('html', '', {lang: 'ko'}), head = el('head'), body = el('body'), time = at => new Date(at).toLocaleString('ko-KR', {dateStyle: 'medium', timeStyle: 'short'})
  const policy = el('meta', '', {httpEquiv: 'Content-Security-Policy', content: "default-src 'none'; style-src 'unsafe-inline'"}), letters = el('meta', '', {httpEquiv: 'Content-Type', content: 'text/html; charset=utf-8'})
  head.append(letters, policy, el('title', talk.title), el('style', STYLE))
  body.append(el('h1', talk.title), el('p', [talk.project, `${time(Date.now())} 저장`, masked ? '이름, 연락처, 학번을 가려 저장했습니다. 놓친 것이 있을 수 있습니다.' : '실명이 들어 있을 수 있습니다.'].filter(Boolean).join(' · '), {className: 'note'}))
  if (talk.setuk) body.append(el('p', '확인하지 않은 학생부 초안이나 점수가 들어 있을 수 있습니다.', {className: 'note'}))
  for (const {who, from, at, text, notes} of talk.lines) {
    const by = el('h2', `${from ? `아테나(${from})` : WHO[who] || '알림'} `); by.append(el('small', time(at)))
    body.append(by, ...(who === 'agent' ? rich(text) : text ? [el('p', text)] : []), ...notes.map(note => el('p', note, {className: 'note'})))
  }
  page.append(head, body)
  return page
}
