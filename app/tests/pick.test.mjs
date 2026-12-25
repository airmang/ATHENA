import {test} from 'node:test'
import assert from 'node:assert/strict'
import {callable, calledIn, fits, narrow, tokenAt} from '../pick.mjs'

test('"/"와 "@"는 글머리나 빈칸 뒤에서만 목록을 띄운다', () => {
  const at = text => { const t = tokenAt(text, text.length); return t && t.kind + t.query }
  assert.equal(at('/'), '/'); assert.equal(at('정리해 줘 @현장 체'), '@현장 체'); assert.equal(at('첫 줄\n/세'), '/세')
  for (const text of ['3/4', '3 / 4', '/home/user', 'teacher@school', 'C:/자료', '@ 다음', '@가\n나', '']) assert.equal(at(text), null, text)
  assert.deepEqual(tokenAt('@계획 뒤', 2), {kind: '@', query: '계', start: 0}) // 커서 앞만 본다
})
test('이름은 띄어쓰기를 무시하고, 조합하는 중이나 초성으로도 좁혀진다', () => {
  const trip = {name: '현장체험학습', about: '계획서와 가정통신문 같은 체험학습 서류를 함께 만듭니다.'}
  for (const typed of ['', 'ㅎ', '혀', '현', '현ㅈ', '현자', '현장 체험']) assert.equal(fits(typed, trip), 0, typed)
  assert.equal(fits('체험', trip), 1); assert.equal(fits('ㅊㅎㅎㅅ', trip), 2); assert.equal(fits('ㄳ', {name: '검사 결과'}), 2) // ㄱㅅ을 이어 치면 ㄳ이 된다
  assert.equal(fits('통신문', trip), 3); assert.equal(fits('문', trip), -1); assert.equal(fits('성적', trip), -1)
})
test('가장 잘 맞는 줄을 먼저 짚고, 이름을 다 적고 띄어 쓴 뒤에는 목록을 내지 않는다', () => {
  const groups = [{title: '스킬', rows: [{name: '회의록', about: '시험 이야기'}, {name: '시험지'}]}, {title: '일', rows: [{name: '시험 감독', call: '시험 감독'}]}]
  assert.equal(narrow('시험', groups).best.name, '시험지'); assert.equal(narrow('', groups).best.name, '회의록')
  assert.deepEqual(narrow('없는 말', groups), {groups: [], best: null}); assert.deepEqual(narrow('시험 감독 ', groups).groups, [])
})
const work = (id, title, more) => ({id, title, protect: true, created: '2026-12-03T05:20:00Z', documents: [], messages: [], ...more})
const doc = (name, more) => ({name, versions: [{n: 1, ...more}]})
test('@ 이름은 겹치지 않고, 명단을 채운 문서와 도구, 보호를 끈 일에서 보호를 켠 지난 일은 내지 않는다', () => {
  const here = work('a', '이번 일', {documents: [doc('계획서.hwpx')], messages: [{files: ['계획서.hwpx']}]})
  const works = [here, work('main', '메인'), work('b', '상담'), work('c', '상담', {created: '2026-12-04T05:20:00Z'}), work('d', '체험학습', {protect: false, documents: [doc('명단.hwpx', {localRoster: true}), doc('도구.html'), doc('예산.xlsx')]})]
  const all = callable(here, works, {drafts: [{name: '계획서.hwpx'}], forms: [{name: '지침.pdf', shared: true}, {name: '계획서.hwpx'}], roles: ['검토 담당']})
  const calls = all.map(i => i.call), ids = all.filter(i => i.kind === 'work').map(i => i.work)
  assert.equal(new Set(calls).size, calls.length); assert.deepEqual(ids, ['b', 'c', 'd'])
  assert.deepEqual(calls.slice(0, 3), ['계획서.hwpx', '계획서.hwpx(넣은 자료)', '계획서.hwpx(이번 자료)']); assert.match(calls[3], /^상담\(12월 3일 /)
  assert.deepEqual(calls.slice(5), ['체험학습', '체험학습의 예산.xlsx', '계획서.hwpx(학교 양식)', '지침.pdf', '검토 담당'])
  assert.deepEqual(callable({...here, protect: false}, works).filter(i => i.kind === 'work').map(i => i.work), ['d'])
  // 보호를 끈 일의 글에는 보호를 켠 일의 제목을 적지 않는다
  assert.deepEqual(callable({...here, protect: false, documents: [], messages: []}, [work('e', '김민수 상담', {documents: [doc('기록.hwpx')]})]).map(i => [i.call, i.work]), [['기록.hwpx', 'e']])
  assert.deepEqual(calledIn('@검토 담당 @체험학습의 예산.xlsx를 @체험학습 이랑 봐 줘 a@체험학습', all).map(i => i.call), ['검토 담당', '체험학습의 예산.xlsx', '체험학습'])
  // 고른 이름 바로 앞에 글을 붙여 써도 고른 것이다. 놓치면 그 일이 아는 이름이 가려지지 않는다
  assert.deepEqual(calledIn('지난@체험학습 처럼', all).map(i => i.call), ['체험학습']); assert.deepEqual(calledIn('체험학습 처럼', all), [])
})
