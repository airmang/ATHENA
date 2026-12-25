// 앱 안의 브라우저(web.cjs)를 진짜 Playwright MCP로 다뤄 본다. 일렉트론을 켠다: npx electron app/tests/web-box.cjs (리눅스는 LC_ALL=C.UTF-8 xvfb-run -a npx electron --no-sandbox. 한글 파일 이름을 넣는 시험이 있다)
// 사이트는 이 PC에 켠 작은 서버 하나다. 이름은 모두 이 서버로 풀리게 해 두어 밖에는 아무것도 닿지 않는다.
const {app, BrowserWindow, dialog, session} = require('electron')
const dns = require('node:dns'), fs = require('node:fs'), http = require('node:http'), net = require('node:net'), os = require('node:os'), path = require('node:path'), assert = require('node:assert/strict')
app.commandLine.appendSwitch('no-sandbox'); app.disableHardwareAcceleration()
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'web-box-')); app.setPath('userData', path.join(root, 'home'))
for (const name of Object.keys(process.env)) if (/_proxy$/i.test(name)) delete process.env[name]
const asked = []; dns.lookup = (name, options, done) => { asked.push(name); options.all ? done(null, [{address: '127.0.0.1', family: 4}]) : done(null, '127.0.0.1', 4) }
require('../tool.cjs') // 앱처럼 크로미움의 이름 풀이를 끈다
const web = require('../web.cjs'), {browser} = require('../browser.cjs'), {Tools} = require('../tools.cjs')

const PDF = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 300]/Contents 4 0 R>>endobj\n4 0 obj<</Length 34>>stream\n1 0 0 rg 0 0 300 300 re f        \nendstream endobj\ntrailer<</Root 1 0 R>>\n' // 온통 빨간 한 쪽
const hits = [], uploads = []
const site = http.createServer((request, reply) => {
  const url = decodeURIComponent(request.url); hits.push(request.headers.host + url)
  if (url === '/옮김') return reply.writeHead(302, {location: `http://goe.neis.go.kr:${port}/`}).end()
  if (url === '/file') return reply.writeHead(200, {'content-type': 'text/csv', 'content-disposition': 'attachment; filename=list.csv'}).end('a,b\n1,2\n')
  if (url === '/끊김') { reply.writeHead(200, {'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename=cut.bin', 'content-length': 9}).write('ab'); return setTimeout(() => reply.destroy(), 100) }
  if (url === '/a.pdf') return reply.writeHead(200, {'content-type': 'application/pdf'}).end(PDF)
  if (url === '/칸') return reply.writeHead(200, {'content-type': 'text/html; charset=utf-8'}).end(`<title>칸</title><input type=password aria-label=아무말 value=처음값><input aria-label=아이디 value=teacher01><br><br><input type=file onchange="this.files[0].text().then(t => fetch('/up', {method: 'POST', body: this.files[0].name + ':' + t}))"><br><br><a id=dl href=/file target=_blank>받기</a>`)
  if (url === '/up') { let body = ''; request.on('data', d => body += d).on('end', () => { uploads.push(body); reply.end('ok') }); return }
  if (url === '/로그인') return reply.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'set-cookie': 'who=teacher; Max-Age=9999; Path=/'}).end(`<title>로그인 창</title><button onclick="opener.postMessage('로그인됨', '*'); window.close()">로그인하기</button>`)
  if (url === '/틀') return reply.writeHead(200, {'content-type': 'text/html; charset=utf-8'}).end(`<title>틀</title><h1>틀이 있는 쪽</h1><iframe id=a src="http://sen.neis.go.kr:${port}/frame"></iframe><iframe src="http://other.test:${port}/속"></iframe><img src="http://klef.goe.go.kr:${port}/img">`)
  if (url === '/속') return reply.writeHead(200, {'content-type': 'text/html; charset=utf-8'}).end(`<button onclick="this.textContent='속에서 눌림'">속 단추</button>`)
  reply.setHeader('content-type', 'text/html; charset=utf-8')
  reply.end(`<title>연습 ${url}</title><h1>안내</h1><form><input name=n aria-label=이름><button>찾기</button></form><a href=/file>받기</a> <a href=/새창 target=_blank>새 창 열기</a>
    <button onclick="window.open('/로그인', 'login', 'width=400,height=300')">로그인 창 열기</button> <a href="http://neis.go.kr:${port}/link">나이스</a> <a href="http://goe.eduptl.kr:${port}/new" target=_blank>포털 새 창</a> <a href="ms-word:x">워드</a>
    <button onclick="alert('확인하세요')">알림</button> <input type=file aria-label=올릴파일 onchange="const f = this.files[0]; f.text().then(t => fetch('/up', {method: 'POST', body: f.name + ':' + t})).then(() => out.textContent = '올렸음')"><p id=out>${url} ${request.headers.cookie || ''}</p>
    <script>addEventListener('message', ({data}) => { out.textContent = data })</script>`)
}).on('upgrade', (_, socket) => { hits.push('ws'); socket.end('HTTP/1.1 403 Forbidden\r\n\r\n') })
let port, failed = 0
const check = (name, f) => { try { f(); console.log('ok  ', name) } catch (error) { failed++; console.log('FAIL', name, '\n', error.message) } }
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const until = async f => { for (let n = 0; n < 100; n++) { const got = await f(); if (got) return got; await wait(100) } return null }

app.on('window-all-closed', () => {})
app.whenReady().then(async () => {
  await new Promise(resolve => site.listen(0, '127.0.0.1', resolve)); port = site.address().port
  const at = `http://site.test:${port}`
  let win = new BrowserWindow({width: 1200, height: 800}); await win.loadURL('data:text/html,<title>APP</title><input id=i autofocus>SECRET')
  const old = path.join(app.getPath('userData'), 'Partitions', 'job-left'), rm = fs.rmSync; fs.mkdirSync(old, {recursive: true})
  fs.rmSync = () => { throw Object.assign(new Error('EBUSY'), {code: 'EBUSY'}) }; try { check('방을 지우지 못해도 앱은 켜진다', () => web.start(() => win)) } finally { fs.rmSync = rm }
  web.start(() => win); check('앞서 비우지 못한 방은 켤 때 지운다', () => assert.equal(fs.existsSync(old), false))
  const tools = new Tools(); let inside = true, keep = true // keep: 웹 로그인 남겨 두기
  const job = id => {
    const desk = path.join(root, id, 'AI'); fs.mkdirSync(desk, {recursive: true})
    const place = async from => { const to = path.join(desk, '작업/내려받음'); fs.mkdirSync(to, {recursive: true}); fs.copyFileSync(from, path.join(to, path.basename(from))); return path.basename(from) }
    const server = browser(path.join(root, id, '자리'), desk, () => {}, place, () => inside && ((got, onFile, busy) => web.seat(id, got, onFile, {busy, keep: () => keep, masked: name => /csv$/.test(name), folder: path.join(desk, '작업/내려받음')})))
    const room = tools.room([server], {cwd: desk, env: process.env, busy: () => false})
    const call = async (name, args = {}) => { const {result, error} = await room.answer('browser', 's', {id: Math.random(), method: 'tools/call', params: {name: 'browser_' + name, arguments: args}}); return error?.message || result.content.map(part => part.text || part.type).join('\n') }
    const press = async label => { const seen = await call('snapshot'), ref = seen.match(new RegExp(`"${label}".*?\\[ref=(\\w+)\\]`))?.[1]; assert.ok(ref, `${label} 없음\n${seen}`); return call('click', {element: label, target: ref}) }
    return {id, desk, room, server, call, press, state: () => web.states().find(s => s.id === id), file: name => fs.readFileSync(path.join(desk, '작업/내려받음', name), 'utf8')}
  }
  const one = job('w1'), two = job('w2'), shown = () => win.contentView.children.filter(v => v.getVisible() && v.webContents && v.webContents.session !== session.defaultSession)
  try { await run() } catch (error) { failed++; console.log('FAIL', error) }
  async function run() {
    let from = Date.now()
    let said = await one.call('navigate', {url: at + '/'}); if (process.env.SAY) console.log(said, Date.now() - from)
    check('주소를 열고 글로 읽는다', () => { assert.match(said, /연습/); assert.equal(one.state().url, at + '/') })
    check('화면이 자리를 알려 주기 전에는 보이지 않는다', () => assert.equal(shown().length, 0))
    web.show({id: 'w1', rect: {x: 500, y: 50, width: 700, height: 700}})
    check('보고 있는 일의 창이 정한 자리에 뜬다', () => { assert.equal(shown().length, 1); assert.deepEqual(shown()[0].getBounds(), {x: 500, y: 50, width: 700, height: 700}) })
    win.webContents.setZoomFactor(1.25); web.show({id: 'w1', rect: {x: 400, y: 40, width: 400, height: 400}})
    check('글자 크기를 바꾸면 자리도 맞춘다', () => assert.deepEqual(shown()[0].getBounds(), {x: 500, y: 50, width: 500, height: 500}))
    win.webContents.setZoomFactor(1)

    win.focus(); win.webContents.focus(); await wait(200)
    let seen = await one.call('snapshot'); const field = seen.match(/textbox "이름".*?\[ref=(\w+)\]/)[1]
    assert.equal(win.webContents.isFocused(), true)
    await one.call('type', {element: '이름', target: field, text: '현장체험 [학생1]', submit: true}); seen = await one.call('snapshot')
    check('한글을 적어 보낸다', () => assert.match(seen, /n=현장체험\+\[학생1\]/))
    check('AI가 적는 동안 앱의 입력칸에서 초점을 빼앗지 않는다', () => assert.equal(win.webContents.isFocused(), true))

    from = Date.now(); await two.call('navigate', {url: at + '/둘'}); await two.call('navigate', {url: `http://other.test:${port}/둘`}); await two.press('찾기'); seen = await two.call('snapshot'); const spent = Date.now() - from
    check(`두 번째 일은 감춘 채로 제 창에서 일한다 (${spent}ms)`, () => { assert.match(seen, /Page URL: .*n=/); assert.ok(shown().length === 1); assert.match(one.state().url, /%ED%98%84/); assert.notEqual(one.state().url, two.state().url) })
    said = await two.call('tabs', {action: 'list'}); check('다른 일의 창은 목록에도 없다', () => { assert.equal(said.match(/^- \d+:/gm).length, 1); assert.doesNotMatch(said, /APP|현장/) })
    from = Date.now(); said = await two.call('take_screenshot', {}); if (process.env.SAY) console.log(said); await wait(300); await two.call('snapshot')
    check(`감춘 창도 찍는다 (${Date.now() - from}ms)`, () => assert.ok(one.server && fs.readdirSync(path.join(two.desk, '작업/내려받음')).some(n => /png$/.test(n))))

    said = await one.press('받기'); await until(() => fs.existsSync(path.join(one.desk, '작업/내려받음/list.csv'))); said += await one.call('snapshot')
    check('내려받은 파일을 그 일의 작업 폴더에 놓고 알린다', () => { assert.equal(one.file('list.csv'), 'a,b\n1,2\n'); assert.match(said, /놓은 파일: 작업\/내려받음\/list\.csv/); assert.ok(!said.includes(root)); assert.ok(!fs.existsSync(path.join(two.desk, '작업/내려받음/list.csv'))) })

    web.act({id: 'w1', what: 'open', value: at + '/끊김'}); await until(() => /다 받지/.test(one.state().said)); const taking = path.join(root, 'w1', '자리'), halves = () => fs.readdirSync(taking, {recursive: true}).filter(name => /받는 중.+/.test(name))
    check('받다가 연결이 끊기면 알리고 받던 파일을 치운다', () => { assert.match(one.state().said, /cut\.bin 파일을 다 받지 못했습니다/); assert.deepEqual(halves(), []) })
    const move = fs.renameSync; fs.renameSync = () => { throw Object.assign(new Error('EBUSY'), {code: 'EBUSY'}) }; web.act({id: 'w1', what: 'open', value: at + '/file'}); await until(() => /두지 못/.test(one.state().said)); fs.renameSync = move; await wait(100)
    check('받은 파일을 폴더에 두지 못해도 알리고 치운다', () => { assert.match(one.state().said, /list\.csv 파일을 폴더에 두지 못했습니다/); assert.deepEqual(halves(), []) })
    await one.call('snapshot')

    await one.press('새 창 열기'); await until(() => one.state().tabs.length === 2 && /새창/.test(decodeURIComponent(one.state().url))); said = await one.call('tabs', {action: 'list'})
    check('새 창은 같은 자리의 탭이 된다', () => { assert.equal(one.state().tabs.length, 2); assert.match(said, /1:.*새창|1:.*%EC%83%88/); assert.equal(BrowserWindow.getAllWindows().length, 1) })
    await one.call('tabs', {action: 'select', index: 0}); check('탭을 고르면 보이는 창도 바뀐다', () => assert.equal(one.state().tabs[0].on, true))
    await one.call('tabs', {action: 'new'}); await one.call('navigate', {url: at + '/셋'}); check('AI가 새 탭을 연다', () => assert.equal(one.state().tabs.length, 3))
    await one.call('tabs', {action: 'close', index: 2}); await one.call('tabs', {action: 'close', index: 1}); await until(() => one.state().tabs.length === 1); check('탭을 닫는다', () => assert.equal(one.state().tabs.length, 1))
    await one.press('로그인 창 열기'); await until(() => one.state().tabs.length === 2); await one.call('tabs', {action: 'select', index: 1}); await one.press('로그인하기'); await until(() => one.state().tabs.length === 1)
    await one.call('tabs', {action: 'select', index: 0}); seen = await one.call('snapshot'); check('로그인 창이 연 쪽에 알리고 스스로 닫힌다', () => assert.match(seen, /로그인됨/))

    said = await one.press('알림'); if (process.env.SAY) console.log(said); said += await one.call('handle_dialog', {accept: true}); seen = await one.call('snapshot'); check('알림 창에 답하고 이어 간다', () => assert.match(seen, /안내/))
    fs.writeFileSync(path.join(one.desk, '올릴 글.txt'), '합성 자료'); await one.press('올릴파일'); said = await one.call('file_upload', {paths: [path.join(one.desk, '올릴 글.txt')]}); await until(() => uploads.length); check('파일을 올린다', () => assert.deepEqual(uploads, ['올릴 글.txt:합성 자료'], said))

    // 업무포털
    hits.length = 0; asked.length = 0
    said = await one.call('navigate', {url: `http://neis.go.kr:${port}/`}); check('업무포털은 바로 열지 않는다', () => assert.match(said, /업무포털/))
    said = await one.call('navigate', {url: at + '/옮김'}); check('옮겨 가는 주소로도 열지 않는다', () => assert.match(said, /업무포털/, said))
    await one.call('navigate', {url: at + '/'}); said = await one.press('나이스'); check('링크로도 열지 않는다', () => { assert.match(said, /업무포털/, said); assert.match(one.state().said, /업무포털/) })
    await one.call('navigate', {url: at + '/'}); await one.press('포털 새 창'); await wait(300); check('새 창으로도 열지 않는다', () => assert.equal(one.state().tabs.length, 1))
    await one.call('evaluate', {function: `() => { location.href = 'http://klef.goe.go.kr:${port}/js' }`}); await wait(300)
    said = await one.call('evaluate', {function: `async () => { const t = {}; for (const u of ['http://neis.go.kr:${port}/fetch', 'file:///etc/hostname']) t[u] = await fetch(u, {mode: 'no-cors'}).then(() => 'open', () => 'blocked'); t.ws = await new Promise(r => { const w = new WebSocket('ws://goe.neis.go.kr:${port}/'); w.onopen = () => r('open'); w.onerror = () => r('blocked') }); return t }`})
    check('페이지 속 요청과 웹소켓, PC의 파일도 막는다', () => { assert.equal(said.match(/"blocked"/g)?.length, 3, said) })
    await one.call('navigate', {url: at + '/틀'}); await until(() => hits.some(h => /속/.test(h))); seen = await one.call('snapshot'); check('틀 속의 업무포털은 비고 다른 출처의 틀은 다룬다', () => assert.match(seen, /속 단추/))
    await one.press('속 단추'); seen = await one.call('snapshot'); check('다른 출처의 틀 속 단추를 누른다', () => assert.match(seen, /속에서 눌림/))
    for (const url of ['file:///etc/hostname', 'chrome://version', 'devtools://devtools/bundled/inspector.html', 'data:text/html,x']) { said = await one.call('navigate', {url}); check(`${url.split(':')[0]}: 주소는 열지 않는다`, () => assert.match(one.state().url, /^http/, said)) }
    for (const value of ['neis.go.kr', 'https://sen.eduptl.kr/x', 'file:///etc/hostname', 'javascript:alert(1)']) check(`주소 줄에서도 ${value}를 열지 않는다`, () => assert.throws(() => web.act({id: 'w1', what: 'open', value})))
    check('업무포털에는 한 번도 닿지 않고 이름도 풀지 않는다', () => { const bad = /neis|eduptl|klef/; assert.deepEqual(hits.filter(h => bad.test(h)), []); assert.deepEqual(asked.filter(h => bad.test(h)), []) })
    web.act({id: 'w1', what: 'open', value: `http://site.test:${port}/직접`}); await until(() => /%EC%A7%81/.test(one.state().url)); seen = await one.call('snapshot'); check('교사가 주소를 적어 연 쪽을 AI도 이어 본다', () => assert.match(seen, /직접/))
    web.act({id: 'w1', what: 'open', value: `site.test:${port}/앞 없이`}); await until(() => /%EC%95%9E/.test(one.state().url) && !one.state().loading); check('앞을 적지 않은 주소가 https로 안 되면 http로 연다', () => { assert.equal(one.state().url, encodeURI(at + '/앞 없이')); assert.equal(one.state().said, ''); assert.ok(hits.includes(`site.test:${port}/앞 없이`)) })
    web.act({id: 'mine', what: 'open', value: `site.test:${port}/첫주소`}); await until(() => hits.includes(`site.test:${port}/첫주소`)); await wait(300); check('교사의 브라우저를 열며 적은 첫 주소도 http로 연다', () => assert.equal(web.states().find(s => s.id === 'mine').said + web.states().find(s => s.id === 'mine').url, encodeURI(at + '/첫주소'))); web.act({id: 'mine', what: 'close'})
    web.act({id: 'w1', what: 'open', value: `https://site.test:${port}/앞 있음`}); await until(() => one.state().said); await wait(300); check('https를 적었으면 http로 바꾸어 열지 않는다', () => { assert.match(one.state().said, /열지 못했습니다/); assert.ok(!hits.some(h => /앞 있음/.test(h))) })
    web.act({id: 'w1', what: 'open', value: `site.test:${port}/옮김`}); await until(() => /업무포털/.test(one.state().said)); check('http로 다시 연 쪽이 업무포털로 옮기면 막는다', () => { assert.match(one.state().said, /업무포털/); assert.deepEqual(hits.filter(h => /neis/.test(h)), []) })
    web.act({id: 'w1', what: 'open', value: 'http://site.test:9999/꺼짐'}); await until(() => /열지 못했/.test(one.state().said)); check('꺼진 http 주소도 열지 못했다고 알린다', () => assert.match(one.state().said, /열지 못했습니다/))
    web.act({id: 'w1', what: 'new'}); await wait(300); web.act({id: 'w1', what: 'open', value: 'site.test:9999'}); await until(() => /열지 못했/.test(one.state().said)); check('둘 다 안 되면 알린다', () => assert.match(one.state().said, /열지 못했습니다/))
    web.act({id: 'w1', what: 'pick', value: 0}); await wait(200); web.act({id: 'w1', what: 'open', value: `${at}/직접`}); await until(() => /%EC%A7%81/.test(one.state().url)); web.act({id: 'w1', what: 'pick', value: 1}); await wait(100); const there = one.state().said; web.act({id: 'w1', what: 'open', value: 'http://site.test:9999/또'}); await until(() => one.state().said); web.act({id: 'w1', what: 'pick', value: 0}); await wait(100)
    check('못 연 알림은 그 탭에서만 보인다', () => { assert.equal(there, ''); assert.equal(one.state().said, '') }); web.act({id: 'w1', what: 'pick', value: 1}); check('그 탭으로 돌아가면 다시 보인다', () => assert.match(one.state().said, /열지 못했습니다/)); web.act({id: 'w1', what: 'shut', value: 1}); await until(() => one.state().tabs.length === 1)
    await one.call('navigate', {url: at + '/틀'}); web.act({id: 'w1', what: 'open', value: `${at}/직접`}); await until(() => /%EC%A7%81/.test(one.state().url)); await wait(300)
    web.act({id: 'w1', what: 'back'}); await until(() => /%ED%8B%80/.test(one.state().url)); check('뒤로 간다', () => assert.match(one.state().url, /%ED%8B%80/))
    await one.call('evaluate', {function: `() => new Promise(r => { const w = new WebSocket('ws://site.test:${port}/'); w.onerror = () => r(1) })`}); check('다른 사이트의 웹소켓은 나간다', () => assert.ok(hits.includes('ws')))

    // 교사가 사이트의 물음에 답한다. 일렉트론의 알림 창은 뜨지 않는다
    one.call('evaluate', {function: `() => { setTimeout(() => { document.title = '답 ' + confirm('지울까요?') }, 300) }`}); await until(() => one.state().ask); check('사이트의 물음을 앱 화면에 알린다', () => assert.deepEqual(one.state().ask, {text: '지울까요?', choose: true}))
    web.act({id: 'w1', what: 'answer', value: true}); await until(() => one.state().tabs[0].title === '답 true'); check('교사의 답이 사이트에 간다', () => { assert.equal(one.state().tabs[0].title, '답 true'); assert.ok(!one.state().ask) })

    // https와 학교 망의 프록시
    const pem = path.join(root, 'pem'); require('node:child_process').execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=safe.test', '-keyout', pem + '.key', '-out', pem], {stdio: 'ignore'})
    const safe = require('node:https').createServer({key: fs.readFileSync(pem + '.key'), cert: fs.readFileSync(pem)}, (_, reply) => reply.end('<title>잠긴 쪽</title>safe')); await new Promise(resolve => safe.listen(0, '127.0.0.1', resolve))
    said = await one.call('navigate', {url: `https://safe.test:${safe.address().port}/`}); check('인증서가 맞지 않으면 열지 않는다', () => assert.match(said, /ERR_CERT/))
    app.on('certificate-error', (event, _, url, __, ___, done) => { event.preventDefault(); done(url.startsWith('https://safe.test:')) })
    await wait(500); said = await one.call('navigate', {url: `https://safe.test:${safe.address().port}/`}); check('https 쪽을 연다', () => assert.match(said, /Page Title/))
    const passed = [], school = http.createServer((request, reply) => { passed.push(request.url); request.pipe(http.request(request.url, {method: request.method, headers: request.headers}, a => { reply.writeHead(a.statusCode, a.rawHeaders); a.pipe(reply) })) })
      .on('connect', (request, socket) => { passed.push(request.url); const far = net.connect(request.url.split(':')[1], '127.0.0.1', () => { socket.write('HTTP/1.1 200 OK\r\n\r\n'); far.pipe(socket); socket.pipe(far) }).on('error', () => {}); socket.on('error', () => {}) })
    await new Promise(resolve => school.listen(0, '127.0.0.1', resolve)); const direct = session.defaultSession.resolveProxy; session.defaultSession.resolveProxy = async () => `PROXY 127.0.0.1:${school.address().port}; DIRECT`
    said = await one.call('navigate', {url: at + '/학교 망'}); said += await one.call('navigate', {url: `https://again.safe.test:${safe.address().port}/`}); await one.call('navigate', {url: at + '/옮김'})
    check('학교 망에 프록시가 있으면 그리로 나가고, 업무포털은 그래도 막는다', () => { assert.ok(passed.some(u => u.startsWith(at))); assert.ok(passed.some(u => u.startsWith('again.safe.test:'))); assert.ok(!passed.some(u => /neis/.test(u))) })
    session.defaultSession.resolveProxy = direct; safe.close(); safe.closeAllConnections(); school.close(); school.closeAllConnections()

    // 이어 주는 주소
    const key = one.server.env.find(e => e.name === 'PLAYWRIGHT_MCP_CDP_ENDPOINT').value, {host, pathname, port: door} = new URL(key)
    const knock = (to, headers) => new Promise(resolve => { const r = http.request({host: '127.0.0.1', port: door, path: to, headers: {connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': 13, 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==', host, ...headers}}); r.on('upgrade', () => resolve('열림')).on('response', a => resolve(a.statusCode)).on('error', () => resolve('닫힘')).end() })
    const spare = web.seat('w9', root, () => {}); await spare.open(); const mine = new URL(spare.at).pathname
    // 이 PC의 다른 프록시가 물을 때는 앱의 암호를 주지 않는다
    const login = port => { let got = 0; app.emit('login', {preventDefault() {}}, null, null, {isProxy: true, host: '127.0.0.1', port}, () => got++); return got }
    check('앱의 프록시가 물을 때만 암호를 준다', () => assert.deepEqual([login(Number(new URL(spare.at).port)), login(port)], [1, 0]))
    const answers = [await knock('/', {}), await knock('/' + 'a'.repeat(36), {}), await knock(mine, {origin: 'http://site.test'}), await knock(mine, {host: 'site.test'}), await knock(pathname, {}), await knock(mine, {})]
    check('열쇠가 없거나, 페이지가 보냈거나, 이름이 다르거나, 이미 이은 자리면 받지 않는다', () => assert.deepEqual(answers, ['닫힘', '닫힘', '닫힘', '닫힘', '닫힘', '열림']))
    spare.close()
    const plain = await new Promise(resolve => http.get({host: '127.0.0.1', port: door, path: `${at}/몰래`.replace('몰래', 'x')}, a => resolve(a.statusCode))); check('열쇠 없이는 프록시로도 쓰지 못한다', () => assert.equal(plain, 407))
    check('전체 디버깅 포트를 열지 않는다', () => assert.equal(app.commandLine.hasSwitch('remote-debugging-port'), false))

    // 큰 창을 닫아도 일은 이어진다
    const old = win; win = null; old.destroy(); web.place(); await one.call('navigate', {url: at + '/닫은 뒤'}); await one.press('찾기'); seen = await one.call('snapshot'); check('창을 닫아도 하던 일을 잇는다', () => assert.match(seen, /안내/))
    win = new BrowserWindow({width: 1200, height: 800}); await win.loadURL('data:text/html,APP'); web.show({id: 'w1', rect: {x: 500, y: 50, width: 700, height: 700}}); check('다시 연 창에 보인다', () => assert.equal(shown().length, 1))

    // 엣지로 바꾸면 다음 부름부터 앱 안의 창을 닫는다
    inside = false; await two.server.before({}); check('설정을 바꾸면 다음 부름부터 바뀐다', () => { assert.equal(two.state(), undefined); assert.ok(!two.server.env.some(e => e.name === 'PLAYWRIGHT_MCP_CDP_ENDPOINT')) }); inside = true
    await one.call('close'); await until(() => !one.state()); check('AI가 닫으면 칸도 비운다', () => assert.equal(one.state(), undefined))
    said = await one.call('navigate', {url: at + '/다시'}); check('닫은 뒤 다시 열고 로그인은 남는다', () => assert.equal(one.state()?.url, encodeURI(at + '/다시'), said)); seen = await one.call('snapshot'); check('쿠키가 남아 있다', () => assert.match(seen, /who=teacher/))
    await web.forget(); await one.call('navigate', {url: at + '/지운 뒤'}); seen = await one.call('snapshot'); check('지우기를 누르면 쿠키가 없다', () => assert.doesNotMatch(seen, /who=/))

    // 교사가 함께 쓸 때. 로그인은 일마다 따로이고 남지 않는다
    keep = false; const three = job('w3'), four = job('w4'), box = {x: 300, y: 50, width: 800, height: 700}
    const click = async sel => { const page = shown()[0].webContents, at = await page.executeJavaScript(`(() => { const r = document.querySelector('${sel}').getBoundingClientRect(); return {x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2)} })()`); page.focus(); for (const type of ['mouseDown', 'mouseUp']) page.sendInputEvent({type, button: 'left', clickCount: 1, ...at}) }
    await three.call('navigate', {url: at + '/로그인'}); await three.call('navigate', {url: at + '/셋'}); await four.call('navigate', {url: at + '/넷'}); web.show({id: 'w3', rect: box})
    const cookies = async (...jobs) => { const list = []; for (const j of jobs) list.push(/who=teacher/.test(await j.call('snapshot'))); return list }, room = shown()[0].webContents.session
    let had = await cookies(three, four); check('로그인은 그 일에만 있다', () => assert.deepEqual(had, [true, false]))
    web.act({id: 'w3', what: 'close'}); await wait(300); await three.call('navigate', {url: at + '/셋'}); had = await cookies(three); check('같은 일에서 다시 열면 로그인이 이어진다', () => assert.deepEqual(had, [true]))

    await three.call('navigate', {url: at + '/칸'}); seen = await three.call('snapshot'); check('비밀번호 칸의 값은 AI에 가지 않는다', () => { assert.match(seen, /아이디.*teacher01/); assert.match(seen, /아무말/); assert.doesNotMatch(seen, /처음값/) })
    uploads.length = 0; const real = dialog.showOpenDialog, opened = []; fs.writeFileSync(path.join(root, '교사 글.txt'), '교사가 고름'); dialog.showOpenDialog = async (_, ask) => { opened.push(ask.properties); await wait(500) /* 사람이 고르는 동안 */; return {filePaths: [path.join(root, '교사 글.txt')]} }
    await click('[type=file]'); await until(() => uploads.length); seen = await three.call('snapshot'); dialog.showOpenDialog = real
    check('교사가 파일 칸을 누르면 고르는 창이 뜨고, 고른 파일이 올라가며, AI는 막히지 않는다', () => { assert.deepEqual(opened, [['openFile']]); assert.deepEqual(uploads, ['교사 글.txt:교사가 고름']); assert.match(seen, /아이디/); assert.doesNotMatch(seen, /Modal state/) })
    await click('#dl'); await until(() => three.state().said); check('새 창으로 받으면 빈 탭을 남기지 않고, 받은 것과 둔 곳을 알린다', () => { assert.equal(three.state().tabs.length, 1); assert.match(three.state().url, /%EC%B9%B8/); assert.equal(three.file('list.csv'), 'a,b\n1,2\n'); assert.match(three.state().said, /list\.csv.*폴더.*가린 사본/); assert.equal(three.state().folder, true) })
    seen = await three.call('snapshot'); check('교사가 받은 것을 AI에도 알린다', () => { assert.match(seen, /놓은 파일: 작업\/내려받음\/list\.csv/); assert.match(seen, /아이디/) })

    await three.call('tabs', {action: 'new'}); await three.call('navigate', {url: at + '/다섯'}); seen = await three.call('snapshot'); check('같은 탭을 보고 있으면 덧붙이지 않는다', () => assert.doesNotMatch(seen, /교사는 지금/))
    web.act({id: 'w3', what: 'pick', value: 0}); seen = await three.call('snapshot'); check('교사가 다른 탭을 보고 있으면 그 번호를 알린다', () => { assert.match(seen, /Page URL: .*%EB%8B%A4/); assert.match(seen, /교사는 지금 다른 탭\(0번\)/) })
    seen = await three.call('tabs', {action: 'select', index: 0}); seen += await three.call('snapshot'); check('AI가 그 탭을 고르면 교사가 보던 쪽을 읽는다', () => { assert.match(seen, /아이디/); assert.doesNotMatch(seen, /교사는 지금/) })

    await three.call('navigate', {url: at + '/a.pdf'}); const red = async () => { const image = await shown()[0].webContents.capturePage(), bits = image.toBitmap(); let n = 0; for (let k = 0; k < bits.length; k += 4) if (bits[k + 2] > 200 && bits[k + 1] < 60 && bits[k] < 60) n++; return n > 1000 }
    const drawn = await until(red); check('PDF를 앱 안에서 보인다', () => assert.equal(drawn, true))
    said = await three.call('navigate', {url: at + '/칸'}); check('PDF를 본 뒤에도 이어 간다', () => assert.match(said, /Page Title: 칸/))
    said = await three.call('evaluate', {function: `async () => { const t = []; for (const src of ['chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/index.html', 'chrome://version/', 'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/x']) t.push(await fetch(src).then(() => 'open', () => 'blocked')); return t }`}); check('사이트는 PDF 보기나 크롬의 쪽을 읽지 못한다', () => assert.equal(said.match(/"blocked"/g)?.length, 3, said))

    // 남겨 두기를 켜면 일끼리 함께 쓰고, 끄면 지운다. 제 방을 쓰던 일(예약한 일도 그렇다)은 그대로다
    keep = true; await one.call('navigate', {url: at + '/로그인'}); await two.call('navigate', {url: at + '/둘'}); had = await cookies(two, four); check('남겨 두기를 켜면 다른 일도 그 로그인을 쓰고, 제 방을 쓰던 일은 쓰지 않는다', () => assert.deepEqual(had, [true, false]))
    keep = false; await web.forget(false); check('끄면 남긴 로그인을 쓰던 창만 닫는다', () => assert.deepEqual(web.states().map(s => s.id).sort(), ['w3', 'w4']))
    const saved = await session.fromPartition('persist:web').cookies.get({}); await two.call('navigate', {url: at + '/둘'}); await three.call('navigate', {url: at + '/셋'}); had = await cookies(two, three); check('끄면 남긴 로그인을 지운다', () => { assert.deepEqual(saved, []); assert.deepEqual(had, [false, true]) })
    await three.room.close(); await four.room.close(); const left = await room.cookies.get({}); check('일의 대화를 닫으면 그 로그인도 사라진다', () => assert.deepEqual(left, []))
    await one.room.close(); await two.room.close(); await wait(200)
    const alive = await new Promise(resolve => net.connect(new URL(key).port, '127.0.0.1').on('connect', () => resolve(true)).on('error', () => resolve(false)))
    check('일을 닫으면 창과 주소가 모두 사라진다', () => { assert.deepEqual(web.states(), []); assert.equal(shown().length, 0); assert.equal(alive, false) })
  }
  await one.room.close(); await two.room.close(); site.close(); site.closeAllConnections(); tools.server?.close()
  fs.rmSync(root, {recursive: true, force: true, maxRetries: 5}); app.exit(failed ? 1 : 0)
})
