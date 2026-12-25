// 글자가 든 PDF 첨부를 글로 읽는다. kordoc은 이 파일에서만, PDF를 읽는 데만 쓴다.
// 한글 문서(hwp, hwpx)는 python-hwpx가 맡는다. kordoc에 넘기지 않도록 네 겹으로 막는다.
//   0. kordoc은 이 폴더(app/pdf)에만 깔린다. 앱의 다른 파일에서는 불러올 수 없다.
//   1. 이름이 .pdf가 아니거나 파일이 %PDF-로 시작하지 않으면 kordoc을 켜지도 않는다.
//   2. 형식을 알아서 고르는 parse()를 쓰지 않고 parsePdf()만 부른다.
//   3. 앱의 다른 파일에 kordoc이 나오거나 이 파일이 한 글자라도 바뀌면 회귀 시험이 실패한다.
//      이 파일을 고쳤으면 kordoc을 PDF에만 쓰는지 다시 확인하고 시험에 적힌 지문을 바꾼다.
const {fork} = require('node:child_process')
const fs = require('node:fs')
const {WorkError} = require('../document.cjs')

const LIMIT = 120_000 // 밀리초. 400쪽 문서가 10초 안쪽이다.
const isPdf = data => data.subarray(0, 5).equals(Buffer.from('%PDF-'))

// {text, pages, scan}으로 답한다. scan은 글자가 없거나 깨져 그림으로도 읽어야 하는 쪽이고, null이면 모든 쪽이다. 그림은 문서 엔진(scan.py)이 읽는다.
// 따로 켠 프로세스에서 읽는다. 큰 문서는 메모리를 500MB까지 쓰고, 깨진 파일에 앱이 함께 멈추면 안 된다.
function read(file, run = null) {
  return new Promise((resolve, reject) => {
    const child = fork(__filename, ['--read', file], {execArgv: ['--max-old-space-size=1536'], stdio: ['ignore', 'ignore', 'pipe', 'ipc'], windowsHide: true})
    if (run) run.child = child
    let answer = null, err = ''
    const timer = setTimeout(() => child.kill(), LIMIT)
    child.stderr.setEncoding('utf8').on('data', data => { err = (err + data).slice(-2000) })
    child.on('message', message => { answer = message })
    child.on('error', () => {})
    child.on('close', () => {
      clearTimeout(timer)
      if (run?.child === child) run.child = null
      if (answer && !answer.error) return resolve(answer)
      if (!answer && err) console.error(err)
      reject(Object.assign(new WorkError(answer?.error || 'PDF를 읽지 못했습니다.'), answer ? {broken: true} : {lost: true})) // 답 없이 꺼졌으면 오래 걸렸거나 메모리가 모자란 것이지 망가진 PDF가 아니다
    })
  })
}

async function work(file) {
  const data = /\.pdf$/i.test(file) ? fs.readFileSync(file) : Buffer.alloc(0)
  if (!isPdf(data)) return {error: 'PDF가 아닌 파일입니다.'}
  const {parsePdf} = await import('kordoc')
  const result = await parsePdf(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), {ocr: false})
  if (result.code === 'IMAGE_BASED_PDF' || result.isImageBased && !result.markdown?.trim()) return {scan: null}
  if (result.code === 'ENCRYPTED' || result.code === 'DRM_PROTECTED') return {error: '암호가 걸린 PDF라 읽지 못합니다. 암호를 풀어 다시 넣어 주세요.'}
  if (!result.success || !result.markdown?.trim()) return {error: 'PDF를 읽지 못했습니다.'}
  const poor = (result.pageQuality || []).filter(page => page.needsOcr), broken = poor.filter(page => page.ocrReason !== 'low_text').map(page => page.page)
  return {text: result.markdown, scan: poor.map(page => page.page), pages: (result.pages || []).map(page => ({n: page.pageNumber, text: broken.includes(page.pageNumber) ? '' : page.markdown.replace(/!\[[^\]]*\]\([^)]*\)/g, '').trim()}))}
}

if (require.main === module && process.argv[2] === '--read') {
  work(process.argv[3]).catch(error => { console.error(error); return {error: 'PDF를 읽지 못했습니다.'} }).then(answer => process.send(answer, () => process.exit(0)))
}

module.exports = {read, isPdf}
