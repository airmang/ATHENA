// 문서 엔진(Python)을 부른다. 앱의 다른 파일이 함께 쓰는 작은 것도 여기에 둔다.
const {spawn} = require('node:child_process')
const {createHash, randomUUID} = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

// 설치한 앱은 bundle.mjs로 만든 묶음 안의 파이썬만 쓰고, 개발할 때는 저장소의 가상환경과 PC에 깔린 헤르메스를 쓴다.
// 설치한 앱에서는 환경 변수로 다른 프로그램을 끼워 넣지 못하고, 묶음이 깨졌어도 PC의 다른 파이썬으로 넘어가지 않는다.
const INSTALLED = Boolean(process.versions.electron && !process.defaultApp)
const RUNTIME = INSTALLED ? path.join(process.resourcesPath, 'runtime') : process.env.SCHOOL_AGENT_RUNTIME
const BUNDLED = Boolean(RUNTIME)
const venv = root => path.join(root, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')
const ENGINE = BUNDLED ? path.join(RUNTIME, 'engine') : path.join(__dirname, 'engine')
const PYTHON = BUNDLED ? path.join(RUNTIME, 'docs', 'python.exe') : venv(ENGINE)
const SCHOOL = BUNDLED ? path.join(RUNTIME, 'hwpx-school') : process.env.HWPX_SCHOOL_ROOT || path.join(__dirname, '..', 'dist', 'engine', 'hwpx-school')
const SCHOOL_PYTHON = BUNDLED ? path.join(RUNTIME, 'school', 'python.exe') : venv(path.join(SCHOOL, 'mcp'))
// python-hwpx-automation의 한글 문서 도구(MCP 1.x). 앱의 문서 도구(MCP 2)와 판이 달라 따로 둔다
const HWPX_PYTHON = BUNDLED ? path.join(RUNTIME, 'hwpx', 'python.exe') : venv(path.join(__dirname, 'hwpx-tools'))
// 한글 라이브러리는 불릴 때마다 새 버전이 있는지 바깥(PyPI)에 묻는다. 버전은 앱을 올릴 때 함께 올리므로 끈다. 앱이 켜는 프로그램은 모두 이 값을 물려받는다.
process.env.HWPX_NO_UPDATE_CHECK = '1'
process.env.ORT_DISABLE_TELEMETRY = '1' // 이름 찾기와 글자 읽기에 쓰는 onnxruntime이 실행 파일 자리(PC 계정 이름이 든다)와 PC 정보를 Microsoft로 보낸다
const HERMES = BUNDLED ? [path.join(RUNTIME, 'hermes', 'python.exe'), '-X', 'utf8', '-m', 'hermes_cli.main'] : 'hermes'

// kind: 끝내지 못한 까닭(fail.cjs). 없으면 교사가 말이나 자료를 고쳐야 하는 일이다.
class WorkError extends Error { constructor(message, kind) { super(message); this.kind = kind } }
const same = (a, b) => process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b
const hashOf = data => createHash('sha256').update(data).digest('hex')
const hash = file => hashOf(fs.readFileSync(file))
// 묶인 문서(pptx 등)에 적힌 묶은 시각을 뺀 지문. 같은 문서를 다시 채워도 시각만 달라진다.
const undated = file => {
  const data = fs.readFileSync(file)
  for (const [mark, at] of [['PK\x03\x04', 10], ['PK\x01\x02', 12]]) for (let i = data.indexOf(mark, 0, 'latin1'); i >= 0; i = data.indexOf(mark, i + 4, 'latin1')) data.fill(0, i + at, i + at + 4)
  return hashOf(data)
}
const now = () => new Date().toISOString()
// 백신이나 백업이 파일을 잠깐 잡고 있으면 조금 뒤 다시 한다.
const LOCKED = ['EPERM', 'EACCES', 'EBUSY']
function patient(job) {
  for (let n = 0; ; n++) try { return job() } catch (error) {
    if (n === 4 || !LOCKED.includes(error.code)) throw error
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50)
  }
}
// 앱이 이 PC에 적어 두는 파일을 쓰고 읽는 길. 쓰다가 꺼져도 앞의 것이 남게 옆에 쓴 뒤 이름을 바꾼다. 전원이 나가도 빈 파일이 되지 않게 디스크에 다 내려쓰고(flush) 바꾼다.
function keep(file, text) {
  fs.writeFileSync(file + '.tmp', text, {flush: true})
  patient(() => fs.renameSync(file + '.tmp', file))
}
// 없으면 null을 준다. 끝내 잠겨 있는 것은 깨진 것이 아니다. 비우고 시작하면 다음에 적을 때 원본을 덮으므로 까닭을 말하며 멈춘다.
function read(file) {
  try { return patient(() => fs.readFileSync(file, 'utf8')) } catch (error) {
    if (error.code === 'ENOENT') return null
    throw LOCKED.includes(error.code) ? new WorkError('다른 프로그램이 아테나의 기록 파일을 잡고 있어 읽지 못했습니다. 기록은 그대로 있습니다. 백신 검사나 백업이 끝난 뒤 다시 해 주세요. 그래도 같으면 PC를 다시 시작해 주세요.') : error
  }
}
// 없으면 none을 준다. 깨졌으면 지우지 않고 옆의 '깨진 파일' 폴더로 옮긴 뒤 lost를 부르고 none을 준다.
function load(file, none, lost = () => {}) {
  const text = read(file)
  if (text === null) return none
  try { return JSON.parse(text) } catch (error) { console.error(error); try { aside(file) } catch (error) { console.error(error) } lost(); return none }
}
function aside(file, move = fs.renameSync) {
  const folder = path.join(path.dirname(file), '깨진 파일')
  fs.mkdirSync(folder, {recursive: true}); patient(() => move(file, path.join(folder, `${Date.now()} ${path.basename(file)}`)))
}
// 교사에게 보일 오류의 글. 모르는 오류면 other를 쓴다. at은 적으려던 자리다.
const reason = (error, other, at = '이 PC') => error instanceof WorkError ? error.torn || error.message : error?.code === 'ENOSPC' ? `${at}의 저장 공간이 가득 찼습니다. 공간을 비우고 다시 해 주세요.` : other
// 문서를 제자리에 놓는 길. 곧장 베끼면 도중에 꺼지거나 자리가 찼을 때 반쪽이 남고 앞의 것도 없어진다. 옆에 다 베껴 디스크에 내린 뒤 이름을 바꾼다. fresh면 이미 있는 파일을 덮지 않는다(EEXIST).
const HALF = /^\.(놓는 중|복원|묶음)-/ // 꺼져서 남은 임시 자리. 켤 때 치운다(work.cjs)
const beside = to => path.join(path.dirname(to), `.놓는 중-${randomUUID().slice(0, 8)}.tmp`)
function put(from, to, fresh = false) {
  const next = beside(to)
  try { fs.copyFileSync(from, next, fs.constants.COPYFILE_EXCL); flush(next); swap(next, to, fresh) } finally { clear(next) }
}
const SEALED = ['EPERM', 'EACCES', 'EINVAL'] // 읽기 전용이거나 내려쓰기를 받지 않는 디스크
const settle = dir => { for (const f of fs.readdirSync(dir, {recursive: true, withFileTypes: true})) if (f.isFile()) flush(path.join(f.parentPath, f.name)) } // 폴더째 베낀 것을 다 내려쓴다
async function sink(file) { try { const at = await fs.promises.open(file, 'r+'); try { await at.sync() } finally { await at.close() } } catch (error) { if (!SEALED.includes(error.code)) throw error } } // 디스크에 다 내려갈 때까지 기다린다
// 앱이 멈춰 서지 않게 기다리며 놓는다. 느린 USB나 네트워크 폴더일 수 있는, 교사가 고른 자리에 쓴다. write(임시 자리)가 거기에 적는다.
async function putSlow(write, to) {
  const next = beside(to)
  try {
    await write(next)
    await sink(next)
    swap(next, to)
  } finally { clear(next) }
}
// 동영상처럼 큰 것은 디스크에 다 내려갈 때까지 앱이 몇 초씩 멈추므로 기다리지 않는다. 읽기 전용이라 열지 못하는 사본도 그대로 놓는다.
function flush(file) {
  if (fs.statSync(file).size > 1e8) return
  let at
  try { at = fs.openSync(file, 'r+'); fs.fsyncSync(at) } catch (error) { if (!SEALED.includes(error.code)) throw error } finally { if (at !== undefined) fs.closeSync(at) }
}
function swap(next, to, fresh) {
  patient(() => {
    if (fresh && fs.existsSync(to)) throw Object.assign(new Error('이미 있는 파일'), {code: 'EEXIST'})
    fs.renameSync(next, to)
  })
}
const unsaved = error => new WorkError(reason(error, '저장하지 못했습니다. 같은 이름의 파일이 열려 있으면 닫고 다시 해 주세요.', '저장할 곳')) // 교사가 고른 자리에 저장하지 못했을 때
const clear = file => { try { fs.rmSync(file, {force: true}) } catch (error) { console.error(error) } } // 다 놓고 나서 치우지 못한 것을 못 놓은 것으로 알리지 않는다
const SOURCES = '자료', RESULTS = '결과', VERSIONS = '판', DRAFTS = '작업', FORMS = '양식', SHARED = '공통' // 일마다 두는 폴더 이름

// 문서 엔진은 켜는 데 몇 초가 걸려 쉬는 것을 두 개까지 켜 둔다. 앱이 꺼지면 입력이 닫혀 함께 꺼진다.
const resting = []
let asked = 0
const hold = (child, on) => { for (const it of [child, child.stdin, child.stdout, child.stderr]) it[on ? 'ref' : 'unref']?.() }
// 답보다 먼저 오는 소식 줄을 뺀다. 윈도의 파이썬은 줄 끝을 \r\n으로 적기도 한다.
function unbeat(out, on = () => {}) { for (let m; m = /^\{"beat": \d+\}\r?\n/.exec(out);) { on(); out = out.slice(m[0].length) } return out }
function document(ask, run = null) {
  return new Promise((resolve, reject) => {
    let child = resting.pop()
    while (child && (child.ending || child.exitCode !== null || child.signalCode)) child = resting.pop()
    if (child) hold(child, true)
    else {
      child = spawn(PYTHON, ['-B', path.join(ENGINE, 'cli.py')], {windowsHide: true})
      child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8')
      child.stdin.on('error', () => {}); child.on('error', () => {})
      child.on('close', () => { const i = resting.indexOf(child); if (i >= 0) resting.splice(i, 1) })
    }
    if (run) run.child = child
    const id = ++asked
    let out = '', err = ''
    const late = () => { child.ending = true; child.kill(); done({error: '문서를 처리하는 데 너무 오래 걸려 멈췄습니다. 다시 해 주세요.'}, false) }
    const done = (answer, alive) => {
      clearTimeout(timer); clearTimeout(most)
      child.stdout.off('data', read); child.stderr.off('data', warn); child.off('close', gone); child.off('error', missing)
      if (run?.child === child) run.child = null
      if (alive && !child.ending && resting.length < 2) { child.stderr.resume(); child.stdout.resume(); hold(child, false); resting.push(child) } else if (alive) child.stdin.end()
      // lost: 자료가 아니라 엔진이 끊긴 것이다. 읽지 못하는 자료로 보지 않는다
      // broken: 암호가 걸렸거나 망가져 정말 읽을 수 없는 파일이다
      if (answer.error) { if (err) console.error(err); reject(Object.assign(new WorkError(answer.error), alive ? answer.broken && {broken: true} : {lost: true})) } else resolve(answer)
    }
    const read = data => {
      out = unbeat(out + data, () => timer.refresh())
      if (!out.endsWith('\n')) return
      let answer
      try { answer = JSON.parse(out) } catch {}
      if (answer?.id === id) { delete answer.id; return done(answer, true) }
      child.ending = true; child.kill() // 답이 어긋난 엔진은 다시 쓰지 않는다
      done({error: '문서를 처리하지 못했습니다.'}, false)
    }
    const warn = data => { err = (err + data).slice(-4000) }
    const gone = () => done({error: '문서를 처리하지 못했습니다.'}, false)
    const missing = () => done({error: '문서를 다루는 프로그램을 켜지 못했습니다. 아테나를 껐다 켜 주세요. 그래도 안 되면 다시 설치해 주세요.'}, false)
    const timer = setTimeout(late, document.limit * 1000), most = setTimeout(late, document.most * 1000)
    child.stdout.on('data', read); child.stderr.on('data', warn); child.on('close', gone); child.on('error', missing)
    child.stdin.write(JSON.stringify({...ask, id}) + '\n')
  })
}

// 끊는 시간(초). 문서 엔진은 일하는 동안 소식(beat)을 보내므로, 긴 문서라도 일하고 있으면 limit에 걸리지 않는다. most는 끝없이 도는 것을 막는 마지막 끈이다.
// 끊긴 문서 엔진은 버리고 다음에 새로 켠다.
document.limit = 600; document.most = 7200
document.unbeat = unbeat
document.rest = () => { for (const child of resting.splice(0)) child.stdin.end() }

module.exports = {ENGINE, PYTHON, SCHOOL, SCHOOL_PYTHON, HWPX_PYTHON, HERMES, BUNDLED, WorkError, same, hashOf, hash, undated, now, patient, keep, read, load, aside, HALF, put, putSlow, sink, swap, flush, settle, reason, unsaved, document, SOURCES, RESULTS, VERSIONS, DRAFTS, FORMS, SHARED}
