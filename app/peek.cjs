// 파일 하나를 앱 안에서 무엇으로 보일지 정한다. 일도 Electron도 모르고 파일을 읽기만 한다. 그리는 쪽은 peek.mjs다.
//   const shown = await peek(파일의 온전한 경로)   던지지 않는다. 보일 수 없으면 {kind: 'none', why?}
//   PDF의 나머지 쪽은 화면이 more({key, page, width} 또는 {key, from, to})로 달라고 한다. key는 앞서 연 파일을 가리키는 번호라 화면에 경로를 주지 않는다.
// kind: pdf {key, sizes} · text {form: md|plain|code|svg, text, cut} · table {rows, cut, wide, long} · page {html} · media {media: {type, data}} · list {items: [이름, 크기], total} · none {why}
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const {randomUUID} = require('node:crypto')
const {document, WorkError} = require('./document.cjs')

const MEDIA = {mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', gif: 'image/gif', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', bmp: 'image/bmp'}
const BIG = 300_000_000, TEXT = 2 ** 19, TABLE = 2 ** 22, ROWS = 2000, COLUMNS = 100, CELLS = 10000, WORDS = 200000, CELL = 5000 // 통째로 넘길 그림과 동영상, 글과 표에서 읽을 앞부분(바이트), 표의 줄과 칸, 한 번에 그릴 칸과 글자의 수, 칸 하나의 글자 수

const opened = new Map() // 연 PDF의 번호와 경로

// 글이면 푼 글을, 아니면 null을 준다. cut이면 글자 가운데서 잘렸을 수 있어 끝의 남은 바이트는 버린다.
function decode(data, cut) {
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder('utf-16le').decode(data, {stream: cut}) // 메모장의 유니코드
  if (data.includes(0)) return null
  for (const code of ['utf-8', 'euc-kr']) try { return new TextDecoder(code, {fatal: true}).decode(data, {stream: cut}) } catch { /* 다음 것으로 */ } // Electron의 euc-kr은 cp949를 모두 읽는다
  return null
}
// 따옴표 안의 쉼표와 줄바꿈을 지킨다. 한 줄 더 읽어 뒤가 남았는지 안다.
function table(text, comma) {
  const rows = [[]]; let cell = '', quoted = false, n = 0, wide = false, long = false // wide: 칸이 많아 오른쪽을 잘랐다. long: 긴 칸의 뒤를 잘랐다
  const end = () => { if (rows.at(-1).length < COLUMNS) rows.at(-1).push(cell.length > CELL ? (long = true, cell.slice(0, CELL) + '…') : cell); else wide = true; cell = '' }
  for (; n < text.length && rows.length <= ROWS; n++) {
    const c = text[n]
    if (quoted) { if (c !== '"') cell += c; else if (text[n + 1] === '"') { cell += c; n++ } else quoted = false }
    else if (c === '"' && !cell) quoted = true
    else if (c === comma) end()
    else if (c === '\n') { end(); rows.push([]) }
    else cell += c
  }
  const left = rows.length > ROWS
  if (left) rows.pop(); else if (cell || rows.at(-1).length) end(); else rows.pop()
  // 칸이나 글이 많은 표는 줄을 줄인다. 칸 20만 개를 그리면 창이 몇 초 멈춘다
  let words = 0; const heavy = rows.findIndex(row => (words += row.join('').length) > WORDS), most = Math.min(Math.floor(CELLS / Math.max(...rows.map(row => row.length))), heavy < 0 ? ROWS : heavy || 1)
  return {rows: rows.slice(0, most), left: left && n < text.length || rows.length > most, wide, long}
}
async function head(file, size) {
  const handle = await fs.promises.open(file)
  try { const {buffer, bytesRead} = await handle.read(Buffer.alloc(size), 0, size, 0); return buffer.subarray(0, bytesRead) } finally { await handle.close() }
}
async function look(file) {
  const stat = await fs.promises.stat(file).catch(() => null), ext = path.extname(file).slice(1).toLowerCase()
  if (!stat?.isFile()) return {kind: 'none', why: '파일을 찾을 수 없습니다. 옮겼거나 지웠을 수 있습니다.'}
  if (!stat.size) return {kind: 'none', why: '내용이 없는 파일입니다.'}
  if (Object.hasOwn(MEDIA, ext)) return stat.size <= BIG ? {kind: 'media', media: {type: MEDIA[ext], data: await fs.promises.readFile(file)}} : {kind: 'none'}
  if (/^(hwpx|xlsx|pptx)$/.test(ext)) return {kind: 'page', html: (await document({do: 'open', path: file})).html}
  if (ext === 'hwp') { // 앱이 보이는 것은 hwpx라 잠깐 바꿔 연다
    const room = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'athena-'))
    try { const target = path.join(room, '문서.hwpx'); await document({do: 'hwpx', path: file, target}); return {kind: 'page', html: (await document({do: 'open', path: target})).html} } finally { await fs.promises.rm(room, {recursive: true, force: true}) }
  }
  if (ext === 'docx') return {kind: 'page', html: (await document({do: 'peek', as: 'word', path: file})).html}
  if (ext === 'zip') return {kind: 'list', ...await document({do: 'peek', as: 'zip', path: file})}
  const grid = {csv: ',', tsv: '\t'}[ext], room = grid ? TABLE : TEXT, data = await head(file, room)
  if (data.subarray(0, 5).equals(Buffer.from('%PDF-'))) {
    const {sizes} = await document({do: 'peek', as: 'pdf', path: file}), key = randomUUID()
    opened.set(key, file)
    return {kind: 'pdf', key, sizes}
  }
  let text = decode(data, stat.size > room), cut = stat.size > room
  if (text == null) return {kind: 'none'}
  text = text.replace(/\r\n?/g, '\n')
  if (cut && text.includes('\n')) text = text.slice(0, text.lastIndexOf('\n') + 1)
  if (grid) { const {rows, left, wide, long} = table(text, grid); cut ||= left; return {kind: 'table', rows, ...(cut && {cut}), ...(wide && {wide}), ...(long && {long})} }
  return {kind: 'text', form: {md: 'md', markdown: 'md', txt: 'plain', svg: 'svg'}[ext] || 'code', text, ...(cut && {cut})}
}
const peek = file => look(file).catch(error => { if (!(error instanceof WorkError)) console.error(error); return {kind: 'none', why: error.message === '문서를 처리하지 못했습니다.' ? '이 문서를 읽지 못했습니다. 망가졌거나 암호가 걸려 있을 수 있습니다.' : error instanceof WorkError ? error.message : '이 파일을 읽지 못했습니다. 다른 프로그램에서 열려 있으면 닫고 다시 해 주세요.'} })
// 화면이 PDF를 넘기며 달라는 것: 한 쪽의 그림(JPEG)이나 여러 쪽의 글줄
async function more({key, page, width, from, to}) {
  const file = opened.get(key)
  if (!file) throw new WorkError('파일을 다시 열어 주세요.')
  if (page) return {image: Buffer.from((await document({do: 'peek', as: 'leaf', path: file, page, width})).image, 'base64')}
  return document({do: 'peek', as: 'words', path: file, from, to})
}
module.exports = {peek, more}
