// 고른 파일과 폴더에서 넣을 파일을 하위 폴더까지 모은다. 자료 넣기, 예약, 파일 브라우저가 함께 쓰므로 화면과 Electron은 모른다.
const fs = require('node:fs/promises')
const path = require('node:path')

const MOST = 200, COUNT = 5000 // COUNT: 드라이브를 통째로 골라도 끝없이 세지 않고 여기서 멈춘다
const JUNK = [[/^\.|^(thumbs\.db|desktop\.ini|__MACOSX)$/i, '숨은 파일'], [/^~\$|^~.*\.tmp$/i, '임시 파일'], [/\.(lnk|url)$/i, '바로 가기']]
const order = new Intl.Collator('ko', {numeric: true}).compare

// 답: files [{path, from}], skipped [{path, why}], over.
//  from은 고른 폴더의 이름부터 파일이 있던 폴더까지("상담 기록/3월")이고, 바로 고른 파일은 ''이다.
//  why는 '숨은 파일', '임시 파일', '바로 가기', '열지 못함' 가운데 하나다. 바로 고른 파일은 거르지 않는다.
//  over는 폴더 하나에서 most개를 넘었을 때 센 수이고 아니면 0이다. 넘었으면 files는 비운다. over가 COUNT면 그보다 많을 수 있다.
async function gather(paths, {most = MOST} = {}) {
  const files = [], skipped = []
  let over = 0
  async function walk(folder, from) {
    let items
    try { items = await fs.readdir(folder, {withFileTypes: true}) } catch { skipped.push({path: folder, why: '열지 못함'}); return }
    const below = []
    for (const item of items.sort((a, b) => order(a.name, b.name))) {
      const at = path.join(folder, item.name), why = item.isSymbolicLink() ? '바로 가기' : JUNK.find(([test]) => test.test(item.name))?.[1]
      if (why) skipped.push({path: at, why})
      else if (item.isDirectory()) below.push([at, `${from}/${item.name}`])
      else if (item.isFile()) files.push({path: at, from})
    }
    for (const [at, name] of below) { if (files.length >= COUNT) return; await walk(at, name) }
  }
  for (const at of paths) {
    const stat = await fs.stat(at).catch(() => null)
    if (!stat?.isDirectory()) { files.push({path: at, from: ''}); continue } // 없거나 잠긴 파일은 받는 쪽이 까닭과 함께 가려낸다
    const had = files.length
    await walk(at, path.basename(path.resolve(at)) || at.replace(/[\\/:]+$/, ''))
    if (files.length - had > most) over = Math.max(over, Math.min(files.length - had, COUNT))
  }
  return {files: over ? [] : files, skipped, over}
}

module.exports = {gather, order, JUNK, MOST, COUNT}
