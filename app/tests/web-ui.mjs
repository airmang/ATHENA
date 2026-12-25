// 앱 안의 브라우저가 화면에서 맞게 보이는지 진짜 앱 창으로 본다. AI는 가짜이고 브라우저 도구와 창은 진짜다. 사이트는 이 PC에 켠 작은 서버다.
// 창을 띄우므로 npm test에는 넣지 않는다: node app/tests/web-ui.mjs [찍은 화면을 둘 폴더] (화면을 찍으려면 리눅스와 ImageMagick의 import가 있어야 한다)
import {_electron as electron} from 'playwright'
import {execFileSync} from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'

const out = process.argv[2], fake = fileURLToPath(new URL('fake-acp.cjs', import.meta.url))
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'web-ui-'))
const put = (name, value) => { fs.mkdirSync(path.dirname(path.join(home, name)), {recursive: true}); fs.writeFileSync(path.join(home, name), typeof value === 'string' ? value : JSON.stringify(value)) }
put('engine/config.yaml', 'plugins:\n  enabled: [school-guard]\nmodel: {}\n')
put('engine/auth.json', {credential_pool: {'openai-codex': [{id: 'fake'}]}})
put('home/설정.json', {share: false, told: true, agreed: ['chatgpt']})
const site = http.createServer((request, reply) => {
  if (request.url === '/file') return reply.writeHead(200, {'content-type': 'text/csv', 'content-disposition': "attachment; filename*=UTF-8''%EC%95%88%EB%82%B4.csv"}).end('a,b\n1,2\n')
  reply.setHeader('content-type', 'text/html; charset=utf-8')
  const two = decodeURIComponent(request.url).includes('둘')
  reply.end(`<!doctype html><title>${two ? '둘째' : '연습 교육자료실'}</title><style>body{margin:0;font:16px/1.7 "Noto Sans CJK KR",sans-serif;color:#223}header{background:#1f5a7a;color:#fff;padding:18px 28px;font-size:20px}main{padding:24px 28px}input{font:inherit;padding:8px 12px;width:60%}button{font:inherit;padding:8px 16px}li{margin:10px 0}</style>
    <header>연습 교육자료실 (시험용 합성 사이트)</header><main><input aria-label="찾을 말"> <button onclick="alert('찾은 자료가 없습니다.')">찾기</button><h2>새 자료</h2><ul><li><a href="/a" target=_blank>현장체험학습 안전 점검표</a><li>학부모 안내문 예시 모음<li>모둠 활동 평가표</ul></main>`)
}).listen(0, '127.0.0.1'); await new Promise(done => site.on('listening', done))

const app = await electron.launch({colorScheme: null, args: [...(process.platform === 'linux' ? ['--no-sandbox', '--force-device-scale-factor=2'] : []), 'app/main.cjs'],
  env: {...process.env, NO_PROXY: '127.0.0.1,localhost', TMPDIR: home, ProgramData: home, SCHOOL_AGENT_HOME: path.join(home, 'home'), SCHOOL_ENGINE_HOME: path.join(home, 'engine'), FAKE_COUNT: path.join(home, 'count'), FAKE_WEB: `http://127.0.0.1:${site.address().port}/`, SCHOOL_AGENT_HERMES: JSON.stringify([process.execPath, fake])}})
const failed = []
const check = (name, fn) => { try { fn(); console.log(`통과: ${name}`) } catch (e) { failed.push(name); console.log(`떨어짐: ${name} -> ${e.message.split('\n').slice(0, 6).join(' ')}`) } }
const shot = name => { if (out) { fs.mkdirSync(out, {recursive: true}); execFileSync('import', ['-window', 'root', '-crop', '2732x1600+0+0', '+repage', path.join(out, name)]) } }
try {
  const page = await app.firstWindow(); page.setDefaultTimeout(40_000)
  await app.evaluate(({BrowserWindow, dialog}) => { const w = BrowserWindow.getAllWindows()[0]; w.show() /* 가상 화면에서는 ready-to-show가 오지 않을 때가 있다 */; w.unmaximize(); w.setPosition(0, 0); w.setContentSize(1366, 800); globalThis.told = []; dialog.showMessageBox = async (_, ask) => { globalThis.told.push(ask.detail); return {response: 0, checkboxChecked: false} }; dialog.showMessageBoxSync = () => 1 })
  await page.waitForSelector('#input'); await page.waitForTimeout(1000)
  // 문서 도구의 부품이 없는 PC에서도 볼 수 있게 브라우저 도구만 붙인다
  await app.evaluate((_, file) => { const {Tools} = process.mainModule.require(file), room = Tools.prototype.room; Tools.prototype.room = function (servers, more) { return room.call(this, servers.filter(s => s.name === 'browser'), more) } }, fileURLToPath(new URL('../tools.cjs', import.meta.url)))
  await page.reload(); await page.waitForSelector('#input')
  // 웹 화면의 창들. 보이는 것과 놓인 자리
  const views = () => app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].contentView.children.map(v => ({on: v.getVisible(), at: v.getBounds(), url: v.webContents.getURL()})).filter(v => /^http/.test(v.url)))
  const settle = () => page.waitForTimeout(500)
  const seat = () => page.evaluate(() => { const r = document.getElementById('webseat').getBoundingClientRect(); return {x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height)} })
  const send = async text => { await page.fill('#input', text); await page.click('#send'); await page.waitForFunction(() => document.getElementById('input').value === ''); const go = page.locator('#check[open] .go'); if (await go.isVisible().catch(() => false)) await go.click() }
  await page.focus('#input'); await page.keyboard.press('Control+n'); await settle()

  await send('사이트에서 안전 지도 자료를 찾아 줘')
  await page.waitForSelector('#webbox:not([hidden])'); await settle(); await page.waitForTimeout(2500)
  let [one] = await views(), box = await seat()
  check('AI가 연 웹 화면이 대화 옆 칸에 뜬다', () => { assert.equal(one.on, true); assert.deepEqual(one.at, box); assert.ok(box.x > 300 && box.width > 400) })
  const address = await page.inputValue('#webaddress'); check('주소가 보인다', () => assert.match(address, /^http:\/\/127/))
  const told = await app.evaluate(() => globalThis.told); check('경고 글이 앱 안 화면에 맞다', () => { assert.equal(told.length, 1); assert.match(told[0], /대화 옆 웹 화면/) })
  shot('browser-pane.png')

  await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(1180, 700)); await settle(); [one] = await views(); box = await seat(); check('창 크기를 바꾸면 따라간다', () => assert.deepEqual(one.at, box))
  await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(1366, 800)); await page.locator('#work > .grip').focus(); for (let n = 0; n < 4; n++) await page.keyboard.press('ArrowRight'); await settle(); [one] = await views(); box = await seat(); check('칸 넓이를 바꾸면 따라간다', () => assert.deepEqual(one.at, box))
  await page.evaluate(() => agent.do('setPrefs', {zoom: 1.25})); await settle(); [one] = await views(); const big = await page.evaluate(() => { const r = document.getElementById('webseat').getBoundingClientRect(); return [r.x, r.width].map(n => Math.round(n * 1.25)) }); check('글자를 키우면 따라간다', () => assert.deepEqual([one.at.x, one.at.width], big)); await page.evaluate(() => agent.do('setPrefs', {zoom: 1})); await settle()

  await page.focus('#input'); await page.keyboard.press('Control+,'); await page.waitForSelector('#settings[open]'); await page.click('[data-pane*=general]'); await settle(); [one] = await views(); check('설정을 열면 웹 화면을 감춘다', () => assert.equal(one.on, false))
  await page.locator('[data-pref=web][value=app]').scrollIntoViewIfNeeded(); await page.evaluate(() => document.getElementById('webforget').scrollIntoView({block: 'center'})); const first = await page.locator('[data-pref=web][value=app]').isChecked(); const saved = await page.locator('[data-pref=weblogin]').isChecked(); check('기본은 앱 안에서 보고 로그인은 남기지 않는 것이다', () => assert.deepEqual([first, saved], [true, false])); await settle(); shot('browser-settings.png')
  const room = () => app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].contentView.children.filter(v => /^http/.test(v.webContents.getURL())).map(v => v.webContents.session.storagePath)), own = await room()
  await page.click('[data-pref=weblogin]'); const kept = await page.evaluate(() => agent.do('prefs').then(p => p.weblogin)); await page.click('[data-pref=weblogin]'); await settle(); const now = await page.evaluate(() => agent.do('prefs').then(p => p.weblogin)); check('웹 로그인 남겨 두기를 켜고 끈다. 제 방을 쓰던 웹 화면은 그대로다', () => { assert.deepEqual([kept, now], [true, false]); assert.match(own[0], /job-/) })
  await page.keyboard.press('Escape'); await settle(); [one] = await views(); check('설정을 닫으면 다시 보인다', () => assert.equal(one.on, true))

  // 사이트의 알림은 앱의 창을 막지 않고 주소 줄 아래에 뜬다
  const inside = app.windows().find(w => /^http:\/\/127/.test(w.url())); inside.on('dialog', () => {}) /* 시험이 대신 답하지 않게 */; inside.locator('button').click().catch(() => {}); await page.waitForSelector('#webask:not([hidden])')
  const asked = await page.textContent('#webask span'); check('사이트의 알림을 주소 줄 아래에 보인다', () => assert.match(asked, /이 사이트의 알림: 찾은 자료가 없습니다/)); await page.click('#webask button'); await page.waitForSelector('#webask', {state: 'hidden'})
  await inside.locator('a').click(); await page.waitForSelector('#webtabs:not([hidden])'); const tabs = await page.locator('#webtabs [role=tab]').count(); check('새 창은 탭이 된다', () => assert.equal(tabs, 2)); await settle(); shot('browser-tabs.png')
  await page.locator('#webtabs button').last().click(); await page.waitForSelector('#webtabs', {state: 'hidden'})
  await inside.evaluate(() => { const a = document.createElement('a'); a.href = '/file'; document.body.append(a); a.click() }); await page.waitForFunction(() => /받은 파일/.test(document.getElementById('websaid').textContent))
  const came = await page.textContent('#websaid span'), open = await page.locator('#websaid button').isVisible(); check('받은 파일과 둔 곳을 주소 줄 아래에 알린다', () => { assert.match(came, /받은 파일: 안내\.csv.*폴더.*가린 사본/); assert.equal(open, true) }); await settle(); shot('browser-file.png')

  await page.fill('#webaddress', 'https://goe.eduptl.kr/'); await page.press('#webaddress', 'Enter'); await page.waitForFunction(() => /업무포털/.test(document.getElementById('notice').textContent)); [one] = await views(); check('주소 줄에 업무포털을 적으면 알리고 열지 않는다', () => assert.match(one.url, /^http:\/\/127/))
  await page.fill('#webaddress', `http://127.0.0.1:${site.address().port}/직접`); await page.press('#webaddress', 'Enter'); await settle(); [one] = await views(); check('주소를 적어 연다', () => assert.match(decodeURIComponent(one.url), /직접/))

  // 다른 일을 열면 그 일의 것만 보인다
  await page.focus('#input'); await page.keyboard.press('Control+n'); await settle(); [one] = await views(); check('다른 일로 가면 감춘다', () => assert.equal(one.on, false))
  await send('둘째 사이트에서 자료를 찾아 줘'); await page.waitForFunction(() => /EB%91%98/.test(document.getElementById('webaddress').value)); await page.waitForTimeout(2000)
  let all = await views(); check('두 일의 웹 화면이 따로 있고 보는 일의 것만 보인다', () => { assert.equal(all.length, 2); assert.deepEqual(all.filter(v => v.on).map(v => /%EB%91%98/.test(v.url)), [true]) })

  await page.evaluate(() => agent.do('setPrefs', {web: 'edge'})); await page.click('#webclose'); await page.waitForSelector('#webbox', {state: 'hidden'}); all = await views(); check('닫으면 창도 사라진다', () => assert.equal(all.length, 1))
  assert.equal(await page.evaluate(() => agent.do('prefs').then(p => p.web)), 'edge')
  await page.evaluate(() => agent.do('setPrefs', {web: 'app'})); await page.evaluate(() => agent.do('forgetWeb')); await settle(); all = await views(); check('로그인을 지우면 열어 둔 웹 화면도 닫는다', () => assert.equal(all.length, 0))
  // 웹 화면을 연 채로 앱을 끝낸다
  await page.focus('#input'); await send('사이트에서 하나 더 찾아 줘'); await page.waitForSelector('#webbox:not([hidden])'); await page.waitForTimeout(1500)
  const over = new Promise(done => app.process().once('exit', () => done('끝남'))); app.evaluate(({app}) => app.quit()).catch(() => {}); const how = await Promise.race([over, new Promise(done => setTimeout(done, 25000, '안 끝남'))]); check('웹 화면을 연 채로 끝낸다', () => assert.equal(how, '끝남'))
} catch (error) { failed.push(error.message); console.error(error); shot('browser-failed.png') } finally {
  const running = app.process(); await app.evaluate(({app}) => app.exit()).catch(() => {}); running.kill(); site.close(); site.closeAllConnections()
  fs.rmSync(home, {recursive: true, force: true, maxRetries: 10, retryDelay: 300})
}
if (failed.length) { console.log(`떨어진 것 ${failed.length}개`); process.exit(1) }
console.log('모두 통과')
