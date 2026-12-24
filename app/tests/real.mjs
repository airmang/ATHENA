// 앱 창을 띄워 실제 AI로 맡기기, 말로 고치기, 짚어 고치기, 되돌리기까지 해 본다. ChatGPT 사용량이 든다.
// SCHOOL_ENGINE_HOME에 시험용 프로필을 정하고: node app/tests/real.mjs <새 결과 폴더>
import {_electron as electron} from 'playwright'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'

const out = path.resolve(process.argv[2])
if (fs.existsSync(out)) throw new Error('이미 있는 결과입니다. 새 폴더를 정하세요.')
if (!process.env.SCHOOL_ENGINE_HOME) throw new Error('평소 쓰는 기억과 스킬을 건드리지 않게 SCHOOL_ENGINE_HOME에 시험용 프로필을 정하세요.')
fs.mkdirSync(out, {recursive: true})
// SCHOOL_AGENT_APP에 설치한 아테나.exe를 적으면 저장소의 앱 대신 그것을 시험한다. 그때는 개발 도구가 보이지 않게 PATH를 비운다.
const installed = process.env.SCHOOL_AGENT_APP, {SystemRoot} = process.env
const app = await electron.launch({...(installed ? {executablePath: installed, args: []} : {args: ['app/main.cjs']}),
  env: {...process.env, ...(installed && {PATH: `${SystemRoot}\\System32;${SystemRoot}`, Path: `${SystemRoot}\\System32;${SystemRoot}`}), SCHOOL_AGENT_HOME: path.join(out, 'home')}})
const page = await app.firstWindow()
page.on('pageerror', e => console.log('화면 오류', e.message))
const shot = name => page.screenshot({path: path.join(out, name + '.png')})
const idle = () => page.waitForFunction(() => document.getElementById('status').hidden, null, {timeout: 900_000})
const say = async text => { const at = Date.now(); await page.fill('#input', text); await page.click('#send'); await page.waitForSelector('#status:not([hidden])'); return at }
const now = async () => (await page.evaluate(() => window.agent.do('list'))).find(w => w.id !== 'main')
const settle = async name => { await idle(); await page.waitForTimeout(5000); await shot(name) }

// 기안문은 에듀파인에 붙여 넣을 답변 본문이다. 앱이 알아보는 닫힌 블록만 확인한다.
async function checkTrip(work, students) {
  const find = (label, pattern) => {
    const doc = work.documents.find(d => pattern.test(d.name))
    assert.ok(doc, `${label} 파일이 없음`)
    return doc
  }
  const plan = find('계획서', /계획.*\.hwpx$/i)
  const letter = find('가정통신문', /통신문.*\.hwpx$/i)
  const sheet = find('예산표', /\.xlsx$/i)
  const slides = find('발표 자료', /\.pptx$/i)
  assert.notEqual(plan.name, letter.name, '계획서와 가정통신문이 한 파일임')
  const answer = work.messages.findLast(m => m.who === 'agent')?.text || ''
  const draft = answer.match(/^[ \t]*```기안문[ \t]*\n([^]*?)\n[ \t]*```[ \t]*$/m)?.[1]
  assert.ok(draft?.trim(), '답에 붙여 넣을 기안문 본문이 없음')

  const count = new RegExp(`(?<!\\d)${students}(?!\\d)`)
  const people = new RegExp(`(?<!\\d)${students}\\s*명`)
  const admission = students === 47 ? /(?<![\d,])305,?500(?!\d)/ : /(?<![\d,])279,?500(?!\d)/
  const total = students === 47 ? /(?<![\d,])1,?085,?500(?!\d)/ : /(?<![\d,])1,?059,?500(?!\d)/
  const checkCount = (name, text) => {
    assert.match(text, name === sheet.name ? count : people, `${name}에 학생 ${students}명이 없음`)
    // 수정 후 학생 43명과 인솔교사 4명을 합친 총인원은 여전히 47명으로 적을 수 있다.
    if (students === 43) assert.doesNotMatch(text, /학생\s*[:：]?\s*47\s*명|(?<![\d,])(?:305,?500|1,?085,?500)(?!\d)/, `${name}에 변경 전 학생 수나 금액이 남음`)
  }
  checkCount('기안문', draft)
  for (const doc of [plan, letter, sheet, slides]) {
    const {text, changes} = await page.evaluate(async ([id, name, excel]) => {
      const {html, spots, changes} = await window.agent.do('view', {id, name})
      // 엑셀의 spots에는 수식이 들어 있다. 미리보기 칸에서 계산된 값을 읽는다.
      const values = excel ? [...new DOMParser().parseFromString(html, 'text/html').querySelectorAll('td[data-spot]')].map(c => c.textContent) : Object.values(spots)
      return {text: values.join('\n'), changes}
    }, [work.id, doc.name, doc === sheet])
    checkCount(doc.name, text)
    if (students === 43) assert.ok(changes.some(c => count.test(c.after)), `${doc.name}에 인원 변경이 없음`)
    if (doc === plan || doc === sheet) {
      assert.match(text, admission, `${doc.name}의 입장료가 6,500 × ${students}이 아님`)
      assert.match(text, total, `${doc.name}의 합계가 780,000 + 6,500 × ${students}이 아님`)
      if (students === 43) {
        assert.ok(changes.some(c => admission.test(c.after)), `${doc.name}에 입장료 변경이 없음`)
        assert.ok(changes.some(c => total.test(c.after)), `${doc.name}에 합계 변경이 없음`)
      }
    }
  }
  return {plan, sheet}
}

await page.waitForTimeout(2000); if (!await page.isVisible('#new')) await page.click('[data-side=history]')
await page.waitForTimeout(3000); await page.click('#new'); await page.waitForFunction(() => document.getElementById('title').textContent === '새 일'); await page.waitForTimeout(1000)
await say('2학년 현장체험학습 운영 계획서와 가정통신문(각각 한글), 기안문(에듀파인에 붙여 넣을 글), 예산표(엑셀), 학생 안내 발표 자료(파워포인트)를 만들어 줘. 다섯 곳 모두 학생 수를 쓰고 계획서와 예산표에는 입장료 소계와 전체 예산 총액도 넣어 줘. 2027년 5월 14일 금요일 가상과학관, 학생 47명 인솔교사 4명, 버스 2대에 대당 39만원, 입장료는 학생 1인 6500원 교사는 무료. 9시 출발 3시 반 도착. 총괄은 한가온 선생님, 2학년 1반 김하늘 학생은 휠체어를 타.')
await page.waitForTimeout(60_000); await shot('1-일하는 중'); await settle('2-만듦')
await checkTrip(await now(), 47)
await say('학생이 47명에서 43명으로 줄었어. 문서 모두 맞춰 줘.'); await settle('3-말로 고침')
let work = await now()
const {plan, sheet} = await checkTrip(work, 43)
console.log(JSON.stringify(work.messages, null, 1))
const said = work.messages.findLast(m => m.who === 'agent')
assert.ok(said.numbers.some(n => /43/.test(n.after) && n.why), '숫자의 근거가 없음')
assert.ok(!/```정리|"정할 것"/.test(work.messages.map(m => m.text).join()), '정리 블록이 답에 남음')
if (!await page.isVisible('[data-side=privacy]')) await page.click('[data-side=history]')
await page.click('[data-side=privacy]'); await page.waitForSelector('#pairs td'); await shot('4-이름 짝'); await page.click('#close'); await page.click('[data-side=history]') // 개인정보 보호는 왼쪽 목록 아래에 있다. 보고 나면 목록을 다시 접는다
await page.getByRole('tab', {name: plan.name}).click(); await page.waitForTimeout(4000); await shot('5-계획서')
const spot = page.frameLocator('#page').locator('[data-spot]').filter({hasText: /43\s*명/}).first()
await spot.click(); await page.waitForFunction(() => document.querySelector('#spot small').textContent, null, {timeout: 30_000}); await shot('5-짚음')
const before = await page.evaluate(([id, name]) => window.agent.do('view', {id, name}), [work.id, plan.name])
await say('인솔교사가 5명으로 늘었어. 고쳐 줘.'); await settle('5-짚어 고침')
const after = await page.evaluate(([id, name]) => window.agent.do('view', {id, name}), [work.id, plan.name])
assert.ok(after.version > before.version && after.changes.some(c => /5\s*명/.test(c.after)), '짚은 곳을 고치지 않음')
work = await now()
await page.evaluate(([id, name, version]) => window.agent.do('restore', {id, name, version}), [work.id, sheet.name, 1])
await page.getByRole('tab', {name: sheet.name}).click(); await page.waitForTimeout(5000); await shot('6-되돌림')
const hashes = list => list.filter(d => d.name !== sheet.name).map(d => d.versions.at(-1).hash)
assert.deepEqual(hashes((await now()).documents), hashes(work.documents), '되돌리지 않은 문서가 바뀜')
work = await now()
const back = work.messages.at(-1)
assert.ok(back.differ.some(d => /47/.test(d.mine) && /43/.test(d.theirs)), '어긋난 곳을 알리지 않음')
await page.locator('#summary .ask button').first().click(); await page.waitForSelector('#status:not([hidden])'); await settle('7-맞춤')
work = await now()
const last = await page.evaluate(([id, name]) => window.agent.do('view', {id, name}), [work.id, sheet.name])
assert.ok(Object.values(last.spots).some(t => /43/.test(t)), '다른 문서에 맞추지 않음')
console.log('통과', work.messages.at(-1).text)
await app.close()
