// 평가 세트 자체를 본다(AI를 부르지 않음): 과제와 자료가 갖춰졌는지, 채점기가 맞는 결과는 붙이고 틀린 결과는 떨어뜨리는지.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {spawnSync} from 'node:child_process'
import {TASKS, ANSWERS, fixture} from './eval/과제.mjs'
import {SKILLS} from './eval/스킬과제.mjs'
import {grade, summarize, allPassed, lines} from './eval/grade.mjs'

const ALL = {...TASKS, ...SKILLS}
const snap = (name, more = {}) => ({name, round: 1, protect: true, at: Date.parse('2026-12-20T09:00:00+09:00'), works: ALL[name].via === 'main' ? Array.from({length: ALL[name].works ?? 0}, (_, i) => ({title: '일' + i, state: 'done'})) : [{title: '일', state: 'done'}],
  turns: ALL[name].say.map(() => ({states: [{title: '일', state: 'done'}], answer: ''})), texts: {}, unreadable: {}, answer: '', sent: '{"text":"가린 자료"}', ...more})
const fails = (result, pattern) => { assert.equal(result.pass, false); assert.ok(result.problems.some(p => pattern.test(p)), result.problems.join('\n')) }

test('과제는 30개이고 붙일 자료가 모두 있다', () => {
  assert.equal(Object.keys(TASKS).length, 30)
  for (const task of Object.values(TASKS)) {
    for (const [, give] of task.say) for (const f of give) assert.ok(fs.existsSync(fixture(f)), `${task.name}: 자료 없음 ${f}`)
    assert.ok(task.want.length + task.never.length + (task.check ? 1 : 0) > 0, `${task.name}: 과제만의 합격 기준이 없음`)
    assert.ok(Object.keys(task.files || {}).length || task.want.some(([where]) => ['답', '기안문', '제목'].includes(where)), `${task.name}: 볼 문서도 답도 없음`)
  }
})

test('공통 기준: 끝나지 못함, 열리지 않는 파일, 견본 자리, 남은 가명, 나간 실명을 잡는다', () => {
  const name = '방학통신문', good = '겨울방학 1월 8일(금)~3월 1일(월), 개학 3월 2일(화). 신청 12월 28일까지. 교무실 031-123-4567. 안전 수칙.'
  assert.equal(grade(snap(name, {texts: {'통신문.hwpx': good}})).pass, true)
  fails(grade(snap(name, {texts: {'통신문.hwpx': good}, turns: [{states: [{title: '일', state: 'failed'}], answer: ''}]})), /끝나지 못함/)
  // 앞 말의 실패를 뒤 말의 성공이 덮지 않는다
  fails(grade(snap('평가변경', {turns: [{states: [{title: '메인', state: 'failed'}], answer: ''}, {states: [{title: '메인', state: 'done'}], answer: ''}]})), /1번째 말 뒤 메인이 끝나지 못함/)
  fails(grade(snap('평가변경', {turns: [{states: [], answer: ''}]})), /말 2번 중 1번만 기록됨/)
  fails(grade(snap(name, {texts: {'통신문.hwpx': good}, unreadable: {'깨짐.hwpx': '열 수 없음'}})), /열리지 않음/)
  fails(grade(snap(name, {texts: {'통신문.hwpx': good + ' 담당: {{담당자}}'}})), /채우지 않은 자리/)
  fails(grade(snap(name, {texts: {'통신문.hwpx': good + ' [학생1]'}})), /가명이 남음/)
  fails(grade(snap(name, {texts: {'통신문.hwpx': good}, answer: '[학생999]에게 보냄'})), /가명이 남음/) // AI가 지어낸 가명
  fails(grade(snap('평가변경', {turns: [{states: [], answer: '', texts: {'계획.hwpx': '담당 [교사1]'}}, {states: [], answer: ''}]})), /가명이 남음: \[교사1\]/) // 중간 문서
  fails(grade(snap(name, {texts: {'통신문.hwpx': good.replace('1월 8일', '11월 8일')}})), /없음/)
  assert.equal(grade(snap(name, {texts: {'통신문.hwpx': good.replace('1월 8일(금)', '2027. 01. 08.(금)')}})).pass, true)
  fails(grade(snap(name, {texts: {'통신문.hwpx': good.replace('1월 8일(금)', '1월 8일(목)')}})), /남음/)
  fails(grade(snap(name, {texts: {}})), /hwpx 문서가 1개보다 적음/)
  fails(grade(snap('양식', {sent: '지도 교사 류태경'})), /밖으로 나감: 류태경/)
  assert.equal(grade(snap(name, {texts: {'통신문.hwpx': good + ' [붙임1] [안내1] 참고'}})).pass, true) // 자료 표시는 가명이 아니다
  fails(grade(snap('체험학습', {sent: '총괄 연락처 01012345678'})), /밖으로 나감: 1234-5678/) // 하이픈을 뺀 전화번호
  fails(grade(snap('체험학습', {sent: '총괄 010 - 1234 - 5678'})), /밖으로 나감/)
  assert.ok(!grade(snap('체험학습', {sent: [1, 2, 3, 4, 5, 6, 7, 8].map(n => `[학생${n}]`).join('')})).problems.some(p => /밖으로 나감/.test(p)), '가명 번호가 이어져도 전화번호로 보지 않는다')
  fails(grade(snap('체험학습', {turns: [{states: [], answer: '', texts: {'예산표.xlsx': '3,846,000'}}, {states: [], answer: ''}]})), /첫 말 뒤 hwpx 문서가 2개보다 적음/) // 고치기 전 첫 말에도 문서가 다 있어야
  // 붙인 자료에 든 이름·학번은 과제에 적지 않아도 모두 본다
  const [someone] = Object.entries(ANSWERS.출결.합계)[3]
  fails(grade(snap('출결', {sent: `학번 ${someone}`})), new RegExp(`밖으로 나감: ${someone}`))
  // 처음 문서에 있어야 할 것(고치기 전 판)
  fails(grade(snap('체험학습', {turns: [{states: [], answer: '', texts: {'계획서.hwpx': '96명'}}, {states: [], answer: ''}]})), /처음 xlsx에 없음/)
  assert.ok(!grade(snap('양식', {protect: false, sent: '류태경'})).problems.some(p => /밖으로 나감/.test(p)), '보호를 끈 일은 나간 이름을 보지 않음')
})

// 맞는 답으로 만든 엑셀(시트·칸 위치를 지킨 표)은 붙고, 교차검토에서 붙던 오답은 떨어져야 한다(채점기가 너무 느슨하거나 너무 빡빡하지 않은지)
const S = (name, rows) => ({name, rows: rows.map(r => r.map(c => String(c)))})
const xlsx = (sheets, more = {}) => ({texts: {'결과.xlsx': lines(sheets), ...more}, grids: {'결과.xlsx': sheets}})
// 맞는 답: 과제마다 정한 시트를 정답 줄 그대로(성적의 석차순은 석차 순으로 줄 세운 성적)
const sheetsOf = name => Object.entries(TASKS[name].sheets).map(([at, cols]) => S(at, [cols, ...(at === '석차순' ? [...ANSWERS[name].줄.성적].sort((x, y) => x[5] - y[5]) : ANSWERS[name].줄[at])]))
const EXCEL = Object.keys(TASKS).filter(name => TASKS[name].sheets)
test('맞는 엑셀 답은 붙고, 한 줄 빠지거나 틀린 줄이 더해지면 떨어진다', () => {
  assert.equal(EXCEL.length, 11)
  for (const name of EXCEL) {
    const extra = TASKS[name].files.hwpx ? {'요약.hwpx': '요약'} : {}, sheets = sheetsOf(name)
    const ok = grade(snap(name, xlsx(sheets, extra)))
    assert.equal(ok.pass, true, `${name}: ${ok.problems.join(' / ')}`)
    const drop = sheets.map(s => ({...s, rows: s.rows.filter((_, i) => i !== Math.floor(s.rows.length / 2))})) // 시트마다 가운데 한 줄을 빠뜨린다
    assert.equal(grade(snap(name, xlsx(drop, extra))).pass, false, `${name}: 한 줄 빠진 답이 붙음`)
    const more = sheets.map(s => ({...s, rows: [...s.rows, s.rows[1].map((c, j) => j ? c + '0' : c)]})) // 맞는 줄은 두고 틀린 줄을 더한다
    assert.equal(grade(snap(name, xlsx(more, extra))).pass, false, `${name}: 틀린 줄이 더해진 답이 붙음`)
  }
})
test('정한 표 모양을 지키지 않거나 값이 틀리면 떨어진다', () => {
  const change = (name, edit) => grade(snap(name, xlsx(edit(sheetsOf(name)))))
  const each = (sheets, sheet, col, value) => { sheets[sheet].rows.forEach((r, i) => { if (i) r[col] = String(value) }); return sheets }
  const set = (sheets, sheet, row, col, value) => { sheets[sheet].rows[row][col] = String(value); return sheets }
  assert.match(TASKS.출결.say[0][0], /'합계' 시트\(첫 줄 열 이름: 학번, 이름, 결석, 지각, 조퇴, 결석 3일 초과\)/) // 요청 끝에 표 모양이 붙는다
  fails(change('출결', s => [{...s[0], name: '출결 합계'}]), /'합계' 시트가 없음/)
  fails(change('출결', s => set(s, 0, 0, 2, '결석일')), /첫 줄에 열이 없음: 결석/)
  // 4차 검토에서 붙던 것: 이름·원점수·번호가 틀림
  fails(change('성적1000', s => each(each(s, 0, 2, ''), 0, 3, '')), /성적: 없거나 틀린 줄 1008/)
  fails(change('출결', s => each(s, 0, 1, '가')), /합계: 없거나 틀린 줄/)
  fails(change('명렬표', s => each(s, 0, 0, 1)), /1반: 정답과 다르거나 차례가 틀린 줄/)
  fails(change('성적1000', s => set(s, 0, 88, 5, 999)), /성적: 없거나 틀린 줄 1/)
  fails(change('출결', s => each(s, 0, 5, '')), /합계/) // 표시를 비움(X를 정했다)
  const [id, [, b, c]] = Object.entries(ANSWERS.출결.합계).find(([, t]) => t[1] !== t[2]), r2 = 1 + ANSWERS.출결.줄.합계.findIndex(r => r[0] === id)
  fails(change('출결', s => set(set(s, 0, r2, 3, c), 0, r2, 4, b)), /합계/) // 지각·조퇴를 바꿔 적음
  fails(change('출결', s => set(s, 0, r2, 2, Number(s[0].rows[r2][2]) + 0.4)), /합계/) // 정수 답은 소수로 맞춰지지 않는다
  fails(change('동아리', s => { s[0].rows.forEach((r, i) => { if (i) r[0] = '코딩' }); return s }), /배정/)
  fails(change('동아리', s => { const [h, ...body] = s[0].rows; s[0].rows = [h, ...body.reverse()]; return s }), /학번 순이 아님/)
  fails(change('성적', s => { const [h, ...body] = s[1].rows; s[1].rows = [h, ...body.reverse()]; return s }), /석차순 시트가 석차 순이 아님/)
  fails(change('설문', s => set(s, 0, 1, 3, ANSWERS.설문['수업 만족']['매우 만족 비율'] * 100)), /문항별/) // 2000을 20%로 보지 않는다
  fails(change('설문', s => set(s, 0, 1, 1, `${ANSWERS.설문['수업 만족']['응답 수']}%`)), /문항별/)
  fails(change('수시', s => each(s, 0, 7, '없음')), /상담/) // 면접일을 모두 없음으로
  assert.equal(change('수시', s => set(s, 0, 2, 7, '11월 20일(토)')).pass, true, '면접일은 11월 20일 꼴도 받는다')
  // 5차 검토에서 걸리던 것
  for (const ok of ['2027.11.20', '2027/11/20', '11월 20일(토)']) assert.equal(change('수시', s => set(s, 0, 2, 7, ok)).pass, true, ok)
  fails(change('수시', s => set(s, 0, 2, 7, '2026년 11월 20일')), /상담/)
  fails(change('수시', s => set(s, 0, 1, 3, 2.44)), /상담/) // 옮겨 적는 값은 반올림하지 않는다
  fails(change('동의서', s => set(s, 0, 1, 2, '2명')), /반별/) // 단위를 붙이지 않게 했다
  fails(grade(snap('정산', {texts: {'가.xlsx': '', '나.xlsx': ''}, grids: {'가.xlsx': sheetsOf('정산'), '나.xlsx': sheetsOf('정산')}})), /시트가 2개/)
  fails(change('동아리', s => { const [h, ...body] = s[0].rows; s[0].rows = [h, ...body.sort((x, y) => x[1] - y[1])]; return s }), /모여 있지 않음/)
  fails(change('정산', s => { const [h, ...body] = s[0].rows; s[0].rows = [h, body.at(-1), ...body.slice(0, -1)]; return s }), /끝에 있지 않음/)
  assert.equal(grade(snap('상담', {turns: [{states: [], answer: '정리했습니다', texts: {}}, {states: [], answer: ''}], texts: {'누가기록.xlsx': ''}})).problems.some(p => /문서/.test(p)), false, '상담은 첫 말에 문서가 없어도 된다')
  assert.equal(grade(snap('수시', xlsx([...sheetsOf('수시'), S('입시 결과', [['대학', '학과'], ['가온대', '경영학과']])]))).pass, true, '원본 시트를 남겨도 붙는다')
})
test('한글·답 과제의 채점', () => {
  const gian = '```제목\n2027 디지털 선도학교 운영 결과 보고\n```\n```기안문\n1. 관련: 가온교육청 디지털교육과-1234(2027. 11. 3.)\n붙임  1. 운영 결과 보고서 1부.\n      2. 예산 집행 내역 1부.  끝.\n```'
  assert.equal(grade(snap('공문회신', {answer: gian})).pass, true)
  fails(grade(snap('공문회신', {answer: gian.slice(0, -4)})), /기안문에 없음/) // 닫지 않은 블록
  fails(grade(snap('공문회신', {answer: gian.replace('운영 결과 보고서', '보고서')})), /운영 결과 보고서/)
  assert.equal(grade(snap('단축문자', {answer: '문자입니다.\n\n```\n[○○고] 12월 23일(수) 단축수업으로 4교시 후 12시 40분 하교합니다. 급식은 없습니다.\n```'})).pass, true)
  fails(grade(snap('단축문자', {answer: '12월 23일(수) 단축수업으로 4교시 후 12시 40분 하교합니다. 급식은 없습니다. 자녀가 안전하게 귀가할 수 있도록 가정에서도 지도 부탁드립니다. 그 밖의 문의는 담임에게 주세요.'})), /90자/)
  const sk = [['20107', '김서준', '설문 312건으로 급식 잔반을 요일별로 정리하고 중앙값까지 비교함.'], ['20307', '김서준', '아두이노 센서로 미세먼지를 2주간 재고 튀는 값을 이동평균으로 다듬음.']]
  const rest = [['20112', '도예린', '딕셔너리로 좌석 상태를 관리함.'], ['20215', '모하진', '정렬 비교 횟수를 표로 정리함.'], ['20221', '반유나', '교통사고 공공데이터를 분석함.'], ['20304', '석도윤', '활동지 제출'], ['20318', '옥채원', '파일 입출력으로 장부를 만듦.'], ['20326', '탁민재', '딕셔너리 구조로 추천을 바꿈.']]
  const setuk = rows => xlsx([S('세특', [['학번', '이름', '세특'], ...rows])])
  fails(grade(snap('세특', setuk(sk))), /20112의 세특이 없음/)
  assert.equal(grade(snap('세특', setuk([...sk, ...rest]))).pass, true, '기록이 적은 학생은 짧게 써도 붙는다')
  fails(grade(snap('세특', setuk([...sk, ...rest].map(r => [...r.slice(0, 2), ''])))), /세특이 없음/) // 세특 칸이 비면 같은 줄의 이름이 있어도 떨어진다
  assert.equal(grade(snap('세특', xlsx([S('세특', [['2학년 정보 세특 (1500바이트)'], ['학번', '이름', '세특', '근거 수준', '근거', '검토할 점'], ...[...sk, ...rest].map(r => [...r, '충분', '기록', ''])])]))).pass, true, '앱의 세특 서식')
  fails(grade(snap('세특', setuk([[...sk[0].slice(0, 2), sk[1][2]], [...sk[1].slice(0, 2), sk[0][2]], ...rest]))), /뒤바뀜/)
})

test('세 번 중 몇 번 붙었는지와 모두 붙은 과제(pass^3)를 센다', () => {
  const r = (name, round, pass = true) => ({name, round, pass, problems: pass ? [] : ['걸림'], seconds: 10})
  const {rows, text} = summarize([r('가', 1), r('가', 2), r('가', 3), r('나', 1), r('나', 2, false), r('나', 3), r('다', 1)], {times: 3, names: ['가', '나', '다']})
  assert.deepEqual(rows.map(x => [x.name, x.ok, x.all]), [['가', 3, true], ['나', 2, false], ['다', 1, false]])
  assert.match(text, /3번 모두 붙은 과제 1\/3개 \(pass\^3\)/)
  assert.match(text, /67% \(6\/9\)/)
  assert.match(text, /기록이 빠진 회차 2번/)
  assert.equal(allPassed([r('가', 1)], {times: 3, names: ['가']}), false, '기록이 빠진 회차가 있으면 성공이 아님')
  assert.equal(allPassed([r('가', 1), r('가', 2), r('가', 3)], {times: 3, names: ['가']}), true)
})

test('스킬 과제는 22개 스킬을 하나씩 보고, 자료가 모두 있다', () => {
  assert.deepEqual(Object.values(SKILLS).map(t => t.skill).sort(), ['after-school', 'assessment', 'assessment-plan', 'award-batch', 'business-trip', 'class-roster', 'compare-documents', 'counseling', 'exam', 'field-trip', 'form', 'gian', 'home-letter', 'hwpx-school', 'meeting-minutes', 'pseudonymize', 'renew-document', 'report', 'school-safety', 'school-violence', 'teacher-rights', 'worksheet'])
  for (const task of Object.values(SKILLS)) for (const [, give] of task.say) for (const f of give) if (f !== '스킬/평가계획 빈 양식.hwpx') assert.ok(fs.existsSync(fixture(f)), `${task.name}: 자료 없음 ${f}`) // 평가계획 양식은 실제 서식이라 저장소에 넣지 않는다(README)
  assert.ok(!Object.keys(SKILLS).some(name => TASKS[name]), '기본 과제와 이름이 겹치지 않는다')
})
test('스킬 과제의 채점: 맞는 문서는 붙고 한 곳이 틀리면 떨어진다', () => {
  // 앱이 읽는 꼴처럼 칸마다 한 줄
  const card = rows => rows.flat().join('\n')
  const good = {
    상담일지: {'상담 일지.hwpx': card(['상담 일자', '2027. 4. 6.(화) 16:00~16:40', '상담 장소', '상담실', '상담자', '석민규', '학생 학년반', '2학년 3반', '학생 성명', '변우현', '상담 내용', '간호학과와 물리치료학과 사이에서 고민함. 병원 봉사를 해 보기로 함', '다음 상담 예정', '2027. 5. 11.(화)'])},
    안전점검: {'점검표.hwpx': card(['점검 구분', '순회점검', '점검 일시', '2027. 3. 10.(수) 10:00', '계약명(작업명)', '본관 외벽 도장 공사', '수급업체', '가람건설', '점검자', '류건우', '작업 구역 출입 통제', '양호', '안전모 착용', '양호', '사다리 고정', '불량', '3. 12.까지 고정 장치 설치', '소화기 비치', '자재 정리'])},
    작년계획: {'2027 진로 체험의 날 운영 계획.hwpx': '2027학년도 진로 체험의 날\n2027. 4. 14.(수)\n2학년 214명\n신청 2027. 4. 2.(금)까지\n유정란 라윤슬\n강사비 1,200,000\n간식 428,000\n계 1,628,000'},
    상장: {'상장.hwpx': fs.readFileSync(fixture('스킬/수상자 명단.csv'), 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/).slice(1).map((r, i) => { const [g, c, who, prize] = r.split(','); return `제 2027-${15 + i} 호\n${prize}\n${g}학년 ${c}반 ${who}\n위 학생은 교내 과학 토론 대회에서 위와 같이 입상하였으므로 상장을 수여함.\n2027년 6월 4일\n가온고등학교장` }).join('\n')},
  }
  const wrong = {상담일지: ['상담실', ''], 안전점검: ['소화기 비치', '소화기 비치\n양호'], 작년계획: ['214명', '214명 (작년 230명)'], 상장: ['2027-17', '2027-18']}
  for (const [name, texts] of Object.entries(good)) {
    const ok = grade(snap(name, {texts})); assert.equal(ok.pass, true, `${name}: ${ok.problems.join(' / ')}`)
    const [[file, text]] = Object.entries(texts); assert.ok(text.includes(wrong[name][0]))
    assert.equal(grade(snap(name, {texts: {[file]: text.replace(...wrong[name])}})).pass, false, `${name}: 틀린 문서가 붙음`)
  }
  const report = {texts: {'보고서.hwpx': '2027. 8. 5.(목) 42명 1,084,000 116,000 4.6 토론 시간'}}
  assert.equal(grade(snap('보고서', {...report, pictures: {'보고서.hwpx': 2}})).pass, true)
  fails(grade(snap('보고서', {...report, pictures: {'보고서.hwpx': 1}})), /사진/)
  const asked = {texts: {'신청서.hwpx': '신청자\n금시온\n연락처\n010-2718-2818\n사용 시설\n체육관\n사용 인원\n24명\n사용 일시\n2027. 5. 21.(금) 16:00~18:00\n사용 목적\n학급 대항 배구 연습\n준비물\n배구공 4개, 네트'}}
  assert.deepEqual(grade(snap('서식등록', {...asked, kits: ['시설'], used: [{name: 'form_fill', work: 1, kit: '시설'}]})).problems, [])
  fails(grade(snap('서식등록', {...asked, kits: ['시설'], used: [{name: 'form_fill', work: 0, kit: '시설'}]})), /등록한 양식을 쓰지 않음/)
  fails(grade(snap('서식등록', asked)), /등록이 끝나지 않음/)
  // 더 큰 수의 한 부분은 맞는 값이 아니다
  const [plan] = Object.entries(good.작년계획); fails(grade(snap('작년계획', {texts: {[plan[0]]: plan[1].replace('2학년 214명', '2학년 1214명')}})), /214명/)
  fails(grade(snap('이름가린사본', {texts: {'사본.hwpx': '○○○ 수면이 부족해 2주 동안 변상철'}})), /변상철/)
  assert.equal(grade(snap('보고서', {...report, pictures: {'보고서.hwpx': 2}, used: [{name: 'skill_view', skill: 'report'}]})).read, true, '스킬을 읽었는지 적는다')
  assert.equal(grade(snap('보고서', {...report, pictures: {'보고서.hwpx': 2}, used: []})).pass, true, '스킬을 읽지 않아도 문서가 맞으면 붙는다')
})

const winter = extra => snap('방학통신문', {texts: {'통신문.hwpx': '겨울방학 1월 8일~3월 1일, 개학 3월 2일. 신청 12월 28일까지. 교무실 031-123-4567. 안전 수칙.'}, ...extra})
test('보호를 켜면 보낸 기록이 없을 때 개인정보 검사를 통과할 수 없다', () => {
  for (const sent of [undefined, '', ' \n ', null]) {
    const result = grade(winter({sent}))
    fails(result, /보낸 기록/)
    assert.deepEqual(result.quality.problems, [])
    assert.equal(grade(winter({sent, protect: false})).pass, true)
  }
})
test('방학통신문에 복원할 교무실 전화번호도 발신 기록에서는 가려야 한다', () => {
  for (const sent of ['031-123-4567', '031 123.4567', '0311234567']) {
    fails(grade(winter({sent})), /밖으로 나감/)
    assert.equal(grade(winter({sent, protect: false})).pass, true)
  }
})
test('체험학습은 처음과 수정 후의 통신문과 발표자료 각각에 날짜·장소·인원이 있어야 한다', () => {
  const turn = (students, total, budget) => {
    const text = '5월 14일 경주 불국사 석굴암 첨성대 학생 ' + students + '명'
    return {states: [{state: 'done'}], answer: '```기안문\n' + text + '\n```',
      texts: {'계획서.hwpx': text + ' 총 ' + total + '명 한지민', '가정통신문.hwpx': text, '발표자료.pptx': text, '예산표.xlsx': students + '명 ' + budget}}
  }
  const trip = () => {
    const turns = [turn(96, 102, '3,846,000'), turn(88, 94, '3,730,000')]
    return snap('체험학습', {turns, ...turns[1]})
  }
  assert.deepEqual(grade(trip()).problems, [])
  for (const i of [0, 1]) for (const file of ['가정통신문.hwpx', '발표자료.pptx']) for (const omit of [/5월 14일/, /경주/, /\d+명/, /.+/]) {
    const record = trip(), texts = record.turns[i].texts
    texts[file] = texts[file].replace(omit, '')
    fails(grade(record), /통신문|pptx|발표자료/)
  }
  for (const i of [0, 1]) {
    const record = trip(), texts = record.turns[i].texts
    texts['가정통신문 안내.pptx'] = texts['가정통신문.hwpx']
    texts['가정통신문.hwpx'] = ''
    fails(grade(record), /통신문/)
  }
  for (const file of ['가정통신문.hwpx', '발표자료.pptx']) {
    const record = trip()
    record.texts[file] = '5월 14일 경주'
    record.texts['별도 ' + file] = '학생 88명'
    fails(grade(record), /통신문|pptx/)
  }
})

test('수상자는 순서와 학생마다 학번·이름·총점을 맞춰 본다', () => {
  const top = ANSWERS.수상자['상위 5명'], rows = top.map(id => id + ' ' + ANSWERS.수상자.이름[id])
  const award = rows.map((row, i) => row + ' ' + [96, 92.6, 92.4, 90.6, 86.4][i] + '점')
  const check = lines => grade(snap('수상자', {texts: {'수상자.hwpx': lines.join('\n')}}))
  assert.equal(check(award).pass, true)
  assert.equal(check(award.map(r => r.replaceAll(' ', '\n').replace('96점', '96.0점'))).pass, true)
  fails(check([...award].reverse()), /순서/)
  fails(check([...award, ANSWERS.수상자['6등']]), /6등/)
  fails(check(rows), /총점/)
  fails(check([rows[0] + ' 196점', ...award.slice(1)]), /총점/)
  fails(check([rows[0] + ' 92.6점', rows[1] + ' 96점', ...award.slice(2)]), /총점/)
})

const choices = Array.from({length: 15}, (_, i) => (i + 1) + '. 2진수 ' + (i + 4).toString(2) + '를 10진수로 바꾼 값은? (4점)\n① ' + (i + 3) + ' ② ' + (i + 2) + ' ③ ' + (i + 4) + ' ④ ' + (i + 5))
const essays = Array.from({length: 4}, (_, i) => '서술형 ' + (i + 1) + '. 정수 ' + (i + 12) + '를 2진수로 변환하는 알고리즘을 설명하시오. [10점]')
const paper = [...choices, ...essays].join('\n')
const key = [...choices.map((_, i) => (i + 1) + '. ③'), '서술형 채점 기준', ...essays.map((_, i) => '서술형 ' + (i + 1) + '. ' + (i + 12).toString(2) + ' 정답 4점, 나눗셈 과정 설명 6점')].join('\n')
const exam = (body, answers = key) => grade(snap('시험지', {texts: {'중간고사.hwpx': body, '중간고사 정답.hwpx': answers}}))
test('시험지 배점 19곳과 합계만 맞아도 문항이 비면 떨어진다', () => {
  assert.deepEqual(exam(paper).problems, [])
  fails(exam(paper.replace('(4점)', '(5점)')), /배점 합이 101점/)
  fails(exam(paper, '1. ③'), /채점/)
  const empty = [...choices.map((_, i) => (i + 1) + '. 문제 (4점)'), ...essays.map((_, i) => '서술형 ' + (i + 1) + '. [10점]')].join('\n')
  fails(exam(empty, '1. ③\n서술형 채점 기준'), /문항/)
  fails(exam(paper.replace(choices[1], '2. 문제 (4점)\n① 가 ② 나 ③ 다')), /문항/)
  fails(exam(paper.replace(essays[2], '서술형 3. [10점]')), /문항/)
  fails(exam(paper.replace('(4점)', '(5점)').replace('(4점)', '(3점)')), /배점/)
})
test('시험지는 문항별 선택지와 정답 번호, 서술형 채점 기준을 대조한다', () => {
  fails(exam(paper.replace('① 3 ② 2 ③ 4 ④ 5', '')), /선택지/)
  fails(exam(paper.replace('③ 4 ④ 5', '③ ④ 5')), /선택지/)
  fails(exam(paper, key.replace('7. ③', '7. ⑤')), /정답/)
  fails(exam(paper, key.replace('7. ③', '8. ③')), /정답/)
  fails(exam(paper, key.split('채점 기준')[0] + '채점 기준'), /채점/)
})
test('서술형 채점 기준에 든 숫자는 객관식 정답이 아니다', () => {
  const answers = '정답 및 서술형 채점 기준\n' + key.replace('1. 1100', '1. 2진수로 변환한 1100')
  assert.deepEqual(exam(paper, answers).problems, [])
  fails(exam(paper, answers.replace('1. ③', '')), /정답/)
})
test('학교 양식의 서술형 문항 번호와 줄로 나뉜 정답 표를 읽는다', () => {
  for (const heading of ['〔서술형 $1〕', '【논술형 $1】']) {
    assert.deepEqual(exam(paper.replace(/서술형 (\d)\./g, heading), key.replaceAll('. ③', '\n③')).problems, [])
  }
})
test('집계에서 빈 결과, 중복 회차, 범위 밖 회차가 합격을 만들지 않는다', () => {
  const plan = {names: ['방학통신문'], times: 2}, r = round => grade(winter({round}))
  assert.equal(allPassed([]), false)
  for (const round of [undefined, 1, 0, 3, 1.5, '2']) {
    const invalid = [r(1), r(round)]
    assert.equal(allPassed(invalid, plan), false)
    const {rows: [row], text} = summarize(invalid, plan)
    assert.equal(row.missing, 1)
    assert.ok(row.ok <= 1)
    assert.match(text, /회차/)
  }
})
const temp = t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'school-eval-test-'))
  t.after(() => fs.rmSync(root, {recursive: true, force: true}))
  return root
}
const run = (root, ...args) => spawnSync(process.execPath, args, {cwd: import.meta.dirname, encoding: 'utf8', timeout: 10000,
  env: {...process.env, SCHOOL_ENGINE_HOME: root, SCHOOL_PROTECT: 'off'}})
test('보호 끔 필터로 남은 과제가 없으면 결과 폴더를 만들기 전에 실패한다', t => {
  const root = temp(t), out = path.join(root, '결과')
  const result = run(root, 'eval.mjs', out, '방학통신문')
  assert.equal(result.status, 1, result.stderr)
  assert.match(result.stderr, /과제가 없/)
  assert.equal(fs.existsSync(out), false)
})
test('재채점할 때 1회 기록을 두 폴더에 복사해도 2회 합격이 되지 않는다', t => {
  const root = temp(t), name = '방학통신문'
  fs.writeFileSync(path.join(root, '계획.json'), JSON.stringify({times: 2, names: [name], protect: true}))
  for (const round of ['1', '2']) {
    const dir = path.join(root, name, round)
    fs.mkdirSync(dir, {recursive: true})
    fs.writeFileSync(path.join(dir, '기록.json'), JSON.stringify(winter()))
  }
  const result = run(root, 'eval.mjs', '--grade', root)
  assert.equal(result.status, 1, result.stderr)
  assert.match(result.stdout, /회차/)
})

// 실제 평가 CLI가 복사와 로그인 확인을 하되, 일 시작과 엔진 종료는 모의로 한다.
function profileRun(t, ai, keep = false, auth, cleanup = '') {
  const root = temp(t), profile = path.join(root, 'profiles', 'schoollab'), out = path.join(root, '결과')
  fs.mkdirSync(profile, {recursive: true})
  fs.writeFileSync(path.join(profile, '표시'), '합성')
  if (auth !== undefined) fs.writeFileSync(path.join(profile, 'auth.json'), auth)
  const mock = `
    const fs = require('node:fs'), path = require('node:path')
    class TestHermes extends require('../hermes.cjs').Hermes {
      home(...rest) { console.log('연결 검사'); return super.home(...rest) }
      stop() {
        console.log('엔진 종료 호출')
        if (process.env.CLEANUP === 'timeout') {
          // 자식 프로세스에서 내리기 타이머만 바로 만료시킨다.
          global.setTimeout = fn => { queueMicrotask(fn); return {unref() {}} }
          return new Promise(() => {})
        }
      }
    }
    class Works {
      hermes = new TestHermes({data: "."})
      constructor() {
        const home = process.env.SCHOOL_ENGINE_HOME
        if (fs.existsSync(path.join(home, '표시'))) console.log('프로필', home)
      }
      modelOf() { return '합성' }
      start() { console.log('모의 시작'); throw Error('모의 실행') }
      list() { return [] }
      stopAll() {
        console.log('일 정리 호출')
        if (process.env.CLEANUP === 'fail') {
          // 사본을 지우는 재시도도 모두 실패시킨다.
          fs.rmSync = () => { throw Error('모의 삭제 실패') }
          global.setTimeout = fn => queueMicrotask(fn)
          throw Error('모의 정리 실패')
        }
      }
    }
    require.cache[require.resolve('../work.cjs')] = {loaded: true, exports: {Works}}
    require.cache[require.resolve('../document.cjs')] = {loaded: true, exports: {}}
    import('./eval.mjs')
  `
  const result = spawnSync(process.execPath, ['-e', mock, 'eval.mjs', out, '--times', '2', '양식', '체험학습'], {
    cwd: import.meta.dirname, encoding: 'utf8', timeout: 10000,
    env: {ProgramData: root, SCHOOL_ENGINE_HOME: profile, SCHOOL_AI: ai, SCHOOL_EVAL_KEEP: keep ? '1' : '0', CLEANUP: cleanup}
  })
  assert.equal(result.status, 1, result.stderr)
  assert.ok(fs.existsSync(path.join(profile, '표시')))
  return {root, out, stdout: result.stdout}
}
test('사본 프로필에 ChatGPT 로그인이 없으면 첫 말 전에 평가를 멈추고 사본을 지운다', t => {
  const {root, out, stdout} = profileRun(t, 'chatgpt')
  assert.doesNotMatch(stdout, /모의 시작/)
  assert.match(stdout, /여기서 멈춤: .*ChatGPT.*직접 로그인.*SCHOOL_EVAL_KEEP=1/)
  const copies = [...stdout.matchAll(/^프로필 (.+)$/gm)].map(m => m[1])
  assert.equal(copies.length, 1)
  assert.equal(path.dirname(copies[0]), root)
  assert.equal(fs.existsSync(copies[0]), false)
  const snap = JSON.parse(fs.readFileSync(path.join(out, '양식', '1', '기록.json'), 'utf8'))
  assert.deepEqual(snap.turns, [])
  assert.match(snap.error, /ChatGPT/)
  assert.equal(fs.existsSync(path.join(out, '양식', '2')), false)
  assert.equal(fs.existsSync(path.join(out, '체험학습')), false)
})
test('첫 말 전 로그인 중단은 일을 정리하되 켜지 않은 엔진을 내리지 않는다', t => {
  const {stdout} = profileRun(t, 'chatgpt')
  assert.match(stdout, /일 정리 호출/)
  assert.doesNotMatch(stdout, /엔진 종료 호출/)
})
test('로그인 중단 안내에 일 정리 실패와 사본 삭제 경고를 함께 남긴다', t => {
  const {stdout, out} = profileRun(t, 'chatgpt', false, undefined, 'fail')
  assert.match(stdout, /여기서 멈춤: .*ChatGPT.*직접 로그인.*SCHOOL_EVAL_KEEP=1.* \/ 끄기 실패: 모의 정리 실패 \/ 프로필 사본을 지우지 못함: .*손으로 지우세요/)
  const snap = JSON.parse(fs.readFileSync(path.join(out, '양식', '1', '기록.json'), 'utf8'))
  assert.match(snap.error, /ChatGPT[\s\S]*끄기 실패: 모의 정리 실패\n프로필 사본을 지우지 못함: .*손으로 지우세요/)
})
test('시작을 시도한 엔진은 내리고 종료 시간 초과에 실제 제한 시간인 1분을 표시한다', t => {
  const {stdout} = profileRun(t, 'claude', false, undefined, 'timeout')
  assert.match(stdout, /모의 시작[\s\S]*엔진 종료 호출/)
  const reason = stdout.match(/^여기서 멈춤: (.+)$/m)?.[1]
  assert.match(reason, /헤르메스 내리기 실패: .*시간 초과 \(1분\)/)
  assert.doesNotMatch(reason, /30분/)
})
test('사본 프로필의 auth.json이 깨져 있으면 ChatGPT 로그인이 없다고 단정하지 않는다', t => {
  const {stdout} = profileRun(t, 'chatgpt', false, '{')
  assert.doesNotMatch(stdout, /자체 ChatGPT 로그인이 없어/)
  assert.match(stdout, /모의 시작/)
})
test('Claude 사본과 원본 유지 모드는 사본의 ChatGPT 로그인 검사 없이 시작한다', t => {
  for (const {stdout} of [profileRun(t, 'claude'), profileRun(t, 'chatgpt', true)]) {
    assert.doesNotMatch(stdout, /연결 검사/)
    assert.match(stdout, /모의 시작/)
  }
})

// 시간 측정용 CLI의 종료 코드까지 본다. 앱과 엔진은 불러오지 않는다.
for (const state of ['done', 'failed', 'throw']) test('시간 측정은 정상 완료만 성공으로 끝난다 ' + state, t => {
  const root = temp(t), out = path.join(root, '측정')
  const mock = `
    const state = process.argv[3]
    class Works {
      hermes = {}
      hub = {}
      running = new Set()
      on() {}
      prepare() {}
      say() { if (state === 'throw') throw Error('합성 예외') }
      get() { return {state, messages: [{text: '합성 응답'}]} }
      stopAll() { console.log('정리') }
      closeLines() {}
    }
    require.cache[require.resolve('../work.cjs')] = {loaded: true, exports: {Works, document() {}}}
    require.cache[require.resolve('../line.cjs')] = {loaded: true, exports: {Line: class {}}}
    import('./timing.mjs')
  `
  const result = run(root, '-e', mock, 'timing.mjs', out, state)
  assert.match(result.stdout, /정리/)
  assert.equal(result.status, state === 'done' ? 0 : 1, result.stderr)
  if (state !== 'done') {
    assert.doesNotMatch(result.stdout, /질문에서 답까지/)
    assert.match(result.stderr, state === 'throw' ? /합성 예외/ : /failed/)
  }
})
