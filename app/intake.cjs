// 고른 것을 일에 넣을 파일로 편다. 폴더는 하위 폴더까지 모으고, 보호를 켠 일의 zip은 풀어 안의 파일을 하나씩 넣은 것과 똑같이 다룬다. 화면과 Electron은 모른다.
const fs = require('node:fs')
const path = require('node:path')
const {gather, order, JUNK, MOST, COUNT} = require('./gather.cjs')
const pdf = require('./pdf/read.cjs')
const {document} = require('./document.cjs')

// 그대로 가리거나 읽을 수 있는 짝으로 바꿔 가리는 형식(work.cjs의 placedAs). PACKED는 안이 압축 묶음이라 PK로 시작한다. 암호를 걸면 그렇지 않다.
const KNOWN = /\.(txt|md|csv|json|pdf|hwp|xls)$/i, PACKED = /\.(hwpx|xls[xm]|xlt[xm]|ppt[xm]|pps[xm]|pot[xm]|doc[xm]|dot[xm])$/i
// 글이지만 한글이 다른 꼴로 적혀 있어 이름을 찾지 못하는 것. privacy.py의 CODED와 같다.
const CODED = /^\s*(?:\{\\rtf|%PDF-)|(?:^|[\r\n])Content-Transfer-Encoding:\s*(?:base64|quoted-printable)|(?:^|[\r\n])[A-Z.]+;[^:\r\n]*ENCODING=(?:QUOTED-PRINTABLE|B(?:ASE64)?)\b/i

function front(file, size) {
  const fd = fs.openSync(file, 'r'), data = Buffer.alloc(size)
  try { return data.subarray(0, fs.readSync(fd, data, 0, size, 0)) } finally { fs.closeSync(fd) }
}
// 윈도의 옛 한글 글(cp949)인지. Node의 euc-kr은 '뷁', '똠'처럼 나중에 더한 글자를 모른다.
function korean(data) {
  for (let n = 0; n < data.length; n++) {
    const a = data[n]
    if (a < 0x80) continue
    const b = data[++n], old = b >= 0xa1 && b <= 0xfe, added = b >= 0x41 && b <= 0x5a || b >= 0x61 && b <= 0x7a || b >= 0x81 && b <= 0xfe
    if (!(a >= 0xa1 && a <= 0xfd && a !== 0xc9 ? old || added && (a < 0xc6 || a === 0xc6 && b <= 0x52) : a > 0x80 && a < 0xa1 && added)) return false
  }
  return true
}
// 확장자로 알 수 없는 파일이 글인지 내용으로 본다. 가리개(privacy.py의 _plain)와 같은 잣대다. 어긋나도 가리개가 글이 아니라고 하면 가리지 못한 파일로 알린다.
function textual(file) {
  try {
    let data = front(file, 65536) // 동영상 같은 큰 파일은 앞만 보고 가른다
    const wide = data[0] === 0xff && data[1] === 0xfe ? 'utf-16le' : data[0] === 0xfe && data[1] === 0xff ? 'utf-16be' : ''
    if (!wide && data.includes(0)) return false
    if (data.length === 65536) data = fs.readFileSync(file)
    if (!wide && data.includes(0) || CODED.test(data.toString('latin1'))) return false
    try { new TextDecoder(wide || 'utf-8', {fatal: true}).decode(data); return true } catch { return !wide && korean(data) }
  } catch { return false }
}
// 보호를 켠 일에서 가려 보낼 수 있는 파일인지. 이름과 내용이 다르면 글로 바꾸는 길을 건너뛰므로 가릴 수 없다고 본다. 사진은 글자를 읽어 가린다(work.cjs의 PHOTO).
function maskable(file) {
  if (!KNOWN.test(file) && !PACKED.test(file)) return textual(file)
  let head
  try { head = front(file, 5) } catch { return true } // 잠긴 파일은 받을 때 까닭과 함께 가려낸다
  return pdf.isPdf(head) === /\.pdf$/i.test(file) && (!PACKED.test(file) || head.toString('latin1').startsWith('PK'))
}

const ZIP = /\.zip$/i, BYTES = 500_000_000 // 한 번에 넣은 zip을 모두 푼 크기의 상한. 이보다 크면 압축 폭탄이거나 한 번에 볼 자료가 아니다
const many = n => n >= COUNT ? `${COUNT.toLocaleString()}개가 넘게` : `${n.toLocaleString()}개`
// 답: files(넣을 파일), from(파일 → 어느 폴더에 있었는지 '상담 기록/3월'. 압축 파일이면 '안내자료.zip/3월'), sealed(암호가 걸렸거나 망가져 풀 수 없는 zip), why(통째로 넣지 못한 것의 까닭)
// zips(zip에서 푼 파일 → 처음의 zip)
// room: zip을 풀 자리. 넣은 말을 보낼 때까지 남아 있어야 한다.
async function spread(paths, {protect, room}) {
  const files = [], from = {}, zips = {}, sealed = [], why = []
  let boxes = 0, bytes = BYTES
  for (const at of paths) {
    const name = path.basename(at), folder = fs.statSync(at, {throwIfNoEntry: false})?.isDirectory(), got = await gather([at])
    const over = n => { why.push(`${name}: 파일이 ${many(n)} 들어 있어 넣지 않았습니다. 한 번에 ${MOST}개까지 넣을 수 있으니 ${folder ? '더 작은 폴더를 골라' : '필요한 파일만 풀어 넣어'} 주세요.`) }
    const lost = got.skipped.filter(s => s.why === '열지 못함')
    if (lost.length) why.push(`${lost.map(s => path.basename(s.path)).join(', ')}: 폴더를 열지 못해 안의 파일을 넣지 않았습니다.`)
    if (got.over) { over(got.over); continue }
    const found = [], todo = got.files, tops = []
    let left = MOST, bad = 0, space = bytes, missed = false
    // zip 안의 zip도 푼다. 푼 것도 고른 것 하나의 개수에 함께 세므로 끝없이 풀지 않는다
    while (todo.length && !bad) {
      const item = todo.shift()
      if (!protect || !ZIP.test(item.path)) { found.push(item); left--; continue }
      const top = path.join(room, String(++boxes))
      tops.push(top)
      let out
      try { out = await document({do: 'unzip', path: item.path, target: top, most: Math.max(left, 0), left: space, junk: JUNK.map(([test]) => test.source)}) } catch (error) {
        wipe(top)
        if (error.broken) { sealed.push(item.path); found.push(item); left-- }
        else { console.error(error); missed = true; why.push(unread(item.path)) } // 디스크나 엔진의 탓이면 가릴 수 있는 문서가 원본째 나가지 않게 뺀다
        continue
      }
      if (out.big) { bad = -1; why.push(`${name}: 압축을 풀면 너무 커서 넣지 않았습니다. 필요한 파일만 풀어 넣어 주세요.`); continue }
      if (out.over) { bad = out.over + found.length; over(bad); continue }
      left--; space -= out.size
      todo.unshift(...out.files.sort((a, b) => order(a.folder, b.folder) || order(a.path.replace(/^\d+\//, ''), b.path.replace(/^\d+\//, ''))).map(f => ({path: path.join(top, f.path), from: [item.from, path.basename(item.path), f.folder].filter(Boolean).join('/'), zip: item.zip || item.path})))
    }
    if (bad) { for (const top of tops) wipe(top); continue }
    bytes = space
    if (!found.length && !missed) why.push(`${name}: 넣을 파일이 들어 있지 않습니다.`)
    for (const f of found) { files.push(f.path); if (f.from) from[f.path] = f.from; if (f.zip) zips[f.path] = f.zip }
  }
  return {files, from, zips, sealed, why}
}
const wipe = folder => { try { fs.rmSync(folder, {recursive: true, force: true}) } catch (error) { console.error(error) } } // 남아도 앱이 다음에 켜질 때 치운다
const unread = file => `${path.basename(file)}: 읽지 못해 넣지 않았습니다. 다시 넣어도 같으면 새 이름으로 저장한 파일을 넣어 주세요.`
// 이름과 진짜 확장자. "3.5 김민준 상담"의 점 뒤는 확장자가 아니다. 가리개(privacy.py의 parted)와 같다.
function parted(file) { const [, name = file, ext = ''] = /^([^]*[^.][^]*)(\.(?=[a-z\d]*[a-z])[a-z\d]{1,8})$/i.exec(file) || []; return {name, ext} }
// 일에 두는 이름. 어느 폴더에 있었는지를 앞에 붙여 AI가 이름만 보고 안다. 폴더 이름도 파일 이름과 함께 가려진다.
function named(file, from = '') {
  const name = path.basename(file), parts = from.split('/').map(part => part.replace(ZIP, '')).filter((part, n, all) => part && part !== all[n - 1]), full = [...parts, name].join('_')
  return (full.length > 120 ? name : full).normalize('NFC') // 맥에서 온 파일은 이름의 자모가 풀려 있어 이어 붙인다. 윈도는 긴 자리를 열지 못한다. 폴더 이름을 자르면 이름의 일부가 가려지지 않으므로 통째로 뺀다
}

module.exports = {spread, named, parted, unread, textual, maskable, ZIP}
