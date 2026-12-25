// 일한 과정을 차례대로 펴 보기. 정해진 답을 넣은 회귀 시험이고 실제 AI 결과가 아니다.
const test = require('node:test'), assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
delete process.env.SCHOOL_ENGINE_HOME
const school = process.env.HWPX_SCHOOL_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'school-')); test.after(() => fs.rmSync(school, {recursive: true, force: true}))
const {Works, document, status} = require('../work.cjs'), {Trail, row, head} = require('../steps.cjs')
test.after(() => document.rest())
const OFFICE = 'mcp__editor_school_office_12ab34cd__'
const root = (t, close = () => {}) => { const at = fs.mkdtempSync(path.join(os.tmpdir(), 'steps-')); t.after(async () => { await close(); fs.rmSync(at, {recursive: true, force: true, maxRetries: 5}) }); return at }
const told = u => { const r = row(u); return [head(r, status), r.code, r.tail, r.bad] }

test('쓴 도구를 교사의 말로 적고, 돌린 것은 명령과 결과 끝을, 실패는 실패로 보인다', () => {
  assert.deepEqual(told({name: 'terminal', args: {command: 'python 합계.py'}, result: {output: '1\n2\n3\n4\n5\n6\n', exit_code: 0}}), ['명령을 돌림: python 합계.py', undefined, '2\n3\n4\n5\n6', undefined])
  assert.deepEqual(told({name: 'terminal', args: {command: 'cd 자료\nls'}, result: {output: '', error: '없는 폴더', exit_code: 1}}), ['명령을 돌림', 'cd 자료\nls', '없는 폴더', true])
  assert.deepEqual(told({name: OFFICE + 'code_run', args: {code: 'print(1)'}, result: {result: '1'}}), ['코드를 돌림: print(1)', undefined, '1', undefined])
  assert.deepEqual(told({name: OFFICE + 'code_run', args: {code: 'print(x)'}, result: {error: "NameError: name 'x'"}}), ['코드를 돌림: print(x)', undefined, "NameError: name 'x'", true])
  assert.deepEqual(told({name: 'read_file', args: {path: 'C:\\일\\명단.xlsx'}, result: {content: '긴 글'}}), ['문서를 읽음: 명단.xlsx', undefined, undefined, undefined])
  assert.deepEqual(told({name: OFFICE + 'sheet_build', args: {filename: '예산표.xlsx', sheets: []}, result: {result: '만듦'}}), ['엑셀을 만듦: 예산표.xlsx', undefined, undefined, undefined])
  assert.deepEqual(told({name: 'web_search', args: {query: '경주 날씨'}, result: {data: {web: [{url: 'https://a.example/1'}, {url: 'https://b.example/2'}]}}}), ['웹에서 찾음: 경주 날씨', undefined, 'https://a.example/1\nhttps://b.example/2', undefined])
  assert.deepEqual(told({name: 'web_extract', args: {urls: ['https://a.example/1']}, result: '실패: 열지 못했다'}), ['웹에서 찾음: https://a.example/1', undefined, '실패: 열지 못했다', true])
  assert.deepEqual(told({name: 'tool_call', args: {name: OFFICE + 'file_read', arguments: {path: '자료/안내.txt'}}, result: {result: '글'}}), ['자료를 읽음: 안내.txt', undefined, undefined, undefined])
  assert.equal(row({name: 'skill_view', args: {name: 'x'}, result: ''}), null)
})
test('긴 명령과 결과는 잘라 두고, 자른 자리에 가명을 반쪽으로 남기지 않는다', () => {
  const long = row({name: OFFICE + 'code_run', args: {code: '표시 [학생12] '.repeat(500)}, result: {result: '[학생12] 값 '.repeat(500)}})
  assert.ok(JSON.stringify(long).length < 1500); assert.doesNotMatch(long.code.replaceAll('[학생12]', '') + long.tail.replaceAll('[학생12]', ''), /\[|\]/)
})
test('도구 기록은 다 적힌 줄만 이어 읽고, 도중에 한 말을 그 자리에 끼운다', t => {
  const file = path.join(root(t), 'a.used'), trail = new Trail(file), add = text => fs.appendFileSync(file, text), line = q => JSON.stringify({name: 'web_search', args: {query: q}, result: ''}) + '\n'
  assert.deepEqual(trail.read(), []); trail.said('먼저 찾아보겠습니다.'); add(line('가') + line('나').slice(0, 20))
  assert.deepEqual(trail.read().map(r => r.said || r.what), ['먼저 찾아보겠습니다.', '가'])
  add(line('나').slice(20)); trail.said('다음은 표입니다.'); trail.start('t', 'terminal: ls', '$ ls 자료')
  assert.deepEqual(trail.read().map(r => r.said || r.what), ['먼저 찾아보겠습니다.', '가', '나', '다음은 표입니다.', 'ls 자료']); assert.equal(trail.read().at(-1).on, true)
  trail.done('t'); assert.equal(trail.read().length, 4)
})
function setup(t) {
  const at = root(t, async () => { await works.closeLines(); await works.guard.close() }); Object.assign(process.env, {FAKE_COUNT: path.join(at, 'count'), FAKE_BAD: '0', FAKE_TOOL: ''})
  fs.mkdirSync(path.join(at, 'desk/engine'), {recursive: true}); fs.writeFileSync(path.join(at, 'desk/engine/config.yaml'), 'model: {}\n')
  const works = new Works(path.join(at, 'works'), {desk: path.join(at, 'desk'), command: [process.execPath, path.join(__dirname, 'fake-acp.cjs')]})
  works.hermes.waking = Promise.resolve(); fs.writeFileSync(works.hermes.home('config.yaml'), 'plugins:\n  enabled: [school-guard]\n')
  for (const name of ['school-main', 'school-office', 'hwpx-school', 'hwpx-tools', 'browser']) works.tools.lists.set(name, {made: Promise.resolve({tools: []})})
  return works
}
test('보호를 켠 일에서 하는 동안과 끝난 뒤에 같은 것을 원래 이름으로 펴 보고, 다음 말에는 싣지 않는다', async t => {
  const works = setup(t)
  const {work, done} = works.start('김민준 학생 상담을 천천히 도구 오래 정리해 줘', [], {hide: ['김민준']})
  await new Promise((resolve, reject) => { const look = setInterval(() => { if (work.began) { clearInterval(look); resolve() } else if (work.state === 'failed') { clearInterval(look); reject(new Error(JSON.stringify(work.fail))) } }, 50) })
  const fake = (await works.pairs(work.id)).find(p => p.real === '김민준').fake
  fs.appendFileSync(path.join(works.hermes.home('school-agent', '대화'), work.session + '.used'), JSON.stringify({name: OFFICE + 'code_run', args: {code: `print("${fake}")`}, result: {result: fake}}) + '\n')
  const live = await works.steps(work.id)
  assert.deepEqual(live.map(r => r.head), ['코드를 돌림: print("김민준")', '웹에서 찾는 중: 날씨']); assert.equal(live[1].on, true); assert.equal(live[0].tail, '김민준')
  await done; assert.equal(work.state, 'done')
  assert.deepEqual((await works.steps(work.id, work.messages[0].sent)).map(r => [r.head, r.tail]), [['코드를 돌림: print("김민준")', '김민준']])
  assert.doesNotMatch(fs.readFileSync(works.folder(work, '일한 과정', '1.json'), 'utf8'), /김민준/); assert.doesNotMatch(fs.readFileSync(works.folder(work, 'work.json'), 'utf8'), /print/)
  await works.say(work.id, '또'); assert.doesNotMatch(JSON.stringify({...works.sentItem(work.id, 2), used: []}), /print/)
  fs.rmSync(works.folder(work, '일한 과정'), {recursive: true}) // 이 기능이 없던 때의 일
  assert.equal((await works.steps(work.id, [1]))[0].head, '코드를 돌림: print("김민준")')
  assert.deepEqual(await works.steps(work.id, [99]), [])
  const file = works.folder(work, '보낸 것', '1.json'), kept = JSON.parse(fs.readFileSync(file, 'utf8')); kept.used.push({name: 'memory', args: {}, result: {}, after: true}); fs.writeFileSync(file, JSON.stringify(kept))
  assert.equal((await works.steps(work.id, [1])).length, 1) // 답한 뒤에 스스로 배운 것(after)은 이 말의 과정이 아니다
})
test('도구 앞에서 한 말이 답이 되면 과정에 또 적지 않고, 정리 블록과 분류 줄은 과정에 보이지 않는다', async t => {
  const works = setup(t), {work, done} = works.start('기억만 하고 끝내 줘'); await done
  assert.equal(work.state, 'done', work.fail?.text); assert.equal(work.messages.at(-1).text, '표를 만들었습니다.')
  assert.deepEqual((await works.steps(work.id, 1)).map(r => r.said), ['먼저 살펴보겠습니다.'])
})
test('과정을 적지 못해도 받은 답은 남는다', async t => {
  const works = setup(t), {work, done} = works.start('기억만 하고 끝내 줘'), errors = t.mock.method(console, 'error', () => {})
  fs.writeFileSync(works.folder(work, '일한 과정'), '폴더 자리의 파일'); await done
  assert.equal(work.state, 'done', work.fail?.text); assert.equal(work.messages.at(-1).text, '표를 만들었습니다.'); assert.ok(errors.mock.callCount())
})
test('교사에게 묻기만 한 기억과 규칙은 과정에 없고, 가리개가 보류한 요청은 안 된 것으로 보인다', () => {
  for (const name of ['memory_held', 'school_rule']) assert.equal(row({name, args: '[취향] 표는 v1.docx처럼', result: ''}), null)
  assert.equal(row({name: 'web_search', args: {}, result: '개인정보를 확인할 수 없어 도구 요청 또는 결과 전달을 보류했다.'}).bad, true)
})
test('줄이 많으면 뒤의 것만 남기고 앞에서 몇 개를 줄였는지 맨 앞에 알린다', async t => {
  const at = root(t), trail = new Trail(path.join(at, 'a.used')), add = (from, to) => fs.appendFileSync(trail.file, Array.from({length: to - from}, (_, k) => JSON.stringify({name: 'web_search', args: {query: `q${from + k}`}, result: ''}) + '\n').join(''))
  add(0, 80); assert.equal(trail.read()[0].what, 'q0')
  add(80, 100); trail.read(); add(100, 130); trail.said('다 찾았습니다.'); const rows = trail.read()
  assert.deepEqual([rows.length, rows[0], rows[1].what, rows.at(-1).said], [81, {cut: 51}, 'q51', '다 찾았습니다.'])
  // 한 말이 여러 번에 나뉘어 갔으면 적어 둔 것을 이을 때 또 줄인다
  const works = setup(t), work = works.get('main'), file = n => works.folder(work, '일한 과정', `${n}.json`)
  fs.mkdirSync(path.dirname(file(1)), {recursive: true}); fs.writeFileSync(file(1), JSON.stringify(rows)); fs.writeFileSync(file(2), JSON.stringify([{said: '더 봅니다.'}]))
  const shown = await works.steps(work.id, [1, 2]); assert.deepEqual([shown.length, shown[0], shown[1].head, shown.at(-1).said], [81, {cut: 52}, '웹에서 찾음: q52', '더 봅니다.'])
})
