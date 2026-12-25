import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {rich} from '../rich.mjs'
import {talkOf, wordsOf, talkPage} from '../talk.mjs'

// 화면 없이 보려고 요소를 작은 글로 적는다
class Node { constructor(tag) { this.tag = tag; this.kids = [] } set textContent(text) { this.kids = text ? [text] : [] } append(...kids) { this.kids.push(...kids) }
  get textContent() { return this.words }
  get words() { return this.kids.map(kid => kid.words ?? kid).join('') }
  toString() { return `<${this.tag}${this.href ? ` ${this.href}` : ''}>${this.kids.join('')}</${this.tag}>` } }
globalThis.document = {createElement: tag => new Node(tag)}
const show = text => rich(text).join('')
const words = text => rich(text).map(node => node.words).join('')

test('제목, 표, 목록, 강조, 코드, 인용을 기호 없이 보인다', () => {
  assert.equal(show('### 고칠 **순서**'), '<h3>고칠 <b>순서</b></h3>')
  assert.equal(show('앞 `일수` *원인* ~~뺌~~'), '<p>앞 <code>일수</code> <em>원인</em> <del>뺌</del></p>')
  assert.equal(show('- 하나\n  - 안쪽\n- 둘'), '<ul><li><span>•</span><div><p>하나</p><ul><li><span>•</span><div><p>안쪽</p></div></li></ul></div></li><li><span>•</span><div><p>둘</p></div></li></ul>')
  assert.equal(show('| 이름 | 볼 곳 |\n|---|---:|\n| **가온** | 한 줄<br>두 줄 |'), '<div><table><tr><th>이름</th><th>볼 곳</th></tr><tr><td><b>가온</b></td><td>한 줄\n두 줄</td></tr></table></div>')
  assert.equal(show('> 19쪽\n\n---\n\n끝'), '<blockquote><p>19쪽</p></blockquote><hr></hr><p>끝</p>')
  assert.equal(show('앞\n```\n가. 첫째\n  나. 둘째\n```\n뒤'), '<p>앞</p><pre>가. 첫째\n  나. 둘째</pre><p>뒤</p>')
})
test('조사가 붙은 굵은 글도 굵게 보인다', () => {
  assert.equal(show('***중요***합니다'), '<p><b><em>중요</em></b>합니다</p>')
  assert.equal(show('**"진로 체험"**을 **(필수)**로'), '<p><b>"진로 체험"</b>을 <b>(필수)</b>로</p>')
})
test('출처는 이름으로, 맨 주소는 짧게 보이고 온전한 주소로 간다', () => {
  assert.equal(show('([기재요령](https://a.go.kr/x.do?id=1&utm_source=openai))'), '<p>(<a https://a.go.kr/x.do?id=1&utm_source=openai>기재요령</a>)</p>')
  assert.equal(show('https://a.go.kr/x.do?id=1&b=2 를 보세요.'), '<p><a https://a.go.kr/x.do?id=1&b=2>a.go.kr/x.do</a> 를 보세요.</p>')
  assert.match(show('[a.go.kr](https://evil.example/a)'), /<a https:\/\/evil\.example\/a>evil\.example\/a<\/a>/)
  assert.match(show('[a.go.kr](https://nota.go.kr/x)'), />nota\.go\.kr\/x</); assert.match(show('[go.kr](https://www.go.kr/x)'), />go\.kr</)
  assert.equal(words('[열기](javascript:alert(1)) [파일](file:///c:/a)'), '[열기](javascript:alert(1)) [파일](file:///c:/a)')
})
test('주소 바로 뒤에 붙인 조사는 주소에 넣지 않는다', () => {
  assert.equal(show('https://a.go.kr/board에서 확인'), '<p><a https://a.go.kr/board>a.go.kr/board</a>에서 확인</p>')
  assert.match(show('https://a.go.kr/x?id=12를, 봅니다'), /<a https:\/\/a\.go\.kr\/x\?id=12>a\.go\.kr\/x<\/a>를, 봅니다/)
  for (const url of ['https://a.go.kr/%EA%B0%80/2027계획.pdf', 'https://a.go.kr/공지사항']) assert.ok(show(url).includes(`<a ${new URL(url).href}>`), url) // 한글 이름이 든 주소는 그대로 간다
})
test('할 일의 네모와 글은 한 줄에, 링크 이름의 굵은 글은 굵게 보인다', () => {
  assert.equal(show('- [ ] 동의서 **걷기**\n- [x] 끝'), '<ul><li><span>•</span><div><p>☐ 동의서 <b>걷기</b></p></div></li><li><span>•</span><div><p>☑ 끝</p></div></li></ul>')
  assert.equal(show('[**기재요령** 안내](https://a.go.kr/x)'), '<p><a https://a.go.kr/x><b>기재요령</b> 안내</a></p>')
  assert.match(show('[**a.go**.kr](https://evil.example/a)'), />evil\.example\/a</) // 굵게 섞어 적은 거짓 주소
  for (const name of ['a\\.go\\.kr', '_a.go.kr_', '`a.go.kr`']) assert.equal(words(`[${name}](https://evil.example/a)`), 'evil.example/a', name) // 화면에 보이는 글로 견준다
  assert.equal(show('[![신청](http://1.2.3.4/x) https://a.go.kr/x](https://a.go.kr/y)'), '<p><a https://a.go.kr/y>신청 https://a.go.kr/x</a></p>') // 링크 안에 다른 링크를 두지 않는다
})
test('마크다운으로 읽으면 뜻이 바뀌는 학교 글은 쓴 그대로 둔다', () => {
  for (const text of ['1~2명, 3~4명', '5*3*2=30', '금액 = 5,000원*20명*왕복', '단가*인원*일수', '[학생1]: 결석 3일', '[학생1](2학년)과 [학생이름2]', '방학식\n==\n끝', '<b>굵게</b> <학생>', '    가. 들여 쓴 줄', '파일_이름_표.hwpx', '※ 1인당 3,000원 * 24명'])
    assert.equal(words(text).trim(), text.trim(), text)
  assert.equal(words('12. 23.(수) 방학식\n12. 24.(목) 졸업식\n12. 28.(월) 연수'), '12.23.(수) 방학식12.24.(목) 졸업식12.28.(월) 연수')
  for (const text of ['2026. 12. 23.(수)', '2027. 5. 14.(금)까지 내 주세요.\n2027. 5. 17.(월)에 봅니다.']) assert.equal(show(text), `<p>${text}</p>`) // 해로 시작하는 줄은 겹친 목록이 아니다
  assert.equal(words('3) 셋째\n4) 넷째'), '3)셋째4)넷째')
})
test('붙여 넣을 글은 들여쓰기까지 쓴 그대로 넘긴다', () => {
  const body = '1. 관련\n  가. 추진 목적\n    1) 세부 내용'
  for (const gap of ['', '  ', '    ']) {
    const got = []; const nodes = rich(`아래와 같습니다.\n${gap}\`\`\`기안문\n${body}\n${gap}\`\`\`\n끝`, text => { got.push(text); return new Node('pre') })
    assert.deepEqual(got, [body]); assert.equal(nodes.length, 3)
  }
})
test('머리글보다 많은 칸도 버리지 않는다', () => {
  assert.equal(words('| 학생 | 결과 |\n|---|---|\n| [학생1] | 결석 | 증빙 필요 |\n| [학생2] | 출석 |'), '학생결과[학생1]결석증빙 필요[학생2]출석')
  assert.match(show('| 학생 |\n|---|\n| 가온 | **증빙** |'), /<td><b>증빙<\/b><\/td>/)
})
test('표 바로 아래에 붙여 쓴 줄은 표에 넣지 않는다', () => {
  assert.equal(show('| 항목 | 금액 |\n|---|---|\n| 버스 | 1,000 |\n※ 부가세 포함'), '<div><table><tr><th>항목</th><th>금액</th></tr><tr><td>버스</td><td>1,000</td></tr></table></div><p>※ 부가세 포함</p>')
})
test('글머리 뒤에 적은 날짜는 안쪽 번호 목록이 되지 않는다', () => {
  assert.equal(show('- 12. 30.(수) 방학식\n- 1. 8. (금) 마감'), '<ul><li><span>•</span><div><p>12. 30.(수) 방학식</p></div></li><li><span>•</span><div><p>1. 8. (금) 마감</p></div></li></ul>')
  assert.match(show('- 준비\n  1. 책상 놓기\n  2. 표찰'), /<ol>/)
})
test('쓰는 중이라 덜 온 글도 그린다', () => {
  for (const text of ['', '**굵', '| 이름 |', '| 이름 |\n|--', '```기안문\n1. 관련', '[출처](https://a.go', '- ', '1.']) assert.doesNotThrow(() => rich(text), text)
})

test('대화를 파일 하나로 적는다: 글은 화면과 같은 모양이고, 가린 말로 바꾸면 제목과 파일 이름까지 바뀐다', () => {
  const work = {title: '김가온 상담 <정리>', project: '상담', messages: [
    {who: 'teacher', text: '김가온 상담 정리해 줘', at: '2026-12-24T01:00:00Z', files: ['김가온 상담.txt'], added: ['짧게 해 줘']},
    {who: 'agent', text: '**김가온** 상담입니다.', at: '2026-12-24T01:01:00Z', asks: [{ask: '날짜를 적을까요?'}], documents: [{name: '김가온 기록.hwpx', version: 2}]},
    {who: 'app', text: '연결이 끊겼습니다.', at: '2026-12-24T01:02:00Z'}]}
  const talk = talkOf(work), html = String(talkPage(talk))
  assert.match(html, /<b>김가온<\/b> 상담입니다/); assert.match(html, /실명이 들어/)
  for (const part of ['선생님', '아테나', '알림', '넣은 자료: 김가온 상담.txt', '덧붙인 말: 짧게 해 줘', '정할 것: 날짜를 적을까요?', '문서: 김가온 기록.hwpx (버전 2)']) assert.ok(html.includes(part), part)
  const masked = talkOf(work, wordsOf(talk).map(text => text.replaceAll('김가온', '[학생1]'))), out = String(talkPage(masked, true))
  assert.equal(masked.title, '[학생1] 상담 <정리>'); assert.doesNotMatch(out, /김가온/); assert.doesNotMatch(out, /실명이 들어/); assert.match(out, /<b>\[학생1\]<\/b> 상담입니다/)
})
test('저장한 대화에는 메인 대화에서 전한 말이 선생님의 말로 적히지 않고, 세특 문서가 있으면 머리에 알린다', () => {
  const at = '2026-12-24T01:00:00Z', work = {title: '상담', messages: [{who: 'teacher', via: true, text: '표를 만든다', at}], documents: [{name: '가.xlsx', versions: [{n: 1}]}]}
  const page = () => String(talkPage(talkOf(work)))
  assert.match(page(), /<h2>아테나\(메인 대화에서 전한 말\) /); assert.doesNotMatch(page(), /선생님|세특/)
  work.documents[0].versions.push({n: 2, setuk: true})
  for (const masked of [false, true]) assert.match(String(talkPage(talkOf(work, masked ? wordsOf(talkOf(work)) : undefined), masked)), /확인하지 않은 학생부 초안이나 점수가 들어 있을 수 있습니다/)
})
test('앱이 AI에게 보낸 지시문은 선생님의 말로 적지 않고, 스스로 이은 까닭과 어느 일의 답인지를 함께 준다', () => {
  const at = '2026-12-24T01:00:00Z', work = {title: '메인', messages: [{who: 'teacher', text: '(앱이 전하는 말이다.) 네가 이어받는다.', passed: 'ChatGPT 사용량이 차서 다른 AI(Claude)로 이어서 했습니다.', auto: '시킨 일이 끝나 이어서 합니다', at},
    {who: 'teacher', via: true, auto: '시킨 일이 끝나 이어서 합니다', text: '표로 묶기', at}, {who: 'work', work: 'a1', title: '작년 계획서', text: '만들었습니다.', at}, {who: 'agent', text: '묶었습니다.', at}]}
  const talk = talkOf(work), html = String(talkPage(talk))
  assert.deepEqual(talk.lines.map(l => [l.who, l.from, l.text]), [['app', '', 'ChatGPT 사용량이 차서 다른 AI(Claude)로 이어서 했습니다.'], ['via', '시킨 일이 끝나 이어서 합니다', '표로 묶기'], ['work', '작년 계획서', '만들었습니다.'], ['agent', undefined, '묶었습니다.']])
  assert.doesNotMatch(html, /선생님|앱이 전하는 말|메인 대화에서 전한 말/); assert.match(html, /시킨 일이 끝나 이어서 합니다/)
})
test('답 속의 그림은 결과에 있는 파일만 보이고 바깥 주소는 링크로 둔다', () => {
  const picture = file => file === '월별 추이 (2).png' ? new Node('img') : null, show = text => rich(text, undefined, picture).join('')
  assert.equal(show('앞 ![추이](결과/월별 추이 (2).png) 뒤'), '<p>앞 <img></img> 뒤</p>')
  assert.equal(show('![추이](<월별 추이 (2).png>)'), '<p><img></img></p>'); assert.equal(show('![추이](%EC%9B%94%EB%B3%84%20%EC%B6%94%EC%9D%B4%20(2).png)'), '<p><img></img></p>')
  assert.equal(show('![추이](없음.png)'), '<p>![추이](없음.png)</p>')
  assert.equal(show('![추이](https://evil.example/월별 추이 (2).png)').includes('<img>'), false)
  assert.match(show('![추이](https://evil.example/a.png)'), /^<p><a https:\/\/evil\.example\/a\.png>추이<\/a><\/p>$/)
  assert.doesNotMatch(show('![추이](ht\ttps://evil.example/월별 추이.png)'), /<a /) // 탭이 끼어도 화면은 주소로 읽는다
  assert.equal(rich('![추이](월별 추이 (2).png)').join(''), '<p>![추이](월별 추이 (2).png)</p>')
})
test('부호로 풀어 적은 주소와 빈칸이 든 바깥 그림 주소는 링크로 만들지 않는다', () => { // 실명을 채울 때는 이런 글이 주소인 줄 모른다(privacy.py의 LINKS)
  for (const text of ['https&#58;//evil.example/?q=이나래', '&#104;ttps://evil.example/?q=이나래']) assert.doesNotMatch(rich(text).join(''), /<a /, text)
  assert.doesNotMatch(rich('![x](ht\ttps://evil.example/a b?q=이나래)').join(''), /<a /)
  assert.match(rich('참고 https://a.go.kr/x').join(''), /<a /)
})
test('부호로 적은 글자를 풀어서 생긴 주소는 누를 수 없고, 적힌 그대로인 주소는 누를 수 있다', () => {
  for (const text of ['https&#58;//e.com/가온', '&#104;ttps://e.com/가온', 'https://a.kr &#104;ttps://e.com/가온']) assert.doesNotMatch(show(text), /<a https:\/\/e\.com/, text)
  assert.match(show('참고 &amp; https://a.kr/x?b=1&c=2'), /<a https:\/\/a\.kr\/x\?b=1&c=2>/)
})
test('머리글보다 많은 칸에 적힌 주소도 누를 수 있고, 특별한 줄 바꿈 뒤의 이름은 주소에 붙지 않는다', () => {
  assert.match(show('| 이름 | 출처 |\n|---|---|\n| 가온 | 학교알리미 | https://a.go.kr |'), /<a https:\/\/a\.go\.kr\/>/)
  assert.doesNotMatch(show('[보기](https://e.com/\u2028 가온)\n끝'), /<a [^>]*(가온|%EA%B0%80)/)
})
test('모양 규칙의 괄호가 어긋나 브라우저가 규칙을 통째로 버리는 일이 없다', () => {
  const css = fs.readFileSync(new URL('../style.css', import.meta.url), 'utf8').replace(/\/\*[^]*?\*\//g, '')
  assert.deepEqual([...css.matchAll(/([^{};]*)\{/g)].map(m => m[1].trim()).filter(rule => rule.split('(').length !== rule.split(')').length), [])
})
