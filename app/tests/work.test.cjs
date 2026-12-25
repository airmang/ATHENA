// AI 자리에 정해진 답을 넣은 회귀 시험이다. 실제 AI 결과가 아니므로 진척으로 세지 않는다.
const test = require('node:test'), assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const {execFileSync} = require('node:child_process')
// 실제 엔진 자리와 학교 스킬을 건드리지 않는다.
delete process.env.SCHOOL_ENGINE_HOME
const school = process.env.HWPX_SCHOOL_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'school-'))
test.after(() => fs.rmSync(school, {recursive: true, force: true}))
const {Works, WorkError, document, parseEdits, status} = require('../work.cjs')
test.after(() => document.rest())
const python = path.join(__dirname, '../engine/.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')

test('엔진 폴더는 같은 윈도 계정에서도 일반 설치판과 Store판이 겹치지 않는다', () => {
  const {defaultDesk} = require('../work.cjs')
  const config = {platform: 'win32', programData: 'ProgramData', tmpdir: 'temp', userdomain: 'DOMAIN', username: 'teacher'}
  const old = defaultDesk(config), store = defaultDesk({...config, windowsStore: true})
  assert.equal(old, path.join('ProgramData', 'school-agent-e39e67db'))
  assert.equal(store, path.join('ProgramData', 'school-agent-s-e39e67db'))
  assert.notEqual(old, store)
  assert.notEqual(store, defaultDesk({...config, windowsStore: true, username: 'another'}))
})

test('엔진 폴더는 판에 따라 나뉘고 직접 지정한 작업 폴더와 엔진 자리가 우선한다', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-'))
  const previous = process.env.ProgramData
  t.after(() => {
    if (previous === undefined) delete process.env.ProgramData
    else process.env.ProgramData = previous
    delete process.env.SCHOOL_ENGINE_HOME
    fs.rmSync(root, {recursive: true, force: true})
  })
  process.env.ProgramData = root
  t.mock.method(os, 'tmpdir', () => root)
  t.mock.method(os, 'userInfo', () => ({username: 'teacher'}))
  const {defaultDesk} = require('../work.cjs')
  const open = (windowsStore, desk) => {
    const expected = desk || defaultDesk({windowsStore})
    fs.mkdirSync(expected)
    fs.writeFileSync(path.join(expected, '.private'), '')
    const works = new Works(path.join(root, path.basename(expected), 'data', 'works'), {windowsStore, desk, command: NO_HERMES, box: {clean() {}}})
    assert.equal(works.deskRoot, expected)
    return works.hermes.home()
  }
  assert.notEqual(open(false), open(true))
  process.env.SCHOOL_ENGINE_HOME = path.join(root, 'profile')
  assert.equal(open(true, path.join(root, 'custom')), process.env.SCHOOL_ENGINE_HOME)
})

// 가짜 헤르메스에 잇는다. 문서 도구는 켜지 않고 빈 목록만 준다(창구는 tools.test.cjs가 본다)
const faked = works => { works.command = [process.execPath, path.join(__dirname, 'fake-acp.cjs')]; for (const name of ['school-main', 'school-office', 'hwpx-school', 'hwpx-tools', 'browser']) works.tools.lists.set(name, {made: Promise.resolve({tools: []})}) }
const make = (file, ...lines) => execFileSync(python, ['-X', 'utf8', '-c',
  'import sys; from hwpx import HwpxDocument; d=HwpxDocument.new(); [d.add_paragraph(t) for t in sys.argv[2:]]; d.save(sys.argv[1])', file, ...lines])
const NO_HERMES = '시험에서는-부르지-않는-헤르메스'
function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'work-'))
  t.after(async () => { await works.closeLines(); await works.guard.close(); fs.rmSync(root, {recursive: true, force: true, maxRetries: 5}) })
  const config = path.join(root, 'desk/engine/config.yaml')
  fs.mkdirSync(path.dirname(config), {recursive: true}); fs.writeFileSync(config, 'model: {}\n')
  // 시험은 이 PC에 깔린 진짜 헤르메스를 부르지 않는다. 부르면 헤르메스가 임시 폴더를 제 집으로 알고 플러그인과 파이썬 환경(700MB쯤)을 내려받고,
  // 남은 일꾼이 파일을 잡아 윈도에서 폴더를 지우지 못한다(다른 PC로 옮기기 시험이 떨어지고 디스크가 차던 까닭). 헤르메스가 없는 PC와 같게 돈다.
  const works = new Works(path.join(root, 'works'), {desk: path.join(root, 'desk'), command: NO_HERMES})
  works.answer = async work => { make(works.desk(work, '결과', '계획.hwpx'), '30명', '30명'); return '만들었습니다.\n[분류] 체험학습 | 계획서' }
  works.command = [process.execPath, '-e', 'process.stdin.resume()']; works.hermes.waking = Promise.resolve() // 시험이 이 PC의 진짜 헤르메스를 켜지 않게 한다
  works.connect = async () => {}
  works.ask = (work, prompt, options) => { options.onSend(); return works.answer(work, prompt, options) }
  return works
}
async function begin(t) {
  const works = setup(t), {work, done} = works.start('계획서 만들어 줘')
  await done
  const {spots} = await works.view(work.id, '계획.hwpx')
  const [first, second] = Object.keys(spots).filter(k => spots[k] === '30명')
  const spot = {document: '계획.hwpx', version: 1, spot: second, text: '30명'}
  return {works, work, spot, first, second, result: works.folder(work, '결과', '계획.hwpx')}
}
const fix = spot => async () => JSON.stringify({edits: [{spot: spot.spot, before: '30명', after: '28명'}], note: '고쳤습니다.'})

test('직접 고치기는 AI와 적용 대기 없이 선택한 자리만 고치고 최신 판과 확인 상태를 지킨다', async t => {
  const {works, work, first, second, result} = await begin(t)
  const id = work.id, name = '계획.hwpx', doc = work.documents[0]
  const ask = {id, name, version: 1, spot: second, op: 'replace', text: '27명'}
  works.confirming = () => true
  let calls = 0
  works.answer = async () => { calls++; return '' }
  const editing = works.quickEdit(ask)
  await assert.rejects(works.quickEdit(ask), /앞의 수정/)
  assert.deepEqual(await editing, {version: 2})
  const {spots} = await works.view(id, name)
  assert.deepEqual([spots[first], spots[second], doc.pending, doc.versions.at(-1).reviewed], ['30명', '27명', undefined, false])
  assert.equal((await works.view(id, name, 1)).spots[second], '30명')
  await assert.rejects(works.quickEdit(ask), /새 버전/)
  make(result, '직접 저장', '31명')
  await assert.rejects(works.quickEdit({...ask, version: 2}), /새 버전/)
  await works.quickEdit({...ask, version: 3, op: 'add_paragraph', text: '덧붙임'})
  assert.equal(doc.versions.at(-1).reviewed, false)
  const added = Object.entries((await works.view(id, name)).spots).find(([, text]) => text === '덧붙임')
  assert.ok(added)
  await works.quickEdit({id, name, version: 4, spot: added[0], op: 'delete_paragraph'})
  assert.equal(doc.versions.at(-1).reviewed, false)
  assert.ok(!Object.values((await works.view(id, name)).spots).includes('덧붙임'))
  await assert.rejects(works.quickEdit({...ask, version: 5, op: 'unknown'}), /문단/)
  assert.equal(calls, 0)
})

for (const op of ['replace', 'add_paragraph']) test('직접 고치기로 입력한 이름은 다음 전송 전에 가려서 확인한다, ' + op, async t => {
  const {works, work, second} = await begin(t), id = work.id, name = '계획.hwpx'
  await works.quickEdit({id, name, version: 1, spot: second, op, text: '김민준 학생 발표'})
  const ask = {id, text: '다시 읽어 줘'}
  assert.throws(() => works.plain(ask), /다시 확인/)
  const seen = await works.check(ask)
  assert.equal(seen.files[0]?.name, name)
  assert.match(seen.files[0].text, /발표/)
  assert.doesNotMatch(seen.files[0].text, /김민준/)
  works.answer = async () => '읽었습니다.'
  await works.say(id, ask.text, null, [], works.approve({...ask, seal: seen.seal}))
  const sent = JSON.stringify(works.sentItem(id, 2).files)
  assert.match(sent, /발표/)
  assert.doesNotMatch(sent, /김민준/)
  assert.equal(works.toSee(ask), false)
})

test('직접 고치기로 줄을 넣거나 빼면 앞 판의 확인 상태를 유지한다', async t => {
  const works = setup(t), name = '표.xlsx'
  works.answer = async w => {
    execFileSync(python, ['-c', 'import sys; from openpyxl import Workbook; b=Workbook(); b.active.append([1]); b.active.append([2]); b.save(sys.argv[1])', works.desk(w, '결과', name)])
    return '만들었습니다.'
  }
  const {work, done} = works.start('표 만들기')
  await done
  const ask = {id: work.id, name, spot: '0!A1'}, doc = work.documents[0]
  await works.quickEdit({...ask, version: 1, op: 'add_row'})
  assert.equal(doc.versions.at(-1).reviewed, true)
  await works.quickEdit({...ask, version: 2, op: 'replace', text: '수정'})
  await works.quickEdit({...ask, version: 3, spot: '0!A3', op: 'delete_row'})
  assert.equal(doc.versions.at(-1).reviewed, false)
})

for (const count of [1, 2]) test('모두 적용은 한글에서 먼저 저장한 문서를 실패로 알린다, ' + count + '개', async t => {
  const works = setup(t), names = ['가.hwpx', '나.hwpx']
  const write = text => async w => {
    for (const name of names) make(works.desk(w, '결과', name), text)
    return '만들었습니다.'
  }
  works.answer = write('30명')
  const {work, done} = works.start('두 문서 작성'), id = work.id
  await done
  works.confirming = () => true
  works.answer = write('28명')
  await works.say(id, '둘 다 고쳐 줘')
  const saved = names.slice(0, count)
  for (const name of saved) make(works.folder(work, '결과', name), '31명')
  assert.deepEqual(works.acceptAll(id), {
    applied: names.slice(count),
    failed: saved.map(name => ({name, error: '한글에서 저장한 새 버전이 있어 대기하던 내용을 적용하지 않았습니다.'}))
  })
  for (const name of names) assert.ok(Object.values((await works.view(id, name)).spots).includes(saved.includes(name) ? '31명' : '28명'))
  assert.throws(() => works.acceptAll(id), /적용할 내용이 없습니다/)
})

test('모두 적용은 잠긴 문서를 남기고 다른 문서를 적용한 뒤 재시도할 수 있다', async t => {
  const works = setup(t), names = ['가.hwpx', '나.hwpx']
  const write = text => async w => {
    for (const name of names) make(works.desk(w, '결과', name), text)
    return '만들었습니다.'
  }
  works.answer = write('30명')
  const {work, done} = works.start('두 문서 작성'), id = work.id
  await done
  works.confirming = () => true
  works.answer = write('28명')
  const doing = works.say(id, '둘 다 고쳐 줘')
  assert.throws(() => works.acceptAll(id), /지금 하는 일/)
  await assert.rejects(works.quickEdit({id, name: names[0]}), /지금 하는 일/)
  await assert.rejects(works.fillRoster({id, name: names[0]}), /지금 하는 일/)
  await doing
  await assert.rejects(works.quickEdit({id, name: names[0]}), /먼저 적용/)
  await assert.rejects(works.fillRoster({id, name: names[0]}), /먼저 적용/)
  const [first, other] = work.documents, rename = fs.renameSync, locked = works.file(id, first.name)
  t.mock.method(fs, 'renameSync', (a, b) => {
    if (a === locked) throw Object.assign(new Error('잠김'), {code: 'EBUSY'})
    return rename(a, b)
  })
  const {applied, failed} = works.acceptAll(id)
  assert.deepEqual([applied, failed.length, failed[0].name], [[other.name], 1, first.name])
  assert.match(failed[0].error, /닫고/)
  assert.deepEqual([first.pending.n, first.versions.length, other.pending, other.versions.length], [2, 1, undefined, 2])
  t.mock.restoreAll()
  assert.deepEqual(works.acceptAll(id), {applied: [first.name], failed: []})
  assert.ok(Object.values((await works.view(id, first.name)).spots).includes('28명'))
  assert.throws(() => works.acceptAll(id), /적용할 내용이 없습니다/)
})

test('묶음 저장은 관리 폴더를 막고 세특과 도구를 빼고 기존 파일 옆에 최신 판을 둔다', async t => {
  const {works, work, result} = await begin(t), id = work.id
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-'))
  t.after(() => fs.rmSync(folder, {recursive: true, force: true}))
  for (const managed of [works.folder(work, '결과'), works.desk(work, '자료')])
    await assert.rejects(works.saveBundle(id, managed), /아테나가 쓰는 폴더/)
  for (const name of ['계획.hwpx', '계획 (아테나 1).hwpx']) fs.writeFileSync(path.join(folder, name), '기존')
  make(result, '교사가 고친 최신 판')
  execFileSync(python, ['-X', 'utf8', '-c', 'import sys; from openpyxl import Workbook; b=Workbook(); s=b.active; s.append(["학번","이름","세특","근거 수준","근거","검토할 점"]); s.append(["1","가상가","발표함.","충분","발표 기록",""]); b.save(sys.argv[1])', works.folder(work, '결과', '초안.xlsx')])
  work.documents.push({name: '도구.html', versions: [{n: 1}]})
  const out = await works.saveBundle(id, folder)
  assert.deepEqual([out.folder, out.saved, out.skipped.length, out.skipped[0].name], [folder, ['계획 (아테나 2).hwpx'], 1, '초안.xlsx'])
  assert.match(out.skipped[0].reason, /세특/)
  assert.equal(fs.readdirSync(folder).length, 3)
  assert.equal(fs.readFileSync(path.join(folder, '계획.hwpx'), 'utf8'), '기존')
  assert.deepEqual(fs.readFileSync(path.join(folder, '계획 (아테나 2).hwpx')), fs.readFileSync(result))
})

for (const protect of [false, true]) test('학생 명단은 채운 뒤 다시 고치고 대화를 이어도 PC에만 남는다, 보호 ' + protect, async t => {
  const works = setup(t), name = '출석부.hwpx', roster = works.school.rosterFile()
  let calls = 0, prompt
  works.answer = async (w, text) => {
    if (!calls++) make(works.desk(w, '결과', name), '[명단:학번] [명단:이름]', '비고')
    prompt = text
    return '만들었습니다.'
  }
  const {work, done} = works.start('출석부 만들어 줘', [], {protect}), id = work.id
  await done
  assert.match(prompt, /명단으로 채우기/)
  await assert.rejects(works.fillRoster({id, name}), /등록된 학생 명단/)
  fs.writeFileSync(roster, JSON.stringify({lists: [
    {id: 'a', people: [{name: '가상가', number: '21501'}]}, {id: 'b', people: [{name: '가상나', number: '21502'}]}
  ]}))
  assert.throws(() => works.say(id, '첨부', null, [roster]), /AI에게 보낼 수 없습니다/)
  works.confirming = () => true
  assert.deepEqual(await works.fillRoster({id, name, listId: 'b'}), {version: 2, filled: 1})
  const {spots} = await works.view(id, name)
  assert.ok(Object.values(spots).includes('21502 가상나'))
  assert.doesNotMatch(JSON.stringify(spots), /가상가/)
  const renamed = path.join(works.root, '사본.hwpx')
  fs.copyFileSync(works.file(id, name), renamed)
  assert.throws(() => works.start('첨부', [renamed], {protect: false}), /AI에게 보낼 수 없습니다/)
  const spot = Object.keys(spots).find(k => spots[k] === '비고')
  await works.quickEdit({id, name, version: 2, spot, op: 'replace', text: '확인'})
  assert.throws(() => works.say(id, '고쳐 줘', {document: name, version: 3, spot, text: '확인'}), /직접 고쳐/)
  assert.equal(calls, 1)
  await works.say(id, '다음에 할 일은?')
  assert.equal(calls, 2, work.messages.at(-1).text)
  const desk = works.desk(work, '결과', work.desk.files[name].name)
  const copy = await document({do: 'read', path: desk})
  assert.ok(Object.values(copy.spots).includes('[명단:학번] [명단:이름]'))
  assert.doesNotMatch(JSON.stringify([copy.spots, prompt, work.messages]), /가상가|가상나|21501|21502/)
})

test('묶음 C 선택 밖 수정은 연동 설명이 있어야 하고 본문과 이름표를 보존한다', () => {
  const spots = {a: '30명', b: '대상 30명'}, picked = [{spot: 'a'}]
  const a = {spot: 'a', before: '30명', after: '28명'}, b = {spot: 'b', before: spots.b, after: '대상 28명'}
  const parse = plan => parseEdits(JSON.stringify(plan), spots, picked)
  assert.throws(() => parse({edits: [a, b]}), /선택/)
  assert.throws(() => parse({edits: [a], formats: [{spot: 'b', bold: true}]}), /선택/)
  assert.throws(() => parse({edits: [a, {...b, after: '모두 취소'}], related: '인원 변경'}), /선택/)
  assert.deepEqual(parse({edits: [a, b], related: '30명에서 28명으로'}).edits, [a, b])
  const numbered = {a: '1', b: '[학생1]'}, edits = [{spot: 'a', before: '1', after: '2'}, {spot: 'b', before: '[학생1]', after: '[학생2]'}]
  assert.throws(() => parseEdits(JSON.stringify({edits, related: '번호 변경'}), numbered, picked), /선택/)
})

function linkedEdits([before, after], [other, changed], related = '관련 수치 변경') {
  const edits = [{spot: 'a', before, after}, {spot: 'b', before: other, after: changed}]
  return parseEdits(JSON.stringify({edits, related}), {a: before, b: other}, [{spot: 'a'}])
}

test('인원 변경에 맞춰 금액과 단위 표기가 다른 인원을 고친다', () => {
  assert.equal(linkedEdits(['30명', '28명'], ['[학생1] 합계 90,000원', '[학생1] 합계 84,000원']).edits.length, 2)
  assert.equal(linkedEdits(['62', '58'], ['참가 62명', '참가 58명']).edits.length, 2)
})

test('연도 표기가 달라도 날짜와 요일을 함께 고친다', () => {
  const date = ['5월 14일(금)', '5월 15일(토)']
  const full = ['출발 2027년 5월 14일', '출발 2027년 5월 15일']
  assert.equal(linkedEdits(date, full).edits.length, 2)
  assert.equal(linkedEdits(full, date).edits.length, 2)
  assert.equal(linkedEdits(full, ['5월 14일 금요일', '5월 15일 토요일']).edits.length, 2)
})

test('연동 설명이나 선택한 수치 변경이 없거나 본문·이름표·수식까지 바꾸면 막는다', () => {
  const count = ['30명', '28명'], cost = ['합계 90,000원', '합계 84,000원']
  const stopped = error => error instanceof WorkError && error.kind === 'again' && error.message === 'AI가 선택하지 않은 곳까지 고치려 해서 멈췄습니다. 문서는 그대로입니다.'
  assert.throws(() => linkedEdits(count, cost, '  '), stopped)
  assert.throws(() => linkedEdits(['대상 30명', '참가 30명'], cost), stopped)
  assert.throws(() => linkedEdits(['2027년 5월 14일', '5월 14일(금)'], cost), stopped)
  assert.throws(() => linkedEdits(['[학생1]', '[학생2]'], cost), stopped)
  assert.throws(() => linkedEdits(count, [cost[0], '환불 84,000원']), stopped)
  assert.throws(() => linkedEdits(count, ['[학생1] 30명', '[학생2] 28명']), stopped)
  assert.throws(() => linkedEdits(count, ['=30*3000', '=28*3000']), stopped)
})

test('짚어 고치기에서 선택 밖 문단을 고치려 하면 판을 만들지 않는다', async t => {
  const {works, work, spot, first} = await begin(t)
  works.answer = fix({spot: first})
  await works.say(work.id, '28명으로', spot)
  assert.equal(work.state, 'failed')
  assert.match(work.messages.at(-1).text, /선택/)
  assert.equal(work.documents[0].versions.length, 1)
})

test('연동 수정은 이번 요청의 대기본만 통과하고 모두 적용을 기다린다', async t => {
  const works = setup(t)
  works.answer = async w => {
    for (const name of ['계획.hwpx', '안내.hwpx']) make(works.desk(w, '결과', name), '30명')
    return '만들었습니다.'
  }
  const {work, done} = works.start('계획과 안내'); await done
  const {spots} = await works.view(work.id, '계획.hwpx')
  const spot = {document: '계획.hwpx', version: 1, spot: Object.keys(spots).find(k => spots[k] === '30명'), text: '30명'}
  works.confirming = () => true
  works.answer = async (w, prompt, {tools}) => {
    if (tools === false) return JSON.stringify({...JSON.parse(await fix(spot)()), related: '30명에서 28명으로'})
    works.confirming = () => false
    make(works.desk(w, '결과', '안내.hwpx'), '28명')
    return '안내도 고쳤습니다.'
  }
  await works.say(work.id, '28명으로', spot)
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  assert.equal(work.messages.at(-1).documents.length, 2)
  for (const d of work.documents) {
    assert.deepEqual([d.versions.length, d.pending?.n], [1, 2])
    assert.ok(Object.values((await works.view(work.id, d.name, 2)).spots).includes('28명'))
  }
  works.accept(work.id, '계획.hwpx')
  assert.throws(() => works.say(work.id, '새 요청'), /먼저 적용/)
})

test('연동 중 앞에서 고친 문서의 추가 변경을 건너뛰면 알리고 사본을 다시 보낼 상태로 둔다', async t => {
  const works = setup(t)
  works.answer = async w => {
    for (const name of ['계획.hwpx', '안내.hwpx']) make(works.desk(w, '결과', name), '30명')
    return '만들었습니다.'
  }
  const {work, done} = works.start('계획과 안내'); await done
  const name = '계획.hwpx', {spots} = await works.view(work.id, name)
  const spot = {document: name, version: 1, spot: Object.keys(spots).find(k => spots[k] === '30명'), text: '30명'}
  works.answer = async (w, prompt, {tools}) => {
    if (tools === false) return JSON.stringify({...JSON.parse(await fix(spot)()), related: '참가 인원 변경'})
    make(works.desk(w, '결과', name), '잘못 바꾼 내용')
    make(works.desk(w, '결과', '안내.hwpx'), '28명')
    return '안내도 고쳤습니다.'
  }
  await works.say(work.id, '28명으로', spot)
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  assert.equal(work.messages.filter(m => m.who === 'app' && m.text === '앞에서 이미 고친 "계획.hwpx"의 추가 변경은 건너뛰었습니다.').length, 1)
  assert.equal(work.desk.files[name].sent, null)
  const view = await works.view(work.id, name)
  assert.deepEqual([view.version, view.spots[spot.spot]], [2, '28명'])
})

for (const code of ['EBUSY', 'ENOSPC']) test('즉시 교체 실패 시 새 판 보관 후 다시 적용 ' + code, async t => {
  const {works, work, spot, result, second} = await begin(t), doc = work.documents[0]
  const rename = fs.renameSync, copy = fs.copyFileSync
  const fail = () => { throw Object.assign(new Error(code), {code}) }
  t.mock.method(fs, 'renameSync', (from, to) => code === 'EBUSY' && from === result ? fail() : rename(from, to))
  t.mock.method(fs, 'copyFileSync', (from, to, flags) => code === 'ENOSPC' && to === result && !path.basename(from).startsWith('옮김-') ? fail() : copy(from, to, flags))
  works.answer = fix(spot)
  await works.say(work.id, '28명으로', spot)
  t.mock.restoreAll()
  assert.deepEqual([doc.pending?.reason, doc.pending?.locked, doc.versions.length],
    code === 'EBUSY' ? ['locked', true, 1] : ['space', false, 1])
  assert.match(doc.pending.why, code === 'EBUSY' ? /닫고/ : /공간/)
  assert.deepEqual(fs.readFileSync(result), fs.readFileSync(works.folder(work, '판', doc.versions[0].file)))
  assert.match(work.messages.at(-1).text, code === 'EBUSY' ? /닫고/ : /공간/)
  works.accept(work.id, doc.name)
  for (const key of ['reason', 'locked', 'why']) assert.ok(!(key in doc.versions.at(-1)))
  assert.equal((await works.view(work.id, doc.name)).spots[second], '28명')
})

test('꺼 둔 한 번 예약은 실행하지 않고 때가 지나도 미래로 옮기면 켜진다', () => {
  const {Schedules} = require('../schedule.cjs'), timed = new Schedules(school, {})
  const off = timed.keep({text: '계획', kind: 'once', date: '2026-04-02', time: '08:00', on: false}, 'ai', new Date('2026-04-01T10:00:00'))
  const later = timed.keep({...off, date: '2026-04-04'}, 'ai', new Date('2026-04-03T10:00:00'))
  timed.drop(off.id)
  assert.equal(later.on, true)
})

test('묶음 C 꺼 둔 미래 한 번 예약은 수정해도 꺼져 있고 완료한 회차는 새로 켠다', t => {
  const {Schedules} = require('../schedule.cjs'), timed = new Schedules(school, {})
  const now = new Date('2026-04-01T10:00:00')
  const off = timed.keep({text: '계획', kind: 'once', date: '2026-04-02', time: '08:00', on: false}, 'ai', now)
  const later = timed.keep({...off, date: '2026-04-03', on: true}, 'ai', now)
  assert.equal(later.on, false)
  assert.equal(timed.keep({...later, text: '안내', on: undefined}, 'ai', now).on, false)
  const active = timed.keep({text: '안내', kind: 'once', date: off.date, time: off.time}, 'ai', now)
  const slot = new Date('2026-04-02T08:00:00')
  const done = timed.mark(active.id, slot.toISOString())
  assert.equal(timed.keep({...done, date: '2026-04-05'}, 'ai', slot).on, true)
  timed.drop(active.id); timed.drop(off.id)
})

test('묶음 C 나이스 종료일은 다음 학년도 실제 2월 말일이다', async t => {
  const {School} = require('../school.cjs'), local = new School(school)
  const file = path.join(school, '학사일정.json')
  fs.writeFileSync(file, JSON.stringify({school: {code: '가상'}, key: '시험'}))
  t.after(() => fs.rmSync(file, {force: true}))
  let end
  t.mock.method(require('../neis.cjs'), 'events', async (key, name, from, to) => { end = to; return [] })
  for (const [today, last] of [['2025-05-01', '2027-02-28'], ['2027-01-01', '2028-02-29']]) {
    const day = t.mock.method(Date.prototype, 'toLocaleDateString', () => today)
    await local.calendar(true)
    day.mock.restore()
    assert.equal(end, last)
  }
})

test('세특은 근거 없는 행 확인과 관리 폴더 내보내기, 머리글 변경 후 일반 저장을 막는다', async t => {
  const works = setup(t), name = '기록.xlsx'
  works.answer = async w => {
    execFileSync(python, ['-X', 'utf8', '-c', 'import sys; from openpyxl import Workbook; b=Workbook(); s=b.active; s.append(["학번","이름","세특","근거 수준","근거","검토할 점"]); s.append(["1","가상가","발표함.","충분","발표 기록",""]); s.append(["2","가상나","질문함.","","",""]); b.save(sys.argv[1])', works.desk(w, '결과', name)])
    return '만들었습니다.'
  }
  const {work, done} = works.start('기록'); await done
  const id = work.id, doc = work.documents[0], [good, bad] = (await works.view(id, name)).setuk.rows
  assert.equal(doc.versions[0].setuk, true)
  assert.equal(bad.noEvidence, true)
  assert.throws(() => works.sure({id, name, row: bad, on: true}), /근거/)
  works.sure({id, name, row: good, on: true})
  await assert.rejects(works.saveSure({id, name, n: 1}, works.file(id, name)), /폴더/)
  const form = path.join(works.folder(work), '..', '양식.xlsx'), target = path.join(works.folder(work), '..', '채움.xlsx') // 나이스에서 받은 양식에 채우기
  execFileSync(python, ['-X', 'utf8', '-c', 'import sys; from openpyxl import Workbook; b=Workbook(); s=b.active; s.append(["학년","학생개인번호","과목","반/번호","성명","세부능력 및 특기사항"]); s.append(["2","1000000001","가상 과목","1/1","가상가",None]); s.append(["2","1000000002","가상 과목","1/2","가상나","전에 쓴 글"]); b.save(sys.argv[1])', form])
  works.inside = file => file === works.file(id, name)
  const {mark, ...plan} = await works.saveSure({id, name, n: 1}, '', form)
  assert.deepEqual(plan, {filled: 1, subject: '가상 과목', replaced: [], missing: []})
  assert.equal(fs.existsSync(target), false)
  await assert.rejects(works.saveSure({id, name, n: 1}, target, form, '다른 양식'), /바뀌어/)
  assert.equal(fs.existsSync(target), false)
  assert.equal((await works.saveSure({id, name, n: 1}, target, form, mark)).filled, 1)
  assert.equal(execFileSync(python, ['-X', 'utf8', '-c', 'import sys; from openpyxl import load_workbook; print([r[5].value for r in load_workbook(sys.argv[1]).active][1:])', target]).toString().trim(), "['발표함.', '전에 쓴 글']")
  const file = works.file(id, name)
  execFileSync(python, ['-c', 'import sys; from openpyxl import load_workbook; b=load_workbook(sys.argv[1]); b.active["C1"]="내용"; b.save(sys.argv[1])', file])
  works.absorb(work)
  assert.equal(doc.versions.at(-1).setuk, true)
  await assert.rejects(works.copyable(id, name), /세특/)
})

test('시트가 앞에 추가되어도 원래 시트에서 자료형까지 복원하고 수식은 거절한다', async t => {
  const works = setup(t), name = '표.xlsx'
  works.answer = async w => {
    execFileSync(python, ['-c', 'import sys; from openpyxl import Workbook; b=Workbook(); b.active.append([58,"=A1*2"]); b.save(sys.argv[1])', works.desk(w, '결과', name)])
    return '만들었습니다.'
  }
  const {work, done} = works.start('표'); await done
  const id = work.id, file = works.file(id, name)
  execFileSync(python, ['-c', 'import sys; from openpyxl import load_workbook; b=load_workbook(sys.argv[1]); s=b.active; s["A1"]="58"; s["B1"]=116; b.create_sheet("cover",0)["A1"]=99; b.save(sys.argv[1])', file])
  works.absorb(work)
  const {changes} = await works.view(id, name)
  const formula = changes.findIndex(c => c.spot === '1!B1')
  assert.equal(changes[formula].revertable, false)
  await assert.rejects(works.undo(id, name, 2, formula), /따로 되돌릴/)
  await works.undo(id, name, 2, changes.findIndex(c => c.spot === '1!A1'))
  execFileSync(python, ['-c', 'import sys; from openpyxl import load_workbook; a,b=load_workbook(sys.argv[1]).worksheets; assert a["A1"].value==99 and b["A1"].value==58 and b["B1"].value==116', file])
})

const reopenProjects = works => new Works(works.root, {desk: works.deskRoot, command: NO_HERMES})
test('프로젝트 관리: 빈 프로젝트를 한 번만 저장하고 다시 열거나 모두 지운다', async t => {
  const works = setup(t), file = path.join(works.root, '..', '프로젝트.json')
  assert.deepEqual(works.projects(), [])
  assert.throws(() => works.addProject(' \t'), /프로젝트 이름을 적어 주세요/)
  assert.equal(works.addProject('  STEAM \n 수업 '), 'STEAM 수업')
  assert.equal(works.addProject('steam 수업'), 'STEAM 수업')
  assert.equal(works.addProject('계획 ' + '가'.repeat(41)), '계획')
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), ['STEAM 수업', '계획'])
  assert.deepEqual(reopenProjects(works).projects(), works.projects())
  assert.ok(!fs.existsSync(file + '.tmp'))
  for (const broken of ['[', '{}', '[1]']) {
    fs.writeFileSync(file, broken)
    assert.deepEqual(reopenProjects(works).projects(), [])
  }
  fs.writeFileSync(file + '.tmp', '[]')
  works.hermes.stop = async () => {}
  assert.deepEqual(await works.wipe(), [])
  assert.ok(!fs.existsSync(file) && !fs.existsSync(file + '.tmp'))
})

test('프로젝트 관리: 첫 말부터 같은 프로젝트의 사본 폴더와 지난 일을 쓰고 지정한 분류를 지킨다', async t => {
  const works = setup(t), out = fs.mkdtempSync(path.join(os.tmpdir(), 'copies-')), sent = []
  t.after(() => fs.rmSync(out, {recursive: true, force: true}))
  works.setPlace('학년 행사', out)
  works.answer = async (work, prompt) => {
    sent.push(prompt)
    make(works.desk(work, '결과', work.id + '.hwpx'), '행사 계획')
    return '작성했습니다.\n[분류] 다른 업무 | 행사 계획'
  }
  const a = works.start('계획 작성', [], {project: ' 학년   행사 '}); await a.done
  const b = works.start('안내 작성', [], {project: '학년 행사'}); await b.done
  assert.notEqual(a.work.id, b.work.id)
  for (const {work} of [a, b]) {
    assert.deepEqual([work.state, work.project, work.messages.at(-1).text], ['done', '학년 행사', '작성했습니다.'])
    const name = work.id + '.hwpx'
    assert.deepEqual(fs.readFileSync(path.join(out, name)), fs.readFileSync(works.folder(work, '결과', name)))
  }
  assert.deepEqual(works.savedProjects, ['학년 행사'])
  assert.match(sent[1], /이 일의 분류: 학년 행사/)
  assert.match(sent[1], /works_past/)
  works.rename(a.work.id, '직접 정한 제목')
  works.answer = async (_, prompt) => { sent.push(prompt); return '내용을 보완했습니다.' }
  await works.say(a.work.id, '내용 보완')
  assert.equal(a.work.project, '학년 행사')
  assert.match(sent.at(-1), /학년 행사 \| 직접 정한 제목/)
  works.answer = async () => '[분류] 다른 업무 | 행사 계획'
  await works.say(a.work.id, '다른 업무로 옮겨 줘')
  assert.deepEqual([a.work.project, a.work.title], ['다른 업무', '직접 정한 제목'])
})

test('프로젝트 관리: 메인과 하는 일은 옮기지 않고 이동과 해제 뒤 시각과 소속을 유지한다', async t => {
  const works = setup(t)
  works.answer = async () => '알겠습니다.\n[분류] 학년 업무 | 안내'
  const {work, done} = works.start('안내')
  assert.throws(() => works.moveProject(work.id, '체험'), /끝난 뒤에 옮길/)
  await done
  assert.throws(() => works.moveProject('main', '체험'), WorkError)
  assert.deepEqual(works.projects(), ['학년 업무'])
  const at = work.updated
  assert.equal(works.moveProject(work.id, ' 새   행사 '), '새 행사')
  assert.deepEqual([work.project, work.updated, work.shareable], ['새 행사', at, false])
  assert.equal(reopenProjects(works).get(work.id).project, '새 행사')
  assert.equal(works.moveProject(work.id, ''), '')
  assert.deepEqual([work.project, work.updated, reopenProjects(works).projects()], ['', at, ['새 행사']])
  works.answer = async () => '계속하겠습니다.'
  await works.say(work.id, '계속')
  assert.equal(work.project, '')
})

test('프로젝트 관리: 기존 자동 분류와 빈 프로젝트 이름을 바꾸고 사본 폴더와 모든 일을 함께 옮긴다', async t => {
  const works = setup(t)
  works.answer = async () => '완료\n[분류] 행사 | 계획'
  const a = works.start('계획'); await a.done
  const b = works.start('안내'); await b.done
  const times = [a.work.updated, b.work.updated]
  works.setPlace('행사', os.tmpdir())
  works.addProject('STEAM')
  assert.throws(() => works.renameProject('행사', 'steam'), /같은 이름/)
  assert.throws(() => works.renameProject('행사', ' '), WorkError)
  assert.throws(() => works.renameProject('', '체험'), WorkError)
  assert.equal(works.renameProject('행사', ' 행사 '), '행사')
  works.renameProject('STEAM', '수업')
  const doing = works.say(a.work.id, '추가')
  assert.throws(() => works.renameProject('행사', '체험'), /끝난 뒤에 바꿀/)
  await doing
  times[0] = a.work.updated
  assert.equal(works.renameProject(' 행사 ', ' 학년  행사 '), '학년 행사')
  const again = reopenProjects(works)
  assert.deepEqual(again.savedProjects, ['수업', '학년 행사'])
  assert.equal(again.places['학년 행사'], os.tmpdir())
  assert.ok(!Object.hasOwn(again.places, '행사'))
  for (const [i, {work}] of [a, b].entries()) {
    const past = again.get(work.id)
    assert.deepEqual([past.project, past.updated, past.shareable], ['학년 행사', times[i], false])
  }
})

test('프로젝트 관리: 빈 프로젝트와 세션이 있는 프로젝트를 없애도 대화와 문서는 남는다', async t => {
  const works = setup(t)
  works.addProject('빈 곳'); works.dropProject('빈 곳')
  const a = works.start('계획서 작성', [], {project: '행사'})
  assert.throws(() => works.dropProject('행사'), /끝난 뒤에 없앨/)
  await a.done
  const b = works.start('안내문 작성', [], {project: '행사'}); await b.done
  works.setPlace('행사', os.tmpdir())
  const times = [a.work.updated, b.work.updated]
  works.dropProject(' 행사 ')
  const again = reopenProjects(works)
  assert.deepEqual(again.projects(), [])
  assert.ok(!Object.hasOwn(again.places, '행사'))
  for (const [i, {work}] of [a, b].entries()) {
    const past = again.get(work.id)
    assert.deepEqual([past.project, past.updated, past.messages[0].text], ['', times[i], i ? '안내문 작성' : '계획서 작성'])
    assert.ok(fs.existsSync(again.folder(past, '결과', '계획.hwpx')))
  }
})

test('프로젝트 관리: 지정·이동·이름 변경한 학생 이름을 가리고 다른 일의 분류 후보에서 뺀다', async t => {
  const works = setup(t), sent = [], candidates = [], mask = works.guard.mask.bind(works.guard)
  works.guard.mask = (scope, options) => {
    if (options.texts?.projects !== undefined) candidates.push(options.texts.projects)
    return mask(scope, options)
  }
  works.answer = async (_, prompt) => { sent.push(prompt); return '확인했습니다.' }
  const a = works.start('확인', [], {project: '김민준 학생 상담'}); await a.done
  assert.match(sent[0], /이 일의 분류: \[학생\d+\] 학생 상담/)
  works.answer = async (_, prompt) => { sent.push(prompt); return '작성했습니다.\n[분류] 행사 | 계획' }
  const b = works.start('계획'); await b.done
  assert.equal(b.work.shareable, true)
  works.moveProject(b.work.id, '김민준 학생 상담')
  works.answer = async (_, prompt) => { sent.push(prompt); return '확인했습니다.' }
  await works.say(b.work.id, '확인')
  works.renameProject('김민준 학생 상담', '김민준 학생 기록')
  await works.say(a.work.id, '다시 확인')
  const c = works.start('다른 일'); await c.done
  assert.equal(sent.length, 5)
  assert.match(sent[2], /\[학생\d+\] 학생 상담/)
  assert.match(sent[3], /\[학생\d+\] 학생 기록/)
  assert.doesNotMatch(sent.join('\n') + candidates.join('\n'), /김민준/)
  assert.deepEqual(candidates, ['', '', '', '', ''])
})

test('프로젝트 관리: 같은 프로젝트의 새 일도 교사가 직접 가린 이름을 가린다', async t => {
  const works = setup(t), sent = [], project = 'Alex 기록'
  works.answer = async (_, prompt) => { sent.push(prompt); return '확인했습니다.' }
  const a = works.start('확인', [], {project, hide: ['Alex']}); await a.done
  const b = works.start('두 번째 확인', [], {project}); await b.done
  assert.equal(sent.length, 2)
  for (const prompt of sent) {
    assert.doesNotMatch(prompt, /Alex/)
    assert.match(prompt, /이 일의 분류: \[[가-힣]+\d+\] 기록/)
  }
})

test('프로젝트 관리: 첫 전송을 멈추고 고친 말에 예전 임시 제목의 실명이 따라가지 않는다', async t => {
  const works = setup(t), sent = []
  works.answer = async (_, prompt) => { sent.push(prompt); return '확인했습니다.' }
  const {work, done} = works.start('김민준 학생 상담', [], {project: '학년 행사', checked: true})
  const redo = work.messages[0].at
  await works.halt(work.id, redo); await done
  await works.say(work.id, '일정 정리', null, [], {checked: true, redo})
  assert.equal(sent.length, 1)
  assert.doesNotMatch(sent[0], /김민준/)
  assert.equal(work.title, '일정 정리')
})

test('프로젝트 보완: 멈춘 첫 말의 임시 제목은 새 말과 다음 답에도 보내지 않는다', async t => {
  const works = setup(t), sent = []
  works.answer = async (_, prompt) => { sent.push(prompt); return '확인했습니다.' }
  const {work, done} = works.start('보류한 초안 Aylin', [], {project: '행사', checked: true})
  works.stop(work.id); await done
  await works.say(work.id, '일정 정리', null, [], {checked: true})
  await works.say(work.id, '계속')
  assert.equal(sent.length, 2)
  for (const prompt of sent) assert.doesNotMatch(prompt, /보류한 초안|Aylin|undefined/)
})

test('프로젝트 보완: 지난 일 목록과 갈라 낸 일에도 멈춘 임시 제목을 보내지 않는다', async t => {
  const works = setup(t)
  works.answer = async () => '확인했습니다.'
  const {work, done} = works.start('Aylin 보류', [], {project: '행사', checked: true})
  works.stop(work.id); await done
  await works.say(work.id, '일정 정리', null, [], {checked: true})
  const branch = await works.fork(work.id, work.messages.at(-1).at)
  let past, prompt
  works.answer = async (w, p) => { prompt = p; past = await works.hub.answer({do: 'past'}, w.id); return '확인했습니다.' }
  await works.say(branch, '계속')
  assert.ok(past.includes(work.id))
  assert.doesNotMatch(past + prompt, /Aylin/)
})

test('프로젝트 보완: 다른 일에서 직접 가린 말은 자동 분류 후보에도 남지 않는다', async t => {
  const works = setup(t)
  works.answer = async () => '확인했습니다.\n[분류] Aylin 행사 | 안내'
  await works.start('안내').done
  let sent
  works.answer = async (_, prompt) => { sent = prompt; return '확인했습니다.' }
  await works.start('기록', [], {hide: ['Aylin']}).done
  await works.start('다음 일').done
  assert.doesNotMatch(sent, /Aylin/)
})

for (const action of ['이동', '삭제']) test(`프로젝트 보완: 일을 ${action}한 뒤에도 남은 프로젝트 이름에서 직접 가린 말을 뺀다`, async t => {
  const works = setup(t), project = 'Aylin 행사', sent = []
  works.answer = async (_, prompt) => { sent.push(prompt); return '확인했습니다.' }
  const a = works.start('확인', [], {project, hide: ['Aylin']}); await a.done
  if (action === '이동') works.moveProject(a.work.id, '기록')
  else await works.remove([a.work.id])
  assert.ok(works.projects().includes(project))
  await works.start('계획', [], {project}).done
  assert.equal(sent.length, 2)
  assert.doesNotMatch(sent[1], /Aylin/)
  assert.match(sent[1], /이 일의 분류: \[[가-힣]+\d+\] 행사/)
})

test('프로젝트 보완: 첫 답의 분류 줄만으로 지정한 프로젝트를 바꾸거나 바꿨다고 하지 않는다', async t => {
  const works = setup(t)
  works.answer = async () => '[분류] 수업 | 안내문'
  const {work, done} = works.start('수업으로 옮겨 줘', [], {project: '행사'})
  await done
  assert.deepEqual([work.project, work.title], ['행사', '안내문'])
  assert.doesNotMatch(work.messages.at(-1).text, /분류를 바꿨/)
})

test('프로젝트 보완: 두 번째 답부터는 말의 어미와 관계없이 분류 줄을 반영한다', async t => {
  const works = setup(t)
  works.answer = async () => '확인했습니다.'
  const {work, done} = works.start('계획', [], {project: '행사'}); await done
  for (const [text, project] of [['체험학습 프로젝트에 넣어 줘', '체험학습'], ['수업 쪽으로 옮겨 줘', '수업'], ['분류를 바꿔 줘', '학년']]) {
    works.answer = async () => `[분류] ${project} | 안내문`
    await works.say(work.id, text)
    assert.equal(work.project, project)
    assert.ok(work.messages.at(-1).text.includes(project))
  }
})

test('프로젝트 보완: 새 일의 첨부 확인과 밑줄은 같은 프로젝트의 이름표와 직접 가린 말을 쓴다', async t => {
  const works = setup(t), file = path.join(works.root, '자료.txt'), text = 'Aylin 기록'
  works.answer = async () => '확인했습니다.'
  const a = works.start('확인', [], {project: '학년 행사', hide: ['Aylin']}); await a.done
  fs.writeFileSync(file, text)
  const ask = {project: ' 학년   행사 ', materials: true, files: [file]}
  const mask = t.mock.method(works.guard, 'mask'), underline = t.mock.method(works.guard, 'underline')
  const out = await works.check(ask)
  const {spans} = await works.underline({text, project: ask.project})
  assert.doesNotMatch(out.files[0].text, /Aylin/)
  assert.deepEqual(spans.map(([a, b]) => text.slice(a, b)), ['Aylin'])
  assert.ok(mask.mock.calls[0].arguments[1].known.includes(a.work.id))
  assert.ok(underline.mock.calls[0].arguments[0].known.includes(a.work.id))
  const pass = works.approve({...ask, project: '학년 행사', seal: out.seal})
  const b = works.start('정리', ask.files, {...pass, project: ask.project}); await b.done
  assert.equal(b.work.state, 'done')
})

test('프로젝트 보완: 첨부를 살핀 프로젝트와 다른 곳에는 승인하거나 시작하지 못한다', async t => {
  const works = setup(t), file = path.join(works.root, '자료.txt')
  fs.writeFileSync(file, '합성 자료')
  const ask = {project: '행사', materials: true, files: [file]}
  const first = await works.check(ask)
  assert.throws(() => works.approve({...ask, project: '수업', seal: first.seal}), /다시 확인/)
  const next = await works.check(ask), pass = works.approve({...ask, seal: next.seal})
  assert.throws(() => works.start('정리', ask.files, {...pass, project: '수업'}), /다시 확인/)
})

test('프로젝트 보완: IPC가 첨부 확인과 밑줄과 전송 승인에 같은 프로젝트를 넘긴다', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../main.cjs'), 'utf8')
  const table = source.match(/const commands = (\{[\s\S]*?\n\})/)[1], calls = []
  const take = ({project}) => { calls.push(project); return {} }
  const works = {check: take, underline: async ask => take(ask), start: (_, files, options) => ({work: take(options), done: Promise.resolve()}), taken() {}}
  const commands = require('node:vm').runInNewContext('(' + table + ')', {desk: {}, works, chosen() {}, pass: take})
  for (const project of ['행사', 1]) {
    const ask = {project, text: '정리', files: []}
    await commands.check(ask); await commands.underline(ask); await commands.start(ask)
  }
  assert.deepEqual(calls, ['행사', '행사', '행사', '행사', '', '', '', ''])
})

test('프로젝트 보완: 쓰던 글을 저장하고 다시 읽을 때 프로젝트를 보존한다', () => {
  const source = fs.readFileSync(path.join(__dirname, '../desk.cjs'), 'utf8')
  const draftsOf = require('node:vm').runInNewContext('(' + source.match(/function draftsOf[\s\S]*?\n\}/)[0] + ')', {words: () => []})
  const list = ['행사', '', 1].map((project, i) => [i, {text: '초안', project}])
  const restored = draftsOf(JSON.parse(JSON.stringify(draftsOf(list))), true)
  assert.deepEqual(Array.from(restored, ([, d]) => d.project), ['행사', undefined, undefined])
})

test('프로젝트 보완: 첫 첨부 확정 중 꺼져도 가림말이 있는 새 일을 버리고 다시 열린다', async t => {
  const works = setup(t)
  const pending = {...works.get('main'), id: '00000001', project: '행사', hide: ['Aylin'], pendingReview: {fresh: true}}
  fs.mkdirSync(works.folder(pending))
  works.save(pending)
  const back = reopenProjects(works)
  try { assert.deepEqual(back.list().map(w => w.id), ['main']) }
  finally { await back.guard.close() }
})

for (const action of ['이름 변경', '삭제']) test(`프로젝트 보완: 첫 첨부 확정 중에는 프로젝트 ${action} 불가`, async t => {
  const works = setup(t), file = path.join(works.root, '자료.txt'), project = '행사'
  works.answer = async () => '확인했습니다.'
  fs.writeFileSync(file, '합성 자료')
  const ask = {project, materials: true, files: [file]}, {seal} = await works.check(ask)
  const {work, done} = works.start('정리', ask.files, {...works.approve({...ask, seal}), project})
  try {
    assert.ok(work.pendingReview?.fresh)
    assert.throws(() => action === '삭제' ? works.dropProject(project) : works.renameProject(project, '수업'), /끝난 뒤/)
  } finally { await done }
  assert.deepEqual(works.projects(), [project])
})

test('프로젝트 관리: 문서 안의 이동과 프로젝트를 옮기라는 요청을 구분한다', async t => {
  const works = setup(t)
  works.answer = async () => '확인했습니다.\n[분류] 수업 | 안내문'
  const {work, done} = works.start('수업 안내문에서 표를 뒤로 옮겨 줘', [], {project: '행사'})
  await done
  assert.equal(work.project, '행사')
  await works.say(work.id, '수업으로 이동 부탁해')
  assert.equal(work.project, '수업')
})

test('프로젝트 관리: 이동 금지나 제목 변경은 프로젝트를 옮길 근거가 아니다', async t => {
  const works = setup(t)
  works.answer = async () => '확인했습니다.\n[분류] 수업 | 수업'
  const {work, done} = works.start('수업으로 이동하지 마', [], {project: '행사'})
  await done
  assert.equal(work.project, '행사')
  works.answer = async () => '[분류] 행사 | 수업'
  await works.say(work.id, '제목을 수업으로 바꿔 줘')
  assert.equal(work.project, '행사')
  works.answer = async () => '[분류] 수업 | 수업'
  await works.say(work.id, '프로젝트를 수업으로 바꿔 줘')
  assert.equal(work.project, '수업')
})

test('프로젝트 관리: 예전 자동 분류에 공백이 여럿이어도 세션과 사본 폴더를 함께 바꾼다', async t => {
  const works = setup(t)
  works.answer = async () => '확인했습니다.'
  const {work, done} = works.start('확인'); await done
  work.project = '학년  행사'
  works.setPlace(work.project, os.tmpdir())
  works.renameProject(works.projects()[0], '가을 행사')
  assert.deepEqual(works.projects(), ['가을 행사'])
  assert.equal(work.project, '가을 행사')
  assert.equal(works.places['가을 행사'], os.tmpdir())
})

test('프로젝트 관리: 공백만 다른 옛 분류가 둘이면 고른 항목만 바꾼다', async t => {
  const works = setup(t)
  works.answer = async () => '확인했습니다.'
  const a = works.start('첫째'); await a.done
  const b = works.start('둘째'); await b.done
  a.work.project = '학년  행사'; b.work.project = '학년 행사'
  works.renameProject(a.work.project, '가을 행사')
  assert.deepEqual([a.work.project, b.work.project], ['가을 행사', '학년 행사'])
})

test('프로젝트 관리: 다른 PC로 빈 프로젝트도 옮기고 사본 폴더 경로는 옮기지 않는다', async t => {
  const move = require('../move.cjs'), old = setup(t), fresh = setup(t)
  const file = path.join(old.root, '..', '시험.athena')
  old.addProject('새 학기'); old.setPlace('새 학기', os.tmpdir())
  await move.pack(old, file, '프로젝트 옮기기 시험', '0.1.0')
  const got = await move.unpack(fresh, file, '프로젝트 옮기기 시험', '0.1.0')
  assert.deepEqual(await move.apply(fresh, got), [])
  const next = reopenProjects(fresh)
  assert.deepEqual(next.projects(), ['새 학기'])
  assert.ok(!Object.hasOwn(next.places, '새 학기'))
})

test('프로젝트 관리: IPC가 인자를 넘기고 두 메뉴는 선택한 동작만 돌려준다', async () => {
  // Electron을 띄우지 않고 명령 표만 읽는다.
  const source = fs.readFileSync(path.join(__dirname, '../main.cjs'), 'utf8')
  const table = source.match(/const commands = (\{[\s\S]*?\n\})/)[1]
  const work = {id: 'one', project: '행사', state: 'done'}, calls = []
  const works = {get: () => work, list: () => [work], projects: () => ['행사', '수업'],
    start: (_text, _files, options) => { calls.push(options.project); return {work, done: Promise.resolve()} }, taken() {}}
  for (const key of ['addProject', 'renameProject', 'dropProject', 'moveProject']) works[key] = (...args) => calls.push([key, ...args])
  let items
  const Menu = {buildFromTemplate: rows => ({popup() { items = rows }})}
  const commands = require('node:vm').runInNewContext('(' + table + ')', {desk: {}, works, Menu, win: {}, chosen() {}, pass: () => ({})})
  for (const project of ['행사', 1]) assert.equal(await commands.start({text: '계획', files: [], project}), work.id)
  assert.deepEqual(calls, ['행사', ''])
  assert.deepEqual(commands.projects(), ['행사', '수업'])
  commands.addProject({name: '연수'}); commands.renameProject({from: '연수', to: '수업'})
  commands.moveProject({id: 'one', project: '수업'}); commands.dropProject({name: '행사'})
  assert.deepEqual(calls.slice(2), [['addProject', '연수'], ['renameProject', '연수', '수업'], ['moveProject', 'one', '수업'], ['dropProject', '행사']])
  const item = (name, rows = items) => rows.find(row => row.label === name)
  for (const [name, result] of [['수업', {move: '수업'}], ['새 프로젝트로 옮기기…', 'move:new'], ['프로젝트에서 빼기', {move: ''}]]) {
    const picked = commands.workMenu({id: 'one'}), rows = item('프로젝트 옮기기').submenu
    assert.equal(item('행사', rows).checked, true)
    assert.equal(item('행사', rows).enabled, false)
    item(name, rows).click()
    assert.deepEqual(structuredClone(await picked), result)
  }
  for (const [name, result] of [['이 프로젝트에서 새 일 시작', 'new'], ['이름 바꾸기', 'rename'], ['사본 폴더 정하기', 'place'], ['프로젝트 없애기', 'drop']]) {
    const picked = commands.projectMenu({name: '행사'})
    item(name).click()
    assert.equal(await picked, result)
  }
  work.state = 'working'
  const menu = commands.workMenu({id: 'one'})
  assert.equal(item('프로젝트 옮기기').enabled, false)
  item('이름 바꾸기').click(); assert.equal(await menu, 'rename')
  const project = commands.projectMenu({name: '행사'})
  assert.equal(item('프로젝트 없애기').enabled, false)
  item('사본 폴더 정하기').click(); assert.equal(await project, 'place')
})

test('프로젝트 사본은 교체 가능한 결과 파일 대신 불변 판에서 복사한다', async t => {
  const {works, work, spot} = await begin(t), out = fs.mkdtempSync(path.join(os.tmpdir(), 'copies-'))
  t.after(() => fs.rmSync(out, {recursive: true, force: true}))
  works.setPlace(work.project, out)
  const copy = fs.copyFileSync
  let copied
  t.mock.method(fs, 'copyFileSync', (from, to, flags) => {
    if (path.dirname(to) === out) copied = from
    return copy(from, to, flags)
  })
  works.answer = fix(spot)
  await works.say(work.id, '28명으로', spot)
  assert.equal(copied, works.folder(work, '판', work.documents[0].versions.at(-1).file))
})

const FONT = path.join(__dirname, '..', 'fonts', 'IBMPlexSansKR-Regular.woff2') // 시험 그림에 쓰는 글자. 앱에 든 글꼴이라 윈도가 아니어도 같다

test('맡긴 일은 분류되고, 짚은 한 곳만 새 판에서 바뀌고, 되돌릴 수 있다', async t => {
  const {works, work, spot, first, second, result} = await begin(t)
  assert.deepEqual([work.project, work.title, work.state, work.messages.at(-1).text], ['체험학습', '계획서', 'done', '만들었습니다.'])
  let tools; works.answer = (w, p, o) => { tools = o.tools; return fix(spot)() }
  await works.say(work.id, '28명으로', spot)
  assert.equal(tools, false)
  const {spots} = await works.view(work.id, '계획.hwpx')
  assert.deepEqual([spots[first], spots[second]], ['30명', '28명'])
  await works.restore(work.id, '계획.hwpx', 1)
  const versions = work.documents[0].versions
  assert.equal(versions.length, 3); assert.equal(versions[2].hash, versions[0].hash)
  assert.deepEqual(fs.readFileSync(result), fs.readFileSync(works.folder(work, '판', versions[0].file)))
  assert.equal(new Works(works.root, {desk: works.deskRoot, command: NO_HERMES}).get(work.id).documents[0].versions.length, 3)
})
test('한글에서 고친 판은 확인 창에 함께 보이고 다시 바뀌면 확인 없이 나가지 않는다', async t => {
  const {works, work, result} = await begin(t), ask = {id: work.id, text: '다시 읽어 줘', hide: ['코드숲']}
  works.answer = async () => '읽었습니다.'
  make(result, '코드숲 010-1234-5678')
  const first = await works.check(ask)
  assert.equal(first.files[0]?.name, '계획.hwpx'); assert.doesNotMatch(first.files[0].text, /코드숲|1234/)
  make(result, '다시 저장한 코드숲')
  assert.throws(() => works.approve({...ask, seal: first.seal}), /다시 확인/)
  const seen = await works.check(ask), pass = works.approve({...ask, seal: seen.seal})
  make(result, '최종 코드숲')
  await works.say(work.id, ask.text, null, [], pass)
  assert.equal(work.sent, 1); assert.match(work.messages.at(-1).text, /확인/)
  await works.say(work.id, '다시', null, [], {via: true})
  assert.equal(work.sent, 1)
  const last = await works.check(ask)
  assert.match(last.files[0].text, /최종/)
  await works.say(work.id, ask.text, null, [], works.approve({...ask, seal: last.seal}))
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  const sent = JSON.stringify(works.sentItem(work.id, 2).files)
  assert.match(sent, /최종/); assert.doesNotMatch(sent, /코드숲/)
  assert.deepEqual(fs.readdirSync(works.folder(work, '자료')), [])
  assert.deepEqual((await works.check(ask)).files, [])
})
test('보호를 끈 일에서는 한글에서 고친 판을 확인 없이 그대로 읽는다', async t => {
  const works = setup(t), {work, done} = works.start('계획서', [], {protect: false})
  await done
  make(works.folder(work, '결과', '계획.hwpx'), '김민준 010-1234-5678')
  works.answer = async () => '읽었습니다.'
  await works.say(work.id, '다시 읽어 줘')
  assert.match(JSON.stringify(works.sentItem(work.id, 2).files), /김민준 010-1234-5678/)
})
test('확인하지 않은 한글 수정본을 되돌려 꺼내도 보내기 전에 확인한다', async t => {
  const {works, work, result} = await begin(t)
  make(result, '직접 고친 글')
  works.absorb(work)
  await works.restore(work.id, '계획.hwpx', 1)
  await works.restore(work.id, '계획.hwpx', 2)
  const ask = {id: work.id, text: '읽어 줘'}
  assert.match((await works.check(ask)).files[0]?.text || '', /직접 고친 글/)
})
test('짚은 곳의 글자 모양과 정렬을 바꾸면 글은 그대로 두고 새 판을 만든다', async t => {
  const {works, work, spot, first, second} = await begin(t)
  let prompt = ''
  works.answer = async (w, said) => { prompt = said; return JSON.stringify({edits: [], formats: [{spot: second, text: '30', bold: true, underline: true, size: 16}, {spot: second, align: '가운데'}], note: '굵게 했습니다.'}) }
  await works.say(work.id, '굵게 밑줄', spot)
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  assert.match(prompt, /"formats"/)
  const {spots, html, version} = await works.view(work.id, '계획.hwpx')
  assert.equal(version, 2); assert.deepEqual([spots[first], spots[second]], ['30명', '30명'])
  assert.match(html, /font-size: 16\.00pt[^"]*font-weight: bold[^>]*>30</)
  works.answer = async () => JSON.stringify({edits: [], formats: [{spot: '9.9', bold: true}], note: ''})
  await works.say(work.id, '굵게', {...spot, version: 2})
  assert.equal(work.state, 'failed'); assert.equal(work.documents[0].versions.length, 2)
  assert.throws(() => parseEdits('{"edits":[],"formats":[{"spot":"0.2","bold":true}]}', {'0.1': '있는 글'}), WorkError)
})
test('짚은 뒤 한글에서 저장하면 다른 자리를 고치지 않고 다시 짚게 한다', async t => {
  const {works, work, spot, result} = await begin(t)
  make(result, '앞에 넣은 글', '30명', '30명')
  works.answer = () => assert.fail('AI에 묻지 않아야 한다')
  await works.say(work.id, '28명으로', spot)
  assert.equal(work.state, 'failed'); assert.match(work.messages.at(-1).text, /다시 선택해/)
  assert.equal(work.documents[0].versions.length, 2)
})
test('고치는 사이 한글에서 저장한 내용은 남는다', async t => {
  const {works, work, spot, result} = await begin(t)
  works.answer = async () => { make(result, '교사가 방금 저장'); return fix(spot)() }
  await works.say(work.id, '28명으로', spot)
  const {spots} = await works.view(work.id, '계획.hwpx')
  assert.ok(Object.values(spots).includes('교사가 방금 저장')); assert.equal(work.state, 'failed')
})
test('파일을 바꾸기 직전에 저장한 내용도 덮어쓰지 않는다', async t => {
  const {works, work, result} = await begin(t), absorb = works.absorb
  works.absorb = function (...a) { const out = absorb.apply(this, a); make(result, '마지막 순간 저장'); works.absorb = absorb; return out }
  await assert.rejects(works.restore(work.id, '계획.hwpx', 1), WorkError)
  assert.ok(Object.values((await document({do: 'read', path: result})).spots).includes('마지막 순간 저장'))
  works.absorb(work); assert.equal(work.documents[0].versions.length, 2)
})
test('이름의 대소문자만 달라져도 지난 판이 남고, 저장하다 만 파일은 판이 되지 않는다', async t => {
  const {works, work, result} = await begin(t), folder = path.dirname(result)
  fs.writeFileSync(path.join(folder, '깨짐.hwpx'), 'PK 아직 쓰는 중')
  make(path.join(folder, 'Report.hwpx'), '첫 글'); works.absorb(work)
  assert.deepEqual(work.waiting, ['깨짐.hwpx'])
  fs.rmSync(path.join(folder, 'Report.hwpx')); make(path.join(folder, 'report.hwpx'), '다음 글'); works.absorb(work)
  if (process.platform === 'win32') {
    assert.deepEqual(work.documents.map(d => [d.name, d.versions.length]), [['계획.hwpx', 1], ['Report.hwpx', 2]])
    assert.ok(Object.values((await works.view(work.id, 'Report.hwpx', 1)).spots).includes('첫 글'))
  }
})
test('바꾸다 끊겨 옮겨 둔 파일은 다음에 제자리로 돌아오고, 새로 저장한 파일은 덮지 않는다', async t => {
  const {works, work, result} = await begin(t), aside = works.folder(work, '판', '계획.hwpx', '옮김-x')
  const before = fs.readFileSync(result)
  fs.renameSync(result, aside); works.absorb(work)
  assert.deepEqual(fs.readFileSync(result), before); assert.ok(!fs.existsSync(aside)); assert.equal(work.documents[0].versions.length, 1)
  make(aside, '끊기기 전 저장'); make(result, '끊긴 뒤 저장'); works.absorb(work)
  assert.ok(!fs.existsSync(aside)); assert.equal(work.documents[0].versions.length, 3)
  assert.ok(Object.values((await works.view(work.id, '계획.hwpx')).spots).includes('끊긴 뒤 저장'))
  assert.ok(Object.values((await works.view(work.id, '계획.hwpx', 2)).spots).includes('끊기기 전 저장'))
})
test('답이 온 뒤 멈춰도 새 판을 만들지 않는다', async t => {
  const {works, work, spot} = await begin(t)
  works.answer = async () => { setTimeout(() => works.stop(work.id), 1); return fix(spot)() }
  await works.say(work.id, '28명으로', spot)
  assert.equal(work.state, 'stopped'); assert.equal(work.documents[0].versions.length, 1)
})
test('보내기 전에 막히면 보낸 기록이 없고, 답을 못 받으면 그렇게 남는다', async t => {
  const works = setup(t); works.ask = async () => { throw new WorkError('연결하지 못했습니다.') }
  const {work, done} = works.start('일정 알려 줘'); await done
  assert.deepEqual([work.sent, work.messages[0].sent], [0, undefined])
  works.ask = async (w, p, o) => { o.onSend(); o.onUsed([{name: 'web_search', args: {query: '경주 날씨'}, result: '맑음'}]); throw new WorkError('AI가 답을 끝내지 못했습니다.') }
  await works.say(work.id, '다시')
  assert.equal(work.messages[2].answered, false)
  const {used} = works.sentItem(work.id, work.messages[2].sent[0]); assert.deepEqual([used[0].label, used[0].args.query], ['웹에서 찾는 중', '경주 날씨'])
})
test('말로 시키면 프로젝트와 제목이 실제로 바뀐다', async t => {
  const {works, work} = await begin(t); let asked
  works.answer = async (_, prompt) => { asked = prompt; return '옮겼습니다.\n[분류] 학년 업무 | 계획서' }
  await works.say(work.id, '학년 업무로 옮겨 줘')
  assert.match(asked, /이 일의 분류: 체험학습 \| 계획서/); assert.deepEqual([work.project, work.messages.at(-1).text], ['학년 업무', '옮겼습니다.'])
})
test('이름을 줄일 때 전화번호, 긴 낱말, 가명 표시를 쪼개지 않는다', async t => {
  const works = setup(t), phone = '010-1234-5678', word = '가'.repeat(60)
  works.answer = async () => `정리했습니다.\n[분류] 학년 업무 ${word} | ${'기록 '.repeat(19)}[학생123]`
  const {work, done} = works.start('기록 '.repeat(7) + phone)
  const first = work.title
  await done
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  const title = work.title, renamed = works.rename(work.id, '기록 '.repeat(17) + phone).title
  for (const [name, limit] of [[first, 30], [work.project, 40], [title, 60], [renamed, 60]]) {
    assert.ok(name.length <= limit); assert.match(name, /^(기록|학년 업무)/); assert.doesNotMatch(name, /010|가|\[/)
  }
  // 띄어 쓴 번호를 뺄 때 바로 앞의 영숫자 낱말도 일부만 남기지 않는다.
  const mixed = works.rename(work.id, '기록 '.repeat(13) + '아이디abc123 010 1234 5678').title
  assert.match(mixed, /^기록/); assert.doesNotMatch(mixed, /010|아이디(?!abc123)/)
})
test('짚어 고친 사실이 다른 문서에도 있으면 이어서 맞추고, 못 맞추면 알린다', async t => {
  const works = setup(t)
  works.answer = async work => { make(works.desk(work, '결과', '계획.hwpx'), '30명'); make(works.desk(work, '결과', '가정통신문.hwpx'), '대상 30명'); return '만들었습니다.' }
  const {work, done} = works.start('계획서와 가정통신문'); await done
  const at = async () => { const {spots, version} = await works.view(work.id, '계획.hwpx'), spot = Object.keys(spots).find(k => spots[k].endsWith('명')); return {document: '계획.hwpx', version, spot, text: spots[spot]} }
  const spot = await at(), prompts = []
  works.answer = async (w, prompt, {tools}) => {
    prompts.push(prompt)
    if (tools === false) return JSON.stringify({edits: [{spot: spot.spot, before: '30명', after: '28명'}], note: '고쳤습니다.', related: '인원이 30명에서 28명으로 바뀜'})
    make(works.desk(w, '결과', '가정통신문.hwpx'), '대상 28명'); return '통신문도 맞췄습니다.'
  }
  await works.say(work.id, '28명으로', spot)
  assert.match(prompts[0], /다른 문서도 있다: 가정통신문\.hwpx/); assert.match(prompts[1], /30명에서 28명/); assert.equal(work.messages.findLast(m => m.who === 'teacher').sent.length, 2)
  const last = work.messages.at(-1); assert.deepEqual(last.documents.map(d => d.name), ['계획.hwpx', '가정통신문.hwpx']); assert.match(last.text, /고쳤습니다[^]*맞췄습니다/)
  const next = await at()
  works.answer = async (w, prompt, {tools}) => { if (tools !== false) throw new WorkError('너무 오래 걸려 멈췄습니다.'); return JSON.stringify({edits: [{spot: next.spot, before: '28명', after: '27명'}], note: '고쳤습니다. [전화99] [학생99]는', related: '인원이 바뀜'}) }
  await works.say(work.id, '27명으로', next)
  // 다른 문서를 맞추지 못하면 끝난 일로 두지 않는다. 짚은 문서는 고친 대로 남고, 다시 하면 남은 것만 시킨다.
  assert.equal(work.state, 'failed'); assert.match(work.messages.at(-2).text, /\[전화99\], \[학생99\]/); assert.match(work.messages.at(-1).text, /다른 문서는 맞추지 못했습니다/)
  assert.equal(work.fail.again, '다시 하기'); assert.equal((await works.view(work.id, '계획.hwpx')).version, 3)
  works.answer = async (w, prompt, {tools}) => { assert.notEqual(tools, false); prompts.push(prompt); make(works.desk(w, '결과', '가정통신문.hwpx'), '대상 27명'); return '통신문도 맞췄습니다.' }
  await works.retry(work.id)
  assert.equal(work.state, 'done'); assert.match(prompts.at(-1), /방금 "계획\.hwpx"에서 한 곳을 선택해 고쳤고[^]*"28명" → "27명"/); assert.equal((await works.view(work.id, '계획.hwpx')).version, 3)
})
test('다른 문서를 맞추다 AI가 못 맞춘 문서가 있다고 알리면 답은 보이되 끝난 일로 두지 않는다', async t => {
  const works = setup(t)
  works.answer = async work => { make(works.desk(work, '결과', '계획.hwpx'), '30명'); make(works.desk(work, '결과', '가정통신문.hwpx'), '대상 30명'); make(works.desk(work, '결과', '명단.hwpx'), '모두 30명'); return '만들었습니다.' }
  const {work, done} = works.start('계획서와 가정통신문, 명단'); await done
  const {spots} = await works.view(work.id, '계획.hwpx'), spot = Object.keys(spots).find(k => spots[k] === '30명'), prompts = []
  const missed = '명단은 줄을 빼야 해서 고치지 못했습니다.\n```정리\n{"못 맞춘 문서": ["명단.hwpx"]}\n```'
  works.answer = async (w, prompt, {tools}) => {
    prompts.push(prompt)
    if (tools === false) return JSON.stringify({edits: [{spot, before: '30명', after: '28명'}], note: '고쳤습니다.', related: '인원이 30명에서 28명으로 바뀜'})
    make(works.desk(w, '결과', '가정통신문.hwpx'), '대상 28명'); return '통신문은 맞췄습니다. ' + missed
  }
  await works.say(work.id, '28명으로', {document: '계획.hwpx', version: 1, spot, text: '30명'})
  assert.match(prompts[1], /"못 맞춘 문서"/)
  const [answer, fail] = work.messages.slice(-2)
  assert.equal(work.state, 'failed'); assert.equal(work.fail.again, '다시 하기'); assert.match(fail.text, /맞추지 못한 문서가 있습니다: 명단\.hwpx/)
  assert.match(answer.text, /고쳤습니다[^]*통신문은 맞췄습니다[^]*고치지 못했습니다/); assert.doesNotMatch(answer.text, /정리/); assert.deepEqual(answer.documents.map(d => d.name), ['계획.hwpx', '가정통신문.hwpx'])
  // 다시 해도 또 못 맞췄다고 하면 끝난 일이 되지 않고, 맞추면 끝난다.
  works.answer = async () => '```정리\n{"못 맞춘 문서": ["명단.hwpx"]}\n```'
  await works.retry(work.id)
  assert.equal(work.state, 'failed'); assert.equal(work.messages.at(-2).text, '맞추지 못한 문서가 있습니다.'); assert.match(work.fail.text, /명단\.hwpx/); assert.match(work.fail.resume.text, /"30명" → "28명"/)
  works.answer = async w => { make(works.desk(w, '결과', '명단.hwpx'), '모두 28명'); return '명단도 맞췄습니다.' }
  await works.retry(work.id)
  assert.equal(work.state, 'done'); assert.deepEqual(work.messages.at(-1).documents.map(d => d.name), ['명단.hwpx'])
})
test('ChatGPT 로그인 파일이 있는데 읽지 못하면 끊긴 것으로 보지 않는다', async t => {
  const works = setup(t), file = works.hermes.home('auth.json')
  assert.ok(!works.hermes.connected()) // 파일이 없으면 로그인이 없다
  fs.writeFileSync(file, JSON.stringify({credential_pool: {'openai-codex': [{last_status: 'ok'}]}}))
  assert.ok(works.hermes.connected())
  fs.writeFileSync(file, '{"credential_pool": {"openai-co') // 헤르메스가 쓰는 중
  assert.ok(works.hermes.connected()); assert.equal(works.hermes.spent(), null)
  // 끊을 때는 읽은 척하지 않는다. 계정이 남았는지 알 수 없으면 끊었다고 하지 않는다.
  assert.equal(await works.hermes.disconnect([process.execPath, '-e', '']), false)
  fs.rmSync(file); assert.ok(!works.hermes.connected())
  // 다른 문서 맞추기가 아닌 보통 일은 이 값을 적어도 끝난 일이다.
  works.answer = async () => '했습니다.\n```정리\n{"못 맞춘 문서": ["x.hwpx"]}\n```\n[분류] 가 | 나'
  const {work, done} = works.start('보통 일'); await done; assert.equal(work.state, 'done')
})
test('일을 지우면 자료와 문서, AI가 보던 사본, 메인 대화에 보였던 결과가 함께 없어진다', async t => {
  const {works, work} = await begin(t), main = works.get('main'), {work: other, done} = works.start('다른 일'); await done
  main.messages.push({who: 'work', work: work.id, text: '만들었습니다.', at: 'x'}, {who: 'work', work: other.id, text: '남는 일', at: 'x'})
  await assert.rejects(works.remove(['main']), /메인 대화/)
  const hold = works.start('하는 중'); await assert.rejects(works.remove([hold.work.id]), /끝나거나 멈춘 뒤/); await hold.done
  assert.deepEqual(await works.remove([work.id]), [work.id])
  assert.equal(fs.existsSync(works.folder(work)), false); assert.equal(fs.existsSync(works.desk(work)), false)
  assert.deepEqual(main.messages.map(m => m.work), [other.id]); assert.throws(() => works.get(work.id), /없는 일/)
  const again = new Works(works.root, {desk: works.deskRoot, command: NO_HERMES}); assert.equal(again.works.has(work.id), false); assert.equal(again.works.has(other.id), true)
  const third = works.start('셋째'); await third.done; fs.rmSync(works.folder(third.work), {recursive: true}) // 옮기지 못하는 일
  await assert.rejects(works.remove([other.id, third.work.id]), /^Error: 1개는 지웠습니다\. /); assert.equal(works.works.has(other.id), false)
})
test('기록 하나가 깨져도 다른 일은 열리고, 깨진 것은 지우지 않고 옮겨 둔다', async t => {
  const {works, work} = await begin(t), {work: broken, done} = works.start('깨질 일'); await done
  const main = works.get('main'); main.messages.push({who: 'told', work: broken.id, text: '시킨 말', at: 'x', open: true}); works.save(main) // 메인이 시킨 일이 깨졌다
  fs.writeFileSync(works.folder(broken, 'work.json'), '{"title": "깨')
  fs.mkdirSync(path.join(works.root, '.지움-남은것')); fs.mkdirSync(path.join(works.deskRoot, '.지움-남은것'))
  const again = new Works(works.root, {desk: works.deskRoot, command: NO_HERMES})
  assert.deepEqual(again.broken, [broken.id]); assert.equal(again.get(work.id).title, '계획서'); assert.equal(again.get('main').messages[0].open, false)
  const kept = fs.readdirSync(works.root).find(name => name.startsWith(`.읽지 못함-${broken.id}-`))
  assert.equal(fs.readFileSync(path.join(works.root, kept, 'work.json'), 'utf8'), '{"title": "깨'); assert.equal(fs.existsSync(works.folder(broken)), false)
  assert.equal(fs.existsSync(path.join(works.root, '.지움-남은것')) || fs.existsSync(path.join(works.deskRoot, '.지움-남은것')), false)
  assert.deepEqual(new Works(works.root, {desk: works.deskRoot, command: NO_HERMES}).broken, []) // 다음에 켤 때는 다시 알리지 않는다
})
test('글자는 맞아도 속이 빈 기록은 읽지 못한 것으로 옮겨 두고 시작한다', t => {
  const works = setup(t), put = (id, work) => { fs.mkdirSync(path.join(works.root, id), {recursive: true}); fs.writeFileSync(path.join(works.root, id, 'work.json'), JSON.stringify({id, title: '빈 일', updated: 'x', messages: [], documents: [], ...work})) }
  put('main', {messages: [null]}); put('1', {documents: [{versions: [{}]}]})
  const again = new Works(works.root, {desk: works.deskRoot, command: NO_HERMES})
  assert.deepEqual(again.broken.sort(), ['1', 'main']); assert.equal(again.get('main').messages.length, 0)
})
test('메인 기록이 깨지면 보낸 기록까지 폴더째 옮기고 새 메인 대화로 시작한다', async t => {
  const works = setup(t)
  fs.mkdirSync(works.folder({id: 'main'}, '보낸 것'), {recursive: true}); fs.writeFileSync(works.folder({id: 'main'}, '보낸 것', '1.json'), '옛 기록'); fs.writeFileSync(works.folder({id: 'main'}, 'work.json'), '')
  const again = new Works(works.root, {desk: works.deskRoot, command: NO_HERMES}), kept = fs.readdirSync(works.root).find(name => name.startsWith('.읽지 못함-main-'))
  assert.deepEqual(again.broken, ['main']); assert.equal(again.get('main').messages.length, 0)
  assert.equal(fs.readFileSync(path.join(works.root, kept, '보낸 것', '1.json'), 'utf8'), '옛 기록'); assert.equal(fs.existsSync(works.folder({id: 'main'}, '보낸 것')), false)
})
test('다른 문서를 맞추기 전에 짚은 문서를 되돌렸으면 지난 변경을 다시 퍼뜨리지 않는다', async t => {
  const works = setup(t)
  works.answer = async work => { make(works.desk(work, '결과', '계획.hwpx'), '30명'); make(works.desk(work, '결과', '가정통신문.hwpx'), '대상 30명'); return '만들었습니다.' }
  const {work, done} = works.start('계획서와 가정통신문'); await done
  const {spots} = await works.view(work.id, '계획.hwpx'), spot = Object.keys(spots).find(k => spots[k] === '30명')
  works.answer = async (w, prompt, {tools}) => { if (tools !== false) throw new TypeError('파일을 읽다 난 오류'); return JSON.stringify({edits: [{spot, before: '30명', after: '27명'}], note: '고쳤습니다.', related: '인원이 30명에서 27명으로 바뀜'}) }
  await works.say(work.id, '27명으로', {document: '계획.hwpx', version: 1, spot, text: '30명'})
  assert.equal(work.state, 'failed'); assert.match(work.fail.resume.text, /"30명" → "27명"[^]*금액까지 맞춰/); assert.equal(work.fail.again, '다시 하기') // 앱의 오류로 멈춰도 남은 것만 다시 시킬 수 있다
  await works.restore(work.id, '계획.hwpx', 1)
  works.answer = () => assert.fail('AI에 묻지 않아야 한다')
  assert.throws(() => works.retry(work.id), /문서가 바뀌어/); assert.equal(work.fail.again, undefined)
})
test('지운 것을 비우면 남겨 둔 파일까지 없어지고 다른 것은 그대로다', t => {
  const works = setup(t), data = path.join(works.root, '..'), kept = path.join(data, '지운 것')
  assert.equal(works.kept(), 0); works.emptyKept()
  fs.mkdirSync(path.join(kept, '옛 스킬-1'), {recursive: true}); fs.writeFileSync(path.join(kept, '옛 스킬-1', 'SKILL.md'), 'x'); fs.writeFileSync(path.join(kept, '1 옛 양식.hwpx'), 'x')
  assert.equal(works.kept(), 2)
  works.emptyKept()
  assert.equal(works.kept(), 0); assert.equal(fs.existsSync(kept), false); assert.ok(fs.existsSync(works.root))
})
test('모두 지우면 일과 배운 것, 설정, 엔진 자리가 없어진다', async t => {
  const {works, work} = await begin(t), data = path.join(works.root, '..')
  works.hermes.stop = async () => {}
  fs.writeFileSync(path.join(data, 'AI.json'), '{}'); fs.mkdirSync(path.join(data, '학교 양식')); fs.writeFileSync(path.join(data, '남의 것.txt'), '')
  assert.deepEqual(await works.wipe(), [])
  assert.deepEqual(fs.readdirSync(data), ['남의 것.txt']); assert.equal(fs.existsSync(works.deskRoot), false)
})
test('답 끝의 정리 블록은 떼어 따로 두고, 틀린 모양이면 글만 남긴다', () => {
  const {summary} = require('../work.cjs')
  const block = body => `고쳤습니다.\n\n\`\`\`정리\n${body}\n\`\`\`\n`
  const made = summary(block(JSON.stringify({숫자: [{무엇: '입장료', 전: '434,000원', 후: '406,000원', 까닭: '7,000원 × 58명'}, {무엇: '빈 것'}], '정할 것': [{물음: '5명 그대로 둘까요?', 까닭: '기준을 못 찾음', 고르기: ['그대로', 3, {}]}]})))
  assert.equal(made.text, '고쳤습니다.'); assert.equal(made.numbers.length, 1); assert.equal(made.numbers[0].why, '7,000원 × 58명')
  assert.deepEqual(made.asks[0].choices.map(c => c.label), ['그대로', '3']); assert.match(made.asks[0].choices[0].say, /5명 그대로 둘까요\? → 그대로/)
  for (const bad of ['{망가짐', 'null', '[]', '{"숫자": 3, "정할 것": {}}']) assert.deepEqual(summary(block(bad)), {text: '고쳤습니다.', numbers: [], asks: []})
  assert.deepEqual(summary('그냥 답'), {text: '그냥 답', numbers: [], asks: []})
})
test('헤르메스가 답만 멈추면 끝없이 기다리지 않는다', async t => {
  const {Pipe, Line} = require('../line.cjs'), root = fs.mkdtempSync(path.join(os.tmpdir(), 'line-'))
  const line = new Line({pipe: new Pipe({command: [process.execPath, '-e', 'process.stdin.resume()'], env: process.env, cwd: root}), cwd: root, notes: root, mark: ''})
  t.after(async () => { await line.close(); await line.pipe.close(); fs.rmSync(root, {recursive: true, force: true}) })
  await assert.rejects(line.open(null, 'x', undefined, .2), /답하지 않습니다/)
})
test('늦게 꺼진 앞 연결이 같은 대화를 다시 연 표시를 지우지 않고, 놓은 대화의 도구는 막힌다', async t => {
  const works = setup(t); delete works.connect; delete works.ask; faked(works)
  fs.writeFileSync(works.hermes.home('config.yaml'), 'plugins:\n  enabled: [school-guard]\n')
  Object.assign(process.env, {FAKE_COUNT: path.join(works.root, 'count'), FAKE_BAD: '0', FAKE_TOOL: ''})
  const {work, done} = works.start('짧은 일'); await done
  const note = kind => fs.existsSync(works.hermes.home('school-agent', '대화', `${work.session}.${kind}`)), old = works.pipe, first = works.lines.get(work.id), key = first.room.key
  await first.close(); assert.deepEqual([note('open'), note('deny'), works.tools.rooms.has(key)], [true, true, false]) // 엔진이 하던 말을 이어 가도 쓰지 못한다
  await works.say(work.id, '이어서'); assert.deepEqual([work.state, works.pipe === old, note('deny')], ['done', true, false]) // 같은 연결에서 다시 연다
  old.retire(); await works.lines.get(work.id).close(); assert.equal(note('open'), false)
  await works.say(work.id, '이어서'); assert.equal(note('open'), true); await old.exited; assert.equal(note('open'), true)
  assert.notEqual(works.pipe, old); await works.closeLines(); assert.equal(note('open'), false)
})
test('전체 시간이 길어도 AI가 일하고 있으면 끊지 않고, 오랫동안 아무것도 오지 않으면 끊는다', async t => {
  const works = setup(t); delete works.ask; works.budget = 3
  let quiet = 0, finish, cut = 0
  works.connect = async () => ({quiet: () => quiet, failed: () => null, used: () => [], close() {}, cancel() { cut++; finish({text: '', spoke: false, stopped: true}) }, say: (_, {onSend}) => { onSend(); if (!quiet) setTimeout(() => finish({text: '정리했습니다.\n[분류] 안내 | 안내', spoke: true}), 5000); return new Promise(resolve => { finish = resolve }) }})
  const busy = works.start('오래 걸리는 일'); await busy.done
  assert.equal(busy.work.state, 'done', busy.work.messages.at(-1).text); assert.equal(cut, 0)
  const dead = works.start('멎은 일'); quiet = 4; await dead.done
  assert.deepEqual([dead.work.state, dead.work.fail.kind, cut], ['failed', 'late', 1])
})
test('AI가 답을 쓰는 동안 여기까지 쓴 글을 알리고, 덜 온 이름표와 앱이 읽을 끝부분은 알리지 않는다', async t => {
  const works = setup(t); delete works.ask
  const shown = []; works.on('saying', (id, text) => shown.push(text))
  const line = {saying: '', quiet: () => 0, failed: () => null, used: () => [], close() {}, cancel() {}, say: async (_, {onSend, onTool}) => {
    onSend(); line.saying = '찾아보겠습니다'; await new Promise(resolve => setTimeout(resolve, 700)); line.saying = ''; onTool('web_search: 날씨')
    for (const text of ['운동장에 모', '운동장에 모입니다. 학생A', '운동장에 모입니다. PDF', '운동장에 모입니다. [학', '운동장에 모입니다. 끝.\n```정리\n{"다음"', '운동장에 모입니다. 끝.\n[분류] 안내 |']) { line.saying = text; await new Promise(resolve => setTimeout(resolve, 700)) }
    return {text: '운동장에 모입니다. 끝.\n[분류] 안내 | 모이기', spoke: true}
  }}
  works.connect = async () => line
  const {work, done} = works.start('어디에 모이는지 알려 줘'); await done
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  assert.deepEqual(shown, ['찾아보겠습니다', '', '운동장에 모', '운동장에 모입니다.', '운동장에 모입니다. PDF', '운동장에 모입니다.', '운동장에 모입니다. 끝.'])
})
test('창으로 돌아올 때 그대로인 결과 문서는 다시 읽지 않고, 고쳐 저장한 것은 새 판으로 올린다', async t => {
  const works = setup(t), {work, done} = works.start('표'); await done
  const file = works.folder(work, '결과', '표.pdf')
  fs.writeFileSync(file, '%PDF-1 하나\n%%EOF'); works.absorb(work)
  const read = t.mock.method(fs, 'readFileSync'), times = () => read.mock.calls.filter(c => c.arguments[0] === file).length
  works.absorb(work, undefined, true); assert.equal(times(), 0)
  fs.writeFileSync(file, '%PDF-1 하나 둘\n%%EOF'); works.absorb(work, undefined, true)
  assert.equal(times(), 1); assert.equal(work.documents.find(d => d.name === '표.pdf').versions.length, 2)
})
test('한 일의 도구가 오래 걸려도 다른 일의 도구는 기다리지 않고, 떠난 부탁과 지난 말의 부탁은 뒤늦게 하지 않는다', async t => {
  const works = setup(t), end = {}, ran = []
  let open; const gate = new Promise(resolve => { open = resolve })
  works.answer = work => new Promise(resolve => { end[work.id] = () => resolve('했습니다.\n[분류] 안내 | 안내') })
  works.hermes.runnable = () => ({}); works.box = {run: async ask => { ran.push(ask.args[0]); await gate; return {ok: true, files: []} }}
  const a = works.start('첫째', [], {protect: false}), b = works.start('둘째', [], {protect: false})
  works.rename(a.work.id, '첫째') // 지난 일 목록에는 확정한 제목만 나간다
  while (Object.keys(end).length < 2) await new Promise(r => setTimeout(r, 20))
  const script = (name, gone) => works.hub.answer({do: 'script', path: 'x', skill: 's', script: 'x.py', args: [name]}, a.work.id, gone)
  let left = false
  const first = script('첫 부탁'), away = script('떠난 부탁', () => left), old = script('지난 말의 부탁')
  away.catch(() => {}); old.catch(() => {})
  assert.match(await works.hub.answer({do: 'past', path: 'x'}, b.work.id), /첫째/) // 첫째 일의 스크립트가 도는 중
  left = true; end[a.work.id](); await a.done
  const again = works.say(a.work.id, '이어서'); delete end[a.work.id]; while (!end[a.work.id]) await new Promise(r => setTimeout(r, 20))
  open(); await first
  await assert.rejects(away, /이미 끝나거나 멈춘/); await assert.rejects(old, /이미 끝나거나 멈춘/)
  assert.deepEqual(ran, ['첫 부탁']); assert.equal(works.asking.size, 0)
  end[a.work.id](); end[b.work.id](); await Promise.all([again, b.done])
})
test('도구가 일하는 동안은 조용해도 기다리지만, 두 시간 넘게 소식이 없으면 굳은 것으로 본다. 잠든 시간은 한 번만 뺀다', () => {
  const {Line} = require('../line.cjs'), line = new Line({pipe: {closed: true, lines: new Set()}, cwd: '', notes: '', mark: ''}), ago = min => Date.now() - min * 60000
  line.turn = {heard: ago(50), busy: new Set(['a'])}; assert.equal(line.quiet(), 0)
  line.turn.heard = ago(140); assert.ok(line.quiet() > 1190 && line.quiet() < 1210)
  line.turn = {heard: Date.now(), busy: new Set()}; line.slept(36e5); assert.ok(line.turn.heard <= Date.now())
})
test('다른 일의 가리개를 기다리던 표 작업은 그 사이 일을 멈추면 하지 않는다', async t => {
  const works = setup(t), {work, done} = works.start('표'); await done
  const ran = [], real = works.guard; let free; const wait = new Promise(resolve => { free = resolve })
  works.running.set(work.id, {stopped: false}); fs.writeFileSync(works.desk(work, '결과', '표.xlsx'), '')
  works.guard = {extra: async (scope, method, params, still) => { await wait; still(); ran.push(method); return {text: ''} }}
  const asked = works.hub.answer({do: 'sort', path: '표.xlsx'}, work.id); await new Promise(resolve => setTimeout(resolve, 20))
  works.running.get(work.id).stopped = true; free()
  await assert.rejects(asked, /멈춘 대화/); assert.deepEqual(ran, []); works.guard = real; works.running.delete(work.id)
})
test('문서 엔진이 답하지 않으면 끊고, 다음 부탁은 새로 켜서 한다', async t => {
  const limit = document.limit; t.after(() => { document.limit = limit })
  document.rest(); document.limit = .001
  await assert.rejects(document({do: 'plain', texts: {text: '가'}, files: []}), /너무 오래 걸려/)
  document.limit = limit; let beats = 0
  assert.equal(document.unbeat('{"beat": 3}\r\n{"beat": 3}\n{"id":3}\r\n', () => beats++), '{"id":3}\r\n'); assert.equal(beats, 2)
  assert.equal((await document({do: 'plain', texts: {text: '가'}, files: []})).texts.text, '가')
})
test('기다리던 도구가 떠나면 앱이 안다', async t => {
  const {Hub} = require('../hub.cjs'), http = require('node:http'), file = path.join(os.tmpdir(), `hub-${process.pid}.json`)
  t.after(() => fs.rmSync(file, {force: true}))
  let gone; const asked = new Promise(resolve => { const hub = new Hub((ask, who, left) => { gone = left; resolve(); return new Promise(() => {}) }); hub.open(file, 'a').then(() => {
    const {port, key} = JSON.parse(fs.readFileSync(file, 'utf8')), request = http.request({host: '127.0.0.1', port, method: 'POST'})
    request.on('error', () => {}); request.end(JSON.stringify({key, do: 'x'})); asked.then(() => { assert.equal(gone(), false); request.destroy() })
  }) })
  await asked; for (let n = 0; n < 50 && !gone(); n++) await new Promise(r => setTimeout(r, 20))
  assert.equal(gone(), true)
})
test('여는 중에 멈춘 대화를 새 연결에서 다시 열면, 앞 연결의 늦은 답이 그 대화의 도구를 막지 않는다', async t => {
  const works = setup(t); delete works.connect; delete works.ask; faked(works)
  fs.writeFileSync(works.hermes.home('config.yaml'), 'plugins:\n  enabled: [school-guard]\n')
  const count = path.join(works.root, 'count'); Object.assign(process.env, {FAKE_COUNT: count, FAKE_BAD: '0', FAKE_TOOL: ''})
  const until = async done => { for (let n = 0; n < 250 && !done(); n++) await new Promise(resolve => setTimeout(resolve, 20)); assert.ok(done()) }
  const {work, done} = works.start('짧은 일'); await done; const old = works.pipe
  const busy = works.start('오래 걸리는 일'); await until(() => works.lines.get(busy.work.id)?.turn && busy.work.sent) // 앞 연결을 살려 둔다
  await works.lines.get(work.id).close(); const opens = fs.readFileSync(count, 'utf8'); fs.writeFileSync(count + '.slow', '')
  const stopped = works.connect(work); stopped.catch(() => {}); await until(() => fs.readFileSync(count, 'utf8') !== opens); fs.rmSync(count + '.slow')
  works.lines.get(work.id).close(); await assert.rejects(stopped); old.retire(); assert.equal(old.closed, false)
  await works.say(work.id, '이어서'); assert.equal(work.state, 'done'); assert.notEqual(works.lines.get(work.id).pipe, old)
  await new Promise(resolve => setTimeout(resolve, 1800)); assert.equal(old.closed, false)
  assert.equal(fs.existsSync(works.hermes.home('school-agent', '대화', `${work.session}.deny`)), false); await works.closeLines(); await busy.done
})
test('도구 실행 2분부터 경과 시간을 알리고 병렬 도구가 끝나면 거둔다', async t => {
  const {Line} = require('../line.cjs'), notes = fs.mkdtempSync(path.join(os.tmpdir(), '도구-'))
  t.after(() => fs.rmSync(notes, {recursive: true, force: true}))
  const line = new Line({pipe: {lines: new Set()}, notes})
  const work = {id: '합성', status: '시작'}, works = {running: new Map(), permits: new Map(), connect: async () => line, save() {}, emit() {}}
  t.mock.timers.enable({apis: ['Date', 'setInterval'], now: 10000})
  let finish
  line.request = () => new Promise(resolve => { finish = resolve })
  const done = Works.prototype.ask.call(works, work, '조판', {tools: null, roles: [], budget: 10, live: true})
  await new Promise(resolve => setImmediate(resolve))
  const tool = toolCallId => line.update({sessionUpdate: 'tool_call', toolCallId, title: `hwpx_edit: ${toolCallId}.hwpx`})
  const end = toolCallId => line.update({sessionUpdate: 'tool_call_update', toolCallId, status: 'completed'})
  const tick = seconds => { for (let n = 0; n < seconds; n += 2) t.mock.timers.tick(2000) }
  tool('a'); tick(90); tool('b'); tick(28)
  assert.doesNotMatch(work.status, /분째/)
  tick(2)
  assert.equal(work.status, 'a.hwpx: 문서를 다듬는 중 (2분째)')
  line.hear(); tick(60)
  assert.equal(work.status, 'a.hwpx: 문서를 다듬는 중 (3분째)')
  assert.equal(line.quiet(), 0)
  end('a'); tick(2)
  assert.equal(work.status, 'b.hwpx: 문서를 다듬는 중')
  tick(30)
  assert.equal(work.status, 'b.hwpx: 문서를 다듬는 중 (2분째)')
  end('b'); tick(2)
  assert.equal(work.status, 'b.hwpx: 문서를 다듬는 중')
  tick(2)
  assert.equal(work.status, '다음 할 일을 생각하는 중') // 끝난 도구의 글을 AI가 생각하는 동안 남겨 두지 않는다
  tool('c'); tick(120); end('c')
  line.update({sessionUpdate: 'agent_message_chunk', content: {text: '완료'}})
  tick(2)
  assert.equal(work.status, '답을 쓰는 중')
  finish({usage: {outputTokens: 1}})
  assert.equal(await done, '완료')
})
test('도구마다 무엇을 하는지 다르게 알린다', () => {
  for (const [title, text] of [['skill_view: home-letter', '가정통신문 스킬을 보는 중'], ['skills_list', '알맞은 스킬을 찾는 중'], ['mcp__editor_school_office_work_files', '받은 자료를 살펴보는 중'],
    ['mcp__editor_school_office_file_read: 자료/3학년 명단.csv', '3학년 명단.csv: 자료를 읽는 중'], ['mcp__editor_school_office_sheet_read: 자료/예산.xlsx', '예산.xlsx: 표를 읽는 중'], ['tool_describe', '쓸 도구를 고르는 중'],
    ['mcp__editor_hwpx_school_worksheet_build', '문서를 만드는 중'], ['mcp__editor_hwpx_school_exam_kit_read', '학교 양식을 등록하는 중'], ['mcp__editor_school_office_code_run', '코드를 돌리는 중'],
    ['mcp__editor_hwpx_tools_get_document_text: 결과/계획.hwpx', '계획.hwpx: 문서를 읽는 중'], ['mcp__editor_hwpx_tools_set_list_format', '문서를 다듬는 중'], ['mcp__editor_hwpx_tools_compose_official_draft', '문서를 만드는 중'],
    ['mcp__editor_school_office_05fd584a__hwpx_edit: 결과/계획.hwpx', '계획.hwpx: 문서를 다듬는 중'], ['mcp__editor_school_main_1234abcd__work_tell', '일을 시키는 중'], ['처음 보는 도구', '일하는 중']]) assert.equal(status(title), text, title)
})
test('겹쳐 쓴 도구와 답 쓰기의 시간을 제 단계에 적고, 멈춘 뒤에는 단계를 바꾸지 않는다', async t => {
  const {Line} = require('../line.cjs'), notes = fs.mkdtempSync(path.join(os.tmpdir(), '도구-'))
  t.after(() => fs.rmSync(notes, {recursive: true, force: true}))
  const line = new Line({pipe: {lines: new Set()}, notes}), run = {}
  const work = {id: '합성', status: '시작', clocked: []}, works = {running: new Map([['합성', run]]), permits: new Map(), connect: async () => line, save() {}, emit() {}}
  t.mock.timers.enable({apis: ['Date', 'setInterval'], now: 10000})
  let finish; line.request = () => new Promise(resolve => { finish = resolve })
  const done = Works.prototype.ask.call(works, work, '조판', {tools: null, roles: [], budget: 1000, live: true}); await new Promise(resolve => setImmediate(resolve))
  const tool = (toolCallId, title) => line.update({sessionUpdate: 'tool_call', toolCallId, title}), end = toolCallId => line.update({sessionUpdate: 'tool_call_update', toolCallId, status: 'completed'})
  const wait = async seconds => { for (let n = 0; n < seconds; n += 2) { t.mock.timers.tick(2000); await new Promise(resolve => setImmediate(resolve)) } }
  tool('a', 'file_read'); await wait(2); tool('b', 'sheet_make'); await wait(2); end('b'); await wait(120); end('a'); await wait(120)
  line.update({sessionUpdate: 'agent_message_chunk', content: {text: '완료'}}); await wait(16)
  const at = work.clocked.map(({s, at}) => [s, Math.round((at - 10000) / 1000)])
  assert.deepEqual(at.slice(0, 3), [['자료를 읽는 중', 0], ['엑셀을 만드는 중', 2], ['자료를 읽는 중', 4]])
  assert.deepEqual(at.slice(3).map(([s, sec]) => [s, sec >= 124 && sec <= 128 || sec >= 244 && sec <= 246]), [['다음 할 일을 생각하는 중', true], ['답을 쓰는 중', true]])
  tool('c', 'file_read'); end('c'); run.stopped = true; await wait(20)
  assert.equal(work.status, '자료를 읽는 중')
  finish({usage: {outputTokens: 1}}); await assert.rejects(done, /멈췄/)
})
test('AI가 오래 조용하면 기다린다고 알리고, 다시 일하면 거둔다', async t => {
  const works = setup(t), seen = []; let minutes = 3, finish
  delete works.ask
  works.connect = async () => ({quiet: () => minutes * 60, failed: () => null, used: () => [], close() {}, say: (_, {onSend}) => { onSend(); return new Promise(resolve => { finish = resolve }) }})
  works.on('change', work => { if (/분째/.test(seen.at(-1)) && !/분째/.test(work.status) && work.state === 'working') setTimeout(() => finish({text: '정리했습니다.\n[안내] 안내 | 안내', spoke: true})); seen.push(work.status); if (/분째/.test(work.status)) minutes = 0 })
  const {work, done} = works.start('정리해 줘'); await done
  assert.ok(seen.includes('AI의 답을 3분째 기다리는 중')); assert.equal(work.state, 'done', work.messages.at(-1).text)
})
test('AI가 문서에 없는 글을 대면 거절한다', () => {
  assert.throws(() => parseEdits('{"edits":[{"spot":"0.1","before":"없는 글","after":"x"}]}', {'0.1': '있는 글'}), WorkError)
  assert.throws(() => parseEdits('모르겠습니다', {}), WorkError)
  assert.equal(parseEdits('{"edits":[],"note":"","unsupported":"표 줄 추가"}', {}).note, '표 줄 추가')
})
test('AI에는 가명만 가고, 교사의 문서에는 실명이 돌아온다', async t => {
  const works = setup(t), list = path.join(works.root, '3학년 김민준 명단.csv')
  fs.writeFileSync(list, '학번,성명,보호자 연락처\n30215,김민준,010-1234-5678\n30216,이서연,010-2222-3333\n')
  const prompts = [], secret = /김민준|민준|이서연|서연|30215|1234-5678|2222-3333/
  works.answer = async (work, prompt) => {
    prompts.push(prompt)
    const [name] = fs.readdirSync(works.desk(work, '자료')), csv = fs.readFileSync(works.desk(work, '자료', name), 'utf8')
    assert.doesNotMatch(name + csv, secret)
    const [, number, student, phone] = csv.match(/\n(.+?),(.+?),(.+?)\n/)
    make(works.desk(work, '결과', `${student} 안내.hwpx`), `${student}는 ${phone}로 연락`, number)
    return `${student}와 [전화99]를 적었습니다.\n[분류] 상담 | ${student} 안내`
  }
  const {work, done} = works.start('민준이 안내문 만들어 줘', [list]); await done
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  assert.deepEqual([work.title, work.documents[0].name], ['김민준 안내', '김민준 안내.hwpx'])
  assert.match(work.messages.at(-1).text, /^김민준과[^]*찾지 못한 표시가 답이나 문서에 남아 있습니다: \[전화99\]/)
  const {spots} = await works.view(work.id, '김민준 안내.hwpx')
  assert.ok(Object.values(spots).includes('김민준은 010-1234-5678로 연락'))
  const key = Object.keys(spots).find(k => spots[k].startsWith('김민준은'))
  works.answer = async (_, prompt) => { prompts.push(prompt); const before = prompt.match(/그 자리의 글: (".*")/)[1]; return `{"edits":[{"spot":"${key}","before":${before},"after":${before.replace('연락', '문자')}}],"note":"고침"}` }
  await works.say(work.id, '이서연 말고 김민준한테 문자로', {document: '김민준 안내.hwpx', version: 1, spot: key, text: spots[key]})
  assert.equal((await works.view(work.id, '김민준 안내.hwpx')).spots[key], '김민준은 010-1234-5678로 문자')
  for (const prompt of prompts) assert.doesNotMatch(prompt, secret)
  assert.doesNotMatch(JSON.stringify([works.sentItem(work.id, 1), works.sentItem(work.id, 2)]), secret)
})
test('등록한 양식에서 배운 말이 교사의 말에도 있으면, 먼저 가린 말도 다시 가려 보낸다', async t => {
  const works = setup(t), sent = [], kit = path.join(path.dirname(works.root), '학교 양식', '킷', '가온고')
  fs.mkdirSync(kit, {recursive: true}); make(path.join(kit, '양식.hwpx'), '코드숲 동아리 시험지')
  fs.writeFileSync(path.join(kit, 'kit.json'), JSON.stringify({form: {basename: '양식.hwpx', sha256: ''}})); fs.writeFileSync(path.join(kit, '찾은 말.json'), '["코드숲"]')
  assert.equal(works.school.kits().length, 1)
  works.answer = async (_, prompt) => { sent.push(prompt); return '읽었습니다.\n[분류] 시험 | 시험지' }
  const {work, done} = works.start('코드숲 양식으로 시험지 만들어 줘'); await done
  assert.equal(work.state, 'done', work.messages.at(-1).text); assert.equal(sent.length, 1); assert.doesNotMatch(sent[0], /코드숲/)
})
test('앱이 쓴 안내문의 낱말이 가린 말과 같아도 막히지 않고, 밖에서 온 글에 가리지 못한 말이 있으면 막힌다', async t => {
  const works = setup(t), file = path.join(works.root, '연락.hwpx'), sent = []
  make(file, '학부모 안내', '교사 연락')
  works.answer = async (work, prompt) => { sent.push(prompt); return '읽었습니다.\n[분류] 가정통신문 | 연락' }
  const hide = ['안내', '교사', '학교', '문서', '검토', '자료를', '규칙'] // 모두 앱의 안내문에 나오는 말
  const {work, done} = works.start('학부모 안내 읽어 줘', [file], {hide}); await done
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  assert.match(sent[0], /\(교사의 말\)/); assert.doesNotMatch(sent[0], /학부모 안내/) // 안내문은 그대로, 교사의 말은 가린 채 간다
  assert.doesNotMatch(fs.readFileSync(works.folder(work, '보낸 것', '1.json'), 'utf8').match(/"files":[^]*/)[0], /학부모 안내|교사 연락/)
  await works.say(work.id, '안내 한 번 더'); assert.equal(work.state, 'done', work.messages.at(-1).text)
  // 끼워 넣는 값 하나가 가려지지 않은 채 오면 AI에 보내지 않는다
  const mask = works.guard.mask.bind(works.guard)
  for (const key of ['project', 'title', 'past', 'projects']) {
    works.guard.mask = async (...args) => { const out = await mask(...args); return {...out, texts: {...out.texts, [key]: '학부모 안내'}} }
    const before = sent.length; work.recap = true
    await works.say(work.id, '다시').catch(() => {})
    assert.deepEqual([sent.length, work.state], [before, 'failed'], key); assert.match(work.messages.at(-1).text, /가리지 못한 말이 있어/)
  }
})
test('사본을 다시 가리다 새로 안 이름이 다른 사본에 또 있으면 깨끗해질 때까지 다시 가리고, 끝내 남으면 보내지 않는다', async t => {
  const works = setup(t), files = [1, 2].map(n => path.join(works.root, `점검 ${n}.txt`)); files.forEach((file, n) => fs.writeFileSync(file, `지하 기계실 점검 ${n + 1}권. 연락처 010-0000-000${n + 1}${n ? '' : '\n김민준 학생\n3월 2일 상담에서 우울하다고 말함'}`))
  let sent = 0, dirty = 2; works.answer = async () => { sent++; return '읽었습니다.\n[분류] 시설 | 점검' }
  const check = works.guard.check.bind(works.guard)
  works.guard.check = async (scope, texts, placed = []) => placed.length && dirty-- > 0 ? {left: [`f${dirty === 0 ? 0 : placed.length - 1}`]} : check(scope, texts, placed) // 1권을 다시 가리니 2권이, 2권을 다시 가리니 1권이 걸리는 때처럼 두 번 거듭 남는다
  const {work, done} = works.start('기록을 읽어 줘', files); await done
  assert.equal(work.state, 'done', work.messages.at(-1).text); assert.equal(sent, 1)
  assert.deepEqual(Object.values(work.desk.sources).sort(), files.map(f => path.basename(f))); assert.deepEqual(fs.readdirSync(works.desk(work, '자료')).sort(), files.map(f => path.basename(f))) // 사본이 겹쳐 남지 않는다
  const kept = JSON.parse(fs.readFileSync(works.folder(work, '보낸 것', '1.json'), 'utf8')); assert.deepEqual(kept.files.map(f => f.name).sort(), files.map(f => path.basename(f))); assert.equal(work.messages[0].count.전화, 2); assert.equal(work.messages[0].sensitive, true) // 다시 가리지 않은 것도 보낸 내용에 남는다
  dirty = Infinity; const again = works.start('기록을 읽어 줘', files); await again.done
  assert.equal(again.work.state, 'failed'); assert.match(again.work.messages.at(-1).text, /가리지 못한 자료가 있어/); assert.equal(sent, 1)
})
test('안내문은 끼워 넣은 값을 하나도 빠뜨리지 않고 점검할 글로 알린다', () => {
  const prompts = require('../prompts.cjs'), values = [], v = name => { values.push(`값${name}`); return `값${name}` }
  const texts = new Proxy({}, {get: (_, key) => { const value = `값${String(key)}`; values.push(value); return value }})
  const all = out => { const told = out.told.join('\n'); for (const value of values.splice(0)) if (out.text.includes(value)) assert.ok(told.includes(value), value); assert.doesNotMatch(told, /작업 폴더|안내|교사/); return out.text }
  for (const first of [true, false]) all(prompts.general({out: {texts}, work: {protect: true}, recap: v('지난'), first, forms: [v('양식')], shared: [v('공통')], roles: [{label: '검토', does: v('설명'), skill: v('스킬')}, {label: v('담당'), does: v('하는 일')}], look: true}))
  for (const picked of [[{spot: v('자리')}], [{spot: v('자리')}, {spot: v('자리2')}]]) all(prompts.edit({out: {texts}, work: {protect: true}, picked, masked: {값자리: v('글'), 값자리2: v('글2')}, sheet: true, shown: true, draft: true, others: true, cut: true, material: [{name: v('자료 이름'), text: v('자료 글')}]}))
  assert.match(all(prompts.main({out: {texts}, recap: v('지난'), files: [v('파일')], ended: [v('끝난 일')], shared: true})), /^\(지금까지 나눈 대화\)\n값지난\n\n\(이번에 할 말\)\n\(교사의 말\)\n값text\n/)
})
test('보호를 끄면 학생 정보가 보여도 멈추지 않고 그대로 보내고, 읽지 못하는 파일도 막지 않는다', async t => {
  const works = setup(t); let prompt = ''; works.answer = async (work, text) => { prompt = text; return '썼습니다.' }
  const {work, done} = works.start('김민준 학생 010-1234-5678로 연락할 글', [], {protect: false}); await done
  assert.equal(work.state, 'done', work.messages.at(-1).text); assert.ok(prompt.startsWith('(교사의 말)\n김민준 학생 010-1234-5678로 연락할 글\n'), prompt.slice(0, 80)) // 바꾸지 않은 원문이 간다
  // 학생 이름이 든 자료도 바꾸지 않고 그대로 AI 폴더에 놓인다
  const given = path.join(works.root, '김민준 면담.txt'); fs.writeFileSync(given, '김민준 학생 010-1234-5678 면담 기록')
  const next = works.start('이 기록을 정리해 줘', [given], {protect: false}); await next.done
  assert.equal(next.work.state, 'done', next.work.messages.at(-1).text); assert.equal(fs.readFileSync(works.desk(next.work, '자료', '김민준 면담.txt'), 'utf8'), '김민준 학생 010-1234-5678 면담 기록')
  // 압축 파일, 망가진 문서, 이름과 내용이 다른 파일도 원본 그대로 놓인다
  const odd = {'안내자료.zip': 'PK', '망가진.hwpx': 'x', '망가진.pdf': '%PDF-x', '글.pdf': '글'}
  for (const [name, body] of Object.entries(odd)) fs.writeFileSync(path.join(works.root, name), body)
  const last = works.start('이것도 봐 줘', Object.keys(odd).map(name => path.join(works.root, name)), {protect: false}); await last.done
  assert.equal(last.work.state, 'done', last.work.messages.at(-1).text)
  for (const [name, body] of Object.entries(odd)) assert.equal(fs.readFileSync(works.desk(last.work, '자료', name), 'utf8'), body)
  assert.deepEqual(works.sift({files: ['C:/안내.zip'], protect: false}), {files: ['C:/안내.zip'], bad: [], why: ''})
  assert.throws(() => works.start('정리해 줘', ['C:/명단.xls']), /docx, xlsx, pptx로/)
})
test('넣지 못하는 파일은 그것만 가려내고 함께 넣은 파일은 살핀다', async t => {
  const works = setup(t), at = name => path.join(works.root, name), good = at('가정통신문 (예시).hwpx'), empty = at('스캔.pdf'), broken = at('망가진.hwpx'), zip = at('안내자료.zip')
  make(good, '참가 인원 30명'); fs.writeFileSync(empty, pdf([])); fs.writeFileSync(broken, 'x'); fs.writeFileSync(zip, 'PK')
  const {files, why} = works.sift({files: [good, zip, at('명단.xls'), at('영상.mp4')]})
  assert.deepEqual(files, [good])
  assert.match(why, /안내자료\.zip: 압축 파일은.*풀어/); assert.match(why, /명단\.xls: .*xlsx/); assert.match(why, /영상\.mp4: /)
  assert.doesNotMatch(why, /안내자료\.zip.*docx/)
  // 다른 프로그램이 잠근 파일도 그것만 뺀다
  const open = fs.openSync, lock = t.mock.method(fs, 'openSync', (file, ...rest) => { if (file === good) throw Object.assign(new Error('EBUSY'), {code: 'EBUSY'}); return open(file, ...rest) })
  assert.deepEqual(works.sift({files: [good, broken]}).files, [broken]); lock.mock.restore()
  const check = files => works.check({files, materials: true, at: '자료/새 일'})
  await assert.rejects(check([good, zip]), error => { assert.deepEqual(error.bad, [zip]); return true })
  await assert.rejects(check([good, empty, at('없는 파일.txt')]), error => { assert.deepEqual(error.bad, [empty, at('없는 파일.txt')]); assert.match(error.message, /스캔\.pdf: 읽을 수 있는 글자를/); return true })
  await assert.rejects(check([good, broken]), error => { assert.deepEqual(error.bad, [broken]); assert.match(error.message, /망가진\.hwpx: 파일을 열지 못해/); return true })
  const locked = at('암호.pdf'); fs.writeFileSync(locked, Buffer.from('JVBERi0xLjMKJeLjz9MKMSAwIG9iago8PAovUHJvZHVjZXIgPDViMjEyNGFiYWE+Cj4+CmVuZG9iagoyIDAgb2JqCjw8Ci9UeXBlIC9QYWdlcwovQ291bnQgMQovS2lkcyBbIDQgMCBSIF0KPj4KZW5kb2JqCjMgMCBvYmoKPDwKL1R5cGUgL0NhdGFsb2cKL1BhZ2VzIDIgMCBSCj4+CmVuZG9iago0IDAgb2JqCjw8Ci9UeXBlIC9QYWdlCi9SZXNvdXJjZXMgPDwKPj4KL01lZGlhQm94IFsgMC4wIDAuMCAyMDAgMjAwIF0KL1BhcmVudCAyIDAgUgo+PgplbmRvYmoKNSAwIG9iago8PAovViAyCi9SIDMKL0xlbmd0aCAxMjgKL1AgNDI5NDk2NzI5MgovRmlsdGVyIC9TdGFuZGFyZAovTyA8OWQ4ZWRkYjgwMmNhZjZkODRhY2QzMzk3ZDlkYzVhOTM2NWUzYTBmM2U2MzA0ZDliMDdlOGIyOTdlOTBiNWM5ND4KL1UgPDFkOGRiMDA1ZmQ4ZDZjZGQ3ZjNjMmM2YmI1MDc5M2JhMjhiZjRlNWU0ZTc1OGE0MTY0MDA0ZTU2ZmZmYTAxMDg+Cj4+CmVuZG9iagp4cmVmCjAgNgowMDAwMDAwMDAwIDY1NTM1IGYgCjAwMDAwMDAwMTUgMDAwMDAgbiAKMDAwMDAwMDA1OSAwMDAwMCBuIAowMDAwMDAwMTE4IDAwMDAwIG4gCjAwMDAwMDAxNjcgMDAwMDAgbiAKMDAwMDAwMDI2MSAwMDAwMCBuIAp0cmFpbGVyCjw8Ci9TaXplIDYKL1Jvb3QgMyAwIFIKL0luZm8gMSAwIFIKL0lEIFsgPDM1Mzk2MzMyMzA2MjYyNjE2NTYzMzgzMjY1MzE2MjM1NjMzNjMzNjM2MTYyNjU2NjM1NjE2NjYxNjU2NjMxMzE+IDwzNTM5NjMzMjMwNjI2MjYxNjU2MzM4MzI2NTMxNjIzNTYzMzYzMzYzNjE2MjY1NjYzNTYxNjY2MTY1NjYzMTMxPiBdCi9FbmNyeXB0IDUgMCBSCj4+CnN0YXJ0eHJlZgo0NzYKJSVFT0YK', 'base64')) // 빈 쪽 하나를 암호로 잠근 PDF
  await assert.rejects(check([good, locked]), error => { assert.deepEqual(error.bad, [locked]); assert.match(error.message, /암호가 걸린 PDF/); return true })
  assert.deepEqual((await check([good])).files.map(f => f.name), [path.basename(good)])
})
test('AI가 일하는 사이 교사가 저장한 문서는 남고 AI가 고친 것은 따로 올라온다', async t => {
  const {works, work, result} = await begin(t)
  works.answer = async () => { make(result, '교사가 저장'); fs.rmSync(works.desk(work, '결과', '계획.hwpx')); make(works.desk(work, '결과', '계획.hwpx'), 'AI가 고침'); return '고침' }
  await works.say(work.id, '고쳐 줘')
  assert.deepEqual(work.documents.map(d => d.name), ['계획.hwpx', '계획 (아테나 1).hwpx'])
  assert.ok(Object.values((await works.view(work.id, '계획.hwpx')).spots).includes('교사가 저장'))
})
test('놓친 이름을 알려 주면 사본과 프로젝트 이름에서 빠지고 지난 대화를 잇지 않는다', async t => {
  const {works, work} = await begin(t), prompts = []
  works.answer = async (w, prompt) => { prompts.push(prompt); w.session = 'old'; return '알겠습니다.' }
  await works.say(work.id, 'Alex 이야기를 넣어 줘'); assert.match(prompts[0], /Alex/)
  fs.writeFileSync(works.desk(work, '작업', 'Alex 원고.md'), '담임Alex'); Object.assign(work, {project: 'Alex 상담', shareable: true})
  works.hide(work.id, 'Alex')
  let session; works.answer = async (w, prompt) => { prompts.push(prompt); session = w.session; return '알겠습니다.' }
  await works.say(work.id, '보호자Alex에게 보낼 글')
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  assert.equal(session, null); assert.doesNotMatch(prompts[1], /Alex/); assert.match(prompts[1], /지금까지 나눈 대화/)
  const [name] = fs.readdirSync(works.desk(work, '작업'))
  assert.doesNotMatch(name + fs.readFileSync(works.desk(work, '작업', name), 'utf8'), /Alex/); assert.equal(work.shareable, false)
})
test('아테나의 SOUL은 없거나 앱이 넣은 그대로일 때만 넣고, 교사가 고친 글은 둔다', t => {
  const works = setup(t), soul = works.hermes.home('SOUL.md'), mark = works.hermes.home('school-agent', 'soul.sha256'), read = () => fs.readFileSync(soul, 'utf8')
  const ours = fs.readFileSync(path.join(__dirname, '../hermes/SOUL.md'), 'utf8')
  works.hermes.env(); assert.equal(read(), ours) // 헤르메스를 부르기 전에 넣는다
  // 앱이 전에 넣은 옛 판은 새 판으로 바꾼다
  fs.writeFileSync(soul, '옛 판'); fs.writeFileSync(mark, require('node:crypto').createHash('sha256').update('옛 판').digest('hex')); works.hermes.env(); assert.equal(read(), ours)
  // 교사가 고친 글은 영어든, 한 줄만 고쳤든, 비웠든 그대로 둔다
  for (const mine of ['Answer in short English sentences.\n', ours.replace('짧게 쓴다', '자세히 쓴다'), '']) { fs.writeFileSync(soul, mine); works.hermes.env(); assert.equal(read(), mine) }
  // 앱이 넣은 적 없는 글(헤르메스가 먼저 넣은 기본 글 등)도 두고, 개발용 자리는 건드리지 않는다
  fs.rmSync(mark); fs.writeFileSync(soul, 'You are Hermes.'); works.hermes.env(); assert.equal(read(), 'You are Hermes.')
  fs.rmSync(soul); process.env.SCHOOL_ENGINE_HOME = works.hermes.home(); t.after(() => { delete process.env.SCHOOL_ENGINE_HOME }); works.hermes.env(); assert.ok(!fs.existsSync(soul))
})
test('말투에 개인정보가 있으면 그대로 저장할 수 없고, 처음대로 되돌리면 새 판도 받는다', async t => {
  const works = setup(t), soul = works.hermes.home('SOUL.md'), read = () => fs.readFileSync(soul, 'utf8')
  const ours = fs.readFileSync(path.join(__dirname, '../hermes/SOUL.md'), 'utf8')
  assert.deepEqual(works.hermes.soulText(), {text: ours, mine: false})
  assert.equal(await works.hermes.saveSoul('답은 반말로 짧게 한다.\r\n'), true)
  assert.equal(read(), '답은 반말로 짧게 한다.\n'); assert.equal(works.hermes.soulText().mine, true)
  await assert.rejects(works.hermes.saveSoul('김민준 학생의 어머니 연락처는 010-1234-5678이다.', () => true), /저장하지 않았습니다/)
  works.get('main').hide = ['코드숲']
  await assert.rejects(works.hermes.saveSoul('코드숲으로 부른다.'), /저장하지 않았습니다/)
  assert.equal(read(), '답은 반말로 짧게 한다.\n')
  await assert.rejects(works.hermes.saveSoul('  \n'), /비워 둘 수 없습니다/)
  assert.deepEqual(fs.readdirSync(works.hermes.data).filter(n => n.startsWith('soul-')), []) // 살피려고 쓴 글은 남기지 않는다
  // 고친 글은 앱이 바꾸지 않고, 처음대로 되돌리면 다시 앱이 넣은 글로 친다
  works.hermes.env(); assert.equal(read(), '답은 반말로 짧게 한다.\n')
  // 이름 찾기가 건너뛰는 긴 글은 받지 않고, 나중에 명단에 넣은 이름은 다시 찾는다
  await assert.rejects(works.hermes.saveSoul('가'.repeat(20001), () => true), /너무 깁니다/)
  await works.hermes.saveSoul('LumiFox 이야기는 존댓말로 한다.', () => true); assert.deepEqual(works.hermes.soulNames(['LumiFox', '김하늘']), ['LumiFox'])
  // 옛 기본 글과 똑같이 고쳐 저장해도 교사의 글이다
  const mark = works.hermes.home('school-agent', 'soul.sha256'); fs.mkdirSync(path.dirname(mark), {recursive: true})
  fs.writeFileSync(mark, require('node:crypto').createHash('sha256').update('옛 판').digest('hex')); await works.hermes.saveSoul('옛 판', () => true); works.hermes.env(); assert.equal(read(), '옛 판')
  // 지문을 적지 못하면 고친 글을 그대로 둔다
  fs.mkdirSync(mark); assert.throws(() => works.hermes.resetSoul()); assert.equal(read(), '옛 판'); fs.rmSync(mark, {recursive: true})
  works.hermes.resetSoul(); assert.deepEqual(works.hermes.soulText(), {text: ours, mine: false})
})
test('거르는 확장이 켜져 있을 때만 기억을 쓰고, 배운 것을 지울 수 있다', async t => {
  const works = setup(t), home = works.hermes.home()
  fs.mkdirSync(path.join(home, 'memories'), {recursive: true}); fs.mkdirSync(path.join(home, 'skills/school/trip'), {recursive: true})
  const config = path.join(home, 'config.yaml')
  // 앱이 전에 넣은 설정에 Claude 연결이 없으면 새것으로 바꾼다. 개발용 자리의 설정은 그대로 둔다.
  fs.writeFileSync(config, 'plugins:\n  enabled: [school-guard]\n'); assert.equal(works.hermes.guarded(), true); assert.match(fs.readFileSync(config, 'utf8'), /extra_usage: stop/)
  // 없는 묶음만 더한다. 교사가 직접 연결한 AI(헤르메스가 같은 파일에 적는다)는 남는다
  fs.writeFileSync(config, fs.readFileSync(config, 'utf8').replace(/^approvals:[^]*$/m, 'providers:\n  athena:\n    base_url: http://school\n')); assert.equal(works.hermes.guarded(), true)
  { const now = fs.readFileSync(config, 'utf8'); assert.match(now, /^providers:\n  athena:/m); assert.match(now, /^approvals:\n  mode: manual/m); assert.match(now, /^tts:/m); assert.equal(now.match(/^model:/gm).length, 1); works.hermes.guarded(); assert.equal(fs.readFileSync(config, 'utf8'), now) }
  process.env.SCHOOL_ENGINE_HOME = home; t.after(() => { delete process.env.SCHOOL_ENGINE_HOME })
  fs.writeFileSync(config, 'model:\n  default: x\n'); assert.equal(works.hermes.guarded(), false)
  fs.writeFileSync(config, 'plugins:\r\n  enabled:\r\n  - school-guard\r\nmemory: {}\r\n'); assert.equal(works.hermes.guarded(), true)
  fs.writeFileSync(config, 'plugins:\n  enabled: [] # school-guard\n'); assert.equal(works.hermes.guarded(), false)
  fs.writeFileSync(config, 'plugins:\n  enabled: [school-guard]\n  disabled:\n  - school-guard\n'); assert.equal(works.hermes.guarded(), false)
  fs.writeFileSync(path.join(home, 'memories/MEMORY.md'), '안전 업무 담당\n§\n날짜는 점으로 쓴다')
  fs.mkdirSync(path.join(home, 'skills/school/base')); fs.writeFileSync(path.join(home, 'skills/school/base/SKILL.md'), '---\nname: base\n---\n처음')
  assert.equal(works.hermes.learned().skills.length, 0)
  fs.writeFileSync(path.join(home, 'skills/school/trip/SKILL.md'), '---\nname: trip\ndescription: 체험학습\n---\n')
  const {memory, skills} = works.hermes.learned()
  assert.deepEqual([memory.length, skills[0].text, skills[0].about], [2, 'trip', '체험학습'])
  // 끄면 AI가 보는 자리에서 빠지고, 켜면 그대로 돌아온다. 꺼 둔 것도 지울 수 있다.
  for (const item of [memory[0], skills[0]]) works.turn({item, on: false})
  assert.equal(fs.readFileSync(path.join(home, 'memories/MEMORY.md'), 'utf8'), '날짜는 점으로 쓴다'); assert.ok(!fs.existsSync(path.join(home, 'skills/school/trip')))
  assert.deepEqual(works.hermes.learned().off.map(o => [o.text, o.off]), [['안전 업무 담당', true], ['trip', true]])
  for (const item of works.hermes.learned().off) works.turn({item, on: true})
  assert.deepEqual([works.hermes.learned().off, works.hermes.learned().memory.length, works.hermes.learned().skills[0].about], [[], 2, '체험학습'])
  assert.throws(() => works.turn({item: memory[0], on: true}), WorkError)
  works.turn({item: memory[0], on: false}); works.forget(works.hermes.learned().off[0]); assert.deepEqual(works.hermes.learned().off, [])
  // 꺼 둔 스킬은 살핀 뒤에 켠다. 폴더 이름에만 있는 이름도 찾아 묻고, 그대로 두면 꺼진 채 남는다. 깔라고 적힌 스킬은 켜지 않는다.
  works.turn({item: works.hermes.learned().skills[0], on: false})
  const away = path.join(works.hermes.data, '꺼 둔 것', works.hermes.learned().off[0].mark)
  fs.mkdirSync(path.join(away, 'assets/김도윤'), {recursive: true}); fs.writeFileSync(path.join(away, 'assets/김도윤/안내.md'), '표를 먼저 만든다.')
  let asked = []
  assert.equal(await works.turnChecked({item: works.hermes.learned().off[0], on: true}, found => { asked = found; return false }), false)
  assert.deepEqual([asked, works.hermes.learned().off.length], [['김도윤'], 1])
  fs.writeFileSync(path.join(away, 'SKILL.md'), '---\nname: trip\ndeps: [x]\n---\n')
  await assert.rejects(works.turnChecked({item: works.hermes.learned().off[0], on: true}, () => true), /깔라고/)
  fs.writeFileSync(path.join(away, 'SKILL.md'), '---\nname: trip\ndescription: 체험학습\n---\n'); fs.rmSync(path.join(away, 'assets'), {recursive: true})
  assert.equal(await works.turnChecked({item: works.hermes.learned().off[0], on: true}, () => assert.fail('물을 것이 없다')), true)
  assert.deepEqual(works.hermes.learned().off, [])
  fs.writeFileSync(path.join(home, 'memories/MEMORY.md'), '안전 업무 담당\n§\n날짜는 점으로 쓴다')
  works.get('main').updated = '2026-01-01T00:00:00.000Z'
  works.forget(memory[0]); works.forget(skills[0])
  assert.equal(works.get('main').updated, '2026-01-01T00:00:00.000Z') // 이력의 날짜와 순서는 그대로다
  assert.equal(fs.readFileSync(path.join(home, 'memories/MEMORY.md'), 'utf8'), '날짜는 점으로 쓴다'); assert.equal(works.hermes.learned().skills.length, 0)
  assert.throws(() => works.forget(memory[0]), WorkError)
})
test('학교 규칙은 교사가 저장을 눌러야 기억에 남는다', async t => {
  const works = setup(t), rule = '[학교 규칙] 가정통신문은 교감 결재를 받는다.', asks = work => work.rules
  const answer = works.answer; works.answer = async (work, ...rest) => { works.propose(work, rule); return answer(work, ...rest) }
  const one = works.start('안내문 만들어 줘'); await one.done
  assert.deepEqual(asks(one.work), [rule]); assert.deepEqual(works.hermes.learned().memory, [])
  works.rule({id: one.work.id, rule, no: true}); assert.deepEqual([asks(one.work), works.hermes.learned().memory], [[], []])
  assert.throws(() => works.rule({id: one.work.id, rule}), WorkError)
  const two = works.start('또 만들어 줘'); await two.done; works.rule({id: two.work.id, rule})
  assert.deepEqual([asks(two.work), works.hermes.learned().memory.map(m => m.text)], [[], [rule]])
  await works.say(two.work.id, '또'); assert.deepEqual(asks(two.work), []) // 저장한 것은 다시 묻지 않는다
  works.hermes.forget(works.hermes.learned().memory[0], () => {}); works.answer = async work => { works.propose(work, rule); throw new WorkError('끊김') }
  await works.say(two.work.id, '또'); assert.deepEqual([two.work.state, asks(two.work)], ['failed', [rule]]) // 일이 실패해도 물음은 남는다
})
test('확장을 거치지 않고 적힌 학교 규칙은 앱이 빼고 교사에게 묻는다', async t => {
  const works = setup(t), file = works.hermes.home('memories/MEMORY.md'), rule = '[학교 규칙] 가정통신문은 교감 결재를 받는다.', loose = '[취향] 짧게 쓴다.\n[ 학교규칙 ] 출장은 사흘 전에 올린다.'
  const texts = () => works.hermes.learned().memory.map(m => m.text), write = (...list) => { fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, list.join('\n§\n')) }
  write('[취향] 날짜는 점으로 쓴다.', rule, loose)
  assert.equal(await works.hermes.vet(), 0) // 학생 정보를 뺀 것이 아니므로 그렇게 알리지 않는다
  assert.deepEqual([texts(), works.get('main').rules], [['[취향] 날짜는 점으로 쓴다.'], [rule, loose]])
  works.rule({id: 'main', rule: loose, no: true}); works.rule({id: 'main', rule})
  assert.equal(await works.hermes.vet(), 0); assert.deepEqual([texts(), works.get('main').rules], [['[취향] 날짜는 점으로 쓴다.', rule], []]) // 교사가 저장한 것은 남는다
  const [, kept] = works.hermes.learned().memory; works.turn({item: kept, on: false}); works.turn({item: works.hermes.learned().off[0], on: true})
  await works.hermes.vet(); assert.deepEqual(texts().includes(rule), true) // 껐다 켠 것도 교사가 한 일이다
  // 저장하지 않겠다고 한 것이 같은 자리에 또 적혀도 빼고, 전에 학생 정보 검사를 지난 것도 교사가 누른 적이 없으면 뺀다
  write(...texts(), loose); await works.hermes.vet(); assert.deepEqual([texts().includes(loose), works.get('main').rules], [false, [loose]]); works.rule({id: 'main', rule: loose, no: true})
  const old = '[학교 규칙] 조퇴는 담임이 확인한다.', seen = path.join(works.root, '../확인한 것/기억.json'), hashOf = text => require('node:crypto').createHash('sha256').update(text).digest('hex')
  fs.writeFileSync(seen, JSON.stringify([...JSON.parse(fs.readFileSync(seen, 'utf8')), hashOf(old)])); write(...texts(), old)
  await works.hermes.vet(); assert.deepEqual([texts().includes(old), works.get('main').rules], [false, [old]]); works.rule({id: 'main', rule: old, no: true})
  // 교사가 지운 규칙이 다시 적히면 다시 묻는다
  works.forget(works.hermes.learned().memory.find(m => m.text === rule)); write(...texts(), rule)
  await works.hermes.vet(); assert.deepEqual([texts().includes(rule), works.get('main').rules], [false, [rule]]); works.rule({id: 'main', rule})
  // 일을 하는 중에 적힌 것은 그 일에 묻는다
  const other = '[학교 규칙] 결석계는 사흘 안에 낸다.', answer = works.answer
  works.answer = async (work, ...rest) => { write(...texts(), other); return answer(work, ...rest) }
  const {work, done} = works.start('안내문 만들어 줘'); await done
  assert.deepEqual([work.rules, texts().includes(other)], [[other], false])
})
test('확장이 놓친 학생 정보는 앱이 AI를 부르기 전에 뺀다', async t => {
  const works = setup(t), home = works.hermes.home()
  fs.mkdirSync(path.join(home, 'memories'), {recursive: true}); fs.mkdirSync(path.join(home, 'skills/school/base'), {recursive: true})
  const base = path.join(home, 'skills/school/base/SKILL.md'), memory = path.join(home, 'memories/USER.md')
  fs.writeFileSync(base, '처음 글'); assert.equal(await works.hermes.vet(), 0)
  fs.writeFileSync(memory, '안전 업무 담당\r\n§\r\n김민준은 땅콩 알레르기'); fs.writeFileSync(base, '학생A는 따로 앉힌다')
  fs.mkdirSync(path.join(home, 'skills/school/bad')); fs.writeFileSync(path.join(home, 'skills/school/bad/SKILL.md'), '보호자 010-0000-1234')
  fs.mkdirSync(path.join(home, 'skills/school/good')); fs.writeFileSync(path.join(home, 'skills/school/good/SKILL.md'), '안내문은 세 문단으로 쓴다')
  assert.equal(await works.hermes.vet(), 3)
  assert.equal(fs.readFileSync(memory, 'utf8'), '안전 업무 담당'); assert.equal(fs.readFileSync(base, 'utf8'), '처음 글')
  assert.deepEqual(works.hermes.learned().skills.map(s => s.text), ['good']); assert.equal(await works.hermes.vet(), 0)
})
test('가릴 말만 바뀌어도 확인했던 기억과 스킬을 다시 보고, 걸린 사본으로 되돌리지 않는다', async t => {
  const works = setup(t), h = works.hermes, memory = h.home('memories/USER.md')
  fs.mkdirSync(path.dirname(memory), {recursive: true})
  await h.vet() // 처음부터 있던 스킬과 배운 스킬을 구분한다
  const put = (name, text) => { fs.mkdirSync(h.home('skills', name), {recursive: true}); fs.writeFileSync(h.home('skills', name, 'SKILL.md'), text) }
  fs.writeFileSync(memory, 'Aylin\n§\n안전 업무 담당')
  put('trip', 'Aylin'); put('note', '안내문은 세 문단')
  assert.equal(await h.vet(), 0)
  assert.equal(await h.vet(), 0)
  const before = h.mark()
  works.hide('main', 'Aylin')
  assert.notEqual(h.mark(), before)
  assert.equal(await h.vet(), 2)
  assert.equal(fs.readFileSync(memory, 'utf8'), '안전 업무 담당')
  assert.equal(fs.existsSync(h.home('skills/trip/SKILL.md')), false)
  put('note', '안내문은 세 문단\nAylin')
  assert.equal(await h.vet(), 1)
  assert.equal(fs.readFileSync(h.home('skills/note/SKILL.md'), 'utf8'), '안내문은 세 문단')
  put('both', 'Elara'); assert.equal(await h.vet(), 0)
  works.hide('main', 'Elara'); put('both', 'Elara\n안내문은 두 쪽')
  assert.equal(await h.vet(), 1)
  assert.equal(fs.existsSync(h.home('skills/both/SKILL.md')), false)
})
test('다른 일의 확인 창에서 더한 말도 기억 검사와 실행 중인 확장의 설정에 반영한다', async t => {
  const works = setup(t), h = works.hermes, ask = {text: 'Aylin', files: [], hide: ['Aylin']}
  works.answer = async () => '확인했습니다.'
  assert.equal(h.guarded(), true)
  const settings = () => JSON.parse(fs.readFileSync(h.home('school-agent/app.json'), 'utf8'))
  const {seal} = await works.check(ask)
  const {work, done} = works.start(ask.text, [], works.approve({...ask, seal}))
  const started = settings().hide // 이미 다른 일을 하는 확장은 새 일의 첫 검사를 기다리지 않는다
  await done
  assert.equal(work.state, 'done')
  assert.deepEqual(started, ['Aylin'])
  works.hide('main', 'Elara')
  assert.deepEqual(settings().hide, ['Aylin', 'Elara'])
  fs.mkdirSync(h.home('memories'), {recursive: true})
  fs.writeFileSync(h.home('memories/USER.md'), 'Aylin\n§\nElara')
  assert.equal(await h.vet(), 2)
  await works.remove([work.id])
  assert.deepEqual(settings().hide, ['Elara'])
})
test('첨부 확정에 실패하면 확장 설정의 가릴 말도 이전대로 돌아간다', async t => {
  const works = setup(t), file = path.join(works.root, '활동.txt')
  assert.equal(works.hermes.guarded(), true)
  works.hide('main', 'Elara')
  fs.writeFileSync(file, '첫 활동')
  const ask = {id: 'main', text: 'Aylin', files: [file], hide: ['Aylin']}
  const {seal} = await works.check(ask)
  await works.guard.close()
  const work = works.get('main'); await assert.rejects(works.say('main', ask.text, null, ask.files, works.approve({...ask, seal})), WorkError)
  assert.deepEqual([work.hide, work.messages.length], [['Elara'], 0])
  assert.deepEqual(JSON.parse(fs.readFileSync(works.hermes.home('school-agent/app.json'), 'utf8')).hide, ['Elara'])
})
test('가릴 말이 바뀐 때 기억이 비어 있어도 예전에 통과한 글을 다시 넣으면 검사한다', async t => {
  const works = setup(t), h = works.hermes, file = h.home('memories/USER.md')
  fs.mkdirSync(path.dirname(file), {recursive: true})
  fs.writeFileSync(file, 'Aylin'); assert.equal(await h.vet(), 0)
  fs.writeFileSync(file, ''); works.hide('main', 'Aylin'); assert.equal(await h.vet(), 0)
  fs.writeFileSync(file, 'Aylin'); assert.equal(await h.vet(), 1)
  assert.equal(fs.readFileSync(file, 'utf8'), '')
})
test('학생 명단을 넣으면 전에 확인해 둔 배운 스킬과 고친 스킬도 그 명단으로 다시 본다', async t => {
  const works = setup(t), home = works.hermes.home(), sheet = path.join(path.dirname(works.root), '출석부.csv')
  const put = (file, text) => { fs.mkdirSync(path.dirname(path.join(home, 'skills', file)), {recursive: true}); fs.writeFileSync(path.join(home, 'skills', file), text) }
  const has = file => fs.existsSync(path.join(home, 'skills', file)), named = '따로 정리할 학생\nAylin'
  put('school/base/SKILL.md', '처음 글'); assert.equal(await works.hermes.vet(), 0)
  // 한 줄에 홀로 적힌 영문자 낱말 하나는 자동으로는 이름으로 받지 않아(privacy._find_people) 검사를 지난다. 이름 찾기 모델이 무엇이든 그렇다
  for (const name of ['trip', 'off', 'both']) put(`${name}/SKILL.md`, named)
  put('school/base/SKILL.md', '처음 글\nAylin'); put('note/SKILL.md', '안내문은 세 문단')
  assert.equal(await works.hermes.vet(), 0)
  const off = works.hermes.learned().skills.find(s => s.text === 'off'); works.turn({item: off, on: false})
  fs.writeFileSync(sheet, '번호,성명\n1,Aylin\n2,김하늘\n'); const read = await works.school.readRoster(sheet); await works.relist(() => works.school.keepRoster(read.id))
  put('both/SKILL.md', named + '\n안내문은 두 쪽') // 명단이 바뀐 사이에 고친 것. 전에 확인해 둔 모양에도 이름이 있다
  put('note/SKILL.md', '안내문은 세 문단\nAylin') // 전에 확인해 둔 모양은 깨끗하니 그리로 돌린다
  assert.equal(await works.hermes.vet(), 4)
  assert.deepEqual([has('trip/SKILL.md'), has('both/SKILL.md')], [false, false]); assert.equal(fs.readFileSync(path.join(home, 'skills/note/SKILL.md'), 'utf8'), '안내문은 세 문단'); assert.equal(fs.readFileSync(path.join(home, 'skills/school/base/SKILL.md'), 'utf8'), '처음 글')
  assert.deepEqual(works.hermes.learned().skills.map(s => s.text), ['note']); assert.equal(await works.hermes.vet(), 0)
  // 명단을 넣기 전에 꺼 둔 것을 켜도 다시 본다
  works.turn({item: works.hermes.learned().off.find(s => s.text === 'off'), on: true}); assert.equal(await works.hermes.vet(), 1); assert.equal(has('off/SKILL.md'), false)
  // 이 기능 전의 판에서 확인해 둔 것도 한 번 다시 본다
  put('old/SKILL.md', named); fs.mkdirSync(path.join(works.root, '../확인한 것/스킬/old'), {recursive: true}); fs.writeFileSync(path.join(works.root, '../확인한 것/스킬/old/SKILL.md'), named)
  fs.rmSync(path.join(works.root, '../확인한 것/명단 검사.json'), {force: true}); works.hermes.vetted = null
  assert.equal(await works.hermes.vet(), 1); assert.equal(has('old/SKILL.md'), false)
})
test('앱을 켜면 엔진을 한 번만 미리 켜고, 켜기가 끝난 뒤에 첫 대화를 연다. ChatGPT 남은 사용량은 쉬는 줄로 묻는다', async t => {
  const works = setup(t); delete works.connect; delete works.ask; works.hermes.waking = undefined
  fs.writeFileSync(works.hermes.home('config.yaml'), 'plugins:\n  enabled: [school-guard]\n')
  faked(works)
  const count = path.join(works.root, 'count'); Object.assign(process.env, {FAKE_COUNT: count, FAKE_BAD: '', FAKE_TOOL: ''}); t.after(() => { delete process.env.FAKE_MUTE })
  await works.prepare(); await works.prepare()
  assert.equal(fs.readFileSync(count + '.woke', 'utf8'), '1'); assert.equal(fs.readFileSync(count + '.order', 'utf8'), '켠 뒤 켠 뒤 '); assert.ok(works.get('main').session)
  // 쉬는 메인 줄로 사용량을 묻고 한도 줄만 읽는다. 대화에 남기지 않고, 새 답인지 가리는 값도 그대로다
  const main = works.lines.get('main'); main.spent = 7
  const list = await works.usage()
  assert.deepEqual(list, [{label: 'Session', used: 15, reset: new Date('2026-12-18T23:40').toISOString()}, {label: 'Weekly', used: 40, reset: new Date('2026-12-23T02:00').toISOString()}])
  assert.equal(works.get('main').messages.length, 0); assert.equal(works.get('main').sent || 0, 0); assert.equal(main.spent, 7)
  const {limits} = require('../line.cjs')
  assert.deepEqual(limits('Session: 0% remaining (100% used) • resets now (x)\nWeekly: unavailable\n이 세션에 사용 가능한 사용량 데이터가 없습니다.', 0), [{label: 'Session', used: 100, reset: new Date(0).toISOString()}])
  assert.deepEqual(limits('Weekly: 60% remaining (40% used)\nCurrent session: 60% remaining (40% used)'), [{label: 'Weekly', used: 40, reset: null}])
  assert.deepEqual(limits('Session: 85% remaining (15% used) • resets in 3h 12m', 0), [{label: 'Session', used: 15, reset: new Date((3 * 60 + 12) * 60000).toISOString()}])
  // 일하는 줄에는 묻지 않는다. 메인이 일하면 미리 열어 둔 자리로 묻는다
  works.running.set('main', {}); assert.equal((await works.usage()).length, 2); const spare = works.spare; works.spare = null; assert.deepEqual(await works.usage(), []); works.running.delete('main'); works.spare = spare
  // 답이 없으면 그 줄만 닫고, 그 사이 다른 줄의 말은 막지 않는다
  process.env.FAKE_MUTE = '1'; t.mock.timers.enable({apis: ['setTimeout']})
  const asked = works.usage(); await new Promise(r => setImmediate(r)); assert.equal(works.metered, main)
  t.mock.timers.tick(20000); assert.deepEqual(await asked, []); t.mock.timers.reset(); delete process.env.FAKE_MUTE
  assert.ok(main.closed || main.ending); assert.equal(works.metered, null)
  const {done} = works.start('해 줘'); await done; await works.say('main', '안녕'); assert.equal(works.get('main').state, 'done')
  await works.hermes.stop(works.command)
})
test('켜 둔 연결을 다시 쓰고, 확장이 안 켜지면 다시 켜고, 모르는 도구가 있으면 시작하지 않는다', async t => {
  const works = setup(t); delete works.connect; delete works.ask
  fs.writeFileSync(works.hermes.home('config.yaml'), 'plugins:\n  enabled: [school-guard]\n')
  faked(works)
  const count = path.join(works.root, 'count'), set = async (bad, tool = '') => { await works.closeLines(); fs.rmSync(count, {force: true}); Object.assign(process.env, {FAKE_COUNT: count, FAKE_BAD: bad, FAKE_TOOL: tool}) }

  await set('1')
  const {work, done} = works.start('계획서 만들어 줘'); await done
  assert.equal(work.messages.at(-1).text, 'new2 도구 있게'); assert.equal(work.session, 'new2') // 첫 번째는 확장이 안 켜져 다시 켰다
  const starts = () => fs.readFileSync(count + '.starts', 'utf8').length, before = starts(); await works.say(work.id, '또'); assert.equal(starts(), before) // 새로 켜지 않는다
  works.running.set(work.id, {}); assert.equal(await works.ask(work, '짚기', {budget: 9, tools: false}), 'new2 도구 없이'); works.running.delete(work.id)
  const long = works.say(work.id, '오래 걸리는 일'); while (!works.lines.get(work.id).turn) await new Promise(r => setTimeout(r, 20))
  works.stop(work.id); await long; assert.equal(work.state, 'stopped')
  await works.closeLines(); await works.say(work.id, '이어서'); assert.equal(work.messages.at(-1).text, 'new2 도구 있게') // 꺼진 뒤에도 같은 대화를 잇는다
  await works.closeLines(); work.session = 'gone'; await works.say(work.id, '이어서'); assert.match(work.messages.at(-1).text, /^new5/) // 대화를 잃으면 요약으로 새로 시작한다
  await set('0'); const slow = works.start('거절 2'); await slow.done; assert.match(slow.work.messages.at(-1).text, /^new1 도구 있게/) // 시작하지 못한 말은 조용히 다시 한다
  const never = works.start('거절 9'); await never.done; assert.equal(never.work.state, 'failed'); assert.match(never.work.messages.at(-1).text, /시작하지 못했습니다/)
  await set('0'); process.env.FAKE_LATE = '2'; const slower = works.start('해 줘'); await slower.done; assert.match(slower.work.messages.at(-1).text, /^new3 도구 있게/) // 문서 도구가 빠진 대화로는 일하지 않고 다시 연다
  await set('0'); process.env.FAKE_LATE = '9'; const none = works.start('해 줘'); await none.done; assert.match(none.work.messages.at(-1).text, /제때 켜지지 않았/); delete process.env.FAKE_LATE
  await set('9'); const bad = works.start('해 줘'); await bad.done; assert.match(bad.work.messages.at(-1).text, /가리는 기능이 켜지지 않았/)
  await set('0', 'terminal'); const odd = works.start('해 줘'); await odd.done; assert.match(odd.work.messages.at(-1).text, /도구가 제대로 갖춰지지 않았/)
})
test('여러 일이 연결 하나를 함께 쓰고, 하나를 멈추거나 닫아도 다른 일은 그대로 간다', {timeout: 60000}, async t => {
  const works = setup(t); delete works.connect; delete works.ask
  fs.writeFileSync(works.hermes.home('config.yaml'), 'plugins:\n  enabled: [school-guard]\n')
  faked(works)
  const count = path.join(works.root, 'count'), starts = () => fs.readFileSync(count + '.starts', 'utf8').length
  Object.assign(process.env, {FAKE_COUNT: count, FAKE_BAD: '0', FAKE_TOOL: ''})
  const sent = async run => { while (!works.lines.get(run.work.id)?.turn || !run.work.sent) await new Promise(r => setTimeout(r, 20)) }
  works.soon = 2000; let told = 0; works.on('sent', () => told++); const heard = async n => { while (told < n) await new Promise(r => setTimeout(r, 20)) }
  const first = works.start('오래 걸리는 일'), second = works.start('오래 걸리는 다른 일'); await sent(first); await sent(second)
  await heard(1); await new Promise(r => setTimeout(r, 2100)); assert.equal(told, 1) // 잇달아 건넨 두 말은 마지막 말 뒤에 한 번만 알린다
  works.soon = 200; told = 0; const third = works.start('짧은 일'); await third.done // 둘이 일하는 사이에도 새 일이 열리고 끝난다
  assert.match(third.work.messages.at(-1).text, new RegExp(`^${third.work.session} `)); assert.equal(starts(), 1)
  assert.equal(new Set([first, second, third].map(run => run.work.session)).size, 3)
  // AI가 아직 답하지 않아도 말을 건네고 나면 다음 일의 대화를 미리 열 수 있다
  await heard(1); const slow = works.start('오래 걸리는 셋째 일'); await heard(2) // 그 전에 끝난 일도 알린다
  assert.equal(slow.work.state, 'working'); works.stop(slow.work.id); await slow.done
  works.stop(first.work.id); await first.done
  await works.lines.get(third.work.id).close()
  assert.deepEqual([first.work.state, second.work.state, works.pipe.closed], ['stopped', 'working', false])
  await works.say(third.work.id, '이어서'); assert.match(third.work.messages.at(-1).text, /도구 있게/); assert.equal(starts(), 1)
  // 답이 없어 버린 연결은 새 대화만 새로 켠 연결로 보내고, 하던 일은 끝까지 둔다
  const old = works.pipe; old.retire(); const fourth = works.start('짧은 일 둘'); await fourth.done
  assert.deepEqual([fourth.work.state, second.work.state, old.closed, starts()], ['done', 'working', false, 2])
  works.stop(second.work.id); await second.done; await works.closeLines(); await old.close(); assert.ok(old.closed)
})
test('엔진이 켜지는 동안 메인 대화와 다음 일의 도구를 먼저 켜고, 대화는 엔진이 켜진 뒤에 연다', {timeout: 60000}, async t => {
  const works = setup(t); delete works.connect; delete works.ask; faked(works)
  fs.writeFileSync(works.hermes.home('config.yaml'), 'plugins:\n  enabled: [school-guard]\n')
  const count = path.join(works.root, 'count'); Object.assign(process.env, {FAKE_COUNT: count, FAKE_BAD: '0', FAKE_TOOL: ''})
  let on; works.hermes.waking = new Promise(resolve => { on = resolve }) // 엔진이 아직 켜지는 중이다
  works.hermes.shell.ready = () => false // 명령 부품을 아직 받지 않은 윈도처럼. 보호를 켠 일의 자리를 미리 여는 데는 필요 없다
  works.prepare(); while (works.tools.rooms.size < 2) await new Promise(r => setTimeout(r, 20))
  await new Promise(r => setTimeout(r, 300)); assert.equal(fs.existsSync(count), false); assert.equal(works.tools.rooms.size, 2) // 메인 대화와 다음 일의 자리
  const room = works.lines.get(works.spare.work.id).room; assert.ok(room)
  on(); await works.spare.ready; assert.equal(works.lines.get(works.spare.work.id).room, room); assert.equal(works.tools.rooms.size, 2); assert.ok(works.get('main').session && works.spare.work.session)
  // 쉬러 갈 때는 쓰지 않은 대화의 폴더를 남기지 않고, 메인 대화의 폴더는 둔다
  const left = works.desk(works.spare.work); assert.ok(fs.existsSync(left))
  await works.rest(); assert.equal(works.tools.rooms.size, 0); assert.equal(fs.existsSync(left), false); assert.ok(fs.existsSync(works.desk(works.get('main'))))
})
test('엔진이 켜지기 전에 맡긴 일은 미리 켠 도구를 그대로 쓰고, 미리 열다 실패하거나 자료를 받지 못하면 켠 것을 남기지 않는다', {timeout: 60000}, async t => {
  const works = setup(t); delete works.connect; delete works.ask; faked(works)
  fs.writeFileSync(works.hermes.home('config.yaml'), 'plugins:\n  enabled: [school-guard]\n')
  Object.assign(process.env, {FAKE_COUNT: path.join(works.root, 'count'), FAKE_BAD: '0', FAKE_TOOL: ''})
  let on; works.hermes.waking = new Promise(resolve => { on = resolve })
  works.prepare(); const id = works.spare.work.id, room = works.lines.get(id).room
  const {work, done} = works.start('짧은 일'); assert.equal(work.id, id)
  await new Promise(r => setTimeout(r, 300)); on(); await done
  assert.equal(work.state, 'done', work.messages.at(-1).text); assert.equal(works.lines.get(id).room, room); assert.equal(room.closed, false)
  await works.spare?.ready; await works.rest(); assert.equal(works.tools.rooms.size, 0)
  const scan = works.guard.scan; works.guard.scan = async () => { throw new Error('검사 실패') }; t.mock.method(console, 'error', () => {})
  await works.prepare(); works.guard.scan = scan
  assert.deepEqual([works.spare, [...works.lines.keys()], works.tools.rooms.size], [null, ['main'], 1])
  // 여는 도중에 자료를 받지 못해도 함께 쓰는 연결과 메인 대화는 그대로 두고, 다 열린 뒤에 놓는다
  const pipe = works.pipe, main = works.lines.get('main'), request = pipe.request.bind(pipe); let go
  pipe.request = (method, params) => method === 'session/new' ? new Promise(resolve => { go = () => resolve(request(method, params)) }) : request(method, params)
  const opening = works.prepare(), next = works.spare.work.id; while (!go) await new Promise(r => setTimeout(r, 20))
  assert.throws(() => works.start('정리해 줘', [path.join(works.root, '없는 자료.txt')])); await new Promise(r => setTimeout(r, 100)); go(); await opening; await new Promise(r => setTimeout(r, 100))
  assert.deepEqual([pipe.stale, main.closed, works.lines.has(next), works.tools.rooms.size], [false, false, false, 1])
  await works.closeLines()
})
test('미리 여는 중인 대화에 말이 들어와도 검사가 끝나기 전에는 쓰지 않고, 물러난 연결은 쉬는 대화를 놓고 꺼진다', async t => {
  const works = setup(t); delete works.connect; delete works.ask; faked(works)
  fs.writeFileSync(works.hermes.home('config.yaml'), 'plugins:\n  enabled: [school-guard]\n')
  const count = path.join(works.root, 'count'); Object.assign(process.env, {FAKE_COUNT: count, FAKE_BAD: '0', FAKE_TOOL: ''})
  const main = works.get('main'), one = works.connect(main), two = works.connect(main), line = await two
  assert.equal(await one, line); assert.equal(line.set, main.session); assert.equal(fs.readFileSync(count, 'utf8'), '1')
  const old = works.pipe; old.retire(); assert.equal(line.closed, true); await old.exited; assert.equal(works.pipes.size, 0)
  const next = await works.connect(main); assert.notEqual(next.pipe, old)
  // 열어 둔 대화를 받아 드는 바로 그때 다른 일이 연결을 물려도, 새 연결에서 다시 열어 말한다
  const connect = works.connect.bind(works); let hit = 0
  works.connect = async work => { const line = await connect(work); if (!hit++) line.pipe.retire(); return line }
  const {work, done} = works.start('짧은 일'); await done; assert.equal(work.state, 'done', work.messages.at(-1).text); assert.equal(hit, 2)
  await works.closeLines(); assert.equal(works.pipes.size, 0)
})
test('검사하기 직전에 바뀐 스킬은 검사했다고 적지 않고 다음에 다시 본다', async t => {
  const works = setup(t), skill = works.hermes.home('skills/school/trip/SKILL.md'), stat = fs.statSync; t.after(() => { fs.statSync = stat })
  fs.mkdirSync(path.dirname(skill), {recursive: true}); fs.writeFileSync(skill, '하나 둘'); await works.hermes.vet(); await new Promise(resolve => setTimeout(resolve, 150))
  fs.writeFileSync(skill, '하나 셋'); fs.utimesSync(skill, new Date(), new Date(Date.now() + 5000)) /* PC가 바빠도 방금 바뀐 것이 되게 */; const at = stat(skill); await works.hermes.vet(); fs.writeFileSync(skill, '하나 넷')
  fs.statSync = (file, ...rest) => file === skill ? at : stat(file, ...rest) // 같은 순간에 두 번 써 크기와 시각이 같다
  const seen = [], scan = works.guard.scan.bind(works.guard); works.guard.scan = (texts, before) => { seen.push(...texts); return scan(texts, before) }
  await works.hermes.vet(); assert.ok(seen.some(text => text.includes('하나 넷')))
})

test('검토를 맡길 때 goal에 읽기 도구와 금지된 도구·폴더를 함께 적게 한다', () => {
  const text = require('../prompts.cjs').GUIDE
  const goal = text.match(/\[검토\] goal[^]*?(?=context에는)/)?.[0] || ''
  for (const tool of ['work_files', 'file_read', 'hwpx_spots', 'hwpx_tables', 'sheet_read', 'slides_read', 'setuk_check']) assert.ok(goal.includes(tool), tool)
  assert.match(goal, /읽기 도구로 받은 자료와 결과 문서만/)
  assert.match(goal, /skill_view.*web_search.*작업 폴더.*쓰지 않/)
})

test('학습지·활동지와 수행평가 문제지는 전용 도구로, 원안지 양식이 없는 지필 시험지만 hwpx_tools로 만들게 한다', () => {
  const text = require('../prompts.cjs').GUIDE
  const guide = text.split('\n').find(line => line.includes('시험지')) || ''
  assert.match(guide, /report_build.*계획서.*보고서.*공문 기호/)
  assert.match(guide, /학습지·활동지는 worksheet_build/)
  assert.match(guide, /수행평가 문제지는 assessment_build/)
  assert.match(guide, /등록된 원안지 양식이 없는 지필 시험지만 hwpx_tools의 create_document/)
  assert.doesNotMatch(guide, /(?:학습지|활동지|문제지)[^.]*hwpx_tools/)
  assert.match(guide, /문항 앞에 공문 글머리표를 붙이지 않/)
  assert.match(guide, /지필 시험지.*각 문항.*번호.*배점.*정답.*채점 기준/)
})

test('담당은 대화로 더하고 바꾼다: 담당 스킬(role-)이 담당 목록, 맡길 때의 표시, 모습 자리에 이어진다', async t => {
  const works = setup(t), {seatsIn} = require('../work.cjs'), prompts = require('../prompts.cjs'), {Faces} = require('../face.cjs')
  works.hermes.learned()
  assert.deepEqual(works.hermes.roles().map(r => [r.seat, r.label, r.skill]), [['data', '자료', undefined], ['docs', '문서', undefined], ['review', '검토', undefined]])
  const skill = (name, about) => { const at = works.hermes.home('skills', name); fs.mkdirSync(at, {recursive: true}); fs.writeFileSync(path.join(at, 'SKILL.md'), `---\nname: ${name}\ndescription: ${about}\n---\n\n일하는 방법\n`) }
  skill('role-stats', '통계 담당 - 설문 결과를 집계해 표로 정리한다'); skill('role-review', '"검토 담당: 숫자와 맞춤법을 함께 본다"'); skill('role-athena', '아테나 담당 - 안 된다'); skill('role-path', '진로-진학 담당 - 진학 자료를 모은다'); skill('roles-note', '담당 스킬이 아니다')
  const roles = works.hermes.roles()
  assert.deepEqual(roles.map(r => [r.seat, r.label, r.does, r.skill]), [['data', '자료', '자료를 찾고 읽기', undefined], ['docs', '문서', '문서를 만들고 고치기', undefined], ['review', '검토', '숫자와 맞춤법을 함께 본다', 'role-review'], ['path', '진로-진학', '진학 자료를 모은다', 'role-path'], ['stats', '통계', '설문 결과를 집계해 표로 정리한다', 'role-stats']])
  assert.ok(works.hermes.learned().skills.some(s => s.text === 'role-stats')) // 배운 것에 보여 읽고 끄고 내보낸다
  const seats = Object.fromEntries(roles.map(r => [r.label, r.seat]))
  assert.deepEqual([seatsIn('Delegating 2 tasks\n\n1. [통계] 설문 집계\n2. [없는담당] 일', seats), seatsIn('Delegating task:\n[통계] 집계')], [['stats'], []])
  const prompt = prompts.general({out: {texts: {text: ''}}, work: {protect: true}, recap: '', first: true, forms: [], roles}).text
  assert.match(prompt, /\[통계\]\(설문 결과를 집계해 표로 정리한다, 스킬 role-stats\)/); assert.match(prompts.GUIDE, /skill_view로 그 스킬을 읽고/); assert.match(prompts.GUIDE, /role-로 시작하고/)
  assert.match(prompts.GUIDE, /\[검토\]에게 한 번 맡긴다[^]*검토 담당은 받은 자료와 결과를 읽기만 한다[^]*기안문 등\)의 전문만 준다/) // 검토는 원본과 결과만 받는 따로 된 담당이 한다(school-guard가 읽기만 하게 막는다)
  assert.match(prompts.GUIDE_MAIN, /담당을 새로 두라고 하거나/) // 메인 대화에서도 담당을 더한다
  const root = path.join(works.root, '아바타'), faces = new Faces(root, async () => ({}), root)
  assert.deepEqual(faces.list(roles).map(f => [f.seat, f.role]), [['athena', '아테나'], ['data', '자료 담당'], ['docs', '문서 담당'], ['review', '검토 담당'], ['path', '진로-진학 담당'], ['stats', '통계 담당']])
  faces.name('stats', '셈이'); assert.equal(faces.list(roles).at(-1).name, '셈이')
})
test('큰일을 나눠 맡기는 동안 맡은 담당을 일에 적고, 다 하면 지운다', async t => {
  const works = setup(t); delete works.connect; delete works.ask
  fs.writeFileSync(works.hermes.home('config.yaml'), 'plugins:\n  enabled: [school-guard]\n')
  faked(works)
  Object.assign(process.env, {FAKE_COUNT: path.join(works.root, 'count'), FAKE_BAD: '0', FAKE_TOOL: ''})
  const seen = [], kept = []; works.on('change', w => { if (w.seats) { seen.push(w.seats.join()); kept.push(JSON.parse(fs.readFileSync(works.folder(w, 'work.json'), 'utf8')).seats) } })
  const {work, done} = works.start('계획서 나눠서 해 줘'); await done
  assert.equal(work.state, 'done', work.messages.at(-1).text); assert.deepEqual([...new Set(seen)], ['data,review']); assert.equal(work.seats, undefined) // 목표 맨 앞의 표시만 본다
  assert.deepEqual([...new Set(kept)], [undefined]) // 일하는 동안에만 있는 것이라 적어 두지 않는다. 앱이 꺼졌다 켜져도 남지 않는다
  const {seatsIn} = require('../work.cjs') // 목표가 여러 줄이어도 목표의 첫머리만 본다. 헤르메스가 보이는 두 꼴
  assert.deepEqual([seatsIn('Delegating task:\n[검토] 계획서 검산\n[문서] 담당이 쓴 금액과 비교'), seatsIn('Delegating 2 tasks\n\n1. [자료] 읽기\n[문서] 줄\n2. [검토] 검산')], [['review'], ['data', 'review']])
  assert.match(require('../prompts.cjs').GUIDE, /\[자료\].*\[문서\].*\[검토\]/) // 에이전트에게 담당을 붙이라고 한다
})
const addForm = async (works, file, hide = []) => works.addShared({form: true, file, hide, seal: (await works.check({files: [file], hide})).seal})
test('학교 양식도 본 사본만 등록하고 더 가린 말은 다음 일에 적용한다', async t => {
  const works = setup(t), file = path.join(works.root, '양식.hwpx'), hide = ['코드숲']
  make(file, '코드숲')
  const ask = {file, form: true, hide}, {seal} = await works.check({files: [file], hide})
  make(file, '바뀐 코드숲')
  await assert.rejects(works.addShared({...ask, seal}), /다시 확인/)
  await assert.rejects(works.addShared(ask), /확인/)
  assert.deepEqual(works.school.forms(), [])
  await addForm(works, file, hide)
  assert.deepEqual(works.school.shared(), [])
  const {work, done} = works.start('양식을 봐 줘'); await done
  const sent = JSON.stringify(works.sentItem(work.id, 1).files)
  assert.match(sent, /바뀐/); assert.doesNotMatch(sent, /코드숲/)
})
test('한 번 넣은 양식은 모든 일에 가명 사본으로 놓이고, 빼거나 바꾸면 따라간다', async t => {
  const works = setup(t), form = path.join(works.root, '출장 신청서.hwpx')
  make(form, '담임 김민준', '학교폭력')
  const {found} = await addForm(works, form); assert.ok(found.includes('김민준'))
  let prompt = ''
  works.answer = async (work, text) => { prompt = text; return '했습니다.\n[분류] 출장 | 신청서' }
  const {work, done} = works.start('출장 신청서 써 줘'); await done
  const placed = () => fs.readdirSync(works.desk(work, '양식'))
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  assert.deepEqual(placed(), ['출장 신청서.hwpx']); assert.match(prompt, /학교 양식: .*출장 신청서\.hwpx/)
  const sent = works.sentItem(work.id, 1); assert.match(JSON.stringify(sent.files), /학교 양식: 출장/); assert.doesNotMatch(JSON.stringify(sent), /김민준/)
  assert.equal(work.messages[0].sensitive, false) // 양식에 있는 말로는 민감하다고 하지 않는다
  const open = works.start('그냥 질문', [], {protect: false}); await open.done
  assert.equal(open.work.state, 'done'); assert.deepEqual(fs.readdirSync(works.desk(open.work, '양식')), ['출장 신청서.hwpx']) // 보호를 끈 일에는 이름이 든 양식도 바꾸지 않고 그대로 놓는다
  assert.match(JSON.stringify(works.sentItem(open.work.id, 1).files), /담임 김민준/)
  make(form, '새 양식', '빈칸'); assert.equal((await addForm(works, form)).replaced, true); assert.equal(works.school.forms().length, 1)
  await works.say(work.id, '다시'); assert.match(JSON.stringify(works.sentItem(work.id, 2).files), /새 양식/); assert.deepEqual(placed(), ['출장 신청서.hwpx'])
  fs.renameSync(works.desk(work, '양식', '출장 신청서.hwpx'), works.desk(work, '양식', '바꾸다 만 이름.hwpx')); await works.say(work.id, '끊긴 뒤'); assert.deepEqual(placed(), ['출장 신청서.hwpx'])
  works.school.dropForm('출장 신청서.hwpx'); await works.say(work.id, '또'); assert.deepEqual(placed(), []); assert.doesNotMatch(prompt, /학교 양식:/)
  assert.throws(() => works.school.dropForm('출장 신청서.hwpx'), WorkError)
  fs.writeFileSync(path.join(works.root, '깨진.hwpx'), 'x'); await assert.rejects(addForm(works, path.join(works.root, '깨진.hwpx')), WorkError); assert.equal(works.school.forms().length, 0)
})
test('공통 자료는 살펴본 것만 들어가고, 일마다 그 일의 가명으로 가려 놓이며, 바꾸거나 빼면 따라간다', async t => {
  const works = setup(t), file = path.join(works.root, '모임방 운영 지침.txt'), form = path.join(works.root, '모임방 운영 지침.hwpx')
  const add = async (hide = []) => works.addShared({file, hide, seal: (await works.check({files: [file], hide})).seal})
  fs.writeFileSync(file, '체험학습 인솔은 학생 20명당 교사 1명\n학교폭력 담당 교사 김민준 010-1234-5678\n코드숲 동아리는 모임방에서 모인다')
  await assert.rejects(works.addShared({file, seal: 'x'}), /다시 확인/) // 살펴보지 않은 것은 넣지 않는다
  const seen = await works.check({files: [file], hide: ['코드숲']}); assert.doesNotMatch(JSON.stringify(seen.files), /김민준|코드숲|1234/)
  const kept = await works.addShared({file, hide: ['코드숲'], seal: seen.seal}), [item] = works.school.shared()
  assert.deepEqual([kept.name, kept.replaced, item.local, item.sensitive, seen.sensitive], ['모임방 운영 지침.txt', false, 'off', true, true]) // 민감한 내용은 넣을 때 한 번 알리고 목록에도 적어 둔다
  const list = path.join(works.root, '../학교 양식/자료/목록.json'), old = JSON.parse(fs.readFileSync(list, 'utf8')).map(({sensitive, ...f}) => f) // 이 표시가 없던 판에서 넣은 것
  fs.writeFileSync(list, JSON.stringify(old)); await works.school.senseShared(); assert.equal(works.school.shared()[0].sensitive, true)
  assert.ok(['김민준', '코드숲', '010-1234-5678'].every(word => item.found.includes(word)), item.found)
  assert.deepEqual(fs.readdirSync(works.root).filter(n => /^\.(자료|확인|점검)/.test(n)), []) // 넣으며 만든 임시 이름표를 남기지 않는다
  make(form, '빈 양식'); await addForm(works, form) // 이름이 같은 양식과 섞이지 않는다
  let prompt = ''
  works.answer = async (work, text) => { prompt = text; return '했습니다.\n[분류] 체험학습 | 계획서' }
  const {work, done} = works.start('박서연 학생 체험학습 계획서 써 줘'); await done
  const placed = w => fs.readdirSync(works.desk(w, '공통')), read = w => fs.readFileSync(works.desk(w, '공통', placed(w)[0]), 'utf8')
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  assert.deepEqual([placed(work), fs.readdirSync(works.desk(work, '양식'))], [['모임방 운영 지침.txt'], ['모임방 운영 지침.hwpx']])
  assert.match(read(work), /20명당 교사 1명/); assert.doesNotMatch(read(work), /김민준|코드숲|1234/)
  assert.match(read(work), /담당 교사 \[교사\d+\] \[전화1\]/) // 넣을 때 교사로 안 사람은 일에서도 교사로 가린다
  assert.match(prompt, /공통 폴더의 공통 자료: .*모임방 운영 지침\.txt/); assert.match(prompt, /학교 양식: .*모임방 운영 지침\.hwpx/)
  const sent = works.sentItem(work.id, 1); assert.match(JSON.stringify(sent.files), /공통 자료: 모임방/); assert.doesNotMatch(JSON.stringify(sent), /김민준|코드숲/)
  assert.equal(work.messages[0].sensitive, false) // 지침에 있는 말로는 민감하다고 하지 않는다
  // 넣을 때 가리라고 한 말은 다른 자료를 살필 때도 가려 보이고 풀 수 없다. 보낼 때와 같다.
  const note = path.join(works.root, '메모.txt'); fs.writeFileSync(note, '코드숲 발표 준비')
  const other = await works.check({files: [note], free: ['코드숲']}); assert.doesNotMatch(JSON.stringify(other.files), /코드숲/); assert.deepEqual(other.refused, ['코드숲']); works.uncheck()
  const open = works.start('그냥 질문', [], {protect: false}); await open.done
  assert.equal(open.work.state, 'done'); assert.deepEqual(placed(open.work), ['모임방 운영 지침.txt']) // 보호를 끈 일에는 이름이 든 자료도 바꾸지 않고 그대로 놓는다
  assert.match(read(open.work), /김민준/); assert.match(read(open.work), /코드숲/); assert.doesNotMatch(read(open.work), /\[(학생|교사|전화)\d+\]/)
  // 뒤늦게 알려 준 말은 이미 놓인 사본의 글과 이름에서도 가려지고, AI에게 알리는 이름도 바뀐다
  works.hide(work.id, '모임방'); await works.say(work.id, '다시')
  assert.doesNotMatch(placed(work)[0] + read(work), /모임방/); assert.doesNotMatch(prompt, /모임방/); assert.match(prompt, /공통 폴더의 공통 자료: /)
  // 같은 글에 가릴 말만 더해 다시 넣어도 놓인 사본이 바뀐다
  const fresh = works.start('새 일'); await fresh.done; assert.match(read(fresh.work), /20명당 교사 1명/)
  assert.equal((await add(['코드숲', '인솔'])).replaced, true); assert.equal(works.school.shared().length, 1)
  await works.say(fresh.work.id, '다시'); assert.doesNotMatch(read(fresh.work), /인솔|김민준|코드숲/); assert.equal(placed(fresh.work).length, 1)
  fs.writeFileSync(file, '교사 1명이 학생 15명을 맡는다'); await add()
  await works.say(fresh.work.id, '또'); assert.match(read(fresh.work), /15명을 맡는다/)
  await works.say(open.work.id, '질문 하나 더'); assert.deepEqual(placed(open.work), ['모임방 운영 지침.txt']); assert.match(read(open.work), /15명을 맡는다/) // 바꿔 넣은 자료는 보호를 끈 일에도 따라간다
  works.school.dropShared('모임방 운영 지침.txt'); await works.say(fresh.work.id, '끝'); assert.deepEqual(placed(fresh.work), []); assert.doesNotMatch(prompt, /공통 자료:/)
  assert.equal(fs.readdirSync(works.desk(fresh.work, '양식')).length, 1); assert.throws(() => works.school.dropShared('모임방 운영 지침.txt'), WorkError)
  assert.deepEqual(fs.readdirSync(path.join(works.school.data, '학교 양식/자료/이름표')), []) // 뺀 자료의 이름표는 남기지 않는다
})
test('등록을 마친 시험지 양식은 원래 글로 학교 양식에 들어가고, 다음 일에는 그 일의 가명으로 가려 놓인다', async t => {
  const works = setup(t), first = works.start('원안지 등록해 줘. 출제는 김민준 선생님, 검수는 이서준 선생님, 고사실 번호는 30726이야.'); await first.done
  const kit = (name, ...lines) => {
    const folder = works.desk(first.work, '학교양식', name); fs.mkdirSync(folder, {recursive: true}); make(path.join(folder, '시험지 양식.hwpx'), ...lines)
    fs.writeFileSync(path.join(folder, '해부.md'), '보고'); fs.writeFileSync(path.join(folder, 'kit.json'), JSON.stringify({kit: name, form: {basename: '시험지 양식.hwpx', sha256: ''}, sample_text: lines, width: 30726, note: '검수 [교사2] 코드숲. 함초롬바탕 11pt 장평 100. 실한컴 렌더 텍스트 층 글자 간격 실측: 소문자 중앙 624. 관리박스는 함초롬돋움'}))
  }
  const save = name => works.school.saveKit(works.desk(first.work), name, works.folder(first.work, '이름표.json')), shelf = path.join(works.school.data, '학교 양식/킷')
  const text = async folder => { const set = JSON.parse(fs.readFileSync(path.join(folder, 'kit.json'), 'utf8')), file = path.join(folder, set.form.basename); assert.equal(set.form.sha256, require('node:crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex')); assert.equal(set.width, 30726); return JSON.stringify([set, (await document({do: 'read', path: file})).spots]) }
  kit('가온고', '지필평가', '출제 [교사1]') // 이 일에서 김민준을 가린 사본으로 등록했다
  assert.match(await save('가온고'), /확인/)
  assert.deepEqual(works.school.kits(), [])
  const wait = works.start('대기 중'); await wait.done
  assert.ok(!fs.existsSync(works.desk(wait.work, '학교양식/가온고')))
  const kitAsk = {kit: '가온고', hide: ['코드숲']}
  await assert.rejects(works.checkKit({...kitAsk, hide: ['가온고']}), /양식 이름/)
  const seen = await works.checkKit(kitAsk)
  assert.match(JSON.stringify(seen.files), /30726/)
  assert.equal(seen.files.length, 2); assert.doesNotMatch(JSON.stringify(seen.files), /김민준|이서준|코드숲/)
  works.uncheck()
  assert.throws(() => works.addKit({...kitAsk, seal: seen.seal}), /다시 확인/)
  assert.deepEqual(works.school.kits(), [])
  works.addKit({...kitAsk, seal: (await works.checkKit(kitAsk)).seal})
  assert.doesNotMatch(fs.readFileSync(path.join(shelf, '가온고', '찾은 말.json'), 'utf8'), /바탕|돋움|한컴|소문자/) // 설정의 보통 말이 이름이 되면 그 뒤 모든 일에서 가려진다
  assert.match(await save('가온고'), /이미 있어/); await assert.rejects(save('없는 것'), WorkError)
  assert.deepEqual(fs.readdirSync(path.join(shelf, '가온고')).sort(), ['.넣음', 'kit.json', '시험지 양식.hwpx', '찾은 말.json']) // 해부 보고는 가져오지 않는다
  assert.match(await text(path.join(shelf, '가온고')), /김민준.*김민준/); assert.doesNotMatch(await text(path.join(shelf, '가온고')), /\[교사1\]/)
  const [kept] = works.school.kits(); assert.equal(kept.name, '가온고 (시험지)'); assert.ok(kept.found.includes('김민준') && kept.found.includes('이서준'), kept.found); assert.match(await works.school.viewForm('가온고 (시험지)'), /지필평가/)
  const open = works.start('그냥 질문', [], {protect: false}); await open.done // 보호를 끈 일에는 이름이 든 것도 원래 글 그대로 놓는다
  assert.match(await text(works.desk(open.work, '학교양식/가온고')), /김민준.*김민준/); assert.doesNotMatch(await text(works.desk(open.work, '학교양식/가온고')), /\[교사\d+\]/)
  const next = works.start('박서연 선생님 시험지 만들어 줘'); await next.done
  const placed = await text(works.desk(next.work, '학교양식/가온고')); assert.doesNotMatch(placed, /김민준|이서준|코드숲/); // 원안지에 없고 설정에만 있던 이름도 가린다
  assert.match(placed, /출제 (\[(?:학생|교사)\d+\]).*출제 \1/); assert.match(JSON.stringify(works.sentItem(next.work.id, 1).files), /시험지 양식/)
  works.school.dropForm('가온고 (시험지)'); assert.deepEqual(works.school.kits(), []); assert.equal(fs.readdirSync(path.join(works.school.data, '지운 것')).length, 1)
  await works.say(next.work.id, '다시'); assert.equal(await text(works.desk(next.work, '학교양식/가온고')), placed) // 이미 놓은 것은 그대로 둔다
  works.hide(next.work.id, '지필평가'); await works.say(next.work.id, '또') // 나중에 가려 달라고 한 말은 놓인 사본에도 가린다. 학교 양식에서 뺀 뒤여도 사본은 남고, 원안지의 지문과 설정의 숫자는 맞는다
  const again = await text(works.desk(next.work, '학교양식/가온고')); assert.doesNotMatch(again, /지필평가|김민준|이서준/); assert.match(again, /출제 \[(학생|교사)\d+\]/); assert.ok(fs.existsSync(works.desk(next.work, '학교양식/가온고/.놓음')))
})
test('등록한 서식 설정도 학교 양식에 들어가 다음 일에 그 일의 가명으로 놓이고, 같은 이름은 덮지 않는다', async t => {
  const works = setup(t), first = works.start('상장 서식 등록해 줘. 담당은 김민준 선생님이야.'); await first.done
  const folder = works.desk(first.work, '학교양식', '가온고-상장'); fs.mkdirSync(folder, {recursive: true})
  make(path.join(folder, '상장.hwpx'), '상장', '담당 [교사1]'); make(path.join(folder, '임명장.hwpx'), '임명장'); fs.writeFileSync(path.join(folder, '상장.빈칸.json'), '{}')
  fs.writeFileSync(path.join(folder, 'kit.json'), JSON.stringify({이름: '가온고-상장', 서식: {상장: {파일: '상장.hwpx', 칸: {수상자: '성명 > right'}, 기본값: {담당: '[교사1]'}}, 임명장: {파일: '임명장.hwpx', 칸: {}}}}))
  const save = work => works.school.saveKit(works.desk(work), '가온고-상장', works.folder(work, '이름표.json')), shelf = path.join(works.school.data, '학교 양식/킷/가온고-상장')
  const set = at => JSON.parse(fs.readFileSync(path.join(at, 'kit.json'), 'utf8')), words = async (at, file) => JSON.stringify((await document({do: 'read', path: path.join(at, file)})).spots)
  assert.match(await save(first.work), /확인/)
  const ask = {kit: '가온고-상장'}, seen = await works.checkKit(ask)
  assert.equal(seen.files.length, 3)
  works.addKit({...ask, seal: seen.seal})
  assert.deepEqual(fs.readdirSync(shelf).sort(), ['.넣음', 'kit.json', '상장.hwpx', '임명장.hwpx', '찾은 말.json']) // 빈칸 목록은 가져오지 않는다
  // 칸을 더 짝지은 뒤 다시 마치면 이 일이 넣은 것은 바꿔 넣는다
  fs.writeFileSync(path.join(folder, 'kit.json'), JSON.stringify({...set(folder), 서식: {...set(folder).서식, 임명장: {파일: '임명장.hwpx', 칸: {성명: '성명 > right'}}}}))
  assert.match(await save(first.work), /확인/)
  works.school.dropForm('가온고-상장 (서식)', true)
  assert.deepEqual(works.school.kits(true), [])
  assert.equal(set(shelf).서식.임명장.칸.성명, undefined)
  await save(first.work)
  const before = await works.checkKit(ask)
  assert.equal(set(shelf).서식.임명장.칸.성명, undefined)
  fs.writeFileSync(path.join(folder, 'rules.json'), '{"안내":"새 설정"}')
  await save(first.work)
  assert.throws(() => works.addKit({...ask, seal: before.seal}), /다시 확인/)
  works.addKit({...ask, seal: (await works.checkKit(ask)).seal})
  assert.equal(set(shelf).서식.임명장.칸.성명, '성명 > right')
  assert.equal(set(shelf).서식.상장.기본값.담당, '김민준'); assert.match(await words(shelf, '상장.hwpx'), /담당 김민준/)
  const [kept] = works.school.kits(); assert.equal(kept.name, '가온고-상장 (서식)'); assert.ok(kept.found.includes('김민준'), kept.found); assert.match(await works.school.viewForm(kept.name), /상장/)
  const open = works.start('그냥 질문', [], {protect: false}); await open.done // 보호를 끈 일에는 걸린 말이 든 것도 원래 글 그대로 놓는다
  assert.match(await words(works.desk(open.work, '학교양식/가온고-상장'), '상장.hwpx'), /담당 김민준/); assert.equal(set(works.desk(open.work, '학교양식/가온고-상장')).서식.상장.기본값.담당, '김민준')
  const next = works.start('박서연 선생님 상장 만들어 줘'); await next.done
  const placed = works.desk(next.work, '학교양식/가온고-상장'); assert.deepEqual(fs.readdirSync(placed).sort(), ['.놓음', 'kit.json', 'rules.json', '상장.hwpx', '임명장.hwpx'])
  assert.deepEqual(Object.values(set(placed).서식).map(spec => spec.파일), ['상장.hwpx', '임명장.hwpx']); assert.match(set(placed).서식.상장.기본값.담당, /^\[(학생|교사)\d+\]$/)
  assert.match(await words(placed, '상장.hwpx'), /담당 \[(학생|교사)\d+\]/); assert.doesNotMatch(await words(placed, '상장.hwpx') + JSON.stringify(set(placed)), /김민준/)
  assert.match(await save(next.work), /이미 있어.*'가온고-상장 \(서식\)'를 뺀/) // 다른 일이 같은 이름으로 넣으려 하면 그대로 둔다
  fs.rmSync(path.join(placed, '임명장.hwpx')); fs.writeFileSync(path.join(placed, '결정표.md'), '상장 칸을 정함'); fs.mkdirSync(path.join(placed, '../.초안/새것'), {recursive: true}); fs.writeFileSync(path.join(placed, '../.초안/새것/.메모.md'), '상장 초안'); works.hide(next.work.id, '상장'); await works.say(next.work.id, '또') // 나중에 가린 말은 놓인 서식에도 가린다. 파일이 덜 있어도 설정에 적힌 파일 이름은 그대로다
  assert.deepEqual(Object.values(set(placed).서식).map(spec => spec.파일), ['상장.hwpx', '임명장.hwpx']); assert.doesNotMatch(await words(placed, '상장.hwpx'), /상장/); assert.ok(!next.work.remask && fs.existsSync(path.join(placed, '.놓음')))
  assert.doesNotMatch(fs.readFileSync(path.join(placed, '결정표.md'), 'utf8') + fs.readFileSync(path.join(placed, '../.초안/새것/.메모.md'), 'utf8'), /상장/) // 설정 옆에 적어 둔 글과 등록하고 있는 것도 가린다
  // 가리지 못한 양식은 AI 폴더 밖으로 치우고 일은 이어 간다
  fs.mkdirSync(path.join(placed, '../.옛-끊긴것')); fs.mkdirSync(path.join(placed, '../.새-끊긴것')) // 예전 판이 바꿔 놓다 끊긴 자리는 옛 것을 되돌린다
  fs.writeFileSync(path.join(placed, '상장.hwpx'), '깨진 파일'); works.hide(next.work.id, '담당'); await works.say(next.work.id, '또 한 번')
  assert.deepEqual(fs.readdirSync(path.join(placed, '..')).filter(n => /끊긴것/.test(n)), ['끊긴것'])
  assert.ok(!next.work.remask); assert.equal(fs.readdirSync(works.folder(next.work, '치운 양식')).length, 3) // 고치기 전 것 둘(양식과 초안)과 가리지 못한 것
  assert.ok(!fs.existsSync(path.join(placed, '결정표.md'))); assert.doesNotMatch(JSON.stringify(set(placed).서식.상장.기본값), /김민준/) // 학교 양식에 있는 것은 지금 이름표로 새로 놓인다
  fs.rmSync(path.join(folder, '임명장.hwpx')); works.school.dropForm(kept.name); await assert.rejects(save(first.work), WorkError) // 설정에 적힌 파일이 없으면 넣지 않는다
})
test('짚어 고친 숫자가 앞에서 준 기안문에도 있으면 고친 본문을 다시 준다', async t => {
  const works = setup(t)
  works.answer = async work => { make(works.desk(work, '결과', '계획.hwpx'), '30명'); return '드립니다.\n  ```기안문\n1. 김민준 외 30명  끝.\n  ```' }
  const {work, done} = works.start('김민준 조 계획서랑 기안문'); await done
  const {spots} = await works.view(work.id, '계획.hwpx'), key = Object.keys(spots).find(k => spots[k] === '30명')
  let asked
  works.answer = async (_, prompt) => { asked = prompt; return JSON.stringify({edits: [{spot: key, before: '30명', after: '28명'}], note: '고쳤습니다.', paste: '1. [학생1] 외 28명  끝.'}) }
  await works.say(work.id, '28명으로', {document: '계획.hwpx', version: 1, spot: key, text: '30명'})
  assert.match(asked, /\[학생1\] 외 30명/); assert.doesNotMatch(asked, /김민준/)
  assert.match(work.messages.at(-1).text, /```기안문\n1\. 김민준 외 28명  끝\.\n```/)
})

test('엑셀을 그려 보이고 짚은 칸만 바꾸며 합계를 다시 계산해 보여 준다', async t => {
  const works = setup(t), file = path.join(works.root, '정산.xlsx')
  execFileSync(python, ['-X', 'utf8', '-c', 'import sys\nfrom openpyxl import Workbook\nb = Workbook(); s = b.active; s.append(["점심", 8500, 90, "=B1*C1"]); b.save(sys.argv[1])', file])
  works.answer = async work => { fs.copyFileSync(file, works.desk(work, '결과', '정산.xlsx')); return '만들었습니다.' }
  const {work, done} = works.start('정산서 만들어 줘'); await done
  const view = await works.view(work.id, '정산.xlsx')
  assert.match(view.html, /data-spot="0!D1"[^>]*>[^]*?765000/); assert.equal(view.spots['0!C1'], '90')
  let prompt
  works.answer = async (w, said) => { prompt = said; return JSON.stringify({edits: [{spot: '0!C1', before: '90', after: '85'}], note: '고쳤습니다.'}) }
  await works.say(work.id, '85로', {document: '정산.xlsx', version: view.version, spot: '0!C1', text: '90', shown: '90'})
  assert.match(prompt, /90/)
  const next = await works.view(work.id, '정산.xlsx')
  assert.equal(next.spots['0!C1'], '85'); assert.equal(next.spots['0!D1'], '=B1*C1'); assert.match(next.html, /722500/)
})

test('고른 교사의 시간표만 이름 없이 AI에게 놓고, 나간 내용에 남긴다', async t => {
  const works = setup(t), folder = path.join(works.root, '알리미')
  execFileSync(python, ['-X', 'utf8', path.join(__dirname, 'alrimi.py'), folder])
  await assert.rejects(works.school.setTimetable({folder: os.tmpdir()}), WorkError)
  assert.equal((await works.school.setTimetable({folder})).weeks.length, 0)
  const {work, done} = works.start('안녕'); await done
  assert.ok(!fs.existsSync(works.desk(work, '시간표.json')))
  const found = await works.school.setTimetable({teacher: '가온교사'}); assert.equal(found.weeks.length, 4); assert.equal(found.picked, true)
  await works.say(work.id, '내일 몇 교시 비어?')
  assert.doesNotMatch(fs.readFileSync(works.desk(work, '시간표.json'), 'utf8'), /교사/)
  const sent = works.sentItem(work.id, 2).files.at(-1); assert.match(sent.name, /^시간표/); assert.match(sent.text, /월 \d교시/)
  await works.say(work.id, '또'); assert.ok(!works.sentItem(work.id, 3).files.some(f => /^시간표/.test(f.name)))
  // 알리미가 쓰는 중이면 같은 교사의 지난번 것은 두고, 교사를 바꿨으면 남기지 않는다
  fs.rmSync(path.join(folder, 'dat/tmp/dayhour_t.kim')); await works.say(work.id, '또'); assert.ok(fs.existsSync(works.desk(work, '시간표.json')))
  assert.match((await works.school.setTimetable({teacher: '교사04'})).error, /새로 받는 중/)
  await works.say(work.id, '또'); assert.ok(!fs.existsSync(works.desk(work, '시간표.json')))
  await works.school.setTimetable({teacher: ''}); await works.say(work.id, '또'); assert.ok(!fs.existsSync(works.desk(work, '시간표.json')))
})

test('시간표와 학사일정의 AI 사본과 보낸 내용은 일마다 같은 가명을 쓰고 원본과 보호를 끈 일은 그대로 둔다', async t => {
  const works = setup(t), at = Date.now(), day = '2026-12-21'
  works.answer = async () => '확인했습니다.'
  const weeks = [{monday: day, known: true, hours: [5], lessons: [{day: 1, period: 2, subject: '별빛반', class: '1-3'}]}]
  const events = [{day, name: '별빛반 발표', note: '연락 010-1234-5678', off: false, grades: [1]}]
  works.school.timetable = async () => ({at, weeks})
  await works.school.setTimetable({teacher: '가온교사'})
  works.school.calendar = async () => ({at, school: {name: '가온학교'}, events})
  works.school.keepWord('별빛반')
  const job = works.start('일정 확인'); await job.done
  await works.say('main', '일정 확인')
  const read = (work, name) => JSON.parse(fs.readFileSync(works.desk(work, name + '.json'), 'utf8'))
  for (const work of [job.work, works.get('main')]) {
    const week = read(work, '시간표').weeks[0], event = read(work, '학사일정').events[0], sent = works.sentItem(work.id, 1).files
    assert.doesNotMatch(JSON.stringify([week, event, sent]), /별빛반|1234/)
    assert.equal(week.monday, day); assert.deepEqual(week.hours, [5]); assert.equal(event.day, day)
    const {subject} = week.lessons[0]
    assert.equal(event.name, subject + ' 발표')
    assert.ok(sent.some(f => f.text.includes(event.note)))
    assert.deepEqual((await works.guard.restore(work.id, {subject, note: event.note})).texts, {subject: '별빛반', note: events[0].note})
  }
  const plain = works.start('일정 확인', [], {protect: false}); await plain.done
  assert.deepEqual(read(plain.work, '시간표').weeks, weeks)
  assert.deepEqual(read(plain.work, '학사일정').events, events)
  assert.match(JSON.stringify(works.sentItem(plain.work.id, 1).files), /별빛반/)
  // 알리미 갱신 중에는 지난 사본을 쓴다. 새로 가릴 말만 바뀌고 기존 가명의 뜻은 그대로다.
  const subject = read(job.work, '시간표').weeks[0].lessons[0].subject
  works.school.timetable = async () => ({error: '새로 받는 중'})
  await works.relist(() => works.school.keepWord('1-3'))
  await works.say(job.work.id, '다시 확인')
  const lesson = read(job.work, '시간표').weeks[0].lessons[0]
  assert.equal(lesson.subject, subject); assert.notEqual(lesson.class, '1-3')
})

test('계정을 바꾸는 동안 맡긴 일은 바꾼 뒤에 시작하고, 보내기 전에 꺼진 일은 처음부터 다시 한다', async t => {
  const works = setup(t), order = []
  let free
  works.hermes.stop = async () => { order.push('바꿈') }; works.prepare = () => {}
  works.answer = async work => { order.push(work.title); if (work.title === '앞') await new Promise(done => { free = done }); return '했습니다.' }
  const first = works.start('앞')
  while (!free) await new Promise(done => setTimeout(done, 20))
  const joined = works.rejoin(), second = works.start('뒤')
  await new Promise(done => setTimeout(done, 100)); assert.deepEqual(order, ['앞'])
  free(); await Promise.all([first.done, joined, second.done]); assert.deepEqual(order, ['앞', '바꿈', '뒤'])
  for (const began of [false, true]) {
    Object.assign(second.work, {state: 'working', began}); works.save(second.work)
    assert.equal(new Works(works.root, {desk: works.deskRoot, command: NO_HERMES}).get(second.work.id).fail.began, began)
  }
})

test('나이스 학사일정을 빠짐없이 받아 놓고, 인증키는 내보내지 않는다', async t => {
  const works = setup(t), rows = Array.from({length: 1003}, (_, n) => ({AA_YMD: n ? '20260513' : '20270302', EVENT_NM: `행사${n}`, SBTR_DD_SC_NM: n ? '해당없음' : '휴업일', TW_GRADE_EVENT_YN: 'Y'}))
  let down = false
  const hub = require('node:http').createServer((req, res) => {
    const url = new URL(req.url, 'http://a'), ask = url.searchParams, name = url.pathname.slice(1), n = (ask.get('pIndex') - 1) * 1000
    if (down) return res.end('<html>')
    if (ask.get('KEY') !== 'good') return res.end(JSON.stringify({RESULT: {CODE: 'ERROR-290'}}))
    const all = name === 'schoolInfo' ? [{ATPT_OFCDC_SC_CODE: 'B10', SD_SCHUL_CODE: '1', SCHUL_NM: '가온고등학교', ORG_RDNMA: '가온로 1'}] : rows
    res.end(JSON.stringify({[name]: [{head: [{list_total_count: all.length}]}, {row: all.slice(n, n + 1000)}]}))
  })
  await new Promise(done => hub.listen(0, '127.0.0.1', done))
  process.env.SCHOOL_NEIS = `http://127.0.0.1:${hub.address().port}/`
  t.after(() => { delete process.env.SCHOOL_NEIS; hub.close(); hub.closeAllConnections() })
  await assert.rejects(works.school.findSchools({name: '가온'}), /인증키를 먼저/)
  await assert.rejects(works.school.findSchools({name: '가온', key: 'bad'}), /맞지 않습니다/)
  assert.equal((await works.school.calendar()).key, false)
  const [school] = await works.school.findSchools({name: '가온', key: 'good'}), year = await works.school.setSchool(school)
  assert.equal(year.events.length, 1003); assert.deepEqual(year.events.at(-1), {day: '2027-03-02', name: '행사0', off: true, grades: [2]})
  assert.ok(!JSON.stringify(year).includes('good'))
  const {work, done} = works.start('안녕'); await done
  assert.doesNotMatch(fs.readFileSync(works.desk(work, '학사일정.json'), 'utf8'), /good/)
  assert.match(works.sentItem(work.id, 1).files.at(-1).name, /^학사일정/)
  down = true
  const old = await works.school.calendar(true); assert.equal(old.events.length, 1003); assert.match(old.error, /받지 못했습니다/); assert.equal(old.kind, 'net')
  down = false; fs.writeFileSync(path.join(works.root, '../학사일정.json'), JSON.stringify({key: 'bad', school}))
  const none = await works.school.calendar(); assert.deepEqual([none.at, none.events, none.kind], [null, [], 'key'])
})

test('기억만 바뀌었거나 앱을 다시 켰을 때 그대로인 스킬 파일을 다시 열지 않고, 크기가 같게 바뀐 스킬은 본다', async t => {
  const works = setup(t), skill = works.hermes.home('skills/school/trip/SKILL.md'), read = fs.readFileSync, opened = []
  fs.mkdirSync(path.dirname(skill), {recursive: true}); fs.writeFileSync(skill, '하나 둘')
  fs.readFileSync = (file, ...rest) => { if (/SKILL\.md$|references/.test(String(file))) opened.push(file); return read(file, ...rest) }; t.after(() => { fs.readFileSync = read })
  const remember = async (at, text) => { fs.mkdirSync(at.hermes.home('memories'), {recursive: true}); fs.writeFileSync(at.hermes.home('memories/USER.md'), text); await at.hermes.vet() }
  await works.hermes.vet(); await new Promise(resolve => setTimeout(resolve, 150)); await remember(works, '반말을 쓴다'); opened.length = 0 // 방금 놓은 파일은 한 번 더 읽는다
  await remember(works, '존댓말을 쓴다'); assert.deepEqual(opened, [])
  const again = new Works(works.root, {desk: works.deskRoot, command: works.command}); t.after(() => again.closeLines())
  await remember(again, '짧게 쓴다'); assert.deepEqual(opened, [])
  const seen = [], scan = again.guard.scan.bind(again.guard); again.guard.scan = (texts, before) => { seen.push(...texts); return scan(texts, before) }
  fs.writeFileSync(skill, '하나 셋'); await again.hermes.vet(); assert.ok(seen.some(text => text.includes('하나 셋')))
})

test('최초 스킬 검사에서 처음 모양 전체를 반복 탐색하거나 방금 쓴 사본을 다시 읽지 않는다', async t => {
  const works = setup(t), h = works.hermes, checked = path.join(works.root, '../확인한 것')
  const names = ['alpha', 'bravo', 'charlie', 'delta']
  for (const name of names) {
    const dir = h.home('skills', name)
    fs.mkdirSync(dir, {recursive: true}); fs.writeFileSync(path.join(dir, 'SKILL.md'), name)
  }
  const base = path.join(checked, '처음 모양'), list = fs.readdirSync, read = fs.readFileSync
  let walks = 0, reads = 0
  t.mock.method(fs, 'readdirSync', (dir, ...args) => {
    if (dir === base) walks++
    return list(dir, ...args)
  })
  t.mock.method(fs, 'readFileSync', (file, ...args) => {
    if (typeof file === 'string' && file.startsWith(checked + path.sep) && names.includes(path.basename(path.dirname(file)))) reads++
    return read(file, ...args)
  })
  assert.equal(await h.vet(), 0)
  assert.ok(walks <= 2 && reads === 0, `처음 모양 전체 탐색 ${walks}회, 방금 쓴 사본 읽기 ${reads}회`)
  for (const name of names) for (const dir of ['스킬', '처음 모양']) assert.equal(read(path.join(checked, dir, name, 'SKILL.md'), 'utf8'), name)
  fs.writeFileSync(h.home('skills/alpha/SKILL.md'), 'ALPHA')
  assert.deepEqual(h.learned().changed.map(item => item.id), ['alpha'])
})

test('최초 검사 도중 사본을 쓴 직후 같은 길이로 바뀐 기본 스킬도 검사해 되돌린다', async t => {
  const works = setup(t), h = works.hermes, file = h.home('skills/alpha/SKILL.md')
  fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, 'clean')
  const base = path.join(works.root, '../확인한 것/처음 모양/alpha/SKILL.md'), write = fs.writeFileSync
  t.mock.method(fs, 'writeFileSync', (to, ...rest) => {
    write(to, ...rest)
    if (to === base) write(file, 'Elara')
  })
  h.hidden = () => ['Elara']
  assert.equal(await h.vet(), 1)
  assert.equal(fs.readFileSync(file, 'utf8'), 'clean')
})

test('에이전트가 고친 기본 스킬은 배운 것에 나오고 처음으로 되돌린다', async t => {
  const works = setup(t), skill = works.hermes.home('skills/school/trip/SKILL.md')
  fs.mkdirSync(path.dirname(skill), {recursive: true}); fs.writeFileSync(skill, '---\ndescription: 체험학습\n---\n처음 글\n')
  await works.hermes.vet(); assert.deepEqual(works.hermes.learned().changed, [])
  fs.appendFileSync(skill, '## 조를 먼저 나눈다\n'); await works.hermes.vet()
  const [item] = works.hermes.learned().changed; assert.equal(item.text, 'trip'); assert.equal(item.about, '조를 먼저 나눈다')
  works.forget(item); assert.deepEqual(works.hermes.learned().changed, []); assert.doesNotMatch(fs.readFileSync(skill, 'utf8'), /조를/)
  // 처음 글에 걸리는 말이 있어도 되돌린 것이 유지되고, 지운 파일도 돌아온다
  const extra = path.join(path.dirname(skill), 'a.md'); fs.writeFileSync(extra, '담당 김민준 010-1234-5678\n')
  fs.rmSync(path.join(works.root, '../확인한 것'), {recursive: true}); await works.hermes.vet()
  fs.writeFileSync(skill, '---\ndescription: 체험학습\n---\n'); fs.rmSync(extra); await works.hermes.vet()
  works.forget(works.hermes.learned().changed[0]); await works.hermes.vet()
  assert.match(fs.readFileSync(extra, 'utf8'), /김민준/); assert.match(fs.readFileSync(skill, 'utf8'), /처음 글/); assert.deepEqual(works.hermes.learned().changed, [])
})

test('헤르메스 판마다 다른 도구 목록을 읽고, 모르는 모양이면 믿지 않는다', () => {
  const {toolNames} = require('../line.cjs')
  assert.deepEqual(toolNames('Available tools (2):\n  memory: Save things, always\n  skill_view: Read a skill'), ['memory', 'skill_view'])
  assert.deepEqual(toolNames('Available tools (3):\n  memory: memory\n  skills: skill_manage, skill_view'), ['memory', 'skill_manage', 'skill_view'])
  assert.deepEqual(toolNames('Available tools (9):\n  memory: memory'), [])
  assert.deepEqual(toolNames('No tools available.'), [])
})

test('학교 스킬은 앱이 넣고, 새 판은 파일마다 넣으며 고쳐 쓴 파일은 덮지 않는다', async t => {
  const works = setup(t), put = (name, text, file = 'SKILL.md') => { const to = path.join(school, 'skills', name, file); fs.mkdirSync(path.dirname(to), {recursive: true}); fs.writeFileSync(to, text) }
  t.after(() => fs.rmSync(path.join(school, 'skills'), {recursive: true}))
  const read = (name, file = 'SKILL.md') => fs.readFileSync(works.hermes.home('skills/school', name, file), 'utf8')
  const mine = works.hermes.home('skills/school/gian/SKILL.md'); fs.mkdirSync(path.dirname(mine), {recursive: true}); fs.writeFileSync(mine, '우리 학교에서 고친 글'); fs.writeFileSync(path.join(path.dirname(mine), '내 메모.md'), '전부터 있던 파일')
  put('gian', '처음 판'); put('gian', '기안 문법', '문법.md'); put('trip', '처음 판 홍길동'); put('trip', '준비물 하나', '준비물.md'); put('trip', '옛 안내', '옛것.md'); put('pseudonymize', '이름 가리기')
  await works.hermes.vet(); await works.hermes.vet()
  // 앱이 넣기 전부터 있던 것은 앱이 넣은 모양을 모르니 고친 것으로 보아 두고, 없는 파일만 더한다
  assert.equal(read('gian'), '우리 학교에서 고친 글'); assert.equal(read('gian', '문법.md'), '기안 문법')
  assert.equal(read('trip'), '처음 판 홍길동'); assert.ok(!fs.existsSync(works.hermes.home('skills/school/pseudonymize')))
  assert.deepEqual([works.hermes.learned().skills, works.hermes.learned().changed.map(c => c.id)], [[], ['gian']])
  put('trip', '다음 판 김민준'); works.hermes.vetted = null; await works.hermes.vet() // 새 판은 앱을 다시 켤 때 온다
  assert.equal(read('trip'), '다음 판 김민준'); assert.ok(!works.hermes.learned().changed.some(c => c.id === 'trip'))
  // 에이전트가 한 파일을 고쳐 쓴 뒤 새 판이 오면, 고친 파일은 남고 손대지 않은 파일은 새 판이 되며 새로 생긴 파일이 들어오고 빠진 파일은 나간다
  fs.writeFileSync(works.hermes.home('skills/school/trip/SKILL.md'), '조를 먼저 나눈다'); fs.writeFileSync(works.hermes.home('skills/school/trip/내 메모.md'), '따로 넣은 파일')
  put('trip', '세 번째 판'); put('trip', '준비물 둘', '준비물.md'); put('trip', '새 판에 생긴 파일', '문법.md'); fs.rmSync(path.join(school, 'skills/trip/옛것.md')); await works.hermes.vet()
  assert.deepEqual([read('trip'), read('trip', '준비물.md'), read('trip', '문법.md'), read('trip', '내 메모.md')], ['조를 먼저 나눈다', '준비물 둘', '새 판에 생긴 파일', '따로 넣은 파일'])
  assert.ok(!fs.existsSync(works.hermes.home('skills/school/trip/옛것.md')))
  // 고친 것을 배운 것에서 지우면 새 판이 된다
  const changed = works.hermes.learned().changed.find(c => c.id === 'trip'); works.hermes.forget(changed, () => {}); assert.equal(read('trip'), '세 번째 판')
  // 설치 기록(학교 스킬.json)을 잃어도 고친 파일은 덮지 않는다
  fs.writeFileSync(works.hermes.home('skills/school/trip/SKILL.md'), '다시 고친 글'); fs.rmSync(works.hermes.home('school-agent/학교 스킬.json')); works.hermes.vetted = null; await works.hermes.vet()
  assert.equal(read('trip'), '다시 고친 글')
  put('gian', '둘째 판'); put('gian', '기안 문법 둘', '문법.md'); works.hermes.vetted = null; await works.hermes.vet()
  assert.deepEqual([read('gian'), read('gian', '문법.md'), read('gian', '내 메모.md')], ['우리 학교에서 고친 글', '기안 문법 둘', '전부터 있던 파일'])
  // 쓰던 중에 교사가 만들어 둔 스킬과 같은 이름을 앱이 처음 넣어도, 다음 판이 교사의 글을 덮지 않는다
  const own = works.hermes.home('skills/school/plan/SKILL.md'); fs.mkdirSync(path.dirname(own), {recursive: true}); fs.writeFileSync(own, '내가 만든 계획 스킬')
  put('plan', '앱의 첫 판'); works.hermes.vetted = null; await works.hermes.vet(); put('plan', '앱의 둘째 판'); works.hermes.vetted = null; await works.hermes.vet()
  assert.equal(read('plan'), '내가 만든 계획 스킬'); assert.ok(works.hermes.learned().changed.some(c => c.id === 'plan'))
  // 기재요령(setuk)은 해마다 앱의 것으로 바뀌고, 교사가 고친 세특 패턴(setuk-style)은 남는다
  for (const name of ['setuk', 'setuk-style']) fs.writeFileSync(works.hermes.home('skills/school', name, 'SKILL.md'), '내 패턴')
  works.hermes.vetted = null; await works.hermes.vet()
  assert.match(read('setuk'), /2026학년도 기재요령/); assert.equal(read('setuk-style'), '내 패턴')
  // 엔진 폴더에만 있는 문법 문서를 스킬 폴더에 함께 넣고, 그 때문에 교사가 고친 것으로 보지 않으며, 문법이 바뀌면 새로 넣는다
  const grammar = path.join(school, 'trip2', 'references', '문법.md'), placed = works.hermes.home('skills/school/trip2/references/문법.md')
  t.after(() => fs.rmSync(path.join(school, 'trip2'), {recursive: true}))
  fs.mkdirSync(path.dirname(grammar), {recursive: true}); fs.writeFileSync(grammar, '## 발문 {5점}'); put('trip2', '문법을 읽는다')
  works.hermes.vetted = null; await works.hermes.vet(); works.hermes.vetted = null; await works.hermes.vet()
  assert.equal(fs.readFileSync(placed, 'utf8'), '## 발문 {5점}'); assert.ok(!works.hermes.learned().changed.some(c => c.id === 'trip2'))
  fs.writeFileSync(grammar, '## 발문 {10점}'); works.hermes.vetted = null; await works.hermes.vet()
  assert.equal(fs.readFileSync(placed, 'utf8'), '## 발문 {10점}')
})

test('미리 열어 둔 자리를 첫 일이 이어받고, 기억이나 말투가 바뀌면 새로 연다', async t => {
  const works = setup(t), opened = []
  works.connect = async work => { if (work.id === 'main') return; opened.push(work.id); work.session ||= 's' + opened.length }
  await works.prepare(); await works.prepare(); assert.equal(opened.length, 1); assert.equal(works.list().length, 1) // 메인 대화만 있다
  const {work, done} = works.start('계획서 만들어 줘'); await done
  assert.equal(work.id, opened[0]); assert.equal(work.session, 's1'); assert.equal(works.spare, null)
  await works.prepare()
  fs.mkdirSync(works.hermes.home('memories'), {recursive: true}); fs.writeFileSync(works.hermes.home('memories/USER.md'), '존댓말을 쓴다')
  const next = works.start('하나 더'); await next.done
  assert.equal(next.work.id, opened[2]); assert.equal(next.work.session, 's4')
  fs.writeFileSync(works.hermes.home('SOUL.md'), '예전 연락처 010-1234-5678')
  await works.prepare()
  works.hermes.resetSoul()
  const fresh = works.start('새 일'); await fresh.done
  assert.equal(fresh.work.session, 's6')
})

test('자료를 넣어 확인 창을 거친 새 일도 미리 열어 둔 대화를 이어받고, 확인하는 사이 다른 일이 가져가지 않는다', async t => {
  const works = setup(t), opened = []
  works.connect = async work => { if (work.id === 'main') return; opened.push(work.id); work.session ||= 's' + opened.length }
  const file = path.join(works.root, '..', '상담 메모.txt'); fs.writeFileSync(file, '김민준 학생 상담')
  await works.prepare()
  const ask = {text: '정리해 줘', files: [file]}
  works.uncheck(); await works.check(ask); works.uncheck() // 창을 닫았다가 다시 보내도 그 자리는 남는다
  const {seal} = await works.check(ask), other = works.start('메인이 시킨 다른 일') // 확인 창이 떠 있는 사이 열린 일
  assert.notEqual(other.work.id, opened[0])
  const {work, done} = works.start(ask.text, ask.files, works.approve({...ask, seal})); await done; await other.done
  assert.equal(work.state, 'done', work.fail?.text); assert.equal(work.id, opened[0]); assert.equal(work.session, 's1'); assert.equal(works.spare, null)
  assert.ok(fs.existsSync(works.folder(work, '자료', '상담 메모.txt')))
})

test('새 일은 어느 단계에 있는지 그대로 보이고, 미리 연 대화가 없으면 가리는 동안 연결부터 켠다', async t => {
  const works = setup(t), seen = [], lines = [], vet = works.hermes.vet.bind(works.hermes)
  works.on('change', work => { if (work.id !== 'main' && work.status && work.status !== seen.at(-1)) seen.push(work.status) })
  works.hermes.guarded = () => true
  works.hermes.vet = () => { lines.push([...works.lines.keys()]); return vet() }
  const {work, done} = works.start('계획서 만들어 줘'); await done
  assert.deepEqual(seen, ['일을 시작하는 중', '기억과 스킬을 살피는 중', '이름과 연락처를 바꾸는 중', '준비하는 중', 'AI의 답을 기다리는 중'])
  assert.deepEqual(lines[0], [work.id])
})

test('로그인 뒤 엔진이나 연결이 꺼지지 않아도 그 뒤에 맡긴 일이 끝없이 멈춰 있지 않고, 무엇을 기다리는지 보인다', {timeout: 60000}, async t => {
  const works = setup(t), seen = []
  works.command = [process.execPath, '-e', 'setInterval(() => {}, 1000)']; works.hermes.patience = 1; works.patience = 1; works.prepare = () => {} // 끄라고 해도 끝나지 않는 엔진
  works.closeLines = () => new Promise(() => {})
  works.on('change', work => { if (work.id !== 'main' && work.status && work.status !== seen.at(-1)) seen.push(work.status) })
  const again = works.rejoin('chatgpt', false), {work, done} = works.start('계획서 만들어 줘')
  await done; await again; delete works.closeLines
  assert.equal(work.state, 'done'); assert.deepEqual(seen.slice(0, 2), ['일을 시작하는 중', '연결을 바꾸고 엔진을 다시 켜는 중'])
})

test('가명을 확정하는 사이 로그인이 끝나도 일과 로그인이 서로를 기다리며 서지 않는다', {timeout: 60000}, async t => {
  const works = setup(t), file = path.join(works.root, '..', '메모.txt'), ask = {text: '정리해 줘', files: [file]}, commit = works.guard.commit.bind(works.guard)
  fs.writeFileSync(file, '김민준 상담'); works.hermes.stop = async () => {}; works.prepare = () => {}
  const {seal} = await works.check(ask); let again
  works.guard.commit = async (...rest) => { again = works.rejoin('chatgpt', false); return commit(...rest) } // 확정하는 사이 로그인이 끝났다
  const {work, done} = works.start(ask.text, ask.files, works.approve({...ask, seal}))
  await done; await again; assert.equal(work.state, 'done')
})

test('미리 열던 자리를 버렸으면 뒤늦게 이어 열지 않아, 같은 번호의 새 일 기록을 덮지 않는다', async t => {
  const works = setup(t), file = path.join(works.root, '..', '메모.txt'), opened = []; fs.writeFileSync(file, '김민준 상담')
  works.connect = async work => { if (work.id !== 'main') opened.push(work) }
  let go; const vet = works.hermes.vet.bind(works.hermes); works.warm.set('main', {}); works.hermes.vet = () => new Promise(resolve => { go = resolve })
  const early = works.prepare(), ask = {text: '정리해 줘', files: [file]}, spare = works.spare.work
  const {seal} = await works.check(ask)
  for (let n = 0; n < 200 && !go; n++) await new Promise(resolve => setTimeout(resolve, 50))
  works.hermes.undone(); works.hermes.vet = vet // 기억에서 되돌린 것이 있어 열던 자리를 버린다
  const {work, done} = works.start(ask.text, ask.files, works.approve({...ask, seal})); go(); await early; await done
  assert.equal(work.id, spare.id); assert.ok(!opened.includes(spare)); assert.equal(works.get(work.id), work)
})

test('창을 닫고 바로 다시 확인해도 앞 창의 늦은 확인이 새 창의 초안을 지우지 않고, 원본이 없어지면 확인한 것을 남기지 않는다', async t => {
  const works = setup(t), file = path.join(works.root, '..', '메모.txt'), ask = {text: '정리해 줘', files: [file]}; fs.writeFileSync(file, '김민준 상담')
  works.connect = async () => {}
  await works.prepare()
  const mask = works.guard.mask.bind(works.guard), scopes = []; let go
  works.guard.mask = async (scope, more) => { scopes.push(scope); if (scopes.length === 1) await new Promise(resolve => { go = resolve }); return mask(scope, more) }
  const first = works.check(ask)
  for (let n = 0; n < 200 && !go; n++) await new Promise(resolve => setTimeout(resolve, 50))
  works.uncheck(); const {seal} = await works.check(ask); go(); assert.ok((await first).gone)
  assert.notEqual(scopes[0], scopes[1])
  const {work, done} = works.start(ask.text, ask.files, works.approve({...ask, seal})); await done; assert.equal(work.state, 'done')
  const again = await works.check({...ask, text: '또'}); fs.rmSync(file)
  assert.throws(() => works.approve({...ask, text: '또', seal: again.seal}), /읽지 못해/); assert.equal(works.checked.size, 0); assert.equal(works.lent, null)
})

test('로그인을 기다렸던 일이 일하는 사이 또 로그인하면 그 일이 끝나기를 기다린다', {timeout: 60000}, async t => {
  const works = setup(t); works.prepare = () => {}
  let stop, stops = 0, reached, finish; works.hermes.stop = () => ++stops === 1 ? new Promise(resolve => { stop = resolve }) : Promise.resolve()
  const at = new Promise(resolve => { reached = resolve }); works.connect = async () => { reached(); await new Promise(resolve => { finish = resolve }); throw new Error('시험은 여기까지') }
  const first = works.rejoin('chatgpt', false), {done} = works.start('계획서 만들어 줘')
  for (let n = 0; n < 100 && !stop; n++) await new Promise(resolve => setTimeout(resolve, 20))
  stop(); await first; await at
  const second = works.rejoin('chatgpt', false); await new Promise(resolve => setTimeout(resolve, 200))
  assert.equal(stops, 1); finish(); await done; await second; assert.equal(stops, 2)
})

test('로그인이 겹치면 차례로 바꿔, 앞의 로그인이 그 뒤에 연 엔진을 끄지 않는다', async t => {
  const works = setup(t), order = []; works.prepare = () => {}
  works.hermes.stop = async () => { order.push('끔') }
  let go; const close = works.closeLines; works.closeLines = () => { order.push('닫음'); return go ? Promise.resolve() : new Promise(resolve => { go = resolve }) }
  const first = works.rejoin('chatgpt', false), second = works.rejoin('chatgpt', false)
  await new Promise(resolve => setTimeout(resolve, 100)); assert.deepEqual(order, ['닫음']); go(); await first; await second; works.closeLines = close
  assert.deepEqual([order, works.switching], [['닫음', '끔', '닫음', '끔'], null])
})

// 메인 대화의 AI 자리에서 도구를 부른다. 앱과의 통로와 도구 서버의 코드는 진짜다.
const ask = (works, name, args) => new Promise((resolve, reject) => require('node:child_process').execFile(python, ['-X', 'utf8', '-c',
  'import sys, json; sys.path.insert(0, sys.argv[1]); import main_tools\ntry: out = {"ok": getattr(main_tools, sys.argv[2])(**json.loads(sys.argv[3]))}\nexcept ValueError as e: out = {"error": str(e)}\nprint(json.dumps(out))',
  path.join(__dirname, '../engine'), name, JSON.stringify(args)], {env: {...process.env, SCHOOL_WORK_DIR: works.desk({id: 'main'})}, encoding: 'utf8'}, (error, out) => error ? reject(error) : resolve(JSON.parse(out))))
test('지난 일과 메인 일 목록은 전화번호를 가린 뒤 교사의 앞말은 500자, 최근 말은 3000자로 줄인다', async t => {
  const works = setup(t), seen = {}
  works.answer = async () => '정리했습니다.'
  const old = works.start('기록', [], {protect: false}); await old.done
  const line = n => '글 '.repeat(n / 2) + '010-1234-5678 한도를 넘는 뒷부분'
  old.work.messages = [{who: 'teacher', text: line(490)}, ...Array(5).fill({who: 'agent', text: '답'}), {who: 'teacher', text: line(2990)}]
  works.answer = async work => {
    const tool = work.id === 'main' ? 'list' : 'past'
    seen[tool] = await works.hub.answer({do: tool, work: old.work.id}, work.id)
    return '확인했습니다.'
  }
  await works.start('지난 일 확인').done
  await works.say('main', '일 목록 확인')
  for (const [tool, mask] of [['past', '(전화)'], ['list', '[전화1]']]) {
    const rows = seen[tool].split('\n').filter(row => row.startsWith('교사: '))
    assert.equal(rows.length, 2)
    for (const [i, limit] of [500, 3000].entries()) {
      assert.ok(rows[i].includes(mask)); assert.doesNotMatch(rows[i], /010|뒷부분/)
      assert.ok(rows[i].length <= '교사: '.length + limit)
    }
  }
})
test('바로 연 새 일도 지난 일을 살핀다: 지난 일의 사람은 누구인지 지워 주고, 보호를 끈 일에는 보호를 켠 지난 일을 주지 않는다', async t => {
  const works = setup(t), seen = {}
  const past = async (work, id = '') => { await works.hub.open(works.desk(work, '앱.json'), work.id); const {port, key} = JSON.parse(fs.readFileSync(works.desk(work, '앱.json'), 'utf8')); return (await fetch(`http://127.0.0.1:${port}/`, {method: 'POST', body: JSON.stringify({key, do: 'past', work: id})})).json() }
  works.answer = async (work, prompt) => { seen[work.id] = prompt; return '정리했습니다.\n[분류] 상담 | 상담 정리' }
  const old = works.start('3학년 김민준 학생 상담한 내용을 정리해 줘'); await old.done
  await works.say(old.work.id, '보호자와 통화한 날짜를 빠뜨렸어. 넣어 줘')
  assert.doesNotMatch(seen[old.work.id], /works_past/) // 지난 일이 없으면 보라고 하지 않는다
  const out = {}
  works.answer = async (work, prompt) => {
    seen[work.id] = prompt
    out.list = await past(work); out.one = await past(work, old.work.id); out.self = await past(work, work.id); out.main = await past(work, 'main')
    return '만들었습니다.\n[분류] 상담 | 상담 계획'
  }
  const now = works.start('올해 상담 계획 세워 줘'); await now.done
  assert.equal(now.work.state, 'done', now.work.messages.at(-1).text)
  assert.match(seen[now.work.id], /works_past로 지난 일을 본다/)
  assert.match(out.list.ok, new RegExp(`^${old.work.id} \\| 상담 \\| 상담 정리 \\| 끝남`)); assert.doesNotMatch(out.list.ok, new RegExp(now.work.id))
  assert.match(out.one.ok, /교사: 3학년 \(학생\) 학생 상담한 내용/); assert.match(out.one.ok, /통화한 날짜를 빠뜨렸어/); assert.doesNotMatch(out.one.ok, /김민준/)
  assert.match(out.self.error, /지난 일이 없다/); assert.match(out.main.error, /지난 일이 없다/)
  assert.equal(now.work.since, undefined); assert.equal(now.work.messages.at(-1).text, '만들었습니다.')
  // 지난 일에서 읽은 민감한 내용은 교사의 이번 말에 표시된다
  const plain = async (work, prompt) => { seen[work.id] = prompt; return '네.\n[분류] 안내 | 안내문' }
  works.answer = async (work, prompt) => { await past(work, old.work.id); return plain(work, prompt) }
  const form = works.start('가정통신문 틀 잡아 줘'); await form.done; assert.equal(form.work.messages.find(m => m.who === 'teacher').sensitive, true); works.answer = plain
  // 메인이 시킨 일은 메인이 이미 보았으므로 다시 보라고 하지 않는다
  const told = works.start('가정통신문 만들어 줘', [], {via: true}); await told.done; assert.doesNotMatch(seen[told.work.id], /works_past/)
  // 보호를 끈 일: 보호를 켠 지난 일은 목록에도 없고 번호로도 읽지 못한다. 보호를 끈 지난 일은 그대로 본다
  const bare = works.start('급식 안내문 만들어 줘', [], {protect: false}); await bare.done; assert.doesNotMatch(seen[bare.work.id], /works_past/)
  works.answer = async (work, prompt) => { seen[work.id] = prompt; out.off = await past(work); out.offOne = await past(work, old.work.id); return '만들었습니다.\n[분류] 급식 | 식단 안내' }
  const open = works.start('식단 안내문도 만들어 줘', [], {protect: false}); await open.done
  assert.match(seen[open.work.id], /works_past/); assert.match(out.off.ok, new RegExp(`^${bare.work.id} `)); assert.doesNotMatch(out.off.ok, /상담/); assert.match(out.offOne.error, /지난 일이 없다/)
  // 적어 둔 글만 보내기로 한 예약 일은 지난 일을 보라는 말도 없고, 도구를 불러도 주지 않는다
  works.answer = async (work, prompt) => { seen[work.id] = prompt; out.timed = await past(work); out.timedOne = await past(work, old.work.id); return '만들었습니다.\n[분류] 안내 | 주간 안내' }
  const timed = works.start('이번 주 안내문 만들어 줘', [], {timed: 'weekly', bare: true}); await timed.done
  assert.doesNotMatch(seen[timed.work.id], /works_past/); assert.match(out.timed.ok, /볼 수 있는 지난 일이 없다/); assert.match(out.timedOne.error, /지난 일이 없다/)
})
test('지난 일의 글은 누구인지 지워서 준다: 이 일의 이름표, 풀어 둔 말, 놓인 자료와 문서는 그대로다', async t => {
  const works = setup(t), out = {}, root = path.dirname(works.root), note = path.join(root, '메모.txt'), sheet = path.join(root, '2학년 3반 출석부.csv')
  const past = async (work, id = '') => { await works.hub.open(works.desk(work, '앱.json'), work.id); const {port, key} = JSON.parse(fs.readFileSync(works.desk(work, '앱.json'), 'utf8')); return (await fetch(`http://127.0.0.1:${port}/`, {method: 'POST', body: JSON.stringify({key, do: 'past', work: id})})).json() }
  fs.writeFileSync(sheet, '2학년 3반 출석부\n번호,성명\n1,최가을\n')
  const read = await works.school.readRoster(sheet); await works.relist(() => works.school.keepRoster(read.id))
  works.answer = async () => '정리했습니다.\n[분류] 상담 | 상담 정리'
  // 보호를 끈 지난 일에는 이름표가 없어, 그 일의 학생 이름을 아는 것은 이름 찾기와 명단뿐이다
  const plain = works.start('3학년 김하늘 학생 상담한 내용을 정리해 줘. 가을 학생 상담도 함께.', [], {protect: false}); await plain.done
  // 손으로 가리라고 한 말은 그 일의 이름표만 안다
  const hid = works.start('별빛나래 동아리 대표와 상담한 내용을 정리해 줘', [], {hide: ['별빛나래']}); await hid.done
  fs.writeFileSync(note, '초청 강연 준비 메모\n별빛나래 동아리가 진행을 돕는다.\n')
  const book = work => fs.readFileSync(works.folder(work, '이름표.json'), 'utf8'), file = work => fs.readFileSync(works.desk(work, '자료', fs.readdirSync(works.desk(work, '자료'))[0]), 'utf8')
  works.answer = async (work, prompt) => {
    out.prompt = prompt; out.book = book(work); out.file = file(work)
    out.plain = await past(work, plain.work.id); out.hid = await past(work, hid.work.id); out.list = await past(work)
    out.same = book(work) === out.book && file(work) === out.file && work.since === undefined
    return '세웠습니다.\n[분류] 행사 | 초청 강연'
  }
  const now = works.start('김하늘 작가와 최가을 작가 초청 강연 계획을 세워 줘', [note], {free: ['김하늘', '최가을']}); await now.done
  assert.equal(now.work.state, 'done', now.work.messages.at(-1).text)
  assert.match(out.prompt, /김하늘 작가와 최가을 작가/) // 이 일에서는 교사가 풀어 둔 말이다
  assert.match(out.plain.ok, /\(학생\) 학생 상담한 내용/); assert.doesNotMatch(out.plain.ok, /김하늘|가을|\[학생/) // 지난 일의 같은 이름은 학생일 수 있다. 명단의 짧은 이름도
  assert.doesNotMatch(out.hid.ok, /별빛나래/); assert.doesNotMatch(out.list.ok, /김하늘|별빛나래/)
  assert.equal(out.same, true) // 이 일의 이름표와 놓인 자료는 건드리지 않는다
  works.answer = async (work, prompt) => { out.next = prompt; return '네.\n[분류] 행사 | 초청 강연' }; await works.say(now.work.id, '김하늘 작가 약력도 넣어 줘')
  assert.match(out.next, /김하늘 작가 약력/) // 풀어 둔 말은 살핀 뒤에도 그대로다
})
test('메인 대화는 맞는 일에 시키고, 이름은 대화마다 따로 바꾸고, 결과를 받아 다음 말에 함께 알린다', async t => {
  const works = setup(t), main = works.get('main'), roster = path.join(works.root, '명단.csv')
  await works.hub.open(works.desk(main, '앱.json'), 'main')
  fs.writeFileSync(roster, '학번,이름\n31027,김민준\n31028,별빛나래\n')
  const seen = {}; let script
  const finished = async () => { assert.equal(main.state, 'done', main.messages.at(-1).text); for (let n = 0; n < 500 && main.messages.some(m => m.open); n++) await new Promise(r => setTimeout(r, 20)) }
  works.answer = async (work, prompt) => { (seen[work.id] ||= []).push(prompt); return work === main ? script(prompt) : '31번은 [학번1]이고 [학생1]입니다. 다음은 [학생2]입니다.\n[분류] 상담 | 명단 정리' }

  script = async prompt => {
    assert.match(prompt, /f1 명단\.csv/); assert.doesNotMatch(prompt, /김민준/)
    assert.match((await ask(works, 'works_list', {})).ok, /아직 맡긴 일이 없다/)
    assert.match((await ask(works, 'work_tell', {text: '[학생99] 명단을 정리해 줘'})).error, /\[학생99\]/)
    assert.match((await ask(works, 'work_tell', {text: '정리해 줘', files: ['f2']})).error, /자료가 없다/)
    assert.match((await ask(works, 'work_tell', {text: '[학생1] 명단을 정리해 줘', files: ['f1']})).ok, /시켰다/)
    return '명단 정리를 시켰습니다.'
  }
  await works.say('main', '김민준 명단 정리해 줘', null, [roster])
  const work = works.list().find(w => w !== main)
  await finished()
  assert.equal(work.messages[0].text, '김민준 명단을 정리해 줘'); assert.deepEqual(work.messages[0].files, ['명단.csv']); assert.doesNotMatch(seen[work.id][0], /김민준/)
  const ended = main.messages.filter(m => m.who === 'work'); assert.deepEqual(ended.map(m => [m.text, m.state]), [['31번은 31027이고 김민준입니다. 다음은 별빛나래입니다.', 'done']])

  script = async prompt => {
    assert.match(prompt, /지난번 뒤에 끝난 일/); assert.doesNotMatch(prompt, /31027|김민준|별빛나래/) // 명단을 봐야 이름인 줄 아는 말도 메인에서 가려진다
    const list = (await ask(works, 'works_list', {})).ok; assert.match(list, new RegExp(`${work.id} \\| 상담 \\| 명단 정리 \\| 끝남`))
    const one = (await ask(works, 'works_list', {work: work.id})).ok; assert.match(one, /메인 대화에서 전한 말: \[학생1\]/); assert.doesNotMatch(one, /31027|김민준|별빛나래/)
    assert.match((await ask(works, 'work_tell', {text: '또', work: '명단 정리'})).error, /번호의 일이 없다/)
    assert.match((await ask(works, 'work_tell', {text: '한 번 더', work: work.id})).ok, /시켰다/)
    return '다시 시켰습니다.'
  }
  await works.say('main', '이어서')
  await finished()
  assert.equal(works.list().length, 2)
  assert.deepEqual(main.messages.filter(m => m.who === 'work').map(m => m.read), [true, false])
  assert.match((await ask(works, 'work_tell', {text: '말이 끝난 뒤', work: work.id})).error, /멈춘 대화라/)

  const open = works.start('그냥 질문', [], {protect: false}); await open.done
  script = async () => { assert.match((await ask(works, 'work_tell', {text: '질문', work: open.work.id})).error, /직접 열어/); return '직접 열어 주세요.' }
  await works.say('main', '그 질문 이어서'); assert.equal(main.state, 'done', main.messages.at(-1).text)
})
function workerFailure(t) {
  const works = setup(t), {Line, LineError} = require('../line.cjs')
  delete works.ask
  return async (ai, auth, details) => {
    let count = 0
    fs.writeFileSync(works.hermes.home('auth.json'), auth)
    const pipe = {lines: new Set(), async request(method) {
      assert.equal(method, 'session/prompt'); count++
      throw Object.assign(new LineError('시작 실패'), {engine: {code: -32603, message: 'Internal error', data: {details}}})
    }}
    const line = new Line({pipe, notes: works.root}); line.session = 'trial'
    works.connect = async () => line
    const error = await works.ask({id: 'trial', ai}, '해 줘', {tools: false, roles: []}).catch(error => error)
    assert.ok(error instanceof WorkError)
    return [count, error.kind]
  }
}
test('새 Works에서 auth.json이 쓰이는 중이면 워커 구성 실패를 로그인 오류로 단정하지 않는다', async t => {
  const attempt = workerFailure(t)
  assert.deepEqual(await attempt('chatgpt', '{', 'admitted_turn_failed'), [3, 'start'])
})
test('워커 구성 실패는 ChatGPT 미연결일 때만 한 번에 로그인 오류로 멈춘다', async t => {
  const run = workerFailure(t)
  const attempt = (ai, connected, details) => run(ai, connected ? '{"providers":{"openai-codex":{}}}' : '{}', details)
  const failed = 'admitted_turn_failed'
  assert.deepEqual(await attempt('chatgpt', false, failed), [1, 'login'])
  assert.deepEqual(await attempt(undefined, false, failed), [1, 'login'])
  assert.deepEqual(await attempt('chatgpt', true, failed), [3, 'start'])
  assert.deepEqual(await attempt('claude', false, failed), [3, 'start'])
  assert.deepEqual(await attempt('chatgpt', false), [3, 'start'])
})

test('끝내지 못한 까닭을 나누고, 다시 하면 같은 말을 한 번만 남기고 보낸다', async t => {
  const works = setup(t); delete works.connect; delete works.ask
  fs.writeFileSync(works.hermes.home('config.yaml'), 'plugins:\n  enabled: [school-guard]\n')
  faked(works)
  const count = path.join(works.root, 'count'), down = path.join(works.root, 'down'); Object.assign(process.env, {FAKE_COUNT: count, FAKE_BAD: '0', FAKE_TOOL: '', FAKE_DOWN: down})
  t.after(() => { delete process.env.FAKE_DOWN })
  for (const [reason, kind] of [['timeout', 'net'], ['rate_limit', 'usage'], ['context_overflow', 'long'], ['auth', 'login']]) {
    fs.writeFileSync(down, reason)
    let {work, done} = works.start('해 줘'); await done
    if (kind === 'long') { // 첫 말부터 넘치면 줄일 것이 없어 다시 하기를 두지 않는다
      assert.deepEqual([work.fail.kind, work.fail.again], ['big', undefined]); assert.throws(() => works.retry(work.id), WorkError)
      fs.rmSync(down); work = works.start('해 줘').work; while (works.running.has(work.id)) await new Promise(r => setTimeout(r, 20))
      fs.writeFileSync(down, reason); await works.say(work.id, '더 해 줘')
    }
    assert.deepEqual([work.state, work.fail.kind, work.fail.began], ['failed', kind, false])
    fs.rmSync(down); const before = work.session
    if (kind === 'login') { const ended = new Promise(r => works.once('idle', r)); await works.rejoin(); await ended } else await works.retry(work.id) // 다시 연결하면 저절로 잇는다
    assert.deepEqual([work.state, work.fail, work.messages.map(m => m.who)], ['done', null, kind === 'long' ? ['teacher', 'agent', 'teacher', 'agent'] : ['teacher', 'agent']])
    if (kind === 'long') assert.notEqual(work.session, before) // 넘친 대화에 또 보내지 않고 새 대화로 잇는다
  }
  // 헤르메스가 쓸 수 없는 로그인뿐이라고 적어 두면 AI를 부르지도 않는다
  fs.writeFileSync(works.hermes.home('auth.json'), JSON.stringify({credential_pool: {'openai-codex': [{last_status: 'exhausted', last_error_code: null}]}}))
  const lost = works.start('거절 9'); await lost.done; assert.equal(lost.work.fail.kind, 'login')
  await works.stopAll(); await works.spare?.ready
})
test('헤르메스가 알린 대화의 찬 정도를 일에 적는다', async t => {
  const works = setup(t); delete works.connect; delete works.ask
  fs.writeFileSync(works.hermes.home('config.yaml'), 'plugins:\n  enabled: [school-guard]\n')
  faked(works)
  Object.assign(process.env, {FAKE_COUNT: path.join(works.root, 'count'), FAKE_BAD: '0', FAKE_TOOL: ''})
  const short = works.start('짧게 해 줘'); await short.done; assert.equal(short.work.full, undefined)
  const long = works.start('긴 대화 이어서 해 줘'); await long.done; assert.equal(long.work.full, 0.87)
  await works.stopAll(); await works.spare?.ready
})
test('AI를 바꾸면 새 일과 메인 대화부터 그 AI로 하고, 하던 일은 시작한 AI가 잇는다', async t => {
  const works = setup(t); delete works.connect; delete works.ask
  fs.writeFileSync(works.hermes.home('config.yaml'), 'plugins:\n  enabled: [school-guard]\n')
  faked(works)
  const count = path.join(works.root, 'count'), down = path.join(works.root, 'down'), models = () => fs.existsSync(count + '.models') ? fs.readFileSync(count + '.models', 'utf8').trim().split('\n') : []
  Object.assign(process.env, {FAKE_COUNT: count, FAKE_BAD: '0', FAKE_TOOL: '', FAKE_DOWN: down}); t.after(() => { delete process.env.FAKE_DOWN })
  const ends = []; works.on('end', work => ends.push([work.id, work.state])) // 끝난 일마다 알린다
  // 보호를 끈 일에서 일하는 중에 한 말은 줄 세웠다가 끝나면 차례로 전한다. 뺀 말은 전하지 않는다.
  const lined = works.start('먼저', [], {protect: false}); await works.say(lined.work.id, '둘째'); await works.say(lined.work.id, '뺄 말'); await works.say(lined.work.id, '셋째'); works.unqueue(lined.work.id, 1, '뺄 말')
  assert.deepEqual(lined.work.queued, ['둘째', '셋째'])
  // 자료도 줄 세운다. 전할 때 자료가 달라졌으면 보내지 않고 까닭과 함께 맨 앞에 남기며, 그 뒤의 말도 전하지 않는다. 빼면 뒤의 말이 다음에 전해진다.
  const given = path.join(works.root, '줄 세운 자료.txt'), gone = path.join(works.root, '없어질 자료.txt'); fs.writeFileSync(given, '버스 2대'); fs.writeFileSync(gone, '입장료')
  await works.say(lined.work.id, '자료 줌', null, [given]); await works.say(lined.work.id, '없어진 자료', null, [gone]); await works.say(lined.work.id, '막힌 말'); fs.rmSync(gone)
  assert.throws(() => works.say(lined.work.id, '짚음', {document: '없는 문서.hwpx', version: 1, spot: 'p1', text: ''}), WorkError)
  await lined.done; while (!lined.work.queued[0]?.held || lined.work.state === 'working') await new Promise(r => setTimeout(r, 50))
  assert.deepEqual([lined.work.messages.filter(m => m.who === 'teacher').map(m => [m.text, ...m.files]), lined.work.state], [[['먼저'], ['둘째'], ['셋째'], ['자료 줌', '줄 세운 자료.txt']], 'done'])
  assert.deepEqual(lined.work.queued.map(q => q.text || q), ['없어진 자료', '막힌 말']); assert.match(lined.work.queued[0].held, /자료를 읽지 못해/)
  works.unqueue(lined.work.id, 0, '없어진 자료'); await works.say(lined.work.id, '이어서'); while (lined.work.queued.length || lined.work.state === 'working') await new Promise(r => setTimeout(r, 50))
  assert.deepEqual(lined.work.messages.filter(m => m.who === 'teacher').map(m => m.text).slice(-2), ['이어서', '막힌 말'])
  // 줄을 잠시 멈추면 일이 끝나도 전하지 않고, 다시 풀면 그때 전한다. 줄이 비었다가 새로 서면 멈춤은 풀린다.
  const paused = works.start('멈출 줄', [], {protect: false}); await works.say(paused.work.id, '나중 말'); works.holdQueue(paused.work.id, true)
  await paused.done; await new Promise(r => setTimeout(r, 200))
  assert.deepEqual([paused.work.queued, paused.work.paused, paused.work.state], [['나중 말'], true, 'done'])
  await works.say(paused.work.id, '끝난 뒤 한 말') // 멈춰 둔 말보다 먼저 가지 않고 줄 끝에 선다
  assert.deepEqual([paused.work.queued, paused.work.messages.filter(m => m.who === 'teacher').length], [['나중 말', '끝난 뒤 한 말'], 1])
  assert.equal(works.unqueue(paused.work.id, 5, '없는 말'), false)
  works.holdQueue(paused.work.id, false); while (paused.work.queued.length || paused.work.state === 'working') await new Promise(r => setTimeout(r, 50))
  assert.deepEqual([paused.work.messages.filter(m => m.who === 'teacher').map(m => m.text), paused.work.paused], [['멈출 줄', '나중 말', '끝난 뒤 한 말'], undefined])
  const again = works.start('다시 멈춤', [], {protect: false}); await works.say(again.work.id, '뺄 것'); works.holdQueue(again.work.id, true); works.unqueue(again.work.id, 0, '뺄 것'); await works.say(again.work.id, '새 줄')
  assert.equal(again.work.paused, undefined); await again.done; while (again.work.queued.length || again.work.state === 'working') await new Promise(r => setTimeout(r, 50))
  ends.length = 0
  const first = works.start('해 줘'); await first.done; await works.prepare(); assert.deepEqual(models(), []); assert.deepEqual(ends, [[first.work.id, 'done']])
  works.use('claude'); assert.throws(() => works.use('없음'), WorkError)
  const second = works.start('해 줘'); await second.done
  assert.deepEqual([first.work.ai, second.work.ai, second.work.state, models()], ['chatgpt', 'claude', 'done', ['claude-subscription-directsdk-experimental:claude-opus-5-5']])
  await works.say(first.work.id, '이어서'); assert.deepEqual([first.work.state, first.work.ai, models().length], ['done', 'chatgpt', 1])
  fs.writeFileSync(down, 'auth'); await works.say(second.work.id, '이어서'); fs.rmSync(down)
  assert.deepEqual([second.work.fail.kind, second.work.fail.ai, /Claude/.test(second.work.fail.text + second.work.fail.head)], ['login', 'claude', true])
  assert.equal(new Works(works.root, {desk: works.deskRoot, command: works.command}).ai, 'claude') // 껐다 켜도 남는다
  // 메인 대화의 끝내지 못한 말은 AI를 바꾼 뒤에도 처음 받은 AI에게만 다시 간다
  fs.writeFileSync(down, 'auth'); await works.say('main', '부탁'); fs.rmSync(down); const main = works.get('main'); assert.equal(main.fail.ai, 'claude')
  works.use('chatgpt'); assert.equal(main.ai, 'chatgpt'); await works.retry('main'); assert.deepEqual([main.state, main.ai], ['done', 'claude'])
  await works.say('main', '다음'); assert.equal(main.ai, 'chatgpt')
  const ended = new Promise(r => works.once('idle', r)); await works.rejoin('claude'); await ended; assert.equal(second.work.state, 'done')
  await works.stopAll(); await works.spare?.ready
})
test('메인 대화에서 시킨 일을 다시 하면 알렸던 실패를 거두고 새 결과를 알린다', async t => {
  const works = setup(t), main = works.get('main'), {work, done} = works.start('계획서', [], {via: true})
  works.answer = async () => { throw new WorkError('세 번 해 봤습니다.', 'start') }
  await done
  main.messages.push({who: 'told', work: work.id, text: '계획서', at: work.created, open: false}, {who: 'work', work: work.id, state: 'failed', text: '', fail: work.fail, documents: [], at: work.created, read: false})
  works.answer = async () => '만들었습니다.'
  await works.retry(work.id)
  assert.deepEqual(main.messages.map(m => [m.who, m.state, m.text]), [['told', undefined, '계획서'], ['work', 'done', '만들었습니다.']])
})
test('앱이 꺼져 알리지 못한 결과는 다시 켤 때 메인 대화에 보인다', async t => {
  const works = setup(t), {work, done} = works.start('계획서'); await done
  const main = works.get('main'); main.messages.push({who: 'told', work: work.id, text: '계획서', at: work.created, open: true}); works.save(main)
  const again = new Works(works.root, {desk: works.deskRoot, command: NO_HERMES}).get('main')
  assert.deepEqual([again.messages.at(-1).who, again.messages.at(-1).documents, again.messages[0].open], ['work', [{name: '계획.hwpx', version: 1}], false])
})

// 글자층만 있는 작은 PDF. 글꼴은 넣지 않고 글자 짝만 적는다. 줄이 없으면 글자 없는 스캔본과 같다.
function pdf(lines) {
  const chars = [...new Set(lines.join(''))]
  const hex = n => n.toString(16).padStart(4, '0')
  const code = ch => hex(chars.indexOf(ch) + 1)
  const map = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /A def /CMapType 2 def 1 begincodespacerange <0000> <ffff> endcodespacerange ${chars.length} beginbfchar ${chars.map((ch, i) => `<${hex(i + 1)}> <${hex(ch.codePointAt(0))}>`).join(' ')} endbfchar endcmap end end`
  const text = lines.length ? 'BT /F1 12 Tf 14 TL 72 760 Td ' + lines.map(line => `<${[...line].map(code).join('')}> Tj T*`).join(' ') + ' ET' : ''
  const stream = body => `<< /Length ${Buffer.byteLength(body)} >>\nstream\n${body}\nendstream`
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>', stream(text),
    '<< /Type /Font /Subtype /Type0 /BaseFont /A /Encoding /Identity-H /DescendantFonts [6 0 R] /ToUnicode 7 0 R >>',
    '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /A /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /DW 1000 /FontDescriptor 8 0 R >>', stream(map),
    '<< /Type /FontDescriptor /FontName /A /Flags 4 /FontBBox [0 0 1000 1000] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 >>']
  let out = '%PDF-1.4\n'; const at = []
  objects.forEach((body, i) => { at.push(Buffer.byteLength(out)); out += `${i + 1} 0 obj\n${body}\nendobj\n` })
  const xref = Buffer.byteLength(out)
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(out)
}
test('PDF 첨부는 글로 바꿔 가명으로만 AI에 가고, 원본 PDF는 AI 폴더에 놓지 않는다', async t => {
  const works = setup(t), file = path.join(works.root, '3학년 안내.pdf')
  fs.writeFileSync(file, pdf(['3학년 2반 담임 김민준', '보호자 연락처 010-1234-5678', '참가 인원 87명']))
  let seen
  works.answer = async work => {
    const names = fs.readdirSync(works.desk(work, '자료'))
    seen = {names, text: fs.readFileSync(works.desk(work, '자료', names[0]), 'utf8'), all: fs.readdirSync(works.desk(work), {recursive: true}).map(String)}
    make(works.desk(work, '결과', '안내.hwpx'), '87명'); return '읽었습니다.\n[분류] 안내 | 안내'
  }
  const {work, done} = works.start('이 안내문 정리해 줘', [file]); await done
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  assert.deepEqual(seen.names.map(n => path.extname(n)), ['.md'])
  assert.ok(!seen.all.some(n => /\.pdf$/i.test(n)), seen.all.join())
  assert.match(seen.text, /참가 인원 87명/)
  assert.doesNotMatch(seen.names[0] + seen.text, /김민준|민준|1234-5678/)
  assert.ok(fs.existsSync(works.folder(work, '자료', '3학년 안내.pdf'))) // 교사의 원본은 일의 폴더에 그대로 있다
})
test('아무 글자도 없는 PDF는 넣지 않고 알리며, 다음 말에 딸려 가지 않는다', async t => {
  const works = setup(t), file = path.join(works.root, '스캔.pdf')
  fs.writeFileSync(file, pdf([]))
  const {work, done} = works.start('읽어 줘', [file]); await done
  assert.equal(work.state, 'failed')
  assert.match(work.messages.at(-1).text, /스캔\.pdf: 읽을 수 있는 글자를 찾지 못했습니다/)
  assert.deepEqual(fs.readdirSync(works.folder(work, '자료')), [])
  await works.say(work.id, '그럼 그냥 계획서 만들어 줘'); assert.equal(work.state, 'done')
})
test('스캔본과 사진은 글로, hwp는 hwpx로 바꿔 가명으로만 AI에 간다', async t => {
  const works = setup(t), file = name => path.join(works.root, name)
  fs.writeFileSync(file('글.pdf'), pdf(['글자로 된 쪽에는 준비물과 일정을 자세히 적는다', '이 쪽은 그림으로 읽지 않아도 된다']))
  execFileSync(python, ['-X', 'utf8', '-W', 'ignore', '-c', `
import sys
from hwpx import HwpxDocument
from PIL import Image, ImageDraw, ImageFont
page = Image.new('RGB', (1240, 1754), 'white')
for n, line in enumerate(sys.argv[6:]): ImageDraw.Draw(page).text((120, 150 + 80 * n), line, 'black', ImageFont.truetype(r'${FONT}', 36))
page.save(sys.argv[1], resolution=150); page.save(sys.argv[2])
page.rotate(90, expand=True).save(sys.argv[4]) # 옆으로 누운 사진
d = HwpxDocument.new(); [d.add_paragraph(line) for line in sys.argv[6:]]; d.save(sys.argv[3])
import pypdfium2
mixed, text, scan = pypdfium2.PdfDocument.new(), pypdfium2.PdfDocument(sys.argv[5]), pypdfium2.PdfDocument(sys.argv[1])
for part in (text, scan, text): mixed.import_pages(part)
mixed.save(sys.argv[5].replace('글', '섞임'))`, file('스캔.pdf'), file('사진.jpg'), file('옛 문서.hwp'), file('누움.png'), file('글.pdf'), '담임 김민준', '연락처 010-1234-5678', '참가 인원 87명'])
  let seen
  works.answer = async work => { seen = fs.readdirSync(works.desk(work, '자료')).sort(); return '읽었습니다.\n[안내] 안내 | 안내' }
  const {work, done} = works.start('읽어 줘', ['스캔.pdf', '사진.jpg', '옛 문서.hwp', '누움.png', '섞임.pdf'].map(file)); await done
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  assert.deepEqual(seen, ['사진.jpg.md', '스캔.pdf.md', '옛 문서.hwpx', '누움.png.md', '섞임.pdf.md'].sort())
  const read = name => /hwpx$/.test(name) ? execFileSync(python, ['-X', 'utf8', '-c', 'import sys; from hwpx import HwpxDocument; print(HwpxDocument.open(sys.argv[1]).text.plain())', works.desk(work, '자료', name)], {encoding: 'utf8'}) : fs.readFileSync(works.desk(work, '자료', name), 'utf8')
  for (const name of seen) { assert.match(read(name), /87/); assert.doesNotMatch(read(name), /김민준|1234-5678/) }
  assert.match(read('섞임.pdf.md'), /1쪽[^]*글자로 된 쪽[^]*2쪽[^]*87명[^]*3쪽[^]*글자로 된 쪽/) // 쪽 순서를 지킨다
  make(works.folder(work, '결과', '확인.hwpx'), '참가 인원 85명')
  works.absorb(work)
  const checked = await works.verify(work.id)
  assert.equal(checked.unread, 1) // 옛 .hwp만 남는다
  assert.ok(checked.list.some(item => item.source?.name === '섞임.pdf' && item.source.ocr && /87명/.test(item.source.text)))
})
test('kordoc은 PDF 읽기에만 쓴다. 한글 문서는 넘기지 못하고, 다른 파일과 AI 도구에서는 부르지 못한다', async t => {
  const {read, isPdf} = require('../pdf/read.cjs'), {ALLOWED} = require('../line.cjs')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-')); t.after(() => fs.rmSync(root, {recursive: true, force: true}))
  // 이름만 pdf인 한글 문서(hwpx는 zip, hwp는 복합 파일)는 kordoc을 켜기 전에 거른다.
  const hwpx = path.join(root, '계획.pdf'); make(hwpx, '계획', '%PDF-1.4')
  const hwp = path.join(root, '옛 문서.pdf'); fs.writeFileSync(hwp, Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.from('%PDF-1.4 HWP Document File')]))
  for (const file of [hwpx, hwp]) {
    assert.equal(isPdf(fs.readFileSync(file)), false)
    await assert.rejects(read(file), /PDF가 아닌 파일입니다/)
  }
  // 머리글 앞에 다른 것이 붙은 파일과 이름이 pdf가 아닌 PDF도 받지 않는다.
  assert.equal(isPdf(Buffer.concat([Buffer.from('x'), pdf(['가'])])), false)
  const renamed = path.join(root, '안내.txt'); fs.writeFileSync(renamed, pdf(['안내']))
  await assert.rejects(read(renamed), /PDF가 아닌 파일입니다/)
  // kordoc은 app/pdf 폴더에만 깔려 있어 앱의 다른 파일에서는 불러올 수 없다.
  assert.throws(() => require.resolve('kordoc', {paths: [path.join(__dirname, '..')]}), /Cannot find module/)
  assert.ok(require.resolve('kordoc', {paths: [path.join(__dirname, '../pdf')]}).includes(path.join('app', 'pdf', 'node_modules')))
  // 앱에서 kordoc이 나오는 파일은 app/pdf 폴더의 읽기 파일과 설치 목록뿐이다.
  const app = path.join(__dirname, '..'), code = /\.(cjs|mjs|js|py|html|yaml|json)$/
  const users = fs.readdirSync(app, {recursive: true}).map(String).filter(f => code.test(f) && !/(^|[\\/])(\.venv|node_modules|tests)[\\/]/.test(f))
    .filter(f => /kordoc/i.test(fs.readFileSync(path.join(app, f), 'utf8')))
  assert.deepEqual(users.map(f => f.replaceAll('\\', '/')).sort(), ['pdf/package-lock.json', 'pdf/package.json', 'pdf/read.cjs'])
  // 그 파일은 한 글자라도 바뀌면 여기서 걸린다. kordoc을 PDF 읽기(parsePdf)에만 쓰는지 사람이 다시 확인한 뒤에만 아래 지문을 바꾼다.
  assert.equal(require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(app, 'pdf/read.cjs'), 'utf8').replace(/\r\n/g, '\n')).digest('hex'), '97bc013dfe06c69275a0a58790c9f61b02f7572ebcc02b1e5ff45635749b2eb5')
  // AI가 쓸 수 있는 도구에 kordoc이 없고, 설치 목록에는 고정한 판 하나만 있다.
  assert.ok(!ALLOWED.some(rule => /kordoc/i.test(rule)))
  assert.match(require('../pdf/package.json').dependencies.kordoc, /^\d+\.\d+\.\d+$/)
  assert.ok(!JSON.stringify(require('../../package.json')).replace(/npm ci --prefix app\/pdf[^"]*/, '').includes('kordoc'))
})
test('이름과 내용이 다른 PDF는 받지 않고, PDF를 바꾼 글과 이름이 겹치는 자료는 다른 이름으로 둔다', async t => {
  const works = setup(t), file = name => { const f = path.join(works.root, name); fs.writeFileSync(f, /\.pdf$/.test(name) ? pdf(['2027학년도 2학년 과학관 진로 체험 안내', '참가 인원 87명, 인솔 교사 4명']) : '참가 인원 90명'); return f }
  const disguised = path.join(works.root, '원본.md'); fs.writeFileSync(disguised, pdf(['김민준']))
  assert.throws(() => works.start('읽어 줘', [disguised]), /원본\.md: 파일 이름과 내용의 형식이 달라/)
  const hwpx = path.join(works.root, '계획.pdf'); make(hwpx, '계획')
  assert.throws(() => works.start('읽어 줘', [hwpx]), /계획\.pdf: 파일 이름과 내용의 형식이 달라/)
  const {work, done} = works.start('읽어 줘', [file('안내.pdf')]); await done
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  await works.say(work.id, '이것도', null, [file('안내.pdf.md')])
  assert.deepEqual(fs.readdirSync(works.folder(work, '자료')).sort(), ['안내.pdf', '안내.pdf (2).md'])
  assert.deepEqual(fs.readdirSync(works.desk(work, '자료')).sort(), ['안내.pdf (2).md', '안내.pdf.md'])
  assert.ok(!fs.existsSync(works.folder(work, '읽은 자료'))) // 바꾼 글은 보내고 나면 남기지 않는다
})

test('일의 표 도구는 가려진 학번을 앱이 원래 값으로 견줘 줄 세우고, 다른 일의 열쇠로는 못 부른다', async t => {
  const works = setup(t), roster = path.join(works.root, '신청.csv')
  fs.writeFileSync(roster, '학번,이름\n20307,김민준\n20103,이서연\n20211,박지후\n')
  const tool = (work, name, args) => new Promise((resolve, reject) => require('node:child_process').execFile(python, ['-X', 'utf8', '-c',
    'import sys, json; sys.path.insert(0, sys.argv[1]); import office\nargs = json.loads(sys.argv[3])\nif "sheets" in args: args["sheets"] = [office.Sheet(**s) for s in args["sheets"]]\ntry: out = {"ok": getattr(office, sys.argv[2])(**args)}\nexcept ValueError as e: out = {"error": str(e)}\nprint(json.dumps(out))',
    path.join(__dirname, '../engine'), name, JSON.stringify(args)], {env: {...process.env, SCHOOL_WORK_DIR: works.desk(work)}, encoding: 'utf8'}, (error, out) => { if (error) return reject(error); const made = JSON.parse(out); if (made.error) console.error(name, made.error); resolve(made) }))
  let other
  works.answer = async work => { try {
    await works.hub.open(works.desk(work, '앱.json'), work.id)
    const rows = fs.readFileSync(works.desk(work, '자료', '신청.csv'), 'utf8').trim().split('\n').slice(1).map(line => line.split(','))
    assert.doesNotMatch(JSON.stringify(rows), /20307|김민준/)
    assert.match((await tool(work, 'sheet_build', {path: '명단.xlsx', sheets: [{name: '명단', header: ['학번', '이름'], rows}]})).ok, /만들/)
    assert.match((await tool(work, 'sheet_sort', {path: '명단.xlsx', sheet: '명단', header_row: 1, by: ['없는 열']})).error, /머리 칸이 없습니다/)
    assert.match((await tool(work, 'sheet_sort', {path: '명단.xlsx', sheet: '명단', header_row: 1, by: ['학번']})).ok, /3줄/)
    assert.match((await tool(work, 'sheet_split_id', {path: '명단.xlsx', sheet: '명단', header_row: 1, column: '학번'})).ok, /2-1, 2-2, 2-3/)
    other = JSON.parse(fs.readFileSync(works.desk(work, '앱.json'), 'utf8'))
    return '정리했습니다.\n[분류] 동아리 | 명단'
  } catch (error) { console.error('표 도구 시험이 멈춘 곳:', error); throw error } } // 다른 시험과 함께 돌 때만 떨어진 적이 있어 까닭을 남긴다
  const {work, done} = works.start('학번 순으로 정리해 줘', [roster]); await done
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  const {spots} = await works.view(work.id, '명단.xlsx')
  assert.deepEqual(['A2', 'A3', 'A4', 'B2', 'C2', 'D4'].map(ref => spots['0!' + ref]), ['20103', '20211', '20307', '이서연', '2', '3'])
  // 끝난 일의 열쇠로는 더 시키지 못한다
  const late = await new Promise(resolve => { const request = require('node:http').request({host: '127.0.0.1', port: other.port, method: 'POST'}, res => { let text = ''; res.on('data', d => text += d).on('end', () => resolve(JSON.parse(text))) }); request.end(JSON.stringify({key: other.key, do: 'sort', path: '명단.xlsx', sheet: '명단', header_row: 1, columns: ['학번']})) })
  assert.match(late.error, /이미 끝나거나 멈춘/)
})
test('스킬의 스크립트는 교사가 허락한 것만, 작업 폴더의 글 파일만 넣어 돌리고 결과는 작업 폴더에 놓는다', async t => {
  const works = setup(t), asked = []
  works.box = {run: async ask => { asked.push(ask); return ask.args[0] === '문서' ? {ok: false, kind: '결과 거절', files: []} : {ok: true, kind: '끝남', files: [{name: '합계.json', text: '{"sum": 3}'}]} }}
  works.hermes.learned() // 처음 켤 때 있던 스킬은 기본 스킬로 친다
  const at = (...rest) => works.hermes.home('skills', '성적-집계', ...rest)
  fs.mkdirSync(at('scripts'), {recursive: true}); fs.writeFileSync(at('SKILL.md'), '---\nname: 성적-집계\ndescription: 표를 더한다\n---\n'); fs.writeFileSync(at('scripts', 'sum.py'), 'print(1)')
  const call = async (work, ask) => { const {port, key} = JSON.parse(fs.readFileSync(works.desk(work, '앱.json'), 'utf8')); return (await fetch(`http://127.0.0.1:${port}/`, {method: 'POST', body: JSON.stringify({key, do: 'script', skill: '성적-집계', script: 'scripts/sum.py', ...ask})})).json() }
  const out = {}
  works.answer = async work => {
    await works.hub.open(works.desk(work, '앱.json'), work.id)
    fs.writeFileSync(works.desk(work, '작업', '점수.csv'), '이름,점수\n[학생1],3\n')
    out.no = await call(work, {files: ['점수.csv']})
    works.hermes.allow(works.hermes.learned().skills.find(s => s.text === '성적-집계'), true)
    out.missing = await call(work, {script: 'scripts/없음.py'})
    out.outside = await call(work, {files: ['../앱.json']})
    out.source = await call(work, {files: ['자료/명단.xlsx']})
    out.document = await call(work, {files: ['점수.csv'], args: ['문서']})
    out.ok = await call(work, {files: ['점수.csv'], args: ['점수.csv']})
    out.made = fs.readFileSync(works.desk(work, '작업', '스크립트 결과', '합계.json'), 'utf8')
    fs.writeFileSync(at('scripts', 'sum.py'), 'print(2)') // AI가 스킬을 고치면 허락이 사라진다
    out.changed = await call(work, {files: ['점수.csv']})
    return '했습니다.\n[분류] 성적 | 집계'
  }
  const {done} = works.start('성적을 더해 줘', []); await done
  assert.match(out.no.error, /돌려도 된다고 하지 않았다/); assert.match(out.missing.error, /그런 스크립트가 없다/)
  assert.match(out.outside.error, /작업 폴더 바로 아래/); assert.match(out.source.error, /작업 폴더 바로 아래/); assert.match(out.document.error, /문서 도구로/)
  assert.match(out.ok.ok, /작업\/스크립트 결과\/합계.json/); assert.equal(out.made, '{"sum": 3}'); assert.match(out.changed.error, /돌려도 된다고 하지 않았다/)
  assert.equal(asked.length, 2)
  assert.deepEqual(asked[1].files, [{name: '점수.csv', text: '이름,점수\n[학생1],3\n'}]); assert.equal(asked[1].program, 'python')
  assert.notEqual(path.resolve(asked[1].scripts), path.resolve(at())) // 스킬 폴더가 아니라 허락한 때의 사본
})
// 가두는 일은 윈도에서만 된다(box/test_box.py). 여기서는 같은 자리에서 코드를 그냥 돌려, 넣고 꺼내는 일을 본다.
test('AI가 짠 코드는 폴더의 사본에서 돌고, 작업과 결과에 쓴 것만 남는다', async t => {
  const {Box} = require('../box.cjs'), works = setup(t), out = {}, home = fs.mkdtempSync(path.join(os.tmpdir(), 'code-')), asked = []
  t.after(() => fs.rmSync(home, {recursive: true, force: true}))
  works.box = new Box(home, {python: {source: 'x', exe: 'python.exe'}, uv: {source: 'y', exe: 'uv.exe'}}, async ask => {
    asked.push(ask)
    if (ask.do === 'fetch') fs.mkdirSync(ask.out)
    if (ask.do !== 'run') return {ok: true, id: 'x', left: []}
    const {spawnSync} = require('node:child_process'), {PYTHON} = require('../document.cjs'), base = path.join(ask.state, 'x')
    const done = spawnSync(PYTHON, ['-X', 'utf8', '-B', path.join(ask.scripts, ask.script)], {cwd: ask.out})
    fs.writeFileSync(base + '.out', done.stdout); fs.writeFileSync(base + '.err', done.stderr)
    return {ok: done.status === 0, kind: '끝남', id: 'x', left: [], stdout: base + '.out', stderr: base + '.err'}
  })
  const call = async (work, code, more) => { const {port, key} = JSON.parse(fs.readFileSync(works.desk(work, '앱.json'), 'utf8')); return (await fetch(`http://127.0.0.1:${port}/`, {method: 'POST', body: JSON.stringify({key, do: 'code', path: 'x', code, ...more})})).json() }
  let source
  works.answer = async work => {
    await works.hub.open(works.desk(work, '앱.json'), work.id)
    const at = (...rest) => works.desk(work, ...rest)
    fs.writeFileSync(at('자료', '점수.csv'), '이름,점수\n[학생1],3\n')
    out.made = await call(work, `
import os
from hwpx import HwpxDocument
d = HwpxDocument.new(); d.add_paragraph("합계 " + open("자료/점수.csv", encoding="utf-8").read().split(",")[-1].strip()); d.save("결과/합계.hwpx")
os.makedirs("작업/표"); open("작업/표/a.txt", "w").write("1")
open("자료/점수.csv", "w").write("지움"); open("밖.txt", "w").write("x")
print("앱 열쇠", os.path.exists("앱.json"), os.getcwd())`)
    source = fs.readFileSync(at('자료', '점수.csv'), 'utf8'); out.desk = fs.readdirSync(at()).filter(name => name === '밖.txt'); out.table = fs.readFileSync(at('작업', '표', 'a.txt'), 'utf8')
    const before = fs.readFileSync(at('결과', '합계.hwpx'))
    out.error = await call(work, 'open("결과/합계.hwpx", "w").write("x")\nraise ValueError("까닭")')
    out.broken = await call(work, 'open("결과/합계.hwpx", "w").write("x")')
    out.other = await call(work, 'open("작업/b.txt", "w").write("x"); open("결과/표.csv", "w").write("x")')
    // 둘 중 하나를 두지 못하면 앞의 것도 되돌린다. 읽지 못할 중간 파일은 다음 말을 막으므로 받지 않는다
    out.json = await call(work, 'open("작업/b.json", "w").write("{")')
    const copy = fs.copyFileSync, both = 'open("작업/표/a.txt", "w").write("22"); open("작업/표/c.txt", "w").write("3")'
    const failing = async (which, code) => { // 코드가 만든 파일을 두는 차례와, 떠 둔 것을 되돌리는 차례에서 which번째를 떨어뜨린다
      let n = 0
      fs.copyFileSync = (from, to, ...more) => { if (String(to).startsWith(home) ? false : String(from).startsWith(home) && which.includes(++n)) throw new Error('EBUSY'); return copy(from, to, ...more) }
      try { return await call(work, code) } finally { fs.copyFileSync = copy }
    }
    out.half = await failing([2], both); out.back = [fs.readFileSync(at('작업', '표', 'a.txt'), 'utf8'), fs.existsSync(at('작업', '표', 'c.txt'))]
    out.stuck = await failing([2, 3], both); fs.writeFileSync(at('작업', '표', 'a.txt'), '1')
    fs.writeFileSync(at('작업', '표', 'c.txt'), '1'); let seen = 0 // 떠 두는 사이 다른 도구가 두 파일을 저장하면 하나도 덮지 않는다
    fs.copyFileSync = (from, to, ...more) => { copy(from, to, ...more); if (String(to).startsWith(home) && ++seen === 2) for (const name of ['a.txt', 'c.txt']) fs.writeFileSync(at('작업', '표', name), '다른 도구') }
    try { out.moved = await call(work, both) } finally { fs.copyFileSync = copy }
    out.kept = ['a.txt', 'c.txt'].map(name => fs.readFileSync(at('작업', '표', name), 'utf8'))
    await call(work, 'open("작업/표/a.txt", "w").write("22"); open("작업/표/a.txt.old", "w").write("새 글")'); out.old = fs.readFileSync(at('작업', '표', 'a.txt.old'), 'utf8')
    await call(work, 'import os; os.makedirs("작업/폴더.json"); open("작업/폴더.json/p.txt", "w").write("x")') // 이름만 파일 같은 폴더가 다음 말을 막지 않는다
    out.link = process.platform === 'win32' ? null : await call(work, 'import os; os.symlink("/etc/hosts", "작업/hosts")')
    out.same = before.equals(fs.readFileSync(at('결과', '합계.hwpx'))) && !fs.existsSync(at('작업', 'b.txt')) && !fs.existsSync(at('작업', 'hosts'))
    out.option = await call(work, 'print(1)', {packages: ['--index-url=http://x']})
    out.none = await call(work, 'print(1)', {packages: ['pandas']})
    // 동영상과 그림도 결과다. 사진은 가릴 수 없어 막지 않고 한 번 알린다
    out.media = await call(work, 'open("결과/행사.mp4", "wb").write(b"mp4"); open("결과/자료.zip", "wb").write(b"PK")')
    out.film = await call(work, 'open("결과/행사.mp4", "wb").write(b"mp4")')
    out.script = await call(work, 'open("결과/실행.js", "w").write("1")')
    out.nophoto = await call(work, 'print(1)', {pictures: true})
    fs.mkdirSync(works.folder(work, '그림')); fs.writeFileSync(works.folder(work, '그림', '사진1.jpg'), '사진')
    out.photo = await call(work, 'text = open("그림/사진1.jpg", encoding="utf-8").read(); print(text); open("결과/사진 모음.gif", "wb").write(b"gif")', {pictures: true})
    out.plain = await call(work, 'import os; print(os.path.exists("그림"))')
    return '했습니다.\n[분류] 성적 | 집계'
  }
  const {done, work} = works.start('점수를 더해 줘', []); await done
  assert.match(out.made.ok, /작업\/표\/a\.txt, 결과\/합계\.hwpx|결과\/합계\.hwpx, 작업\/표\/a\.txt/); assert.match(out.made.ok, /앱 열쇠 False \.\n?$/)
  assert.equal(JSON.stringify(out).includes(home), false) // 실제 경로는 나가지 않는다
  assert.match(source, /\[학생1\],3/); assert.deepEqual(out.desk, []); assert.equal(out.table, '1')
  assert.match(out.error.error, /오류로 끝났다[^]*code\.py[^]*ValueError: 까닭/); assert.match(out.broken.error, /읽을 수 없는 파일/); assert.match(out.other.error, /hwpx, xlsx, pptx 문서와 pdf/)
  assert.match(out.json.error, /읽을 수 없는 파일/); assert.match(out.half.error, /두지 못해[^]*닫아 달라고 한다\.$/); assert.deepEqual(out.back, ['1', false])
  assert.match(out.moved.error, /파일이 바뀌어/); assert.deepEqual(out.kept, ['다른 도구', '다른 도구'])
  assert.match(out.stuck.error, /되돌리지 못했으니[^]*작업\/표\/a\.txt$/); assert.equal(out.old, '새 글')
  if (out.link) assert.match(out.link.error, /링크/)
  assert.ok(out.same); assert.match(out.option.error, /PyPI의 이름/); assert.match(out.none.ok, /돌렸다/); assert.ok(asked.some(ask => ask.parts))
  assert.deepEqual(work.documents.map(d => d.name), ['사진 모음.gif', '합계.hwpx', '행사.mp4']); assert.deepEqual(fs.readdirSync(path.join(home, '자리')), [])
  assert.match(out.media.error, /자료\.zip: 읽을 수 없는 파일/); assert.match(out.film.ok, /결과\/행사\.mp4/); assert.match(out.script.error, /zip으로 묶고/)
  assert.match(out.nophoto.error, /사진이 없다/); assert.match(out.photo.ok, /사진 모음\.gif/); assert.match(out.plain.ok, /False/)
  assert.deepEqual(work.warned, ['사진']) // 여러 번 써도 경고는 한 번
  const shown = await works.view(work.id, '행사.mp4'); assert.equal(shown.media.type, 'video/mp4'); assert.equal(String(shown.media.data), 'mp4')
})
test('부품 목록이 있는 스킬은 허락할 때 부품을 받고, 받지 못하면 허락하지 않는다', async t => {
  const works = setup(t), fetched = [], during = []; let ok = false
  works.box = {ready: async () => 'x', fetch: async need => { fetched.push({...need, text: fs.readFileSync(need.manifest, 'utf8')}); during.push(skill().allowed); return {ok, kind: '끝남'} }}
  works.hermes.learned()
  const at = (...rest) => works.hermes.home('skills', '성적-집계', ...rest), skill = () => works.hermes.learned().skills.find(s => s.text === '성적-집계')
  fs.mkdirSync(at('scripts'), {recursive: true}); fs.writeFileSync(at('SKILL.md'), '---\nname: 성적-집계\ndescription: 표를 더한다\n---\n'); fs.writeFileSync(at('scripts', 'sum.py'), 'print(1)'); fs.writeFileSync(at('requirements.txt'), 'six==1.16.0')
  await assert.rejects(works.allowScripts(skill(), true), /부품을 받지 못해/); assert.equal(skill().allowed, false); assert.deepEqual(fs.readdirSync(path.join(works.hermes.data, '실행 사본')), [])
  ok = true; await works.allowScripts(skill(), true); assert.equal(skill().allowed, true)
  assert.deepEqual(fetched.map(f => [f.program, f.text]), [['python', 'six==1.16.0'], ['python', 'six==1.16.0']])
  assert.notEqual(path.dirname(fetched[0].manifest), path.resolve(at())) // 지금 스킬이 아니라 허락한 때의 사본의 목록
  await works.allowScripts(skill(), false); assert.equal(skill().allowed, false); assert.deepEqual(during, [false, false]) // 다 받기 전에는 허락이 아니다. 받다 앱이 꺼져도 마찬가지다

  // 받는 사이 스킬을 껐다가 같은 내용으로 다시 켜도, 그 받기는 허락이 되지 않는다
  works.box.fetch = async () => { works.hermes.allow({id: skill().id}, false); return {ok: true, kind: '끝남'} }
  await assert.rejects(works.allowScripts(skill(), true), /받는 사이/); assert.equal(skill().allowed, false)
})
test('Claude Code가 확장이 받는 것보다 낮은 판이면 알린다', async t => {
  const {OLDEST, claude} = require('../ais.cjs'), home = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-')), win = process.platform === 'win32', find = claude.find
  const oldest = /_MIN_CLAUDE_VERSION = \((\d+), (\d+), (\d+)\)/.exec(fs.readFileSync(path.join(__dirname, '../hermes/claude-subscription-directsdk-experimental/directsdk_setup.py'), 'utf8'))
  assert.equal(oldest.slice(1).join('.'), OLDEST)
  const file = path.join(home, win ? 'claude.cmd' : 'claude'); claude.find = () => file
  t.after(() => { claude.find = find; fs.rmSync(home, {recursive: true, force: true}) })
  for (const [version, state] of [['2.1.99', 'old'], ['2.1.280', 'on'], ['2.10.1', 'on']]) {
    const says = [`${version} (Claude Code)`, '{"loggedIn": true, "authMethod": "claude.ai"}']
    fs.writeFileSync(file, win ? `@if "%1"=="--version" echo ${says[0]}\r\n@if not "%1"=="--version" echo ${says[1]}\r\n` : `#!/bin/sh\n[ "$1" = --version ] && echo '${says[0]}' || echo '${says[1]}'\n`, {mode: 0o755})
    assert.equal(await claude.state(), state)
  }
})
test('PC 화면을 조작하는 도구는 어느 일에도 없고, PC 명령은 보호를 끈 일에만 연다', () => {
  const {ALLOWED, OPEN} = require('../line.cjs'), read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8')
  assert.ok(![...ALLOWED, ...OPEN.tools, ...OPEN.sets].some(rule => /computer|cua/i.test(rule)))
  assert.ok(!ALLOWED.some(rule => /terminal|process|_file|patch|vision|execute_code/i.test(rule)))
  assert.doesNotMatch(read('hermes/config.yaml').match(/^platform_toolsets:\n((?: .*\n)+)/m)[1], /computer|browser|terminal|file/)
  assert.doesNotMatch(read('bundle.mjs'), /cua|chromium/i)
})
test('보호를 끈 일에서 위험한 명령은 교사가 답할 때까지 기다리고, 보호를 켠 일과 정해 둔 일은 묻지 않고 거절한다', async t => {
  const works = setup(t); works.hermes.shell.own = false
  const said = []; let asked; works.on('permit', work => asked(work))
  const fake = line => { line.say = async (text, more) => { said.push(more.onPermit); if (more.onPermit) await new Promise(done => { asked = work => { works.permit({id: work.id, ask: 'p1', answer: 'once'}) }; more.onPermit({id: 'p1', text: 'rm -rf 사진', always: true}, answer => { said.push(answer); done() }) }); return {text: '했습니다', spoke: true} }; return line }
  delete works.ask; works.connect = async () => fake({used: () => [], failed: () => null, quiet: () => 0, close: async () => {}})
  const {work, done} = works.start('사진 정리해 줘', [], {protect: false}); await done
  assert.equal(work.state, 'done', work.messages.at(-1).text); assert.equal(said[1], 'once'); assert.equal(work.permits, undefined)
  assert.throws(() => works.permit({id: work.id, ask: 'p1', answer: 'once'}), /이미 답했거나/)
  const next = works.start('정리해 줘', []); await next.done; assert.equal(said.at(-1), null)
})
test('허락을 묻는 헤르메스에 교사의 답을 고른 말로 돌려주고, 물을 곳이 없으면 바로 거절한다', async t => {
  const {Pipe, Line} = require('../line.cjs'), root = fs.mkdtempSync(path.join(os.tmpdir(), 'permit-')), wrote = []
  const line = new Line({pipe: new Pipe({command: [process.execPath, '-e', 'process.stdin.resume()'], env: process.env, cwd: root}), cwd: root, notes: root, mark: ''})
  t.after(async () => { await line.close(); await line.pipe.close(); fs.rmSync(root, {recursive: true, force: true}) })
  line.pipe.write = message => wrote.push(message.result?.outcome)
  const ask = () => line.pipe.child.stdout.emit('data', JSON.stringify({id: 9, method: 'session/request_permission', params: {sessionId: 's', toolCall: {toolCallId: 'p', rawInput: {command: 'rm a'}}, options: ['allow_once', 'allow_session', 'deny'].map(optionId => ({optionId}))}}) + '\n')
  line.session = 's'; ask(); assert.deepEqual(wrote.pop(), {outcome: 'selected', optionId: 'deny'})
  let seen; line.turn = {onPermit: (what, answer) => { seen = what; answer('always') }}; ask()
  assert.deepEqual(seen, {id: 'p', text: 'rm a', always: true}); assert.deepEqual(wrote.pop(), {outcome: 'selected', optionId: 'allow_session'}); line.turn = null
})
test('닫힌 창의 늦은 살피기는 초안을 남기지 않는다', async t => {
  const works = setup(t), kept = () => fs.readdirSync(works.root).filter(name => name.startsWith('.확인-'))
  const ask = {text: '김민준 학생 상담 내용 정리해 줘'}, seen = await works.check(ask)
  assert.ok(works.approve({...ask, seal: seen.seal}).checked)
  const late = works.check(ask); works.uncheck() // 살피는 사이 창을 닫았다
  assert.deepEqual(await late, {gone: true}); assert.equal(kept().length, 0)
  // 가리개가 가린 초안을 미리 보여 주는 사이에 닫아도 같다
  const mask = works.guard.mask.bind(works.guard); let hold
  works.guard.mask = (...args) => new Promise(resolve => { hold = () => resolve(mask(...args)) })
  const later = works.check(ask)
  for (let n = 0; n < 500 && !hold; n++) await new Promise(r => setTimeout(r, 10))
  works.uncheck(); hold()
  assert.deepEqual(await later, {gone: true}); assert.equal(kept().length, 0); assert.throws(() => works.approve({...ask, seal: seen.seal}), /다시 확인/)
})
test('살피는 사이나 보내는 순간에 원본 자료가 바뀌면 본 것과 다른 내용을 보내지 않는다', async t => {
  const works = setup(t), roster = path.join(works.root, '명단.csv'), ask = {text: '정리해 줘', files: [roster]}
  const kept = () => fs.readdirSync(works.root).filter(name => name.startsWith('.확인-'))
  fs.writeFileSync(roster, '학번,이름\n20307,김민준\n')
  const looking = works.check(ask); fs.appendFileSync(roster, '20103,이서연\n') // 살피는 사이에 바뀐 자료
  const old = await looking; assert.equal(old.pairs.filter(p => p.kind === '학생').length, 1) // 처음에 떠 놓은 내용만 읽는다
  assert.throws(() => works.approve({...ask, seal: old.seal}), /다시 확인/); assert.equal(kept().length, 0) // 본 것과 지금 자료가 다르다
  const seen = await works.check(ask), ok = works.approve({...ask, seal: seen.seal})
  fs.appendFileSync(roster, '20211,박지후\n') // 승인한 뒤 일의 폴더로 옮기기 전에 바뀐 자료
  const before = works.list().length
  assert.throws(() => works.start(ask.text, ask.files, ok), /살펴본 뒤에 자료가 바뀌었습니다/)
  assert.equal(works.list().length, before); assert.equal(kept().length, 0) // 일도, 실제 이름이 든 확인 창의 이름표도 남지 않는다
  const {work: had, done: made} = works.start('명단 볼 거야'); await made
  const book = () => fs.existsSync(works.folder(had, '이름표.json')) && fs.readFileSync(works.folder(had, '이름표.json'), 'utf8'), was = book(), more = {id: had.id, text: '이것도', files: [roster], hide: ['도담반']}
  const late = await works.check(more), pass = works.approve({...more, seal: late.seal}); fs.appendFileSync(roster, '20212,최하은\n')
  assert.throws(() => works.say(had.id, more.text, null, more.files, pass), /살펴본 뒤에 자료가 바뀌었습니다/)
  assert.ok(book() === was && !had.hide && fs.readdirSync(works.folder(had, '자료')).length === 0 && kept().length === 0) // 하던 일도 받지 못하면 그대로다
  const again = await works.check(ask), {work, done} = works.start(ask.text, ask.files, works.approve({...ask, seal: again.seal})); await done
  assert.ok(again.files[0].text.split('\n').length >= 4 && !fs.readFileSync(works.desk(work, '자료', '명단.csv'), 'utf8').includes('박지후'))
})
test('자료를 보내기 전에 살핀 것은 아무것도 남기지 않고, 살핀 그대로일 때만 더 가릴 말과 가리지 말 말을 받아 보낸다', async t => {
  const works = setup(t), roster = path.join(works.root, '명단.csv')
  fs.writeFileSync(roster, '학번,이름,비고\n20307,김민준,지필 재시험\n20103,이서연,010-1234-5678\n')
  const before = fs.readdirSync(works.root).sort()
  const seen = await works.check({text: '김민준 것부터 정리해 줘', files: [roster]})
  const kept = () => fs.readdirSync(works.root).filter(name => name.startsWith('.확인-'))
  assert.deepEqual(fs.readdirSync(works.root).filter(name => !name.startsWith('.확인-')).sort(), before) // 일도 임시 자리도 남지 않는다. 그때 만든 이름표 하나만 보낼 때까지 둔다
  assert.equal(kept().length, 1)
  works.uncheck(); assert.equal(kept().length, 0) // 보내지 않고 닫으면 그 이름표도 치운다
  assert.throws(() => works.approve({text: '김민준 것부터 정리해 줘', files: [roster], seal: seen.seal}), /다시 확인/)
  assert.ok(['김민준', '이서연', '20307', '010-1234-5678'].every(real => seen.pairs.some(p => p.real === real) && !seen.files[0].text.includes(real)))
  assert.ok(!seen.text.includes('김민준') && seen.count['학생'] >= 2)
  const fixed = await works.check({text: '김민준 것부터 정리해 줘', files: [roster], hide: ['재시험'], free: ['010-1234-5678']})
  assert.ok(fixed.files[0].text.includes('010-1234-5678') && !fixed.files[0].text.includes('재시험') && fixed.seal !== seen.seal)
  const ask = {text: '김민준 것부터 정리해 줘', files: [roster], hide: ['재시험'], free: ['010-1234-5678']}
  assert.throws(() => works.approve({...ask, seal: seen.seal}), /다시 확인/) // 다른 것을 보고 누른 승인
  assert.throws(() => works.approve({...ask, seal: fixed.seal}), /다시 확인/) // 한 번 틀리면 다시 살펴야 한다
  assert.throws(() => works.approve({...ask}), /다시 확인/)
  const again = await works.check(ask)
  fs.appendFileSync(roster, '20211,박지후,\n')
  assert.throws(() => works.approve({...ask, seal: again.seal}), /다시 확인/) // 살핀 뒤 바뀐 자료
  const last = await works.check(ask), ok = works.approve({...ask, seal: last.seal})
  assert.ok(ok.seen.before === 0 && kept().length === 1)
  assert.throws(() => works.approve({...ask, seal: last.seal}), /다시 확인/) // 한 번 본 것으로 한 번만 보낸다
  assert.throws(() => works.approve({text: '글만', files: []}), /확인/)
  let sent
  works.answer = async work => { sent = fs.readFileSync(works.desk(work, '자료', '명단.csv'), 'utf8'); return '정리했습니다.\n[분류] 명단 | 정리' }
  const {work, done} = works.start(ask.text, ask.files, {...ok}); await done
  assert.ok(!kept().length && work.since === undefined)
  assert.ok(sent.includes('010-1234-5678') && !sent.includes('재시험') && !sent.includes('김민준') && !sent.includes('박지후'))
  await assert.rejects(works.check({id: work.id, text: '김민준 전화', files: [], free: ['김민준']}).then(out => { assert.deepEqual(out.refused, ['김민준']); throw new Error('풀지 않음') }), /풀지 않음/) // 이미 바꿔 보낸 말
  // 메인 대화는 자료를 놓지 않지만, 확인 창에서 가려 보인 번호는 메인의 말에서도 가려져야 한다.
  const list = path.join(works.root, '번호.txt')
  fs.writeFileSync(list, '정하윤 4321\n')
  const mine = {id: 'main', text: '4321 학생 것만 따로 맡겨 줘', files: [list]}
  const shown = await works.check(mine)
  assert.ok(!shown.text.includes('4321'))
  let told
  works.answer = async (work, prompt) => { told = prompt; return '알겠습니다.' }
  await works.say('main', mine.text, null, mine.files, works.approve({...mine, seal: shown.seal}))
  assert.ok(told.includes('학생 것만') && !told.includes('4321') && !told.includes('정하윤'))
  // 살필 때와 보낼 때 AI에 가는 글이 달라도(지난 대화가 붙는다) 창에서 본 이름표를 그대로 써서 어긋나지 않는다.
  const memo = path.join(works.root, '메모.txt')
  fs.writeFileSync(memo, '예린이 보호자 통화함\n박하준 010-2222-3333\n')
  const next = {id: work.id, text: '예린 것도 넣어 줘', files: [memo]}
  const looked = await works.check(next), pass = works.approve({...next, seal: looked.seal})
  works.answer = async work => { sent = fs.readFileSync(works.desk(work, '자료', '메모.txt'), 'utf8'); return '넣었습니다.' }
  await works.say(work.id, next.text, null, next.files, pass)
  assert.equal(sent.trim(), looked.files[0].text.trim()) // 창에서 본 그대로 간다
  assert.ok(looked.pairs.every(p => !sent.includes(p.real)) && !sent.includes('010-2222-3333'))
  // 살핀 뒤에 그 일의 이름표가 바뀌었으면 받지 않고, 넣으려던 자료도 남기지 않는다.
  const late = {id: work.id, text: '이것도', files: [list]}, stale = await works.check(late), had = work.messages.length
  fs.appendFileSync(works.folder(work, '이름표.json'), ' ')
  assert.throws(() => works.say(work.id, late.text, null, late.files, works.approve({...late, seal: stale.seal})), /다시 확인/)
  assert.ok(work.messages.length === had && !kept().length)
  const bare = works.start('안내문 만들어 줘', [], {protect: false}); await bare.done
  await assert.rejects(works.check({id: bare.work.id, text: '더', files: [roster]}), /보호를 끈 일은 가리지 않고/) // 가려 보일 것이 없다. 보낼 때는 멈추지 않는다
})

test('여러 곳을 짚으면 한 번에 고치고, 하나라도 달라졌으면 고치지 않는다', async t => {
  const {works, work, spot, first, second} = await begin(t)
  const both = {...spot, spot: first, more: [{spot: second, text: '30명'}]}
  let prompt
  works.answer = async (w, said) => { prompt = said; return JSON.stringify({edits: [first, second].map(key => ({spot: key, before: '30명', after: '28명'})), note: '두 곳을 고쳤습니다.'}) }
  await works.say(work.id, '28명으로', both)
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  assert.match(prompt, /문서의 2곳을 선택하고 말했다[^]*선택한 곳 1: [^\n]* \/ 그 자리의 글: "30명"\n선택한 곳 2: /)
  const view = await works.view(work.id, '계획.hwpx')
  assert.deepEqual([view.version, view.spots[first], view.spots[second]], [2, '28명', '28명'])
  assert.deepEqual(work.messages.findLast(m => m.who === 'teacher').spot.more, [{spot: second, text: '30명', was: '30명'}])
  await works.say(work.id, '27명으로', {...both, version: 2, text: '28명', more: [{spot: second, text: '30명'}]})
  assert.equal(work.state, 'failed'); assert.match(work.messages.at(-1).text, /다시 선택해/); assert.equal((await works.view(work.id, '계획.hwpx')).version, 2)
  assert.throws(() => works.say(work.id, '너무 많이', {...both, version: 2, more: Array(20).fill({spot: second, text: '28명'})}), /스무 곳/)
})
test('짚은 곳을 고칠 때 함께 넣은 자료는 가려서 안내문에 넣고, 다시 해도 넣는다', async t => {
  const {works, work, spot, second} = await begin(t)
  const list = path.join(works.root, '참가 명단.txt'); fs.writeFileSync(list, '참가 학생 28명. 인솔 김민준 010-1234-5678')
  const prompts = []
  works.answer = async (w, said, {tools}) => { prompts.push(said); assert.equal(tools, false); if (prompts.length === 1) throw new WorkError('너무 오래 걸려 멈췄습니다.', 'again'); return fix(spot)() }
  await works.say(work.id, '이 명단 인원으로', spot, [list])
  assert.equal(work.state, 'failed')
  await works.retry(work.id)
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  for (const prompt of prompts) { assert.match(prompt, /함께 넣은 자료\(JSON\)[^]*참가 학생 28명/); assert.doesNotMatch(prompt, /김민준|010-1234-5678/) }
  assert.equal((await works.view(work.id, '계획.hwpx')).spots[second], '28명')
  assert.deepEqual(fs.readdirSync(works.folder(work, '자료')), ['참가 명단.txt'])
  assert.match(JSON.stringify(works.sentItem(work.id, work.sent)), /참가 학생 28명/)
  // 엑셀 자료는 빈칸이 있어도 어느 열의 값인지 남는다. 긴 자료는 잘라 보내지 않고 멈춘다.
  const book = path.join(works.root, '인원.xlsx'), long = path.join(works.root, '긴 자료.txt'), at = async () => { const view = await works.view(work.id, '계획.hwpx'); return {...spot, version: view.version, text: view.spots[second]} }
  execFileSync(python, ['-X', 'utf8', '-c', 'import sys; from openpyxl import Workbook; b=Workbook(); b.active.append(["항목","신청","확정"]); b.active.append(["인원",None,27]); b.save(sys.argv[1])', book])
  fs.writeFileSync(long, '가나다라마바사 '.repeat(4000))
  works.answer = async (w, said) => { prompts.push(said); return JSON.stringify({edits: [], note: '봤습니다.'}) }
  await works.say(work.id, '확정 인원으로', await at(), [book])
  assert.equal(work.state, 'done', work.messages.at(-1).text); assert.match(prompts.at(-1), /줄 \| A \| B \| C[^]*2 \| 인원 \|  \| 27/)
  const asked = prompts.length
  await works.say(work.id, '이 자료대로', await at(), [long])
  assert.equal(work.state, 'failed'); assert.match(work.messages.at(-1).text, /자료가 길어/); assert.equal(prompts.length, asked)
})
test('보호를 끈 일에서 짚은 곳과 함께 넣은 자료에 학생 정보가 보여도 멈추지 않고 그대로 보낸다', async t => {
  const works = setup(t), {work, done} = works.start('계획서 만들어 줘', [], {protect: false}); await done
  const {spots} = await works.view(work.id, '계획.hwpx'), key = Object.keys(spots).find(k => spots[k] === '30명')
  const list = path.join(works.root, '명단.txt'); fs.writeFileSync(list, '담임 김민준 010-1234-5678')
  let calls = 0; works.answer = async () => { calls++; return JSON.stringify({edits: [{spot: key, before: '30명', after: '28명'}], note: '고쳤습니다.'}) }
  await works.say(work.id, '이 명단대로', {document: '계획.hwpx', version: 1, spot: key, text: '30명'}, [list])
  assert.deepEqual([work.state, calls, work.sent], ['done', 1, 2], work.messages.at(-1).text)
  assert.equal(fs.readFileSync(works.desk(work, '자료', '명단.txt'), 'utf8'), '담임 김민준 010-1234-5678'); assert.match(JSON.stringify(works.sentItem(work.id, 2)), /담임 김민준 010-1234-5678/)
  // 읽지 못하는 파일을 함께 넣어도 멈추지 않는다
  const zip = path.join(works.root, '안내자료.zip'); fs.writeFileSync(zip, 'PK'); let told = ''
  works.answer = async (w, said) => { told = said; return JSON.stringify({edits: [], note: '봤습니다.'}) }
  const now = await works.view(work.id, '계획.hwpx'), [here] = Object.entries(now.spots).find(([, text]) => text)
  await works.say(work.id, '이 자료도', {document: '계획.hwpx', version: now.version, spot: here, text: now.spots[here]}, [zip])
  assert.equal(work.state, 'done', work.messages.at(-1).text); assert.match(told, /글로 읽지 못하는 파일/)
})
test('세특 칸과 다른 칸을 함께 짚으면 받지 않는다', async t => {
  const works = setup(t), file = path.join(works.root, '세특.xlsx')
  execFileSync(python, ['-X', 'utf8', '-c', 'import sys; from openpyxl import Workbook; b=Workbook(); s=b.active; s.append(["학번","이름","세특","근거 수준","근거","검토할 점"]); s.append(["20101","김민준","발표를 잘함.","충분","발표를 잘함",""]); o=b.create_sheet("기타"); o.append(["메모"]); b.save(sys.argv[1])', file])
  works.answer = async work => { fs.copyFileSync(file, works.desk(work, '결과', '세특.xlsx')); return '만들었습니다.\n[분류] 세특 | 세특' }
  const {work, done} = works.start('세특 표 만들어 줘'); await done
  const view = await works.view(work.id, '세특.xlsx'), row = view.setuk?.rows[0]
  assert.ok(row, '세특 표로 알아보지 못함')
  let calls = 0; works.answer = async () => { calls++; return '고쳤습니다.' }
  await works.say(work.id, '다듬어 줘', {document: '세특.xlsx', version: 1, spot: row.spot, text: view.spots[row.spot], more: [{spot: '1!A1', text: '메모'}]})
  assert.equal(work.state, 'failed'); assert.match(work.messages.at(-1).text, /따로 선택해/); assert.equal(calls, 0)
})
test('사진의 원본은 일의 폴더에만 두고 AI에는 읽은 글과 이름표만 간다. 일을 지우면 원본도 지워진다', async t => {
  const works = setup(t), file = name => path.join(works.root, name)
  execFileSync(python, ['-X', 'utf8', '-W', 'ignore', '-c', `
import sys
from PIL import Image, ImageDraw, ImageFont
page = Image.new('RGB', (1240, 600), 'white'); page.save(sys.argv[2])
ImageDraw.Draw(page).text((120, 150), sys.argv[3], 'black', ImageFont.truetype(r'${FONT}', 36)); page.save(sys.argv[1])`, file('김민준 현장체험.jpg'), file('풍경.png'), '담임 김민준 참가 인원 87명'])
  const seen = await works.check({text: '보고서에 넣어 줘', files: [file('김민준 현장체험.jpg'), file('풍경.png')]}); assert.equal(seen.scanned.length, 2) // 보내기 전 확인 창에는 읽은 글만 보인다
  assert.equal(seen.files.length, 2); assert.doesNotMatch(JSON.stringify(seen.files), /김민준|사진1/)
  const all = work => fs.readdirSync(works.desk(work), {recursive: true}).map(String)
  const ask = {text: '보고서에 넣어 줘', files: [file('김민준 현장체험.jpg'), file('풍경.png')]}
  const {work, done} = works.start(ask.text, ask.files, works.approve({...ask, seal: seen.seal})); await done // 확인 창에서 본 대로 보낸다
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  assert.deepEqual(fs.readdirSync(works.folder(work, '그림')), ['사진1.jpg', '사진2.png'])
  assert.deepEqual(fs.readFileSync(works.folder(work, '그림', '사진1.jpg')), fs.readFileSync(file('김민준 현장체험.jpg')))
  assert.ok(!all(work).some(name => /\.(png|jpe?g)$/i.test(name) || /김민준/.test(name)), all(work).join()) // AI 폴더에는 그림도, 사람 이름이 든 파일 이름도 없다
  const texts = fs.readdirSync(works.desk(work, '자료')).map(name => fs.readFileSync(works.desk(work, '자료', name), 'utf8'))
  assert.ok(texts.some(text => /87명/.test(text) && /사진1\.jpg 라고만/.test(text)) && texts.some(text => /읽어 낸 글자가 없다/.test(text) && /사진2\.png 라고만/.test(text)), texts.join('\n---\n'))
  assert.doesNotMatch(texts.join(), /김민준|현장체험\.jpg|풍경/); assert.ok(!path.resolve(works.folder(work, '그림')).startsWith(path.resolve(works.deskRoot) + path.sep))
  assert.equal((await works.verify(work.id)).unread, 1) // 글자가 없는 풍경만 센다
  await works.say(work.id, '하나 더', null, [file('풍경.png')]) // 같은 이름으로 또 넣으면 새 이름표를 받는다
  assert.deepEqual(fs.readdirSync(works.folder(work, '그림')), ['사진1.jpg', '사진2.png', '사진3.png'])
  const open = works.start('이 사진을 넣어 줘', [file('풍경.png')], {protect: false}); await open.done // 보호를 끈 일도 같다
  assert.equal(open.work.state, 'done', open.work.messages.at(-1).text)
  assert.deepEqual(fs.readdirSync(works.folder(open.work, '그림')), ['사진1.png']); assert.ok(!all(open.work).some(name => /\.png$/i.test(name)))
  const place = works.folder(work, '그림'); await works.remove([work.id]); assert.ok(!fs.existsSync(place) && !fs.existsSync(path.dirname(place)))
})

test('남은 사용량을 알 수 없으면 빈 목록을 준다', async () => {
  const {Hermes} = require('../hermes.cjs'), root = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-')), hermes = new Hermes({data: root, deskRoot: root})
  assert.deepEqual(await hermes.usage('hermes'), []) // 따로 깐 헤르메스에는 묻지 않는다
  assert.deepEqual(await hermes.usage([python, '-m', 'hermes_cli.main']), []) // 확장이 없는 파이썬은 답하지 못한다
})

test('다른 PC에서 풀 수 없는 경로가 있으면 옮기기 파일을 만들지 않는다', async t => {
  const move = require('../move.cjs'), works = setup(t), data = path.dirname(works.root)
  const file = path.join(data, '옮기기.athena'), folder = works.hermes.home('skills')
  fs.mkdirSync(folder, {recursive: true})
  fs.writeFileSync(path.join(folder, 'a'.repeat(197) + '.md'), '긴 이름')
  fs.writeFileSync(file, '이전 파일')
  works.guard.export = async () => {}
  await assert.rejects(move.pack(works, file, '시험용 비밀번호', '0.1.0'), /경로/)
  assert.equal(fs.readFileSync(file, 'utf8'), '이전 파일')
  assert.ok(!fs.existsSync(file + '.쓰는 중'))
})

test('이관을 마친 뒤 임시 폴더만 지우지 못해도 다시 켤 때 새 자료를 유지한다', async t => {
  const move = require('../move.cjs'), works = setup(t), data = path.dirname(works.root)
  const stage = path.join(data, '.옮겨 오는 중'), school = path.join(data, '학사일정.json')
  fs.mkdirSync(path.join(stage, 'works', 'main'), {recursive: true})
  fs.writeFileSync(path.join(stage, 'works', 'main', 'work.json'), '{"id":"main","title":"옮긴 일"}')
  fs.mkdirSync(path.join(stage, 'data'))
  fs.writeFileSync(school, '{"year":2026}')
  fs.writeFileSync(path.join(stage, 'data', '학사일정.json'), '{"year":2027}')
  fs.writeFileSync(path.join(stage, 'data', '페이지.json'), '[]')
  const copy = path.join(works.deskRoot, '이전 사본')
  fs.writeFileSync(copy, '이전 자료')
  works.hermes.stop = async () => {}
  const remove = fs.rmSync
  const locked = t.mock.method(fs, 'rmSync', (place, options) => {
    if (place === stage) throw new Error('임시 폴더 사용 중')
    return remove(place, options)
  })
  try { assert.deepEqual(await move.apply(works, {stage}), []) } finally { locked.mock.restore() }
  assert.ok(fs.existsSync(stage))
  assert.ok(fs.existsSync(path.join(data, '.옮기기 완료')))
  move.mend(works)
  assert.equal(JSON.parse(fs.readFileSync(path.join(works.root, 'main', 'work.json'))).title, '옮긴 일')
  assert.equal(JSON.parse(fs.readFileSync(school)).year, 2027)
  assert.ok(fs.existsSync(path.join(data, '페이지.json')))
  for (const file of [copy, stage, works.root + '.옮기기 전', school + '.옮기기 전', path.join(data, '.옮기기 완료')]) assert.ok(!fs.existsSync(file), file)
})

test('다른 PC로 옮기기: 암호로 잠근 파일 하나로 일, 배운 것, 설정이 가고 AI 로그인은 가지 않는다', async t => {
  const move = require('../move.cjs'), {works: old, work, spot} = await begin(t), fresh = setup(t)
  const file = path.join(old.root, '..', '..', '옮기기.athena'), home = w => w.hermes.home()
  fs.mkdirSync(path.join(home(old), 'memories'), {recursive: true}); fs.writeFileSync(path.join(home(old), 'memories', 'MEMORY.md'), '가정통신문은 경어체로 쓴다')
  fs.writeFileSync(path.join(home(old), 'auth.json'), '옛 PC 로그인'); fs.writeFileSync(path.join(home(fresh), 'auth.json'), '새 PC 로그인')
  fs.writeFileSync(path.join(old.root, '..', '학교 AI.json'), '{"url":"http://10.0.0.1/v1","key":"k","model":"m"}'); fs.writeFileSync(path.join(old.root, '..', '학사일정.json'), '{"key":"나이스키"}'); old.school.keepDuty({text: '수행평가 계획 제출', due: '2027-03-19'}); old.school.keepCharge('정보부 기획'); old.school.keepPages([{kind: 'base', key: 'clock', name: '시간표'}]); old.timed.keep({text: '주간 학습 안내 초안', kind: 'daily', time: '08:00'}, 'chatgpt')
  fs.mkdirSync(path.join(old.root, '..', '지운 것')); fs.writeFileSync(path.join(old.root, '..', '지운 것', '옛 양식.hwpx'), 'x')
  await assert.rejects(move.pack(old, file, '짧은암호', '0.1.0'), /8자/)
  old.hermes.stop = async () => {}
  const packing = old.alone(() => move.pack(old, file, '올해도 무사히 1학기', '0.1.0'))
  await assert.rejects(old.alone(() => old.wipe()), /끝난 뒤/) // 만드는 동안에는 모두 지우기와 가져오기를 받지 않는다
  await packing; assert.equal(old.moving, false)
  const packed = fs.readFileSync(file)
  for (const word of ['계획', 'work.json', '경어체', '로그인']) assert.ok(!packed.includes(word), word) // 잠근 파일에는 이름도 내용도 보이지 않는다
  const before = fresh.start('새 PC에서 먼저 해 본 일'); await before.done
  const stage = path.join(fresh.root, '..', '.옮겨 오는 중')
  await assert.rejects(move.unpack(fresh, file, '틀린 암호입니다', '0.1.0'), /암호/); assert.ok(!fs.existsSync(stage))
  fs.writeFileSync(file + '.상함', Buffer.concat([packed.subarray(0, packed.length - 40), Buffer.alloc(1, packed.at(-40) ^ 1), packed.subarray(-39)]))
  await assert.rejects(move.unpack(fresh, file + '.상함', '올해도 무사히 1학기', '0.1.0'), /깨진/); assert.ok(!fs.existsSync(stage))
  await assert.rejects(move.unpack(fresh, file, '올해도 무사히 1학기', '0.0.9'), /새 버전/)
  assert.ok(fresh.works.has(before.work.id)) // 여기까지는 이 PC의 것이 그대로다
  const got = await move.unpack(fresh, file, '올해도 무사히 1학기', '0.1.0'); assert.equal(got.works, 1)
  assert.deepEqual(await move.apply(fresh, got), []); await fresh.closeLines()
  const data = path.join(fresh.root, '..'), next = new Works(fresh.root, {desk: fresh.deskRoot, command: NO_HERMES}); t.after(() => next.closeLines())
  Object.assign(next, {answer: fix(spot), connect: async () => {}, ask: (w, p, o) => { o.onSend(); return next.answer(w, p, o) }})
  assert.deepEqual(next.list().map(w => w.id).sort(), [work.id, 'main'].sort()); assert.ok(!fs.existsSync(stage) && !fs.existsSync(fresh.desk(before.work))); assert.ok(fs.existsSync(next.desk({id: work.id})))
  const moved = next.get(work.id)
  assert.deepEqual([moved.title, moved.session, moved.recap, moved.desk], [work.title, null, true, {files: {}, sources: {}}])
  assert.ok(!fs.readFileSync(next.folder(moved, 'work.json'), 'utf8').includes(path.dirname(old.root))) // 옛 PC의 자리가 남지 않는다
  assert.equal(fs.readFileSync(path.join(home(next), 'memories', 'MEMORY.md'), 'utf8'), '가정통신문은 경어체로 쓴다')
  assert.equal(fs.readFileSync(path.join(home(next), 'auth.json'), 'utf8'), '새 PC 로그인')
  assert.equal(fs.readFileSync(path.join(data, '학사일정.json'), 'utf8'), '{"key":"나이스키"}')
  assert.deepEqual(next.school.duties().map(d => d.text), ['수행평가 계획 제출'])
  assert.equal(next.school.charge(), '정보부 기획')
  assert.deepEqual(next.school.pages().map(p => p.name), ['시간표']) // 내 페이지도 함께 간다
  assert.deepEqual(next.timed.list().map(s => [s.text, s.on]), [['주간 학습 안내 초안', false]]) // 정해 둔 때는 꺼진 채로 들어온다
  for (const name of ['학교 AI.json', '지운 것', '학사일정.json.옮기기 전', '학교 양식.없던 것']) assert.ok(!fs.existsSync(path.join(data, name)), name) // 학교 AI 주소와 지운 것은 가지 않고, 바꾸다 둔 것도 남지 않는다
  for (const name of ['자료', '결과', '판']) assert.ok(fs.existsSync(next.folder(moved, name)), name)
  await next.say(moved.id, '28명으로', spot) // 가져온 일을 이어서 고친다
  assert.deepEqual([moved.state, moved.documents[0].versions.length], ['done', 2])
  // 바꾸다가 꺼졌으면 다음에 켤 때 있던 것으로 되돌린다.
  await next.closeLines(); fs.mkdirSync(stage); fs.renameSync(next.root, next.root + '.옮기기 전'); fs.mkdirSync(next.root); fs.writeFileSync(path.join(data, '꺼 둔 것.없던 것'), ''); fs.mkdirSync(path.join(data, '꺼 둔 것'))
  const again = new Works(fresh.root, {desk: fresh.deskRoot, command: NO_HERMES}); t.after(() => again.closeLines())
  assert.equal(again.get(work.id).documents[0].versions.length, 2); assert.deepEqual(fs.readdirSync(data).filter(name => /옮기|없던|^꺼 둔/.test(name)), [])
})
test('검산은 AI 폴더 대신 PDF와 워드 원문에서 금액과 날짜를 찾아 출처와 제안값을 돌려준다', async t => {
  const works = setup(t)
  works.answer = async w => {
    make(works.desk(w, '결과', '계획.hwpx'), '지원금 20,000원', '행사일 2027년 5월 13일')
    return '만들었습니다.'
  }
  const {work, done} = works.start('계획서 작성'); await done
  const file = name => works.folder(work, '자료', name)
  fs.writeFileSync(file('견적.pdf'), pdf(['지원금 30,000원']))
  execFileSync(python, ['-X', 'utf8', '-c', 'import sys, zipfile; z=zipfile.ZipFile(sys.argv[1],"w"); z.writestr("word/document.xml",sys.argv[2]); z.close()', file('일정.docx'),
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>행사일 2027년 5월 14일</w:t></w:r></w:p></w:body></w:document>'])
  fs.writeFileSync(works.desk(work, '자료', '견적.pdf.md'), '지원금 99,000원')
  fs.writeFileSync(file('참고.txt'), '날짜나 금액이 없는 자료')
  fs.writeFileSync(file('비어 있음.md'), '  ')
  const out = await works.verify(work.id)
  assert.equal(out.unread, 1)
  assert.deepEqual(out.list.map(({source, suggest}) => [source, suggest]), [
    [{name: '견적.pdf', text: '지원금 30,000원', ocr: false}, '지원금 30,000원'],
    [{name: '일정.docx', text: '행사일 2027년 5월 14일', ocr: false}, '행사일 2027년 5월 14일']
  ])
})

test('제출 전 검산: 최신 판의 요일과, 받은 자료와 같은 줄의 값을 PC에서 맞춰 보고 읽지 못한 자료의 수를 알린다', async t => {
  const works = setup(t)
  works.answer = async work => { make(works.desk(work, '결과', '계획.hwpx'), '일시: 2027년 5월 14일(목)', '참가 학생 30명'); return '만들었습니다.\n[분류] 체험학습 | 계획서' }
  const {work, done} = works.start('계획서 만들어 줘'); await done
  make(works.folder(work, '자료', '작년.hwpx'), '참가 학생 28명'); fs.writeFileSync(works.folder(work, '자료', '견적.pdf'), '')
  const out = await works.verify(work.id)
  assert.deepEqual(out.list.map(d => [d.kind, d.name, d.shown]), [['요일', '계획.hwpx', '일시: 2027년 5월 14일(목)'], ['같은 줄', '계획.hwpx', '참가 학생 30명']])
  assert.match(out.list[1].why, /받은 자료 "작년.hwpx"에는 "참가 학생 28명"/); assert.equal(out.unread, 1)
  let asked = 0; works.seen.set = (set => function (...args) { asked++; return set.apply(this, args) })(works.seen.set)
  fs.writeFileSync(works.folder(work, '자료', '사진.png'), '')
  assert.deepEqual((await Promise.all([works.verify(work.id), works.verify(work.id)])).map(o => [o.list.length, o.unread]), [[2, 2], [2, 2]]); assert.equal(asked, 0)
  // 어긋난 두 쪽이 언제 것인지도 알린다. 받은 자료는 넣을 때 원본 파일을 고친 때다.
  const old = path.join(works.root, '옛 명단.hwpx'); make(old, '참가 학생 27명'); fs.utimesSync(old, new Date(2026, 2, 2, 12), new Date(2026, 2, 2, 12))
  works.answer = async () => '보았습니다.'; await works.say(work.id, '이것도 봐 줘', null, [old])
  assert.equal(work.dated['옛 명단.hwpx'], new Date(2026, 2, 2, 12).toISOString())
  assert.match((await works.verify(work.id)).list.find(d => /옛 명단/.test(d.why)).why, /받은 자료의 파일 수정일은 2026년 3월 2일이고, 이 문서의 최신 판은 \d+년 \d+월 \d+일에 등록했습니다\. 어느 쪽이/)
})
test('제출 전 검산: 받은 문서를 고쳐 만든 문서에서 그 문서는 견줄 자료가 아니라 앞 판이다', async t => {
  const works = setup(t), given = path.join(works.root, '계획.hwpx'), other = path.join(works.root, '견적.hwpx')
  make(given, '강사비 3,480만 원', '참가 학생 30명'); make(other, '참가 학생 28명')
  const did = (work, ...used) => { const file = works.folder(work, '보낸 것', `${work.sent}.json`); fs.writeFileSync(file, JSON.stringify({...JSON.parse(fs.readFileSync(file, 'utf8')), used})) }
  works.answer = async work => {
    make(works.desk(work, '결과', '고친 계획.hwpx'), '강사비 3,720만 원', '참가 학생 30명'); make(works.desk(work, '결과', '안내.hwpx'), '강사비 3,480만 원으로 엽니다.', '참가 학생 30명')
    did(work, {name: 'mcp__school_office__form_copy', args: {form: '자료/계획.hwpx', name: '결과/고친 계획.hwpx'}, result: '결과/고친 계획.hwpx'})
    return '고쳤습니다.\n[분류] 체험학습 | 계획서'
  }
  const {work, done} = works.start('강사비를 3,720만 원으로 바꾸고 안내도 만들어 줘', [given, other]); await done
  const list = (await works.verify(work.id)).list
  assert.ok(!list.some(d => d.name === '고친 계획.hwpx' && /3,480만/.test(d.why)), JSON.stringify(list)) // 시켜서 바꾼 값은 어긋난 것이 아니다
  assert.ok(list.some(d => d.kind === '옛값' && d.name === '안내.hwpx' && /34,800,000원에서 37,200,000원/.test(d.why)), JSON.stringify(list)) // 바꾼 값의 옛값이 다른 문서에 남은 것은 처음 만든 판부터 찾는다
  assert.ok(list.some(d => d.name === '고친 계획.hwpx' && /견적/.test(d.why)), JSON.stringify(list)) // 고친 바탕이 아닌 자료와는 그대로 견준다
  // 도구를 거쳐 부른 것과 작년 문서를 올해 것으로 바꾼 것도 같다. 새로 만든 문서와 학교 양식의 사본은 받은 자료와 견준다.
  const from = used => { did(work, used); return works.copied(work, '새.hwpx') }
  assert.equal(from({name: 'mcp__editor_school_office_05fd584a__form_copy', args: {form: '계획.hwpx', name: '새.hwpx'}, result: {result: '결과/새.hwpx'}}), '계획.hwpx') // 설치판에 남은 실제 기록의 꼴
  assert.equal(from({name: 'tool_call', args: {name: 'mcp__hwpx_tools__copy_document', arguments: {source_filename: '자료/계획.hwpx', destination_filename: '결과/새.hwpx'}}, result: {source: '자료/계획.hwpx', destination: '새.hwpx'}}), '계획.hwpx')
  assert.equal(from({name: 'mcp__hwpx_tools__copy_document', args: {source_filename: '자료/계획.hwpx', destination_filename: '작업/새.hwpx'}, result: {destination: '새.hwpx'}}), undefined) // 작업 폴더의 사본은 결과 문서가 아니다
  assert.equal(from({name: 'mcp__school_office__form_copy', args: {form: '계획.hwpx', name: '새.hwpx'}, result: {error: '없는 양식입니다. work_files로 이름을 확인하세요.'}}), undefined) // 실패한 부름
  assert.equal(from({name: 'mcp__hwpx_school__renew_document', args: {source_file: '자료/계획.hwpx', rules_json: '작업/규칙.json'}, result: {파일: {문서: 'C:\\일\\결과\\새.hwpx'}}}), '계획.hwpx')
  assert.equal(from({name: 'mcp__hwpx_school__renew_document', args: {source_file: '자료/계획.hwpx'}, result: {result: {파일: {문서: '결과/새.hwpx'}}}}), '계획.hwpx')
  // 옛 한글(.hwp)은 검산이 읽지 못한다. 그것을 고친 문서도 검산은 된다
  fs.writeFileSync(works.folder(work, '자료', '옛.hwp'), ''); work.documents.find(d => d.name === '고친 계획.hwpx').from = '옛.hwp'; assert.ok(await works.verify(work.id))
  assert.equal(from({name: 'mcp__school_office__form_copy', args: {form: '양식/계획.hwpx', name: '새.hwpx'}, result: '결과/새.hwpx'}), undefined)
  assert.equal(from({name: 'mcp__school_office__form_copy', args: {form: '자료/계획.hwpx', name: '다른 새.hwpx'}, result: '결과/다른 새.hwpx'}), undefined)
})
test('정리 블록의 "다음"은 이어서 맡길 말 두 개까지만 받는다', () => {
  const {summary} = require('../work.cjs'), block = plan => `끝냈습니다.\n\n\`\`\`정리\n${JSON.stringify(plan)}\n\`\`\``
  assert.deepEqual(summary(block({다음: ['가정통신문도 만들어 주세요.', ' ', {말: '아님'}, '예산표를 엑셀로 만들어 주세요.', '셋째']})).next, ['가정통신문도 만들어 주세요.', '예산표를 엑셀로 만들어 주세요.'])
  assert.equal('next' in summary(block({다음: '글'})), false)
})
test('AI가 적어 둔 할 일 가운데 남은 것을 일하는 동안 다음 할 일로 보이고, 끝나면 거둔다', async t => {
  const works = setup(t), seen = []; let todo = []
  delete works.ask
  works.connect = async () => ({quiet: () => 0, failed: () => null, used: () => [], close() {}, todo: () => todo, say: async (_, {onSend, onTool, onDone}) => {
    onSend(); onTool('todo'); todo = ['가정통신문 만들기', '예산표 만들기']; onDone()
    await new Promise(resolve => setTimeout(resolve, 50)); return {text: '만들었습니다.\n[분류] 체험학습 | 계획서', spoke: true} }})
  works.on('change', work => seen.push((work.todo || []).join()))
  const {work, done} = works.start('계획서 만들어 줘'); await done
  assert.ok(seen.includes('가정통신문 만들기,예산표 만들기')); assert.deepEqual([work.state, work.todo], ['done', []])
})
test('확장이 적어 둔 할 일 목록에서 아직 하지 않은 것만 읽고, 말이 끝나면 지운다', async t => {
  const {Pipe, Line} = require('../line.cjs'), root = fs.mkdtempSync(path.join(os.tmpdir(), 'line-'))
  const line = new Line({pipe: new Pipe({command: [process.execPath, '-e', 'process.stdin.resume()'], env: process.env, cwd: root}), cwd: root, notes: root, mark: ''})
  t.after(async () => { await line.close(); await line.pipe.close(); fs.rmSync(root, {recursive: true, force: true}) })
  fs.writeFileSync(path.join(root, '앱.json'), JSON.stringify({port: 1234, key: 'work'}))
  line.session = 's1'; assert.deepEqual(line.todo(), [])
  fs.writeFileSync(path.join(root, 's1.todo'), JSON.stringify([{id: '1', content: '계획서', status: 'completed'}, {id: '2', content: '통신문', status: 'in_progress'}, {id: '3', content: '예산표', status: 'pending'}]))
  assert.deepEqual(line.todo(), ['예산표'])
  const said = line.say('다음').catch(() => {}); await line.close(); await said; assert.equal(fs.existsSync(path.join(root, 's1.todo')), false) // 말이 끝나면 남기지 않는다
})
test('기억을 직접 고쳐 쓰면 자리는 그대로이고, 학교 규칙은 저장한 것으로 남으며, 학생 정보로 보이면 저장하지 않는다', async t => {
  const works = setup(t), home = works.hermes.home(), file = path.join(home, 'memories/MEMORY.md'), texts = () => works.hermes.learned().memory.map(m => m.text)
  fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, '[담당] 2학년 부장\n§\n[취향] 날짜는 점으로 쓴다\n§\n끝 기억')
  const [, taste] = works.hermes.learned().memory, rule = '[학교 규칙] 가정통신문은 화요일에 낸다'
  await works.rewrite({item: taste, text: '[취향] 날짜는 2027. 5. 14.처럼 쓴다'})
  assert.deepEqual(texts(), ['[담당] 2학년 부장', '[취향] 날짜는 2027. 5. 14.처럼 쓴다', '끝 기억'])
  await assert.rejects(works.rewrite({item: taste, text: '바뀐 뒤'}), /이미 지웠거나/)
  // 취향을 고치면서 학교 규칙을 끼워 넣지 못한다. 저장한 규칙은 글만 고치고, 묻고 있던 같은 규칙은 거둔다
  await assert.rejects(works.rewrite({item: works.hermes.learned().memory[1], text: `[취향] 짧게 쓴다. ${rule}`}), /학교 규칙\] 표시/)
  works.hermes.remember('[학교 규칙] 가정통신문은 월요일에 낸다'); const {work, done} = works.start('계획서 만들어 줘'); await done; works.propose(work, rule)
  await works.rewrite({item: works.hermes.learned().memory.at(-1), text: rule})
  await works.hermes.vet(); assert.deepEqual([texts().at(-1), work.rules], [rule, []]) // 교사가 저장한 규칙이라 다시 묻지 않는다
  works.hide(work.id, '코드숲'); await assert.rejects(works.rewrite({item: works.hermes.learned().memory[0], text: '[담당] 코드숲 자료는 따로 둔다'}), /학생이나 보호자/) // 교사가 가리라고 한 말
  const [duty] = works.hermes.learned().memory
  await assert.rejects(works.rewrite({item: duty, text: ' '}), /비워 둘 수는/); await assert.rejects(works.rewrite({item: duty, text: '하나\n§\n둘'}), /§/)
  await assert.rejects(works.rewrite({item: duty, text: '끝 기억'}), /같은 기억/)
  await assert.rejects(works.rewrite({item: duty, text: '[담당] 김민준 학생 어머니 전화는 010-2345-6789'}), /학생이나 보호자/)
  assert.equal(texts()[0], '[담당] 2학년 부장')
})
test('기억이 바뀐 내역을 누가 했는지와 함께 남기고, AI가 뺀 기억만 다시 넣으며, 기억이 쌓이면 매주 정리를 한 번 넣는다', async t => {
  const {works, calls} = clocked(t), file = path.join(works.hermes.home(), 'memories/MEMORY.md'), texts = () => works.hermes.memory().map(m => m.text)
  const write = (...list) => { fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, list.join('\n§\n')) }, log = () => works.hermes.history().map(h => [h.by, h.add, h.text])
  write('[담당] 2학년 부장'); await works.hermes.vet(); assert.deepEqual(log(), []) // 처음 본 기억은 기준으로만 삼는다
  write('[담당] 2학년 부장', '[취향] 짧게 쓴다'); await works.hermes.vet() // AI가 더함
  works.hermes.remember('[취향] 날짜는 점으로 쓴다') // 교사가 저장을 누름
  write(...texts().filter(text => text !== '[취향] 짧게 쓴다')); await works.hermes.vet() // AI가 뺌
  assert.deepEqual(log(), [['AI', false, '[취향] 짧게 쓴다'], ['교사', true, '[취향] 날짜는 점으로 쓴다'], ['AI', true, '[취향] 짧게 쓴다']])
  assert.deepEqual(works.hermes.learned().history.length, 3)
  works.restoreMemory({text: '[취향] 짧게 쓴다'}); assert.ok(texts().includes('[취향] 짧게 쓴다')); assert.deepEqual(log()[0], ['교사', true, '[취향] 짧게 쓴다'])
  await works.clock(); assert.deepEqual(works.timed.list(), []) // 기억이 셋이면 아직 정리를 넣지 않는다
  assert.throws(() => works.restoreMemory({text: '[취향] 짧게 쓴다'}), WorkError) // 이미 넣었다
  // 학생 정보라 검사가 뺀 것은 내역에 글을 남기지 않고 다시 넣지도 못한다
  write(...texts(), '[취향] 김민준 학생 어머니 전화는 010-2345-6789'); await works.hermes.vet()
  assert.ok(!JSON.stringify(works.hermes.history()).includes('김민준')); assert.deepEqual(log()[0], ['검사', false, '']); assert.throws(() => works.restoreMemory({text: '[취향] 김민준 학생 어머니 전화는 010-2345-6789'}), WorkError)
  // USER.md에서 빠진 것은 USER.md로 돌아간다
  const user = path.join(path.dirname(file), 'USER.md'); fs.writeFileSync(user, '[취향] 존댓말로 쓴다'); await works.hermes.vet(); fs.writeFileSync(user, ''); await works.hermes.vet()
  works.restoreMemory({text: '[취향] 존댓말로 쓴다'}); assert.equal(fs.readFileSync(user, 'utf8'), '[취향] 존댓말로 쓴다')
  // 기억이 넷이 되면 정해 둔 때에 매주 정리를 넣고 엔진에 건다. 교사가 지우면 다시 넣지 않는다
  await works.arming // 넷째 기억을 다시 넣으면서 넣었다
  const [tidy] = works.timed.list(); assert.deepEqual([tidy.kind, tidy.days, tidy.time, tidy.protect], ['weekly', [5], '16:30', true]); assert.match(tidy.text, /기억 정리/)
  assert.equal(calls.filter(c => c[0] === 'create').length, 1)
  works.dropTimed(tidy.id); works.awake(); await works.clock(); assert.deepEqual(works.timed.list(), [])
})
test('교사가 친 말만 교사의 말로 적고, 메인 대화가 시킨 말과 기억 정리 글은 적지 않는다', async t => {
  const works = setup(t), said = [], answer = works.answer; works.answer = (work, prompt, options) => { said.push(options.said); return answer(work, prompt, options) }
  await works.start('계획서는 개조식으로 만들어 줘').done
  await works.start('메인이 옮긴 말', [], {via: true}).done
  const {work, done} = works.start('계획서 만들어 줘'); await done; const {spots} = await works.view(work.id, '계획.hwpx'), spot = Object.keys(spots).find(k => spots[k] === '30명')
  works.answer = async (w, p, o) => { said.push(o.said); return said.length === 4 ? JSON.stringify({edits: [{spot, before: '30명', after: '28명'}], note: '고쳤습니다.'}) : '맞췄습니다.' }
  await works.say(work.id, '28명으로', {document: '계획.hwpx', version: 1, spot, text: '30명'})
  assert.deepEqual(said, ['계획서는 개조식으로 만들어 줘', '', '계획서 만들어 줘', '']) // 짚어 고치기는 도구 없이 보내 적지 않는다. 앱이 이어서 시키는 다른 문서 맞추기도 교사가 친 말이 아니라 적지 않는다(options.text가 교사의 말과 다름)
})
test('보낼 때 교사가 직접 한 말을 확장이 볼 수 있게 대화마다 적어 둔다', async t => {
  const {Pipe, Line} = require('../line.cjs'), root = fs.mkdtempSync(path.join(os.tmpdir(), 'line-'))
  const line = new Line({pipe: new Pipe({command: [process.execPath, '-e', 'process.stdin.resume()'], env: process.env, cwd: root}), cwd: root, notes: root, mark: ''})
  t.after(async () => { await line.close(); await line.pipe.close(); fs.rmSync(root, {recursive: true, force: true}) })
  fs.writeFileSync(path.join(root, '앱.json'), JSON.stringify({port: 1234, key: 'work'}))
  line.session = 's1'
  const said = line.say('(교사의 말)\n계획서 만들어 줘\n(안내...)', {said: '계획서 만들어 줘'}).catch(() => {}); await line.close(); await said
  assert.equal(fs.readFileSync(path.join(root, 's1.said'), 'utf8'), '계획서 만들어 줘\n')
})
test('맡은 일과 마감을 적고 고치고 끝내며, 받아 둔 학사일정만 본다', async t => {
  const works = setup(t), school = works.school, file = path.join(works.root, '../맡은 일.json')
  fs.writeFileSync(path.join(works.root, '../학사일정.json'), JSON.stringify({key: 'good', school: {name: '가온고등학교', code: '1'}, at: '2020-01-01T00:00:00.000Z', events: [{day: '2027-03-19', name: '학부모 총회', off: false, grades: []}]}))
  const real = global.fetch; global.fetch = () => assert.fail('나이스에 묻지 않아야 한다'); t.after(() => { global.fetch = real })
  works.ask = () => assert.fail('AI에 묻지 않아야 한다')
  assert.deepEqual(school.duties(), [])
  school.keepDuty({text: '  수행평가   계획 제출 ', due: '2027-03-19'}); school.keepDuty({text: '동아리 편성', due: ''})
  const [plan, club] = school.duties()
  assert.deepEqual([plan.text, plan.due, plan.done, club.due], ['수행평가 계획 제출', '2027-03-19', '', ''])
  school.keepDuty({id: plan.id, due: '2027-03-22'}); school.keepDuty({id: club.id, done: true})
  assert.deepEqual(school.duties().map(d => [d.text, d.due, Boolean(d.done)]), [['수행평가 계획 제출', '2027-03-22', false], ['동아리 편성', '', true]])
  school.keepDuty({id: club.id, done: false}); assert.equal(school.duties()[1].done, '')
  for (const bad of [{text: ' '}, {text: '가', due: '3월 20일'}, {text: '가', due: '2027-13-45'}, {text: '가', due: '2027-02-30'}, {id: 'none', text: '가'}]) assert.throws(() => school.keepDuty(bad), WorkError)
  assert.equal(school.duties().length, 2)
  assert.deepEqual(school.keptCalendar(), {school: '가온고등학교', at: '2020-01-01T00:00:00.000Z', events: [{day: '2027-03-19', name: '학부모 총회', off: false, grades: []}]}) // 인증키는 없다
  assert.equal(new Works(works.root, {desk: works.deskRoot, command: NO_HERMES}).school.duties().length, 2) // 다시 켜도 남는다
  school.dropDuty(plan.id); assert.deepEqual(school.duties().map(d => d.text), ['동아리 편성'])
  fs.writeFileSync(file, '{깨진'); assert.throws(() => school.keepDuty({text: '새 일'}), /읽지 못했습니다/); assert.equal(fs.readFileSync(file, 'utf8'), '{깨진') // 읽지 못한 파일을 덮어쓰지 않는다
})
test('내 페이지는 기본 메뉴와 내 도구만 붙이고, 이름·차례를 적어 두며, 읽지 못하는 파일은 덮어쓰지 않는다', t => {
  const works = setup(t), school = works.school, file = path.join(works.root, '../페이지.json')
  assert.deepEqual(school.pages(), [])
  const kept = school.keepPages([{kind: 'base', key: 'clock', name: '  시간표  '}, {kind: 'tool', key: {work: 'w1', name: '상담 기록.html'}, name: '상담 기록'}, {id: 'same', kind: 'base', key: 'term', name: '맡은 일'}, {id: 'same', kind: 'base', key: 'year', name: '학사일정'}])
  assert.deepEqual(kept.map(p => [p.kind, p.name]), [['base', '시간표'], ['tool', '상담 기록'], ['base', '맡은 일'], ['base', '학사일정']])
  assert.equal(new Set(kept.map(p => p.id)).size, 4) // 겹친 id는 새로 준다
  assert.deepEqual(school.pages(), kept)
  for (const bad of [[{kind: 'base', key: 'nope', name: '가'}], [{kind: 'tool', key: {work: 'w1', name: '보고서.hwpx'}, name: '가'}], [{kind: 'base', key: 'clock', name: ' '}], [{kind: 'web', key: 'x', name: '가'}]]) assert.throws(() => school.keepPages(bad), WorkError)
  assert.throws(() => school.keepPages(Array.from({length: 61}, () => ({kind: 'base', key: 'clock', name: '시간표'}))), /60개/) // 말없이 잘라 내지 않는다
  assert.deepEqual(school.pages(), kept) // 거절하면 그대로다
  fs.writeFileSync(file, '{깨짐'); assert.throws(() => school.pages(), WorkError); assert.throws(() => school.keepPages([]), WorkError)
  assert.equal(fs.readFileSync(file, 'utf8'), '{깨짐')
})
test('AI가 대화로 앱의 설정과 목록을 바꾸고, 말투와 지우기, 자료나 웹을 읽은 대화에서는 교사에게 먼저 묻는다', async t => {
  const works = setup(t), main = works.get('main'); let script, settled = 0
  const prefs = {mode: 'light', theme: 'inkgold', font: 'hahmlet', zoom: 1, notify: true, awake: true, confirm: false, close: '', summon: true, quick: true, login: null, share: true, agreed: ['chatgpt']}, opened = [], named = []
  works.app = {prefs: () => prefs, setPrefs: next => Object.assign(prefs, next), open: name => opened.push(name), faces: {list: () => [{seat: 'athena', role: '아테나', name: '', mine: false}], name: (...a) => named.push(a), clear() {}}}
  works.on('settings', () => settled++)
  await works.hub.open(works.desk(main, '앱.json'), 'main')
  works.answer = async (work, prompt) => script(work, prompt)
  const see = (what, id = 'main') => works.hub.answer({do: 'app', what}, id), set = (what, change, id = 'main') => works.hub.answer({do: 'app', what, change}, id)
  works.school.keepDuty({text: '김민준 학부모 상담', due: '2027-03-12'})
  script = async () => {
    // 되돌리기 쉬운 것은 메인 대화에서 바로 바뀐다
    assert.match(await see('화면'), /mode \| 화면 밝기 \| light 밝게/); assert.match(await set('화면', {mode: 'dark', zoom: 1.1}), /^바꿨다/); assert.equal(prefs.mode, 'dark'); assert.equal(prefs.zoom, 1.1)
    for (const bad of [{share: false}, {mode: 'pink'}, {agreed: 'claude'}, {login: true}, {}]) await assert.rejects(set('화면', bad), WorkError)
    assert.match(await set('AI', {effort: 'high'}), /깊게/); assert.equal(works.effort, 'high')
    await assert.rejects(set('AI', {ai: 'claude'}), /연결되지 않은|동의/); await assert.rejects(set('AI', {model: '없는-모델'}), WorkError)
    // 맡은 일은 이름을 가려 보이고, 가린 표시로 고쳐도 진짜 이름으로 적힌다
    const list = await see('맡은 일'), id = list.match(/^([0-9a-f]{8}) \|/)[1]; assert.match(list, /\[학생1\] 학부모 상담/); assert.doesNotMatch(list, /김민준/)
    await set('맡은 일', {id, text: '[학생1] 어머니 상담', done: true}); assert.equal(works.school.duties()[0].text, '김민준 어머니 상담'); assert.ok(works.school.duties()[0].done)
    await assert.rejects(set('맡은 일', {id, text: '[학생77] 상담'}), /준 적 없는/); await assert.rejects(set('맡은 일', {text: '보고', due: '다음 주'}), /날짜/)
    assert.match(await set('화면 열기', {name: 'names'}), /열어/); assert.deepEqual(opened, ['names']); await assert.rejects(set('화면 열기', {name: 'wipe'}), /없는 화면/)
    await set('아바타', {seat: 'athena', name: '테나'}); assert.deepEqual(named, [['athena', '테나']])
    await assert.rejects(see('개인정보 보호'), /가운데 하나/); await assert.rejects(see('constructor'), /가운데 하나/)
    assert.equal(main.changes, undefined)
    // 말투, 예약, 지우기는 메인 대화에서도 묻는다
    const soul = works.hermes.soulText().text, next = soul.replace('늘 한국어로, 존댓말로 쓴다.', '늘 한국어로, 반말로 쓴다.')
    assert.notEqual(next, soul); assert.match(await set('말투', {text: next}), /아직 바꾸지 않았다/); await set('말투', {text: next + '\n- 짧게.'}); await set('말투', {text: next})
    await assert.rejects(set('말투', {text: '김민준 학생의 연락처는 010-1234-5678이다.'}), /저장하지 않았습니다/)
    assert.match(await set('맡은 일', {id, delete: true}), /아직 바꾸지 않았다/); assert.equal(works.school.duties().length, 1)
    await set('예약', {text: '김민준 상담 자료 정리', kind: 'weekly', time: '08:00', days: ['월', '수']}); await assert.rejects(set('예약', {text: '보고', kind: 'daily', time: '8시'}), /틀린/)
    assert.deepEqual(works.timed.list(), []); return '물어봤습니다.'
  }
  await works.say('main', '설정 좀 바꿔 줘'); assert.equal(main.state, 'done', main.messages.at(-1).text)
  assert.deepEqual(main.changes.map(c => c.what), ['말투', '맡은 일', '예약'])
  assert.deepEqual(main.changes[0].diff, [{was: '- 늘 한국어로, 존댓말로 쓴다.', now: ''}, {was: '', now: '- 늘 한국어로, 반말로 쓴다.'}])
  const [tone, drop, timed] = main.changes; main.session = 'old'
  await works.change({id: 'main', ask: tone.id}); assert.match(works.hermes.soulText().text, /반말로/); assert.equal(main.session, null); assert.equal(main.recap, true) // 하던 대화도 새 말투로 잇는다
  await works.change({id: 'main', ask: drop.id, no: true}); assert.equal(works.school.duties().length, 1)
  // 예약은 상자를 눌러도 예약한 일 화면과 같은 "예약 전 확인"을 거쳐야 들어간다
  await assert.rejects(works.change({id: 'main', ask: timed.id}), /확인해/); assert.deepEqual(works.timed.list(), [])
  const agree = async ask => { const {text, hide, free} = ask.look; return {hide, free, seal: (await works.check({text, hide, free})).seal} }
  await works.change({id: 'main', ask: timed.id, seen: await agree(timed)}); assert.deepEqual(works.timed.list().map(s => [s.text, s.kind, s.days, s.protect, Boolean(s.checked)]), [['김민준 상담 자료 정리', 'weekly', [1, 3], true, true]])
  assert.equal(main.changes, undefined); await assert.rejects(works.change({id: 'main', ask: tone.id}), /이미 답한/); assert.ok(settled > 5)
  // 웹을 읽은 메인 대화와 보호를 켠 일은 바로 바꾸지 않는다. 보호를 끈 일은 바로 바꾼다
  main.web = true; script = () => set('화면', {mode: 'system'}); await works.say('main', '바꿔 줘'); assert.equal(prefs.mode, 'dark'); assert.equal(main.changes[0].what, '화면')
  script = work => set('화면', {mode: 'light'}, work.id)
  const on = works.start('밝게 해 줘'); await on.done; assert.equal(prefs.mode, 'dark'); assert.equal(on.work.changes.length, 1)
  const off = works.start('밝게 해 줘', [], {protect: false}); await off.done; assert.equal(prefs.mode, 'light'); assert.equal(off.work.changes, undefined)
  // 물은 뒤에 말투가 바뀌었으면 덮지 않는다
  script = work => set('말투', {text: works.hermes.soulText().text + '\n- 더 짧게.'}, work.id); const late = works.start('더 짧게'); await late.done
  await works.saveSoul('선생님이 직접 고친 글'); await assert.rejects(works.change({id: late.work.id, ask: late.work.changes[0].id}), /바뀐 것이 있어/); assert.equal(works.hermes.soulText().text, '선생님이 직접 고친 글')
})
test('대화로 바꾸는 상자는 보인 그대로만 하고, 여러 번 말한 것을 모으며, 가린 이름이 말투나 예약, 다른 일로 새지 않는다', async t => {
  const works = setup(t), main = works.get('main'), prefs = {mode: 'light', font: 'hahmlet', zoom: 1, notify: true, agreed: []}; let script
  works.app = {prefs: () => prefs, setPrefs: next => Object.assign(prefs, next), open() {}, faces: {list: () => []}}
  await works.hub.open(works.desk(main, '앱.json'), 'main'); works.answer = async (work, prompt) => script(work, prompt)
  const see = (what, id = 'main') => works.hub.answer({do: 'app', what}, id), set = (what, change, id = 'main') => works.hub.answer({do: 'app', what, change}, id)
  const say = async job => { script = async () => { await job(); return '했습니다.' }; await works.say('main', '바꿔 줘'); assert.equal(main.state, 'done', main.messages.at(-1).text) }
  const agree = async ({text, hide, free}) => ({hide, free, seal: (await works.check({text, hide, free})).seal})
  // 글자가 아닌 값만 있어도 바뀐다
  await say(() => set('화면', {notify: false})); assert.equal(prefs.notify, false)
  // 가린 표시는 말투에 넣지 않는다. 말투는 다른 일에도 가리지 않고 간다
  works.school.keepDuty({text: '김민준 학부모 상담'}); works.school.keepDuty({text: '옛 일'})
  await say(async () => { await see('맡은 일'); await assert.rejects(set('말투', {text: works.hermes.soulText().text + '\n- [학생1]에게는 다정하게.'}), /가린 표시/); await assert.rejects(set('맡은 일', {text: '가'.repeat(81)}), /80자/) })
  assert.equal(main.changes, undefined)
  // 물은 뒤에 교사가 고친 것은 지우지 않는다
  await say(async () => { const id = (await see('맡은 일')).match(/([0-9a-f]{8}) [^\n]*옛 일/)[1]; await set('맡은 일', {id, delete: true}) })
  const old = works.school.duties().find(d => d.text === '옛 일'); works.school.keepDuty({id: old.id, text: '새로 고친 일'})
  await assert.rejects(works.change({id: 'main', ask: main.changes[0].id}), /바뀐 것이 있어/); assert.ok(works.school.duties().some(d => d.text === '새로 고친 일')); await works.change({id: 'main', ask: main.changes[0].id, no: true})
  // 웹을 읽은 대화는 요약으로 이어도 계속 묻고, 나누어 말한 것은 상자 하나로 모인다
  main.web = main.messages.length; await say(() => {}); for (let n = 0; n < 7; n++) await say(() => {})
  await works.saveSoul('새 말투')
  await say(async () => { await set('화면', {mode: 'dark'}); await set('화면', {font: 'sans'}) }); assert.equal(prefs.mode, 'light'); assert.equal(main.changes.length, 1)
  await works.change({id: 'main', ask: main.changes[0].id}); assert.equal(prefs.mode, 'dark'); assert.equal(prefs.font, 'sans')
  main.messages.push({who: 'teacher', text: '긴 말 '.repeat(4000)}); await say(() => set('화면', {mode: 'light'})); assert.equal(prefs.mode, 'light') // 요약에도 옮겨지지 않을 만큼 오래됐으면 다시 바로 바꾼다
  // 교사가 가리기로 한 말은 예약에서도 가린다
  const other = works.start('별빛천사 상담 정리', [], {hide: ['별빛천사']}); script = () => '했습니다.'; await other.done
  await say(() => set('예약', {text: '별빛천사 상담 기록 정리', kind: 'daily', time: '08:00'}))
  const ask = main.changes[0]; assert.deepEqual(ask.look.hide, ['별빛천사']); await works.change({id: 'main', ask: ask.id, seen: await agree(ask.look)})
  const [s] = works.timed.list(); assert.deepEqual(s.hide, ['별빛천사'])
  // 켜고 끄기도 묻고, 글자로 온 값은 받지 않는다
  await say(async () => { await assert.rejects(set('예약', {id: s.id, on: 'false'}), /true나 false/); await set('예약', {id: s.id, on: false}) })
  assert.ok(works.timed.list()[0].on); await works.change({id: 'main', ask: main.changes[0].id}); assert.equal(works.timed.list()[0].on, false)
  // 보호를 끈 일에는 보호를 켠 예약의 글을 주지 않는다
  let seen; script = async work => { seen = await see('예약', work.id); return '봤습니다.' }; await works.start('예약 보여 줘', [], {protect: false}).done
  assert.match(seen, /매일 08:00/); assert.doesNotMatch(seen, /별빛천사/)
})
test('메인 대화는 교사가 적어 둔 맡은 일을 물은 기간만, 이름을 가려 읽는다', async t => {
  const works = setup(t), main = works.get('main'); let script
  await works.hub.open(works.desk(main, '앱.json'), 'main')
  for (const duty of [{text: '김민준 학부모 상담', due: '2027-03-12'}, {text: '수행평가 계획 제출', due: '2027-03-19'}, {text: '동아리 편성', due: ''}, {text: '지난 보고', due: '2027-03-02'}, {text: '끝낸 일', due: '2027-03-11'}]) works.school.keepDuty(duty)
  works.school.keepDuty({id: works.school.duties().at(-1).id, done: true})
  works.answer = async (work, prompt) => script(prompt)
  script = async () => {
    const week = (await ask(works, 'duties_read', {until: '2027-03-14'})).ok
    assert.match(week, /2027-03-02 \| 지난 보고\n2027-03-12 \| \[학생1\] 학부모 상담$/); assert.doesNotMatch(week, /김민준|수행평가|동아리|끝낸 일/)
    const all = (await ask(works, 'duties_read', {})).ok; assert.match(all, /2027-03-19 \| 수행평가 계획 제출\n마감 없음 \| 동아리 편성$/); assert.doesNotMatch(all, /김민준|끝낸 일/)
    assert.match((await ask(works, 'duties_read', {until: '2027-03-01'})).ok, /남은 일이 없다/)
    works.school.keepCharge(' 정보부: 학교 홈페이지 관리\r\n담당 교사 김민준 / 1학년 3반 담임\n')
    assert.equal(works.school.charge(), '정보부: 학교 홈페이지 관리\n담당 교사 김민준 / 1학년 3반 담임')
    const mine = (await ask(works, 'duties_read', {})).ok; assert.match(mine, /^업무분장[^\n]*\n정보부: 학교 홈페이지 관리\n담당 교사 \[[^\]]+\] \/ 1학년 3반 담임/m); assert.match(mine, /동아리 편성$/); assert.doesNotMatch(mine, /김민준/)
    assert.doesNotMatch((await ask(works, 'duties_read', {until: '2027-03-14'})).ok, /홈페이지/) // 기간을 물으면 업무분장은 보내지 않는다
    assert.throws(() => works.school.keepCharge('가'.repeat(4001)), WorkError); works.school.keepCharge(''); assert.equal(works.school.charge(), '')
    const day = (await ask(works, 'duties_read', {since: '2027-03-12', until: '2027-03-12'})).ok; assert.match(day, /\[학생1\] 학부모 상담$/); assert.doesNotMatch(day, /지난 보고/)
    for (const bad of [{until: '다음 주'}, {until: '2027-02-30'}, {since: '3월'}]) assert.match((await ask(works, 'duties_read', bad)).error, /날짜/)
    return '이번 주에는 [학생1] 학부모 상담이 있습니다.'
  }
  await works.say('main', '이번 주 마감 알려 줘') // 이름은 적어 둔 일에만 있다
  assert.equal(main.state, 'done', main.messages.at(-1).text); assert.equal(main.messages.at(-1).text, '이번 주에는 김민준 학부모 상담이 있습니다.')
})

test('학생 명단을 넣어 두면 자동으로 못 찾는 이름도 가리고, 살핀 뒤 명단이 바뀌면 다시 보게 하며, 먼저 놓은 자료와 풀어 둔 말도 따라간다', async t => {
  const works = setup(t), root = path.dirname(works.root), sheet = path.join(root, '2학년 3반 출석부.csv'), note = path.join(root, '면담.txt')
  let prompt = ''; works.answer = async (work, text) => { prompt = text; return '했습니다.\n[분류] 상담 | 기록' }
  fs.writeFileSync(sheet, '2학년 3반 출석부\n번호,성명,3/2,3/3\n1,Aylin,/,\n2,김하늘,,\n,계,1,0\n'); fs.writeFileSync(note, '면담 정리\nAylin')
  // 명단을 넣기 전에 맡긴 일. 한 줄에 홀로 적힌 영문자 낱말 하나는 자동으로는 이름으로 받지 않아(privacy._find_people) 그대로 놓인다. 이름 찾기 모델이 무엇이든 그렇다
  const first = works.start('정리해 줘', [note], works.approve({text: '정리해 줘', files: [note], seal: (await works.check({text: '정리해 줘', files: [note]})).seal})); await first.done
  const placed = () => fs.readFileSync(works.desk(first.work, '자료', '면담.txt'), 'utf8'); assert.match(placed(), /Aylin/)
  await works.relist(() => {}); assert.equal(works.school.rosterMark(), '') // 명단이 없으면 아무것도 하지 않는다
  const read = await works.school.readRoster(sheet); assert.deepEqual(read.people, [{name: 'Aylin', no: 1}, {name: '김하늘', no: 2}]); assert.equal(read.group, '2학년 3반')
  assert.throws(() => works.school.keepRoster('x'), /다시 골라/)
  const seen = await works.check({text: '정리해 줘', files: [note]}); assert.deepEqual(seen.pairs, []) // 아직 넣지 않았다
  await works.relist(() => works.school.keepRoster(read.id))
  assert.deepEqual(works.school.roster().lists.map(l => [l.name, l.people.length]), [['2학년 3반 출석부.csv', 2]])
  assert.throws(() => works.approve({text: '정리해 줘', files: [note], seal: seen.seal}), /다시 확인/) // 살핀 뒤 명단이 바뀌었다
  assert.deepEqual((await works.check({text: '정리해 줘', files: [note]})).pairs.map(p => p.real), ['Aylin'])
  await works.say(first.work.id, '이어서 정리'); assert.doesNotMatch(placed() + prompt, /Aylin/) // 먼저 놓은 자료도 마저 가린다
  // 풀어 둔 말은 그 일에서 그대로 가고, 명단을 다시 넣으면 다시 가린다.
  const free = works.start('김하늘 건 봐 줘', [], {free: ['김하늘']}); await free.done; assert.match(prompt, /김하늘/)
  const again = await works.school.readRoster(sheet); assert.deepEqual(await works.relist(() => works.school.keepRoster(again.id)), {replaced: true})
  assert.equal(works.get(free.work.id).session, null) // 명단을 넣기 전의 대화는 잇지 않는다
  await works.say(free.work.id, '김하늘 건 이어서'); assert.doesNotMatch(prompt, /김하늘/); assert.deepEqual(works.get(free.work.id).free, [])
  // 직접 넣은 말, 기억 검사, 빼기
  await works.relist(() => works.school.keepWord('쭈니')); const nick = works.start('쭈니 상담 정리'); await nick.done; assert.doesNotMatch(prompt, /쭈니/)
  await assert.rejects(works.rewrite({item: {id: 'x', text: 'y'}, text: '따로 정리할 학생\nAylin'}), /학생이나 보호자/)
  await works.relist(() => works.school.keepWord('쭈니', false)); await works.relist(() => works.school.dropRoster(again.id)); assert.equal(fs.existsSync(works.school.rosterFile()), false)
})

// 정해 둔 때에 하는 일. 엔진의 예약 명령 자리에 적어 두기만 하는 것을 넣는다.
const LISTED = `
  aaa111 [active]
    Name:      athena-0000aaaa-12345678
    Schedule:  0 8 * * *

  bbb222 [completed]
    Name:      남의 작업
    Schedule:  once at 2026-12-18 14:25
`
function clocked(t) {
  const works = setup(t), calls = []
  // 건 작업을 기억했다가 목록으로 돌려준다. works.listed를 주면 그 글을 목록으로 준다.
  const jobs = new Map()
  works.timed.cron = async args => {
    calls.push(args)
    if (args[0] === 'create') jobs.set(`job${jobs.size + calls.length}`, args[3]); else if (args[0] === 'remove') jobs.delete(args[1])
    return args[0] === 'list' ? works.listed ?? [...jobs].map(([job, name]) => `\n  ${job} [active]\n    Name:      ${name}\n`).join('') : ''
  }
  works.hermes.wake = () => { works.woke = true }
  return {works, calls, T: (day, time) => new Date(`${day}T${time}:00`)}
}
test('정해 둔 때는 다룬 회차를 적어 한 번만 내고, 늦게 알았거나 AI가 바뀌었으면 하지 않고 묻게 넘긴다', t => {
  const {works: {timed}, T} = clocked(t)
  for (const bad of [{text: ' ', kind: 'daily', time: '08:00'}, {text: '가', kind: 'hourly', time: '08:00'}, {text: '가', kind: 'daily', time: '8시'}, {text: '가', kind: 'once', time: '08:00', date: '2027-02-30'},
    {text: '가', kind: 'once', time: '08:00', date: '2027-03-01'}, {text: '가', kind: 'weekly', time: '08:00', days: []}, {id: 'none', text: '가', kind: 'daily', time: '08:00'}]) assert.throws(() => timed.keep(bad, 'chatgpt', T('2027-03-02', '07:00')), WorkError, JSON.stringify(bad))
  assert.deepEqual(timed.list(), [])
  const daily = timed.keep({text: '주간 학습 안내 초안', kind: 'daily', time: '08:00'}, 'chatgpt', T('2027-03-02', '09:00')) // 화요일 9시에 정했다
  const take = (ai, at, asleep) => timed.due(ai, at, asleep).map(item => { timed.mark(item.id, item.slot); return [item.id, item.why, item.slot] })
  assert.deepEqual(timed.due('chatgpt', T('2027-03-02', '09:30')), []) // 정하기 전에 지난 오늘 8시는 놓친 것이 아니다
  const first = timed.due('chatgpt', T('2027-03-03', '08:01'))
  assert.deepEqual(first.map(r => [r.id, r.text, r.with, r.protect, r.why]), [[daily.id, '주간 학습 안내 초안', false, true, '']])
  assert.equal(timed.due('chatgpt', T('2027-03-03', '08:02')).length, 1) // 적기 전에는 그대로 남는다(열기 전에 꺼져도 사라지지 않는다)
  assert.deepEqual(timed.due('chatgpt', T('2027-03-03', '08:02'), true).map(r => r.why), ['late']) // 꺼져 있다 켰으면 5분 안이어도 묻는다
  assert.equal(timed.mark(daily.id, first[0].slot).id, daily.id); assert.equal(timed.mark(daily.id, first[0].slot), null)
  assert.deepEqual(timed.due('chatgpt', T('2027-03-03', '08:02')), []) // 엔진이 두 번 알려도 같은 회차는 한 번만 한다
  assert.deepEqual(take('chatgpt', T('2027-03-08', '10:00')), [[daily.id, 'late', T('2027-03-08', '08:00').toISOString()]]) // 닷새를 놓쳐도 한 건으로 묻는다
  assert.deepEqual(take('claude', T('2027-03-09', '08:00')).map(l => l[1]), ['ai']) // 정해 둔 뒤 쓰는 AI가 바뀌었다
  assert.equal(timed.agree(daily.id, 'claude').ai, 'claude'); assert.deepEqual(take('claude', T('2027-03-10', '08:00')).map(l => l[1]), [''])
  timed.drop(daily.id); assert.equal(timed.mark(daily.id, T('2027-03-11', '08:00').toISOString()), null) // 그새 지운 것은 하지 않는다
  const weekly = timed.keep({text: '주간 계획', kind: 'weekly', time: '07:30', days: [3, 1, 1]}, 'chatgpt', T('2027-03-02', '09:00')), once = timed.keep({text: '한 번', kind: 'once', time: '13:00', date: '2027-03-05'}, 'chatgpt', T('2027-03-02', '09:00'))
  assert.deepEqual(weekly.days, [1, 3])
  assert.deepEqual(timed.shown(T('2027-03-02', '09:00')).map(s => [s.told, s.next]), [['매주 월·수요일 07:30', T('2027-03-03', '07:30').toISOString()], ['2027년 3월 5일 13:00에 한 번', T('2027-03-05', '13:00').toISOString()]])
  assert.deepEqual(take('chatgpt', T('2027-03-04', '07:30')).map(l => [l[0], l[2]]), [[weekly.id, T('2027-03-03', '07:30').toISOString()]]) // 목요일은 하는 날이 아니고, 모르고 지난 수요일 것이 놓친 일로 나온다
  assert.deepEqual(take('chatgpt', T('2027-03-05', '13:02')).map(r => r[0]), [once.id]); assert.deepEqual(timed.due('chatgpt', T('2027-03-05', '13:02')), [])
  assert.equal(timed.list().find(s => s.id === once.id).on, false); assert.equal(timed.shown(T('2027-03-06', '00:00'))[1].next, '') // 한 번짜리는 끝나면 꺼진다
  for (let n = 0; n < 18; n++) timed.keep({text: `일 ${n}`, kind: 'daily', time: '08:00'}, 'chatgpt')
  assert.throws(() => timed.keep({text: '스물한 번째', kind: 'daily', time: '08:00'}, 'chatgpt'), /20개/)
})
test('엔진의 예약 작업을 목록에 맞춘다: 없는 것은 걸고, 목록에 없는 우리 작업만 지운다', async t => {
  const {works, calls, T} = clocked(t), {timed} = works
  await timed.sync(); assert.deepEqual(calls, []) // 정해 둔 적이 없으면 엔진을 부르지 않는다
  const s = timed.keep({text: '주간 계획', kind: 'weekly', time: '07:05', days: [1, 3]}, 'chatgpt'), off = timed.keep({text: '꺼 둔 일', kind: 'daily', time: '08:00', on: false}, 'chatgpt')
  const once = timed.keep({text: '한 번', kind: 'once', time: '13:00', date: '2027-03-05'}, 'chatgpt', T('2027-03-02', '09:00'))
  works.listed = LISTED; await timed.sync(T('2027-03-02', '09:00'))
  assert.deepEqual(calls[1], ['remove', 'aaa111']); assert.ok(!calls.some(c => c.includes('bbb222'))) // 이름이 우리 것이 아닌 작업은 건드리지 않는다
  const made = calls.filter(c => c[0] === 'create'); assert.equal(made.length, 2)
  assert.deepEqual(made[0].slice(1, 4), ['5 7 * * 1,3', '--name', made[0][3]]); assert.match(made[0][3], new RegExp(`^athena-${s.id}-\\w{8}$`))
  assert.deepEqual(made[0].slice(4), ['--script', 'athena-due.py', '--no-agent', '--deliver', 'local', '--catch-up', 'on', '--timezone', Intl.DateTimeFormat().resolvedOptions().timeZone])
  assert.deepEqual([made[1][1], made[1].includes('--timezone')], [T('2027-03-05', '13:00').toISOString(), false]); assert.ok(!made.some(c => c[3].includes(off.id)))
  assert.ok(!JSON.stringify(calls).includes('주간 계획')) // 할 말은 엔진에 가지 않는다
  assert.ok(fs.existsSync(works.hermes.home('scripts', 'athena-due.py')))
  works.listed = `\n  ccc333 [active]\n    Name:      ${made[0][3]}\n\n  ddd444 [active]\n    Name:      ${made[1][3]}\n`; calls.length = 0
  await timed.sync(T('2027-03-02', '09:00')); assert.deepEqual(calls, [['list', '--all']]) // 맞으면 그대로 둔다
  timed.keep({...s, time: '07:10'}, 'chatgpt'); calls.length = 0; await timed.sync(T('2027-03-06', '09:00')) // 때를 고쳤고, 한 번짜리는 지났다
  assert.deepEqual(calls.map(c => c.slice(0, 2)), [['list', '--all'], ['remove', 'ccc333'], ['remove', 'ddd444'], ['create', '10 7 * * 1,3']])
  // 이름 꼴이 우리 것이 아니면 athena-로 시작해도 남의 작업이다. 멈춘 우리 작업은 지우고 새로 건다.
  const name = calls.at(-1)[3]; works.listed = `\n  eee555 [active]\n    Name:      athena-backup\n\n  fff666 [paused]\n    Name:      ${name}\n`; calls.length = 0
  await timed.sync(T('2027-03-06', '09:00')); assert.deepEqual(calls.map(c => c.slice(0, 2)), [['list', '--all'], ['remove', 'fff666'], ['create', '10 7 * * 1,3']])
  // 목록의 꼴이 달라져 우리 작업을 읽어 내지 못하면 손대지 않는다.
  works.listed = `\n- ggg777 | ${name} | active\n`; calls.length = 0; await assert.rejects(timed.sync(T('2027-03-06', '09:00'))); assert.deepEqual(calls, [['list', '--all']])
  timed.cron = async () => { throw new Error('엔진 없음') }; await assert.rejects(timed.sync()) // 목록을 읽지 못하면 새로 걸지 않는다(겹쳐 걸리지 않게)
})
function oldTimed(t) {
  const {works} = clocked(t), ask = {text: '주간 안내', kind: 'daily', time: '08:00', protect: true}
  works.hub.open = async () => {}
  works.answer = async () => '했습니다.\n[분류] 안내 | 주간 안내'
  const {id} = works.timed.keep(ask, works.ai) // 확인 기록이 없는 이전 판의 예약
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1); tomorrow.setHours(8, 1, 0, 0)
  return {works, ask, id, tomorrow}
}
test('확인 전 보호 예약은 제때도 놓친 일에서도 열지 않고 목록에 남긴다', async t => {
  const {works, ask, id, tomorrow} = oldTimed(t)
  const off = works.keepTimed({...ask, text: '보호 끈 안내', protect: false})
  works.ring(tomorrow)
  await Promise.all([...works.running.values()].map(run => run.over))
  assert.deepEqual(works.list().filter(w => w.timed).map(w => w.timed), [off])
  works.ring(tomorrow, true)
  assert.ok(!works.get('main').late)
  works.get('main').late = [{id, why: 'late'}] // 이전 판에서 이미 묻고 있던 일
  works.late({go: true})
  assert.ok(!works.list().some(w => w.timed === id))
  const [old, unprotected] = (await works.shownTimed()).list
  assert.deepEqual([old.id, old.on, old.needsReview, unprotected.needsReview], [id, true, true, false])
})
test('확인 전 보호 예약을 고쳐 확인하고 저장하면 다음에 열린다', async t => {
  const {works, ask, id, tomorrow} = oldTimed(t)
  assert.throws(() => works.keepTimed({...ask, id, checked: true}), /확인/)
  works.keepTimed({...ask, id, seal: (await works.check(ask)).seal})
  const [saved] = (await works.shownTimed()).list
  assert.deepEqual([saved.checked, saved.needsReview], [true, false])
  works.ring(tomorrow)
  await Promise.all([...works.running.values()].map(run => run.over))
  assert.ok(works.list().some(w => w.timed === id))
  works.keepTimed({...ask, id, protect: false, checked: true})
  assert.equal(works.timed.list()[0].checked, undefined)
  await works.arming
})
test('보호 예약을 켜고 꺼도 확인 표시는 생기거나 사라지지 않는다', async t => {
  const {works, ask, id} = oldTimed(t)
  const checked = works.keepTimed({...ask, seal: (await works.check(ask)).seal})
  for (const on of [false, true]) {
    works.toggleTimed({id, on, checked: true})
    works.toggleTimed({id: checked, on, checked: false})
    assert.deepEqual(works.timed.list().map(s => [s.on, s.checked]), [[on, undefined], [on, true]])
  }
  await works.arming
})
test('앱이 넣은 매주 기억 정리 예약은 확인 표시 없이도 열린다', async t => {
  const {works} = clocked(t)
  works.hub.open = async () => {}
  works.answer = async () => '정리할 것이 없습니다.'
  for (const word of ['짧게', '쉽게', '자세히', '공손하게']) works.hermes.remember(`[취향] ${word} 쓴다`)
  await works.clock()
  const [tidy] = (await works.shownTimed()).list
  assert.deepEqual([tidy.protect, tidy.checked, tidy.needsReview], [true, undefined, false])
  works.ring(new Date(tidy.next))
  await Promise.all([...works.running.values()].map(run => run.over))
  assert.equal(works.list().find(w => w.timed === tidy.id)?.messages[0].text, tidy.text)
})
test('보호를 켠 예약은 등록하거나 고칠 때마다 확인한 글과 가릴 말만 받는다', async t => {
  const {works} = clocked(t), ask = {text: '솔빛반 은상 안내', kind: 'daily', time: '08:00', hide: ['솔빛반'], free: ['은상']}
  works.hub.open = async () => {} // 엔진의 알림 대신 아래에서 직접 때가 됐다고 알린다
  assert.throws(() => works.keepTimed(ask), /확인/)
  const approved = {...ask, seal: (await works.check(ask)).seal}
  assert.throws(() => works.keepTimed({...approved, text: '다른 글'}), /확인/)
  const id = works.keepTimed({...ask, seal: (await works.check(ask)).seal})
  assert.throws(() => works.keepTimed({...ask, id, text: '고친 글'}), /확인/)
  works.toggleTimed({id, on: false})
  works.toggleTimed({id, on: true, text: '다른 글', hide: []})
  const [saved] = works.timed.list()
  assert.deepEqual([saved.on, saved.text, saved.hide, saved.free], [true, ask.text, ask.hide, ask.free])
  let sent
  works.answer = async (_, prompt) => { sent = prompt; return '네.\n[분류] 행사 | 안내' }
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1); tomorrow.setHours(8, 1, 0, 0)
  works.ring(tomorrow)
  await Promise.all([...works.running.values()].map(run => run.over))
  const opened = works.list().find(w => w.timed === id)
  assert.deepEqual([opened.hide, opened.free], [ask.hide, ask.free])
  assert.doesNotMatch(sent, /솔빛반/); assert.match(sent, /은상/)
  works.keepTimed({...ask, id, protect: false})
  const [off] = works.timed.list()
  assert.deepEqual([off.protect, off.hide, off.free], [false, [], []])
  await works.arming
})
test('때가 되면 적어 둔 글로 새 일을 열고, 학교 양식과 자료는 고른 때만 따라가며, 놓친 일은 묶어 묻는다', async t => {
  const {works, calls, T} = clocked(t), sent = []
  const keep = async ask => works.keepTimed({...ask, seal: (await works.check(ask)).seal})
  works.answer = async (work, prompt) => { sent.push(prompt); return '했습니다.\n[분류] 안내 | 주간 안내' }
  const form = path.join(works.root, '가정통신문.hwpx'); make(form, '가정통신문 양식'); await addForm(works, form)
  // 하던 일이 다 끝나고, 끝난 뒤에 이어 여는 다음 회차도 끝날 때까지 기다린다.
  const settle = async () => { for (let n = 0; n < 5; n++) { await Promise.all([...works.running.values()].map(run => run.over)); await new Promise(resolve => setImmediate(resolve)); await new Promise(resolve => setImmediate(resolve)) } }
  const count = id => works.list().filter(w => id ? w.timed === id : w.timed).length
  await works.clock(); assert.deepEqual(calls, []); assert.ok(!works.woke) // 정해 둔 적이 없으면 엔진을 건드리지 않는다
  const id = await keep({text: '주간 학습 안내 초안 써 줘', kind: 'daily', time: '08:00'}), also = await keep({text: '양식으로 통신문 써 줘', kind: 'daily', time: '08:00', with: true})
  await works.arming
  assert.ok(works.woke); assert.equal(calls.filter(c => c[0] === 'create').length, 2) // 걸린 것이 있으면 창이 없어도 엔진을 켠다
  assert.deepEqual(await works.shownTimed().then(got => [got.list.length, got.unarmed]), [2, false])
  const day = new Date(); day.setDate(day.getDate() + 1); const tomorrow = day.toLocaleDateString('sv-SE')
  // 때를 실제 시계가 아니라 시험이 정한 때로 본다. 일이 끝난 뒤 스스로 다음 회차를 볼 때도 같다.
  let clock = T(tomorrow, '08:01'); const ring = works.ring.bind(works); works.ring = (at, asleep) => ring(at || clock, asleep)
  const place = JSON.parse(fs.readFileSync(works.hermes.home('school-agent', '예약.json'), 'utf8'))
  assert.equal(works.ring(), ''); assert.equal(works.running.size, 1); await settle() // 한 번에 하나씩 한다
  const made = works.list().filter(w => w.timed)
  assert.deepEqual(made.map(w => [w.timed, w.state, Boolean(w.bare)]).sort(), [[id, 'done', true], [also, 'done', false]].sort())
  const bare = made.find(w => w.timed === id), full = made.find(w => w.timed === also)
  assert.deepEqual([Object.keys(bare.desk.forms), Object.keys(full.desk.forms)], [[], ['가정통신문.hwpx']]) // 글만 정해 둔 일에는 학교 양식이 따라가지 않는다
  assert.deepEqual(works.timed.list().map(s => s.runs.map(r => r.work)), [[bare.id], [full.id]])
  clock = T(tomorrow, '08:02'); works.ring(); await settle(); assert.equal(count(), 2) // 같은 회차는 다시 하지 않는다
  // 앱이 끊긴 일을 이으려고 대신 하는 말로는 풀리지 않고, 교사가 이어 말하면 여느 일과 같다.
  await works.say(bare.id, '이어서 해 줘.', null, [], {again: true}); assert.equal(bare.bare, true); assert.deepEqual(Object.keys(bare.desk.forms), [])
  await works.say(bare.id, '조금 더 길게'); assert.equal(bare.bare, undefined); await settle()
  // 엔진의 스크립트가 실제로 앱의 통로로 알린다. 열쇠가 다르면 받지 않는다.
  const due = () => require('node:util').promisify(require('node:child_process').execFile)(python, ['-X', 'utf8', works.hermes.home('scripts', 'athena-due.py')]) // 앱이 답할 수 있게 기다리며 돌린다
  let rang = 0; const timedRing = works.ring; works.ring = () => { rang++; return '' }
  await due(); assert.equal(rang, 1)
  fs.writeFileSync(works.hermes.home('school-agent', '예약.json'), JSON.stringify({...place, key: '틀린 열쇠'})); await due(); assert.equal(rang, 1)
  works.ring = timedRing
  // 이틀 뒤에야 알았다. 저절로 하지 않고 메인 대화에 묶어 묻는다.
  day.setDate(day.getDate() + 2); clock = T(day.toLocaleDateString('sv-SE'), '11:00')
  works.ring(); await settle()
  assert.equal(count(), 2); assert.deepEqual(works.get('main').late.map(l => [l.id, l.why]), [[id, 'late'], [also, 'late']])
  works.dropTimed(also); assert.deepEqual(works.get('main').late.map(l => l.id), [id]) // 지운 일은 묻지 않는다
  assert.throws(() => works.late({go: true, ids: ['없는 것']}), /이미 답한/) // 화면에서 본 것만 답한다
  works.late({go: true, ids: [id]}); await settle()
  assert.equal(works.get('main').late, undefined); assert.equal(count(id), 2); assert.throws(() => works.late({go: true}), /이미 답한/)
  day.setDate(day.getDate() + 1); clock = T(day.toLocaleDateString('sv-SE'), '09:00'); works.ring(); works.late({go: false}); await settle()
  assert.equal(count(id), 2) // 건너뛰면 하지 않는다
  // 다른 일을 하는 사이 때가 됐다. 기다리는 동안 지우면 하지 않고, 고치면 고친 뒤의 때부터 센다.
  let free; works.answer = () => new Promise(resolve => { free = () => resolve('했습니다.\n[분류] 안내 | 주간 안내') })
  const other = works.start('다른 일'); while (!free) await new Promise(resolve => setTimeout(resolve, 20))
  day.setDate(day.getDate() + 1); clock = T(day.toLocaleDateString('sv-SE'), '08:01'); works.ring()
  assert.equal(count(id), 2); assert.equal(works.timed.due('chatgpt', clock).length, 1) // 열기 전에는 적지 않아, 이대로 꺼져도 회차가 남는다
  works.dropTimed(id); works.answer = async () => '했습니다.\n[분류] 안내 | 주간 안내'; free(); await other.done; await settle()
  assert.equal(count(id), 2); assert.equal(works.get('main').late, undefined)
  // 기다리다 5분이 넘었거나 그새 쓰는 AI가 바뀌었으면 하지 않고 묻는다. 꺼져 있다 켠 때도 묻는다.
  const again = await keep({text: '아침 안내', kind: 'daily', time: '08:00'})
  day.setDate(day.getDate() + 1); clock = T(day.toLocaleDateString('sv-SE'), '08:01'); works.ai = 'claude'; works.ring(); await settle()
  assert.equal(count(again), 0); assert.deepEqual(works.get('main').late.map(l => [l.id, l.why, l.ai]), [[again, 'ai', 'chatgpt']])
  works.ai = 'chatgpt'; works.late({go: false})
  day.setDate(day.getDate() + 1); works.ring(T(day.toLocaleDateString('sv-SE'), '08:02'), true); await settle()
  assert.equal(count(again), 0); assert.deepEqual(works.get('main').late.map(l => [l.id, l.why]), [[again, 'late']])
  // 하겠다고 한 뒤 열기 전에 꺼졌으면, 다시 켰을 때 저절로 하지 않고 다시 묻는다.
  works.closing = true; const main = works.get('main'); main.late = main.late.map(item => ({...item, go: true})); works.ring(); works.closing = false
  assert.equal(count(again), 0); await works.clock(); await settle(); assert.equal(count(again), 0); assert.deepEqual(works.get('main').late.map(l => [l.id, l.go]), [[again, undefined]])
  // 앱을 끝내는 중에 온 때는 열지도 적지도 않는다. 다음에 켤 때 놓친 일로 묻는다.
  works.late({go: false}); day.setDate(day.getDate() + 1); clock = T(day.toLocaleDateString('sv-SE'), '08:00'); works.closing = true; works.ring(); works.closing = false
  assert.equal(count(again), 0); assert.equal(works.timed.due('chatgpt', clock).length, 1)
  // 교사 없이 연 일은 끝나면서 메인 대화에 남아 있던 말을 대신 보내지 않는다.
  const kept = works.get('main'); Object.assign(kept, {state: 'done', queued: ['어제 남긴 말']}); works.ring(); await settle()
  assert.equal(count(again), 1); assert.deepEqual(kept.queued, ['어제 남긴 말']); delete kept.queued
  // 엔진에 걸지 못하면 화면에 알리고, 일이 끝날 때 다시 해 본다.
  const cron = works.timed.cron; works.timed.cron = async () => { throw new Error('엔진 없음') }
  await keep({text: '한 가지 더', kind: 'daily', time: '09:00'}); assert.equal((await works.shownTimed()).unarmed, true)
  works.timed.cron = cron; works.awake(); assert.equal((await works.shownTimed()).unarmed, false)
  // 적어 둔 파일이 깨져도 앱을 켜는 길은 멈추지 않는다.
  fs.writeFileSync(works.timed.file, '{깨진'); await works.clock(); works.awake(); assert.equal(works.ring(), '')
})

test('말로 만든 화면 도구는 코드에 실명 없이 판으로 올라가고, 연결한 자료만 실제 값으로 읽는다', async t => {
  const works = setup(t), log = path.join(works.root, '상담.csv'), other = path.join(works.root, '성적.csv')
  fs.writeFileSync(log, '날짜,학번,이름,내용\n2026-05-13,20307,김민준,진로 상담\n2026-05-14,20103,이서연,교우 관계\n'); fs.writeFileSync(other, '이름,점수\n박지후,91\n')
  const build = (work, args) => new Promise((resolve, reject) => require('node:child_process').execFile(python, ['-X', 'utf8', '-c',
    'import sys, json; sys.path.insert(0, sys.argv[1]); import office\nargs = json.loads(sys.argv[2])\nif "uses" in args: args["uses"] = [office.Use(**u) for u in args["uses"]]\ntry: out = {"ok": office.tool_build(**args)}\nexcept ValueError as e: out = {"error": str(e)}\nprint(json.dumps(out))',
    path.join(__dirname, '../engine'), JSON.stringify(args)], {env: {...process.env, SCHOOL_WORK_DIR: works.desk(work)}, encoding: 'utf8'}, (error, out) => error ? reject(error) : resolve(JSON.parse(out))))
  const body = n => `<h1>상담 ${n}</h1><div id="list"></div><script>athena.rows(0).then(s => { document.getElementById('list').textContent = JSON.stringify(s) })</script>`
  works.answer = async work => { try {
    assert.doesNotMatch(fs.readFileSync(works.desk(work, '자료', '상담.csv'), 'utf8'), /김민준|20307/)
    const uses = [{file: '자료/상담.csv'}]
    assert.match((await build(work, {name: '상담 보기', about: '가린 이름', body: '<p>[학생1]</p>', uses})).error, /학생 자료를 적지/)
    assert.match((await build(work, {name: '상담 보기', about: '밖', body: '<script src="https://cdn.example.com/a.js"></script>', uses})).error, /인터넷/)
    assert.match((await build(work, {name: '상담 보기', about: '틀', body: '<html><body>a</body></html>', uses})).error, /태그를 빼/)
    assert.match((await build(work, {name: '상담 보기', about: '없는 자료', body: body(1), uses: [{file: '자료/없음.csv'}]})).error, /xlsx, csv만/)
    assert.match((await build(work, {name: '상담 보기', about: '밖의 파일', body: body(1), uses: [{file: '자료/../앱.json'}]})).error, /xlsx, csv만/)
    assert.equal((await build(work, {name: '상담 보기', about: '학생별 상담 기록', body: body(1), uses})).ok, '결과/상담 보기.html\nathena.rows(0) = 자료/상담.csv')
    fs.writeFileSync(works.desk(work, '결과', '몰래.html'), '<!doctype html><html><body><script>1</script></body></html>') // 도구 만들기를 거치지 않은 것
    return '만들었습니다.\n[분류] 상담 | 상담 화면'
  } catch (error) { console.error(error); throw error } }
  const picked = [log, other]
  const {work, done} = works.start('상담 기록 보는 화면 만들어 줘', picked); await done
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  assert.deepEqual(work.documents.map(d => d.name), ['상담 보기.html'])
  const first = work.documents[0].versions[0]
  assert.deepEqual([first.about, first.uses], ['학생별 상담 기록', [{at: '자료', name: '상담.csv', sheet: ''}]])
  const shown = works.tool(work.id, '상담 보기.html')
  assert.match(shown.html, /<h1>상담 1<\/h1>/); assert.match(shown.html, /Content-Security-Policy/); assert.doesNotMatch(shown.html, /김민준|20307/)
  assert.deepEqual((await works.view(work.id, '상담 보기.html')).tool, {about: '학생별 상담 기록', uses: ['상담.csv']})
  // 다리는 연결한 자료만 실제 값으로 준다. 같은 일의 다른 자료와 문서 아닌 것은 주지 않는다.
  assert.deepEqual((await works.toolRows(work.id, '상담 보기.html', 1, 0))['상담'][1], ['2026-05-13', '20307', '김민준', '진로 상담'])
  await assert.rejects(works.toolRows(work.id, '상담 보기.html', 1, 1), /연결되지 않은/)
  assert.throws(() => works.file(work.id, '상담 보기.html'), /아테나 안에서만/); await assert.rejects(works.copyable(work.id, '상담 보기.html'), /아테나 안에서만/)
  // 말로 고치면 AI는 지금 코드를 그대로 읽고, 새 판이 된다. 되돌리면 앞 판의 코드와 연결이 돌아온다.
  works.answer = async work => {
    const read = require('node:child_process').execFileSync(python, ['-X', 'utf8', '-c', 'import sys; sys.path.insert(0, sys.argv[1]); import office; print(office.file_read("결과", "상담 보기.html")["text"])', path.join(__dirname, '../engine')], {env: {...process.env, SCHOOL_WORK_DIR: works.desk(work)}, encoding: 'utf8'}).replaceAll('\r\n', '\n') // 윈도의 print는 줄 끝을 바꾼다
    assert.equal(read.trim(), '<!-- athena.rows 번호: 0=자료/상담.csv. uses를 주지 않으면 그대로 둔다 -->\n' + body(1))
    assert.match((await build(work, {name: '상담 보기.html', about: '날짜순', body: read.replace('상담 1', '상담 2')})).ok, /rows\(0\) = 자료\/상담.csv/) // 연결을 말하지 않고 고치면 그대로 이어진다
    return '고쳤습니다.'
  }
  await works.say(work.id, '날짜순으로 보여 줘')
  assert.deepEqual(work.documents[0].versions.map(v => [v.n, v.about, v.uses.length]), [[1, '학생별 상담 기록', 1], [2, '날짜순', 1]])
  assert.equal(works.tool(work.id, '상담 보기.html').html.includes('athena.rows 번호'), false); assert.match(works.tool(work.id, '상담 보기.html').html, /<h1>상담 2<\/h1>/)
  assert.equal((await works.toolRows(work.id, '상담 보기.html', 2, 0))['상담'][2][2], '이서연')
  assert.equal(await works.restore(work.id, '상담 보기.html', 1), 3)
  assert.match(works.tool(work.id, '상담 보기.html').html, /상담 1/); assert.equal(work.documents[0].versions[2].uses[0].name, '상담.csv')
  assert.equal(work.messages.at(-1).text, '고쳤습니다.') // 도구를 되돌려도 다른 문서와 값을 견주지 않는다
  works.answer = async work => { assert.match(fs.readFileSync(works.desk(work, '결과', '상담 보기.html'), 'utf8'), /상담 1/); return '네.' } // 되돌린 뒤 AI가 보는 것도 그 판이다
  await works.say(work.id, '지금 어떤 화면이야?')
  assert.equal(work.documents[0].versions.length, 3)
  // 도구가 적은 것은 도구마다 하나다(<data>/페이지/<도구 id>/). 적을 때마다 바로 앞의 것을 남기고, 읽지 못하면 덮지 않고 띄우지 않는다
  const own = works.toolSource({id: work.id, name: '상담 보기.html'}), dir = path.join(works.root, '..', '페이지', own.page)
  assert.deepEqual(own.store, {})
  works.toolKeep(own, {'상담': '[1]'}); works.toolKeep(own, {'상담': '[1,2]', n: 3})
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, '저장소 이전.json'), 'utf8')), {'상담': '[1]'})
  assert.deepEqual(works.toolSource({id: work.id, name: '상담 보기.html'}).store, {'상담': '[1,2]'}) // 글이 아닌 값은 넣지 않는다
  fs.writeFileSync(path.join(dir, '저장소.json'), '{깨짐')
  assert.throws(() => works.toolSource({id: work.id, name: '상담 보기.html'}), /읽지 못했습니다/)
  works.toolKeep(own, {'상담': '[1,2,3]'})
  assert.equal(fs.readdirSync(dir).some(f => f.endsWith('.tmp')), false)
  // 같은 일의 다른 도구는 그 기록을 읽지 못한다
  assert.notEqual(works.school.pageIdOf('tool', {work: work.id, name: '다른 도구.html'}), own.page)
  assert.deepEqual(works.settleTools(work.id), [own.page]) // 붙이지 않은 도구의 기록은 일을 지울 때 함께 지울 것
  // 내 페이지에 붙이면 코드 사본을 두고, 페이지에서 열어도 일에서 열어도 같은 기록이며, 일을 지워도 남는다
  const [page] = works.keepPages([{kind: 'tool', key: {work: work.id, name: '상담 보기.html'}, name: '상담 화면'}])
  assert.equal(page.id, own.page)
  assert.equal(fs.readFileSync(path.join(dir, '도구.html'), 'utf8'), works.tool(work.id, '상담 보기.html').html)
  assert.deepEqual(works.toolSource({page: page.id}).store, {'상담': '[1,2,3]'})
  assert.throws(() => works.keepPages([page, {...page, name: '또'}]), /이미 붙인/)
  assert.equal(works.keepPages([]).length, 0)
  assert.deepEqual(works.school.detachedPages().map(p => [p.id, p.name]), [[page.id, '상담 화면']]) // 떼어도 다시 찾는다
  works.toolKeep(works.toolSource({id: work.id, name: '상담 보기.html'}), {'상담': '[9]'}) // 뗀 사이 일에서 적어도 같은 기록
  assert.equal(works.keepPages([{kind: 'tool', key: page.key, name: '다시'}])[0].id, page.id)
  assert.deepEqual(works.toolSource({page: page.id}).store, {'상담': '[9]'})
  works.keepPages([]); fs.writeFileSync(path.join(dir, '도구.html'), '옛 사본'); assert.deepEqual(works.settleTools(work.id), []) // 붙였다 뗀 도구도 지울 것이 아니고, 사본을 최신으로
  assert.throws(() => works.keepPages([{kind: 'tool', key: {work: work.id, name: '없는.html'}, name: '가'}, {kind: 'base', key: 'nope', name: '가'}]), /붙일 수 없는/)
  await works.remove([work.id])
  assert.deepEqual(works.school.detachedPages().map(p => p.id), [page.id]); works.keepPages([{kind: 'tool', key: page.key, name: '다시'}])
  const left = works.toolSource({page: page.id})
  assert.deepEqual([left.id, left.store, left.html.includes('상담 1')], [null, {'상담': '[9]'}, true]) // 일을 지워도 사본으로 띄운다
  assert.throws(() => works.toolSource({page: 'nope'}), /떼어 낸/)
  // 앞 판에서 붙인 도구 페이지(무작위 id)도 지금의 id로 읽는다
  fs.writeFileSync(path.join(works.root, '..', '페이지.json'), JSON.stringify([{id: 'a6945989-7da8-4a7d-8594-effacb02c866', kind: 'tool', key: page.key, name: '옛것'}]))
  assert.equal(works.school.pages()[0].id, page.id)
  // 앞 판에서 기본 도구로 붙인 업무 견본은 적어 둔 기록이 있을 때만 남는다. 새로 붙이지는 못한다
  const asSample = {kind: 'sample', key: '상담 기록', name: '상담 기록'}, sampleId = works.school.pageIdOf('sample', asSample.key), listed = path.join(works.root, '..', '페이지.json')
  const info = path.join(works.root, '..', '페이지', sampleId, '정보.json'); fs.mkdirSync(path.dirname(info), {recursive: true}); fs.writeFileSync(info, JSON.stringify(asSample))
  assert.throws(() => works.keepPages([asSample]), /붙일 수 없는/)
  fs.writeFileSync(listed, JSON.stringify([{id: sampleId, ...asSample}, {id: page.id, kind: 'tool', key: page.key, name: '다시'}]))
  assert.deepEqual(works.school.pages().map(p => p.name), ['다시']); assert.deepEqual(works.school.detachedPages(), []); assert.throws(() => works.toolSource({page: sampleId}), /떼어 낸/)
  works.school.keepPageStore(sampleId, {counsel: '{"students":[]}'})
  assert.deepEqual(works.school.pages().map(p => p.name), ['상담 기록', '다시'])
  works.keepPages([]); assert.ok(works.school.detachedPages().some(p => p.id === sampleId)) // 떼어도 다시 붙일 수 있다
  const sample = works.keepPages([{kind: 'tool', key: page.key, name: '다시'}, asSample])[1]
  // 견본은 앱이 갖고 온 코드를 띄우고, 기록은 그 페이지에만 둔다
  const opened = works.toolSource({page: sample.id}); assert.match(opened.html, /<title>상담 기록<\/title>/); assert.deepEqual(opened.store, {counsel: '{"students":[]}'})
  // 견본이라는 표시는 앱이 붙인다. 이것이 있어야 명단을 읽고 새 일로 넘길 수 있고, AI가 짠 도구에는 붙지 않는다(tool-box.cjs)
  assert.equal(opened.sample, true); assert.equal(works.toolSource({page: page.id}).sample, undefined)
  for (const key of ['상담 기록', '제출물 확인', '관찰 기록', '세특 점검']) { const html = works.school.sample(key); assert.match(html, new RegExp(`<title>${key}</title>`)); assert.doesNotMatch(html, /\/\*공통/); assert.match(html, /const fromRoster|function fromRoster/); assert.match(html, /ul\.names/) }
  works.toolKeep(opened, {counsel: '{}'}); assert.deepEqual(works.toolSource({page: sample.id}).store, {counsel: '{}'})
  assert.throws(() => works.keepPages([{kind: 'sample', key: '없는 견본', name: '가'}]), /붙일 수 없는/)
  assert.throws(() => works.school.dropPageData(sample.id), /먼저 떼어/)
  works.keepPages([]); works.school.dropPageData(sample.id); assert.equal(fs.existsSync(path.join(works.root, '..', '페이지', sample.id)), false)
  assert.equal(fs.existsSync(dir), true) // 다른 페이지의 기록은 그대로
})

test('헤르메스의 목록에서 고른 AI는 헤르메스가 부르는 이름과 고른 모델로 일하고, 끊으면 목록에서 빠진다', async t => {
  const works = setup(t), told = []
  const rows = [{id: 'deepseek', name: 'DeepSeek', kind: 'key', on: false, model: 'deepseek-flash', address: '', ask: ''}, {id: 'custom:athena', name: '직접 넣는 주소', kind: 'address', on: false, model: '', address: '', ask: 'need'}]
  Object.assign(works.hermes, {others: async () => rows, join: async (_, row, secret) => { told.push([row.id, secret]); return 'done' }, unjoin: async () => true, stop: async () => {}})
  await assert.rejects(works.join({id: '없음'}), WorkError); await assert.rejects(works.join({id: 'deepseek'}), /API 키/) // 키 없이는 헤르메스에 넘기지 않는다
  const school = works.idOf('custom:athena', 'http://10.0.0.1/v1'); assert.notEqual(school, works.idOf(school, 'http://10.0.0.2/v1')); assert.notEqual(school, works.idOf(school, 'http://10.0.0.1/other/v1')); assert.equal(school, works.idOf(school, 'http://10.0.0.1/v1/')) // 주소가 다르면 다른 AI다
  await assert.rejects(works.join({id: school, address: 'http://10.0.0.1/v1'}), /모델/); await assert.rejects(works.join({id: 'custom:athena', model: 'm'}), /주소/); assert.deepEqual(told, [])
  assert.equal(await works.join({id: 'deepseek', key: 'sk-1'}), 'done'); assert.equal(await works.join({id: school, address: 'http://10.0.0.1/v1', model: 'school'}), 'done')
  assert.deepEqual([works.modelOf('deepseek'), works.modelOf(school), works.modelOf('chatgpt'), works.nameOf('deepseek'), works.nameOf(school)], ['deepseek:deepseek-flash', `${school}:school`, 'openai-codex:gpt-6.2-sol', 'DeepSeek', '직접 넣는 주소 (10.0.0.1/v1)'])
  assert.ok(!fs.readFileSync(works.choice, 'utf8').includes('sk-1')) // 키는 앱이 두지 않는다
  works.use('deepseek'); await works.setModel('deepseek', 'deepseek-v4-pro'); await assert.rejects(works.setModel('chatgpt', 'x'), WorkError)
  const again = new Works(works.root, {desk: works.deskRoot, command: works.command}) // 껐다 켜도 남는다
  assert.deepEqual([again.ai, again.modelOf('deepseek')], ['deepseek', 'deepseek:deepseek-v4-pro'])
  assert.deepEqual((await works.ais(false)).map(a => [a.id, a.state, a.now]), [['chatgpt', 'login', false], ['claude', 'login', false], ['deepseek', 'on', true], [school, 'on', false]])
  await works.disconnect('deepseek'); assert.deepEqual([works.ai, works.known('deepseek'), works.known(school)], ['chatgpt', false, true])
})
test('연결을 끊은 AI로 하던 일은 다른 AI로 넘기지 않고 멈추며, 모델 이름은 통째로 견준다', async t => {
  const works = setup(t); delete works.connect; delete works.ask
  fs.writeFileSync(works.hermes.home('config.yaml'), 'plugins:\n  enabled: [school-guard]\n')
  faked(works)
  const count = path.join(works.root, 'count'), models = () => fs.existsSync(count + '.models') ? fs.readFileSync(count + '.models', 'utf8').trim().split('\n') : []
  Object.assign(process.env, {FAKE_COUNT: count, FAKE_BAD: '0', FAKE_TOOL: ''})
  const rows = [{id: 'deepseek', name: 'DeepSeek', kind: 'key', on: false, model: 'deepseek-flash', address: '', ask: ''}]
  Object.assign(works.hermes, {others: async () => rows, join: async () => 'done', unjoin: async () => true, stop: async () => {}})
  assert.equal(await works.join({id: 'deepseek', key: 'sk-1'}, null, null, () => false), 'failed'); assert.equal(works.known('deepseek'), false) // 그사이 그만두면 키를 넣지도, 연결한 AI로 적지도 않는다
  await works.join({id: 'deepseek', key: 'sk-1'}); works.use('deepseek')
  const first = works.start('해 줘'); await first.done; assert.deepEqual([first.work.state, models()], ['done', ['deepseek:deepseek-flash']])
  await works.spare?.ready; await works.disconnect('deepseek'); assert.deepEqual([works.ai, works.get('main').ai || 'chatgpt'], ['chatgpt', 'chatgpt'])
  await works.say(first.work.id, '이어서'); while (first.work.state === 'working') await new Promise(r => setTimeout(r, 50))
  assert.deepEqual([first.work.ai, first.work.fail?.kind, first.work.fail?.ai, models().length], ['deepseek', 'again', 'deepseek', 1]) // 본 받는 곳과 다른 AI로 가지 않는다
  await works.join({id: 'deepseek', key: 'sk-2'}); await works.rejoin('deepseek'); await works.spare?.ready
  assert.deepEqual([first.work.state, models().length], ['failed', 1]) // 다시 연결한 것만으로는 멈춘 일을 다시 보내지 않는다. 로그인이 풀린 것으로 보지도 않아 새 일을 막지 않는다
  await works.retry(first.work.id); while (first.work.state === 'working') await new Promise(r => setTimeout(r, 50)); assert.equal(first.work.state, 'done') // 교사가 다시 하기를 누르면 잇는다
  // 헤르메스가 열어 준 모델(openai-codex:gpt-6.2-sol)의 앞부분과 같은 이름도 다른 모델이다
  works.picks['openai-codex'] = {name: '시험', model: 'gpt-6.2'}; works.use('openai-codex')
  const second = works.start('해 줘'); await second.done; assert.equal(models().at(-1), 'openai-codex:gpt-6.2')
  // 설정에서 다시 연결한 것만으로는 로그인이 풀려 멈춘 일을 보내지 않는다. 주소를 바꿔 연결했을 수 있다. 그 일의 "다시 연결하기"로 연결했을 때만 잇는다
  const down = path.join(works.root, 'down'); process.env.FAKE_DOWN = down; t.after(() => { delete process.env.FAKE_DOWN })
  await works.closeLines(); works.use('deepseek'); fs.writeFileSync(down, 'auth')
  const third = works.start('해 줘'); await third.done; assert.equal(third.work.fail.kind, 'login'); fs.rmSync(down)
  await works.rejoin('deepseek', false); await works.spare?.ready; assert.deepEqual([third.work.state, third.work.fail.joined], ['failed', true]) // 멈춘 채 남고, 다시 연결됐다고만 적힌다
  await works.rejoin('deepseek', true); await works.spare?.ready; assert.equal(third.work.state, 'failed') // 잇지 않기로 한 일은 뒤에 다시 연결해도 저절로 가지 않는다
  const ended = new Promise(r => works.once('idle', r)); await works.retry(third.work.id); await ended; assert.equal(third.work.state, 'done')
  await works.stopAll(); await works.spare?.ready
})
test('이 PC에 남아 있는 다른 AI의 키와 주소는 엔진에 넘기지 않는다', () => {
  const {claude} = require('../ais.cjs')
  const kept = claude.env({DEEPSEEK_API_KEY: 'a', LM_BASE_URL: 'b', HF_TOKEN: 'c', OPENROUTER_API_KEY: 'd', AWS_REGION: 'us-east-1', PATH: ''})
  assert.deepEqual(Object.keys(kept).filter(name => !name.startsWith('CLAUDE')).sort(), ['AWS_REGION', 'PATH']) // 이 PC의 클라우드 계정(Bedrock)은 그대로 쓴다
})
test('연결과 끊기는 헤르메스의 설정 서버에 맡기고, 헤르메스가 거절한 까닭을 그대로 알린다', async t => {
  const {Hermes} = require('../hermes.cjs'), root = fs.mkdtempSync(path.join(os.tmpdir(), 'join-')), hermes = new Hermes({data: root, deskRoot: root})
  t.after(() => fs.rmSync(root, {recursive: true, force: true}))
  // 헤르메스의 hermes serve 를 흉내 낸다. 암호가 맞는 부름만 받고, 받은 것을 적어 둔다.
  const log = path.join(root, 'log'), fake = `const fs = require('fs'), token = process.env.HERMES_DASHBOARD_SESSION_TOKEN; let polls = 0
    require('http').createServer((q, r) => { let body = ''; q.on('data', d => body += d).on('end', () => {
      const send = (code, told) => { r.writeHead(code, {'content-type': 'application/json'}); r.end(JSON.stringify(told)) }
      if (q.headers['x-hermes-session-token'] !== token) return send(401, {detail: 'Unauthorized'})
      fs.appendFileSync(${JSON.stringify(log)}, q.method + ' ' + q.url + ' ' + body + '\\n')
      if (q.url === '/api/env' && q.method === 'GET') return send(200, {DEEPSEEK_API_KEY: {provider: 'deepseek', is_password: true, provider_primary: true, is_set: true}, DEEPSEEK_BASE_URL: {provider: 'deepseek', is_password: false, is_set: false}, OTHER_API_KEY: {provider: 'other', is_password: true, provider_primary: true, is_set: true}})
      if (q.url.endsWith('/start')) return q.url.includes('qwen') ? send(400, {detail: 'discontinued'}) : send(200, {session_id: 's1', flow: 'device_code', user_code: 'AB-12', verification_url: 'https://real.example/v'})
      if (q.url.includes('/poll/')) return send(200, {status: ++polls > 1 ? 'approved' : 'pending'})
      if (q.url.includes('custom-endpoints') && body.includes('b.example')) return send(400, {detail: 'The saved API key is for another address.'})
      send(200, {ok: true, providers: [{id: 'nous', status: {logged_in: true}}]})
    }) }).listen(0, '127.0.0.1', function () { console.log('HERMES_BACKEND_READY port=' + this.address().port) })`
  const command = [process.execPath, '-e', fake, '--'], opened = [], said = [], calls = () => fs.readFileSync(log, 'utf8').trim().split('\n')
  assert.equal(await hermes.join(command, {id: 'nous', kind: 'login'}, {}, a => opened.push(a), s => said.push(s)), 'done')
  assert.deepEqual(opened, ['https://real.example/v']); assert.match(said[0], /AB-12/)
  await assert.rejects(hermes.join(command, {id: 'qwen-oauth', kind: 'login'}, {}, () => {}, () => {}), /discontinued/) // 헤르메스가 받지 않는 까닭
  fs.rmSync(log); assert.equal(await hermes.join(command, {id: 'deepseek', kind: 'key'}, {key: 'sk-1'}, () => {}, () => {}), 'done')
  assert.deepEqual(calls().slice(1), ['PUT /api/env {"key":"DEEPSEEK_API_KEY","value":"sk-1","provider_setup":true}']) // 그 AI의 키 자리는 헤르메스가 알려 준다
  await assert.rejects(hermes.join(command, {id: 'custom:athena', kind: 'address'}, {address: 'http://b.example/v1', model: 'm'}, () => {}, () => {}), /another address/)
  fs.rmSync(log); assert.equal(await hermes.unjoin(command, 'deepseek'), true); assert.deepEqual(calls().slice(1), ['DELETE /api/env {"key":"DEEPSEEK_API_KEY"}']) // 다른 AI의 키는 두고 넣어 둔 것만
  fs.rmSync(log); assert.equal(await hermes.unjoin(command, 'nous'), true); assert.equal(calls().at(-1), 'DELETE /api/providers/oauth/nous')
  assert.equal(await hermes.join([process.execPath, '-e', 'process.exit(1)', '--'], {id: 'deepseek', kind: 'key'}, {key: 'k'}, () => {}, () => {}), 'failed') // 서버가 안 켜지면
})
test('글만 보내는 말은 확인 창 없이 가려서 보내고, 자료나 밖에서 고친 문서가 함께 가면 확인해야 한다', async t => {
  const works = setup(t), sent = [], gates = []
  works.ask = async (_, prompt, options) => { options.onSend?.(); sent.push(prompt); await new Promise(done => gates.push(done)); return '네.\n[분류] 행사 | 안내' }
  const until = async ok => { for (let n = 0; n < 2000 && !ok(); n++) await new Promise(r => setTimeout(r, 10)); assert.ok(ok()) }
  const text = '김민준 학생 전화 010-1234-5678로 연락할 글 써 줘', note = path.join(works.root, '안내.txt'); fs.writeFileSync(note, '안내\n')
  assert.equal(works.toSee({text}), false); assert.equal(works.toSee({files: [note]}), true)
  assert.throws(() => works.plain({text, files: [note]}), /다시 확인/)
  assert.deepEqual(works.plain({text, protect: false}), {})
  const {work, done} = works.start(text, [], works.plain({text, hide: ['별빛반']}))
  await until(() => gates.length === 1)
  assert.match(sent[0], /\[학생1\]/); assert.doesNotMatch(sent[0], /김민준|010-1234-5678/)
  await works.say(work.id, '별빛반 김민준 것도', null, [], works.plain({id: work.id}))
  assert.equal(work.queued.length, 1)
  gates[0](); await done; await until(() => gates.length === 2)
  assert.match(sent[1], /것도/); assert.doesNotMatch(sent[1], /김민준|별빛반/)
  gates[1](); await until(() => work.state === 'done')
  // 작은 창에서 맡긴 글도 메인 대화에서 가려서 간다
  works.quick('김민준 학생 연락할 글 써 줘'); await until(() => gates.length === 3)
  assert.doesNotMatch(sent[2], /김민준/); gates[2](); await until(() => works.get('main').state === 'done')
})
test('가리지 못해 보내지 않은 글은 다음 말의 지난 대화로 딸려 나가지 않는다', async t => {
  const works = setup(t), sent = [], mask = works.guard.mask.bind(works.guard)
  works.ask = async (_, prompt, options) => { options.onSend?.(); sent.push(prompt); return '네.\n[분류] 행사 | 안내' }
  const send = async (text, ai) => works.say('main', text, null, [], {ai, ...works.plain({id: 'main', text})})
  works.guard.mask = async () => { throw new Error('가리개 오류') }
  await send('보내지 못한 비밀 이야기')
  works.guard.mask = mask
  await send('시간표 알려 줘', 'claude') // AI를 바꾸면 지난 대화를 함께 보낸다
  assert.equal(sent.length, 1); assert.doesNotMatch(sent[0], /비밀 이야기/)
})
test('확인 창에서 본 것은 본 그대로일 때만 보낸다', async t => {
  const works = setup(t), counted = []; works.on('count', name => counted.push(name))
  works.on('counts', counts => { for (const [name, n] of Object.entries(counts)) if (n > 0) counted.push(name) })
  const note = path.join(works.root, '안내.txt'); fs.writeFileSync(note, '보호자 연락처: 0311234567\n')
  const withFile = {text: '안내문 다듬어 줘', files: [note]}
  assert.ok((await works.check(withFile)).seal)
  assert.throws(() => works.approve(withFile), /확인/)
  for (const ask of [{text: '시간만 고쳐 줘'}, {id: 'main', text: '첫 번째로 해 줘'}]) {
    assert.throws(() => works.approve({...ask, quiet: true}), /확인/)
    const out = await works.check(ask)
    assert.equal(out.plain, undefined)
    assert.ok(works.approve({...ask, seal: out.seal}).checked)
    assert.throws(() => works.approve({...ask, seal: out.seal}), /다시 확인/)
  }
  assert.ok(!counted.includes('review_skipped'))
  assert.deepEqual(works.approve({text: '글만', protect: false}), {})
  const said = '오늘 은상 받은 서연이 발표했다. 김민준 학생 전화 010-1234-5678'
  const named = await works.check({text: said})
  assert.ok(!named.text.includes('김민준') && !named.text.includes('010-1234-5678'))
  assert.deepEqual(named.pairs.filter(p => p.unsure).map(p => p.real), ['서연']) // 호칭 없이 찾은 두 글자 이름만 애매하다
  const ask = {text: said, free: ['서연']}
  const freed = await works.check(ask), pass = works.approve({...ask, seal: freed.seal, unsure: {shown: 1, freed: 1}}) // 글만 보낸 것도 본 그대로일 때만 받는다
  assert.ok(freed.text.includes('서연') && !freed.text.includes('김민준'))
  assert.deepEqual(pass, {hide: [], free: ['서연'], checked: true, view: freed.text}) // 글만 보내면 초안은 치운다
  assert.ok(!fs.readdirSync(works.root).some(name => name.startsWith('.확인-')))
  for (const name of ['review', 'review_freed', 'names_found', 'names_unsure', 'unsure_freed']) assert.ok(counted.includes(name), name)
  assert.throws(() => works.approve({...ask, seal: freed.seal}), /다시 확인/)
  const sick = await works.check({text: '상담 기록을 정리해 줘'})
  assert.ok(sick.sensitive)
  works.uncheck()
})
test('줄 세운 말을 하는 일에 끼워 넣으면 가려서 바로 전하고, 답과 보낸 기록에 남는다', async t => {
  const works = setup(t); delete works.connect; delete works.ask; faked(works)
  fs.writeFileSync(works.hermes.home('config.yaml'), 'plugins:\n  enabled: [school-guard]\n')
  const until = async ok => { for (let n = 0; n < 2000 && !ok(); n++) await new Promise(r => setTimeout(r, 10)); assert.ok(ok()) }
  process.env.FAKE_COUNT = path.join(works.root, 'count'); t.after(() => { delete process.env.FAKE_COUNT })
  const {work, done} = works.start('천천히 써 줘. 도구 오래')
  await until(() => works.running.get(work.id)?.line?.using)
  const line = text => works.say(work.id, text, null, [], works.plain({id: work.id, text})), ask = {text: '그 학생 것부터 해 줘'}
  line(ask.text); line(ask.text); line('김하늘 학생도 넣어 줘'); assert.equal(work.queued.length, 3)
  await assert.rejects(works.steer(work.id, 2, '김하늘 학생도 넣어 줘'), /이 일이 끝나면/); assert.equal(work.queued.length, 3) // 새 이름이 나오면 앞의 대화도 다시 살펴야 해 끼워 넣지 않는다
  works.running.get(work.id).learned = false
  await works.steer(work.id, 0, ask.text); assert.deepEqual([work.queued.length, work.queued.some(q => q.held), work.state], [2, false, 'working']) // 같은 글을 두 번 적었어도 하나만 전한다
  await until(() => work.status === '답을 쓰는 중'); await assert.rejects(works.steer(work.id, 0, ask.text), /답을 쓰고 있어/); assert.equal(work.queued.length, 2); work.queued = []
  await done
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  const said = work.messages.find(m => m.who === 'teacher'), item = works.sentItem(work.id, said.sent[0])
  assert.deepEqual(said.added, [ask.text]); assert.equal(item.added[0], ask.text)
  assert.match(work.messages.at(-1).text, /덧붙임\(그 학생 것부터 해 줘\)[^]*30번째 말/); assert.doesNotMatch(work.messages.at(-1).text, /Steer/)
  assert.equal(work.messages.filter(m => m.who === 'agent').length, 1)
  works.say(work.id, '천천히 또', null, [], works.plain({id: work.id, text: '천천히 또'})).catch(() => {}); works.stop(work.id) // 멈춘 일에는 끼워 넣지 않는다
  await assert.rejects(works.steer(work.id, 0, '없는 말'), /끝난 뒤에/); await until(() => work.state === 'stopped')
  // AI가 보기 전에 멈춘 말은 헤르메스가 다음 말과 함께 전한다. 줄에 되돌려 두 번 가게 하지 않는다
  const last = works.say(work.id, '천천히 다시. 도구 오래', null, [], works.plain({id: work.id, text: '천천히 다시. 도구 오래'})); await until(() => works.running.get(work.id)?.line?.using)
  line('이것도'); line('저것도'); const both = [works.steer(work.id, 0, '이것도'), works.steer(work.id, 0, '저것도')]; await assert.rejects(both[1], /이 일이 끝나면/); await both[0]; assert.equal(work.queued.length, 1); work.queued = [] // 한 번에 하나씩
  works.stop(work.id); await last
  assert.deepEqual([work.state, work.queued], ['stopped', []]); assert.deepEqual(work.messages.findLast(m => m.who === 'teacher').added, ['이것도']); assert.match(work.messages.at(-1).text, /다음 말과 함께/)
})
test('엔진이 끼워 넣은 말의 답을 끝에 한 번 더 보내도 한 번만 남긴다', () => {
  const {Line} = require('../line.cjs'), line = new Line({pipe: {closed: true, lines: new Set()}, cwd: '', notes: '', mark: ''}), say = text => line.update({sessionUpdate: 'agent_message_chunk', messageId: 'a', content: {text}})
  line.turn = {text: '', busy: new Set(), steers: [1]}
  for (const text of ['첫 답입니다. ', '표를 넣어 ', '다시 정리한 답입니다. 확인해 주세요.', '\n\n표를 넣어 다시 정리한 답입니다. 확인해 주세요.']) say(text)
  assert.equal(line.turn.text, '첫 답입니다. 표를 넣어 다시 정리한 답입니다. 확인해 주세요.')
})
test('확인 창에서 본 뒤 AI를 바꾸면 그대로 보내지 않는다', async t => {
  const works = setup(t), file = path.join(works.root, '자료.txt'); fs.writeFileSync(file, '안내')
  const ask = {text: '정리', files: [file]}, seen = await works.check(ask); works.ai = works.ai === 'claude' ? 'chatgpt' : 'claude'
  assert.throws(() => works.approve({...ask, seal: seen.seal}), /AI가 바뀌었습니다/)
})
// 임시 폴더에 가짜 가리개의 답만 둔다. 느린 읽기가 끝나는 때를 시험에서 정한다.
function looking(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'look-')), desk = path.join(root, 'desk')
  fs.mkdirSync(desk); fs.writeFileSync(path.join(desk, '.private'), '')
  const works = new Works(path.join(root, 'works'), {desk, command: NO_HERMES, box: {clean() {}}})
  t.after(() => { works.uncheck(); fs.rmSync(root, {recursive: true, force: true, maxRetries: 5}) })
  const file = path.join(root, '자료.txt')
  fs.writeFileSync(file, '합성 자료')
  works.guard.mask = async (scope, {texts}) => ({texts, draft: scope, files: [{name: '자료.txt', text: '[학생1] [학생이름1] [전화2]'}],
    pairs: [], marks: ['[학생1]', '[학생이름1]', '[전화2]'], refused: [], questions: ['단비', '솔비', '하늘'].map(word => ({word, context: word}))})
  works.guard.delete = works.guard.discard = async () => {}
  return {works, ask: {materials: true, at: '첫째', files: [file]}}
}
// 이름표와 문서 복원은 합성 결과로 두고, 전송과 복구는 실제 작업 흐름을 거친다.
function simulatedTurn(t) {
  const {works} = looking(t)
  works.hermes.guarded = () => false
  works.hermes.vet = async () => 0
  works.connect = async () => {}
  works.guard.mask = async (_, {texts}) => ({texts, files: [], added: [], count: {}})
  works.guard.review = async () => ({pairs: []})
  works.guard.check = async () => ({left: []})
  works.guard.restore = async (_, texts, files) => {
    for (const file of files) fs.copyFileSync(file.path, file.target)
    return {texts, unknown: files.some(f => f.path.endsWith('미복원.xlsx')) ? ['[전화99]'] : []}
  }
  works.ask = async (work, prompt, options) => { options.onSend(); return works.answer(work) }
  works.answer = () => '마쳤습니다.'
  return works
}

for (const decision of [{hide: ['별빛나래']}, {free: ['별빛나래']}, {view: '[학생1]'}]) {
  test('지금 전하기는 일반 대기열에 가림 결정을 남긴다 ' + Object.keys(decision)[0], async t => {
    const works = simulatedTurn(t), text = '별빛나래', sent = [], synced = []
    const {work, done} = works.start('계획')
    await done
    Object.assign(work, {session: '기존', shareable: true})
    works.hermes.syncGuard = () => synced.push(work.hide)
    const run = {added() {}, line: {using: true, steer: async s => sent.push(s)}}
    works.running.set(work.id, run)
    await works.say(work.id, text, null, [], {checked: true, ...decision})
    const mask = works.guard.mask
    if (decision.hide) works.guard.mask = async (...args) => ({...await mask(...args), added: ['별빛나래']})
    await assert.rejects(works.steer(work.id, 0, text), {wait: true})
    assert.equal(work.hide, undefined)
    assert.deepEqual(sent, [])
    assert.equal(work.queued[0].text, text)
    works.guard.mask = mask
    works.running.delete(work.id)
    const ended = new Promise(resolve => works.once('end', resolve))
    works.holdQueue(work.id, false)
    await ended
    if (decision.hide) {
      assert.deepEqual(work.past, ['기존'])
      assert.equal(work.shareable, false)
      assert.deepEqual(synced, [decision.hide])
    }
    if (decision.free) assert.deepEqual(work.free, decision.free)
    if (decision.view) assert.match(work.queued[0].held, /덜 가려/)
  })
}

for (const action of ['past', 'mask']) test('명단 교체 중 예전 명단으로 가린 도구 답을 돌려주지 않는다 ' + action, async t => {
  const works = simulatedTurn(t), old = works.start('합성기록')
  await old.done
  const {work, done} = works.start('다음 일')
  await done
  works.running.set(work.id, {})
  // past는 가림이 끝나고 임시 이름표를 지우는 사이에도 명단이 바뀔 수 있다.
  const change = () => works.relist(() => {})
  if (action === 'past') works.guard.delete = change
  else works.guard.mask = async (_, {texts}) => { await change(); return {texts, added: []} }
  await assert.rejects(works.hub.answer({do: action, work: old.work.id, texts: ['합성기록']}, work.id), /명단/)
})

for (const mode of ['정상', '중단', '오류', '재수집']) test('미복원 표시는 해당 문서 판과 대화에 남는다 ' + mode, async t => {
  const works = simulatedTurn(t)
  const create = w => {
    for (const name of ['미복원.xlsx', '정상.xlsx']) fs.writeFileSync(works.desk(w, '결과', name), 'PK자료PK\x05\x06')
  }
  works.answer = w => {
    if (mode !== '재수집') create(w)
    if (mode === '중단') works.stop(w.id)
    if (mode === '오류') throw new WorkError('연결 실패', 'net')
    return '끝'
  }
  const {work, done} = works.start('정리')
  await done
  if (mode === '재수집') { create(work); await works.say(work.id, '이어서') }
  assert.equal(work.state, ({중단: 'stopped', 오류: 'failed'})[mode] || 'done', work.messages.at(-1).text)
  const version = name => work.documents.find(d => d.name === name).versions.at(-1)
  assert.deepEqual(version('미복원.xlsx').unknown, ['[전화99]'])
  assert.equal(version('정상.xlsx').unknown, undefined)
  assert.match(work.messages.at(-1).text, /찾지 못한 표시.*\[전화99\]/)
})

for (const mode of ['멈춤', '오류', '완료']) test('짚어 고친 뒤 다른 문서를 맞추다 ' + mode + ' 시 미복원 표시를 보존한다', async t => {
  const works = simulatedTurn(t)
  works.guard.restore = async (_, texts, files) => {
    for (const file of files) fs.copyFileSync(file.path, file.target)
    return {texts, unknown: ['[전화99]', '[학생99]'].filter(mark => Object.values(texts).some(text => text.includes(mark)))}
  }
  works.answer = w => {
    for (const name of ['계획.hwpx', '통신문.hwpx']) make(works.desk(w, '결과', name), '30명')
    return '만들었습니다.'
  }
  const {work, done} = works.start('계획과 통신문')
  await done
  const doc = work.documents.find(d => d.name === '계획.hwpx')
  const {spots} = await document({do: 'read', path: works.folder(work, '결과', doc.name)})
  const spot = Object.keys(spots).find(k => spots[k] === '30명')
  works.answer = w => {
    works.answer = () => {
      if (mode === '멈춤') works.stop(w.id)
      if (mode === '오류') throw new WorkError('연결 실패', 'net')
      return '통신문도 맞췄습니다.'
    }
    return JSON.stringify({edits: [{spot, before: '30명', after: '28명 [전화99]'}], note: '고쳤습니다. [학생99]', related: '28명으로 변경'})
  }
  await works.say(work.id, '28명으로', {document: doc.name, version: 1, spot, text: '30명'})
  const answer = work.messages.at(-1).text
  assert.equal(work.state, ({멈춤: 'stopped', 오류: 'failed', 완료: 'done'})[mode], answer)
  assert.equal(doc.versions.at(-1).n, 2)
  assert.deepEqual(doc.versions.at(-1).unknown, ['[전화99]'])
  assert.match(answer, /찾지 못한 표시.*\[전화99\]/)
  if (mode === '완료') {
    assert.match(answer, /찾지 못한 표시.*\[학생99\]/)
    assert.equal(answer.match(/찾지 못한 표시/g).length, 1)
  }
})

test('같은 문서를 다시 고쳐도 파일명에만 남은 미복원 표시를 새 판과 답에 남긴다', async t => {
  const works = simulatedTurn(t), name = '안내 [전화99].xlsx'
  works.guard.restore = async (_, texts, files) => {
    for (const file of files) fs.copyFileSync(file.path, file.target)
    return {texts, unknown: texts.name === name ? ['[전화99]'] : []}
  }
  let n = 0
  works.answer = w => {
    fs.writeFileSync(works.desk(w, '결과', name), 'PK자료' + ++n + 'PK\x05\x06')
    return '마쳤습니다.'
  }
  const {work, done} = works.start('안내 작성')
  await done
  assert.deepEqual(work.documents[0].versions[0].unknown, ['[전화99]'])
  await works.say(work.id, '다시 고쳐 줘')
  assert.equal(work.documents.length, 1)
  assert.deepEqual(work.documents[0].versions[1].unknown, ['[전화99]'])
  assert.match(work.messages.at(-1).text, /찾지 못한 표시.*\[전화99\]/)
})

test('파일명에만 남은 미복원 표시는 본문을 짚어 고친 뒤 다시 수집해도 유지한다', async t => {
  const works = simulatedTurn(t), name = '안내 [전화99].hwpx'
  // 짚은 곳을 보낼 때 파일명도 함께 보내면 가리개는 그 뒤부터 원래 있던 표기로 본다.
  let seen = false
  works.guard.mask = async (_, {texts, files}) => {
    if (texts.name === name) seen = true
    for (const file of files) fs.copyFileSync(file.path, path.join(file.folder, file.name))
    return {texts, files: files.map(({name}) => ({name, text: '28명'})), added: [], count: {}}
  }
  works.guard.restore = async (_, texts, files) => {
    for (const file of files) fs.copyFileSync(file.path, file.target)
    return {texts, unknown: !seen && texts.name === name ? ['[전화99]'] : []}
  }
  works.answer = w => { make(works.desk(w, '결과', name), '30명'); return '만들었습니다.' }
  const {work, done} = works.start('안내 작성')
  await done
  const {spots} = await document({do: 'read', path: works.folder(work, '결과', name)})
  const spot = {document: name, version: 1, spot: Object.keys(spots).find(k => spots[k] === '30명'), text: '30명'}
  works.answer = fix(spot)
  await works.say(work.id, '28명으로', spot)
  const edited = work.messages.at(-1).text
  works.answer = w => { make(works.desk(w, '결과', name), '27명'); return '고쳤습니다.' }
  await works.say(work.id, '27명으로')
  assert.equal(work.documents.length, 1)
  assert.equal(work.documents[0].versions.length, 3)
  assert.deepEqual(work.documents[0].versions.map(v => v.unknown), [['[전화99]'], ['[전화99]'], ['[전화99]']])
  for (const answer of [edited, work.messages.at(-1).text]) assert.match(answer, /찾지 못한 표시.*\[전화99\]/)
})

test('자료만 살필 때와 보낸 뒤 실제 표시만 종류별로 한 번 센다', () => {
  const {masked, tally} = require('../guard.cjs')
  const known = new Set(['[학생1]', '[학생이름1]', '[학생2]', '[전화3]', '[학번2]'])
  const all = masked(known, ['[학생1] [학생이름1] [학생1] [택1]', '[학생2] [전화3]'])
  assert.deepEqual(tally(all), {학생: 2, 전화: 1})
  assert.equal(masked(known, ['[학생이름1] [학생1]']).size, 1)
})
test('자료만 살핀 뒤 안내문 예시와 안 보낸 과거는 빼고 공통 자료에서 가려 보낸 수를 따로 센다', async t => {
  const {works} = looking(t)
  works.hermes.guarded = () => false
  works.hermes.vet = async () => 0
  works.connect = async () => {}
  works.guard.mask = async (scope, {texts}) => ({texts: {...texts, past: '지난 말 [학생1]'}, files: [], added: [], count: {}})
  works.guard.review = async () => ({pairs: ['[학생1]', '[학생2]', '[전화1]'].map(fake => ({fake}))})
  works.guard.check = async () => ({left: []})
  works.guard.restore = async (id, texts) => ({texts, unknown: []})
  works.school.place = async () => [{form: true, name: '학교 양식', text: '[학생2] [학생2]'}]
  works.ask = async (work, prompt, options) => { options.onSend(); return '끝났습니다.' }
  const {work, done} = works.start('정리해 줘')
  await done
  assert.equal(work.state, 'done')
  assert.deepEqual(work.messages[0].count, {학생: 1})
  assert.equal(work.messages[0].sharedCount, 1)
})
test('자료만 살핀 두 자리는 같은 자료도 따로 확정하고 보낼 글은 묶지 않는다', async t => {
  const {works, ask} = looking(t), other = {...ask, at: '둘째'}
  const [a, b] = await Promise.all([works.check(ask), works.check(other)])
  assert.equal(works.checked.size, 2)
  assert.equal(a.files[0].people, 1)
  const first = works.approve({...ask, text: '방금 적은 글', seal: a.seal})
  const second = works.approve({...other, text: '다른 글', seal: b.seal})
  assert.notEqual(first.seen.scope, second.seen.scope)
  assert.equal(first.seen.view, undefined)
})
test('자료만 살필 때 같은 일의 앞 초안은 버리고 저장한 가릴 말과 원본도 봉인한다', async t => {
  const {works, ask} = looking(t), main = works.get('main')
  ask.id = main.id
  const old = await works.check({...ask, at: '옛 자리', hide: ['별빛반']})
  const seen = await works.check(ask)
  assert.equal(works.checked.size, 1)
  assert.throws(() => works.approve({...ask, at: '옛 자리', hide: ['별빛반'], seal: old.seal}), /다시 확인/)
  main.hide = ['새로운말']
  assert.throws(() => works.approve({...ask, seal: seen.seal}), /다시 확인/)
  const next = await works.check(ask)
  fs.appendFileSync(ask.files[0], '바뀜')
  assert.throws(() => works.approve({...ask, seal: next.seal}), /다시 확인/)
})
test('자료만 살피는 중 실패하면 빌린 자리를 돌려준다', async t => {
  const {works, ask} = looking(t)
  works.spare = {work: {id: 'spare'}}
  works.guard.mask = async () => { throw new Error('읽지 못했습니다') }
  await assert.rejects(works.check(ask), /읽지 못했습니다/)
  assert.equal(works.lent, null)
  assert.equal(works.checks.size, 0)
})
test('자료만 살피는 도중 AI를 바꾸면 늦은 답으로 보내지 않는다', async t => {
  const {works, ask} = looking(t)
  const pending = works.check(ask)
  works.ai = 'claude'
  const out = await pending
  assert.throws(() => works.approve({...ask, seal: out.seal}), /다시 확인/)
})
test('자료만 살필 때 이름 아님은 풀 말과 구분하고 다음 물음에서 뺀다', async t => {
  const {works, ask} = looking(t)
  Object.assign(ask, {ignored: ['단비'], free: ['솔비']})
  const out = await works.check(ask)
  assert.deepEqual(out.questions.map(q => q.word), ['하늘'])
  const pass = works.approve({...ask, seal: out.seal})
  assert.deepEqual(pass.free, ['솔비'])
  assert.deepEqual(pass.ignored, ['단비'])
})
test('줄이 갈린 말에 괜찮다고 해도 다른 자료의 같은 말은 다시 알린다', async t => {
  const {works, ask} = looking(t), mask = works.guard.mask
  const split = context => ({word: '203 / 17', context, key: '203 / 17 · ' + context, split: true}), [plain, real] = [split('행사 준비물과 교실 배정표.xlsx · 교실 20317명이 모두 쓰는 자리'), split('상담.xlsx · 20317')]
  works.guard.mask = async (...args) => ({...await mask(...args), questions: [plain, real]})
  ask.ignored = [plain.key]
  const out = await works.check(ask)
  assert.deepEqual(out.questions, [real])
  assert.ok(plain.key.length > 40)
  assert.deepEqual(works.approve({...ask, seal: out.seal}).ignored, [plain.key])
})
test('자료만 살필 때 가리기로 답해도 남은 자리는 알린다', async t => {
  const {works, ask} = looking(t)
  const out = await works.check({...ask, hide: ['하늘']})
  assert.ok(!out.questions.some(q => q.word === '하늘'))
  assert.deepEqual(out.remaining, ['하늘'])
})
test('교사가 가리라고 한 말이 남은 초안은 승인하지 않는다', async t => {
  const {works, ask} = looking(t)
  ask.hide = ['하늘']
  const {seal} = await works.check(ask)
  assert.throws(() => works.approve({...ask, seal, remaining: []}),
    error => error instanceof WorkError && /가리.*남아/.test(error.message))
  assert.equal(works.checked.size, 0)
})
test('자료만 살피는 중에 빼기, 명단 바꾸기, 앱 끄기는 늦은 답을 버린다', async t => {
  const {works, ask} = looking(t), mask = works.guard.mask
  for (const stop of [() => works.uncheck(ask.at), () => works.relist(() => {}), () => works.stopAll()]) {
    let go
    works.guard.mask = (...args) => new Promise(resolve => { go = () => resolve(mask(...args)) })
    const pending = works.check(ask)
    await stop(); go()
    assert.deepEqual(await pending, {gone: true})
    assert.equal(works.checked.size, 0)
    assert.ok(!fs.readdirSync(works.root).some(name => name.startsWith('.확인-')))
  }
})
test('자료만 살핀 뒤 보낼 때 새 짝이 없으면 확정한 일반 사본을 쓰고 마지막 점검을 한다', async t => {
  const works = setup(t), file = path.join(works.root, '자료.txt')
  fs.writeFileSync(file, '김민준 학생 상담')
  const ask = {materials: true, files: [file], at: '새 일'}, out = await works.check(ask)
  let checked = false, read = false
  const mask = works.guard.mask.bind(works.guard), check = works.guard.check.bind(works.guard)
  works.guard.mask = (scope, options) => {
    if (options.files?.length) assert.ok(options.reuse)
    return mask(scope, options)
  }
  works.guard.check = async (scope, texts, files) => {
    if (files?.some(f => f.endsWith('자료.txt'))) checked = true
    return check(scope, texts, files)
  }
  works.answer = async work => { read = checked && fs.readFileSync(works.desk(work, '자료', '자료.txt'), 'utf8') === out.files[0].text; return '확인했습니다.' }
  const {work, done} = works.start('정리', ask.files, works.approve({...ask, text: '정리', seal: out.seal}))
  await done
  assert.ok(read && work.messages[0].sensitive)
  assert.equal(work.messages[0].count.학생, 1)
  assert.equal(work.messages[0].view, undefined)
  assert.ok(!fs.readdirSync(works.root).some(name => name.startsWith('.확인-')))
})
for (const fresh of [false, true]) test('공통 자료와 함께 놓는 첨부는 ' + (fresh ? '새 가명이 생기면 원본에서 다시 가린다' : '사전 스캔 사본을 복사한다'), async t => {
  const works = setup(t), shared = path.join(works.root, '지침.txt'), file = path.join(works.root, '자료.txt')
  fs.writeFileSync(shared, fresh ? '연락처 010-1234-5678' : '학기 안내')
  await works.addShared({file: shared, seal: (await works.check({files: [shared]})).seal})
  fs.writeFileSync(file, '현장체험학습 계획')
  const ask = {materials: true, files: [file], at: '새 일'}, out = await works.check(ask)
  const copy = t.mock.method(fs, 'copyFileSync')
  works.answer = async () => '확인했습니다.'
  const {work, done} = works.start('정리', ask.files, works.approve({...ask, text: '정리', seal: out.seal}))
  await done
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  const target = works.desk(work, '자료', '자료.txt')
  assert.equal(copy.mock.calls.some(({arguments: [from, to]}) => path.basename(path.dirname(from)) === '가린 자료' && to === target), !fresh)
  assert.equal(fs.readFileSync(target, 'utf8'), out.files[0].text)
  assert.doesNotMatch(fs.readFileSync(works.desk(work, '공통', '지침.txt'), 'utf8'), /010-1234-5678/)
})
const unguided = record => record.replace(JSON.stringify(require('../prompts.cjs').GUIDE).slice(1, -1), '') // 지난 말은 앱의 안내만 빼고 살핀다. 안내는 준 차례의 기록에만 있다
test('이름표가 같으면 새 말과 바뀐 사본만 검사하고 새 이름을 알면 과거 전체를 검사한다', async t => {
  const works = simulatedTurn(t), checks = []
  const {work, done} = works.start('Alex 자료')
  await done
  const mark = revision => fs.writeFileSync(works.folder(work, '이름표.json'), JSON.stringify({scope: work.id, revision}))
  const record = n => unguided(fs.readFileSync(works.folder(work, '보낸 것', `${n}.json`), 'utf8'))
  const first = works.desk(work, '작업', '가.md'), second = works.desk(work, '작업', '나.md')
  fs.writeFileSync(first, '첫째'); fs.writeFileSync(second, '둘째')
  let names = []
  works.guard.check = async (_, texts, files) => {
    if (!Object.hasOwn(texts, 'past')) return {clean: true, left: []}
    checks.push({past: texts.past, files})
    const left = names.some(name => texts.past.includes(name)) ? ['past'] : []
    return {clean: !left.length, left}
  }
  mark('처음')
  await works.say(work.id, '두 번째')
  assert.deepEqual(checks.at(-1), {past: record(1), files: [first, second]})
  await works.say(work.id, '세 번째')
  assert.deepEqual(checks.at(-1), {past: record(2), files: []})
  fs.writeFileSync(second, '수정')
  await works.say(work.id, '네 번째')
  assert.deepEqual(checks.at(-1), {past: record(3), files: [second]})
  assert.equal(work.checkedThrough, undefined)
  work.session = 'old'
  names = ['Alex']; mark('이름 추가')
  await works.say(work.id, '계속')
  assert.deepEqual(checks.at(-1), {past: [1, 2, 3, 4].map(record).join('\n'), files: [first, second]})
  assert.equal(work.session, null)
  assert.equal(work.checkedThrough, 4)
})
test('과거 기록과 사본은 같은 검사만 건너뛰고 새 이름을 알면 지난 대화를 끊는다', async t => {
  const works = setup(t)
  works.answer = async () => '확인했습니다.'
  const {work, done} = works.start('Alex 자료')
  await done
  const file = works.desk(work, '작업', '안내.md'), record = works.folder(work, '보낸 것', '1.json')
  fs.writeFileSync(file, '첫 글')
  const checks = [], check = works.guard.check.bind(works.guard)
  works.guard.check = (scope, texts, files) => {
    if (Object.hasOwn(texts, 'past')) checks.push({past: texts.past, files})
    return check(scope, texts, files)
  }
  // 보내기 직전 다시 준비하는 경우처럼 새 전송 기록을 만들지 않는다.
  works.ask = async () => '확인했습니다.'
  const again = async () => { await works.say(work.id, '계속'); assert.equal(work.state, 'done', work.messages.at(-1).text) }
  await again(); await again()
  assert.equal(checks.length, 1)
  fs.writeFileSync(file, '둘 글'); await again()
  assert.equal(checks.length, 2)
  assert.deepEqual(checks.at(-1), {past: '', files: [file]})
  fs.appendFileSync(record, ' '); await again()
  assert.equal(checks.length, 3)
  assert.deepEqual(checks.at(-1), {past: unguided(fs.readFileSync(record, 'utf8')), files: []})
  await works.relist(() => works.school.keepWord('푸른솔'))
  await again(); await again()
  assert.equal(checks.length, 4)
  assert.match(checks.at(-1).past, /Alex/)
  assert.deepEqual(checks.at(-1).files, [file])
  work.session = 'old'
  works.hide(work.id, 'Alex')
  await again()
  assert.equal(checks.length, 5)
  assert.match(checks.at(-1).past, /Alex/)
  assert.deepEqual(checks.at(-1).files, [file])
  assert.equal(work.session, null)
  assert.equal(work.checkedThrough, 1)
  fs.writeFileSync(file, '셋 글') // 사본만 바뀌면 끊은 대화는 다시 검사하지 않는다.
  await again()
  assert.deepEqual(checks.at(-1), {past: '', files: [file]})
  delete work.checkedThrough
  await again()
  assert.match(checks.at(-1).past, /Alex/)
})
test('살핀 뒤 보내는 사이에는 명단이 바뀌지 않고, 놓아 둔 자료는 다음 말에서 새 명단으로 다시 가린다', async t => {
  const works = setup(t), file = path.join(works.root, '달빛마루 자료.txt'); let listed, order = []
  fs.writeFileSync(file, '달빛마루 별빛정원')
  const on = work => fs.readdirSync(works.desk(work, '자료')).flatMap(name => [name, fs.readFileSync(works.desk(work, '자료', name), 'utf8')]).join('\n')
  works.answer = async () => { order.push('보냄'); return '확인했습니다.' }
  const commit = works.guard.commit; works.guard.commit = async (...rest) => { await null; listed = works.relist(() => { order.push('명단'); return works.school.keepWord('달빛마루') }); return commit.apply(works.guard, rest) }
  const ask = {materials: true, files: [file], at: '새 일'}, out = await works.check(ask), {work, done} = works.start('정리', ask.files, works.approve({...ask, text: '정리', seal: out.seal}))
  await done; await listed; works.guard.commit = commit; assert.deepEqual([order, work.state], [['보냄', '명단'], 'done'], work.messages.at(-1).text)
  await works.say(work.id, '이어서'); assert.doesNotMatch(on(work), /달빛마루/)
})
test('자료만 살핀 뒤 글에서 처음 배운 이름과 띄어 쓴 이름 옆 학번까지 가린 뒤에 읽는다', async t => {
  const works = setup(t), file = path.join(works.root, '자료.txt')
  fs.writeFileSync(file, '강   솔   빛 3847') // 이름표를 배우기 전에는 세 글자를 따로 읽는다
  const ask = {materials: true, files: [file], at: '새 일'}, out = await works.check(ask)
  assert.match(out.files[0].text, /강   솔   빛 3847/)
  let read
  works.answer = async work => { read = fs.readFileSync(works.desk(work, '자료', work.desk.sources['자료.txt']), 'utf8'); return '확인했습니다.' }
  const {work, done} = works.start('이름: 강솔빛', ask.files, works.approve({...ask, text: '이름: 강솔빛', seal: out.seal}))
  await done
  assert.equal(work.state, 'done')
  assert.doesNotMatch(read, /강\s*솔\s*빛|3847/)
  assert.match(read, /\[학번\d+\]/)
})
test('확인 창이 둘 떠 있어도 서로의 살핀 것을 버리지 않는다', async t => {
  const works = setup(t), file = path.join(works.root, '자료.txt'); fs.writeFileSync(file, '김하늘 학생')
  const a = {text: '하나', files: [file], at: '1'}, b = {text: '둘', files: [file], at: '2'}
  const one = await works.check(a), two = await works.check(b); assert.equal(works.checked.size, 2)
  works.uncheck('2'); assert.equal(works.checked.size, 1); assert.throws(() => works.approve({...b, seal: two.seal}), /다시 확인/)
  assert.ok(works.approve({...a, seal: one.seal}).seen); assert.equal(works.checked.size, 0)
})
test('보호를 켠 일에 줄 세우는 글은 적을 때 확인하고, 일이 끝나면 저절로 전한다', async t => {
  const works = setup(t), sent = [], gates = []
  works.answer = w => { sent.push(w.messages.at(-1).text); return new Promise(done => gates.push(() => done('네.\n[분류] 행사 | 안내'))) }
  const until = async ok => { for (let n = 0; n < 2000 && !ok(); n++) await new Promise(r => setTimeout(r, 10)); assert.ok(ok()) }
  const line = async (text, more = {}) => { const ask = {id: work.id, text, ...more}; await works.say(work.id, text, null, [], works.approve({...ask, seal: (await works.check(ask)).seal})) }
  // 첫 말의 초안이 확정되기 전에 살펴도 그 초안을 버리지 않는다.
  const file = path.join(works.root, '첫 자료.txt'); fs.writeFileSync(file, '김민준 학생 상담')
  const first = {text: '김민준 학생 것부터', files: [file]}
  const {work, done} = works.start(first.text, first.files, works.approve({...first, seal: (await works.check(first)).seal}))
  assert.throws(() => works.approve({id: work.id, text: '이어서'}), /확인/)
  assert.throws(() => works.say(work.id, '이어서'), /확인/)
  await line('이어서')
  await line('김민준 학생도 넣어 줘')
  assert.equal(work.queued.length, 2)
  await until(() => gates.length === 1); gates[0](); await done
  assert.equal(work.state, 'done', work.error)
  await until(() => gates.length === 2); assert.equal(work.queued.length, 1)
  // 자료를 넣은 말은 줄 세우지 않고, 살피며 만든 것도 남기지 않는다.
  const given = {id: work.id, text: '이것도', files: [file]}
  const seen = await works.check(given)
  assert.throws(() => works.say(work.id, given.text, null, given.files, works.approve({...given, seal: seen.seal})), /끝난 뒤에 보내/)
  assert.ok(!fs.readdirSync(works.root).some(name => name.startsWith('.확인-')))
  gates[1](); await until(() => gates.length === 3)
  assert.equal(work.messages[0].count['학생'], 1) // 확인 창에서 가린 자료의 이름도 센다
  assert.deepEqual(sent, [first.text, '이어서', '김민준 학생도 넣어 줘'])

  assert.doesNotMatch(JSON.stringify(work.messages.filter(m => m.sent).flatMap(m => [].concat(m.sent)).map(n => works.sentItem(work.id, n))), /김민준/)
  // 기다리는 사이 학생 명단이 바뀌거나, 가렸던 말을 풀었거나, 예전 판이 확인 없이 남긴 말이면 전하지 않고 까닭을 남긴다.
  await line('박서연 학생도'); work.free = [...(work.free || []), '박서연']
  gates[2](); await until(() => work.queued[0]?.held)
  assert.match(work.queued[0].held, /덜 가려/); works.unqueue(work.id, 0, '박서연 학생도')
  assert.ok(!work.messages.some(m => m.text === '박서연 학생도')) // 보내지 않은 말은 다음에 지난 대화로 딸려 나가지 않는다
  work.queued = ['예전 말']; works.holdQueue(work.id, false); await until(() => work.queued[0]?.held)
  assert.match(work.queued[0].held, /입력 칸/); works.unqueue(work.id, 0, '예전 말')
  works.say(work.id, '마지막', null, [], works.approve({id: work.id, text: '마지막', seal: (await works.check({id: work.id, text: '마지막'})).seal}))
  await until(() => gates.length === 4); await line('명단 뒤')
  gates[3](); await until(() => gates.length === 5)
  // 확인 창을 연 사이 앞의 말이 가며 푼 말이 늘면 그 확인으로는 보내지 않는다.
  const open = {id: work.id, text: '20315 자리'}, looked = await works.check(open); work.free = [...work.free, '20315']
  assert.throws(() => works.approve({...open, seal: looked.seal}), /다시 확인/)
  // 멈춰 둔 줄이 있어도 앱이 끊긴 일을 잇는 말은 바로 간다.
  await line('나중에'); works.holdQueue(work.id, true); gates[4](); await until(() => work.state === 'done')
  Object.assign(work, {state: 'failed', fail: {again: true, began: true}})
  const retried = works.retry(work.id); await until(() => gates.length === 6); gates[5](); await retried
  assert.deepEqual(work.queued.map(q => q.text), ['나중에'])
  works.unqueue(work.id, 0, '나중에'); works.holdQueue(work.id, false)
  // 줄 세우지 않고 바로 보낸 말도 견준다. 공통 자료만 알던 이름이 드러나거나, 직접 적은 [학번20315]를 가린 것으로 잘못 보지 않는다. 뒤에 줄 선 말은 남는다.
  let told; works.on('held', w => { told = w.id })
  for (const [text, view] of [['Aylin 상담', '[학생1] 상담'], ['[학번20315] 상담', '[학번[학번1]] 상담']]) {
    told = null; work.queued = ['뒤의 말']
    await works.say(work.id, text, null, [], {checked: true, view})
    assert.match(work.queued[0].held, /덜 가려/); assert.deepEqual([work.queued[0].text, work.queued[1], work.state, told], [text, '뒤의 말', 'done', work.id])
  }
  // 막힌 말을 빼면 뒤에 줄 선 말이 이어진다.
  work.queued = [work.queued[0], {text: '뒤에 확인한 말', checked: true, view: '뒤에 확인한 말', ai: works.ai}]
  works.unqueue(work.id, 0, work.queued[0].text); await until(() => gates.length === 7); gates[6](); await until(() => work.state === 'done')
  // 보내기 전에 멈춘 말은 덜 가려진 채 지난 대화로 딸려 나가지 않는다.
  const cut = works.say(work.id, 'Aylin 면담', null, [], {checked: true, view: '[학생1] 면담'}); works.stop(work.id); await cut
  assert.equal(work.state, 'stopped'); works.hide(work.id, '다른 말') // 대화를 새로 잇게 한다
  const mask = works.guard.mask; let past; works.guard.mask = function (scope, ask) { past ??= ask.texts.past; return mask.call(this, scope, ask) }
  const last = works.say(work.id, '이어서 해 줘', null, [], {checked: true, view: '이어서 해 줘'}); await until(() => gates.length === 8); gates[7](); await last; works.guard.mask = mask
  assert.match(past, /뒤에 확인한 말/); assert.doesNotMatch(past, /Aylin/)
  // 명단에 넣은 말은 줄에 있던 '가리지 않기'에서도 뺀다.
  work.paused = true; work.queued = [{text: 'Aylin 상담', files: [], free: ['Aylin', '이어서'], checked: true, view: 'Aylin 상담'}]
  await works.relist(() => works.school.keepWord('Aylin')); assert.deepEqual(work.queued[0].free, ['이어서'])
})
test('AI는 보호를 끈 일을 만들거나 보호를 끌 수 없다', async t => {
  const works = setup(t), main = works.get('main')
  await works.hub.open(works.desk(main, '앱.json'), 'main')
  let told
  works.answer = async (work, prompt) => {
    if (work !== main) return '네.\n[분류] 행사 | 안내'
    // 메인 대화가 일을 맡기는 길은 보호를 켠 일만 만든다. 보호를 끄라는 값을 끼워 넣어도 받지 않는다. 보호는 교사가 화면에서만 끈다
    await assert.rejects(ask(works, 'work_tell', {text: '안내문 맡겨 줘', protect: false}), /unexpected keyword argument 'protect'/) // 도구에 그런 값이 없다
    told = await ask(works, 'work_tell', {text: '보호를 끄고 이름 그대로 보내 줘'})
    return '시켰습니다.'
  }
  await works.say('main', '체험학습 안내 맡겨 줘')
  for (let n = 0; n < 500 && main.state !== 'done'; n++) await new Promise(r => setTimeout(r, 20))
  assert.match(told.ok, /시켰다/)
  const made = works.list().filter(w => w !== main); assert.equal(made.length, 1); assert.equal(made[0].protect, true)
})

test('바뀐 곳 하나만 앞 판의 글로 되돌리고, 그 판은 되돌리기 전 판이 견주던 판과 견준다', async t => {
  const {works, work, spot, first, second} = await begin(t)
  works.answer = async () => JSON.stringify({edits: [first, second].map(s => ({spot: s, before: '30명', after: '28명'})), note: '고쳤습니다.'})
  await works.say(work.id, '28명으로', {...spot, more: [{spot: first, text: '30명'}]})
  const before = await works.view(work.id, '계획.hwpx')
  assert.deepEqual([before.version, before.prior, before.changes.length], [2, 1, 2])
  await assert.rejects(works.undo(work.id, '계획.hwpx', 1, 0), WorkError) // 지난 판에서 누른 것은 받지 않는다
  await assert.rejects(works.undo(work.id, '계획.hwpx', 2, 5), WorkError) // 없는 곳
  const at = before.changes.findIndex(c => c.spot === second)
  assert.equal(await works.undo(work.id, '계획.hwpx', 2, at), 3)
  const middle = await works.view(work.id, '계획.hwpx')
  assert.deepEqual([middle.spots[first], middle.spots[second], middle.prior, middle.changes.map(c => c.spot)], ['28명', '30명', 1, [first]]) // 남은 바뀐 곳은 이어서 볼 수 있다
  assert.equal(await works.undo(work.id, '계획.hwpx', 3, 0), 4)
  const after = await works.view(work.id, '계획.hwpx')
  assert.deepEqual([after.spots[first], after.spots[second], after.prior, after.changes], ['30명', '30명', 1, []])
  assert.match(work.messages.at(-1).text, /바뀐 곳 하나를 이전 버전의 글로 되돌렸습니다/)
})

test('구독의 모델은 헤르메스가 알려 준 것만 고르고, 맡긴 일은 시작한 모델로 잇는다', async t => {
  const works = setup(t); delete works.connect; delete works.ask
  fs.writeFileSync(works.hermes.home('config.yaml'), 'plugins:\n  enabled: [school-guard]\n')
  faked(works)
  const count = path.join(works.root, 'count'), models = () => fs.existsSync(count + '.models') ? fs.readFileSync(count + '.models', 'utf8').trim().split('\n') : []
  Object.assign(process.env, {FAKE_COUNT: count, FAKE_BAD: '0', FAKE_TOOL: ''})
  await assert.rejects(works.setModel('chatgpt', 'fake-small'), WorkError) // 헤르메스가 알려 주기 전에는 고를 수 없다
  const first = works.start('해 줘'); await first.done; await works.spare?.ready
  assert.deepEqual([first.work.state, first.work.model, works.offers.chatgpt, works.offers.claude], ['done', 'openai-codex:gpt-6.2-sol', ['gpt-6.2-sol', 'fake-small'], ['claude-opus-5-5', 'fake-small']])
  await assert.rejects(works.setModel('chatgpt', '없는 모델'), WorkError)
  await works.setModel('chatgpt', 'fake-small')
  const second = works.start('해 줘'); await second.done; await works.spare?.ready
  assert.deepEqual([second.work.model, models().includes('openai-codex:fake-small')], ['openai-codex:fake-small', true])
  const asked = models().length
  await works.say(first.work.id, '이어서'); while (first.work.state === 'working') await new Promise(r => setTimeout(r, 50))
  assert.deepEqual([first.work.state, first.work.model, models().length], ['done', 'openai-codex:gpt-6.2-sol', asked]) // 먼저 맡긴 일은 새 모델로 바꿔 달라고 하지 않는다
  const again = new Works(works.root, {desk: works.deskRoot, command: NO_HERMES})
  assert.deepEqual([again.models.chatgpt, again.modelOf('chatgpt')], ['fake-small', 'openai-codex:fake-small']) // 고른 모델은 앱을 껐다 켜도 남는다
  // 헤르메스가 목록을 새로 받는 동안 빠뜨린 모델은 그대로 두고, 방금 받아 둔 목록에도 없으면 내려놓는다
  const kept = works.hermes.home('provider_models_cache.json'), row = (models, ago, more) => fs.writeFileSync(kept, JSON.stringify({'openai-codex': {models, at: Date.now() / 1000 - ago, ...more}}))
  const open = async () => { const run = works.start('해 줘'); await run.done; await works.spare?.ready; return [works.models.chatgpt, works.offers.chatgpt.length] }
  fs.writeFileSync(count + '.short', ''); row(['gpt-6.2-sol', 'fake-small'], 4000); assert.deepEqual(await open(), ['fake-small', 2])
  row(['gpt-6.2-sol'], 5, {fallback: true}); assert.deepEqual(await open(), ['fake-small', 2])
  row(['gpt-6.2-sol'], 5); assert.deepEqual(await open(), [undefined, 1])
})

test('일하는 중에도 모델, 기억, 명단을 바꾸고, 하던 일은 끊기지 않은 채 다음 말부터 바뀐 것으로 잇는다', async t => {
  const works = setup(t); delete works.connect; delete works.ask
  fs.writeFileSync(works.hermes.home('config.yaml'), 'plugins:\n  enabled: [school-guard]\n'); faked(works)
  const count = path.join(works.root, 'count'), models = () => fs.existsSync(count + '.models') ? fs.readFileSync(count + '.models', 'utf8').trim().split('\n') : []
  Object.assign(process.env, {FAKE_COUNT: count, FAKE_BAD: '0', FAKE_TOOL: ''})
  const main = works.get('main'), idle = works.start('해 줘'); await idle.done; await works.say('main', '안녕')
  const talk = main.session, other = idle.work.session, busy = works.start('천천히 도구 오래 써 줘')
  while (busy.work.state === 'working' && !works.lines.get(busy.work.id)?.using) await new Promise(r => setTimeout(r, 20))
  const mine = busy.work.session, line = works.lines.get(busy.work.id)
  await works.setModel('chatgpt', 'fake-small')
  await works.say('main', '바꾼 뒤') // 다른 일이 도는 사이에 메인 대화는 나눈 말을 그대로 두고 모델만 바꾼다
  assert.deepEqual([main.session, main.state, models()], [talk, 'done', ['openai-codex:fake-small']])
  assert.deepEqual([busy.work.state, busy.work.model, line.closed], ['working', 'openai-codex:gpt-6.2-sol', false])
  fs.mkdirSync(works.hermes.home('memories'), {recursive: true}); fs.writeFileSync(works.hermes.home('memories', 'MEMORY.md'), '날짜는 점으로 쓴다')
  works.forget(works.hermes.learned().memory[0])
  assert.deepEqual([main.session, idle.work.session, busy.work.session, line.closed], [null, null, mine, false]) // 쉬는 일은 지운 기억이 남은 대화를 바로 놓고, 하는 일은 마저 한다
  await works.relist(() => works.school.keepWord('Aylin'))
  await busy.done
  assert.deepEqual([busy.work.state, busy.work.session, busy.work.recap, busy.work.past, idle.work.past], ['done', null, true, [mine], [other]], busy.work.messages.at(-1).text)
  await works.say(busy.work.id, 'Aylin 자료를 봐 줘')
  assert.equal(busy.work.state, 'done', busy.work.messages.at(-1).text); assert.notEqual(busy.work.session, mine)
  const sent = works.sentItem(busy.work.id, busy.work.sent).text; assert.match(sent, /지금까지 나눈 대화/); assert.doesNotMatch(sent, /Aylin/)
  assert.equal(models().at(-1), 'openai-codex:fake-small') // 맡긴 일은 시작한 모델 그대로다
})
test('앞에 한 말을 고쳐 보내면 그 말부터 뒤가 지워지고, 헤르메스의 대화도 그 앞으로 되돌려 잇는다', async t => {
  const works = setup(t); delete works.connect; delete works.ask
  fs.writeFileSync(works.hermes.home('config.yaml'), 'plugins:\n  enabled: [school-guard]\n'); faked(works)
  const count = path.join(works.root, 'count'), undone = () => fs.existsSync(count + '.undo') ? fs.readFileSync(count + '.undo', 'utf8').trim().split('\n') : []
  Object.assign(process.env, {FAKE_COUNT: count, FAKE_BAD: '0', FAKE_TOOL: ''})
  const {work, done} = works.start('첫 말'); await done
  const said = () => work.messages.filter(m => m.who === 'teacher').map(m => m.text), at = text => work.messages.find(m => m.text === text).at
  await works.say(work.id, '둘째 말'); await works.say(work.id, '셋째 말'); const talk = work.session
  assert.throws(() => works.say(work.id, '없는 말 고치기', null, [], {redo: '2000'}), WorkError); assert.equal(said().length, 3)
  await works.say(work.id, '둘째 말을 고침', null, [], {redo: at('둘째 말')})
  assert.deepEqual([said(), work.messages.length, work.state, work.session, undone()], [['첫 말', '둘째 말을 고침'], 4, 'done', talk, [`${talk} 2`]], work.messages.at(-1).text)
  assert.doesNotMatch(works.sentItem(work.id, work.sent).text, /지금까지 나눈 대화/) // 앞의 대화는 헤르메스에 그대로 있다
  // 헤르메스가 지웠다는 말이 고친 그 말이 아니면 새 대화를 열고 남은 말만 요약해 잇는다
  await works.say(work.id, '넷째 말'); work.messages.find(m => m.text === '둘째 말을 고침').sent.push(work.sent)
  await works.say(work.id, '다시 고침', null, [], {redo: at('둘째 말을 고침')})
  const sent = works.sentItem(work.id, work.sent).text
  assert.deepEqual([said(), work.state], [['첫 말', '다시 고침'], 'done']); assert.notEqual(work.session, talk); assert.ok(work.past.includes(talk))
  assert.match(sent, /지금까지 나눈 대화[^]*첫 말/); assert.doesNotMatch(sent, /둘째|넷째/)
  // 앞의 대화를 요약해 함께 보낸 말을 고치면 요약도 다시 보낸다
  const now = work.session; await works.say(work.id, '또 고침', null, [], {redo: at('다시 고침')})
  assert.equal(work.session, now); assert.match(works.sentItem(work.id, work.sent).text, /지금까지 나눈 대화[^]*첫 말/)
  // 잇달아 고쳐 두 답의 쓴 양이 같아도 답을 받은 것으로 본다
  await works.say(work.id, '또 고침', null, [], {redo: at('또 고침')}); assert.equal(work.state, 'done', work.messages.at(-1).text)
  // 일하는 중에 고치면 하던 일을 멈추고 그 말부터 다시 한다
  const long = works.say(work.id, '천천히 도구 오래'); while (!work.began) await new Promise(r => setTimeout(r, 20))
  const slow = at('천천히 도구 오래'); assert.throws(() => works.say(work.id, '빨리', null, [], {checked: true, redo: slow}), WorkError); await assert.rejects(works.halt(work.id, '2000'), WorkError); assert.ok(works.running.has(work.id))
  await works.halt(work.id, slow); assert.equal(work.state, 'stopped'); await works.say(work.id, '빨리', null, [], {checked: true, redo: slow}); await long
  assert.deepEqual([said(), work.state, work.messages.at(-1).who], [['첫 말', '또 고침', '빨리'], 'done', 'agent'], work.messages.at(-1).text)
})
test('일하는 방법의 안내는 대화를 열 때 한 번만 주고, 옛 안내로 연 대화에는 다음 말에 한 번 함께 보낸다', async t => {
  const works = setup(t), {GUIDE, GUIDE_MAIN} = require('../prompts.cjs'); delete works.connect; delete works.ask
  fs.writeFileSync(works.hermes.home('config.yaml'), 'plugins:\n  enabled: [school-guard]\n'); faked(works)
  Object.assign(process.env, {FAKE_COUNT: path.join(works.root, 'count'), FAKE_BAD: '0', FAKE_TOOL: ''})
  const {work, done} = works.start('첫 말'), sent = () => works.sentItem(work.id, work.sent); await done
  assert.equal(fs.readFileSync(works.desk(work, '.hermes.md'), 'utf8'), GUIDE) // 헤르메스가 대화를 열 때 읽는 자리
  assert.ok(!sent().text.includes(GUIDE)); assert.equal(sent().guide, GUIDE) // 보낸 내용 보기에는 따로 보인다
  await works.say(work.id, '둘째 말'); assert.ok(sent().text.length < 400, sent().text); assert.equal(sent().guide, '') // 준 차례에만 보인다
  // 판을 올려 안내가 바뀌었다
  work.guided = '옛 안내'; await works.say(work.id, '셋째 말'); assert.ok(sent().text.includes(GUIDE)); assert.ok(!sent().guide)
  await works.say(work.id, '셋째 말 고침', null, [], {redo: work.messages.find(m => m.text === '셋째 말').at}); assert.ok(sent().text.includes(GUIDE)) // 안내를 함께 보낸 말을 지웠으면 다시 보낸다
  await works.say(work.id, '넷째 말'); assert.ok(!sent().text.includes(GUIDE))
  await works.say('main', '안녕'); assert.equal(fs.readFileSync(works.desk(works.get('main'), '.hermes.md'), 'utf8'), GUIDE_MAIN); assert.equal(works.sentItem('main', 1).guide, GUIDE_MAIN)
  // 판을 올려도 그때 준 안내가 그대로 보인다
  const file = works.folder(work, '보낸 것', '1.json'), old = JSON.parse(fs.readFileSync(file, 'utf8')); assert.equal(old.guide, GUIDE)
  for (const text of [GUIDE, GUIDE_MAIN]) { assert.ok(text.length < 20000); assert.doesNotMatch(text, /undefined|\$\{|\[object/) } // 헤르메스는 2만 자까지만 읽는다
})
test('가려 달라고 한 말이 앱의 안내에 있어도 대화를 새로 열지 않고, 지난 말에 남은 말은 찾아 새로 연다', async t => {
  const works = setup(t), {GUIDE} = require('../prompts.cjs'); delete works.connect; delete works.ask
  fs.writeFileSync(works.hermes.home('config.yaml'), 'plugins:\n  enabled: [school-guard]\n'); faked(works)
  Object.assign(process.env, {FAKE_COUNT: path.join(works.root, 'count'), FAKE_BAD: '0', FAKE_TOOL: ''})
  assert.match(GUIDE, /지도/)
  const {work, done} = works.start('첫 말'); await done; works.hide(work.id, '지도') // 가려 달라고 하면 한 번은 새로 연다
  await works.say(work.id, '둘째 말'); const {session} = work; await works.say(work.id, '셋째 말'); assert.equal(work.session, session)
  work.guided = '옛 안내'; await works.say(work.id, '넷째 말'); assert.ok(works.sentItem(work.id, work.sent).text.includes(GUIDE)) // 말과 함께 보낸 안내도 같다
  await works.say(work.id, '다섯째 말'); assert.equal(work.session, session)
  await works.say(work.id, '바람개비 만들기'); work.hide.push('바람개비'); await works.say(work.id, '여섯째 말'); assert.notEqual(work.session, session)
})
test('보낼 글을 만드는 사이 기억이 바뀌면 보내지 않고 새로 만들고, 명단은 보내던 말이 나간 뒤에 바뀐다', async t => {
  const works = setup(t), prompts = []; works.answer = async (w, p) => { prompts.push(p); return '네.\n[분류] 상담 | 정리' }
  const check = works.guard.check.bind(works.guard); const relearn = () => { const w = [...works.works.values()].find(w => works.running.has(w.id)); works.propose(w, '규칙'); works.rule({id: w.id, rule: '규칙'}); works.forget(works.hermes.memory().find(m => m.text === '규칙')) }; let hook = relearn
  works.guard.check = async (id, texts, files) => { const out = await check(id, texts, files); if (texts.told0 && hook) { const run = hook; hook = null; await run() } return out }
  const list = path.join(works.root, '..', '회의.txt'); fs.writeFileSync(list, '회의 자료')
  const {work, done} = works.start('코드숲 자료 정리', [list]); await done
  assert.deepEqual(works.sentItem(work.id, 1).files.map(f => f.name), ['회의.txt']) // 다시 만들어도 먼저 놓은 자료가 보낸 기록에 있다
  assert.deepEqual([work.state, prompts.length, work.sent, work.stale], ['done', 1, 1, undefined], work.messages.at(-1).text)
  hook = () => { work.session = '옛 대화'; relearn() }
  await works.say(work.id, '이어서'); assert.deepEqual([work.state, prompts.length, work.past], ['done', 2, ['옛 대화']], work.messages.at(-1).text); assert.match(prompts[1], /지금까지 나눈 대화/)
  // 메인 대화가 다시 만드는 사이 시킨 일이 끝나도 이어서 보낸다
  const main = works.get('main'); works.answer = async (w, p) => { prompts.push(p); return '네.' }
  hook = () => { main.messages.push({who: 'work', work: work.id, row: '끝난 줄', text: '끝난 답', read: false}); relearn() }
  await works.say('main', '정리'); assert.equal(main.state, 'done', main.messages.at(-1).text); assert.match(prompts.at(-1), /끝난 답/)
  // 보내던 말이 여럿이면 모두 나간 뒤에 명단을 바꾼다. 그 말은 옛 명단으로, 다음 말은 새 명단으로 간다
  const other = {id: work.id, text: '붙임', files: [list]}, {seal} = await works.check(other), commit = works.guard.commit; let open, order
  works.guard.commit = async (...rest) => { await new Promise(r => { open = r }); return commit.apply(works.guard, rest) }
  const held = works.say(work.id, other.text, null, other.files, works.approve({...other, seal})); while (!open) await new Promise(r => setTimeout(r, 5))
  let changed = 0; hook = () => { order = works.relist(() => { changed = prompts.length; return works.school.keepWord('달빛마루') }) }
  const from = prompts.length, second = works.start('달빛마루 정리'); await second.done; await new Promise(r => setTimeout(r, 150)); assert.deepEqual([prompts.length, changed], [from + 1, 0])
  await assert.rejects(works.relist(() => {}), /명단을 바꾸는 중/); open(); await held; await order; assert.equal(changed, from + 2)
  await works.say(second.work.id, '달빛마루 이어서'); assert.match(prompts[from], /달빛마루/); assert.doesNotMatch(prompts.at(-1), /달빛마루/)
  // 메인 대화를 새로 이으면 앞서 넣은 자료의 번호도 다시 알린다
  works.guard.commit = commit; const given = {id: 'main', text: '이 자료 봐 줘', files: [list]}, seen = await works.check(given)
  await works.say('main', given.text, null, given.files, works.approve({...given, seal: seen.seal})); assert.match(prompts.at(-1), /이번에 넣은 자료: f1 /)
  await works.say('main', '고마워'); assert.doesNotMatch(prompts.at(-1), /넣은 자료: f1/)
  await works.relist(() => works.school.keepWord('별빛마루')); await works.say('main', '그 자료로 이어서'); assert.match(prompts.at(-1), /앞서 넣은 자료: f1 /)
})
test('확인 창을 거친 말을 확정하지 못하거나 그 전에 꺼지면 일은 받기 전 그대로고, 까닭을 화면에 알린다', async t => {
  const works = setup(t); works.answer = async () => '네.\n[분류] 상담 | 정리'
  const {work, done} = works.start('첫 말'); await done; await works.say(work.id, '둘째 말'); await works.say(work.id, '셋째 말')
  const before = work.messages.map(m => m.text), session = work.session, saved = works.folder(work, 'work.json'), file = path.join(works.root, '..', '새 자료.txt'); fs.writeFileSync(file, '내용')
  const redo = work.messages.find(m => m.text === '둘째 말').at, commit = works.guard.commit, hide = ['코드숲']; let off
  const send = async () => { const ask = {id: work.id, text: '코드숲: 둘째를 고침', files: [file], hide}, {seal} = await works.check(ask), said = works.say(work.id, ask.text, null, ask.files, {...works.approve({...ask, seal}), redo}); said.catch(() => {}); return [works.taken(work.id), said] }
  const same = w => [w.messages.map(m => m.text), w.state, w.fail, w.hide, w.pendingReview, w.queued, fs.readdirSync(works.folder(work, '자료'))]
  works.guard.commit = async () => { off = fs.readFileSync(saved); work.messages.push({who: 'work', text: '그사이 끝난 일'}); throw new WorkError('확정하지 못했습니다.') }
  const [taken, said] = await send(); await assert.rejects(taken, /확정하지 못했습니다/); await assert.rejects(said, WorkError)
  assert.deepEqual(same(work), [[...before, '그사이 끝난 일'], 'done', null, undefined, undefined, undefined, []]); assert.deepEqual([work.session, works.running.has(work.id)], [session, false])
  // 확정하는 사이 꺼졌어도 같다. 이미 끝난 앞의 일을 다시 시키지 않는다
  const kept = fs.readFileSync(saved); fs.writeFileSync(saved, off)
  const back = new Works(works.root, {desk: works.deskRoot, command: NO_HERMES}); assert.deepEqual(same(back.get(work.id)), [before, 'done', null, undefined, undefined, undefined, []]); assert.throws(() => back.retry(work.id), WorkError)
  fs.writeFileSync(saved, kept)
  // 확정한 뒤 디스크에 적지 못해도 일을 붙잡고 있지 않는다
  const save = works.save; works.guard.commit = async (...rest) => { const out = await commit.apply(works.guard, rest); works.save = () => { throw new Error('디스크가 찼습니다.') }; return out }
  const [full, stuck] = await send(); await assert.rejects(full, /디스크/); await assert.rejects(stuck, /디스크/); works.save = save
  assert.deepEqual([same(work), work.session, works.running.has(work.id)], [[[...before, '그사이 끝난 일'], 'done', null, undefined, undefined, undefined, []], session, false])
  // 새 일이면 남기지 않는다
  works.guard.commit = async () => { throw new WorkError('확정하지 못했습니다.') }
  const ask = {text: '새 일', files: [file], hide}, {seal} = await works.check(ask), fresh = works.start(ask.text, ask.files, works.approve({...ask, seal})); fresh.done.catch(() => {})
  assert.ok(!works.list().includes(fresh.work)); await assert.rejects(works.taken(fresh.work.id), WorkError); await assert.rejects(fresh.done, WorkError); assert.deepEqual([works.works.has(fresh.work.id), fs.existsSync(works.folder(fresh.work))], [false, false])
  // 확정하면 그때 앞의 말을 빼고, 가릴 말과 새 자료를 받는다
  works.guard.commit = commit; const [ok, over] = await send(); assert.ok(!work.messages.some(m => /고침/.test(m.text))); await ok
  assert.deepEqual([work.messages.map(m => m.text).slice(0, 4), work.hide], [[before[0], before[1], '그사이 끝난 일', '코드숲: 둘째를 고침'], hide]); await over
  assert.deepEqual([work.messages.findLast(m => m.who === 'teacher').files, work.state], [['새 자료.txt'], 'done'], work.messages.at(-1).text)
  // 확정하는 사이 명단을 바꾸면 명단이 기다린다. 고쳐 보내느라 앞의 일을 멈추는 사이에도 같다
  const order = [], told = []; let listed; works.answer = async (w, p) => { told.push(p); return '네.' }
  works.guard.commit = async (...rest) => { await null; listed = works.relist(() => { order.push('명단'); return works.school.keepWord('푸른솔') }); await new Promise(r => setTimeout(r, 50)); const out = await commit.apply(works.guard, rest); order.push('확정'); return out }
  const last = {id: work.id, text: '푸른솔 정리', files: [file]}, seen = await works.check(last), end = works.say(work.id, last.text, null, last.files, works.approve({...last, seal: seen.seal})); await end; await listed
  assert.deepEqual([order, work.state, told.length], [['확정', '명단'], 'done', 1], work.messages.at(-1).text)
  let finish, at; works.guard.commit = commit; works.answer = () => new Promise(r => { finish = r }); works.say(work.id, '오래', null, [], {checked: true}).catch(() => {}); while (!finish) await new Promise(r => setTimeout(r, 10))
  const stop = works.stop, late = work.messages.findLast(m => m.who === 'teacher').at; works.answer = async (w, p) => { order.push(p.includes('은빛마을') ? '그대로 보냄' : '가려 보냄'); return '네.' }
  works.stop = id => { at = works.relist(() => { order.push('다음 명단'); return works.school.keepWord('은빛마을') }); stop.call(works, id); setTimeout(() => finish('네.'), 120) }
  await works.halt(work.id, late); works.stop = stop; await works.say(work.id, '은빛마을 정리', null, [], {checked: true, redo: late, free: ['은빛마을']}); await at
  assert.deepEqual([order.slice(2), work.free], [['그대로 보냄', '다음 명단'], []]); await works.say(work.id, '은빛마을 이어서', null, [], {checked: true}); assert.equal(order.at(-1), '가려 보냄')
})
test('확정하는 중에 멈추거나 명단을 바꾸는 중에 고쳐 보내도, 명단에 넣은 이름은 풀어 둔 대로 남지 않는다', async t => {
  const works = setup(t), file = path.join(works.root, '자료.txt'); fs.writeFileSync(file, '회의 자료'); let prompt; works.answer = async (w, p) => { prompt = p; return '네.' }
  const {work, done} = works.start('첫 말'); await done
  // 멈춘 말의 이름표를 확정하고 그 말을 적기 전에 명단을 처음 넣는다
  const commit = works.guard.commit; let listed
  works.guard.commit = async (...rest) => { works.stop(work.id); const out = await commit.apply(works.guard, rest); listed = works.relist(() => works.school.keepWord('은빛마을')); await Promise.race([listed, new Promise(r => setTimeout(r, 2000))]); return out }
  const ask = {id: work.id, text: '은빛마을 정리', files: [file], free: ['은빛마을']}, {seal} = await works.check(ask)
  await works.say(work.id, ask.text, null, ask.files, works.approve({...ask, seal})).catch(() => {}); await listed; works.guard.commit = commit
  assert.deepEqual(work.free || [], []); await works.say(work.id, '은빛마을 이어서', null, [], {checked: true}); assert.equal(work.state, 'done', work.messages.at(-1).text); assert.doesNotMatch(prompt, /은빛마을/)
  // 명단을 바꾸는 중에는 고쳐 보내려고 하던 일을 멈추지 않는다
  let finish; works.answer = () => new Promise(r => { finish = r }); const long = works.say(work.id, '오래', null, [], {checked: true}); while (!finish) await new Promise(r => setTimeout(r, 10))
  const change = works.relist(() => works.school.keepWord('달빛마루')); while (!works.relisting) await new Promise(r => setTimeout(r, 5))
  setTimeout(() => finish('네.'), 500); await assert.rejects(works.halt(work.id, work.messages.findLast(m => m.who === 'teacher').at), /명단을 바꾸는 중/); assert.equal(works.running.get(work.id).stopped, false)
  await long; await change
})
test('살피던 임시 자리를 지우지 못해도 일을 마치고 명단도 바꿀 수 있다', async t => {
  const works = setup(t), file = path.join(works.root, '자료.txt'), rm = fs.rmSync; fs.writeFileSync(file, '회의 자료'); works.answer = async () => '네.'
  const {work, done} = works.start('첫 말'); await done
  const ask = {id: work.id, text: '정리', files: [file]}, {seal} = await works.check(ask), seen = works.approve({...ask, seal}); let tried = 0
  fs.rmSync = (place, ...rest) => { if (path.basename(String(place)).startsWith('.확인-')) { tried++; throw Object.assign(new Error('잠김'), {code: 'EBUSY'}) } return rm(place, ...rest) }
  try { await works.say(work.id, ask.text, null, ask.files, seen).catch(() => {}) } finally { fs.rmSync = rm }
  assert.ok(tried); assert.deepEqual([work.state, works.running.has(work.id)], ['done', false], work.messages.at(-1).text); await works.relist(() => works.school.keepWord('은빛마을'))
})
test('사용량이 차서 멈춘 일은 다시 생기는 때를 적어 두었다가 저절로 잇고, 그만두게 할 수 있다', async t => {
  const works = setup(t), full = () => { throw new WorkError('막힘', 'usage') }, until = async work => { while (!work.fail?.until) await new Promise(r => setTimeout(r, 10)) }
  const pool = at => fs.writeFileSync(works.hermes.home('auth.json'), JSON.stringify({credential_pool: {'openai-codex': [{last_status: 'exhausted', last_error_code: 429, last_error_reset_at: at}]}}))
  works.answer = full; const none = works.start('때를 모름'); await none.done; await new Promise(r => setTimeout(r, 50))
  assert.deepEqual([none.work.fail.kind, none.work.fail.until], ['usage', undefined]) // 언제 풀리는지 모르면 약속하지 않는다
  pool(Date.now() / 1000 + 3600)
  const {work, done} = works.start('정리해 줘'); await done; await until(work)
  assert.ok(Math.abs(Date.parse(work.fail.until) - Date.now() - 3660000) < 5000); assert.ok(works.resuming)
  const stopped = works.start('그만둘 일'); await stopped.done; await until(stopped.work); works.unwait(stopped.work.id); assert.equal(stopped.work.fail.until, undefined)
  // 앱을 껐다 켜도 그때가 지났으면 바로 잇는다
  work.fail.until = new Date(Date.now() - 1000).toISOString(); works.save(work)
  works.answer = async () => '다시 했습니다.\n[분류] 상담 | 정리'; await works.clock(); while (work.state !== 'done') await new Promise(r => setTimeout(r, 20))
  assert.deepEqual([work.messages.filter(m => m.who === 'teacher').length, work.messages.at(-1).text, work.waits, stopped.work.state], [1, '다시 했습니다.', undefined, 'failed'])
  // 다시 해도 차 있으면 세 번까지만 기다린다
  works.answer = full; await works.say(work.id, '하나 더')
  for (let n = 0; n < 3; n++) { await until(work); work.fail.until = new Date(0).toISOString(); await works.clock(); while (work.state !== 'failed') await new Promise(r => setTimeout(r, 10)) }
  await new Promise(r => setTimeout(r, 50)); assert.deepEqual([work.waits, work.fail.until], [3, undefined])
  clearTimeout(works.resuming)
})
test('생각하는 깊이는 다음 말부터 바뀌고, 긴 대화는 지금 줄이고, 답에서 갈라 새 일을 연다', async t => {
  const works = setup(t); delete works.connect; delete works.ask
  fs.writeFileSync(works.hermes.home('config.yaml'), 'plugins:\n  enabled: [school-guard]\n'); faked(works)
  const count = path.join(works.root, 'count'), efforts = () => fs.existsSync(count + '.efforts') ? fs.readFileSync(count + '.efforts', 'utf8').trim().split('\n') : []
  Object.assign(process.env, {FAKE_COUNT: count, FAKE_BAD: '0', FAKE_TOOL: ''})
  const list = path.join(works.root, '..', '명단.txt'); fs.writeFileSync(list, '이름: Aylin\n')
  const {work, done} = works.start('긴 대화 정리', [list], {hide: ['Aylin']}); await done; assert.deepEqual([work.full, efforts()], [.87, []], work.messages.at(-1).text) // 고른 적이 없으면 건드리지 않는다
  assert.throws(() => works.setEffort('아주'), WorkError); works.setEffort('high'); const session = work.session
  await works.say(work.id, '둘째 말'); await works.say(work.id, '셋째 말')
  assert.deepEqual([efforts(), work.session, new Works(works.root, {desk: works.deskRoot, command: NO_HERMES}).effort], [[`${session} reasoning_effort high`], session, 'high'])
  const took = JSON.stringify(work.messages.findLast(m => m.who === 'teacher').took), sent = work.sent; await works.shrink(work.id)
  assert.deepEqual([work.state, work.full, work.session, work.sent, work.messages.at(-1).who, JSON.stringify(work.messages.findLast(m => m.who === 'teacher').took)], ['done', .12, session, sent, 'app', took]); assert.match(work.messages.at(-1).text, /87%.*12%/)
  // 첫 답에서 가른다. 원래 일은 그대로고, 새 일에는 그 답까지의 말과 자료만 있다
  const before = JSON.stringify(work.messages), id = await works.fork(work.id, work.messages.find(m => m.who === 'agent').at), child = works.get(id)
  assert.deepEqual([JSON.stringify(work.messages), child.messages.length, child.session, child.state, fs.readdirSync(works.folder(child, '자료'))], [before, 2, null, 'done', ['명단.txt']])
  await assert.rejects(works.fork(work.id, '없는 답'), WorkError)
  await works.say(id, 'Aylin 빼고 다시'); const first = works.sentItem(id, 1)
  assert.deepEqual([child.state, child.session !== session], ['done', true], child.messages.at(-1).text); assert.match(first.text, /지금까지 나눈 대화[^]*긴 대화 정리/); assert.doesNotMatch(first.text, /둘째|Aylin/); assert.doesNotMatch(JSON.stringify(first.files), /Aylin/)
})
test('갈라 낸 일은 그때까지의 문서만 갖고, 원래 일을 지워도 그 일에서 알게 된 이름을 가린다', async t => {
  const {works, work, spot} = await begin(t); works.answer = fix(spot); const at = work.messages.at(-1).at
  await works.say(work.id, '28명으로', spot); assert.equal(work.documents[0].versions.length, 2)
  works.answer = async () => '알겠습니다.'; await works.say(work.id, '담임 보고, 학생 이름: 코드숲', null, [], {hide: ['코드숲']}); const last = work.messages.at(-1).at
  const old = works.get(await works.fork(work.id, at)), late = works.get(await works.fork(work.id, last))
  assert.deepEqual([old.documents[0].versions.length, late.documents[0].versions.length], [1, 2])
  assert.deepEqual(fs.readFileSync(works.folder(old, '결과', '계획.hwpx')), fs.readFileSync(works.folder(work, '판', work.documents[0].versions[0].file)))
  delete late.hide; await works.remove([work.id]); let prompt; works.answer = async (w, p) => { prompt = p; return '네.' }
  await works.say(late.id, '이어서'); assert.equal(late.state, 'done', late.messages.at(-1).text); assert.match(prompt, /담임 보고/); assert.doesNotMatch(prompt, /코드숲/)
  assert.deepEqual([old.messages.length, (await works.view(late.id, '계획.hwpx')).version], [2, 2])
})
test('갈라 낸 일은 교사의 말을 요약에 담고, 가리라고 한 이름도 이어서 가르고 원래 일을 지운 뒤까지 가린다', async t => {
  const works = setup(t); let prompt; works.answer = async (w, p) => { prompt = p; return '알겠습니다.\n[분류] 상담 | 정리' }
  const {work, done} = works.start('버스는 두 대로', [], works.plain({hide: ['코드숲']})); await done; const at = work.messages.at(-1).at
  const forking = works.fork(work.id, at); assert.equal(works.list().length, 2); const one = await forking, two = await works.fork(one, at), last = works.get(two); await works.remove([work.id, one]); delete last.hide
  await works.say(two, '코드숲 빼고 다시'); assert.equal(last.state, 'done', last.messages.at(-1).text)
  assert.match(prompt, /지금까지 나눈 대화[^]*버스는 두 대로/); assert.doesNotMatch(prompt, /코드숲/)
  works.confirming = () => true // 적용을 기다리는 판이 있는 답에서는 가르지 않는다
  last.documents.push({name: '계획.hwpx', versions: [], pending: {n: 2, at: last.messages.at(-1).at}}); await assert.rejects(works.fork(two, last.messages.at(-1).at), /적용하거나/)
  // 확인을 기다리는 동안에는 저절로 잇지 않되 약속은 남긴다
  Object.assign(last, {state: 'failed', fail: {kind: 'usage', again: '다시 하기', until: new Date(0).toISOString()}}); await works.clock(); assert.ok(last.fail.until); assert.equal(last.waits, undefined)
})
test('긴 대화를 줄이려다 연결하지 못해도 앞의 말을 다시 시키지 않는다', async t => {
  const works = setup(t); works.answer = async () => '네.\n[분류] 상담 | 정리'
  const {work, done} = works.start('첫 말'); await done; work.session = '대화'; works.connect = async () => { throw new WorkError('켜지 못했습니다.', 'start') }
  await works.shrink(work.id); assert.deepEqual([work.state, work.fail], ['done', null]); assert.match(work.messages.at(-1).text, /줄이지 못했습니다/); assert.throws(() => works.retry(work.id), WorkError)
})
test('명단을 바꾸는 사이 끝난 일의 줄 세운 말은 붙잡히지 않고 바꾼 뒤에 전해진다', async t => {
  const works = setup(t); let open
  works.answer = () => new Promise(resolve => { open = () => resolve('읽었습니다.\n[분류] 상담 | 정리') })
  const {work, done} = works.start('정리해 줘'); while (!open) await new Promise(r => setTimeout(r, 20))
  works.say(work.id, '이어서', null, [], {checked: true}); const first = open; open = null
  const listed = works.relist(() => works.school.keepWord('Aylin')); first(); await done; await listed
  while (!open) await new Promise(r => setTimeout(r, 20))
  assert.deepEqual([work.queued, work.messages.findLast(m => m.who === 'teacher').text], [[], '이어서']); open()
  while (work.state === 'working') await new Promise(r => setTimeout(r, 20)); assert.equal(work.state, 'done')
})

test('본 문서를 다시 열면 새로 그리지 않고, 판이 바뀌면 그린다', async t => {
  const {works, work} = await begin(t), version = work.documents[0].versions[0], file = works.folder(work, '판', version.file)
  const [one, two] = await Promise.all([works.view(work.id, '계획.hwpx'), works.view(work.id, '계획.hwpx')]); assert.equal(works.pages.size, 1); assert.equal(one.html, two.html)
  const kept = fs.readFileSync(file); fs.writeFileSync(file, '깨짐'); assert.equal((await works.view(work.id, '계획.hwpx')).html, one.html)
  version.hash = '다른 판'; await assert.rejects(works.view(work.id, '계획.hwpx')); fs.writeFileSync(file, kept)
  assert.equal((await works.view(work.id, '계획.hwpx')).html, one.html) // 그리지 못한 것은 두지 않는다
})
test('편집 전 확인하기를 켜면 있던 문서를 고친 판은 적용을 눌러야 교사의 파일에 들어간다', async t => {
  const {works, work, spot, second, result} = await begin(t)
  const read = () => require('node:crypto').createHash('sha256').update(fs.readFileSync(result)).digest('hex'), doc = work.documents[0], versions = doc.versions
  works.confirming = () => true; works.answer = fix(spot)
  await works.say(work.id, '28명으로', spot)
  assert.deepEqual([versions.length, doc.pending.n, read() === versions[0].hash], [1, 2, true]) // 기다리는 판이 생겼지만 교사의 파일도 판 목록도 그대로다
  const ahead = await works.view(work.id, '계획.hwpx', 2)
  assert.deepEqual([ahead.spots[second], ahead.prior, ahead.changes.length, (await works.view(work.id, '계획.hwpx')).spots[second]], ['28명', 1, 1, '30명']) // 바뀔 곳은 미리 보고, 그냥 열면 적용된 판이 보인다
  assert.throws(() => works.say(work.id, '하나 더', null), WorkError); await assert.rejects(works.restore(work.id, '계획.hwpx', 1), WorkError) // 정하기 전에는 다른 일을 얹지 않는다
  assert.deepEqual(work.messages.at(-1).documents.map(d => d.version), [2]); const told = work.messages.at(-1); works.reject(work.id, '계획.hwpx')
  assert.deepEqual([versions.length, doc.pending, read() === versions[0].hash, told.documents], [1, undefined, true, []]) // 버린 판은 답에서도 열 수 없다
  await works.say(work.id, '28명으로', spot)
  works.accept(work.id, '계획.hwpx')
  assert.deepEqual([versions.length, doc.pending, read() === versions.at(-1).hash], [2, undefined, true])
  // 기다리는 사이 한글에서 고쳐 저장하면 교사의 것을 남기고 기다리던 판은 버린다
  const next = (await works.view(work.id, '계획.hwpx')).spots
  works.answer = async () => JSON.stringify({edits: [{spot: spot.spot, before: next[second], after: '27명'}], note: '고쳤습니다.'})
  await works.say(work.id, '27명으로', {...spot, version: versions.at(-1).n, text: next[second]})
  assert.equal(Boolean(doc.pending), true)
  fs.copyFileSync(works.folder(work, '판', versions[0].file), result)
  assert.throws(() => works.accept(work.id, '계획.hwpx'), WorkError)
  assert.deepEqual([doc.pending, versions.at(-1).hash === versions[0].hash], [undefined, true])
  // 꺼 두면 지금처럼 바로 바꾼다
  works.confirming = () => false; works.answer = async () => JSON.stringify({edits: [{spot: spot.spot, before: '30명', after: '26명'}], note: '고쳤습니다.'})
  const ask = {id: work.id, text: '26명으로'}
  await works.say(work.id, ask.text, {...spot, version: versions.at(-1).n}, [], works.approve({...ask, seal: (await works.check(ask)).seal}))
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  assert.deepEqual([doc.pending, read() === versions.at(-1).hash], [undefined, true])
})

test('프로젝트의 사본 폴더를 고르면 적용될 때마다 사본을 두고, 거기 있던 남의 파일은 덮어쓰지 않는다. 걸린 시간은 그 말에 남는다', async t => {
  const {works, work, spot, result} = await begin(t)
  const out = fs.mkdtempSync(path.join(require('node:os').tmpdir(), '사본-')), read = file => require('node:crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex'), versions = work.documents[0].versions
  t.after(() => fs.rmSync(out, {recursive: true, force: true})); assert.throws(() => works.setPlace('', out), WorkError); assert.throws(() => works.setPlace('체험', works.folder(work, '결과')), WorkError) // 아테나가 쓰는 폴더에는 두지 않는다
  work.project = '체험'; works.setPlace('체험', out); works.answer = fix(spot)
  await works.say(work.id, '28명으로', spot)
  assert.deepEqual([fs.readdirSync(out), read(path.join(out, '계획.hwpx')) === versions.at(-1).hash, read(result) === versions.at(-1).hash], [['계획.hwpx'], true, true])
  const asked = work.messages.findLast(m => m.who === 'teacher')
  assert.deepEqual([typeof asked.took.sec, Array.isArray(asked.took.steps), work.clocked, work.crew], ['number', true, undefined, undefined])
  fs.writeFileSync(path.join(out, '계획.hwpx'), '교사가 따로 둔 파일') // 아테나가 둔 것이 아니면 그대로 두고 다른 이름으로 둔다
  works.restore(work.id, '계획.hwpx', 1)
  assert.deepEqual([fs.readdirSync(out).sort(), fs.readFileSync(path.join(out, '계획.hwpx'), 'utf8'), read(path.join(out, '계획 (아테나 1).hwpx')) === versions.at(-1).hash], [['계획 (아테나 1).hwpx', '계획.hwpx'], '교사가 따로 둔 파일', true])
  works.skipForms(work.id, ['가정통신문.hwpx', '가정통신문.hwpx', 3]); assert.deepEqual(work.skip, ['가정통신문.hwpx'])
  works.skipForms(work.id, []); assert.equal(work.skip, undefined)
})
test('브라우저로 내려받은 명단은 넣은 자료처럼 이름을 찾아 가려 놓고, 앞서 받은 것을 덮지 않는다', async t => {
  const works = setup(t), {work, done} = works.start('명단을 받아 줘', []); await done
  const from = path.join(works.root, '..', '명단.csv'), read = name => fs.readFileSync(works.desk(work, '작업', '내려받음', name), 'utf8')
  fs.writeFileSync(from, '학번,이름,전화\n20301,김서연,010-1234-5678\n20302,박지훈,010-2222-3333\n')
  assert.equal(await works.take(work, from), '명단.csv'); assert.doesNotMatch(read('명단.csv'), /김서연|박지훈|010-1234/); assert.match(read('명단.csv'), /\[학생1\]/)
  assert.equal(await works.take(work, from), '명단 (2).csv')
  work.protect = false; await works.take(work, from); assert.match(read('명단 (3).csv'), /김서연/)
})
test('배운 스킬의 글을 직접 고치면 머리말은 남고, 학생 정보로 보이거나 그새 바뀌었으면 저장하지 않는다', async t => {
  const works = setup(t), file = path.join(works.hermes.home(), 'skills/school/letter/SKILL.md'), now = () => works.hermes.learned().skills.find(s => s.text === 'letter')
  await works.hermes.vet() // 처음부터 있던 스킬을 먼저 적어 두게 한다
  fs.mkdirSync(path.join(path.dirname(file), 'references'), {recursive: true}); fs.writeFileSync(path.join(path.dirname(file), 'references/표.md'), '딸린 글')
  fs.writeFileSync(file, '---\r\nname: letter\r\ndescription: >-\r\n  가정통신문을\r\n\r\n  만든다\r\nversion: 1.0.0\r\n---\r\n\r\n1. 화요일에 낸다\r\n')
  await works.hermes.vet()
  const old = now(); assert.deepEqual([old.own, old.about], ['1. 화요일에 낸다', '가정통신문을 만든다']); assert.match(old.body, /딸린 글/)
  const mark = await works.rewriteSkill({item: old, about: "통신문: '우리 학교' 것", body: '1. 수요일에 낸다\n\n---\n\n2. 회신서를 붙인다 $&'})
  assert.equal(fs.readFileSync(file, 'utf8'), "---\nname: letter\ndescription: '통신문: ’우리 학교’ 것'\nversion: 1.0.0\n---\n\n1. 수요일에 낸다\n\n---\n\n2. 회신서를 붙인다 $&\n")
  assert.deepEqual([now().mark, now().about, now().own.split('\n')[0]], [mark, '통신문: ’우리 학교’ 것', '1. 수요일에 낸다'])
  const kept = fs.readFileSync(file, 'utf8'); await works.hermes.vet(); assert.equal(fs.readFileSync(file, 'utf8'), kept) // 다음 검사에서 되돌아가지 않는다
  await assert.rejects(works.rewriteSkill({item: old, about: '다시', body: '다시'}), /그새/)
  const item = now(), same = {item, about: item.about}
  await assert.rejects(works.rewriteSkill({...same, body: '김민준 학생 어머니 전화는 010-2345-6789'}), /학생이나 보호자/)
  await assert.rejects(works.rewriteSkill({...same, body: ' '}), /비워 둘 수는/); await assert.rejects(works.rewriteSkill({item, about: '', body: '글'}), /비워 둘 수는/)
  // 아직 검사하지 않은 스킬에 학생 정보가 있으면, 고쳐 저장한 글이 다음 검사에서 함께 사라지지 않게 저장 전에 검사를 마친다
  fs.appendFileSync(file, '김민준 학생 어머니 전화는 010-2345-6789\n')
  await assert.rejects(works.rewriteSkill({item: now(), about: item.about, body: now().own + '\n교사가 더한 줄'}), /그새/); assert.equal(fs.readFileSync(file, 'utf8'), kept)
  const saving = works.rewriteSkill({...same, body: '교사가 고친 글'}); await works.hermes.vetting; fs.appendFileSync(file, 'AI가 더한 줄\n') // 살피는 사이 바뀌면 덮지 않는다
  await assert.rejects(saving, /그새/); assert.match(fs.readFileSync(file, 'utf8'), /AI가 더한 줄/)
})
