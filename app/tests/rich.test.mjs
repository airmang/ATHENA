import {test} from 'node:test'
import assert from 'node:assert/strict'
import {rich} from '../rich.mjs'

// 화면 없이 보려고 요소를 작은 글로 적는다
class Node { constructor(tag) { this.tag = tag; this.kids = [] } set textContent(text) { this.kids = text ? [text] : [] } append(...kids) { this.kids.push(...kids) }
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
  assert.equal(show('**"진로 체험"**을 **(필수)**로'), '<p><b>"진로 체험"</b>을 <b>(필수)</b>로</p>')
})
test('출처는 이름으로, 맨 주소는 짧게 보이고 온전한 주소로 간다', () => {
  assert.equal(show('([기재요령](https://a.go.kr/x.do?id=1&utm_source=openai))'), '<p>(<a https://a.go.kr/x.do?id=1&utm_source=openai>기재요령</a>)</p>')
  assert.equal(show('https://a.go.kr/x.do?id=1&b=2 를 보세요.'), '<p><a https://a.go.kr/x.do?id=1&b=2>a.go.kr/x.do</a> 를 보세요.</p>')
  assert.match(show('[a.go.kr](https://evil.example/a)'), /<a https:\/\/evil\.example\/a>evil\.example\/a<\/a>/)
  assert.match(show('[a.go.kr](https://nota.go.kr/x)'), />nota\.go\.kr\/x</); assert.match(show('[go.kr](https://www.go.kr/x)'), />go\.kr</)
  assert.equal(words('[열기](javascript:alert(1)) [파일](file:///c:/a)'), '[열기](javascript:alert(1)) [파일](file:///c:/a)')
})
test('마크다운으로 읽으면 뜻이 바뀌는 학교 글은 쓴 그대로 둔다', () => {
  for (const text of ['1~2명, 3~4명', '5*3*2=30', '금액 = 5,000원*20명*왕복', '단가*인원*일수', '[학생1]: 결석 3일', '[학생1](2학년)과 [학생이름2]', '방학식\n==\n끝', '<b>굵게</b> <학생>', '    가. 들여 쓴 줄', '파일_이름_표.hwpx', '※ 1인당 3,000원 * 24명'])
    assert.equal(words(text).trim(), text.trim(), text)
  assert.equal(words('12. 23.(수) 방학식\n12. 24.(목) 졸업식\n12. 28.(월) 연수'), '12.23.(수) 방학식12.24.(목) 졸업식12.28.(월) 연수')
  assert.equal(words('2026. 12. 23.(수)'), '2026.12.23.(수)')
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
})
test('쓰는 중이라 덜 온 글도 그린다', () => {
  for (const text of ['', '**굵', '| 이름 |', '| 이름 |\n|--', '```기안문\n1. 관련', '[출처](https://a.go', '- ', '1.']) assert.doesNotThrow(() => rich(text), text)
})
test('부호로 적은 글자를 풀어서 생긴 주소는 누를 수 없고, 적힌 그대로인 주소는 누를 수 있다', () => {
  for (const text of ['https&#58;//e.com/가온', '&#104;ttps://e.com/가온', 'https://a.kr &#104;ttps://e.com/가온']) assert.doesNotMatch(show(text), /<a https:\/\/e\.com/, text)
  assert.match(show('참고 &amp; https://a.kr/x?b=1&c=2'), /<a https:\/\/a\.kr\/x\?b=1&c=2>/)
})
test('머리글보다 많은 칸에 적힌 주소도 누를 수 있고, 특별한 줄 바꿈 뒤의 이름은 주소에 붙지 않는다', () => {
  assert.match(show('| 이름 | 출처 |\n|---|---|\n| 가온 | 학교알리미 | https://a.go.kr |'), /<a https:\/\/a\.go\.kr\/>/)
  assert.doesNotMatch(show('[보기](https://e.com/\u2028 가온)\n끝'), /<a [^>]*(가온|%EA%B0%80)/)
})
