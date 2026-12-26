// 가리개와 앱의 경계만 확인한다. 대화 엔진이나 실계정에는 연결하지 않는다.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
delete process.env.SCHOOL_ENGINE_HOME // 말투와 담당 스킬은 시험용 임시 폴더에만 쓴다
const {Works, document} = require('../work.cjs')
test.after(() => document.rest())

const {PYTHON, ENGINE, reason} = require('../document.cjs')
const aegis = file => path.join(__dirname, '../../aegis', file)
function setup(t, command) {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-'))
  const works = new Works(path.join(data, 'works'), {desk: path.join(data, 'desk'), command: 'no-hermes', guardCommand: command?.(data)})
  works.hermes.vet = async () => 0
  works.connect = async () => {}
  works.ask = async (work, prompt, options) => { options.onSend(); return '확인했습니다.' }
  t.after(async () => {
    await works.guard.close()
    fs.rmSync(data, {recursive: true, force: true})
  })
  return works
}

function watched(t, guard) {
  return setup(t, data => [PYTHON, '-B', aegis('conformance/watch.py'), '--report', path.join(data, 'report'),
    '--', PYTHON, '-B', ...guard(data)])
}
async function checkReport(works) {
  const child = works.guard.child, closed = require('node:events').once(child, 'close')
  await works.guard.close()
  child.ref()
  assert.equal((await closed)[0], 0)
  assert.equal(fs.readFileSync(path.join(works.root, '..', 'report'), 'utf8'), '')
}

test('RPP 0.3 글 가리개로 전화와 전자우편을 가려 주고받고, 파일은 보내기 전에 멈춘다', async t => {
  const works = watched(t, data => [aegis('examples/text_guard.py'), '--home', path.join(data, 'pairs')])
  const text = '전화 010-0000-0027, 메일 test@example.org', sent = []
  works.ask = async (_, prompt, options) => { sent.push(prompt); options.onSend(); return options.said }
  const {work, done} = works.start(text)
  await done
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  assert.equal(work.messages.at(-1).text, text)
  assert.deepEqual(work.messages[0].count, {전화: 1, 전자우편: 1})
  assert.match(sent[0], /전화 \[전화\d+\], 메일 \[전자우편\d+\]/)
  const file = path.join(works.root, '비공개.txt')
  fs.writeFileSync(file, 'file@example.org')
  await assert.rejects(works.check({id: work.id, files: [file]}), /파일/)
  const other = works.start('파일 보기', [file])
  await other.done
  assert.equal(other.work.state, 'failed')
  assert.match(other.work.messages.at(-1).text, /파일/)
  assert.deepEqual(fs.readdirSync(works.desk(other.work, '자료')), [])
  assert.equal(sent.length, 1)
  assert.doesNotMatch(sent.join(''), /010-0000-0027|example\.org|비공개/)
  await assert.rejects(works.guard.mask(work.id, {texts: {text}, known: [other.work.id]}), /이름표/)
  await assert.rejects(works.guard.scan([text]), /기억/)
  works.school.keepWord('Aylin')
  await assert.rejects(works.guard.mask(work.id, {texts: {text}}), /명단/)
  await checkReport(works)
})

test('RPP 0.3 watch로 대화와 파일 확인, 확정, 복원을 지켜본다', async t => {
  const works = watched(t, data => [path.join(ENGINE, 'guard.py'), '--home', path.join(data, 'pairs'), '--athena-root', path.join(data, 'works')])
  const file = path.join(works.root, '기록.hwpx'), text = '전화 010-0000-0027', ask = {text, files: [file]}
  require('node:child_process').execFileSync(PYTHON, ['-B', '-c',
    'import sys; from hwpx import HwpxDocument; d=HwpxDocument.new(); d.add_paragraph(sys.argv[2]); d.save(sys.argv[1])', file, text])
  const read = async path => Object.values((await document({do: 'read', path})).spots).join('').trim()
  const {seal} = await works.check(ask)
  works.ask = async (work, prompt, options) => {
    options.onSend()
    const source = works.desk(work, '자료', '기록.hwpx'), copy = await read(source)
    fs.copyFileSync(source, works.desk(work, '결과', '답.hwpx'))
    assert.doesNotMatch(prompt + copy, /010-0000-0027/)
    assert.match(copy, /\[전화\d+\]/)
    return copy
  }
  const {work, done} = works.start(text, [file], works.approve({...ask, seal}))
  await done
  assert.equal(work.messages.at(-1).text, text)
  assert.equal(await read(works.folder(work, '판', work.documents[0].versions[0].file)), text)
  await checkReport(works)
})

test('다른 가리개의 종류와 원래 적힌 표기를 구분해 센다', () => {
  const {masked, tally} = require('../guard.cjs')
  const known = new Set(['[EMAIL1]', '[地址23]', '[Literal3]', '[표기4]', '[별이름5]'])
  const marks = masked(known, ['[EMAIL1] [EMAIL1] [地址23] [Literal3] [표기4] [별이름5] [택1]'])
  assert.deepEqual(tally(marks, 'Literal'), {EMAIL: 1, 地址: 1, 표기: 1, 별이름: 1})
})

for (const method of ['mask', 'commit']) test(method + ' 확정 답이 끊기면 다시 성공할 때 added가 비어도 보낸 글과 사본을 다시 본다', async t => {
  const works = setup(t), {guard} = works
  const {work, done} = works.start('첫 글')
  await done
  const file = works.desk(work, '작업', '원고.md')
  fs.writeFileSync(file, '원고')
  const ask = {texts: {text: '계속'}}
  const {draft} = await guard.mask(work.id, {...ask, draft: true})
  const confirm = () => method === 'mask' ? guard.mask(work.id, ask) : guard.commit(work.id, draft)
  // 짝과 판 표시가 바뀌지 않는 재호출도 포함한다. 검사한 뒤에는 전송 기록을 더 만들지 않는다.
  assert.deepEqual((await confirm()).added, [])
  works.ask = async () => '확인'
  await works.say(work.id, '계속')
  const check = t.mock.method(guard, 'check')
  await works.say(work.id, '계속')
  const past = () => check.mock.calls.filter(({arguments: [, texts]}) => 'past' in texts)
  assert.equal(past().length, 0)
  // 실제 가리개가 확정을 마치고 쓴 첫 답이 앱에 도착하기 직전에 연결을 끊는다.
  guard.child.stdout.prependOnceListener('data', () => guard.child.emit('error', new Error('끊김')))
  await assert.rejects(confirm(), /보내지 않았습니다/)
  assert.deepEqual((await confirm()).added, [])
  await works.say(work.id, '계속')
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  assert.equal(past().length, 1)
  const [, texts, files] = past()[0].arguments
  assert.match(texts.past, /첫 글/)
  assert.deepEqual(files, [file])
})

test('AI의 답을 받은 뒤 가리개가 꺼져도 다시 켜서 실명으로 되돌리고, 끝내 못 해도 보내지 않았다고 하지 않는다', async t => {
  const works = setup(t), {guard} = works, cut = () => guard.child.stdout.prependOnceListener('data', () => guard.child.emit('error', new Error('끊김')))
  works.ask = async (work, prompt, options) => { options.onSend(); cut(); return prompt.match(/\[전화\d+\]/)[0] + '로 걸었습니다.' }
  const {work, done} = works.start('010-0000-0027에 전화해 줘'); await done
  assert.equal(work.state, 'done', work.messages.at(-1).text); assert.match(work.messages.at(-1).text, /^010-0000-0027로/)
  cut(); assert.equal((await guard.restore(work.id, {text: '[전화1]'})).texts.text, '010-0000-0027')
  cut(); assert.ok((await works.pairs(work.id)).some(p => p.real === '010-0000-0027')) // 이미 보낸 일의 가린 이름 보기
  const file = path.join(works.root, '깨짐.hwpx'); fs.writeFileSync(file, '한글 문서가 아니다')
  await assert.rejects(guard.restore(work.id, {}, [{path: file, target: file + '.새'}]), {message: '개인정보를 확인하지 못했습니다. 자료를 살펴보고 다시 시도해 주세요.'})
  await assert.rejects(guard.mask(work.id, {draft: true, files: [{path: file, name: '깨짐.hwpx', folder: works.root}]}), {message: '개인정보를 확인하지 못했습니다. 자료를 살펴보고 다시 시도해 주세요.'})
})

test('도구가 확정 답을 잃어도 다시 물으면 가려서 주고, 놓인 사본은 다음 말을 보내기 전에 다시 가린다', async t => {
  const works = setup(t), {guard} = works, phone = '010-0000-0027'
  let sent, answer
  works.ask = async (work, _, options) => {
    options.onSend()
    const file = works.desk(work, '작업', '원고.md')
    if (answer) {
      sent = fs.readFileSync(file, 'utf8')
      return '끝'
    }
    fs.writeFileSync(file, phone)
    const ask = () => works.hub.answer({do: 'mask', marked: true, texts: [phone]}, work.id)
    guard.child.stdout.prependOnceListener('data', () => guard.child.emit('error', new Error('끊김')))
    await assert.rejects(ask(), /보내지 않았습니다/)
    ;[answer] = await ask()
    return answer
  }
  const {work, done} = works.start('첫 글')
  await done
  assert.equal(work.state, 'done')
  assert.equal(work.messages.at(-1).text, phone)
  assert.match(answer, /^\[전화\d+\]$/)
  const check = t.mock.method(guard, 'check')
  await works.say(work.id, '계속')
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  assert.equal(sent, answer)
  assert.ok(check.mock.calls.some(({arguments: [, texts, files]}) => texts.past?.includes('첫 글') && files.some(f => f.endsWith('원고.md'))))
})

test('도구가 새로 배워 결과 사본을 다시 가려도 AI가 고친 문서만 새 판으로 올린다', async t => {
  const works = setup(t), phone = '010-0000-0027', names = [phone + '.hwpx', '그대로.hwpx', '수정.hwpx']
  const make = (work, name, body) => require('node:child_process').execFileSync(PYTHON, ['-B', '-c',
    'import sys; from hwpx import HwpxDocument; d=HwpxDocument.new(); d.add_paragraph(sys.argv[2]); d.save(sys.argv[1])', works.desk(work, '결과', name), body])
  works.ask = async (work, _, options) => {
    options.onSend()
    if (!work.documents.length) for (const name of names) make(work, name, phone)
    else if (work.sent === 2) {
      make(work, names[2], '수정한 글 ' + phone)
      await works.hub.answer({do: 'mask', texts: [phone]}, work.id)
    }
    return '끝'
  }
  const {work, done} = works.start('기록')
  await done
  assert.equal(work.documents.length, 3)
  await works.say(work.id, '계속')
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  await works.say(work.id, '한 번 더')
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  assert.doesNotMatch(fs.readdirSync(works.desk(work, '결과')).join(), /010-0000-0027/)
  assert.deepEqual(Object.fromEntries(work.documents.map(d => [d.name, d.versions.length])), {[names[0]]: 1, [names[1]]: 1, [names[2]]: 2})
})

test('밑줄로 가리개를 다시 열어도 보내기 전에는 명단을 가르친다', async t => {
  const works = setup(t), {guard} = works, ask = {texts: {text: 'Aylin'}}
  works.school.keepWord('Aylin')
  await guard.mask('첫째', ask)
  await guard.close()
  await new Promise(resolve => setImmediate(resolve))
  await guard.underline({id: null, text: 'Aylin', hide: [], free: [], known: []})
  const write = t.mock.method(guard.child.stdin, 'write')
  assert.notEqual((await guard.mask('둘째', ask)).texts.text, 'Aylin')
  assert.equal(JSON.parse(write.mock.calls[0].arguments[0]).method, 'teach')
})

test('가리개를 끈 동안 마지막 명단을 지워도 다음 일에 옛 명단을 쓰지 않는다', async t => {
  const works = setup(t), {guard} = works, ask = {texts: {text: 'Aylin'}}
  works.school.keepWord('Aylin')
  assert.notEqual((await guard.mask('첫째', ask)).texts.text, 'Aylin')
  await guard.close()
  works.school.keepWord('Aylin', false)
  assert.equal((await guard.mask('둘째', ask)).texts.text, 'Aylin')
})

test('보호를 켠 일이 이 PC의 그림을 바탕으로 새 그림을 그리면 보내기 전에 한 번 경고한다', async t => {
  const works = setup(t), warned = []
  works.on('warn', (_, what) => warned.push(what))
  works.ask = async (work, _, options) => {
    options.onSend()
    for (const picture of [false, true, true]) await works.hub.answer({do: 'mask', marked: true, texts: ['운동회'], picture}, work.id)
    return '끝'
  }
  const {work, done} = works.start('확인')
  await done
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  assert.deepEqual(warned, ['그림'])
})
test('도구에서 뒤늦게 안 값이 이미 나갔어도 하던 일은 마치고, 다음 말에서 대화를 새로 연다', async t => {
  const works = setup(t), phone = '010-0000-0027', sessions = []
  let answer
  works.ask = async (work, _, options) => {
    options.onSend()
    sessions.push(work.session)
    if (answer) return '끝'
    options.onUsed([{name: '합성', result: phone}])
    ;[answer] = await works.hub.answer({do: 'mask', marked: false, texts: [phone]}, work.id)
    work.session = '앞 대화'
    return '끝'
  }
  const {work, done} = works.start('확인')
  await done
  assert.equal(work.state, 'done')
  assert.match(answer, /^\[전화\d+\]$/)
  await works.say(work.id, '계속')
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  assert.equal(work.checkedThrough, 1)
  assert.notEqual(sessions[1], '앞 대화')
})

test('ID에는 차례만 싣고 원문과 이미 가린 글을 귀띔과 따로 구분한다', async t => {
  const {guard} = setup(t), scope = '합성'
  const phone = '010-0000-0027', first = (await guard.mask(scope, {texts: {text: phone}})).texts.text
  const write = t.mock.method(guard.child.stdin, 'write')
  const raw = await guard.mask(scope, {texts: {text: first, past: first, title: first, label: first}})
  const copy = await guard.mask(scope, {texts: [first], marked: true, seen: true})
  assert.equal(copy.texts[0], first)
  assert.notEqual(raw.texts.past, first)
  assert.equal((await guard.restore(scope, raw.texts)).texts.past, first)
  assert.equal((await guard.restore(scope, copy.texts)).texts[0], phone)
  assert.deepEqual((await guard.check(scope, {제목: first, 본문: phone})).left, ['본문'])
  const calls = write.mock.calls.map(c => JSON.parse(c.arguments[0])).filter(c => c.params.texts)
  for (const {params} of calls) assert.deepEqual(Object.keys(params.texts), Object.keys(params.texts).map((_, n) => 't' + n))
  const [a, b] = calls.filter(c => c.method === 'mask').map(c => c.params)
  assert.deepEqual([a.marked, a.hints], [false, {t0: 'typed', t1: 'seen', t2: 'title', t3: 'seen'}])
  assert.deepEqual([b.marked, b.hints], [true, {t0: 'seen'}])
})

test('그림이 든 첨부의 unread를 확인 창과 재사용한 사본의 전송 기록에 남긴다', async t => {
  const works = setup(t), file = path.join(works.root, '사진.hwpx')
  require('node:child_process').execFileSync(PYTHON, ['-B', '-c',
    'import io, sys; from PIL import Image; from hwpx import HwpxDocument; b=io.BytesIO(); Image.new("RGB",(6,6)).save(b,format="PNG"); d=HwpxDocument.new(); d.add_picture(b.getvalue(),"png"); d.save(sys.argv[1])', file])
  const ask = {materials: true, files: [file]}, out = await works.check(ask)
  assert.deepEqual(out.files[0].unread, ['image'])
  const {work, done} = works.start('읽어 줘', [file], works.approve({...ask, text: '읽어 줘', seal: out.seal}))
  await done
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  assert.deepEqual(works.sentItem(work.id, 1).files[0].unread, ['image'])
})

test('빈 자리에서 밑줄만 봐도 범위나 명단 설정을 만들지 않는다', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), '합성-'))
  const guard = new (require('../guard.cjs').Guard)(path.join(root, 'works'))
  try {
    const {spans} = await guard.underline({id: null, text: '😃 Aylin', hide: ['Aylin'], free: [], known: []})
    assert.deepEqual(spans, [[3, 8, null]])
    assert.deepEqual(fs.readdirSync(root), [])
  } finally {
    await guard.close()
    fs.rmSync(root, {recursive: true, force: true})
  }
})

test('해만 가린 생년월일은 화면에 실제로 나간 글로 보인다', async t => {
  const works = setup(t), {pairs} = await works.guard.mask('해', {texts: {m: '이름\t생년월일\n김민준\t2014-07-09\n이서연\t20141224'}, draft: true})
  assert.deepEqual(pairs.filter(p => p.kind === '생년월일').map(({real, fake, sent}) => [real, fake, sent]),
    [['2014-07-09', '[생년1]', '[생년1]-07-09'], ['20141224', '[생년2]', '[생년2]1224']])
})
test('밑줄은 보내며 바뀌는 자리만 UTF-16으로 짚고 디스크와 자료 초안을 그대로 둔다', async t => {
  const works = setup(t), {guard, root} = works, id = 'main'
  const disk = () => fs.readdirSync(path.dirname(root), {recursive: true}).map(name => {
    const file = path.join(root, '..', name)
    return [name, fs.statSync(file).mtimeMs, fs.statSync(file).isFile() && fs.readFileSync(file)]
  })
  const old = works.folder(works.get(id), '이름표.json')
  fs.writeFileSync(old, JSON.stringify({pairs: [
    {real: '김민준', fake: '[학생1]', kind: '학생'},
    {real: '민준', fake: '[학생이름1]', kind: '학생', given: true}
  ]}))
  fs.writeFileSync(path.join(root, '..', '학생 명단.json'), JSON.stringify({words: ['Aylin', 'Zora']}))
  const text = '😊 [학생1]은 김민준, 민준이 보호자. Aylin 안내, 자료는 Zora'
  const ask = {id, text, free: ['Zora']}
  const before = disk()
  const {spans} = await works.underline(ask)
  assert.deepEqual(disk(), before)
  assert.deepEqual(spans.map(([a, b, word]) => [text.slice(a, b), word]),
    [['[학생1]', null], ['김민준', null], ['민준이', null], ['Aylin', 'Aylin']])
  const file = path.join(root, '합성.txt'), at = '자료/main'
  fs.writeFileSync(file, '학생 이다솜')
  await works.check({id, at, materials: true, files: [file]})
  const draft = works.checked.get(at).draft, snapshot = disk()
  assert.deepEqual((await works.underline({...ask, at})).spans, spans)
  assert.deepEqual(disk(), snapshot)
  await guard.review(id, draft)
  const sent = await guard.mask(id, {texts: {text}, free: ask.free})
  const {pairs} = await guard.review(id)
  let changed = text
  for (const [a, b] of spans.toReversed()) {
    const real = text.slice(a, b)
    changed = changed.slice(0, a) + pairs.find(p => p.real === (real === '민준이' ? '민준' : real)).fake + changed.slice(b)
  }
  assert.equal(changed, sent.texts.text)
})

test('긴 밑줄이 끝나기 전에 같은 일의 가리기를 마친다', async t => {
  const works = setup(t), {guard} = works, id = 'main', order = []
  await guard.mask(id, {texts: {text: '안녕'}})
  await new Promise(resolve => setImmediate(resolve)) // 앞 요청의 차례가 정리된 뒤 시작한다
  const text = Array.from({length: 1500}, (_, n) => n + '반 학생의 현장체험학습 참가 안내입니다.').join('\n') // 밑줄에 2초 넘게 든다. 짧으면 바쁜 PC에서 가리기가 잠깐 밀려도 순서가 뒤집힌다
  const long = works.underline({id, text}).then(out => { assert.ok(out.spans); order.push('밑줄') })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(guard.active.size, 0)
  await guard.mask(id, {texts: {text: '안녕'}})
  order.push('보내기')
  await long
  assert.deepEqual(order, ['보내기', '밑줄'])
})

test('밑줄의 답을 잡아 두어도 같은 일의 가리기와 명단 변경, 종료가 기다리지 않는다', {timeout: 3000}, async t => {
  const {PassThrough} = require('node:stream')
  const child = Object.assign(new (require('node:events').EventEmitter)(), {stdin: new PassThrough(), stdout: new PassThrough()})
  const file = require.resolve('../guard.cjs'), original = require.cache[file]
  const spawn = t.mock.method(require('node:child_process'), 'spawn', () => child)
  delete require.cache[file]
  const {Guard} = require(file)
  require.cache[file] = original
  const data = fs.mkdtempSync(path.join(os.tmpdir(), '합성-')), guard = new Guard(path.join(data, 'works'))
  t.after(() => fs.rmSync(data, {recursive: true, force: true}))
  const methods = [], tables = []
  const reply = (id, result) => child.stdout.write(JSON.stringify({jsonrpc: '2.0', id, result}) + '\n')
  child.stdin.on('data', line => {
    const {id, method, params} = JSON.parse(line)
    methods.push(method)
    if (method === 'athena/underline') {
      assert.equal(params.id, 'main')
      assert.equal(params.scope, undefined)
      return
    }
    if (method === 'athena/table' && tables.length < 3) { tables.push(id); return }
    const result = {initialize: {protocol: '0.3', guard: {name: 'test', version: '1'}, profile: 'ko-school', features: ['teach'], kinds: ['표기'], literal_kind: '표기', extensions: ['athena/underline@1', 'athena/table@1']},
      mask: {added: [], texts: params.texts, files: [], refused: []}, check: {clean: true, left: []}}[method] || {}
    reply(id, result)
  })
  const pending = guard.underline({id: 'main', text: '합성'}).catch(() => null)
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(methods, ['initialize', 'athena/underline'])
  assert.equal(guard.active.size, 0)
  fs.writeFileSync(path.join(data, '학생 명단.json'), '{"words":["구름"]}')
  await guard.mask('main', {texts: {text: '안녕'}})
  assert.deepEqual(methods.slice(2), ['teach', 'scope/open', 'mask', 'check'])
  const jobs = [1, 2, 3, 4].map(n => guard.extra('일' + n, 'table', {}))
  await new Promise(resolve => setImmediate(resolve))
  const sent = methods.filter(method => method === 'athena/table').length
  for (const id of tables) reply(id, {})
  await Promise.all(jobs)
  assert.equal(spawn.mock.calls.length, 1)
  await guard.close()
  await pending
  assert.equal(sent, 4, '밑줄이 일반 요청의 자리를 차지했다')
})

test('무응답 밑줄만 만료하고 늦은 답이 다른 전송과 다음 밑줄을 끊지 않는다', async t => {
  const {PassThrough} = require('node:stream')
  const child = Object.assign(new (require('node:events').EventEmitter)(), {stdin: new PassThrough(), stdout: new PassThrough(), kill: t.mock.fn()})
  const file = require.resolve('../guard.cjs'), original = require.cache[file]
  const spawn = t.mock.method(require('node:child_process'), 'spawn', () => child)
  delete require.cache[file]
  const {Guard} = require(file)
  require.cache[file] = original
  const data = fs.mkdtempSync(path.join(os.tmpdir(), '합성-')), guard = new Guard(path.join(data, 'works'), {underlineTimeout: 15})
  t.after(async () => { await guard.close(); fs.rmSync(data, {recursive: true, force: true}) })
  let late, sending
  const reply = (id, result) => child.stdout.write(JSON.stringify({jsonrpc: '2.0', id, result}) + '\n')
  child.stdin.on('data', line => {
    const {id, method} = JSON.parse(line)
    if (method === 'athena/underline' && !late) { late = id; return }
    if (method === 'check') { sending = id; return }
    reply(id, method === 'initialize' ? {protocol: '0.3', guard: {name: 'test', version: '1'}, profile: 'ko-school', features: ['teach'], kinds: ['표기'], literal_kind: '표기', extensions: ['athena/underline@1']} : {spans: []})
  })
  const pending = guard.underline({text: '첫 말'}).catch(() => null)
  await new Promise(resolve => setImmediate(resolve))
  const check = guard.check('main', {text: '합성'}).catch(() => null)
  await new Promise(resolve => setTimeout(resolve, 50))
  const reading = guard.reading, waiting = [...guard.waiting.keys()]
  reply(late, {spans: []})
  reply(sending, {clean: true, left: []})
  assert.equal(reading, false)
  const result = await pending
  // busy는 화면에서 같은 글을 즉시 다시 요청한다. 무응답 요청을 더 쌓지 않는다.
  assert.ok(!result.busy)
  assert.deepEqual(result, {spans: []})
  assert.deepEqual(waiting, [sending])
  assert.ok((await check).clean)
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(await guard.underline({text: '다음 말'}), {spans: []})
  late = null
  assert.deepEqual(await guard.underline({text: '다시 멈춤'}), {spans: []})
  const number = guard.number
  assert.deepEqual(await guard.underline({text: '새 말'}), {busy: true})
  assert.equal(guard.number, number)
  reply(late, {spans: []})
  assert.deepEqual(await guard.underline({text: '다시 시작'}), {spans: []})
  assert.equal(child.kill.mock.callCount(), 0)
  assert.equal(spawn.mock.callCount(), 1)
})

test('구판의 짝을 옮겨 같은 표기를 쓰고 재시작해도 되돌린다', async t => {
  const works = setup(t), work = works.get('main'), scope = work.id
  const old = works.folder(work, '이름표.json')
  fs.writeFileSync(old, JSON.stringify({pairs: [{fake: '[학생42]', kind: '학생', real: '별빛반'}]}))
  const out = await works.guard.mask(scope, {texts: {text: '별빛반'}})
  assert.equal(out.texts.text, '[학생42]')
  assert.doesNotMatch(fs.readFileSync(old, 'utf8'), /별빛반|학생42|pairs/)
  await works.guard.close()
  assert.equal((await works.guard.restore(scope, out.texts)).texts.text, '별빛반')
})

test('옛 이름표 자리의 판 표시만 깨졌으면 다시 만들어 잇고, 옮기지 않은 옛 이름표가 깨졌으면 보내지 않는다', async t => {
  const works = setup(t), {work, done} = works.start('김하늘 상담 정리해 줘', [], {hide: ['김하늘']}); await done; assert.equal(work.state, 'done')
  const marker = works.folder(work, '이름표.json'), whole = fs.readFileSync(marker, 'utf8')
  for (const torn of ['', '\0'.repeat(whole.length), whole.slice(0, 40)]) {
    await works.guard.close(); fs.writeFileSync(marker, torn)
    await works.say(work.id, '김하늘 이야기를 이어서'); assert.equal(work.state, 'done', work.messages.at(-1).text)
    assert.doesNotMatch(JSON.stringify(JSON.parse(fs.readFileSync(works.folder(work, '보낸 것', `${work.sent}.json`), 'utf8')).text), /김하늘/); assert.equal(JSON.parse(fs.readFileSync(marker, 'utf8')).scope, work.id)
  }
  const {work: old, done: over} = works.start('안내문 써 줘', [], {protect: false}); await over
  fs.writeFileSync(works.folder(old, '이름표.json'), '{"pairs": [{"fake": "[학생1]"'); await assert.rejects(works.guard.mask(old.id, {texts: {text: '김하늘'}}), {guard: true})
})
test('이름표가 깨진 일이 있으면 보내지 않고 어느 일 때문인지와 풀 길을 말하며, AI에게는 그 일의 이름을 주지 않는다', async t => {
  const works = setup(t), first = works.start('김하늘 상담'), second = works.start('안내문 써 줘'); await Promise.all([first.done, second.done])
  const book = id => path.join(works.root, '../가리개/scopes', require('node:crypto').createHash('sha256').update(id).digest('hex'), 'book.json')
  await works.say('main', '안녕'); let sent = 0, told; works.ask = async (work, prompt, options) => { sent++; options.onSend(); return '확인했습니다.' }
  works.rename(first.work.id, '김하늘 상담'); await works.guard.close(); fs.writeFileSync(book(first.work.id), '\0'.repeat(200))
  await works.say(first.work.id, '이어서'); assert.equal(sent, 0); assert.match(works.get(first.work.id).messages.at(-1).text, /"김하늘 상담" 일의 이름표 파일이 깨져[^]*멈췄습니다[^]*지우면/)
  await assert.rejects(works.guard.mask('main', {texts: {text: '안녕'}, known: [first.work.id]}), error => /"김하늘 상담" 일의 이름표/.test(reason(error)) && !/김하늘/.test(error.message))
  await works.say('main', '오늘 할 일'); assert.match(works.get('main').fail.text, /김하늘 상담/)
  const answer = works.hub.answer; works.hub.answer = () => works.guard.mask('main', {texts: {text: '안녕'}, known: [first.work.id]}); const note = path.join(works.root, '앱.json'); await works.hub.open(note, 'main')
  const {port, key} = JSON.parse(fs.readFileSync(note, 'utf8')); told = await (await fetch(`http://127.0.0.1:${port}`, {method: 'POST', body: JSON.stringify({key, do: 'past'})})).json()
  assert.ok(told.error); assert.doesNotMatch(told.error, /김하늘/)
  works.setDirection('행사', '짧게 쓴다'); await assert.rejects(works.remove([first.work.id]), /프로젝트 지침을 비/); assert.ok(works.works.has(first.work.id))
  works.setDirection('행사', ''); await works.remove([first.work.id]); await works.say(second.work.id, '이어서'); assert.equal(second.work.state, 'done'); assert.equal(sent, 1)
  works.hub.answer = answer; works.ask = async (work, prompt, options) => { options.onSend(); told = await works.hub.answer({do: 'app', what: '상태'}, 'main'); return '네.' }
  await works.say('main', '왜 안 됐어?'); assert.match(told, /최근에 끝내지 못한 것\n/); assert.doesNotMatch(told, /이름표 파일/) // 실패한 까닭에 든 다른 일의 제목은 상태로도 주지 않는다
})
test('승인과 확정 사이 가리개가 꺼지면 보내지 않고 미확정 자료도 다음 말에 붙지 않는다', async t => {
  const works = setup(t), file = path.join(works.root, '입력.txt')
  fs.writeFileSync(file, '가상 자료')
  const ask = {text: '가려 줘', files: [file]}
  const out = await works.check(ask)
  await works.guard.close()
  const {work, done} = works.start(ask.text, ask.files, works.approve({...ask, seal: out.seal}))
  await assert.rejects(done, /다시 확인/)
  assert.deepEqual([work.sent, works.works.has(work.id), fs.existsSync(works.folder(work)), fs.existsSync(works.desk(work))], [0, false, false, false])
})

test('새 명단을 적용할 때 기존 작업 원고와 등록 중인 양식에서도 가린다', async t => {
  const works = setup(t), {work, done} = works.start('시작')
  await done
  const files = [works.desk(work, '작업', '초안.md'), works.desk(work, '학교양식', '.초안', '등록', '메모.txt')]
  for (const file of files) { fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, 'Aylin') }
  await works.relist(() => works.school.keepWord('Aylin'))
  await works.say(work.id, '이어서')
  assert.equal(work.state, 'done')
  for (const file of files) assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /Aylin/)
})

test('명단에 있는 이름도 교사가 풀면 그 일에서는 그대로 간다', async t => { // 무엇을 가릴지는 교사가 정한다
  const works = setup(t), file = path.join(works.root, '안내.txt')
  fs.writeFileSync(file, 'Aylin')
  await works.relist(() => works.school.keepWord('Aylin'))
  const ask = {text: 'Aylin 안내', files: [file], free: ['Aylin']}
  const out = await works.check(ask)
  assert.deepEqual(out.refused, [])
  assert.match(out.text, /Aylin/)
  const {work, done} = works.start(ask.text, ask.files, works.approve({...ask, seal: out.seal}))
  await done
  assert.equal(work.state, 'done')
  assert.match(JSON.stringify(works.sentItem(work.id, 1)), /Aylin/)
})

test('전에 저장한 말투도 지금 명단으로 확인하고 보호를 끈 일은 막지 않는다', async t => {
  const works = setup(t)
  await works.hermes.saveSoul('Aylin이라고 부른다.')
  await works.relist(() => works.school.keepWord('Aylin'))
  const main = works.get('main')
  main.session = '전에 연 대화'
  const {work, done} = works.start('시작')
  work.session = '미리 연 대화'
  await done
  assert.equal(work.sent, 0)
  assert.match(work.messages.at(-1).text, /말투와 태도/)
  assert.equal(main.session, null)
  assert.equal(work.session, null)
  assert.equal(works.hermes.soulText().text, 'Aylin이라고 부른다.')
  const plain = works.start('시작', [], {protect: false})
  await plain.done
  assert.equal(plain.work.sent, 1)
  works.hermes.resetSoul()
  await works.say(work.id, '다시 시작')
  assert.equal(work.sent, 1)
})

test('담당 이름과 설명은 이번 일에서 가린 뒤에 줄이고 보호를 끄면 그대로 보낸다', async t => {
  const works = setup(t), folder = works.hermes.home('skills', 'role-stats')
  fs.mkdirSync(folder, {recursive: true})
  const about = '기록 '.repeat(25) + '010-1234-5678 확인'
  fs.writeFileSync(path.join(folder, 'SKILL.md'), `---\nname: role-stats\ndescription: 코드숲 담당 - ${about}\n---\n`)
  delete works.ask
  const seats = []
  works.connect = async work => ({used: () => [], say: async (prompt, {onSend, onTool, onDone}) => {
    const label = prompt.match(/(\[[^\]\n]+\])\(기록 /)[1]
    onSend()
    onTool('delegate_task', {id: 'd', text: 'Delegating task:\n' + label + ' 확인'})
    seats.push(work.seats)
    onDone('d')
    return {spoke: true, text: '확인했습니다.'}
  }})
  const {work, done} = works.start('확인', [], {hide: ['코드숲']})
  await done
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  const sent = works.sentItem(work.id, 1).text
  assert.doesNotMatch(sent, /코드숲|010-/)
  assert.match(sent, /기록 \[전화\d+\], 스킬 role-stats/)
  const plain = works.start('확인', [], {protect: false})
  await plain.done
  assert.ok(works.sentItem(plain.work.id, 1).text.includes('[코드숲](' + about.slice(0, 80)))
  assert.deepEqual(seats, [['stats'], ['stats']])
})

test('보호를 끈 일은 가리개가 없어도 그대로 보낸다', async t => {
  const works = setup(t), file = path.join(works.root, '안내.txt')
  fs.writeFileSync(file, '가상 학생')
  const {work, done} = works.start('[학생1] 안내', [file], {protect: false})
  await done
  assert.equal(work.state, 'done')
  assert.equal(works.guard.child, undefined)
  assert.equal(fs.readFileSync(works.desk(work, '자료', '안내.txt'), 'utf8'), '가상 학생')
})

test('확정 실패 때 수동으로 가린 말이 든 새 일을 이 PC에 남기지 않는다', async t => {
  const works = setup(t), file = path.join(works.root, '활동.txt')
  fs.writeFileSync(file, '첫 활동')
  const ask = {text: '달빛동아리 일지', files: [file], hide: ['달빛동아리']}
  const out = await works.check(ask)
  await works.guard.close()
  const {work, done} = works.start(ask.text, ask.files, works.approve({...ask, seal: out.seal}))
  await assert.rejects(done, /다시 확인/)
  assert.deepEqual([works.works.has(work.id), new Works(works.root, {desk: works.deskRoot, command: 'no-hermes'}).works.has(work.id)], [false, false])
})

test('확인한 말을 기록하기 전 꺼져도 직전 말과 첨부는 남는다', async t => {
  const works = setup(t), file = path.join(works.root, '이전.txt')
  fs.writeFileSync(file, '먼저 받은 것')
  const {work, done} = works.start('첫 번째', [file])
  await done
  const saved = works.folder(work, 'work.json')
  const pendingReview = {files: ['다음.txt'], fresh: false, was: {state: 'done', fail: null}}
  fs.writeFileSync(saved, JSON.stringify({...work, pendingReview}))
  const reopened = new Works(works.root, {desk: works.deskRoot, command: 'no-hermes'}).get(work.id)
  assert.equal(reopened.messages[0].text, '첫 번째')
  assert.equal(fs.readFileSync(works.folder(work, '자료', '이전.txt'), 'utf8'), '먼저 받은 것')
})

test('확장 없는 가리개도 초안을 검토하고 가린 사본을 다시 만들며, 지원하지 않는 기능은 안내한다', async t => {
  const works = setup(t), guard = new (require('../guard.cjs').Guard)(works.root, {athena: false})
  t.after(() => guard.close())
  const scope = '기본', file = path.join(works.root, '별빛반_Aylin.txt')
  fs.writeFileSync(file, '별빛반 Aylin')
  const input = {path: file, folder: path.join(works.root, '사본')}
  const out = await guard.mask(scope, {draft: true, hide: ['별빛반'], files: [input]})
  assert.equal(guard.extensions.size, 0)
  const [fake] = out.added
  assert.equal(out.files[0].text, fake + ' Aylin')
  await guard.commit(scope, out.draft)
  const copy = path.join(input.folder, out.files[0].name)
  works.school.keepWord('Aylin')
  const {moved} = await guard.reapply(scope, [copy])
  assert.ok(!fs.existsSync(copy))
  const target = moved.get(copy), text = fs.readFileSync(target, 'utf8')
  assert.ok(text.startsWith(fake))
  assert.doesNotMatch(path.basename(target) + text, /Aylin|별빛반/)
  assert.equal((await guard.restore(scope, {text})).texts.text, '별빛반 Aylin')
  assert.equal(fs.readFileSync(file, 'utf8'), '별빛반 Aylin')
  await assert.rejects(guard.extra(scope, 'table', {}), /정렬/)
  await assert.rejects(guard.export([scope], works.root), /내보낼/)
  await assert.rejects(guard.extra(scope, 'mask', {}), /보호할 수 없어/)
  guard.legacy('옛 자료', file)
  await assert.rejects(guard.review('옛 자료'), /옛 이름표/)
  assert.equal((await guard.mask(scope, {texts: {text: '별빛반'}})).texts.text, fake)
})

test('재적용 뒤 검사에 실패하면 작업 사본을 그대로 남긴다', async t => {
  // 첫 재적용은 값이 남은 사본을 성공으로 주고, 둘째는 거절한다. check와 셋째 재적용은 참조 가리개 그대로다.
  const works = setup(t, data => [PYTHON, '-B', '-c', `
import sys
from pathlib import Path
sys.path.insert(0, sys.argv.pop(1))
import guard
class TestGuard(guard.Guard):
    attempts = 0
    def mask(self, scope, p):
        if not p.get("reapply"):
            return super().mask(scope, p)
        self.attempts += 1
        if self.attempts == 2:
            raise guard.Fault(-32005)
        out = super().mask(scope, p)
        if self.attempts == 1:
            Path(out["files"][0]["path"]).write_text('{"남은 말":"별빛반"}', encoding="utf-8")
        return out
guard.Guard = TestGuard
guard.main()`, ENGINE, '--home', path.join(data, 'pairs')])
  const {guard} = works
  const file = path.join(works.root, '초안.json')
  const data = JSON.stringify({'별빛반': '별빛반'})
  fs.writeFileSync(file, data)
  const {texts: {text: fake}} = await guard.mask('일', {hide: ['별빛반'], texts: {text: '별빛반'}})
  const rejected = async error => {
    await assert.rejects(guard.reapply('일', [file]), error)
    assert.equal(fs.readFileSync(file, 'utf8'), data)
    assert.ok(!fs.readdirSync(works.root).some(f => f.startsWith('.재적용-')))
  }
  let replies = ''
  guard.child.stdout.on('data', chunk => { replies += chunk })
  await rejected(/보내지 않았습니다/)
  const [copy, check] = replies.trim().split('\n').map(line => JSON.parse(line).result)
  assert.deepEqual(check, {clean: false, left: [copy.files[0].id]})
  await rejected({code: -32005})
  assert.deepEqual((await guard.reapply('일', [file])).changed, [file])
  assert.notEqual(fake, '별빛반')
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), {[fake]: fake})
})

test('일 자리와 AI의 작업 자리가 다른 드라이브여도 새로 가릴 말을 놓인 자료에 다시 적용한다', async t => {
  const works = setup(t), guard = works.guard, away = fs.mkdtempSync(path.join(os.tmpdir(), 'other-')), file = path.join(away, '메모.txt')
  t.after(() => fs.rmSync(away, {recursive: true, force: true}))
  fs.writeFileSync(file, '별빛반 모임'); await guard.mask('일', {hide: ['별빛반'], texts: {text: '별빛반'}})
  const move = fs.renameSync, side = at => path.resolve(at).startsWith(away)
  t.mock.method(fs, 'renameSync', (from, to) => { if (side(from) !== side(to)) throw Object.assign(new Error('EXDEV'), {code: 'EXDEV'}); move(from, to) })
  assert.deepEqual((await guard.reapply('일', [file])).changed, [file])
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /별빛반/); assert.deepEqual(fs.readdirSync(away), ['메모.txt'])
})

test('확장이 없으면 PC 이동만 막고 까닭을 알린다', async t => {
  const works = setup(t)
  works.guard.athena = false
  const file = path.join(works.root, '옮김')
  await assert.rejects(require('../move.cjs').pack(works, file, '가상 자료 옮기기', '1.0.0'), /내보낼 수 없습니다/)
  assert.ok(!fs.existsSync(file))
  const {work, done} = works.start('계속', [])
  await done
  assert.equal(work.state, 'done')
})

test('명단 변경 뒤 보관한 첨부를 다시 읽지 못해도 원본은 남긴다', async t => {
  const works = setup(t), {work, done} = works.start('자료 작업')
  await done
  const original = works.folder(work, '자료', '문서.docx')
  fs.writeFileSync(original, '재변환할 수 없는 자료')
  fs.writeFileSync(works.desk(work, '자료', '문서.txt'), '이전 사본')
  work.desk.sources['문서.docx'] = '문서.txt'
  await works.relist(() => works.school.keepWord('Aylin'))
  await works.say(work.id, '다시 읽어 줘')
  assert.equal(work.state, 'failed')
  assert.equal(fs.readFileSync(original, 'utf8'), '재변환할 수 없는 자료')
})

test('판 표시만 남은 범위는 이관 확장이 없어도 이어 쓴다', async t => {
  const works = setup(t), guard = works.guard
  const first = await guard.mask('main', {hide: ['별빛반'], texts: {text: '별빛반'}})
  await guard.close()
  guard.athena = false
  assert.equal((await guard.restore('main', first.texts)).texts.text, '별빛반')
})

test('새 명단의 이름이 서식 키와 파일명에도 있으면 노출하지 않는다', async t => {
  const works = setup(t), {work, done} = works.start('등록 시작')
  await done
  const folder = works.desk(work, '학교양식', '.초안', '등록')
  fs.mkdirSync(folder, {recursive: true})
  fs.writeFileSync(path.join(folder, 'Aylin.txt'), '내용')
  fs.writeFileSync(path.join(folder, 'kit.json'), JSON.stringify({서식: {Aylin: {파일: 'Aylin.txt'}}}))
  await works.relist(() => works.school.keepWord('Aylin'))
  await works.say(work.id, '계속')
  assert.equal(work.state, 'done')
  if (fs.existsSync(folder)) assert.doesNotMatch(fs.readdirSync(folder).join() + fs.readFileSync(path.join(folder, 'kit.json'), 'utf8'), /Aylin/)
})

test('학교 자료 없이 여는 예약 일도 명단이 바뀌면 결과 문서를 다시 가린다', async t => {
  const works = setup(t), {PYTHON, document} = require('../document.cjs')
  const result = work => works.desk(work, '결과', '기록.hwpx')
  let first = true
  works.ask = async (work, prompt, options) => {
    options.onSend()
    if (first) {
      require('node:child_process').execFileSync(PYTHON, ['-B', '-c',
        'import sys; from hwpx import HwpxDocument; d=HwpxDocument.new(); d.add_paragraph("Aylin"); d.save(sys.argv[1])', result(work)])
      first = false
    }
    return '기록했습니다.'
  }
  const {work, done} = works.start('기록', [], {timed: '예약', bare: true})
  await done
  assert.equal(work.documents.length, 1)
  const contents = async () => JSON.stringify((await document({do: 'read', path: result(work)})).spots)
  assert.match(await contents(), /Aylin/)
  await works.relist(() => works.school.keepWord('Aylin'))
  await works.say(work.id, '이어서', null, [], {again: true})
  assert.equal(work.state, 'done')
  assert.doesNotMatch(await contents(), /Aylin/)
})

test('이미 살핀 자료나 스킬 글을 도구가 읽을 때는 아는 이름만 가려, 양식 이름이 일 도중 사람 이름이 되지 않는다', async t => {
  const works = setup(t), form = '출장 복명서 양식의 복명자 칸에 이름을 적는다. 복명자: 원안지, 성명: 노은결', seen = {}
  works.school.keepWord('Aylin')
  works.ask = async (work, _, options) => {
    options.onSend()
    const ask = async (text, more) => (await works.hub.answer({do: 'mask', texts: [text], ...more}, work.id))[0]
    seen.again = await ask(form + ' Aylin 별빛반 010-1234-5678', {seen: true}); seen.fresh = await ask(form)
    return '끝'
  }
  const ask = {text: '별빛반', hide: ['별빛반']}
  await works.start(ask.text, [], works.approve({...ask, seal: (await works.check(ask)).seal})).done
  assert.ok(seen.again.startsWith(form), seen.again); assert.doesNotMatch(seen.again, /Aylin|별빛반|1234/) // 새 이름은 찾지 않고, 아는 이름과 명단, 전화번호는 가린다
  assert.doesNotMatch(seen.fresh, /노은결/) // 밖에서 새로 온 글은 이름을 찾는다
})

test('도구가 새로 읽은 말만 가리고, 이미 보낸 표시와 새 표시를 같은 일에서 되돌린다', async t => {
  const works = setup(t)
  works.school.keepWord('Aylin')
  const seen = []
  works.ask = async (work, _, options) => {
    options.onSend()
    const first = options.said
    const [text] = await works.hub.answer({do: 'mask', marked: true, texts: [first + ' Aylin 010-1234-5678']}, work.id)
    seen.push({first, text})
    options.onUsed([{name: 'web_search', args: {query: first}, result: text}])
    return text
  }
  const ask = {text: '별빛반', hide: ['별빛반']}
  const {work, done} = works.start(ask.text, [], works.approve({...ask, seal: (await works.check(ask)).seal}))
  await done
  await works.say('main', '김민준 학생')
  assert.equal(seen.length, 2)
  for (const [i, w] of [work, works.get('main')].entries()) {
    const {first, text} = seen[i]
    assert.match(first, /\[학생\d+\]/)
    assert.ok(text.startsWith(first + ' '))
    assert.doesNotMatch(text, /별빛반|김민준|Aylin|1234|표기/)
    assert.equal(works.sentItem(w.id, 1).used[0].result, text)
    assert.match(w.messages.at(-1).text, /Aylin 010-1234-5678/)
    await assert.rejects(works.hub.answer({do: 'mask', texts: ['새 말']}, w.id))
  }
})

test('확장이 가린 도구 안내는 보낸 내용에 남기고, 바뀐 것이 없는 안내는 생략한다', async t => {
  const works = setup(t)
  works.ask = async (_, __, options) => {
    options.onSend()
    options.onUsed([{name: 'skill_view', result: '[학생1]', masked: true}, {name: 'tool_search', result: '안내'}])
    return '확인했습니다.'
  }
  const {work, done} = works.start('확인')
  await done
  assert.deepEqual(works.sentItem(work.id, 1).used.map(u => u.result), ['[학생1]'])
})

test('확장은 말하는 동안에만 해당 일의 통로와 보호 여부를 받는다', async t => {
  const {Pipe, Line} = require('../line.cjs'), root = fs.mkdtempSync(path.join(os.tmpdir(), 'line-'))
  const line = new Line({pipe: new Pipe({command: [process.execPath, '-e', 'process.stdin.resume()'], env: process.env, cwd: root}), cwd: root, notes: root, mark: ''})
  t.after(async () => { await line.close(); await line.pipe.close(); fs.rmSync(root, {recursive: true, force: true}) })
  line.session = 'first'
  const place = {port: 1234, key: 'work'}, file = path.join(root, 'first.guard')
  fs.writeFileSync(path.join(root, '앱.json'), JSON.stringify(place))
  // 도구 없는 말(짚어 고치기)과 엔진에 시키는 명령(/compress)에서도 헤르메스가 첫머리를 만들며 통로를 찾는다
  for (const tools of [true, false, null]) for (const protect of [true, false]) {
    line.request = async () => {
      assert.deepEqual(JSON.parse(fs.readFileSync(file)), protect ? place : false)
      return {}
    }
    await line.say('확인', {tools, protect})
    assert.equal(fs.existsSync(file), false)
  }
})

test('긴 자료를 가리는 동안에도 다른 일의 짧은 확인은 먼저 끝나고, 같은 일은 차례를 지킨다', async t => {
  const {guard} = setup(t), order = []
  await guard.mask('w0', {draft: true, texts: {text: '안녕'}})
  const long = Array.from({length: 400}, (_, n) => `${n}. 현장체험학습은 안전 교육을 먼저 하고 버스로 이동한다. 담임교사는 인원을 확인한다.`).join('\n')
  await Promise.all([
    guard.mask('w1', {texts: {text: long}}).then(() => order.push('긴 글')),
    guard.mask('w1', {texts: {text: '이어서'}}).then(() => order.push('같은 일')),
    guard.mask('w2', {draft: true, texts: {text: '안녕'}}).then(() => order.push('다른 일'))
  ])
  assert.deepEqual(order, ['다른 일', '긴 글', '같은 일'])
})

test('가리는 중에 명단이 바뀌어도 다음 요청은 새 명단으로 가린다', async t => {
  const works = setup(t), file = path.join(works.root, '..', '학생 명단.json')
  const long = Array.from({length: 200}, (_, n) => `${n}. 버스로 이동하고 담임교사는 인원을 확인한다.`).join('\n')
  const first = works.guard.mask('w1', {texts: {text: long}})
  fs.writeFileSync(file, JSON.stringify({lists: [{people: [{name: '람솔', numbers: []}]}], words: ['별빛반']}))
  const out = await works.guard.mask('w2', {texts: {text: '별빛반 안내'}})
  assert.doesNotMatch(out.texts.text, /별빛반/)
  await first
})

test('명단이 바뀐 뒤에도 같은 일은 받은 순서대로 하고, 끄기는 받은 일을 마친 뒤에 한다', async t => {
  const works = setup(t), file = path.join(works.root, '..', '학생 명단.json'), order = []
  await works.guard.mask('w1', {texts: {text: '김민준 학생'}})
  fs.writeFileSync(file, JSON.stringify({lists: [{people: [{name: '람솔', numbers: []}]}], words: []}))
  const jobs = [works.guard.delete('w1').then(() => order.push('지우기')), works.guard.review('w1').then(out => order.push(out.pairs.length))]
  fs.writeFileSync(file, JSON.stringify({lists: [], words: ['별빛반']}))
  jobs.push(works.guard.mask('w2', {texts: {text: '별빛반 안내'}, known: ['w1']}).then(out => order.push(out.texts.text.includes('별빛반'))), works.guard.close().then(() => order.push('끄기')))
  await Promise.all(jobs)
  assert.deepEqual(order.slice(0, 2), ['지우기', 0])
  assert.deepEqual(order.slice(2), [false, '끄기'])
})

test('명단을 배우지 못했으면 가리지 않고, 명단이 온전해지면 다시 가린다', async t => {
  const works = setup(t), file = path.join(works.root, '..', '학생 명단.json'), good = JSON.stringify({lists: [], words: ['별빛반']})
  fs.writeFileSync(file, good)
  const ask = () => works.guard.mask('w1', {texts: {text: '별빛반 안내'}})
  assert.doesNotMatch((await ask()).texts.text, /별빛반/)
  works.guard.child.kill(); await new Promise(r => setTimeout(r, 300))
  fs.writeFileSync(file, '{')
  await assert.rejects(ask()); await assert.rejects(ask())
  fs.writeFileSync(file, good)
  for (let n = 0; n < 2; n++) { const out = await ask().catch(() => null); if (n) assert.doesNotMatch(out.texts.text, /별빛반/) }
})

test('끝내는 중에 다시 켜면 다 끝난 뒤 한 번 새로 켜고, 설치가 끝내기를 기다리면 켜지 않는다', async () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'main.cjs'), 'utf8'), file = path.resolve('자료 1.hwpx')
  const leave = async (...launches) => {
    const on = {}, did = []; let closed, end; const ended = new Promise(resolve => { end = resolve })
    const app = {isPackaged: true, getPath: () => __dirname, requestSingleInstanceLock: () => true, whenReady: () => new Promise(() => {}),
      on(name, does) { on[name] = does }, relaunch: ({args}) => did.push(['켜기', ...args]), quit() { on['before-quit']({preventDefault() { did.push('막음') }}); on['will-quit']?.(); end() }}
    const electron = {app, ipcMain: {handle() {}, on() {}}, Notification: class { show() { did.push('알림') } }, BrowserWindow: class { constructor() { did.push('창') } }}
    const modules = {electron, 'node:path': path, 'node:fs': {readFileSync: () => '{}'}, 'node:url': require('node:url'), './desk.cjs': {flush() {}, sweep() {}, overlay: () => ({})}, './tool.cjs': {close: () => new Promise(resolve => { closed = resolve })}, './web.cjs': {leave: async () => {}}}
    new Function('require', 'process', 'module', '__dirname', 'console', 'setTimeout', source + `
      works = {running: new Set(), stopAll: async () => {}, closeLines: async () => {}, hermes: {cancel() {}, leave: () => did.push('엔진 끄기 맡김'), stop: async () => did.push('엔진 꺼짐')}}`.replaceAll('did.', 'module.did.'))(
      name => modules[name] || {}, {versions: {electron: true}, argv: ['아테나.exe'], env: {}}, {did}, __dirname, {...console}, () => {})
    on['before-quit']({preventDefault() {}})
    for (const argv of launches) on['second-instance']({}, ['아테나.exe', '--allow-file-access-from-files', ...argv])
    closed(); await ended
    return did
  }
  assert.deepEqual(await leave(), ['엔진 끄기 맡김'])
  assert.deepEqual(await leave([], [file]), ['알림', '엔진 꺼짐', ['켜기', file]])
  assert.deepEqual(await leave(['--hidden']), ['엔진 끄기 맡김'])
  assert.deepEqual(await leave([], ['--quit'], []), ['알림', '엔진 끄기 맡김'])
})

// 교실 화면을 학생과 함께 볼 때가 있다. 어느 알림에도 일의 제목, 파일 이름, 물음, 답이 나오지 않는다.
test('윈도 알림에는 일에 적힌 글이 하나도 나오지 않고, 누르면 그 일이 열린다', async () => {
  const {EventEmitter} = require('node:events')
  const source = fs.readFileSync(path.join(__dirname, '..', 'main.cjs'), 'utf8'), {planned} = await import('../plan.mjs')
  const from = source.indexOf("works.on('end'"), part = source.slice(from, source.indexOf('session.defaultSession', from))
  const works = Object.assign(new EventEmitter(), {running: new Set()}), shown = [], opened = []
  class Notification extends EventEmitter { constructor(told) { super(); this.told = told } show() { shown.push(this) } }
  new Function('works', 'desk', 'win', 'leaving', 'Notification', 'planned', 'show', 'caution', part)(works, {prefs: {notify: true}}, {isFocused: () => false}, false, Notification, planned, id => opened.push(id), () => {})
  const name = '김민준', said = [{who: 'teacher', text: name, plan: true}, {who: 'agent', text: name, plan: true}]
  const given = {title: `${name} 상담`, project: name, status: name, messages: said, documents: [{name: `${name}.hwpx`}], permits: [{command: name}], question: {text: name}, fail: {text: name}}
  const all = [true, false].flatMap(protect => [['end', {state: 'done'}], ['end', {state: 'failed'}], ['end', {state: 'done', timed: 'weekly'}], ['held', {}], ['permit', {}], ['ask', {}]].map(([event, more], n) => [event, {...given, id: `${protect}${n}`, protect, ...more}]))
  for (const [event, work] of all) works.emit(event, work)
  assert.equal(shown.length, all.length)
  for (const note of shown) { assert.doesNotMatch(JSON.stringify(note.told), /김민준/); assert.ok(note.told.title && note.told.body); note.emit('click') }
  assert.deepEqual(opened, all.map(([, work]) => work.id))
})

test('보내기 대기 중에는 창 닫기와 끝내기를 확인하고, 거두거나 닫으면 다시 묻지 않는다', () => {
  const {EventEmitter} = require('node:events')
  const ipcMain = Object.assign(new EventEmitter(), {handle() {}}), questions = []
  let agent, win, answer = 0
  const electron = {
    ipcMain, contextBridge: {exposeInMainWorld(_, api) { agent = api }},
    ipcRenderer: {send(name, n) { ipcMain.emit(name, {sender: win.webContents, senderFrame: {url: win.url}}, n) }},
    dialog: {showMessageBoxSync(...args) { questions.push(args.at(-1)); return answer }},
    app: {isPackaged: true, getPath: () => __dirname, requestSingleInstanceLock: () => true, on() {}, whenReady: () => new Promise(() => {})},
    screen: {getPrimaryDisplay: () => ({workAreaSize: {width: 1366, height: 728}})},
    BrowserWindow: class extends EventEmitter {
      webContents = Object.assign(new EventEmitter(), {setWindowOpenHandler() {}})
      loadURL(url) { win = this; this.url = url }
      getNormalBounds() { return {} }
      isMaximized() { return false }
    }
  }
  // 실제 창이나 엔진, 사용자 폴더 없이 preload와 메인 사이 알림과 닫기 이벤트를 잇는다.
  const modules = {electron, 'node:fs': {readFileSync: () => '{}', writeFileSync() {}}, 'node:path': path, 'node:url': require('node:url'),
    './desk.cjs': {leaves: () => false, sending: () => false, dress() {}, flush() {}, overlay: () => ({color: '#fcfbf8', symbolColor: '#1c1b19', height: 47})}, './tool.cjs': {close() {}}, './aside.cjs': {was: () => null, close() {}}, './web.cjs': {place() {}}}
  const source = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8')
  new Function('require', source('preload.cjs'))(() => electron)
  const sureQuit = new Function('require', 'process', 'module', '__dirname', 'console', 'setTimeout', source('main.cjs') +
    '\nworks = {running: new Set(), list: () => [], wake() {}, prepare() {}, uncheck() {}, hermes: {cancel() {}}}; open(); return sureQuit')(
    name => modules[name] || {}, {versions: {electron: true}, argv: [], env: {}}, {}, __dirname, {...console}, () => {})
  const blocked = () => {
    let stopped = false
    win.emit('close', {preventDefault() { stopped = true }})
    return stopped
  }
  agent.pendingSends(2)
  assert.equal(blocked(), true)
  assert.deepEqual(questions.at(-1).buttons, ['잠시 기다리기', '보내지 않고 닫기'])
  assert.equal(sureQuit(), false)
  agent.pendingSends(0)
  assert.equal(blocked(), false)
  assert.equal(sureQuit(), true)
  assert.equal(questions.length, 2)
  agent.pendingSends(1)
  answer = 1
  assert.equal(blocked(), false)
  win.emit('closed')
  assert.equal(sureQuit(), true)
  assert.equal(questions.length, 3)
})

test('마지막 명단을 지우고 앱을 새로 켜도 다음 말을 보낸다', async t => {
  const works = setup(t), data = path.join(works.root, '..')
  works.school.keepWord('Aylin')
  await works.guard.mask('첫째', {texts: {text: 'Aylin'}})
  await works.guard.close()
  works.school.keepWord('Aylin', false)
  fs.rmSync(path.join(data, '학생 명단.json'), {force: true})
  const again = new Works(works.root, {desk: path.join(data, 'desk'), command: 'no-hermes'})
  t.after(() => again.guard.close())
  assert.equal((await again.guard.mask('둘째', {texts: {text: 'Aylin'}})).texts.text, 'Aylin')
})

test('문서의 [표1]은 잃어버린 값으로 알리지 않고, 가리개가 쓰는 종류의 모르는 표시만 알린다', async t => {
  const {guard} = setup(t)
  await guard.mask('일', {texts: {text: '안녕'}})
  assert.deepEqual((await guard.restore('일', {text: '[표1]과 [그림2], [학생7]'})).unknown, ['[학생7]'])
})

test('도구에서 새 값을 알게 된 동안의 말은 바로 전하지 않고 다음 말로 미룬다', async t => {
  const works = setup(t)
  let run
  works.ask = async (work, _, options) => {
    options.onSend()
    run = works.running.get(work.id)
    assert.ok(!run.learned)
    await works.hub.answer({do: 'mask', texts: ['010-0000-0027']}, work.id)
    return '끝'
  }
  await works.start('확인').done
  assert.equal(run.learned, true)
})

test('지금 전하는 말을 살피는 사이 도구가 새 값을 알게 되면 바로 전하지 않는다', async t => {
  const works = setup(t), steered = []
  let error
  works.ask = async (work, _, options) => {
    options.onSend()
    const run = works.running.get(work.id)
    run.line = {using: true, steer: async text => steered.push(text)}
    run.added = () => {}
    work.queued = [{text: '계속'}]
    const check = works.guard.check.bind(works.guard)
    works.guard.check = async (...args) => { const out = await check(...args); run.learned = true; return out } // 도구의 답이 먼저 온 때
    try { await works.steer(work.id, 0, '계속') } catch (e) { error = e } finally { works.guard.check = check }
    assert.equal(work.queued.length, 1)
    work.queued = []
    return '끝'
  }
  await works.start('확인').done
  assert.equal(error?.wait, true)
  assert.deepEqual(steered, [])
})

test('이름을 가리는 중에 멈추면 바로 풀리고, 다음 말은 앞의 계산을 기다리지 않으며, 다른 일이 가리는 중이면 그것은 끊지 않는다', async t => {
  // "느린 자료"가 든 글이면 1분, "긴 자료"가 든 글이면 3초 걸리는 가리개
  const slow = `import sys, time; sys.path.insert(0, ${JSON.stringify(ENGINE)}); import guard, privacy; real = privacy._send
def send(book, ask, texts, *rest, **more):
    said = ' '.join(texts.values()); time.sleep(60 if '느린 자료' in said else 3 if '긴 자료' in said else 0); return real(book, ask, texts, *rest, **more)
privacy._send = send; guard.main()`
  const works = setup(t, data => [PYTHON, '-B', '-c', slow, '--home', path.join(data, '가리개'), '--athena-root', path.join(data, 'works')]), sent = []
  works.ask = async (_, prompt, options) => { sent.push(prompt); options.onSend(); return '확인했습니다.' }
  const home = path.join(works.root, '..', '가리개'), rooms = () => fs.readdirSync(home).filter(name => name.startsWith('draft-')).length
  const masking = async (n = 1) => { while (!fs.existsSync(home) || rooms() < n) await new Promise(r => setTimeout(r, 20)) }
  const {work, done} = works.start('느린 자료 010-0000-0027'); await masking()
  let began = Date.now(); works.stop(work.id); await done
  assert.ok(Date.now() - began < 5000, `${Date.now() - began}ms`)
  assert.deepEqual([work.state, sent.length, works.running.size], ['stopped', 0, 0])
  work.messages = work.messages.filter(m => m.who !== 'teacher') // 지난 대화로 딸려 가면 또 느리다
  began = Date.now(); await works.say(work.id, '전화 010-0000-0028', null, [], {checked: true})
  assert.ok(Date.now() - began < 20000, `${Date.now() - began}ms`)
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  assert.match(sent[0], /전화 \[전화\d+\]/); assert.doesNotMatch(sent[0], /010-/)
  assert.equal((await works.guard.restore(work.id, {text: sent[0].match(/\[전화\d+\]/)[0]})).texts.text, '010-0000-0028')
  assert.equal(rooms(), 0) // 끊긴 계산의 임시 자리에는 실제 이름이 있다
  // 함께 가리던 다른 일은 끝까지 간다
  const other = works.start('긴 자료 010-0000-0029'); await masking()
  const again = works.start('느린 자료'); await masking(2)
  began = Date.now(); works.stop(again.work.id); await again.done; await other.done
  assert.ok(Date.now() - began < 20000, `${Date.now() - began}ms`)
  assert.deepEqual([again.work.state, other.work.state], ['stopped', 'done'], other.work.messages.at(-1).text)
})

test('가린 사본을 살피는 중에 멈추면, 놓다 만 사본을 AI가 만든 결과로 거두지 않는다', async t => {
  // 멈춤 파일이 있는 동안 파일 살피기가 1분 걸리는 가리개
  const slow = `import os, sys, time; sys.path.insert(0, ${JSON.stringify(ENGINE)}); import guard; real = guard.Guard.check
def check(self, scope, p):
    if p.get('files') and os.path.exists(os.path.join(self.home, '느림')): time.sleep(60)
    return real(self, scope, p)
guard.Guard.check = check; guard.main()`
  const works = setup(t, data => [PYTHON, '-B', '-c', slow, '--home', path.join(data, '가리개'), '--athena-root', path.join(data, 'works')])
  const flag = path.join(works.root, '..', '가리개', '느림')
  works.ask = async (work, prompt, options) => { options.onSend(); fs.writeFileSync(works.desk(work, '결과', '안내.txt'), '전화 010-0000-0027'); return '만들었습니다.' }
  const {work, done} = works.start('안내문 만들어 줘'); await done
  assert.deepEqual(work.documents.map(d => [d.name, d.versions.length]), [['안내.txt', 1]])
  works.ask = async (_, prompt, options) => { options.onSend(); return '확인했습니다.' }
  await works.relist(() => works.school.keepWord('은빛마을')); fs.writeFileSync(flag, '') // 놓은 문서를 새 명단으로 다시 놓는다
  const file = works.desk(work, '결과', '안내.txt'), old = fs.statSync(file).ino
  const again = works.say(work.id, '이어서 해 줘', null, [], {checked: true})
  while (!fs.existsSync(file) || fs.statSync(file).ino === old || !/\[전화/.test(fs.readFileSync(file, 'utf8'))) await new Promise(r => setTimeout(r, 20))
  await new Promise(r => setTimeout(r, 500)); works.stop(work.id); await again
  assert.equal(work.state, 'stopped')
  assert.deepEqual(work.documents.map(d => [d.name, d.versions.length]), [['안내.txt', 1]])
  fs.rmSync(flag); await works.say(work.id, '다시', null, [], {checked: true})
  assert.equal(work.state, 'done', work.messages.at(-1).text); assert.match(fs.readFileSync(file, 'utf8'), /^전화 \[전화\d+\]$/)
})

test('일의 양식을 다시 가리는 중에 가리개가 꺼지면 그 양식을 치우지 않고 두었다가 다음에 가린다', async t => {
  const works = setup(t), {work, done} = works.start('준비'); await done
  const folder = works.desk(work), kit = path.join(folder, '학교양식', '시험지'), park = works.folder(work, '치운 양식'), {guard} = works
  fs.mkdirSync(kit, {recursive: true}); fs.writeFileSync(path.join(kit, '메모.md'), '은빛마을 안내'); works.hide(work.id, '은빛마을')
  await guard.mask(work.id, {texts: {text: '은빛마을'}, hide: ['은빛마을']})
  const {reapply} = guard; guard.reapply = (...args) => { const got = reapply.apply(guard, args); setTimeout(() => guard.quit(work.id), 0); return got }
  await assert.rejects(works.school.remask(folder, work.id, park)); guard.reapply = reapply
  assert.deepEqual([fs.existsSync(kit), fs.existsSync(park)], [true, false])
  assert.deepEqual(await works.school.remask(folder, work.id, park), [])
  assert.doesNotMatch(fs.readFileSync(path.join(kit, '메모.md'), 'utf8'), /은빛마을/)
})
