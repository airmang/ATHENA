// 파일 화면: 고른 폴더 밖과 앱의 자리는 어떤 길로도 열리지 않고, 찾기와 차례가 맞고, 손대는 일은 되돌릴 수 있는 것만 한다.
const test = require('node:test'), assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const {Files, within} = require('../files.cjs')

function seat(t, more = {}) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'files-'))); t.after(() => fs.rmSync(top, {recursive: true, force: true}))
  const at = (...rest) => path.join(top, ...rest), put = (name, text = '글') => { fs.mkdirSync(path.dirname(at(name)), {recursive: true}); fs.writeFileSync(at(name), text); return at(name) }
  fs.mkdirSync(at('받은 것')); fs.mkdirSync(at('앱')); put('밖/비밀.txt'); put('앱/가리개/scopes/이름표.json')
  const files = new Files({home: at('앱'), secret: () => [at('앱')], ...more}); files.add(at('받은 것'))
  return {at, put, files, root: at('받은 것')}
}
const names = list => list.map(f => f.name)
const wait = ms => new Promise(r => setTimeout(r, ms))

test('폴더 안인지: 위로 가기, 이름이 비슷한 옆 폴더, 다른 드라이브와 네트워크 자리는 밖이다', () => {
  assert.ok(within('/a/b', '/a/b')); assert.ok(within('/a/b', '/a/b/c')); assert.ok(within('/a/b', '/a/b/..표/c'))
  for (const out of ['/a', '/a/bc', '/a/b/../c', '/']) assert.ok(!within('/a/b', out), out)
  const w = path.win32
  assert.ok(within('C:\\문서', 'c:\\문서\\가.hwp', w)); assert.ok(within('C:\\', 'C:\\가', w))
  for (const out of ['D:\\문서\\가.hwp', 'C:\\문서들\\가', 'C:\\문서\\..\\가', '\\\\서버\\문서\\가']) assert.ok(!within('C:\\문서', out, w), out)
})

test('고른 폴더 안의 실제 자리만 열고, 링크로 나가는 길과 앱의 자리는 막는다', async t => {
  const {at, put, files, root} = seat(t)
  put('받은 것/안/공문.txt'); fs.symlinkSync(at('밖'), at('받은 것', '밖으로')); fs.symlinkSync(at('밖/비밀.txt'), at('받은 것', '비밀.txt')); fs.symlinkSync(at('받은 것/안'), at('받은 것', '지름길'))
  assert.deepEqual(names(await files.list(root)).sort(), ['안', '지름길']) // 밖으로 이어진 것은 보이지도 않는다
  assert.deepEqual(names(await files.list(at('받은 것/지름길'))), ['공문.txt'])
  for (const bad of [at('밖'), at('받은 것', '..', '밖'), path.join(root, '밖으로'), root + '/../밖/비밀.txt', '받은 것', '', null, at('앱')]) await assert.rejects(files.list(bad), /고른 폴더/, String(bad))
  for (const bad of [at('밖/비밀.txt'), at('받은 것/비밀.txt'), at('받은 것/밖으로/비밀.txt')]) {
    await assert.rejects(files.peek(bad), /고른 폴더/); await assert.rejects(files.real(bad), /고른 폴더/); await assert.rejects(files.rename(bad, '새 이름.txt'), /고른 폴더/); await assert.rejects(files.movable(bad), /고른 폴더/)
  }
  await assert.rejects(files.folder(at('밖'), '새 폴더'), /고른 폴더/)
  assert.ok(fs.existsSync(at('밖/비밀.txt')))
})

test('위 폴더를 골라도 앱의 자료 자리는 보이지 않고 찾아지지 않으며, 그 자리를 품은 폴더는 옮기거나 지우지 못한다', async t => {
  const {at, put, files} = seat(t, {})
  put('밖/이름표.json'); files.add(at())
  assert.ok(!names(await files.list(at())).includes('앱'))
  await assert.rejects(files.list(at('앱')), /고른 폴더/); await assert.rejects(files.peek(at('앱/가리개/scopes/이름표.json')), /고른 폴더/)
  assert.deepEqual((await files.find(at(), '이름표')).list.map(f => f.path), [at('밖/이름표.json')])
  assert.throws(() => files.add(at('앱/가리개')), /아테나가 쓰는/)
  fs.mkdirSync(at('겹/앱'), {recursive: true}); files.secret = () => [at('겹/앱')]
  await assert.rejects(files.movable(at('겹')), /아테나가 쓰는/); await assert.rejects(files.rename(at('겹'), '딴 이름'), /아테나가 쓰는/)
  await assert.rejects(files.movable(at()), /고른 폴더 자체/)
})

test('숨은 파일은 보이라고 할 때만 보이고, 폴더는 폴더로 온다', async t => {
  const {put, files, root} = seat(t)
  for (const name of ['.숨김', '~$계획.docx', 'desktop.ini', '계획.docx', '폴더/안.txt']) put('받은 것/' + name)
  assert.deepEqual(names(await files.list(root)).sort(), ['계획.docx', '폴더'].sort()); assert.equal((await files.list(root, true)).length, 5)
  const [doc, dir] = ['계획.docx', '폴더'].map(name => async () => (await files.list(root)).find(f => f.name === name))
  assert.equal((await doc()).kind, '워드'); assert.equal((await dir()).dir, true); assert.equal((await doc()).size, 3)
})

test('이름으로 찾기: 하위 폴더까지, 낱말은 모두 들어야 하고, 풀어 쓴 한글도 찾으며, 끝까지 못 보면 그렇다고 알린다', async t => {
  const {put, files, root} = seat(t)
  put('받은 것/2026/3월/체험학습 계획서.hwpx'); put('받은 것/' + '체험학습 정산.xlsx'.normalize('NFD')); put('받은 것/계획.txt'); put('받은 것/.git/체험학습')
  const found = await files.find(root, '체험학습')
  assert.equal(found.list.length, 2); assert.equal(found.more, false)
  assert.deepEqual(names((await files.find(root, '계획 체험')).list), ['체험학습 계획서.hwpx']); assert.equal((await files.find(root, '계획 체험')).list[0].where, path.join('2026', '3월'))
  assert.equal((await files.find(null, '계획')).list.length, 2) // 폴더를 정하지 않으면 고른 폴더 모두
  for (let n = 0; n < 40; n++) put(`받은 것/많이/공문 ${n}.txt`)
  const few = await files.find(root, '공문', {hits: 10}); assert.equal(few.list.length, 10); assert.equal(few.more, true)
  assert.equal((await files.find(root, '공문', {seen: 5})).more, true)
})

test('차례: 폴더가 먼저이고, 숫자는 수로 견주고, 날짜와 크기는 새것과 큰 것부터다', async () => {
  const {order, words} = await import('../files.mjs')
  const f = (name, at, size, dir = false) => ({name, at, size, dir}), list = [f('공문 10.hwp', 3, 1), f('공문 2.hwp', 1, 9), f('나', 9, 0, true), f('가', 2, 0, true)]
  assert.deepEqual(names(order(list, 'name')), ['가', '나', '공문 2.hwp', '공문 10.hwp']); assert.deepEqual(names(order(list, 'name', true)), ['나', '가', '공문 10.hwp', '공문 2.hwp'])
  assert.deepEqual(names(order(list, 'at', true)), ['나', '가', '공문 10.hwp', '공문 2.hwp']); assert.deepEqual(names(order(list, 'size', true)), ['가', '나', '공문 2.hwp', '공문 10.hwp'])
  assert.equal(names(list)[0], '공문 10.hwp') // 준 목록은 바꾸지 않는다
  assert.equal(words.size(0), '0B'); assert.equal(words.size(1536), '1.5KB'); assert.equal(words.size(20 * 1024 * 1024), '20MB')
})

test('이름 바꾸기와 새 폴더: 있는 것을 덮지 않고, 확장자는 그대로 두고, 폴더를 벗어나는 이름은 받지 않는다', async t => {
  const {at, put, files, root} = seat(t)
  const a = put('받은 것/가.hwp', '가'); put('받은 것/나.hwp', '나')
  await assert.rejects(files.rename(a, '나'), /이미 있습니다/); assert.equal(fs.readFileSync(at('받은 것/나.hwp'), 'utf8'), '나')
  for (const bad of ['../밖/다', '다/라', '', '  ', '..', '다:라', 'con', 'a'.repeat(250)]) await assert.rejects(files.rename(a, bad), /이름/, bad)
  assert.equal(await files.rename(a, '새 이름'), at('받은 것/새 이름.hwp')); assert.equal(await files.rename(at('받은 것/새 이름.hwp'), '끝.hwp'), at('받은 것/끝.hwp'))
  assert.equal(await files.folder(root, '3월'), at('받은 것/3월')); await assert.rejects(files.folder(root, '3월'), /이미 있습니다/); await assert.rejects(files.folder(root, '../밖2'), /이름/)
  assert.equal(await files.rename(at('받은 것/3월'), '4월.자료'), at('받은 것/4월.자료'))
})

test('미리보기: 그림, 글, 표, 한글 문서를 보이고 원본은 바꾸지 않으며 변환한 사본을 남기지 않는다', async t => {
  const asked = [], {at, put, files} = seat(t, {document: async ask => { asked.push(ask); if (ask.do === 'hwpx') fs.writeFileSync(ask.target, '바꾼 것'); return ['open', 'peek'].includes(ask.do) ? {html: `<p>${path.basename(ask.path)}</p>`} : {} }})
  assert.deepEqual(await files.peek(put('받은 것/글.txt', '안녕')), {text: '안녕', as: 'txt', cut: false})
  fs.writeFileSync(at('받은 것/표.csv'), Buffer.from([0xc0, 0xcc, 0xb8, 0xa7])) // 엑셀이 저장한 CP949
  assert.equal((await files.peek(at('받은 것/표.csv'))).text, '이름')
  assert.equal((await files.peek(put('받은 것/그림.PNG', 'x'))).image.type, 'image/png')
  const hwp = put('받은 것/공문.hwp', '원본'); assert.match((await files.peek(hwp)).html, /<p>/); assert.equal(fs.readFileSync(hwp, 'utf8'), '원본')
  const made = asked.find(a => a.do === 'hwpx').target; assert.ok(!made.startsWith(at('받은 것')) && !fs.existsSync(made))
  const n = asked.length; await files.peek(hwp); assert.equal(asked.length, n) // 바뀌지 않은 파일은 다시 그리지 않는다
  assert.match((await files.peek(put('받은 것/협의록.docx'))).html, /<p>/); assert.deepEqual([asked.at(-1).do, asked.at(-1).as], ['peek', 'word']) // 워드는 AI에게 줄 글이 아니라 결과 화면과 같은 모양으로
  assert.deepEqual(await files.peek(put('받은 것/설치.exe')), {none: true})
})

test('자막, 코드, 압축 파일은 결과 화면과 같은 미리보기로 보이고 눌러 돌릴 수 있는 것은 종류가 없다', async t => {
  const {put, files} = seat(t), {kindOf} = require('../files.cjs')
  assert.deepEqual((await files.peek(put('받은 것/알림.srt', '1\n안녕'))).peek, {kind: 'text', form: 'code', text: '1\n안녕'})
  assert.equal((await files.peek(put('받은 것/합치기.py', 'print(1)'))).peek.form, 'code'); assert.equal((await files.peek(put('받은 것/그림.svg', '<svg/>'))).peek.form, 'svg')
  assert.ok(kindOf('알림.srt')); for (const name of ['합치기.py', '그림.svg', '안내.html']) assert.equal(kindOf(name), '')
})
// 화면이 부르는 것에 가짜 일과 전자를 물린다
function table(t, works) {
  const Module = require('node:module'), {EventEmitter} = require('node:events'), load = Module._load, {at, put} = seat(t)
  t.mock.method(Module, '_load', (name, ...rest) => name === 'electron' ? {app: {getPath: key => key === 'userData' ? at('앱') : at('받은 것'), isPackaged: false}} : load(name, ...rest))
  const all = Object.assign(new EventEmitter(), {deskRoot: at('앱'), hermes: {home: () => at('앱')}, list: () => []}, works), told = []
  return {at, put, works: all, told, run: require('../files.cjs').commands({works: all, win: () => ({webContents: {send: name => told.push(name)}}), picked: new Set(), sure: () => true})}
}
test('만든 문서에 웹 문서는 보이고 화면 도구는 보이지 않는다', async t => {
  const box = {}, doc = (name, more) => ({name, versions: [{n: 1, hash: name, file: name, ...more}]})
  const {put, run} = table(t, {list: () => [{id: 'w', title: '일', savedTo: {'안내.html': 'D:/학년부/안내.html'}, documents: [doc('안내.html'), doc('도구.html', {uses: []})]}], file: (_, name) => box[name]})
  for (const name of ['안내.html', '도구.html']) box[name] = put('밖/' + name, '<p>')
  const list = await run.fileList({path: 'made:'}); assert.deepEqual(names(list), ['안내.html']); assert.equal(list[0].made.saved, true)
})
test('어느 길로든 일이 받은 파일과 작업 폴더에서 바뀐 파일은 새로 받은 파일에서 빠지고 화면에 알린다', async t => {
  const {at, put, run, works, told} = table(t, {}); await run.fileAdd({key: 'downloads'}); const file = put('받은 것/공문.zip', 'zip'); put('받은 것/회비.xlsx', '표')
  assert.deepEqual(names((await run.fileInbox()).list).sort(), ['공문.zip', '회비.xlsx']); told.length = 0
  works.emit('took', [file]); for (let n = 0; n < 200 && !told.length; n++) await wait(5)
  assert.deepEqual(told, ['folder']); assert.deepEqual(names((await run.fileInbox()).list), ['회비.xlsx']); await run.fileDrop({path: at('받은 것')})
})

test('고른 폴더는 이 PC에 기억하고, 빼면 잊는다. 모두 지우기에 들고 옮기기에는 들지 않는다', t => {
  const {at, files, root} = seat(t)
  files.add(root); assert.deepEqual(files.roots, [root])
  assert.deepEqual(new Files({home: at('앱'), secret: () => []}).roots, [root]); files.drop(root); assert.deepEqual(new Files({home: at('앱'), secret: () => []}).roots, [])
  const code = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8')
  assert.match(code('work.cjs').match(/const OURS = .*/)[0], /'파일\.json'/); assert.doesNotMatch(code('move.cjs').match(/const DATA = .*/)[0], /'파일\.json'/)
})

test('새로 받은 파일: 사흘 안에 생긴 문서만 새것부터 여섯, 받는 중인 것·보지 않기로 한 것·일에 넣은 것·아테나가 만든 것은 뺀다', async t => {
  const {createHash} = require('node:crypto'), mine = [createHash('sha256').update('아테나가 만든 글').digest('hex'), Buffer.byteLength('아테나가 만든 글')]
  const {at, put, files} = seat(t, {ours: () => new Map([mine])}), day = 864e5
  assert.equal((await files.fresh()).none, false); assert.deepEqual((await files.fresh()).list, [])
  for (const name of ['가.hwp', '나.hwpx', '안/다.pdf', '라.xlsx', '마.zip']) { put('받은 것/' + name, name); await wait(15) }
  put('받은 것/받는 중.hwp.crdownload'); put('받은 것/불여우.hwp.part'); put('받은 것/불여우.hwp', ''); put('받은 것/~$나.docx'); put('받은 것/사진.png'); put('받은 것/설치.exe'); put('받은 것/사본.hwpx', '아테나가 만든 글')
  assert.deepEqual(names((await files.fresh()).list), ['마.zip', '라.xlsx', '다.pdf', '나.hwpx', '가.hwp'])
  assert.deepEqual((await files.fresh({now: Date.now() + 3 * day + 60000})).list, []); assert.equal((await files.fresh({now: Date.now() + 2.9 * day})).list.length, 5)
  await files.pass([at('받은 것/라.xlsx')]); await files.pass([at('받은 것/가.hwp'), at('밖/비밀.txt')]) // 넣은 자료 가운데 고른 폴더 밖의 것은 적지 않는다
  assert.deepEqual(names((await files.fresh()).list), ['마.zip', '다.pdf', '나.hwpx']); assert.ok(!fs.readFileSync(at('앱/파일.json'), 'utf8').includes('비밀'))
  assert.deepEqual(names((await new Files({home: at('앱'), secret: () => [], ours: () => new Map([mine])}).fresh()).list), ['마.zip', '다.pdf', '나.hwpx']) // 껐다 켜도 기억한다
  fs.renameSync(at('받은 것/라.xlsx'), at('받은 것/안/라.xlsx')); assert.equal((await files.fresh()).list.length, 3) // 옮겨도 다시 나오지 않는다
  for (let n = 0; n < 6; n++) put(`받은 것/더 ${n}.docx`, `더 ${n}`)
  const many = await files.fresh(); assert.equal(many.list.length, 6); assert.equal(many.more, true)
  files.drop(at('받은 것')); assert.equal((await files.fresh()).none, true)
})

test('고른 폴더에 파일이 생기면 곧 알리고, 뺀 폴더는 더 보지 않는다', async t => {
  const {put, files, root} = seat(t); let told = 0
  files.watch(() => told++, 30); t.after(() => files.unwatch())
  put('받은 것/새.hwp'); put('받은 것/새 2.hwp'); await wait(200); assert.equal(told, 1) // 잇달아 온 것은 한 번에 알린다
  files.drop(root); files.watch(() => told++, 30); put('받은 것/또.hwp'); await wait(150); assert.equal(told, 1)
})

test('고른 폴더 하나가 느리거나 끊겨도 다른 폴더의 목록, 미리보기, 이름 바꾸기는 기다리지 않는다', async t => {
  const {at, put, files, root} = seat(t), slow = at('밖'), real = fs.promises.realpath, sync = fs.realpathSync
  put('받은 것/가.txt'); files.add(slow)
  const stop = file => String(file).startsWith(slow)
  fs.promises.realpath = async file => { if (stop(file)) await wait(700); return real(file) }; fs.realpathSync = Object.assign(file => { assert.ok(!stop(file), '느린 폴더를 멈춰 기다린다'); return sync(file) }, sync)
  t.after(() => { fs.promises.realpath = real; fs.realpathSync = sync })
  const from = Date.now()
  assert.deepEqual(names(await files.list(root)), ['가.txt']); assert.equal((await files.peek(at('받은 것/가.txt'))).text, '글'); await files.rename(at('받은 것/가.txt'), '나')
  assert.ok(Date.now() - from < 500, `${Date.now() - from}ms`)
})

test('일에 넣기: 너무 많거나 없는 파일이 섞이면 말없이 빼지 않고 까닭과 이름을 알린다', async t => {
  const {at, put, files} = seat(t), list = Array.from({length: 201}, (_, n) => put(`받은 것/${n}.txt`))
  await assert.rejects(files.use(list), /200개/); assert.equal((await files.use(list.slice(0, 200))).length, 200)
  await assert.rejects(files.use([list[0], at('받은 것/없는 공문.hwp')]), /없는 공문\.hwp/); await assert.rejects(files.use([at('받은 것')]), /폴더는 넣을 수 없/)
})

test('다른 이름으로 불러도 앱의 자료를 품은 폴더는 옮기거나 지우지 못한다', async t => {
  const {at, files} = seat(t), real = fs.promises.realpath
  fs.mkdirSync(at('받은 것/긴 이름/앱'), {recursive: true}); files.secret = () => [at('받은 것/긴 이름/앱')]
  fs.promises.realpath = async file => real(String(file).replace('긴이~1', '긴 이름')); t.after(() => { fs.promises.realpath = real }) // 윈도의 짧은 이름
  await assert.rejects(files.movable(at('받은 것/긴이~1')), /아테나가 쓰는/)
})

test('한글 문서를 바꾸는 사이 다른 파일을 고르면 다음 엔진을 켜지 않는다', async t => {
  const asked = []; let done
  const {put, files} = seat(t, {document: async ask => { asked.push(ask.do); if (ask.do === 'hwpx') await new Promise(r => { done = r }); return {html: '글'} }})
  const first = files.peek(put('받은 것/가.hwp')); while (!done) await wait(5)
  const second = files.peek(put('받은 것/나.txt')); await second; done()
  assert.deepEqual(await first, {none: true}); assert.deepEqual(asked, ['hwpx'])
})

test('새로 받은 파일: 만든 문서와 크기가 같은 것만 읽고, 읽지 못한 것은 기억하지 않아 다음에 다시 본다', async t => {
  const {createHash} = require('node:crypto'), text = '아테나가 만든 글', mine = [createHash('sha256').update(text).digest('hex'), Buffer.byteLength(text)]
  const {at, put, files} = seat(t, {ours: () => new Map([mine])}), read = fs.promises.readFile, opened = []; let locked = true
  fs.promises.readFile = async (file, ...rest) => { opened.push(path.basename(file)); if (locked) throw Object.assign(new Error('잠김'), {code: 'EBUSY'}); return read(file, ...rest) }; t.after(() => { fs.promises.readFile = read })
  put('받은 것/받은 공문.hwpx', '훨씬 긴 다른 글입니다. 온라인에만 있을 수 있습니다.'); put('받은 것/사본.hwpx', text)
  assert.equal((await files.fresh()).list.length, 2); assert.deepEqual(opened, ['사본.hwpx'])
  locked = false; assert.deepEqual(names((await files.fresh()).list), ['받은 공문.hwpx'])
  await wait(20); put('받은 것/사본.hwpx', '교사가 고친 새 글'); assert.equal((await files.fresh()).list.length, 2) // 고친 문서는 다시 보인다
})

test('지켜보기: 뺀 폴더는 바로 그만 보고, 더한 폴더는 바로 보며, 숨은 파일이 바뀐 것은 알리지 않는다', async t => {
  const {at, put, files, root} = seat(t); let told = 0
  files.watch(() => told++, 30); t.after(() => files.unwatch())
  put('받은 것/~$열어 둠.docx'); await wait(150); assert.equal(told, 0)
  files.add(at('밖')); put('밖/새 공문.hwp'); await wait(150); assert.equal(told, 1)
  files.drop(root); put('받은 것/또.hwp'); await wait(150); assert.equal(told, 1)
})

test('겹쳐 부른 읽기는 한 번에 하나만 돌고, 그사이 온 것은 끝난 뒤 한 번으로 묶는다', async () => {
  const {once} = await import('../files.mjs'); let on = 0, most = 0, count = 0
  const run = once(async () => { count++; most = Math.max(most, ++on); await wait(20); on-- })
  await Promise.all([run(), run(), run(), run()]); assert.equal(most, 1); assert.equal(count, 2); await run(); assert.equal(count, 3)
  let fail = true; const shaky = once(async () => { if (fail) throw new Error('끊김') }); await assert.rejects(shaky(), /끊김/); fail = false; await shaky()
})
