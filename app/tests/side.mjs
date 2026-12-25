// 왼쪽 목록이 낮은 화면에서 한 번만 구르는지 보는 시험. 창을 띄우므로 독립 실행한다: node app/tests/side.mjs (SHOTS에 폴더를 주면 그림을 남긴다)
import {_electron as electron} from 'playwright'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'side-')), at = n => new Date(Date.now() - 600_000 + n * 1000).toISOString()
const put = (name, value) => { fs.mkdirSync(path.dirname(path.join(home, name)), {recursive: true}); fs.writeFileSync(path.join(home, name), typeof value === 'string' ? value : JSON.stringify(value)) }
put('engine/config.yaml', 'plugins:\n  enabled: [school-guard]\nmodel: {}\n')
put('engine/auth.json', {credential_pool: {'openai-codex': [{id: 'fake'}]}})
put('home/설정.json', {share: false, told: true, mode: process.env.MODE || 'light'})
const work = (id, title, project, n, more = {}) => put(`home/works/${id}/work.json`, {id, session: null, ai: 'chatgpt', project, link: 'acp', protect: true, desk: {files: {}, sources: {}}, sent: 0, state: 'done', status: '', title,
  messages: [{who: 'teacher', text: title, at: at(n)}, {who: 'agent', text: '했습니다.', at: at(n)}], documents: [], created: at(n), updated: at(n), ...more})
work('main', '메인 대화', '', 0)
const names = {체험학습: ['가정통신문', '운영 계획서', '버스 계약 확인표'], 과학실: ['실험 준비물 목록', '안전 점검표', '예산 요구서'], 동아리: ['활동 계획서', '학생 모집 안내문', '발표회 순서지']}
Object.entries(names).forEach(([project, list], p) => list.forEach((title, k) => work(`0000000${p * 3 + k + 1}`, title, project, 100 - p * 10 - k)))
work('000000aa', '끝내지 못한 일', '체험학습', 200, {state: 'failed', fail: {kind: 'other', short: '엔진이 꺼짐', again: '다시 하기', ai: 'chatgpt', at: at(200)}})

const app = await electron.launch({colorScheme: null, args: [...(process.platform === 'linux' ? ['--no-sandbox'] : []), 'app/main.cjs'],
  env: {...process.env, SCHOOL_AGENT_HOME: path.join(home, 'home'), SCHOOL_ENGINE_HOME: path.join(home, 'engine'), FAKE_COUNT: path.join(home, 'count'), SCHOOL_AGENT_HERMES: JSON.stringify([process.execPath, fileURLToPath(new URL('fake-acp.cjs', import.meta.url))])}})
const failed = [], check = async (name, fn) => { try { await fn(); console.log(`통과: ${name}`) } catch (e) { failed.push(name); console.log(`떨어짐: ${name} -> ${e.message.split('\n').slice(0, 6).join(' ')}`) } }
try {
  const page = await app.firstWindow(); page.setDefaultTimeout(5000)
  await app.evaluate(({BrowserWindow}) => {
    const w = BrowserWindow.getAllWindows()[0]; w.unmaximize(); w.setContentSize(1366, 768)
  })
  await page.waitForSelector('#works button')
  const size = async (w, h) => { await app.evaluate(({BrowserWindow}, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [w, h]); await page.waitForTimeout(400); await page.evaluate(() => { document.getElementById('history').scrollTop = 0 }) }
  const shot = async name => { if (process.env.SHOTS) { await page.waitForTimeout(300); await page.screenshot({path: path.join(process.env.SHOTS, name + '.png')}) } }
  // 구르는 칸과, 가리지 않고 다 보이는 일의 수
  const look = () => page.evaluate(() => {
    const boxes = ['history', 'works'].filter(id => { const e = document.getElementById(id); return /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1 })
    const whole = e => { const r = e.getBoundingClientRect(); return [r.top + 3, r.bottom - 3].every(y => e.contains(document.elementFromPoint(r.left + 20, y))) }
    return {boxes, seen: [...document.querySelectorAll('#works button[data-id]')].filter(whole).length, foot: whole(document.getElementById('prefs'))}
  })
  await size(1366, 600); await shot('1-낮은-화면'); const low = await look(); console.log(JSON.stringify(low))
  await check('낮은 화면에서 굴림은 하나이고 일이 다섯 개 넘게 보이며 설정이 늘 보인다', async () => { assert.deepEqual(low.boxes, ['history']); assert.ok(low.seen >= 5, `${low.seen}개`); assert.equal(low.foot, true) })
  await check('학교 업무를 열고 Tab으로 가면 메뉴가 모두 가리지 않고 보인다', async () => {
    await page.click('#foldmenu'); const count = await page.locator('#menu button').count()
    for (let n = 0; n < count; n++) { await page.keyboard.press('Tab'); assert.ok(await page.evaluate(() => { const e = document.activeElement, r = e.getBoundingClientRect(); return e.closest('#menu') && e.contains(document.elementFromPoint(r.left + 20, r.bottom - 3)) }), `${n + 1}째 메뉴가 가림`) }
    await shot('2-메뉴'); await page.keyboard.press('Escape'); assert.equal(await page.isVisible('#menu'), false)
  })
  await size(1366, 560)
  await check('목록이 다시 그려져도 굴린 자리가 그대로다', async () => {
    const top = () => page.evaluate(() => Math.round(document.getElementById('history').scrollTop)), was = await page.evaluate(() => { const box = document.getElementById('history'); box.scrollTop = 60; return Math.round(box.scrollTop) }); assert.ok(was > 0)
    await page.locator('#works button[data-id]').last().evaluate(b => b.click()); await page.waitForTimeout(500); assert.equal(await top(), was)
  })
  await size(1366, 1000); await shot('3-높은-화면'); const tall = await look(); console.log(JSON.stringify(tall))
  await check('높은 화면에서는 일 목록만 구른다', async () => { assert.ok(!tall.boxes.includes('history')); assert.equal(tall.foot, true) })
} finally { await app.close(); fs.rmSync(home, {recursive: true, force: true}) }
assert.deepEqual(failed, [])
