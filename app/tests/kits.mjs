// 대화 옆의 브라우저, 파일, 터미널을 앱을 켜서 보는 시험. 창을 띄우므로 독립 실행한다: node app/tests/kits.mjs (SHOTS에 폴더를 주면 그림을 남긴다)
import {_electron as electron} from 'playwright'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kits-')), at = n => new Date(Date.now() - 600_000 + n * 1000).toISOString()
const put = (name, value) => { fs.mkdirSync(path.dirname(path.join(home, name)), {recursive: true}); fs.writeFileSync(path.join(home, name), typeof value === 'string' ? value : JSON.stringify(value)) }
const user = path.join(home, 'user'), work = (id, title, n, more = {}) => put(`home/works/${id}/work.json`, {id, session: null, ai: 'chatgpt', project: '', link: 'acp', protect: true, desk: {files: {}, sources: {}}, sent: 0, state: 'done', status: '', title,
  messages: [{who: 'teacher', text: title, at: at(n)}, {who: 'agent', text: '필요한 것을 정리해 두었습니다.', at: at(n)}], documents: [], created: at(n), updated: at(n), ...more})
put('engine/config.yaml', 'plugins:\n  enabled: [school-guard]\nmodel: {}\n')
put('engine/auth.json', {credential_pool: {'openai-codex': [{id: 'fake'}]}})
put('home/설정.json', {share: false, told: true, mode: process.env.MODE || 'light'})
work('main', '메인 대화', 0); work('00000001', '체험학습 준비물 정리', 1); work('00000002', '과학실 안전 점검', 2)
for (const id of ['main', '00000001', '00000002']) fs.mkdirSync(path.join(home, 'home/works', id, '결과'), {recursive: true})
put('user/.config/user-dirs.dirs', 'XDG_DOCUMENTS_DIR="$HOME/Documents"\n'); put('user/Documents/체험학습 준비물.txt', '도시락\n물통\n비옷\n'); put('user/Documents/버스 계약 확인.txt', '1호차 45인승\n'); put('user/Documents/안전 점검.txt', '소화기 확인\n')

const ROWS = `[...document.querySelectorAll('.xterm-rows > *')].map(e => e.textContent).join('\\n')`
const site = http.createServer((q, s) => { s.setHeader('content-type', 'text/html; charset=utf-8'); s.end('<title>숲속과학관</title><body style="font:18px sans-serif;margin:32px"><h1>숲속과학관</h1><p>단체 관람은 화요일부터 금요일까지 받습니다.</p><input id="q">') })
await new Promise(ok => site.listen(0, '127.0.0.1', ok))
const app = await electron.launch({colorScheme: null, args: [...(process.platform === 'linux' ? ['--no-sandbox'] : []), 'app/main.cjs'],
  env: {...process.env, HOME: user, XDG_CONFIG_HOME: path.join(user, '.config'), SHELL: '/bin/bash', SCHOOL_AGENT_HOME: path.join(home, 'home'), SCHOOL_ENGINE_HOME: path.join(home, 'engine'), FAKE_COUNT: path.join(home, 'count'), SCHOOL_AGENT_HERMES: JSON.stringify([process.execPath, fileURLToPath(new URL('fake-acp.cjs', import.meta.url))])}})
app.process().stderr.on('data', b => process.env.LOUD && process.stderr.write(b))
const failed = [], check = async (name, fn) => { try { await fn(); console.log(`통과: ${name}`) } catch (e) { failed.push(name); console.log(`떨어짐: ${name} -> ${e.message.split('\n').slice(0, 8).join(' ')}`) } }
const until = async fn => { let last; for (let n = 0; n < 60; n++) { try { last = await fn(); if (last) return last } catch (e) { last = e } await new Promise(ok => setTimeout(ok, 100)) } throw last instanceof Error ? last : new Error('기다린 것이 나오지 않음') }
try {
  const page = await app.firstWindow(); page.setDefaultTimeout(5000)
  const wrong = []; page.on('pageerror', e => wrong.push(e.message))
  const size = (w, h) => app.evaluate(({BrowserWindow}, [w, h]) => { const win = BrowserWindow.getAllWindows()[0]; win.unmaximize(); win.setContentSize(w, h) }, [w, h])
  // 따로 둔 창(웹 화면, 터미널)은 앞 화면 그림에 안 찍히므로 화면째 찍는다
  const shot = async name => { if (process.env.SHOTS) { await page.waitForTimeout(700); const {execFileSync} = await import('node:child_process'); execFileSync('import', ['-window', 'root', path.join(process.env.SHOTS, name + '.png')]) } }
  // 앞에 놓인 창과 그 자리
  const views = () => app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].contentView.children.filter(v => v.getVisible() && v.getBounds().width > 1).map(v => ({url: v.webContents.getURL(), id: v.webContents.id, ...v.getBounds()})))
  const term = async () => (await views()).find(v => v.url.endsWith('term.html')), web = async () => (await views()).find(v => v.url.startsWith('http://127'))
  const inside = (id, js) => app.evaluate(({webContents}, [id, js]) => webContents.fromId(id).executeJavaScript(js, true), [id, js])
  const type = async (id, text) => { for (const c of text) await app.evaluate(({webContents}, [id, keyCode]) => ['keyDown', 'char', 'keyUp'].forEach(type => webContents.fromId(id).sendInputEvent({type, keyCode})), [id, c === '\n' ? 'Return' : c]) }
  const kit = name => page.click(`#kits button:text-is("${name}")`), open = async title => { if (await page.isHidden('#works')) await page.click('#top [data-side=history]'); await page.click(`#works button[data-id]:has-text("${title}")`) }
  await size(1366, 860); await page.waitForSelector('#works button')

  await open('체험학습'); await shot('1-닫힘')
  await check('문서가 없는 일에도 대화 위에 브라우저, 파일, 터미널이 늘 보인다', async () => { assert.deepEqual(await page.locator('#top #kits button:visible').allTextContents(), ['브라우저', '파일', '터미널']) })
  await check('파일을 누르면 대화 옆에 폴더가 열리고, 고른 파일을 이 대화에 넣는다', async () => {
    await kit('파일'); await page.click('#filespane button:has-text("+ 문서")'); await page.locator('#filespane [id^=filespane-]', {hasText: '문서'}).first().dblclick(); const row = page.locator('#filespane [id^=filespane-]', {hasText: '체험학습 준비물.txt'})
    await row.click(); await page.waitForSelector('#filespane header:has-text("체험학습 준비물")'); await shot('2-파일'); assert.equal(await page.isVisible('#input'), true)
    await page.click('#filespane button:text-is("이 대화에 넣기")'); await page.waitForSelector('#form :text("체험학습 준비물")')
  })
  await check('다른 대화로 옮겨도 옆 칸이 남는다', async () => { await open('과학실'); assert.equal(await page.isVisible('#filespane'), true) })
  await check('터미널은 대화 옆 제자리에 뜨고 명령을 받는다', async () => {
    await kit('터미널'); const v = await until(term), r = await page.locator('#termseat').boundingBox(); assert.ok(Math.abs(v.x - r.x) < 2 && Math.abs(v.width - r.width) < 2 && Math.abs(v.height - r.height) < 2, JSON.stringify([v, r]))
    await until(async () => /[#$]\s*$/m.test(await inside(v.id, ROWS)) && await inside(v.id, 'document.hasFocus()')); await type(v.id, 'expr 40 + 2\n'); await until(async () => /^42\s*$/m.test(await inside(v.id, ROWS))); await shot('3-터미널')
  })
  await check('터미널에서 F6을 누르면 입력칸으로 돌아온다', async () => {
    const v = await term(); await app.evaluate(({webContents}, id) => ['keyDown', 'keyUp'].forEach(type => webContents.fromId(id).sendInputEvent({type, keyCode: 'F6'})), v.id); await until(() => page.evaluate(() => document.activeElement?.id === 'input'))
    // 떠 있는 터미널의 단추를 다시 누르면 바로 들어가고, 나온 뒤에는 자리가 바뀌어도 초점을 가져가지 않는다
    const entered = () => app.evaluate(({webContents}, id) => webContents.fromId(id).isFocused(), v.id); assert.equal(await entered(), false)
    await kit('터미널'); await until(entered)
    await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].webContents.focus()); await size(1300, 860); await page.waitForTimeout(500); assert.equal(await entered(), false); await size(1366, 860)
  })
  await check('브라우저는 빈 주소 칸으로 시작하고, 적은 주소를 대화 옆에 연다', async () => {
    await kit('브라우저'); assert.equal(await term(), undefined); assert.equal(await page.isVisible('#webnone'), true); await shot('4-빈-브라우저')
    await page.fill('#webaddress', `http://127.0.0.1:${site.address().port}/`); await page.press('#webaddress', 'Enter'); const v = await until(web); await until(() => inside(v.id, 'document.hasFocus()')); await shot('5-브라우저')
    await app.evaluate(({webContents}, id) => ['keyDown', 'keyUp'].forEach(type => webContents.fromId(id).sendInputEvent({type, keyCode: 'F6'})), v.id); await until(() => page.evaluate(() => document.activeElement?.id === 'input'))
  })
  await check('새 탭은 이름이 있고 주소 칸에서 시작한다', async () => {
    await page.click('#webnew'); assert.equal(await page.locator('#webtabs [role=tab]').last().waitFor().then(() => page.locator('#webtabs [role=tab]').last().textContent()), '새 탭'); assert.deepEqual(await page.evaluate(() => [document.activeElement.id, document.activeElement.value]), ['webaddress', ''])
    await page.locator('#webtabs button:text-is("×")').last().click(); await until(web)
  })
  await check('주소를 대화에 적으면 입력칸에만 들어간다', async () => { await until(() => page.isEnabled('#webtell')); await page.click('#webtell'); assert.match(await page.inputValue('#input'), /127\.0\.0\.1/) })
  await check('업무포털 주소는 열지 않는다', async () => { await page.fill('#webaddress', 'https://goe.neis.go.kr/'); await page.press('#webaddress', 'Enter'); await page.waitForTimeout(500); assert.ok(await web()); console.log('  알림:', await page.textContent('#websaid')) })
  await check('새 일로 가도 옆 칸이 남고, 거기서 닫을 수 있다', async () => { await page.click('#new'); await page.waitForFunction(() => !document.querySelector('#messages').innerText.includes('정리해 두었습니다')); assert.equal(await page.isVisible('#webbox'), true) })
  await check('교사의 브라우저는 "웹 로그인 남겨 두기"를 켜도 AI와 로그인을 나누지 않는다', async () => {
    const shared = () => app.evaluate(({BrowserWindow, session}) => BrowserWindow.getAllWindows()[0].contentView.children.some(v => v.webContents.session === session.fromPartition('persist:web')))
    const address = `http://127.0.0.1:${site.address().port}/`; await page.click('#webclose'); assert.equal(await page.inputValue('#webaddress'), ''); await page.evaluate(() => agent.do('setPrefs', {weblogin: true})); await page.fill('#webaddress', address); await page.press('#webaddress', 'Enter'); await until(web); assert.equal(await shared(), false)
  })
  await check('전체 파일 화면에서 끌면 놓을 일이 표시된다', async () => {
    await page.evaluate(() => document.querySelector('#browse').click()); const row = page.locator('#filesroom [id^=filesroom-]', {hasText: '안전 점검.txt'}); if (!await row.count()) await page.locator('#filesroom [id^=filesroom-]', {hasText: '문서'}).first().dblclick(); await row.waitFor()
    const marked = await page.evaluate(() => { const data = new DataTransfer(), row = [...document.querySelectorAll('#filesroom [id^=filesroom-]')].find(e => e.textContent.includes('안전 점검.txt')), to = document.querySelector('#new') || document.querySelector('#works button[data-id]'); const go = (on, type) => on.dispatchEvent(new DragEvent(type, {bubbles: true, cancelable: true, dataTransfer: data})); go(row, 'dragstart'); go(to, 'dragover'); const n = document.querySelectorAll('.drop-here').length; go(row, 'dragend'); return n })
    assert.equal(marked, 1); await page.keyboard.press('Escape')
  })
  await check('옆 칸을 닫으면 대화만 남고 단추는 위에 있다', async () => { await page.click('#kits .shut'); assert.equal(await page.isVisible('#document'), false); assert.equal(await page.locator('#kits [data-kit][aria-pressed=true]').count(), 0); assert.equal((await views()).length, 0); assert.equal(await page.isVisible('#top #kits'), true) })
  await check('다시 열면 터미널에 하던 것이 남아 있다', async () => { await kit('터미널'); const v = await until(term); assert.match(await inside(v.id, ROWS), /^42\s*$/m) })
  await check('일하던 대화에 첫 문서가 나오면 옆 칸보다 문서를 먼저 보인다', async () => {
    await open('과학실'); const made = {...JSON.parse(fs.readFileSync(path.join(home, 'home/works/00000002/work.json'))), documents: [{name: '점검표.txt', versions: [{n: 1, file: '점검표.txt/1.txt', hash: 'a', at: at(3), ai: true, reviewed: true}]}]}
    assert.equal(await page.isVisible('#termbox'), true); await app.evaluate(({BrowserWindow}, made) => BrowserWindow.getAllWindows()[0].webContents.send('change', made), made); await until(async () => !await page.isVisible('#termbox')); assert.equal(await page.getAttribute('#tabs [role=tab]', 'aria-selected'), 'true')
  })
  await check('좁은 창에서도 세 단추가 보이고 넘치지 않는다', async () => { await size(900, 640); await page.waitForTimeout(500); await shot('6-좁은-창'); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true); assert.equal(await page.isVisible('#kits'), true) })
  await check('화면에 오류가 없다', async () => assert.deepEqual(wrong, []))
} catch (e) { failed.push(e.message); console.log(e) } finally { await app.close(); site.close(); fs.rmSync(home, {recursive: true, force: true}) }
assert.deepEqual(failed, [])
