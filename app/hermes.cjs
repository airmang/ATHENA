// 앱만 쓰는 헤르메스의 자리. 설정, 거르는 확장, 배운 기억과 스킬을 다룬다. 대화는 line.cjs가 한다.
const {spawn} = require('node:child_process')
const {createHash, randomBytes, randomUUID} = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {ALLOWED, NEVER} = require('./line.cjs')
const {Shell, homeward} = require('./shell.cjs')
const {claude} = require('./ais.cjs')
const {settle, ENGINE, PYTHON, SCHOOL, WorkError, hashOf, hash, keep, load, document, BUNDLED} = require('./document.cjs')

const UV = BUNDLED ? path.join(path.dirname(PYTHON), '..', 'box', 'uv') : process.env.SCHOOL_BOX_UV // 보호를 끈 일의 명령에서 파이썬을 부르는 도구. 교사가 깐 것이 먼저다

// 도구 목록은 line.cjs에 있다. 지난 대화 찾기는 뺐다. 가명이 일마다 달라서, 다른 일의 "[학생1]"이 이 일의 다른 학생으로 되돌아갈 수 있다.
// 기억과 스킬은 저장 직전에 확장(hermes/school-guard)이 검사하고, 앱이 AI를 부르기 전과 후에 새로 저장된 것을 한 번 더 검사한다(vet).
// 학교 규칙도 같다. 확장이 저장을 막고 넘겨주지만, 어느 길로든 교사가 누르지 않은 규칙이 기억에 적혀 있으면 앱이 빼고 묻는다.
const RULE = /\[\s*학교\s*규칙\s*\]/ // 글 어디에 있든 본다. 취향 뒤에 규칙을 붙여 한 항목으로 적을 수 있다
const GUARD = path.join(__dirname, 'hermes', 'school-guard'), CLAUDE = path.join(__dirname, 'hermes', 'claude-subscription-directsdk-experimental')
const ASK = path.join(__dirname, 'hermes', 'athena-ais.py') // 헤르메스에 연결할 수 있는 AI와 그 모델을 묻는 글
const SEEK = path.join(__dirname, 'hermes', 'athena-skills.py') // 헤르메스의 스킬 찾기에 묻는 글
const SPENT = path.join(__dirname, 'hermes', 'athena-usage.py') // 헤르메스가 적어 둔 쓴 양을 읽는 글
const PLUGINS = path.join(__dirname, 'hermes', 'athena-plugins.py') // 플러그인을 찾고 살피는 글. 플러그인을 바꾸는 설정 서버도 이것으로 켠다
// 앱의 확장과 이름이 같거나 그 이름을 품은 플러그인은 다루지 않는다. 헤르메스는 이름의 -와 _를, 윈도는 큰 글자와 끝의 점을 가리지 않아 글자와 숫자만 견준다
const bare = name => String(name).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), ours = name => [GUARD, CLAUDE].some(own => bare(name).includes(bare(path.basename(own, '-experimental')))) // 헤르메스 마켓에는 -experimental 없이 올라 있다
// 스킬과 MCP 연결만 든 묶음(Agent Plugins)인지. 맨 위에 엔진이 부르는 것이 하나라도 있으면 코드가 든 플러그인으로 본다
const portable = files => files.includes('plugin.json') && !files.some(name => /^(plugin\.ya?ml|__init__\.py.*|pyproject\.toml|dashboard)$/i.test(name))
// 플러그인이 이 PC에서 프로그램을 돌리는지. code는 엔진 안의 코드, program은 묶음의 MCP 연결이 켜는 프로그램이고, 스킬과 인터넷 주소의 연결뿐이면 비어 있다. 알림은 모두 이것으로 정한다. mcp는 mcp.json의 글이고, 읽지 못하면 돌린다고 본다
const running = (files, mcp) => {
  if (!portable(files)) return 'code'
  try { return mcp && Object.values(JSON.parse(mcp.replace(/^\uFEFF/, '')).mcpServers).some(server => server.command) ? 'program' : '' } catch { return 'program' }
}
// 플러그인을 바꾸다 헤르메스가 거절한 까닭을 교사가 알 말로 옮긴다
const refused = why => {
  const needs = why.match(/ATHENA_NEEDS ([^\n]+)/)?.[1]
  return new WorkError(/since you reviewed|review changed/.test(why) ? '살펴보신 뒤에 새 버전이 나와 설치하지 않았습니다. 다시 살펴보고 설치해 주세요.'
    : needs ? `이 플러그인에 필요한 파이썬 부품(${needs})이 아테나의 엔진에 없고 더할 수도 없어 켤 수 없습니다.` : /[가-힣]/.test(why) ? why : `플러그인을 바꾸지 못했습니다.\n\n아테나의 엔진이 알린 까닭: ${why}`)
}
const ROLE = /^role-[a-z0-9][a-z0-9-]{0,30}$/, ROLES = {data: ['자료', '자료를 찾고 읽기'], docs: ['문서', '문서를 만들고 고치기'], review: ['검토', '문서와 숫자를 검사하기']} // 담당 스킬의 이름과 기본 담당 셋
// 담당의 설명 한 줄에서 [표시와 부를 때 쓰는 이름, 하는 일, 화면에 보일 이름]을 읽는다. 표시에서는 "담당"을 뺀다.
// 설명은 "통계 담당 - 하는 일"이나 "수학 도우미 - 하는 일" 꼴이다. 담당은 쌍점으로 적은 것도 읽는다(따옴표 없는 쌍점은 머리말을 깨뜨려 안내는 줄표로 한다).
const roleOf = about => {
  const m = about.match(/^\s*([^:：\[\]]{1,12}?)\s+[–—-]\s+(.*)$/) || about.match(/^\s*([^\s:：\[\]]{1,8}\s*담당)(?=[\s:：–—-]|$)\s*[:：–—-]?\s*(.*)$/)
  if (!m) return ['', about]
  const label = m[1].replace(/\s*담당$/, '')
  return [label, m[2], label === m[1] ? label : `${label} 담당`]
}
// 교사가 화면에서 정한 에이전트의 글. 머리말이 있는 스킬의 본문 하나이고, 이 꼴이 아닌 글(대화로 만들었거나 받은 것)은 통째로 일하는 방법으로 본다.
const PLAIN = '맡은 일을 앱의 안내대로 한다.', USES = '맡은 일에 맞으면 먼저 읽고 따른다.' // 정한 것이 없을 때의 본문과 쓰는 스킬 앞의 한 줄
const composed = ({tone, how, uses}) => [tone && `## 말투\n${tone}`, how && `## 일하는 방법\n${how}`, uses.length && `## 쓰는 스킬\n${USES}\n${uses.map(name => `- ${name}`).join('\n')}`].filter(Boolean).join('\n\n') || PLAIN
function partsOf(body) {
  if (!body || body === PLAIN) return {tone: '', how: '', uses: []}
  body = body.replace(/^(## (?:말투|일하는 방법))\n+/gm, '$1\n')
  const m = body.match(/^(?:## 말투\n([^]*?)(?:\n\n(?=## )|$))?(?:## 일하는 방법\n([^]*?)(?:\n\n(?=## 쓰는 스킬\n)|$))?(?:## 쓰는 스킬\n[^\n]*\n([^]*))?$/)
  const kept = m && {tone: m[1] || '', how: m[2] || '', uses: (m[3] || '').split('\n').filter(Boolean).map(line => line.replace(/^- /, ''))}
  return kept && composed(kept) === body ? kept : {tone: '', how: body, uses: []}
}
const PROGRAMS = {'.py': 'python', '.js': 'node', '.mjs': 'node', '.cjs': 'node'} // 격리 자리에서 돌릴 수 있는 스크립트
const LISTS = {python: 'requirements.txt', node: 'package.json'} // 그 스크립트에 필요한 부품의 목록
const SOUGHT = '스킬 찾기' // 공개된 스킬을 찾고 받을 때 쓰는 자리
const HISTORY = 300 // 기억이 바뀐 내역을 이만큼 남긴다

// Claude의 남은 사용량을 묻는 글. 확장이 /usage에서 하는 대로 Claude Code에 묻고(AI를 부르지 않는다), 한도마다 쓴 비율과 다시 차는 때를 JSON 한 줄로 적는다.
// 앱도 확장도 로그인 표를 읽지 않는다. ChatGPT는 따로 띄운 프로그램으로 물으면 만료가 가까운 로그인 표를 새로 받을 수 있어, 열려 있는 대화 줄로 엔진에 묻는다(work.cjs usage).
const USAGE = `
import importlib, json, sys
sys.path.insert(0, sys.argv[1])
plugin = importlib.import_module('claude-subscription-directsdk-experimental')
limits, _ = plugin._directsdk_setup.fetch_usage()
windows = plugin.usage_windows(limits)[0] if limits is not None else []
print(json.dumps([{'label': w.label, 'used': w.used_percent, 'reset': w.reset_at.isoformat() if w.reset_at else None} for w in windows]))
`

// 지운 대화의 답 글을 마저 지우는 글. `sessions delete`는 답 글을 다시 보내기용으로 남기고, 헤르메스의 정리(sessions prune)는 이레가 지난 것만 치운다.
// 그 정리가 쓰는 함수를 기한 없이 부른다. 헤르메스가 여는 대로 열고 그 쓰기 잠금 안에서 지워, 엔진이 켜져 있어도 `sessions delete`와 똑같이 안전하다. 지운 대화라는 표시는 남아 번호가 되살아나지 않는다.
const ERASE = `
import json, pathlib, shutil, sqlite3, sys
from persistence_assembly import open_persistence, profile_scope
from persistence.sqlite.housekeeping._retirement import prune_retired_tombstones
with open_persistence(profile_scope(home=pathlib.Path(sys.argv[1])), eager=True) as store:
    def forget(conn):
        prune_retired_tombstones(conn, 0)
        conn.execute("DELETE FROM resumable_subagents WHERE state NOT IN ('running', 'claimed') AND json_extract(record_json, '$.session_id') NOT IN (SELECT id FROM sessions)")
    store.sessions._store.holder()._execute_write(forget)
# 넣은 사진, 담당에게 맡긴 말, 긴 명령 결과는 대화 밖의 파일로도 남는다. 남은 대화 어디에도 적히지 않은 것을 지운다.
# 지금 하는 일이 만든 것은 아직 대화에 적히지 않았을 수 있어, 그 일이 시작한 때(argv[2])보다 새 것은 다음에 지울 때 본다.
home, before = pathlib.Path(sys.argv[1]), float(sys.argv[2])
def drop(file):
    try:
        shutil.rmtree(file) if file.is_dir() else file.unlink(missing_ok=True)
    except OSError:  # 다른 프로그램이 연 파일. 나머지를 지우고 끝에 알린다
        left.append(file)
left = []
files = [f for d in ('images', 'documents', 'audio', 'delegation', 'delegation/live', 'terminal-output') if (home / 'cache' / d).is_dir() for f in (home / 'cache' / d).iterdir() if f.name not in ('live', 'native-inputs') and f.stat().st_mtime < before]
if files:
    conn = sqlite3.connect((home / 'state.db').as_uri() + '?mode=ro', uri=True)
    told = [c[1] for c in conn.execute('PRAGMA table_info(messages)') if c[1] in ('content', 'tool_calls', 'api_content', 'display_metadata')]
    # 남은 대화를 한 번만 읽으며 거기 적힌 파일을 뺀다. 파일마다 다시 읽으면 오래 쓴 PC에서 1분이 넘는다
    names = {f.name for f in files}
    heads = {name[:4] for name in names}
    for row in conn.execute(f"SELECT {', '.join(told)} FROM messages"):
        for text in row:
            if isinstance(text, str) and any(head in text for head in heads):
                names -= {name for name in names if name in text}
    for f in files:
        if f.name in names:
            drop(f)
# 뒤에서 돌린 명령의 결과에는 맡긴 대화의 번호가 적혀 있다
ran = [*(home / 'logs' / 'process-results').glob('proc_*.json')]
if ran:
    conn = sqlite3.connect((home / 'state.db').as_uri() + '?mode=ro', uri=True)
    alive = {row[0] for row in conn.execute('SELECT id FROM sessions')}
    for f in ran:
        if f.stat().st_mtime < before and json.loads(f.read_text(encoding='utf-8')).get('parent_session_id') not in alive:
            drop(f)
# 앱이 대화에 덧붙인 긴 글을 전에는 엔진이 대화마다 파일로 뺐다(hooks.output_spill)
aside = [*(home / 'hook_outputs').glob('*')]
if aside:
    conn = sqlite3.connect((home / 'state.db').as_uri() + '?mode=ro', uri=True)
    alive = {row[0] for row in conn.execute('SELECT id FROM sessions')}
    for f in aside:
        if f.name not in alive and f.stat().st_mtime < before:
            drop(f)
# 엔진의 기록에는 도구의 오류 글째 이름이 들 수 있고 어느 일의 것인지 모른다. 앱은 쓰지 않으므로 비운다. 엔진이 잡고 있어 지우지는 못한다
for f in (home / 'logs').glob('*.log*'):
    try:
        with open(f, 'r+b') as log:
            log.truncate(0)
    except FileNotFoundError:  # 그새 엔진이 묵은 기록을 치웠다
        pass
    except OSError:
        left.append(f)
sys.exit(bool(left))
`

// 헤르메스가 거절한 까닭은 영어다. 첫 줄은 할 일을 쉬운 말로 적고, 받은 글은 다음 줄에 두어 화면이 접어 보인다.
const denied = why => new WorkError('주소나 API 키, 로그인을 확인하고 다시 해 주세요.' + (typeof why === 'string' ? `\n${why}` : ''))
const SOUL = path.join(__dirname, 'hermes', 'SOUL.md') // 앱이 넣는 아테나의 SOUL
const HEAD = /^---\n[^]*?\n---\n/ // SKILL.md의 머리말
const ABOUT = /^description:(.*\n(?:(?![\w-]+:|---\n).*\n)*)/m // 머리말의 설명. 여러 줄이면 다음 항목 앞까지
const aboutOf = text => (text.match(HEAD)?.[0].match(ABOUT)?.[1] || '').trim().replace(/^[>|][-+\d]*\s*\n/, '').replace(/\s+/g, ' ').trim().replace(/^["']?(.+?)["']?$/, '$1')
const WAKE = 'import os, hermes_bootstrap\nfrom hermes_cli.gateway_runtime import ensure_gateway_runtime\nfrom hermes_cli.gateway_runtime_attach import scrub_client_launch_env\nscrub_client_launch_env()\nensure_gateway_runtime(os.environ["HERMES_HOME"], timeout=120, idle_exit=True)'
class Hermes {
  // data: 앱의 자료 폴더. deskRoot: AI가 쓰는 폴더. undone: 검사에서 걸려 배운 것을 되돌렸을 때 부른다. held: 교사가 누르지 않았는데 적혀 있어 뺀 학교 규칙을 넘긴다. off: 가릴 말이 있어 끈 스킬의 이름을 넘긴다.
  constructor({data, deskRoot, guard, undone, held = () => {}, off = () => {}, hidden = () => [], lost = []}) { Object.assign(this, {data, deskRoot, guard, undone, held, off, hidden, lost, revoked: new Map(), fetched: new Map(), shell: new Shell(path.join(data, 'shell'))}) }
  // 헤르메스는 홈 폴더 자리를 AI에게 알려 준다. 윈도 사용자 이름이 나가지 않게 다른 자리를 준다.
  // 문서 도구는 AI가 아니라 이 PC에서 도는 것이라 진짜 홈을 쓴다.
  // 헤르메스를 부르기 전에 늘 지나는 곳이라 SOUL도 여기서 넣는다. 헤르메스가 먼저 켜지면 자기 기본 글을 넣어 버린다
  env() {
    const home = path.join(this.deskRoot, 'home'); this.soul()
    try { homeward(home) } catch (error) { console.error(error) } // 못 적으면 명령이 앱의 빈 홈에서 돈다
    const all = claude.env(), at = Object.keys(all).find(name => /^path$/i.test(name)) || 'PATH' // 윈도에서는 이름이 Path다. 하나만 두어야 한다
    // 플러그인은 git으로 받는다. 교사의 PC에 없으면 앱이 받아 둔 것을 쓴다
    const more = [UV, this.shell.own && path.join(this.shell.home, 'cmd')].filter(Boolean)
    // HERMES_DISABLE_LAZY_INSTALLS: 이것이 없으면 헤르메스가 설정 서버를 켤 때 묻지 않고 기본 플러그인 여럿을 받아 켜고, 앱이 쓰는 대화 기능이 빠진 새 엔진 환경을 만든다
    return {...all, ...(more.length && {[at]: [all[at], ...more].join(path.delimiter)}), HERMES_DISABLE_LAZY_INSTALLS: '1', USERPROFILE: home, HOME: home, HERMES_HOME: this.home(), ...(this.shell.own && {HERMES_GIT_BASH_PATH: this.shell.bash})}
  }
  patience = 60 // 엔진이 꺼지기를 기다리는 시간(초). 헤르메스는 하던 일을 30초까지 기다렸다 끈다
  stop(command) {
    const [program, ...before] = [].concat(command)
    this.waker?.kill() // 켜기를 기다리던 것은 그만둔다. 켜지던 엔진은 아래 명령이 끈다
    // --yes가 없으면 헤르메스는 하던 말이 남아 있을 때 끄지 않고 끝낸다. 그러면 새 로그인과 확장이 듣지 않는다.
    // 다 끈 뒤에는 다시 켤 수 있다. 예약한 일이 있으면 대화가 없어도 엔진이 켜져 있어야 한다
    return new Promise(resolve => spawn(program, [...before, 'gateway', 'stop', '--yes'], {env: this.env(), windowsHide: true, stdio: 'ignore', timeout: this.patience * 1000}).on('close', resolve).on('error', resolve)).then(() => { this.waking = null })
  }
  // 엔진(게이트웨이)을 미리 켠다. 헤르메스가 첫 대화를 열 때 스스로 켜는 것과 같은 명령이고, 이미 켜져 있으면 바로 끝난다.
  // 켜는 데 오래 걸리므로 앱이 뜨자마자 시작해 기억 검사와 겹친다. 끝나면(되든 안 되든) 풀리고, 안 됐으면 첫 대화가 평소대로 켠다.
  // 명령(hermes gateway attach --start)은 쓰지 않을 하위 명령까지 모두 읽느라 엔진을 1초쯤 늦게 띄운다. 파이썬으로 부를 수 있으면 그 명령이 부르는 함수만 바로 부른다.
  wake(command) {
    const [program, ...before] = [].concat(command), direct = before.at(-1) === 'hermes_cli.main' && before.at(-2) === '-m'
    return this.waking ??= new Promise(resolve => { this.waker = spawn(program, direct ? [...before.slice(0, -2), '-c', WAKE] : [...before, 'gateway', 'attach', '--start', '--timeout', '120'], {env: this.env(), windowsHide: true, stdio: 'ignore', timeout: 150000}).on('close', resolve).on('error', resolve) })
  }
  // 엔진의 예약 명령(hermes cron ...)을 돌리고 적힌 글을 준다. 예약한 일(schedule.cjs)이 쓴다.
  cron(command, args) {
    const [program, ...before] = [].concat(command)
    return new Promise((resolve, reject) => {
      const child = spawn(program, [...before, 'cron', ...args], {env: {...this.env(), PYTHONIOENCODING: 'utf-8', NO_COLOR: '1'}, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], timeout: 60000})
      let said = ''
      child.stdout.setEncoding('utf8').on('data', text => { said += text })
      child.on('error', reject).on('close', code => code === 0 ? resolve(said) : reject(new Error(`hermes cron ${args[0]}: ${code}`)))
    })
  }
  // 앱이 꺼진 뒤 헤르메스가 10분쯤 더 떠 있으면 새 판을 설치할 때 파일을 잡고 있다. 앱은 기다리지 않고 꺼진다.
  leave(command) {
    const [program, ...before] = [].concat(command)
    this.waker?.kill()
    spawn(program, [...before, 'gateway', 'stop', '--yes'], {env: this.env(), windowsHide: true, stdio: 'ignore', detached: true}).on('error', () => {}).unref()
  }
  // 앱만 쓰는 헤르메스 집. 교사가 따로 쓰는 헤르메스와 엔진, 기억, 로그인이 섞이지 않는다.
  // 헤르메스가 이 자리를 AI에게 알려 주므로 윈도 사용자 이름이 없는 곳에 둔다. 바로가기로 이으면 원래 자리가 나간다.
  home(...rest) { return path.join(process.env.SCHOOL_ENGINE_HOME || path.join(this.deskRoot, 'engine'), ...rest) }
  // ChatGPT 로그인. 비밀번호는 브라우저의 OpenAI 화면에만 넣고, 받은 표는 헤르메스가 이 자리에 둔다.
  // 파일이 없으면 로그인이 없는 것이다. 있는데 읽지 못하면(헤르메스가 쓰는 중이거나 잠깐 잠김) 오류다.
  #seen = new Map()
  #load(...rest) {
    const file = this.home(...rest, 'auth.json')
    try { const read = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; this.#seen.set(file, read); return read } catch (error) {
      if (error.code !== 'ENOENT') throw error
      this.#seen.delete(file); return {}
    }
  }
  // 화면에 보일 연결 상태는 읽지 못했다고 끊긴 것으로 보지 않고 마지막으로 읽은 것을 쓴다.
  #accounts(...rest) { try { return this.#load(...rest) } catch { return this.#seen.get(this.home(...rest, 'auth.json')) || {} } }
  // 계정을 빼고 바꿀 때는 지금 파일에 든 계정 수를 쓴다. 잠깐 기다려도 읽지 못하면 null이고, 그때는 됐다고 하지 않는다.
  async #count() {
    for (let n = 0; n < 5; n++) { try { return this.#load().credential_pool?.['openai-codex']?.length || 0 } catch { await new Promise(resolve => setTimeout(resolve, 200)) } }
    return null
  }
  // 개발할 때 쓰는 헤르메스 프로필(profiles/이름)은 로그인을 두 단계 위에서 물려받기도 한다.
  #places(read = this.#accounts) {
    const places = [read.call(this)]
    if (path.basename(this.home('..')) === 'profiles') places.push(read.call(this, '..', '..'))
    return places
  }
  #hasChatGPT({providers, credential_pool: pool}) { return pool?.['openai-codex']?.length || providers?.['openai-codex'] }
  connected() { return this.#places().some(this.#hasChatGPT) }
  // 일을 멈추려면 로그인할 수 있는 모든 자리에서 계정이 없다고 확인해야 한다.
  confirmedMissing() {
    try { return !this.#places(this.#load).some(this.#hasChatGPT) } catch { return false }
  }
  // 헤르메스가 쓸 수 없다고 적어 둔 로그인뿐이면 그 까닭. 이때는 AI를 부르지도 않아 확장이 까닭을 적지 못한다.
  spent(provider = 'openai-codex') {
    const all = this.#places().map(p => p.credential_pool?.[provider] || []).find(list => list.length) || []
    if (!all.length || all.some(a => !['exhausted', 'dead'].includes(a.last_status))) return null
    if (all.some(a => [402, 429].includes(a.last_error_code))) return 'usage'
    return all.some(a => a.last_status === 'exhausted' && a.last_error_code >= 500) ? 'busy' : 'login'
  }
  // 헤르메스가 적어 둔, 사용량이 다시 생기는 때(밀리초). AI 회사가 알려 준 때만 있고 모르면 0이다. 계정이 여럿이면 가장 먼저 풀리는 것이다.
  resets(provider = 'openai-codex') {
    const all = this.#places().flatMap(p => p.credential_pool?.[provider] || []).filter(a => a.last_status === 'exhausted').map(a => typeof a.last_error_reset_at === 'number' ? a.last_error_reset_at * 1000 : Date.parse(a.last_error_reset_at)).filter(at => at > Date.now())
    return all.length ? Math.min(...all) : 0
  }
  // open: 로그인 주소를 브라우저에서 연다. 결과는 done, busy(로그인이 돌아올 자리를 다른 프로그램이 씀), late(5분이 지남), failed 가운데 하나다.
  async connect(command, open) {
    this.cancel(); this.guarded()
    const auth = (args, hear) => this.#auth(command, args, hear)
    let busy = false, opened = false
    const from = Date.now()
    const done = await auth(['add', 'openai-codex', '--type', 'oauth', '--browser', '--no-browser', '--priority', '0'], (said, child) => {
      // 자리를 못 잡으면 헤르메스는 번호를 옮겨 적는 방식으로 넘어간다. 그 안내는 영어뿐이라 쓰지 않는다.
      if (/already in use/.test(said)) { busy = true; child.kill() }
      const address = !opened && said.match(/https:\/\/auth\.openai\.com\/oauth\/authorize\S+(?=\s)/)
      if (address) { opened = true; open(address[0]) }
    })
    // 계정을 바꾸면 전 계정은 뺀다. 남겨 두면 새 계정의 사용량이 찼을 때 헤르메스가 말없이 전 계정을 쓴다.
    const had = done ? await this.#count() : 0
    if (had === null) return 'failed' // 전 계정이 남았는지 알 수 없다. 다시 연결하면 그때 뺀다
    for (let n = had; n > 1; n--) await auth(['remove', 'openai-codex', '2'])
    return done && this.connected() ? 'done' : busy ? 'busy' : Date.now() - from > 295000 ? 'late' : 'failed'
  }
  // 헤르메스의 명령(hermes auth ...)을 돌린다. hear가 있으면 적히는 글을 넘기고, 그 명령은 취소할 수 있다(로그인). 됐으면 참.
  #auth(command, args, hear) {
    const [program, ...before] = [].concat(command)
    return new Promise(resolve => {
      const child = spawn(program, [...before, 'auth', ...args], {env: {...this.env(), PYTHONUNBUFFERED: '1', PYTHONIOENCODING: 'utf-8', NO_COLOR: '1'}, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore']})
      if (hear) this.joining = child // 로그인만 취소할 수 있다. 전 계정을 빼는 일은 끝까지 한다.
      let said = ''
      child.stdout.setEncoding('utf8').on('data', text => hear?.(said += text, child))
      child.on('error', () => resolve(false)).on('close', code => resolve(code === 0))
    })
  }
  cancel() { this.joining?.kill(); this.serving?.kill() }
  // 헤르메스에 묻는 글(hermes/athena-ais.py, athena-skills.py)을 돌리고 적힌 것을 준다. 앱에 묶어 넣은 헤르메스의 파이썬으로만 묻고, 따로 깐 헤르메스(개발용)이거나 안 되면 null이다.
  #ask(command, args, {script = ASK, home = this.home(), timeout = 60000} = {}) {
    const [program, ...before] = [].concat(command)
    if (!before.includes('hermes_cli.main')) return Promise.resolve(null)
    return new Promise(resolve => {
      const child = spawn(program, ['-X', 'utf8', '-c', fs.readFileSync(script, 'utf8'), ...args], {env: {...this.env(), HERMES_HOME: home, PYTHONIOENCODING: 'utf-8'}, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], timeout})
      let said = ''
      child.stdout.setEncoding('utf8').on('data', text => { said += text })
      child.on('error', () => resolve(null)).on('close', code => resolve(code === 0 ? said.trim().split('\n').at(-1) : null))
    })
  }
  // 헤르메스가 연결할 수 있다고 하는 AI 모두. [{id, name, kind(login 로그인, key API 키, address 직접 넣는 주소), on, model(헤르메스가 고르는 기본 모델), address, ask(주소를 묻는지: need, may)}]
  // 명단과 이름, 모델은 헤르메스가 주는 그대로다. ChatGPT와 Claude 구독은 앱이 따로 다뤄 여기에 없다. 알 수 없으면 null이다.
  async others(command) { try { return JSON.parse(await this.#ask(command, ['list'])) } catch { return null } }
  async models(command, id) { try { return JSON.parse(await this.#ask(command, ['models', id])).filter(m => typeof m === 'string') } catch { return [] } }
  // 헤르메스의 설정 기능(hermes serve)을 잠깐 켜서 쓴다. 헤르메스 데스크톱이 연결, 키, 로그인을 맡기는 바로 그 서버다. 화면은 없고 이 PC 안에서만 듣고 암호 없이는 받지 않는다(같은 윈도 사용자의 헤르메스 프로그램은 붙을 수 있어, 쓰는 동안만 켠다).
  // 로그인 주고받기, 키와 주소 넣고 지우기, 계정 빼기는 AI마다 다른데 그것을 헤르메스가 한다. 앱은 다시 짜지 않는다. ask(method, path, body)는 답을 주고, 헤르메스가 거절하면 그 까닭을 든 WorkError를 던진다.
  async #served(command, run, held = false, script) {
    const [program, ...rest] = [].concat(command), before = script ? ['-X', 'utf8', '-c', fs.readFileSync(script, 'utf8')] : rest, token = randomBytes(24).toString('hex')
    const child = spawn(program, [...before, 'serve', '--port', '0'], {env: {...this.env(), HERMES_DASHBOARD_SESSION_TOKEN: token, HERMES_PARENT_PID: String(process.pid), PYTHONUNBUFFERED: '1', PYTHONIOENCODING: 'utf-8', NO_COLOR: '1'}, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore']})
    if (held) this.serving = child // 연결하다 그만두거나 창을 닫으면 함께 끈다(cancel). 끊는 일은 끝까지 한다. 앱이 죽으면 헤르메스가 부모를 보고 스스로 꺼진다(HERMES_PARENT_PID)
    try {
      const port = await new Promise(resolve => {
        let said = ''
        child.stdout.setEncoding('utf8').on('data', text => { const found = (said += text).match(/HERMES_BACKEND_READY port=(\d+)/); if (found) resolve(found[1]) })
        child.on('error', () => resolve(null)).on('close', () => resolve(null)); setTimeout(() => resolve(null), 90000).unref()
      })
      if (!port) return null
      return await run(async (method, at, body) => {
        const answer = await fetch(`http://127.0.0.1:${port}${at}`, {method, headers: {'X-Hermes-Session-Token': token, 'Content-Type': 'application/json'}, ...(body && {body: JSON.stringify(body)})})
        const told = await answer.json().catch(() => ({}))
        if (!answer.ok) throw Object.assign(denied(told.detail), {status: answer.status})
        return told
      })
    } finally { child.kill(); if (this.serving === child) this.serving = null }
  }
  // 바깥 연결(links.cjs)이 같은 서버를 쓰는 길. 서버가 켜지지 않으면 null이다.
  settings(command, run) { return this.#served(command, run) }
  // 그 AI의 키와 주소를 헤르메스가 두는 이름. 헤르메스의 키 목록(/api/env)이 AI마다 알려 준다.
  async #slots(ask, id) {
    const mine = Object.entries(await ask('GET', '/api/env')).filter(([, slot]) => slot.provider === id)
    return {key: mine.find(([, slot]) => slot.is_password && slot.provider_primary)?.[0], address: mine.find(([name, slot]) => !slot.is_password && name.endsWith('_BASE_URL'))?.[0], set: mine.filter(([, slot]) => slot.is_set).map(([name]) => name)}
  }
  // 목록의 AI에 연결한다. 로그인은 헤르메스가 준 주소를 브라우저로 열고(open) 옮겨 적을 번호를 알린다(say). 키와 주소는 헤르메스가 제 자리에 둔다.
  // 결과는 done, late, failed 가운데 하나고, 헤르메스가 까닭을 적어 거절하면 그 까닭을 던진다.
  async join(command, {id, kind, ask: asks, address: usual}, {key = '', address = '', model = ''}, open, say) {
    this.cancel(); this.guarded()
    let over = false
    this.joining = {kill: () => { over = true }}
    const done = await this.#served(command, async ask => {
      // 답이 없는 주소는 넣기 전에 알린다. 키를 거절하거나 모델 목록이 없는 곳도 답은 하므로 여기서 막지 않는다.
      // 헤르메스는 8초씩만 기다린다. 다른 답을 하느라 느린 로컬 AI일 수 있어, 답이 없다고 하면 앱이 더 기다려 본다(키는 보내지 않는다).
      const to = address || asks && usual
      if (to && !over && (await ask('POST', '/api/providers/custom-endpoints/validate', {name: id, base_url: to, model, ...(key && {api_key: key})})).reachable === false)
        await fetch(to.replace(/\/+$/, '') + '/models', {signal: AbortSignal.timeout(60000)}).catch(() => { throw new WorkError('적은 주소에서 답이 없습니다. 주소가 맞는지, 그 AI가 켜져 있는지 확인하고 다시 해 주세요.') })
      if (over) return 'failed' // 서버가 켜지거나 주소를 보는 사이 그만두었으면 아무것도 넣지 않는다
      if (id.startsWith('custom:')) { await ask('POST', '/api/providers/custom-endpoints', {id: id.slice(7), name: id.slice(7), base_url: address, model, discover_models: false, ...(key && {api_key: key})}); return 'done' }
      if (kind !== 'login') {
        const slots = await this.#slots(ask, id)
        if (!slots.key) return 'failed'
        if (address && slots.address) await ask('PUT', '/api/env', {key: slots.address, value: address})
        if (key) await ask('PUT', '/api/env', {key: slots.key, value: key, provider_setup: true})
        return 'done'
      }
      const began = await ask('POST', `/api/providers/oauth/${id}/start`, {})
      if (began.flow !== 'device_code' || over) return 'failed'
      open(began.verification_url); say(`브라우저에 열린 화면에 이 번호를 적어 주세요.\n\n${began.user_code}`)
      for (const from = Date.now(); !over && Date.now() - from < 295000;) {
        const now = await ask('GET', `/api/providers/oauth/${id}/poll/${began.session_id}?wait=20`)
        if (now.status === 'approved') return 'done'
        if (now.status !== 'pending') { if (now.error_message && !over) throw denied(now.error_message); return 'failed' }
      }
      return over ? 'failed' : 'late'
    }, true).catch(error => { if (over) return 'failed'; throw error }) // 그만두면 묻던 서버도 꺼져 부름이 끊긴다
    return done || 'failed'
  }
  // 목록의 AI에 둔 로그인, 키, 주소를 헤르메스가 빼게 한다. 됐으면 참.
  async unjoin(command, id) {
    this.cancel()
    return Boolean(await this.#served(command, async ask => {
      if (id.startsWith('custom:')) { await ask('DELETE', `/api/providers/custom-endpoints/${id.slice(7)}`); return true }
      const {set} = await this.#slots(ask, id)
      for (const key of set) await ask('DELETE', '/api/env', {key})
      // 로그인은 기한이 지나 풀린 것도 지운다. 지울 것이 없으면 헤르메스가 409로 답한다
      if (!set.length && (await ask('GET', '/api/providers/oauth')).providers.some(p => p.id === id)) await ask('DELETE', `/api/providers/oauth/${id}`).catch(error => { if (error.status !== 409) throw error })
      return true
    }).catch(error => { console.error(error); return false }))
  }
  // 플러그인. 찾기, 살피기, 설치, 켜고 끄기, 지우기는 모두 헤르메스가 하는 그대로고(hermes/athena-plugins.py), 앱은 보호를 지키는 데 필요한 것만 더 본다.
  // 앱에 묶어 넣은 헤르메스의 파이썬으로만 한다. 따로 깐 헤르메스(개발용)에서는 null이다.
  async #plugin(command, args, timeout) { try { return JSON.parse(await this.#ask(command, args, {script: PLUGINS, timeout})) } catch { return null } }
  // 설치된 것. 앱의 확장은 뺀다.
  async plugins(command) { return (await this.#plugin(command, ['list']))?.filter(p => ![p.key, p.name, p.folder].some(ours)).map(({files, mcp, ...p}) => ({...p, runs: running(files, mcp)})) ?? null }
  // 헤르메스 마켓의 목록(3천 개쯤, 11MB). 한 번 받아 한 시간 둔다. 이 PC에서 돌지 않는다고 적힌 것과 앱의 확장을 바꿀 것은 뺀다.
  #market(command) {
    if (!this.shelf || Date.now() - this.shelf.at > 3600000) {
      const shelf = this.shelf = {at: Date.now(), all: this.#plugin(command, ['catalog'], 180000).then(all => {
        if (!all?.length) throw new WorkError('헤르메스 마켓의 목록을 받지 못했습니다. 인터넷 연결을 확인하고 "찾기"를 다시 눌러 주세요.')
        const os = {win32: /^win/i, darwin: /^(darwin|mac)/i, linux: /^linux/i}[process.platform]
        return all.filter(p => !ours(p.name) && (!p.platforms?.length || p.platforms.some(name => os.test(name))))
      })}
      shelf.all.catch(() => { if (this.shelf === shelf) this.shelf = null })
    }
    return this.shelf.all
  }
  // 찾을 말이 있으면 가까운 앞의 몇 개만, 없으면 헤르메스가 공식이나 확인됨으로 적은 것을 모두 준다. 그때 헤르메스 데스크톱의 화면(desktop)과 메신저 연결(platform)은 아테나에 그 자리가 없어 빼고, 키가 필요하다고 적힌 것은 뒤에 둔다.
  async findPlugins(command, word = '') {
    const market = await this.#market(command), row = p => ({name: p.name, title: p.title || '', about: p.description || '', by: p.maintainer || '', tier: p.tier || '', version: p.version || '', keyed: Boolean(p.capabilities?.requires_env?.length)})
    if (!word.trim()) {
      const first = market.filter(p => ['official', 'verified'].includes(p.tier) && !['desktop', 'platform'].includes(p.category)).map(row).sort((a, b) => a.keyed - b.keyed || (a.tier > b.tier) - (a.tier < b.tier) || (a.title || a.name).localeCompare(b.title || b.name))
      return {count: market.length, list: first}
    }
    const words = word.toLowerCase().split(/\s+/).filter(Boolean)
    const rank = p => { const name = `${p.name} ${p.title || ''}`.toLowerCase(), all = `${name} ${p.description || ''} ${p.category || ''} ${p.maintainer || ''}`.toLowerCase(); return words.every(w => all.includes(w)) ? words.filter(w => name.includes(w)).length + (p.tier === 'official' ? .5 : 0) : -1 }
    const found = market.map(p => [rank(p), p]).filter(([n]) => n >= 0).sort(([a], [b]) => b - a)
    return {count: found.length, list: found.slice(0, 20).map(([, p]) => row(p))}
  }
  // 설치하기 전에 받아 보아 살핀다. 본 것(looked)은 여기 두고 화면에는 번호로만 알게 해, 교사가 본 그 판(sha)만 설치된다. old: 업데이트하려는 설치된 플러그인
  async lookPlugin(command, want, old) {
    let seen = await this.#plugin(command, ['look', JSON.stringify(want)], 600000)
    if (seen?.error === 'git' && this.shell.own && await this.shell.get()) seen = await this.#plugin(command, ['look', JSON.stringify(want)], 600000)
    if (!seen || seen.error) throw new WorkError({git: '플러그인을 받는 데 필요한 Git이 이 PC에 없습니다. Git을 설치한 뒤 다시 해 주세요.', gone: '목록에서 빠진 플러그인입니다.', empty: '그 주소에는 헤르메스 플러그인이 없습니다. 주소를 확인해 주세요.'}[seen?.error] || `플러그인을 받아 보지 못했습니다. 주소와 인터넷 연결을 확인해 주세요.${seen?.why ? `\n\n아테나의 엔진이 알린 까닭: ${seen.why}` : ''}`)
    const {files, mcp, ...rest} = seen, there = fs.existsSync(this.home('plugins')) ? fs.readdirSync(this.home('plugins')) : []
    if (ours(seen.name) || ours(want.name || '')) throw new WorkError('아테나가 쓰는 확장과 이름이 겹치는 플러그인이라 설치하지 않습니다.')
    if (old ? old.folder !== seen.name : there.some(name => bare(name) === bare(seen.name))) throw new WorkError(old ? '새 버전의 이름이 달라 업데이트할 수 없습니다. 지우고 다시 설치해 주세요.' : '같은 이름의 플러그인이 이미 있습니다. 바꾸려면 설치된 플러그인에서 업데이트하거나 먼저 지워 주세요.')
    if (old && old.sha === seen.sha) return null
    this.looked = {...rest, runs: running(files, mcp), sealed: portable(files) && rest.keys.length > 0, want, old, id: randomUUID()}
    const {want: _, old: was, ...show} = this.looked
    return {...show, update: Boolean(was), was: was?.runs}
  }
  // 묶음이 연결 설정에 ${이름}으로 적은 키는 엔진이 켜지며 제 비밀값(교사의 AI 키, 다른 연결의 키)으로 채워 그 서버에 보낸다. 앱에는 플러그인의 키를 넣는 곳이 없으니 설치하지 않는다(sealed).
  // 살핀 그 판을 설치한다. 업데이트도 이 길이다. 헤르메스의 업데이트는 그때의 새 판을 받아 교사가 본 것과 다를 수 있다.
  // force는 이미 있는 것을 바꿀 때와, 헤르메스가 조심하라고 한 것(caution)을 교사가 보고도 설치할 때만 준다. 위험하다고 한 것은 force로도 설치되지 않는다.
  async installPlugin(command, id) {
    const it = this.looked
    if (it?.id !== id) throw new WorkError('살펴본 것이 바뀌었습니다. 다시 살펴보고 설치해 주세요.')
    if (it.verdict === 'dangerous' || it.needs.length || it.sealed) throw new WorkError('설치할 수 없는 플러그인입니다.')
    this.looked = null
    const enable = it.old?.on ?? true
    await this.#plug(command, async ask => {
      if (it.old?.on) await ask('POST', this.#at(it.old, 'disable'))
      try {
        const done = await ask('POST', '/api/dashboard/agent-plugins/install', {identifier: it.want.id || '', catalog_name: it.want.name || '', enable, force: Boolean(it.old) || it.verdict === 'caution', inspected_sha: it.sha, capability_consent: {sha: it.sha, hash: it.capabilities.hash}})
        if (enable) this.#loaded(done) // 켜지 않고 설치하면 헤르메스는 불러온 것이 없다고(null) 답한다
      } catch (error) { // 반쯤 된 채 켜 두지 않는다. 새로 놓은 것은 지우고, 업데이트하던 것은 꺼 둔다
        if (!it.old) { if (fs.existsSync(this.home('plugins', it.name))) await ask('DELETE', this.#at({key: it.name})) }
        else await ask('POST', this.#at(it.old, 'disable'))
        throw it.old?.on ? new WorkError(`${error.message}\n\n이 플러그인은 꺼 두었습니다.`) : error
      }
    })
    return it
  }
  async setPlugin(command, plugin, on) {
    await this.#plug(command, async ask => {
      const done = await ask('POST', this.#at(plugin, on ? 'enable' : 'disable'))
      if (on) try { this.#loaded(done) } catch (error) { await ask('POST', this.#at(plugin, 'disable')); throw error }
    })
  }
  removePlugin(command, plugin) { return this.#plug(command, ask => ask('DELETE', this.#at(plugin))) }
  #at({key}, act = '') { return `/api/dashboard/agent-plugins/${key.split('/').map(encodeURIComponent).join('/')}${act && `/${act}`}` }
  // 켰다고 답해도 코드가 오류로 불러와지지 않았거나 부품이 없을 수 있다
  #loaded({activation}) {
    const why = activation?.missing_dependencies?.length ? `ATHENA_NEEDS ${activation.missing_dependencies.join(', ')}` : activation?.load_error || activation === null && '켜 보았으나 플러그인의 코드가 불러와지지 않았습니다. 이 PC나 엔진에 없는 부품을 쓰는 것일 수 있습니다.' // 불러오지 못하면 헤르메스는 까닭 없이 비워 답한다
    if (why) throw refused(why)
  }
  // 플러그인을 바꾸는 모든 일이 지나는 곳. 엔진이 꺼져 있을 때만 부른다(work.cjs refit). 바꾼 뒤에 앱의 확장이 그대로 켜져 있지 않으면 설정을 되돌린다.
  async #plug(command, run) {
    if (!this.guarded()) throw new WorkError('엔진의 설정을 확인하지 못해 플러그인을 바꾸지 않았습니다. 앱을 다시 켜 주세요.')
    const file = this.home('config.yaml'), was = fs.readFileSync(file)
    try {
      if (await this.#served(command, async ask => { await run((...what) => ask(...what).catch(error => { throw refused(error.message) })); return true }, false, PLUGINS) === null) throw new WorkError('플러그인을 바꾸는 기능을 켜지 못했습니다. 잠시 뒤 다시 해 주세요.')
    } finally {
      if (!this.guarded()) { fs.writeFileSync(file, was); throw new WorkError('바꾸고 나니 이름을 가리는 확장이 켜져 있지 않아 설정을 되돌렸습니다.') } // eslint-disable-line no-unsafe-finally -- 앞의 오류보다 되돌렸다는 말을 먼저 알린다
    }
  }
  // 켜져 있는, 이 PC에서 프로그램을 돌리는 플러그인의 이름. 하나라도 있으면 보호를 켠 일에서도 가리기 전의 글을 볼 수 있어 화면이 늘 알린다.
  // 화면이 자주 물어 헤르메스를 부르지 않고 파일로 본다. 켜기 목록에 없어도 도는 것(model-provider)이 있어, 끈 목록(plugins.disabled)에 헤르메스가 적는 꼴 그대로 있을 때만 뺀다. 다르게 적혀 있으면 켜졌다고 본다.
  runningPlugins() {
    const root = this.home('plugins'), config = fs.existsSync(this.home('config.yaml')) ? fs.readFileSync(this.home('config.yaml'), 'utf8').replace(/\r/g, '') : ''
    const off = [...(config.match(/^plugins:\n(?:[ -].*\n)*?  disabled:((?:\n +- .*)*)/m)?.[1] || '').matchAll(/^ +- (["']?)(.*)\1$/gm)].map(([, , name]) => name)
    const read = (...at) => { const file = path.join(root, ...at); return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '' }
    return !fs.existsSync(root) ? [] : fs.readdirSync(root, {withFileTypes: true})
      .filter(d => !d.isFile() && !/^(__.*__|\.(install|update)-.*)$/.test(d.name) && !ours(d.name) && !off.includes(d.name)) // 앞의 둘은 헤르메스가 플러그인으로 보지 않는 폴더다
      .map(d => d.name).filter(name => running(fs.readdirSync(path.join(root, name)), read(name, 'mcp.json')))
  }
  // Claude의 남은 사용량. [{label, used(쓴 %), reset(다시 차는 때)}]이고, 알 수 없으면 빈 목록이다.
  // 앱에 묶어 넣은 헤르메스의 파이썬으로 묻는다. 따로 깐 헤르메스(개발용)에서는 묻지 않는다.
  usage(command) {
    const [program, ...before] = [].concat(command)
    if (!before.includes('hermes_cli.main')) return Promise.resolve([])
    return new Promise(resolve => {
      const child = spawn(program, ['-X', 'utf8', '-c', USAGE, this.home('plugins')], {env: this.env(), windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], timeout: 30000})
      let said = ''
      child.stdout.setEncoding('utf8').on('data', text => { said += text })
      child.on('error', () => resolve([])).on('close', () => {
        try { resolve(JSON.parse(said.trim().split('\n').at(-1)).filter(w => typeof w.label === 'string' && Number.isFinite(w.used)).map(({label, used, reset}) => ({label, used, reset: typeof reset === 'string' && !Number.isNaN(Date.parse(reset)) ? reset : null}))) } catch { resolve([]) }
      })
    })
  }
  // 때(초)마다 그때부터 AI마다 쓴 양(hermes/athena-usage.py). 알 수 없으면 null이다.
  async spending(command, since) { try { return JSON.parse(await this.#ask(command, since.map(String), {script: SPENT, timeout: 30000})) } catch { return null } }
  // 엔진에 남은 대화 하나를 지운다. 못 지워도 일을 지우는 것은 막지 않는다.
  dropSession(command, session) {
    const [program, ...before] = [].concat(command), notes = this.home('school-agent', '대화')
    if (/^[\w-]+$/.test(session)) for (const name of fs.existsSync(notes) ? fs.readdirSync(notes) : []) if (name.startsWith(session + '.')) fs.rmSync(path.join(notes, name), {force: true, recursive: true}) // 교사의 말과 도구에 준 말의 사본도 함께 지운다
    return new Promise(resolve => spawn(program, [...before, 'sessions', 'delete', '--yes', session], {env: this.env(), windowsHide: true, stdio: 'ignore', timeout: 60000}).on('close', resolve).on('error', resolve))
  }
  // 지운 대화가 엔진에 남긴 답 글을 마저 지운다. dropSession 뒤에 한 번 부른다. 다 지웠으면 0.
  // since: 지금 하는 일 가운데 가장 먼저 시작한 때. 앱에 묶어 넣은 헤르메스의 파이썬으로 지운다. 따로 깐 헤르메스(개발용)에서는 하지 않는다.
  dropReplies(command, since = Date.now()) {
    const [program, ...before] = [].concat(command)
    if (!before.includes('hermes_cli.main')) return Promise.resolve(0)
    return new Promise(resolve => spawn(program, ['-X', 'utf8', '-c', ERASE, this.home(), String(since / 1000)], {env: this.env(), windowsHide: true, stdio: 'ignore', timeout: 60000}).on('close', resolve).on('error', resolve))
  }
  // 앱의 엔진에 둔 ChatGPT 로그인을 모두 뺀다. 다 빠졌으면 참.
  async disconnect(command) {
    this.cancel()
    const [program, ...before] = [].concat(command)
    for (let n = await this.#count() || 0; n > 0; n--)
      await new Promise(resolve => spawn(program, [...before, 'auth', 'remove', 'openai-codex', '1'], {env: this.env(), windowsHide: true, stdio: 'ignore'}).on('close', resolve).on('error', resolve))
    return await this.#count() !== null && !this.connected()
  }
  // Claude Code에서 로그인할 때까지 본다. 이미 되어 있으면 바로 끝난다. 결과는 done, missing(Claude Code가 없음), late, failed(그만둠) 가운데 하나다.
  async connectClaude(since) {
    this.cancel()
    let over = false
    this.joining = {kill: () => { over = true }}
    for (const from = Date.now(); ; await new Promise(resolve => setTimeout(resolve, 2000))) {
      const state = await claude.state(since)
      if (over) return 'failed'
      if (state !== 'login') return state === 'on' ? 'done' : state
      if (Date.now() - from > 300000) return 'late'
    }
  }
  // 아테나의 SOUL. 없으면 넣고, 앱이 전에 넣은 글 그대로면 새 판으로 바꾼다. 교사가 고친 글(영어, 빈 글 포함)과 개발용 자리는 그대로 둔다.
  // 앱이 넣은 글의 지문을 따로 적어 두고 견준다. 헤르메스도 자기 기본 글을 이렇게 판단한다(default_soul.py)
  soul() {
    if (process.env.SCHOOL_ENGINE_HOME) return
    try {
      const target = this.home('SOUL.md'), mark = this.home('school-agent', 'soul.sha256'), ours = fs.readFileSync(SOUL)
      const now = fs.existsSync(target) ? hash(target) : null, last = fs.existsSync(mark) ? fs.readFileSync(mark, 'utf8').trim() : null
      if (now === hashOf(ours) || now && now !== last) return
      fs.mkdirSync(path.dirname(mark), {recursive: true}); fs.writeFileSync(target, ours); fs.writeFileSync(mark, hashOf(ours))
    } catch (error) { console.error(error) } // SOUL을 못 넣어도 거르는 확장과는 상관없다. 헤르메스는 자기 기본 글로 돈다
  }
  // 설정의 말투와 태도. mine: 교사가 고친 글이다
  soulText() {
    this.soul()
    const target = this.home('SOUL.md'), ours = fs.readFileSync(SOUL, 'utf8'), text = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : ours
    return {text, mine: text !== ours}
  }
  // 헤르메스가 모든 일에 그대로 붙이는 글이다. 저장할 때와 지난 판에서 저장한 글을 보낼 때 같은 기준으로 본다.
  async safeText(text) {
    return (await this.guard.scan([text])).clean && !this.hidden().some(word => text.includes(word))
  }
  // 저장할 수 있는 글인지 본다. AI가 말로 바꾸려 할 때(change.cjs)도 묻기 전에 본다.
  async fitSoul(text) {
    if (!text.trim()) throw new WorkError('비워 둘 수 없습니다. 처음 글로 돌리려면 "처음대로"를 눌러 주세요.')
    if (text.length > 20000) throw new WorkError('너무 깁니다. 2만 자 안으로 줄여 주세요.') // 일마다 통째로 가는 글이다
    if (!await this.safeText(text)) throw Object.assign(new WorkError('이름이나 번호로 보이는 말 또는 가리기로 한 말이 있어 저장하지 않았습니다. 해당 부분을 지우고 다시 저장해 주세요.'), {held: true})
  }
  async saveSoul(text) {
    text = String(text ?? '').replace(/\r\n?/g, '\n')
    await this.fitSoul(text)
    fs.mkdirSync(this.home(), {recursive: true})
    // 고친 뒤에는 앱이 넣은 글의 지문을 지운다. 남겨 두면 옛 기본 글과 같게 고쳐 저장한 글을 새 판으로 바꿔 버린다
    if (text !== fs.readFileSync(SOUL, 'utf8')) fs.rmSync(this.home('school-agent', 'soul.sha256'), {force: true})
    keep(this.home('SOUL.md'), text)
    return true
  }
  // 명단에 넣은 말 가운데 고친 말투에 들어 있는 것. 말투는 가리지 않고 가므로 명단이 바뀌면 다시 본다
  soulNames(words) { const {text, mine} = this.soulText(); return mine ? words.filter(word => word.length > 1 && text.includes(word)) : [] }
  // 처음 글로 되돌린다. 앱이 넣은 글로 적어 두어 다음 판의 SOUL도 받는다. 지문부터 적어, 적지 못하면 교사가 고친 글을 건드리지 않는다
  resetSoul() {
    const ours = fs.readFileSync(SOUL)
    fs.mkdirSync(this.home('school-agent'), {recursive: true}); fs.writeFileSync(this.home('school-agent', 'soul.sha256'), hashOf(ours)); fs.writeFileSync(this.home('SOUL.md'), ours)
  }
  // 켜 둔 바깥 연결과 플러그인의 지문. 달라지면 전에 연 대화가 새 도구로 이어진다(line.cjs의 kit). 헤르메스의 설정에서 그때그때 얻어, 실패했거나 꺼 둔 채로 바뀐 것은 지문을 바꾸지 않는다.
  // 플러그인은 업데이트하면 도구가 달라지므로 받은 판(헤르메스의 설치 기록)과 적힌 판도 함께 본다.
  outside() {
    const read = (...file) => { try { return fs.readFileSync(this.home(...file), 'utf8').replace(/\r/g, '') } catch { return '' } }
    const under = name => (read('config.yaml').match(new RegExp(`^${name}:[^]*?(?=^\\S|$(?![^]))`, 'm'))?.[0] || '').split(/^ {2}(?=\S)/m).slice(1) // 헤르메스는 설정을 늘 두 칸씩 들여 적는다
    const servers = under('mcp_servers').filter(server => !/^ {4}enabled: false/m.test(server)), about = under('plugins')
    const names = key => (about.find(part => part.startsWith(`${key}:`)) || '').replace(/\s#.*$/gm, '').slice(key.length + 1).split(/[\s,[\]]+/).map(name => name.replace(/^["']|["']$/g, '')).filter(name => name && name !== '-')
    const skip = [GUARD, CLAUDE].map(own => path.basename(own)).concat(names('disabled')), added = names('enabled').filter(name => !skip.includes(name))
    let kept = {}; try { kept = JSON.parse(read('plugins', '.install-metadata.json')) } catch {}
    const plugins = added.map(name => [name, kept[path.basename(name)]?.revision, ...['plugin.yaml', 'plugin.yml', 'plugin.json'].map(file => read('plugins', name, file).match(/^.*\bversion\b.*$/m)?.[0])])
    return servers.length || plugins.length ? hashOf(JSON.stringify([servers, plugins, plugins.length && about.find(part => part.startsWith('mcp_tools:'))])).slice(0, 8) : ''
  }
  // 이미 열린 대화에서도 확장이 저장 직전에 최신 가릴 말을 읽는다.
  syncGuard(hide = this.hidden()) {
    if (!fs.existsSync(this.home('school-agent'))) return
    // 개발용 엔진 자리는 앱만 쓰는 곳이 아니라 프로세스 번호를 적지 않는다(앱이 없다고 남의 엔진을 끄지 않게).
    const app = JSON.stringify({tools: ALLOWED, never: NEVER, home: os.homedir(), python: PYTHON, guard: path.join(ENGINE, 'guard.py'), roster: this.roster(), hide, ...(!process.env.SCHOOL_ENGINE_HOME && {app: process.pid})})
    const file = this.home('school-agent', 'app.json')
    if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== app) fs.writeFileSync(file, app)
  }
  // 확장 파일이 지금 앱의 것과 같고 설정에서 켜져 있는지 본다. 설정은 없을 때만 앱이 넣는다.
  guarded() {
    try {
      // 전에 넣은 설정에 없는 묶음은 뒤에 더한다. 교사가 연결한 AI와 고른 모델도 같은 파일에 있어 통째로 바꾸지 않는다. 개발용 자리의 설정은 건드리지 않는다.
      const set = this.home('config.yaml'), ours = path.join(__dirname, 'hermes', 'config.yaml')
      if (!fs.existsSync(set)) { fs.mkdirSync(this.home(), {recursive: true}); fs.copyFileSync(ours, set) }
      else if (!process.env.SCHOOL_ENGINE_HOME) {
        const old = fs.readFileSync(set, 'utf8'), names = new Set([...old.matchAll(/^(\w+):/gm)].map(m => m[1]))
        // 교사의 말 앞부분을 적던 옛 기록. 이제 적지 않으므로(logging) 그 설정을 처음 넣을 때 한 번 비운다. 옛 엔진이 아직 잡고 있을 수 있어 지우지 않고 비운다
        if (!names.has('logging') && fs.existsSync(this.home('logs'))) for (const name of fs.readdirSync(this.home('logs'))) if (/^agent\.log/.test(name)) fs.truncateSync(this.home('logs', name))
        if (!/unmanaged_idle_exit_seconds/.test(old)) fs.copyFileSync(ours, set)
        else {
          const more = fs.readFileSync(ours, 'utf8').split(/^(?=\w+:)/m).filter(part => /^\w+:/.test(part) && !names.has(part.match(/^\w+/)[0])) // 묶음은 줄 맨 앞의 이름으로 시작한다
          if (more.length) fs.writeFileSync(set, old.replace(/\n*$/, '\n') + more.map(part => part.replace(/\n*$/, '\n')).join(''))
        }
      }
      for (const from of [GUARD, CLAUDE]) for (const name of fs.readdirSync(from).filter(n => /\.(py|yaml)$/.test(n))) {
        const target = this.home('plugins', path.basename(from), name)
        if (!fs.existsSync(target) || hash(target) !== hash(path.join(from, name))) {
          fs.mkdirSync(path.dirname(target), {recursive: true}); fs.copyFileSync(path.join(from, name), target)
        }
      }
      fs.mkdirSync(this.home('school-agent', '대화'), {recursive: true})
      fs.rmSync(this.home('gateway.parked'), {force: true}) // 헤르메스 프로필을 멈추면 남는 표시. 있으면 다시 켜지지 않는다
      this.syncGuard()
      const config = fs.readFileSync(this.home('config.yaml'), 'utf8').replace(/\r/g, '').replace(/(^|\s)#.*$/gm, '')
      return /^plugins:\s*\n(?:[ #-].*\n)*?  enabled:.*(?:\n  +- .*)*school-guard/m.test(config) && !/^ +disabled:.*(?:\n  +- .*)*school-guard/m.test(config)
    } catch (error) { console.error(error); return false }
  }
  // 헤르메스가 배운 것. 기억은 한 줄씩, 스킬은 처음부터 들어 있던 것을 빼고 보여 준다.
  memory() {
    return ['MEMORY.md', 'USER.md'].flatMap(file => {
      const target = this.home('memories', file)
      return fs.existsSync(target) ? fs.readFileSync(target, 'utf8').split(/\r?\n§\r?\n/).map(t => t.trim()).filter(Boolean).map(text => ({kind: 'memory', id: file, text})) : []
    })
  }
  learned() {
    const memory = this.memory(), root = this.home('skills')
    const bundled = new Set([...this.#bundled(), ...this.#firstSkills()])
    const skills = !fs.existsSync(root) ? [] : fs.readdirSync(root, {recursive: true}).filter(f => path.basename(f) === 'SKILL.md' && !/^\./.test(f)).map(f => path.dirname(f))
      .filter(dir => !bundled.has(path.basename(dir))).map(dir => ({kind: 'skill', id: dir, text: path.basename(dir), mark: hashOf(this.#skillFiles().filter(f => f.startsWith(dir + path.sep)).sort().map(f => f + hash(path.join(root, f))).join()),
        ...this.#about(path.join(root, dir))}))
    const allowed = this.#allowed()
    for (const skill of skills) { skill.scripts = this.#scripts(skill.id); skill.parts = this.#needs(path.join(root, skill.id), skill.scripts).map(need => path.basename(need.manifest)); skill.allowed = skill.scripts.length > 0 && allowed[skill.id] === skill.mark }
    return {on: this.guarded(), memory, skills, changed: this.#changedSkills(), off: this.#off(), history: this.history()}
  }
  // 담당, 곧 에이전트. 기본 셋에 교사가 화면이나 대화로 더한 것을 붙인다. 담당이 일하는 방법은 이름이 role-로 시작하는 스킬에 담는다(역할별 전문성은 스킬에, 기준.md).
  // 스킬이라서 배운 것에서 읽고 끄고 지우며, 다른 교사와 파일로 주고받는다. 기본 담당도 role-data, role-docs, role-review 스킬을 만들면 그것을 따른다.
  // 설명의 앞말이 담당 이름이다. 자리(seat)는 모습과 이름을 두는 열쇠다(face.cjs).
  roles() {
    const made = new Map(this.#skillFiles().filter(f => path.basename(f) === 'SKILL.md' && ROLE.test(path.basename(path.dirname(f)))).sort()
      .map(f => [path.basename(path.dirname(f)).slice(5), aboutOf(fs.readFileSync(this.home('skills', f), 'utf8').replace(/\r/g, ''))]))
    const list = Object.entries(ROLES).map(([seat, [label, does]]) => ({seat, label, title: `${label} 담당`, does: made.has(seat) && roleOf(made.get(seat))[1] || does, ...(made.has(seat) && {skill: 'role-' + seat})}))
    for (const [seat, about] of made) {
      const [name, does, title] = roleOf(about), label = name || seat.slice(0, 8)
      if (seat !== 'athena' && !list.some(r => r.seat === seat || r.label === label)) list.push({seat, label, title: title || label, does, skill: 'role-' + seat, made: true})
    }
    return list
  }
  // 에이전트마다 정한 것. item은 배운 것의 스킬 하나다(고치거나 지울 때 쓴다). 기본 셋은 고치기 전에는 item이 없다.
  agents() {
    const {skills} = this.learned()
    return this.roles().map(role => { const item = role.skill && skills.find(s => s.text === role.skill); return {...role, ...partsOf(item?.own || ''), ...(item && {item: {kind: 'skill', id: item.id, text: item.text, mark: item.mark}})} })
  }
  // 새로 두거나 고친 에이전트의 SKILL.md. 살핀 뒤에 keepAgent로 적는다.
  agentText({seat, title, does, ...parts}) {
    const old = this.agents().find(a => a.seat === seat)?.item, about = `${title} - ${does}`, file = path.join(old?.id || `role-${seat}`, 'SKILL.md')
    if (old) return {id: old.id, ...this.skillText(old, {about, body: composed(parts)})}
    return {id: `role-${seat}`, file, before: '', next: `---\nname: role-${seat}\ndescription: '${about.replace(/'/g, '’')}'\n---\n\n${composed(parts)}\n`}
  }
  keepAgent({id, before, next}, change) {
    const file = this.home('skills', id, 'SKILL.md')
    if ((fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '') !== before) throw new WorkError('그새 바뀐 에이전트입니다. 다시 열어 고쳐 주세요.') // 살피는 사이 AI가 고친 것을 덮지 않는다
    if (next === before) return
    change()
    this.#keepText(id, before, next)
  }
  // 살핀 스킬 글을 적는다. 앞 모양까지 살핀 글일 때만 확인한 것으로도 적는다. 그래야 나중에 검사에서 걸려 꺼 둘 때 이 글이 남는다.
  #keepText(id, before, next) {
    const file = this.home('skills', id, 'SKILL.md'), kept = this.#checked('스킬', id, 'SKILL.md'), known = !before || fs.existsSync(kept) && fs.readFileSync(kept, 'utf8') === before
    fs.mkdirSync(path.dirname(file), {recursive: true}); keep(file, next)
    if (known) { fs.mkdirSync(path.dirname(kept), {recursive: true}); fs.writeFileSync(kept, next) }
  }
  // 스킬에 든 스크립트. 격리 자리(box.cjs)에서 돌릴 수 있는 것만 센다.
  #scripts(id) { return this.#skillFiles().filter(f => f.startsWith(id + path.sep) && PROGRAMS[path.extname(f).toLowerCase()]).map(f => path.relative(id, f).split(path.sep).join('/')).sort() }
  // 스킬 폴더나 실행 사본의 부품 목록 [{program, manifest}]. 스킬 맨 위나 scripts/ 바로 아래의 것 하나만 본다.
  #needs(dir, scripts) {
    return Object.entries(LISTS).filter(([program]) => !scripts || scripts.some(name => PROGRAMS[path.extname(name).toLowerCase()] === program))
      .map(([program, name]) => ({program, manifest: [path.join(dir, name), path.join(dir, 'scripts', name)].find(file => fs.existsSync(file))})).filter(need => need.manifest)
  }
  // 허락한 뒤 바뀌지 않은 스킬들의 부품 목록. 여기 없는 부품은 지워도 된다.
  needs() { return Object.entries(this.#allowed()).filter(([id, mark]) => fs.existsSync(this.home('skills', id)) && this.#copyMark(id, this.home('skills', id)) === mark).flatMap(([, mark]) => this.#needs(this.#copyOf(mark))) }
  // 교사가 스크립트를 돌려도 된다고 한 스킬. 앱만 적는다. 그때의 스킬 모양(mark)과 실행 사본을 함께 둬, 뒤에 AI나 누가 스킬을 고치면 다시 허락받기 전에는 돌지 않는다.
  // 다른 PC로 옮길 때 따라가지 않는다.
  #allowed(change) {
    const file = path.join(this.data, '실행 승인.json')
    let list = {}
    try { list = JSON.parse(fs.readFileSync(file, 'utf8')) } catch { /* 없거나 깨졌으면 다시 허락받는다 */ }
    if (change) { change(list); keep(file, JSON.stringify(list)) }
    return list
  }
  #copyOf(mark) { return path.join(this.data, '실행 사본', mark) }
  #copyMark(id, dir) { return hashOf(fs.readdirSync(dir, {recursive: true, withFileTypes: true}).filter(f => f.isFile()).map(f => path.relative(dir, path.join(f.parentPath, f.name))).filter(f => !f.includes('__pycache__')).map(f => path.join(id, f)).sort().map(f => f + hash(path.join(dir, path.relative(id, f)))).join()) }
  // 교사가 본 모양 그대로 실행 사본을 만들고, 받아 둘 부품 목록(사본의 것)을 돌려준다. 아직 허락한 것은 아니다.
  keep({id, mark}) {
    const skill = this.learned().skills.find(s => s.id === id && s.mark === mark && s.scripts.length)
    if (!skill) throw new WorkError('이미 지웠거나 바뀐 내용입니다.')
    const copy = this.#copyOf(mark)
    fs.rmSync(copy, {recursive: true, force: true}); fs.mkdirSync(path.dirname(copy), {recursive: true})
    fs.cpSync(this.home('skills', id), copy, {recursive: true, filter: from => !from.includes('__pycache__')})
    if (this.#copyMark(id, copy) !== mark) { fs.rmSync(copy, {recursive: true, force: true}); throw new WorkError('그새 스킬이 바뀌었습니다. 다시 살펴봐 주세요.') } // 베끼는 사이 바뀐 것은 교사가 본 것이 아니다
    return this.#needs(copy, skill.scripts)
  }
  drop({id, mark}) { if (this.#allowed()[id] !== mark) fs.rmSync(this.#copyOf(mark), {recursive: true, force: true}) } // 허락까지 가지 못한 사본을 버린다
  // 교사가 한 일로만 부른다. on이 거짓이면 허락을 거둔다.
  allow({id, mark}, on) {
    const old = this.#allowed()[id]
    if (!on) this.revoked.set(id, (this.revoked.get(id) || 0) + 1) // 부품을 받는 사이 거두었으면 받은 뒤에 허락으로 적지 않게 센다
    if (on) this.keep({id, mark})
    this.#allowed(list => { if (on) list[id] = mark; else delete list[id] })
    if (old && (!on || old !== mark)) fs.rmSync(this.#copyOf(old), {recursive: true, force: true})
  }
  // AI가 돌려 달라고 한 스크립트를 돌려도 되는지. 되면 실행 사본의 자리와 그 안의 부품 목록(있으면)을 준다. 돌리는 것은 지금 스킬 폴더가 아니라 교사가 허락한 때의 사본이다.
  runnable(name, script) {
    const skill = this.learned().skills.find(s => s.text === name)
    if (!skill?.scripts.includes(script)) return {why: '없음'}
    const copy = this.#copyOf(skill.mark)
    if (!skill.allowed || !fs.existsSync(copy) || this.#copyMark(skill.id, copy) !== skill.mark) return {why: '허락 없음'}
    return {scripts: copy, script, ...(this.#needs(copy, [script])[0] || {program: PROGRAMS[path.extname(script).toLowerCase()]})}
  }
  #about(dir) {
    const file = path.join(dir, 'SKILL.md'), text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replace(/\r/g, '') : ''
    // 딸린 파일도 AI가 읽으므로 함께 보인다.
    const more = !text ? [] : fs.readdirSync(dir, {recursive: true, withFileTypes: true}).map(f => path.join(f.parentPath, f.name)).filter(f => f !== file && fs.statSync(f).isFile() && !f.includes('__pycache__')).map(f => `\n\n## ${path.relative(dir, f)}\n\n${fs.readFileSync(f, 'utf8').replace(/\r/g, '')}`)
    return {about: aboutOf(text), body: text.replace(HEAD, '').trim() + more.join(''), own: text.replace(HEAD, '').trim()}
  }
  // 꺼 둔 기억과 스킬. 헤르메스 밖에 옮겨 두어 AI가 보지 못하고, 켜면 제자리로 돌아간다.
  #off() {
    return load(path.join(this.data, '꺼 둔 것', '목록.json'), [], () => this.lost.push('꺼 둔 기억과 스킬 목록')).map(item => ({...item, off: true, ...(item.kind === 'skill' && this.#about(path.join(this.data, '꺼 둔 것', item.mark)))}))
  }
  mend() { this.#off() } // 켤 때 한 번 읽어, 깨졌으면 치우고 알린다
  #keepOff(list) {
    const file = path.join(this.data, '꺼 둔 것', '목록.json')
    fs.mkdirSync(path.dirname(file), {recursive: true}); keep(file, JSON.stringify(list.map(({kind, id, text, mark}) => ({kind, id, text, mark}))))
  }
  // 교사가 저장을 누르거나 다시 켜서 지금 기억에 있는 학교 규칙. 여기 없는 규칙이 기억에 보이면 vet이 뺀다. 끄거나 지우면 여기서도 뺀다.
  #rules(change) {
    const file = this.#checked('규칙.json')
    let list = []
    try { list = JSON.parse(fs.readFileSync(file, 'utf8')) } catch { /* 없거나 깨졌으면 다시 묻게 된다 */ }
    if (change) { fs.mkdirSync(this.#checked(), {recursive: true}); keep(file, JSON.stringify(list = change(list))) }
    return list
  }
  // 기억이 바뀐 내역. 지난번에 본 기억과 견줘 더해지거나 빠진 글을 누가 했는지와 함께 적는다(최근 HISTORY건).
  // by: AI(헤르메스가 일하며 바꾼 것), 교사(배운 것 화면이나 저장 물음), 검사(학생 정보나 누르지 않은 학교 규칙이라 앱이 뺀 것).
  // 처음 부를 때는 그때의 기억을 기준으로만 삼는다. 교사가 하는 일 앞뒤와 AI를 부르기 앞뒤(vet)에 부른다.
  // hide: 검사가 뺀 글. 학생 정보일 수 있어 내역에 글을 남기지 않고 뺐다는 것만 적으며, 전에 적힌 같은 글도 지운다.
  #history(by, hide = new Set()) {
    const file = this.#checked('기억 내역.json')
    const kept = load(file, null) || {last: null, list: []} // 처음이거나 깨졌으면 지금부터 적는다
    const now = this.memory().map(m => `${m.id}\n${m.text}`), at = new Date().toISOString(), old = kept.last || [], split = key => { const [id, ...rest] = key.split('\n'); return {id, text: rest.join('\n')} }
    const added = now.filter(k => !old.includes(k)), gone = old.filter(k => !now.includes(k))
    const changes = !kept.last ? [] : [...added.map(k => ({at, by, add: true, ...split(k)})),
      ...gone.map(k => hide.has(split(k).text) ? {at, by: '검사', add: false, id: split(k).id, text: ''} : {at, by, add: false, ...split(k)}),
      ...[...hide].filter(t => !old.some(k => split(k).text === t)).map(() => ({at, by: '검사', add: false, id: '', text: ''}))] // 지난번 뒤에 생겼다 바로 빠진 것도 뺐다는 것만 남긴다
    const list = kept.list.filter(h => !hide.has(h.text))
    if (kept.last && !changes.length && list.length === kept.list.length) return
    fs.mkdirSync(this.#checked(), {recursive: true}); keep(file, JSON.stringify({last: now, list: [...list, ...changes].slice(-HISTORY)}))
  }
  history() { try { return JSON.parse(fs.readFileSync(this.#checked('기억 내역.json'), 'utf8')).list.slice().reverse() } catch { return [] } }
  // 기억 정리를 예약해 두었는지. 다른 PC로 옮길 때 확인한 것과 함께 간다.
  tidied(set) { const file = this.#checked('기억 정리.json'); if (set) { fs.mkdirSync(this.#checked(), {recursive: true}); fs.writeFileSync(file, '{}') } return fs.existsSync(file) }
  // 교사가 한 일로 기억을 바꾼다. 그 전에 AI가 바꾼 것을 먼저 적어, 누가 바꿨는지 섞이지 않게 한다.
  #byTeacher(change) { this.#history('AI'); try { return change() } finally { this.#history('교사') } }
  // 교사가 한 일로만 부른다.
  remember(text, id = 'MEMORY.md') { return this.#byTeacher(() => this.#remember(text, id)) }
  #remember(text, id) {
    if (RULE.test(text)) this.#rules(list => [...new Set([...list, hashOf(text.trim())])])
    const file = this.home('memories', id), old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : ''
    if (this.memory().some(m => m.id === id && m.text === text)) return
    fs.mkdirSync(path.dirname(file), {recursive: true}); keep(file, [old, text].filter(Boolean).join('\n§\n'))
  }
  // 꺼 둔 스킬을 켜기 전에, 사람 이름이나 번호로 보이는 말을 학생 명단까지 넣어 찾는다. 받을 때는 명단을 보지 않았고 그 뒤 명단이 바뀌었을 수도 있다.
  // 프로그램을 깔라고 적힌 스킬이면 켜지 않는다(오류).
  async suspect({kind, id, text, mark}) {
    if (kind !== 'skill') return []
    if (!this.#off().some(o => o.kind === kind && o.id === id && o.text === text && o.mark === mark)) throw new WorkError('이미 지웠거나 바뀐 내용입니다.')
    return (await document({do: 'look', folder: path.join(this.data, '꺼 둔 것', mark), roster: this.roster()})).found
  }
  // 켜거나 끈다. before: 할 수 있는 것을 확인한 뒤, 옮기기 전에 부른다.
  turn({kind, id, text, mark}, on, before) {
    const one = item => item.kind === kind && item.id === id && item.text === text && item.mark === mark
    const {memory, skills, off} = this.learned(), item = (on ? off : [...memory, ...skills]).find(one)
    if (!item) throw new WorkError('이미 지웠거나 바뀐 내용입니다.')
    const here = this.home(kind === 'skill' ? 'skills' : 'memories', id), away = path.join(this.data, '꺼 둔 것', mark || '')
    // 헤르메스는 스킬을 이름으로 찾는다. 옮기다 꺼져 양쪽에 남은 같은 것이면 그대로 이어 한다.
    if (on && kind === 'skill' && !skills.some(one) && this.#skillFiles().some(f => path.basename(f) === 'SKILL.md' && path.basename(path.dirname(f)) === text)) throw new WorkError('같은 이름의 스킬이 이미 켜져 있습니다. 그것을 끄거나 지우면 켤 수 있습니다.')
    // 이름이 같은 에이전트는 목록에 하나만 나온다(roles)
    if (on && ROLE.test(text) && this.roles().some(r => 'role-' + r.seat !== text && r.label === roleOf(item.about)[0])) throw new WorkError('이름이 같은 에이전트가 이미 있어 켜지 않았습니다. 이것을 쓰려면 지금 있는 에이전트를 지운 뒤 받은 파일을 다시 넣어 주세요.')
    before()
    // 옮기다 끊겨도 사라지지 않게, 새 자리에 놓고 적은 다음에 옛것을 지운다.
    if (kind === 'skill') { // 다 베낀 다음에 이름을 붙인다. 반만 베낀 것이 배운 스킬로 보이지 않게
      const to = on ? here : away, half = on ? this.home('skills', '.옮기는 중') : path.join(this.data, '꺼 둔 것', '.옮기는 중')
      for (const old of [half, to]) fs.rmSync(old, {recursive: true, force: true})
      fs.cpSync(on ? away : here, half, {recursive: true}); settle(half); fs.mkdirSync(path.dirname(to), {recursive: true}); fs.renameSync(half, to)
    }
    else if (on) this.#byTeacher(() => this.#remember(text, id))
    if (on && kind === 'skill') fs.cpSync(here, this.#checked('스킬', id), {recursive: true}) // 교사가 읽고 켠 것이라 검사에서 다시 빼지 않는다
    this.#keepOff(on ? off.filter(o => !one(o)) : [...off.filter(o => !one(o)), item])
    if (kind === 'skill') fs.rmSync(on ? away : here, {recursive: true})
    if (kind === 'skill' && !on) fs.rmSync(this.#checked('스킬', id), {recursive: true, force: true}) // 남기면 같은 이름의 새 스킬이 걸렸을 때 끈 글로 되돌린다
    if (kind === 'skill' && !on) this.allow({id}, false) // 끈 스킬은 다시 켜도 스크립트 허락을 새로 받는다
    else if (!on) this.#byTeacher(() => this.#dropMemory(item))
  }
  // 배운 스킬이나 고친 스킬을 파일 하나로 내보낸다. 사람 이름, 연락처, 등록한 학생은 바꿔서 묶는다. target이 없으면 바꿀 말만 찾는다.
  async give({kind, id, text}, target = '', seal = '') {
    const file = this.#skillFiles().find(f => path.basename(f) === 'SKILL.md' && (kind === 'skill' ? path.dirname(f) === id : path.basename(path.dirname(f)) === text))
    if (!file) throw new WorkError('켠 스킬만 내보낼 수 있습니다.')
    return document({do: 'pack', folder: this.home('skills', path.dirname(file)), target, seal, roster: this.roster()})
  }
  // 공개된 스킬을 헤르메스의 스킬 찾기로 찾는다. 찾은 목록과 받은 것은 AI가 보는 헤르메스 홈이 아니라 따로 둔 자리에 놓인다.
  async #seek(command, args) {
    const said = await this.#ask(command, args, {script: SEEK, home: path.join(this.data, SOUGHT), timeout: 180000})
    if (!said) throw new WorkError('스킬 찾는 곳에 이어지지 않았다. 인터넷이 막혔거나 찾는 곳이 답하지 않는다. 잠시 뒤에 다시 하거나, 받아 둔 스킬 파일은 배운 것 화면의 "받은 스킬 넣기"로 넣는다.')
    return JSON.parse(said)
  }
  findSkills(command, words) { fs.mkdirSync(path.join(this.data, SOUGHT), {recursive: true}); return this.#seek(command, ['find', words]) }
  // 번호로 받아 헤르메스의 안전 검사와 파일로 받을 때의 검사를 모두 거친다. 살펴본 것과 들이는 것이 같도록 앱이 켜 있는 동안은 한 번 받은 것을 쓴다.
  async fetchSkill(command, id) {
    if (this.fetched.has(id)) return this.fetched.get(id)
    const folder = path.join(this.data, SOUGHT, '받은 것'), file = path.join(folder, hashOf(id).slice(0, 16) + '.zip')
    fs.mkdirSync(folder, {recursive: true})
    const got = await this.#seek(command, ['get', id, file])
    if (got.why) throw new WorkError({none: '그 번호의 스킬을 받지 못했다. find로 찾은 번호를 그대로 준다. 번호가 맞으면 찾는 곳이 잠시 답하지 않는 것일 수 있다.', bad: '스킬의 파일 이름이 잘못되어 받지 않았다.', danger: `헤르메스의 안전 검사에서 위험해 보이는 내용이 나와 받지 않았다(${(got.notes || []).slice(0, 5).join(', ')}). 다른 스킬을 찾는다.`}[got.why] || '스킬을 받지 못했다.')
    const {name, files} = await document({do: 'unpack', path: file}), skill = {...got, file, name, files, about: aboutOf(files['SKILL.md'].replace(/\r/g, '')), mark: hashOf(JSON.stringify(files))}
    this.fetched.set(id, skill); return skill
  }
  // 받은 스킬은 꺼 둔 채로 넣는다. 교사가 읽어 보고 켜기 전에는 AI가 보지 못한다.
  async take(file) {
    const {name, files, found} = await document({do: 'unpack', path: file}), off = this.#off()
    const used = new Set([...this.#skillFiles().filter(f => path.basename(f) === 'SKILL.md').map(f => path.basename(path.dirname(f))), ...off.map(o => o.text)])
    let text = name
    for (let n = 2; used.has(text); n++) text = `${name}-${n}`
    files['SKILL.md'] = files['SKILL.md'].replace(/^name:.*$/m, `name: ${text}`)
    const id = path.join('shared', text), item = {kind: 'skill', id, text, mark: hashOf(Object.entries(files).map(([at, data]) => [path.join(id, at), hashOf(data)]).sort(([a], [b]) => a < b ? -1 : 1).map(([at, print]) => at + print).join())} // 켠 뒤에 매기는 표시(learned)와 같다. 다르면 켠 순간 화면이 보던 스킬을 잃는다
    for (const [at, data] of Object.entries(files)) { const to = path.join(this.data, '꺼 둔 것', item.mark, at); fs.mkdirSync(path.dirname(to), {recursive: true}); fs.writeFileSync(to, data) }
    this.#keepOff([...off, item])
    return {...item, found}
  }
  #bundled() {
    const list = this.home('skills', '.bundled_manifest')
    return fs.existsSync(list) ? fs.readFileSync(list, 'utf8').split(/\r?\n/).map(l => l.split(':')[0]).filter(Boolean) : []
  }
  // 처음 모양을 따로 둔다. 헤르메스가 기본 스킬을 새 판으로 바꾸면 처음 모양도 새로 잡는다. 그새 에이전트가 고친 것이면 헤르메스가 적은 표시와 달라 옛것을 그대로 둔다.
  #originals(initial = this.#firstSkills(), written) {
    const root = this.home('skills'), list = this.#checked('처음 표시.json'), base = this.#checked('처음 모양'), lines = this.home('skills', '.bundled_manifest')
    const marks = Object.fromEntries(fs.existsSync(lines) ? fs.readFileSync(lines, 'utf8').split(/\r?\n/).filter(Boolean).map(l => l.split(':')) : [])
    // 표시를 적은 파일이 깨졌으면 처음 모양은 그대로 두고 표시만 다시 적는다. 지금 모양으로 다시 잡으면 고친 것을 되돌릴 수 없다
    const first = !fs.existsSync(list), known = first ? {} : load(list, null) || Object.fromEntries(this.#shaped().map(name => [name, marks[name] || '']))
    const names = new Set([...Object.keys(marks), ...initial]), owner = file => file.split(path.sep).find(part => names.has(part))
    const now = this.#skillFiles().filter(owner), past = () => !fs.existsSync(base) ? [] : fs.readdirSync(base, {recursive: true, withFileTypes: true}).filter(f => f.isFile()).map(f => path.relative(base, path.join(f.parentPath, f.name)))
    // 스킬마다 처음 모양 전체를 다시 훑지 않는다.
    const current = Map.groupBy(now, owner), previous = new Set(past()), groups = Map.groupBy(previous, owner)
    const kept = new Map(), data = file => written?.get(this.#checked('스킬', file)) || kept.get(file) || kept.set(file, fs.readFileSync(path.join(root, file))).get(file)
    let dirty = !fs.existsSync(list)
    const remove = file => { fs.rmSync(path.join(base, file)); previous.delete(file) }
    const take = (name, proven) => {
      for (const file of groups.get(name) || []) remove(file)
      for (const file of current.get(name) || []) {
        const checked = this.#checked('스킬', file), bytes = data(file) // 표시를 잰 그 내용을 그대로 남긴다
        this.#writeSkill(path.join(base, file), bytes, written)
        if (proven && !written?.has(checked)) this.#writeSkill(checked, bytes, written)
      }
      known[name] = marks[name] || ''; dirty = true
    }
    // 학교 스킬의 처음 모양은 앱이 넣을 때(#schoolSkills) 적은 것이다. 여기서 지금 모양으로 다시 잡으면 고친 파일이 고치지 않은 것으로 보여 다음 새 판이 덮는다.
    const school = load(this.home('school-agent', '학교 스킬.json'), {})
    for (const name of names) {
      if (name in school) { if (!(name in known)) { known[name] = ''; dirty = true } continue }
      // 헤르메스가 적은 표시와 같으면 헤르메스가 넣은 모양 그대로다. 검사하지 않는다. 기본 스킬 삼백 개를 검사하면 십 분이 넘는다.
      // 전에 표시가 없던 것은 헤르메스가 지금 모양으로 표시를 새로 적은 것일 수 있어 검사한다.
      const fresh = name in marks && known[name] !== marks[name] && known[name] !== '' && this.#dirMark(current.get(name) || [], data) === marks[name]
      if (fresh || first || !(name in known)) take(name, fresh)
    }
    for (const name of Object.keys(known)) if (!names.has(name)) { // 헤르메스가 더는 넣지 않는 스킬
      for (const file of previous) if (file.split(path.sep).includes(name)) remove(file)
      delete known[name]; dirty = true
    }
    if (dirty) { fs.mkdirSync(this.#checked(), {recursive: true}); keep(list, JSON.stringify(known)) }
    const read = file => fs.existsSync(file) ? written?.get(file) || fs.readFileSync(file) : null
    return [...new Set([...now, ...previous])].filter(owner).filter(file => {
      const at = path.join(root, file), original = path.join(base, file), bytes = written?.get(original)
      // 두 사본에 같은 내용을 쓴 경우 #vet에서 실제 파일과 한 번만 견준다.
      if (bytes && bytes === written.get(this.#checked('스킬', file))) return false
      return !fs.existsSync(at) || !fs.existsSync(original) || this.#print(at) !== (bytes ? hashOf(bytes) : this.#print(original))
    })
      .map(file => ({file, name: owner(file), at: path.join(root, file), now: read(path.join(root, file)), first: read(path.join(base, file))}))
  }
  // 헤르메스가 스킬 폴더에 매기는 표시(tools/skills_sync.py의 _dir_hash)와 같은 값
  #dirMark(files, data) {
    const skill = files.find(f => path.basename(f) === 'SKILL.md'), sum = createHash('md5')
    if (!skill) return ''
    const key = f => (process.platform === 'win32' ? f.toLowerCase() : f).split(path.sep).join('\0') // 파이썬도 윈도에서만 대소문자를 가리지 않고 늘어놓는다
    for (const file of [...files].sort((a, b) => key(a) < key(b) ? -1 : 1)) sum.update(path.relative(path.dirname(skill), file)).update(data(file))
    return sum.digest('hex')
  }
  #changedSkills() {
    const found = new Map()
    for (const f of this.#originals()) {
      const lines = data => (data || '').toString('utf8').split(/\r?\n/), known = new Set(lines(f.first)), item = found.get(f.name) || {added: [], gone: 0, marks: []}
      item.added.push(...lines(f.now).filter(l => l.trim() && !known.has(l))); item.gone += !f.now; item.marks.push(f.file + (f.now ? hashOf(f.now) : ''))
      found.set(f.name, item)
    }
    return [...found].map(([name, {added, gone, marks}]) => ({kind: 'changed', id: name, text: name, mark: hashOf(marks.join()),
      about: added.map(l => l.replace(/^[#\s>*-]+|[`*]/g, '')).join(' ').slice(0, 220) || (gone ? `파일 ${gone}개를 지웠습니다.` : '몇 줄을 뺐습니다.')}))
  }
  roster() { return path.join(this.data, '학생 명단.json') }
  #checked(...rest) { return path.join(this.data, '확인한 것', ...rest) }
  // 앱을 처음 쓸 때 있던 스킬. 설치할 때 넣은 것이라 배운 것으로 치지 않는다.
  // 스킬 파일의 지문. 크기와 바뀐 때가 그대로면 전에 잰 것을 쓴다. 앱을 다시 켜도 이어 쓰게 파일로 둔다.
  // 파일 수백 개를 네 자리에서 견주어, 매번 읽으면 기억이 한 줄 바뀔 때마다 앱 전체가 몇 초씩 멈춘다. 백신이 여는 파일마다 살피는 PC에서는 더 길다.
  #print(file, read = hash) {
    const list = this.#checked('지문.json')
    if (!this.prints) { this.prints = new Map(); try { this.prints = new Map(Object.entries(JSON.parse(fs.readFileSync(list, 'utf8')))) } catch {} }
    const asked = Date.now(), {mtimeMs, ctimeMs, size} = fs.statSync(file), at = [mtimeMs, ctimeMs, size].join(), old = this.prints.get(file)
    if (old?.[0] === at) return old[1]
    const now = read(file)
    if (asked - Math.max(mtimeMs, ctimeMs) > 100) { this.prints.set(file, [at, now]); this.printed = true } // 방금 바뀐 파일은 같은 시각에 또 바뀔 수 있어 적어 두지 않는다
    return now
  }
  #keepPrints() {
    if (!this.printed) return
    this.printed = false
    for (const file of this.prints.keys()) if (!fs.existsSync(file)) this.prints.delete(file)
    fs.mkdirSync(this.#checked(), {recursive: true}); fs.writeFileSync(this.#checked('지문.json'), JSON.stringify(Object.fromEntries(this.prints)))
  }
  // 앱이나 헤르메스가 넣은 모양 그대로인 스킬인지. name은 AI가 부른 이름(묶음/이름)이다. 처음 모양이 없거나 한 파일이라도 다르면 배운 것으로 본다.
  untouched(name) {
    const last = name.split(/[/\\:]/).at(-1), files = this.#skillFiles().filter(f => path.dirname(f).split(path.sep).includes(last))
    const same = file => { const first = this.#checked('처음 모양', file); return fs.existsSync(first) && this.#print(first) === this.#print(this.home('skills', file)) }
    return files.length > 0 && files.every(same)
  }
  // 처음 모양을 남겨 둔 스킬의 이름
  #shaped() {
    const base = this.#checked('처음 모양')
    return !fs.existsSync(base) ? [] : fs.readdirSync(base, {recursive: true}).filter(f => path.basename(f) === 'SKILL.md').map(f => path.basename(path.dirname(f)))
  }
  #writeSkill(file, data, written) {
    fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, data)
    written?.set(file, data)
  }
  #firstSkills(written) {
    const list = this.#checked('처음 스킬.json'), root = this.home('skills')
    if (fs.existsSync(list)) {
      const listed = load(list, null) || this.#shaped() // 깨졌으면 처음 모양을 둔 것이 처음부터 있던 스킬이다. 지금 있는 것으로 다시 잡으면 배운 스킬이 처음 것이 된다
      if (!fs.existsSync(list)) keep(list, JSON.stringify(listed))
      return listed
    }
    const names = []
    for (const file of this.#skillFiles()) {
      this.#writeSkill(this.#checked('스킬', file), fs.readFileSync(path.join(root, file)), written)
      if (path.basename(file) === 'SKILL.md') names.push(path.basename(path.dirname(file)))
    }
    fs.mkdirSync(this.#checked(), {recursive: true}); keep(list, JSON.stringify(names))
    return names
  }
  // 앱에 든 학교 업무 스킬이 있는 곳. 이름 가리기(pseudonymize)는 앱이 하므로 뺀다.
  #sources() {
    return [path.join(SCHOOL, 'skills'), path.join(__dirname, 'hermes', 'skills')].filter(fs.existsSync).flatMap((root, n) => fs.readdirSync(root).filter(name => name !== 'pseudonymize' && fs.existsSync(path.join(root, name, 'SKILL.md')))
      .map(name => ({name, from: path.join(root, name), more: !n && path.join(SCHOOL, name, 'references')})))
  }
  // 스킬 화면에 보일 처음부터 든 스킬. 엔진을 켜기 전에도 답한다.
  school() { return this.#sources().map(({name, from}) => ({id: name, about: fs.readFileSync(path.join(from, 'SKILL.md'), 'utf8').match(/^description:\s*["']?(.+?)["']?\s*$/m)?.[1] || ''})) }
  // 학교 업무 스킬을 앱이 엔진에 넣는다. 새 판이 오면 파일마다 바꾸되, 교사나 에이전트가 고친 파일은 둔다.
  #schoolSkills(written) {
    // hwpx-school의 스킬과 앱이 직접 가진 스킬. setuk은 해마다 바뀌는 기재요령이라 고쳐져 있어도 앱의 것으로 되돌린다.
    const list = this.#checked('처음 스킬.json'), record = this.home('school-agent', '학교 스킬.json')
    const names = new Set(this.#firstSkills(written)), placed = load(record, {}), before = JSON.stringify([[...names], placed])
    const files = dir => !dir || !fs.existsSync(dir) ? [] : fs.readdirSync(dir, {recursive: true, withFileTypes: true}).filter(f => f.isFile() && !f.parentPath.includes('__pycache__')).map(f => path.relative(dir, path.join(f.parentPath, f.name))).sort()
    // 스킬이 읽으라는 문법 문서가 엔진 폴더(스킬과 같은 이름)의 references에 있으면 스킬 폴더에 함께 넣는다. AI는 스킬 폴더 밖을 읽지 못한다.
    const parts = (from, more) => Object.fromEntries([...files(from).map(f => [f, path.join(from, f)]), ...files(more).map(f => [path.join('references', f), path.join(more, f)])].sort(([a], [b]) => a < b ? -1 : 1))
    const mark = (set, read) => hashOf(Object.entries(set).map(([f, at]) => f + this.#print(at, read)).join())
    for (const {name, from, more} of this.#sources()) {
      const at = path.join('school', name), now = this.home('skills', at)
      const set = parts(from, more), loaded = new Map()
      const data = file => loaded.get(file) || loaded.set(file, fs.readFileSync(file)).get(file)
      const fresh = mark(set, file => hashOf(data(file)))
      const base = this.#checked('처음 모양', at), same = (a, b) => fs.existsSync(a) && fs.existsSync(b) && this.#print(a) === this.#print(b)
      if (placed[name] === fresh && fs.existsSync(now) && fs.existsSync(base) && (name !== 'setuk' || mark(parts(now)) === fresh)) continue // 앱의 판이 그대로다. 고쳐 쓴 것도 그대로 둔다
      // 새 판은 파일마다 넣는다. 앱이 넣은 모양 그대로인 파일은 새 판으로 바꾸고 새로 생긴 파일은 더하며, 교사나 에이전트가 고친 파일과 따로 넣은 파일은 둔다.
      // 폴더째 견주면 한 줄만 고쳐도 새 판의 파일(문법 문서 등)이 영영 들어오지 못한다. 앱이 넣은 모양을 모르는 파일(기록 없이 있던 것)은 고친 것으로 본다.
      if (name === 'setuk') for (const dir of [now, this.#checked('스킬', at)]) fs.rmSync(dir, {recursive: true, force: true}) // 기재요령은 옛 파일이 섞이지 않게 통째로 앱의 것이다
      for (const f of files(now)) if (!(f in set) && same(path.join(now, f), path.join(base, f))) for (const old of [path.join(now, f), this.#checked('스킬', at, f)]) fs.rmSync(old, {force: true}) // 새 판에서 빠진 파일
      for (const [f, from] of Object.entries(set)) {
        const here = path.join(now, f)
        if (fs.existsSync(here) && !same(here, path.join(base, f)) && name !== 'setuk') continue
        this.#writeSkill(here, data(from))
        this.#writeSkill(this.#checked('스킬', at, f), data(from), written)
      }
      fs.rmSync(base, {recursive: true, force: true}) // 처음 모양은 새 판이다. 고친 것을 되돌리면 새 판이 된다
      for (const [f, from] of Object.entries(set)) this.#writeSkill(path.join(base, f), data(from), written)
      placed[name] = fresh; names.add(name)
    }
    if (JSON.stringify([[...names], placed]) !== before) {
      fs.mkdirSync(path.dirname(record), {recursive: true}); keep(list, JSON.stringify([...names])); keep(record, JSON.stringify(placed))
    }
    return names
  }
  #skillFiles() {
    const root = this.home('skills')
    return !fs.existsSync(root) ? [] : fs.readdirSync(root, {recursive: true, withFileTypes: true}).filter(f => f.isFile())
      .map(f => path.relative(root, path.join(f.parentPath, f.name))).filter(f => !f.startsWith('.') && !f.includes('__pycache__'))
  }
  // 지난번에 확인한 뒤로 새로 생기거나 바뀐 기억과 스킬을 검사한다. 학생 정보가 있으면 빼거나 전 모양으로 돌린다. 검사하지 못하면 AI를 부르지 않는다.
  // 지난번에 검사한 뒤로 기억과 스킬이 그대로면 다시 보지 않는다. 파일 수백 개를 읽는 데 1초가 넘게 걸리고, 말할 때마다 두 번 부른다.
  // 내역은 검사를 마친 뒤에 적는다. 검사가 뺀 글(학생 정보, 누르지 않은 학교 규칙)은 AI가 더한 것으로도 남기지 않는다.
  // skip: 교사가 지금 고치고 있는 스킬. 켠 모양 그대로면 끄지 않고, 고친 뒤에 본다.
  vet(skip = '') {
    return this.vetting = (this.vetting || Promise.resolve()).catch(() => {}).then(async () => {
      if (this.vetted === undefined) this.vetted = this.#lastVetted()
      const at = this.mark(true), rest = mark => mark?.split('/')[0]
      if (this.vetted === at) return this.#history('AI'), 0
      const hide = this.#dropping = new Set()
      try {
        const removed = await this.#vet(rest(at) === rest(this.vetted), skip)
        this.#keepPrints(); this.vetted = !skip && this.mark(true) === at ? at : ''
        this.#history('AI', hide) // 검사하지 못했으면 내역도 적지 않는다(검사하지 않은 글이 남지 않게)
        try { this.#keepVetted() } catch (error) { console.error(error) } // 적지 못하면 다음에 켤 때 처음부터 볼 뿐이다
        return removed
      } finally { this.#dropping = null }
    })
  }
  // 마지막으로 검사한 때의 모양을 파일로도 둬, 앱을 다시 켰을 때 그대로면 스킬 파일 수백 개를 다시 견주지 않는다. 켜는 동안 앱 전체를 세우던 일이다.
  // 앱에 든 스킬이나 이 파일(검사하는 법)이 바뀐 새 판이면 처음부터 본다.
  #shipped() { return this.shipped ??= hashOf(hash(__filename) + this.#sources().flatMap(({from, more}) => [from, more]).filter(dir => dir && fs.existsSync(dir)).flatMap(dir => fs.readdirSync(dir, {recursive: true, withFileTypes: true}).filter(f => f.isFile()).map(f => { const file = path.join(f.parentPath, f.name), {mtimeMs, size} = fs.statSync(file); return [file, mtimeMs, size].join() })).join('\n')) }
  #lastVetted() { try { const {at, shipped} = JSON.parse(fs.readFileSync(this.#checked('검사한 때.json'), 'utf8')); return shipped === this.#shipped() ? at : '' } catch { return '' } }
  #keepVetted() { const file = this.#checked('검사한 때.json'); fs.mkdirSync(this.#checked(), {recursive: true}); keep(file, JSON.stringify({at: this.vetted, shipped: this.#shipped()})) }
  #dropping = null
  shelved = [] // 검사가 꺼 둔 스킬과 에이전트의 이름. 다음 답에서 교사에게 한 번 알린다
  dropped = 0 // 검사가 뺀 기억과 되돌린 스킬의 수. 일을 시작하기 전이나 뒤에서 살필 때 뺀 것도 다음 답에서 알린다
  // memoryOnly: 지난번에 검사한 뒤로 기억만 바뀌었다. 스킬과 명단은 그때 본 그대로라 스킬 파일은 다시 열어 견주지 않는다.
  async #vet(memoryOnly, skip) {
    const written = new Map(), first = memoryOnly ? new Set() : this.#schoolSkills(written), originals = memoryOnly ? [] : this.#originals(first, written)
    // 학생 명단이나 교사가 가려 달라고 한 말이 바뀌면 전에 검사한 기억과 스킬도 다시 본다.
    const hide = this.hidden(), roster = fs.existsSync(this.roster()) ? this.#print(this.roster()) : ''
    this.syncGuard(hide)
    const seen = this.#checked('기억.json'), listed = this.#checked('명단.txt'), mark = hide.length ? roster + ':' + hashOf(JSON.stringify(hide)) : roster
    const same = (fs.existsSync(listed) ? fs.readFileSync(listed, 'utf8') : '') === mark, known = new Set(same ? load(seen, []) : [])
    const memory = this.memory(), root = this.home('skills'), bundled = new Set(this.#bundled())
    // 학교 규칙은 전에 검사한 기억도 모두 본다. 학생 정보 검사를 지났다는 것이 교사가 저장을 눌렀다는 뜻은 아니다.
    const rules = new Set(this.#rules()), loose = memory.filter(m => RULE.test(m.text) && !rules.has(hashOf(m.text)))
    for (const item of loose) { this.#dropping?.add(item.text); this.#dropMemory(item); this.held(item.text) }
    const items = memory.filter(m => !loose.includes(m) && !known.has(hashOf(m.text)))
    // 배운 스킬과 고친 기본 스킬은 지금 명단으로 검사한 그 모양인지 따로 적어 둔다. 확인해 둔 모양이 있어도 지금 명단으로 본 것이 아니면
    // (명단을 넣기 전에 확인했거나, 꺼 두었다 켰거나, 받은 것이거나, 이 기록이 없던 판에서 확인한 것) 다시 보고, 걸리면 그 모양으로 되돌리지 않는다.
    // 처음 모양 그대로인 기본 스킬 수백 개는 보지 않는다.
    const ledger = this.#checked('명단 검사.json'), was = load(ledger, {}), files = was.mark === mark ? was.files || {} : {}
    const changed = new Set(originals.filter(f => f.now).map(f => f.file))
    const mine = file => changed.has(file) || !file.split(path.sep).some(part => first.has(part) || bundled.has(part)), listedOk = (file, at) => files[file] === this.#print(at)
    for (const file of memoryOnly ? [] : this.#skillFiles()) {
      const now = path.join(root, file), kept = this.#checked('스킬', file), bytes = written.get(kept)
      if (bytes && bytes === written.get(this.#checked('처음 모양', file))) {
        if (fs.readFileSync(now).equals(bytes)) continue
        changed.add(file) // 사본을 쓰는 사이 원본이 바뀌었다. 고친 기본 스킬처럼 검사한다.
      }
      if (!fs.existsSync(kept) || this.#print(now) !== this.#print(kept)) { const data = fs.readFileSync(now); items.push({kind: 'skill', file, now, kept, data, text: file + '\n' + data.toString('utf8'), before: fs.existsSync(kept) ? file + '\n' + fs.readFileSync(kept, 'utf8') : '', trusted: fs.existsSync(kept) && listedOk(file, kept)}) }
      else if (mine(file) && !listedOk(file, now) && !(skip && file.startsWith(skip + path.sep))) { const data = fs.readFileSync(now), text = file + '\n' + data.toString('utf8'); items.push({kind: 'skill', file, now, kept, data, text, before: text}) }
    }
    written.clear() // 비동기 검사 뒤에는 방금 쓴 사본이라도 다시 확인한다
    const keepLedger = () => { fs.mkdirSync(this.#checked(), {recursive: true}); keep(ledger, JSON.stringify({mark, files})) }
    if (!items.length) { if (!same) { fs.rmSync(seen, {force: true}); fs.writeFileSync(listed, mark) } if (was.mark !== mark) keepLedger(); if (loose.length) this.undone(); return 0 }
    let undone = loose.length > 0
    // 지금 명단으로 보지 않은 확인 모양도 함께 본다. 걸리지 않으면 고친 것이 걸렸을 때 그리로 되돌린다.
    const doubt = items.filter(i => i.kind === 'skill' && i.before && !i.trusted && fs.existsSync(i.kept) && this.#print(i.kept) !== this.#print(i.now))
    const asked = [...items.map(i => [i.text, i.before || '']), ...doubt.map(i => [i.before, i.before])]
    const bad = new Set((await this.guard.scan(asked.map(a => a[0]), asked.map(a => a[1]))).bad)
    // 명단의 이름처럼 고치기 전부터 있던 말도 건다. 되돌릴 사본도 같은 기준으로 본다.
    asked.forEach(([text], n) => { if (hide.some(word => text.includes(word))) bad.add(n) })
    doubt.forEach((item, n) => { item.trusted = !bad.has(items.length + n) })
    let removed = 0
    // 배운 스킬이 걸렸는데 돌아갈 모양이 없으면 지우지 않고 끈다. 이름 찾기는 틀릴 때가 있고, 교사가 읽어 보고 켠 것일 수도 있다.
    const stuck = items.filter((item, n) => bad.has(n) && item.kind === 'skill' && !item.trusted); let off = 0
    for (const {id, text} of stuck.length ? this.learned().skills : []) {
      const seen = fs.existsSync(this.#checked('스킬', id, 'SKILL.md')) // 전에 살핀 스킬에 새로 생긴 파일만 걸렸으면 그 파일만 뺀다
      if (!stuck.some(item => item.file.startsWith(id + path.sep) && (item.before || !seen))) continue
      if (seen) { const at = path.join(root, id); fs.rmSync(at, {recursive: true, force: true}); fs.cpSync(this.#checked('스킬', id), at, {recursive: true}) } // 아직 살피지 않은 글은 남기지 않는다. 처음 생긴 스킬은 돌아갈 글이 없어 그대로 끈다
      const mark = this.learned().skills.find(s => s.id === id)?.mark; if (!mark) continue // 이 스킬을 담은 스킬을 끄며 함께 옮겼다
      const name = this.roles().find(r => r.skill === text)?.title || text
      off++; if (!this.shelved.includes(name)) this.shelved.push(name) // 끄면 에이전트 목록에서 빠지니 이름을 먼저 읽는다
      this.turn({kind: 'skill', id, text, mark}, false, () => {}) // 끄면 아래에서는 없는 파일이라 지나간다
      for (const file of Object.keys(files)) if (file.startsWith(id + path.sep)) delete files[file]
      removed++; undone = true; this.off(text)
    }
    // 돌아갈 모양이 있는 스킬이면 그 글은 아래에서 제자리로 돌리고, 걸린 글은 꺼 둔 채 남긴다. 같은 이름으로 새로 만든 것과 고친 것을 가를 수 없어 둘 다 그렇게 한다.
    const redone = items.filter((item, n) => bad.has(n) && item.trusted).map(item => item.file)
    for (const {id, text, mark} of redone.length ? this.learned().skills.filter(s => redone.includes(path.join(s.id, 'SKILL.md'))) : []) {
      fs.cpSync(path.join(root, id), path.join(this.data, '꺼 둔 것', mark), {recursive: true})
      this.#keepOff([...this.#off().filter(o => o.mark !== mark), {kind: 'skill', id, text, mark}])
      const name = this.roles().find(r => r.skill === text)?.title || text
      off++; if (!this.shelved.includes(name)) this.shelved.push(name); this.off(text)
    }
    for (const [n, item] of items.entries()) {
      if (item.kind === 'skill' && !fs.existsSync(item.now)) continue // 살피는 사이 교사가 지웠거나 껐다. 사본을 남기거나 되살리지 않는다
      if (item.kind === 'memory') {
        if (bad.has(n)) { this.#dropping?.add(item.text); this.#dropMemory(item); removed++; undone = true } else known.add(hashOf(item.text))
      } else if (!bad.has(n)) { fs.mkdirSync(path.dirname(item.kept), {recursive: true}); fs.writeFileSync(item.kept, item.data); if (mine(item.file)) files[item.file] = this.#print(item.kept) } // 검사하는 사이 바뀌었으면 다음에 다시 검사된다
      else {
        undone = true
        // 지금 명단으로 본 확인 모양이면 그리로, 아니면 처음 모양으로 돌리거나 지운다. 확인해 둔 모양도 맞춰야 같은 글이 다시 생겼을 때 검사를 건너뛰지 않는다.
        // 처음 모양은 앱과 헤르메스가 넣은 글이라 검사한 것으로 친다.
        const back = item.trusted ? item.kept : this.#checked('처음 모양', item.file)
        for (const file of back === item.kept ? [item.now] : [item.now, item.kept]) { if (fs.existsSync(back)) { fs.mkdirSync(path.dirname(file), {recursive: true}); fs.copyFileSync(back, file) } else fs.rmSync(file, {force: true}) }
        if (fs.existsSync(item.now)) files[item.file] = this.#print(item.now); else delete files[item.file]
        if (!item.file.split(path.sep).some(part => bundled.has(part))) removed++
      }
    }
    this.dropped += removed - off
    keep(seen, JSON.stringify([...known])); fs.writeFileSync(listed, mark); keepLedger()
    if (undone) this.undone()
    return removed
  }
  #dropMemory({id, text}) {
    const file = this.home('memories', id)
    keep(file, fs.readFileSync(file, 'utf8').split(/\r?\n§\r?\n/).filter(t => t.trim() !== text).join('\n§\n'))
    if (RULE.test(text)) this.#rules(list => list.filter(h => h !== hashOf(text)))
  }
  // 교사가 기억 하나를 고쳐 쓴다. 놓인 자리는 그대로 둔다. 교사가 쓴 것이라 학교 규칙이면 저장을 누른 것으로 친다.
  rewrite({id, text}, next, before) {
    const all = this.memory()
    if (!all.some(m => m.id === id && m.text === text)) throw new WorkError('이미 지웠거나 바뀐 내용입니다.')
    if (next === text) return
    if (all.some(m => m.text === next)) throw new WorkError('같은 기억이 이미 있습니다.')
    // 학교 규칙은 묻는 상자에서 저장을 눌러야 생긴다. 고쳐 쓰면서 다른 기억을 규칙으로 만들거나 규칙을 다른 것으로 바꾸지 못한다.
    if (RULE.test(next) !== RULE.test(text) || RULE.test(next.replace(RULE, ''))) throw new WorkError('[학교 규칙] 표시는 고쳐 쓰면서 넣거나 뺄 수 없습니다.')
    before()
    this.#byTeacher(() => this.#rewrite(id, text, next))
  }
  #rewrite(id, text, next) {
    const file = this.home('memories', id), rule = RULE.test(next)
    // 어디서 끊겨도 기억에 있는 규칙은 승인 목록에 있게, 새 글을 먼저 승인하고 기억을 바꾼 뒤 옛 승인을 뺀다.
    if (rule) this.#rules(list => [...new Set([...list, hashOf(next)])])
    keep(file, fs.readFileSync(file, 'utf8').split(/\r?\n§\r?\n/).map(t => t.trim() === text ? next : t).join('\n§\n'))
    if (rule) this.#rules(list => list.filter(h => h !== hashOf(text)))
  }
  // 교사가 고친 스킬의 새 SKILL.md. 이름 같은 머리말은 그대로 두고 설명 한 줄과 본문만 바꾼다. 딸린 파일은 건드리지 않는다.
  skillText({id, mark}, {about, body}) {
    if (!this.learned().skills.some(s => s.id === id && s.mark === mark)) throw new WorkError('그새 지웠거나 바뀐 스킬입니다. 다시 열어 고쳐 주세요.')
    const file = path.join(id, 'SKILL.md'), before = fs.readFileSync(this.home('skills', file), 'utf8'), old = before.replace(/\r/g, '')
    let head = old.match(HEAD)?.[0] || ''
    // 작은따옴표로 감싸 쌍점이 있어도 머리말이 깨지지 않게 한다.
    const said = about.replace(/'/g, '’')
    if (about !== aboutOf(old)) {
      head = head.replace(ABOUT, () => `description: '${said}'\n`)
      if (aboutOf(head) !== said) throw new WorkError('이 스킬은 설명을 여기서 고칠 수 없습니다. 설명은 그대로 두고 저장하거나 말로 시켜 주세요.')
    }
    return {file, before, next: `${head}${head && '\n'}${body}\n`}
  }
  // 살핀 글을 적는다. 살피는 사이 AI가 스킬을 고쳤으면 덮지 않는다. 새 모양(mark)을 돌려준다.
  rewriteSkill({id, mark}, next, before) {
    if (!this.learned().skills.some(s => s.id === id && s.mark === mark)) throw new WorkError('그새 지웠거나 바뀐 스킬입니다. 다시 열어 고쳐 주세요.')
    before()
    this.#keepText(id, fs.readFileSync(this.home('skills', id, 'SKILL.md'), 'utf8'), next)
    return this.learned().skills.find(s => s.id === id).mark
  }
  // before: 지울 것이 맞으면, 지우기 전에 부른다.
  forget({kind, id, text, mark, off}, before) {
    if (off) {
      const all = this.#off(), rest = all.filter(o => o.id !== id || o.text !== text || o.mark !== mark)
      if (rest.length === all.length) throw new WorkError('이미 지웠거나 바뀐 내용입니다.')
      this.#keepOff(rest)
      if (kind === 'skill') { fs.mkdirSync(path.join(this.data, '지운 것'), {recursive: true}); fs.renameSync(path.join(this.data, '꺼 둔 것', mark), path.join(this.data, '지운 것', `${path.basename(id)}-${Date.now()}`)); if (!fs.existsSync(this.home('skills', id))) fs.rmSync(this.#checked('스킬', id), {recursive: true, force: true}) } // 같은 이름을 켜 두었으면 그 확인은 남긴다
      return
    }
    if (!this.learned()[{skill: 'skills', changed: 'changed'}[kind] || 'memory'].some(item => item.id === id && item.text === text && item.mark === mark)) throw new WorkError('이미 지웠거나 바뀐 내용입니다.')
    before()
    const kept = path.join(this.data, '지운 것')
    fs.mkdirSync(kept, {recursive: true})
    if (kind === 'changed') {
      const put = (file, data) => { if (data) { fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, data) } else fs.rmSync(file, {force: true}) }
      const stamp = `${id}-${Date.now()}`
      for (const f of this.#originals().filter(f => f.name === id)) {
        if (f.now) put(path.join(kept, stamp, f.file), f.now)
        put(f.at, f.first); put(this.#checked('스킬', f.file), f.first) // 확인한 모양도 맞춰야 다음 검사에서 고친 것으로 돌아가지 않는다
      }
      return
    }
    if (kind === 'skill') return this.allow({id}, false), fs.cpSync(this.home('skills', id), path.join(kept, `${path.basename(id)}-${Date.now()}`), {recursive: true}), fs.rmSync(this.home('skills', id), {recursive: true}), fs.rmSync(this.#checked('스킬', id), {recursive: true, force: true}) // 확인해 둔 사본도 지운다. 남기면 옮길 때 따라가고 같은 이름의 새 스킬로 되살아날 수 있다
    this.#byTeacher(() => this.#dropMemory({id, text}))
  }
  // 앞은 스킬과 명단, 말투의 지문이고 빗금 뒤는 기억의 지문이다. 둘 가운데 무엇이 바뀌었는지 vet이 가른다.
  // sure: 방금 바뀐 파일은 크기와 시각이 같은 채로 또 바뀔 수 있다. 그런 것이 있으면 어느 것과도 같지 않은 값을 내어, 검사했다고 적지 않고 다음에 다시 본다.
  mark(sure = false) {
    // 말투를 고치거나 처음대로 돌리면 옛 글로 미리 열어 둔 대화도 새로 연다.
    const soul = this.home('SOUL.md'), print = file => { const now = Date.now(), at = fs.statSync(file, {throwIfNoEntry: false}); return at && sure && now - Math.max(at.mtimeMs, at.ctimeMs) <= 100 ? randomUUID() : at ? [at.mtimeMs, at.ctimeMs, at.size].join() : '' }
    const skills = this.#skillFiles().map(f => { return [f, print(this.home('skills', f))] })
    return hashOf(skills.join() + print(this.roster()) + JSON.stringify(this.hidden()) + (fs.existsSync(soul) ? hash(soul) : '')) + '/' + hashOf(this.memory().map(m => m.text).join('\n'))
  }
}

module.exports = {Hermes, GUARD, UV}
