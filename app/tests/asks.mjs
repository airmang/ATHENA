// 결과의 "정할 것"과 "확인할 것" 시험. 창을 띄우므로 독립 실행한다: node app/tests/asks.mjs (SHOTS에 폴더를 주면 그림을 남긴다)
import {_electron as electron} from 'playwright'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'asks-')), at = n => new Date(Date.now() - 600_000 + n * 1000).toISOString()
const put = (name, value) => { fs.mkdirSync(path.dirname(path.join(home, name)), {recursive: true}); fs.writeFileSync(path.join(home, name), typeof value === 'string' ? value : JSON.stringify(value)) }
put('engine/config.yaml', 'plugins:\n  enabled: [school-guard]\nmodel: {}\n')
put('engine/auth.json', {credential_pool: {'openai-codex': [{id: 'fake'}]}})
put('home/설정.json', {share: false, told: true, mode: process.env.MODE || 'light'})
const html = '<!doctype html><title>문서</title><h1>학부모 가정통신문</h1><p>2학년 과학관 진로 체험을 안내합니다.</p>'
const work = (id, title, messages, more = {}, docs = ['가정통신문.html']) => {
  for (const name of docs) { put(`home/works/${id}/판/${name}/1.html`, html); put(`home/works/${id}/결과/${name}`, html) }
  put(`home/works/${id}/work.json`, {id, session: null, ai: 'chatgpt', project: '', link: 'acp', protect: true, desk: {files: {}, sources: {}}, sent: 0, state: 'done', status: '', messages, title,
    documents: docs.map(name => ({name, versions: [{n: 1, file: `${name}/1.html`, hash: createHash('sha256').update(html).digest('hex'), at: at(1), note: '초안'}]})), created: at(0), updated: at(9), ...more})
}
const choice = (ask, label) => ({label, say: `${ask} → ${label}`}), DUE = '회신 기한을 언제로 할까요?', CALL = '담당 선생님 연락처를 적어 주시겠어요?', BUS = '버스는 몇 대로 할까요?'
const due = {ask: DUE, why: '공문에는 발송 기한만 있습니다.', choices: ['1월 8일', '1월 12일'].map(l => choice(DUE, l))}, call = {ask: CALL, why: '자료에 없었습니다.', choices: []}, bus = {ask: BUS, why: '', choices: ['2대', '3대'].map(l => choice(BUS, l))}
const fail = {kind: 'other', head: '끝내지 못했습니다', short: '엔진이 꺼짐', again: '이어서 하기', ai: 'chatgpt', at: at(3)}
const cut = [{who: 'teacher', text: '가정통신문 만들어 줘', at: at(2), sent: 1, answered: false}, {who: 'app', text: '아테나의 엔진이 꺼졌습니다. 다시 해 주세요.', fail, at: at(3)}]
work('main', '메인 대화', [{who: 'teacher', text: '안녕', at: at(0)}, {who: 'agent', text: '안녕하세요.', at: at(1)}, {who: 'work', work: '00000001', state: 'done', text: '가정통신문을 만들었습니다.', at: at(5), asks: [due, call, bus]}], {}, [])
work('00000001', '여럿 묻는 일', [...cut, {who: 'teacher', text: '이어서 해 줘.', at: at(4), sent: 2, answered: true, sensitive: true}, {who: 'agent', text: '가정통신문을 만들었습니다.', at: at(5), asks: [due, call, bus]}])
work('00000002', '하나만 묻는 일', [{who: 'teacher', text: '가정통신문 만들어 줘', at: at(2)}, {who: 'agent', text: '만들었습니다.', at: at(5), asks: [due]}])
const GO = '진행할까요?', VISIT = '사전 답사도 진행할까요?', yes = ask => ({ask, why: '', choices: ['예', '아니요'].map(l => choice(ask, l))})
work('00000004', '물음이 닮은 일', [{who: 'teacher', text: '계획서 만들어 줘', at: at(2)}, {who: 'agent', text: '만들었습니다.', at: at(5), asks: [yes(GO), yes(VISIT), call]}], {project: '체험학습'})
work('00000003', '되돌린 뒤에도 못 끝낸 일', [...cut, {who: 'agent', text: '"가정통신문.html" 문서를 버전 1 상태로 되돌렸습니다.', at: at(5)}], {state: 'failed', fail})

const app = await electron.launch({colorScheme: null, args: [...(process.platform === 'linux' ? ['--no-sandbox'] : []), 'app/main.cjs'],
  env: {...process.env, SCHOOL_AGENT_HOME: path.join(home, 'home'), SCHOOL_ENGINE_HOME: path.join(home, 'engine'), FAKE_COUNT: path.join(home, 'count'), SCHOOL_AGENT_HERMES: JSON.stringify([process.execPath, fileURLToPath(new URL('fake-acp.cjs', import.meta.url))])}})
const failed = [], check = async (name, fn) => { try { await fn(); console.log(`통과: ${name}`) } catch (e) { failed.push(name); console.log(`떨어짐: ${name} -> ${e.message.split('\n').slice(0, 6).join(' ')}`) } }
try {
  const page = await app.firstWindow(); page.setDefaultTimeout(5000)
  await app.evaluate(({BrowserWindow, ipcMain}) => {
    const w = BrowserWindow.getAllWindows()[0]; w.unmaximize(); w.setContentSize(1366, 768)
    const real = ipcMain._invokeHandlers.get('do'); globalThis.said = []
    ipcMain._invokeHandlers.set('do', (event, name, args) => name === 'say' ? (globalThis.said.push(args.text), []) : real(event, name, args))
  })
  await page.waitForSelector('#works button')
  const said = async () => { await page.waitForTimeout(400); return app.evaluate(() => globalThis.said.splice(0)) }
  const open = async title => { if (await page.isHidden('#side')) await page.click('#top [data-side=history]'); await page.locator('#works button', {hasText: title}).first().click(); await page.waitForSelector('body.result'); await page.waitForTimeout(400) }
  const shot = async name => { if (process.env.SHOTS) { await page.waitForTimeout(300); await page.screenshot({path: path.join(process.env.SHOTS, name + '.png')}) } }
  const press = async (text, key = 'Enter') => { await page.locator('.ask button', {hasText: text}).focus(); await page.keyboard.press(key) }
  const input = () => page.inputValue('#input')

  await open('여럿 묻는 일'); await page.evaluate(() => { document.getElementById('talk').scrollTop = 0 }); await shot('1-여럿')
  await check('풀린 옛 실패와 그때의 말은 "확인할 것"에서 빠지고 대화에 남는다', async () => {
    assert.equal(await page.getAttribute('#talktabs [data-tab=check]', 'aria-selected'), 'true')
    assert.equal(await page.isVisible('#messages .failed'), false); assert.equal(await page.isVisible('#messages :text("가정통신문 만들어 줘")'), false)
    assert.equal(await page.isVisible('#messages :text("민감한 내용이 들어 있습니다")'), true, '이번 말의 민감 안내는 남는다')
    await page.click('#talktabs [data-tab=chat]'); assert.equal(await page.isVisible('#messages .failed'), true); await page.click('#talktabs [data-tab=check]')
  })
  await check('정할 것이 여럿이면 누른 답이 입력칸에 모이고, 바꾸거나 거둘 수 있다', async () => {
    await press('1월 8일'); assert.deepEqual(await said(), []); assert.equal(await input(), `${DUE} → 1월 8일`)
    await press('3대', 'Space'); assert.equal(await input(), `${DUE} → 1월 8일\n${BUS} → 3대`)
    await press('1월 12일'); assert.equal(await input(), `${BUS} → 3대\n${DUE} → 1월 12일`)
    assert.deepEqual(await page.locator('.ask button[aria-pressed=true]').allTextContents(), ['1월 12일', '3대'])
    await press('3대'); assert.equal(await input(), `${DUE} → 1월 12일`); await press('3대')
  })
  await check('고르기가 없는 물음은 "답 적기"로 물음을 적어 넣고 초점을 둔다', async () => {
    await press('답 적기'); assert.equal(await page.evaluate(() => document.activeElement.id), 'input')
    await page.keyboard.type('031-000-0000'); await shot('2-모음')
    assert.equal(await input(), `${DUE} → 1월 12일\n${BUS} → 3대\n${CALL} → 031-000-0000`)
  })
  await check('보내기 한 번에 모두 간다', async () => {
    await page.keyboard.press('Enter'); await page.waitForTimeout(1500)
    if (await page.locator('dialog.check[open]').count()) await page.locator('dialog.check[open] button', {hasText: '보내기'}).last().click()
    assert.deepEqual(await said(), [`${DUE} → 1월 12일\n${BUS} → 3대\n${CALL} → 031-000-0000`])
  })
  await check('메인 대화에서 누르면 그 일을 열어 적는다', async () => {
    if (await page.isHidden('#side')) await page.click('#top [data-side=history]')
    await page.click('#main'); await page.waitForTimeout(400); await press('1월 8일'); await page.waitForTimeout(400)
    assert.equal(await page.textContent('#title'), '여럿 묻는 일'); assert.equal(await input(), `${DUE} → 1월 8일`); assert.deepEqual(await said(), [])
    assert.deepEqual(await page.locator('.ask button[aria-pressed=true]').allTextContents(), ['1월 8일'])
  })
  await open('물음이 닮은 일')
  await check('한 물음이 다른 물음의 꼬리와 같아도 저마다의 답만 바뀐다', async () => {
    const yes = page.locator('.ask button', {hasText: /^예$/}), no = page.locator('.ask button', {hasText: '아니요'})
    await yes.nth(1).click(); assert.deepEqual(await page.locator('.ask button[data-say]').evaluateAll(list => list.map(b => b.ariaPressed)), ['false', 'false', 'true', 'false'])
    await no.nth(0).click(); assert.equal(await input(), `${VISIT} → 예\n${GO} → 아니요`)
  })
  await check('"답 적기" 뒤에 다른 답을 고르고 다시 눌러도 물음이 두 번 적히지 않는다', async () => {
    await page.fill('#input', ''); await press('답 적기'); await page.locator('.ask button', {hasText: /^예$/}).nth(0).click(); await press('답 적기')
    await page.keyboard.type('031-000-0000'); assert.equal(await input(), `${CALL} → 031-000-0000\n${GO} → 예`)
  })
  await open('하나만 묻는 일')
  await check('정할 것이 하나면 누르는 대로 보낸다', async () => { await press('1월 8일'); await page.waitForTimeout(1200); assert.deepEqual(await said(), [`${DUE} → 1월 8일`]); assert.equal(await input(), '') })
  await open('되돌린 뒤에도 못 끝낸 일')
  await check('아직 풀리지 않은 실패는 뒤에 다른 안내가 와도 "확인할 것"에 남는다', async () => {
    if (await page.isVisible('#talktabs [data-tab=check]')) await page.click('#talktabs [data-tab=check]')
    assert.equal(await page.isVisible('#messages .failed'), true)
  })
} finally { await app.close(); fs.rmSync(home, {recursive: true, force: true}) }
assert.deepEqual(failed, [])
