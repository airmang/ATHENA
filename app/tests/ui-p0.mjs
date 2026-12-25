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
  await page.waitForFunction(() => document.getElementById('checked').textContent === '숫자 검산 못 함')
  fs.mkdirSync(path.join(home, 'home/works/00000010/자료'))
  const rechecked = await page.waitForFunction(() => document.getElementById('checked').textContent.startsWith('숫자 검산 ·'), null, {timeout: 15_000}).then(() => true, () => false)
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
  const faceAt = () => page.evaluate(() => document.getElementById('athena').checkVisibility({visibilityProperty: true}) && document.getElementById('athena').closest('#side, #top').id)
  const faces = [await faceAt()]; await page.click('#top [data-side=history]'); faces.push(await faceAt()); await page.click('#top [data-side=history]'); faces.push(await faceAt())
  check('2. 캐릭터는 왼쪽 목록의 머리에 있고, 목록을 접으면 위 줄로 온다', () => assert.deepEqual(faces, ['side', 'top', 'side']))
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
  const joinFace = await faceAt()
  const topInJoin = await page.evaluate(() => getComputedStyle(document.getElementById('top')).visibility)
  check('2b. 설정에서 AI 연결 진입 시 #top이 투명 소실되지 않는다', () => {
    assert.equal(topInJoin, 'visible', `joining #top visibility=${topInJoin}`)
    assert.equal(joinFace, 'top') // 목록이 숨는 연결 화면에서도 하는 일이 보인다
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
  await page.click('#foldmenu')
  await page.click('#names')
  const told = await page.evaluate(() => { const box = document.querySelector('#roster form input'), s = getComputedStyle(box), pen = document.createElement('canvas').getContext('2d'); pen.font = `${s.fontSize} ${s.fontFamily}`; return [pen.measureText(box.placeholder).width, box.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight)] })
  check('3b. 학생 명단의 넣기 칸 안내가 칸 안에 다 보인다', () => assert.ok(told[0] <= told[1], `글 ${told[0]} > 칸 ${told[1]}`))
  await page.click('#roster .back')

  // 4. .room(맡은 일) 폼 입력 중 Ctrl+K를 눌러도 화면이 강제로 닫히지 않아야 한다
  await page.click('#foldmenu')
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
  await page.evaluate(() => document.getElementById('agents').click()); await page.waitForSelector('#agentroom[open]') // 담당의 그림은 에이전트 화면에서 정한다
  const emptyFace = await page.evaluate(() => getComputedStyle(document.querySelector('#agentroom .list .portrait:not(.plain)')).backgroundColor)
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

  // 10b. 바뀌지 않은 대화, 하는 일 상자, 이미 쓴 문단은 다시 만들지 않는다. 다시 만들면 긴 대화에서 화면이 멈추고 고른 글이 풀린다
  await page.evaluate(() => document.getElementById('main').click())
  await page.waitForSelector('#messages > .message.agent')
  const main = JSON.parse(fs.readFileSync(path.join(home, 'home/works/main/work.json'), 'utf8'))
  const tell = async (name, ...args) => { await app.evaluate(({BrowserWindow}, [name, args]) => BrowserWindow.getAllWindows()[0].webContents.send(name, ...args), [name, args]); await page.waitForTimeout(200) }
  const stays = at => page.evaluate(at => document.querySelector(at)?.kept === true, at), keep = at => page.evaluate(at => { document.querySelector(at).kept = true }, at)
  await keep('#messages > .message')
  await page.evaluate(() => document.getElementById('prefs').click()); await page.waitForSelector('#settings[open]'); await page.waitForTimeout(500)
  const still = await stays('#messages > .message')
  await page.evaluate(() => document.getElementById('main').click())
  const step = status => tell('change', {...main, state: 'working', status, steps: ['자료를 읽는 중', status], updated: new Date().toISOString()})
  await step('표를 만드는 중'); await tell('saying', 'main', '첫 문단입니다.\n\n둘째'); await keep('#messages > .steps'); await keep('#messages > .live > p')
  await tell('saying', 'main', '첫 문단입니다.\n\n둘째 문단입니다.\n\n- 끝'); await step('답을 쓰는 중')
  const grown = [await stays('#messages > .steps'), await stays('#messages > .live > p')], wrote = await page.evaluate(() => [document.querySelector('#messages > .steps .on').textContent, ...[...document.querySelectorAll('#messages > .live > :is(p, ul)')].map(n => n.textContent)])
  await tell('change', {...main, messages: [...main.messages, {who: 'agent', text: '다 했습니다.', at: new Date().toISOString()}], updated: new Date().toISOString()})
  const ended = [await stays('#messages > .message'), await page.evaluate(() => [...document.querySelectorAll('#messages > .message')].map(n => n.classList.contains('latest-reply')))]
  await tell('change', main)
  check('10b. 바뀌지 않은 대화와 이미 쓴 문단은 그대로 두고 달라진 곳만 바꾼다', () => { assert.equal(still, true, '설정을 열었더니 대화를 다시 만듦'); assert.deepEqual(ended, [true, [false, false, true]], '답이 끝나자 앞의 말까지 다시 만듦'); assert.deepEqual(grown, [true, true]); assert.deepEqual(wrote, ['답을 쓰는 중', '첫 문단입니다.', '둘째 문단입니다.', '•끝']) })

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
  await send('change', {...kept12, changes: [{...soul, id: 'c3', title: '이렇게 예약할까요?', save: '보낼 내용 확인하고 예약하기', look: {text: '별빛천사 상담 정리', hide: ['별빛천사'], free: []}}]})
  await page.locator('#messages .change button', {hasText: '보낼 내용 확인하고 예약하기'}).click()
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
    assert.deepEqual(seen12, {title: soul.title, del: [soul.diff[0].was, soul.diff[2].was], ins: [soul.diff[0].now, soul.diff[1].now], acts: ['저장하기', '하지 않기'], waits: '기다림 4'}) // 물음 하나, 끝내지 못한 일 하나, 규칙과 바꿀 것 하나씩
    assert.equal(side12, soul.title); assert.equal(look12, '예약하기'); assert.equal(after12, before12)
    assert.deepEqual(asked, [{id: 'main', ask: 'c1'}, {id: 'main', ask: 'c1', no: true}])
    assert.ok(long12.rolls && long12.height <= 240 && !long12.tags, JSON.stringify(long12))
  })

  // 12-2. 보던 일을 말로 지웠으면 메인 대화로 간다
  if (await page.isHidden('#works')) await page.click('#top [data-side=history]')
  await page.locator('#works button', {hasText: '현장체험학습 계획서'}).click(); await page.waitForFunction(() => document.getElementById('main').getAttribute('aria-current') === 'false')
  await app.evaluate(({ipcMain}) => { const real = ipcMain._invokeHandlers.get('do'); globalThis.realDo = real; ipcMain._invokeHandlers.set('do', async (event, name, args) => { const out = await real(event, name, args); return name === 'list' && Array.isArray(out.ok) ? {...out, ok: out.ok.filter(w => w.id !== '00000009')} : out }) })
  await send('prefs'); await page.waitForFunction(() => document.getElementById('main').getAttribute('aria-current') === 'true')
  const gone12 = await page.evaluate(() => ({listed: document.getElementById('works').textContent.includes('현장체험학습 계획서')}))
  await app.evaluate(({ipcMain}) => ipcMain._invokeHandlers.set('do', globalThis.realDo)); await send('prefs')
  await page.waitForFunction(() => document.getElementById('works').textContent.includes('현장체험학습 계획서'))
  check('12-2. 보던 일을 말로 지우면 목록에서 빠지고 메인 대화로 간다', () => assert.equal(gone12.listed, false))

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

  // 14. 연결: 붙여 넣은 설정 글로 칸을 채우고, 여쭌 다음 연결하며, 켜고 끄고 도구를 고르고 지운다. 설정 서버는 fake-links.cjs다
  await app.evaluate(({dialog}) => { globalThis.asked = []; dialog.showMessageBoxSync = (_, box) => { globalThis.asked.push(`${box.message}\n${box.detail}`); return globalThis.asked.length === 1 ? 0 : 1 } })
  await page.fill('#duty', ''); await send('pane', 'links'); await page.waitForSelector('#links form', {state: 'visible'})
  // 읽지 못한 글은 칸을 떠날 때 알리고, 한글뿐인 이름은 주소에서 지어 준다
  await page.fill('#link-paste', '설정 글이 아닌 말'); await page.focus('#link-name'); await page.waitForFunction(() => /설정을 찾지 못했습니다/.test(document.getElementById('notice').textContent))
  await page.fill('#link-paste', '"노션": {"serverUrl": "https://mcp.notion.com/mcp"}'); const korean14 = await page.evaluate(() => [document.getElementById('link-name').value, document.getElementById('link-address').value, document.getElementById('notice').textContent])
  await page.fill('#link-paste', '{"mcpServers": {"Notes": {"url": "https://notes.example/mcp", "headers": {"Authorization": "Bearer good-key"}}}}')
  const filled14 = await page.evaluate(() => ['paste', 'name', 'address', 'login', 'key'].map(id => document.getElementById(`link-${id}`).value))
  const idle14 = () => page.waitForFunction(() => !document.querySelector('#links form button').disabled && !document.querySelector('#links .now').textContent, null, {timeout: 60000}), join14 = () => page.click('#links form:not(.tools) .row button')
  await join14(); await idle14(); const refused14 = await page.evaluate(() => [document.querySelectorAll('#links .list > div').length, document.getElementById('link-name').value])
  await join14(); await page.waitForSelector('#links .list > div', {timeout: 60000}); await idle14()
  const row14 = () => page.evaluate(() => document.querySelector('#links .list > div small')?.textContent), joined14 = [await row14(), await page.evaluate(() => ['name', 'address', 'key'].map(id => document.getElementById(`link-${id}`).value).join(''))]
  const press14 = async name => { await page.locator('#links .list button', {hasText: new RegExp(`^${name}$`)}).click(); await idle14() }
  await press14('도구 고르기'); await page.locator('#links .tools input').first().uncheck(); await press14('고른 도구만 쓰기'); const picked14 = await row14()
  await press14('끄기'); const off14 = await row14()
  await page.selectOption('#link-kind', 'program'); const program14 = await page.evaluate(() => ['link-line', 'link-address'].map(id => document.getElementById(id).checkVisibility()))
  if (process.env.SHOTS) await page.screenshot({path: path.join(process.env.SHOTS, 'links.png')})
  await press14('지우기'); const gone14 = await row14(), asked14 = await app.evaluate(() => globalThis.asked)
  // 로그인 방법을 "없음"으로 두었는데 서비스가 거절하면 브라우저 로그인으로 넘어가고, 안내와 그만두는 단추가 보인다
  await app.evaluate(({shell}) => { shell.openExternal = async address => { globalThis.went = address } })
  await page.fill('#link-paste', '{"mcpServers": {"shut-wait": {"url": "https://shut.example/mcp"}}}'); await join14(); await page.waitForSelector('#links .signing', {state: 'visible', timeout: 60000})
  const signing14 = [await page.textContent('#links .now'), await app.evaluate(() => globalThis.went), await app.evaluate(() => globalThis.asked.length), await page.evaluate(() => { const {top, bottom} = document.querySelector('#links .now').getBoundingClientRect(); return top >= 0 && bottom <= innerHeight })]
  if (process.env.SHOTS) await page.screenshot({path: path.join(process.env.SHOTS, 'links-login.png')})
  await page.locator('#links .signing button', {hasText: '그만두기'}).click(); await idle14(); signing14.push(await row14())
  await page.fill('#find', '커넥터'); const found14 = await page.evaluate(() => document.getElementById('works').textContent); await page.fill('#find', '')
  check('14. 바깥 서비스를 붙여 넣은 글로 연결하고, 여쭌 다음에만 연결하며, 켜고 끄고 고르고 지운다', () => {
    assert.deepEqual(korean14.slice(0, 2), ['notion', 'https://mcp.notion.com/mcp']); assert.match(korean14[2], /바꿔 적었습니다\(notion\)/)
    assert.deepEqual(filled14, ['', 'notes', 'https://notes.example/mcp', 'header', 'good-key'])
    assert.match(found14, /메뉴와 설정연결/)
    assert.match(signing14[0], /브라우저가 열리면 로그인/); assert.deepEqual(signing14.slice(1), ['https://login.example/shut-wait', asked14.length + 1, true, 'shut.example · 로그인을 마치지 않아 꺼 둠']) // 한 번만 여쭌다
    assert.deepEqual(refused14, [0, 'notes']); assert.match(asked14[0], /연결할 곳: notes\.example[^]*PC 밖으로 나갑니다/); assert.doesNotMatch(asked14.join(), /good-key/) // 그대로 두면 연결하지 않고 적은 것은 남는다
    assert.deepEqual(joined14, ['notes.example · 켜 둠 · 도구 2개 · 키로 연결', '']) // 연결하면 칸을 비운다
    assert.match(picked14, /도구 2개 가운데 1개 씀/); assert.match(off14, /꺼 둠/); assert.deepEqual(program14, [true, false]); assert.equal(gone14, undefined)
  })

  // 14. 이 PC에서 프로그램을 돌리는 플러그인이 켜져 있으면 보호를 켠 일과 설정에서 늘 알리고, 이름은 글자로만 보인다
  const leaky = () => page.evaluate(() => [...document.querySelectorAll('.leaky')].map(p => [p.hidden, p.textContent]))
  const quiet14 = await leaky()
  put('engine/plugins/notes/plugin.yaml', 'name: notes\n'); put('engine/config.yaml', 'plugins:\n  enabled: [school-guard]\nmodel: {}\n')
  // 작은 입력창은 단축키로만 뜬다. 설정을 껐다 켜 다시 걸리는 단축키를 잡아 두고, 플러그인을 끈 목록에 넣기 전과 뒤에 부른다
  await app.evaluate(({globalShortcut}) => { const real = globalShortcut.register.bind(globalShortcut); globalShortcut.register = (key, go) => { if (key === 'Control+Alt+Space') globalThis.summonQuick = go; return real(key, go) } })
  for (const quick of [false, true]) await page.evaluate(quick => agent.do('setPrefs', {quick}), quick)
  const summon14 = async config => { put('engine/config.yaml', config); const [small] = await Promise.all([app.waitForEvent('window'), app.evaluate(() => globalThis.summonQuick())]); await small.waitForTimeout(500); const said = await small.textContent('#guard'); await small.close(); return said }
  const quick14 = [await summon14('plugins:\n  enabled: [school-guard]\n  disabled:\n    - notes\nmodel: {}\n'), await summon14('plugins:\n  enabled: [school-guard]\nmodel: {}\n')]
  await send('prefs'); await page.waitForFunction(() => /notes/.test(document.querySelector('#form .leaky').textContent) && !document.querySelector('#form .leaky').hidden)
  const loud14 = await leaky(); await send('pane', 'plugins'); await page.waitForTimeout(500)
  check('14. 이 PC에서 프로그램을 돌리는 플러그인이 켜져 있으면 보호 옆과 설정에서 알린다', () => {
    assert.ok(quiet14.length === 3 && quiet14.every(([hidden]) => hidden)); assert.ok(loud14.every(([hidden, text]) => !hidden && text.includes('(notes)') && text.includes('보장할 수 없습니다')))
    assert.match(quick14[0], /가려 보냅니다/); assert.match(quick14[1], /보장할 수 없습니다/)
  })

  {
  // 14. 긴 대화에서 보이지 않는 말은 자리를 어림해 둔다. 그래도 읽던 말은 다른 일에 갔다 오거나 새 답이 와도 그 자리에 있어야 한다
  const mine = fs.readdirSync(path.join(home, 'home/works')).filter(id => id !== 'main').map(id => JSON.parse(fs.readFileSync(path.join(home, 'home/works', id, 'work.json'), 'utf8'))).find(w => w.state === 'done')
  const go = id => page.evaluate(id => document.querySelector(id === 'main' ? '#main' : `#works [data-id="${id}"]`).click(), id).then(() => page.waitForTimeout(300))
  await go(mine.id)
  const lines = Array.from({length: 80}, (_, k) => ({who: k % 2 ? 'agent' : 'teacher', text: `${k}번째 말입니다. `.repeat(k % 7 * 20 + 1), at: new Date(Date.now() - (80 - k) * 6e4).toISOString(), ...(k % 2 ? {} : {sent: k + 1})}))
  const show = messages => app.evaluate(({BrowserWindow}, work) => BrowserWindow.getAllWindows()[0].webContents.send('change', work), {...mine, documents: [], messages, updated: new Date().toISOString()}).then(() => page.waitForTimeout(300))
  const top = () => page.evaluate(() => { const box = document.getElementById('messages'), at = box.getBoundingClientRect().top, node = [...box.querySelectorAll('.message')].find(n => n.getBoundingClientRect().bottom > at); return [node.textContent.match(/\d+번째/)[0], Math.round(node.getBoundingClientRect().top - at)] })
  await show(lines)
  const under = await page.evaluate(() => { const box = document.getElementById('messages'); return Math.round(box.scrollHeight - box.scrollTop - box.clientHeight) })
  for (const to of [0, 900, 1800, 2700]) { await page.evaluate(to => { document.getElementById('messages').scrollTop = to }, to); await page.waitForTimeout(150) }
  const reading = await top()
  await go('main'); await go(mine.id)
  const returned = await top()
  await show([...lines, {who: 'agent', text: '새 답입니다. '.repeat(80), at: new Date().toISOString()}])
  const after = await top()
  // 위로 굴릴 때 보이는 말이 굴린 만큼만 움직인다
  const jumps = await page.evaluate(async () => { const box = document.getElementById('messages'), out = []; box.scrollTop = box.scrollHeight; for (let k = 0; k < 60; k++) { const at = box.getBoundingClientRect().top, node = [...box.children].find(n => n.getBoundingClientRect().bottom > at + 150), was = node.getBoundingClientRect().top; box.scrollTop -= 100; await new Promise(r => requestAnimationFrame(() => setTimeout(r, 20))); const moved = node.getBoundingClientRect().top - was; if (Math.abs(moved - 100) > 2) out.push(Math.round(moved)) } return out })
  check('14. 긴 대화에서 읽던 말이 제자리에 있다', () => { assert.equal(under, 0, '새 말로 가지 않음'); assert.deepEqual(jumps, [], '위로 굴리니 튐'); assert.deepEqual(returned, reading, '다른 일에 갔다 오니 밀림'); assert.deepEqual(after, reading, '새 답이 오니 밀림') })
  // 말이 모두 위로 지나가고 바뀐 곳 목록만 보일 때도, 읽던 곳이 소식에 맨 아래로 끌려가지 않는다
  await app.evaluate(({ipcMain}) => { const real = ipcMain._invokeHandlers.get('do'); ipcMain._invokeHandlers.set('do', async (event, name, args) => name === 'view' && args.id === '00000014' ? {ok: {html: '<p>글</p>', spots: {}, version: 2, prior: 1, changes: Array.from({length: 60}, (_, k) => ({before: `전 ${k}`, after: `뒤 ${k}`}))}} : real(event, name, args)) })
  const listed = {...mine, id: '00000014', title: '바뀐 곳 많은 일', messages: [lines[0]], documents: [{name: '글.hwpx', versions: [1, 2].map(n => ({n, file: `글.hwpx/${n}.hwpx`, hash: '0', at: new Date().toISOString(), note: '초안'}))}]}
  const news = () => app.evaluate(({BrowserWindow}, work) => BrowserWindow.getAllWindows()[0].webContents.send('change', work), {...listed, updated: new Date().toISOString()}).then(() => page.waitForTimeout(300))
  await news(); await go('00000014'); await page.waitForFunction(() => document.getElementById('changes').checkVisibility())
  await page.evaluate(() => { document.querySelectorAll('#talk details').forEach(d => { d.open = true }); document.getElementById('talk').scrollTop = 1e6 }); await page.waitForTimeout(150); await news()
  const below = () => page.evaluate(() => { const box = document.getElementById('talk'); return Math.round(box.scrollHeight - box.scrollTop - box.clientHeight) })
  await page.evaluate(() => { document.getElementById('talk').scrollTop -= 500 }); await page.waitForTimeout(150); const list = [await below()]; await news(); list.push(await below())
  await go('main')
  check('14b. 바뀐 곳 목록을 읽을 때 소식이 와도 맨 아래로 가지 않는다', () => { assert.ok(list[0] > 400, `목록이 짧음: ${list}`); assert.equal(list[1], list[0]) })
  }
  // 15. 스킬 화면에서도 받은 스킬을 넣고, 넣으면 읽고 켤 수 있는 배운 것이 열린다
  await page.evaluate(() => { document.getElementById('duty').value = '' }); await page.click('#foldmenu'); await page.click('#skills'); await page.waitForSelector('#skillroom[open]')
  const pack = path.join(home, 'modum.zip')
  execFileSync('uv', ['run', '--directory', engineDir, 'python', '-c', 'import sys, zipfile\nwith zipfile.ZipFile(sys.argv[1], "w") as z: z.writestr("modum/SKILL.md", sys.argv[2])', pack, '---\nname: modum\ndescription: 모둠을 짜는 순서\n---\n\n1. 모둠 수를 묻는다.\n'])
  if (process.env.SHOTS) await page.screenshot({path: path.join(process.env.SHOTS, 'skillroom.png')})
  await app.evaluate(({dialog}, file) => { dialog.showOpenDialog = async () => ({filePaths: [file]}) }, pack)
  await page.click('#skillroom .take'); const took15 = await page.waitForFunction(() => document.getElementById('memory').open && /꺼 둔 채로/.test(document.getElementById('notice').textContent), null, {timeout: 15000}).then(() => page.evaluate(() => [document.getElementById('skillroom').open, document.querySelector('#memory article').textContent, document.getElementById('notice').checkVisibility() && document.getElementById('notice').textContent]), error => [String(error)])
  if (process.env.SHOTS) await page.screenshot({path: path.join(process.env.SHOTS, 'skill-taken.png')})
  check('15. 스킬 화면에서 받은 스킬을 넣으면 배운 것에서 그 스킬이 열린다', () => { assert.equal(took15[0], false, took15[0]); assert.match(took15[1], /모둠 수를 묻는다/); assert.match(took15[2], /꺼 둔 채로 넣었습니다/) })

  {
  // 14. 긴 한글 문서. 엔진의 그림만 흉내 내고, 보이는 쪽만 그려도 찾기와 쪽 이동이 제자리로 가는지 본다
  await app.evaluate(({ipcMain}) => {
    const real = ipcMain._invokeHandlers.get('do'), line = (n, k) => `<div data-spot="${n}.${k}" class="hwpx-engine-line" style="position:absolute;top:${k * 5}mm">${n}쪽의 ${k}번째 줄${n === 47 && k === 40 ? ' 찾을말' : ''}</div>`
    const pages = name => Array.from({length: 60}, (_, n) => `<section class="hwpx-preview-page hwpx-engine-page" style="width:210mm;margin:0 auto 10mm"><div class="hwpx-engine-canvas" style="position:relative;height:297mm">${Array.from({length: 50}, (_, k) => line(n + 1, k + 1)).join('')}${n === 2 ? '<div class="hwpx-engine-table" style="position:absolute;left:30mm;top:9mm;width:264mm;height:9mm"></div>' : ''}</div></section>`).join('') + `<i id="${name === '긴 글.hwpx' ? 'one' : 'two'}"></i>`
    ipcMain._invokeHandlers.set('do', async (event, name, args) => name === 'view' && args.id === '00000012' ? {ok: {html: `<!doctype html><html><body>${pages(args.name)}</body></html>`, spots: {}, version: 1}} : real(event, name, args))
  })
  await send('change', {...kept12, id: '00000012', title: '긴 문서', messages: [], documents: ['긴 글.hwpx', '다른 글.hwpx'].map(name => ({name, versions: [{n: 1, file: `${name}/1.hwpx`, hash: '0', at: now, note: '초안'}]}))})
  await page.locator('#works button', {hasText: '긴 문서'}).click()
  const paged14 = id => page.waitForFunction(id => { const f = document.getElementById('page'); return f.dataset.at && !f.hidden && f.contentDocument.getElementById(id) }, id)
  await paged14('one')
  const far14 = () => page.evaluate(() => { const d = document.getElementById('page').contentDocument, high = d.defaultView.innerHeight; return {drawn: [...d.querySelectorAll('.hwpx-engine-line')].filter(n => n.checkVisibility({contentVisibilityAuto: true})).length, tall: d.scrollingElement.scrollHeight, over: d.scrollingElement.scrollWidth > d.scrollingElement.clientWidth, seen: [...d.querySelectorAll('.hwpx-engine-line')].filter(n => { const b = n.getBoundingClientRect(); return b.top >= 0 && b.bottom <= high }).map(n => n.dataset.spot)} })
  const first14 = await far14()
  await page.evaluate(() => { const box = document.getElementById('page').contentDocument.querySelector('.where input'); box.value = '40'; box.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true})) })
  await page.waitForTimeout(300); const jump14 = await far14()
  await page.click('#seeker'); await page.fill('#seekword', '찾을말'); await page.waitForTimeout(1500); const found14 = await far14()
  await page.keyboard.press('Escape')
  // 앞 문서는 새 문서를 다 읽을 때까지 감춘 채로 둔다
  await page.evaluate(() => { const f = document.getElementById('page'); window.old14 = []; new MutationObserver(() => { if (!f.hidden) window.old14.push(Boolean(f.contentDocument.getElementById('one'))) }).observe(f, {attributes: true, attributeFilter: ['hidden']}) })
  await page.locator('#tabs button', {hasText: '다른'}).click(); await paged14('two')
  const old14 = await page.evaluate(() => window.old14)
  check('14. 긴 한글 문서는 보이는 쪽만 그리고, 쪽 이동과 찾기는 제자리로 간다', () => {
    assert.ok(first14.drawn < 1000, `그린 줄이 많음: ${first14.drawn}`)
    assert.equal(jump14.seen[0], '40.1'); assert.ok(found14.seen.includes('47.40'), `찾은 곳이 보이지 않음: ${found14.seen}`)
    assert.equal(jump14.over, true, '종이보다 넓은 표를 옆으로 굴려 볼 수 없음'); assert.equal(jump14.tall, first14.tall); assert.equal(found14.tall, first14.tall); assert.deepEqual(old14, [false])
  })
  }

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
