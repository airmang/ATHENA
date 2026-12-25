// 작업 폴더: 고른 폴더에서 바로 일하기, 사본, 되돌리기. AI 자리에는 정해진 일을 넣는다.
const test = require('node:test'), assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
delete process.env.SCHOOL_ENGINE_HOME
const {Works, document} = require('../work.cjs')
test.after(() => document.rest())

function setup(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'folders-'))), place = path.join(root, '수업 자료')
  const config = path.join(root, 'desk/engine/config.yaml'); fs.mkdirSync(path.dirname(config), {recursive: true}); fs.writeFileSync(config, 'model: {}\n')
  const works = new Works(path.join(root, 'app/works'), {desk: path.join(root, 'desk'), command: '부르지-않는-헤르메스'})
  t.after(async () => { await works.closeLines(); await works.guard.close(); fs.rmSync(root, {recursive: true, force: true, maxRetries: 5}) })
  works.hermes.shell.own = false; works.hermes.waking = Promise.resolve(); works.hermes.vet = async () => false; works.connect = async () => {}
  works.pipes.add({close: async () => {}}) // 켜져 있는 엔진. 없으면 뒤에서 도는 명령도 없는 것으로 본다
  const prompts = []; works.did = () => {}
  works.ask = async (work, prompt, options) => { options.onSend(); prompts.push(prompt); await works.did(work); return '했습니다.\n[분류] 수업 | 자료 정리' }
  const put = (name, text) => { const file = path.join(place, name); fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, text); return file }
  const all = (at = place) => Object.fromEntries(fs.readdirSync(at, {recursive: true, withFileTypes: true}).filter(e => e.isFile()).map(e => path.join(e.parentPath, e.name)).sort().map(f => [path.relative(at, f).replaceAll('\\', '/'), fs.readFileSync(f, 'utf8')]))
  put('계획.txt', '1학기 계획'); put('활동지.txt', '활동지 원본'); put('낡은 것.txt', '낡음')
  const start = async text => { const {work, done} = works.start(text, [], {protect: false, folders: [place]}); await done; assert.equal(work.state, 'done', work.messages.at(-1).text); return work }
  return {root, place, works, prompts, put, all, start}
}

const still = async ok => { for (let n = 0; !ok() && n < 300; n++) await new Promise(done => setTimeout(done, 10)); assert.ok(ok()) } // 될 때까지 기다린다

test('고른 폴더에서 바꾼 파일을 말마다 적고, 그 말 앞으로 되돌리고, 되돌린 것도 되돌린다', async t => {
  const {place, works, put, all, start} = setup(t), first = all()
  works.did = () => { put('계획.txt', '2학기 계획'); put('1차시/학습지.txt', '새 학습지'); fs.mkdirSync(path.join(place, '2차시')); fs.renameSync(path.join(place, '활동지.txt'), path.join(place, '2차시/활동지.txt')); fs.rmSync(path.join(place, '낡은 것.txt')) }
  const work = await start('차시별로 정리해 줘'), one = all()
  assert.deepEqual(work.edits[0].list.map(({kind, path: p, from}) => [kind, p, from]).sort(), [['고침', '수업 자료/계획.txt', undefined], ['새로', '수업 자료/1차시/학습지.txt', undefined], ['없앰', '수업 자료/낡은 것.txt', undefined], ['옮김', '수업 자료/2차시/활동지.txt', '수업 자료/활동지.txt']])
  assert.equal(work.edits[0].at, work.messages.findLast(m => m.who === 'teacher').at)
  works.did = () => put('계획.txt', '3학기 계획')
  await works.say(work.id, '계획을 다시 고쳐 줘'); const two = all()
  assert.equal(work.edits.length, 2)
  await works.undoFolder({id: work.id, n: work.edits[1].n}); assert.deepEqual(all(), one)
  await works.undoFolder({id: work.id, n: work.edits[0].n}); assert.deepEqual(all(), first)
  assert.ok(!fs.existsSync(path.join(place, '1차시')) && !fs.existsSync(path.join(place, '2차시')), 'AI가 만든 빈 폴더도 뺀다')
  await works.undoFolder({id: work.id, n: work.edits.at(-1).n}); assert.deepEqual(all(), one); assert.match(work.messages.at(-1).text, /취소/)
  await works.undoFolder({id: work.id, n: work.edits[2].n}); assert.deepEqual(all(), two)
  assert.deepEqual(fs.readdirSync(place).filter(name => name.startsWith('.')), [], '교사의 폴더에 앱 파일을 남기지 않는다')
})

test('되돌리기를 취소했다가 다시 되돌리면 되돌렸다고 적는다', async t => {
  const {works, put, all, start} = setup(t), first = all(), told = []
  works.did = () => put('계획.txt', 'AI가 고침'); const work = await start('고쳐 줘'), one = all()
  for (const [n, now] of [[0, first], [1, one], [2, first], [3, one]]) { await works.undoFolder({id: work.id, n: work.edits[n].n}); assert.deepEqual(all(), now); told.push(/^되돌리기를 취소해/.test(work.messages.at(-1).text)) }
  assert.deepEqual(told, [false, true, false, true])
})

test('그 뒤에 교사가 고친 파일은 되돌리지 않고 알린다', async t => {
  const {works, put, all, start} = setup(t)
  works.did = () => { put('계획.txt', 'AI가 고침'); put('활동지.txt', 'AI가 고침') }
  const work = await start('고쳐 줘'); put('활동지.txt', '교사가 다시 고침')
  await works.undoFolder({id: work.id, n: work.edits[0].n})
  assert.deepEqual([all()['계획.txt'], all()['활동지.txt']], ['1학기 계획', '교사가 다시 고침'])
  assert.match(work.messages.at(-1).text, /활동지\.txt/)
})

test('사본을 남기지 못하면 일을 시작하지 않고, 큰 파일은 사본이 없다고 알린다', async t => {
  const {works, put, prompts, place, start} = setup(t)
  const real = fs.promises.copyFile; t.mock.method(fs.promises, 'copyFile', async (from, ...more) => { if (/계획/.test(from)) throw Object.assign(new Error('잠김'), {code: 'EBUSY'}); return real(from, ...more) })
  const {work, done} = works.start('정리해 줘', [], {protect: false, folders: [place]}); await done
  assert.equal(work.state, 'failed'); assert.match(work.messages.at(-1).text, /계획\.txt.*사본/); assert.equal(prompts.length, 0)
  t.mock.restoreAll()
  fs.truncateSync(put('수업 영상.mp4', ''), 101 * 2 ** 20)
  works.did = () => fs.renameSync(path.join(place, '수업 영상.mp4'), path.join(place, '1차시 영상.mp4'))
  const next = await start('정리해 줘'); assert.ok(next.messages.some(m => m.who === 'app' && /수업 영상\.mp4/.test(m.text)))
  await works.undoFolder({id: next.id, n: next.edits[0].n}); assert.ok(fs.existsSync(path.join(place, '수업 영상.mp4')), '옮기기만 한 큰 파일은 제자리로 옮긴다')
})

test('엔진이 파일을 고쳐도 되는지 물으면 고른 폴더 안은 앱이 답하고, 지우기와 폴더 밖은 교사에게 묻는다', async t => {
  const {root, place, works, start} = setup(t), asked = []
  delete works.ask
  const call = (p, more) => ({id: p, text: p, always: false, edit: {tool: more ? 'patch' : 'write_file', path: p, args: {path: p, ...more}}})
  const list = [call(path.join(place, '새 폴더/새것.txt')), call(path.join(root, '밖.txt')), call(path.join(place, '../밖.txt')), call(place + '2/밖.txt'),
    call(path.join(place, '낡은 것.txt'), {mode: 'patch', patch: `*** Begin Patch\n*** Delete File: ${path.join(place, '낡은 것.txt')}\n*** End Patch`}), {id: 'rm', text: 'rm a', always: true}]
  works.on('permit', work => { const [p] = work.permits; asked.push(p.id); if (p.id.endsWith('낡은 것.txt')) assert.match(p.text, /^파일을 지우/); setImmediate(() => works.permit({id: work.id, ask: p.id, answer: 'no'})) })
  const got = []
  works.connect = async () => ({used: () => [], failed: () => null, quiet: () => 0, close: async () => {}, say: async (text, {onPermit}) => { for (const p of list) got.push(await new Promise(done => onPermit(p, done))); return {text: '했습니다', spoke: true} }})
  await start('정리해 줘')
  assert.deepEqual(got, ['once', 'no', 'no', 'no', 'no', 'no']); assert.equal(asked.length, 5)
})

test('폴더는 일에 남아 다음 말에도 위치를 알리고, 보호를 켠 일과 앱 폴더에는 받지 않는다', async t => {
  const {root, place, works, put, prompts, start} = setup(t); put('AGENTS.md', '차시 이름은 두 자리로')
  const work = await start('정리해 줘'); await works.say(work.id, '이어서')
  for (const text of prompts) { assert.ok(text.includes(place.replaceAll('\\', '/'))); assert.match(text, /AGENTS\.md/) }
  assert.deepEqual(JSON.parse(fs.readFileSync(works.folder(work, 'work.json'), 'utf8')).folders, [place])
  const other = path.join(root, '평가 자료'); fs.mkdirSync(other)
  await works.setFolders({id: work.id, folders: [place, other]}); assert.deepEqual(work.folders, [place, other])
  await works.setFolders({id: work.id, folders: [other]}); await works.say(work.id, '또'); assert.ok(!prompts.at(-1).includes(place.replaceAll('\\', '/')))
  assert.throws(() => works.setFolders({id: work.id, folders: [root]}), /아테나가 쓰는 폴더/)
  assert.throws(() => works.start('정리해 줘', [], {folders: [place]}), /보호를 켠 일/)
})

test('다른 PC로 옮기거나 폴더가 없어졌으면 시작하지 않고 까닭을 알린다', async t => {
  const {place, works, prompts, start} = setup(t), work = await start('정리해 줘'); fs.renameSync(place, place + ' 옛것')
  await works.say(work.id, '이어서'); assert.equal(work.state, 'failed'); assert.match(work.messages.at(-1).text, /수업 자료.*찾지 못/); assert.equal(prompts.length, 1)
})

// 아래는 사본과 되돌리기만 따로 본다. turn: AI가 한 말, undo: 되돌리고 남긴 말
const {Folders, undone} = require('../folders.cjs')
function bare(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'undo-'))), place = path.join(root, '자료'), app = path.join(root, 'app'); fs.mkdirSync(place); fs.mkdirSync(app)
  t.after(() => fs.rmSync(root, {recursive: true, force: true, maxRetries: 5}))
  const folders = new Folders(path.join(app, '폴더 사본'), {inside: () => false, own: [app]}), work = {id: 'w1', folders: [place]}, at = name => path.join(place, name)
  const put = (name, text) => { fs.mkdirSync(path.dirname(at(name)), {recursive: true}); fs.writeFileSync(at(name), text); return at(name) }
  const all = () => Object.fromEntries(fs.readdirSync(place, {recursive: true}).map(f => [f.replaceAll('\\', '/'), at(f)]).filter(([, f]) => fs.statSync(f).isFile()).sort().map(([f, p]) => [f, fs.statSync(p).size > 1000 ? '큰 파일' : fs.readFileSync(p, 'utf8')]))
  const turn = async job => { await folders.before(work, {at: '그때'}); await job(); await folders.after(work) }
  const undo = async n => { const out = await folders.undo(work, n); await folders.after(work, {back: true}); return undone(out) }
  const jam = (name, bad) => { const was = fs.promises[name]; fs.promises[name] = async (...args) => { if (bad(...args)) throw Object.assign(new Error('잠김'), {code: 'EPERM'}); return was(...args) }; return () => { fs.promises[name] = was } }
  t.mock.method(console, 'error', () => {})
  return {root, place, folders, work, at, put, all, turn, undo, jam}
}

test('말이 끝나거나 되돌린 뒤에 새로 생겼거나 바뀐 파일을 알린다. 없앤 파일은 알리지 않는다', async t => {
  const {put, at, turn, undo, folders} = bare(t), told = []; folders.left = files => told.push(files.map(f => path.basename(f)).sort()); put('명단.txt', '원본'); put('옛것.txt', '옛것'); put('그대로.txt', '그대로')
  await turn(() => { put('명단.txt', '고침'); put('정산.txt', '새로'); fs.rmSync(at('옛것.txt')) }); assert.deepEqual(told, [['명단.txt', '정산.txt']])
  await undo(1); assert.deepEqual(told[1], ['명단.txt', '옛것.txt'])
})

test('되돌리다 막혀도 원래 파일은 남고, 다시 되돌리면 처음과 같다', async t => {
  const {put, at, all, turn, undo, jam, work} = bare(t), film = put('영상.mp4', ''); fs.truncateSync(film, 101 * 2 ** 20); put('글.txt', '원본')
  await turn(() => { fs.renameSync(film, at('원본.mp4')); fs.writeFileSync(film, '압축본'); fs.renameSync(at('글.txt'), at('새 글.txt')) })
  const open = jam('rename', (from, to) => to === film || to === at('글.txt')); const said = await undo(1); open()
  assert.match(said, /되돌리지 못한 파일/); assert.ok(Object.values(all()).includes('큰 파일') && Object.values(all()).includes('원본'))
  await undo(1); assert.deepEqual(all(), {'글.txt': '원본', '영상.mp4': '큰 파일'})
  await undo(work.edits.at(-1).n); assert.ok(Object.values(all()).includes('큰 파일'))
})

test('사본을 다시 놓지 못하면 지금 있는 파일을 그대로 둔다', async t => {
  const {put, all, turn, undo, jam, folders} = bare(t); put('글.txt', '원본')
  await turn(() => put('글.txt', 'AI'))
  const open = jam('copyFile', from => from.startsWith(folders.root)); assert.match(await undo(1), /되돌리지 못한/); open()
  assert.deepEqual(all(), {'글.txt': 'AI'}); await undo(1); assert.deepEqual(all(), {'글.txt': '원본'})
})

test('대소문자만 바꾼 이름도 윈도에서 되돌린다', async t => {
  const {put, at, all, turn, undo} = bare(t); put('plan.txt', '원본')
  if (process.platform !== 'win32') { // 대소문자를 가리지 않는 파일 자리를 흉내 낸다
    const true_ = f => { const dir = path.dirname(f); try { const n = fs.readdirSync(dir).find(n => n.toLowerCase() === path.basename(f).toLowerCase()); return n ? path.join(dir, n) : f } catch { return f } }
    for (const [box, name] of [[fs.promises, 'stat'], [fs.promises, 'rm'], [fs, 'lstatSync'], [fs, 'rmSync']]) { const was = box[name]; t.mock.method(box, name, (f, ...more) => was.call(box, true_(f), ...more)) }
    const was = fs.promises.rename; t.mock.method(fs.promises, 'rename', (from, to) => was(true_(from), to))
  }
  await turn(() => fs.renameSync(at('plan.txt'), at('PLAN.txt'))); await undo(1); assert.deepEqual(all(), {'plan.txt': '원본'})
})

test('AI가 폴더를 통째로 없애거나 파일을 너무 많이 만들어도 되돌린다', async t => {
  const {put, place, all, turn, undo, work} = bare(t); put('안/글.txt', '원본')
  await turn(() => fs.rmSync(place, {recursive: true})); await undo(1); assert.deepEqual(all(), {'안/글.txt': '원본'})
  const n = work.edits.at(-1).n + 1
  await turn(() => { put('안/글.txt', '망가짐'); for (let k = 0; k < 20001; k++) fs.writeFileSync(path.join(place, `f${k}`), '') })
  await undo(n); assert.deepEqual(all(), {'안/글.txt': '원본'})
})

test('고른 폴더 밖에 쓰는 고침은 다른 인자를 끼우거나 끊긴 바로 가기를 거쳐도 앱이 허락하지 않는다', async t => {
  const {put, at, root, folders, work} = bare(t), inside = put('글.txt', ''), outside = path.join(root, '밖.txt'), patch = file => `*** Begin Patch\n*** Update File: ${file}\n*** End Patch`
  await folders.before(work)
  const allows = (tool, args) => folders.allows(work, {tool, path: args.path || '', args})
  assert.equal(allows('write_file', {path: outside, content: 'x', mode: 'patch', patch: patch(inside)}), false)
  assert.equal(allows('patch', {patch: patch(inside)}), true); assert.equal(allows('patch', {patch: patch(inside), path: outside, mode: 'patch'}), true) // 엔진도 patch의 글만 본다
  assert.equal(allows('patch', {path: outside, old_string: 'a', new_string: 'b', patch: patch(inside)}), false)
  assert.equal(allows('patch', {patch: `*** Update File: ${inside}\u2028/../../밖.txt`}), false)
  assert.equal(allows('patch', {patch: `*** Move File: ${inside} -> ${outside}`}), false)
  fs.symlinkSync(outside, at('끊긴.txt')); assert.equal(allows('patch', {patch: `*** Add File: ${at('끊긴.txt')}`}), false); assert.equal(allows('write_file', {path: at('끊긴.txt')}), false)
})

test('윈도가 종류를 알려 주지 않은 파일도 사본을 남기고, 읽지 못한 안쪽 폴더는 알리고 넘어간다', async t => {
  const {put, all, turn, undo, folders, work} = bare(t); put('구름.txt', '원본'); put('막힌/글.txt', '원본')
  const was = fs.promises.readdir; let shut = true
  t.mock.method(fs.promises, 'readdir', async (dir, more) => { if (shut && dir.endsWith('막힌')) throw Object.assign(new Error('막힘'), {code: 'EPERM'}); return (await was(dir, more)).map(row => row.name === '구름.txt' ? {name: row.name, isFile: () => false, isDirectory: () => false} : row) })
  assert.deepEqual((await folders.fit(work.folders)).unread, ['막힌']); assert.match(await folders.before(work), /읽지 못해.*막힌/); await folders.after(work)
  await turn(() => put('구름.txt', 'AI')); await undo(1); assert.equal(all()['구름.txt'], '원본')
  shut = false; await folders.before(work); shut = true; await folders.after(work); assert.equal(work.edits.length, 2, '잠깐 읽지 못한 폴더의 파일을 없앤 것으로 적지 않는다')
})

test('사본 목록을 적다 멈춰도 앞의 되돌리기는 남는다', async t => {
  const {put, all, turn, undo, folders, work} = bare(t); put('글.txt', '원본'); await turn(() => put('글.txt', 'AI'))
  const was = fs.writeFileSync, full = t.mock.method(fs, 'writeFileSync', (file, text, ...more) => { if (/사본\.json/.test(file)) { was(file, text.slice(0, 20)); throw Object.assign(new Error('꽉 참'), {code: 'ENOSPC'}) } return was(file, text, ...more) })
  await assert.rejects(folders.before(work)); full.mock.restore()
  await undo(1); assert.deepEqual(all(), {'글.txt': '원본'})
})

test('옮긴 파일의 옛 자리에 교사가 저장했으면 옮긴 원본을 지우지 않는다', async t => {
  const {put, at, all, turn, undo} = bare(t); put('활동지.txt', '원본')
  await turn(() => { fs.mkdirSync(at('2차시')); fs.renameSync(at('활동지.txt'), at('2차시/활동지.txt')) }); put('활동지.txt', '교사가 저장')
  assert.match(await undo(1), /그대로 두었습니다: 활동지\.txt\./); assert.deepEqual(all(), {'2차시/활동지.txt': '원본', '활동지.txt': '교사가 저장'})
})

test('사본을 뜨는 사이 저장된 파일은 다시 떠서 저장된 것으로 되돌린다', async t => {
  const {put, all, turn, undo} = bare(t); put('글.txt', '옛것'); const was = fs.promises.copyFile; let once = true
  t.mock.method(fs.promises, 'copyFile', async (...args) => { await was(...args); if (once) { once = false; put('글.txt', '방금 저장한 것') } })
  await turn(() => put('글.txt', 'AI')); await undo(1); assert.deepEqual(all(), {'글.txt': '방금 저장한 것'})
})

test('같은 폴더를 쓰는 일은 앞의 일이 끝난 뒤에 하고, 그동안은 되돌리지 않는다', async t => {
  const {place, works, put, all, start} = setup(t); works.did = () => put('계획.txt', '첫째'); const first = await start('고쳐 줘')
  let go; const held = new Promise(done => { go = done }), order = []
  works.did = async work => { order.push(work.id); if (order.length === 1) { await held; put('활동지.txt', '둘째') } }
  const open = {protect: false, folders: [place]}, a = works.start('둘째 일', [], open); while (!order.length) await new Promise(done => setTimeout(done, 5))
  const b = works.start('셋째 일', [], open); await new Promise(done => setTimeout(done, 100)); assert.deepEqual(order, [a.work.id])
  await assert.rejects(works.undoFolder({id: first.id, n: first.edits[0].n}), /같은 폴더/)
  go(); await a.done; await b.done; assert.deepEqual(order, [a.work.id, b.work.id]); assert.equal(b.work.edits, undefined)
  await works.undoFolder({id: first.id, n: first.edits[0].n}); assert.deepEqual([all()['계획.txt'], all()['활동지.txt']], ['1학기 계획', '둘째'])
})

test('되돌리는 도중 앱이 꺼져도 다시 켜서 되돌리면 처음과 같아진다', async t => {
  const {put, all, turn, folders, work} = bare(t); put('글.txt', '원본'); await turn(() => put('글.txt', 'AI'))
  let kept; await folders.undo(work, 1, () => { kept = JSON.stringify(work); throw new Error('꺼짐') }).catch(() => {})
  fs.renameSync(path.join(work.folders[0], '글.txt'), path.join(work.folders[0], '글.txt.되돌리는 중')) // 비켜 두기까지 하고 꺼진 모습
  const again = JSON.parse(kept); await folders.undo(again, 1, () => {}); assert.deepEqual(all(), {'글.txt': '원본'})
})

test('바뀐 것을 적다 실패하면 다음에 다시 살펴 되돌릴 수 있다', async t => {
  const {put, all, undo, folders, work} = bare(t); put('글.txt', '원본'); await folders.before(work); put('글.txt', 'AI')
  const full = t.mock.method(fs, 'renameSync', () => { throw Object.assign(new Error('막힘'), {code: 'EPERM'}) })
  await assert.rejects(folders.after(work)); full.mock.restore(); assert.equal(work.editing, 1)
  await undo(1); assert.deepEqual(all(), {'글.txt': '원본'})
})

// 앞의 말을 고쳐 다시 보낼 때 파일과 문서도 그때로 되돌린다. redo: 화면이 하는 차례(main.cjs의 say) 그대로 한다
const {rewindable} = require('../folders.mjs')
const table = (works, text) => work => { const file = works.desk(work, '결과', '명단.xlsx'); fs.mkdirSync(path.dirname(file), {recursive: true}); require('node:child_process').execFileSync(require('../document.cjs').PYTHON, ['-c', 'import sys; from openpyxl import Workbook; b=Workbook(); b.active.append([sys.argv[2]]); b.save(sys.argv[1])', file, text]) }
const sayings = work => work.messages.filter(m => m.who === 'teacher'), latest = work => work.documents[0].versions.at(-1)
const redo = async (works, work, text, at) => { await works.halt(work.id, at); await works.rewindFiles(work.id, at); await works.say(work.id, text, null, [], {redo: at}) }

test('앞의 말을 고쳐 보내며 폴더의 파일과 문서도 그때로 되돌리고, 되돌린 것도 취소한다', async t => {
  const {works, put, all, start} = setup(t)
  works.did = work => { put('계획.txt', '첫째'); table(works, '첫째')(work) }
  const work = await start('첫 말'), one = all(), v1 = latest(work).hash
  works.did = work => { put('계획.txt', '둘째'); put('새것.txt', '새로'); table(works, '둘째')(work) }
  await works.say(work.id, '둘째 말'); const two = all(), at = sayings(work)[1].at
  assert.notEqual(latest(work).hash, v1); assert.deepEqual([rewindable(work, at).n, rewindable(work, at).docs.map(d => d.name)], [work.edits[1].n, ['명단.xlsx']])
  works.did = () => { assert.deepEqual(all(), one) }
  await redo(works, work, '고친 말', at)
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  assert.deepEqual(sayings(work).map(m => m.text), ['첫 말', '고친 말']); assert.equal(latest(work).hash, v1); assert.equal(work.documents[0].versions.length, 3)
  const note = work.messages.find(m => m.rewound); assert.match(note.text, /폴더 밖[^]*명단\.xlsx/); assert.deepEqual(note.documents, [{name: '명단.xlsx', version: 2}])
  assert.deepEqual(rewindable(work, sayings(work)[1].at), {n: null, docs: []}, '되돌린 뒤에 바뀐 것이 없으면 묻지 않는다')
  await works.undoFolder({id: work.id, n: work.edits.find(e => e.at === note.at).n}); assert.deepEqual(all(), two)
})

test('대화만 고쳐 보내면 파일과 문서는 그대로고, 교사가 이미 되돌렸거나 바뀐 것이 없으면 물을 것이 없다', async t => {
  const {works, put, all, start} = setup(t), work = await start('첫 말'); assert.deepEqual(rewindable(work, sayings(work)[0].at), {n: null, docs: []})
  works.did = () => put('계획.txt', '둘째'); await works.say(work.id, '둘째 말'); const two = all()
  works.did = () => {}; await works.say(work.id, '고친 말', null, [], {redo: sayings(work)[1].at}); assert.deepEqual(all(), two)
  const at = sayings(work)[0].at; assert.ok(rewindable(work, at).n, '앞서 지운 말이 바꾼 파일도 더 앞의 말로 가면 되돌린다')
  await works.undoFolder({id: work.id, n: work.edits[0].n}); assert.equal(rewindable(work, at).n, null)
})

test('교사가 한글에서 직접 고친 문서와 직접 고친 파일은 그대로 두고 알리며, 되돌리지 못하면 말도 보내지 않는다', async t => {
  const {works, put, all, start} = setup(t)
  works.did = work => { put('계획.txt', '첫째'); table(works, '첫째')(work) }; const work = await start('첫 말')
  works.did = work => { put('계획.txt', '둘째'); table(works, '둘째')(work) }; await works.say(work.id, '둘째 말')
  const at = sayings(work)[1].at, result = works.folder(work, '결과', '명단.xlsx'), free = works.folders.hold({id: '다른 일'}, work.folders)
  await assert.rejects(works.rewindFiles(work.id, at), /같은 폴더/); assert.equal(sayings(work).length, 2); assert.equal(work.documents[0].versions.length, 2); free()
  put('계획.txt', '교사가 고침'); table({desk: () => result}, '교사가 고침')(work)
  works.did = () => {}; await redo(works, work, '고친 말', at)
  assert.equal(all()['계획.txt'], '교사가 고침'); assert.equal(work.documents[0].versions.length, 3)
  assert.match(work.messages.find(m => m.rewound).text, /계획\.txt[^]*직접 고친 문서는 그대로 두었습니다: 명단\.xlsx/)
})

test('파일이나 문서를 다 되돌리지 못하면 말을 보내지 않고, 막힌 것이 풀리면 이어서 되돌린다', async t => {
  const {works, put, all, start} = setup(t); t.mock.method(console, 'error', () => {})
  works.did = work => { put('계획.txt', '첫째'); table(works, '첫째')(work) }; const work = await start('첫 말'), v1 = latest(work).hash
  works.did = work => { put('계획.txt', '둘째'); table(works, '둘째')(work) }; await works.say(work.id, '둘째 말')
  const at = sayings(work)[1].at, was = fs.promises.rename, wasSync = fs.renameSync
  const shut = t.mock.method(fs.promises, 'rename', async (from, to) => { if (/계획/.test(from)) throw Object.assign(new Error('잠김'), {code: 'EPERM'}); return was(from, to) })
  await assert.rejects(works.rewindFiles(work.id, at), /보내지 않았습니다/); shut.mock.restore(); assert.equal(all()['계획.txt'], '둘째'); assert.ok(rewindable(work, at).n)
  const open = t.mock.method(fs, 'renameSync', (from, to) => { if (/명단\.xlsx$/.test(from)) throw Object.assign(new Error('열림'), {code: 'EBUSY'}); return wasSync(from, to) })
  await assert.rejects(works.rewindFiles(work.id, at), /명단\.xlsx[^]*보내지 않았습니다/); open.mock.restore(); assert.equal(all()['계획.txt'], '첫째'); assert.equal(sayings(work).length, 2)
  works.did = () => {}; await redo(works, work, '고친 말', at); assert.equal(latest(work).hash, v1); assert.equal(work.state, 'done'); assert.equal(work.messages.filter(m => m.rewound).length, 1, '다시 할 때마다 알림이 쌓이지 않는다')
})

test('말과 말 사이에 교사가 고친 파일은 그 뒤에 AI가 또 고쳤어도 그대로 두고 알린다', async t => {
  const {put, at, all, turn, undo} = bare(t); put('글.txt', '원본'); put('표.txt', '원본'); put('옮긴 것.txt', '원본')
  await turn(() => { put('글.txt', 'AI'); put('표.txt', 'AI'); put('새글.txt', 'AI 초안'); put('옮긴 것.txt', 'AI') })
  put('글.txt', '교사가 쓴 글'); put('새글.txt', '교사가 다시 쓴 글'); put('옮긴 것.txt', '교사가 쓴 것')
  await turn(() => { put('글.txt', '교사가 쓴 글.'); put('새글.txt', '교사가 다시 쓴 글.'); put('표.txt', 'AI 둘째'); fs.renameSync(at('옮긴 것.txt'), at('딴 이름.txt')); put('딴 이름.txt', '교사가 쓴 것.') })
  const said = await undo(1); assert.match(said, /그대로 두었습니다: 글\.txt, 새글\.txt/)
  assert.deepEqual(all(), {'글.txt': '교사가 쓴 글.', '새글.txt': '교사가 다시 쓴 글.', '옮긴 것.txt': '교사가 쓴 것', '표.txt': '원본'}, 'AI가 옮긴 것은 교사가 저장한 모습으로 제자리에 놓는다')
})

test('옮긴 파일의 옛 자리에 교사가 쓴 글을 AI가 또 고쳤어도 옮긴 원본을 지우지 않는다', async t => {
  const {put, at, all, turn, undo} = bare(t); put('활동지.txt', '원본')
  await turn(() => { fs.mkdirSync(at('2차시')); fs.renameSync(at('활동지.txt'), at('2차시/활동지.txt')) }); put('활동지.txt', '교사 글')
  await turn(() => put('활동지.txt', '교사 글.')); await undo(1); assert.deepEqual(all(), {'2차시/활동지.txt': '원본', '활동지.txt': '교사 글.'})
})

const {rewinding} = require('../folders.mjs'), notes = work => work.messages.filter(m => m.rewound)

test('폴더를 되돌리는 사이 교사가 저장한 문서는 덮지 않는다', async t => {
  const {works, put, start} = setup(t); works.did = work => { put('계획.txt', '첫째'); table(works, '첫째')(work) }; const work = await start('첫 말')
  works.did = work => { put('계획.txt', '둘째'); table(works, '둘째')(work) }; await works.say(work.id, '둘째 말')
  const was = works.folders.undo.bind(works.folders)
  works.folders.undo = async (...args) => { const out = await was(...args); table({desk: () => works.folder(work, '결과', '명단.xlsx')}, '교사가 고침')(work); works.absorb(work, undefined, true); return out } // 창으로 돌아오면 바로 거둔다
  await works.rewindFiles(work.id, sayings(work)[1].at)
  assert.deepEqual([work.documents[0].versions.length, latest(work).note], [3, '다른 프로그램에서 고쳐 저장함']); assert.match(notes(work)[0].text, /직접 고친 문서는 그대로 두었습니다: 명단\.xlsx/)
})

test('일하는 중에는 멈춘 뒤에야 알 수 있는 파일과 문서를 수 없이 묻는다', async t => {
  const {works, start} = setup(t); works.did = table(works, '첫째'); const work = await start('첫 말'); let shown
  works.did = work => { shown = rewinding(work, sayings(work)[1].at) }; await works.say(work.id, '둘째 말'); assert.equal(shown, '그사이 고친 파일과 문서도 그때로 되돌리기')
  assert.equal(rewinding(work, sayings(work)[1].at), ''); works.did = () => {}
  const bareWork = works.start('폴더 없는 일', [], {protect: false}); works.did = work => { shown = rewinding(work, sayings(work)[0].at) }; await bareWork.done; assert.equal(shown, '', '고칠 폴더도 문서도 없으면 묻지 않는다')
})

test('되돌리기를 취소하면 다시 되돌릴 수 있다', async t => {
  const {works, put, all, start} = setup(t), work = await start('첫 말'); works.did = () => put('계획.txt', '둘째'); await works.say(work.id, '둘째 말')
  works.did = () => put('계획.txt', '셋째'); await redo(works, work, '고친 말', sayings(work)[1].at)
  await works.undoFolder({id: work.id, n: work.edits.find(e => e.at === notes(work)[0].at).n}); assert.equal(all()['계획.txt'], '둘째')
  const at = sayings(work)[1].at; assert.equal(rewinding(work, at), '폴더의 파일도 그때로 되돌리기'); await works.rewindFiles(work.id, at); assert.equal(all()['계획.txt'], '1학기 계획')
})

test('앞의 말까지 되돌린 뒤 그 뒤의 말을 고쳐 보내도 되돌린 고침이 살아나지 않는다', async t => {
  const {works, put, all, start} = setup(t), work = await start('첫 말'); works.did = () => put('계획.txt', '둘째'); await works.say(work.id, '둘째 말')
  works.did = () => put('계획.txt', '셋째'); await works.say(work.id, '셋째 말'); await works.undoFolder({id: work.id, n: work.edits[0].n}); assert.equal(all()['계획.txt'], '1학기 계획')
  assert.deepEqual(rewindable(work, sayings(work)[2].at), {n: null, docs: []})
})

test('되돌린 문서에도 원래 값을 찾지 못한 표시가 있다는 것을 남긴다', async t => {
  const {works, start} = setup(t); works.did = table(works, '첫째'); const work = await start('첫 말'); latest(work).unknown = ['[학생9]']
  works.did = table(works, '둘째'); await works.say(work.id, '둘째 말'); await works.rewindFiles(work.id, sayings(work)[1].at); assert.deepEqual(latest(work).unknown, ['[학생9]'])
})

test('다른 PC로 옮긴 일은 사본이 없어 되돌리기를 묻지 않고, 옛 PC의 작업 폴더와 저장한 자리도 따라오지 않는다', async t => {
  const move = require('../move.cjs'), old = setup(t), fresh = setup(t); old.works.did = () => old.put('계획.txt', '둘째'); const work = await old.start('첫 말'), file = path.join(old.root, '옮기기.athena')
  work.editing = 9; work.savedTo = {'계획.txt': 'C:/옛 PC/계획.txt'}; old.works.save(work); await move.pack(old.works, file, '옮기기 시험 암호', '0.1.0'); assert.deepEqual(await move.apply(fresh.works, await move.unpack(fresh.works, file, '옮기기 시험 암호', '0.1.0')), [])
  const moved = JSON.parse(fs.readFileSync(path.join(fresh.works.root, work.id, 'work.json'), 'utf8')); assert.deepEqual([moved.edits, moved.editing, moved.savedTo, moved.folders], [undefined, undefined, undefined, undefined])
})

test('사본이 없는 큰 파일은 알리기만 하고 말을 막지 않는다', async t => {
  const {works, put, all, start} = setup(t); t.mock.method(console, 'error', () => {}); const work = await start('첫 말')
  works.did = () => { fs.truncateSync(put('영상.mp4', ''), 101 * 2 ** 20); put('계획.txt', '둘째') }; await works.say(work.id, '둘째 말')
  works.did = () => {}; const place = work.folders[0]; await works.rewindFiles(work.id, sayings(work)[1].at)
  assert.equal(fs.readFileSync(path.join(place, '계획.txt'), 'utf8'), '1학기 계획'); assert.ok(fs.existsSync(path.join(place, '영상.mp4')))
  assert.match(notes(work)[0].text, /100MB[^\n]*영상\.mp4/); assert.doesNotMatch(notes(work)[0].text, /닫고/); assert.equal(rewinding(work, sayings(work)[1].at), '')
})

test('되돌리지 못한 것을 다시 하면 앞의 알림을 바꾸고, 거기서 나눠 되돌린 것을 모두 취소한다', async t => {
  const {works, put, all, start} = setup(t); t.mock.method(console, 'error', () => {}); const work = await start('첫 말')
  works.did = () => { put('계획.txt', '둘째'); put('활동지.txt', '둘째') }; await works.say(work.id, '둘째 말'); const two = all(), at = sayings(work)[1].at, was = fs.promises.rename
  const shut = t.mock.method(fs.promises, 'rename', async (from, to) => { if (/계획/.test(from)) throw Object.assign(new Error('잠김'), {code: 'EPERM'}); return was(from, to) })
  for (let k = 0; k < 2; k++) await assert.rejects(works.rewindFiles(work.id, at), /보내지 않았습니다/)
  assert.equal(notes(work).length, 1); shut.mock.restore(); await works.rewindFiles(work.id, at)
  assert.equal(notes(work).length, 1); assert.doesNotMatch(notes(work)[0].text, /되돌리지 못한/); assert.deepEqual([all()['계획.txt'], all()['활동지.txt']], ['1학기 계획', '활동지 원본'])
  await works.undoFolder({id: work.id, n: work.edits.find(e => e.at === notes(work)[0].at).n}); assert.deepEqual(all(), two)
})

test('누가 고쳤는지 적기 전의 앱이 만든 판이 섞인 문서는 되돌릴지 묻지 않는다', async t => {
  const {works, start} = setup(t); works.did = table(works, '첫째'); const work = await start('첫 말')
  works.did = table(works, '둘째'); await works.say(work.id, '둘째 말'); for (const v of work.documents[0].versions) delete v.ai
  works.did = table(works, '셋째'); await works.say(work.id, '셋째 말')
  assert.deepEqual(rewindable(work, sayings(work)[1].at).docs, []); assert.equal(rewindable(work, sayings(work)[2].at).docs[0].old.n, 2)
})

test('하나도 되돌리지 않았으면 되돌렸다고 말하지 않는다', async t => {
  const {works, put, start} = setup(t), work = await start('첫 말'); works.did = () => put('계획.txt', '둘째'); await works.say(work.id, '둘째 말'); put('계획.txt', '교사')
  await works.rewindFiles(work.id, sayings(work)[1].at); assert.match(notes(work)[0].text, /^되돌린 파일이 없습니다\.[^]*그대로 두었습니다: 계획\.txt/); assert.doesNotMatch(notes(work)[0].text, /되돌렸습니다|취소/)
})

// 되돌리려고 훑은 바로 뒤, 파일에 손대기 전에 교사가 저장한다
const saves = (works, job) => { const {folders} = works, before = folders.before; folders.before = async (...args) => { const out = await before.apply(folders, args); job(); folders.before = before; return out } }
test('되돌리는 바로 그 사이에 교사가 저장한 글은 열리는 이름으로 남겨 알리고, 취소하고 다시 되돌려도 그대로다', async t => {
  const {works, put, all, start} = setup(t), first = all(), saved = '계획 (되돌리는 사이 저장).txt', note = () => work.messages.at(-1).text, last = () => works.undoFolder({id: work.id, n: work.edits.at(-1).n})
  works.did = () => put('계획.txt', 'AI가 고침'); const work = await start('첫 말'), one = all()
  saves(works, () => put('계획.txt', '되돌리는 사이 저장한 글')); await works.undoFolder({id: work.id, n: work.edits[0].n})
  assert.deepEqual(all(), {...first, [saved]: '되돌리는 사이 저장한 글'}); assert.match(note(), /계획 \(되돌리는 사이 저장\)\.txt/); assert.doesNotMatch(note(), /되돌리지 못한|닫고/); assert.deepEqual(work.edits.at(-1).list.map(e => e.path), ['수업 자료/계획.txt'])
  await last(); assert.deepEqual(all(), {...one, [saved]: '되돌리는 사이 저장한 글'}); assert.doesNotMatch(note(), /못한|닫고/)
  saves(works, () => put('계획.txt', '또 저장한 글')); await last(); const two = {[saved]: '되돌리는 사이 저장한 글', '계획 (되돌리는 사이 저장 2).txt': '또 저장한 글'}
  assert.deepEqual(all(), {...first, ...two}); assert.match(note(), /저장 2\)\.txt/); assert.doesNotMatch(note(), /못한|닫고/)
  await last(); assert.deepEqual(all(), {...one, ...two}); await last(); assert.deepEqual(all(), {...first, ...two}); assert.doesNotMatch(note(), /못한|닫고/)
})
test('AI가 만든 파일이나 비켜 둔 자리에 되돌리는 사이 교사가 저장한 글도 취소로 덮지 않는다', async t => {
  const {works, put, all, start} = setup(t), note = () => work.messages.at(-1).text, last = () => works.undoFolder({id: work.id, n: work.edits.at(-1).n}); t.mock.method(console, 'error', () => {})
  works.did = () => { put('새글.txt', 'AI 초안'); put('계획.txt', 'AI') }; const work = await start('첫 말')
  saves(works, () => put('새글.txt', '교사가 이어 쓴 글')); const {rename} = fs.promises
  const late = t.mock.method(fs.promises, 'rename', async (from, to) => { await rename(from, to); if (from.endsWith('계획.txt')) put('계획.txt', '비켜 둔 사이 저장한 글') })
  await works.undoFolder({id: work.id, n: work.edits[0].n}); late.mock.restore()
  assert.match(note(), /그대로 두었습니다: 계획\.txt, 새글\.txt/); assert.deepEqual([all()['새글.txt'], all()['계획.txt']], ['교사가 이어 쓴 글', '비켜 둔 사이 저장한 글'])
  await last(); assert.deepEqual([all()['새글.txt'], all()['계획.txt']], ['교사가 이어 쓴 글', '비켜 둔 사이 저장한 글'])
  await works.undoFolder({id: work.id, n: work.edits[0].n}); assert.deepEqual([all()['새글.txt'], all()['계획.txt']], ['교사가 이어 쓴 글', '비켜 둔 사이 저장한 글'])
})

test('AI가 옮긴 파일을 되돌리는 사이 교사가 저장한 글은 그 자리에 남기고 원본은 사본에서 되살린다', async t => {
  const {works, place, put, all, start} = setup(t), first = all(), last = () => works.undoFolder({id: work.id, n: work.edits.at(-1).n})
  works.did = () => fs.renameSync(path.join(place, '활동지.txt'), path.join(place, '정리본.txt')); const work = await start('정리해 줘')
  saves(works, () => put('정리본.txt', '교사 글')); await works.undoFolder({id: work.id, n: work.edits[0].n})
  assert.deepEqual(all(), {...first, '정리본.txt': '교사 글'}); assert.match(work.messages.at(-1).text, /그대로 두었습니다: 정리본\.txt/)
  await last(); assert.equal(all()['정리본.txt'], '교사 글')
})
test('되돌리는 사이 교사가 저장하거나 만든 다른 파일은 되돌리기가 바꾼 것으로 적지 않아 취소해도 그대로다', async t => {
  const {works, put, all, start} = setup(t), first = all(); works.did = () => put('계획.txt', 'AI'); const work = await start('첫 말'), note = () => work.messages.at(-1).text
  saves(works, () => { put('활동지.txt', '교사가 고침'); put('교사 새 문서.txt', '교사 새 글') }); await works.undoFolder({id: work.id, n: work.edits[0].n})
  const mine = {'활동지.txt': '교사가 고침', '교사 새 문서.txt': '교사 새 글'}; assert.deepEqual(all(), {...first, ...mine}); assert.deepEqual(work.edits.at(-1).list.map(e => e.path), ['수업 자료/계획.txt'])
  await works.undoFolder({id: work.id, n: work.edits.at(-1).n}); assert.deepEqual(all(), {...first, ...mine, '계획.txt': 'AI'})
  // 제자리에 놓은 뒤 적기 전에 저장한 것
  const undo = works.folders.undo.bind(works.folders); works.folders.undo = async (...a) => { const out = await undo(...a); put('계획.txt', '놓은 뒤 저장한 글'); return out }
  await works.undoFolder({id: work.id, n: work.edits.at(-1).n}); works.folders.undo = undo
  if (work.edits.at(-1).back) await works.undoFolder({id: work.id, n: work.edits.at(-1).n}); assert.equal(all()['계획.txt'], '놓은 뒤 저장한 글')
})
test('비켜 둔 자리에 교사가 저장하면 AI의 글을 이상한 이름으로 남기지 않고, 못 되돌린 것으로 보지 않는다', async t => {
  const {works, put, all, start} = setup(t), first = all(); works.did = () => put('계획.txt', 'AI'); const work = await start('첫 말'), {rename} = fs.promises
  const late = t.mock.method(fs.promises, 'rename', async (from, to) => { await rename(from, to); if (from.endsWith('계획.txt')) put('계획.txt', '비켜 둔 사이 저장한 글') })
  await works.undoFolder({id: work.id, n: work.edits[0].n}); late.mock.restore()
  assert.deepEqual(all(), {...first, '계획.txt': '비켜 둔 사이 저장한 글'}); assert.match(work.messages.at(-1).text, /그대로 두었습니다: 계획\.txt/); assert.doesNotMatch(work.messages.at(-1).text, /못한|닫고|취소하면/)
})

test('비켜 둔 파일이 잠겨 돌려놓지도 못했으면 풀린 뒤 다시 되돌릴 수 있다', async t => {
  const {works, put, all, start} = setup(t), first = all(); t.mock.method(console, 'error', () => {}); works.did = () => put('새글.txt', 'AI'); const work = await start('첫 말')
  const {rename, rm} = fs.promises, stuck = fn => async (from, ...rest) => { if (String(from).endsWith('.되돌리는 중')) throw Object.assign(new Error('잠김'), {code: 'EPERM'}); return fn(from, ...rest) }
  const locks = [t.mock.method(fs.promises, 'rename', stuck(rename)), t.mock.method(fs.promises, 'rm', stuck(rm))]
  await works.undoFolder({id: work.id, n: work.edits[0].n}); assert.match(work.messages.at(-1).text, /되돌리지 못한 파일/); for (const l of locks) l.mock.restore()
  await works.undoFolder({id: work.id, n: work.edits[0].n}); assert.deepEqual(all(), first)
})
test('자리를 폴더나 교사의 새 파일이 차지했을 때를 바르게 알린다', async t => {
  const {works, place, put, all, start} = setup(t), note = () => work.messages.at(-1).text; t.mock.method(console, 'error', () => {}); put('자료집', '글'); const first = all(), at = path.join(place, '자료집')
  works.did = () => { fs.rmSync(at); put('자료집/1.txt', 'AI') }; const work = await start('첫 말')
  await works.undoFolder({id: work.id, n: work.edits[0].n}); assert.match(note(), /되돌리지 못한 파일이 있습니다: 자료집/); await works.undoFolder({id: work.id, n: work.edits[0].n}); assert.deepEqual(all(), first)
  works.did = () => fs.renameSync(path.join(place, '활동지.txt'), path.join(place, '정리본.txt')); await works.say(work.id, '옮겨 줘')
  saves(works, () => put('활동지.txt', '교사 새 글')); await works.undoFolder({id: work.id, n: work.edits.at(-1).n})
  const {'활동지.txt': old, ...rest} = first; assert.deepEqual(all(), {...rest, '활동지.txt': '교사 새 글', '정리본.txt': old}); assert.doesNotMatch(note(), /못한|닫고|취소하면/)
})

test('고쳐서 다시 보내며 되돌리는 사이 교사가 저장한 글도 열리는 이름으로 남기고, 말을 막지 않으며 취소하고 다시 해도 그대로다', async t => {
  const {works, put, all, start} = setup(t), first = all(), work = await start('첫 말'), saved = {'계획 (되돌리는 사이 저장).txt': '되돌리는 사이 저장한 글'}, told = () => notes(work).at(-1)
  works.did = () => put('계획.txt', '둘째'); await works.say(work.id, '둘째 말'); const two = all(), at = sayings(work)[1].at
  saves(works, () => put('계획.txt', '되돌리는 사이 저장한 글')); await works.rewindFiles(work.id, at)
  assert.deepEqual(all(), {...first, ...saved}); assert.match(told().text, /계획 \(되돌리는 사이 저장\)\.txt/); assert.doesNotMatch(told().text, /못한 파일|닫고/)
  await works.undoFolder({id: work.id, n: work.edits.find(e => e.at === told().at).n}); assert.deepEqual(all(), {...two, ...saved})
  await works.rewindFiles(work.id, at); assert.deepEqual(all(), {...first, ...saved}); assert.doesNotMatch(told().text, /못한 파일|닫고/)
})

test('되돌리지 못한 것과 되돌린 것이 없음을 바르게 알린다', async t => {
  const {works, put, all, start} = setup(t), note = () => works.list().find(w => w.id !== 'main').messages.at(-1).text; t.mock.method(console, 'error', () => {})
  works.did = () => put('계획.txt', 'AI'); const work = await start('고쳐 줘'); put('계획.txt', '교사')
  await works.undoFolder({id: work.id, n: work.edits[0].n}); assert.match(note(), /^되돌린 파일이 없습니다\.[^]*그대로 두었습니다: 계획\.txt/); assert.doesNotMatch(note(), /되돌렸습니다|취소/)
  works.did = () => { fs.truncateSync(put('영상.mp4', ''), 101 * 2 ** 20); put('활동지.txt', 'AI') }; await works.say(work.id, '또')
  await works.undoFolder({id: work.id, n: work.edits.at(-1).n}); assert.equal(all()['활동지.txt'], '활동지 원본'); assert.match(note(), /되돌렸습니다[^]*100MB[^\n]*영상\.mp4/); assert.doesNotMatch(note(), /닫고/)
})

test('다른 PC로 옮긴 일은 사본이 없어 바꾼 파일과 되돌리기를 보이지 않는다', async t => {
  const move = require('../move.cjs'), old = setup(t), fresh = setup(t), file = path.join(old.root, '옮기기.athena')
  old.works.did = () => old.put('계획.txt', '둘째'); const work = await old.start('첫 말'); work.editing = 9; old.works.save(work)
  await move.pack(old.works, file, '옮기기 시험 암호', '0.1.0'); assert.deepEqual(await move.apply(fresh.works, await move.unpack(fresh.works, file, '옮기기 시험 암호', '0.1.0')), [])
  const moved = JSON.parse(fs.readFileSync(path.join(fresh.works.root, work.id, 'work.json'), 'utf8')); assert.deepEqual([moved.edits, moved.editing, moved.folders], [undefined, undefined, undefined])
})

test('다른 PC에서 가져오면 없어진 일의 폴더 사본과 웹에서 받은 파일이 지워지고, 모르는 폴더와 가져온 일이 새로 남긴 사본은 둔다', async t => {
  const move = require('../move.cjs'), old = setup(t), fresh = setup(t), {works} = fresh, data = path.dirname(works.root), file = path.join(old.root, '옮기기.athena')
  old.works.did = () => old.put('계획.txt', '둘째'); const same = await old.start('첫 말'); await move.pack(old.works, file, '옮기기 시험 암호', '0.1.0')
  works.did = () => fresh.put('계획.txt', '김가명 상담'); const gone = await fresh.start('첫 말'), odd = '0badc0de', unread = 'aaaa1111'
  for (const name of [`.읽지 못함-${unread}-1`, same.id]) fs.mkdirSync(path.join(works.root, name)) // 읽지 못한 일도, 번호가 같은 일도 함께 없어진다
  const at = (...rest) => path.join(data, ...rest), kinds = ['폴더 사본', '브라우저'], ids = [gone.id, unread, same.id, odd]
  for (const kind of kinds) for (const id of ids) { fs.mkdirSync(at(kind, id), {recursive: true}); fs.writeFileSync(at(kind, id, '상담.txt'), '김가명 상담') }
  const left = () => kinds.map(kind => fs.readdirSync(at(kind)).sort())
  await assert.rejects(move.unpack(works, file, '틀린 암호입니다', '0.1.0')); move.mend(works); assert.deepEqual(left(), kinds.map(() => [...ids].sort())) // 가져오지 않았으면 그대로 둔다
  const got = await move.unpack(works, file, '옮기기 시험 암호', '0.1.0'), remove = fs.rmSync, before = works.root + '.옮기기 전'
  const locked = t.mock.method(fs, 'rmSync', (place, options) => { if (place === before && fs.existsSync(place)) throw new Error('쓰는 중'); return remove(place, options) }), quiet = t.mock.method(console, 'error', () => {})
  assert.deepEqual(await move.apply(works, got), []); locked.mock.restore(); quiet.mock.restore()
  assert.deepEqual(left(), kinds.map(() => [odd]))
  // 앞 일의 폴더가 잠겨 다음에 켤 때 마저 지운다. 그사이 번호가 같은 가져온 일이 남긴 사본은 되돌릴 때 쓴다.
  const record = path.join(works.root, same.id, 'work.json'); fs.writeFileSync(record, JSON.stringify({...JSON.parse(fs.readFileSync(record, 'utf8')), edits: [{n: 1}]})); fs.mkdirSync(at('폴더 사본', same.id)); fs.mkdirSync(at('폴더 사본', gone.id))
  move.mend(works); assert.deepEqual(left()[0], [odd, same.id].sort()); assert.ok(!fs.existsSync(before))
})

test('작업 폴더 없이 이 PC의 파일을 정리하라면 되돌릴 길을 먼저 알리고 묻게 한다', () => {
  const {GUIDE, GUIDE_OPEN} = require('../prompts.cjs')
  assert.match(GUIDE_OPEN, /작업 폴더"가 없는데[^\n]*시작하기 전에[^\n]*'작업 폴더'[^\n]*되돌릴 수 있다[^\n]*한 번 묻는다/); assert.doesNotMatch(GUIDE, /작업 폴더"가 없는데/)
})

test('AI가 큰 파일을 고치거나 바꿔치기해도 사본이 없다고만 알리고, 다시 해야 풀리는 것으로 보지 않는다', async t => {
  const {put, at, turn, folders, work, all} = bare(t); for (const name of ['가.mp4', '나.mp4']) fs.truncateSync(put(name, ''), 101 * 2 ** 20)
  await turn(() => { fs.truncateSync(at('가.mp4'), 102 * 2 ** 20); fs.renameSync(at('나.mp4'), at('나 원본.mp4')); fs.truncateSync(put('나.mp4', ''), 103 * 2 ** 20) }); const now = all()
  const out = await folders.undo(work, 1); await folders.after(work); assert.deepEqual([out.failed, out.lost.map(f => path.basename(f)).sort(), out.done], [[], ['가.mp4', '나 원본.mp4', '나.mp4'], 0]); assert.deepEqual(all(), now)
})

// main.cjs의 say를 그대로 부른다. 화면이 보낸 되돌리기가 계획, 끼워 넣기, 줄, 허락과 함께 끝까지 이어지는지 본다.
const sayOf = works => require('node:vm').runInNewContext('(' + fs.readFileSync(path.join(__dirname, '../main.cjs'), 'utf8').match(/const commands = (\{[\s\S]*?\n\})/)[1] + ')', {desk: {}, works, chosen() {}, pass: () => ({}), console}).say
const until = async done => { for (let n = 0; n < 500 && !done(); n++) await new Promise(yes => setTimeout(yes, 20)); assert.ok(done(), done.toString()) }

test('끼워 넣은 말과 줄 세운 말이 있고 늘 묻기인 일을 하는 중에 고쳐 보내도, 멈추고 그때로 되돌린 뒤 계획부터 세우고 줄 세운 말을 잇는다', async t => {
  const {works, put, all, start} = setup(t), sent = [], seen = []
  works.did = work => { put('계획.txt', '첫째'); table(works, '첫째')(work) }; const work = await start('첫 말'), one = all(), v1 = latest(work).hash
  works.setPermission({id: work.id, way: 'always'})
  works.did = async work => {
    put('계획.txt', '둘째'); table(works, '둘째')(work); const run = works.running.get(work.id)
    run.line = {using: true, asking() {}, cancel() {}, steer: async text => { sent.push(text) }}
    works.say(work.id, '끼운 말', null, [], {soon: true}); works.say(work.id, '줄 세운 말'); await until(() => run.stopped)
  }
  const going = works.say(work.id, '둘째 말'); await until(() => sent.length && sayings(work)[1].added); const at = sayings(work)[1].at
  assert.equal(rewinding(work, at), '그사이 고친 파일과 문서도 그때로 되돌리기')
  works.did = work => { seen.push([all(), latest(work).hash, sayings(work).at(-1).text, sayings(work).at(-1).plan]) }
  await sayOf(works)({id: work.id, text: '고친 말', files: [], redo: at, rewind: true, plan: true}); await going; await until(() => !works.running.size && !work.queued?.length)
  assert.deepEqual(seen, [[one, v1, '고친 말', true], [one, v1, '줄 세운 말', undefined]]); assert.equal(work.state, 'done')
  assert.deepEqual(sayings(work).map(m => [m.text, m.added]), [['첫 말', undefined], ['고친 말', undefined], ['줄 세운 말', undefined]]); assert.equal(work.permission, 'always')
  assert.equal(notes(work).length, 1); assert.match(notes(work)[0].text, /명단\.xlsx/)
})

test('보호를 끈 메인 대화에서도 고쳐 보내며 폴더의 파일과 문서를 그때로 되돌리고, 켠 메인은 만지는 것이 없어 묻지 않는다', async t => {
  const {place, works, put, all} = setup(t), main = works.get('main')
  await works.say('main', '안녕'); assert.equal(rewinding(main, sayings(main)[0].at), '')
  await works.shield('main', false); works.setFolders({id: 'main', folders: [place]})
  works.did = work => { put('계획.txt', '첫째'); table(works, '첫째')(work) }; await works.say('main', '첫 말'); assert.equal(main.state, 'done', main.messages.at(-1).text); const one = all(), v1 = latest(main).hash
  works.did = work => { put('계획.txt', '둘째'); table(works, '둘째')(work) }; await works.say('main', '둘째 말'); const at = sayings(main)[2].at
  assert.equal(rewinding(main, at), '폴더의 파일과 고친 문서 1개도 그때로 되돌리기')
  works.did = () => { assert.deepEqual(all(), one); assert.equal(latest(main).hash, v1) }
  await sayOf(works)({id: 'main', text: '고친 말', files: [], redo: at, rewind: true}); await until(() => !works.running.size)
  assert.equal(main.state, 'done', main.messages.at(-1).text); assert.deepEqual(sayings(main).map(m => m.text), ['안녕', '첫 말', '고친 말']); assert.equal(notes(main).length, 1)
})

test('보호를 끈 메인 대화가 새로 시킨 일은 메인의 작업 폴더에서 일해 되돌릴 수 있고, 늘 묻기도 이어받는다', async t => {
  const {place, works, prompts, put, all} = setup(t), main = works.get('main'), first = all()
  await works.hub.open(works.desk(main, '앱.json'), 'main'); await works.shield('main', false); works.setFolders({id: 'main', folders: [place]})
  const tell = async (text, way) => {
    works.setPermission({id: 'main', way}); works.did = async work => { if (work === main) { works.did = () => fs.rmSync(path.join(place, '낡은 것.txt')); await works.hub.answer({do: 'tell', text}, 'main') } }
    await works.say('main', text); await until(() => !works.running.size); return works.get(main.messages.findLast(m => m.who === 'told').work)
  }
  const work = await tell('낡은 것 치워 줘', 'always'); assert.equal(work.state, 'done', work.messages.at(-1).text)
  assert.deepEqual([work.folders, work.permission], [[place], 'always']); assert.match(prompts.find(p => /낡은 것 치워/.test(p) && p !== prompts[0]), /교사가 고른 작업 폴더/)
  await works.undoFolder({id: work.id, n: work.edits[0].n}); assert.deepEqual(all(), first)
  assert.equal((await tell('한 번 더', 'never')).permission, undefined) // 묻지 않기는 고른 대화에만 걸린다
  await works.shield('main', true); works.did = async work => { if (work === main) { works.did = () => {}; await works.hub.answer({do: 'tell', text: '켠 뒤의 일'}, 'main') } }
  await works.say('main', '켠 뒤의 일', null, [], {checked: true}); await until(() => !works.running.size); const shut = works.get(main.messages.findLast(m => m.who === 'told').work)
  assert.deepEqual([shut.protect, shut.folders], [true, undefined])
})

// 뒤에서 도는 명령. 확장은 도는 동안 behind를 두고, 앱이 halt를 놓으면 끈 뒤에 둘을 함께 지운다(school-guard의 _behind). last: 꺼지기 직전에 하는 것
const noteOf = (works, work, kind) => { const at = works.hermes.home('school-agent', '대화'); fs.mkdirSync(at, {recursive: true}); return path.join(at, `${path.basename(works.desk(work))}.${kind}`) }
const running = (t, works, work, last = () => {}) => {
  fs.writeFileSync(noteOf(works, work, 'behind'), '["정리.py"]')
  const watch = setInterval(() => { if (!fs.existsSync(noteOf(works, work, 'halt'))) return; clearInterval(watch); last(); for (const kind of ['behind', 'halt']) fs.rmSync(noteOf(works, work, kind)) }, 300); t.after(() => clearInterval(watch))
}
test('뒤에서 도는 명령이 있으면 끄고, 정말 꺼진 것을 본 뒤에 파일을 되돌린다', async t => {
  const {works, put, all, start} = setup(t), work = await start('첫 말'), one = all(), seen = [], go = async () => { works.did = work => { put('계획.txt', '둘째'); running(t, works, work, () => seen.push(all()['계획.txt'])) }; await works.say(work.id, '둘째 말'); works.did = () => {} }
  await go(); await sayOf(works)({id: work.id, text: '고친 말', files: [], redo: sayings(work)[1].at, rewind: true}); await until(() => !works.running.size)
  assert.deepEqual(all(), one); assert.equal(work.messages.filter(m => /고쳐 다시 보내셔서 뒤에서 돌던 명령을 껐습니다/.test(m.text)).length, 1)
  await go(); await works.undoFolder({id: work.id, n: work.edits.at(-1).n}); assert.deepEqual(all(), one); assert.deepEqual(seen, ['둘째', '둘째']) // 꺼질 때까지 파일은 그대로였다
  assert.match(work.messages.at(-1).text, /뒤에서 돌던 명령은 껐습니다/)
})
test('뒤에서 도는 명령이 꺼지지 않으면 되돌리지 않고 알린다', async t => {
  const {works, put, all, start} = setup(t), work = await start('첫 말'); works.stillWait = 300
  works.did = work => { put('계획.txt', '둘째'); fs.writeFileSync(noteOf(works, work, 'behind'), '["정리.py"]') }; await works.say(work.id, '둘째 말'); const at = sayings(work)[1].at, two = all()
  await assert.rejects(works.rewindFiles(work.id, at), /아직 꺼지지 않아/); await assert.rejects(works.undoFolder({id: work.id, n: work.edits.at(-1).n}), /아직 꺼지지 않아/)
  assert.deepEqual(all(), two); assert.equal(works.folders.busy.size, 0); assert.equal(sayings(work).length, 2)
})
test('되돌리는 사이 뒤에서 돌던 명령이 끝나도 앱이 이어 가지 않고, 고친 말만 간다', async t => {
  const {works, prompts, put, all, start} = setup(t), work = await start('첫 말'), one = all(), end = () => fs.writeFileSync(noteOf(works, work, 'ended'), JSON.stringify({command: '정리.py', code: 0, output: '끝'}) + '\n')
  const undo = works.folders.undo.bind(works.folders); works.folders.undo = async (...a) => { await new Promise(r => setTimeout(r, 2600)); return undo(...a) } // 파일이 많은 폴더
  works.did = work => { put('계획.txt', '둘째'); running(t, works, work, end) }; await works.say(work.id, '둘째 말'); works.did = () => {}
  await sayOf(works)({id: work.id, text: '고친 말', files: [], redo: sayings(work)[1].at, rewind: true}); await until(() => !works.running.size); await new Promise(r => setTimeout(r, 2300))
  assert.deepEqual(all(), one); assert.equal(work.state, 'done'); assert.equal(prompts.length, 3); assert.ok(!sayings(work).some(m => m.auto))
  // 그냥 되돌릴 때도 저절로 잇지 않고, 결과는 다음 말에 함께 간다
  works.did = work => { put('계획.txt', '셋째'); running(t, works, work, end) }; await works.say(work.id, '셋째 말'); works.did = () => {}
  await works.undoFolder({id: work.id, n: work.edits.at(-1).n}); await new Promise(r => setTimeout(r, 2300)); assert.deepEqual(all(), one); assert.equal(prompts.length, 4)
  await works.say(work.id, '넷째 말'); assert.match(prompts[4], /정리\.py[^]*되돌렸으니|되돌렸으니[^]*정리\.py/)
})
test('엔진이 갑자기 꺼졌으면 남은 표시 때문에 되돌리기가 막히지 않는다', async t => {
  const {works, put, all, start} = setup(t), work = await start('첫 말'), one = all()
  works.did = work => { put('계획.txt', '둘째'); fs.writeFileSync(noteOf(works, work, 'behind'), '["정리.py"]') }; await works.say(work.id, '둘째 말')
  works.pipes.clear(); await works.undoFolder({id: work.id, n: work.edits.at(-1).n}); assert.deepEqual(all(), one); assert.ok(!fs.existsSync(noteOf(works, work, 'behind')))
})
test('메인이 시킨 일이 메인의 작업 폴더에서 일하는 동안에도 메인은 바로 답하고, 그 말에는 폴더를 고치지 못한다', async t => {
  const {place, works, prompts, put, all} = setup(t), main = works.get('main'), first = all(), edit = {tool: 'write_file', path: path.join(place, '새 글.txt'), args: {}}; let end, open
  await works.hub.open(works.desk(main, '앱.json'), 'main'); await works.shield('main', false); works.setFolders({id: 'main', folders: [place]})
  works.did = async work => { if (work !== main) return; works.did = () => { put('계획.txt', '시킨 일이 고침'); return new Promise(done => { end = done }) }; await works.hub.answer({do: 'tell', text: '계획 고쳐 줘'}, 'main') }
  await works.say('main', '계획 고치라고 해 줘'); await until(() => end); const long = works.get(main.messages.find(m => m.who === 'told').work)
  works.did = work => { if (work === main) open = works.folders.allows(main, edit) }
  await works.say('main', '얼마나 됐어?'); assert.equal(main.state, 'done'); assert.equal(open, false); assert.ok(works.running.has(long.id)); assert.match(prompts.at(-1), /앞서 시킨 일이 이 폴더에서 일하고 있어/)
  end(); await until(() => !works.running.size && main.messages.some(m => m.who === 'work'))
  await works.say('main', '고마워'); assert.equal(open, true); assert.doesNotMatch(prompts.at(-1), /앞서 시킨 일이 이 폴더/) // 끝난 뒤에는 사본을 남기고 고칠 수 있다
  assert.equal(long.edits.length, 1); assert.equal(main.edits, undefined); await works.undoFolder({id: long.id, n: long.edits[0].n}); assert.deepEqual(all(), first)
})

// 폴더가 끊기거나 기록이 깨졌을 때. cut: 폴더를 윗자리까지 없는 것처럼 만들고, 다시 잇는 일을 준다
const cut = ({root}) => { const away = path.join(path.dirname(root), path.basename(root) + '-빠짐'), usb = path.join(root, 'usb'); fs.renameSync(usb, away); return () => fs.renameSync(away, usb) }
function stick(t) { const box = bare(t), usb = path.join(box.root, 'usb'); fs.mkdirSync(usb); fs.renameSync(box.place, path.join(usb, '자료')); const place = path.join(usb, '자료'); box.work.folders = [place]; return {...box, place, put: (name, text) => { fs.mkdirSync(path.dirname(path.join(place, name)), {recursive: true}); fs.writeFileSync(path.join(place, name), text) }, text: name => fs.readFileSync(path.join(place, name), 'utf8')} }

test('답이 끝날 때 USB가 끊겨 있으면 모두 없앤 것으로 적지 않고, 다시 이은 뒤 살펴 되돌린다', async t => {
  const box = stick(t), {folders, work, put, text, undo} = box; put('계획.txt', '원본'); put('명단.txt', '명단')
  await folders.before(work, {at: '그때'}); put('계획.txt', 'AI'); const join = cut(box)
  await assert.rejects(folders.after(work), /다시 이은 뒤/); assert.deepEqual([work.editing, work.edits], [1, undefined])
  await assert.rejects(folders.before(work), /다시 이은 뒤/); join()
  await undo(1); assert.deepEqual([text('계획.txt'), text('명단.txt')], ['원본', '명단']); assert.deepEqual(work.edits[0].list.map(e => e.kind), ['고침'])
})

test('훑는 바로 그 사이에 USB가 다시 이어져도 모두 없앤 것으로 적지 않는다', async t => {
  const box = stick(t), {folders, work, put, text, undo} = box; put('계획.txt', '원본'); await folders.before(work); put('계획.txt', 'AI')
  const join = cut(box), was = fs.promises.readdir, mock = t.mock.method(fs.promises, 'readdir', async (...args) => { try { return await was(...args) } catch (error) { join(); throw error } })
  await assert.rejects(folders.after(work), /다시 이은 뒤/); mock.mock.restore(); await undo(1); assert.equal(text('계획.txt'), '원본')
})

test('끊긴 폴더를 작업 폴더에서 빼면 그 일은 이어 할 수 있고, 되돌릴 때 끊겨 있으면 파일을 손대지 않고 알린다', async t => {
  const box = stick(t), {folders, work, put, text, undo} = box; put('계획.txt', '원본'); await folders.before(work); put('계획.txt', 'AI'); await folders.after(work)
  const join = cut(box); await assert.rejects(undo(1), /다시 이은 뒤/); assert.equal(work.editing, undefined); join(); await undo(1); assert.equal(text('계획.txt'), '원본')
  await folders.before(work); const again = cut(box); const other = path.join(box.root, '다른'); fs.mkdirSync(other); work.folders = [other]; await folders.before(work); await folders.after(work); assert.equal(work.editing, undefined); again()
})

test('시작할 때 읽지 못한 안쪽 폴더의 파일은 새로 만든 것으로 적지 않아 되돌려도 남는다', async t => {
  const {put, all, turn, undo, work} = bare(t); put('상담/기록.txt', '교사 기록'); put('상담/3월/첫 주.txt', '교사 기록'); put('계획.txt', '원본'); const was = fs.promises.readdir; let shut = true
  t.mock.method(fs.promises, 'readdir', async (dir, more) => { if (shut && dir.endsWith('상담')) throw Object.assign(new Error('막힘'), {code: 'EBUSY'}); return was(dir, more) })
  await turn(() => { shut = false; put('계획.txt', 'AI') }); assert.deepEqual(work.edits[0].list.map(e => e.path), ['자료/계획.txt'])
  await undo(1); assert.deepEqual(all(), {'계획.txt': '원본', '상담/3월/첫 주.txt': '교사 기록', '상담/기록.txt': '교사 기록'})
})

test('되돌릴 때 안쪽 폴더를 잠깐 읽지 못했으면 직접 고친 것으로 치지 않고, 다시 되돌릴 수 있다', async t => {
  const {put, all, turn, undo} = bare(t); put('안/글.txt', '원본'); await turn(() => put('안/글.txt', 'AI')); const was = fs.promises.readdir; let shut = true
  t.mock.method(fs.promises, 'readdir', async (dir, more) => { if (shut && dir.endsWith('안')) throw Object.assign(new Error('막힘'), {code: 'EBUSY'}); return was(dir, more) })
  assert.match(await undo(1), /되돌리지 못한 파일이 있습니다: 글\.txt/); shut = false; await undo(1); assert.deepEqual(all(), {'안/글.txt': '원본'})
})

test('사본 목록이 깨져도 일을 이어 하고, 사본의 이름으로 찾아 되돌린다', async t => {
  const {put, all, turn, undo, root} = bare(t), index = path.join(root, 'app/폴더 사본/w1/사본.json'); put('글.txt', '원본'); await turn(() => put('글.txt', 'AI'))
  fs.writeFileSync(index, Buffer.alloc(100)); await turn(() => put('글.txt', 'AI가 또')); fs.writeFileSync(index, Buffer.alloc(100)); await undo(1); assert.deepEqual(all(), {'글.txt': '원본'})
})

test('앞 판이 번호 이름으로 남긴 사본도 되돌리고, 그 목록까지 깨졌으면 지금 파일을 두고 되돌릴 수 없다고 알린다', async t => {
  const {put, all, turn, undo, root} = bare(t), at = path.join(root, 'app/폴더 사본/w1'), index = path.join(at, '사본.json'); put('글.txt', '원본'); put('짧은 글.txt', '원본 둘'); await turn(() => { put('글.txt', 'AI'); put('짧은 글.txt', 'AI') })
  const old = Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(index, 'utf8'))).map(([key, id], k) => { fs.renameSync(path.join(at, '사본', id), path.join(at, '사본', `0000000${k}-1111-4222-8333-444444444444`)); return [key, `0000000${k}-1111-4222-8333-444444444444`] }))
  fs.writeFileSync(index, JSON.stringify(old)); const {sums, ...turned} = JSON.parse(fs.readFileSync(path.join(at, '1.json'), 'utf8')); fs.writeFileSync(path.join(at, '1.json'), JSON.stringify(turned)); await undo(1); assert.deepEqual(all(), {'글.txt': '원본', '짧은 글.txt': '원본 둘'})
  await turn(() => put('글.txt', 'AI')); fs.readdirSync(path.join(at, '사본')).forEach((id, k) => fs.renameSync(path.join(at, '사본', id), path.join(at, '사본', `1111111${k}-1111-4222-8333-444444444444`))); fs.writeFileSync(index, ''); const said = await undo(3); assert.match(said, /^되돌린 파일이 없습니다[^]*사본이 깨[^\n]*글\.txt/); assert.equal(all()['글.txt'], 'AI')
})

test('하던 말의 기록이 깨져도 그 일이 막히지 않고, 그 말은 되돌릴 수 없다고 알린다', async t => {
  const {put, all, turn, undo, root, folders, work} = bare(t), at = n => path.join(root, `app/폴더 사본/w1/${n}.json`); work.messages = []; put('글.txt', '원본')
  await folders.before(work); put('글.txt', 'AI'); fs.writeFileSync(at(1), Buffer.alloc(100)); await turn(() => put('둘.txt', 'AI')); assert.match(work.messages[0].text, /되돌릴 수 없습니다/); assert.equal(work.edits.length, 1)
  await turn(() => put('셋.txt', 'AI')); fs.writeFileSync(at(work.edits[0].n), Buffer.alloc(100))
  assert.match(await undo(work.edits[0].n), /기록이 깨진 말/); assert.deepEqual(all(), {'글.txt': 'AI', '둘.txt': 'AI'}); await turn(() => put('넷.txt', 'AI')); fs.writeFileSync(at(work.edits.at(-1).n), '')
  await assert.rejects(undo(work.edits.at(-1).n), /기록이 깨져/); assert.ok(all()['넷.txt'])
})

test('바뀐 것을 적은 바로 뒤 앱이 꺼져 일에는 못 적었어도 그대로 이어받아 되돌린다', async t => {
  const {put, all, folders, work} = bare(t); put('글.txt', '원본'); await folders.before(work, {at: '그때'}); const kept = JSON.stringify(work); put('글.txt', 'AI'); await folders.after(work)
  const again = JSON.parse(kept); await folders.undo(again, 1); assert.deepEqual(all(), {'글.txt': '원본'}); assert.deepEqual([again.edits[0].at, again.edits[0].list[0].kind], ['그때', '고침'])
})

test('내용은 같고 시각만 바뀐 파일은 되돌리고, 크기가 같아도 내용이 다르면 그대로 둔다', async t => {
  const {put, at, all, turn, undo} = bare(t), touch = (name, n) => fs.utimesSync(at(name), new Date(), new Date(Date.now() + n)); for (const name of ['가.txt', '나.txt', '다.txt', '라.txt']) put(name, '원본'); fs.mkdirSync(at('안'))
  await turn(() => { for (const name of ['가.txt', '나.txt', '다.txt']) put(name, 'AI 글'); fs.renameSync(at('라.txt'), at('안/라.txt')) }); touch('가.txt', 5000); touch('나.txt', 5000)
  await turn(() => put('나.txt', 'AI가 또')); put('다.txt', '교사'); touch('다.txt', 9000); assert.equal(fs.statSync(at('다.txt')).size, Buffer.byteLength('교사')); put('다.txt', 'AI 말'); touch('안/라.txt', 5000)
  assert.match(await undo(1), /그대로 두었습니다: 다\.txt\./); assert.deepEqual(all(), {'가.txt': '원본', '나.txt': '원본', '다.txt': 'AI 말', '라.txt': '원본'})
})

test('되돌리다 디스크 오류로 끊긴 것은 다시 되돌리면 비켜 둔 것까지 치우고, 그것을 취소해도 AI의 글이 빠짐없이 폴더에 있다', async t => {
  const {put, all, turn, undo, work} = bare(t), names = Array.from({length: 20}, (_, n) => `문서${n}.txt`), disk = {...fs.promises}; let left = 10; t.mock.method(console, 'error', () => {})
  names.forEach(name => put(name, `원본 ${name}`)); await turn(() => names.forEach(name => put(name, `AI ${name}`)))
  const bad = async () => { throw Object.assign(new Error('디스크 오류'), {code: 'EIO'}) }, inside = file => !/폴더 사본/.test(file)
  const broken = [t.mock.method(fs.promises, 'rename', (...of) => inside(of[0]) && --left < 0 ? bad() : disk.rename(...of)), t.mock.method(fs.promises, 'copyFile', (...of) => left < 0 && inside(of[1]) ? bad() : disk.copyFile(...of)), t.mock.method(fs.promises, 'rm', (...of) => left < 0 ? bad() : disk.rm(...of))]
  await undo(1).catch(() => {}); broken.forEach(m => m.mock.restore()); assert.ok(Object.keys(all()).some(name => /되돌리는 중/.test(name)), '비켜 둔 채 끊겼다')
  await undo(1); assert.deepEqual(all(), Object.fromEntries(names.map(name => [name, `원본 ${name}`]).sort()))
  await undo(work.edits.at(-1).n); assert.deepEqual(Object.values(all()).sort(), names.map(name => `AI ${name}`).sort())
})

test('끊긴 폴더를 늦게 살피는 동안 폴더를 바꾸고 말해도, 그 말에서 바뀐 파일을 되돌린다', async t => {
  const {works, put, start, root} = setup(t), work = await start('첫 말'), other = path.join(root, '새 폴더'), was = fs.promises.readdir; fs.mkdirSync(other); fs.writeFileSync(path.join(other, '성적.txt'), '원본')
  await works.folders.before(work, {at: '그때'}); put('계획.txt', 'AI'); let go; const gate = new Promise(done => { go = done }); let slow = true
  t.mock.method(fs.promises, 'readdir', async (...all) => { if (slow) { slow = false; await gate } return was(...all) })
  works.folders.late(work); await still(() => works.folders.busy.has(work.id)); works.setFolders({id: work.id, folders: [other]})
  works.did = async () => { fs.writeFileSync(path.join(other, '성적.txt'), 'AI가 바꿈'); await new Promise(done => setTimeout(done, 300)) } // 살피기가 AI가 일하는 사이에 끝난다
  setTimeout(go, 100); await works.say(work.id, '성적을 고쳐 줘')
  const edit = work.edits.find(e => e.list.some(f => f.path.endsWith('성적.txt'))); assert.ok(edit); await works.undoFolder({id: work.id, n: edit.n}); assert.equal(fs.readFileSync(path.join(other, '성적.txt'), 'utf8'), '원본')
})

test('끊긴 폴더는 멈추는 부름 없이 기다리고, 그동안 되돌리기와 지우기를 막지 않는다', async t => {
  const {folders, work, put} = bare(t); put('글.txt', '원본'); await folders.before(work); const gone = path.join(work.folders[0], '..'); fs.renameSync(gone, gone + ' 뽑음')
  let touched = 0; for (const name of ['realpathSync', 'lstatSync', 'statSync']) { const was = fs[name]; t.mock.method(fs, name, Object.assign((at, ...rest) => { if (String(at).startsWith(gone)) touched++; return was(at, ...rest) }, was)) }
  folders.busy.set('다른 일', {folders: ['/다른'], done: Promise.resolve()}); await folders.late(work); clearTimeout(folders.again.get(work.id)); assert.deepEqual([touched, folders.busy.has(work.id), Boolean(work.editing)], [0, false, true])
  fs.renameSync(gone + ' 뽑음', gone); await folders.late(work); assert.equal(work.editing, undefined)
})

test('켠 뒤 바로 끝 모습을 적어 그 뒤에 교사가 고친 파일은 되돌리지 않고, 꺼진 동안 고친 것은 함께 되돌아갈 수 있다고 묻는다', async t => {
  const {works, put, all, start} = setup(t), work = await start('첫 말'), at = sayings(work)[0].at
  await works.folders.before(work, {at}); put('계획.txt', 'AI'); await works.clock(); await still(() => !work.editing)
  assert.equal(work.editing, undefined); put('활동지.txt', '교사가 켠 뒤 씀'); put('새 수행평가.txt', '교사가 새로 씀')
  assert.match(rewinding(work, at), /되돌리기.*그 뒤 직접 고치거나 새로 만든 파일도 함께 되돌아갈 수 있습니다/)
  await works.rewindFiles(work.id, at); assert.deepEqual([all()['계획.txt'], all()['활동지.txt'], all()['새 수행평가.txt']], ['1학기 계획', '교사가 켠 뒤 씀', '교사가 새로 씀'])
})

test('끝 모습을 적지 못했으면 될 때까지 다시 적어, 그 뒤에 교사가 고친 것과 섞지 않는다', async t => {
  const {works, put, all, start} = setup(t), work = await start('첫 말'), was = fs.renameSync; t.mock.method(console, 'error', () => {}); works.folders.wait = 20
  let full; works.did = () => { put('계획.txt', 'AI'); full = t.mock.method(fs, 'renameSync', (from, to) => { if (/폴더 사본/.test(to)) throw Object.assign(new Error('꽉 참'), {code: 'ENOSPC'}); return was(from, to) }) }
  await works.say(work.id, '둘째 말'); assert.ok(work.editing); assert.match(work.messages.at(-1).text, /아직 살피지 못했습니다/); full.mock.restore()
  await still(() => !work.editing)
  assert.equal(work.editing, undefined); await works.folders.busy.get(work.id)?.done; put('활동지.txt', '교사'); await works.undoFolder({id: work.id, n: work.edits[0].n}); assert.deepEqual([all()['계획.txt'], all()['활동지.txt']], ['1학기 계획', '교사'])
})

test('되돌린 뒤 AI가 또 바꿨어도 앞의 되돌리기를 취소해, 함께 되돌아간 교사의 글을 되찾는다', async t => {
  const {put, all, turn, undo, work} = bare(t); put('일지.txt', '어제까지'); put('글.txt', '원본'); await turn(() => { put('일지.txt', '교사가 한 시간 쓴 일지'); put('글.txt', 'AI') }); await undo(1); assert.equal(all()['일지.txt'], '어제까지')
  await turn(() => put('글.txt', 'AI가 또')); await undo(work.edits[1].n); assert.deepEqual(all(), {'글.txt': 'AI', '일지.txt': '교사가 한 시간 쓴 일지'})
})

test('고른 폴더의 이름이 바뀌었으면 되돌리지 않고 알리며, 돌려놓으면 되돌린다', async t => {
  const {put, all, turn, undo, work, place} = bare(t); put('글.txt', '원본'); put('옛것.txt', '옛것'); await turn(() => { put('글.txt', 'AI'); fs.rmSync(path.join(place, '옛것.txt')) })
  fs.renameSync(place, place + '(최종)'); await assert.rejects(undo(1), /폴더를 찾지 못해/); assert.deepEqual([fs.existsSync(place), work.editing], [false, undefined]); fs.renameSync(place + '(최종)', place); await undo(1); assert.deepEqual(all(), {'글.txt': '원본', '옛것.txt': '옛것'})
})

test('되돌려 놓은 파일의 시각은 되살리지 않아, 파일 번호를 다시 쓰는 USB에서도 크기가 같은 다른 파일의 사본과 섞이지 않는다', async t => {
  const {put, at, all, turn, undo} = bare(t), old = new Date('2026-12-01T09:00:00Z'), names = ['학생1.txt', '학생2.txt']; names.forEach(name => fs.utimesSync(put(name, `${name}의 글`), old, old))
  await turn(() => names.forEach(name => put(name, 'AI'))); await undo(1); assert.deepEqual(Object.entries(all()), names.map(name => [name, `${name}의 글`])); for (const name of names) assert.ok(fs.statSync(at(name)).mtimeMs > old.getTime() + 1000)
})

test('없어진 폴더를 작업 폴더에서 빼면 남은 폴더는 되돌린다', async t => {
  const {put, all, turn, undo, work, root} = bare(t), usb = path.join(root, 'USB'); fs.mkdirSync(usb); fs.writeFileSync(path.join(usb, '표.txt'), '원본'); work.folders = [...work.folders, usb]; put('글.txt', '원본')
  await turn(() => { put('글.txt', 'AI'); fs.writeFileSync(path.join(usb, '표.txt'), 'AI') }); fs.renameSync(usb, usb + ' 뽑음'); await assert.rejects(undo(1), /작업 폴더에서 빼고/); work.folders.pop(); await undo(1); assert.deepEqual(all(), {'글.txt': '원본'})
})
