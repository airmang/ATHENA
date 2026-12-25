// 처음 이어 두기(학사일정 인증키, 교시 시각) 시험. 창을 띄우므로 독립 실행한다: node app/tests/setup.mjs (SHOTS에 폴더를 주면 그림을 남긴다)
import {_electron as electron} from 'playwright'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'setup-'))
const put = (name, value) => { fs.mkdirSync(path.dirname(path.join(home, name)), {recursive: true}); fs.writeFileSync(path.join(home, name), typeof value === 'string' ? value : JSON.stringify(value)) }
put('engine/config.yaml', 'plugins:\n  enabled: [school-guard]\nmodel: {}\n')
put('engine/auth.json', {credential_pool: {'openai-codex': [{id: 'fake'}]}})
put('home/설정.json', {share: false, told: true, mode: process.env.MODE || 'light'})
const monday = (d => { d.setDate(d.getDate() + 1 - d.getDay()); return d.toLocaleDateString('sv-SE') })(new Date())
put('home/학사일정.json', {school: {office: 'J10', code: '1', name: '가나중학교', place: '경기도 가나시'}, at: new Date().toISOString(), events: []}) // 인증키만 없다

const app = await electron.launch({colorScheme: null, args: [...(process.platform === 'linux' ? ['--no-sandbox'] : []), 'app/main.cjs'],
  env: {...process.env, SCHOOL_AGENT_HOME: path.join(home, 'home'), SCHOOL_ENGINE_HOME: path.join(home, 'engine'), FAKE_COUNT: path.join(home, 'count'), SCHOOL_AGENT_HERMES: JSON.stringify([process.execPath, fileURLToPath(new URL('fake-acp.cjs', import.meta.url))])}})
const failed = [], check = async (name, fn) => { try { await fn(); console.log(`통과: ${name}`) } catch (e) { failed.push(name); console.log(`떨어짐: ${name} -> ${e.message.split('\n').slice(0, 6).join(' ')}`) } }
try {
  const page = await app.firstWindow(); page.setDefaultTimeout(5000)
  await app.evaluate(({BrowserWindow, ipcMain, shell}, MONDAY) => {
    const w = BrowserWindow.getAllWindows()[0]; w.unmaximize(); w.setContentSize(1366, 768)
    shell.openExternal = async url => { globalThis.opened = url }
    const real = ipcMain._invokeHandlers.get('do'), lesson = {day: 1, period: 1, class: '2-1', subject: '과학'}
    ipcMain._invokeHandlers.set('do', async (event, name, args) => { const out = await real(event, name, args); return name === 'today' ? {ok: {...out.ok, clock: {found: true, teachers: ['가선생'], teacher: '가선생', at: Date.now(), weeks: [{monday: MONDAY, known: true, hours: [7, 7, 6, 7, 7], periods: 7, lessons: [lesson]}]}}} : out })
  }, monday)
  const shot = async name => { if (process.env.SHOTS) { await page.waitForTimeout(300); await page.screenshot({path: path.join(process.env.SHOTS, name + '.png')}) } }
  const wait = ms => page.waitForTimeout(ms), values = () => page.locator('#bells input').evaluateAll(list => list.map(i => i.value))
  await page.waitForSelector('#today')

  await check('인증키 받는 곳을 키보드로 눌러 브라우저로 연다', async () => {
    await page.click('#foldmenu'); await page.click('#year'); await page.click('#calendar .folder'); await page.waitForSelector('#calendar form:visible'); await shot('1-학사일정')
    await page.focus('#neis'); await page.keyboard.press('Tab'); await page.keyboard.press('Enter'); await wait(300)
    assert.equal(await app.evaluate(() => globalThis.opened), 'https://open.neis.go.kr/'); assert.equal(await page.isVisible('#calendar'), true)
    await page.click('#calendar .back')
  })
  await page.click('#today'); await page.locator('#board button', {hasText: /^교시 시각/}).first().click(); await page.waitForSelector('#bells[open]')
  await check('1교시를 적으면 점심 앞까지 채운다', async () => {
    assert.equal(await page.inputValue('#bells select'), '45', '정해 둔 학교가 중학교면 45분')
    await page.keyboard.type('0850AM'); await wait(100); await shot('2-1교시')
    assert.deepEqual(await values(), ['08:50', '09:45', '10:40', '11:35', '', '', ''])
  })
  await check('5교시를 적으면 그 뒤를 채우고, 고친 칸은 길이를 바꿔도 그대로다', async () => {
    await page.fill('#bells label:nth-child(5) input', '13:20'); await page.fill('#bells label:nth-child(3) input', '10:50'); await page.selectOption('#bells select', '50'); await shot('3-채움')
    assert.deepEqual(await values(), ['08:50', '09:50', '10:50', '11:50', '13:20', '14:20', '15:20'])
  })
  await check('저장한 시각은 다시 열어도 그대로다', async () => {
    await page.click('#bells .row button'); await page.waitForSelector('#bells[open]', {state: 'detached'}).catch(() => {}); await wait(300)
    await page.locator('#board button', {hasText: /^교시 시각/}).first().click(); assert.deepEqual(await values(), ['08:50', '09:50', '10:50', '11:50', '13:20', '14:20', '15:20'])
    await page.fill('#bells label:nth-child(1) input', '09:00'); assert.deepEqual((await values()).slice(0, 2), ['09:00', '09:50'])
  })
  await check('지우고 저장한 칸은 다시 열어 길이를 바꿔도 빈 채로 둔다', async () => {
    await page.fill('#bells label:nth-child(7) input', ''); await page.click('#bells .row button'); await wait(500)
    await page.locator('#board button', {hasText: /^교시 시각/}).first().click(); await page.selectOption('#bells select', '45'); assert.equal((await values())[6], '')
  })
  await check('일부만 적어 둔 교시 시각도 다시 열어 적으면 그 뒤를 채운다', async () => {
    for (const k of [2, 3, 4, 5, 6, 7]) await page.fill(`#bells label:nth-child(${k}) input`, '')
    await page.fill('#bells label:nth-child(1) input', '08:50'); await page.click('#bells .row button'); await wait(500); await page.locator('#board button', {hasText: /^교시 시각/}).first().click()
    await page.fill('#bells label:nth-child(5) input', '13:20'); assert.deepEqual(await values(), ['08:50', '', '', '', '13:20', '14:15', '15:10'])
  })
  await check('비워 둔 끝 교시는 1교시만 고쳐서는 채우지 않는다', async () => {
    for (const [k, v] of [[2, '09:50'], [3, '10:50'], [4, '11:50'], [6, '14:15'], [7, '']]) await page.fill(`#bells label:nth-child(${k}) input`, v)
    await page.click('#bells .row button'); await wait(500); await page.locator('#board button', {hasText: /^교시 시각/}).first().click()
    await page.fill('#bells label:nth-child(1) input', '08:40'); assert.equal((await values())[6], '')
  })
} finally { await app.close(); fs.rmSync(home, {recursive: true, force: true}) }
assert.deepEqual(failed, [])
