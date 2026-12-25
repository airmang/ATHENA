// 하던 대화의 개인정보 보호를 켜고 끄기. AI 자리에 정해진 답을 넣은 회귀 시험이다. 이름은 모두 지어낸 것이다.
const test = require('node:test'), assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const {execFileSync} = require('node:child_process')
delete process.env.SCHOOL_ENGINE_HOME
const school = process.env.HWPX_SCHOOL_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'school-'))
test.after(() => fs.rmSync(school, {recursive: true, force: true}))
const {Works, document} = require('../work.cjs'), prompts = require('../prompts.cjs')
test.after(() => document.rest())
const python = path.join(__dirname, '../engine/.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')
const make = (file, ...lines) => execFileSync(python, ['-X', 'utf8', '-c', 'import sys; from hwpx import HwpxDocument; d=HwpxDocument.new(); [d.add_paragraph(t) for t in sys.argv[2:]]; d.save(sys.argv[1])', file, ...lines])
function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'protect-')), config = path.join(root, 'desk/engine/config.yaml')
  fs.mkdirSync(path.dirname(config), {recursive: true}); fs.writeFileSync(config, 'model: {}\n')
  const open = () => {
    const works = new Works(path.join(root, 'works'), {desk: path.join(root, 'desk'), command: '시험에서는-부르지-않는-헤르메스'})
    works.told = {}
    works.answer = async () => '했습니다.'
    works.command = [process.execPath, '-e', 'process.stdin.resume()']; works.hermes.waking = Promise.resolve()
    works.connect = async work => { work.session ??= 'talk' + ++works.talks }; works.talks = 0
    works.ask = (work, prompt, options) => { options.onSend(); (works.told[work.id] ||= []).push(prompt); return works.answer(work, prompt, options) }
    return works
  }
  const works = open()
  t.after(async () => { for (const w of [works, works.next].filter(Boolean)) { await Promise.allSettled(w.seating.values()); await w.closeLines(); await w.guard.close() } fs.rmSync(root, {recursive: true, force: true, maxRetries: 5}) })
  works.reopen = async () => { await Promise.allSettled(works.seating.values()); return works.next = open() }
  works.writeFile = (name, text) => { const file = path.join(root, name); fs.writeFileSync(file, text); return file }
  works.lastTold = id => ['GUIDE_MAIN_OPEN', 'GUIDE_OPEN', 'GUIDE_MAIN', 'GUIDE'].reduce((text, key) => text.replace(prompts[key], ''), works.told[id]?.at(-1) || '') // 앱의 안내는 뺀다. 거기에도 [학생1]이 있다
  works.asks = (id, ask) => works.hub.answer(ask, id)
  return works
}
const settled = works => Promise.all(works.seating.values())
const finished = async works => { for (let n = 0; n < 600 && (works.running.size || works.get('main').messages.some(m => m.open)); n++) await new Promise(r => setTimeout(r, 20)) }
// AI가 볼 수 있는 폴더의 파일 이름과 내용 모두
function visible(works, work) {
  const at = works.desk(work), files = fs.readdirSync(at, {recursive: true}).filter(name => fs.statSync(path.join(at, name)).isFile())
  return files.map(name => `${name}\n${/\.(hwpx|xlsx)$/.test(name) ? execFileSync(python, ['-X', 'utf8', '-c', 'import sys, zipfile; z=zipfile.ZipFile(sys.argv[1]); print("".join(z.read(n).decode("utf8", "ignore") for n in z.namelist()))', path.join(at, name)], {encoding: 'utf8', maxBuffer: 1e8}) : fs.readFileSync(path.join(at, name), 'utf8')}`).join('\n')
}
const NAMES = /김민준|박서윤|민준|서윤|010-1234-5678/

test('끈 일을 켜면 앞의 말, 자료, 문서, 작업 파일을 모두 다시 가려 새 대화로 잇는다', async t => {
  const works = setup(t), list = works.writeFile('김민준 상담.csv', '이름,연락처\n박서윤,010-1234-5678\n'), zip = works.writeFile('사진.zip', '묶음')
  works.answer = async work => { make(works.desk(work, '결과', '김민준 계획.hwpx'), '김민준 학생 상담'); fs.writeFileSync(works.desk(work, '작업', '박서윤.txt'), '박서윤'); return '김민준 학생과 박서윤 학생의 계획입니다.\n[분류] 상담 | 김민준 상담' }
  const {work, done} = works.start('김민준 학생 상담 계획을 세워 줘', [list, zip], {protect: false}); await done
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  assert.match(works.lastTold(work.id), /김민준/); assert.match(visible(works, work), /박서윤/)
  works.answer = async work => { works.saw = visible(works, work); return '이어서 했습니다.' }
  const talk = work.session
  await works.shield(work.id, true)
  assert.equal(work.protect, true); assert.equal(work.session, null)
  assert.match(work.messages.at(-1).text, /이미 나간 말은 되돌릴 수 없습니다/)
  await works.say(work.id, '이어서 해 줘', null, [], works.plain({id: work.id, files: []}))
  assert.equal(work.state, 'done', work.messages.at(-1).text); assert.notEqual(work.session, talk)
  assert.match(works.lastTold(work.id), /지난 대화|앞/); assert.doesNotMatch(works.lastTold(work.id), NAMES)
  assert.match(works.lastTold(work.id), /\[학생\d+\]/)
  assert.doesNotMatch(works.saw, NAMES); assert.match(works.saw, /상담\.csv/); assert.match(works.saw, /계획\.hwpx/); assert.doesNotMatch(works.saw, /사진\.zip/)
  assert.ok(work.messages.some(m => /사진\.zip.*AI가 보지 않습니다/.test(m.text)))
  assert.ok(fs.existsSync(works.folder(work, '자료', '사진.zip'))) // 원본은 그대로다
  assert.match(work.messages[1].text, /김민준 학생/); assert.equal(work.documents[0].name, '김민준 계획.hwpx') // 화면에서는 이어진다
  // 두 번째 말에서 대화를 또 새로 열지 않는다
  const now = work.session; await works.say(work.id, '하나 더', null, [], works.plain({id: work.id})); assert.equal(work.session, now)
})

test('켠 일을 끄면 새 대화로 이어 원본과 실제 이름으로 보내고, 다시 켜면 켰을 때의 작업 파일만 돌아온다', async t => {
  const works = setup(t), list = works.writeFile('명단.csv', '이름,연락처\n박서윤,010-1234-5678\n')
  works.answer = async work => { fs.writeFileSync(works.desk(work, '작업', '켠 때.txt'), '가린 글'); return '[학생1]에게 알렸습니다.\n[분류] 연락 | 연락 정리' }
  const ask = {files: [list], text: '김민준 학생에게 알려 줘'}, {seal} = await works.check(ask)
  const {work, done} = works.start(ask.text, ask.files, works.approve({...ask, seal})); await done
  assert.doesNotMatch(works.lastTold(work.id), NAMES); assert.doesNotMatch(visible(works, work), NAMES)
  await works.shield(work.id, false); await settled(works)
  assert.doesNotMatch(visible(works, work), NAMES) // 끄기만 해서는 아무것도 새로 놓지 않는다
  works.answer = async work => { works.saw = visible(works, work); fs.writeFileSync(works.desk(work, '작업', '끈 때.txt'), '박서윤'); return '했습니다.' }
  await works.say(work.id, '이어서 해 줘', null, [], works.plain({id: work.id}))
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  assert.match(works.lastTold(work.id), /김민준/); assert.doesNotMatch(works.lastTold(work.id), /\[학생1\]에게/); assert.match(works.saw, /박서윤,010-1234-5678/); assert.doesNotMatch(works.saw, /켠 때/)
  await works.shield(work.id, true); await settled(works)
  assert.match(visible(works, work), /켠 때\.txt\n가린 글/); assert.doesNotMatch(visible(works, work), /끈 때|박서윤/)
})

test('작업 폴더를 고른 일의 보호를 켜면 그 폴더를 쓰지 않는다고 교사와 AI에게 알린다', async t => {
  const works = setup(t); works.answer = async () => '했습니다.'
  const {work, done} = works.start('폴더를 정리해 줘', [], {protect: false}); await done
  const told = /보호를 끌 때까지 작업 폴더는 쓰지 않습니다/, ai = /작업 폴더는 이 대화에서 쓰지 않는다/, on = async id => { await works.shield(id, true); await settled(works); await works.say(id, '이어서', null, [], works.plain({id})) }
  await on(work.id); assert.doesNotMatch(JSON.stringify(work.messages), told); assert.doesNotMatch(works.lastTold(work.id), ai) // 고른 폴더가 없으면 말하지 않는다
  await works.shield(work.id, false); await works.say(work.id, '이어서'); work.folders = ['/자료/수업']
  await on(work.id); assert.equal(work.messages.filter(m => m.shield && told.test(m.text)).length, 1); assert.match(works.lastTold(work.id), ai); assert.doesNotMatch(works.lastTold(work.id), /자료\/수업/)
  await works.say(work.id, '하나 더', null, [], works.plain({id: work.id})); assert.doesNotMatch(works.lastTold(work.id), ai) // 새로 이은 대화에 한 번만
  const main = works.get('main'); await works.shield('main', false); await works.say('main', '정리해 줘'); main.folders = ['/자료/수업']
  await on('main'); assert.match(works.lastTold('main'), ai)
})

test('일하는 중에 바꾸면 끝난 뒤에 바뀌고, 줄 세운 말은 바뀐 대로 가려서 간다. 껐다 켜도 남는다', async t => {
  const works = setup(t); let go
  works.answer = () => new Promise(resolve => { go = () => resolve('했습니다.') })
  const until = async test => { for (let n = 0; n < 300 && !test(); n++) await new Promise(r => setTimeout(r, 20)); assert.ok(test()) }
  const {work, done} = works.start('김민준 학생 기록', [], {protect: false}); await until(() => go)
  await works.shield(work.id, true); assert.deepEqual([work.protect, work.shieldNext], [false, true])
  await works.shield(work.id, false); assert.equal(work.shieldNext, undefined) // 도로 거둔다
  await works.shield(work.id, true)
  await works.say(work.id, '박서윤 학생도 넣어 줘')
  works.answer = async () => '더 했습니다.'
  go(); await done; assert.equal(work.protect, true)
  await until(() => works.told[work.id].length === 2 && work.state === 'done')
  assert.doesNotMatch(works.lastTold(work.id), NAMES); assert.equal(work.queued?.length || 0, 0)
  // 하는 중에 꺼져도 바꾸기로 한 것이 남고, 바꾼 상태도 남는다
  go = null; works.answer = () => new Promise(resolve => { go = () => resolve('했습니다.') })
  const cut = works.say(work.id, '또', null, [], works.plain({id: work.id})); await until(() => go); await works.shield(work.id, false)
  const next = await works.reopen(), same = next.get(work.id)
  assert.deepEqual([same.protect, same.shieldNext, same.session], [false, undefined, null])
  go(); await cut
})

test('메인 대화는 켜진 채 열리고, 끄면 메인에서 바로 문서를 만들며 껐다 켜도 남는다', async t => {
  const works = setup(t), main = works.get('main')
  assert.equal(main.protect, true)
  await works.shield('main', false)
  works.answer = async work => { make(works.desk(work, '결과', '안내.hwpx'), '김민준'); return '만들었습니다.\n```정리\n{"다음": ["표도 넣어 줘"]}\n```' }
  const list = works.writeFile('김민준.csv', '이름\n박서윤\n')
  await works.say('main', '김민준 학생 안내문 만들어 줘', null, [list], works.plain({id: 'main', files: [list]}))
  assert.equal(main.state, 'done', main.messages.at(-1).text)
  assert.match(works.lastTold('main'), /김민준 학생 안내문/); assert.match(works.lastTold('main'), /f1 김민준\.csv/); assert.doesNotMatch(works.lastTold('main'), /\[분류\] 프로젝트 이름|이 일의 분류/)
  assert.deepEqual([main.documents.map(d => d.name), main.title, main.project, main.messages.at(-1).next], [['안내.hwpx'], '메인 대화', '', ['표도 넣어 줘']])
  assert.match(visible(works, main), /박서윤/)
  const next = await works.reopen(); assert.equal(next.get('main').protect, false)
  // 켜면 다시 시키기만 하는 메인이고, 앞에서 나눈 말은 가려서 간다
  await works.shield('main', true); works.answer = async () => '네.'
  await works.say('main', '고마워', null, [], works.plain({id: 'main'}))
  assert.equal(main.state, 'done', main.messages.at(-1).text)
  assert.doesNotMatch(works.lastTold('main'), NAMES); assert.doesNotMatch(visible(works, main), NAMES); assert.equal(main.documents.length, 1)
  assert.throws(() => works.say('main', '여기 고쳐 줘', {document: '안내.hwpx', version: 1, spot: '0', text: '김민준'}), /새 일 열기/)
})

test('어제 끈 메인은 켜고 시작하고, 끈 일은 그대로 둔다', async t => {
  const works = setup(t), main = works.get('main'), {work, done} = works.start('기록', [], {protect: false}); await done
  await works.shield('main', false); await works.say('main', '안녕'); works.dawn(); assert.equal(main.protect, false)
  const yesterday = new Date(Date.now() - 864e5).toISOString(); main.openAt = yesterday; for (const m of [...main.messages, ...work.messages]) m.at = yesterday
  works.dawn(); assert.equal(main.protect, true); assert.match(main.messages.at(-1).text, /날이 바뀌어/); assert.equal(work.protect, false)
  works.works.clear(); works.dawn() // 자료를 지우고 다시 켜는 사이에 시계가 돌아도 던지지 않는다
})

test('켠 메인은 끈 일에 이름을 넘기지 않고, 그 결과는 가려서 받는다', async t => {
  const works = setup(t), out = {}, list = works.writeFile('명단.csv', '이름\n최가을\n')
  works.answer = async () => '네.\n[분류] 상담 | 상담 기록'
  const {work, done} = works.start('박서윤 학생 상담 기록', [], {protect: false}); await done
  const ask = {id: 'main', files: [list], text: '김민준 학생과 박서윤 학생 이야기를 상담 기록에 넣어 줘'}, {seal} = await works.check(ask)
  works.answer = async (w, prompt) => {
    if (w === work) return '박서윤 학생 기록에 넣었습니다. 연락처 010-1234-5678'
    const of = name => prompt.match(new RegExp(`(\\[학생\\d+\\]) 학생${name === '김민준' ? '과' : ' 이야기'}`))[1]
    out.new = await works.asks('main', {do: 'tell', work: work.id, text: `${of('김민준')} 학생 이야기를 넣어 줘`}).catch(e => e.message)
    out.file = await works.asks('main', {do: 'tell', work: work.id, text: '넣어 줘', files: ['f1']}).catch(e => e.message)
    out.old = await works.asks('main', {do: 'tell', work: work.id, text: `${of('박서윤')} 학생 이야기를 넣어 줘`}).catch(e => e.message)
    out.table = await works.asks('main', {do: 'past'}).catch(e => e.message) // 켠 메인에는 일의 도구가 없다
    return '시켰습니다.'
  }
  await works.say('main', ask.text, null, ask.files, works.approve({...ask, seal})); await finished(works)
  assert.match(out.new, /넘기지 않는다/); assert.match(out.file, /넘기지 않는다/); assert.match(out.old, /시켰다/); assert.match(out.table, /할 수 없는 요청/)
  assert.ok(!works.told[work.id].some(p => /김민준|최가을/.test(p)))
  works.answer = async () => { out.talk = await works.asks('main', {do: 'list', work: work.id}); return '네.' }
  await works.say('main', '어떻게 됐어?', null, [], works.plain({id: 'main'}))
  assert.match(works.get('main').messages.findLast(m => m.who === 'work').text, /박서윤/) // 화면에는 그대로 보인다
  assert.match(works.lastTold('main'), /기록에 넣었습니다/); assert.doesNotMatch(works.lastTold('main'), NAMES); assert.doesNotMatch(out.talk, NAMES)
})

test('켠 메인이 이름을 넣어 시킨 말이 줄에 선 뒤 그 일의 보호를 끄면 전하지 않고 알린다', async t => {
  const works = setup(t); let go, sent; works.answer = async () => '네.\n[분류] 안내 | 안내문'
  const {work, done} = works.start('안내문', [], {protect: true}); await done
  const said = {id: 'main', files: [], text: '김민준 학생 이야기를 안내문에 넣어 줘'}, {seal} = await works.check(said)
  works.answer = async (w, prompt) => {
    if (w === work) { await new Promise(done => { go = done }); return '했습니다.' }
    const mark = prompt.match(/\[학생\d+\](?= 학생 이야기)/)[0]
    sent = await works.asks('main', {do: 'tell', work: work.id, text: `${mark} 학생 이야기를 넣어 줘`}); return '시켰습니다.'
  }
  const busy = works.say(work.id, '더 써 줘', null, [], works.plain({id: work.id})); while (!go) await new Promise(r => setTimeout(r, 10))
  await works.say('main', said.text, null, [], works.approve({...said, seal})); assert.match(sent, /전했다/)
  await works.shield(work.id, false); go(); await busy; await finished(works)
  assert.equal(work.protect, false); assert.match(work.queued[0].held, /전하지 않았습니다/); assert.ok(!works.told[work.id].some(p => /김민준/.test(p)))
})
test('끈 메인은 켠 일을 시킬 수 있고, 그 일의 글은 누구인지 지워진 채 읽는다. 새로 여는 일은 끈 일이다', async t => {
  const works = setup(t), out = {}, main = works.get('main')
  works.answer = async () => '[학생1] 학생을 만났습니다.\n[분류] 상담 | [학생1] 상담'
  const {work, done} = works.start('김민준 학생 상담 정리'); await done
  await works.shield('main', false)
  works.answer = async w => {
    if (w !== main) return '[학생1] 학생 기록을 고쳤습니다.'
    out.list = await works.asks('main', {do: 'list'}); out.talk = await works.asks('main', {do: 'list', work: work.id})
    out.past = await works.asks('main', {do: 'past'}) // 일의 도구도 쓴다. 켠 일은 보이지 않는다
    if (!out.told) { out.told = await works.asks('main', {do: 'tell', work: work.id, text: '박서윤 학생도 넣어 줘'}); out.fresh = await works.asks('main', {do: 'tell', text: '박서윤 학생 안내문'}) }
    return '시켰습니다.'
  }
  await works.say('main', '박서윤 학생도 넣어 줘'); await finished(works)
  for (const text of [out.list, out.talk]) { assert.match(text, /상담/); assert.doesNotMatch(text, NAMES) }
  assert.match(out.talk, /\(학생\)/); assert.match(out.past, /볼 수 있는 지난 일이 없다/); assert.match(out.told, /시켰다/)
  assert.doesNotMatch(works.lastTold(work.id), NAMES) // 켠 일에는 가려서 간다
  const fresh = works.list().find(w => ![main, work].includes(w)); assert.equal(fresh.protect, false); assert.match(works.lastTold(fresh.id), /박서윤/)
  assert.match(main.messages.findLast(m => m.who === 'work' && m.work === work.id).text, /김민준/) // 화면에는 이름이 보인다
  await works.say('main', '어떻게 됐어?')
  assert.match(works.lastTold('main'), /\(학생\) 학생 기록을 고쳤습니다/); assert.doesNotMatch(works.lastTold('main'), /김민준/)
  main.session = null; main.recap = true; await works.say('main', '이어서'); assert.doesNotMatch(works.lastTold('main'), /김민준/) // 요약으로 이을 때도 그렇다
})

test('껐던 대화에서 알게 된 이름과 끈 일의 글은 다른 켠 일의 지난 일, 프로젝트, 예약, 기억으로 새지 않는다', async t => {
  const works = setup(t), out = {}
  works.answer = async work => { fs.mkdirSync(works.hermes.home('memories'), {recursive: true}); fs.writeFileSync(works.hermes.home('memories', 'MEMORY.md'), '[취향] 표로 정리한다\n§\n[담당] 김민준 학생 상담을 맡았다'); return '김민준 학생을 만났습니다.\n[분류] 김민준 학생 상담 | 박서윤 학생 상담' }
  const off = works.start('김민준 학생 상담', [], {protect: false}); await off.done
  assert.doesNotMatch(works.hermes.memory().map(m => m.text).join(), NAMES) // 끈 일이 파일로 적은 기억도 답을 받은 뒤 걸러진다
  works.answer = async work => { out.list = await works.asks(work.id, {do: 'past'}); out.one = await works.asks(work.id, {do: 'past', work: off.work.id}); return '네.\n[분류] 상담 | 계획' }
  const on = works.start('상담 계획 세워 줘'); await on.done
  assert.equal(on.work.state, 'done', on.work.messages.at(-1).text)
  for (const text of [works.lastTold(on.work.id), out.list, out.one]) assert.doesNotMatch(text, NAMES)
  // 손으로 가린 별명은 그 일을 끈 뒤에도 메인이 시킨 켠 일에서 가린다
  const nick = works.start('별빛나래 이야기', [], {hide: ['별빛나래']}); await nick.done; await works.shield(nick.work.id, false); await settled(works)
  const told = works.start('별빛나래와 만날 날을 정해 줘', [], {via: true}); await told.done; assert.doesNotMatch(works.lastTold(told.work.id), /별빛나래/)
  // 자료의 이름 칸에서 알게 된 드문 이름도 같다
  const list = works.writeFile('조 편성.csv', '학번,이름\n20301,온새미로\n'), given = {files: [list], text: '조를 짜 줘'}, {seal} = await works.check(given), group = works.start(given.text, given.files, works.approve({...given, seal})); await group.done
  await works.shield(group.work.id, false); await settled(works)
  const again = works.start('온새미로 자리를 바꿔 줘', [], {via: true}); await again.done; assert.doesNotMatch(works.lastTold(again.work.id), /온새미로/)
  // 메인이나 다른 일이 꺼져 있어도 보호를 켠 예약은 가려서 간다
  await works.shield('main', false); await settled(works)
  const timed = works.start('김민준 학생 상담 안내', [], {timed: 'weekly', bare: true}); await timed.done; assert.equal(timed.work.protect, true); assert.doesNotMatch(works.lastTold(timed.work.id), NAMES)
})

test('학교 양식, 공통 자료, 명단은 켜고 끌 때마다 그 상태로 다시 놓인다', async t => {
  const works = setup(t), rule = works.writeFile('모임방 지침.txt', '박서윤 교사가 맡는다.\n연락처 010-1234-5678\n')
  const {seal} = await works.check({files: [rule], text: '', materials: true}).catch(() => ({})) // 넣는 길은 확인 창과 같다
  const seen = await works.check({files: [rule]}); await works.addShared({file: rule, seal: seen.seal})
  const roster = works.writeFile('2학년 3반 출석부.csv', '2학년 3반 출석부\n번호,성명\n1,독고산들\n'), read = await works.school.readRoster(roster); await works.relist(() => works.school.keepRoster(read.id))
  works.answer = async work => { works.saw = visible(works, work); return '산들이가 왔습니다.\n[분류] 모임 | 모임' }
  const {work, done} = works.start('독고산들 이야기', [], {protect: false}); await done
  assert.match(works.saw, /박서윤/); assert.match(works.lastTold(work.id), /독고산들/)
  await works.shield(work.id, true); await works.say(work.id, '이어서', null, [], works.plain({id: work.id}))
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  assert.match(works.saw, /교사가 맡는다|맡는다/); assert.doesNotMatch(works.saw, NAMES); assert.doesNotMatch(works.lastTold(work.id), /독고산들|산들/)
  await works.shield(work.id, false); await works.say(work.id, '이어서'); assert.match(works.saw, /박서윤/)
})

test('양식을 가린 뒤 글에서 처음 안 이름이 양식에도 있으면 막지 않고 그 이름까지 가려 보낸다', async t => {
  const works = setup(t), rule = works.writeFile('모임방 지침.txt', '준비물은 산들 자리에 둔다.\n')
  const seen = await works.check({files: [rule]}); await works.addShared({file: rule, seal: seen.seal})
  works.answer = async work => { works.saw = visible(works, work); return '네.\n[분류] 모임 | 모임' }
  const {work, done} = works.start('독고산들 학생 이야기. 산들 학생은 결석했다.', [], works.plain({})); await done
  assert.equal(work.state, 'done', work.messages.at(-1).text); assert.match(works.saw, /준비물/); assert.doesNotMatch(works.saw, /산들/)
  // 자료를 먼저 살펴 둔 뒤 보내도 같다
  const next = setup(t), form = next.writeFile('지침.txt', '준비물은 산들 자리에 둔다.\n'); await next.addShared({file: form, seal: (await next.check({files: [form]})).seal})
  const ask = {materials: true, files: [next.writeFile('자료.txt', '현장체험학습 계획')], at: '새 일'}, {seal} = await next.check(ask), text = '독고산들 학생 이야기. 산들 학생은 결석했다.'
  next.answer = async work => { next.saw = visible(next, work); return '네.\n[분류] 모임 | 모임' }
  const sent = next.start(text, ask.files, next.approve({...ask, text, seal})); await sent.done
  assert.equal(sent.work.state, 'done', sent.work.messages.at(-1).text); assert.match(next.saw, /준비물/); assert.doesNotMatch(next.saw, /산들/)
})

test('끈 동안 만든 화면 도구의 코드에 이름이 있으면 켠 뒤 AI에게 주지 않는다', async t => {
  const works = setup(t), page = body => `<html><script type="application/json" id="athena-tool">{"about":"도구"}</script>${body}</html>`
  works.answer = async work => { fs.writeFileSync(works.desk(work, '결과', '자리.html'), page('김민준 학생')); fs.writeFileSync(works.desk(work, '결과', '시계.html'), page('시계')); return '만들었습니다.\n[분류] 도구 | 도구' }
  const {work, done} = works.start('도구 만들어 줘', [], {protect: false}); await done; assert.equal(work.documents.length, 2)
  works.answer = async work => { works.saw = visible(works, work); return '네.' }
  await works.shield(work.id, true); await works.say(work.id, '이어서', null, [], works.plain({id: work.id}))
  assert.equal(work.state, 'done', work.messages.at(-1).text); assert.match(works.saw, /시계/); assert.doesNotMatch(works.saw, NAMES)
})

test('이름을 살피지 못하면 바꾸지 않은 채 멈추고 아무것도 보내지 않는다', async t => {
  const works = setup(t), {work, done} = works.start('김민준 학생', [], {protect: false}); await done
  const mask = works.guard.mask; works.guard.mask = async () => { throw new Error('가리개가 꺼졌다') }
  t.mock.method(console, 'error', () => {})
  await works.shield(work.id, true); await works.say(work.id, '이어서', null, [], works.plain({id: work.id}))
  assert.equal(work.state, 'failed'); assert.equal(works.told[work.id].length, 1); assert.equal(work.turned, true)
  works.guard.mask = mask; await works.say(work.id, '이어서', null, [], works.plain({id: work.id})); assert.equal(work.state, 'done'); assert.doesNotMatch(works.lastTold(work.id), NAMES)
})

test('엔진에는 끈 메인에만 일의 도구와 PC 도구를 열고, 켜면 새 대화로 거둔다', async t => {
  const works = setup(t); delete works.connect; delete works.ask; works.hermes.shell.ready = () => true
  fs.writeFileSync(works.hermes.home('config.yaml'), 'plugins:\n  enabled: [school-guard]\n')
  works.command = [process.execPath, path.join(__dirname, 'fake-acp.cjs')]
  for (const name of ['school-main', 'school-office', 'hwpx-school', 'hwpx-tools', 'browser']) works.tools.lists.set(name, {made: Promise.resolve({tools: []})})
  Object.assign(process.env, {FAKE_COUNT: path.join(works.root, 'count'), FAKE_BAD: '0', FAKE_TOOL: ''})
  const main = works.get('main'), wide = () => works.hermes.home('school-agent', '대화', path.basename(works.desk(main)) + '.wide'), guide = () => fs.readFileSync(works.desk(main, '.hermes.md'), 'utf8')
  await works.say('main', '안녕', null, [], works.plain({id: 'main'})); assert.equal(main.state, 'done', main.messages.at(-1).text)
  const first = main.session; assert.equal(guide(), prompts.GUIDE_MAIN); assert.equal(fs.readFileSync(wide(), 'utf8'), '["clarify"]'); assert.ok(!works.lines.get('main').tools.some(name => name.includes('office')))
  await works.shield('main', false); await works.say('main', '파일 정리해 줘'); assert.equal(main.state, 'done', main.messages.at(-1).text)
  const second = main.session; assert.notEqual(second, first); assert.equal(guide(), prompts.GUIDE_MAIN_OPEN); assert.ok(prompts.GUIDE_MAIN_OPEN.length < 20000)
  assert.ok(JSON.parse(fs.readFileSync(wide(), 'utf8')).includes('*')); assert.ok(works.lines.get('main').tools.some(name => name.includes('office')))
  await works.shield('main', true); await works.say('main', '김민준 학생', null, [], works.plain({id: 'main'})); assert.equal(main.state, 'done', main.messages.at(-1).text)
  assert.notEqual(main.session, second); assert.equal(guide(), prompts.GUIDE_MAIN); assert.equal(fs.readFileSync(wide(), 'utf8'), '["clarify"]'); assert.doesNotMatch(works.sentItem('main', main.sent).text, NAMES)
})

test('보호를 켠 일에서 적은 맡은 일을 끈 메인이 읽으면 누구인지 지워서 준다', async t => {
  const works = setup(t); works.app = {prefs: () => ({agreed: []}), open: () => true, faces: {list: () => []}}
  const on = works.start('김민준 학생 상담 정리'), off = works.start('정산', [], {protect: false}); await on.done; await off.done
  works.school.keepDuty({text: '김민준 상담 기록 내기', due: '2027-03-15', from: on.work.id}); works.school.keepDuty({text: '박서윤 교사와 정산', due: '2027-03-16', from: off.work.id}); works.school.keepDuty({text: '교사가 적은 서류', due: '2027-03-17'})
  await works.shield('main', false); await settled(works); let out
  works.answer = async work => { out ??= [await works.asks('main', {do: 'duties'}), await works.asks('main', {do: 'app', what: '맡은 일'})]; return '네.' }
  await works.say('main', '맡은 일 알려 줘'); assert.equal(works.get('main').state, 'done', works.get('main').messages.at(-1).text)
  for (const text of out) { assert.doesNotMatch(text, /김민준|민준/); assert.match(text, /박서윤 교사와 정산/); assert.match(text, /교사가 적은 서류/) }
  assert.match(out[0], /2027-03-15 \| \(학생\) 상담 기록 내기/)
  // 그 일을 지웠으면 켠 일에서 온 것으로 본다
  await works.remove([on.work.id]); out = null; await works.say('main', '다시 알려 줘'); assert.doesNotMatch(out[0], /김민준|민준/); assert.match(out[0], /2027-03-15/)
})

test('보호를 켠 일에서 적은 업무분장과 수업 메모도 끈 일의 AI에게는 글을 주지 않고, 화면에는 그대로 보인다', async t => {
  const works = setup(t), lessons = require('../lessons.cjs'), day = '2026-12-21'
  works.app = {prefs: () => ({agreed: []}), open: () => true, faces: {list: () => []}}
  works.school.timetable = async () => ({found: true, teacher: '가선생', teachers: ['가선생'], weeks: [{monday: day, known: true, lessons: [{day: 1, period: 1, class: '3-2', subject: '정보'}, {day: 1, period: 2, class: '3-1', subject: '정보'}]}]})
  const set = (id, what, change) => works.asks(id, {do: 'app', what, change}), notes = () => lessons.read(works.school.data).flatMap(l => l.notes.map(n => n.text)), out = {}
  const read = name => async work => { out[name] = [await works.asks(work.id, {do: 'app', what: '업무분장'}), await works.asks(work.id, {do: 'app', what: '수업 메모'}), ...(work.id === 'main' ? [await works.asks('main', {do: 'duties'})] : [])].join('\n'); return '네.' }
  // 이미 적어 둔 것과 교사가 화면에 적은 것은 전처럼 읽는다
  works.school.keepCharge('박서윤과 방송 담당'); lessons.keep(works.school.data, {class: '3-1', subject: '정보', day, period: 2, text: '박서윤 발표'})
  works.answer = read('적은 것'); await works.start('보여 줘', [], {protect: false}).done; assert.match(out['적은 것'], /박서윤과 방송/); assert.match(out['적은 것'], /박서윤 발표/)
  works.school.keepCharge('')
  works.answer = async () => { await set('main', '업무분장', {text: '김민준 상담 담당'}); await set('main', '수업 메모', {class: '3-2', day, text: '김민준 결석'}); return '적었습니다.' }
  await works.say('main', '김민준 일을 적어 줘', null, [], works.plain({id: 'main'})); assert.equal(works.get('main').state, 'done', works.get('main').messages.at(-1).text)
  assert.equal(works.school.charge(), '김민준 상담 담당'); assert.deepEqual(notes().sort(), ['김민준 결석', '박서윤 발표'])
  works.answer = read('끈 일'); await works.start('보여 줘', [], {protect: false}).done
  await works.shield('main', false); await settled(works); works.answer = read('끈 메인'); await works.say('main', '보여 줘')
  for (const name of ['끈 일', '끈 메인']) { assert.doesNotMatch(out[name], /김민준|민준/); assert.equal(out[name].match(/보호를 켠 일에서 적은 것이라/g).length, 2); assert.match(out[name], /박서윤 발표/) }
  assert.match(out['끈 메인'], /\(학생\) 상담 담당/)
  // 교사가 화면에 적어 둔 글에 켠 일이 한 줄을 더해도, 교사가 적은 줄은 끈 일도 읽는다
  works.school.keepCharge(''); works.school.keepCharge('박서윤과 방송 담당'); works.school.keepCharge('박서윤과 방송 담당\n김민준 상담', 'main')
  works.answer = read('섞인 글'); await works.start('보여 줘', [], {protect: false}).done
  assert.match(out['섞인 글'], /박서윤과 방송 담당/); assert.doesNotMatch(out['섞인 글'], /김민준/); assert.match(out['섞인 글'], /보호를 켠 일에서 적은 것이라/)
  works.school.keepCharge('김민준 상담 담당')
  // 교사가 화면에서 고쳐도 켠 일에서 온 것이다. 비우고 새로 적으면 교사의 글이다
  works.school.keepCharge('김민준 상담, 방송'); lessons.keep(works.school.data, {class: '3-2', subject: '정보', day, period: 1, text: '김민준 지각'})
  works.answer = read('고친 뒤'); await works.start('보여 줘', [], {protect: false}).done; assert.doesNotMatch(out['고친 뒤'], /김민준/)
  works.school.keepCharge(''); works.school.keepCharge('김민준과 방송'); works.answer = read('새로'); await works.start('보여 줘', [], {protect: false}).done; assert.match(out['새로'], /김민준과 방송/)
})

test('아바타 목록에서도 교사가 지은 에이전트 이름을 가린다', async t => {
  const works = setup(t); let out
  works.app = {prefs: () => ({agreed: []}), open: () => true, faces: {list: () => [{seat: 'made-1', role: '김민준 상담 담당', name: '김민준', pick: 'owl'}], kinds: () => [{id: 'owl', title: '부엉이'}]}}
  works.answer = async work => { out = await works.asks(work.id, {do: 'app', what: '아바타'}); return '네.' }
  await works.start('김민준 학생 일이야. 아바타 보여 줘').done
  assert.doesNotMatch(out, /김민준/); assert.match(out, /상담 담당/)
  // 가린 이름은 아바타 이름으로 적지 못한다. 모든 일의 AI가 읽는다
  works.answer = async work => { await assert.rejects(works.asks(work.id, {do: 'app', what: '아바타', change: {seat: 'made-1', name: '[학생1]'}}), /가린 표시는 넣지 못한다/); out = '막힘'; return '네.' }
  await works.start('김민준 학생 이름으로 아바타 이름을 지어 줘').done; assert.equal(out, '막힘')
})

test('말로 예약하면 그 대화에서 가려지던 이름이 예약한 때에도 가려진다', async t => {
  const works = setup(t); works.app = {prefs: () => ({agreed: []}), open: () => true, faces: {list: () => []}}
  works.answer = async work => { await works.asks(work.id, {do: 'app', what: '예약', change: {text: '매주 [학생이름1] 관찰 일지 정리해서 표로', kind: 'daily', time: '08:00'}}); return '여쭤 두었습니다.' }
  const {work, done} = works.start('맹하늘 학생 일이야. 매주 하늘 관찰 일지 정리해서 표로 하라고 예약해 줘'); await done
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  const [{id, look}] = work.changes; assert.equal(look.text, '매주 하늘 관찰 일지 정리해서 표로'); assert.deepEqual(look.hide, ['하늘'])
  const {seal, text} = await works.check({text: look.text, hide: look.hide, free: look.free}); assert.doesNotMatch(text, /하늘/) // 확인 창에도 가려져 보인다
  await works.change({id: work.id, ask: id, seen: {hide: look.hide, free: look.free, seal}})
  works.answer = async () => '했습니다.'; const at = new Date(); at.setDate(at.getDate() + 1); at.setHours(8, 1, 0, 0); works.ring(at); await finished(works)
  const timed = works.list().find(w => w.id !== work.id && w.id !== 'main'); assert.match(works.lastTold(timed.id), /관찰 일지 정리해서/); assert.doesNotMatch(works.lastTold(timed.id), /하늘/)
})

test('말로 예약해도 선생님은 [교사]로, 학부모는 [보호자]로 가려진다', async t => {
  const works = setup(t); works.app = {prefs: () => ({agreed: []}), open: () => true, faces: {list: () => []}}
  works.answer = async work => { const [one] = works.lastTold(work.id).match(/\[교사\d+\]/), [two] = works.lastTold(work.id).match(/\[보호자\d+\]/); await works.asks(work.id, {do: 'app', what: '예약', change: {text: `진행 상황을 모아 ${one} 선생님께 드릴 표를 만들고 학부모 ${two} 님께 보낼 안내 쓰기`, kind: 'daily', time: '08:00'}}); return '여쭤 두었습니다.' }
  const {work, done} = works.start('매일 진행 상황을 모아 봉시내 선생님께 드릴 표를 만들고 학부모 변아라 님께 보낼 안내를 쓰게 예약해 줘'); await done
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  const [{look}] = work.changes, {text} = await works.check({text: look.text, hide: look.hide, free: look.free})
  assert.equal(text, '진행 상황을 모아 [교사1] 선생님께 드릴 표를 만들고 학부모 [보호자1] 님께 보낼 안내 쓰기')
})

test('끈 메인에 붙는 도구는 겹치지 않고, 켠 메인과 끈 일의 도구는 그대로다', async t => {
  const works = setup(t); delete works.connect; delete works.ask; works.hermes.shell.ready = () => true
  fs.writeFileSync(works.hermes.home('config.yaml'), 'plugins:\n  enabled: [school-guard]\n')
  works.command = [process.execPath, path.join(__dirname, 'fake-acp.cjs')]
  for (const name of ['hwpx-school', 'hwpx-tools', 'browser']) works.tools.lists.set(name, {made: Promise.resolve({tools: []})})
  Object.assign(process.env, {FAKE_COUNT: path.join(works.root, 'count'), FAKE_BAD: '0', FAKE_TOOL: ''})
  const given = async room => (await Promise.all([...room.servers.keys()].map(async name => (await room.answer(name, '', {id: 1, method: 'tools/list'})).result.tools.map(tool => [name, tool.name])))).flat()
  const main = works.get('main'), tools = async id => given([...works.tools.rooms.values()].findLast(room => room.cwd === works.desk(works.get(id)))), names = list => list.map(([, name]) => name)
  await works.say('main', '안녕', null, [], works.plain({id: 'main'})); assert.equal(main.state, 'done', main.messages.at(-1).text)
  const kept = names(await tools('main')); for (const name of ['app_read', 'timetable_read', 'works_list']) assert.ok(kept.includes(name), name)
  await works.shield('main', false); await works.say('main', '정리해 줘'); assert.equal(main.state, 'done', main.messages.at(-1).text)
  const open = await tools('main'), all = names(open); assert.deepEqual(all.filter((name, n) => all.indexOf(name) !== n), [])
  for (const name of [...kept, 'hwpx_edit']) assert.ok(all.includes(name), name) // 켠 메인이 하던 것은 다 된다
  assert.ok(!all.includes('works_past')) // 켠 일까지 보이는 works_list 하나만 둔다
  const room = [...works.tools.rooms.values()].findLast(room => room.cwd === works.desk(main)); assert.ok((await room.answer('school-office', '', {id: 2, method: 'tools/call', params: {name: 'works_past', arguments: {}}})).error)
  const {work, done} = works.start('정리', [], {protect: false}); await done; assert.ok(names(await tools(work.id)).includes('works_past'))
})

test('끈 메인이 지난 대화를 낱말로 찾아도 켠 일의 이름은 나가지 않고, 있는지도 드러나지 않는다', async t => {
  const works = setup(t), main = works.get('main'), out = {}
  works.answer = async () => '김민준 학생은 한빛관광 버스를 탑니다.\n[분류] 상담 | 김민준 버스'
  const shut = works.start('김민준 버스 정리', [], works.plain({text: '김민준 버스 정리'})); await shut.done
  works.answer = async () => '박서윤 학생은 도보로 옵니다.\n[분류] 상담 | 박서윤 등교'
  const open = works.start('박서윤 등교 정리', [], {protect: false}); await open.done
  await works.shield('main', false)
  works.answer = async work => {
    if (work.id !== 'main') return '네.'
    const find = find => works.asks('main', {do: 'list', find})
    out.bus = await find('한빛관광'); out.name = await find('김민준'); out.none = await find('나하늘'); out.open = await find('박서윤'); out.at = await works.asks('main', {do: 'list', work: shut.work.id, at: 2})
    return '찾았습니다.'
  }
  const called = [{kind: 'work', call: '김민준 버스', work: shut.work.id}]
  await works.say('main', '@김민준 버스 처럼 찾아 줘', null, [], {called}); assert.equal(main.state, 'done', main.messages.at(-1).text)
  assert.match(out.bus, new RegExp(`${shut.work.id}[^]*한빛관광`)); assert.doesNotMatch(out.bus, NAMES)
  assert.equal(out.name, out.none); assert.match(out.open, /박서윤 학생은 도보로/); assert.doesNotMatch(out.open, new RegExp(shut.work.id))
  assert.match(out.at, /자리 2[^]*한빛관광/); assert.doesNotMatch(out.at, NAMES)
  assert.match(works.lastTold('main'), new RegExp(`번호 ${shut.work.id}인 일`)) // @로 고른 켠 일은 번호로 알려 works_list로 보게 한다
})
test('끈 동안 내려받은 파일이 켠 뒤 빠지면 한 줄로 알리고, 다시 끄면 돌아온다', async t => {
  const works = setup(t), file = works.writeFile('김민준 신청서.csv', '이름\n김민준\n')
  works.answer = async work => { await works.take(work, file); return '받았습니다.\n[분류] 신청 | 신청' }
  const {work, done} = works.start('신청서 받아 줘', [], {protect: false}); await done
  const told = () => work.messages.filter(m => m.who === 'app' && /내려받은/.test(m.text))
  works.answer = async work => { works.saw = visible(works, work); return '네.' }
  await works.shield(work.id, true); await settled(works); await works.say(work.id, '이어서', null, [], works.plain({id: work.id}))
  assert.equal(work.state, 'done', work.messages.at(-1).text); assert.doesNotMatch(works.saw, NAMES); assert.doesNotMatch(works.lastTold(work.id), NAMES)
  assert.equal(told().length, 1); assert.match(told()[0].text, /"김민준 신청서\.csv"/); assert.match(told()[0].text, /보호를 켠 동안 AI가 보지 않습니다/)
  await works.shield(work.id, false); await works.say(work.id, '이어서'); assert.match(works.saw, /김민준 신청서\.csv/); assert.equal(told().length, 1)
  // 받은 것이 없으면 알리지 않는다
  works.answer = async () => '네.\n[분류] 안내 | 안내'
  const bare = works.start('안내문', [], {protect: false}); await bare.done; await works.shield(bare.work.id, true); await settled(works); assert.ok(!bare.work.messages.some(m => /내려받은/.test(m.text)))
})

test('끈 동안 뒤에서 돌린 명령이 늦게 끝나도 켠 뒤의 AI 폴더에는 쓰지 못하고, 다시 끄면 그 결과를 거둔다', async t => {
  const works = setup(t); let late
  works.answer = async work => { late = [works.desk(work, '작업', '정리.py'), works.desk(work, '결과', '온새미로.hwpx')]; return '뒤에서 돌리고 있습니다.\n[분류] 상담 | 정리' }
  const {work, done} = works.start('명단 정리를 뒤에서 돌려 줘', [], {protect: false}); await done
  await works.shield(work.id, true); await settled(works)
  for (const file of late) fs.mkdirSync(path.dirname(file), {recursive: true})
  fs.writeFileSync(late[0], '온새미로 상담'); make(late[1], '온새미로')
  works.answer = async work => { works.saw = visible(works, work); return '네.' }
  await works.say(work.id, '이어서', null, [], works.plain({id: work.id}))
  assert.equal(work.state, 'done', work.messages.at(-1).text); assert.doesNotMatch(works.saw, /온새미로/); assert.equal(work.documents.length, 0)
  await works.shield(work.id, false); await settled(works); assert.deepEqual(work.documents.map(d => d.name), ['온새미로.hwpx'])
  await works.say(work.id, '이어서'); assert.match(works.saw, /정리\.py\n온새미로 상담/)
  // 지우면 두 폴더가 모두 없어진다
  assert.ok(works.desks(work.id).every(at => fs.existsSync(at))); await works.remove([work.id]); assert.ok(!works.desks(work.id).some(at => fs.existsSync(at)))
})

test('바꾸는 도중 꺼져도 끈 때의 작업 파일이 켠 폴더에 들어가지 않는다', async t => {
  const works = setup(t), put = name => async work => { fs.writeFileSync(works.desk(work, '작업', name), name); return '네.\n[분류] 상담 | 정리' }
  works.answer = put('끈 때.py'); const {work, done} = works.start('정리', [], {protect: false}); await done
  await works.shield(work.id, true); works.answer = put('켠 때.py'); await works.say(work.id, '이어서', null, [], works.plain({id: work.id}))
  await works.shield(work.id, false); const file = works.folder(work, 'work.json'), before = fs.readFileSync(file)
  await settled(works); fs.writeFileSync(file, before) // 폴더를 바꾼 뒤 적기 전에 꺼졌다
  const next = await works.reopen(), same = next.get(work.id)
  await next.say(work.id, '이어서'); assert.match(visible(next, same), /끈 때/); assert.doesNotMatch(visible(next, same), /켠 때/)
  await next.shield(work.id, true); await next.say(work.id, '이어서', null, [], next.plain({id: work.id}))
  assert.match(visible(next, same), /켠 때/); assert.doesNotMatch(visible(next, same), /끈 때/)
})

test('폴더를 비우지 못하면 대화에 알리고, 도로 바꾸면 있던 폴더로 그대로 이어진다', async t => {
  const works = setup(t); t.mock.method(console, 'error', () => {})
  works.answer = async work => { make(works.desk(work, '결과', '계획.hwpx'), '계획'); return '네.\n[분류] 계획 | 계획' }
  const {work, done} = works.start('계획', [], {protect: false}); await done
  const rm = fs.rmSync, busy = t.mock.method(fs, 'rmSync', (at, ...rest) => { if (String(at).startsWith(works.desks(work.id)[1])) throw Object.assign(new Error('EBUSY'), {code: 'EBUSY'}); return rm(at, ...rest) })
  fs.mkdirSync(path.join(works.desks(work.id)[1], '결과'), {recursive: true})
  await works.shield(work.id, true); await Promise.allSettled(works.seating.values()); await new Promise(setImmediate)
  assert.equal(work.turned, true); assert.match(work.messages.at(-1).text, /바꾸지 못했습니다/)
  await works.shield(work.id, false); busy.mock.restore(); assert.equal(work.turned, undefined)
  works.answer = async work => { works.saw = visible(works, work); return '네.' }
  await works.say(work.id, '이어서'); assert.match(works.saw, /계획\.hwpx/)
})

test('끈 동안 만든 화면 도구에 이 일의 자료에서 안 이름이 있어도 켠 뒤 AI에게 주지 않는다', async t => {
  const works = setup(t), list = works.writeFile('조 편성.csv', '학번,이름\n20301,온새미로\n20302,별하늘\n')
  works.answer = async work => { fs.writeFileSync(works.desk(work, '결과', '뽑기.html'), '<html><script type="application/json" id="athena-tool">{"about":"도구"}</script>["온새미로","별하늘"]</html>'); return '만들었습니다.\n[분류] 도구 | 도구' }
  const {work, done} = works.start('뽑기 도구', [list], {protect: false}); await done; assert.equal(work.documents.length, 1)
  works.answer = async work => { works.saw = visible(works, work); return '네.' }
  for (const text of ['이어서', '하나 더']) { if (work.protect === false) await works.shield(work.id, true); await works.say(work.id, text, null, [], works.plain({id: work.id})); assert.equal(work.state, 'done', work.messages.at(-1).text); assert.match(works.saw, /\[학생\d\]/); assert.doesNotMatch(works.saw, /온새미로|별하늘/) }
})

test('날이 바뀌고 네 시간이 지나 처음 하는 말은 켜고 보낸다. 밤새 온 결과는 세지 않고, 자정을 넘겨 쓰는 중이면 두어 둔다', async t => {
  const works = setup(t), main = works.get('main'), at = hours => new Date(Date.now() - hours * 3600000).toISOString()
  await works.shield('main', false); await works.say('main', '안녕')
  const old = hours => { main.openAt = at(hours); for (const m of main.messages) m.at = at(hours) }
  old(48); main.messages.push({who: 'work', work: 'x', state: 'done', row: '', text: '끝', documents: [], at: at(0)})
  await works.say('main', '김민준 학생 상담 내용을 정리해 줘', null, [], works.plain({id: 'main', text: ''}))
  assert.equal(main.protect, true); assert.equal(main.state, 'done', main.messages.at(-1).text); assert.doesNotMatch(works.lastTold('main'), NAMES)
  const {forgotten} = require('../protect.cjs'), said = () => ({protect: false, messages: [{who: 'teacher', at: new Date(2026, 11, 24, 23, 50).toISOString()}]})
  assert.equal(forgotten(said(), new Date(2026, 11, 25, 0, 10)), false); assert.equal(forgotten(said(), new Date(2026, 11, 25, 8, 0)), true)
  // 사용량을 기다리는 말은 끈 채 하게 두고, 새로 말하면 거두고 켠다
  await works.shield('main', false); await settled(works); old(48); main.state = 'failed'; main.fail = {kind: 'usage', again: true, until: at(-5)}
  works.dawn(); assert.equal(main.protect, false); await works.say('main', '새 말'); assert.equal(main.protect, true); assert.equal(main.fail?.until, undefined)
})

test('보호를 바꿔 달라는 말에는 AI가 바꾸지 않고 그 자리만 열어 준다', async t => {
  const works = setup(t), main = works.get('main'), opened = [], out = []; works.app = {open: name => opened.push(name), faces: {list: () => []}}
  for (const on of [true, false]) {
    await works.shield('main', on); works.answer = async () => { out.push(await works.asks('main', {do: 'app', what: '화면 열기', change: {name: 'shield'}}).catch(e => e.message)); return '네.' }
    await works.say('main', '보호 바꿔 줘', null, [], works.plain({id: 'main'})); assert.equal(main.protect, on)
  }
  assert.deepEqual(opened, ['shield', 'shield'], out.join())
})

test('확인을 기다리는 일에 시키면 문서 이름 없이 알린다', async t => {
  const works = setup(t), {work, done} = works.start('기록'); await done; let told
  work.documents.push({name: '박서윤 상담.hwpx', versions: [{n: 1, file: 'x', hash: 'x', at: work.updated}], pending: {n: 2, at: work.updated, file: 'y'}})
  works.answer = async () => { told = await works.asks('main', {do: 'tell', work: work.id, text: '이어서 해'}).catch(e => e.message); return '네.' }
  await works.say('main', '그 일 이어서 하게 해 줘', null, [], works.plain({id: 'main'}))
  assert.match(told, /확인을 기다리는/); assert.doesNotMatch(told, NAMES)
})

test('AI 폴더를 바꾸는 사이에 보낸 말은 다 바꾼 뒤에 가고, 바꾸지 못했으면 가지 않는다', async t => {
  for (const stuck of [false, true]) {
    const works = setup(t), list = works.writeFile('조 편성.csv', '학번,이름\n20301,온새미로\n'); t.mock.method(console, 'error', () => {})
    const {work, done} = works.start('조를 짜 줘', [list]); await done; await works.shield(work.id, false); await settled(works)
    works.answer = async work => { fs.writeFileSync(works.desk(work, '작업', '정리.py'), '온새미로 상담'); return '네.' }; await works.say(work.id, '적어 둬')
    make(path.join(works.desks(work.id)[0], '결과', '늦은 것.hwpx'), '계획') // 켠 때에 돌린 것이 늦게 끝났다
    const rm = fs.rmSync, busy = t.mock.method(fs, 'rmSync', (at, ...more) => { if (stuck && at === path.join(works.desks(work.id)[0], '결과')) throw Object.assign(new Error('EBUSY'), {code: 'EBUSY'}); return rm(at, ...more) })
    works.saw = ''; works.answer = async work => { works.saw = visible(works, work) || '빈 폴더'; return '네.' }
    await works.shield(work.id, true); while (work.turned && works.seating.has(work.id)) await new Promise(setImmediate)
    await works.say(work.id, '이어서', null, [], works.plain({id: work.id})).catch(() => {}); busy.mock.restore()
    assert.equal(work.state, stuck ? 'failed' : 'done', work.messages.at(-1).text); assert.equal(works.saw === '', stuck); assert.doesNotMatch(works.saw, /온새미로/)
    assert.equal(work.documents.filter(d => /늦은 것/.test(d.name)).length, stuck ? work.documents.length : 1)
  }
})

test('작업 폴더가 있는 일을 켜면 폴더를 쓰지 않고 이름도 보내지 않으며, 도로 끄면 되살아난다. 끈 메인에서도 고른다', async t => {
  const works = setup(t), outer = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'place-'))), place = path.join(outer, '박서윤 상담 폴더'), at = path.join(place, '글.txt'); fs.mkdirSync(place); t.after(() => fs.rmSync(outer, {recursive: true, force: true})); fs.writeFileSync(at, '원본')
  for (const id of ['일', 'main']) {
    fs.writeFileSync(at, '원본'); works.answer = async () => { fs.writeFileSync(at, 'AI'); return '고쳤습니다.\n[분류] 정리 | 정리' }
    let work = works.get('main')
    if (id === 'main') { await works.shield('main', false); await settled(works); works.setFolders({id: 'main', folders: [place]}); await works.say('main', '정리해 줘') }
    else { const run = works.start('정리해 줘', [], {protect: false, folders: [place]}); await run.done; work = run.work }
    assert.match(works.told[work.id].at(-1), /박서윤 상담 폴더/); assert.equal(work.edits.length, 1)
    await works.shield(work.id, true); works.answer = async () => { assert.equal(work.editing, undefined); assert.equal(works.folders.allows(work, {tool: 'write_file', path: at, args: {path: at}}), false); return '네.' }
    await works.say(work.id, '이어서', null, [], works.plain({id: work.id})); assert.equal(work.state, 'done', work.messages.at(-1).text)
    assert.doesNotMatch(works.lastTold(work.id), /박서윤|상담 폴더/); assert.throws(() => works.setFolders({id: work.id, folders: [place]}), /보호를 켠/)
    // 켠 뒤에도 앞에서 바꾼 파일은 되돌린다. 되돌리는 사이에 보호를 바꿔도 둘 다 끝난다
    const back = works.undoFolder({id: work.id, n: work.edits[0].n}); await works.shield(work.id, false); await back; await settled(works); assert.equal(fs.readFileSync(at, 'utf8'), '원본')
    works.answer = async () => '네.'; await works.say(work.id, '다시'); assert.equal(work.state, 'done', work.messages.at(-1).text); assert.match(works.told[work.id].at(-1), /박서윤 상담 폴더.*되돌렸으니/s)
  }
})

test('작은 입력창은 메인 대화의 실제 보호를 보이고 그대로 보낸다', async t => {
  const works = setup(t), {guarded, send} = require('../quick.cjs'), main = works.get('main'); assert.equal(guarded(works, 'main'), true)
  await works.shield('main', false); assert.equal(guarded(works, 'main'), false); assert.equal(guarded(works, 'new'), true)
  await assert.rejects(send(works, {text: '김민준', protect: true}), /보호가 바뀌었습니다/)
  const list = works.writeFile('명단.csv', '이름\n김민준\n'); await send(works, {text: '김민준 상담', files: [list], protect: false}); await finished(works); assert.match(works.lastTold('main'), /김민준/); assert.match(visible(works, main), /김민준/)
  // 일하는 중에 바꾸기로 했으면 줄 세운 말이 나갈 때의 값을 보인다
  for (const on of [true, false]) {
    let go; works.answer = async () => { await new Promise(done => { go = done }); works.answer = async () => '네.'; return '네.' }
    const first = works.say('main', '먼저', null, [], works.plain({id: 'main'})); while (!go) await new Promise(setImmediate)
    await works.shield('main', on); assert.equal(guarded(works, 'main'), on); await send(works, {text: '박서윤 상담', protect: on}); go(); await first; await finished(works)
    while (main.queued?.length || works.running.size) await new Promise(done => setTimeout(done, 20)); assert.equal(main.protect, on); assert.equal(/박서윤/.test(works.lastTold('main')), !on)
  }
})

test('끈 메인은 제가 만든 문서를 앞 버전으로 되돌리고, 에이전트의 이름으로 끈 일을 시킨다', async t => {
  const works = setup(t), main = works.get('main'); let made = 0, script = async () => { make(works.desk(main, '결과', '계획.hwpx'), `계획 ${++made}`); return '만들었습니다.' }
  works.answer = async (work, prompt) => work === main ? script(prompt) : '했습니다.\n[분류] 통계 | 집계'
  await works.shield('main', false); await works.say('main', '계획서 만들어 줘'); await works.say('main', '고쳐 줘')
  assert.equal(main.documents[0].versions.length, 2, main.messages.at(-1).text)
  const seat = await works.keepAgent({title: '통계 도우미', does: '설문을 집계한다'})
  script = async prompt => {
    assert.match(prompt, /통계 도우미/)
    const seen = await works.asks('main', {do: 'app', what: '문서 버전'}); assert.match(seen, /계획\.hwpx/)
    works.back = await works.asks('main', {do: 'app', what: '문서 버전', change: {name: '계획.hwpx', version: 1}})
    works.gave = await works.asks('main', {do: 'tell', text: '집계해 줘', agent: '통계 도우미'}); return '했습니다.'
  }
  await works.say('main', '앞 버전으로 되돌리고 통계 도우미에게 집계를 시켜 줘'); await finished(works)
  assert.equal(main.state, 'done', main.messages.at(-1).text)
  assert.equal(main.changes?.[0].what, '문서 버전', works.back); await works.change({id: 'main', ask: main.changes[0].id}); assert.equal(main.documents[0].versions.length, 3)
  const work = works.list().find(w => w !== main); assert.deepEqual([work.agent, work.protect], [seat, false])
})

test('에이전트가 맡은 일의 보호를 바꾸면 새 대화에 에이전트의 글을 다시 주고, 나눈 말은 가린다', async t => {
  const works = setup(t), seat = await works.keepAgent({title: '통계 도우미', does: '설문을 집계한다', tone: '결론부터 말한다'})
  works.answer = async () => '김민준 학생 몫을 셌습니다.\n[분류] 통계 | 집계'
  const {work, done} = works.start('김민준 학생 설문을 집계해 줘', [], {protect: false, agent: seat}); await done
  assert.match(works.lastTold(work.id), /결론부터/); await works.say(work.id, '하나 더'); assert.doesNotMatch(works.lastTold(work.id), /결론부터/)
  await works.shield(work.id, true); await works.say(work.id, '이어서', null, [], works.plain({id: work.id})); assert.equal(work.state, 'done', work.messages.at(-1).text)
  assert.equal(work.agent, seat); assert.match(works.lastTold(work.id), /결론부터/); assert.doesNotMatch(works.lastTold(work.id), NAMES)
})

// 보호 바꾸기와 계획 먼저, 명령 허락, 끝까지 하기, 인터넷을 쓰는 도구가 함께 있을 때.
// during: 말할 때마다 엔진 자리에서 할 일. sent: 말마다 엔진에 넘긴 것
function joined(t, during = async () => {}) {
  const works = setup(t), sent = []; delete works.ask; works.hermes.shell.own = false; let n = 0
  works.connect = async work => {
    work.session ??= 'talk' + ++n
    const line = {session: work.session, turn: {}, used: () => [], failed: () => null, quiet: () => 0, close: async () => {}, hold: () => sent.push('막음'), release: () => sent.push('풂'), asking: on => sent.push(on ? '물음' : '묻지 않음'),
      say: async (text, more) => { more.onSend(); sent.push({text, ...more}); const got = await during(works, work, more, sent.filter(s => s.text).length); return {text: '1. 할 일', spoke: true, left: null, ended: '', ...got} }}
    const run = works.running.get(work.id); if (run) run.line = line
    return line
  }
  return {works, sent, spoken: () => sent.filter(s => s.text)}
}
const setPlan = (works, work, on) => works.hub.answer({do: 'app', what: '계획', change: {on}}, work.id).catch(error => error.message)

test('계획을 받은 뒤 보호를 켜면 막은 채로 잇고 말로도 시작하며, 끄면 단추로만 시작한다', async t => {
  for (const on of [true, false]) {
    let reply; const {works, sent, spoken} = joined(t, async (works, work, more, n) => { if (n === 2) reply = await setPlan(works, work, false) })
    const {work, done} = works.start('계획부터', [], {protect: !on, plan: true, ...(on ? {} : works.plain({protect: true}))}); await done
    assert.equal(work.state, 'done', work.messages.at(-1).text)
    await works.shield(work.id, on); await settled(works)
    await works.say(work.id, '좋아, 시작', null, [], {...works.plain({id: work.id}), plan: true})
    assert.deepEqual(spoken().map(s => s.plan), [true, true]); assert.equal(sent.includes('풂'), on); assert.match(reply, on ? /계획대로 끝까지/ : /이대로 시작/)
  }
})

test('말을 고쳐 다시 보내도 보호를 껐다는 줄은 남는다', async t => {
  const {works} = joined(t), {work, done} = works.start('하나', [], works.plain({protect: true})); await done
  await works.shield(work.id, false); await settled(works)
  await works.say(work.id, '둘', null, [], {redo: work.messages[0].at}); assert.equal(work.protect, false)
  assert.deepEqual(work.messages.map(m => m.shield ?? m.text), [false, '둘', work.messages.at(-1).text])
})

test('묻지 않기는 보호를 켜면 풀리고, 늘 묻기는 켠 동안 걸리지 않다가 끄면 다시 걸린다', async t => {
  const {works, spoken} = joined(t)
  for (const way of ['never', 'always']) {
    const {work, done} = works.start('정리해 줘', [], {protect: false, permission: way}); await done
    await works.shield(work.id, true); await works.say(work.id, '이어서', null, [], works.plain({id: work.id})); assert.equal(work.state, 'done', work.messages.at(-1).text)
    assert.deepEqual([spoken().at(-1).asking, spoken().at(-1).onPermit], [false, null]); assert.throws(() => works.setPermission({id: work.id, way: 'never'}), /보호를 끈 일/)
    await works.shield(work.id, false); await works.say(work.id, '또'); assert.equal(spoken().at(-1).asking, way === 'always'); assert.equal(work.permission, way === 'always' ? 'always' : undefined)
  }
})

test('계획만 세우는 말과 보호를 바꾸기로 한 말은 남은 할 일을 스스로 이어 하지 않는다', async t => {
  const {works, spoken} = joined(t, async () => ({left: ['계획서 만들기']}))
  const planned = works.start('계획부터', [], {protect: false, plan: true}); await planned.done
  assert.equal(spoken().length, 1); assert.doesNotMatch(planned.work.messages.at(-1).text, /할 일 목록/); assert.equal(planned.work.messages.at(-1).next, undefined)
  const more = joined(t, async (works, work) => { await works.shield(work.id, true); return {left: ['계획서 만들기']} })
  const {work, done} = more.works.start('만들어 줘', [], {protect: false}); await done; await settled(more.works)
  assert.equal(more.spoken().length, 1); assert.equal(work.protect, true); assert.match(work.messages.find(m => m.who === 'agent').text, /할 일 목록에.*계획서 만들기/)
})

test('보호를 끈 메인은 스스로 계획만 세우고, 작은 입력창의 말도 그 계획을 잇는다', async t => {
  let state; const {works, sent, spoken} = joined(t, async (works, work, more, n) => { if (n === 1) await setPlan(works, work, true); if (n === 2) state = JSON.stringify(await works.asks('main', {do: 'app', what: '상태'})) }), {send} = require('../quick.cjs'), main = works.get('main')
  await works.shield('main', false); await works.say('main', '먼저 계획부터 보여 줘'); assert.equal(main.state, 'done', main.messages.at(-1).text)
  assert.equal(sent.at(-1), '막음'); assert.equal(works.planning('main'), true)
  await send(works, {text: '2번은 빼 줘', protect: false}); await finished(works); assert.equal(spoken().at(-1).plan, true); assert.match(spoken().at(-1).text, /계획만 세운다/)
  assert.match(state, /계획만/)
  await works.say('main', '이대로 시작해 주세요.'); assert.equal(spoken().at(-1).plan, false); assert.match(spoken().at(-1).text, /계획을 보고/)
  await works.say('main', '날짜만', null, [], {plan: true}); await works.shield('main', true); await works.say('main', '이어서', null, [], {...works.plain({id: 'main'}), plan: works.planning('main')})
  assert.equal(spoken().at(-1).plan, false); assert.match(spoken().at(-1).text, /work_tell로 시키는 일은 앱이 모두 계획만/) // 켠 메인은 읽는 도구뿐이라 시키는 일에 건다
})

test('작업 폴더 안의 고치기도 늘 묻기면 한 번 묻고, 아니면 묻지 않는다', async t => {
  const place = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'place-'))), file = path.join(place, '글.txt'); t.after(() => fs.rmSync(place, {recursive: true, force: true}))
  const shown = [], got = [], {works} = joined(t, async (works, work, more) => {
    const ask = (id, text, extra) => new Promise(done => { more.onPermit({id, text, always: true, ...extra}, answer => { got.push([id, answer]); done() }); if (work.permits?.length) { shown.push(work.permits[0].text); works.permit({id: work.id, ask: id, answer: 'once'}) } })
    if (work.permission === 'always') await ask('확장', `파일 고치기: ${file}`, {asked: true})
    await ask('엔진', `파일 고치기: ${file}`, {edit: {tool: 'write_file', path: file, args: {path: file}}})
  })
  for (const permission of ['', 'always']) { const {work, done} = works.start('고쳐 줘', [], {protect: false, folders: [place], permission}); await done; assert.equal(work.state, 'done', work.messages.at(-1).text) }
  assert.deepEqual(got, [['엔진', 'once'], ['확장', 'once'], ['엔진', 'once']]); assert.deepEqual(shown, [`파일 고치기: ${file}`])
  const old = [...works.works.values()].find(w => w.permission === 'always'), made = works.get(await works.fork(old.id, old.messages.findLast(m => m.who === 'agent').at))
  assert.deepEqual([made.folders, made.permission], [old.folders, 'always'])
})

test('인터넷을 쓰는 도구를 띄운 채 보호를 켜면 바로 막히고, 도로 끄면 다시 쓴다', async t => {
  const works = setup(t), html = '<!doctype html><html><head><script type="application/json" id="athena-tool">{"about":"","uses":[],"internet":true}</script></head><body><p>지도</p></body></html>'
  works.answer = async work => { fs.mkdirSync(works.desk(work, '결과'), {recursive: true}); fs.writeFileSync(works.desk(work, '결과', '지도.html'), html); return '만들었습니다.' }
  const {work, done} = works.start('지도 도구', [], {protect: false}); await done; assert.equal(work.documents.length, 1, work.messages.at(-1).text)
  const open = () => works.toolSource({id: work.id, name: '지도.html', version: 1}), tool = open(); assert.deepEqual([tool.online, works.toolOnline(tool)], [true, true])
  await works.shield(work.id, true); assert.deepEqual([works.toolOnline(tool), open().online], [false, false]); assert.doesNotMatch(open().html, /internet/)
  await settled(works); await works.shield(work.id, false); assert.deepEqual([works.toolOnline(tool), open().online], [true, true])
})

test('켰다가 끈 일의 자료에서 알아 둔 드문 이름도 다른 대화를 가려 저장할 때 가린다', async t => {
  const works = setup(t), given = {files: [works.writeFile('조 편성.csv', '학번,이름\n20301,온새미로\n')], text: '조를 짜 줘'}, {seal} = await works.check(given)
  const {work, done} = works.start(given.text, given.files, works.approve({...given, seal})); await done
  await works.shield(work.id, false); await settled(works)
  const other = works.start('다른 일', [], {protect: false}); await other.done
  assert.doesNotMatch((await works.veil(other.work.id, ['온새미로 자리를 바꿔 줘'])).join(), /온새미로/)
})
test('보호를 끈 동안 넣은 사진과 가리지 못하는 파일은 켠 뒤에 그림이나 원본으로 나가지 않고, 도로 끄면 다시 열린다', async t => {
  const works = setup(t), main = works.get('main'), photo = works.writeFile('사진.png', ''), blob = works.writeFile('녹음.bin', '')
  fs.writeFileSync(photo, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')); fs.writeFileSync(blob, Buffer.from('\0\x01\x02김민준\0'))
  await works.shield('main', false); await works.say('main', '받아 둬', null, [photo, blob]); assert.equal(main.state, 'done', main.messages.at(-1).text)
  const copy = works.folder(main, '그림', main.pictures['사진.png']); assert.ok(fs.existsSync(copy))
  await works.shield('main', true); await settled(works)
  assert.ok(main.unseen.includes('녹음.bin')); assert.equal(main.photos['사진.png'].letters, true); assert.equal(fs.existsSync(copy), false)
  const at = 'f' + (works.list && main.messages.flatMap(m => m.files || []).indexOf('녹음.bin') + 1), before = works.works.size
  works.answer = async () => { await assert.rejects(works.asks('main', {do: 'tell', text: '정리해 줘', files: [at]}), /가릴 수 없어|넘기지 못한다/); return '네.' }
  await works.say('main', '맡겨', null, [], works.plain({id: 'main'})); assert.equal(main.state, 'done', main.messages.at(-1).text); assert.equal(works.works.size, before)
  await works.shield('main', false); await works.say('main', '이어서'); assert.equal(main.photos['사진.png'].letters, undefined); assert.equal(main.unseen, undefined); assert.ok(fs.existsSync(copy))
})
test('보호를 바꾸기 앞의 말을 고쳐 다시 보내도 바꿨다는 줄은 고친 말 앞에 남는다', async t => {
  const works = setup(t), {work, done} = works.start('첫 말', [], {protect: false}); await done
  await works.say(work.id, '둘째 말'); const at = work.messages.findLast(m => m.who === 'teacher').at
  await works.shield(work.id, true); await works.seating.get(work.id)
  await works.say(work.id, '고친 말', null, [], {...works.plain({id: work.id}), redo: at}); assert.equal(work.state, 'done', work.messages.at(-1).text)
  assert.deepEqual(work.messages.map(m => m.shield ?? m.text), ['첫 말', '했습니다.', true, '고친 말', '했습니다.'])
})

test('보호를 켠 메인에서 적거나 고친 맡은 일의 이름은 보호를 끈 일과 나중에 끈 메인에 가지 않는다', async t => {
  const works = setup(t), change = require('../change.cjs'), main = works.get('main'); works.app = {prefs: () => ({agreed: []}), open: () => true, faces: {list: () => []}}
  const off = works.start('정산', [], {protect: false}); await off.done
  // 여러 건은 한 번에 보이고 한 번 눌러 적는다. 하나라도 틀리면 아무것도 묻지 않는다
  const many = await change.ITEMS['맡은 일'].plan(works, {list: [{text: '계획서 내기', due: '2027-03-05'}, {text: '명단 확인'}]})
  assert.deepEqual([many.title, many.diff], ['맡은 일 2개를 적을까요?', [{was: '', now: '계획서 내기, 마감 2027-03-05'}, {was: '', now: '명단 확인'}]])
  const had = works.school.duties(); await many.run(null, null); assert.deepEqual(works.school.duties().slice(had.length).map(d => [d.text, d.due]), [['계획서 내기', '2027-03-05'], ['명단 확인', '']])
  for (const d of works.school.duties().slice(had.length)) works.school.dropDuty(d.id)
  for (const list of [[], [{text: '가'}, {text: ' '}], [{text: '가', id: 'x'}], '가']) await assert.rejects(change.ITEMS['맡은 일'].plan(works, {list}), /list|text/)
  const put = async (work, ask) => { const plan = await change.ITEMS['맡은 일'].plan(works, ask, ask); await plan.run(null, work) }, seen = work => change.ITEMS['맡은 일'].read(works, work).flat().map(p => p.own ?? p).join('')
  await put(main, {text: '김민준 상담'}); await put(off.work, {text: '정산 서류'}); assert.doesNotMatch(seen(off.work), /김민준/); assert.match(seen(off.work), /정산 서류/); assert.match(seen(main), /김민준 상담/)
  await put(main, {id: works.school.duties().find(d => d.text === '정산 서류').id, text: '이서연 정산'}); assert.doesNotMatch(seen(off.work), /이서연/)
  await works.shield('main', false); await settled(works); assert.doesNotMatch(seen(off.work) + seen(main), /김민준|이서연/)
  await put(main, {text: '물품 정산'}); assert.match(seen(off.work), /물품 정산/)
  // 켜 두었을 때 띄운 상자를 끈 뒤에 눌러도 켠 대화에서 적은 것이다
  await works.shield('main', true); await settled(works)
  works.answer = async () => { main.web = main.messages.length; await works.asks('main', {do: 'app', what: '맡은 일', change: {text: '[학생1] 보호자 전화'}}); return '여쭤 두었습니다.' } // 남이 쓴 글을 읽은 뒤에는 묻는다
  await works.say('main', '최은별 학생 보호자 전화를 맡은 일에 적어 줘'); await settled(works)
  await works.shield('main', false); await settled(works); await works.change({id: 'main', ask: main.changes[0].id})
  assert.ok(works.school.duties().some(d => /최은별 보호자 전화/.test(d.text))); assert.doesNotMatch(seen(off.work), /최은별/)
})

test('보호를 끈 뒤에도 켜 두었을 때의 일한 과정에는 원래 이름이 보인다', async t => {
  const works = setup(t), {work, done} = works.start('김민준 학생 상담 정리'); await done; const n = work.messages[0].sent, file = works.folder(work, '보낸 것', `${[].concat(n)[0]}.json`), sent = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.writeFileSync(file, JSON.stringify({...sent, used: [{name: 'terminal', args: {command: 'echo [학생1]'}, result: '[학생1]'}]})); const was = JSON.stringify(await works.steps(work.id, n)); assert.match(was, /김민준/)
  await works.shield(work.id, false); await settled(works); assert.equal(JSON.stringify(await works.steps(work.id, n)), was)
})

test('보호를 끈 일이 기억과 스킬에 적은 드문 이름은 켠 일의 AI가 읽을 때 지우고, 파일과 다른 말은 그대로 둔다', async t => {
  const works = setup(t), list = works.writeFile('조 편성.csv', '학번,이름\n20301,온새미로\n'), given = {files: [list], text: '조를 짜 줘'}, {seal} = await works.check(given)
  const group = works.start(given.text, given.files, works.approve({...given, seal})); await group.done
  await works.shield(group.work.id, false); await settled(works)
  const memory = works.hermes.home('memories', 'MEMORY.md'), skill = works.hermes.home('skills', 'role-seat', 'SKILL.md')
  const put = (file, text) => { fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, text) }
  works.answer = async () => { put(memory, '표는 가운데 정렬\n§\n온새미로는 앞자리에 앉힌다'); put(skill, '---\nname: role-seat\ndescription: 자리 담당 - 온새미로 자리를 정하기\n---\n\n온새미로부터 앉힌다\n'); return '기억했습니다.' }
  await works.say(group.work.id, '온새미로는 앞자리에 앉힌다고 기억해 줘')
  assert.deepEqual(works.hermes.memory().map(m => m.text), ['표는 가운데 정렬', '온새미로는 앞자리에 앉힌다'])
  const got = {}, mask = (work, more) => works.asks(work.id, {do: 'mask', marked: true, seen: true, ...more})
  works.answer = async work => {
    const texts = works.hermes.memory().map(m => m.text)
    got.memory = await mask(work, {learnt: true, texts}); got.skill = await mask(work, {learnt: 'role-seat', texts: ['온새미로부터 앉힌다', '[표1]의 cells[row1]', '학교 전화 031-123-4567']})
    got.other = await mask(work, {texts}) // 이 일의 이름표에는 넣지 않는다
    return '네.\n[분류] 상담 | 계획'
  }
  const on = works.start('상담 계획 세워 줘'); await on.done
  assert.equal(on.work.state, 'done', on.work.messages.at(-1).text)
  assert.deepEqual(got, {memory: ['표는 가운데 정렬', '(학생)는 앞자리에 앉힌다'], skill: ['(학생)부터 앉힌다', '[표1]의 cells[row1]', '학교 전화 [전화1]'], other: ['표는 가운데 정렬', '온새미로는 앞자리에 앉힌다']})
  assert.match(works.told[on.work.id][0], /자리를 정하기/); assert.doesNotMatch(works.told[on.work.id][0], /온새미로/) // 담당 설명
  // 에이전트로 맡아도 그 글에서 지운다
  const seat = works.start('자리를 정해 줘', [], {agent: 'seat'}); await seat.done
  assert.match(works.told[seat.work.id][0], /\(학생\)부터 앉힌다/); assert.doesNotMatch(works.told[seat.work.id][0], /온새미로/)
})
test('켠 일이 이미 준 담당 설명에 있던 이름을 나중에 다른 일이 알게 되면 다음 말부터 지운다', async t => {
  const works = setup(t), skill = works.hermes.home('skills', 'role-seat', 'SKILL.md')
  works.answer = async () => { fs.mkdirSync(path.dirname(skill), {recursive: true}); fs.writeFileSync(skill, '---\nname: role-seat\ndescription: 자리 담당 - 온새미로 자리를 정하기\n---\n\n차례로 앉힌다\n'); return '네.\n[분류] 상담 | 계획' }
  await works.start('자리', [], {protect: false}).done
  works.answer = async () => '네.\n[분류] 상담 | 계획'
  const {work, done} = works.start('계획 세워 줘'); await done
  assert.match(works.told[work.id][0], /온새미로 자리를 정하기/) // 아직 아무도 이름인 줄 모른다
  const list = works.writeFile('조.csv', '학번,이름\n20301,온새미로\n'), given = {files: [list], text: '조를 짜 줘'}, {seal} = await works.check(given)
  await works.start(given.text, given.files, works.approve({...given, seal})).done
  let looks = 0; const mask = works.guard.mask
  works.guard.mask = function (scope, ...rest) { looks += scope.startsWith('past-'); return mask.call(this, scope, ...rest) }
  await works.say(work.id, '이어서 해 줘'); assert.equal(work.state, 'done', work.messages.at(-1).text)
  assert.match(works.told[work.id].at(-1), /\(학생\) 자리를 정하기/); assert.doesNotMatch(works.told[work.id].at(-1), /온새미로/)
  // 다른 일이 긴 자료를 가리고 있어도 기다리지 않는다
  let ended = false; const long = Array.from({length: 4000}, (_, n) => `${n}번 줄은 학교 행사 준비와 평가 계획을 적은 글이다.`).join('\n')
  await mask.call(works.guard, 'school-b', {texts: {text: '연락처는 010-1234-5678 이다'}})
  const other = [...works.works.keys()].find(id => id !== work.id), busy = mask.call(works.guard, other, {texts: {text: long}}).then(() => { ended = true }), before = looks
  await works.say(work.id, '하나 더'); assert.ok(looks > before); assert.equal(ended, false); await busy
  await works.say(work.id, '바뀐 뒤')
  // 살피다 가리개가 꺼져도, 이 일의 [학생1]로 되돌아갈 표시를 남기지 않는다
  let died = false; works.guard.mask = async function (scope, ...rest) { looks += scope.startsWith('past-'); const out = await mask.call(this, scope, ...rest); if (scope.startsWith('past-') && !died) { died = true; throw new Error('끊김') } return out }
  works.answer = async work => { works.got = await works.asks(work.id, {do: 'mask', marked: true, seen: true, learnt: true, texts: ['온새미로는 앞자리']}); return '네.\n[분류] 상담 | 계획' }
  await works.say(work.id, '끊긴 뒤'); assert.ok(died); assert.deepEqual(works.got, ['(학생)는 앞자리'])
  works.answer = async () => '네.\n[분류] 상담 | 계획'; const first = looks; assert.ok(first); await works.say(work.id, '또 해 줘'); assert.equal(looks, first) // 새 이름이 없으면 다시 묻지 않는다
})

test('앱이 넣은 모양 그대로인 스킬에서는 다른 일의 이름과 같은 말을 지우지 않고, 고쳤으면 지운다', async t => {
  const works = setup(t), file = works.hermes.home('skills', 'school', 'grading', 'SKILL.md')
  await works.hermes.vet()
  assert.equal(works.hermes.untouched('grading'), true); assert.equal(works.hermes.untouched('school/grading'), true); assert.equal(works.hermes.untouched('없는-스킬'), false)
  fs.appendFileSync(file, '\n온새미로부터 본다\n'); assert.equal(works.hermes.untouched('grading'), false)
})
test('대화의 첫머리에 넣은 기억에 있던 이름을 나중에 다른 일이 알게 되면 새 대화로 잇고, 아니면 그대로 잇는다', async t => {
  const works = setup(t), long = Array.from({length: 3000}, (_, n) => `${n}번 줄은 학교 행사 준비와 평가 계획을 적은 글이다.`).join('\n')
  works.answer = async () => '네.\n[분류] 상담 | 계획'
  const other = works.start('다른 일'); await other.done
  const learn = (name, text = '') => works.guard.mask(other.work.id, {texts: {text: `${name} 학생 ${text}`}, hide: [name]})
  // 엔진은 대화를 열 때 첫머리에 넣을 기억과 스킬 목록을 앱에 맡겨 가린다. 그대로 이은 대화에서는 다시 묻지 않는다
  const heads = {}; let busy = null, over = false
  works.answer = async work => { heads[work.session] ??= await works.asks(work.id, {do: 'mask', marked: true, seen: true, learnt: true, texts: ['온새미로는 앞자리', '- 자리: 가온누리 자리']}); return '네.\n[분류] 상담 | 계획' }
  // 다른 일이 긴 자료를 가리는 동안 연 대화는 기다리지 않는다. 그 자료의 이름은 아직 모른다
  busy = learn('온새미로', long).then(() => { over = true }); await new Promise(resolve => setTimeout(resolve, 100))
  const {work, done} = works.start('계획 세워 줘'); await done
  assert.equal(over, false); const first = work.session; assert.deepEqual(heads[first], ['온새미로는 앞자리', '- 자리: 가온누리 자리']); await busy
  await works.say(work.id, '이어서'); const second = work.session
  assert.notEqual(second, first); assert.deepEqual(heads[second], ['(학생)는 앞자리', '- 자리: 가온누리 자리']); assert.match(works.told[work.id].at(-1), /계획 세워 줘/)
  // 첫머리에 없는 이름을 알게 됐거나 새 이름이 없으면 대화를 그대로 잇는다. 새 이름이 없으면 살피지도 않는다
  await learn('다솜찬'); await works.say(work.id, '하나 더'); assert.equal(work.session, second)
  let looks = 0; const mask = works.guard.mask; works.guard.mask = function (scope, ...rest) { looks += scope.startsWith('past-'); return mask.call(this, scope, ...rest) }
  await works.say(work.id, '또 하나'); assert.equal(work.session, second); assert.equal(looks, 0)
  // 앞부분을 줄일 때도 옛 첫머리로 잇지 않는다
  await learn('가온누리'); await works.shrink(work.id)
  assert.match(work.messages.at(-1).text, /이미 요약으로 새로 이었습니다/); assert.notEqual(work.session, second)
  await works.say(work.id, '줄인 뒤'); assert.deepEqual(heads[work.session], ['(학생)는 앞자리', '- 자리: (학생) 자리'])
})
test('첫머리의 이름을 다른 일이 알게 된 뒤 앱을 다시 켜도 새 대화로 한 번만 잇는다', async t => {
  const works = setup(t), learnt = async work => { await works.asks(work.id, {do: 'mask', marked: true, seen: true, learnt: true, texts: ['온새미로는 앞자리']}); return '네.\n[분류] 상담 | 계획' }
  works.answer = learnt
  const {work, done} = works.start('계획 세워 줘'), other = works.start('다른 일'); await Promise.all([done, other.done])
  await works.guard.mask(other.work.id, {texts: {text: '온새미로 학생'}, hide: ['온새미로']})
  const next = await works.reopen(), now = next.get(work.id), old = now.session; next.talks = 10; assert.equal(old, work.session)
  await next.say(work.id, '이어서'); const talk = now.session; assert.notEqual(talk, old)
  await next.say(work.id, '하나 더'); assert.equal(now.session, talk)
})
test('기억에서 이름을 지우지 않고 연 켠 일의 대화는 앱을 다시 켜면 한 번만 새 대화로 잇는다', async t => {
  const works = setup(t), {work, done} = works.start('계획 세워 줘'); await done
  const off = works.start('다른 일', [], {protect: false}); await off.done
  for (const one of [work, off.work]) { delete one.veiled; works.save(one) }
  const next = await works.reopen(), now = next.get(work.id); assert.equal(now.session, null); assert.equal(now.recap, true); assert.deepEqual(now.past, [work.session]); assert.equal(next.get(off.work.id).session, off.work.session)
  await next.say(work.id, '이어서'); const talk = now.session; assert.ok(talk)
  await next.shield(off.work.id, true); await settled(next); assert.equal(next.get(work.id).session, talk); assert.equal(now.veiled, true)
})
