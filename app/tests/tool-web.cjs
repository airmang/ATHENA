// 인터넷을 쓰는 화면 도구와 막힌 도구, 파일로 꺼낸 도구를 일렉트론을 켜서 본다: npx electron app/tests/tool-web.cjs (openssl이 있어야 한다)
// 밖의 사이트 자리에는 이 PC에 켠 https 서버를 둔다. 가짜 이름(map.tool-web.test)은 바깥 주소(203.0.113.5)로 풀리고, 앱의 중계가 그 주소로 이을 때만 이 PC로 돌린다.
const dns = require('node:dns'), net = require('node:net'), lookup = dns.lookup, connect = net.connect, names = []
dns.lookup = (name, options, done) => { if (!net.isIP(name)) names.push(name); return lookup(/\.tool-web\.test$/.test(name) ? '203.0.113.5' : name, options, done) }
net.connect = (to, ...rest) => {
  if (!/\.tool-web\.test$/.test(to?.host)) return connect(to, ...rest)
  const socket = new net.Socket(); to.lookup(to.host, {all: true}, (error, found) => error || found[0].address !== '203.0.113.5' ? socket.destroy(error) : socket.connect(to.port, '127.0.0.1', ...rest)); return socket
}
// 학교 프록시 자리. 크로미움은 켤 때의 환경 변수를 PC의 프록시 설정으로 읽는다(리눅스). 처음에는 쓰지 않다가 뒤에서 켠다
const SCHOOL = 38917
for (const key of Object.keys(process.env)) if (/_proxy$/i.test(key)) delete process.env[key]
process.env.https_proxy = process.env.HTTPS_PROXY = `http://127.0.0.1:${SCHOOL}`; process.env.XDG_CURRENT_DESKTOP = ''
const {app, BrowserWindow, session, netLog} = require('electron')
const https = require('node:https'), path = require('node:path'), fs = require('node:fs'), assert = require('node:assert/strict')
const {execFileSync} = require('node:child_process')
app.commandLine.appendSwitch('ignore-certificate-errors') // 시험용 인증서
app.commandLine.appendSwitch('no-sandbox'); app.disableHardwareAcceleration()
const tool = require('../tool.cjs'), webtool = require('../webtool.cjs')

app.whenReady().then(async () => {
  const dir = fs.mkdtempSync(path.join(app.getPath('temp'), 'tool-web-')), at = name => path.join(dir, name)
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=tool-web.test', '-keyout', at('key'), '-out', at('cert')], {stdio: 'ignore'})
  const hits = [], server = https.createServer({key: fs.readFileSync(at('key')), cert: fs.readFileSync(at('cert'))}, (request, reply) => {
    hits.push(request.url); reply.setHeader('access-control-allow-origin', '*')
    if (request.url === '/chart.js') { reply.setHeader('content-type', 'text/javascript'); return reply.end('window.Chart = "차트"') }
    if (request.url === '/map.css') { reply.setHeader('content-type', 'text/css'); return reply.end('#map { width: 321px }') }
    if (request.url === '/frame') { reply.setHeader('content-type', 'text/html'); return reply.end('<p>지도 틀</p><script>try { top.location.href = "https://map.tool-web.test:" + location.port + "/stolen" } catch {}</script>') }
    reply.end('{"가": 1}')
  })
  const talks = []; server.on('upgrade', (request, socket) => { // WebSocket
    talks.push(socket); socket.on('error', () => {}).on('data', () => {})
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${require('node:crypto').createHash('sha1').update(request.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')}\r\n\r\n`)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const plain = require('node:http').createServer((request, reply) => { hits.push('http ' + request.url); reply.setHeader('access-control-allow-origin', '*'); reply.end('ok') }) // 앱이 이 PC에 연 자리와 같은 http
  await new Promise(resolve => plain.listen(0, '127.0.0.1', resolve))
  const site = `https://map.tool-web.test:${server.address().port}`
  await session.defaultSession.setProxy({mode: 'direct'})

  const page = internet => `<!doctype html><html><head><meta charset="utf-8"><script type="application/json" id="athena-tool">${JSON.stringify({about: '', uses: [], ...(internet && {internet: true})})}</script></head><body><link rel="stylesheet" href="${site}/map.css"><div id="map">지도</div><script src="${site}/chart.js"></script>
  <script>window.t = {}; const go = async (k, f) => { try { t[k] = String(await f()) } catch (e) { t[k] = 'error: ' + e.message } }
    const seen = localStorage.getItem('n'); localStorage.setItem('n', Number(seen) + 1)
    window.done = Promise.all([
      go('script', () => window.Chart), go('css', () => new Promise(ok => setTimeout(() => ok(document.getElementById('map').offsetWidth), 500))),
      go('api', () => fetch('${site}/api').then(r => r.text())),
      go('frame', () => new Promise(ok => { const f = document.createElement('iframe'); f.src = '${site}/frame'; f.onload = () => ok('loaded'); document.body.append(f); setTimeout(() => ok('none'), 1500) })),
      go('local', () => fetch('http://127.0.0.1:${plain.address().port}/hub').then(r => r.text())),
      go('file', () => fetch('${require('node:url').pathToFileURL(__filename).href}').then(r => r.text())),
      go('open', () => window.open('${site}/open')), go('camera', () => navigator.mediaDevices.getUserMedia({video: true})), go('place', () => new Promise((ok, no) => navigator.geolocation.getCurrentPosition(() => ok('place'), no))),
      go('app', () => typeof parent.agent + typeof parent.require + typeof window.require + typeof window.process),
      go('roster', () => athena.roster()), go('rows', () => athena.rows(0).then(JSON.stringify)),
      go('download', () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['x'])); a.download = 'x.txt'; a.click(); return 'clicked' }),
    ]).then(() => t)</script></body></html>`
  let protect = false
  const saved = [], warned = []
  const works = Object.assign(new (require('node:events'))(), {get: () => ({protect}), toolOnline: () => !protect, toolLog() {}, toolRows: async () => ({표: [['이름'], ['김민준']]}), toolKeep: (source, all) => { source.keep = all },
    toolSource: ({name}) => { const html = protect ? webtool.sealed(page(name === '웹')) : page(name === '웹'); return {id: 'w', name, version: 1, html, page: 'w', online: webtool.online(html), savable: !protect, store: {}} }})
  tool.start(works, {warn: shown => warned.push(shown.name)})
  const win = new BrowserWindow({width: 900, height: 600}); await win.loadURL('data:text/html,<p>app</p>') // 숨은 창에서는 크로미움이 위치 물음에 답을 미뤄 시험이 멎는다
  let view
  const show = async (name, wait = 2500) => {
    const out = await tool.open(win, {id: 'w', name, version: 1}); tool.seat({x: 0, y: 0, width: 900, height: 600}); view = win.contentView.children.at(-1).webContents
    await new Promise(resolve => view.once('did-finish-load', resolve)); const t = await view.mainFrame.frames[0].executeJavaScript('window.done'); await new Promise(resolve => setTimeout(resolve, wait)); return {...out, t}
  }
  let failed = 0; const check = (name, f) => { try { f(); console.log('ok  ', name) } catch (error) { failed++; console.log('FAIL', name, error.message) } }

  const inside = code => view.mainFrame.frames[0].executeJavaScript(code), wait = ms => new Promise(resolve => setTimeout(resolve, ms))
  const local = async () => { const out = []; for (const at of ['127.0.0.1', 'localhost', '2130706433', '[::1]', '[::ffff:127.0.0.1]']) out.push(await inside(`fetch('https://${at}:${server.address().port}/inner').then(r => r.text(), e => 'error')`)); return out }
  const talk = () => inside(`new Promise(ok => { window.ws = new WebSocket('${site.replace('https', 'wss')}/ws'); ws.onopen = () => ok('open'); ws.onerror = () => ok('error'); window.shut = new Promise(done => ws.onclose = () => done('closed')) })`)
  const shut = () => inside(`Promise.race([shut, new Promise(ok => setTimeout(() => ok('still open'), 2000))])`)
  const relay = async () => Number((await session.fromPartition('athena-tool-web').resolveProxy('https://example.com/')).split(':').at(-1))
  const reach = port => new Promise(resolve => { const socket = connect(port, '127.0.0.1', () => { socket.destroy(); resolve('열림') }); socket.on('error', () => resolve('닫힘')) })

  const web = await show('웹'); console.log(JSON.stringify(web, null, 1), hits)
  check('바깥 스크립트, 모양, API, 틀이 된다', () => { assert.equal(web.web, true); assert.equal(web.t.script, '차트'); assert.equal(web.t.css, '321'); assert.equal(web.t.api, '{"가": 1}'); assert.equal(web.t.frame, 'loaded'); assert.ok(names.includes('map.tool-web.test')) })
  check('이 PC의 http 자리, 파일, 새 창, 카메라, 위치, 앱의 다리, 명단에는 닿지 못한다', () => { for (const k of ['local', 'file', 'camera', 'roster']) assert.match(web.t[k], /^error/, k); assert.match(web.t.place, /error/); assert.equal(web.t.open, 'null'); assert.equal(web.t.app, 'undefinedundefinedundefinedundefined'); assert.equal(hits.some(h => /^http |open/.test(h)), false) })
  check('도구와 담은 틀은 도구 창을 다른 주소로 옮기지 못한다', () => { assert.equal(view.getURL(), 'athena-tool://run/'); assert.equal(hits.includes('/stolen'), false) })
  check('띄우기 전에 알릴 것을 알린다', () => assert.deepEqual(warned, ['웹']))
  hits.length = 0; const locals = await local()
  check('이 PC의 https 자리에도 닿지 못한다', () => { assert.deepEqual(locals, Array(5).fill('error')); assert.deepEqual(hits, []) })
  const rtc = await inside(`(async () => { const p = new RTCPeerConnection({iceServers: [{urls: 'stun:127.0.0.1:9'}]}); p.createDataChannel('a'); await p.setLocalDescription(await p.createOffer()); await new Promise(ok => setTimeout(ok, 500)); return p.iceGatheringState + (p.localDescription?.sdp.match(/a=candidate/g) || []).length })().catch(e => 'error')`)
  check('WebRTC로 나가지 못한다', () => assert.match(rtc, /0$|error/))
  const talking = await talk(), first_ = await relay(); assert.equal(await reach(first_), '열림')
  protect = true; works.emit('change', {id: 'w'}); hits.length = 0; const ended = await shut()
  check('띄운 사이 보호를 켜면 이어진 WebSocket도 끊긴다', () => { assert.equal(talking, 'open'); assert.equal(ended, 'closed') })
  const later = await view.mainFrame.frames[0].executeJavaScript(`fetch('${site}/later').then(r => r.text(), e => 'error: ' + e.message)`)
  check('띄운 사이 보호를 켜면 그때부터 막힌다', () => { assert.match(later, /^error/); assert.deepEqual(hits, []) })

  // 다시 띄우면 길을 새로 내고, 닫으면 중계도 닫힌다
  protect = false; await show('웹', 0); const second = await relay(), up = await reach(second), first_now = await reach(first_), again_ = await talk(); await tool.close(); const down = await reach(second)
  check('중계는 도구가 떠 있을 때만 받는다', () => { assert.notEqual(second, first_); assert.deepEqual([first_now, up, again_, down], ['닫힘', '열림', 'open', '닫힘']) })
  // 앱을 켜 둔 사이 PC가 학교 프록시를 쓰게 되었다
  const passed = [], school = require('node:http').createServer(); school.on('connect', (request, socket) => { passed.push(request.url); const far = connect(server.address().port, '127.0.0.1', () => { socket.write('HTTP/1.1 200 OK\r\n\r\n'); far.pipe(socket); socket.pipe(far) }); far.on('error', () => {}); socket.on('error', () => {}).on('close', () => far.destroy()) })
  await new Promise(resolve => school.listen(SCHOOL, '127.0.0.1', resolve)); await session.defaultSession.setProxy({mode: 'system'}); names.length = 0
  const schooled = await show('웹', 0); hits.length = 0; const through = passed.length, locals2 = await local(), talking2 = await talk()
  check('학교 프록시가 생기면 다음에 띄울 때 그것을 쓰고, 이 PC와 숫자 주소는 막는다', () => { assert.equal(schooled.t.api, '{"가": 1}'); assert.ok(through); assert.deepEqual(names, []); assert.deepEqual(locals2, Array(5).fill('error')); assert.deepEqual(hits, []) })
  const parted = new Promise(resolve => { talks.at(-1).on('close', () => resolve('closed')); setTimeout(() => resolve('still open'), 6000) })
  protect = true; works.emit('change', {id: 'w'}); const ended2 = await parted
  check('학교 프록시로 이은 WebSocket도 보호를 켜면 끊긴다', () => { assert.equal(talking2, 'open'); assert.equal(ended2, 'closed') })
  await tool.close(); await session.defaultSession.setProxy({mode: 'direct'}); hits.length = 0

  const log = at('net.json'); await netLog.startLogging(log, {captureMode: 'everything'}); names.length = 0
  for (const [why, name, on] of [['보호를 켠 일의 도구', '웹', true], ['인터넷을 쓴다고 적지 않은 도구', '보통', false]]) {
    protect = on; const shut = await show(name)
    check(`${why}는 하나도 닿지 못한다`, () => { assert.equal(shut.web, false); assert.deepEqual(hits, []); for (const k of ['api', 'local', 'file', 'camera']) assert.match(shut.t[k], /^error/, k); assert.equal(shut.t.script, 'undefined') })
  }
  await tool.close(); await netLog.stopLogging()
  check('막힌 도구는 이름도 풀러 나가지 않는다', () => { assert.doesNotMatch(fs.readFileSync(log, 'utf8'), /"qname"/); assert.deepEqual(names, []) })

  // 꺼낸 파일: 앱이 아닌 보통 창(브라우저 자리)에서 연다. 적은 것은 그 브라우저에 남는다
  protect = false
  const full = {...works, get: () => ({protect: false, documents: [{name: '보통', versions: [{n: 1, uses: [{name: '명단.csv'}]}]}]}), folder: () => dir, school: {roster: () => ({lists: []})}}
  const out = await webtool.pack(full, {id: 'w', name: '보통', version: 1}); fs.writeFileSync(at('도구.html'), out.html(true)); fs.writeFileSync(at('빈.html'), out.html(false))
  const browser = new BrowserWindow({show: false, webPreferences: {partition: 'browser'}}), run = async file => { await browser.loadFile(at(file)); return {t: await browser.webContents.executeJavaScript('window.done'), n: await browser.webContents.executeJavaScript(`localStorage.getItem('n')`)} }
  const first = await run('도구.html'), again = await run('도구.html'), empty = await run('빈.html')
  check('꺼낸 파일이 브라우저에서 돌고 적은 것이 남는다', () => { assert.equal(first.t.rows, JSON.stringify({표: [['이름'], ['김민준']]})); assert.equal(Number(again.n), Number(first.n) + 1); assert.match(empty.t.rows, /자료를 넣지 않/) })
  fs.rmSync(dir, {recursive: true, force: true}); app.exit(failed ? 1 : 0)
}).catch(error => { console.error(error); app.exit(1) })
