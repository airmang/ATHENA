// 창을 끄는 자리가 누를 것을 가로막지 않는지 앱을 켜서 보는 시험. 윈도는 끄는 자리의 누르기를 화면에 넘기지 않는데, 시험 도구의 누르기는 그 자리를 지나쳐 버려 눌러 보는 것만으로는 드러나지 않는다.
// 창을 띄우므로 독립 실행한다: node app/tests/drag.mjs (10초쯤)
import {_electron as electron} from 'playwright'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'drag-')), now = new Date().toISOString()
const put = (name, value) => { fs.mkdirSync(path.dirname(path.join(home, name)), {recursive: true}); fs.writeFileSync(path.join(home, name), typeof value === 'string' ? value : JSON.stringify(value)) }
put('engine/config.yaml', 'plugins:\n  enabled: [school-guard]\nmodel: {}\n'); put('engine/auth.json', {credential_pool: {'openai-codex': [{id: 'fake'}]}}); put('home/설정.json', {share: false, told: true})
put('home/works/00000001/work.json', {id: '00000001', session: null, ai: 'chatgpt', project: '', link: 'acp', protect: true, desk: {files: {}, sources: {}}, sent: 0, state: 'done', status: '', title: '안내문', messages: [{who: 'teacher', text: '안내문 만들어 줘', at: now}], documents: [], created: now, updated: now})
const app = await electron.launch({args: [...(process.platform === 'linux' ? ['--no-sandbox'] : []), 'app/main.cjs'],
  env: {...process.env, SCHOOL_AGENT_HOME: path.join(home, 'home'), SCHOOL_ENGINE_HOME: path.join(home, 'engine'), FAKE_COUNT: path.join(home, 'count'), SCHOOL_AGENT_HERMES: JSON.stringify([process.execPath, fileURLToPath(new URL('fake-acp.cjs', import.meta.url))])}})
const gone = new Promise(resolve => app.process().once('exit', resolve))
try {
  const page = await app.firstWindow(); page.setDefaultTimeout(5000); await page.waitForSelector('#works button')
  // 끄는 자리는 겹친 순서를 따지지 않으므로, 보이는 단추가 끄는 자리로 물려받았는지와 떠 있는 것 아래에 끄는 자리가 남았는지를 함께 본다
  const blocked = () => page.evaluate(() => {
    const drags = e => getComputedStyle(e).getPropertyValue('-webkit-app-region') === 'drag', shown = [...document.querySelectorAll('body *')].filter(e => e.checkVisibility({visibilityProperty: true}))
    const over = document.querySelector(':popover-open, dialog:modal')
    return shown.filter(e => drags(e) && (over || e.matches('button, a, input, select, textarea, summary, [tabindex]'))).map(e => e.id || e.className || e.tagName)
  })
  assert.deepEqual(await blocked(), [], '처음 화면')
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#top')).getPropertyValue('-webkit-app-region')), 'drag', '평소에는 맨 위 줄을 끌어 창을 옮긴다')
  assert.equal(await page.evaluate(() => { const plan = document.querySelector('#plan'), was = plan.hidden; plan.hidden = false; const region = getComputedStyle(plan).getPropertyValue('-webkit-app-region'); plan.hidden = was; return region }), 'no-drag', '"지금 하는 일"을 펼친 자리')
  await page.click('#foldmenu'); assert.deepEqual(await blocked(), [], '"업무" 메뉴를 연 화면')
  await page.click('#menu #term'); await page.waitForSelector('#duties[open]'); assert.deepEqual(await blocked(), [], '"맡은 일" 화면')
  await page.evaluate(() => { const box = document.createElement('dialog'); document.body.append(box); box.showModal() }); assert.deepEqual(await blocked(), [], '가운데 창을 띄운 화면')
  console.log('통과')
} finally { await app.evaluate(({app}) => { app.exit() }).catch(() => {}); await Promise.race([gone, new Promise(r => setTimeout(r, 10_000))]); fs.rmSync(home, {recursive: true, force: true, maxRetries: 5, retryDelay: 300}) }
