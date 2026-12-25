// 0.2.0까지의 기본 도구 넷은 적어 둔 기록이 있는 교사에게만 남는다. 그 넷을 앱에서 켜서 쓴다: node app/tests/samples.mjs [그림을 둘 폴더]. 사람은 모두 지어냈고 AI는 가짜다.
import {createRequire} from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
const {_electron} = createRequire(import.meta.url)('playwright')
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), home = fs.mkdtempSync(path.join(os.tmpdir(), 'samples-')), shots = process.argv[2]
const put = (name, value) => { const file = path.join(home, name); fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value)) }
put('engine/config.yaml', 'plugins:\n  enabled: [school-guard]\nmodel: {}\n'); put('engine/auth.json', {credential_pool: {'openai-codex': [{id: 'fake'}]}}); put('home/설정.json', {share: false, told: true})
const names = ['강하늘', '김민준', '김민준', '박서연', '이도윤', '최지우'], people = group => names.map((name, k) => ({name, no: k + 1, number: `1${group}0${k + 1}`}))
put('home/학생 명단.json', {lists: [{id: 'a', name: '1반.xlsx', group: '1학년 1반', at: '', year: 2026, people: people(1)}, {id: 'b', name: '2반.xlsx', group: '1학년 2반', at: '', year: 2026, people: people(2).slice(3)}], words: []})
// 새로 붙이지는 못하므로, 앞 판에서 붙여 적어 둔 것처럼 놓는다
const samples = ['상담 기록', '제출물 확인', '관찰 기록', '세특 점검'], idOf = key => 's' + createHash('sha256').update(key).digest('hex').slice(0, 16)
put('home/페이지.json', samples.map(key => ({id: idOf(key), kind: 'sample', key, name: key}))); for (const key of samples) put(`home/페이지/${idOf(key)}/저장소.json`, {})
// 써 둔 세특과, 아테나가 만든 것처럼 놓아 둔 점검 결과
const mine = path.join(home, '정보 세특.xlsx'), made = path.join(home, 'home/works/00000031/판/세특 점검 결과.xlsx/1.xlsx'); fs.mkdirSync(path.dirname(made), {recursive: true})
execFileSync('uv', ['run', '--directory', path.join(root, 'app/engine'), 'python', '-c', `
import sys
from openpyxl import Workbook
for path, rows in ((sys.argv[1], [["2학년 1학기 정보"], [], ["반", "번호", "성명", "과목", "세부능력 및 특기사항"], ["1", 1, "강하늘", "정보", "두 가지 정렬 방법의 비교 횟수를 재어 표로 정리하고, 자료가 많아질수록 차이가 커지는 까닭을 설명함."], ["1", 2, "김민준", "정보", "교내 대회에서 수상한 경험을 바탕으로 Python 프로그램을 만들어 발표함."], ["1", 3, "박서연", "정보", "설문 자료를 정리하여 막대그래프로 나타내고 빠진 값을 어떻게 다룰지 의견을 냄."]]),
                   (sys.argv[2], [["줄", "이름", "검토할 점"], [3, "박서연", "무엇을 맡았는지 드러나지 않습니다."], [1, "다른 사람", "붙으면 안 되는 의견"]])):
    book = Workbook()
    for row in rows: book.active.append(row)
    book.save(path)
`, mine, made], {stdio: 'pipe'})
const at = new Date().toISOString()
// 맡긴 자료가 이 일에 들어 있어야 그 일의 결과로 본다
const given = key => put(`home/works/00000031/자료/점검할 세특 ${key}.csv`, '줄,이름')
put('home/works/00000031/work.json', {id: '00000031', session: null, ai: 'chatgpt', project: '세특', link: 'acp', protect: true, desk: {files: {}, sources: {}}, sent: 0, state: 'done', status: '', messages: [{who: 'teacher', text: '점검해 줘', at}, {who: 'agent', text: '점검했습니다.', at}],
  documents: [{name: '세특 점검 결과.xlsx', versions: [{n: 1, file: '세특 점검 결과.xlsx/1.xlsx', hash: createHash('sha256').update(fs.readFileSync(made)).digest('hex'), at, note: '점검'}]}], created: at, updated: at, title: '정보 세특 점검'})
const app = await _electron.launch({cwd: root, args: ['--no-sandbox', 'app/main.cjs'], env: {...process.env, SCHOOL_AGENT_HOME: path.join(home, 'home'), SCHOOL_ENGINE_HOME: path.join(home, 'engine'), FAKE_COUNT: path.join(home, 'count'), SCHOOL_AGENT_HERMES: JSON.stringify([process.execPath, path.join(root, 'app/tests/fake-acp.cjs')])}})
let failed = 0
const check = async (name, f) => { try { await f(); console.log('ok  ', name) } catch (error) { failed++; console.log('FAIL', name, error.message) } }
try {
  const page = await app.firstWindow(); page.setDefaultTimeout(15000)
  await app.evaluate(({BrowserWindow}) => { const win = BrowserWindow.getAllWindows()[0]; win.unmaximize(); win.setContentSize(1360, 840) })
  // 견본은 따로 된 창 안의 틀에서 돈다
  const run = code => app.evaluate(({BrowserWindow}, code) => BrowserWindow.getAllWindows()[0].contentView.children.at(-1).webContents.mainFrame.frames[0].executeJavaScript(code, true), `(async () => { const q = s => document.querySelector(s), press = text => { const b = [...document.querySelectorAll('button')].find(b => b.textContent === text || b.textContent.startsWith(text + ' (')); if (!b) throw new Error('단추 없음: ' + text); b.click() }, pause = ms => new Promise(r => setTimeout(r, ms)), until = async f => { for (let k = 0; k < 50; k++) { if (f()) return; await pause(100) } throw new Error('기다려도 안 됨: ' + f) }; ${code} })()`)
  const shot = async name => { if (!shots) return; const data = await app.evaluate(async ({BrowserWindow}) => (await BrowserWindow.getAllWindows()[0].contentView.children.at(-1).webContents.capturePage()).toPNG().toString('base64')); fs.writeFileSync(path.join(shots, name + '.png'), Buffer.from(data, 'base64')) }
  const open = async key => { if (!await page.isVisible('#addpage')) await page.click('#top [data-side=history]').catch(() => {}); await page.locator('#mypages button[data-id]', {hasText: key}).first().click(); await page.waitForSelector('#pageview:not([hidden]) #toolbox:not([hidden])'); await page.waitForTimeout(1500) }
  // 켜지는 동안 새 일을 누르면, 다 켜진 뒤에도 그 자리에 남는다(보낸 말이 메인 대화로 가지 않게)
  await page.evaluate(() => new Promise(done => { const wait = setInterval(() => { const button = document.querySelector('#new'); if (button?.onclick) { clearInterval(wait); button.click(); done() } }, 1) }))
  await page.waitForTimeout(2500)
  await check('켜지는 동안 고른 새 일이 첫 화면으로 바뀌지 않는다', async () => assert.equal(await page.getAttribute('#new', 'aria-current'), 'true'))

  await open('상담 기록')
  await check('상담 기록: 명단이 여럿이면 고르게 하고, 같은 이름은 번호를 붙여 가른다', async () => assert.deepEqual(await run(`press('학생 명단에서 가져오기'); await until(() => q('#told button')); press('1학년 1반'); return JSON.parse(localStorage.getItem('counsel')).students`), ['강하늘', '김민준 1102', '김민준 1103', '박서연', '이도윤', '최지우'])); await shot('상담')

  await check('내 도구와 붙이기 화면은 기본 도구를 권하지 않고, 말로 새로 만들기를 보인다', async () => {
    if (!await page.isVisible('#mine')) await page.click('#foldmenu')
    await page.click('#mine'); await page.waitForSelector('#docs[open]'); assert.deepEqual(await page.locator('#docs .list button b').allTextContents(), ['말로 새로 만들기'])
    if (shots) await page.screenshot({path: path.join(shots, '내 도구.png')})
    await page.click('#addpage'); await page.waitForSelector('#pagepick[open]'); assert.equal(await page.locator('#pagepick [data-at^="sample:"]').count(), 0); assert.doesNotMatch(await page.textContent('#pagepick'), /기본 도구/)
    if (shots) await page.screenshot({path: path.join(shots, '붙이기.png')})
    await page.click('#mine'); await page.click('#docs [data-at="new"]'); assert.equal(await page.inputValue('#input'), '화면 도구 만들어 줘. '); await page.fill('#input', '')
  })

  await open('제출물 확인')
  await check('제출물 확인: 이름을 누르면 냄으로 바뀌고 안 낸 학생이 남는다', async () => {
    const seen = await run(`press('학생 명단에서 가져오기'); await until(() => q('#told button')); press('1학년 1반'); press('학생 명단에서 가져오기'); await until(() => q('#told button')); press('1학년 2반')
      q('#title').value = '현장체험학습 동의서'; q('#due').value = '2026-01-02'; q('#group').value = '1학년 1반'; q('#add').requestSubmit()
      const all = document.querySelectorAll('#marks button').length; for (const k of [0, 1, 3]) document.querySelectorAll('#marks button')[k].click()
      return {all, left: q('#left').textContent, first: document.querySelector('#marks button').textContent}`)
    assert.deepEqual(seen, {all: 6, left: '3 김민준, 이도윤, 최지우', first: '1 강하늘늦게 냄'})
  })
  await check('제출물 확인: 안 낸 학생 이름을 복사한다', async () => { await run(`press('안 낸 학생 이름 복사'); await pause(200)`); assert.equal(await app.evaluate(({clipboard}) => clipboard.readText().trim()), '3 김민준, 이도윤, 최지우') }); await shot('제출물')

  await open('관찰 기록')
  await check('관찰 기록: 적은 것이 학생별로 세어지고 기록 없는 학생만 고를 수 있다', async () => {
    const seen = await run(`press('학생 명단에서 가져오기'); await until(() => q('#told button')); press('1학년 1반')
      const write = async (k, subject, text) => { q('#who').selectedIndex = k; q('#subject').value = subject; q('#text').value = text; q('#record').requestSubmit(); await pause(20) }
      await write(0, '통합과학', '측정값이 튀는 까닭을 먼저 묻고, "다시 재자"고 함'); await write(2, '통합과학', '모둠의 자료를 표로 정리함'); await write(2, '정보', '반복문을 함수로 묶음')
      q('#none').checked = true; q('#none').oninput(); return {left: [...document.querySelectorAll('#students button')].map(b => b.textContent), hand: q('#hand').textContent, list: document.querySelectorAll('#list article').length}`)
    assert.deepEqual(seen, {left: ['모두', '2 김민준', '4 박서연', '5 이도윤', '6 최지우'], hand: '세특 맡기기', list: 3})
  })
  await check('관찰 기록: 과목이 여럿이면 먼저 고르라고 한다', async () => assert.match(await run(`press('세특 맡기기'); await pause(200); return q('#handed').textContent`), /어느 과목/)); await shot('관찰')
  await run(`q('#only').value = '통합과학'; q('#only').oninput(); press('통합과학 세특 맡기기')`); await page.waitForSelector('#pageview', {state: 'hidden'}); await page.waitForTimeout(2500)
  if (shots) await page.screenshot({path: path.join(shots, '맡기기.png')})
  await check('관찰 기록: 새 일에 자료로 들어가고 할 말이 적히며, 보내지는 않는다', async () => {
    assert.match(await page.inputValue('#input'), /통합과학 세특 초안/); assert.match(await page.textContent('body'), /통합과학 관찰 기록\.csv/); assert.deepEqual(fs.readdirSync(path.join(home, 'home/works')).filter(n => fs.existsSync(path.join(home, 'home/works', n, 'work.json'))), ['00000031', 'main'])
    const find = folder => fs.readdirSync(folder, {withFileTypes: true, recursive: true}).filter(e => e.isFile() && e.name === '통합과학 관찰 기록.csv').map(e => path.join(e.parentPath, e.name)), text = fs.readFileSync(find(home)[0], 'utf8')
    assert.equal(text.split('\r\n')[0], '\ufeff학번,반,번호,이름,과목,날짜,본 것'); assert.match(text, /1101,1학년 1반,1,강하늘,통합과학,[\d-]+,"측정값이 튀는 까닭을 먼저 묻고, ""다시 재자""고 함"/); assert.match(text, /1102,1학년 1반,2,김민준,통합과학,,\r\n/); assert.equal(text.trim().split('\r\n').length, 7)
  })

  await page.click('#input'); await page.fill('#input', '')
  await open('세특 점검'); await app.evaluate(({dialog}, file) => { dialog.showOpenDialog = async () => ({canceled: false, filePaths: [file]}) }, mine)
  await check('세특 점검: 근거 칸이 없는 엑셀을 넣으면 학생, 세특, 점검 결과가 나란히 나온다', async () => {
    const seen = await run(`press('세특 엑셀 고르기'); await until(() => q('#students button')); document.querySelectorAll('#students button')[1].click()
      const box = s => q(s).getBoundingClientRect(), [a, b, c] = ['#students', '#text', '#found'].map(box); return {names: [...document.querySelectorAll('#students li')].map(li => li.textContent), marks: [...document.querySelectorAll('#text mark')].map(m => m.textContent), row: a.right <= b.left && b.right <= c.left, found: document.querySelectorAll('#found p').length}`)
    assert.deepEqual(seen, {names: ['1-1 강하늘', '1-2 김민준볼 곳 2', '1-3 박서연'], marks: ['대회', '수상', 'Python'], row: true, found: 2})
  }); await shot('세특점검')
  await check('세특 점검: 아테나에게 맡기면 줄 번호와 함께 새 일의 자료가 된다', async () => {
    await run(`press('아테나에게 내용도 점검 맡기기')`); await page.waitForSelector('#pageview', {state: 'hidden'}); await page.waitForTimeout(500)
    assert.match(await page.inputValue('#input'), /세특 점검 결과\.xlsx/); assert.match(await page.textContent('body'), /점검할 세특 \S+\.csv/)
  })
  await check('세특 점검: 돌아온 의견은 줄과 이름이 모두 맞는 학생에게만 붙는다', async () => {
    await page.locator('#mypages button', {hasText: '세특 점검'}).first().click(); await page.waitForTimeout(1500)
    // 이 세특을 맡긴 일이 아직 끝나지 않았으면, 다른 과목을 맡긴 일의 결과가 있어도 붙이지 않는다
    const early = await run(`press('아테나의 점검 결과 가져오기'); await until(() => !q('#told').hidden); const told = q('#told').textContent; q('#told').hidden = true; return {told, key: JSON.parse(localStorage.getItem('written')).asked}`)
    assert.match(early.told, /아직 점검 결과가 없습니다/); given(early.key)
    const seen = await run(`press('아테나의 점검 결과 가져오기'); await until(() => !q('#told').hidden); document.querySelectorAll('#students button')[2].click(); return {told: q('#told').textContent, names: [...document.querySelectorAll('#students small')].map(s => s.textContent), found: q('#found').textContent}`)
    assert.match(seen.told, /1명의 의견을 붙였습니다.*1건은 붙이지/); assert.deepEqual(seen.names, ['', '볼 곳 2', '볼 곳 1']); assert.match(seen.found, /무엇을 맡았는지/)
  }); await shot('세특점검2')
} catch (error) { failed++; console.log('FAIL', error.message) }
await Promise.race([app.close(), new Promise(done => setTimeout(done, 5000))]); process.exit(failed ? 1 : 0)
