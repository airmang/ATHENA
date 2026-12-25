// 바깥 서비스 연결(MCP). 저장, 시험, 로그인, 도구 목록은 모두 헤르메스의 설정 서버(/api/mcp/*)가 하고, 여기서는 순서와 교사에게 보일 말만 맡는다.
// 바꾸는 일은 모두 works.refit을 거친다. 서버를 켜는 데 몇 초 걸려, 보이고 읽을 목록은 바꿀 때마다 사본(연결.json)으로 남긴다.
// 주소, 프로그램에 넘기는 값, 설정값에는 키가 들 수 있어 사본에는 서버 이름과 프로그램 이름만 적는다. 키는 헤르메스가 제 .env와 config.yaml에 둔다.
const fs = require('node:fs')
const path = require('node:path')
const {WorkError, keep} = require('./document.cjs')
const {PORTAL} = require('./browser.cjs')
const {UV} = require('./hermes.cjs')

const OURS = /^editor(-|$)/ // 앱의 도구가 쓰는 이름(mcp__editor_…). 헤르메스가 붙임표를 밑줄로 바꾼다
const NODE = '이 PC에 Node.js가 없습니다. nodejs.org에서 받아 설치하고 아테나를 끝냈다가 다시 켠 뒤 연결해 주세요.'
const SLOW = '답하지 않는 연결을 켜 두면 아테나가 일을 시작할 준비를 할 때 최대 30초까지 더 기다립니다. 당장 쓰지 않으면 "끄기"를 눌러 주세요.'
const LOCKED = /\b40[13]\b|unauthori[sz]ed|forbidden|oauth|authenticat|authoriz|access token/i // 로그인이나 키가 없어 거절한 까닭
const at = name => `/api/mcp/servers/${encodeURIComponent(name)}`
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
// 교사가 적은 명령 한 줄을 낱말로 나눈다. 빈칸이 든 말은 따옴표로 묶는다.
const words = line => (String(line).match(/(?:"[^"]*"|'[^']*'|[^\s"'])+/g) || []).map(word => word.replace(/"([^"]*)"|'([^']*)'/g, (_, a, b) => a ?? b))

// 헤르메스가 적은 영어 까닭을 교사의 말로 바꾼다. 원문에는 주소나 키가 섞일 수 있어 보이지 않는다.
function why(error, {kind, login = 'none'} = {}) {
  const said = String(error || '')
  if (/missing executable/i.test(said)) return '프로그램을 찾지 못했습니다. 지웠거나 옮겼으면 연결을 지우고 다시 연결해 주세요.'
  if (/timed? ?out/i.test(said)) return `정해진 시간 안에 답이 오지 않았습니다. ${kind === 'program' ? '처음 켤 때 필요한 것을 받느라 늦었을 수 있으니 한 번 더 해 보세요.' : '서비스가 켜져 있는지 확인하고 다시 해 주세요.'}`
  if (LOCKED.test(said)) return {none: '서비스가 연결을 받아 주지 않았습니다. 로그인이나 키가 있어야 쓰는 서비스이면 로그인 방법을 바꿔 다시 연결해 주세요. 학교 인터넷에서 막혔을 수도 있습니다.', header: '서비스가 이 키를 받아 주지 않았습니다. 키를 확인해 주세요.'}[login] || '서비스가 로그인을 받아 주지 않았습니다. 다시 로그인해 주세요.'
  if (kind === 'program') return '프로그램이 켜지지 않았거나 켜지자마자 꺼졌습니다. 명령과 설정값이 맞는지 확인해 주세요.'
  if (/connect|resolve|getaddrinfo|name or service|ssl|certificate|network/i.test(said)) return '그 주소에 닿지 못했습니다. 주소와 인터넷 연결을 확인해 주세요. 학교 인터넷에서 막혔을 수도 있습니다.'
  return '그 주소에서 MCP 서비스의 답을 받지 못했습니다. 서비스가 알려 준 주소가 맞는지 확인해 주세요.'
}

class Links {
  constructor(works) { this.works = works; this.turn = Promise.resolve() }
  get #file() { return this.works.hermes.home('school-agent', '연결.json') }
  #kept() { try { return JSON.parse(fs.readFileSync(this.#file, 'utf8')) } catch { return {stale: this.#any(), list: []} } }
  // 사본이 없을 때, 헤르메스의 설정에 연결이 있는지만 본다. 없으면 서버를 켜서 묻지 않는다.
  #any() { try { return /^mcp_servers:/m.test(fs.readFileSync(this.works.hermes.home('config.yaml'), 'utf8')) } catch { return false } }
  #keep(now) { fs.mkdirSync(path.dirname(this.#file), {recursive: true}); keep(this.#file, JSON.stringify(now)) }
  // 설정 서버를 켜서 하고, 끝나면 목록을 새로 적는다. 하다가 꺼지면 stale이 남아 다음에 볼 때 다시 묻는다.
  // about: 헤르메스가 설정에 두지 않아 앱이 기억하는 것(도구 이름, 로그인했는지). job이 고쳐 적는다.
  #ask(job) {
    return this.turn = this.turn.catch(() => {}).then(async () => {
      const {list} = this.#kept(), about = Object.fromEntries(list.map(({name, tools, signed}) => [name, {tools, signed}]))
      this.#keep({stale: true, list})
      const done = await this.works.hermes.settings(this.works.command, async ask => {
        try { return {out: await job(ask, about)} } finally {
          const now = await ask('GET', '/api/mcp/servers').catch(error => { console.error(error) })
          if (now) this.#keep({list: now.servers.filter(s => s.source !== 'plugin').map(s => ({name: s.name, kind: s.url ? 'address' : 'program', place: s.url ? hostOf(s.url) : path.basename(String(s.command).replace(/\\/g, '/')), login: s.auth || 'none', on: s.enabled !== false, use: s.tools?.include || null, tools: null, signed: false, ...about[s.name]}))})
        }
      })
      if (!done) throw new WorkError('연결 설정을 열지 못했습니다. 조금 뒤 다시 해 주세요.')
      return done.out
    })
  }
  #change(job) { return this.works.refit(() => this.#ask(job)) }
  // 로그인을 그만두는 단추(hermes.cancel)를 듣는다. 엔진을 끄고 설정 서버가 켜지는 동안 누른 것도 놓치지 않게 맨 먼저 부른다.
  #stoppable() { const {hermes} = this.works, turn = {over: false, kill() { turn.over = true }}; hermes.cancel(); hermes.joining = turn; return turn }
  // [{name, kind(address, program), place, login(none, header, oauth), on, signed, tools([{name, about}]이고 아직 모르면 null), use(골라 쓰는 도구, 모두 쓰면 null)}]
  async list() {
    if (this.#kept().stale) await this.turn.catch(() => {}) // 바꾸는 중이면 끝나기를 기다린다
    if (this.#kept().stale) await this.#ask(() => {})
    return this.#kept().list
  }
  #one(name) { const one = this.#kept().list.find(l => l.name === name); if (!one) throw new WorkError('이미 지웠거나 없는 연결입니다.'); return one }

  // 교사가 적은 것을 확인하고 헤르메스에 줄 것을 만든다. 이것을 보이고 여쭌 다음(warning) add에 넘긴다.
  async check({name, kind, address, login = 'none', key = '', line, env = ''}) {
    if (this.works.running.size || this.works.switching) throw new WorkError('지금 하는 일이 끝나면 바꿀 수 있습니다.')
    name = String(name || '').trim().toLowerCase().replace(/[\s_]+/g, '-')
    if (!/^[a-z0-9][a-z0-9-]{0,30}$/.test(name)) throw new WorkError('이름은 notion처럼 영문자와 숫자로 적어 주세요. 31자까지 됩니다.')
    if (OURS.test(name)) throw new WorkError('editor로 시작하는 이름은 아테나의 도구가 쓰고 있습니다. 다른 이름으로 적어 주세요.')
    if ((await this.list()).some(l => l.name === name)) throw new WorkError('같은 이름의 연결이 있습니다. 다른 이름으로 적거나 먼저 있던 것을 지워 주세요.')
    if (kind === 'program') {
      const [command, ...args] = words(line)
      if (!command) throw new WorkError('서비스가 알려 준 명령을 적어 주세요.')
      const set = Object.fromEntries(String(env).split(/\r?\n/).filter(l => l.trim()).map(l => { const cut = l.indexOf('='); if (cut < 1) throw new WorkError('설정값은 한 줄에 하나씩 이름=값으로 적어 주세요.'); return [l.slice(0, cut).trim(), l.slice(cut + 1).trim()] }))
      refuse([...args, ...Object.values(set)])
      return {name, kind, login: 'none', line: [command, ...args].join(' '), body: {name, ...this.#program(command, args), env: set}}
    }
    let url; try { url = new URL(String(address).trim()) } catch { throw new WorkError('주소를 확인해 주세요. https://로 시작하는 주소입니다.') }
    if (!/^https?:$/.test(url.protocol)) throw new WorkError('주소를 확인해 주세요. https://로 시작하는 주소입니다.')
    if (/(\$|%24)(\{|%7b)/i.test(url.href)) throw new WorkError('주소에 ${…}가 들어 있어 연결하지 않습니다. 이 PC에 저장된 키가 그 자리에 채워져 바깥으로 나갈 수 있습니다. 서비스가 알려 준 주소를 그대로 적어 주세요.')
    refuse([url.href])
    if (login === 'header' && !String(key).trim()) throw new WorkError('서비스에서 받은 키를 적어 주세요.')
    return {name, kind: 'address', login, host: url.host, open: url.protocol === 'http:' && !/^(localhost|127\.|\[::1\])/.test(url.host), body: {name, url: url.href, auth: login, ...(login === 'header' && {bearer_token: String(key).trim()})}}
  }
  // 이름만 넘기면 헤르메스는 node와 uv를 이 PC의 것이 아니라 새로 받은 것으로 쓰려 한다. 찾은 자리를 그대로 넘긴다.
  // uv가 없으면 앱에 든 것을 쓴다. 앱의 폴더는 업데이트할 때마다 바뀌므로 엔진 자리에 베껴 둔다.
  #program(command, args) {
    const env = this.works.hermes.env(), kinds = process.platform === 'win32' ? ['', ...(env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';')] : ['']
    const folders = path.isAbsolute(command) ? [''] : (Object.entries(env).find(([key]) => /^path$/i.test(key))?.[1] || '').split(path.delimiter).filter(folder => path.isAbsolute(folder) && folder !== UV)
    const found = folders.flatMap(folder => kinds.map(end => path.join(folder, command + end))).find(file => (path.extname(file) || process.platform !== 'win32') && fs.lstatSync(file, {throwIfNoEntry: false})?.isDirectory() === false)
    if (found) return {command: found, args}
    const bare = command.toLowerCase().replace(/\.exe$/, ''), ours = UV && fs.existsSync(UV) && fs.readdirSync(UV).find(file => /^uv(\.exe)?$/.test(file))
    if (ours && ['uv', 'uvx'].includes(bare)) {
      const kept = this.works.hermes.home('school-agent', ours)
      if (!fs.existsSync(kept)) { fs.mkdirSync(path.dirname(kept), {recursive: true}); fs.copyFileSync(path.join(UV, ours), kept) }
      return {command: kept, args: bare === 'uvx' ? ['tool', 'run', ...args] : args}
    }
    throw new WorkError(['npx', 'npm', 'node'].includes(bare) ? NODE : `이 PC에서 "${command}" 프로그램을 찾지 못했습니다. 서비스의 안내대로 설치하고 아테나를 끝냈다가 다시 켠 뒤 연결해 주세요.`)
  }
  // 연결하기 전에 한 번 보이는 말. 막지 않고 알리기만 한다.
  warning({name, kind, login, host, line, open}) {
    const program = kind === 'program'
    return {message: `"${name}" 서비스를 연결할까요?`, detail: [
      program ? `이 PC에서 돌릴 명령: ${line}\n이 프로그램은 선생님의 권한으로 이 PC에서 돕니다. 이 PC의 파일을 읽고 인터넷으로 보낼 수 있으며, 아테나의 가리기와 격리가 닿지 않습니다. 믿을 만한 곳에서 만든 것인지 확인해 주세요.`
        : `연결할 곳: ${host}\n믿을 만한 곳에서 만든 서비스인지 확인해 주세요.${open ? ' 주소가 http로 시작해 오가는 글과 키를 중간에서 볼 수 있습니다.' : ''}`,
      !program && login === 'none' && '로그인이 있어야 쓰는 서비스이면 이어서 브라우저에 로그인 화면이 열립니다.',
      `AI가 이 ${program ? '프로그램' : '서비스'}에 적거나 묻는 글은 이 PC 밖으로 나갑니다.`,
      '개인정보 보호를 켠 일에서는 이름을 [학생1]처럼 가려서 보내고, 서비스에도 그대로 [학생1]로 남습니다. 돌아온 글도 AI가 보기 전에 가립니다. 자동으로 찾기 때문에 놓칠 수 있습니다. 보호를 끈 일에서는 가리지 않습니다.',
      '돌아온 그림과 파일은 가리지 못합니다.'].filter(Boolean).join('\n\n')}
  }
  // 꺼 둔 채로 저장하고, 시험이 되면 켠다. 도중에 앱이 꺼져도 확인하지 않은 연결이 켜져 있지 않게 한다.
  add({name, kind, login, body}, open) {
    const turn = kind === 'address' && login !== 'header' && this.#stoppable() // 로그인 없이 이어도 브라우저 로그인으로 넘어갈 수 있다
    return this.#change(async (ask, about) => {
      await ask('POST', '/api/mcp/servers', body).catch(error => { throw error instanceof WorkError ? new WorkError(/rejected|suspicious/i.test(error.message) ? '위험한 명령으로 보여 연결하지 않았습니다. 명령을 확인해 주세요.' : '연결을 저장하지 못했습니다. 적은 것을 확인해 주세요.') : error })
      try {
        await ask('PUT', `${at(name)}/enabled`, {enabled: false})
        if (login === 'oauth') return await this.#sign(ask, about, name, open, turn)
        if (kind === 'program') await patience(ask, name, 90) // 처음에는 필요한 것을 인터넷에서 받느라 오래 걸린다
        try { await this.#try(ask, about, {name, kind, login}) } catch (error) {
          if (kind !== 'address' || login !== 'none' || !error.locked || turn.over) throw error
          // 서비스가 준 글에는 로그인이 있어야 한다는 말이 없을 때가 많다. 다시 적고 누르게 하지 않고 브라우저 로그인으로 바꿔 잇는다
          await ask('DELETE', at(name)); await ask('POST', '/api/mcp/servers', {...body, auth: login = 'oauth'})
          return await this.#sign(ask, about, name, open, turn).catch(failed => { throw failed.nologin ? new WorkError('서비스가 연결을 받아 주지 않았고 브라우저 로그인 화면도 받지 못했습니다. 키를 받아 쓰는 서비스이면 로그인 방법을 "서비스에서 받은 키"로 바꿔 다시 연결해 주세요. 학교 인터넷에서 막혔을 수도 있습니다.') : failed })
        }
        await patience(ask, name, 30) // 답하지 않는 연결 하나가 엔진이 켜지는 것을 붙잡는 시간이다. 정하지 않으면 60초다
        await ask('PUT', `${at(name)}/enabled`, {enabled: true})
        return 'done'
      } catch (error) { await this.#erase(ask, name, login).catch(console.error); throw error }
    })
  }
  async #try(ask, about, one) {
    const told = await ask('POST', `${at(one.name)}/test?refresh=true`)
    if (!told.ok) throw Object.assign(new WorkError(why(told.error, one)), {locked: LOCKED.test(told.error)})
    about[one.name] = {...about[one.name], tools: told.tools.map(({name, description}) => ({name, about: String(description || '')}))}
  }
  // 브라우저에서 로그인한다. 로그인이 돌아올 자리가 설정 서버라, 끝날 때까지 서버를 켜 둔다. 로그인 화면까지 갔으면 그만두어도 꺼 둔 채로 남겨 다시 할 수 있다.
  // 결과는 done, late(5분이 지남), failed(그만둠) 가운데 하나다.
  async #sign(ask, about, name, open, turn) {
    await ask('PUT', `${at(name)}/enabled`, {enabled: false}); about[name] = {...about[name], signed: false}
    if (turn.over) return 'failed'
    let flow = await ask('POST', `${at(name)}/auth`, {})
    const stop = () => ask('DELETE', `/api/mcp/oauth/flows/${flow.flow_id}`).catch(console.error)
    if (flow.status !== 'authorization_required') throw Object.assign(new WorkError('로그인 화면을 받지 못했습니다. 주소가 맞는지, 브라우저로 로그인하는 서비스인지 확인해 주세요. 키를 받아 쓰는 서비스도 있습니다.'), {nologin: true})
    try { if (!turn.over) await open(flow.authorization_url) } catch (error) { await stop(); throw error }
    for (const from = Date.now(); !turn.over && Date.now() - from < 295000; await wait(1000)) {
      flow = {...flow, ...await ask('GET', `/api/mcp/oauth/flows/${flow.flow_id}`)}
      if (flow.status === 'error') return 'failed'
      if (flow.status !== 'approved') continue
      about[name] = {signed: true, tools: (flow.tools || []).map(({name, description}) => ({name, about: String(description || '')}))}
      await patience(ask, name, 30); await ask('PUT', `${at(name)}/enabled`, {enabled: true})
      return 'done'
    }
    await stop(); return turn.over ? 'failed' : 'late'
  }
  // 헤르메스는 연결을 지워도 키와 로그인을 남긴다. 함께 지운다.
  async #erase(ask, name, login) {
    await ask('DELETE', at(name))
    if (login === 'header') await ask('DELETE', '/api/env', {key: `MCP_${name.toUpperCase().replace(/[^A-Z0-9_]/g, '_')}_API_KEY`}).catch(error => { if (error.status !== 404) throw error })
    const tokens = this.works.hermes.home('mcp-tokens')
    if (fs.existsSync(tokens)) for (const file of fs.readdirSync(tokens)) if (file.startsWith(`${name}.`)) fs.rmSync(path.join(tokens, file), {force: true})
    fs.rmSync(this.works.hermes.home('backups', 'config'), {recursive: true, force: true}) // 헤르메스가 떠 둔 전 설정에도 이 연결의 설정값이 있다. 다음에 켜질 때 새로 뜬다
  }
  sign(name, open) { this.#one(name); const turn = this.#stoppable(); return this.#change((ask, about) => this.#sign(ask, about, name, open, turn)) }
  // 바꾸는 것이 없어 엔진을 끄지 않는다. 도구 목록을 새로 받는다. 켜 둔 채 답하지 않으면 엔진이 켜질 때마다 기다리므로(add의 patience) 함께 알린다.
  test(name) {
    const one = this.#one(name)
    return this.#ask((ask, about) => this.#try(ask, about, one).catch(error => { throw one.on && error instanceof WorkError ? new WorkError(`${error.message} ${SLOW}`) : error }))
  }
  turnOn(name, on) {
    const one = this.#one(name)
    if (on && one.login === 'oauth' && !one.signed) throw new WorkError('로그인을 마치지 않은 연결입니다. "로그인"을 눌러 주세요.')
    return this.#change(ask => ask('PUT', `${at(name)}/enabled`, {enabled: Boolean(on)}))
  }
  // use: 쓸 도구의 이름. 모두 고르면 고르지 않은 것으로 되돌려, 서비스가 나중에 더하는 도구도 쓴다.
  pick(name, use) {
    const all = (this.#one(name).tools || []).map(t => t.name), kept = all.filter(tool => use.includes(tool))
    if (!kept.length) throw new WorkError('쓸 도구를 하나 이상 골라 주세요. 모두 쓰지 않으려면 연결을 꺼 주세요.')
    return this.#change(ask => ask('PUT', `${at(name)}/tools`, kept.length === all.length ? {} : {include: kept}))
  }
  drop(name) { const {login} = this.#one(name); return this.#change(ask => this.#erase(ask, name, login)) }
}
const hostOf = url => { try { return new URL(url).host } catch { return '' } }
const patience = (ask, name, seconds) => ask('PUT', '/api/config', {config: {mcp_servers: {[name]: {connect_timeout: seconds}}}})
// 글 어디에 적힌 주소든 본다(--url=https://..., 설정값). 앞에 https가 없으면 .kr로 끝나는 것만 주소로 본다. 파일 이름(neis.js)은 막지 않는다
function refuse(words) { if (words.some(word => (word.match(/https?:\/\/[^\s"']+|[\w.-]+\.kr\b/gi) || []).some(address => PORTAL.test(address)))) throw new WorkError('나이스, 에듀파인 같은 업무포털은 연결하지 않습니다.') }

module.exports = {Links, words}
