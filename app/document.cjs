// 문서 엔진(Python)을 부른다. 앱의 다른 파일이 함께 쓰는 작은 것도 여기에 둔다.
const {spawn} = require('node:child_process')
const {createHash} = require('node:crypto')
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
const HERMES = BUNDLED ? [path.join(RUNTIME, 'hermes', 'python.exe'), '-X', 'utf8', '-m', 'hermes_cli.main'] : 'hermes'

// kind: 끝내지 못한 까닭(fail.cjs). 없으면 교사가 말이나 자료를 고쳐야 하는 일이다.
class WorkError extends Error { constructor(message, kind) { super(message); this.kind = kind } }
const same = (a, b) => process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b
const hashOf = data => createHash('sha256').update(data).digest('hex')
const hash = file => hashOf(fs.readFileSync(file))
const now = () => new Date().toISOString()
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
      if (answer.error) { if (err) console.error(err); reject(new WorkError(answer.error)) } else resolve(answer)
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
    const missing = () => done({error: '문서 엔진을 켜지 못했습니다.'}, false)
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

module.exports = {ENGINE, PYTHON, SCHOOL, SCHOOL_PYTHON, HWPX_PYTHON, HERMES, BUNDLED, WorkError, same, hashOf, hash, now, document, SOURCES, RESULTS, VERSIONS, DRAFTS, FORMS, SHARED}
