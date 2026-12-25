// 오늘 화면의 수업 셈. 교시 시각을 적어야 지금과 다음 수업을 말하고, 빠진 수업은 세지 않는다.
import test from 'node:test'
import assert from 'node:assert/strict'
import {lessonsAt, bellsOf, dayKey, fillBells, lessonLength, nudges, lessonNote, lacks, wrapUp} from '../today.mjs'
import {lastYear} from '../lastyear.mjs'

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

test('1교시를 적으면 점심 앞까지, 5교시를 적으면 그 뒤를 채우고 교사가 적은 칸은 덮지 않는다', () => {
  const cells = (...list) => Array.from({length: 7}, (_, k) => ({value: list[k] || '', own: Boolean(list[k])}))
  assert.deepEqual(fillBells(cells('08:50'), 50), ['08:50', '09:50', '10:50', '11:50', '', '', '']) // 점심 길이는 학교마다 달라 5교시는 비워 둔다
  assert.deepEqual(fillBells(cells('08:50', '', '', '', '13:30'), 45), ['08:50', '09:45', '10:40', '11:35', '13:30', '14:25', '15:20'])
  assert.deepEqual(fillBells(cells('08:50', '', '11:00'), 50), ['08:50', '09:50', '11:00', '12:00', '', '', ''])
  assert.deepEqual(fillBells([{value: '09:00', own: true}, {value: '09:50', own: false}, {value: '', own: true}, {value: '11:50', own: false}], 50), ['09:00', '10:00', '', '']) // 앱이 채운 칸은 다시 셈하고, 교사가 지운 칸은 비워 둔다
  assert.deepEqual(fillBells(cells(), 50), ['', '', '', '', '', '', '']); assert.deepEqual(fillBells(cells('23:30'), 50), ['23:30', '', '', '', '', '', ''])
})

test('한 교시의 길이는 적어 둔 것, 정해 둔 학교의 학교급, 50분 차례로 고른다', () => {
  assert.equal(lessonLength({starts: ['09:00'], length: 40}, '가나중학교'), 40)
  assert.equal(lessonLength(null, '가나초등학교'), 40); assert.equal(lessonLength(null, '가나중학교'), 45); assert.equal(lessonLength(null, '가나고등학교'), 50); assert.equal(lessonLength(null), 50)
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

const said = [{class: '2-1', subject: '정보', year: 2026, links: [], notes: [{day: '2026-12-14', period: 1, text: '1쪽까지'}, {day: '2026-12-21', period: 1, text: '3쪽까지 함, 다음은 실험'}]}]
test('수업 칸에는 그 시간에 적은 메모가, 다음 같은 반·과목의 첫 칸에는 지난 메모가 보인다', () => {
  const lesson = {class: '2-1', subject: '정보', period: 1}, find = (day, more) => lessonNote(said, weeks, {day, lesson: {...lesson, ...more}})
  assert.deepEqual(find('2026-12-21'), {own: said[0].notes[1], past: said[0].notes[0], first: true})
  assert.deepEqual(find('2027-01-04'), {own: null, past: said[0].notes[1], first: true})
  const twice = [...weeks.slice(0, 2), {monday: '2026-12-28', known: true, periods: 7, lessons: [{day: 2, period: 2, subject: '정보', class: '2-1'}, {day: 4, period: 2, subject: '정보', class: '2-1'}]}]
  assert.equal(lessonNote(said, twice, {day: '2026-12-29', lesson: {...lesson, period: 2}}).first, true)
  assert.equal(lessonNote(said, twice, {day: '2026-12-31', lesson: {...lesson, period: 2}}).first, false) // 그 앞에 한 번 더 있다
  assert.deepEqual(find('2027-01-04', {class: '2-3'}), {own: null, past: null, first: false}) // 다른 반
  assert.equal(find('2027-01-04', {subject: '수학'}).past, null) // 다른 과목
  assert.deepEqual(find('2027-03-02'), {own: null, past: null, first: false}) // 새 학년도의 2-1은 다른 학생들이다
})

test('퇴근 전 정리는 마지막 수업이 끝났거나 4시가 지난 평일에만 보이고, 보일 것이 없으면 보이지 않는다', () => {
  const duties = [{id: 'a', text: '늦은 것', due: '2026-12-18', done: ''}, {id: 'b', text: '오늘 것', due: '2026-12-21', done: ''}, {id: 'c', text: '내일 것', due: '2026-12-22', done: ''}, {id: 'd', text: '먼 것', due: '2026-12-30', done: ''}, {id: 'e', text: '없는 것', due: '', done: ''}, {id: 'f', text: '한 것', due: '', done: at('10:00').toISOString()}]
  const have = {weeks, bells, duties, year: {events: [{day: '2026-12-22', name: '학부모회'}]}}
  assert.equal(wrapUp(have, at('15:09')), null); assert.ok(wrapUp(have, at('15:10'))) // 6교시 14:25부터 45분
  const out = wrapUp(have, at('15:10'))
  assert.deepEqual([out.done.map(d => d.id), out.left.map(d => d.id), out.next.duties.map(d => d.id), out.next.events.map(e => e.name)], [['f'], ['a', 'b'], ['c'], ['학부모회']])
  assert.deepEqual([out.next.day, out.next.word, out.next.lesson.class, out.next.start], ['2026-12-22', '내일', '2-4', '09:55'])
  assert.equal(wrapUp({...have, bells: null}, at('15:59')), null); assert.ok(wrapUp({...have, bells: null}, at('16:00')))
  assert.equal(wrapUp({weeks: [], duties: []}, at('17:00')), null)
  assert.equal(wrapUp(have, new Date('2026-12-26T17:00:00')), null) // 토요일
  const friday = wrapUp({weeks, duties: [{id: 'a', text: '금요일 것', due: '2026-12-25', done: ''}]}, new Date('2026-12-25T17:00:00'))
  assert.deepEqual([friday.next.day, friday.next.word], ['2026-12-28', '월요일']) // 주말은 건너뛴다
  const next = (events, day) => { const {next} = wrapUp({weeks, duties, year: {events}}, new Date(`${day}T17:00:00`)); return [next.day, next.word] }
  assert.deepEqual(next([{day: '2026-12-25', name: '성탄절', off: true}], '2026-12-24'), ['2026-12-28', '월요일']) // 쉬는 날도 건너뛴다
  assert.deepEqual(next(Array.from({length: 9}, (_, n) => ({day: `2026-12-${22 + n}`, name: '방학', off: true})), '2026-12-21'), ['2026-12-31', '다음 등교일'])
})

test('오늘 화면이 권하는 것은 아직 안 이은 것뿐이고, 닫았으면 권하지 않는다', () => {
  assert.deepEqual(lacks({}), ['clock', 'year', 'names', 'term'])
  assert.deepEqual(lacks({ready: true, year: {}, rosters: 1, duties: []}), ['term'])
  assert.deepEqual(lacks({}, ['setup']), [])
})

const past = (id, created, documents = [], more = {}) => ({id, title: `일 ${id}`, state: 'done', created, updated: '2026-12-20T00:00:00', documents, messages: [], ...more})
const paper = (name, ...ats) => ({name, versions: ats.map((at, k) => ({n: k + 1, at}))})
test('작년 이맘때: 고친 날(updated)이 아니라 맡긴 날과 문서 버전의 날로 앞뒤 2주를 고른다', () => {
  const works = [
    past('main', '2025-12-24T10:00:00'),
    past('가', '2025-12-10T10:00:00', [paper('종업식 계획.hwpx', '2025-12-10T11:00:00', '2025-12-22T11:00:00', '2026-12-20T11:00:00'), paper('순서표.html', '2025-12-23T11:00:00')]),
    past('나', '2025-03-05T10:00:00', [paper('성적.xlsx', '2025-12-30T10:00:00'), paper('진도표.xlsx', '2025-04-01T10:00:00')]), // 봄에 열어 겨울에도 쓴 일
    past('다', '2025-12-24T10:00:00'), past('라', '2025-12-01T10:00:00'), past('마', '2026-12-20T10:00:00'),
    past('예약', '2025-12-24T10:00:00', [], {timed: 's1'}), past('실패', '2025-12-24T10:00:00', [], {state: 'failed'})]
  const duties = [{id: 'd1', text: '생활기록부 마감', due: '2025-12-28', done: '2025-12-20T00:00:00'}, {id: 'd2', text: '못 끝낸 일', due: '2025-12-26', done: ''}]
  const rows = lastYear({works, duties}, new Date('2026-12-24T09:00:00'))
  assert.deepEqual(rows.map(r => [r.kind, r.name, r.id]), [['맡긴 일', '일 다', '다'], ['문서', '종업식 계획.hwpx', '가'], ['끝낸 맡은 일', '생활기록부 마감', 'd1'], ['문서', '성적.xlsx', '나']])
  assert.deepEqual(rows.map(r => Boolean(r.again)), [false, true, false, true])
  assert.equal(rows[1].about, '일 가'); assert.equal(dayKey(rows[1].at), '2025-12-22')
})
test('작년 이맘때: 지난 학년도의 것만 보이고 없으면 비어 있다', () => {
  const works = [past('가', '2025-02-25T10:00:00'), past('나', '2025-03-04T10:00:00')]
  assert.deepEqual(lastYear({works}, new Date('2026-03-05T09:00:00')).map(r => r.id), ['나']) // 2월은 두 학년도 전이다
  assert.deepEqual(lastYear({works}, new Date('2026-02-26T09:00:00')).map(r => r.id), ['가']) // 3월은 올해 학년도다
  assert.deepEqual(lastYear({works: [past('가', '2026-10-01T10:00:00')], duties: []}, new Date('2026-12-24T09:00:00')), [])
})
test('작년 이맘때: 명단으로 채운 문서는 AI에 보낼 수 없어 다시 만들기를 내지 않는다', () => {
  const doc = paper('안내장.hwpx', '2025-12-23T10:00:00'); doc.versions[0].localRoster = true
  assert.equal(lastYear({works: [past('가', '2025-12-23T10:00:00', [doc])]}, new Date('2026-12-24T09:00:00'))[0].again, false)
})
test('작년 이맘때: 줄의 날짜와 같은 판을 가리키고, 지금 최신 판이면 번호를 두지 않는다', () => {
  const works = [past('가', '2025-12-10T10:00:00', [paper('계획.hwpx', '2025-12-10T11:00:00', '2025-12-22T11:00:00', '2026-12-20T11:00:00')]), past('나', '2025-12-10T10:00:00', [paper('표.xlsx', '2025-12-23T11:00:00')])]
  const n = () => Object.fromEntries(lastYear({works}, new Date('2026-12-24T09:00:00')).map(r => [r.id, r.n]))
  assert.deepEqual(n(), {가: 2, 나: null})
  works[1].documents[0].pending = {n: 2}; assert.deepEqual(n(), {가: 2, 나: 1}) // 번호가 없으면 기다리는 판이 열린다
})
test('작년 이맘때: 앞뒤 2주의 끝은 하루 안에서 달라지지 않는다', () => {
  const works = [past('앞', '2025-12-10T00:10:00'), past('뒤', '2026-01-07T23:50:00'), past('밖', '2025-12-09T23:50:00'), past('밖2', '2026-01-08T00:10:00')]
  for (const time of ['00:01', '12:00', '23:59']) assert.deepEqual(lastYear({works}, new Date(`2026-12-24T${time}:00`)).map(r => r.id).sort(), ['뒤', '앞'], time)
})
test('작년 이맘때: 세특 문서에는 다시 만들기를 내지 않는다', () => {
  const doc = paper('기록.xlsx', '2025-12-23T10:00:00', '2026-03-10T10:00:00'); doc.versions[1].setuk = true
  assert.equal(lastYear({works: [past('가', '2025-12-23T10:00:00', [doc])]}, new Date('2026-12-24T09:00:00'))[0].again, false)
})
test('작년 이맘때: 문서가 많은 일이 있어도 일마다 하나씩 먼저 보인다', () => {
  const works = [past('가', '2025-12-24T10:00:00', [1, 2, 3, 4, 5].map(k => paper(`${k}.hwpx`, '2025-12-24T10:00:00'))), past('나', '2025-12-20T10:00:00'), past('다', '2025-12-28T10:00:00')]
  const rows = lastYear({works}, new Date('2026-12-24T09:00:00'))
  assert.deepEqual(rows.slice(0, 3).map(r => r.id).sort(), ['가', '나', '다']); assert.equal(rows.length, 7)
})
test('작년 이맘때: 같은 날의 것이 전날 저녁의 것보다 먼저다', () => {
  const works = [past('전날', '2025-12-23T18:00:00'), past('같은 날', '2025-12-24T18:00:00')]
  assert.deepEqual(lastYear({works}, new Date('2026-12-24T09:00:00')).map(r => r.id), ['같은 날', '전날'])
})
