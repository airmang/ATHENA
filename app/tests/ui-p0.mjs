// P0 UI·접근성·레이아웃 회귀 시험. 창을 띄우므로 독립 실행한다: node app/tests/ui-p0.mjs
import {_electron as electron} from 'playwright'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'

const fake = fileURLToPath(new URL('fake-acp.cjs', import.meta.url))
const engineDir = fileURLToPath(new URL('../engine', import.meta.url))
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-p0-')), engine = path.join(home, 'engine')
const put = (name, value) => { fs.mkdirSync(path.dirname(path.join(home, name)), {recursive: true}); fs.writeFileSync(path.join(home, name), typeof value === 'string' ? value : JSON.stringify(value)) }

put('engine/config.yaml', 'plugins:\n  enabled: [school-guard]\nmodel: {}\n')
put('engine/auth.json', {credential_pool: {'openai-codex': [{id: 'fake'}]}})
put('home/설정.json', {share: false, told: true})

const now = new Date().toISOString()
const docHtml = '<!doctype html><title>문서</title><p>본문</p>'
put('home/works/main/work.json', {
  id: 'main', session: null, ai: 'chatgpt', project: '', link: 'acp', protect: true,
  desk: {files: {}, sources: {}}, sent: 0, state: 'done', status: '',
  messages: [{who: 'teacher', text: '간식비 영수증 기준 알려 줘', at: now}, {who: 'agent', text: '간식비는 1인당 5천원 기준입니다.', at: now}],
  documents: [], created: now, updated: now, title: '메인 대화'
})
put('home/works/00000009/판/계획서.html/1.html', docHtml)
put('home/works/00000009/결과/계획서.html', docHtml)
put('home/works/00000009/work.json', {
  id: '00000009', session: null, ai: 'chatgpt', project: '체험학습', link: 'acp', protect: true,
  desk: {files: {}, sources: {}}, sent: 0, state: 'done', status: '',
  messages: [
    {who: 'teacher', text: '계획서 만들어 줘', at: now},
    {who: 'agent', text: '만들었습니다.', at: now, asks: [{ask: '버스 대수를 3대로 할까요?', why: '인원 기준', choices: [{label: '3대로 유지', say: '3대로 유지해 줘'}]}]}
  ],
  documents: [{name: '계획서.html', versions: [{n: 1, file: '계획서.html/1.html', hash: createHash('sha256').update(docHtml).digest('hex'), at: now, note: '초안'}]}],
  created: now, updated: now, title: '현장체험학습 계획서'
})
// 합성 세특 엑셀 파일 (근거 원문과 세특 초안 2명)
const setukV1 = path.join(home, 'home/works/00000010/판/세특초안.xlsx/1.xlsx')
const setukRes = path.join(home, 'home/works/00000010/결과/세특초안.xlsx')
fs.mkdirSync(path.dirname(setukV1), {recursive: true})
fs.mkdirSync(path.dirname(setukRes), {recursive: true})
execFileSync('uv', ['run', '--directory', engineDir, 'python', '-c', `
import openpyxl, sys
wb = openpyxl.Workbook()
ws = wb.active
ws.append(["2학년 정보 세특 초안"])
ws.append([])
ws.append(["학번", "이름", "세특", "근거 수준", "근거", "검토할 점"])
ws.append(["20301", "김가온", "탐구 활동에서 정렬 알고리즘의 비교 횟수를 직접 계측하고 표로 정리하여 발표함.", "충분", "10/14 알고리즘 실습지: 버블·병합 정렬 비교 횟수 측정 표 작성 및 모둠 발표", ""])
ws.append(["20302", "이나래", "데이터 시각화 프로젝트에서 학급 설문 응답을 파이썬으로 정제해 막대그래프를 구성함.", "보통", "11/02 프로젝트 산출물: 결측치 제거 코드와 그래프 슬라이드 제출", "기여도 구체화 권장"])
wb.save(sys.argv[1])
`, setukV1], {stdio: 'pipe'})
fs.copyFileSync(setukV1, setukRes)
put('home/works/00000010/work.json', {
  id: '00000010', session: null, ai: 'chatgpt', project: '세특', link: 'acp', protect: true,
  desk: {files: {}, sources: {}}, sent: 0, state: 'done', status: '',
  messages: [{who: 'teacher', text: '세특 초안 만들어 줘', at: now}, {who: 'agent', text: '세특 초안을 정리했습니다.', at: now}],
  documents: [{name: '세특초안.xlsx', versions: [{n: 1, file: '세특초안.xlsx/1.xlsx', hash: createHash('sha256').update(fs.readFileSync(setukV1)).digest('hex'), at: now, note: '초안', setuk: true}]}],
  created: now, updated: now, title: '2학년 정보 세특 초안'
})
put('home/works/00000011/판/안내.html/1.html', docHtml)
put('home/works/00000011/결과/안내.html', docHtml)
put('home/works/00000011/work.json', {
  id: '00000011', session: null, ai: 'chatgpt', project: '체험학습', link: 'acp', protect: true,
  desk: {files: {}, sources: {}}, sent: 1, state: 'failed', status: '',
  fail: {kind: 'network', short: '연결 끊김', again: '다시 하기', ai: 'chatgpt'},
  messages: [
    {who: 'teacher', text: '안내문 고쳐 줘', sent: 1, sensitive: true, at: now},
    {who: 'agent', text: '초안입니다.', at: now, asks: [{ask: '시간을 바꿀까요?', why: '확인', choices: [{label: '바꾸기', say: '바꿔 줘'}]}]},
    {who: 'app', text: '연결이 끊겨 멈췄습니다.', fail: {kind: 'network', short: '연결 끊김', again: '다시 하기', ai: 'chatgpt'}, at: now}
  ],
  documents: [{name: '안내.html', versions: [{n: 1, file: '안내.html/1.html', hash: createHash('sha256').update(docHtml).digest('hex'), at: now, note: '초안'}]}],
  created: now, updated: now, title: '실패·민감 경고 테스트'
})

const app = await electron.launch({
  colorScheme: null, // 앱이 정한 밝기를 Playwright의 흉내가 덮지 않게 한다
  args: [...(process.platform === 'linux' ? ['--no-sandbox'] : []), 'app/main.cjs'],
  env: {...process.env, SCHOOL_AGENT_HOME: path.join(home, 'home'), SCHOOL_ENGINE_HOME: engine, FAKE_COUNT: path.join(home, 'count'), SCHOOL_AGENT_HERMES: JSON.stringify([process.execPath, fake])}
})
const failed = [], running = app.process()
const check = (name, fn) => { try { fn(); console.log(`통과: ${name}`) } catch (e) { failed.push(name); console.log(`떨어짐: ${name} -> ${e.message.split('\n')[0]}`) } }

try {
  const page = await app.firstWindow()
  page.setDefaultTimeout(15_000)
  await app.evaluate(({BrowserWindow}) => { const w = BrowserWindow.getAllWindows()[0]; w.unmaximize(); w.setContentSize(1366, 720) })
  await page.waitForSelector('#works button')

  // 1. 대화·문서 경계 드래그(#work > .grip)가 #talk 폭을 실제로 조절해야 한다
  // 두 줄인 일(정할 것 N개)이 있고 목록이 길어 자리가 모자라도, 줄을 눌러 겹치지 않고 굴려 본다
  const spill = await page.evaluate(() => { const box = document.getElementById('works'); box.style.height = '60px'; box.style.flex = 'none'; const over = [...document.querySelectorAll('#works button:has(small)')].map(b => b.scrollHeight - b.clientHeight); box.removeAttribute('style'); return over })
  check('목록의 두 줄인 일이 다음 줄과 겹치지 않는다', () => assert.ok(spill.length > 0 && spill.every(n => n <= 1), `넘친 높이: ${spill}`))
  await page.locator('#works button', {hasText: '현장체험학습 계획서'}).click()
  await page.waitForSelector('body.result')
  const grip = page.locator('#work > .grip')
  await grip.focus()
  const beforeTalk = await page.evaluate(() => ({w: Math.round(document.getElementById('talk').getBoundingClientRect().width), ariaNow: document.querySelector('#work > .grip').getAttribute('aria-valuenow')}))
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  const afterTalk = await page.evaluate(() => ({w: Math.round(document.getElementById('talk').getBoundingClientRect().width), ariaNow: document.querySelector('#work > .grip').getAttribute('aria-valuenow')}))
  check('1. #work > .grip가 숨겨진 #pageview가 아니라 #talk 폭을 조절한다', () => {
    assert.ok(Number(beforeTalk.ariaNow) > 100, `초기 aria-valuenow가 0임: ${beforeTalk.ariaNow}`)
    assert.ok(afterTalk.w > beforeTalk.w + 10, `폭이 늘지 않음: ${beforeTalk.w} -> ${afterTalk.w}`)
  })

  // 1b. 앱을 켠 직후처럼 한 번 검산하지 못해도 스스로 다시 해 본다. 자료 폴더를 뒤늦게 만들어 첫 번째만 실패하게 한다
  if (await page.isHidden('#side')) await page.click('#top [data-side=history]')
  await page.locator('#works button', {hasText: '2학년 정보 세특 초안'}).click()
  await page.waitForFunction(() => document.getElementById('checked').textContent === '검산 못 함')
  fs.mkdirSync(path.join(home, 'home/works/00000010/자료'))
  const rechecked = await page.waitForFunction(() => document.getElementById('checked').textContent.startsWith('검산함'), null, {timeout: 15_000}).then(() => true, () => false)
  check('1b. 검산하지 못하면 스스로 한 번 다시 한다', () => assert.ok(rechecked))

  // 1c. 캐릭터 그림이 없을 때 일하는 표시가 빈 네모가 아니다
  const badge = await page.evaluate(() => {
    const face = document.getElementById('athena'), look = face.querySelector('.look'), was = [face.className, look.hidden]
    face.classList.add('on'); look.hidden = true
    const mark = face.querySelector('svg'), wide = mark?.getBoundingClientRect().width || 0
    look.hidden = false; const covered = mark?.getBoundingClientRect().width || 0
    face.className = was[0]; look.hidden = was[1]; return {wide, covered}
  })
  check('1c. 캐릭터 그림이 없으면 로고가 대신 보이고, 있으면 그림만 보인다', () => { assert.ok(badge.wide > 10); assert.equal(badge.covered, 0) })

  // 1d. 왼쪽 내 페이지의 줄은 다른 줄과 같이 안쪽으로 들여 쓰고, 빠진 수업의 "빠짐"에는 줄을 긋지 않는다
  const looks = await page.evaluate(() => {
    const row = document.createElement('button'), table = document.createElement('table')
    document.getElementById('mypages').append(row); const pad = parseFloat(getComputedStyle(row).paddingLeft); row.remove()
    table.innerHTML = '<tr><td class="gone">정보<small>2-3</small><small>빠짐</small></td></tr>'
    const struck = ['board', 'timetable'].map(id => { const box = document.getElementById(id); box.append(table); const last = getComputedStyle(table.querySelector('small + small')); const out = last.display; table.remove(); return out })
    return {pad, struck}
  })
  check('1d. 내 페이지 줄은 들여 쓰고 "빠짐"은 취소선에서 뺀다', () => { assert.ok(looks.pad >= 8, `padding ${looks.pad}`); assert.deepEqual(looks.struck, ['inline-block', 'inline-block']) }) // 취소선은 inline-block 안으로 이어지지 않는다

  // 2. 메뉴/설정(.room) 및 설정->AI 연결(body.joining) 시 상단 상태줄(#top)이 유지돼야 한다
  if (await page.isHidden('#side')) await page.click('#top [data-side=history]')
  await page.click('#prefs')
  await page.waitForSelector('#settings[open]')
  const topInRoom = await page.evaluate(() => {
    const t = document.getElementById('top'), s = getComputedStyle(t), r = t.getBoundingClientRect()
    const room = document.getElementById('settings').getBoundingClientRect()
    return {vis: s.visibility, topBottom: Math.round(r.bottom), roomTop: Math.round(room.top)}
  })
  check('2a. 설정(.room) 열림 중 상단 상태줄(#top)이 가려지지 않는다', () => {
    assert.equal(topInRoom.vis, 'visible', `#top visibility=${topInRoom.vis}`)
    assert.ok(topInRoom.roomTop >= topInRoom.topBottom - 2, `.room(${topInRoom.roomTop})이 #top(${topInRoom.topBottom})을 덮음`)
  })
  await page.locator('#settings button', {hasText: '다른 AI 연결하기'}).click()
  await page.waitForSelector('body.joining')
  const topInJoin = await page.evaluate(() => getComputedStyle(document.getElementById('top')).visibility)
  check('2b. 설정에서 AI 연결 진입 시 #top이 투명 소실되지 않는다', () => {
    assert.equal(topInJoin, 'visible', `joining #top visibility=${topInJoin}`)
  })
  await page.evaluate(() => document.getElementById('logo').click())
  await page.waitForSelector('body:not(.joining)')

  // 3. 개인정보 밑줄(#under) overflow-wrap이 #input과 일치해야 한다
  const spaced = await page.evaluate(() => ['input', 'under'].map(id => getComputedStyle(document.getElementById(id)).letterSpacing))
  check('3a. #under와 #input의 글자 사이가 같아 밑줄이 밀리지 않는다', () => assert.equal(spaced[1], spaced[0]))
  const wraps = await page.evaluate(() => ({
    input: getComputedStyle(document.getElementById('input')).overflowWrap,
    under: getComputedStyle(document.getElementById('under')).overflowWrap
  }))
  check('3. #under와 #input의 overflow-wrap이 동일하다', () => {
    assert.equal(wraps.under, wraps.input, `under=${wraps.under}, input=${wraps.input}`)
  })

  // 3b. 학생 명단의 넣기 칸 안내가 잘리지 않는다
  if (await page.isHidden('#menu')) await page.click('#foldmenu')
  await page.click('#names')
  const told = await page.evaluate(() => { const box = document.querySelector('#roster form input'), s = getComputedStyle(box), pen = document.createElement('canvas').getContext('2d'); pen.font = `${s.fontSize} ${s.fontFamily}`; return [pen.measureText(box.placeholder).width, box.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight)] })
  check('3b. 학생 명단의 넣기 칸 안내가 칸 안에 다 보인다', () => assert.ok(told[0] <= told[1], `글 ${told[0]} > 칸 ${told[1]}`))
  await page.click('#roster .back')

  // 4. .room(맡은 일) 폼 입력 중 Ctrl+K를 눌러도 화면이 강제로 닫히지 않아야 한다
  if (await page.isHidden('#menu')) await page.click('#foldmenu')
  await page.click('#term')
  await page.waitForSelector('#duties[open]')
  await page.fill('#duty', '작성 중인 맡은 일')
  await page.focus('#duty')
  await page.keyboard.press('Control+k')
  const stillOpen = await page.evaluate(() => ({open: document.getElementById('duties').open, val: document.getElementById('duty').value}))
  check('4. .room 폼 입력 중 Ctrl+K 단축키가 화면을 닫지 않는다', () => {
    assert.equal(stillOpen.open, true, 'duties가 강제로 닫힘')
    assert.equal(stillOpen.val, '작성 중인 맡은 일')
  })
  // 4b. 업무분장표 파일에서 누른 줄만 적히고, 쓰던 맡은 일은 그대로 남는다
  put('업무분장.csv', '부서,업무,성명,업무분장\n교육정보부,부장,김가온,"홈페이지 관리, 정보보안"\n,방송계,이나래,"수능방송, 정보공시"\n교무기획부,수업계,박다온,"시간표 작성, 수업 교환"\n')
  await app.evaluate(({dialog}, file) => { dialog.showOpenDialog = async () => ({filePaths: [file]}) }, path.join(home, '업무분장.csv'))
  await page.click('#duties .charge header button'); await page.click('#duties .charge .table')
  await page.waitForSelector('#duties .charge .rows button', {timeout: 60000})
  await page.fill('#duties .charge [type=search]', '교육 정보부 부장')
  const seen = await page.locator('#duties .charge .rows button:visible').allTextContents()
  if (process.env.SHOTS) { await page.fill('#duties .charge [type=search]', ''); await page.screenshot({path: path.join(process.env.SHOTS, '업무분장-고르기.png')}) }
  await page.locator('#duties .charge .rows button', {hasText: '김가온'}).click()
  await page.click('#duties .charge .row button'); await page.waitForSelector('#duties .charge > p:visible')
  const kept = await page.evaluate(() => [document.querySelector('#duties .charge > p').textContent, document.getElementById('duty').value])
  if (process.env.SHOTS) await page.screenshot({path: path.join(process.env.SHOTS, '업무분장-적은 뒤.png')})
  check('4b. 업무분장표에서 고른 줄만 적힌다', () => {
    assert.equal(seen.length, 1); assert.deepEqual(kept, ['교육정보부 부장\n홈페이지 관리, 정보보안', '작성 중인 맡은 일'])
  })
  if (stillOpen.open) await page.click('#duties .back')

  // 5. Ctrl+K(#find) 통합 찾기에서 메인 대화 내용('간식비')을 찾을 수 있어야 한다
  await page.fill('#find', '간식비')
  await page.waitForTimeout(200)
  const mainFound = await page.evaluate(() => {
    const text = document.getElementById('works').textContent
    return text.includes('메인 대화')
  })
  check('5. #find 통합 찾기에서 메인 대화 내용이 검색된다', () => {
    assert.equal(mainFound, true, '메인 대화가 검색 결과에 없음')
  })
  await page.fill('#find', '')

  // 6. #redo 배너 열린 상태에서 Esc로 닫혀야 한다
  await page.click('#main')
  await page.locator('.message button', {hasText: '고쳐서 다시 보내기'}).first().click()
  await page.waitForSelector('#redo:not([hidden])')
  await page.keyboard.press('Escape')
  const redoHidden = await page.evaluate(() => document.getElementById('redo').hidden)
  check('6. #redo 배너가 Esc로 닫힌다', () => {
    assert.equal(redoHidden, true, '#redo가 Esc로 닫히지 않음')
  })

  // 7. 1366px 폭이 1360px보다 좁아지는 브레이크포인트 역전이 없어야 한다
  await page.locator('#works button', {hasText: '현장체험학습 계획서'}).click()
  await page.waitForSelector('body.result')
  await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(1366, 720))
  await page.waitForTimeout(250)
  const w1366 = await page.evaluate(() => Math.round(document.getElementById('paper').getBoundingClientRect().width))
  await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(1360, 720))
  await page.waitForTimeout(250)
  const w1360 = await page.evaluate(() => Math.round(document.getElementById('paper').getBoundingClientRect().width))
  check('7. 1366px에서 #paper 폭이 1360px보다 작아지는 역전이 없다', () => {
    assert.ok(w1366 >= w1360, `역전 발생: 1366px(${w1366}) < 1360px(${w1360})`)
  })

  // 8. 결과 화면 #talktabs(확인할 것 / 대화) 전환이 정상 동작한다
  const tabsInit = await page.evaluate(() => ({
    hidden: document.getElementById('talktabs').hidden,
    tabCheck: document.body.classList.contains('tab-check'),
    teacherDisplay: getComputedStyle(document.querySelector('#messages .message.teacher')).display,
    replyDisplay: getComputedStyle(document.querySelector('#messages .message.latest-reply')).display
  }))
  await page.click('#talktabs [data-tab="chat"]')
  const tabsChat = await page.evaluate(() => ({
    tabCheck: document.body.classList.contains('tab-check'),
    teacherDisplay: getComputedStyle(document.querySelector('#messages .message.teacher')).display,
    selected: document.querySelector('#talktabs [data-tab="chat"]').getAttribute('aria-selected')
  }))
  check('8. 결과 화면 #talktabs(확인할 것/대화) 전환이 동작한다', () => {
    assert.equal(tabsInit.hidden, false, '#talktabs가 숨겨짐')
    assert.equal(tabsInit.tabCheck, true, '초기 탭이 확인할 것(tab-check)이 아님')
    assert.equal(tabsInit.teacherDisplay, 'none', '확인할 것 탭에서 지난 대화가 숨겨지지 않음')
    assert.notEqual(tabsInit.replyDisplay, 'none', '확인할 것 탭에서 최신 답 요약이 숨겨짐')
    assert.equal(tabsChat.tabCheck, false, '대화 탭 전환 실패')
    assert.notEqual(tabsChat.teacherDisplay, 'none', '대화 탭에서 지난 대화가 보이지 않음')
    assert.equal(tabsChat.selected, 'true')
  })

  // 9. 세특 한 명씩 나란히 보기가 오른쪽 #paper(#setukview)에 2단 교정지로 열린다
  await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 840))
  if (await page.isHidden('#side')) await page.click('#top [data-side=history]')
  await page.locator('#works button', {hasText: '2학년 정보 세특 초안'}).click()
  await page.waitForSelector('#summary .one', {timeout: 15_000})
  await page.click('#summary .one')
  await page.waitForSelector('body.setuk-open #setukview .setuk-proof')
  const setukLayout = await page.evaluate(() => {
    const ev = document.querySelector('#setukview .setuk-ev').getBoundingClientRect()
    const sheet = document.querySelector('#setukview .setuk-sheet').getBoundingClientRect()
    const who = document.querySelector('#setukview .setuk-who h3').textContent
    return {evRight: Math.round(ev.right), sheetLeft: Math.round(sheet.left), sheetW: Math.round(sheet.width), who}
  })
  await page.click('#setukview .next')
  const setukNext = await page.textContent('#setukview .setuk-who h3')
  check('9. 세특 한 명씩 보기가 #setukview에 2단 나란히 열리고 학생 이동이 된다', () => {
    assert.ok(setukLayout.sheetLeft >= setukLayout.evRight, `2단 나란히 배치가 아님: evRight=${setukLayout.evRight}, sheetLeft=${setukLayout.sheetLeft}`)
    assert.ok(setukLayout.sheetW > 300, `세특 초안 폭이 좁음: ${setukLayout.sheetW}`)
    assert.match(setukLayout.who, /김가온/)
    assert.match(setukNext, /이나래/)
  })

  // 9b. 실패·민감 경고가 있는 결과 화면에서는 실패 안내와 민감 경고가 확인할 것 탭에서도 가려지지 않는다
  if (await page.isHidden('#side')) await page.click('#top [data-side=history]')
  await page.locator('#works button', {hasText: '실패·민감 경고 테스트'}).click()
  await page.waitForSelector('body.result')
  const failDefault = await page.evaluate(() => ({
    tabCheck: document.body.classList.contains('tab-check'),
    failVisible: document.querySelector('#messages .message.failed')?.checkVisibility() || false
  }))
  await page.click('#talktabs [data-tab="check"]')
  const failInCheck = await page.evaluate(() => ({
    tabCheck: document.body.classList.contains('tab-check'),
    failVisible: document.querySelector('#messages .message.failed')?.checkVisibility() || false,
    warnVisible: document.querySelector('#messages .message.warn')?.checkVisibility() || false
  }))
  check('9b. 실패 안내와 민감·보호 경고는 확인할 것 탭에서도 숨겨지지 않는다', () => {
    assert.equal(failDefault.tabCheck, false, '실패한 일이 기본으로 확인할 것 탭에 갇힘')
    assert.equal(failDefault.failVisible, true, '실패 안내가 보이지 않음')
    assert.equal(failInCheck.tabCheck, true)
    assert.equal(failInCheck.failVisible, true, '확인할 것 탭 전환 시 실패 안내가 숨겨짐')
    assert.equal(failInCheck.warnVisible, true, '확인할 것 탭 전환 시 민감 경고가 숨겨짐')
  })

  // 10. 설정(화면 모양)에서 밝기(다크모드)·테마·글씨체 변경이 즉시 반영되고 디스크와 재시작 후에도 유지된다
  if (await page.isHidden('#side')) await page.click('#top [data-side=history]')
  await page.click('#prefs')
  await page.waitForSelector('#settings[open]')
  await page.click('#settings button[data-pane~="font"]')
  await page.waitForSelector('#mode-pick', {state: 'visible'})
  await page.selectOption('#mode-pick', 'dark')
  await page.selectOption('#theme-pick', 'oxblood')
  await page.selectOption('#font-pick', 'maruburi')
  await page.waitForTimeout(250)
  const applied = await page.evaluate(() => ({
    mode: document.documentElement.dataset.mode,
    theme: document.documentElement.dataset.theme,
    font: document.documentElement.dataset.font,
    canvas: getComputedStyle(document.documentElement).getPropertyValue('--canvas').trim(),
    brand: getComputedStyle(document.documentElement).getPropertyValue('--brand').trim()
  }))
  const onDisk = JSON.parse(fs.readFileSync(path.join(home, 'home', '설정.json'), 'utf8'))
  // 가장 좁은 창에서 글자를 가장 크게 해도 고르는 칸이 겹치거나 잘리지 않는다
  const picks = () => page.evaluate(() => { const grid = document.querySelector('.appearance-grid').getBoundingClientRect(); return [...document.querySelectorAll('.appearance-grid select')].map(s => s.getBoundingClientRect()).map(r => ({left: r.left, right: r.right, top: r.top, over: r.right - grid.right})) })
  const wide = await picks()
  await app.evaluate(({BrowserWindow}) => { const w = BrowserWindow.getAllWindows()[0]; w.setContentSize(900, 720); w.webContents.setZoomFactor(1.5) })
  await page.waitForTimeout(400)
  const narrow = await picks()
  await app.evaluate(({BrowserWindow}) => { const w = BrowserWindow.getAllWindows()[0]; w.setContentSize(1366, 720); w.webContents.setZoomFactor(1) })
  const emptyFace = await page.evaluate(() => getComputedStyle(document.querySelector('#looks .list > div:nth-child(2) .frame')).backgroundColor)
  // 화면 글이 읽히기 전에 이미 어두워야 켤 때 하얗게 번쩍이지 않는다
  await page.addInitScript(() => { new MutationObserver((_, seen) => { if (document.body) { window.firstMode = document.documentElement.dataset.mode; seen.disconnect() } }).observe(document, {subtree: true, childList: true}) })
  await page.reload()
  await page.waitForSelector('#works button')
  await page.waitForFunction(() => document.documentElement.dataset.mode === 'dark' && document.documentElement.dataset.theme === 'oxblood' && document.documentElement.dataset.font === 'maruburi')
  const persisted = await page.evaluate(() => ({
    mode: document.documentElement.dataset.mode,
    theme: document.documentElement.dataset.theme,
    font: document.documentElement.dataset.font
  }))
  const firstMode = await page.evaluate(() => window.firstMode)
  check('10a. 화면 모양의 고르는 칸이 넓으면 두 줄로 놓이고, 좁은 창과 큰 글자에서도 겹치지 않는다', () => {
    assert.equal(wide[0].top, wide[1].top); assert.ok(wide[2].top > wide[1].top)
    for (const list of [wide, narrow]) list.forEach((r, n) => { assert.ok(r.over <= 1, `오른쪽이 ${r.over}px 잘림`); const next = list[n + 1]; assert.ok(!next || next.top > r.top || next.left >= r.right, `옆 칸과 ${r.right - next?.left}px 겹침`) })
  })
  check('10. 화면 모양(다크모드·테마·글씨체)이 즉시 적용되고 설정.json 저장 및 새로고침 뒤에도 유지된다', () => {
    assert.equal(applied.mode, 'dark')
    assert.equal(applied.theme, 'oxblood')
    assert.equal(applied.font, 'maruburi')
    assert.equal(applied.canvas.toLowerCase(), '#1c1518')
    assert.equal(applied.brand.toLowerCase(), '#e38da6')
    assert.equal(onDisk.mode, 'dark')
    assert.equal(firstMode, 'dark', '켤 때 밝은 화면이 먼저 보임')
    assert.equal(emptyFace, 'rgb(38, 29, 33)', '그림이 없는 캐릭터 자리가 밝게 보임')
    assert.equal(onDisk.theme, 'oxblood')
    assert.equal(onDisk.font, 'maruburi')
    assert.deepEqual(persisted, {mode: 'dark', theme: 'oxblood', font: 'maruburi'})
  })

  // 12. AI가 말로 바꾸려는 설정을 묻는 상자. 뒤쪽은 흉내 내고, 화면이 보내는 답만 본다
  await page.evaluate(() => document.getElementById('logo').click())
  await app.evaluate(({ipcMain}) => {
    const real = ipcMain._invokeHandlers.get('do'); globalThis.asked = []
    ipcMain._invokeHandlers.set('do', (event, name, args) => name !== 'change' ? real(event, name, args) : (globalThis.asked.push(args), args.no ? {ok: true} : {error: '저장하지 못했습니다.'}))
  })
  const send = (...args) => app.evaluate(({BrowserWindow}, args) => BrowserWindow.getAllWindows()[0].webContents.send(...args), args)
  const kept12 = JSON.parse(fs.readFileSync(path.join(home, 'home/works/main/work.json'), 'utf8'))
  const soul = {id: 'c1', title: '말투와 태도를 이렇게 바꿀까요?', note: '저장하면 하던 대화도 다음 말부터 바뀝니다.', save: '저장하기', diff: [{was: '선생님께 존댓말로 답하고 까닭을 함께 설명합니다.', now: '선생님께 존댓말로 짧게 답합니다. 까닭은 물으실 때만 설명합니다.'}, {was: '', now: '표로 보일 수 있으면 표로 답합니다.'}, {was: '끝에 다음에 할 일을 권합니다.', now: ''}]}
  await send('change', {...kept12, changes: [soul], rules: ['[학교 규칙] 가정통신문은 화요일에 낸다']})
  await page.waitForSelector('#messages .ask.change')
  const seen12 = await page.evaluate(() => { const box = document.querySelector('#messages .ask.change'); return {title: box.querySelector('h2').textContent, del: [...box.querySelectorAll('del')].map(n => n.textContent), ins: [...box.querySelectorAll('ins')].map(n => n.textContent), acts: [...box.querySelectorAll('button')].map(n => n.textContent), waits: document.querySelector('[data-side=waits]').textContent} })
  if (process.env.SHOTS) for (const mode of ['light', 'dark']) {
    await page.evaluate(mode => { Object.assign(document.documentElement.dataset, {mode, theme: 'inkgold', font: 'hahmlet'}); document.getElementById('messages').scrollTop = 1e6; document.querySelector('.ask.change').scrollIntoView({block: 'center'}) }, mode)
    await page.waitForTimeout(300)
    const png = await app.evaluate(async ({BrowserWindow}) => { const w = BrowserWindow.getAllWindows()[0].webContents; if (!w.debugger.isAttached()) w.debugger.attach(); await w.debugger.sendCommand('Emulation.setDeviceMetricsOverride', {width: 1366, height: 720, deviceScaleFactor: 2, mobile: false}); const {data} = await w.debugger.sendCommand('Page.captureScreenshot', {format: 'png'}); await w.debugger.sendCommand('Emulation.clearDeviceMetricsOverride'); w.debugger.detach(); return data })
    fs.writeFileSync(path.join(process.env.SHOTS, `ui-change-${mode}.png`), Buffer.from(png, 'base64'))
  }
  await page.locator('#messages .change button', {hasText: '저장하기'}).click()
  await page.waitForFunction(() => document.getElementById('notice').textContent.includes('저장하지 못했습니다.'))
  await page.locator('#messages .change button:enabled', {hasText: '하지 않기'}).click()
  await page.click('[data-side=waits]')
  if (process.env.SHOTS) await page.screenshot({path: path.join(process.env.SHOTS, 'ui-change-side.png')})
  const side12 = await page.locator('#waits .ask.change h2').textContent()
  // 긴 글은 상자 안에서 굴린다. 꺾쇠가 든 글도 글자로만 보인다
  await send('change', {...kept12, changes: [{...soul, id: 'c2', diff: [{was: '', now: '<b>긴 글</b>\n'.repeat(80)}]}]})
  await page.waitForFunction(() => document.querySelector('#messages .change ins')?.textContent.includes('<b>'))
  const long12 = await page.evaluate(() => { const list = document.querySelector('#messages .change .diff'); return {rolls: list.scrollHeight > list.clientHeight, height: list.clientHeight, tags: list.querySelectorAll('b').length} })
  // 예약은 누르면 "예약 전 확인"이 열리고, 돌아가면 아무것도 보내지 않는다
  await send('change', {...kept12, changes: [{...soul, id: 'c3', title: '이렇게 예약할까요?', save: '보낼 내용 확인하기', look: {text: '별빛천사 상담 정리', hide: ['별빛천사'], free: []}}]})
  await page.locator('#messages .change button', {hasText: '보낼 내용 확인하기'}).click()
  const check12 = page.locator('dialog[aria-label="예약 전 확인"]'); await check12.waitFor()
  const look12 = await check12.locator('.go').textContent(); if (process.env.SHOTS) { await page.waitForTimeout(1500); await page.screenshot({path: path.join(process.env.SHOTS, 'ui-change-look.png')}) }
  const before12 = await app.evaluate(() => globalThis.asked.length); await page.keyboard.press('Escape'); await page.waitForTimeout(200)
  const after12 = await app.evaluate(() => globalThis.asked.length)
  // 문서가 있는 일에서는 문서 옆에 보인다
  const trip12 = JSON.parse(fs.readFileSync(path.join(home, 'home/works/00000009/work.json'), 'utf8'))
  await send('change', {...trip12, changes: [soul]})
  if (await page.isHidden('#works')) await page.click('#top [data-side=history]')
  await page.locator('#works button', {hasText: '현장체험학습 계획서'}).click()
  await page.waitForSelector('#summary .ask.change')
  if (process.env.SHOTS) await page.screenshot({path: path.join(process.env.SHOTS, 'ui-change-doc.png')})
  await send('change', trip12)
  const asked = await app.evaluate(() => globalThis.asked)
  await send('change', kept12)
  check('12. 설정을 바꿀지 묻는 상자가 지금 글과 바꿀 글을 보이고 답을 보낸다', () => {
    assert.deepEqual(seen12, {title: soul.title, del: [soul.diff[0].was, soul.diff[2].was], ins: [soul.diff[0].now, soul.diff[1].now], acts: ['저장하기', '하지 않기'], waits: '기다리는 것 4'}) // 물음 하나, 끝내지 못한 일 하나, 규칙과 바꿀 것 하나씩
    assert.equal(side12, soul.title); assert.equal(look12, '예약하기'); assert.equal(after12, before12)
    assert.deepEqual(asked, [{id: 'main', ask: 'c1'}, {id: 'main', ask: 'c1', no: true}])
    assert.ok(long12.rolls && long12.height <= 240 && !long12.tags, JSON.stringify(long12))
  })

  // 13. AI가 화면을 열어 준다. 모르는 이름은 무시하고, 쓰던 것이 있으면 열지 않는다
  await page.evaluate(() => document.getElementById('logo').click())
  await page.fill('#input', '쓰던 말')
  const names13 = await page.evaluate(() => [...[...document.querySelectorAll('#settings .panes > section')].map(p => [p.id, p.querySelector('h2').textContent]), ...[...document.querySelectorAll('#menu > button')].map(b => [b.id, b.textContent])])
  if (process.env.SHOTS) console.log(names13.map(n => n.join(' ')).join(', '))
  const missed13 = []
  for (const [name] of names13.filter(([name]) => name !== 'beta')) {
    await send('pane', name)
    const ok = await page.waitForFunction(name => document.getElementById(name).closest('#settings') ? document.getElementById('settings').open && document.getElementById(name).checkVisibility() : document.getElementById(name).getAttribute('aria-current') === 'true', name, {timeout: 5000}).then(() => true, () => false)
    if (!ok) missed13.push(name)
  }
  await send('pane', 'soul'); await page.waitForSelector('#soul', {state: 'visible'})
  await send('pane', 'wipe'); await page.waitForTimeout(200)
  const still13 = await page.evaluate(() => [document.getElementById('soul').checkVisibility(), document.getElementById('input').value])
  // 13b. 뒤에서 바뀌었다는 소식이 와도 고치던 글은 남는다
  await page.fill('#soul textarea', '고치던 말투')
  await send('pane', 'term'); await page.waitForSelector('#duties[open]')
  await page.fill('#duty', '적던 일')
  await send('prefs'); await send('pane', 'later'); await page.waitForTimeout(600)
  const kept13 = await page.evaluate(() => [document.getElementById('duties').open, document.getElementById('duty').value, document.querySelector('#soul textarea').value, document.getElementById('notice').textContent.includes('예약한 일')])
  check('13. 이름으로 설정 칸과 왼쪽 메뉴를 열고, 쓰던 글은 닫거나 지우지 않는다', () => {
    assert.deepEqual(missed13, []); assert.deepEqual(still13, [true, '쓰던 말']); assert.deepEqual(kept13, [true, '적던 일', '고치던 말투', true])
  })

  // 11. Windows 통합 타이틀바에서 오른쪽 위 창 단추(— □ ×)와 찾기(#seeker)가 겹치지 않는다
  if (process.platform === 'win32') {
    const gap = await page.evaluate(() => {
      const r = document.getElementById('seeker').getBoundingClientRect()
      const top = document.getElementById('top')
      return {rightGap: Math.round(innerWidth - r.right), overflow: top.scrollWidth > top.clientWidth}
    })
    check('11. 통합 타이틀바에서 #seeker가 오른쪽 창 단추(— □ ×)와 겹치지 않는다', () => {
      assert.ok(gap.rightGap >= 120, `#seeker 오른쪽 여백 부족: ${gap.rightGap}px`)
      assert.equal(gap.overflow, false, '#top이 가로로 넘침')
    })
  }
} finally {
  await Promise.race([app.close(), new Promise(r => setTimeout(r, 6000))])
  try { running.kill() } catch {}
  try { fs.rmSync(home, {recursive: true, force: true, maxRetries: 5}) } catch {}
}
console.log(failed.length ? `총 ${failed.length}개 떨어짐` : 'P0 회귀 시험 모두 통과')
process.exit(failed.length ? 1 : 0)
