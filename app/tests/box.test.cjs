// 격리 실행의 앱 쪽(box.cjs). 가두는 일은 윈도에서만 돌아(box/test_box.py) 여기서는 실행기를 가짜로 바꿔 넣는다.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {Box} = require('../box.cjs')

function fake(write) {
  const asked = []
  const start = async ask => {
    asked.push(ask)
    if (ask.do !== 'run') return {ok: true}
    const kept = Object.fromEntries(fs.readdirSync(ask.in).map(name => [name, fs.readFileSync(path.join(ask.in, name), 'utf8')]))
    const stdout = path.join(ask.state, 'x.out'); fs.mkdirSync(ask.state, {recursive: true}); fs.writeFileSync(stdout, '김도윤 010-1234-5678')
    return {ok: true, kind: '끝남', id: 'x', stdout, left: [], ...write(ask.out, kept)}
  }
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'box-'))
  return {box: new Box(home, {python: {source: 'x', exe: 'python.exe'}}, start), asked, home}
}
const ask = {program: 'python', scripts: 's', script: 'a.py', files: [{name: '표.csv', text: '이름,점수\n[학생1],90\n'}]}
const empty = home => assert.deepEqual(fs.readdirSync(path.join(home, '자리')), [])

test('고른 입력만 넣고 글로 된 결과만 꺼낸 뒤 자리를 버린다', async () => {
  const {box, asked, home} = fake((out, kept) => { fs.writeFileSync(path.join(out, '합계.json'), JSON.stringify({rows: kept['표.csv'].split('\n').length})); return {} })
  const done = await box.run(ask)
  assert.deepEqual(done, {ok: true, kind: '끝남', files: [{name: '합계.json', text: '{"rows":3}'}]})
  assert.deepEqual(asked.map(a => a.do), ['prepare', 'run'])
  empty(home)
  assert.deepEqual(fs.readdirSync(path.join(home, '기록')), []) // 스크립트가 찍은 글은 남기지 않는다
  assert.equal(JSON.stringify(done).includes('김도윤'), false)
})

test('문서나 폴더, 글이 아닌 결과가 섞이면 하나도 받지 않는다', async () => {
  for (const write of [
    out => fs.writeFileSync(path.join(out, '결과.hwpx'), 'x'),
    out => { fs.writeFileSync(path.join(out, 'a.json'), '{}'); fs.writeFileSync(path.join(out, '도구.html'), '<script>') },
    out => fs.mkdirSync(path.join(out, '안')),
    out => fs.writeFileSync(path.join(out, 'a.txt'), Buffer.from([0xff, 0xfe, 0x00])),
    out => { fs.writeFileSync(path.join(out, '..', 'x.json'), '{}'); fs.linkSync(path.join(out, '..', 'x.json'), path.join(out, 'a.json')) },
    out => fs.writeFileSync(path.join(out, 'a.json'), Buffer.alloc(6_000_000, 0x20)),
    () => {},
  ]) {
    const {box, home} = fake(out => { write(out); return {} })
    assert.deepEqual(await box.run(ask), {ok: false, kind: '결과 거절', files: []})
    empty(home)
  }
})

test('시간이 넘었거나 멈춘 실행의 결과는 버리고, 경로가 든 입력 이름은 받지 않는다', async () => {
  const late = fake(out => { fs.writeFileSync(path.join(out, 'a.json'), '{}'); return {ok: false, kind: '시간 초과'} })
  assert.equal((await late.box.run(ask)).kind, '시간 초과'); empty(late.home)
  const run = {}, stopped = fake(out => { fs.writeFileSync(path.join(out, 'a.json'), '{}'); run.stopped = true; return {} })
  assert.deepEqual(await stopped.box.run(ask, run), {ok: false, kind: '멈춤', files: []})
  assert.equal(stopped.asked.at(-1).do, 'clean'); empty(stopped.home)
  const {box, asked} = fake(() => ({}))
  for (const name of ['../a.csv', 'a/b.csv', 'C:\\a.csv', '앱.json.exe']) assert.equal((await box.run({...ask, files: [{name, text: ''}]})).kind, '입력 거절')
  assert.equal(asked.length, 0)
})

test('실행기가 답을 다 주지 못했으면 자리를 지우기 전에 권한부터 거둔다', async () => {
  const asked = [], home = fs.mkdtempSync(path.join(os.tmpdir(), 'box-'))
  const box = new Box(home, {python: {source: 'x', exe: 'python.exe'}}, async ask => { asked.push(ask.do); return ask.do === 'run' ? {ok: false, kind: '실패'} : {ok: true} })
  assert.equal((await box.run(ask)).kind, '실패')
  assert.deepEqual(asked, ['prepare', 'run', 'clean']); empty(home)
})

test('부품 목록의 부품을 한 번만 받아 두고 돌릴 때 그 자리를 넘긴다. 받지 못했으면 돌리지 않는다', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'box-')), asked = [], manifest = path.join(home, 'package.json'), need = {program: 'node', manifest}
  let works = false
  const box = new Box(home, {node: {source: 'x', exe: 'node.exe'}, npm: {source: 'y', exe: 'bin/npm-cli.js'}}, async ask => {
    asked.push(ask)
    if (ask.do === 'fetch' && works) fs.mkdirSync(ask.out)
    if (ask.do === 'run') fs.writeFileSync(path.join(ask.out, 'a.json'), '{}')
    return ask.do === 'fetch' && !works ? {ok: false, kind: '끝남', id: 'x', left: []} : {ok: true, kind: '끝남', id: 'x', left: []}
  })
  const go = () => box.run({...ask, ...need}), did = () => asked.splice(0).map(a => a.do)
  fs.writeFileSync(manifest, '{"dependencies": {"ms": "2.1.3"}}')
  assert.equal((await go()).kind, '부품 없음')
  assert.equal((await box.fetch(need)).ok, false); assert.equal((await go()).kind, '부품 없음')
  assert.deepEqual(did(), ['prepare', 'prepare', 'fetch']) // 실행 사본과 받는 도구의 사본
  works = true
  assert.equal((await box.fetch(need)).ok, true); assert.equal((await box.fetch(need)).ok, true)
  const {out, tool, copy} = asked[0]
  assert.deepEqual(did(), ['fetch']); assert.equal(path.dirname(out), path.join(home, '부품')); assert.match(path.basename(tool), /^npm-/); assert.match(path.basename(copy), /^node-/)
  assert.equal((await go()).ok, true); assert.equal(asked[0].parts, out)
  await box.clean([need]); assert.ok(fs.existsSync(out)) // 허락한 스킬의 부품은 남기고
  fs.writeFileSync(path.join(home, 'package-lock.json'), '{}'); assert.equal((await go()).kind, '부품 없음') // 판을 고정한 목록이 달라지면 다른 부품이다
  fs.mkdirSync(out + '.part'); await box.clean([]); assert.deepEqual(fs.readdirSync(path.join(home, '부품')), []) // 쓰지 않는 것과 받다 끊긴 것은 지운다
})

test('돌릴 프로그램의 원본이 없으면 돌리지 않는다', async () => {
  const {box} = fake(() => ({}))
  assert.equal((await box.run({...ask, program: 'node'})).kind, '지원 안 됨')
})

test('교사가 허락한 때의 스킬 모양만 돌린다. 스킬이 바뀌면 다시 허락받기 전에는 돌지 않는다', () => {
  const {Hermes} = require('../hermes.cjs'), root = fs.mkdtempSync(path.join(os.tmpdir(), 'allow-')), kept = process.env.SCHOOL_ENGINE_HOME
  delete process.env.SCHOOL_ENGINE_HOME
  try {
    const hermes = new Hermes({data: path.join(root, 'data'), deskRoot: root}), at = (...rest) => hermes.home('skills', '성적-집계', ...rest)
    fs.mkdirSync(path.join(root, 'data')); hermes.learned() // 처음 켤 때 있던 스킬은 기본 스킬로 친다. 그 뒤에 익힌 것으로 만든다
    fs.mkdirSync(at('scripts'), {recursive: true})
    fs.writeFileSync(at('SKILL.md'), '---\nname: 성적-집계\ndescription: 표를 더한다\n---\n'); fs.writeFileSync(at('scripts', 'sum.py'), 'print(1)'); fs.writeFileSync(at('scripts', 'lib.py'), 'X = 1')
    const skill = () => hermes.learned().skills.find(s => s.text === '성적-집계')
    assert.deepEqual(skill().scripts, ['scripts/lib.py', 'scripts/sum.py']); assert.equal(skill().allowed, false)
    assert.deepEqual(hermes.runnable('성적-집계', 'scripts/sum.py'), {why: '허락 없음'})
    assert.deepEqual(hermes.runnable('성적-집계', '../../x.py'), {why: '없음'})
    assert.throws(() => hermes.allow({id: skill().id, mark: 'x'}, true), /바뀐/)
    hermes.allow(skill(), true)
    const ok = hermes.runnable('성적-집계', 'scripts/sum.py')
    assert.equal(ok.program, 'python'); assert.equal(fs.readFileSync(path.join(ok.scripts, 'scripts', 'sum.py'), 'utf8'), 'print(1)')
    assert.notEqual(path.resolve(ok.scripts), path.resolve(at())) // 스킬 폴더가 아니라 사본을 돌린다
    fs.writeFileSync(at('scripts', 'lib.py'), 'X = 2') // 진입 파일이 아닌 것만 바뀌어도
    assert.deepEqual(hermes.runnable('성적-집계', 'scripts/sum.py'), {why: '허락 없음'}); assert.equal(skill().allowed, false)
    fs.writeFileSync(at('scripts', 'lib.py'), 'X = 1')
    fs.writeFileSync(path.join(ok.scripts, 'scripts', 'sum.py'), 'print(2)') // 사본을 건드려도
    assert.deepEqual(hermes.runnable('성적-집계', 'scripts/sum.py'), {why: '허락 없음'})
    hermes.allow(skill(), true); assert.equal(hermes.runnable('성적-집계', 'scripts/sum.py').program, 'python')
    fs.writeFileSync(at('package.json'), '{}'); assert.deepEqual(skill().parts, []) // 그 스크립트가 쓰지 않는 목록은 받지 않는다
    fs.writeFileSync(at('scripts', 'requirements.txt'), 'six==1.16.0'); assert.deepEqual(skill().parts, ['requirements.txt']); assert.equal(skill().allowed, false)
    const [need] = hermes.keep(skill()); assert.deepEqual(hermes.runnable('성적-집계', 'scripts/sum.py'), {why: '허락 없음'}) // 사본만 만든 것은 허락이 아니다
    hermes.allow(skill(), true); assert.equal(fs.readFileSync(need.manifest, 'utf8'), 'six==1.16.0')
    assert.equal(hermes.runnable('성적-집계', 'scripts/sum.py').manifest, need.manifest); assert.ok(hermes.needs().some(n => n.manifest === need.manifest))
    fs.writeFileSync(at('scripts', 'requirements.txt'), 'six==1.17.0'); assert.deepEqual(hermes.runnable('성적-집계', 'scripts/sum.py'), {why: '허락 없음'}) // 부품 목록만 바뀌어도 허락이 사라진다
    assert.deepEqual(hermes.needs(), []) // 그 부품도 더 두지 않는다
    hermes.allow(skill(), false); assert.deepEqual(hermes.runnable('성적-집계', 'scripts/sum.py'), {why: '허락 없음'}); assert.deepEqual(fs.readdirSync(path.join(root, 'data', '실행 사본')), [])
  } finally { if (kept) process.env.SCHOOL_ENGINE_HOME = kept }
})

// 함께 도는 두 코드. 하나가 멈춰 거두는 사이에도 끝난 다른 코드의 찍은 글은 남아야 한다.
test('코드 하나를 멈춰 거둬도 함께 돈 다른 코드의 찍은 글은 그대로 온다', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'box-')), stopped = {}
  let other
  const box = new Box(home, {python: {source: 'x', exe: 'python.exe'}}, async ask => {
    // 진짜 실행기처럼, 거둘 때 그 기록 자리의 주인 없는 찍은 글을 지운다
    if (ask.do === 'clean') { for (const name of fs.readdirSync(ask.state)) fs.rmSync(path.join(ask.state, name), {recursive: true}); return {ok: true} }
    if (ask.do !== 'run') return {ok: true}
    const stdout = path.join(ask.state, 'x.out')
    fs.writeFileSync(stdout, fs.readFileSync(path.join(ask.scripts, ask.script), 'utf8') + ask.out.toUpperCase())
    if (!other) { stopped.stopped = true; other = box.code({code: '다른 ', rooms: {}, back: []}, () => ({}), stopped); await other }
    return {ok: true, kind: '끝남', id: 'x', stdout, left: []}
  })
  const done = await box.code({code: '글 ', rooms: {}, back: []}, () => ({}))
  assert.deepEqual([done.ok, done.text], [true, '글 .']); assert.equal((await other).kind, '멈춤')
  empty(home); assert.deepEqual(fs.readdirSync(path.join(home, '기록')), [])
})

test('부품을 받다 멈추면 받기를 그치고 코드를 켜지 않는다', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'box-')), asked = [], run = {}
  const box = new Box(home, {python: {source: 'x', exe: 'python.exe'}, uv: {source: 'y', exe: 'uv.exe'}}, async (ask, given) => {
    asked.push(ask.do)
    if (ask.do === 'fetch') { assert.equal(given, run); run.stopped = true; return {ok: false, kind: '실패'} }
    return {ok: true}
  })
  assert.equal((await box.code({code: 'x', rooms: {}, back: [], packages: ['six']}, () => ({}), run)).kind, '멈춤')
  assert.equal(asked.includes('run'), false); assert.equal(asked.at(-1), 'clean'); empty(home); assert.deepEqual(fs.readdirSync(path.join(home, '기록')), [])
})
