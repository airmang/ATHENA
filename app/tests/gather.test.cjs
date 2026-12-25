const {test} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {gather} = require('../gather.cjs')

function setup(t, names) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), '모으기-')); t.after(() => fs.rmSync(root, {recursive: true, force: true}))
  for (const name of names) { fs.mkdirSync(path.dirname(path.join(root, name)), {recursive: true}); fs.writeFileSync(path.join(root, name), name) }
  return root
}
test('폴더의 파일을 하위 폴더까지 모으고 어느 폴더에 있었는지 함께 준다', async t => {
  const root = setup(t, ['상담 기록/10월.txt', '상담 기록/2월.txt', '상담 기록/1반/메모.txt', '따로.txt'])
  const {files, over, skipped} = await gather([path.join(root, '상담 기록'), path.join(root, '따로.txt')])
  assert.deepEqual(files.map(f => [path.relative(root, f.path).split(path.sep).join('/'), f.from]), [['상담 기록/2월.txt', '상담 기록'], ['상담 기록/10월.txt', '상담 기록'], ['상담 기록/1반/메모.txt', '상담 기록/1반'], ['따로.txt', '']])
  assert.deepEqual([over, skipped], [0, []])
})
test('숨은 파일, 바로 가기, 임시 파일, 심볼릭 링크는 빼고 까닭을 준다', async t => {
  const root = setup(t, ['반/명단.txt', '반/.숨김', '반/.git/config', '반/Thumbs.db', '반/desktop.ini', '반/~$명단.xlsx', '반/~WRL1.tmp', '반/명단.lnk', '밖/비밀.txt'])
  fs.symlinkSync(path.join(root, '밖'), path.join(root, '반', '이음'), 'junction')
  const {files, skipped} = await gather([path.join(root, '반')])
  assert.deepEqual(files.map(f => path.basename(f.path)), ['명단.txt'])
  assert.deepEqual(Object.fromEntries(skipped.map(s => [path.basename(s.path), s.why])), {'.git': '숨은 파일', '.숨김': '숨은 파일', 'Thumbs.db': '숨은 파일', 'desktop.ini': '숨은 파일', '~$명단.xlsx': '임시 파일', '~WRL1.tmp': '임시 파일', '명단.lnk': '바로 가기', 이음: '바로 가기'})
})
test('폴더 하나에 파일이 정한 수보다 많으면 몇 개인지만 알린다', async t => {
  const root = setup(t, ['큰/가.txt', '큰/나.txt', '큰/속/다.txt', '작은/라.txt'])
  assert.deepEqual(await gather([path.join(root, '큰')], {most: 2}), {files: [], skipped: [], over: 3})
  assert.equal((await gather([path.join(root, '큰')], {most: 3})).files.length, 3)
  assert.equal((await gather([path.join(root, '큰'), path.join(root, '작은')], {most: 3})).files.length, 4) // 폴더마다 센다
})
test('열지 못한 하위 폴더는 알리고, 바로 고른 파일은 거르지 않는다', async t => {
  const root = setup(t, ['반/.바로 고름', '반/잠김/가.txt', '반/나.txt']), locked = path.join(root, '반', '잠김')
  const read = require('node:fs/promises').readdir
  t.mock.method(require('node:fs/promises'), 'readdir', (at, ...rest) => at === locked ? Promise.reject(new Error('EACCES')) : read(at, ...rest))
  const {files, skipped} = await gather([path.join(root, '반'), path.join(root, '반', '.바로 고름')])
  assert.deepEqual(files.map(f => path.basename(f.path)), ['나.txt', '.바로 고름'])
  assert.ok(skipped.some(s => s.path === locked && s.why === '열지 못함'))
})
