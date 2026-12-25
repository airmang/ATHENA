// 설치 파일에 담을 파이썬 쪽 묶음을 만든다. 어느 폴더로 옮겨도 켜지고, PC에 깔린 파이썬이나 환경 변수와 섞이지 않는다.
// HERMES_SOURCE=<헤르메스 Git 폴더> node app/bundle.mjs dist/engine/pack/resources     uv와 Git이 필요하다. 옆에 runtime.7z와 같은 판의 소스 묶음 athena-source-<판>.zip이 생긴다.
import {execFileSync} from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import {createRequire} from 'node:module'
import os from 'node:os'
import path from 'node:path'
import {gather, write} from './notices.mjs'
import {pack} from './pdf/pack.mjs'
import {requiredFiles, sha256} from './verify-bundle.mjs'

const HERMES = '3158e0779add50282a6fa69e16e4eb2a26a9a623' // 1.0.4. 앱과 맞춰 시험한 판
const app = import.meta.dirname, school = process.env.HWPX_SCHOOL_ROOT || path.join(app, '..', 'dist', 'engine', 'hwpx-school')
const args = process.argv.slice(2), beta = args.includes('--beta') || process.env.ATHENA_BETA === '1'
const folders = args.filter(arg => arg !== '--beta')
const all = path.resolve(folders[0] || ''), out = path.join(all, 'runtime'), source = process.env.HERMES_SOURCE
if (folders.length !== 1 || fs.existsSync(all) || !source) throw Error('HERMES_SOURCE와 아직 없는 새 폴더를 정하세요.')
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-'))
const run = (program, args, options) => execFileSync(program, args, {encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit'], ...options})
// 아테나는 AGPL-3.0으로 배포한다. 설치 파일을 주는 곳에 같은 판의 소스를 함께 두어야 하므로, 두 저장소에 커밋하지 않은 고침이 있으면 만들지 않는다.
const repo = path.join(app, '..'), code = path.join(temp, 'source'), version = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8')).version
for (const dir of [repo, school]) if (run('git', ['-C', dir, 'status', '--porcelain']).trim()) throw Error(`${dir}에 커밋하지 않은 고침이나 새 파일이 있습니다. 설치 파일과 소스 묶음이 달라지지 않게 커밋한 뒤 다시 만드세요.`)
const commit = dir => run('git', ['-C', dir, 'rev-parse', 'HEAD']).trim()
const repoCommit = commit(repo), schoolCommit = commit(school)
// 지난번 설치용 압축을 먼저 지우고, 중간에 멈추면 이번 묶음도 지운다. 고지나 소스 없이 설치 파일을 만들지 못하게 하려는 것이다.
// 지난 소스 묶음은 새것이 생길 때까지 둔다. 이미 나눠 준 설치 파일의 소스일 수 있다.
const packed = path.join(all, '..', 'runtime.7z'), zipped = path.join(all, '..', `athena-source-${version}.zip`)
const manifest = path.join(all, '..', 'bundle-manifest.json')
for (const file of [manifest, packed]) fs.rmSync(file, {force: true})
process.on('exit', failed => { if (failed) for (const file of [manifest, all, packed]) fs.rmSync(file, {recursive: true, force: true}) })

// Git에 올라간 파일만 꺼낸다. 시험과 로컬 환경은 따라오지 않는다.
function take(repo, commit, target, skip) {
  const git = (...args) => run('git', ['-C', repo, '-c', 'core.autocrlf=false', ...args], {env: {...process.env, GIT_INDEX_FILE: path.join(temp, 'index')}})
  git('read-tree', commit)
  git('checkout-index', '-a', `--prefix=${target.replaceAll('\\', '/')}/`)
  for (const name of skip) fs.rmSync(path.join(target, name), {recursive: true, force: true})
}

// python3xx._pth가 있으면 파이썬은 거기 적힌 자리만 본다. 자리는 python.exe에서 잰다.
// 'import site'는 적지 않는다. 적으면 교사가 따로 깐 파이썬의 개인 폴더(pip install --user)가 묶음의 부품보다 먼저 잡힌다.
const managed = version => fs.realpathSync(run('uv', ['python', 'find', '--managed-python', '--no-project', version]).trim())
function python(version, target, paths) {
  const home = path.dirname(managed(version))
  fs.cpSync(home, target, {recursive: true, dereference: true, filter: file => !/[\\/](__pycache__|include|libs|tcl|Scripts|Lib[\\/](test|idlelib|tkinter|turtledemo|ensurepip|site-packages)|DLLs[\\/](_tkinter|tcl|tk|_test|_ctypes_test|zlib1).*)$/.test(file)})
  // DLLs/zlib1.dll은 뺀 tcl만 쓰고, 서명을 뗀 자리가 남아 스토어 묶음에 서명할 때 걸린다.
  // 이름 찾기 모델이 쓰는 Visual C++ 부품. 없는 PC가 있어 옆에 둔다.
  for (const name of ['msvcp140.dll', 'msvcp140_1.dll']) fs.copyFileSync(path.join(process.env.SystemRoot, 'System32', name), path.join(target, name))
  pth(target, version, [`python${version.replace('.', '')}.zip`, 'Lib', 'DLLs', ...paths, ...parts('')])
}
const pth = (target, version, paths) => fs.writeFileSync(path.join(target, `python${version.replace('.', '')}._pth`), [...paths, ''].join('\n'))
// 부품을 찾는 자리. zip 둘은 맨 끝에 slim.py가 만든다. 그 전에는 폴더에서 찾는다.
const parts = home => ['site.zip', 'site-packages', 'site-packages/win32', 'site-packages/win32/lib'].map(name => home + 'Lib/' + name)

// 잠근 판 그대로 넣는다. 한 파이썬을 여러 프로젝트가 같이 쓰면 먼저 적은 쪽의 판을 쓰고, 버전 차이는 경고와 매니페스트에 남긴다.
// shared(이름==판)에 있는 것은 다시 담지 않는다. 답은 담은 것의 이름==판이다.
const versionConflicts = []
function install(target, projects, skip = [], shared = []) {
  const found = new Map(), lines = []
  for (const [project, ...extra] of projects) for (const line of run('uv', ['export', '--project', project, '--frozen', '--no-dev', '--no-emit-project', '--no-hashes', '--no-annotate', '--no-header', ...extra]).split(/\r?\n/)) {
    const name = line.match(/^[\w.-]+/)?.[0].toLowerCase().replace(/[-_.]+/g, '-')
    if (!name || skip.includes(name)) continue
    const [spec, marker = ''] = line.split(';'), key = name + ';' + marker.trim()
    const version = spec.match(/==\s*([^\s]+)/)?.[1], previous = found.get(key)
    if (previous) {
      if (version && previous.version && previous.version !== version) {
        const note = {target: path.basename(target), package: name, kept: {project: path.basename(previous.project), version: previous.version}, skipped: {project: path.basename(project), version}}
        versionConflicts.push(note)
        console.warn(`[bundle] ${name} 버전 차이 (${note.kept.project} ${note.kept.version} 유지 ↔ ${note.skipped.project} ${note.skipped.version})`)
      }
      continue
    }
    found.set(key, {version, project})
    if (!shared.includes(spec.trim())) lines.push(line)
  }
  const list = path.join(code, 'requirements', path.basename(target) + '.txt'), site = path.join(target, 'Lib', 'site-packages') // 담은 부품과 판은 소스 묶음에도 남긴다
  fs.mkdirSync(path.dirname(list), {recursive: true})
  fs.writeFileSync(list, lines.join('\n'))
  run('uv', ['pip', 'install', '--quiet', '--link-mode', 'copy', '--python', path.join(target, 'python.exe'), '--target', site, '--no-deps', '-r', list])
  for (const name of ['bin', 'pythonwin', 'PyWin32.chm']) fs.rmSync(path.join(site, name), {recursive: true, force: true})
  return lines.map(line => line.split(';')[0].trim())
}

const engines = ['exam', 'worksheet', 'assessment', 'report', 'form'] // hwpx-school의 문서 엔진
take(source, HERMES, path.join(out, 'hermes', 'agent'), ['tests', 'tests-js', 'website', 'web', 'apps', 'ui-tui', 'assets', 'evals', 'contributors', 'docker', 'nix', 'scripts', 'optional-skills', '.github', 'node_modules'])
// 헤르메스는 켤 때마다 설치할 수 있는 플러그인 소개 삼천여 개를 읽어 4초 가까이 쓴다. 앱은 쓰지 않으므로 빼고, 설치를 막는 목록만 둔다.
const catalog = path.join(out, 'hermes', 'agent', 'plugin-catalog')
for (const name of fs.readdirSync(catalog)) if (name !== 'removed.yaml') fs.rmSync(path.join(catalog, name), {recursive: true})
python('3.14', path.join(out, 'hermes'), ['agent'])
install(path.join(out, 'hermes'), [[path.join(out, 'hermes', 'agent'), '--extra', 'acp', '--extra', 'mcp', '--extra', 'web', '--extra', 'edge-tts']], ['pillow-heif']) // web: AI 연결을 맡기는 헤르메스의 설정 서버(hermes serve)에 든다. // 그림 형식 하나 때문에 GPL 부품(x265)이 들어온다

fs.cpSync(path.join(app, 'engine'), path.join(out, 'engine'), {recursive: true, filter: file => !/[\\/](\.venv|__pycache__|\.pytest_cache|test_[^\\/]*|conftest\.py|measure_privacy\.py|uv\.lock|names[\\/]학습|빠르게\.py)$/.test(file)})
fs.copyFileSync(path.join(app, '..', 'aegis', 'spec', '0.3', 'protocol.json'), path.join(out, 'engine', 'protocol.json'))
fs.cpSync(path.join(app, 'box'), path.join(out, 'box'), {recursive: true, filter: file => !/[\\/](__pycache__|test_[^\\/]*)$/.test(file)}) // 격리 실행기. box.cjs가 문서 엔진의 파이썬으로 켠다
// 스킬의 부품을 받는 도구. 빌드 PC의 uv와, 이 빌드를 돌리는 node에 딸린 npm이다. 격리 자리에서만 켠다(box.cjs).
fs.mkdirSync(path.join(out, 'box', 'uv'))
fs.copyFileSync(fs.realpathSync(run('where.exe', ['uv']).split(/\r?\n/)[0]), path.join(out, 'box', 'uv', 'uv.exe'))
fs.copyFileSync(path.join(app, 'licenses', 'uv.txt'), path.join(out, 'box', 'uv', 'LICENSE.txt'))
fs.cpSync(path.join(path.dirname(process.execPath), 'node_modules', 'npm'), path.join(out, 'box', 'npm'), {recursive: true, dereference: true, filter: file => !/[\\/]npm[\\/](docs|man)$/.test(file)})
take(school, schoolCommit, path.join(out, 'hwpx-school'), ['docs', 'openwebui', 'install', '.github', ...engines.map(name => name + '/tests'), 'mcp/tests'])
python('3.13', path.join(out, 'docs'), ['../engine', ...engines.map(name => '../hwpx-school/' + name)])
const docs = install(path.join(out, 'docs'), [[path.join(app, 'engine')], ...engines.map(name => [path.join(school, name)])], ['hf-xet']) // 이름 찾기 모델은 함께 담아 허깅페이스에서 받지 않는다
for (const name of ['rapidocr/models', 'rapidocr/__pycache__']) fs.rmSync(path.join(out, 'docs', 'Lib', 'site-packages', name), {recursive: true, force: true}) // 쓰는 모델만 engine/ocr에 있다
// hwpx-school의 MCP와 python-hwpx-automation의 한글 문서 도구(engine/hwpx_tools.py)는 앱의 문서 도구와 MCP 판이 달라 부품 자리를 나눈다.
// 파이썬 본체와 판이 같은 부품은 docs의 것을 같이 쓴다. 제 자리의 부품을 먼저 찾는다.
for (const [name, project, ...more] of [['school', path.join(school, 'mcp'), '../hwpx-school/mcp'], ['hwpx', path.join(app, 'hwpx-tools')]]) {
  const target = path.join(out, name)
  fs.mkdirSync(target)
  for (const file of fs.readdirSync(path.join(out, 'docs')).filter(file => /\.(exe|dll)$/.test(file))) fs.copyFileSync(path.join(out, 'docs', file), path.join(target, file))
  pth(target, '3.13', ['../docs/python313.zip', '../docs/Lib', '../docs/DLLs', '../engine', ...more, ...parts(''), ...parts('../docs/')])
  install(target, [[project]], [], docs)
}

// 쓰지 않는 예제 폴더. 안에 든 [Content_Types].xml은 스토어 묶음이 받지 않는 이름이다.
fs.rmSync(path.join(out, 'docs', 'Lib', 'site-packages', 'docx', 'templates', 'default-docx-template'), {recursive: true, force: true})
await pack(path.join(all, 'app', 'app', 'pdf', 'node_modules')) // PDF 읽기 부품. 설치한 앱의 app/pdf 옆자리에 놓인다
fs.cpSync(path.join(app, 'browser', 'node_modules'), path.join(all, 'app', 'app', 'browser', 'node_modules'), {recursive: true, filter: file => !/\.(map|d\.[cm]?ts)$/.test(file)}) // 브라우저를 다루는 부품
// 대화 옆 터미널의 셸 부품. 윈도에 든 의사 콘솔(ConPTY)만 쓰므로 그것을 부르는 파일만 담는다. 앱은 runtime/term에서 찾는다(term.cjs의 PACKED).
const pty = path.join('node_modules', 'node-pty'), conpty = path.join('prebuilds', 'win32-x64')
for (const name of ['package.json', 'LICENSE', 'lib', path.join(conpty, 'conpty.node'), path.join(conpty, 'conpty_console_list.node')]) fs.cpSync(path.join(app, 'term', pty, name), path.join(out, 'term', pty, name), {recursive: true, filter: file => !/\.(map|test\.js)$/.test(file)})
// 담긴 공개 프로그램의 라이선스 글을 실제로 담긴 파일에서 모아 적는다. 설정의 정보에서 연다.
// 꾸러미가 아닌 것은 이름을 여기서 붙인다. 글을 찾지 못한 부품이 하나라도 있으면 설치 파일을 만들지 않는다.
const items = gather([out, path.join(app, 'pdf'), path.join(app, 'browser'), path.join(app, 'fonts'), path.join(app, 'marked'), path.join(app, 'xterm'), path.join(app, 'hermes')], {
  'runtime/hermes/agent': `Hermes Agent 1.0.4 (${HERMES.slice(0, 8)})`, 'runtime/hermes': 'Python 3.14 (python-build-standalone)', 'runtime/docs': 'Python 3.13 (python-build-standalone)',
  'runtime/hwpx-school': `hwpx-school (${schoolCommit.slice(0, 8)})`, 'runtime/engine/names': '이름 찾기 모델 (hahoe-ko-pii-ner를 학교 글로 추가 학습, 낱말 통계와 명사 목록은 mecab-ko-dic 2.1.1, Yongwoon Lee·Yungho Yu, Apache-2.0)', 'runtime/engine/ocr': '글자 읽기 모델 PP-OCRv6 det, PP-OCRv5 korean rec (RapidOCR의 것을 빨리 돌도록 다시 적음)',
  marked: 'marked 18.4.4', xterm: 'xterm.js 6.0.0과 addon-fit 0.11.0', fonts: '글꼴 IBM Plex Sans KR', 'fonts/pretendard': '글꼴 Pretendard', 'fonts/hahmlet': '글꼴 Hahmlet', 'fonts/maruburi': '글꼴 MaruBuri', 'fonts/gowunbatang': '글꼴 Gowun Batang', 'fonts/notoserifkr': '글꼴 Noto Serif KR', 'fonts/songmyung': '글꼴 Song Myung', 'hermes/claude-subscription-directsdk-experimental': '헤르메스 확장 claude-subscription-directsdk'})
const bare = items.filter(item => !item.texts.length)
if (bare.length) throw Error(`라이선스 글을 찾지 못한 부품이 있어 묶음을 지웠습니다: ${bare.map(item => item.name).join(', ')}. 파이썬 부품이면 원래 배포한 곳의 글을 app/licenses/<이름>.txt에 두고 다시 만드세요.`)
fs.writeFileSync(path.join(out, 'NOTICES.txt'), write(items))

// 줄이면서 깨진 부품이 없는지, 줄이기 전과 뒤에 불러지는 부품의 이름을 견준다.
const LOAD = `import contextlib, importlib, os, pkgutil, sys
names = {m.name for m in pkgutil.iter_modules([p for p in sys.path if 'site' in os.path.basename(p)]) if not m.name.startswith('__')}
def ok(name):
    try: importlib.import_module(name); return True
    except BaseException: return False
with contextlib.redirect_stdout(sys.stderr): good = sorted(filter(ok, names))
sys.stdout.write(' '.join(good)); sys.stdout.flush(); os._exit(0)`
const loads = name => run(path.join(out, name, 'python.exe'), ['-X', 'utf8', '-B', '-c', LOAD], {cwd: temp, stdio: ['ignore', 'pipe', 'ignore'], env: {...process.env, HERMES_HOME: temp}}).split(' ')
// 고지를 모았으니 이제 파이썬 자리를 줄인다. 뺀 파이썬 소스는 소스 묶음에 둔다. 줄이는 파이썬은 담은 것과 판이 같고 자리는 다른, uv가 받아 둔 것이다.
for (const [name, version] of [['hermes', '3.14'], ['docs', '3.13'], ['school', '3.13'], ['hwpx', '3.13']]) {
  const home = path.join(out, name), before = loads(name)
  fs.cpSync(path.join(home, 'Lib', 'site-packages'), path.join(code, 'python', name), {recursive: true, filter: file => fs.statSync(file).isDirectory() || file.endsWith('.py')})
  run(managed(version), ['-I', '-X', 'utf8', path.join(app, 'slim.py'), home])
  const after = loads(name), lost = before.filter(part => !after.includes(part))
  console.log(`[bundle] ${name} 부품 ${before.length}개 가운데 ${after.length}개가 줄인 뒤에도 불러짐`)
  if (lost.length) throw Error(`${name}에서 줄인 뒤 불러지지 않는 부품이 있습니다: ${lost.join(', ')}. slim.py의 ZIP과 WHOLE을 보세요.`)
}
// 설치한 자리에는 쓸 수 없을 수 있어 .py로 두는 것(헤르메스와 우리 코드)은 미리 번역해 둔다.
for (const [name, ...folders] of [['hermes', 'hermes/agent'], ['docs', 'hwpx-school', 'engine']]) run(path.join(out, name, 'python.exe'), ['-X', 'utf8', '-m', 'compileall', '-q', '-j', '0', '--invalidation-mode', 'unchecked-hash', ...folders.map(folder => path.join(out, folder))], {stdio: 'ignore'})

run(path.join(out, 'hermes', 'python.exe'), ['-X', 'utf8', '-B', '-c', 'import acp_adapter.server, gateway.run, run_agent'], {env: {...process.env, HERMES_HOME: temp}}) // 줄인 부품으로 엔진이 켜지는지 본다
// 앱을 켤 때마다 문서 도구를 모두 켜서 목록을 묻지 않게, 목록을 받아 적어 둔다. 줄인 묶음에서 도구가 켜지는지도 여기서 드러난다. 목록이 달라지는 환경 변수는 SCHOOL_APP 하나다(work.cjs의 #servers).
const require = createRequire(import.meta.url), {Tools} = require('./tools.cjs'), {browser} = require('./browser.cjs')
const python3 = (name, home, file, env) => ({name, command: path.join(out, home, 'python.exe'), args: ['-X', 'utf8', path.join(out, 'engine', file)], env: Object.entries(env).map(([name, value]) => ({name, value}))})
const room = new Tools().room([python3('school-main', 'docs', 'main_tools.py', {}), python3('school-office', 'docs', 'office.py', {SCHOOL_APP: '1'}), python3('hwpx-school', 'school', 'school.py', {HWPX_SCHOOL_ROOT: path.join(out, 'hwpx-school')}),
  python3('hwpx-tools', 'hwpx', 'hwpx_tools.py', {}), browser(path.join(temp, 'browser'), temp, () => {}, () => {})], {cwd: temp, env: {...process.env, SCHOOL_WORK_DIR: temp, HWPX_NO_UPDATE_CHECK: '1', PYTHONDONTWRITEBYTECODE: '1'}, busy: () => false})
const lists = {}; for (const name of room.servers.keys()) lists[name] = await room.list(name)
await room.close()
if ([temp, out].some(place => JSON.stringify(lists).includes(JSON.stringify(place).slice(1, -1)))) throw Error('도구 목록에 빌드 PC의 자리가 들었습니다.')
fs.writeFileSync(path.join(out, 'tools.json'), JSON.stringify(lists))

// 설치 경로에서 resources까지 80자를 남기고, 압축에 넣는 두 트리를 모두 센다.
let runtimeFiles = 0, pdfFiles = 0, browserFiles = 0
for (const root of [out, path.join(all, 'app')]) {
  for (const file of fs.readdirSync(root, {recursive: true, withFileTypes: true})) {
    if (!file.isFile()) continue
    const relative = path.relative(all, path.join(file.parentPath, file.name))
    if (80 + relative.length > 250) throw Error(`Windows 설치 경로가 너무 깁니다(예상 ${80 + relative.length}자, 최대 250자). ${relative}`)
    if (root === out) runtimeFiles++
    else if (relative.startsWith(path.join('app', 'app', 'browser'))) browserFiles++
    else pdfFiles++
  }
}
// 설치할 때도 같은 목록으로 확인한다. PDF 부품은 폴더 안에 파일이 있어야 한다.
const checks = requiredFiles.map(relative => {
  const file = path.join(all, relative), info = fs.statSync(file, {throwIfNoEntry: false})
  const directory = relative.endsWith('/node_modules')
  if (directory ? !info?.isDirectory() || !fs.readdirSync(file).length : !info?.isFile() || !info.size) {
    throw Error(`필수 파일이나 폴더가 없거나 비어 있습니다. ${relative}`)
  }
  const win = relative.replaceAll('/', '\\') + (directory ? '\\*.*' : '')
  return `  IfFileExists "$INSTDIR\\resources\\${win}" 0 \${fail}`
})
fs.writeFileSync(path.join(all, '..', 'runtime.nsh'), [
  `!define RUNTIME_FILES ${runtimeFiles}`, `!define PDF_FILES ${pdfFiles}`, `!define BROWSER_FILES ${browserFiles}`,
  '!macro CheckRuntimeFiles fail', ...checks, '!macroend', ''
].join('\n'))

// 같은 판의 소스 묶음. 아테나와 hwpx-school은 설치 파일에 넣은 커밋 그대로 넣는다.
// 순수 파이썬 부품의 소스는 앞에서 python/에 넣었다. 컴파일한 파일이 든 부품과 GPL 계열 부품, 파이썬 본체는 원본 소스를 받아 넣는다.
// 개발하며 쓴 작업 글과, 다른 저장소(ai-privacy-mask)에서 따로 공개하는 rpp-public·aegis/package는 뺀다.
const inside = ['보관', 'design', '.agents', '.impeccable', '.specify', 'AGENTS.md', '할일.md', 'rpp-public', 'aegis/package',
  ...['0.2-구현-보고', '0.2-설계', '0.3-설계', '구현-보고', '구현-설계', '공개-소개글', '합격표'].map(name => `aegis/${name}.md`)]
take(repo, repoCommit, path.join(code, 'athena'), inside)
take(school, schoolCommit, path.join(code, 'hwpx-school'), [])
fs.mkdirSync(path.join(code, 'sources'))
const download = async url => { const r = await fetch(url); if (!r.ok) throw Error(`${url}을 받지 못해 묶음을 지웠습니다. 소스를 줄 수 없는 부품으로는 설치 파일을 만들지 않습니다.`); return Buffer.from(await r.arrayBuffer()) }
const keep = (name, body) => fs.writeFileSync(path.join(code, 'sources', name), body)
for (const item of items.filter(item => item.kind === 'py' && (item.compiled || /GPL|General Public/i.test(item.license)))) {
  const {info, urls} = JSON.parse(await download(`https://pypi.org/pypi/${item.name}/${item.version}/json`)), sdist = urls.find(file => file.packagetype === 'sdist')
  if (sdist) {
    const body = await download(sdist.url)
    if (crypto.createHash('sha256').update(body).digest('hex') !== sdist.digests.sha256) throw Error(`${item.name} ${item.version}의 원본 소스가 PyPI에 적힌 것과 달라 묶음을 지웠습니다.`)
    keep(sdist.filename, body)
  } else { // PyPI에 원본 소스가 없으면(onnxruntime, pywin32) 꾸러미가 적어 둔 GitHub 저장소의 같은 판 태그를 받는다. 태그는 v1.0, 1.0, b311(pywin32) 꼴을 본다
    const [, owner, name] = [...Object.values(info.project_urls || {}), info.home_page].map(url => String(url).match(/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/#?]|$)/)).find(Boolean) || []
    const tag = owner && (await Promise.all(['v', '', 'b'].map(head => head + item.version).map(async tag => (await fetch(`https://github.com/${owner}/${name}/archive/refs/tags/${tag}.tar.gz`, {method: 'HEAD'})).ok && tag))).find(Boolean)
    if (!tag) throw Error(`${item.name} ${item.version}의 원본 소스를 PyPI에도 GitHub 태그에도 찾지 못해 묶음을 지웠습니다. 받을 곳을 찾아 bundle.mjs에 적으세요.`)
    keep(`${item.name}-${item.version}-github.tar.gz`, await download(`https://github.com/${owner}/${name}/archive/refs/tags/${tag}.tar.gz`))
  }
  // PyMuPDF의 원본 소스에는 MuPDF가 들어 있지 않다. 같은 판 번호의 MuPDF 소스를 만든 곳에서 받는다. 판 번호가 다르게 나오면 여기서 멈추니 setup.py의 MuPDF 판을 보고 고친다.
  if (item.name.toLowerCase() === 'pymupdf') keep(`mupdf-${item.version}-source.tar.gz`, await download(`https://mupdf.com/downloads/archive/mupdf-${item.version}-source.tar.gz`))
}
for (const name of ['hermes', 'docs']) { // 파이썬 본체
  const v = run(path.join(out, name, 'python.exe'), ['-c', 'import platform; print(platform.python_version())']).trim()
  if (!fs.existsSync(path.join(code, 'sources', `Python-${v}.tgz`))) keep(`Python-${v}.tgz`, await download(`https://www.python.org/ftp/python/${v}/Python-${v}.tgz`))
}
keep('node-pty.tgz', await download(JSON.parse(fs.readFileSync(path.join(app, 'term', 'package-lock.json'), 'utf8')).packages['node_modules/node-pty'].resolved)) // 터미널 부품. 꾸러미에 C++ 소스가 들어 있다
fs.copyFileSync(path.join(out, 'NOTICES.txt'), path.join(code, 'NOTICES.txt'))
fs.writeFileSync(path.join(code, '소스 안내.txt'), [`아테나 ${version} 소스 묶음`, '',
  '아테나는 GNU Affero General Public License 3.0 또는 그 뒤의 판(AGPL-3.0-or-later)으로 배포합니다. 전문은 athena/LICENSE.txt에 있습니다.',
  '이 묶음은 같은 판 설치 파일을 만든 소스입니다.', '',
  `athena/        아테나 ${beta ? '베타판' : '정식판'} (커밋 ${repoCommit})`, `hwpx-school/   학교 문서 엔진 (커밋 ${schoolCommit})`,
  'requirements/  설치 파일에 담은 파이썬 부품과 판. 모두 PyPI에서 받습니다. 설치 파일에는 번역한 파일(.pyc)만 있습니다.',
  'python/        그 부품들의 파이썬 소스', '               PDF 읽기 부품과 브라우저 부품의 판은 athena/app/pdf/package-lock.json과 athena/app/browser/package-lock.json에 있고 npm에서 받습니다.',
  'sources/       컴파일한 파일이 든 부품과 GPL 계열 부품의 원본 소스(PyPI, 없으면 GitHub의 같은 판 태그), MuPDF와 파이썬 본체, 터미널 부품 node-pty의 소스', 'NOTICES.txt    담긴 공개 프로그램의 라이선스 글', '',
  'msvcp140.dll과 msvcp140_1.dll은 빌드 PC의 %SystemRoot%\\System32에서 복사한 Microsoft Visual C++ 런타임입니다.',
  'Microsoft 재배포 조건은 https://learn.microsoft.com/cpp/windows/redistributing-visual-cpp-files 에서 확인하세요.',
  `uv 실행 파일은 빌드 PC의 ${run('uv', ['--version']).trim()}입니다. 소스와 배포판은 https://github.com/astral-sh/uv/releases 에 있습니다.`, '',
  '다음 내장 라이브러리와 Electron의 소스는 별도로 받습니다. requirements/와 NOTICES.txt에서 부품의 판과 고지를 확인하세요.',
  'pypdfium2가 쓰는 PDFium은 https://pdfium.googlesource.com/pdfium/ 에서 받습니다. 설치본 pypdfium2_raw/version.json에서 빌드 번호를 확인하세요.',
  'Shapely에 포함된 GEOS의 판은 shapely.geos_version_string으로 확인합니다. 원본 소스는 https://libgeos.org/usage/download/ 에 있습니다.',
  'LGPL 적용 부품은 설치본과 같은 판의 소스와 빌드 설정을 확인하세요. OpenCV의 FFmpeg는 담지 않습니다.',
  `Electron ${JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8')).devDependencies.electron}의 소스는 https://github.com/electron/electron 의 같은 판 태그에 있습니다.`, '',
  `헤르메스 에이전트는 https://github.com/NousResearch/hermes-agent 의 커밋 ${HERMES}(MIT)를 고치지 않고 씁니다.`,
  '설치 파일을 만드는 법은 athena/README.md의 "설치 파일 만들기"에 있습니다. 이 묶음에는 Git 기록이 없으므로, 먼저 athena와 hwpx-school 폴더에서 각각',
  'git init, git add -A, git commit 을 한 번 하고, HWPX_SCHOOL_ROOT를 hwpx-school 폴더로 정한 뒤 만듭니다.', ''].join('\r\n'))
const zip = path.join(path.dirname(require.resolve('electron-winstaller/package.json')), 'vendor', '7z.exe')
fs.rmSync(zipped + '.new', {force: true}) // 7z는 있는 압축 파일에 더한다
run(zip, ['a', '-tzip', '-bd', zipped + '.new', '.'], {cwd: code, stdio: 'ignore'}) // 설치 파일을 주는 곳에 함께 둔다
fs.renameSync(zipped + '.new', zipped)
run(zip, ['a', '-t7z', '-mx=9', '-mf=BCJ', '-bd', packed, '.'], {cwd: all, stdio: 'ignore'}) // 설치 파일이 쓰는 것은 소스 묶음이 생긴 뒤에 만든다. mx=9가 고르는 BCJ2는 설치할 때 푸는 쪽(Nsis7z)이 못 푸는 판이 있다
fs.rmSync(temp, {recursive: true, force: true})
if (commit(repo) !== repoCommit || commit(school) !== schoolCommit) throw Error('묶음을 만드는 중에 소스 커밋이 바뀌었습니다.')
const sourceSha256 = sha256(zipped), runtimeSha256 = sha256(packed)
fs.writeFileSync(manifest, JSON.stringify({version, repoCommit, schoolCommit, beta, runtimeFiles, requiredFiles, versionConflicts, sourceSha256, runtimeSha256}, null, 2) + '\n')
