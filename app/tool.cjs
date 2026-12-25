// 교사가 말로 만든 화면 도구를 띄우는 자리. AI가 짠 코드가 돌기 때문에 앱의 화면과 창, 세션, 다리를 모두 따로 둔다.
// 도구는 인터넷, 파일, 새 창, 다른 주소에 닿지 못하고, 이 일에 연결된 자료의 줄만 읽는다. 보호를 끈 일에서 인터넷을 쓴다고 적은 도구만 따로 둔 세션에서 https와 wss가 열리고, 나머지는 똑같이 막힌다(webtool.cjs).
// 앱과 도구는 MCP Apps 규격(https://modelcontextprotocol.io/extensions/apps, 2026-01-26)대로 말한다: 도구는 앱이 그린 틀 안의 iframe에서 돌고, postMessage로 JSON-RPC를 주고받는다.
// 그래서 다른 MCP Apps 도구도 그대로 돌고, 아테나의 도구도 규격의 말만 쓴다. 자료 읽기는 앱만 부를 수 있는 도구 athena_rows 하나다.
// 보통 웹앱처럼 브라우저 저장소(localStorage)에 적을 수 있다. 브라우저 자체는 PC에 아무것도 남기지 않고, 적은 것은 앱이 도구마다 따로(<data>/페이지/<도구 id>/) 옮겨 두었다가 다음에 띄울 때 다시 넣어 준다.
const {app, WebContentsView, session, ipcMain, protocol} = require('electron')
const path = require('node:path')
const {WorkError} = require('./document.cjs')
const webtool = require('./webtool.cjs')

// 요청을 다 막아도 <link rel=dns-prefetch>는 주소의 이름만 따로 풀어(DNS) 그 이름에 자료를 실어 내보낼 수 있다. 앱은 크로미움으로 인터넷을 쓰지 않으므로(엔진과 나이스는 노드와 파이썬이 한다) 이름 풀이를 아예 끈다.
// 앱이 준비되기 전에 걸어야 해서 이 파일을 불러올 때 건다.
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND, EXCLUDE 127.0.0.1') // 이 PC 자신(127.0.0.1)은 이름 풀이가 아니라 남긴다

// 표준 주소로 올려야 도구에 제 출처가 생겨 저장소를 쓸 수 있다. 이것도 앱이 준비되기 전에 건다.
protocol.registerSchemesAsPrivileged([{scheme: 'athena-tool', privileges: {standard: true, secure: true}}])

const ADDRESS = 'athena-tool://run/', VIEW = ADDRESS + 'view', STORE_LIMIT = 30_000_000 // 브라우저가 받는 양(약 5MB)을 JSON으로 적어도 넘지 않을 만큼
const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; object-src 'none'; form-action 'none'; base-uri 'none'; frame-src 'none'; webrtc 'block'"
const WEB = "default-src https: wss: data: blob: 'unsafe-inline' 'unsafe-eval'; object-src 'none'; form-action 'none'; base-uri 'none'; webrtc 'block'" // 인터넷을 쓰는 도구
// 틀: 앱이 쓰는 빈 쪽. 스크립트는 없고, 도구를 iframe 하나에 담는다. 오가는 말은 preload가 앱에 넘긴다(규격의 sandbox proxy 자리)
const FRAME = `<!doctype html><html><head><meta charset="utf-8"><style>html,body,iframe{margin:0;border:0;padding:0;width:100%;height:100%;display:block;overflow:hidden}</style></head><body><iframe src="${VIEW}" sandbox="allow-scripts allow-same-origin allow-forms"></iframe></body></html>`
const FRAME_CSP = "default-src 'none'; style-src 'unsafe-inline'; frame-src 'self'; script-src 'none'; base-uri 'none'; form-action 'none'"
const PROTOCOL = '2026-01-26'
// 도구가 부를 수 있는 것. AI의 도구 목록에는 들어가지 않는다(visibility: app).
const ROWS = {name: 'athena_rows', title: '연결한 자료 읽기', description: '이 도구에 연결한 엑셀, csv 자료의 줄을 실제 값으로 준다. k는 연결한 차례(0부터).',
  inputSchema: {type: 'object', properties: {k: {type: 'integer', minimum: 0, maximum: 7}}, required: ['k'], additionalProperties: false}, _meta: {ui: {visibility: ['app']}}}
// 앱이 갖고 온 업무 견본(school.cjs SAMPLES)만 부를 수 있는 것. AI가 짠 도구에는 주지 않는다: 명단 전체가 도구로 넘어가거나, 도구가 제 마음대로 새 일의 글을 적지 못하게.
// athena_roster: 이 PC에 넣어 둔 학생 명단. athena_hand: 견본에 적은 것을 새 일의 자료로 넣고 할 말을 적어 둔다. 보내는 것은 교사가 한다.
// athena_setuk: 교사가 고르기 창에서 고른 세특 표(made면 그 이름의 자료를 맡긴 일에서 아테나가 만든 점검 결과)를 PC에서 읽고 점검해 준다. 어느 파일인지는 도구가 정하지 못한다.
const SAMPLE = {athena_roster: () => ({lists: works.school.roster().lists.map(({name, group, people}) => ({name, group, people: people.map(({name, no, number}) => ({name, no, number}))}))}),
  athena_hand: ({name, rows, say}) => {
    if (typeof name !== 'string' || typeof say !== 'string' || !Array.isArray(rows) || rows.length < 2 || !rows.every(row => Array.isArray(row) && row.every(v => typeof v === 'string'))) throw new WorkError('넘길 기록이 없습니다.')
    ask_.hand({name, text: '\ufeff' + rows.map(row => row.map(v => /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v).join(',')).join('\r\n') + '\r\n', say}); return {}
  },
  athena_setuk: async ({made}) => { const file = made ? '' : await ask_.setuk(); return made || file ? works.written(file, made) : {rows: null} }}
// 아테나가 tool_build로 만든 도구에 넣는 작은 규격 클라이언트. 도구 코드는 예전처럼 athena.rows(k)를 부르고, 그 아래로는 규격의 말(ui/initialize, tools/call)만 오간다.
// 파일에 넣지 않고 띄울 때 넣어, 앞서 만든 도구도 그대로 돈다. 다른 MCP Apps 도구는 제 클라이언트를 가져오므로 넣지 않는다.
const CLIENT = `<script>(() => {
  let next = 1; const wait = new Map(), post = m => parent.postMessage({jsonrpc: '2.0', ...m}, '*')
  const ask = (method, params) => new Promise((ok, no) => { const id = 'a' + next++; wait.set(id, {ok, no}); post({id, method, params}) })
  addEventListener('message', ({source, data: m}) => {
    if (source !== parent || m?.jsonrpc !== '2.0') return
    if (!m.method && wait.has(m.id)) { const w = wait.get(m.id); wait.delete(m.id); return m.error ? w.no(new Error(m.error.message)) : w.ok(m.result) }
    if (m.method === 'ui/resource-teardown') { dispatchEvent(new Event('athena-close')); post({id: m.id, result: {}}) } // athena-close에서는 바로(동기로) 적는다. 답을 보내면 앱이 곧 옮긴다
    else if (m.method && m.id !== undefined) post({id: m.id, error: {code: -32601, message: 'Method not found'}})
  })
  const ready = ask('ui/initialize', {protocolVersion: '${PROTOCOL}', appInfo: {name: document.title || 'athena-tool', version: '1'}, appCapabilities: {availableDisplayModes: ['inline']}}).then(r => { post({method: 'ui/notifications/initialized', params: {}}); return r })
  const sample = async (name, args) => { await ready; const r = await ask('tools/call', {name, arguments: args}); if (r.isError) throw new Error(r.content[0].text); return r.structuredContent } // 업무 견본에서만 된다
  window.athena = Object.freeze({
    host: ready.then(r => r.hostContext),
    rows: async k => {
      await ready
      const r = await ask('tools/call', {name: 'athena_rows', arguments: {k}})
      if (r.isError) throw new Error(r.content?.[0]?.text || '자료를 읽지 못했습니다.')
      return r.structuredContent.sheets
    },
    roster: async () => (await sample('athena_roster', {})).lists,
    hand: given => sample('athena_hand', given),
    setuk: given => sample('athena_setuk', given || {})
  })
})()</script>`
const withClient = html => !/id=["']?athena-tool/.test(html) ? html : /<head\b[^>]*>/i.test(html) ? html.replace(/<head\b[^>]*>/i, head => head + CLIENT) : CLIENT + html
const rooms = {}
let view, bound, host, works, ask_, rect_, flushing = Promise.resolve()
const live = new Map() // 아직 닫히지 않은 도구 창 → 그 도구. 닫는 중인 도구의 마지막 답(닫기)도 받으려고 둔다 // bound: 지금 띄운 도구가 어느 일의 어느 판인지. 도구가 스스로 말하지 못하고 여기 적힌 것으로만 자료를 내준다

const NEAR = /^\[|^[\d.]+$|(^|\.)localhost\.?$/ // 학교 프록시를 쓸 때는 중계가 없어 숫자 주소와 이 PC를 여기서 막는다. 크로미움이 다른 꼴의 숫자 주소도 이 꼴로 바꾸어 준다
function session_(web) { return (rooms[web ? 'web' : 'closed'] ||= ready_(web)) } // 준비가 끝나기 전에 두 번째로 띄워도 같은 준비를 기다린다
async function ready_(web) {
  const room = session.fromPartition(web ? 'athena-tool-web' : 'athena-tool') // 이름이 persist:로 시작하지 않아 PC에 아무것도 남기지 않는다
  room.setPermissionRequestHandler((_, __, done) => done(false))
  room.setPermissionCheckHandler(() => false)
  room.on('will-download', event => event.preventDefault())
  room.setSpellCheckerEnabled(false) // 맞춤법 사전을 받으러 나가지 않는다
  await room.setProxy({proxyRules: 'http://127.0.0.1:9', proxyBypassRules: '<-loopback>'}) // 아래에서 놓친 요청이 있어도 갈 곳이 없게 한다. 걸린 뒤에 도구를 띄운다. 인터넷을 쓰는 도구의 길은 띄울 때마다 새로 낸다(open)
  room.webRequest.onBeforeRequest((request, done) => done({cancel: request.url !== ADDRESS && request.url !== VIEW && !/^(data|blob):/.test(request.url) && !(web && /^(https|wss):/.test(request.url) && bound?.road && works.toolOnline(bound) && !(bound.road.system && NEAR.test(new URL(request.url).hostname)))})) // 띄운 사이 보호를 켜면 그때부터 막힌다
  const page = (text, csp) => new Response(text, {headers: {'content-type': 'text/html; charset=utf-8', 'content-security-policy': csp, 'cache-control': 'no-store'}})
  room.protocol.handle('athena-tool', request => !bound ? new Response('', {status: 404}) : request.url === ADDRESS ? page(FRAME, FRAME_CSP)
    : request.url === VIEW && !bound.served ? (bound.served = true, page(withClient(bound.html), web ? WEB : CSP)) : new Response('', {status: 404})) // 도구는 한 번만 준다. 다시 부르려면 앱이 새로 띄운다
  return room
}

// 도구 창의 저장소를 그대로 읽는다. 도구의 코드가 고쳐 놓을 수 없는 따로 된 자리(isolated world)에서 읽는다.
const READ = 'JSON.stringify(Object.fromEntries(Array.from({length: localStorage.length}, (_, k) => localStorage.key(k)).map(key => [key, localStorage.getItem(key)])))'
async function keep(page, mine) {
  if (page.isDestroyed() || !mine.ready) return // 앞서 적은 것을 다 넣었다고 preload가 알리기 전에는 옮기지 않는다. 빈 저장소를 옮기면 그것을 지우게 된다
  let timer
  const text = await Promise.race([page.executeJavaScriptInIsolatedWorld(1000, [{code: READ}]), new Promise(done => { timer = setTimeout(done, 3000) })]).finally(() => clearTimeout(timer)) // 멎은 도구 때문에 다음 도구를 못 띄우는 일이 없게
  if (typeof text !== 'string') throw new Error('도구가 답하지 않음')
  if (text === mine.kept) return
  if (text.length > STORE_LIMIT) throw new Error('too big')
  works.toolKeep(mine, JSON.parse(text)); mine.kept = text
}

// 옮기지 못하면 앱 화면에 알린다. 멎은 도구가 한 번 늦는 것은 넘기고 두 번 거푸 못 하면 알리며, 다시 되기 전까지는 한 번만 알린다.
function failed(mine, error, last) {
  console.error(error)
  if (++mine.failed < 2 && !last && error.message !== 'too big') return
  if (mine.told) return
  mine.told = true
  if (host && !host.isDestroyed()) host.webContents.send('notice', error.message === 'too big'
    ? `"${mine.name.replace(/\.html$/i, '')}"에 적은 것이 너무 많아 저장하지 못했습니다. 지금부터 적는 것은 다음에 열 때 남지 않습니다. 필요 없는 기록을 지워 주세요.`
    : `"${mine.name.replace(/\.html$/i, '')}"에 적은 것을 저장하지 못했습니다. ${last ? '마지막으로 저장된 것까지만 남습니다.' : '계속 다시 해 봅니다.'}`)
}

// 지금 하는 옮기기 뒤에 이어 한다. 옮기기가 겹쳐 늦게 읽은 옛 값이 새 값을 덮지 않게 한 줄로 세운다.
function save(page, mine, last = false) {
  mine.waiting = (mine.waiting || 0) + 1
  return (mine.saving = (mine.saving || Promise.resolve()).then(() => keep(page, mine)).then(() => { mine.failed = 0; mine.told = false }, error => failed(mine, error, last)).finally(() => mine.waiting--))
}

// 닫고, 마지막으로 적은 것까지 다 옮기면 끝나는 약속을 돌려준다(앱을 끝내거나 다른 PC로 옮기기 전에 기다린다).
function close() {
  turn++ // 기다리는 중인 띄우기도 거둔다
  if (!view) return flushing
  const old = view, mine = bound; view = bound = null
  try { if (host && !host.isDestroyed()) host.contentView.removeChildView(old) } catch (error) { console.error(error) }
  clearInterval(mine?.timer); mine?.road?.cut()
  // 규격대로 도구에 닫는다고 알리고 답을 잠깐 기다린다(도구가 마지막 것을 적을 틈). 그다음 마지막으로 적은 것까지 옮긴다. 다음 도구는 이것이 끝난 뒤에 띄운다
  mine.closing = true
  flushing = flushing.then(() => teardown(old.webContents, mine)).then(() => save(old.webContents, mine, true)).finally(() => { live.delete(old.webContents); if (!old.webContents.isDestroyed()) old.webContents.close() })
  return flushing
}

// 도구나 웹 화면을 누른 뒤에도 앱의 단축키가 듣게, 정한 넷만 초점과 함께 앱 화면에 넘긴다(Ctrl+F는 페이지를 닫고 대화에서 찾으므로 빼 둔다). 자판에서 온 글쇠에만 일어나는 일이라 도구의 코드는 부를 수 없다. Esc는 도구가 쓸 수 있어 넘기지 않는다
function hotkeys(page, host) {
  page.on('before-input-event', (event, input) => {
    const keyCode = {KeyN: 'N', KeyK: 'K', Comma: ',', Slash: '/'}[input.code], win = host()
    if (!win || !keyCode || input.type !== 'keyDown' || !input.control || input.alt || input.shift || input.meta || input.isAutoRepeat) return
    event.preventDefault(); win.webContents.focus(); win.webContents.sendInputEvent({type: 'keyDown', keyCode, modifiers: ['control']})
  })
}

// 앱 화면이 정해 준 자리에 도구를 띄운다. 멎은 도구는 이것을 다시 불러 새로 띄운다.
let turn = 0
async function open(win, ask) {
  close()
  const me = ++turn
  await flushing // 앞의 도구가 적은 것을 다 옮긴 뒤에
  if (me !== turn) return {}
  // 내 페이지에서 열면 ask.page만 온다. 코드와 저장소를 어디서 읽고 적을지는 works가 정한다(페이지마다 따로 보관)
  const tool = works.toolSource(ask.page !== undefined ? {page: String(ask.page)} : {id: ask.id, name: ask.name, version: ask.version}), web = tool.online === true
  if (web) await ask_.warn?.(tool)
  const ses = await session_(web), road = web && me === turn ? await webtool.road(session.defaultSession) : null
  if (road && me === turn) await ses.setProxy(road.proxy)
  if (me === turn) await ses.clearStorageData() // 앞에 띄운 다른 일·페이지의 도구가 적은 것이 남지 않게 비우고, 아래에서 이 도구의 것을 넣는다
  if (me !== turn) { road?.cut(); return {} } // 기다리는 사이 다른 도구를 띄우라고 했으면 그쪽만 띄운다
  bound = {id: tool.id, page: tool.page, sample: tool.sample === true, asPage: ask.page !== undefined, name: tool.name, version: tool.version, html: tool.html, rows: new Map(), store: tool.store, kept: JSON.stringify(tool.store), asked: new Map(), n: 0, failed: 0, road}
  view = new WebContentsView({webPreferences: {session: ses, disableDialogs: true, preload: path.join(__dirname, 'tool-preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false, devTools: false}})
  const page = view.webContents; host = win
  page.setWindowOpenHandler(() => ({action: 'deny'}))
  const mine = bound; live.set(page, mine)
  if (road) page.on('login', (event, _, asked, done) => road.login(event, asked, done))
  const inside = event => web && !event.isMainFrame && event.frame?.parent && event.frame.parent !== page.mainFrame && /^https:/.test(event.url) // 인터넷을 쓰는 도구가 제 안에 담은 지도나 동영상 틀. 도구 자신은 떠나지 못한다
  for (const moving of ['will-navigate', 'will-redirect', 'will-attach-webview']) page.on(moving, event => { if (moving !== 'will-redirect' || !inside(event)) event.preventDefault() })
  page.on('will-frame-navigate', event => { // 틀이 도구를 담는 첫 걸음 하나만 둔다. 그 밖의 이동은 막는다
    if (!mine.framed && !event.isMainFrame && event.url === VIEW && event.frame?.parent === page.mainFrame) mine.framed = true
    else if (!inside(event)) event.preventDefault()
  })
  hotkeys(page, () => win)
  page.setWebRTCIPHandlingPolicy('disable_non_proxied_udp')
  view.setVisible(false); win.contentView.addChildView(view)
  page.on('render-process-gone', () => { mine.ready = false })
  mine.timer = setInterval(() => { if (!mine.waiting) save(page, mine) }, 1500) // 도구가 적으면 1.5초쯤 뒤 일 폴더로 옮긴다
  seat(rect_) // 앞 도구를 닫는 사이 화면이 알려 준 자리에 바로 둔다
  page.once('did-finish-load', () => { if (view?.webContents === page) seat(rect_) }) // 글자 크기는 쪽을 연 뒤에야 먹는다
  page.loadURL(ADDRESS).catch(error => { console.error(error); if (view?.webContents === page) close() }) // 띄우지 못하면 빈 창을 남기지 않는다
  return {version: tool.version, web, savable: tool.savable}
}

// 자리는 앱 화면의 글자 크기(확대)에 맞춰 옮긴다. 자리를 주지 않으면 감춘다(다른 화면이나 창이 위에 있을 때).
function seat(rect) {
  rect_ = rect // 띄우는 중이라 아직 창이 없어도 기억해 두었다가 띄울 때 쓴다. 화면은 자리가 그대로면 다시 알리지 않으므로, 새로 띄울 때도 앞 도구의 자리를 그대로 쓴다
  if (!view || !host || host.isDestroyed()) return
  const z = host.webContents.getZoomFactor(), ok = rect && [rect.x, rect.y, rect.width, rect.height].every(Number.isFinite) && rect.width > 0 && rect.height > 0
  view.webContents.setZoomFactor(z)
  if (ok) view.setBounds({x: Math.round(rect.x * z), y: Math.round(rect.y * z), width: Math.round(rect.width * z), height: Math.round(rect.height * z)})
  view.setVisible(Boolean(ok))
  if (ok && bound?.started) tell(view.webContents, 'ui/notifications/host-context-changed', {containerDimensions: size()})
}

// 앱이 도구에게 하는 말. preload가 iframe에 건넨다.
const tell = (page, method, params, id) => { if (!page.isDestroyed()) page.send('tool-mcp', {jsonrpc: '2.0', ...(id === undefined ? {} : {id}), method, params}) }
const size = () => { const b = view?.getBounds() || {width: 0, height: 0}, z = host?.isDestroyed() ? 1 : host?.webContents.getZoomFactor() || 1; return {width: Math.round(b.width / z), height: Math.round(b.height / z)} }
function teardown(page, mine) {
  if (!mine.started || page.isDestroyed()) return
  const id = 'h' + ++mine.n
  let timer
  tell(page, 'ui/resource-teardown', {reason: '교사가 도구를 닫았습니다.'}, id)
  return new Promise(done => { mine.asked.set(id, done); timer = setTimeout(done, 1000) }).finally(() => { clearTimeout(timer); mine.asked.delete(id) }) // 멎은 도구 때문에 닫기가 늦지 않게
}

// 도구가 한 말에 답한다. 답이 없는 알림이면 null. 규격의 오류 번호를 쓴다(-32601 없는 말, -32602 잘못된 인자).
const fail = (id, code, message) => ({jsonrpc: '2.0', id, error: {code, message}})
async function answer(page, mine, m) {
  if (!m || typeof m !== 'object' || m.jsonrpc !== '2.0') return null
  const {id, method, params} = m, asked = id !== undefined && id !== null
  if (typeof method !== 'string') { if (asked) mine.asked.get(id)?.(); return null } // 앱이 물은 것(닫기)의 답
  if (!asked) { // 알림
    if (method === 'ui/notifications/initialized' && mine.greeted && !mine.started && !mine.closing) {
      mine.started = true // 규격: 앱이 이 도구를 띄운 부름의 인자와 결과를 알린다. 교사가 목록에서 연 것이라 인자는 없다
      tell(page, 'ui/notifications/tool-input', {arguments: {}})
      tell(page, 'ui/notifications/tool-result', {content: [{type: 'text', text: `${mine.name} 도구를 열었습니다.`}]})
    }
    return null
  }
  if (!['string', 'number'].includes(typeof id)) return null
  const known = ['tools/call', 'ui/open-link', 'ui/message', 'ui/update-model-context', 'resources/read', 'resources/list', 'tools/list', 'ui/request-display-mode', 'ui/initialize', 'ping']
  // 기록에는 앱이 정한 이름만 적는다. 도구가 보낸 글(모르는 말의 이름, 인자)은 적지 않는다
  const log = (ok, extra = {}) => works.toolLog?.(mine.id, {name: mine.name, version: mine.version, method: known.includes(method) ? method : '그 밖의 말', ...extra, ok})
  if (mine.closing) { log(false); return fail(id, -32603, '도구를 닫는 중입니다.') }
  if (!mine.greeted && method !== 'ui/initialize' && method !== 'ping') { log(false); return fail(id, -32002, 'ui/initialize를 먼저 보내야 합니다.') }
  switch (method) {
  case 'ping': return {jsonrpc: '2.0', id, result: {}}
  case 'ui/initialize':
    mine.greeted = true
    return {jsonrpc: '2.0', id, result: {protocolVersion: PROTOCOL, hostInfo: {name: 'athena', version: app.getVersion()},
      hostCapabilities: {serverTools: {}, sandbox: {permissions: {}, csp: {}}},
      hostContext: {theme: 'light', displayMode: 'inline', availableDisplayModes: ['inline'], containerDimensions: size(), locale: 'ko-KR', timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, userAgent: 'athena', platform: 'desktop',
        styles: {variables: {'--color-background-primary': '#ffffff', '--color-text-primary': '#1b1b1b', '--color-text-secondary': '#555555', '--color-border-primary': '#d6d6d6', '--color-ring-primary': '#1c1b19', '--font-sans': 'system-ui, "Malgun Gothic", sans-serif'}}}}}
  case 'ui/request-display-mode': return {jsonrpc: '2.0', id, result: {mode: 'inline'}}
  case 'tools/list': return {jsonrpc: '2.0', id, result: {tools: [ROWS]}}
  case 'tools/call': {
    const given = params?.arguments, k = given?.k
    if (mine.sample && Object.hasOwn(SAMPLE, params?.name)) {
      try { return {jsonrpc: '2.0', id, result: {content: [{type: 'text', text: '했습니다.'}], structuredContent: await SAMPLE[params.name](given || {})}} }
      catch (error) { if (!(error instanceof WorkError)) console.error(error); return {jsonrpc: '2.0', id, result: {content: [{type: 'text', text: error instanceof WorkError ? error.message : '하지 못했습니다.'}], isError: true}} }
    }
    if (params?.name !== ROWS.name) { log(false, {tool: '없는 도구'}); return fail(id, -32602, '없는 도구입니다. 부를 수 있는 것은 athena_rows 하나입니다.') }
    if (!given || typeof given !== 'object' || Object.keys(given).join() !== 'k' || !Number.isInteger(k) || k < 0 || k > 7) { log(false, {tool: ROWS.name}); return fail(id, -32602, '허용되지 않은 요청입니다.') }
    // 같은 자료를 한꺼번에 여러 번 불러도 한 번만 읽는다. 다 읽으면 잊어, 그 사이 자료가 새 판이 되면 다음 부름은 새 값을 받는다
    if (!mine.rows.has(k)) mine.rows.set(k, works.toolRows(mine.id, mine.name, mine.version, k).finally(() => mine.rows.delete(k)))
    try {
      const sheets = await mine.rows.get(k)
      log(true, {tool: ROWS.name, k})
      return {jsonrpc: '2.0', id, result: {content: [{type: 'text', text: `${Object.keys(sheets).length}개 시트를 읽었습니다.`}], structuredContent: {sheets}}}
    } catch (error) {
      if (!(error instanceof WorkError)) console.error(error)
      log(false, {tool: ROWS.name, k})
      return {jsonrpc: '2.0', id, result: {content: [{type: 'text', text: error instanceof WorkError ? error.message : '자료를 읽지 못했습니다.'}], isError: true}}
    }
  }
  default: // 링크 열기, AI에 말 보내기, AI가 볼 맥락 바꾸기, 자원 읽기 등은 아테나 도구에서 하지 않는다(학생 자료가 밖이나 AI로 새는 길)
    log(false)
    return fail(id, -32601, '아테나 도구에서는 쓸 수 없는 말입니다.')
  }
}

// ask: 업무 견본이 앱에 부탁하는 것(main.cjs). hand({name, text, say})는 새 일의 자료로 넣고, setuk()은 고르기 창에서 고른 파일의 길을 준다. warn(tool)은 인터넷을 쓰는 도구를 띄우기 전에 알릴 것을 알린다
function start(all, ask) {
  works = all; ask_ = ask
  works.on?.('change', () => { // 띄운 사이 그 일의 보호를 켜면 이미 이어진 것(WebSocket)까지 끊는다
    if (!bound?.road || works.toolOnline(bound)) return
    if (!bound.road.system) return bound.road.cut()
    close(); if (host && !host.isDestroyed()) host.webContents.send('notice', '개인정보 보호를 켜서 인터넷을 쓰던 도구를 닫았습니다. "다시 띄우기"를 누르면 인터넷 없이 엽니다.') // 학교 프록시로 이어진 것은 도구를 닫아야 끊긴다
  })
  // 부른 창이 지금 띄운 도구일 때만 답한다. 자료는 그 도구에 연결된 것만 준다.
  // 도구의 코드가 돌기 전에, 이 일에서 앞서 적은 것을 저장소에 넣어 준다.
  const mine_ = event => view && bound && event.sender === view.webContents && event.senderFrame === view.webContents.mainFrame
  ipcMain.on('tool-store', event => { event.returnValue = mine_(event) ? bound.store : null })
  ipcMain.on('tool-store-ready', event => { if (mine_(event)) bound.ready = true }) // 다 넣었다. 이제부터 옮긴다
  // 도구가 한 말(규격의 JSON-RPC). 틀의 preload만 넘길 수 있고, 어느 일의 도구인지는 앱이 띄울 때 적은 것으로 정한다
  ipcMain.handle('tool-mcp', (event, m) => { const mine = live.get(event.sender); return mine && event.senderFrame === event.sender.mainFrame ? answer(event.sender, mine, m) : null })
}

module.exports = {start, hotkeys, open, seat, close, flushed: () => flushing, showing: () => bound && {id: bound.id, page: bound.page, asPage: bound.asPage, name: bound.name}}
