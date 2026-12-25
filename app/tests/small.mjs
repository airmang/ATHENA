// 작은 화면에서 앱 창을 띄워 가려지거나 밀려난 것이 없는지 본다. 가짜 헤르메스를 쓰므로 AI 사용량은 들지 않는다.
// 창을 띄우므로 npm test에는 넣지 않는다: node app/tests/small.mjs [그림을 남길 폴더]
import {_electron as electron} from 'playwright'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

const fake = fileURLToPath(new URL('fake-acp.cjs', import.meta.url)), out = process.argv[2]
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'small-')), engine = path.join(home, 'engine')
const put = (name, value) => { fs.mkdirSync(path.dirname(path.join(home, name)), {recursive: true}); fs.writeFileSync(path.join(home, name), typeof value === 'string' ? value : JSON.stringify(value)) }
put('engine/config.yaml', 'plugins:\n  enabled: [school-guard]\nmodel: {}\n')
put('engine/auth.json', {credential_pool: {'openai-codex': [{id: 'fake'}]}})
put('home/설정.json', {share: false, told: true}) // 사용 기록을 보내지 않는다
for (let n = 1; n <= 6; n++) {
  const id = `0000000${n}`, at = new Date(Date.now() - n * 6e4).toISOString()
  put(`home/works/${id}/work.json`, {id, session: null, ai: 'chatgpt', project: n > 3 ? '체험학습' : '', link: 'acp', protect: true, desk: {files: {}, sources: {}}, sent: 0, state: n === 6 ? 'failed' : 'done', status: '', messages: [{who: 'teacher', text: `${n}번째 일`, at}], documents: [], created: at, updated: at, title: `${n}번째 일`})
}
// 문서가 있는 일. 대화가 길어 맨 아래로 굴려 볼 수 있다
const tool = '<!doctype html><title>표</title><p>시험용 도구</p>', made = new Date().toISOString()
put('home/works/00000009/판/표.html/1.html', tool); put('home/works/00000009/결과/표.html', tool)
put('home/works/00000009/work.json', {id: '00000009', session: null, ai: 'chatgpt', project: '', link: 'acp', protect: true, desk: {files: {}, sources: {}}, sent: 0, state: 'done', status: '', messages: [{who: 'teacher', text: '표 만들어 줘', at: made}, {who: 'agent', text: Array(40).fill('한 줄입니다.').join('\n\n'), at: made}], documents: [{name: '표.html', versions: [{n: 1, file: '표.html/1.html', hash: createHash('sha256').update(tool).digest('hex'), at: made, note: '아테나가 만듦', about: '', uses: []}]}], created: made, updated: made, title: '문서 있는 일'})
const app = await electron.launch({args: [...(process.platform === 'linux' ? ['--no-sandbox'] : []), 'app/main.cjs'],
  env: {...process.env, SCHOOL_AGENT_HOME: path.join(home, 'home'), SCHOOL_ENGINE_HOME: engine, FAKE_COUNT: path.join(home, 'count'), SCHOOL_AGENT_HERMES: JSON.stringify([process.execPath, fake])}})
const failed = [], running = app.process()
try {
  const page = await app.firstWindow(); page.setDefaultTimeout(15_000)
  await page.waitForSelector('#works button')
  const look = () => page.evaluate(() => {
    const box = at => { const r = document.querySelector(at).getBoundingClientRect(); return {top: r.top, bottom: r.bottom, left: r.left, right: r.right, high: r.height} }
    const list = box('#works'), history = box('#history'), foot = box('#prefs'), talk = document.getElementById('talk'), tool = box('#toolseat')
    const top = Math.max(list.top, history.top) - 1, end = Math.min(list.bottom, history.bottom) + 1 // 안쪽 목록과 바깥 목록에 잘리지 않은 것만 센다
    return {high: innerHeight, foot, tool, menu: box('#menu'), form: box('#form .say'), notice: box('#notice'), side: box('#side'), seen: [...document.querySelectorAll('#works button[data-id]')].filter(b => { const r = b.getBoundingClientRect(); return r.top >= top && r.bottom <= end }).length, left: talk.scrollHeight - talk.scrollTop - talk.clientHeight, rolls: talk.scrollHeight > talk.clientHeight + 100}
  })
  const tell = async on => { await page.evaluate(name => dispatchEvent(new Event(name)), on ? 'offline' : 'online'); await page.waitForSelector('#notice', {state: on ? 'visible' : 'hidden'}); await page.waitForTimeout(300) }
  const open = async title => { await page.locator('#works button', {hasText: title}).click(); await page.waitForFunction(title => document.getElementById('title').textContent === title, title); await page.waitForTimeout(500) }
  // 1366x768과 1920x1080의 150%에서 작업 표시줄과 창 제목을 뺀 크기, 앱의 가장 낮은 창, 처음 켰을 때의 창
  for (const [w, h] of [[1280, 640], [1280, 560], [1360, 840], [1366, 690]]) {
    await app.evaluate(({BrowserWindow}, [w, h]) => { const win = BrowserWindow.getAllWindows()[0]; win.unmaximize(); win.setContentSize(w, h) }, [w, h])
    await page.reload(); await page.waitForSelector('#works button')
    const check = (name, f) => { try { f() } catch (error) { failed.push(name); console.log(`떨어짐 ${w}x${h} ${name}: ${error.message.split('\n')[0]}`) } }
    const shot = async name => { if (out) { fs.mkdirSync(out, {recursive: true}); await page.screenshot({path: path.join(out, `${w}x${h}-${name}.png`)}) } }
    const settled = now => check('설정이 메뉴 줄 아래에 늘 보인다', () => assert.ok(now.foot.high > 0 && now.foot.bottom <= now.high, `${now.foot.bottom} > ${now.high}`))
    const clear = (now, where) => check(`알림이 입력칸을 가리지 않고 화면 안에 있다(${where})`, () => { assert.ok(now.notice.bottom <= now.form.top, `알림 아래 ${now.notice.bottom}, 입력칸 위 ${now.form.top}`); assert.ok(now.notice.high > 0 && now.notice.top >= 0 && now.notice.left >= now.side.right && now.notice.right <= w) })

    await open('1번째 일'); let now = await look()
    if (h > 600) check('지난 일이 셋은 보인다', () => assert.ok(now.seen >= 3, `${now.seen}개만 보임`)) // 가장 낮은 창에서는 굴려서 본다
    settled(now); await tell(true); clear(await look(), '대화'); await shot('대화'); await tell(false)

    // 목록을 접으면 캐릭터가 위 줄로 온다. 윈도의 창 단추 자리(138px)를 빼도 옆 단추를 가리지 않는다
    await page.click('#top [data-side=history]'); await page.evaluate(() => { document.getElementById('top').style.paddingRight = '158px' })
    const crowd = await page.evaluate(() => { const top = document.getElementById('top'), rows = [...top.children].filter(e => e.checkVisibility()).map(e => e.getBoundingClientRect()).sort((a, b) => a.left - b.left); return [top.scrollWidth <= top.clientWidth, rows.some((r, n) => n && r.left < rows[n - 1].right - 1), Boolean(top.querySelector('#athena'))] })
    check('목록을 접으면 캐릭터가 위 줄에 오고 옆 단추와 겹치지 않는다', () => assert.deepEqual(crowd, [true, false, true])); await shot('접음')
    await page.evaluate(() => { document.getElementById('top').style.paddingRight = '' }); await page.click('#rail [data-side=privacy]'); await page.click('#rail [data-side=privacy]')
    const shutAgain = await page.isHidden('#side'); check('접어 둔 채 보호를 열었다 닫으면 다시 접힌다', () => assert.equal(shutAgain, true)); await page.click('#top [data-side=history]')
    await page.click('#seekall'); const row = page.locator('#works button[data-id]').first(), was = (await row.boundingBox()).y; await page.evaluate(() => document.activeElement.blur()); const now2 = (await row.boundingBox()).y
    check('찾기를 열고 닫아도 목록이 움직이지 않는다', () => assert.equal(now2, was))
    await page.click('#foldmenu')
    now = await look(); check('학교 업무를 펴면 끝까지 보인다', () => assert.ok(now.menu.high > 0 && now.menu.top >= 0 && now.menu.bottom <= now.high, `${now.menu.top}~${now.menu.bottom}`)); await shot('펼침'); await page.keyboard.press('Escape')

    await page.evaluate(() => { document.getElementById('history').scrollTop = 0 }); await open('문서 있는 일')
    await page.evaluate(() => { const talk = document.getElementById('talk'); talk.scrollTop = talk.scrollHeight }); await page.waitForTimeout(300)
    await tell(true); now = await look(); clear(now, '문서'); await shot('문서')
    check('알림이 떠도 대화의 맨 아래에 머문다', () => { assert.ok(now.rolls, '대화가 짧아 굴릴 것이 없음'); assert.ok(now.left < 40, `${now.left}px 떨어짐`) }); await tell(false)
    const quick = await page.evaluate(() => [document.getElementById('side').checkVisibility(), document.getElementById('new').checkVisibility()]); check('문서를 열어 목록이 접혀도 새 일을 시작할 단추가 보인다', () => assert.deepEqual(quick, [false, true]))
    if (quick[1]) {
      await app.evaluate(({BrowserWindow}, h) => BrowserWindow.getAllWindows()[0].setContentSize(900, h), h); await page.waitForTimeout(300)
      const tight = await page.evaluate(() => { const top = document.getElementById('top'); return [document.getElementById('new').checkVisibility(), top.scrollWidth <= top.clientWidth, innerWidth] }); await shot('좁은 문서'); check('가장 좁은 창에서도 위 줄이 넘치지 않는다', () => assert.deepEqual(tight, [true, true, 900]))
      await app.evaluate(({BrowserWindow}, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [w, h]); await page.waitForTimeout(300)
      await page.click('#new'); await page.waitForTimeout(300); const at = await page.evaluate(() => [document.getElementById('new').getAttribute('aria-current'), document.getElementById('new').checkVisibility()]); check('그 단추로 새 일이 열린다', () => assert.deepEqual(at, ['true', true])); await open('문서 있는 일')
    }

    if (await page.isHidden('#addpage')) await page.click('#top [data-side=history]')
    await page.click('#addpage'); await page.click('#pagepick [data-at="00000009/표.html"]'); await page.waitForSelector('#pageview:not([hidden]) #toolbox:not([hidden])'); await page.waitForTimeout(500)
    await tell(true); now = await look(); clear(now, '내 페이지'); await shot('내 페이지')
    check('알림이 도구 창 밑에 깔리지 않는다', () => assert.ok(now.tool.high > 0 && now.tool.bottom <= now.notice.top, `도구 아래 ${now.tool.bottom}, 알림 위 ${now.notice.top}`)); await tell(false)

    // 메뉴 화면을 열어도 왼쪽 목록이 남아 다른 메뉴나 일로 바로 간다
    const shows = () => page.evaluate(() => { const box = document.getElementById('notice'), r = box.getBoundingClientRect(); return r.height > 0 && box.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) })
    const there = () => page.evaluate(() => ({room: document.querySelector('.room[open]')?.id || '', here: [...document.querySelectorAll('#menu [aria-current=true], #rail > [aria-current=true]:not(#foldmenu), #history [aria-current=true]')].map(b => b.id || b.textContent), over: (([a, b]) => a.right > b.left + 1)([document.getElementById('side'), document.querySelector('.room[open]') || document.getElementById('work')].map(e => e.getBoundingClientRect())), wide: (document.querySelector('.room[open]') || document.body).scrollWidth > (document.querySelector('.room[open]') || document.body).clientWidth + 1}))
    const reach = async (id, room) => { if (id !== '#prefs') await page.click('#foldmenu'); await page.click(id, {timeout: 3000}).catch(() => {}); await page.waitForTimeout(400); const at = await there(); check(`목록에서 바로 간다(${id})`, () => assert.deepEqual(at, {room, here: [id.slice(1)], over: false, wide: false})) }
    for (const [id, room] of [['#agents', 'agentroom'], ['#term', 'duties'], ['#later', 'timed'], ['#clock', 'timetable'], ['#year', 'calendar'], ['#made', 'docs'], ['#mine', 'docs'], ['#shelf', 'forms'], ['#names', 'roster'], ['#learned', 'memory'], ['#prefs', 'settings']]) { await reach(id, room); if (['#term', '#clock'].includes(id)) await shot(room) }
    await page.locator('#works button[data-id]', {hasText: '1번째 일'}).click({timeout: 3000}).catch(() => {}); await page.waitForTimeout(400); let at = await there()
    check('메뉴 화면에서 지난 일로 바로 간다', () => assert.equal(at.room, '')); check('지난 일이 열렸다', () => assert.match(at.here.join(), /^1번째 일/))
    await page.click('#foldmenu'); await page.click('#made', {timeout: 3000}).catch(() => {}); await page.click('#new', {timeout: 3000}).catch(() => {}); at = await there(); check('메뉴 화면에서 새 일을 연다', () => assert.deepEqual([at.room, at.here], ['', ['new']]))
    await page.keyboard.press('Escape'); await page.waitForTimeout(200)

    if (h === 690) { // 답을 쓰는 동안. 지난 답은 그대로 두고 쓰는 답만 자라며, 다른 일에는 그 일의 상태가 보이지 않는다
      const ask = async text => { await page.fill('#input', text); await page.click('#send'); await page.waitForSelector('#messages .live') }
      await page.click('#new'); if (await page.isChecked('#protect')) await page.evaluate(() => document.getElementById('protect').click())
      await ask('천천히 하나'); await page.waitForFunction(() => !document.querySelector('.live') && document.querySelector('#messages .agent')); const title = await page.textContent('#title')
      await ask('천천히 둘'); await page.evaluate(() => { window.past = document.querySelector('#messages .message.agent') })
      const first = await page.textContent('#messages .live'); await page.waitForTimeout(1000); const more = await page.textContent('#messages .live'); await shot('답 쓰는 중')
      check('쓰는 답이 자란다', () => assert.ok(more.length > first.length, `${first} → ${more}`))
      const stays = await page.evaluate(() => window.past.isConnected); check('지난 답은 다시 그리지 않는다', () => assert.ok(stays)); const top = await page.textContent('#doing')
      await page.click('#new'); await page.waitForTimeout(300); const other = await page.evaluate(() => [document.getElementById('doing').textContent, document.getElementById('athena').classList.contains('on'), Boolean(document.querySelector('.live'))]); await shot('다른 일이 하는 중')
      check('다른 일의 상태는 맨 위에 보이지 않는다', () => { assert.notEqual(top, other[0]); assert.deepEqual(other, ['다른 일 1개 하는 중', false, false]) })
      await open(title); await page.waitForSelector('#messages .live', {state: 'detached', timeout: 9000}); const said = await page.locator('#messages .message.agent', {hasText: '30번째 말'}).count(); check('다 쓴 답은 말마다 하나씩만 남는다', () => assert.equal(said, 2))

      // 확인은 파일 이름 옆에서 연다. 다른 일을 보고 돌아오면 살핀 자료가 그대로 있다.
      const paper = path.join(home, '알림.txt'); fs.writeFileSync(paper, '알림장. 3학년 1반 김하늘 학생의 보호자 연락처는 010-1234-5678입니다.\n')
      await app.evaluate(({dialog}, file) => { dialog.showOpenDialog = async () => ({canceled: false, filePaths: [file]}) }, paper)
      const look = async () => { await page.click('#files button:has-text("확인")', {timeout: 60_000}); await page.waitForSelector('.check.own:not([aria-busy])') }
      await page.click('#new'); await page.click('#attach'); await page.waitForSelector('#files button'); await page.fill('#input', '알림장을 써 줘'); await look()
      await open(title); const hidden = await page.isHidden('.check.own')
      check('다른 일로 가면 확인 창이 비킨다', () => assert.ok(hidden))
      await page.fill('#input', '천천히 셋. 도구 오래'); await page.click('#send'); await page.waitForFunction(() => /웹에서 찾는 중/.test(document.getElementById('messages').innerText)); await page.fill('#input', '표도 넣어 줘'); await page.click('#send'); await page.waitForSelector('#messages .teacher:has-text("일하는 중에 덧붙인 말")'); await shot('끼워 넣은 말')
      const still = await page.evaluate(() => [document.querySelectorAll('.queued').length, document.getElementById('status').hidden]); check('일하는 중에 말을 끼워 넣는다', () => assert.deepEqual(still, [0, false]))
      await shot('다른 일에 열린 자료 확인')
      await page.click('#new'); await page.waitForSelector('.check.own .go:enabled'); await shot('확인 창'); const seen = await page.evaluate(() => { const box = document.querySelector('.check.own'), r = box.getBoundingClientRect(), text = box.querySelector('.seen').textContent; return {text, top: box.contains(document.elementFromPoint(r.x + r.width / 2, r.y + 60))} })
      check('돌아오면 가린 글이 그대로 있다', () => { assert.ok(seen.top); assert.match(seen.text, /\[학생1\]/); assert.doesNotMatch(seen.text, /김하늘|1234/) })
      await page.click('.check.own .go'); const back = await page.evaluate(() => [document.querySelectorAll('.check.own').length, document.getElementById('input').value, document.querySelectorAll('#files button[aria-label]').length, document.getElementById('send').disabled]); check('닫으면 쓴 글과 자료가 남는다', () => assert.deepEqual(back, [0, '알림장을 써 줘', 1, false]))
      // 확인 창에서 가리라고 한 말은 쓰던 글을 따라다닌다. 보호를 껐다 켜거나 다른 일에 다녀와도 이어 가린다
      check('따로 가릴 말이 살핀 자료에 보인다', () => assert.match(seen.text, /알림장/))
      await look(); await page.fill('.check.own form input', '알림장'); await page.click('.check.own form button'); await page.waitForFunction(() => !document.querySelector('.check.own .seen').textContent.includes('알림장') && document.querySelector('.check.own .go:enabled'), null, {timeout: 60_000})
      await page.waitForTimeout(1500); const at = fs.readdirSync(home, {recursive: true}).find(f => f.endsWith('쓰던 글.json')), drafts = JSON.parse(fs.readFileSync(path.join(home, at), 'utf8')); check('창을 닫지 않았어도 가리라고 한 말을 적어 둔다', () => assert.deepEqual(drafts.find(([seat]) => seat === null)?.[1].hide, ['알림장']))
      await page.click('.check.own .go')
      for (let n = 0; n < 2; n++) { await page.evaluate(() => document.getElementById('protect').click()); await page.waitForTimeout(200) }
      await open(title); await page.click('#new'); await look(); const again = await page.textContent('.check.own .seen'); check('가리라고 한 말은 쓰던 글을 따라다닌다', () => assert.doesNotMatch(again, /알림장/)); await page.click('.check.own .go')
      await page.click('#files button[aria-label]'); await page.fill('#input', '')
    }

    if (h === 690) { // 메뉴를 오가는 일은 창 크기와 상관없어 한 번만 본다
      const go = async at => { if (await page.locator(`#menu > ${at}`).count()) await page.click('#foldmenu'); await page.click(at); await page.waitForTimeout(400) }
      for (const [id, field] of [['#term', '#duty'], ['#later', '#tdo']]) { await go(id); await page.fill(field, '쓰다 만 글'); await go('#made'); await go(id); await go(id); const left = await page.inputValue(field); check(`메뉴를 오가도 쓰던 글이 남는다(${id})`, () => assert.equal(left, '쓰다 만 글')); await page.fill(field, '') }
      await go('.room[open] .back'); await tell(true); await go('#term'); await go('.room[open] .back'); let kept = await shows(); check('메뉴에 다녀와도 떠 있던 알림이 남는다', () => assert.ok(kept)); await tell(false)
      await go('#term'); await tell(true); await page.locator('#works button[data-id]', {hasText: '1번째 일'}).click(); await page.waitForTimeout(400); kept = await page.isVisible('#notice'); check('메뉴에서 난 알림은 그 메뉴와 함께 닫힌다', () => assert.ok(!kept)); await page.evaluate(() => dispatchEvent(new Event('online')))
      await page.fill('#find', '만든 문서'); await page.locator('#works button', {hasText: '만든 문서'}).first().click(); await page.waitForTimeout(400); await go('.room[open] .back'); const focus = await page.evaluate(() => document.activeElement.id); check('찾아서 연 메뉴를 닫으면 찾기 칸으로 돌아간다', () => assert.equal(focus, 'find')); await page.fill('#find', '')
      // 만든 문서를 연 채 그 일을 지운다. 묻는 창은 앱이 띄우므로 대신 답한다
      await app.evaluate(({dialog, Menu}) => { dialog.showMessageBoxSync = () => 1; Menu.prototype.popup = function () { this.items.find(i => i.label.includes('지우기')).click() } })
      await go('#made'); assert.equal(await page.locator('#docs .list button', {hasText: '표'}).count(), 1)
      await page.locator('#works button[data-id]', {hasText: '문서 있는 일'}).click({button: 'right'}); await page.waitForTimeout(1200)
      const rows = await page.evaluate(() => [document.querySelectorAll('#works [data-id="00000009"]').length, [...document.querySelectorAll('#docs .list button')].filter(b => b.textContent.includes('문서 있는 일')).length])
      check('지운 일의 문서는 만든 문서에서도 빠진다', () => assert.deepEqual(rows, [0, 0])); await go('.room[open] .back')
    }

    // 알림이 뜬 뒤에 화면이 바뀌어도 가려지거나 입력칸을 덮지 않는다
    await tell(true); await page.click('#addpage'); await page.waitForSelector('#pagepick[open]'); let seen = await shows(); check('메뉴 화면을 열어도 떠 있던 알림이 보인다', () => assert.ok(seen)); await page.click('#pagepick .back'); await tell(false)
    await page.click('#prefs'); await page.locator('#settings button', {hasText: '다른 AI 연결하기'}).click(); await page.waitForSelector('body.joining'); await tell(true)
    seen = await shows(); check('AI 연결 화면에서 알림이 보인다', () => assert.ok(seen))
    await page.evaluate(() => document.getElementById('logo').click()); await page.waitForSelector('body:not(.joining)'); await page.waitForTimeout(300) // 설정을 거치지 않고 바로 대화로 간다
    clear(await look(), 'AI 연결을 마친 뒤'); await shot('연결 뒤'); await tell(false)
    await page.evaluate(() => localStorage.clear())
  }
} finally {
  await Promise.race([app.close(), new Promise(done => setTimeout(done, 8000))]); running.kill()
  fs.rmSync(home, {recursive: true, force: true, maxRetries: 5})
}
console.log(failed.length ? `${failed.length}개 떨어짐` : '모두 통과'); process.exit(failed.length ? 1 : 0)
