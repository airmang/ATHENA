// 문서 도구의 창구(tools.cjs). 도구 프로그램만 가짜이고 창구와 주고받는 것은 진짜다.
const test = require('node:test'), assert = require('node:assert/strict')
const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const {Tools} = require('../tools.cjs')

// 켜질 때마다 log에 한 줄 적고, where는 제 폴더를, wait는 멈추라고 할 때까지 기다린다.
const PROGRAM = `const fs = require('fs'), log = t => fs.appendFileSync(process.env.LOG, t + '\\n'); log('켜짐 ' + process.env.PLACE)
const send = m => process.stdout.write(JSON.stringify({jsonrpc: '2.0', ...m}) + '\\n')
require('readline').createInterface({input: process.stdin}).on('line', line => { const {id, method, params} = JSON.parse(line)
  if (method === 'initialize') setTimeout(send, Number(process.env.SLOW || 0), {id, result: {protocolVersion: params.protocolVersion, capabilities: {tools: {}}, serverInfo: {name: 'x', version: '1'}, instructions: '안내'}})
  else if (method === 'tools/list') send({id, result: params.cursor ? {tools: [{name: 'wait'}]} : {tools: [{name: 'where'}], nextCursor: 'b'}})
  else if (method === 'notifications/cancelled') log('멈춤 ' + params.requestId)
  else if (method === 'tools/call') { if (params.name === 'die') process.exit(1); if (params.name === 'where') send({id, result: {content: [{type: 'text', text: process.env.PLACE}]}}); else if (params.name === 'write') log('씀'); else log('기다림') }
})`
function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tools-')), log = path.join(root, 'log'), tools = new Tools(); fs.writeFileSync(log, '')
  t.after(async () => { await Promise.all([...tools.rooms.values()].map(room => room.close())); fs.rmSync(root, {recursive: true, force: true, maxRetries: 5}) })
  let turn = false
  const room = (place, slow = 0) => tools.room([{name: 'office', command: process.execPath, args: ['-e', PROGRAM], env: [{name: 'PLACE', value: place}, {name: 'LOG', value: log}, {name: 'SLOW', value: String(slow)}]}], {cwd: root, env: process.env, busy: () => turn})
  const post = async ([{url, headers}], message, more = {}) => { const r = await fetch(url, {method: 'POST', headers: {...Object.fromEntries(headers.map(h => [h.name, h.value])), ...more}, body: JSON.stringify({jsonrpc: '2.0', ...message})}); return {code: r.status, session: r.headers.get('mcp-session-id'), ...(r.status === 200 && await r.json())} }
  return {tools, room, post, call: (at, name, id = 1, more) => post(at, {id, method: 'tools/call', params: {name, arguments: {}}}, more), lines: () => fs.readFileSync(log, 'utf8').trim().split('\n'), talk: on => { turn = on }}
}
const until = async done => { for (let n = 0; n < 250 && !done(); n++) await new Promise(resolve => setTimeout(resolve, 20)); assert.ok(done()) }

test('목록은 앱에서 한 번만 받고, 도구는 그 일이 부를 때만 그 일의 자리로 켠다', async t => {
  const {tools, room, post, call, lines} = setup(t), one = room('가'), at = await one.open(), two = room('나'), other = await two.open()
  assert.deepEqual([one.taken, two.taken], [false, false])
  for (const place of [at, other]) {
    const begun = await post(place, {id: 0, method: 'initialize', params: {protocolVersion: '2025-11-25'}}); assert.deepEqual([begun.result.protocolVersion, begun.result.instructions, !!begun.session], ['2025-11-25', '안내', true])
    assert.equal((await post(place, {method: 'notifications/initialized'})).code, 202)
    assert.deepEqual((await post(place, {id: 1, method: 'tools/list'})).result.tools.map(tool => tool.name), ['where', 'wait'])
  }
  assert.equal((await post(at, {id: 2, method: 'server/discover'})).error.code, -32601)
  assert.deepEqual([one.taken, two.taken, lines()], [true, true, ['켜짐 가']]) // 둘째 일은 목록을 받아도 아무것도 켜지 않는다
  assert.equal((await call(other, 'where')).result.content[0].text, '나'); assert.equal((await call(at, 'where')).result.content[0].text, '가')
  assert.deepEqual(lines(), ['켜짐 가', '켜짐 나'])
  assert.equal((await call(at, 'die')).error.code, -32000); assert.equal((await call(at, 'where')).result.content[0].text, '가') // 꺼지면 다음에 부를 때 새로 켠다
  assert.equal(tools.rooms.size, 2)
})

test('묶을 때 받아 둔 목록이 있으면 목록을 물어도 도구를 켜지 않고, 부를 때만 켠다', async t => {
  const {room: before, lines} = setup(t), list = await before('가').list('office')
  const {tools, room, post, call, lines: later} = setup(t); Object.assign(tools, {lists: new Tools(JSON.parse(JSON.stringify({office: list}))).lists})
  const at = await room('나').open()
  assert.deepEqual((await post(at, {id: 1, method: 'tools/list'})).result.tools, list.tools); assert.equal((await post(at, {id: 0, method: 'initialize'})).result.instructions, '안내')
  assert.deepEqual([lines(), later()], [['켜짐 가'], ['']])
  assert.equal((await call(at, 'where')).result.content[0].text, '나'); assert.deepEqual(later(), ['켜짐 나'])
})

test('열쇠가 없거나 거둔 자리, 브라우저가 보낸 요청은 받지 않는다', async t => {
  const {room, post, call} = setup(t), one = room('가'), at = await one.open(), two = await room('나').open()
  assert.equal((await call(at, 'where', 1, {'x-athena-key': 'x'})).code, 403); assert.equal((await call(at, 'where', 1, {origin: 'http://example.com'})).code, 403)
  assert.equal((await call([{...at[0], url: at[0].url.replace('office', 'other')}], 'where')).code, 403)
  await one.close(); assert.equal((await call(at, 'where')).code, 403); assert.equal((await call(two, 'where')).result.content[0].text, '나')
  assert.equal((await post(two, {id: 1, method: 'ping'})).code, 200)
})

test('멈추면 그 부름만 멈추고, 번호가 같은 다른 일은 그대로 간다', async t => {
  const {room, post, call, lines} = setup(t), at = await room('가').open(), other = await room('나').open()
  const one = call(at, 'wait', 7), two = call(other, 'wait', 7); let ended = false; two.then(() => { ended = true })
  await until(() => lines().filter(line => line === '기다림').length === 2)
  await post(at, {method: 'notifications/cancelled', params: {requestId: 7}}); assert.equal((await one).error.message, '멈췄다.')
  await until(() => lines().some(line => line.startsWith('멈춤'))); assert.equal(ended, false)
  await post(other, {method: 'notifications/cancelled', params: {requestId: 7}}); await two
})

test('쉬면 끄되 말을 하는 동안과 도구가 일하는 동안에는 두고, 다시 부르면 켠다', async t => {
  const {tools, room, post, call, lines, talk} = setup(t); tools.rest = 100; talk(true)
  const one = room('가'), at = await one.open()
  await new Promise(resolve => setTimeout(resolve, 400)); assert.equal(one.programs.size, 1)
  const long = call(at, 'wait', 3); await until(() => lines().includes('기다림')); talk(false); await new Promise(resolve => setTimeout(resolve, 400)); assert.equal(one.programs.size, 1)
  await post(at, {method: 'notifications/cancelled', params: {requestId: 3}}); await long
  await until(() => !one.programs.size); assert.equal((await call(at, 'where')).result.content[0].text, '가'); assert.equal(lines().filter(line => line === '켜짐 가').length, 2)
})

test('말을 보내면 첫째 도구를 미리 켜 두고, 부를 때 그것을 쓴다. 닫은 자리에서는 켜지 않는다', async t => {
  const {room, call, lines} = setup(t), one = room('가'); await one.open()
  const two = room('나'), at = await two.open(); assert.deepEqual(lines(), ['켜짐 가'])
  two.warm(); two.warm(); await until(() => lines().includes('켜짐 나'))
  assert.equal((await call(at, 'where')).result.content[0].text, '나'); assert.deepEqual(lines(), ['켜짐 가', '켜짐 나'])
  await two.close(); two.warm(); assert.equal(two.programs.size, 0)
})

test('도구가 켜지는 사이 멈추거나 닫으면 뒤늦게 부르지 않고, 목록을 받던 일을 닫아도 다른 일은 받는다', async t => {
  const {room, post, call, lines} = setup(t), first = room('가', 300), begun = first.open(), other = room('나', 300), waiting = other.open()
  await Promise.all([first.close(), assert.rejects(begun)]); const at = await waiting; assert.equal(first.programs.size, 0); assert.deepEqual(lines().filter(line => line === '켜짐 나'), ['켜짐 나'])
  other.programs.get('office').timer && await other.programs.get('office').close()
  const stopped = call(at, 'write', 5); await until(() => lines().filter(line => line === '켜짐 나').length === 2); await post(at, {method: 'notifications/cancelled', params: {requestId: 5}}); assert.equal((await stopped).error.message, '멈췄다.')
  const late = room('다', 300), place = await late.open(), gone = call(place, 'write', 6); await until(() => lines().includes('켜짐 다')); await late.close(); assert.ok((await gone).error)
  assert.equal(lines().includes('씀'), false)
})
test('Windows에서 taskkill을 실행할 수 없어도 미리 켠 도구를 직접 종료한다', {skip: process.platform !== 'win32'}, async t => {
  const {room, lines} = setup(t), one = room('가', 10000), begun = one.open()
  begun.catch(() => {})
  await until(() => lines().includes('켜짐 가'))
  const saved = process.env.PATH, from = Date.now()
  try {
    process.env.PATH = one.cwd // taskkill이 없는 임시 폴더
    await one.close()
  } finally { process.env.PATH = saved }
  await assert.rejects(begun)
  assert.ok(Date.now() - from < 8000)
})

test('목록을 받는 데 오래 걸려도 그 일을 닫으면 바로 끝난다', async t => {
  const {room, lines} = setup(t), one = room('가', 40000), begun = one.open(); begun.catch(() => {}); await until(() => lines().includes('켜짐 가'))
  const from = Date.now(), closed = one.close(); await assert.rejects(begun); assert.ok(Date.now() - from < 2000) // 꺼지기를 기다리지 않는다
  await closed; assert.ok(Date.now() - from < 8000)
})
test('켜는 방법이 바뀐 도구는 다음에 부를 때 새로 켜고, 자리를 닫으면 도구에도 알린다', async t => {
  const {Tools} = require('../tools.cjs'), tools = new Tools(), told = []
  const script = `require('readline').createInterface({input: process.stdin}).on('line', l => { const {id, method} = JSON.parse(l); if (id) console.log(JSON.stringify({jsonrpc: '2.0', id, result: method === 'tools/call' ? {content: [{type: 'text', text: process.env.WHERE + process.pid}]} : {tools: []}})) })`
  let where = '엣지'
  const room = tools.room([{name: 'b', command: process.execPath, args: ['-e', script], get env() { return [{name: 'WHERE', value: where}] }, before: async args => args?.no && '안 된다', close: () => told.push('닫음')}], {cwd: os.tmpdir(), env: process.env, busy: () => false})
  t.after(() => room.close())
  const call = async args => { const {result, error} = await room.answer('b', 's', {id: Math.random(), method: 'tools/call', params: {name: 'x', arguments: args}}); return error?.message || result.content[0].text }
  const first = await call(); assert.match(first, /^엣지/); assert.equal(await call(), first); assert.equal(await call({no: 1}), '안 된다')
  where = '앱'; const second = await call(); assert.match(second, /^앱/); assert.equal(await call(), second)
  await room.close(); assert.deepEqual(told, ['닫음'])
})
test('보호를 켠 일의 브라우저에는 베껴 둔 글을 붙여 넣지 못하고, 화면 속 코드와 찍은 화면으로 내보내지 못한다', async t => {
  const {browser} = require('../browser.cjs'), root = fs.mkdtempSync(path.join(os.tmpdir(), 'browser-')); t.after(() => fs.rmSync(root, {recursive: true, force: true}))
  let on = true; const server = browser(path.join(root, '자리'), root, () => {}, async () => '', () => null, () => on)
  for (const key of ['Control+v', 'ControlOrMeta+V', 'Shift+Insert', 'Control+Shift+KeyV', 'Meta+c', 'Control+x', 'Shift+Delete', 'Paste']) assert.match(await server.before({key}), /글쇠는 쓰지 않는다/, key)
  for (const key of ['v', 'Shift+V', 'Enter', 'Control+a', 'Delete', 'Insert', 'Shift+Tab', '+']) assert.equal(await server.before({key}), undefined, key)
  // 가리개를 지나지 않는 웹 화면 속 코드와 찍은 화면 올리기도 받지 않는다
  assert.match(await server.before({function: '() => document.body.innerText'}), /코드를 돌리지 않는다/)
  fs.writeFileSync(path.join(root, '자리', '받은 것', 'page-2027-01-04T00-00-00-000Z.png'), '찍은 화면'); await server.after({result: {content: []}})
  for (const name of ['베낀 것.png', '..베낀 것.png']) fs.writeFileSync(path.join(root, name), '찍은 화면'); fs.symlinkSync(root, path.join(root, '이은 폴더'), 'junction'); fs.writeFileSync(path.join(root, '사진.png'), '교사의 사진')
  for (const file of ['작업/내려받음/page-2027-01-04T00-00-00-000Z.png', '베낀 것.png', path.join(root, '베낀 것.png'), '..베낀 것.png', '이은 폴더/베낀 것.png']) assert.match(await server.before({paths: [file]}), /올리지 않는다/)
  fs.writeFileSync(path.join(root, 'page-1.png'), '교사의 쪽')
  assert.equal(await server.before({paths: ['사진.png', 'page-1.png']}), undefined)
  on = false; for (const args of [{key: 'Control+v'}, {function: '() => 1'}, {paths: ['베낀 것.png']}]) assert.equal(await server.before(args), undefined)
})
test('앱 안의 창이 있으면 브라우저 도구를 그 창에 잇고, 업무포털이 뜨려 했거나 엣지로 바꾸면 따른다', async t => {
  const {browser} = require('../browser.cjs'), root = fs.mkdtempSync(path.join(os.tmpdir(), 'browser-')); t.after(() => fs.rmSync(root, {recursive: true, force: true}))
  let inside = true, seat, opened = 0
  const server = browser(path.join(root, '자리'), root, () => {}, async file => path.basename(file), () => inside && ((got, onFile) => seat = {got, onFile, taking: new Set(), at: '', apart: () => -1, async open() { opened++; this.at = 'ws://127.0.0.1:1/key' }, end() { this.at = '' }}))
  const to = () => server.env.find(e => e.name === 'PLAYWRIGHT_MCP_CDP_ENDPOINT')?.value, answer = () => ({result: {content: [{type: 'text', text: '- Page URL: https://example.org/'}]}})
  assert.ok(server.args.includes('--isolated')); assert.equal(to(), undefined)
  assert.match(await server.before({url: 'https://goe.neis.go.kr/'}), /업무포털/); assert.equal(opened, 0)
  const wide = {function: '() => 1', filename: '자료/원래.txt'}; await server.before(wide); assert.deepEqual(wide, {function: '() => 1'}); opened = 0 // 넣은 자료와 결과를 웹의 글로 덮지 않게, 답을 파일로 적지 않는다
  assert.equal(await server.before({url: 'https://example.org/'}), undefined); assert.equal(to(), 'ws://127.0.0.1:1/key'); assert.ok(!server.args.includes('--isolated'))
  fs.writeFileSync(path.join(seat.got, '안내.pdf'), 'x'); await seat.onFile() // 교사가 받은 것도 바로 놓고 다음 답에 알린다
  assert.match(JSON.stringify(await server.after(answer())), /놓은 파일: 작업\/내려받음\/안내\.pdf/); assert.doesNotMatch(JSON.stringify(await server.after(answer())), /놓은 파일/)
  assert.equal(server.used(), false); seat.touched = Date.now(); assert.equal(server.used(), true) // 교사가 쓰고 있으면 쉰다고 끄지 않는다
  seat.taking.add(1); assert.match(JSON.stringify(await server.after(answer())), /받고 있는 파일/); seat.refused = true; assert.match((await server.after(answer())).error.message, /업무포털/)
  inside = false; await server.before({}); assert.equal(to(), undefined); assert.ok(server.args.includes('--isolated'))
  inside = true; await server.before({}); assert.ok(to()); server.close(); assert.equal(to(), undefined)
  await server.before({}); assert.equal(to(), undefined) // 대화를 닫은 뒤에 늦게 열려도 남기지 않는다
})
// 이 PC에 있는 브라우저로 연습 페이지를 연다. 윈도는 앱이 쓰는 엣지, 리눅스는 시험용 크로미움이다.
const CHROMIUM = '/opt/pw-browsers/chromium'
test('브라우저 도구는 화면을 글로 읽고, 내려받은 것을 작업 폴더에 놓고, 업무포털은 열지 않는다', {skip: process.platform !== 'win32' && !fs.existsSync(CHROMIUM)}, async t => {
  const {browser} = require('../browser.cjs'), root = fs.mkdtempSync(path.join(os.tmpdir(), 'browser-')), desk = path.join(root, 'AI'), used = []
  const site = require('node:http').createServer((request, response) => {
    if (request.url === '/옮김' || request.url === encodeURI('/옮김')) return response.writeHead(302, {location: 'http://goe.neis.go.kr/'}).end()
    if (request.url === '/file') return response.writeHead(200, {'content-type': 'text/csv', 'content-disposition': 'attachment; filename=list.csv'}).end('a,b\n1,2\n')
    response.setHeader('content-type', 'text/html; charset=utf-8'); response.end(`<title>연습</title><h1>안내</h1><form><input name=n aria-label=이름><button>찾기</button></form><input type=password aria-label=아무말 value=숨길값><a href=/file download>받기</a><p>${decodeURIComponent(request.url)}</p>`)
  }).listen(0, '127.0.0.1'); await new Promise(done => site.on('listening', done))
  const config = JSON.parse(fs.readFileSync(path.join(__dirname, '../browser/config.json'), 'utf8')), at = `http://127.0.0.1:${site.address().port}`
  Object.assign(config.browser.launchOptions, {headless: true, ...(process.platform !== 'win32' && {channel: undefined, executablePath: CHROMIUM, chromiumSandbox: false})})
  fs.mkdirSync(desk); fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify(config)); process.env.SCHOOL_BROWSER_CONFIG = path.join(root, 'config.json')
  const place = async from => { fs.mkdirSync(path.join(desk, '작업/내려받음'), {recursive: true}); fs.copyFileSync(from, path.join(desk, '작업/내려받음', path.basename(from))); return path.basename(from) }
  const tools = new Tools(), room = tools.room([browser(path.join(root, '자리'), desk, () => used.push(1), place)], {cwd: desk, env: {...process.env, NO_PROXY: '*', LC_ALL: 'C.UTF-8'}, busy: () => false})
  t.after(async () => { delete process.env.SCHOOL_BROWSER_CONFIG; await room.close(); tools.server?.close(); site.close(); fs.rmSync(root, {recursive: true, force: true, maxRetries: 10, retryDelay: 200}) })
  const call = async (name, args) => { const {result, error} = await room.answer('browser', 's', {id: Math.random(), method: 'tools/call', params: {name, arguments: args}}); return error?.message || result.content.map(part => part.text || part.type).join('\n') }
  const names = (await room.list('browser')).tools.map(tool => tool.name)
  assert.ok(names.includes('browser_navigate') && names.includes('browser_snapshot')); assert.ok(!names.some(name => /run_code|network/.test(name)))
  assert.match(await call('browser_run_code_unsafe', {code: '1'}), /쓰지 않는 도구/)
  await call('browser_navigate', {url: at + '/'})
  const seen = await call('browser_snapshot', {}); assert.match(seen, /안내/); assert.match(seen, /아무말/); assert.doesNotMatch(seen, /숨길값/) // 비밀번호 칸의 값
  const field = seen.match(/이름.*?\[ref=(\w+)\]/)[1]
  await call('browser_type', {element: '이름', target: field, text: '[학생1]', submit: true}); assert.match(await call('browser_snapshot', {}), /n=\[학생1\]/)
  const link = (await call('browser_snapshot', {})).match(/link "받기".*?\[ref=(\w+)\]/)[1]
  let said = await call('browser_click', {element: '받기', target: link})
  for (let n = 0; n < 20 && !fs.existsSync(path.join(desk, '작업/내려받음/list.csv')); n++) said += await call('browser_wait_for', {time: 0.2})
  assert.equal(fs.readFileSync(path.join(desk, '작업/내려받음/list.csv'), 'utf8'), 'a,b\n1,2\n'); assert.ok(!said.includes(path.join(root, '자리')) && !said.includes('.yml'), said)
  for (const url of ['http://neis.go.kr/', 'http://goe.neis.go.kr/', 'http://neis.go.kr./', 'http://goe.eduptl.kr/', 'http://klef.goe.go.kr/', at + '/옮김']) { assert.match(await call('browser_navigate', {url}), url.includes('127') ? /ERR_NAME_NOT_RESOLVED/ : /업무포털/, url); await call('browser_wait_for', {time: 0.5}) }
  assert.ok(used.length > 5)
  const server = browser(root, desk, () => {}), page = url => server.after({result: {content: [{type: 'text', text: `### Page\n- Page URL: ${url}`}]}})
  fs.mkdirSync(path.join(root, '받은 것'), {recursive: true})
  for (const url of ['https://sen.neis.go.kr/a', 'https://www.eduptl.kr/', 'https://klef.sen.go.kr:443/x', 'https://evpn2.goe.go.kr/']) assert.match((await page(url)).error.message, /업무포털/, url) // 프록시가 있는 망에서 옮겨 가 열렸을 때
  for (const url of ['https://www.neisplus.kr/', 'https://example.org/?q=neis.go.kr', 'https://open.example.kr/neis.html']) assert.ok((await page(url)).result, url)
})
