// 앱만 쓰는 헤르메스의 자리. 설정, 거르는 확장, 배운 기억과 스킬을 다룬다. 대화는 line.cjs가 한다.
const {spawn} = require('node:child_process')
const {createHash, randomBytes, randomUUID} = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const {ALLOWED, OPEN} = require('./line.cjs')
const {Shell} = require('./shell.cjs')
const {claude} = require('./ais.cjs')
const {ENGINE, PYTHON, SCHOOL, WorkError, hashOf, hash, document, BUNDLED} = require('./document.cjs')

const UV = BUNDLED ? path.join(path.dirname(PYTHON), '..', 'box', 'uv') : process.env.SCHOOL_BOX_UV // 보호를 끈 일의 명령에서 파이썬을 부르는 도구. 교사가 깐 것이 먼저다

// 도구 목록은 line.cjs에 있다. 지난 대화 찾기는 뺐다. 가명이 일마다 달라서, 다른 일의 "[학생1]"이 이 일의 다른 학생으로 되돌아갈 수 있다.
// 기억과 스킬은 저장 직전에 확장(hermes/school-guard)이 검사하고, 앱이 AI를 부르기 전과 후에 새로 저장된 것을 한 번 더 검사한다(vet).
// 학교 규칙도 같다. 확장이 저장을 막고 넘겨주지만, 어느 길로든 교사가 누르지 않은 규칙이 기억에 적혀 있으면 앱이 빼고 묻는다.
const RULE = /\[\s*학교\s*규칙\s*\]/ // 글 어디에 있든 본다. 취향 뒤에 규칙을 붙여 한 항목으로 적을 수 있다
const GUARD = path.join(__dirname, 'hermes', 'school-guard'), CLAUDE = path.join(__dirname, 'hermes', 'claude-subscription-directsdk-experimental')
const ASK = path.join(__dirname, 'hermes', 'athena-ais.py') // 헤르메스에 연결할 수 있는 AI와 그 모델을 묻는 글
const ROLE = /^role-[a-z0-9][a-z0-9-]{0,30}$/, ROLES = {data: ['자료', '자료를 찾고 읽기'], docs: ['문서', '문서를 만들고 고치기'], review: ['검토', '문서와 숫자를 검사하기']} // 담당 스킬의 이름과 기본 담당 셋
const PROGRAMS = {'.py': 'python', '.js': 'node', '.mjs': 'node', '.cjs': 'node'} // 격리 자리에서 돌릴 수 있는 스크립트
const LISTS = {python: 'requirements.txt', node: 'package.json'} // 그 스크립트에 필요한 부품의 목록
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

const SOUL = path.join(__dirname, 'hermes', 'SOUL.md') // 앱이 넣는 아테나의 SOUL
const HEAD = /^---\n[^]*?\n---\n/ // SKILL.md의 머리말
const ABOUT = /^description:(.*\n(?:(?![\w-]+:|---\n).*\n)*)/m // 머리말의 설명. 여러 줄이면 다음 항목 앞까지
const aboutOf = text => (text.match(HEAD)?.[0].match(ABOUT)?.[1] || '').trim().replace(/^[>|][-+\d]*\s*\n/, '').replace(/\s+/g, ' ').trim().replace(/^["']?(.+?)["']?$/, '$1')
class Hermes {
  // data: 앱의 자료 폴더. deskRoot: AI가 쓰는 폴더. undone: 검사에서 걸려 배운 것을 되돌렸을 때 부른다. held: 교사가 누르지 않았는데 적혀 있어 뺀 학교 규칙을 넘긴다.
  constructor({data, deskRoot, guard, undone, held = () => {}, hidden = () => []}) { Object.assign(this, {data, deskRoot, guard, undone, held, hidden, revoked: new Map(), shell: new Shell(path.join(data, 'shell'))}) }
  // 헤르메스는 홈 폴더 자리를 AI에게 알려 준다. 윈도 사용자 이름이 나가지 않게 다른 자리를 준다.
  // 문서 도구는 AI가 아니라 이 PC에서 도는 것이라 진짜 홈을 쓴다.
  // 헤르메스를 부르기 전에 늘 지나는 곳이라 SOUL도 여기서 넣는다. 헤르메스가 먼저 켜지면 자기 기본 글을 넣어 버린다
  env() {
    const home = path.join(this.deskRoot, 'home'); this.soul()
    const all = claude.env(), at = Object.keys(all).find(name => /^path$/i.test(name)) || 'PATH' // 윈도에서는 이름이 Path다. 하나만 두어야 한다
    return {...all, ...(UV && {[at]: all[at] + path.delimiter + UV}), USERPROFILE: home, HOME: home, HERMES_HOME: this.home(), ...(this.shell.own && {HERMES_GIT_BASH_PATH: this.shell.bash})}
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
  // 켜는 데 사십 초쯤 걸리므로 앱이 뜨자마자 시작해 기억 검사와 겹친다. 끝나면(되든 안 되든) 풀리고, 안 됐으면 첫 대화가 평소대로 켠다.
  wake(command) {
    const [program, ...before] = [].concat(command)
    return this.waking ??= new Promise(resolve => { this.waker = spawn(program, [...before, 'gateway', 'attach', '--start', '--timeout', '120'], {env: this.env(), windowsHide: true, stdio: 'ignore', timeout: 150000}).on('close', resolve).on('error', resolve) })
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
  // 헤르메스에 묻는 글(hermes/athena-ais.py)을 돌리고 적힌 것을 준다. 앱에 묶어 넣은 헤르메스의 파이썬으로만 묻고, 따로 깐 헤르메스(개발용)이거나 안 되면 null이다.
  #ask(command, args) {
    const [program, ...before] = [].concat(command)
    if (!before.includes('hermes_cli.main')) return Promise.resolve(null)
    return new Promise(resolve => {
      const child = spawn(program, ['-X', 'utf8', '-c', fs.readFileSync(ASK, 'utf8'), ...args], {env: {...this.env(), PYTHONIOENCODING: 'utf-8'}, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], timeout: 60000})
      let said = ''
      child.stdout.setEncoding('utf8').on('data', text => { said += text })
      child.on('error', () => resolve(null)).on('close', code => resolve(code === 0 ? said.trim().split('\n').at(-1) : null))
    })
  }
  // 헤르메스가 연결할 수 있다고 하는 AI 모두. [{id, name, kind(login 로그인, key API 키, address 직접 넣는 주소, pc 이 PC의 클라우드 계정), on, model(헤르메스가 고르는 기본 모델), address, ask(주소를 묻는지: need, may)}]
  // 명단과 이름, 모델은 헤르메스가 주는 그대로다. ChatGPT와 Claude 구독은 앱이 따로 다뤄 여기에 없다. 알 수 없으면 null이다.
  async others(command) { try { return JSON.parse(await this.#ask(command, ['list'])) } catch { return null } }
  async models(command, id) { try { return JSON.parse(await this.#ask(command, ['models', id])).filter(m => typeof m === 'string') } catch { return [] } }
  // 헤르메스의 설정 기능(hermes serve)을 잠깐 켜서 쓴다. 헤르메스 데스크톱이 연결, 키, 로그인을 맡기는 바로 그 서버다. 화면은 없고 이 PC 안에서만 듣고 암호 없이는 받지 않는다(같은 윈도 사용자의 헤르메스 프로그램은 붙을 수 있어, 쓰는 동안만 켠다).
  // 로그인 주고받기, 키와 주소 넣고 지우기, 계정 빼기는 AI마다 다른데 그것을 헤르메스가 한다. 앱은 다시 짜지 않는다. ask(method, path, body)는 답을 주고, 헤르메스가 거절하면 그 까닭을 든 WorkError를 던진다.
  async #served(command, run, held = false) {
    const [program, ...before] = [].concat(command), token = randomBytes(24).toString('hex')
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
        if (!answer.ok) throw Object.assign(new WorkError(typeof told.detail === 'string' ? told.detail : '연결을 저장하지 못했습니다.'), {status: answer.status})
        return told
      })
    } finally { child.kill(); if (this.serving === child) this.serving = null }
  }
  // 그 AI의 키와 주소를 헤르메스가 두는 이름. 헤르메스의 키 목록(/api/env)이 AI마다 알려 준다.
  async #slots(ask, id) {
    const mine = Object.entries(await ask('GET', '/api/env')).filter(([, slot]) => slot.provider === id)
    return {key: mine.find(([, slot]) => slot.is_password && slot.provider_primary)?.[0], address: mine.find(([name, slot]) => !slot.is_password && name.endsWith('_BASE_URL'))?.[0], set: mine.filter(([, slot]) => slot.is_set).map(([name]) => name)}
  }
  // 목록의 AI에 연결한다. 로그인은 헤르메스가 준 주소를 브라우저로 열고(open) 옮겨 적을 번호를 알린다(say). 키와 주소는 헤르메스가 제 자리에 둔다.
  // 이 PC의 클라우드 계정을 쓰는 곳(pc)은 헤르메스가 그 계정을 찾았을 때만 된다. 결과는 done, late, failed 가운데 하나고, 헤르메스가 까닭을 적어 거절하면 그 까닭을 던진다.
  async join(command, {id, kind, on}, {key = '', address = '', model = ''}, open, say) {
    this.cancel(); this.guarded()
    if (kind === 'pc') return on ? 'done' : 'failed'
    let over = false, stop = () => {}
    this.joining = {kill: () => { over = true; stop() }}
    const done = await this.#served(command, async ask => {
      if (over) return 'failed' // 서버가 켜지는 사이 그만두었으면 아무것도 넣지 않는다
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
      stop = () => ask('DELETE', `/api/providers/oauth/sessions/${began.session_id}`).catch(() => {})
      open(began.verification_url); say(`브라우저에 열린 화면에 이 번호를 적어 주세요.\n\n${began.user_code}`)
      for (const from = Date.now(); !over && Date.now() - from < 295000;) {
        const now = await ask('GET', `/api/providers/oauth/${id}/poll/${began.session_id}?wait=20`)
        if (now.status === 'approved') return 'done'
        if (now.status !== 'pending') { if (now.error_message && !over) throw new WorkError(now.error_message); return 'failed' }
      }
      stop(); return over ? 'failed' : 'late'
    }, true)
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
  // 엔진에 남은 대화 하나를 지운다. 못 지워도 일을 지우는 것은 막지 않는다.
  dropSession(command, session) {
    const [program, ...before] = [].concat(command)
    if (/^[\w-]+$/.test(session)) fs.rmSync(this.home('school-agent', '대화', `${session}.said`), {force: true}) // 교사의 말 사본도 함께 지운다
    return new Promise(resolve => spawn(program, [...before, 'sessions', 'delete', '--yes', session], {env: this.env(), windowsHide: true, stdio: 'ignore', timeout: 60000}).on('close', resolve).on('error', resolve))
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
  async safeSoul(text) {
    return (await this.guard.scan([text])).clean && !this.hidden().some(word => text.includes(word))
  }
  // 저장할 수 있는 글인지 본다. AI가 말로 바꾸려 할 때(change.cjs)도 묻기 전에 본다.
  async fitSoul(text) {
    if (!text.trim()) throw new WorkError('비워 둘 수 없습니다. 처음 글로 돌리려면 "처음대로"를 눌러 주세요.')
    if (text.length > 20000) throw new WorkError('너무 깁니다. 2만 자 안으로 줄여 주세요.') // 일마다 통째로 가는 글이다
    if (!await this.safeSoul(text)) throw new WorkError('이름이나 번호로 보이는 말 또는 가리기로 한 말이 있어 저장하지 않았습니다. 해당 부분을 지우고 다시 저장해 주세요.')
  }
  async saveSoul(text) {
    text = String(text ?? '').replace(/\r\n?/g, '\n')
    await this.fitSoul(text)
    fs.mkdirSync(this.home(), {recursive: true})
    // 고친 뒤에는 앱이 넣은 글의 지문을 지운다. 남겨 두면 옛 기본 글과 같게 고쳐 저장한 글을 새 판으로 바꿔 버린다
    if (text !== fs.readFileSync(SOUL, 'utf8')) fs.rmSync(this.home('school-agent', 'soul.sha256'), {force: true})
    fs.writeFileSync(this.home('SOUL.md'), text)
    return true
  }
  // 명단에 넣은 말 가운데 고친 말투에 들어 있는 것. 말투는 가리지 않고 가므로 명단이 바뀌면 다시 본다
  soulNames(words) { const {text, mine} = this.soulText(); return mine ? words.filter(word => word.length > 1 && text.includes(word)) : [] }
  // 처음 글로 되돌린다. 앱이 넣은 글로 적어 두어 다음 판의 SOUL도 받는다. 지문부터 적어, 적지 못하면 교사가 고친 글을 건드리지 않는다
  resetSoul() {
    const ours = fs.readFileSync(SOUL)
    fs.mkdirSync(this.home('school-agent'), {recursive: true}); fs.writeFileSync(this.home('school-agent', 'soul.sha256'), hashOf(ours)); fs.writeFileSync(this.home('SOUL.md'), ours)
  }
  // 이미 열린 대화에서도 확장이 저장 직전에 최신 가릴 말을 읽는다.
  syncGuard(hide = this.hidden()) {
    if (!fs.existsSync(this.home('school-agent'))) return
    // 개발용 엔진 자리는 앱만 쓰는 곳이 아니라 프로세스 번호를 적지 않는다(앱이 없다고 남의 엔진을 끄지 않게).
    const app = JSON.stringify({tools: ALLOWED, open: OPEN, python: PYTHON, guard: path.join(ENGINE, 'guard.py'), roster: this.roster(), hide, ...(!process.env.SCHOOL_ENGINE_HOME && {app: process.pid})})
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
  // 담당. 기본 셋에 교사가 대화로 더한 담당을 붙인다. 담당이 일하는 방법은 이름이 role-로 시작하는 스킬에 담는다(역할별 전문성은 스킬에, 기준.md).
  // 스킬이라서 배운 것에서 읽고 끄고 지우며, 다른 교사와 파일로 주고받는다. 기본 담당도 role-data, role-docs, role-review 스킬을 만들면 그것을 따른다.
  // 설명의 앞말이 담당 이름이다. 자리(seat)는 모습과 이름을 두는 열쇠다(face.cjs).
  roles() {
    const made = new Map(this.#skillFiles().filter(f => path.basename(f) === 'SKILL.md' && ROLE.test(path.basename(path.dirname(f)))).sort()
      .map(f => [path.basename(path.dirname(f)).slice(5), fs.readFileSync(this.home('skills', f), 'utf8').match(/^description:[ \t]*["']?(.+?)["']?[ \t]*$/m)?.[1] || '']))
    // 설명은 "통계 담당 - 하는 일" 꼴이다. 쌍점으로 적은 것도 읽는다(따옴표 없는 쌍점은 머리말을 깨뜨려 안내는 줄표로 한다).
    const read = about => { const m = about.match(/^\s*([^\s:：\[\]]{1,8})\s*담당\s*[:：–—-]?\s*(.*)$/); return m ? [m[1], m[2]] : ['', about] }
    const list = Object.entries(ROLES).map(([seat, [label, does]]) => ({seat, label, does: made.has(seat) && read(made.get(seat))[1] || does, ...(made.has(seat) && {skill: 'role-' + seat})}))
    for (const [seat, about] of made) {
      const [name, does] = read(about), label = name || seat.slice(0, 8)
      if (seat !== 'athena' && !list.some(r => r.seat === seat || r.label === label)) list.push({seat, label, does, skill: 'role-' + seat})
    }
    return list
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
    if (change) { change(list); fs.writeFileSync(file + '.tmp', JSON.stringify(list)); fs.renameSync(file + '.tmp', file) }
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
    const list = path.join(this.data, '꺼 둔 것', '목록.json')
    return (fs.existsSync(list) ? JSON.parse(fs.readFileSync(list, 'utf8')) : []).map(item => ({...item, off: true, ...(item.kind === 'skill' && this.#about(path.join(this.data, '꺼 둔 것', item.mark)))}))
  }
  #keepOff(list) {
    const file = path.join(this.data, '꺼 둔 것', '목록.json')
    fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file + '.tmp', JSON.stringify(list.map(({kind, id, text, mark}) => ({kind, id, text, mark})))); fs.renameSync(file + '.tmp', file)
  }
  // 교사가 저장을 누르거나 다시 켜서 지금 기억에 있는 학교 규칙. 여기 없는 규칙이 기억에 보이면 vet이 뺀다. 끄거나 지우면 여기서도 뺀다.
  #rules(change) {
    const file = this.#checked('규칙.json')
    let list = []
    try { list = JSON.parse(fs.readFileSync(file, 'utf8')) } catch { /* 없거나 깨졌으면 다시 묻게 된다 */ }
    if (change) { fs.mkdirSync(this.#checked(), {recursive: true}); fs.writeFileSync(file + '.tmp', JSON.stringify(list = change(list))); fs.renameSync(file + '.tmp', file) }
    return list
  }
  // 기억이 바뀐 내역. 지난번에 본 기억과 견줘 더해지거나 빠진 글을 누가 했는지와 함께 적는다(최근 HISTORY건).
  // by: AI(헤르메스가 일하며 바꾼 것), 교사(배운 것 화면이나 저장 물음), 검사(학생 정보나 누르지 않은 학교 규칙이라 앱이 뺀 것).
  // 처음 부를 때는 그때의 기억을 기준으로만 삼는다. 교사가 하는 일 앞뒤와 AI를 부르기 앞뒤(vet)에 부른다.
  // hide: 검사가 뺀 글. 학생 정보일 수 있어 내역에 글을 남기지 않고 뺐다는 것만 적으며, 전에 적힌 같은 글도 지운다.
  #history(by, hide = new Set()) {
    const file = this.#checked('기억 내역.json')
    let kept = {last: null, list: []}
    try { kept = JSON.parse(fs.readFileSync(file, 'utf8')) } catch { /* 처음이거나 깨졌으면 지금부터 적는다 */ }
    const now = this.memory().map(m => `${m.id}\n${m.text}`), at = new Date().toISOString(), old = kept.last || [], split = key => { const [id, ...rest] = key.split('\n'); return {id, text: rest.join('\n')} }
    const added = now.filter(k => !old.includes(k)), gone = old.filter(k => !now.includes(k))
    const changes = !kept.last ? [] : [...added.map(k => ({at, by, add: true, ...split(k)})),
      ...gone.map(k => hide.has(split(k).text) ? {at, by: '검사', add: false, id: split(k).id, text: ''} : {at, by, add: false, ...split(k)}),
      ...[...hide].filter(t => !old.some(k => split(k).text === t)).map(() => ({at, by: '검사', add: false, id: '', text: ''}))] // 지난번 뒤에 생겼다 바로 빠진 것도 뺐다는 것만 남긴다
    const list = kept.list.filter(h => !hide.has(h.text))
    if (kept.last && !changes.length && list.length === kept.list.length) return
    fs.mkdirSync(this.#checked(), {recursive: true}); fs.writeFileSync(file + '.tmp', JSON.stringify({last: now, list: [...list, ...changes].slice(-HISTORY)})); fs.renameSync(file + '.tmp', file)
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
    fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file + '.tmp', [old, text].filter(Boolean).join('\n§\n')); fs.renameSync(file + '.tmp', file)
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
    if (on && kind === 'skill' && !skills.some(one) && this.#skillFiles().some(f => path.basename(f) === 'SKILL.md' && path.basename(path.dirname(f)) === text)) throw new WorkError('그새 아테나가 같은 이름의 스킬을 새로 익혔습니다. 새 스킬을 지우면 켤 수 있습니다.')
    before()
    // 옮기다 끊겨도 사라지지 않게, 새 자리에 놓고 적은 다음에 옛것을 지운다.
    if (kind === 'skill') { // 다 베낀 다음에 이름을 붙인다. 반만 베낀 것이 배운 스킬로 보이지 않게
      const to = on ? here : away, half = on ? this.home('skills', '.옮기는 중') : path.join(this.data, '꺼 둔 것', '.옮기는 중')
      for (const old of [half, to]) fs.rmSync(old, {recursive: true, force: true})
      fs.cpSync(on ? away : here, half, {recursive: true}); fs.mkdirSync(path.dirname(to), {recursive: true}); fs.renameSync(half, to)
    }
    else if (on) this.#byTeacher(() => this.#remember(text, id))
    if (on && kind === 'skill') fs.cpSync(here, this.#checked('스킬', id), {recursive: true}) // 교사가 읽고 켠 것이라 검사에서 다시 빼지 않는다
    this.#keepOff(on ? off.filter(o => !one(o)) : [...off.filter(o => !one(o)), item])
    if (kind === 'skill') fs.rmSync(on ? away : here, {recursive: true})
    if (kind === 'skill' && !on) this.allow({id}, false) // 끈 스킬은 다시 켜도 스크립트 허락을 새로 받는다
    else if (!on) this.#byTeacher(() => this.#dropMemory(item))
  }
  // 배운 스킬이나 고친 스킬을 파일 하나로 내보낸다. 사람 이름, 연락처, 등록한 학생은 바꿔서 묶는다. target이 없으면 바꿀 말만 찾는다.
  async give({kind, id, text}, target = '', seal = '') {
    const file = this.#skillFiles().find(f => path.basename(f) === 'SKILL.md' && (kind === 'skill' ? path.dirname(f) === id : path.basename(path.dirname(f)) === text))
    if (!file) throw new WorkError('켠 스킬만 내보낼 수 있습니다.')
    return document({do: 'pack', folder: this.home('skills', path.dirname(file)), target, seal, roster: this.roster()})
  }
  // 받은 스킬은 꺼 둔 채로 넣는다. 교사가 읽어 보고 켜기 전에는 AI가 보지 못한다.
  async take(file) {
    const {name, files, found} = await document({do: 'unpack', path: file}), off = this.#off()
    const used = new Set([...this.#skillFiles().filter(f => path.basename(f) === 'SKILL.md').map(f => path.basename(path.dirname(f))), ...off.map(o => o.text)])
    let text = name
    for (let n = 2; used.has(text); n++) text = `${name}-${n}`
    files['SKILL.md'] = files['SKILL.md'].replace(/^name:.*$/m, `name: ${text}`)
    const item = {kind: 'skill', id: path.join('shared', text), text, mark: hashOf(JSON.stringify([text, files]))}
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
    const first = !fs.existsSync(list), known = first ? {} : JSON.parse(fs.readFileSync(list, 'utf8'))
    const names = new Set([...Object.keys(marks), ...initial]), owner = file => file.split(path.sep).find(part => names.has(part))
    const now = this.#skillFiles().filter(owner), past = () => !fs.existsSync(base) ? [] : fs.readdirSync(base, {recursive: true, withFileTypes: true}).filter(f => f.isFile()).map(f => path.relative(base, path.join(f.parentPath, f.name)))
    // 스킬마다 처음 모양 전체를 다시 훑지 않는다.
    const current = Map.groupBy(now, owner), previous = new Set(past()), groups = Map.groupBy(previous, owner)
    const kept = new Map(), data = file => written?.get(this.#checked('스킬', file)) || kept.get(file) || kept.set(file, fs.readFileSync(path.join(root, file))).get(file)
    let dirty = first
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
    const school = fs.existsSync(this.home('school-agent', '학교 스킬.json')) ? JSON.parse(fs.readFileSync(this.home('school-agent', '학교 스킬.json'), 'utf8')) : {}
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
    if (dirty) { fs.mkdirSync(this.#checked(), {recursive: true}); fs.writeFileSync(list, JSON.stringify(known)) }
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
  #writeSkill(file, data, written) {
    fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, data)
    written?.set(file, data)
  }
  #firstSkills(written) {
    const list = this.#checked('처음 스킬.json'), root = this.home('skills')
    if (fs.existsSync(list)) return JSON.parse(fs.readFileSync(list, 'utf8'))
    const names = []
    for (const file of this.#skillFiles()) {
      this.#writeSkill(this.#checked('스킬', file), fs.readFileSync(path.join(root, file)), written)
      if (path.basename(file) === 'SKILL.md') names.push(path.basename(path.dirname(file)))
    }
    fs.mkdirSync(this.#checked(), {recursive: true}); fs.writeFileSync(list, JSON.stringify(names))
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
    const names = new Set(this.#firstSkills(written)), placed = fs.existsSync(record) ? JSON.parse(fs.readFileSync(record, 'utf8')) : {}, before = JSON.stringify([[...names], placed])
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
      fs.mkdirSync(path.dirname(record), {recursive: true}); fs.writeFileSync(record, JSON.stringify(placed)); fs.writeFileSync(list, JSON.stringify([...names]))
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
  vet() { return this.vetting = (this.vetting || Promise.resolve()).catch(() => {}).then(async () => { const at = this.mark(true); if (this.vetted === at) return this.#history('AI'), 0; const hide = this.#dropping = new Set(); try { const removed = await this.#vet(); this.#keepPrints(); this.vetted = this.mark(true) === at ? at : ''; this.#history('AI', hide); return removed } finally { this.#dropping = null } }) } // 검사하지 못했으면 내역도 적지 않는다(검사하지 않은 글이 남지 않게)
  #dropping = null
  async #vet() {
    const written = new Map(), first = this.#schoolSkills(written), originals = this.#originals(first, written)
    // 학생 명단이나 교사가 가려 달라고 한 말이 바뀌면 전에 검사한 기억과 스킬도 다시 본다.
    const hide = this.hidden(), roster = fs.existsSync(this.roster()) ? this.#print(this.roster()) : ''
    this.syncGuard(hide)
    const seen = this.#checked('기억.json'), listed = this.#checked('명단.txt'), mark = hide.length ? roster + ':' + hashOf(JSON.stringify(hide)) : roster
    const same = (fs.existsSync(listed) ? fs.readFileSync(listed, 'utf8') : '') === mark, known = new Set(same && fs.existsSync(seen) ? JSON.parse(fs.readFileSync(seen, 'utf8')) : [])
    const memory = this.memory(), root = this.home('skills'), bundled = new Set(this.#bundled())
    // 학교 규칙은 전에 검사한 기억도 모두 본다. 학생 정보 검사를 지났다는 것이 교사가 저장을 눌렀다는 뜻은 아니다.
    const rules = new Set(this.#rules()), loose = memory.filter(m => RULE.test(m.text) && !rules.has(hashOf(m.text)))
    for (const item of loose) { this.#dropping?.add(item.text); this.#dropMemory(item); this.held(item.text) }
    const items = memory.filter(m => !loose.includes(m) && !known.has(hashOf(m.text)))
    // 배운 스킬과 고친 기본 스킬은 지금 명단으로 검사한 그 모양인지 따로 적어 둔다. 확인해 둔 모양이 있어도 지금 명단으로 본 것이 아니면
    // (명단을 넣기 전에 확인했거나, 꺼 두었다 켰거나, 받은 것이거나, 이 기록이 없던 판에서 확인한 것) 다시 보고, 걸리면 그 모양으로 되돌리지 않는다.
    // 처음 모양 그대로인 기본 스킬 수백 개는 보지 않는다.
    const ledger = this.#checked('명단 검사.json'), was = fs.existsSync(ledger) ? JSON.parse(fs.readFileSync(ledger, 'utf8')) : {}, files = was.mark === mark ? was.files || {} : {}
    const changed = new Set(originals.filter(f => f.now).map(f => f.file))
    const mine = file => changed.has(file) || !file.split(path.sep).some(part => first.has(part) || bundled.has(part)), listedOk = (file, at) => files[file] === this.#print(at)
    for (const file of this.#skillFiles()) {
      const now = path.join(root, file), kept = this.#checked('스킬', file), bytes = written.get(kept)
      if (bytes && bytes === written.get(this.#checked('처음 모양', file))) {
        if (fs.readFileSync(now).equals(bytes)) continue
        changed.add(file) // 사본을 쓰는 사이 원본이 바뀌었다. 고친 기본 스킬처럼 검사한다.
      }
      if (!fs.existsSync(kept) || this.#print(now) !== this.#print(kept)) { const data = fs.readFileSync(now); items.push({kind: 'skill', file, now, kept, data, text: file + '\n' + data.toString('utf8'), before: fs.existsSync(kept) ? file + '\n' + fs.readFileSync(kept, 'utf8') : '', trusted: fs.existsSync(kept) && listedOk(file, kept)}) }
      else if (mine(file) && !listedOk(file, now)) { const data = fs.readFileSync(now), text = file + '\n' + data.toString('utf8'); items.push({kind: 'skill', file, now, kept, data, text, before: text}) }
    }
    written.clear() // 비동기 검사 뒤에는 방금 쓴 사본이라도 다시 확인한다
    const keepLedger = () => { fs.mkdirSync(this.#checked(), {recursive: true}); fs.writeFileSync(ledger, JSON.stringify({mark, files})) }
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
    fs.writeFileSync(seen, JSON.stringify([...known])); fs.writeFileSync(listed, mark); keepLedger()
    if (undone) this.undone()
    return removed
  }
  #dropMemory({id, text}) {
    const file = this.home('memories', id)
    fs.writeFileSync(file + '.tmp', fs.readFileSync(file, 'utf8').split(/\r?\n§\r?\n/).filter(t => t.trim() !== text).join('\n§\n'))
    fs.renameSync(file + '.tmp', file)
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
    fs.writeFileSync(file + '.tmp', fs.readFileSync(file, 'utf8').split(/\r?\n§\r?\n/).map(t => t.trim() === text ? next : t).join('\n§\n'))
    fs.renameSync(file + '.tmp', file)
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
    const file = this.home('skills', id, 'SKILL.md')
    fs.writeFileSync(file + '.tmp', next); fs.renameSync(file + '.tmp', file)
    return this.learned().skills.find(s => s.id === id).mark
  }
  // before: 지울 것이 맞으면, 지우기 전에 부른다.
  forget({kind, id, text, mark, off}, before) {
    if (off) {
      const all = this.#off(), rest = all.filter(o => o.id !== id || o.text !== text || o.mark !== mark)
      if (rest.length === all.length) throw new WorkError('이미 지웠거나 바뀐 내용입니다.')
      this.#keepOff(rest)
      if (kind === 'skill') { fs.mkdirSync(path.join(this.data, '지운 것'), {recursive: true}); fs.renameSync(path.join(this.data, '꺼 둔 것', mark), path.join(this.data, '지운 것', `${path.basename(id)}-${Date.now()}`)); fs.rmSync(this.#checked('스킬', id), {recursive: true, force: true}) }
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
  // sure: 방금 바뀐 파일은 크기와 시각이 같은 채로 또 바뀔 수 있다. 그런 것이 있으면 어느 것과도 같지 않은 값을 내어, 검사했다고 적지 않고 다음에 다시 본다.
  mark(sure = false) {
    // 말투를 고치거나 처음대로 돌리면 옛 글로 미리 열어 둔 대화도 새로 연다.
    const soul = this.home('SOUL.md'), print = file => { const now = Date.now(), at = fs.statSync(file, {throwIfNoEntry: false}); return at && sure && now - Math.max(at.mtimeMs, at.ctimeMs) <= 100 ? randomUUID() : at ? [at.mtimeMs, at.ctimeMs, at.size].join() : '' }
    const skills = this.#skillFiles().map(f => { return [f, print(this.home('skills', f))] })
    return hashOf(this.memory().map(m => m.text).join('\n') + skills.join() + print(this.roster()) + JSON.stringify(this.hidden()) + (fs.existsSync(soul) ? hash(soul) : ''))
  }
}

module.exports = {Hermes, GUARD}
