// 오늘 화면의 수업 셈. 교시 시각을 적어야 지금과 다음 수업을 말하고, 빠진 수업은 세지 않는다.
import test from 'node:test'
import assert from 'node:assert/strict'
import {lessonsAt, bellsOf, nudges} from '../today.mjs'

// 2026-12-21은 월요일이다.
const weeks = [
  {monday: '2026-12-14', known: true, periods: 8, lessons: [{day: 5, period: 8, subject: '정보', class: '2-6'}]}, // 지난주 8교시
  {monday: '2026-12-21', known: true, periods: 7, lessons: [
    {day: 1, period: 1, subject: '정보', class: '2-1'},
    {day: 1, period: 3, subject: '정보', class: '2-3', from: [12, 24, 4]},
    {day: 1, period: 4, subject: '정보', class: '2-5', gone: true},
    {day: 1, period: 6, subject: '정보', class: '2-2'},
    {day: 2, period: 2, subject: '정보', class: '2-4'}]},
  {monday: '2026-12-28', known: false, periods: 7, lessons: []},
  {monday: '2027-01-04', known: true, periods: 7, lessons: [{day: 1, period: 1, subject: '정보', class: '2-1'}]}]
const bells = {starts: ['09:00', '09:55', '10:50', '11:45', '13:30', '14:25', '15:20'], length: 45}
const at = text => new Date(`2026-12-21T${text}:00`)

test('교시 시각이 없거나 오늘 수업의 시각이 비면 지금과 다음 수업을 말하지 않는다', () => {
  assert.equal(lessonsAt(weeks, [], at('09:10')).timed, false)
  assert.equal(lessonsAt(weeks, {starts: bells.starts.slice(0, 5)}, at('09:10')).timed, false) // 오늘 6교시 시각이 없다
})

test('지난주 8교시는 오늘 셈에 끼지 않는다', () => {
  const out = lessonsAt(weeks, bells, at('09:10'))
  assert.equal(out.timed, true); assert.equal(out.now.lesson.class, '2-1')
  assert.equal(out.next.lesson.class, '2-3'); assert.equal(out.next.day, '2026-12-21'); assert.equal(out.next.start, '10:50')
})

test('빠진 수업은 다음 수업이 아니다', () => {
  const out = lessonsAt(weeks, bells, at('11:00'))
  assert.equal(out.now.lesson.class, '2-3'); assert.equal(out.next.lesson.class, '2-2')
})

test('한 교시가 끝나면 쉬는 때다', () => {
  assert.equal(lessonsAt(weeks, bells, at('09:47')).now, null) // 45분 수업
  assert.equal(lessonsAt(weeks, {...bells, length: 50}, at('09:47')).now.lesson.class, '2-1')
})

test('받지 않은 주가 나오면 그 너머의 수업은 다음 수업이 아니다', () => {
  assert.equal(lessonsAt(weeks, bells, at('17:30')).next.day, '2026-12-22')
  assert.equal(lessonsAt(weeks, bells, new Date('2026-12-22T11:00:00')).next, null) // 12월 28일 주를 받지 않았다
  assert.equal(lessonsAt(weeks.filter(w => w.monday !== '2026-12-21'), bells, at('09:10')).next, null) // 이번 주를 받지 않았으면 다음 주를 앞당기지 않는다
})

test('방학처럼 수업이 없어도 시각을 적었으면 시각을 다시 묻지 않는다', () => {
  const out = lessonsAt([{monday: '2026-12-21', known: true, periods: 7, lessons: []}], bells, at('10:00'))
  assert.deepEqual([out.timed, out.next], [true, null])
})

test('예전 꼴의 교시 시각 파일도 읽는다', () => {
  assert.deepEqual(bellsOf(['09:00']), {starts: ['09:00'], length: 50})
})

test('일요일에는 다음 날 월요일의 주를 이번 주로 본다', () => {
  const out = lessonsAt(weeks.slice(1), bells, new Date('2026-12-20T20:00:00')) // 지난주는 받지 않았다
  assert.equal(out.next.day, '2026-12-21'); assert.equal(out.next.lesson.class, '2-1')
})

test('다음 교시가 먼저 시작하면 앞 교시는 거기서 끝난다', () => {
  const out = lessonsAt(weeks, {starts: ['09:00', '09:45', ...bells.starts.slice(2)], length: 50}, at('09:46'))
  assert.equal(out.now, null) // 1교시는 09:45에 끝났고, 2교시는 오늘 수업이 없다
  assert.equal(out.next.lesson.class, '2-3')
  const second = [{...weeks[1], lessons: [{day: 1, period: 1, subject: '정보', class: '2-1'}, {day: 1, period: 2, subject: '정보', class: '2-2'}]}]
  const kept = {starts: ['09:00', '09:45'], length: 50}
  assert.equal(lessonsAt(second, kept, at('09:44')).now.lesson.class, '2-1')
  assert.equal(lessonsAt(second, kept, at('09:45')).now.lesson.class, '2-2') // 끝나는 시각 정각에는 다음 교시다
  // 시각을 잘못 적은 뒤 교시가 앞 교시를 일찍 끝내지 않는다
  assert.equal(lessonsAt(second, {starts: ['09:00', '09:45', '', '09:15'], length: 50}, at('09:20')).now.lesson.class, '2-1')
})

test('메인 대화 위에 권하는 것은 끝내면 사라지고, 다 끝내면 다가온 마감과 행사로 바뀐다', () => {
  const now = new Date('2026-12-23T09:00'), year = {events: [{day: '2026-12-24', name: '내일 행사'}, {day: '2026-12-25', name: '성탄절', note: '공휴일'}, {day: '2026-12-30', name: '졸업식'}, {day: '2027-02-10', name: '먼 행사'}]}
  const duties = [{text: '끝낸 일', due: '2026-12-24', done: 'x'}, {text: '결과 보고', due: '2026-12-28'}, {text: '먼 일', due: '2027-01-20'}]
  assert.deepEqual(nudges({}, [], now), {setup: ['year', 'names', 'soul']})
  assert.deepEqual(nudges({year, lists: [{}], duties}, [], now), {setup: ['soul']})
  const all = {year, lists: [{}], mine: true, duties}, both = {duty: duties[1], event: year.events[2]}
  assert.deepEqual(nudges(all, [], now), both)
  assert.deepEqual(nudges({year, duties}, ['setup'], now), both) // 정해 두지 않아도 닫을 수 있다
  assert.deepEqual(nudges(all, ['2026-12-23'], now), {}); assert.deepEqual(nudges(all, ['2026-12-22'], now), both)
  assert.deepEqual(nudges({lists: [{}], mine: true, year: {events: []}}, [], now), {}) // 권할 것이 없으면 비운다
})
