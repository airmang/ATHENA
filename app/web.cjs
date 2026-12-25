// 앱 안에서 보는 브라우저. AI가 쓰는 도구는 browser.cjs의 Playwright MCP 그대로이고, 엣지 대신 여기서 띄운 창(WebContentsView)에 잇는다.
// 창은 앱 화면의 오른쪽 칸에 뜨고 교사도 함께 누르고 적고 로그인한다. 자리(Seat)는 일마다 하나이고, 새 창은 그 자리의 탭이 된다.
// 앱 전체를 여는 디버깅 포트는 쓰지 않는다. 자리마다 제 창만 다룰 수 있는 주소를 이 PC 안에 잠깐 열고, 쓰는 자리가 없으면 닫는다.
const {app, BaseWindow, dialog, WebContentsView, session, shell} = require('electron')
const {randomUUID} = require('node:crypto')
const fs = require('node:fs')
const http = require('node:http')
const net = require('node:net')
const path = require('node:path')
const {PORTAL} = require('./browser.cjs')
const {WorkError} = require('./document.cjs')
const {hotkeys} = require('./tool.cjs')

const BLOCKED = '나이스, 에듀파인 같은 업무포털은 아테나에서 열지 않습니다. 쓰시던 브라우저에서 직접 열어 주세요.'
const portal = url => PORTAL.test(url.replace(/^ws/i, 'http')), PAGE = /^(https?:\/\/|blob:https?:|about:blank$)/i, PART = /^((https?|wss?|blob|data|about):|chrome-extension:\/\/mhjfbmdgcfjbbpaeojofohoefgiehjai\/|chrome:\/\/resources\/)/i // 페이지로 열 수 있는 주소와, 페이지 속에서 불러올 수 있는 주소. 뒤의 둘은 크로미움에 든 PDF 보기와 그 부품이다
const TABS = 20 // 자리 하나의 탭. 넘으면 페이지가 여는 새 창을 받지 않는다. 나쁜 페이지는 누르지 않아도 끝없이 띄운다
const MOST = 20, OVER = `한 번에 ${MOST}개까지만 받아 나머지는 받지 않았습니다. 페이지에서 남은 것을 골라 다시 받아 주세요.` // 교사의 자리에서 한 번 눌러 받는 파일
const seats = new Set()
const leaving = () => dialog.showMessageBoxSync(host(), {type: 'question', message: '이 페이지에 쓰던 글이 있을 수 있습니다. 떠날까요?', detail: '떠나면 저장하지 않은 글은 없어집니다.', buttons: ['그대로 있기', '떠나기'], defaultId: 0, cancelId: 0, noLink: true}) === 1
const MINE = 'mine' // 교사가 직접 여는 브라우저의 자리. 앱에 하나이고 AI의 도구와는 잇지 않는다. 로그인한 메일 같은 화면이 AI에 보이지 않게 일의 자리와 방을 나눈다. "웹 로그인 남겨 두기"는 AI가 함께 쓰는 방의 설정이라 여기에는 듣지 않는다
let host = () => null, shown = {id: null, rect: null} // host: 앱의 큰 창, shown: 화면이 보고 있는 일과 창이 놓일 자리

// 앱은 이름 풀이를 꺼 두었다(tool.cjs). 그래서 이 창의 요청은 모두 아래의 작은 프록시로 보내 노드가 푼다. 업무포털은 여기서 한 번 더 막는다.
// 같은 서버가 Playwright MCP의 연결(upgrade)도 받는다. 연결은 자리의 열쇠를, 프록시는 PASS를 알아야 한다.
const PASS = randomUUID(), pass = 'Basic ' + Buffer.from(`athena:${PASS}`).toString('base64')
let line = null, own = 0 // {server, port}, own: 그 포트
async function listen() {
  line ||= new Promise((resolve, reject) => {
    const server = http.createServer(relay).on('connect', tunnel).on('upgrade', join).on('error', reject)
    server.listen(0, '127.0.0.1', () => resolve({server, port: own = server.address().port})); server.unref()
  })
  return line
}
// 학교 망에 프록시가 있으면 그리로 보낸다.
async function via(url) {
  const [, name, port] = /^PROXY ([^;]+):(\d+)/.exec(await session.defaultSession.resolveProxy(url)) || []
  return name && {host: name, port: Number(port)}
}
async function tunnel(request, socket, head) {
  socket.on('error', () => {})
  if (request.headers['proxy-authorization'] !== pass) return socket.end('HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="athena"\r\n\r\n')
  const {hostname, port} = new URL(`http://${request.url}`)
  if (portal(hostname + '/')) return socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')
  const next = await via(`https://${request.url}/`), far = net.connect(next || {host: hostname.replace(/^\[|\]$/g, ''), port: Number(port) || 80})
  far.on('connect', () => {
    if (next) far.write(`CONNECT ${request.url} HTTP/1.1\r\nHost: ${request.url}\r\n\r\n`); else socket.write('HTTP/1.1 200 OK\r\n\r\n')
    far.write(head); far.pipe(socket); socket.pipe(far)
  }).on('error', () => socket.destroy())
  socket.on('close', () => far.destroy())
}
async function relay(request, response) {
  const url = URL.parse(request.url), {'proxy-authorization': given, 'proxy-connection': _, ...headers} = request.headers
  if (!url || url.protocol !== 'http:') return response.writeHead(403).end()
  if (given !== pass) return response.writeHead(407, {'proxy-authenticate': 'Basic realm="athena"'}).end()
  if (portal(url.href)) return response.writeHead(403).end()
  const next = await via(url.href)
  const far = http.request({...(next || {host: url.hostname.replace(/^\[|\]$/g, ''), port: url.port || 80}), path: next ? url.href : url.pathname + url.search, method: request.method, headers}, answer => { response.writeHead(answer.statusCode, answer.rawHeaders); answer.on('error', () => response.destroy()).pipe(response) }) // 받다가 끊긴 것도 이어 주어야 브라우저가 끝없이 기다리지 않는다
  far.on('error', () => response.destroy()) // 답을 지어 주면 빈 쪽을 잘 연 것으로 안다. 끊어야 did-fail-load가 온다
  request.pipe(far); response.on('close', () => far.destroy())
}
// 이 PC에서 도는 다른 프록시가 물으면 답하지 않는다
app.on('login', (event, _, __, asked, done) => { if (asked.isProxy && asked.host === '127.0.0.1' && asked.port === own) { event.preventDefault(); done('athena', PASS) } })
// 사이트가 이 PC의 인증서를 달라고 하면 내지 않는다. 받지 않으면 일렉트론이 첫 인증서를 묻지 않고 내줘 교사의 이름과 기관이 나간다
app.on('select-client-certificate', (event, _, __, ___, done) => { event.preventDefault(); done() })
// 브라우저가 연 페이지가 보낸 것(Origin이 있다)과 다른 이름으로 온 것은 받지 않는다. 자리 하나에 하나만 잇는다.
async function join(request, socket, head) {
  const {port} = await line, seat = [...seats].find(s => request.url === `/${s.key}`)
  if (request.headers.origin || request.headers.host !== `127.0.0.1:${port}` || !seat || seat.link) return socket.destroy()
  const {wsServer} = require(path.join(__dirname, 'browser', 'node_modules', 'playwright-core', 'lib', 'utilsBundle.js'))
  new wsServer({noServer: true}).handleUpgrade(request, socket, head, link => seat.join(link))
}

// 로그인과 쿠키를 두는 방. 앱 화면의 세션과는 섞이지 않는다. 평소에는 일마다 제 방을 쓰고, 일의 대화를 닫으면 비운다.
// 제 방의 폴더는 앱을 켤 때 지운다(멎어서 못 비운 것까지). 메모리에만 두는 방에서는 크로미움이 PDF 보기의 부품을 막아 PDF가 빈 화면이 된다.
// 교사가 설정에서 "웹 로그인 남겨 두기"를 켰으면 PC에 남는 한 방을 모든 일이 함께 쓴다. 보는 사람이 없는 예약한 일은 그때도 제 방을 쓴다.
const rooms = new Set() // 일마다 둔 제 방
let kept = null
const keeping = () => kept ||= room(session.fromPartition('persist:web'))
function room(made) {
  made.setUserAgent(made.getUserAgent().replace(/ (?!Mozilla|AppleWebKit|Chrome|Safari)[^\s/()]+\/[\d.]+(?= |$)/g, '')) // 앱 이름과 일렉트론을 빼고 크롬으로 알린다. 모르는 브라우저라고 막는 사이트가 있다
  made.setPermissionRequestHandler((_, __, done) => done(false))
  made.setPermissionCheckHandler(() => false)
  made.setSpellCheckerEnabled(false)
  made.webRequest.onBeforeRequest((request, done) => done({cancel: portal(request.url) || !(request.resourceType === 'mainFrame' ? PAGE : PART).test(request.url)}))
  made.on('will-download', (event, item, page) => { const seat = seatOf(page); if (seat) seat.receive(item, page); else event.preventDefault() })
  return made
}
const empty = async room => { await room.clearStorageData(); await room.clearCache(); await room.clearAuthCache() }
const seatOf = page => [...seats].find(seat => seat.tabs.some(tab => tab.page === page))

// 일 하나의 자리. got: 받은 파일을 놓는 곳, onFile(이름): 다 받으면 부른다. more: {keep(): 로그인을 남기는 방을 쓸지, busy(): AI가 도구를 부르고 있는지, masked(이름): 가린 사본으로 놓는 파일인지, folder: 놓는 폴더}
class Seat {
  constructor(id, got, onFile, more = {}) { Object.assign(this, {id, got, onFile, more, key: randomUUID(), tabs: [], kids: new Map(), now: null, link: null, taking: new Set(), refused: false, said: '', folder: false, touched: 0, fell: 0}) }
  // Playwright MCP가 이을 주소. 열기 전에는 비어 있다.
  get at() { return this.port && seats.has(this) ? `ws://127.0.0.1:${this.port}/${this.key}` : '' }
  open() {
    this.refused = false
    return this.opening ||= (async () => {
      seats.add(this); this.port = (await listen()).port
      if (this.more.keep?.()) this.room = keeping(); else rooms.add(this.room = this.own ||= room(session.fromPartition(`persist:job-${randomUUID()}`)))
      await this.room.setProxy({proxyRules: `http://127.0.0.1:${this.port}`, proxyBypassRules: '<-loopback>'})
      if (seats.has(this)) this.add()
    })()
  }
  // 일의 대화를 닫았다. 제 방의 로그인도 비운다.
  async end() { this.close(); const {own} = this; this.own = null; if (rooms.delete(own)) await empty(own).catch(console.error) }
  close() {
    if (!seats.delete(this)) return
    this.opening = null; this.link?.terminate(); this.link = null
    for (const item of this.taking) item.cancel()
    for (const tab of this.tabs.splice(0)) { hold().removeChildView(tab.view); if (!tab.page.isDestroyed()) tab.page.close() }
    this.now = null; host()?.webContents.send('web', {id: this.id})
    if (seats.size) return
    line?.then(({server}) => server.close()); line = null; stage?.destroy(); stage = null
  }
  // 탭 하나를 더한다. page: 페이지가 스스로 연 새 창(연 페이지와 이어진 채로 온다. 로그인 창이 이렇게 뜬다)
  add(given, opener) {
    const view = new WebContentsView(given ? {webContents: given} : {webPreferences: {session: this.room, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, focusOnNavigation: false}}), page = view.webContents
    const tab = {view, page, sid: randomUUID(), opener}
    view.setBounds({x: 0, y: 0, width: 1024, height: 768}); this.tabs.push(tab)
    page.setWindowOpenHandler(({url}) => { if (this.tabs.length >= TABS || !this.#fits(url, true, tab)) return {action: 'deny'}; return {action: 'allow', createWindow: ({webContents}) => this.add(webContents, tab).page} })
    for (const moving of ['will-frame-navigate', 'will-redirect']) page.on(moving, event => { if (!this.#fits(event.url, event.isMainFrame, tab)) event.preventDefault() })
    // 일렉트론의 알림 창은 앱의 큰 창을 막고 AI가 답해도 닫히지 않는다. 대신 주소 줄 아래에 보이고, 교사와 AI 가운데 먼저 답하는 쪽을 따른다.
    page.removeAllListeners('-run-dialog')
    page.on('-run-dialog', ({dialogType, messageText}, done) => { if (dialogType === 'prompt') return done(false, ''); tab.ask = {text: messageText.slice(0, 500), choose: dialogType === 'confirm', done}; this.tell() })
    hotkeys(page, () => host()); page.on('focus', () => this.tell())
    page.on('before-input-event', (event, key) => { if (key.type === 'keyDown' && key.key === 'F6') { event.preventDefault(); host()?.webContents.focus(); host()?.webContents.send('term-out') } }) // 터미널(term.cjs)처럼 키보드로 빠져나온다
    page.on('input-event', (_, {type}) => { this.touched = Date.now(); if (/down|tap/i.test(type)) this.fell = 0 }) // 마우스가 지나간 것은 누른 것이 아니다
    page.on('did-navigate', () => { tab.landed = true; tab.bare = '' })
    page.on('will-prevent-unload', event => { if (this.id === MINE) this.pick(tab); if (this.id !== MINE || leaving()) event.preventDefault() }) // 떠나도 되는지 묻는 쪽이다. 교사의 자리에서는 묻고, AI의 자리에서는 그냥 떠난다. 두면 말없이 그 자리에 멈춘다
    page.on('did-start-navigation', event => { if (event.isMainFrame && !event.isSameDocument) this.said = '' })
    page.on('did-fail-load', (_, code, __, url, main) => {
      if (!main || code === -3) return
      if (url === tab.bare) { tab.bare = ''; return void page.loadURL(url.replace('https', 'http')).catch(() => {}) } // http만 되는 누리집이 있어 한 번 더 연다
      this.#say(portal(url) ? BLOCKED : '페이지를 열지 못했습니다. 주소와 인터넷 연결을 확인해 주세요.', false, tab)
    })
    for (const event of ['did-start-loading', 'did-stop-loading', 'did-navigate', 'did-navigate-in-page', 'page-title-updated']) page.on(event, () => this.tell())
    page.once('destroyed', () => this.#gone(tab))
    page.debugger.attach('1.3')
    page.debugger.on('message', (_, method, params, sid) => { if (method === 'Target.attachedToTarget') this.kids.set(params.sessionId, tab); if (method === 'Page.javascriptDialogClosed') { tab.ask = null; this.tell() } if (method === 'Page.fileChooserOpened' && !this.more.busy?.()) return void this.#choose(tab, params, sid); this.#send({method, params, sessionId: sid || tab.sid}) }) // kids: 페이지 속 다른 출처의 틀이 어느 탭의 것인지
    tab.info = (given ? Promise.resolve() : page.loadURL('about:blank')).then(() => { view.setVisible(true); place() /* 한 번도 보인 적 없는 창은 감춘 채로 그리지 않는다 */; return page.debugger.sendCommand('Target.getTargetInfo') }) // 아무것도 열지 않은 창은 멎은 것으로 보인다
     .then(({targetInfo}) => targetInfo)
    tab.known = this.link ? this.#announce(tab) : tab.info; tab.known.catch(() => {})
    this.pick(tab)
    return tab
  }
  #gone(tab) {
    const at = this.tabs.indexOf(tab); if (at < 0) return
    this.tabs.splice(at, 1); hold().removeChildView(tab.view)
    tab.info.then(info => this.#send({method: 'Target.detachedFromTarget', params: {sessionId: tab.sid, targetId: info.targetId}}), () => {})
    if (this.now === tab) this.pick(this.tabs.includes(tab.opener) ? tab.opener : this.tabs.at(-1) || null) // 마지막 탭을 닫아도 자리는 남는다. AI가 새 탭을 열 수 있다
  }
  pick(tab) { this.now = tab; place(); this.tell() }
  #fits(url, main, tab) {
    if (portal(url)) { if (main) { this.refused = true; this.#say(BLOCKED, false, tab) } return false }
    return (main ? PAGE : PART).test(url)
  }
  // tab: 그 탭에서 못 연 까닭이면 그 탭을 볼 때만 보인다
  #say(text, folder = false, tab = null) { Object.assign(this, {said: text, folder, whose: tab}); this.tell() }
  // 교사가 파일 고르는 칸을 눌렀다. 도구가 이 물음을 가로채 두어 그대로 넘기면 창은 뜨지 않고 AI만 다음에 답을 재촉받는다. 앱이 직접 고르는 창을 띄운다.
  async #choose({page}, {mode, backendNodeId}, sid) {
    const {filePaths: files} = await dialog.showOpenDialog(host(), {title: '올릴 파일 고르기', properties: ['openFile', ...(mode === 'selectMultiple' ? ['multiSelections'] : [])]})
    if (files.length && !page.isDestroyed()) await page.debugger.sendCommand('DOM.setFileInputFiles', {files, backendNodeId}, sid || undefined).catch(() => {}) // 고르는 사이 다른 쪽으로 넘어갔으면 넣을 칸이 없다
  }
  // 받은 파일을 놓았다. 놓지 못했으면 as가 없다.
  took(name, as) {
    this.#say(as ? `받은 파일: ${as}. ${this.id === MINE ? '다운로드' : '이 일의'} 폴더에 두었습니다.${this.more.masked?.(as) ? ' 이름과 연락처를 찾아 가린 사본입니다.' : ''}${this.fell > MOST ? ` ${OVER}` : ''}` : `${name} 파일은 읽을 수 없어 이 일에 넣지 못했습니다.`, Boolean(as && this.more.folder))
  }
  // 교사가 보는 탭이 AI가 잡고 있는 탭과 다르면 그 번호. at: AI의 탭 번호(도구의 답에 없으면 앞서 안 것을 쓴다). 번호는 도구의 목록과 차례가 같다.
  apart(at) {
    if (at >= 0) this.aim = this.tabs[at]
    return this.tabs.includes(this.aim) && this.aim !== this.now ? this.tabs.indexOf(this.now) : -1
  }
  // 앱 화면의 주소 줄에 보일 것. 페이지가 정한 글(제목, 주소)이라 화면은 글자로만 적는다.
  state() {
    const page = this.now?.page
    return {id: this.id, open: true, focused: Boolean(page?.isFocused()), said: !this.whose || this.whose === this.now ? this.said : '', folder: this.folder, ...(page && {url: page.getURL(), loading: page.isLoading(), back: page.navigationHistory.canGoBack(), ask: this.now.ask && {text: this.now.ask.text, choose: this.now.ask.choose}}), tabs: this.tabs.map(tab => ({title: tab.page.getTitle().replace(/^about:blank$/, '') || '새 탭', on: tab === this.now}))}
  }
  tell() { if (seats.has(this)) host()?.webContents.send('web', this.state()) }
  receive(item, page) {
    const tab = this.tabs.find(tab => tab.page === page)
    if (tab.opener && !tab.landed) page.close() // 받기만 하려고 열린 빈 탭이다. 받는 일은 이어진다
    // 나쁜 페이지는 누르지 않아도 다운로드 폴더에 끝없이 쌓는다. 교사가 한 번 누를 때마다 정한 만큼만 받고, 넘친 것은 알린다
    if (this.id === MINE && ++this.fell > MOST) { item.cancel(); return this.#say(OVER) }
    const {name, ext} = path.parse(item.getFilename()), making = this.id === MINE ? path.join(this.got, `${name}.${randomUUID().slice(0, 8)}.받는 중`) : path.join(this.got, '..', '받는 중', randomUUID())
    fs.mkdirSync(path.dirname(making), {recursive: true}); item.setSavePath(making); this.taking.add(item)
    item.on('updated', (_, state) => { if (state === 'interrupted') item.cancel() })
    item.once('done', (_, state) => {
      this.taking.delete(item)
      if (state !== 'completed') { fs.rmSync(making, {force: true}); return this.#say(`${name + ext} 파일을 다 받지 못했습니다. 다시 받아 주세요.`) }
      try {
        fs.mkdirSync(this.got, {recursive: true})
        let file = path.join(this.got, name + ext); for (let n = 2; fs.existsSync(file); n++) file = path.join(this.got, `${name} (${n})${ext}`)
        fs.renameSync(making, file); this.onFile(path.basename(file))
      } catch (error) { console.error(error); this.#say(`${name + ext} 파일을 폴더에 두지 못했습니다. 다시 받아 주세요.`); fs.rm(making, {force: true, maxRetries: 5, retryDelay: 200}, () => {}) } // 윈도에서는 백신이 잠시 잡고 있을 수 있다
    })
  }
  // 교사가 주소 줄에서 하는 것
  act(what, value) {
    const page = this.now?.page
    this.touched = Date.now(); this.fell = 0
    const leave = tab => { const {page} = tab; page.once('destroyed', () => { if (!this.tabs.length) close() }); page.close({waitForBeforeUnload: true}) } // 쓰던 글이 있는 쪽이면 먼저 묻는다
    const close = () => this.id === MINE ? this.end() : this.close() // 교사의 자리는 닫으면 로그인도 비운다. 일의 자리는 그 일의 대화를 닫을 때 비운다
    if (what === 'close') return this.id === MINE && this.tabs.length ? [...this.tabs].forEach(leave) : close()
    if (what === 'new') return void this.add()
    if (what === 'folder') return void shell.openPath(this.more.folder)
    if (what === 'pick') return this.tabs[value] && this.pick(this.tabs[value])
    if (what === 'shut') return this.tabs[value] && (this.id === MINE || this.tabs.length > 1 ? leave(this.tabs[value]) : close())
    if (what === 'answer') { const {ask} = this.now || {}; if (ask) { this.now.ask = null; ask.done(value === true, ''); this.tell() } return }
    if (what === 'back') return page?.navigationHistory.goBack()
    if (what === 'reload') return page?.reload()
    const text = value.trim(), named = /^[a-z][a-z\d+.-]*:(?!\d)/i.test(text), find = this.id === MINE && !named && (/\s/.test(text) || !/[.:]/.test(text)) // 교사가 주소가 아닌 말을 적으면 찾는다
    const url = URL.parse(find ? `https://www.google.com/search?q=${encodeURIComponent(text)}` : named ? text : `https://${text}`)
    if (!url || !PAGE.test(url.href)) throw new WorkError('열 수 없는 주소입니다. https://로 시작하는 주소를 적어 주세요.')
    if (portal(url.href)) throw new WorkError(BLOCKED)
    const tab = this.now || this.add(), go = () => { tab.bare = named || find ? '' : url.href; return tab.page.loadURL(url.href) } // bare: 앞을 적지 않아 https로 여는 주소. 막 만든 탭의 빈 쪽이 열리며 지우지 않게 열 때 적는다
    if (this.id === MINE) tab.page.focus() // 보통 브라우저처럼 연 쪽으로 들어가 키보드로 읽는다
    tab.info.then(go, go).catch(() => {}) // 막 만든 탭은 빈 쪽을 다 연 뒤에 연다. 겹치면 뒤에 연 것이 사라질 때가 있다. 열지 못한 까닭은 did-fail-load가 알린다
  }

  // 아래는 Playwright MCP와 창의 디버거를 잇는 것(CDP). 브라우저 전체에 하는 말은 여기서 답하고, 탭에 하는 말만 그 탭에 넘긴다.
  join(link) {
    this.link = link
    link.on('message', raw => this.#answer(JSON.parse(raw)))
    link.on('close', () => { if (this.link === link) this.close() }) // AI가 닫았거나 도구 프로그램이 꺼졌다. 엣지 창처럼 함께 닫힌다
    link.on('error', () => {})
  }
  #send(message) { if (this.link?.readyState === 1) this.link.send(JSON.stringify(message)) }
  async #announce(tab) {
    const info = await tab.info, opener = await tab.opener?.info
    this.#send({method: 'Target.attachedToTarget', params: {sessionId: tab.sid, targetInfo: {...info, type: 'page', attached: true, browserContextId: 'athena', ...(opener && {openerId: opener.targetId})}, waitingForDebugger: false}})
    return info
  }
  async #answer({id, method, params, sessionId}) {
    try { this.#send({id, sessionId, result: await (sessionId ? this.#page(sessionId, method, params) : this.#whole(method, params)) || {}}) } catch (error) { this.#send({id, sessionId, error: {code: -32000, message: error.message}}) }
  }
  async #whole(method, params) {
    if (method === 'Browser.getVersion') return {protocolVersion: '1.3', product: `Chrome/${process.versions.chrome}`, revision: '', userAgent: this.room.getUserAgent(), jsVersion: ''}
    if (method === 'Target.setAutoAttach') for (const tab of this.tabs) await this.#announce(tab)
    if (method === 'Target.createTarget') return {targetId: (await this.add().known).targetId}
    if (method === 'Target.closeTarget') for (const tab of [...this.tabs]) if ((await tab.info).targetId === params.targetId) tab.page.close()
  }
  async #page(sid, method, params) {
    const own = this.tabs.find(tab => tab.sid === sid), tab = own || this.kids.get(sid)
    if (!tab || tab.page.isDestroyed()) throw new Error('닫힌 창이다.')
    if (method === 'Page.bringToFront') return void this.pick(tab)
    if (/^(Browser|Target)\./.test(method) && method !== 'Target.setAutoAttach') return // 다른 창(앱 화면)이나 앱 창 자체에 닿는 말
    if (method === 'Page.navigate' && !this.#fits(params.url, true, tab)) throw new Error('이 주소는 열지 않는다.')
    return tab.page.debugger.sendCommand(method, params, own ? undefined : sid)
  }
}

// 창을 붙여 둘 곳. 어디에도 붙어 있지 않은 창은 그림을 그리지 않아 도구가 기다리다 멎는다. 큰 창을 닫았으면 보이지 않는 창에 붙여 하던 일을 잇는다.
let stage = null
const hold = () => (host() || (stage ||= new BaseWindow({show: false, width: 1024, height: 768}))).contentView
// 보고 있는 일의 지금 탭만 앱 화면이 알려 준 자리에 보인다. 나머지는 감춘 채로 일한다. 자리는 글자 크기(확대)에 맞춘다.
function place() {
  if (!seats.size) return
  const all = hold(), z = host()?.webContents.getZoomFactor(), {id, rect} = shown
  for (const seat of seats) for (const tab of seat.tabs) {
    const on = Boolean(z && rect && seat.id === id && tab === seat.now)
    if (!all.children.includes(tab.view)) all.addChildView(tab.view)
    if (on) tab.view.setBounds({x: Math.round(rect.x * z), y: Math.round(rect.y * z), width: Math.round(rect.width * z), height: Math.round(rect.height * z)})
    tab.view.setVisible(on)
  }
}
const seatFor = id => [...seats].findLast(seat => seat.id === id)
// 교사의 자리는 처음 주소를 적을 때 만들고 늘 제 방을 쓴다. 받은 파일은 보통 브라우저처럼 윈도의 다운로드 폴더에 둔다.
async function mine() {
  const had = seatFor(MINE); if (had) { await had.open(); return had }
  const got = app.getPath('downloads'), seat = new Seat(MINE, got, name => seat.took(name, name), {folder: got})
  await seat.open(); return seat
}

module.exports = {
  start(window) { host = window; const at = path.join(app.getPath('userData'), 'Partitions'); if (fs.existsSync(at)) for (const name of fs.readdirSync(at)) if (name.startsWith('job-')) try { fs.rmSync(path.join(at, name), {recursive: true, force: true, maxRetries: 3}) } catch (error) { console.error(error) } }, place, // 아직 잠긴 방은 다음에 켤 때 지운다. place: 큰 창을 닫거나 새로 열었을 때도 부른다
  seat: (...given) => new Seat(...given),
  show({id, rect}) { shown = {id, rect: rect && Object.values(rect).every(Number.isFinite) && rect.width > 0 && rect.height > 0 ? rect : null}; place() },
  act: ({id, what, value}) => id === MINE && what === 'open' ? mine().then(seat => seat.act('open', String(value))) : seatFor(id)?.act(String(what), what === 'open' ? String(value) : value),
  states: () => [...seats].map(seat => seat.state()),
  leave: () => seatFor(MINE)?.end(), // 앱을 끝낸다. 일의 자리는 그 일의 대화를 닫을 때 비운다
  // 로그인과 쿠키, 받아 둔 화면을 지운다. 열어 둔 페이지도 닫는다. all이 아니면 PC에 남긴 것과 그것을 쓰던 페이지만 지운다.
  async forget(all = true) { for (const seat of [...seats]) if (all || seat.room === kept) seat.close(); await Promise.all([keeping(), ...(all ? rooms : [])].map(empty)) }
}
