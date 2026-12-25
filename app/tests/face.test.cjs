const test = require('node:test'), assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const {Faces} = require('../face.cjs')

test('아바타: 자른 모습만 두고, 이름과 모습을 자리마다 따로 두며, 잘못된 그림이면 앞 모습을 지킨다', async t => {
  const root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'face-')), '아바타')
  t.after(() => fs.rmSync(path.dirname(root), {recursive: true, force: true}))
  const cut = async (file, target, seat) => {
    if (!file.endsWith('.gif')) throw new Error('그림을 읽지 못했습니다.')
    for (const pose of ['rest', 'work', 'done']) fs.writeFileSync(path.join(target, `${seat}.${pose}.webp`), pose)
    return {rest: {n: 30, ms: 100}, work: {n: 30, ms: 100}, done: {n: 30, ms: 100}}
  }
  const faces = new Faces(root, cut, path.join(root, '없음'))
  assert.deepEqual(faces.list().map(f => [f.seat, f.name, f.poses]), [['athena', '', null], ['data', '', null], ['docs', '', null], ['review', '', null]])
  await faces.draw('docs', 'C:/사진/고양이.gif')
  await assert.rejects(faces.draw('docs', 'C:/문서/글.txt'))
  faces.name('docs', '  또박이\n ')
  const docs = faces.list().find(f => f.seat === 'docs')
  assert.equal(docs.name, '또박이')
  assert.equal(docs.poses.work.n, 30)
  assert.equal(Buffer.from(docs.poses.done.src.split(',')[1], 'base64').toString(), 'done')
  const left = fs.readdirSync(root)
  assert.ok(!left.some(name => /고양이|새 그림/.test(name)) && !fs.readFileSync(path.join(root, '모습.json'), 'utf8').includes('사진')) // 원본 이름·자리와 자르다 만 것을 남기지 않는다
  faces.name('docs', ''); faces.clear('docs')
  assert.deepEqual(faces.list().find(f => f.seat === 'docs'), {seat: 'docs', role: '문서 담당', name: '', poses: null, pick: '', own: null})
  await assert.rejects(faces.draw('../밖', 'a.gif')); assert.throws(() => faces.name('__proto__', 'x'))
})

test('기록이 깨졌으면 옮겨 두고 알린 뒤 처음 모습으로 시작한다', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'face-')); t.after(() => fs.rmSync(root, {recursive: true, force: true})); fs.writeFileSync(path.join(root, '모습.json'), Buffer.alloc(20)); let lost = 0
  const faces = new Faces(root, null, undefined, () => lost++); faces.name('docs', '또박이'); assert.deepEqual([lost, fs.readdirSync(path.join(root, '깨진 파일')).length, faces.list().find(f => f.seat === 'docs').name], [1, 1, '또박이'])
})

test('기본 캐릭터는 자리마다 골라 쓰고, 처음에는 아테나만 투구이며, 교사가 넣은 그림은 지우기 전까지 남는다', async t => {
  const root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'face-')), '아바타'); t.after(() => fs.rmSync(path.dirname(root), {recursive: true, force: true}))
  const faces = new Faces(root, async (file, target, seat) => { fs.writeFileSync(path.join(target, `${seat}.rest.webp`), 'mine'); return {rest: {n: 1, ms: 100}} }), at = seat => faces.list().find(f => f.seat === seat), me = () => at('athena')
  assert.deepEqual(faces.kinds().map(k => [k.id, k.title, k.look.n]), [['helmet', '투구', 48], ['owl', '부엉이', 48], ['olive', '올리브', 48], ['drops', '세 방울', 48]])
  assert.deepEqual(faces.list().map(f => f.pick), ['helmet', '', '', '']); assert.deepEqual(Object.keys(me().poses), ['rest', 'work', 'ask', 'done'])
  faces.pick('docs', 'owl'); assert.equal(at('docs').pick, 'owl'); assert.ok(at('docs').poses.ask); assert.equal(me().pick, 'helmet')
  faces.pick('docs'); assert.equal(at('docs').poses, null)
  await faces.draw('athena', 'a.gif'); assert.deepEqual([me().pick, Object.keys(me().poses)], ['', ['rest']]) // 고른 그림은 기본 캐릭터와 섞이지 않는다
  faces.pick('athena', 'drops'); assert.equal(me().pick, 'drops'); assert.equal(me().own.n, 1)
  faces.pick('athena'); assert.equal(me().poses.rest.n, 1)
  faces.pick('athena', 'owl'); await faces.draw('athena', 'b.gif'); assert.equal(me().pick, '')
  faces.clear('athena'); assert.equal(me().pick, 'helmet'); assert.equal(me().own, null)
  assert.throws(() => faces.pick('athena', '../밖')); assert.throws(() => faces.pick('athena', '__proto__')); assert.throws(() => faces.pick('../밖', 'owl'))
  faces.pick('data', 'olive'); faces.name('data', '돌이'); faces.drop('data'); assert.deepEqual([at('data').name, at('data').poses], ['', null])
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '..', 'installer.yml'), 'utf8'), /'!app\/face/) // 묶음에 든다
})

test('공개 프로그램 고지: 담긴 파이썬·노드 부품과 폴더에 놓인 라이선스 글을 모으고, 같은 글은 한 번만 싣는다', async t => {
  const {gather, write} = await import('../notices.mjs')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'notices-')), put = (file, text) => { fs.mkdirSync(path.dirname(path.join(root, file)), {recursive: true}); fs.writeFileSync(path.join(root, file), text) }
  t.after(() => fs.rmSync(root, {recursive: true, force: true}))
  const site = 'docs/Lib/site-packages/', other = 'school/Lib/site-packages/'
  put(site + 'aaa-1.2.dist-info/METADATA', 'Name: aaa\nVersion: 1.2\nLicense-Expression: MIT\nLicense-File: 허락.txt\n\nLICENSE라는 말이 든 설명')
  put(site + 'aaa-1.2.dist-info/RECORD', 'aaa-1.2.dist-info\\licenses\\LICENSE,,\naaa/notice.pyi,,\n"aaa/ThirdPartyNotices,1.txt",,\naaa/_core.cp313-win_amd64.pyd,,\n')
  put(site + 'aaa-1.2.dist-info/licenses/LICENSE', '같은 글\r\n')
  put(site + 'aaa-1.2.dist-info/licenses/허락.txt', '이름이 다른 글')
  put(site + 'aaa-1.2.dist-info/licenses/deps/pdfium.txt', '딸린 부품의 글')
  put(site + 'aaa/notice.pyi', '코드'); put(site + 'aaa/ThirdPartyNotices,1.txt', '남의 고지')
  put(other + 'aaa-1.2.dist-info/METADATA', 'Name: aaa\nVersion: 1.2\n'); put(other + 'aaa-1.2.dist-info/licenses/NOTICE', '다른 자리의 고지')
  put(site + 'bbb-3.dist-info/METADATA', 'Name: bbb\nVersion: 3\nClassifier: License :: OSI Approved :: BSD License\n')
  put('app/node_modules/@묶음/ccc/package.json', '{"name": "@묶음/ccc", "version": "0.1.0", "license": "MIT"}')
  put('app/node_modules/@묶음/ccc/LICENSE.md', '같은 글')
  put('app/node_modules/@묶음/ccc/test/package.json', '{"name": "가짜", "version": "9"}')
  put('app/node_modules/ddd/package.json', '{"name": "ddd", "version": "1.0.0", "license": "MIT"}'); put('app/node_modules/ddd/README.md', '## License\nPermission is hereby granted')
  put('app/node_modules/ddd/AUTHORS', '지은이만 적힌 글'); put('app/node_modules/ddd/NOTICES.txt', '남이 만든 고지')
  put('engine/names/LICENSE', '모델의 글'); put('engine/notices.mjs', '코드'); put('NOTICES.txt', '앞서 만든 고지')
  const top = path.basename(root), items = gather([root], {[top + '/engine/names']: '이름 찾기 모델', [top + '/engine/ocr']: '글자 읽기 모델'}), text = write(items)
  assert.deepEqual(items.map(i => [i.name, i.version, i.license, i.texts.length]), [['@묶음/ccc', '0.1.0', 'MIT', 1], ['aaa', '1.2', 'MIT', 5], ['bbb', '3', 'BSD License', 0], ['ddd', '1.0.0', 'MIT', 1], ['글자 읽기 모델', '', '아래 글', 0], ['이름 찾기 모델', '', '아래 글', 1]])
  assert.deepEqual(items.filter(i => i.compiled).map(i => i.name), ['aaa']) // 컴파일한 파일이 든 부품은 소스 묶음에 원본 소스를 넣는다
  assert.equal(text.split('같은 글').length, 2)
  assert.match(text, /aaa 1\.2, @묶음\/ccc 0\.1\.0|@묶음\/ccc 0\.1\.0, aaa 1\.2/)
  assert.match(text, /bbb 3 {2}\(BSD License\) {2}\* 라이선스 글이/)
  for (const word of ['모델의 글', '이름이 다른 글', '딸린 부품의 글', '남의 고지', '다른 자리의 고지', '남이 만든 고지']) assert.ok(text.includes(word), word)
  for (const word of ['코드', '가짜', '앞서 만든 고지', '지은이만 적힌 글']) assert.ok(!text.includes(word), word)
})

test('내장 글꼴 라이선스가 모두 공개 프로그램 고지에 담긴다', async () => {
  const {gather} = await import('../notices.mjs')
  const named = {
    'fonts/pretendard': 'Pretendard', 'fonts/hahmlet': 'Hahmlet', 'fonts/maruburi': 'MaruBuri',
    'fonts/gowunbatang': 'Gowun Batang', 'fonts/notoserifkr': 'Noto Serif KR', 'fonts/songmyung': 'Song Myung'
  }
  const items = gather([path.join(__dirname, '..', 'fonts')], named)
  const bare = items.filter(i => !i.texts.length)
  assert.deepEqual(bare.map(i => i.name), [], `라이선스 글이 빠진 글꼴: ${bare.map(i => i.name).join(', ')}`)
  for (const name of Object.values(named)) assert.ok(items.some(i => i.name === name && i.texts.length > 0), `${name} 고지가 빠져 있음`)
})
