// 문서 도구의 창구. 헤르메스에는 이 PC 안의 주소와 대화마다 다른 열쇠만 주고(MCP의 http 방식), 도구 프로그램은 AI가 정말 부를 때 켠다.
// 전에는 헤르메스가 일마다 셋을 대화를 열 때와 첫 말에 한 번씩 켰다. 그 몇 초와 일 하나에 230MB를 아낀다.
// 어느 일의 폴더에서 움직일지는 열쇠가 정한다. AI가 보내는 값으로는 바꾸지 못한다.
const {spawn} = require('node:child_process')
const {randomUUID} = require('node:crypto')
const http = require('node:http')

const REST = 120000 // 부르지 않은 지 이만큼(밀리초) 지나면 끈다. 말을 하는 동안에는 두어, 도구가 기억해 둔 것이 도중에 사라지지 않게 한다
const START = 60000 // 켜져 목록을 줄 때까지 기다리는 시간

// 켜 둔 도구 프로그램 하나
class Program {
  constructor({command, args, env}, base, cwd) {
    Object.assign(this, {waiting: new Map(), next: 0, closed: false, made: JSON.stringify([args, env])})
    this.child = spawn(command, args, {cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], env: {...base, ...Object.fromEntries(env.map(e => [e.name, e.value]))}})
    let rest = ''
    this.child.stdout.setEncoding('utf8').on('data', data => {
      const lines = (rest + data).split('\n'); rest = lines.pop()
      for (const line of lines) { let message; try { message = JSON.parse(line) } catch { continue } this.#receive(message) }
    })
    this.child.stdin.on('error', () => {})
    this.exited = new Promise(resolve => { this.child.on('close', resolve); this.child.on('error', resolve) }).then(() => {
      this.closed = true; this.#fail()
    })
    this.ready = this.ask('initialize', {protocolVersion: '2025-06-18', capabilities: {}, clientInfo: {name: 'athena', version: '1'}}).answer.then(answer => {
      if (answer.error) throw new Error(answer.error.message)
      this.write({method: 'notifications/initialized'})
      return answer.result
    })
    this.ready.catch(() => {})
  }
  #fail() { for (const {resolve} of this.waiting.values()) resolve({error: {code: -32000, message: '문서 도구가 꺼졌다. 다시 부르면 새로 켜진다.'}}); this.waiting.clear() }
  #receive({id, method, result, error}) {
    if (method) { if (id !== undefined) this.write({id, error: {code: -32601, message: 'not supported'}}); return }
    this.waiting.get(id)?.resolve(error ? {error} : {result}); this.waiting.delete(id)
  }
  write(message) { if (!this.closed && !this.ending) this.child.stdin.write(JSON.stringify({jsonrpc: '2.0', ...message}) + '\n') }
  ask(method, params) {
    const id = ++this.next
    return {id, answer: new Promise(resolve => {
      if (this.closed || this.ending) return resolve({error: {code: -32000, message: '문서 도구를 켜지 못했다.'}})
      this.waiting.set(id, {resolve}); this.write({id, method, params})
    })}
  }
  // 하던 일을 그만두라고 전하고, 더 기다리지 않는다.
  drop(id) { this.write({method: 'notifications/cancelled', params: {requestId: id}}); this.waiting.get(id)?.resolve({error: {code: -32000, message: '멈췄다.'}}); this.waiting.delete(id) }
  // 묻고 기다리던 쪽은 바로 놓아주고, 정말 꺼지면 끝난다.
  close() {
    if (this.ending) return this.exited
    this.ending = true; this.#fail(); this.child.stdin.end()
    const timer = setTimeout(() => {
      if (process.platform !== 'win32') return this.child.kill()
      // 도구가 켠 것까지 함께 끈다. taskkill을 쓸 수 없으면 직접 켠 도구라도 끝낸다.
      const stop = spawn('taskkill', ['/pid', String(this.child.pid), '/t', '/f'], {windowsHide: true})
      stop.on('error', () => this.child.kill())
      stop.on('exit', code => { if (code !== 0 && !this.closed) this.child.kill() })
    }, 3000)
    return this.exited.then(() => clearTimeout(timer))
  }
}

// 대화 하나에 열어 둔 자리. servers: 그 대화의 도구 프로그램, busy: 지금 말을 하고 있는지
class Room {
  constructor(tools, servers, {cwd, env, busy}) {
    Object.assign(this, {tools, cwd, env, busy, servers: new Map(servers.map(s => [s.name, s])), key: randomUUID(), programs: new Map(), calls: new Map(), listed: new Set(), leaving: new Set(), listing: new Set(), closed: false})
  }
  #program(name) {
    if (this.closed) throw new Error('닫은 자리다.')
    const old = this.programs.get(name), server = this.servers.get(name)
    if (old && !old.closed && old.made === JSON.stringify([server.args, server.env])) return old
    if (old) { clearTimeout(old.timer); this.#leave(old.close()) } // 켜는 방법이 바뀌었다(브라우저를 띄우는 자리)
    return this.#keep(name, new Program(server, this.env, this.cwd))
  }
  // AI가 생각하는 동안 첫째 도구를 켜 둔다. 부를 때 켜면 AI가 그만큼 기다린다. 나머지는 드물게 써서 부를 때 켠다.
  warm() { try { if (!this.closed) this.#program(this.servers.keys().next().value) } catch (error) { console.error(error) } } // 켜지 못해도 말은 그대로 보낸다. 부를 때 다시 켠다
  #keep(name, program) { this.programs.set(name, program); this.#rest(name, program); return program }
  // 꺼질 때까지 적어 두어, 이 일의 폴더를 지우기 전에 기다린다.
  #leave(job) { this.leaving.add(job); const gone = () => this.leaving.delete(job); job.then(gone, gone); return job }
  #rest(name, program) {
    clearTimeout(program.timer)
    program.timer = setTimeout(() => {
      if (program.waiting.size || this.busy() || this.servers.get(name)?.used?.()) return this.#rest(name, program)
      if (this.programs.get(name) === program) this.programs.delete(name)
      this.#leave(program.close())
    }, this.servers.get(name)?.rest || this.tools.rest); program.timer.unref()
  }
  // 도구 목록은 어느 일에서나 같다. 설치한 앱에는 묶을 때 적어 둔 것(tools.json)이 있고, 없으면 앱을 켠 뒤 한 번만 받아 둔다. 받던 일을 닫으면 그 프로그램도 바로 끄고, 함께 기다리던 일이 제 자리에서 다시 받는다.
  async list(name) {
    const lists = this.tools.lists
    for (;;) {
      if (this.closed) throw new Error('닫은 자리다.')
      const from = lists.get(name) || {room: this, made: this.#list(name)}
      lists.set(name, from)
      try { const made = await from.made; return {...made, tools: made.tools.filter(tool => this.#gives(name, tool.name))} } catch (error) {
        if (lists.get(name) === from) lists.delete(name)
        if (!from.room.closed) throw error
      }
    }
  }
  // 이 자리에서 내주는 도구인지. 받아 둔 목록은 모든 일이 함께 쓰므로 그대로 두고 내줄 때 가린다.
  #gives(name, tool) { const {only, skip} = this.servers.get(name); return (!only || only.includes(tool)) && !skip?.includes(tool) }
  async #list(name) {
    const program = new Program(this.servers.get(name), this.env, this.cwd), timer = setTimeout(() => program.close(), START), found = []
    this.listing.add(program)
    try {
      const about = await program.ready
      for (let cursor; ;) {
        const {result, error} = await program.ask('tools/list', cursor ? {cursor} : {}).answer
        if (error) throw new Error(error.message)
        found.push(...result.tools)
        if (!(cursor = result.nextCursor)) break
      }
      if (!this.closed && !this.programs.has(name)) this.#keep(name, program) // 켠 김에 이 일이 부를 때 쓴다
      return {tools: found, instructions: about.instructions}
    } finally {
      clearTimeout(timer); this.listing.delete(program)
      if (this.programs.get(name) !== program) this.#leave(program.close())
    }
  }
  // 헤르메스가 물으면 바로 답할 수 있게 목록부터 받아 둔다.
  async open() {
    await Promise.all([...this.servers.keys()].map(name => this.list(name)))
    const port = await this.tools.port()
    return [...this.servers.keys()].map(name => ({type: 'http', name, url: `http://127.0.0.1:${port}/${name}`, headers: [{name: 'x-athena-key', value: this.key}]}))
  }
  // 헤르메스가 이 대화의 도구 목록을 모두 받아 갔는지
  get taken() { return [...this.servers.keys()].every(name => this.listed.has(name)) }
  async answer(name, session, {id, method, params}) {
    if (method === 'initialize') {
      const {instructions} = await this.list(name)
      return {result: {protocolVersion: params?.protocolVersion || '2025-06-18', capabilities: {tools: {}}, serverInfo: {name, version: '1'}, ...(instructions && {instructions})}}
    }
    if (method === 'ping') return {result: {}}
    if (method === 'tools/list') { const {tools} = await this.list(name); this.listed.add(name); return {result: {tools}} }
    if (method !== 'tools/call') return {error: {code: -32601, message: 'not supported'}}
    const {before, after, done} = this.servers.get(name)
    if (!this.#gives(name, params?.name)) return {error: {code: -32601, message: '이 앱에서 쓰지 않는 도구다.'}}
    const refused = await before?.(params?.arguments); if (refused) return {error: {code: -32000, message: refused}}
    const program = this.#program(name), at = `${name} ${session} ${id}`
    let call, stopped = false
    this.calls.set(at, () => { stopped = true; if (call) program.drop(call.id) })
    try {
      await program.ready
      if (stopped || this.closed) return {error: {code: -32000, message: '멈췄다.'}} // 켜지는 사이 멈췄다. 뒤늦게 쓰지 않는다
      call = program.ask(method, params)
      const answer = await call.answer
      return after ? await after(answer) : answer
    } finally { done?.(); this.calls.delete(at); this.#rest(name, program) }
  }
  cancel(name, session, id) { this.calls.get(`${name} ${session} ${id}`)?.() }
  // 열쇠를 거둔다. 엔진이 하던 말을 이어 가도 이 자리의 도구는 더 쓰지 못한다.
  close() {
    this.closed = true; this.tools.rooms.delete(this.key)
    const programs = [...this.programs.values(), ...this.listing]; this.programs.clear()
    return Promise.allSettled([...[...this.servers.values()].map(server => server.close?.()), ...this.leaving, ...programs.map(program => { clearTimeout(program.timer); return program.close() })])
  }
}

class Tools {
  // made: 미리 받아 둔 목록 {이름: {tools, instructions}}. 있으면 도구 프로그램을 켜지 않고 답한다
  constructor(made = {}) { Object.assign(this, {rooms: new Map(), lists: new Map(Object.entries(made).map(([name, list]) => [name, {made: list}])), rest: REST}) }
  room(servers, more) { const room = new Room(this, servers, more); this.rooms.set(room.key, room); return room }
  port() {
    return this.opened ??= new Promise((resolve, reject) => {
      const server = this.server = http.createServer((request, response) => this.#serve(request, response).catch(error => { console.error(error); if (!response.headersSent) response.writeHead(500); response.end() }))
      server.on('error', reject)
      server.listen(0, '127.0.0.1', () => resolve(server.address().port)); server.unref()
    })
  }
  async #serve(request, response) {
    const refuse = code => { response.writeHead(code); response.end() }
    const room = this.rooms.get(request.headers['x-athena-key']), name = request.url.slice(1)
    // 브라우저가 연 페이지가 이 PC의 주소로 보내는 것도 막는다.
    if (request.headers.origin || request.headers.host !== `127.0.0.1:${this.server.address().port}` || !room?.servers.has(name)) return refuse(403)
    if (request.method === 'DELETE') return refuse(200)
    if (request.method !== 'POST') return refuse(405)
    const parts = []; let size = 0
    for await (const part of request) { if ((size += part.length) > 5e7) return request.destroy(); parts.push(part) }
    let message; try { message = JSON.parse(Buffer.concat(parts).toString('utf8')) } catch { return refuse(400) }
    if (this.rooms.get(room.key) !== room) return refuse(403) // 받는 사이 닫혔다
    const session = request.headers['mcp-session-id'] || ''
    if (message?.id === undefined || !message.method) {
      if (message?.method === 'notifications/cancelled') room.cancel(name, session, message.params?.requestId)
      return refuse(202)
    }
    response.on('close', () => { if (!response.writableEnded) room.cancel(name, session, message.id) }) // 기다리던 쪽이 끊었다
    let out; try { out = await room.answer(name, session, message) } catch (error) { console.error(error); out = {error: {code: -32000, message: '문서 도구를 켜지 못했다.'}} }
    response.writeHead(200, {'content-type': 'application/json', ...(message.method === 'initialize' && {'mcp-session-id': randomUUID()})})
    response.end(JSON.stringify({jsonrpc: '2.0', id: message.id, ...out}))
  }
}

module.exports = {Tools}
