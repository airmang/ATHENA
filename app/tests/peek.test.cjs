// 앱 안 미리보기(app/peek.cjs)가 파일을 무엇으로 보일지 정하는지 본다.
const test = require('node:test'), assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const {execFileSync} = require('node:child_process')
const {peek, more} = require('../peek.cjs'), {document, PYTHON} = require('../document.cjs')
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'peek-'))
test.after(() => { document.rest(); fs.rmSync(root, {recursive: true, force: true, maxRetries: 5}) })
const put = (name, data) => { const file = path.join(root, name); fs.writeFileSync(file, data); return file }
const cp949 = text => execFileSync(PYTHON, ['-X', 'utf8', '-c', 'import sys; sys.stdout.buffer.write(sys.stdin.read().encode("cp949"))'], {input: text})

test('글인지는 이름이 아니라 내용으로 정한다', async () => {
  assert.deepEqual(await peek(put('가.py', 'print("가")\r\nx = 1\n')), {kind: 'text', form: 'code', text: 'print("가")\nx = 1\n'})
  assert.deepEqual(await peek(put('나.모름', '그냥 글')), {kind: 'text', form: 'code', text: '그냥 글'})
  assert.deepEqual(await peek(put('다.txt', cp949('가정통신문'))), {kind: 'text', form: 'plain', text: '가정통신문'}) // 똠, 펲처럼 넓힌 글자는 Node의 글자표에 없고 Electron에는 있어 창 시험(peek.mjs)이 본다
  assert.deepEqual(await peek(put('라.txt', Buffer.concat([Buffer.from([255, 254]), Buffer.from('메모장의 유니코드', 'utf16le')]))), {kind: 'text', form: 'plain', text: '메모장의 유니코드'})
  assert.equal((await peek(put('마.md', '# 제목'))).form, 'md')
  assert.deepEqual((({kind, form}) => ({kind, form}))(await peek(put('바.svg', '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'))), {kind: 'text', form: 'svg'})
  assert.equal((await peek(put('사.html', '<script>alert(1)</script>'))).form, 'code')
  assert.deepEqual(await peek(put('아.txt', Buffer.from([1, 0, 2, 3]))), {kind: 'none'})
  assert.deepEqual(await peek(put('자.exe', Buffer.from([0x4d, 0x5a, 0xff, 0xff, 0xff]))), {kind: 'none'})
  assert.deepEqual(await peek(put('차.txt', '')), {kind: 'none', why: '내용이 없는 파일입니다.'})
})
test('암호가 걸렸거나 망가진 문서는 그 까닭일 수 있다고 알린다', async () => {
  assert.match((await peek(put('암호.xlsx', Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.alloc(3000)])))).why, /암호가 걸려 있을 수/)
})
test('큰 글은 앞부분만 온전한 줄까지 보인다', async () => {
  const line = '가나다라 1234\n', seen = await peek(put('큰.log', line.repeat(100000)))
  assert.equal(seen.cut, true); assert.ok(seen.text.length < 600000 && seen.text.length > 100000); assert.ok(seen.text.endsWith(line))
  const one = await peek(put('한 줄.json', 'a' + '가'.repeat(500000))); assert.equal(one.cut, true); assert.match(one.text, /^a가+$/) // 글자 가운데서 잘려도 깨지지 않는다
})
test('csv와 tsv는 표로 읽는다', async () => {
  assert.deepEqual(await peek(put('가.csv', cp949('이름,비고\r\n"홍,길동","두\r\n줄 ""말"""\r\n\r\n끝,\r\n'))), {kind: 'table', rows: [['이름', '비고'], ['홍,길동', '두\n줄 "말"'], [''], ['끝', '']]})
  assert.deepEqual((await peek(put('나.tsv', '\ufeffㄱ\tㄴ,ㄷ'))).rows, [['ㄱ', 'ㄴ,ㄷ']])
  const long = await peek(put('다.csv', cp949('번호,이름\r\n' + Array.from({length: 5000}, (_, n) => `${n + 1},학생${n + 1}`).join('\r\n'))))
  assert.equal(long.rows.length, 2000); assert.equal(long.cut, true); assert.deepEqual(long.rows[1999], ['1999', '학생1999'])
  const wide = await peek(put('라.csv', Array(300).fill('가').join(','))); assert.deepEqual([wide.rows[0].length, wide.wide, wide.cut], [100, true, undefined])
  const big = await peek(put('마.csv', Array(3000).fill(Array(100).fill('가').join(',')).join('\n'))); assert.deepEqual([big.rows.length, big.cut, big.wide], [100, true, undefined]) // 그릴 칸이 너무 많으면 줄을 줄인다
  const said = await peek(put('바.csv', Array(1500).fill('가,' + '나 '.repeat(500)).join('\n'))); assert.deepEqual([said.rows.length, said.cut], [199, true]) // 글이 많아도 줄인다
  const cell = await peek(put('사.csv', `가,나\n${'가 '.repeat(300000)},끝`)); assert.deepEqual([cell.rows.length, cell.rows[1][0].length, cell.rows[1][1], cell.long, cell.cut], [2, 5001, '끝', true, undefined])
})
test('그림과 소리는 그대로, 그 밖은 열지 않는다', async () => {
  const png = await peek(put('가.png', 'png')); assert.equal(png.kind, 'media'); assert.equal(png.media.type, 'image/png'); assert.equal(String(png.media.data), 'png')
  assert.equal((await peek(put('나.pdf', '가짜'))).kind, 'text') // 이름만 pdf인 글
  assert.match((await peek(put('다.docx', 'x'))).why, /워드 문서를 읽지 못했습니다/)
  assert.match((await peek(path.join(root, '없음.txt'))).why, /찾을 수 없습니다/)
})
test('PDF의 다음 쪽은 앞서 연 파일에서만 준다', async () => {
  const made = put('가.pdf', '')
  execFileSync(PYTHON, ['-c', 'import sys,pypdfium2 as p; d=p.PdfDocument.new(); [d.new_page(300,400) for _ in range(3)]; d.save(sys.argv[1])', made])
  const seen = await peek(made); assert.equal(seen.kind, 'pdf'); assert.equal(seen.sizes.length, 3); assert.ok(!JSON.stringify(seen).includes(root))
  const {image} = await more({key: seen.key, page: 3, width: 600}); assert.deepEqual([...image.subarray(0, 2)], [0xff, 0xd8])
  assert.deepEqual((await more({key: seen.key, from: 1, to: 20})).pages, [[], [], []])
  await assert.rejects(more({key: made, page: 1, width: 600}), /다시 열어/)
})
test('압축 파일은 목록만, 한글과 엑셀은 문서 그대로 보인다', async () => {
  const zip = path.join(root, '묶음.zip'), book = path.join(root, '표.xlsx')
  execFileSync(PYTHON, ['-X', 'utf8', '-c', 'import sys,zipfile,openpyxl; z=zipfile.ZipFile(sys.argv[1],"w"); z.writestr("계획.txt","1"); z.close(); b=openpyxl.Workbook(); b.active["A1"]="예산"; b.save(sys.argv[2])', zip, book])
  assert.deepEqual(await peek(zip), {kind: 'list', items: [['계획.txt', 1]], total: 1})
  const seen = await peek(book); assert.equal(seen.kind, 'page'); assert.match(seen.html, /예산/)
})
