// 헤르메스와 대화하는 연결(ACP). 헤르메스 데스크톱처럼 하나만 켜 두고(Pipe) 모든 일의 대화(Line)가 함께 쓴다.
// 하나에 180MB가 넘어 일마다 켜면 일이 늘 때마다 PC가 느려진다. 일마다 다른 것(작업 폴더, 문서 도구)은 대화를 열 때 넘긴다.
const {spawn} = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const {Trail} = require('./steps.cjs')

// 보호를 켠 일과 메인 대화에서는 확장(school-guard)이 이 밖의 도구를 모두 막는다. 엔진에 새로 생긴 도구도 살펴보고 여기 적기 전에는 열리지 않는다.
const COMMON = ['todo', 'todo_list', 'delegate_task', 'web_search', 'web_extract', 'memory', 'skills_list', 'skill_view', 'skill_manage',
  'tool_search', 'tool_describe', 'tool_call', 'clarify']
const WORK_TOOLS = ['mcp__editor_hwpx_school_*', 'mcp__editor_school_office_*', 'mcp__editor_hwpx_tools_*', 'mcp__editor_browser_*', 'image_generate', 'text_to_speech'], MAIN_TOOLS = ['mcp__editor_school_main_*'] // 일의 대화와 메인 대화가 저마다 더 갖는 것
const TOOL = 7200 // 도구 하나가 소식 없이 일할 수 있는 시간(초). 헤르메스는 도구 하나를 46분에 끊는다
const NEEDED = ['memory', 'skill_manage', 'skill_view']
const ALLOWED = [...COMMON, ...WORK_TOOLS, ...MAIN_TOOLS]
const MAKING = ['image_gen', 'tts'] // 일의 대화에 더 여는 헤르메스의 묶음. 그림 그리기와 글을 소리로 바꾸기
const ASKING = ['clarify'] // 어느 대화에나 여는 묶음. 일하다 멈춰 교사에게 묻기
const LABEL = / \(Recommended\)$/i // 헤르메스가 첫 고르기에 붙이는 글자(clarify_tool.py). 답에 붙어 있어도 헤르메스가 뗀다
// 개인정보 보호를 끈 일에는 엔진의 기본 도구를 모두 연다. 여기 적은 것만 어느 일에서도 뺀다. 확장이 새 대화의 묶음에서 빼고, 부를 때마다 다시 본다.
const NEVER = [
  'computer_use', // PC 화면 조작
  'browser_*', // 엔진의 브라우저. 업무포털을 막는 앱의 규칙(browser.cjs)을 지나지 않는다. 앱의 브라우저(mcp__editor_browser_*)만 둔다
  'execute_code', // 지우는 코드도 묻지 않고 돌리고, 나눠 맡긴 담당에게서는 늘 물어 예약한 일이 멈춘다. 파이썬은 앱의 code_run이나 terminal로 돌린다
  'cronjob_manage', // 엔진에 바로 건 예약은 앱의 예약 목록에 보이지 않는다
  'session_search', // 보호를 켠 일의 대화까지 찾는다. 거기 적힌 [학생1]은 여기서 이름으로 돌아오지 않는다. 지난 일은 works_past로 본다
  'manage_connections', // 엔진 회사의 계정에 바깥 서비스를 잇는다. 허락 화면을 띄울 곳이 없고, 모든 일이 함께 쓰는 엔진 설정을 AI가 고친다
]
const allowed = (name, rules) => rules.some(rule => rule.endsWith('*') ? name.startsWith(rule.slice(0, -1)) : rule === name)

// 헤르메스가 적어 주는 도구 목록. 0.x는 "이름: 설명", 1.x는 "묶음: 이름, 이름"으로 한 줄씩 적는다.
// 적힌 개수와 맞지 않으면 모르는 모양이므로 빈 목록을 돌려주고, 앱은 일을 시작하지 않는다.
// 헤르메스의 /usage 답에서 ChatGPT 한도 줄만 읽는다. 답의 다른 줄(세션 토큰 등)은 언어와 개수가 바뀌므로 보지 않는다.
// 'Session: 85% remaining (15% used) • resets in 3h 12m (2026-12-18 23:40 …)' → [{label, used, reset}]. 줄이 없으면 빈 목록(알 수 없음)이다.
// 다시 차는 때는 괄호 안에 적힌 시각(엔진이 도는 이 PC의 시각)을 쓰고, 없으면 남은 시간으로 어림한다.
function limits(text, now = Date.now()) {
  return [...String(text).matchAll(/^(Session|Weekly): \d+% remaining \((\d+)% used\)(?: • resets (?:in (?:(\d+)d )?(?:(\d+)h ?)?(?:(\d+)m)?|(now))(?: ?\((\d{4}-\d\d-\d\d) (\d\d:\d\d))?)?/gm)].map(([, label, used, d, h, m, due, day, time]) => {
    const left = ((Number(d || 0) * 24 + Number(h || 0)) * 60 + Number(m || 0)) * 60000, at = day ? new Date(`${day}T${time}`) : new Date(now + left)
    return {label, used: Number(used), reset: (day || left || due) && !Number.isNaN(at.getTime()) ? at.toISOString() : null}
  })
}
function toolNames(text) {
  const count = Number(text.match(/^Available tools \((\d+)\):/m)?.[1]), lines = [...text.matchAll(/^ +([\w-]+): *(.*?)\r?$/gm)]
  const grouped = lines.length > 0 && lines.every(([, , rest]) => /^[\w-]+(, *[\w-]+)*$/.test(rest))
  const names = grouped ? lines.flatMap(([, , rest]) => rest.split(/, */)) : lines.map(([, name]) => name)
  return names.length === count ? names : []
}

class LineError extends Error {}
// 확장이 남긴 <대화>.open마다 그것을 받은 연결. 확장은 한 연결이 대화를 처음 열 때만 남긴다. 그래서 대화 하나를 놓을 때는 지우지 않고 deny로 막아,
// 같은 연결에서 다시 열 때 그 표시를 그대로 확인한다. 연결이 꺼지면 그 연결이 받은 것만 지운다. 늦게 꺼진 연결이 새 연결의 표시를 지우지 않는다.
const HELD = new Map()
// 대화마다 가장 최근에 보낸 열기 요청. 그 앞의 요청에 늦게 온 답은 새로 연 대화를 건드리지 않는다.
const ASKED = new Map()

// 켜 둔 연결 프로그램 하나. 어느 대화의 소식인지는 대화 번호로 가른다.
class Pipe {
  constructor({command, env, cwd}) {
    Object.assign(this, {waiting: new Map(), lines: new Set(), next: 0, closed: false, stale: false, error: ''})
    const [program, ...before] = [].concat(command)
    this.child = spawn(program, [...before, 'acp'], {cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env})
    let rest = ''
    this.child.stdout.setEncoding('utf8').on('data', data => {
      const lines = (rest + data).split('\n'); rest = lines.pop()
      for (const line of lines) { let message; try { message = JSON.parse(line) } catch { continue } this.#receive(message) }
    })
    this.child.stderr.setEncoding('utf8').on('data', d => this.error = (this.error + d).slice(-4000))
    this.child.stdin.on('error', () => {})
    this.child.on('error', () => this.#end('아테나의 엔진을 켜지 못했습니다. 아테나를 다시 설치해 주세요.'))
    this.exited = new Promise(resolve => { this.child.on('close', resolve); this.child.on('error', resolve) })
    this.child.on('close', () => this.#end('아테나의 엔진이 꺼졌습니다. 다시 해 주세요.'))
  }
  #clear() { for (const [file, pipe] of HELD) if (pipe === this) { HELD.delete(file); fs.rmSync(file, {force: true}); for (const kind of ['deny', 'eyes', 'blind']) fs.rmSync(file.replace(/open$/, kind), {force: true}) } }
  #end(text) {
    this.closed = true; this.#clear()
    for (const {reject} of this.waiting.values()) reject(new LineError(text))
    this.waiting.clear()
    for (const line of [...this.lines]) line.end(text)
  }
  #receive(message) {
    if (message.method) {
      if (message.method === 'session/update') { for (const line of this.lines) if (line.session === message.params.sessionId) line.update(message.params.update) }
      // 헤르메스가 위험한 명령이나 일 폴더 밖의 파일을 고쳐도 되는지 묻는다. 그 대화가 교사에게 묻고, 물을 곳이 없으면 거절한다. 답하지 않으면 헤르메스가 시간이 다 될 때까지 기다린다.
      else if (message.method === 'session/request_permission') {
        const {sessionId, toolCall = {}, options = []} = message.params, has = id => options.some(o => o.optionId === id), done = id => this.write({id: message.id, result: {outcome: has(id) ? {outcome: 'selected', optionId: id} : {outcome: 'cancelled'}}})
        const line = [...this.lines].find(line => line.session === sessionId && line.turn && !line.turn.cancelled)
        if (!line?.turn.onPermit) return done('deny')
        // 확장이 물은 것(늘 묻기)은 명령 자리에 도구 이름만 오고 까닭에 명령이 온다. 그 글이 전부일 때만 그렇게 본다. AI가 명령에 이 글을 섞어 진짜 명령을 숨길 수 없다.
        // 일 폴더 밖의 파일을 고칠 때 헤르메스가 묻는 것은 제목에 바로가기까지 푼 진짜 자리가 온다. AI가 적은 path는 그와 다를 수 있어 보이지 않는다.
        const {command, description} = toolCall.rawInput || {}, asked = /^<\w+> \(plugin approval rule\)$/.test(command)
        const text = String(asked ? description : command || toolCall.title?.replace(/^Approve edit: /, '파일 고치기: ') || ''), at = line.where?.(text)
        line.turn.onPermit({id: toolCall.toolCallId, text, ...(at && {at}), always: has('allow_session'), ...(toolCall.rawInput?.arguments && {edit: {tool: toolCall.rawInput.tool, path: String(toolCall.content?.[0]?.path || toolCall.title?.replace(/^Approve edit: /, '') || ''), args: toolCall.rawInput.arguments}}), ...(asked ? {asked} : command && description && {why: String(description)})}, answer => done({once: 'allow_once', always: 'allow_session'}[answer] || 'deny'))
      }
      // 헤르메스가 일하다 교사에게 묻는다(clarify). 여럿을 물으면 하나씩 온다. 물을 곳이 없으면 건너뛰어 AI가 알아서 이어 가게 한다.
      // 시간이 지나 거둔 물음은 따로 알려 오지 않는다. 그 도구가 끝났다는 소식으로 안다(work.cjs).
      else if (message.method === 'elicitation/create') {
        const {sessionId, message: text, requestedSchema} = message.params, {items, enum: list} = requestedSchema?.properties?.answer || {}, choices = items?.enum || list || []
        const line = [...this.lines].find(line => line.session === sessionId && line.turn && !line.turn.cancelled)
        const reply = answer => this.write({id: message.id, result: answer == null ? {action: 'decline'} : {action: 'accept', content: {answer}}})
        if (!line?.turn.onAsk) return reply(null)
        line.turn.onAsk({id: message.id, text: String(text), choices: choices.map(c => c.replace(LABEL, '')), first: LABEL.test(choices[0]), many: Boolean(items)}, (answer, said) => { if (said) line.note(said); reply(answer) })
      } else if (message.id !== undefined) this.write({id: message.id, error: {code: -32601, message: 'not supported'}})
      return
    }
    const wait = this.waiting.get(message.id)
    if (!wait) return
    this.waiting.delete(message.id)
    if (message.error) wait.reject(Object.assign(new LineError('AI가 일을 시작하지 못했습니다. 조금 뒤 다시 하면 됩니다.'), {engine: message.error})); else wait.resolve(message.result)
  }
  write(message) { if (!this.closed) this.child.stdin.write(JSON.stringify({jsonrpc: '2.0', ...message}) + '\n') }
  request(method, params) {
    return new Promise((resolve, reject) => {
      if (this.closed) return reject(new LineError('아테나의 엔진이 꺼졌습니다. 다시 해 주세요.'))
      const id = ++this.next
      this.waiting.set(id, {resolve, reject})
      this.write({id, method, params})
    })
  }
  // 헤르메스가 켜져 첫 인사에 답하기까지 십 초 안팎이 든다. 대화를 열기 전에 다른 준비와 겹쳐 미리 해 둘 수 있다.
  start() { return this.starting ??= this.request('initialize', {protocolVersion: 1, clientCapabilities: {elicitation: {form: {}}}}).catch(error => { this.retire(); throw error }) }
  // 답이 없는 연결이다. 새 대화는 새로 켠 연결에서 열게 한다. 쉬는 대화는 바로 놓고, 하던 말은 끝까지 두었다가(say) 모두 닫히면 끈다.
  retire() { this.stale = true; for (const line of [...this.lines]) if (!line.turn && !line.opening) line.end('아테나의 엔진이 꺼졌습니다. 다시 해 주세요.'); if (!this.lines.size) this.close() }
  close() {
    if (this.closed || this.ending) return this.exited
    this.ending = true; this.#clear()
    // 입력을 닫으면 스스로 꺼진다. 함께 끄면 다른 일도 쓰는 엔진이 같이 꺼지므로, 꺼지지 않을 때만 강제로 끈다.
    this.child.stdin.end()
    const timer = setTimeout(() => {
      this.child.kill(); this.child.stdout.destroy(); this.child.stderr.destroy()
    }, 10000)
    this.exited.then(() => { clearTimeout(timer) })
    return this.exited
  }
}

// 대화 하나.
class Line {
  // notes: 확장과 주고받는 폴더. <대화>.open은 확장이 켜졌다는 표시, <대화>.deny가 있는 동안 확장이 도구를 모두 막는다.
  // mark: 지금 앱에 든 확장의 해시. desk: 이 대화가 쓸 문서 도구의 자리를 여는 것(tools.cjs의 room), tools: 그 도구의 이름.
  // open: 보호를 끈 일이라 NEVER 말고는 엔진의 기본 도구를 모두 쓴다. 새 대화를 열 때 정해지고 이어서 열 때 그대로 간다.
  // outside: 켜 둔 바깥 연결의 지문. 달라지면 새 대화로 이어야 새 도구가 붙는다.
  constructor({pipe, cwd, notes, mark, desk = null, engine = null, tools = WORK_TOOLS, open = false, outside = ''}) {
    Object.assign(this, {pipe, cwd, notes, mark, desk, engine, tools, outside, wide: open, session: null, spent: 0, ending: false, closed: pipe.closed, room: null})
    this.exited = new Promise(resolve => { this.left = resolve }); if (this.closed) this.left()
    this.gone = new Promise((_, reject) => { this.leave = reject }); this.gone.catch(() => {})
    if (!this.closed) pipe.lines.add(this)
  }
  get error() { return this.pipe.error }
  // 이 대화만 놓는다. 연결은 다른 대화가 이어 쓴다.
  end(text) {
    if (this.closed) return
    this.closed = true
    this.#shut()
    this.pipe.lines.delete(this)
    this.leave(new LineError(text)); Promise.resolve(this.room?.close()).then(this.left) // 도구까지 꺼져야 그 일의 폴더를 지울 수 있다
    if (this.pipe.stale) this.pipe.retire()
  }
  update(update) {
    // 헤르메스가 대화가 얼마나 찼는지(대화 길이 / 한 번에 볼 수 있는 길이) 알린다. 차면 헤르메스가 앞부분을 줄여 기억한다.
    if (update.sessionUpdate === 'usage_update' && update.size > 0) {
      const full = Math.round(update.used / update.size * 100) / 100
      this.full = full
    }
    if (!this.turn) return
    this.turn.heard = Date.now()
    if (update.sessionUpdate === 'agent_message_chunk') {
      if (this.turn.steers.length && String(update.content?.text).startsWith('⏩ Steer queued')) return // 끼워 넣은 말을 받았다는 헤르메스의 알림. 답이 아니다
      // 답을 쓰기 시작한 뒤에 닿은 말이면 헤르메스가 그 답을 다 보내고 끝에 빈 줄을 붙여 통째로 한 번 더 보낸다.
      const again = String(update.content?.text || '').trim()
      if (this.turn.steers.length && again.length >= 20 && this.turn.text.trimEnd().endsWith(again)) return
      // 답은 마지막 도구 뒤에 쓴 글이다. 일하는 중간에 한 말은 버린다.
      if (this.turn.message !== update.messageId) Object.assign(this.turn, {message: update.messageId, text: ''})
      this.turn.text += update.content?.text || ''
    } else if (update.sessionUpdate === 'tool_call') {
      // 답을 다 쓰고 기억만 저장한 뒤 말없이 끝낼 때가 있어, 버린 글도 하나 남겨 둔다.
      if (this.turn.text.trim()) { this.turn.spare = this.turn.text; this.turn.onSaid(this.turn.text) }
      this.turn.text = ''; this.turn.began = true
      if (!this.turn.busy.has(update.toolCallId)) this.turn.busy.set(update.toolCallId, this.turn.heard)
      this.turn.onTool(String(update.title || ''), {id: update.toolCallId, input: update.rawInput, text: (Array.isArray(update.content) ? update.content : []).map(c => c?.content?.text || '').join('\n')})
    } else if (update.sessionUpdate === 'tool_call_update' && ['completed', 'failed'].includes(update.status)) { this.turn.busy.delete(update.toolCallId); this.turn.onDone(update.toolCallId, update.status === 'failed') }
  }
  // 확장이 그림을 다른 회사의 AI에 보내는 길을 막아 두었는지, 이번 말에서 그림을 빼고 보냈는지
  get sees() { return fs.existsSync(this.#note('eyes')) }
  get blind() { return fs.existsSync(this.#note('blind')) }
  request(method, params) { return Promise.race([this.pipe.request(method, params), this.gone]) }
  // 이 대화의 도구를 막는다. 엔진이 하던 말을 이어 가도 쓰지 못한다.
  get sets() { return [...ASKING, ...(this.tools === MAIN_TOOLS ? [] : MAKING), ...(this.wide ? ['*'] : [])] } // 이 대화에 더 여는 도구 묶음. *은 엔진의 기본 전부
  get kit() { return [...this.sets, ...(this.outside ? [this.outside] : [])].join() } // 이 대화를 연 도구의 지문
  #shut(session = this.session) { if (session && HELD.has(this.#note('open', session))) fs.writeFileSync(this.#note('deny', session), '') }
  #note(kind, session = this.session) { return path.join(this.notes, `${session}.${kind}`) }
  // 이 대화를 맡은 엔진에서 거르는 확장이 켜졌는지 본다. 표시는 대화를 연 직후에 따로 온다.
  async #guarded() {
    for (let n = 0; n < 100; n++) {
      let found = ''
      try { found = fs.readFileSync(this.#note('open'), 'utf8') } catch {}
      if (found) return found === this.mark ? null : 'old'
      if (this.closed) return 'unguarded'
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    return 'unguarded'
  }
  // 대화를 열고, 거르는 확장과 도구 목록이 약속대로인지 확인한다. 이어 가려던 대화를 못 찾으면 null을 돌려준다.
  async open(session, model, effort, limit = 180) {
    // 헤르메스가 꺼지지 않고 답만 멈출 때가 있다. 끝없이 기다리지 않는다. 미리 켜는 엔진을 기다리는 시간은 세지 않는다.
    let timer, over = false
    const late = new Promise((_, reject) => { Promise.resolve(this.engine?.()).then(() => { if (!over) timer = setTimeout(() => { this.pipe.retire(); reject(new LineError('아테나의 엔진이 답하지 않습니다. 조금 뒤 다시 해 주세요.')) }, limit * 1000) }) })
    this.opening = true; this.set = null
    const opened = this.#open(session, model, effort); opened.catch(() => {})
    try { return await Promise.race([opened, late]) } finally { over = true; clearTimeout(timer); this.opening = false }
  }
  start() { return Promise.race([this.pipe.start(), this.gone]) }
  // 대화를 열 차례를 기다리는 동안 문서 도구부터 켜 둔다. 목록을 받는 데 몇 초 든다. 여기서 못 켜면 대화를 열 때 다시 켠다.
  ahead() { if (this.closed || this.room) return; this.early = this.room = this.#desk(); this.room?.open().catch(() => {}) }
  #desk() { return this.desk?.({busy: () => !!this.turn}) || null }
  async #open(session, model, effort) {
    await this.start()
    if (this.closed) throw new LineError('아테나의 엔진이 꺼졌습니다. 다시 해 주세요.')
    // 열 때마다 새 열쇠를 준다. 전에 열었던 자리의 열쇠는 거둔다.
    if (!this.early) { this.room?.close(); this.room = this.#desk() } // 미리 켠 자리는 아직 아무에게도 열쇠를 주지 않았다
    this.early = null
    let mcpServers = []
    try { mcpServers = await Promise.race([this.room?.open(), this.gone]) || [] } catch (error) { if (this.closed) throw error; console.error(error); throw new LineError('late') }
    await Promise.race([this.engine?.(), this.gone]) // 엔진을 미리 켜는 중이면 기다린다. 함께 켜면 둘 다 늦어진다. 문서 도구의 목록은 그동안 받는다
    if (this.closed) { this.room?.close(); throw new LineError('아테나의 엔진이 꺼졌습니다. 다시 해 주세요.') }
    const where = {cwd: this.cwd, mcpServers}
    if (session && HELD.get(this.#note('open', session)) !== this.pipe) { HELD.delete(this.#note('open', session)); fs.rmSync(this.#note('open', session), {force: true}) } // 앞 연결이 늦게 꺼지며 새 표시를 지우지 않게 한다
    const wide = path.join(this.notes, path.basename(this.cwd) + '.wide') // 확장이 이것을 보고 새 대화에 묶음을 더한다
    if (this.sets.length) fs.writeFileSync(wide, JSON.stringify(this.sets)); else fs.rmSync(wide, {force: true})
    const asked = this.pipe.request(...session ? ['session/load', {...where, sessionId: session}] : ['session/new', where])
    if (session) ASKED.set(session, asked)
    // 여는 사이 멈췄으면 뒤늦게 열린 대화도 막아 둔다.
    asked.then(late => {
      const id = session || late?.sessionId, newest = !session || ASKED.get(id) === asked
      if (session && newest) ASKED.delete(id)
      if (newest && this.closed && !this.pipe.closed && late?.models) { HELD.set(this.#note('open', id), this.pipe); this.#shut(id) }
    }, () => { if (ASKED.get(session) === asked) ASKED.delete(session) })
    const opened = await Promise.race([asked, this.gone])
    if (!opened?.models) return null // 못 찾은 대화에는 빈 답이 온다
    const next = session || opened.sessionId
    if (this.session !== next) this.#shut() // 앞 대화의 도구를 막는다
    this.session = next; HELD.set(this.#note('open'), this.pipe)
    const wrong = await this.#guarded()
    if (wrong) throw new LineError(wrong)
    let outside = []; try { outside = JSON.parse(fs.readFileSync(this.#note('outside'), 'utf8')) } catch {} // 교사가 연결한 바깥 도구
    this.offered = [].concat(opened.models.availableModels || []).map(m => m?.modelId).filter(m => typeof m === 'string') // 헤르메스가 이 대화에서 고를 수 있다고 한 모델(제공자:모델)
    this.model = opened.models?.currentModelId || model; this.effort = session ? undefined : 'default' // 이어서 연 대화가 전에 무엇으로 맞춰 두었는지는 모른다
    await this.use(model, effort)
    const names = toolNames((await this.say('/tools', {tools: null})).text)
    if (!NEEDED.every(n => names.includes(n)) || !names.every(name => this.wide ? !allowed(name, NEVER) : allowed(name, [...COMMON, ...this.tools, ...outside]))) throw new LineError('tools')
    if (this.wide && !session) await this.request('session/set_mode', {sessionId: this.session, modeId: 'accept_edits'}).catch(error => { if (this.closed) throw error; console.error(error, error.engine) }) // 일 폴더 안의 파일은 묻지 않고 고친다
    // 헤르메스는 제때 붙지 못한 문서 도구를 말없이 빼고 대화를 연다. 그대로 두면 AI가 글로만 답한다.
    if (this.room && !this.room.taken) throw new LineError('late')
    this.set = this.session // 도구 확인까지 끝난 대화
    return this.session
  }
  // 쓰는 모델을 바꾼다. 나눈 말은 그대로 남고 다음 말부터 새 모델이 답한다. 쉬고 있을 때만 부른다.
  // effort: 생각하는 깊이. 교사가 고른 적이 없으면 비워 두어 건드리지 않는다. 받아 주지 않아도 일은 그대로 한다.
  async use(model, effort) {
    const timer = setTimeout(() => this.pipe.retire(), 60000) // 답이 없으면 연결이 굳은 것이다. 이 대화를 놓아 새 연결에서 다시 연다
    try {
      if (model !== this.model) { await this.request('session/set_model', {sessionId: this.session, modelId: model}); this.model = model; this.spent = 0 } // 모델이나 깊이를 바꾸면 헤르메스가 쓴 양을 0부터 다시 센다
      if (effort && effort !== this.effort) {
        this.missed = false
        await this.request('session/set_config_option', {sessionId: this.session, configId: 'reasoning_effort', value: effort}).then(() => { this.spent = 0 }).catch(error => { if (this.closed) throw error; console.error(error, error.engine); this.balked = this.missed = true })
        this.effort = effort
      }
    } finally { clearTimeout(timer) }
  }
  // 확장이 적어 둔, AI가 이번에 쓴 도구와 그 결과. 읽고 나면 지운다.
  // 이번 말에서 쓴 도구를 거두지 않고 본다(work.cjs의 #setup).
  saw(test) { const file = this.#note('used'); return Boolean(this.session) && fs.existsSync(file) && fs.readFileSync(file, 'utf8').split('\n').some(line => { try { return test(JSON.parse(line)) } catch { return false } }) }
  // 확장이 적어 둔, 이 명령을 돌릴 폴더. 다른 명령의 것이면 없다
  where(command) { try { const told = JSON.parse(fs.readFileSync(this.#note('where'), 'utf8')); return told.command === command ? told.at : '' } catch { return '' } }
  trail() { return new Trail(this.#note('used')) } // 이번 말에서 한 일을 차례대로 본다. 적힌 것을 거두지 않는다
  // still: 이만큼(초) 더 적히지 않았을 때만 거둔다. 배우는 중에는 확장이 적고 있을 수 있어 먼저 옮기고 읽으며, 옮기지 못하면 다음에 거둔다.
  used(still = 0) {
    const file = this.#note('used'), took = file + '.taken'
    if (!this.session || still && fs.existsSync(file) && Date.now() - fs.statSync(file).mtimeMs < still * 1000) return []
    const read = () => { if (!fs.existsSync(took)) return []; const lines = fs.readFileSync(took, 'utf8').split('\n').filter(Boolean); fs.rmSync(took, {force: true}); return lines }
    const lines = read() // 옮겨만 놓고 앱이 꺼졌으면 남아 있다
    if (fs.existsSync(file)) try { fs.renameSync(file, took); lines.push(...read()) } catch { /* 다음에 거둔다 */ }
    return lines.flatMap(line => { try { return [JSON.parse(line)] } catch { return [] } })
  }
  // AI를 부르지 못하고 있으면 그 까닭과 그때부터의 시각
  // AI에게서 아무것도 오지 않은 시간(초). 도구가 일하는 동안은 TOOL초까지 세지 않는다. 연결이 굳어 도구가 끝났다는 소식이 영영 오지 않을 수 있다.
  get saying() { return this.turn?.text || '' } // 지금까지 쓴 답. 도구를 쓰면 처음부터 다시 쓴다
  get using() { return Boolean(this.turn?.busy.size) } // 도구를 쓰는 중인지
  hear() { if (this.turn) this.turn.heard = Date.now() } // 나눠 맡긴 담당의 도구는 이 대화에 소식이 오지 않아, 앱에 부탁이 오면 소식으로 친다
  slept(ms) {
    if (!this.turn) return
    const now = Date.now()
    this.turn.heard = Math.min(now, this.turn.heard + ms)
    for (const [id, start] of this.turn.busy) this.turn.busy.set(id, Math.min(now, start + ms))
  }
  toolSeconds() {
    return this.using ? Math.max(0, Date.now() - this.turn.busy.values().next().value) / 1000 : 0
  }
  quiet() { return !this.turn ? 0 : Math.max(0, (Date.now() - this.turn.heard) / 1000 - (this.turn.busy.size ? TOOL : 0)) }
  #ended() { try { return fs.readFileSync(this.#note('ended'), 'utf8') } catch { return '' } } // 답을 다 쓰지 못하고 끝났으면 헤르메스가 적은 까닭
  failed() { try { return JSON.parse(fs.readFileSync(this.#note('failed'), 'utf8')) } catch { return null } }
  // 확장이 적어 둔 AI의 할 일 가운데 아직 하지 않은 것
  todo() { return (this.#left() || []).slice(0, 8) }
  #left() { try { return JSON.parse(fs.readFileSync(this.#note('todo'), 'utf8')).filter(t => t.status === 'pending').map(t => String(t.content)) } catch { return null } } // 이번 말에서 할 일 목록을 고치지 않았으면 null. 목록은 대화 내내 이어져 지난번 것도 들 수 있다
  // 확장이 적어 둔, 나눠 맡긴 담당들. 쓰는 중이라 읽지 못하면 다음에 본다
  crew() { try { return JSON.parse(fs.readFileSync(this.#note('crew'), 'utf8')) } catch { return [] } }
  stopOne(id) { fs.appendFileSync(this.#note('halt'), id + '\n') } // 확장이 보고 그 담당만 멈춘다
  // 읽는 도구만 남기고 막는다. release하거나 다음 말을 plan 없이 보낼 때까지 간다
  hold() { fs.writeFileSync(this.#note('plan'), '') }
  release() { fs.rmSync(this.#note('plan'), {force: true}) }
  // 이 일의 PC 명령과 파일 고치기를 할 때마다 확장이 묻게 한다
  asking(on) { if (on) fs.writeFileSync(this.#note('ask'), ''); else fs.rmSync(this.#note('ask'), {force: true}) }
  // plan: 계획만 세우는 말이다. said: 이번 말 가운데 교사가 직접 한 말(가명으로 바꾼 것). 확장이 기억할 글의 근거를 볼 때와 대화가 줄어든 뒤 다시 전할 때 쓴다(<대화>.said). 말마다 구분 글자를 두어 되돌린 말을 뺄 수 있게 한다.
  // passed: 메인 대화가 교사의 뜻을 옮겨 시킨 말. 다시 전할 때만 쓰고 기억의 근거로는 보지 않는다.
  async say(text, {onSaid = () => {}, onTool = () => {}, onDone = () => {}, onSend = () => {}, onAgain = () => {}, onPermit = null, onAsk = null, tools = true, protect = true, plan = false, asking = false, said = '', passed = '', pictures = []} = {}) { // pictures: 글 뒤에 붙일 그림과 이름표(photos.cjs의 blocks)
    if (this.turn) throw new LineError('지금 하는 일이 끝나면 말해 주세요.')
    if (this.closed) throw new LineError('아테나의 엔진이 꺼졌습니다. 다시 해 주세요.') // 놓은 대화의 막음(deny)을 풀지 않는다
    let over
    const turn = this.turn = {over: new Promise(resolve => { over = resolve }), text: '', spare: '', message: undefined, onSaid, onTool, onDone, onPermit, onAsk, heard: Date.now(), busy: new Map(), steers: []}
    if (tools) fs.rmSync(this.#note('deny'), {force: true}); else if (tools === false) fs.writeFileSync(this.#note('deny'), '')
    if (tools) this.asking(asking)
    for (const kind of ['failed', 'ended', 'blind', 'answered']) fs.rmSync(this.#note(kind), {force: true})
    const clear = () => { for (const kind of ['todo', 'crew', 'halt']) try { fs.rmSync(this.#note(kind), {force: true}) } catch {} } // 할 일 목록과 담당은 일하는 동안만 둔다. 지난번에 못 지운 것도 치운다
    try {
      // 나눠 맡긴 담당도 처음 대화의 앱 통로로 묻는다. 보호를 끈 경우만 명시적으로 건너뛴다.
      // 도구 없는 말과 엔진에 시키는 명령(/compress)에서도 헤르메스는 첫머리를 새로 만들 수 있고, 거기 든 기억을 가리려면 통로가 있어야 한다.
      if (tools) fs.writeFileSync(this.#note('desk'), this.cwd)
      const place = path.join(this.cwd, '앱.json')
      if (tools || !protect || fs.existsSync(place)) fs.writeFileSync(this.#note('guard'), protect ? fs.readFileSync(place) : 'false')
      if (tools) { if (plan) this.hold(); else this.release() }
      clear(); onSend() // 연결까지 끝나 이제 정말 보낸다
      if (tools) this.room?.warm()
      if (tools !== null && this.session) fs.appendFileSync(this.#note('said'), '\x1e' + (said ? said + '\n' : passed && '\x1f' + passed + '\n'))
      const result = await this.#prompt([{type: 'text', text}, ...pictures], turn, onAgain), first = turn.text
      // 끼워 넣은 말이 답이 끝난 직후에 닿으면 헤르메스가 다음 말로 삼아 따로 답한다. 그 답까지 기다려 함께 돌려준다.
      for (const sent of turn.steers) await sent
      if (first.trim() && turn.text !== first && !turn.text.startsWith(first)) turn.text += '\n\n' + first
      // 쓴 양은 쌓인 값이고 헤르메스가 도중에 0부터 다시 세기도 한다. 지난번과 같으면 이번에 아무 말도 하지 않은 것이다.
      // 모델이나 생각하는 깊이를 바꾸거나 말을 되돌리면 새로 센다. 답의 양만 보면 앞의 답과 우연히 같을 때 답이 없는 것으로 보여, 보낸 것까지 더한 값을 본다.
      const {outputTokens: wrote, totalTokens: all} = result?.usage || {}, spent = wrote ? all || wrote : 0
      // 쓴 양을 알려 주지 않는 서버도 있고 그때는 0이다. 확장이 적어 둔 표시(answered)로 AI가 답했는지 본다.
      const spoke = (spent ? spent !== this.spent : fs.existsSync(this.#note('answered')) && !this.failed()) && this.turn.text.trim() !== '(empty)'
      this.spent = spent
      const spare = !this.turn.text.trim() // 도구 앞에서 한 말이 답이 됐다
      return {text: spare ? this.turn.spare : this.turn.text, spare, stopped: result?.stopReason === 'cancelled', spoke, left: this.#left(), ended: this.#ended()}
    } finally { this.turn = null; if (this.balked) { this.balked = false; this.effort = undefined } over(); clear(); fs.rmSync(this.#note('answered'), {force: true}); /* 받지 않은 깊이는 다음 말 앞에서 다시 청한다 */ if (this.pipe.stale && !this.opening) this.close(); for (const kind of ['guard', ...(tools ? ['desk'] : [])]) fs.rmSync(this.#note(kind), {force: true}) }
  }
  // 헤르메스는 문서 도구가 5초 안에 켜지지 않으면 말을 받지 않고 오류를 낸다. 오류를 글로도 보내므로, 도구를 쓴 적이 없으면 다시 말한다.
  async #prompt(prompt, turn, onAgain) {
    for (let n = 0; ; n++) {
      try { return await this.request('session/prompt', {sessionId: this.session, prompt}) } catch (error) {
        const began = turn.began
        if (error.engine) console.error(error.engine)
        if (began && error.engine) error.message = 'AI가 일을 끝내지 못했습니다.'
        if (error.engine?.message !== 'Internal error' || n === 2 || began || turn.cancelled || this.failed()) throw error
        turn.text = ''; onAgain(error) // 그새 명단이나 기억이 바뀌었으면 같은 글을 다시 보내지 않는다
      }
    }
  }
  // 새로 이은 대화에 교사가 앞서 한 말을 적는다. short: 넘긴 요약에서 앞부분이 잘려 이번 말에 바로 다시 전한다.
  recall(words, short) {
    fs.writeFileSync(this.#note('said'), words.map(({text, via}) => `\x1e${via ? '\x1f' : ''}${text}\n`).join(''))
    if (short) fs.writeFileSync(this.#note('shrunk'), '')
  }
  // 되돌린 말은 교사의 말에서도 뺀다. 대화가 줄어든 뒤 다시 전한 말까지 되돌렸으면 또 전하게 한다.
  unsay(turns) {
    const file = this.#note('said'), told = this.#note('shrunk')
    if (!fs.existsSync(file)) return
    const left = fs.readFileSync(file, 'utf8').split('\x1e').slice(0, -turns)
    fs.writeFileSync(file, left.join('\x1e'))
    if (fs.existsSync(told) && left.length < Number(fs.readFileSync(told, 'utf8'))) fs.writeFileSync(told, '')
  }
  note(said) { fs.appendFileSync(this.#note('said'), said + '\n') } // 교사가 한 말로 적어 둔다
  // 하는 일을 멈추지 않고 말을 끼워 넣는다(헤르메스의 /steer). AI는 지금 쓰는 도구가 끝나면 본다.
  async steer(text, said = '') {
    const turn = this.turn
    if (!turn || turn.cancelled || this.ending || !this.session) throw new LineError('지금은 전할 수 없습니다.')
    if (said) this.note(said)
    const sent = this.request('session/prompt', {sessionId: this.session, prompt: [{type: 'text', text: '/steer ' + text}]})
    turn.steers.push(sent.catch(() => {})); await sent
  }
  // 말로 멈추게 하고, 답이 없으면 이 대화를 놓는다. 엔진은 하던 말을 이어 갈 수 있어 도구부터 막는다.
  cancel() {
    if (!this.turn || !this.session) return this.close()
    fs.writeFileSync(this.#note('deny'), '')
    this.pipe.write({method: 'session/cancel', params: {sessionId: this.session}})
    const turn = this.turn
    turn.cancelled = true
    setTimeout(() => { if (this.turn === turn) this.#give() }, 5000).unref()
  }
  #give() { this.pipe.retire(); this.end('아테나의 엔진이 답하지 않습니다. 조금 뒤 다시 해 주세요.') } // 멈추라는 말에도 답이 없다. 연결이 굳었을 수 있어 다음 대화는 새 연결에서 연다
  // 하던 말이 있으면 멈추게 하고 그 답까지 잠깐 기다린다. 같은 대화를 곧바로 다시 열 때 앞의 말과 겹치지 않는다.
  close() {
    if (this.closed || this.ending) return this.exited
    this.ending = true; this.#shut()
    if (!this.turn || !this.session) this.end('아테나의 엔진이 꺼졌습니다. 다시 해 주세요.')
    else {
      if (!this.turn.cancelled) this.cancel()
      this.turn.over.then(() => this.end('아테나의 엔진이 꺼졌습니다. 다시 해 주세요.'))
    }
    return this.exited
  }
}
module.exports = {Pipe, Line, LineError, ALLOWED, NEVER, WORK_TOOLS, MAIN_TOOLS, toolNames, limits}
