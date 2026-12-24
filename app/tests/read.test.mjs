// 끝난 뒤 안 본 일. 아테나의 답과 실패 알림만 세고, 하는 중인 일과 처음 켜기 전에 끝난 일은 새것이 아니다.
import test from 'node:test'
import assert from 'node:assert/strict'
import {find} from '../pages.mjs'
import {answeredAt, unread, markRead} from '../read.mjs'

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
