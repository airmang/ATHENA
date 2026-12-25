// 어떤 파일이든, 폴더째 넣는 길을 진짜 가리개로 끝까지 돌려 AI 폴더에 놓인 바이트와 보낸 글을 본다. AI 자리에는 정해진 답을 넣는다.
const test = require('node:test'), assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const {execFileSync} = require('node:child_process')
delete process.env.SCHOOL_ENGINE_HOME
const school = process.env.HWPX_SCHOOL_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'school-'))
test.after(() => fs.rmSync(school, {recursive: true, force: true}))
const {Works, document} = require('../work.cjs')
const {textual} = require('../intake.cjs')
test.after(() => document.rest())
const python = path.join(__dirname, '../engine/.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')
const py = (code, ...args) => execFileSync(python, ['-X', 'utf8', '-c', code, ...args], {encoding: 'utf8', cwd: path.join(__dirname, '../engine')})

// 지어낸 사람이다
const SAY = '김민준 학생 상담. 어머니 전화 010-1234-5678, 학번 20315'
const WORDS = ['김민준', '010-1234-5678', '20315', '이서연']
function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'any-'))
  t.after(async () => { await works.closeLines(); await works.guard.close(); fs.rmSync(root, {recursive: true, force: true, maxRetries: 5}) })
  fs.mkdirSync(path.join(root, 'desk/engine'), {recursive: true}); fs.writeFileSync(path.join(root, 'desk/engine/config.yaml'), 'model: {}\n')
  const works = new Works(path.join(root, 'works'), {desk: path.join(root, 'desk'), command: '시험에서는-부르지-않는-헤르메스'})
  works.command = [process.execPath, '-e', 'process.stdin.resume()']; works.hermes.waking = Promise.resolve()
  works.connect = async () => {}; works.said = []; works.told = []
  works.ask = async (work, prompt, options) => { options.onSend(); works.said.push(prompt); return '읽었습니다.' }
  works.on('warn', (work, what) => works.told.push(what))
  const give = path.join(root, '넣을 것'); fs.mkdirSync(give)
  const at = (...parts) => { const file = path.join(give, ...parts); fs.mkdirSync(path.dirname(file), {recursive: true}); return file }
  // 화면이 하는 차례 그대로다. 펴서 받고, 살피고, 본 것을 보낸다
  const send = async (paths, protect = true) => {
    const got = await works.open({files: paths, protect, room: path.join(root, '푼 것', String(Math.random()))})
    if (!protect) { const {work, done} = works.start('읽어 줘', got.files, {protect}); await done; return {got, work} }
    const ask = {materials: true, files: got.files, at: '새 일'}, seen = await works.check(ask)
    const {work, done} = works.start('읽어 줘', got.files, works.approve({...ask, text: '읽어 줘', seal: seen.seal})); await done
    assert.equal(work.state, 'done', work.messages.at(-1).text)
    return {got, seen, work}
  }
  return {works, root, at, send, placed: work => fs.readdirSync(works.desk(work, '자료')).sort(), read: (work, name) => fs.readFileSync(works.desk(work, '자료', name))}
}
const make = (file, ...lines) => py('import sys; from hwpx import HwpxDocument; d=HwpxDocument.new(); [d.add_paragraph(t) for t in sys.argv[2:]]; d.save(sys.argv[1])', file, ...lines)
const zip = (file, entries, name = 'utf-8') => py(`import sys, json, zipfile
with zipfile.ZipFile(sys.argv[1], "w", zipfile.ZIP_DEFLATED) as z:
    for name, source in json.loads(sys.argv[2]).items():
        info = zipfile.ZipInfo(name); data = open(source, "rb").read()
        z.writestr(info, data)
data = open(sys.argv[1], "rb").read()
if sys.argv[3] == "cp949":  # 윈도 탐색기가 만든 zip처럼 이름을 cp949로 적고 utf-8 표시를 지운다
    out = zipfile.ZipFile(sys.argv[1], "w")
    class Old(zipfile.ZipInfo):
        def _encodeFilenameFlags(self): return self.filename.encode("cp949"), self.flag_bits & ~0x800
    with out:
        for name, source in json.loads(sys.argv[2]).items(): out.writestr(Old(name), open(source, "rb").read())`, file, JSON.stringify(entries), name)
// 문서 안의 압축까지 풀어 어떤 바이트에도 남지 않았는지 본다
const inside = file => py(`import sys, io, zipfile
def walk(data):
    yield data
    if data[:2] == b"PK":
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            for n in z.namelist(): yield n.encode(); yield from walk(z.read(n))
words = sys.argv[2].split("|")
found = {w for part in walk(open(sys.argv[1], "rb").read()) for w in words for code in ("utf-8", "cp949", "utf-16-le") if w.encode(code) in part}
print("|".join(sorted(found)))`, file, WORDS.join('|')).trim()
function clean(works, work) {
  for (const name of fs.readdirSync(works.desk(work, '자료'))) {
    assert.ok(!WORDS.some(w => name.includes(w)), name)
    assert.equal(inside(works.desk(work, '자료', name)), '', name)
  }
  for (const word of WORDS) assert.ok(!works.said.join('\n').includes(word), word)
}

test('보호를 켠 일은 가릴 수 있는 모든 형식을 가려서 놓고 보낸 글에도 학생 정보가 없다', async t => {
  const {works, at, send, placed} = setup(t), files = []
  const text = {'상담.txt': SAY, '상담.md': '# ' + SAY, '명단.csv': '이름,학번,전화\n김민준,20315,010-1234-5678\n이서연,20316,\n', '설정.json': JSON.stringify({이름: '김민준', 전화: '010-1234-5678', 학번: 20315}),
    '화면.html': `<html><body><p>${SAY}</p></body></html>`, '명단.xml': '<반><학생 학번="20315"><이름>김민준</이름><전화>010-1234-5678</전화></학생></반>', '출석.py': '# 김민준 학생\nroster = {"김민준": 20315}\nphone = "010-1234-5678"\n', '출석.js': `// ${SAY}\nconst name = "김민준"\n`,
    '명단.tsv': '이름\t학번\n김민준\t20315\n', '접속.log': SAY, '반.yaml': '이름: 김민준\n전화: 010-1234-5678\n', '반.ini': '[학생]\n이름=김민준\n', 'README': SAY, '옛 글.xls': '이름\t학번\n김민준\t20315\n'}
  for (const [name, body] of Object.entries(text)) { files.push(at(name)); fs.writeFileSync(at(name), body) }
  make(at('상담.hwpx'), SAY); files.push(at('상담.hwpx'))
  py(`import sys, xlwt, zipfile, io
from openpyxl import Workbook
from pptx import Presentation
from pathlib import Path
at, say = Path(sys.argv[1]), sys.argv[2]
b = xlwt.Workbook(); s = b.add_sheet("김민준"); [s.write(r, c, v) for r, row in enumerate([["이름", "학번"], ["김민준", 20315]]) for c, v in enumerate(row)]; s.write(4, 0, say); b.save(str(at / "진짜.xls"))
b = Workbook(); b.active.append(["이름", "학번"]); b.active.append(["김민준", 20315]); b.active.append([say]); b.save(at / "명단.xlsx")
def macro(name, src, main, kind):
    with zipfile.ZipFile(src) as a, zipfile.ZipFile(at / name, "w") as z:
        for n in a.namelist(): z.writestr(n, a.read(n).replace(main.encode(), kind.encode()) if n == "[Content_Types].xml" else a.read(n))
macro("명단.xlsm", at / "명단.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml", "application/vnd.ms-excel.sheet.macroEnabled.main+xml")
p = Presentation(); p.slides.add_slide(p.slide_layouts[5]).shapes.title.text = say; p.save(at / "발표.pptx")
macro("발표.ppsx", at / "발표.pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml", "application/vnd.openxmlformats-officedocument.presentationml.slideshow.main+xml")`, at('.'), SAY)
  files.push(...['진짜.xls', '명단.xlsx', '명단.xlsm', '발표.pptx', '발표.ppsx'].map(n => at(n)))
  const {got, seen, work} = await send(files)
  assert.deepEqual([got.bad, got.raw, seen.raw, work.raw], [[], undefined, undefined, undefined])
  assert.equal(placed(work).length, files.length)
  clean(works, work)
  assert.ok(placed(work).includes('출석.py') && placed(work).includes('진짜.xlsx') && placed(work).some(n => /^발표.*\.pptx$/.test(n)))
  assert.deepEqual(works.told, [])
  // 다음 말을 보낼 때의 마지막 점검에도 같은 판단으로 걸린다
  fs.writeFileSync(works.desk(work, '작업', '옮김.py'), 'name = "김민준"  # 010-1234-5678\n')
  await works.say(work.id, '이어서 해 줘')
  assert.equal(work.state, 'done', work.messages.at(-1).text)
  assert.equal(inside(works.desk(work, '작업', '옮김.py')), '')
})
test('가릴 수 없는 파일은 이름만 가려 원본 그대로 놓고, 넣을 때와 살핀 뒤에 알리며 AI에게도 알린다', async t => {
  const {works, at, send, placed, read} = setup(t), body = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0]), Buffer.from('김민준')])
  fs.writeFileSync(at('김민준 상담.doc'), body); fs.writeFileSync(at('망가진.hwpx'), Buffer.from('PK 망가짐')); fs.writeFileSync(at('계획.txt'), SAY)
  const {got, seen, work} = await send([at('김민준 상담.doc'), at('망가진.hwpx'), at('계획.txt')])
  assert.deepEqual(got.raw.map(r => path.basename(r.file)), ['김민준 상담.doc']) // 형식만 보고 안다
  assert.deepEqual(seen.raw.map(r => path.basename(r.file)), ['김민준 상담.doc', '망가진.hwpx']) // 열어 보고서야 안다
  assert.deepEqual(seen.files.map(f => Boolean(f.raw)), [true, true, false])
  const doc = placed(work).find(n => n.endsWith('.doc'))
  assert.match(doc, /^\[학생\d+\] 상담\.doc$/); assert.deepEqual(read(work, doc), body); assert.equal(read(work, '망가진.hwpx').toString(), 'PK 망가짐')
  assert.equal(inside(works.desk(work, '자료', '계획.txt')), '')
  assert.ok(works.said[0].includes(doc) && works.said[0].includes('망가진.hwpx') && /가리지 않은 원본/.test(works.said[0])); assert.ok(!works.said.join().includes('김민준'))
  assert.deepEqual(works.told, []) // 화면이 넣는 순간 이미 알렸다
  await works.say(work.id, '이어서'); assert.equal(work.state, 'done', work.messages.at(-1).text); assert.deepEqual(read(work, doc), body)
  // 나중에 알려 준 이름도 원본의 이름에서 가린다
  works.hide(work.id, '망가진'); await works.say(work.id, '다시'); assert.equal(work.state, 'done', work.messages.at(-1).text)
  assert.ok(!placed(work).some(n => n.includes('망가진')), placed(work).join())
})
test('폴더와 압축 파일은 하위 폴더까지 펴서 넣고 폴더 이름의 학생도 가린다', async t => {
  const {works, at, send, placed} = setup(t)
  make(at('상담 기록', '김민준', '3월.hwpx'), SAY); fs.writeFileSync(at('상담 기록', '메모.txt'), SAY); fs.writeFileSync(at('상담 기록', '~$메모.docx'), 'x')
  make(at('안.hwpx'), SAY); fs.writeFileSync(at('안.py'), '# ' + SAY)
  zip(at('안내자료.zip'), {'1반/이서연/면담.hwpx': at('안.hwpx'), '1반/출석.py': at('안.py')}, 'cp949')
  zip(at('밖으로.zip'), {'../../달아남.txt': at('안.py')})
  const {got, work} = await send([at('상담 기록'), at('안내자료.zip'), at('밖으로.zip')])
  assert.deepEqual([got.why, got.files.length], ['', 5])
  assert.deepEqual([...new Set(Object.values(got.folders))], ['상담 기록', '안내자료.zip', '밖으로.zip'])
  const names = placed(work)
  assert.ok(names.includes('상담 기록_메모.txt') && names.some(n => /^상담 기록_\[학생\d+\]_3월\.hwpx$/.test(n)) && names.some(n => /^안내자료_1반_\[학생\d+\]_면담\.hwpx$/.test(n)) && names.includes('안내자료_1반_출석.py'), names.join())
  assert.ok(!fs.existsSync(path.join(works.root, '달아남.txt')) && !fs.existsSync(path.join(works.root, '..', '달아남.txt')))
  clean(works, work)
})
test('너무 많거나 풀 수 없는 압축 파일은 까닭을 알리고, 암호가 걸린 것은 원본 그대로 넣고 알린다', async t => {
  const {works, root, at, send} = setup(t), room = path.join(root, '방')
  fs.writeFileSync(at('a.txt'), '글'); zip(at('많음.zip'), Object.fromEntries(Array.from({length: 201}, (_, n) => [`${n}.txt`, at('a.txt')])))
  for (let n = 0; n < 201; n++) fs.writeFileSync(at('큰 폴더', `${n}.txt`), '글')
  const out = await works.open({files: [at('많음.zip'), at('큰 폴더'), at('a.txt')], room})
  assert.deepEqual(out.files, [at('a.txt')]); assert.match(out.why, /많음\.zip: 파일이 201개/); assert.match(out.why, /큰 폴더: 파일이 201개.*더 작은 폴더/)
  py('import sys, zipfile; z=zipfile.ZipFile(sys.argv[1],"w"); z.writestr("a.txt","x"); z.close(); d=bytearray(open(sys.argv[1],"rb").read()); d[6]|=1; i=d.index(b"PK\\x01\\x02"); d[i+8]|=1; open(sys.argv[1],"wb").write(d)', at('암호.zip'))
  const {got, seen, work} = await send([at('암호.zip')])
  assert.deepEqual([got.raw.length, seen.raw.length, work.raw], [1, 1, ['암호.zip']])
  assert.deepEqual(fs.readFileSync(works.desk(work, '자료', '암호.zip')), fs.readFileSync(at('암호.zip')))
})
test('등록한 명단은 압축 속에 있거나 이름과 확장자를 바꿔도 넣지 못한다. 보호를 꺼도 같다', async t => {
  const {works, root, at} = setup(t), roster = works.school.rosterFile()
  fs.mkdirSync(path.dirname(roster), {recursive: true}); fs.writeFileSync(roster, JSON.stringify({lists: [], words: []}))
  fs.copyFileSync(roster, at('그냥.txt')); zip(at('묶음.zip'), {'안.dat': roster})
  for (const protect of [true, false]) {
    const out = await works.open({files: [at('그냥.txt')], protect, room: path.join(root, '방')})
    assert.deepEqual(out.files, []); assert.match(out.why, /등록한 학생 명단/)
  }
  const out = await works.open({files: [at('묶음.zip')], room: path.join(root, '방2')})
  assert.deepEqual(out.files, []); assert.match(out.why, /등록한 학생 명단/)
})
test('보호를 끈 일은 원본을 바이트 그대로 함께 놓고 압축 파일도 풀지 않는다', async t => {
  const {works, at, send, placed, read} = setup(t)
  fs.writeFileSync(at('a.py'), '# ' + SAY); fs.writeFileSync(at('b.doc'), Buffer.from([0, 1, 2])); zip(at('묶음.zip'), {'a.py': at('a.py')}); make(at('c.hwpx'), SAY)
  py('import sys, zipfile; z=zipfile.ZipFile(sys.argv[1],"w"); z.writestr("word/document.xml",sys.argv[2]); z.close()', at('d.docx'), `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${SAY}</w:t></w:r></w:p></w:body></w:document>`)
  fs.writeFileSync(at('상담 기록', '3월', 'e.txt'), SAY)
  const {got, work} = await send([at('a.py'), at('b.doc'), at('묶음.zip'), at('c.hwpx'), at('d.docx'), at('상담 기록')], false)
  assert.equal(work.state, 'done', work.messages.at(-1).text); assert.equal(got.files.length, 6)
  assert.deepEqual(placed(work), ['a.py', 'b.doc', 'c.hwpx', 'd.docx', 'd.docx.md', '묶음.zip', '상담 기록_3월_e.txt'])
  for (const name of ['a.py', 'b.doc', '묶음.zip', 'c.hwpx', 'd.docx']) assert.deepEqual(read(work, name), fs.readFileSync(at(name)), name)
  await works.say(work.id, '이어서'); assert.ok(placed(work).includes('d.docx'))
})
test('확인 창 없이 온 가리지 못하는 자료는 쓸 때 알린다', async t => {
  const {works, at} = setup(t); fs.writeFileSync(at('소리.mp3'), Buffer.from([0, 1]))
  const {work, done} = works.start('들어 줘', [at('소리.mp3')]); await done
  assert.equal(work.state, 'done', work.messages.at(-1).text); assert.deepEqual([work.raw, works.told], [['소리.mp3'], ['형식']])
})
test('브라우저로 내려받은 파일도 풀고 바꾸고 가리며, 가리지 못하면 알리고 원본을 둔다', async t => {
  const {works, at} = setup(t), {work, done} = works.start('받아 줘'); await done
  const folder = works.desk(work, '작업', '내려받음')
  fs.writeFileSync(at('코드.py'), '# ' + SAY); fs.writeFileSync(at('옛.xls'), '이름\t학번\n김민준\t20315\n'); fs.writeFileSync(at('김민준.doc'), Buffer.from([0, 1])); make(at('안.hwpx'), SAY); zip(at('묶음.zip'), {'이서연/안.hwpx': at('안.hwpx'), '코드.py': at('코드.py')})
  assert.equal(await works.take(work, at('코드.py')), '코드.py'); assert.equal(await works.take(work, at('옛.xls')), '옛.xlsx'); assert.deepEqual(works.told, [])
  const both = await works.take(work, at('묶음.zip')); assert.equal(both.length, 2)
  for (const name of ['코드.py', '옛.xlsx', ...both]) { assert.equal(inside(path.join(folder, name)), '', name); assert.doesNotMatch(name, /이서연/) }
  const raw = await works.take(work, at('김민준.doc')); assert.match(raw, /^\[학생\d+\]\.doc$/); assert.deepEqual([...fs.readFileSync(path.join(folder, raw))], [0, 1]); assert.deepEqual(works.told, ['내려받은 파일'])
  await works.say(work.id, '이어서'); assert.equal(work.state, 'done', work.messages.at(-1).text)
})
test('화면이 글로 보는 파일과 가리개가 글로 보는 파일이 같다', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'plain-')); t.after(() => fs.rmSync(root, {recursive: true, force: true}))
  const cases = [Buffer.from(SAY), Buffer.from([0xb1, 0xe8, 0xb9, 0xce]), Buffer.from([0x94, 0xee, 0x8c, 0x63]) /* 뷁똠. 옛 완성형에 없는 글자다 */, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(SAY, 'utf16le')]), Buffer.from([0, 1, 2]), Buffer.from('{\\rtf1 x}'), Buffer.from('%PDF-1.4'), Buffer.from('A: b\r\nContent-Transfer-Encoding: base64\r\n\r\nx'), Buffer.from('BEGIN:VCARD\r\nFN;ENCODING=QUOTED-PRINTABLE:=EA\r\n'), Buffer.from([0x81]), Buffer.from(''), Buffer.concat([Buffer.alloc(70000, 97), Buffer.from([0])])]
  cases.forEach((data, n) => fs.writeFileSync(path.join(root, `${n}.dat`), data))
  const said = JSON.parse(py('import sys, json, privacy; from pathlib import Path; print(json.dumps([privacy._plain((Path(sys.argv[1]) / f"{n}.dat").read_bytes()) for n in range(int(sys.argv[2]))]))', root, String(cases.length)))
  assert.deepEqual(cases.map((_, n) => textual(path.join(root, `${n}.dat`))), said.map(Boolean))
})
const holed = (file, code) => py('import sys, zipfile, struct, zlib\nz = zipfile.ZipFile(sys.argv[1], "w")\n' + code + '\nz.close()', file)
test('점이 든 이름은 확장자 자리의 이름과 전화도 가린다. 바로 넣든, 폴더든 zip이든, 가리지 못하는 것이든 같다', async t => {
  const {works, at, send, placed} = setup(t), names = ['2026.12.24 김민준 학생 상담', '3.5 김민준 상담', 'v1.010-1234-5678', '가.김민준', '010.1234.5678']
  for (const name of names) { fs.writeFileSync(at(name), SAY); fs.writeFileSync(at('기록', name), SAY) }
  fs.writeFileSync(at('영상 3.5 김민준'), Buffer.from([0, 1])); zip(at('묶음.zip'), {'3.5 이서연 상담': at('3.5 김민준 상담')})
  const {seen, work} = await send([...names.map(n => at(n)), at('기록'), at('영상 3.5 김민준'), at('묶음.zip')])
  assert.deepEqual(seen.raw.map(r => path.basename(r.file)), ['영상 3.5 김민준'])
  for (const name of placed(work)) { assert.doesNotMatch(name, /김민준|이서연|1234/); if (!name.startsWith('영상')) assert.equal(inside(works.desk(work, '자료', name)), '', name) }
  assert.ok(!works.said.join().includes('김민준')); assert.ok(!JSON.stringify(works.sentItem(work.id, 1)).includes('김민준'))
  // 이름이 겹쳐 붙이는 번호가 전화번호 가운데에 끼어 가리지 못하게 되지 않는다
  const ask = {id: work.id, materials: true, files: [at('기록', '010.1234.5678'), at('010.1234.5678')], at: '자료'}, again = await works.check(ask)
  await works.say(work.id, '이것도', null, ask.files, works.approve({...ask, text: '이것도', seal: again.seal}))
  assert.equal(work.state, 'done', work.messages.at(-1).text); assert.ok(!placed(work).some(n => /1234/.test(n)) && placed(work).length === names.length * 2 + 4, placed(work).join())
})
test('문법이 틀리거나 한 줄에 하나씩 적은 json도 가려서 놓는다. 내려받은 것도 같다', async t => {
  const {works, at, send, placed} = setup(t)
  fs.writeFileSync(at('깨진.json'), '{"이름":"김민준",}'); fs.writeFileSync(at('줄.json'), '{"이름":"김민준"}\n{"이름":"이서연"}\n')
  const {seen, work} = await send([at('깨진.json'), at('줄.json')])
  assert.equal(seen.raw, undefined); assert.equal(placed(work).length, 2); clean(works, work)
  const name = await works.take(work, at('줄.json')); assert.equal(inside(works.desk(work, '작업', '내려받음', name)), ''); assert.deepEqual(works.told, [])
})
test('이름이 유별난 zip도 풀어 가리고, 맥이 붙인 숨은 파일은 세지 않는다', async t => {
  const {works, at, send, placed} = setup(t)
  holed(at('유니코드.zip'), `u = "이서연 상담.txt".encode(); raw = "이서연 상담.txt".encode("cp949")
class Old(zipfile.ZipInfo):
    def _encodeFilenameFlags(self): return raw, 0
i = Old("이서연 상담.txt"); i.extra = struct.pack("<HHBL", 0x7075, 5 + len(u), 1, zlib.crc32(raw)) + u
z.writestr(i, "김민준 학생 상담")`)
  holed(at('긴 이름.zip'), 'z.writestr("김민준" * 60 + ".txt", "김민준 학생 상담"); z.writestr("a", "김민준 학생 상담"); z.writestr("a/b.txt", "이서연 학생")')
  holed(at('맥.zip'), 'for n in range(110): z.writestr(f"반/{n}.txt", "글"); z.writestr(f"__MACOSX/반/._{n}.txt", b"\\0")')
  const {got, seen, work} = await send([at('유니코드.zip'), at('긴 이름.zip')])
  assert.deepEqual([got.why, got.raw, seen.raw, placed(work).length], ['', undefined, undefined, 4]); clean(works, work)
  const mac = await works.open({files: [at('맥.zip')], room: path.join(works.root, '맥')}); assert.deepEqual([mac.why, mac.files.length], ['', 110])
})
test('까닭을 모르게 실패한 자료는 원본째 보내지 않고 빼며, 까닭을 알린다', async t => {
  const {works, root, at} = setup(t), {work, done} = works.start('받아 줘'); await done
  fs.writeFileSync(at('a.txt'), SAY); zip(at('묶음.zip'), {'a.txt': at('a.txt')}); fs.writeFileSync(at('명단.xls'), '이름\t학번\n김민준\t20315\n')
  fs.writeFileSync(at('막힌 자리'), '') // 폴더가 아니라 풀어 놓을 수 없다
  const out = await works.open({files: [at('묶음.zip'), at('a.txt')], room: at('막힌 자리')})
  assert.deepEqual([out.files, out.raw], [[at('a.txt')], undefined]); assert.match(out.why, /묶음\.zip: .*읽지 못해 넣지 않았습니다/)
  const {limit} = document; t.after(() => { document.limit = limit })
  document.rest(); document.limit = 0.001 // 엔진이 답하기 전에 끊는다. 켜 둔 엔진은 그보다 빨리 답하기도 해서 끄고 시작한다
  await assert.rejects(works.check({materials: true, files: [at('명단.xls'), at('a.txt')], at: '새 일'}), error => { assert.deepEqual(error.bad, [at('명단.xls')]); assert.match(error.message, /명단\.xls: 읽지 못해 넣지 않았습니다/); return true })
  await assert.rejects(works.take(work, at('명단.xls'))); await assert.rejects(works.take(work, at('묶음.zip')))
  const folder = works.desk(work, '작업', '내려받음'); assert.deepEqual(fs.existsSync(folder) ? fs.readdirSync(folder) : [], [])
  document.limit = limit
  // 읽었지만 다 가리지 못한 것도 원본째 보내지 않는다. 가명과 이름이 같은 자리에 겹치는 json이다
  const {guard} = works, mask = guard.mask.bind(guard)
  guard.mask = (scope, ask) => ask.files?.some(f => f.name === '명단.xlsx') ? Promise.reject(Object.assign(new Error('x'), {guard: true, code: -32005})) : mask(scope, ask)
  await assert.rejects(works.check({materials: true, files: [at('명단.xls'), at('a.txt')], at: '새 일'}), error => { assert.deepEqual(error.bad, [at('명단.xls')]); assert.match(error.message, /명단\.xls: .*가리지 못해 넣지 않았습니다/); return true })
  await assert.rejects(works.take(work, at('명단.xls'))); assert.deepEqual(works.told, [])
})
test('zip을 푼 크기는 한 번에 넣은 것을 모두 합쳐 센다', async t => {
  const {works, root, at} = setup(t)
  holed(at('안.zip'), 'z.compression = 8\nwith z.open("big.bin", "w") as o:\n    for _ in range(300): o.write(b"\\0" * 1000000)')
  zip(at('폭탄.zip'), {'1.zip': at('안.zip'), '2.zip': at('안.zip')}); fs.writeFileSync(at('a.txt'), '글')
  const room = path.join(root, '방'), nested = await works.open({files: [at('폭탄.zip'), at('a.txt')], room})
  assert.deepEqual(nested.files, [at('a.txt')]); assert.match(nested.why, /폭탄\.zip: .*너무 커서/); assert.deepEqual(fs.existsSync(room) ? fs.readdirSync(room) : [], [])
  fs.copyFileSync(at('안.zip'), at('둘째.zip'))
  const two = await works.open({files: [at('안.zip'), at('둘째.zip')], room: room + 2}); assert.equal(two.files.length, 1); assert.match(two.why, /^둘째\.zip: .*너무 커서/)
})
