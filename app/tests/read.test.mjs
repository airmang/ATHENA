// 끝난 뒤 안 본 일. 아테나의 답과 실패 알림만 세고, 하는 중인 일과 처음 켜기 전에 끝난 일은 새것이 아니다.
import test from 'node:test'
import assert from 'node:assert/strict'
import {find} from '../pages.mjs'
import {answeredAt, unread, markRead} from '../read.mjs'
import {findIn, wordsOf, excerpt} from '../find.mjs'

const since = '2026-12-21T00:00:00.000Z'
const work = (id, messages, state = 'done') => ({id, state, messages})
const said = (who, at, more = {}) => ({who, at, text: '', ...more})

test('선생님이 한 말, 멈춘 알림, 메인 대화에 온 다른 일의 보고는 세지 않는다', () => {
  const w = work('a', [said('agent', '2026-12-21T01:00:00.000Z'), said('teacher', '2026-12-21T02:00:00.000Z'), said('app', '2026-12-21T03:00:00.000Z')])
  assert.equal(answeredAt(w), '2026-12-21T01:00:00.000Z')
  assert.equal(answeredAt(work('b', [said('app', '2026-12-21T03:00:00.000Z', {fail: {}})])), '2026-12-21T03:00:00.000Z')
  assert.equal(answeredAt(work('c', [said('work', '2026-12-21T04:00:00.000Z')])), '')
})

test('본 뒤에 새 답이 오면 새것이고, 하는 중이면 아직 아니다', () => {
  const w = work('a', [said('agent', '2026-12-21T05:00:00.000Z')])
  assert.equal(unread(w, {}, since), true)
  assert.equal(unread(w, {a: '2026-12-21T05:00:00.000Z'}, since), false)
  assert.equal(unread({...w, state: 'working'}, {}, since), false)
  assert.equal(unread(work('b', [said('agent', '2026-12-20T05:00:00.000Z')]), {}, since), false) // 처음 센 때보다 앞
  assert.equal(unread(work('c', [said('teacher', '2026-12-21T05:00:00.000Z')]), {}, since), false)
})

test('본 것으로 적고, 지운 일의 표시는 버린다', () => {
  const w = work('a', [said('agent', '2026-12-21T05:00:00.000Z')])
  assert.deepEqual(markRead(w, {gone: 'x'}, ['a']), {a: '2026-12-21T05:00:00.000Z'})
  assert.equal(markRead(w, {a: '2026-12-21T05:00:00.000Z'}, ['a']), null)
  assert.equal(markRead(work('b', []), {}, ['b']), null)
})

test('쪽 번호로 찾을 때 같은 번호가 여럿이면 종이에 찍힌 쪽으로 간다', () => {
  const page = (number, shown = true) => ({number, shown}), pages = [page(1, false), page(2, false), page(1), page(2), page(90)]
  assert.equal(find(pages, 1), 2); assert.equal(find(pages, 90), 4); assert.equal(find(pages, 3), -1)
  assert.equal(find([page(1, false), page(2, false)], 2), 1)
})

test('지난 대화 찾기: 띄어쓰기가 달라도 찾고, 낱말이 함께 있는 대목을 굵게 할 곳과 함께 자른다', () => {
  const said = [{text: '버스 견적 줘'}, {text: '업체 셋을 견줬습니다. 그래서 이번에도 작년처럼 **버스 업체**는 한빛관광입니다.'}, {text: '네'}]
  const {all, hits} = findIn('견적', said, wordsOf('버스업체 한빛 관광'))
  assert.equal(all, 3); assert.deepEqual(hits, [{n: 1, found: ['버스업체', '한빛', '관광']}])
  assert.equal(findIn('', [{text: '회사 과장'}], ['사과']).all, 0) // 두 글자는 띄어 쓴 데 걸쳐 맞추지 않는다
  assert.deepEqual(excerpt('업체는 **한빛**관광이다', ['한빛관광']), [['업체는 ', false], ['한빛관광', true], ['이다', false]]) // 꾸밈 표시에 걸친 말
  assert.equal(findIn('', [{text: '(주)가온+'}], wordsOf('(주)가온+')).all, 1)
  assert.deepEqual(excerpt(said[1].text, ['버스', '업체'], 7, 20), [['…작년처럼 ', false], ['버스', true], [' ', false], ['업체', true], ['는 한빛관광입니다.', false]])
})
