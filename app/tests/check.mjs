// 자료를 살피는 동안의 화면. 가리개의 답을 한 번씩 풀어 준다. node app/tests/check.mjs
import {chromium} from 'playwright'
import assert from 'node:assert/strict'

const browser = await chromium.launch({executablePath: process.env.CHROMIUM || undefined, args: ['--allow-file-access-from-files']})
try {
  const page = await browser.newPage({offline: true})
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.setDefaultTimeout(4000)
  // 보낸 것은 화면 밖에 적는다. 화면을 새로 고쳐도 지워지지 않아 새로 고치기 앞뒤의 start와 say를 모두 센다.
  const sent = []
  await page.exposeFunction('record', (name, a) => { sent.push({name, ...a}) })
  await page.addInitScript(() => {
    const works = ['main', '첫째', '둘째'].map(id => ({id, title: id, project: '', protect: true, state: 'done', documents: [], messages: [], updated: new Date().toISOString()}))
    works[1].messages = [{who: 'agent', at: works[1].updated, text: '학급', asks: [{ask: '몇 반인가요?', choices: [{label: '반 고르기', say: '삼 반'}]}]}]
    works.push({...works[0], id: '셋째', title: '셋째', documents: [{name: '표.xlsx', versions: [{n: 1}]}]})
    window.ask = []; window.gates = []; window.lines = []
    window.agent = {
      onShow: show => show('main'), onFiles() {}, onChange() {}, onSaying() {}, onPrefs() {}, onPane() {}, onNotice() {},
      async do(name, a) {
        if (name === 'underline') return new Promise((resolve, reject) => lines.push({a: structuredClone(a), resolve, reject}))
        if (name === 'pick') return ['합성.txt']
        if (name === 'sift') return {files: a.files, why: ''}
        if (name === 'keepDrafts') { window.drafts = structuredClone(a.list); sessionStorage.setItem('drafts', JSON.stringify(a.list)) }
        if (name === 'drafts') return JSON.parse(sessionStorage.getItem('drafts')) || [['첫째', {text: '', files: [], free: ['봄빛', '나무']}]]
        if (name === 'rosterWord') return {listed: [a.word]}
        if (name === 'toSee') return !!a.files.length
        if (name === 'check') {
          ask.push(structuredClone(a))
          const gone = await new Promise((yes, no) => gates.push(error => error && error !== 'gone' ? no(new Error(error)) : yes(error)))
          if (gone) return {gone: true}
          return {seal: a.at, text: '', ai: '합성', scanned: [], refused: [], pairs: [], marks: [],
            files: [{name: '합성.txt', people: 1, text: '하늘과 구름'}], questions: [...(a.hide.includes('하늘') ? [] : [{word: '하늘', context: '하늘과 구름'}]), ...(window.split ? [{word: '강솔 / 빛', context: '표.xlsx · 담당 강솔빛 확인', key: '강솔 / 빛 · 표.xlsx · 담당 강솔빛 확인', split: true}, {word: '강솔 / 빛', context: '명단.xlsx · 강솔빛', key: '강솔 / 빛 · 명단.xlsx · 강솔빛', split: true}] : [])], remaining: a.hide.includes('하늘') ? ['하늘'] : []}
        }
        if (name === 'say' || name === 'start') {
          await record(name, structuredClone(a))
          if (window.fail) throw new Error('확정 실패')
          return name === 'start' ? '둘째' : []
        }
        return ({list: works, ais: [{id: 'chatgpt', name: '합성', state: 'on', now: true}], prefs: {zooms: []}, news: {list: []}, roster: {lists: [], words: []}})[name] || []
      }
    }
  })
  await page.goto(new URL('../index.html', import.meta.url).href)
  const click = s => page.click(s), open = id => click('#works [data-id="' + id + '"]')
  const run = error => page.evaluate(error => gates.shift()(error), error)
  const ask = () => page.evaluate(() => ask.map(a => a.id))
  const send = async text => { await page.fill('#input', text); await click('#send') }
  const text = () => page.inputValue('#input')
  const input = page.locator('#input'), marks = page.locator('#under u')
  const pause = () => page.waitForTimeout(400)
  const answer = spans => page.evaluate(spans => lines.shift().resolve({spans}), spans)
  // 화면이 하던 일을 마친 뒤에 지금까지 보낸 것을 모두 본다. 실패한 것도 센다.
  const calls = async () => { await page.evaluate(() => new Promise(done => setTimeout(done, 50))); return sent.map(({name, id, text}) => [name, id, text]) }
  await click('#new')
  await page.evaluate(() => document.getElementById('protect').click())
  await input.fill('구름 하늘')
  await pause()
  assert.equal(await page.evaluate(() => lines.length), 0)
  await page.evaluate(() => document.getElementById('protect').click())
  await click('#close')
  await input.dispatchEvent('compositionstart')
  await input.fill('구름 바다')
  await pause()
  assert.equal(await page.evaluate(() => lines.length), 0)
  await input.dispatchEvent('compositionend')
  await pause()
  assert.equal(await page.evaluate(() => lines[0]?.a.text), '구름 바다')
  await input.fill('구름 바람'); await pause()
  await input.fill('구름 하늘'); await pause()
  assert.equal(await page.evaluate(() => lines.length), 1)
  await answer([[0, 2, '구름']])
  assert.equal(await marks.count(), 0)
  await page.waitForFunction(() => lines[0]?.a.text === '구름 하늘')
  await click('#main')
  await answer([[0, 2, '구름']])
  assert.equal(await marks.count(), 0)
  await click('#new'); await pause()
  await answer([[0, 2, '구름']])
  await page.setViewportSize({width: 1170, height: 720})
  await page.waitForTimeout(100)
  assert.equal(await input.evaluate(e => document.querySelector('#under').clientWidth === e.clientWidth), true)
  const rect = await marks.boundingBox()
  await page.mouse.move(rect.x + 5, rect.y + 5)
  assert.match(await input.getAttribute('title'), /밑줄/)
  await page.mouse.click(rect.x + 5, rect.y + 5)
  await click('#form button:text-is("그대로 두기")')
  await input.focus()
  await input.evaluate(e => e.setSelectionRange(3, 5))
  await input.dispatchEvent('keyup')
  await page.keyboard.press('Tab')
  assert.equal(await page.evaluate(() => document.activeElement.textContent), '가리기')
  await page.keyboard.press('Enter')
  assert.deepEqual(await page.evaluate(() => drafts.find(([s]) => s === null)[1].free), ['구름'])
  assert.deepEqual(await page.evaluate(() => drafts.find(([s]) => s === null)[1].hide), ['하늘'])
  // 한 낱말로 고른 것이 아니면(한 글자, 40자 넘음, 줄바꿈) 가리기 단추를 띄우지 않는다
  for (const [text, shown] of [['가', false], ['가'.repeat(41), false], ['하늘\n바다', false], ['가'.repeat(40), true]]) {
    await input.fill(text); await page.keyboard.press('Control+a')
    assert.equal(await page.isVisible('#word'), shown, text)
  }
  await pause(); await answer([])
  await input.fill('하늘\n'.repeat(40)); await pause()
  await answer([[0, 2, null]])
  await input.evaluate(e => { e.scrollTop = 120 })
  await page.waitForFunction(() => document.querySelector('#under').scrollTop === 120)
  await input.evaluate(e => { e.scrollTop = 0; e.setSelectionRange(1, 1) })
  await input.dispatchEvent('keyup')
  await click('#form button:text-is("그대로 두기")')
  assert.match(await page.textContent('#notice'), /그대로 둘 수 없/)
  await click('#notice button')
  await input.evaluate(e => {
    e.value = '앞줄\n'.repeat(3000) + '끝자리'
    e.dispatchEvent(new Event('input'))
    e.scrollTop = e.scrollHeight
  })
  await pause()
  const tail = await page.evaluate(() => lines[0].a.text)
  assert.ok(tail.endsWith('끝자리') && tail.length <= 2048)
  await answer([[tail.length - 3, tail.length, '끝자리']])
  assert.equal(await marks.textContent(), '끝자리')
  assert.equal(await input.evaluate(e => e.scrollTop === document.querySelector('#under').scrollTop), true)
  await input.evaluate(e => { e.scrollTop = 0 })
  await pause()
  assert.ok(await page.evaluate(() => lines[0].a.text.startsWith('앞줄')))
  await answer([[0, 2, '앞줄']])
  assert.equal(await marks.textContent(), '앞줄')
  await click('#main')
  assert.equal(await marks.count(), 0)
  await input.fill('구름')
  await pause()
  await page.evaluate(() => lines.shift().reject(new Error('밑줄 실패')))
  assert.equal(await page.isVisible('#notice'), false)
  await input.fill('구름 바람')
  await pause()
  await page.evaluate(() => document.getElementById('names').click())
  await page.fill('#roster form input', '합성'); await click('#roster form button'); await click('#roster .back')
  await answer([[0, 2, '구름']])
  assert.equal(await marks.count(), 0)
  await page.waitForFunction(() => lines.length === 1)
  await click('#send')
  const all = [['say', 'main', '구름 바람']]
  assert.deepEqual(await calls(), all)
  await answer([[0, 2, '구름']])
  assert.equal(await marks.count(), 0)
  assert.deepEqual(errors, [])
  await page.evaluate(() => sessionStorage.removeItem('drafts'))
  await page.reload()
  await click('#attach')
  assert.deepEqual(errors, [])
  assert.deepEqual(await ask(), ['main'])
  assert.match(await page.textContent('#files'), /학생 명단을 넣어 두면 덜 놓칩니다/)
  await click('#files button:text-is("닫기")')
  await open('첫째'); await click('#attach'); await open('둘째'); await click('#attach')
  assert.deepEqual(await ask(), ['main'])
  await send('세 번째 말')
  assert.equal(await text(), '')
  assert.deepEqual(await page.evaluate(() => drafts.find(([seat]) => seat === '둘째')[1].files), ['합성.txt'])
  assert.match(await page.textContent('#form'), /살피는 중, 끝나면 보냅니다/)
  await run()
  assert.deepEqual(await ask(), ['main', '둘째'])
  await click('button:has-text("거두기")')
  assert.equal(await text(), '세 번째 말')
  await run()
  assert.deepEqual(await calls(), all)
  await open('첫째'); await click('#files button[title$="빼기"]'); await run()
  assert.equal(await page.textContent('#files'), '')
  await click('#main')
  await click('#files button:has-text("확인할 말 1개")')
  await click('.check.own button:text-is("이름 아님")')
  assert.deepEqual(await page.evaluate(() => drafts.find(([s]) => s === 'main')[1].ignored), ['하늘'])
  await page.evaluate(() => {
    const pre = document.querySelector('.check.own pre')
    getSelection().setBaseAndExtent(pre.firstChild, 4, pre.firstChild, 6)
    pre.dispatchEvent(new MouseEvent('mouseup', {bubbles: true}))
  })
  await click('.check.own button:text-is("이 말 가리기")')
  await click('.check.own button:text-is("닫기")')
  await send('보낼 말'); await open('둘째'); await run()
  assert.equal(await text(), '세 번째 말')
  all.push(['say', 'main', '보낼 말'])
  assert.deepEqual(await calls(), all)
  assert.deepEqual([sent.at(-1).hide, sent.at(-1).free, sent.at(-1).ignored], [['구름'], [], ['하늘']])
  await open('첫째'); await click('#attach'); await send('돌아올 말')
  await run('살피기 실패')
  assert.equal(await text(), '돌아올 말')
  assert.match(await page.textContent('#notice'), /살피기 실패/)
  assert.deepEqual(await calls(), all)
  await page.evaluate(() => window.fail = true)
  await click('#send'); await run()
  assert.equal(await text(), '돌아올 말')
  assert.match(await page.textContent('#notice'), /확정 실패/)
  all.push(['say', '첫째', '돌아올 말'])
  assert.deepEqual(await calls(), all)
  await page.evaluate(() => window.fail = false)
  await click('#send'); await run('gone')
  assert.equal(await text(), '돌아올 말')
  assert.match(await page.textContent('#notice'), /바뀌/)
  await run()
  assert.deepEqual(await calls(), all)
  await click('#files button:has-text("확인할 말")')
  await click('.check.own .questions button:text-is("가리기")')
  assert.deepEqual(await page.evaluate(() => ask.at(-1).hide), ['하늘'])
  await run()
  const remained = await page.textContent('.check.own')
  await click('.check.own button:text-is("닫기")')
  await click('#files button[aria-label]'); await click('#attach'); await click('#send')
  await page.evaluate(() => document.getElementById('names').click())
  await page.fill('#roster form input', '봄빛'); await click('#roster form button'); await click('#roster .back')
  await run()
  assert.equal(await text(), '돌아올 말')
  assert.deepEqual(await page.evaluate(() => drafts.find(([seat]) => seat === '첫째')[1].free), ['나무'])
  assert.match(remained, /하늘.*가리지 못/)
  await run(); await run()
  assert.deepEqual(await calls(), all)
  await click('#messages button:text-is("반 고르기")')
  all.push(['say', '첫째', '삼 반'])
  assert.deepEqual(await calls(), all)
  assert.deepEqual([sent.at(-1).files, sent.at(-1).hide], [[], ['하늘']])
  assert.equal(await text(), '돌아올 말')
  await run()
  await click('#new'); await click('#attach')
  for (let n = 0; n < 2; n++) await page.evaluate(() => document.getElementById('protect').click())
  await run(); await run()
  assert.doesNotMatch(await page.textContent('#files'), /학생 명단/)
  await open('둘째'); await click('#files button[title$="빼기"]'); await click('#attach'); await click('#send')
  await page.reload()
  await open('둘째')
  assert.equal(await text(), '세 번째 말')
  assert.match(await page.textContent('#files'), /살피는 중/)
  assert.deepEqual(await calls(), all)
  // 다 살핀 뒤에도, 새로 고치기 전에 기다리던 말을 저절로 보내지 않는다. 첫째, 둘째, 새 일의 자료를 차례로 살핀다
  for (let n = 0; n < 3; n++) { await run(); assert.deepEqual(await calls(), all) }
  // 자료 확인에서 "더 가릴 말"에 적기만 하고 닫기를 누르면 버리지 않고 먼저 가린다
  const typed = page.locator('.check.own form input'), shut = () => click('.check.own button:text-is("닫기")')
  const checks = await page.evaluate(() => ask.length)
  await click('#files button:has-text("확인할 말")')
  await typed.fill('별'); await shut()
  assert.equal(await page.isVisible('.check.own'), true)
  assert.match(await page.textContent('#notice'), /두 글자 이상/)
  assert.equal(await typed.inputValue(), '별')
  await typed.fill('  새별 '); await shut()
  assert.equal(await page.isVisible('.check.own'), true)
  assert.match(await page.textContent('#notice'), /먼저 바꿨습니다/)
  assert.equal(await typed.inputValue(), '')
  assert.deepEqual(await page.evaluate(() => [ask.length, ask.at(-1).id, ask.at(-1).hide]), [checks + 1, '둘째', ['새별']])
  assert.deepEqual(await page.evaluate(() => drafts.find(([s]) => s === '둘째')[1].hide), ['새별'])
  await run(); await shut()
  assert.equal(await page.locator('.check.own').count(), 0)
  // 빈칸만 있거나 Esc를 누르면 바로 닫힌다
  await click('#files button:has-text("확인할 말")')
  await typed.fill('  '); await shut()
  assert.equal(await page.locator('.check.own').count(), 0)
  await click('#files button:has-text("확인할 말")')
  await typed.fill('별'); await page.keyboard.press('Escape')
  assert.equal(await page.locator('.check.own').count(), 0)
  assert.deepEqual(await calls(), all)
  await open('셋째'); await send('글만 보내기')
  all.push(['say', '셋째', '글만 보내기'])
  assert.deepEqual(await calls(), all)
  // 줄이 갈려 가리지 못한 말은 알리기만 한다. 가리기 단추가 없고, 그대로 보낼 수 있다
  await page.evaluate(() => { window.split = true })
  await click('#attach')
  await page.waitForFunction(() => gates.length); await run()
  await click('#files button:has-text("확인할 말 3개")')
  const split = page.locator('.check.own .questions > div', {hasText: '담당 강솔빛'})
  assert.match(await page.textContent('.check.own .questions'), /줄이 갈려 가리지 못했습니다.*한 줄로 이어/)
  assert.deepEqual(await split.locator('button').allTextContents(), ['괜찮음'])
  if (process.env.SHOT) await page.screenshot({path: process.env.SHOT})
  await split.locator('button').click()
  assert.equal(await split.count(), 0)
  assert.match(await page.textContent('.check.own .questions'), /명단\.xlsx/) // 같은 말이라도 다른 자료의 것은 남는다
  await click('.check.own button:text-is("닫기")')
  await send('그대로 보내기')
  all.push(['say', '셋째', '그대로 보내기'])
  assert.deepEqual(await calls(), all)
  assert.deepEqual(sent.at(-1).ignored, ['강솔 / 빛 · 표.xlsx · 담당 강솔빛 확인'])
  await click('#top [data-side="history"]'); await click('#new'); await send('새 일 맡기기') // 문서를 보는 일에서는 목록이 접혀 있다
  all.push(['start', null, '새 일 맡기기'])
  assert.deepEqual(await calls(), all)
  assert.deepEqual(errors, [])

  // 아래는 장면마다 새 화면에서 본다. 하나가 떨어져도 나머지를 마저 보고 끝에서 함께 알린다.
  const at = new Date().toISOString(), work = (id, more = {}) => ({id, title: id, project: '', protect: true, state: 'done', documents: [], messages: [], updated: at, ...more})
  const talk = (n, long = '긴 말입니다. '.repeat(20)) => Array.from({length: n}, (_, k) => ({who: k % 2 ? 'agent' : 'teacher', at: new Date(Date.parse(at) + k * 1000).toISOString(), text: `${k + 1}째 ${long}`}))
  const failed = []
  async function scene(name, set, run) {
    const page = await browser.newPage({offline: true, viewport: {width: 1280, height: 720}}), errors = []
    page.on('pageerror', e => errors.push(e.message)); page.setDefaultTimeout(3000)
    await page.addInitScript(set => {
      const rig = window.rig = {picks: [], texts: {}, people: {}, marks: [], words: [], stuck: [], verify: null, slow: false, held: null, view: null, timed: [], ...set, passed: [], asks: [], gates: [], said: [], calls: [], sifts: [], counts: [], reads: 0}
      if (rig.watched) Object.defineProperty(rig.works.find(w => w.id === rig.watched).messages[0], 'text', {get() { rig.reads++; return '글' }})
      if (rig.bridge) window.athena = {pendingSends: n => { rig.counts.push(n) }}
      // 일이 달라졌다는 소식. 앱에서 오는 것처럼 늘 새 사본을 준다
      rig.push = (id, more) => { const next = structuredClone({...rig.works.find(w => w.id === id), ...more, updated: new Date().toISOString()}); rig.works = rig.works.map(w => w.id === id ? next : w); rig.change(next) }
      window.agent = {
        onShow() {}, onFiles() {}, onPrefs() {}, onPane() {}, onNotice() {}, onChange(f) { rig.change = f }, onSaying(f) { rig.saying = f },
        async do(name, a) {
          rig.calls.push(name)
          if (name === 'pick') return rig.picks
          if (name === 'sift') { rig.sifts.push(structuredClone(a)); return {files: a.files.filter(f => !a.protect || !f.endsWith('.zip')), why: a.protect && a.files.some(f => f.endsWith('.zip')) ? '압축 파일은 넣지 않았습니다.' : ''} }
          if (name === 'drafts') return []
          if (name === 'underline') return {spans: []}
          if (name === 'toSee') return false
          if (['undo', 'keepTimed', 'quickEdit', 'copy', 'acceptAll', 'saveBundle', 'fillRoster', 'sure', 'rewriteSkill'].includes(name)) rig.passed.push([name, structuredClone(a)])
          if (rig.waits?.[name]) await new Promise(yes => rig.waits[name].push(yes)) // 답을 붙잡아 두고 그 사이의 화면을 본다
          if (name === 'verify') return structuredClone(rig.verify)
          if (rig.replies?.[name]) { if (rig.replies[name].error) throw new Error(rig.replies[name].error); return structuredClone(rig.replies[name]) }
          if (name === 'timed') return {list: structuredClone(rig.timed), unarmed: false}
          if (name === 'view') return rig.view ? structuredClone(rig.view) : {html: '<!doctype html><p data-spot="a">문서</p>', spots: {a: '문서'}, changes: [], version: 1, prior: null}
          if (name === 'check') {
            rig.asks.push(structuredClone(a)) // 화면이 넘긴 배열은 뒤에 더 바뀔 수 있다
            const hide = [...a.hide]
            const bad = a.files.filter(f => rig.broken?.includes(f)); if (bad.length) return {bad, why: bad.join(', ') + ': 암호가 걸린 파일입니다.'}
            if (rig.slow) await new Promise((yes, no) => rig.gates.push(error => error ? no(new Error(error)) : yes()))
            return {seal: a.at, text: '', ai: '합성', scanned: [], refused: [], pairs: [], marks: rig.marks, remaining: rig.stuck.filter(word => hide.includes(word)),
              files: a.files.map(name => ({name, people: rig.people[name] || 0, text: rig.texts[name] || ''})), questions: rig.words.filter(word => !hide.includes(word)).map(word => ({word, context: word + ' 둘레'}))}
          }
          if (name === 'say') { rig.said.push(structuredClone(a)); if (rig.held) await new Promise(yes => rig.held.push(yes)); if (rig.fail) throw new Error(rig.fail); return [] }
          return ({list: rig.works, ais: [{id: 'chatgpt', name: '합성', state: 'on', now: true}], prefs: {zooms: []}, news: {list: []}, roster: {lists: [{id: 1, name: '명단', people: []}], words: []}})[name] || []
        }
      }
    }, set)
    try {
      await page.goto(new URL('../index.html', import.meta.url).href); await page.waitForSelector('#works [data-id]', {state: 'attached'}) // AI를 연결하는 화면에서는 목록이 숨어 있다
      const open = async id => { await page.evaluate(id => document.querySelector(`#works [data-id="${id}"]`).click(), id); await page.waitForTimeout(50) }
      await run({page, open, rig: (f, arg) => page.evaluate(f, arg), wait: ms => page.waitForTimeout(ms), text: s => page.textContent(s), send: async words => { await page.fill('#input', words); await page.click('#send') }})
      assert.deepEqual(errors, [])
    } catch (error) { failed.push(name); console.error(`떨어짐: ${name}\n${error.message}\n`) } finally { await page.close() }
  }
  const works = () => [work('main'), work('첫째'), work('둘째')]

  await scene('살피는 중인 말의 수를 앱에 알린다', {works: works(), picks: ['가.txt'], slow: true, bridge: true}, async ({page, open, rig, wait, send}) => {
    await open('첫째'); await page.click('#attach'); await send('맡길 말')
    assert.equal(await rig(() => rig.counts.at(-1)), 1)
    await page.click('button:has-text("거두기")'); assert.equal(await rig(() => rig.counts.at(-1)), 0)
    await page.click('#send'); assert.equal(await rig(() => rig.counts.at(-1)), 1)
    await rig(() => rig.gates.shift()()); await wait(50)
    assert.equal(await rig(() => rig.said.length), 1); assert.equal(await rig(() => rig.counts.at(-1)), 0)
  })

  await scene('넣지 못하는 파일만 빼고 까닭을 알리며 나머지를 살핀다', {works: works(), picks: ['가.txt', '나.zip', '다.pdf'], broken: ['다.pdf']}, async ({page, open, wait, text}) => {
    await open('첫째'); await page.click('#attach'); await wait(100)
    assert.deepEqual(await page.locator('#files > span > button:first-child').allTextContents(), ['가린 것 없음 · 확인'])
    assert.match(await text('#files'), /가\.txt/); assert.doesNotMatch(await text('#files'), /zip|pdf|살피지 못함/)
    assert.match(await text('#notice'), /압축 파일은.*\n다\.pdf: 암호가 걸린/)
  })
  await scene('공통 자료로 읽지 못하는 파일을 고르면 창을 닫고 까닭을 알린다', {works: works(), picks: ['다.pdf'], broken: ['다.pdf']}, async ({page, wait, rig, text}) => {
    await rig(() => document.getElementById('addshared').click()); await wait(100)
    assert.match(await text('#notice'), /다\.pdf: 암호가 걸린/); assert.equal(await page.locator('dialog.check[open]').count(), 0)
  })
  await scene('기다리던 말의 파일을 읽지 못하면 보내지 않고 돌려놓는다', {works: works(), picks: ['가.txt', '다.pdf'], broken: ['다.pdf'], waits: {check: []}}, async ({page, open, rig, wait, text, send}) => {
    await open('첫째'); await page.click('#attach'); await wait(50); await send('맡길 말')
    await rig(() => { rig.waits.check.shift()(); delete rig.waits.check }); await wait(100)
    assert.equal(await rig(() => rig.said.length), 0); assert.equal(await page.inputValue('#input'), '맡길 말')
    assert.match(await text('#files'), /가\.txt/); assert.doesNotMatch(await text('#files'), /다\.pdf/)
    assert.match(await text('#notice'), /다\.pdf: .*\s아직 보내지 않았습니다/)
    await page.click('#send'); await wait(50); assert.deepEqual(await rig(() => rig.said.map(a => a.files)), [['가.txt']])
  })
  await scene('보호를 끈 일은 어떤 파일이든 살피지 않고 바로 보낸다', {works: [...works(), work('셋째', {protect: false})], picks: ['가.txt', '나.zip']}, async ({page, open, rig, wait, send}) => {
    await open('셋째'); await page.click('#attach'); await send('맡길 말'); await wait(50)
    assert.deepEqual(await rig(() => [rig.sifts[0].protect, rig.asks.length, rig.said[0].files]), [false, 0, ['가.txt', '나.zip']])
  })
  await scene('자료를 새로 넣으면 앞서 뺀 파일의 알림을 이어 두지 않는다', {works: works(), picks: ['가.txt', '나.zip']}, async ({page, rig, wait, text}) => {
    await page.click('#new'); await page.click('#attach'); await wait(50); await page.click('#attach'); await wait(50)
    assert.equal((await text('#notice')).match(/압축 파일은/g).length, 1)
    // 보호를 끄고 다시 넣으면 모두 들어가므로 넣지 않았다는 알림이 남아 있으면 안 된다.
    await rig(() => document.getElementById('protect').click()); await page.click('#attach'); await wait(50)
    assert.match(await text('#files'), /나\.zip/); assert.equal(await page.locator('#notice').isVisible(), false)
  })
  await scene('보호를 끄며 쓰다 만 다른 글로 가면 앞의 자료를 뺀 알림을 지운다', {works: works(), picks: ['가.txt', '나.zip']}, async ({page, open, rig, wait, text}) => {
    const click = id => rig(id => document.getElementById(id).click(), id)
    await click('bare'); await page.click('#attach'); await wait(50); assert.match(await text('#files'), /나\.zip/) // 보호를 끈 새 일에 쓰다 만 글
    await open('첫째'); await page.click('#new'); await page.click('#attach'); await wait(50)
    assert.match(await text('#notice'), /압축 파일은/); assert.doesNotMatch(await text('#files'), /나\.zip/)
    await click('protect'); assert.match(await text('#files'), /나\.zip/); assert.equal(await page.locator('#notice').isVisible(), false)
  })
  await scene('넣지 못하는 파일만 거듭 골라도 까닭은 한 번만 보인다', {works: works(), picks: ['나.zip']}, async ({page, open, wait, text}) => {
    await open('첫째'); await page.click('#attach'); await wait(50); await page.click('#attach'); await wait(50)
    assert.equal((await text('#notice')).match(/압축 파일은/g).length, 1)
  })
  await scene('앱이 넘겨받은 말은 기다리는 수에서 바로 뺀다', {works: works(), picks: ['가.txt'], slow: true, bridge: true, held: []}, async ({page, open, rig, wait, send}) => {
    const count = () => rig(() => rig.counts.at(-1))
    await open('첫째'); await page.click('#attach'); await send('맡길 말'); assert.equal(await count(), 1)
    await rig(() => rig.gates.shift()()); await wait(50)
    assert.deepEqual([await rig(() => rig.said.length), await rig(() => rig.held.length), await count()], [1, 1, 0]) // say의 답은 아직 오지 않았다
    await open('둘째'); await page.click('#attach'); await send('다음 말'); assert.equal(await count(), 1) // 넘긴 말은 함께 세지 않는다
    await rig(() => rig.held.shift()()); await wait(50); assert.equal(await count(), 1)
    await page.click('button:has-text("거두기")'); assert.equal(await count(), 0)
  })

  await scene('가리라고 한 말이 남으면 보내지 않고 남은 곳을 보인다', {works: works(), picks: ['가.txt'], words: ['하늘', '별빛'], stuck: ['하늘'], texts: {'가.txt': '별빛\n푸른하늘반 안내'}, bridge: true}, async ({page, open, rig, wait, text, send}) => {
    const said = () => rig(() => rig.said.map(a => a.text)), panel = page.locator('.check.own')
    await open('첫째'); await page.click('#attach'); await page.click('#files button:has-text("확인할 말")')
    await panel.locator('.questions > div', {hasText: '하늘'}).locator('button:text-is("가리기")').first().click(); await panel.locator('.go').click()
    await send('보낼 말'); await wait(80)
    assert.deepEqual(await said(), []); assert.equal(await rig(() => rig.counts.at(-1)), 0)
    assert.equal(await page.inputValue('#input'), '보낼 말'); assert.match(await text('#notice'), /하늘.*보내지 않았습니다/); assert.equal(await panel.locator('#notice').isVisible(), true)
    assert.equal(await panel.isVisible(), true); assert.match(await panel.locator('.count').textContent(), /가\.txt.*푸른하늘반/)
    // 다시 눌러도 나가지 않는다. 다른 일을 보는 사이면 그 화면을 바꾸지 않고, 열기를 누르면 남은 곳을 보인다
    await panel.locator('.go').click(); await page.click('#files button[title$="빼기"]'); await rig(() => { rig.slow = true })
    await page.click('#attach'); await page.click('#send'); await open('둘째'); await rig(() => rig.gates.shift()()); await wait(50)
    assert.deepEqual(await said(), []); assert.equal(await text('#title'), '둘째'); assert.equal(await panel.count(), 0)
    assert.match(await text('#notice'), /첫째 일의 말을 보내지 못했습니다/)
    await page.click('#notice button:text-is("열기")'); assert.equal(await text('#title'), '첫째'); assert.equal(await panel.isVisible(), true)
    // 답하지 않은 물음(별빛)만 있으면 막지 않는다
    await panel.locator('.go').click(); await rig(() => { rig.slow = false; rig.stuck = [] })
    await page.click('#files button[title$="빼기"]'); await page.click('#attach'); await wait(50)
    assert.equal(await page.locator('#files button:has-text("확인할 말")').textContent(), '가린 것 없음 · 확인할 말 1개'); await page.click('#send'); await wait(50)
    assert.deepEqual(await said(), ['보낼 말'])
  })

  for (const [name, away] of [['오늘', page => page.click('#today')], ['설정', page => page.click('#prefs')]]) await scene(`${name} 화면을 보는 사이 메인 대화의 말을 못 보내면 열기로 알리고 목록에 남긴다`, {works: works(), picks: ['가.txt'], slow: true}, async ({page, rig, wait, text, send}) => {
    await page.click('#main'); await page.click('#attach'); await send('돌아올 말'); await away(page)
    await rig(() => rig.gates.shift()('살피기 실패')); await wait(50)
    assert.match(await text('#notice'), /메인 대화의 말을 보내지 못했습니다.*살피기 실패/); assert.match(await text('#main'), /보내지 못함/)
    await page.click('#notice button:text-is("열기")')
    assert.equal(await rig(() => document.body.classList.contains('board')), false); assert.equal(await page.inputValue('#input'), '돌아올 말'); assert.doesNotMatch(await text('#main'), /보내지 못함/)
  })

  await scene('메인 대화는 멈춘 일을 끝난 일이라고 하지 않는다', {works: [work('main', {messages: [{who: 'work', at, work: '첫째', state: 'stopped', text: '멈췄습니다'}, {who: 'work', at, work: '둘째', state: 'done', text: '했습니다'}]}), work('첫째', {state: 'stopped'}), work('둘째')]}, async ({page, wait}) => {
    await page.click('#main'); await wait(50)
    assert.deepEqual(await page.locator('#messages .go').allTextContents(), ['멈춤: 첫째', '끝난 일: 둘째'])
  })

  const two = {picks: ['가.txt', '나.txt', '다.txt'], words: ['하늘', '별빛'], marks: ['[학생1]', '[학생이름1]', '[학생2]', '[전화1]', '[학번1]'],
    texts: {'가.txt': '하늘과 [학생1], [학생이름1], [학생2] [전화1] [택1]', '나.txt': '별빛 [전화1]', '다.txt': '아무 말'}, people: {'가.txt': 2}}
  await scene('답하지 않은 이름 물음을 보내기 옆에 알리고 보내기는 막지 않는다', {works: works(), ...two}, async ({page, open, rig, wait, text, send}) => {
    await open('첫째'); assert.equal(await page.isVisible('#asking'), false)
    await page.click('#attach'); await page.waitForSelector('#asking:visible')
    assert.equal(await text('#asking'), '확인할 이름 2개 · 보기')
    const near = await rig(() => { const [a, b] = ['asking', 'send'].map(id => document.getElementById(id).getBoundingClientRect()); return Math.abs(a.y + a.height / 2 - b.y - b.height / 2) < 8 && b.x - a.right < 40 })
    assert.ok(near, '보내기 단추 옆에 있어야 한다')
    await open('둘째'); assert.equal(await page.isVisible('#asking'), false)
    await open('첫째'); await page.click('#asking')
    assert.equal(await page.isVisible('.check.own .questions'), true)
    await page.click('.check.own button:text-is("이름 아님")'); await page.click('.check.own .go')
    assert.equal(await text('#asking'), '확인할 이름 1개 · 보기')
    await send('그냥 보내기'); await wait(50)
    assert.deepEqual(await rig(() => rig.said.map(a => [a.text, a.files.length])), [['그냥 보내기', 3]])
    assert.equal(await page.isVisible('#asking'), false); assert.equal(await page.locator('dialog[open]').count(), 0)
  })
  await scene('오늘 화면에서 눌러도 자료 확인이 열린다', {works: works(), ...two}, async ({page, wait}) => {
    await page.click('#attach'); await wait(50); await page.click('#asking')
    assert.equal(await page.isVisible('.check.own .questions'), true)
  })
  await scene('파일마다 그 파일의 확인할 말과 가린 종류를 보인다', {works: works(), ...two}, async ({page, open, wait}) => {
    await open('첫째'); await page.click('#attach'); await wait(50)
    assert.deepEqual(await page.locator('#files > span > button:first-child').allTextContents(), ['이름 2 · 연락처 1 가림 · 확인할 말 1개', '연락처 1개 가림 · 확인할 말 1개', '가린 것 없음 · 확인'])
  })

  await scene('다른 일을 보는 사이 못 보낸 말은 일 이름과 열기로 알리고 목록에 남긴다', {works: works(), picks: ['가.txt'], slow: true}, async ({page, open, rig, wait, text, send}) => {
    await open('첫째'); await page.click('#attach'); await send('돌아올 말'); await open('둘째')
    await rig(() => rig.gates.shift()('살피기 실패')); await wait(50)
    assert.match(await text('#notice'), /첫째 일의 말을 보내지 못했습니다.*살피기 실패/)
    assert.match(await text('#works [data-id="첫째"]'), /보내지 못함/)
    await page.click('#notice button:text-is("열기")')
    assert.equal(await text('#title'), '첫째'); assert.equal(await page.inputValue('#input'), '돌아올 말')
    assert.doesNotMatch(await text('#works [data-id="첫째"]'), /보내지 못함/); assert.equal(await page.isVisible('#notice'), false)
    // 새 일에서 못 보낸 말도 남고, 목록에서 열면 풀린다. 보고 있던 일이면 까닭만 알린다
    await page.click('#send'); await rig(() => rig.gates.shift()('살피기 실패')); await wait(50); assert.equal(await text('#notice span'), '살피기 실패')
    await page.click('#new'); await page.click('#attach'); await send('새 일의 말'); await open('첫째')
    await rig(() => { while (rig.gates.length) rig.gates.shift()('살피기 실패') }); await wait(50)
    assert.match(await text('#notice'), /새 일의 말을 보내지 못했습니다/); assert.match(await text('#new'), /보내지 못함/)
    await page.click('#new'); assert.doesNotMatch(await text('#new'), /보내지 못함/); assert.equal(await page.inputValue('#input'), '새 일의 말')
  })

  await scene('이름 물음에 잇달아 답하면 다시 살피기를 한 번으로 모은다', {works: works(), picks: ['가.txt'], words: ['하늘', '별빛', '구름', '바람'], texts: {'가.txt': '하늘 별빛 구름 바람'}}, async ({page, open, rig, wait, send}) => {
    await open('첫째'); await page.click('#attach'); await page.click('#files button:has-text("확인할 말")')
    const row = word => page.locator('.check.own .questions > div', {hasText: word}), hides = () => rig(() => rig.asks.map(a => a.hide)), n = (await hides()).length
    await rig(() => { rig.slow = true })
    await row('하늘').locator('button:text-is("가리기")').click()
    assert.equal(await row('하늘').locator('button').count(), 0) // 답한 것은 바로 보인다
    assert.equal(await page.evaluate(() => document.querySelector('.check.own .body').inert), false)
    await row('별빛').locator('button:text-is("가리기")').click()
    assert.equal((await hides()).length, n)
    await wait(400); assert.deepEqual((await hides()).slice(n), [['하늘', '별빛']])
    // 다시 살피는 동안에도 이어서 답할 수 있고, 닫으면 미룬 것을 바로 살핀다
    await row('구름').locator('button:text-is("가리기")').click(); await page.click('.check.own .go')
    assert.equal(await page.locator('.check.own').count(), 0)
    await rig(() => rig.gates.shift()()); await wait(30)
    assert.deepEqual((await hides()).slice(n), [['하늘', '별빛'], ['하늘', '별빛', '구름']])
    await send('보낼 말'); await wait(30); assert.equal(await rig(() => rig.said.length), 0) // 살피기가 끝날 때까지 기다린다
    await rig(() => rig.gates.shift()()); await wait(50)
    assert.deepEqual(await rig(() => rig.said.map(a => [a.text, a.hide])), [['보낼 말', ['하늘', '별빛', '구름']]])
  })

  await scene('위를 읽는 동안에는 새 말이 와도 끌어내리지 않는다', {works: [work('main'), work('첫째', {messages: talk(30)}), work('둘째')]}, async ({page, open, rig, wait, send}) => {
    await open('첫째')
    const left = () => rig(() => { const m = document.getElementById('messages'); return Math.round(m.scrollHeight - m.scrollTop - m.clientHeight) }), top = () => rig(() => document.getElementById('messages').scrollTop)
    const say = (n, text) => rig(([n, text]) => { const old = rig.works.find(w => w.id === '첫째'); rig.push('첫째', {state: n % 2 ? 'done' : 'working', messages: [...old.messages, {who: n % 2 ? 'agent' : 'teacher', at: new Date().toISOString(), text}]}) }, [n, text])
    assert.ok(await left() < 2); assert.equal(await page.isVisible('#newer'), false)
    await rig(() => { document.getElementById('messages').scrollTop = 300; rig.push('첫째', {status: '읽는 중'}) }); await wait(80)
    assert.equal(await top(), 300)
    await say(0, '새 말 '.repeat(50)); await wait(80); assert.equal(await top(), 300); assert.equal(await page.textContent('#newer'), '새 답 ↓'); assert.equal(await page.isVisible('#newer'), true)
    await rig(() => rig.saying('첫째', '쓰는 중 '.repeat(100))); await wait(80); assert.equal(await top(), 300)
    await page.click('#newer'); assert.ok(await left() < 2); assert.equal(await page.isVisible('#newer'), false)
    await rig(() => rig.saying('첫째', '쓰는 중 '.repeat(900))); await wait(80); assert.ok(await left() < 2, '맨 아래에서는 따라간다')
    await rig(() => { document.getElementById('messages').scrollTop = 200 }); await wait(50)
    await say(1, '다 쓴 답 '.repeat(50)); await wait(80); assert.equal(await top(), 200); assert.equal(await page.isVisible('#newer'), true)
    await rig(() => { const m = document.getElementById('messages'); m.scrollTop = m.scrollHeight }); await wait(50); assert.equal(await page.isVisible('#newer'), false) // 손으로 내려도 다시 따라간다
    await say(0, '또 새 말 '.repeat(50)); await wait(80); assert.ok(await left() < 2)
    await rig(() => { document.getElementById('messages').scrollTop = 100 }); await wait(50); await send('내가 한 말'); assert.ok(await left() < 2, '말을 보내면 맨 아래로 간다')
    await rig(() => { document.getElementById('messages').scrollTop = 150 }); await wait(50); await open('둘째'); await open('첫째'); assert.equal(await top(), 150); assert.equal(await page.isVisible('#newer'), false)
  })

  await scene('오늘 화면에 다녀와도 보던 자리로 돌아온다', {works: [work('main', {messages: talk(30)}), work('첫째')]}, async ({page, rig, wait}) => {
    const at = () => rig(() => { const m = document.getElementById('messages'); return [Math.round(m.scrollTop), Math.round(m.scrollHeight - m.scrollTop - m.clientHeight)] })
    await page.click('#main'); await wait(50); assert.ok((await at())[1] < 2)
    await page.click('#today'); await wait(50); await page.click('#main'); await wait(50); assert.ok((await at())[1] < 2, '맨 아래')
    await rig(() => { document.getElementById('messages').scrollTop = 250 }); await wait(50)
    await page.click('#today'); await wait(50); await page.click('#main'); await wait(50); assert.equal((await at())[0], 250)
  })

  const paper = [{name: '표.xlsx', versions: [{n: 1, at}]}], asks = [{ask: '날짜를 정해 주세요', choices: [{label: '월요일', say: '월요일'}]}]
  const result = [...talk(6), {who: 'teacher', at, text: '표 만들어 줘'}, {who: 'agent', at, text: '결과 요약입니다.', asks}]
  await scene('결과는 답을 먼저, 정할 것과 어긋난 값을 그 아래에 보인다', {works: [work('main'), work('첫째', {messages: result, documents: paper})], verify: {looked: {요일: 3}, unread: 0, list: [{kind: '요일', name: '표.xlsx', shown: '12월 3일(월)', spot: 'a'}]}}, async ({page, open, rig, wait}) => {
    await open('첫째'); await wait(100)
    const y = await rig(() => { const top = e => e.getBoundingClientRect().top, box = document.getElementById('talk').getBoundingClientRect(); return {answer: top([...document.querySelectorAll('#talk .message.agent')].at(-1)), ask: top(document.querySelector('#talk .ask')), verify: top(document.querySelector('#talk .verify')), from: box.top, to: box.bottom} })
    assert.ok(y.answer < y.ask && y.ask < y.verify, JSON.stringify(y)); assert.ok(y.answer >= y.from && y.answer < y.from + 120, '열면 답이 맨 위에 보인다: ' + JSON.stringify(y))
    assert.equal(await page.locator('#talk :text("결과 요약입니다.")').count(), 1)
    assert.match(await page.textContent('.verify'), /1군데/)
  })
  await scene('검산에 이상이 없으면 한 줄로 줄인다', {works: [work('main'), work('첫째', {messages: result, documents: paper})], verify: {looked: {요일: 3}, unread: 0, list: []}}, async ({page, open, wait}) => {
    await open('첫째'); await wait(100)
    assert.equal((await page.locator('.verify').innerText()).trim(), '검산 이상 없음'); assert.ok((await page.locator('.verify').boundingBox()).height < 40)
    await page.click('.verify summary'); assert.match(await page.locator('.verify').innerText(), /맞다는 뜻은 아닙니다/)
  })
  await scene('문서가 있는 일도 읽던 자리를 지킨다', {works: [work('main'), work('첫째', {messages: [...talk(20), ...result], documents: paper})], verify: {looked: {}, unread: 0, list: []}}, async ({page, open, rig, wait}) => {
    await open('첫째'); await wait(100); if (await page.isVisible('#talktabs [data-tab="chat"]')) await page.click('#talktabs [data-tab="chat"]')
    await rig(() => { document.getElementById('talk').scrollTop = 200 }); await wait(50)
    await rig(() => rig.push('첫째', {state: 'working', messages: [...rig.works.find(w => w.id === '첫째').messages, {who: 'teacher', at: new Date().toISOString(), text: '더'}]})); await wait(80)
    assert.equal(await rig(() => document.getElementById('talk').scrollTop), 200); assert.equal(await page.isVisible('#newer'), true)
    await page.click('#newer'); await rig(() => rig.push('첫째', {state: 'done', messages: [...rig.works.find(w => w.id === '첫째').messages, {who: 'agent', at: new Date().toISOString(), text: '새 답'}]})); await wait(80)
    assert.equal(await page.isVisible('#newer'), false); assert.equal(await page.locator('#messages .message.agent').last().isVisible(), true)
  })

  await scene('답을 쓰는 동안 꼬리 단추와 지난 말을 다시 만들지 않는다', {works: [work('main'), work('첫째', {state: 'working', status: '쓰는 중', steps: ['쓰는 중'], queued: ['다음 말', '그다음 말'], messages: talk(4)})]}, async ({page, open, rig, wait}) => {
    await open('첫째'); await rig(() => rig.saying('첫째', '하나')); await page.waitForSelector('#messages .live')
    await rig(() => { rig.old = [...document.querySelectorAll('#messages .message:not(.live), #messages .queued, #messages .live')]; rig.changes = 0; new MutationObserver(() => rig.changes++).observe(document.querySelector('#messages .live'), {childList: true}) })
    const kept = () => rig(() => rig.old.map(node => node.isConnected))
    await rig(() => { for (const text of ['하나 둘', '하나 둘 셋', '하나 둘 셋 넷']) rig.saying('첫째', text) }); await wait(80)
    assert.match(await page.textContent('#messages .live'), /하나 둘 셋 넷/); assert.equal(await rig(() => rig.changes), 1) // 잇달아 온 글은 한 번에 그린다
    assert.ok((await kept()).every(Boolean), JSON.stringify(await kept()))
    // 단추를 누르고 있는 사이 새 글과 새 말이 와도 누른 것이 살아 있다
    const button = page.locator('.queued button:text-is("빼기")').first(), at = await button.boundingBox()
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2); await page.mouse.down()
    await rig(() => { rig.saying('첫째', '하나 둘 셋 넷 '); rig.push('첫째', {steps: ['쓰는 중'], full: 0.1}) }); await wait(120); await page.mouse.up(); await wait(30)
    assert.equal(await rig(() => rig.calls.filter(c => c === 'unqueue').length), 1)
    // 마지막 답의 글만 바뀌면 그 말만 다시 그린다
    await rig(() => { const {messages} = structuredClone(rig.works.find(w => w.id === '첫째')); messages.at(-1).text = '고친 답'; rig.push('첫째', {messages}) }); await wait(120)
    assert.deepEqual(await rig(() => rig.old.map(node => node.isConnected)), [true, true, true, false, true, true, true]); assert.match(await page.locator('#messages .message:not(.live)').last().textContent(), /고친 답/)
  })

  await scene('찾는 말이 없으면 지난 대화를 읽지 않는다', {works: [...works(), work('넷째', {messages: [{who: 'teacher', at}]})], watched: '넷째'}, async ({page, open, rig, wait}) => {
    await rig(() => { rig.reads = 0 }); await open('첫째'); await wait(50); assert.equal(await rig(() => rig.reads), 0)
    await page.fill('#find', '글'); await wait(50); assert.ok(await rig(() => rig.reads) > 0); assert.equal(await page.locator('#works [data-id="넷째"]').count(), 1)
  })
  const sheets = [{name: '표.xlsx', versions: [{n: 1, at}, {n: 2, at}]}], page2 = {html: '<!doctype html><p data-spot="a">문서</p>', spots: {a: '문서'}, version: 2, prior: 1}
  const many = Array.from({length: 250}, (_, k) => ({spot: 'a', before: `앞${k}`, after: `뒤${k}`, ...(k === 1 && {revertable: false})}))
  await scene('바뀐 곳은 100개씩 더 펴고, 수식 칸에는 되돌리기를 두지 않는다', {works: [work('main'), work('첫째', {messages: result, documents: sheets})], view: {...page2, changes: many}}, async ({page, open, rig, wait}) => {
    await open('첫째'); await wait(100)
    const rows = page.locator('#changes .change'), more = page.locator('#changes .more'), back = k => rows.nth(k).locator('button:text-is("되돌리기")')
    assert.deepEqual([await rows.count(), await more.textContent()], [100, '더 보기 (+100건)'])
    assert.deepEqual([await back(0).count(), await back(1).count(), await rows.nth(1).locator('.fixed').textContent()], [1, 0, '수식 칸'])
    await more.click(); assert.deepEqual([await rows.count(), await more.textContent()], [200, '더 보기 (+50건)'])
    await more.click(); assert.equal(await rows.count(), 250); assert.equal(await more.isVisible(), false)
    assert.match(await rows.nth(249).textContent(), /250.*앞249.*뒤249/)
    await back(100).click(); await wait(50)
    assert.deepEqual(await rig(() => rig.passed.map(([name, a]) => [name, a.index])), [['undo', 100]]) // 101번째도 제 번호로 되돌린다
    await wait(100); assert.equal(await rows.count(), 250) // 다시 그려도 편 만큼 남는다
  })

  await scene('=로 시작하는 보통 글은 되돌릴 수 있고, 엔진이 막은 칸만 수식 칸이다', {works: [work('main'), work('첫째', {messages: result, documents: sheets})], view: {...page2, spots: {a: '=참고'}, changes: [{spot: 'a', before: '앞', after: '=참고'}, {spot: 'a', before: '앞', after: '=참고', revertable: true}, {spot: 'a', before: '1', after: '2', revertable: false}]}}, async ({page, open, rig, wait}) => {
    await open('첫째'); await wait(100)
    const rows = page.locator('#changes .change'), back = k => rows.nth(k).locator('button:text-is("되돌리기")')
    assert.deepEqual([await back(0).count(), await back(1).count(), await back(2).count()], [1, 1, 0])
    assert.deepEqual([await back(0).isEnabled(), await back(1).isEnabled()], [true, true])
    assert.deepEqual(await rows.locator('.fixed').allTextContents(), ['수식 칸'])
    await back(0).click(); await wait(50)
    assert.deepEqual(await rig(() => rig.passed.map(([name, a]) => [name, a.index])), [['undo', 0]])
  })

  const pend = (name, more) => [{name, versions: [{n: 1, at}, {n: 2, at}], pending: {n: 3, at, ...more}}], full = '저장 공간이 부족합니다. 공간을 비운 뒤 적용을 눌러 주세요.'
  await scene('넣지 못한 까닭에 맞는 안내를 보인다', {works: [work('main'), work('첫째', {messages: result, documents: pend('안내.hwpx', {reason: 'space', why: full})})], view: {...page2, changes: [], version: 3, prior: 2}}, async ({page, open, rig, wait}) => {
    await open('첫째'); await wait(100)
    const told = async () => [await page.textContent('#hold span'), await page.getAttribute('#accept', 'title')]
    const now = async documents => { await rig(documents => rig.push('첫째', {documents}), documents); await wait(80); return told() }
    assert.equal(await page.isVisible('#hold'), true); assert.deepEqual(await told(), [full, full])
    // 까닭이 있으면 옛 표시(locked)가 남아 있어도 까닭을 따른다
    assert.deepEqual(await now(pend('안내.hwpx', {reason: 'space', why: full, locked: true})), [full, full])
    const other = '저장 위치나 여유 공간을 확인한 뒤 적용을 눌러 주세요.'
    assert.deepEqual(await now(pend('안내.hwpx', {reason: 'other'})), [other, other])
    for (const more of [{reason: 'locked', why: '잠김'}, {locked: true}]) for (const [name, words] of [['안내.hwpx', '한글에서 파일을 닫은 뒤 적용해 주세요'], ['표.xlsx', '열어 둔 프로그램에서 파일을 닫은 뒤 적용해 주세요']]) {
      const [text, title] = await now(pend(name, more)); assert.ok(text.startsWith(words + '.'), text); assert.equal(title, words)
    }
    const [text, title] = await now(pend('안내.hwpx')); assert.match(text, /^적용하면 바뀔 내용입니다/); assert.equal(title, '')
  })

  const student = (n, more) => ({spot: 'a', 학번: `1010${n}`, 이름: `학생${n}`, 세특: '초안', '근거 수준': '중', 근거: '발표', '검토할 점': '', bytes: 6, issues: [], sure: false, ...more})
  await scene('근거가 빈 세특 초안은 확인할 수 없다', {works: [work('main'), work('첫째', {messages: result, documents: sheets})], view: {...page2, changes: [], setuk: {title: '세특', rows: [student(1), student(2, {근거: '', noEvidence: true, sure: true})]}}}, async ({page, open, wait}) => {
    await open('첫째'); await wait(100)
    const rows = page.locator('.students li'), check = k => rows.nth(k).locator('button[aria-pressed]')
    assert.deepEqual([await check(0).isDisabled(), await rows.nth(0).locator('.badge').count()], [false, 0])
    assert.deepEqual([await check(1).isDisabled(), await check(1).getAttribute('aria-pressed'), await rows.nth(1).locator('.badge').textContent()], [true, 'false', '근거 보완 필요'])
    assert.equal(await page.locator('button:text-is("확인한 학생만 엑셀로 내보내기")').isDisabled(), true) // 전에 확인해 둔 것이어도 세지 않는다
  })

  const once = (id, date, on) => ({id, text: id, kind: 'once', time: '09:00', date, days: [], with: false, protect: false, on, told: '한 번', next: date > '2090' ? `${date}T00:00:00.000Z` : '', runs: []})
  await scene('꺼 둔 한 번짜리 예약은 고쳐도 꺼져 있고, 끝난 것은 새 시간으로 다시 켠다', {works: works(), timed: [once('앞일', '2099-01-05', false), once('켠일', '2099-01-05', true), once('끝난일', '2020-01-05', false)]}, async ({page, rig, wait}) => {
    await rig(() => document.getElementById('later').click()); await page.waitForSelector('#timed[open] .list b')
    for (const id of ['앞일', '켠일', '끝난일']) {
      await page.click(`#timed button[data-at="${id}/고치기"]`); await page.fill('#tdate', '2099-02-03')
      await page.click('#timed form button:text-is("고쳐 두기")'); await wait(80)
    }
    assert.deepEqual(await rig(() => rig.passed.map(([, a]) => [a.id, a.on, a.date])), [['앞일', false, '2099-02-03'], ['켠일', true, '2099-02-03'], ['끝난일', true, '2099-02-03']])
  })

  // 묶음 D: 바로 고치기, 기안문 탭, 묶음 적용과 저장, 검산 맞추기, 세특 카드, 명단 채우기
  const passed = rig => rig(() => rig.passed), file = (name, more) => ({name, versions: [{n: 1, at}], ...more}), one = {version: 1, prior: null, changes: []}
  const job = (documents, messages = result) => [work('main'), work('첫째', {messages, documents})]
  const pickSpot = (page, key) => page.evaluate(key => document.getElementById('page').contentDocument.querySelector(`[data-spot="${key}"]`).click(), key)
  // 한글 미리보기는 표 칸을 td가 아니라 자리를 적은 div로 그린다(engine/spots.py)
  const plan = {...one, html: '<!doctype html><p data-spot="a">문서</p><div data-cell-spot="c"><p data-spot="b">칸</p></div>', spots: {a: '문서', b: '칸'}}
  await scene('한 곳만 선택하면 말 없이 바로 고치고 줄과 문단을 넣고 뺀다', {works: job([file('안내.hwpx')]), view: plan, replies: {quickEdit: {version: 2}}}, async ({page, open, rig, wait, text}) => {
    const acts = () => page.locator('.spot-acts > button').allTextContents(), act = name => page.click(`.spot-acts button:text-is("${name}")`), edit = page.locator('.spot-edit textarea')
    await open('첫째'); await wait(150); await pickSpot(page, 'a')
    assert.deepEqual(await acts(), ['글 고치기', '문단 추가', '문단 삭제'])
    await act('글 고치기'); assert.equal(await edit.inputValue(), '문서')
    await edit.press('Escape'); assert.deepEqual([await edit.count(), await page.isVisible('#spot')], [0, true])
    await act('글 고치기'); await edit.fill('새 글')
    await rig(() => rig.push('첫째', {full: 0.1})); await wait(80); assert.equal(await edit.inputValue(), '새 글') // 다시 그려도 쓰던 글이 남는다
    await edit.press('Enter'); await wait(150)
    assert.deepEqual(await passed(rig), [['quickEdit', {id: '첫째', name: '안내.hwpx', version: 1, spot: 'a', op: 'replace', text: '새 글'}]])
    assert.equal(await page.isVisible('#spot'), false); assert.match(await text('#notice'), /바로 고쳤습니다/); assert.equal(await rig(() => rig.said.length), 0)
    await pickSpot(page, 'b'); assert.deepEqual(await acts(), ['글 고치기', '줄 추가', '줄 삭제'])
    await act('줄 추가'); await wait(150); await pickSpot(page, 'b'); await act('줄 삭제'); await wait(150)
    await pickSpot(page, 'a'); await act('문단 추가'); await page.click('.spot-edit button:text-is("적용")'); await wait(150)
    await pickSpot(page, 'a'); await act('문단 삭제'); await wait(150); assert.match(await text('#notice'), /문단을 뺐습니다/)
    assert.deepEqual((await passed(rig)).slice(1).map(([, a]) => [a.spot, a.op, a.text]), [['b', 'add_row', ''], ['b', 'delete_row', ''], ['a', 'add_paragraph', ''], ['a', 'delete_paragraph', '']])
    assert.deepEqual((await passed(rig)).at(-1), ['quickEdit', {id: '첫째', name: '안내.hwpx', version: 1, spot: 'a', op: 'delete_paragraph', text: ''}])
    // 고치지 못하면 까닭을 알리고 쓰던 글을 남긴다
    await rig(() => { rig.replies.quickEdit = {error: '고치지 못했습니다'} }); await pickSpot(page, 'a'); await act('글 고치기'); await edit.fill('다시'); await edit.press('Enter'); await wait(80)
    assert.match(await text('#notice'), /고치지 못했습니다/); assert.equal(await edit.inputValue(), '다시')
    // 두 곳을 선택했거나 일하는 중이면 두지 않는다
    await pickSpot(page, 'b'); assert.equal(await page.isVisible('.spot-acts'), false)
    await pickSpot(page, 'b'); assert.equal(await page.isVisible('.spot-acts'), true)
    await rig(() => rig.push('첫째', {state: 'working', status: '읽는 중'})); await wait(80); assert.equal(await page.isVisible('.spot-acts'), false)
  })
  await scene('문서에서 두 번 누르면 그 자리의 글 고치기가 바로 열린다', {works: job([file('안내.hwpx')]), view: plan, replies: {quickEdit: {version: 2}}}, async ({page, open, rig, wait}) => {
    const place = key => page.frameLocator('#page').locator(`[data-spot="${key}"]`), edit = page.locator('.spot-edit textarea')
    await open('첫째'); await wait(150); await place('a').dblclick(); assert.equal(await edit.inputValue(), '문서'); assert.equal(await edit.evaluate(n => n === document.activeElement), true)
    await place('b').dblclick(); assert.deepEqual([await edit.count(), await edit.inputValue()], [1, '칸']) // 먼저 고른 자리는 풀고 이 자리만
    await edit.fill('새 칸'); await edit.press('Enter'); await wait(150)
    assert.deepEqual(await passed(rig), [['quickEdit', {id: '첫째', name: '안내.hwpx', version: 1, spot: 'b', op: 'replace', text: '새 칸'}]])
  })
  const letter = {kind: 'skill', id: 'school/letter', text: 'letter', mark: 'm1', about: '가정통신문을 만든다', body: '1. 화요일에 낸다\n\n## 표.md\n\n딸린 글', own: '1. 화요일에 낸다', scripts: [], parts: []}
  await scene('배운 스킬의 글을 그 자리에서 고친다', {works: works(), replies: {learned: {on: true, memory: [], skills: [letter], changed: [], off: [], history: []}, rewriteSkill: {error: '이름이 있습니다'}}}, async ({page, rig, wait, text}) => {
    await page.evaluate(() => document.getElementById('learned').click()); await page.click('#memory header button:text-is("고쳐 쓰기")')
    const [about, body] = [page.locator('.rewrite textarea').nth(0), page.locator('.rewrite textarea').nth(1)]
    assert.deepEqual([await about.inputValue(), await body.inputValue()], ['가정통신문을 만든다', '1. 화요일에 낸다']); assert.match(await text('.rewrite small'), /딸린 파일은 그대로/)
    await body.fill('1. 수요일에 낸다'); await page.click('.rewrite button:text-is("저장하기")'); await wait(80)
    assert.match(await text('#notice'), /이름이 있습니다/); assert.equal(await body.inputValue(), '1. 수요일에 낸다') // 못 저장하면 쓰던 글을 남긴다
    await rig(() => { rig.replies.rewriteSkill = 'm2'; rig.replies.learned.skills[0].mark = 'm2' }); await page.click('.rewrite button:text-is("저장하기")'); await wait(80)
    const [name, a] = (await passed(rig)).at(-1); assert.deepEqual([name, a.item.id, a.about, a.body], ['rewriteSkill', 'school/letter', '가정통신문을 만든다', '1. 수요일에 낸다'])
    assert.equal(await page.locator('.rewrite').count(), 0); assert.match(await text('#notice'), /고쳐 썼습니다/)
  })
  await scene('엑셀 수식 칸은 글 고치기를 막고 줄은 넣고 뺄 수 있다', {works: job([file('표.xlsx')]), view: {...one, html: '<!doctype html><p data-spot="a">3</p>', spots: {a: '=SUM(A1:A2)'}}}, async ({page, open, wait}) => {
    await open('첫째'); await wait(150); await pickSpot(page, 'a')
    const change = page.locator('.spot-acts button:text-is("글 고치기")')
    assert.deepEqual([await change.isDisabled(), await change.getAttribute('title')], [true, '수식 칸은 말로 고쳐 주세요'])
    assert.equal(await page.locator('.spot-acts button:text-is("줄 추가")').isEnabled(), true)
  })

  await scene('파워포인트는 표 안이어도 글만 바로 고친다', {works: job([file('발표.pptx')]), view: plan}, async ({page, open, wait}) => {
    await open('첫째'); await wait(150); await pickSpot(page, 'b'); assert.deepEqual(await page.locator('.spot-acts > button').allTextContents(), ['글 고치기'])
  })

  const fence = (name, words) => '```' + name + '\n' + words + '\n```', gian = [{who: 'teacher', at, text: '기안문 써 줘'}, {who: 'agent', at, text: `썼습니다.\n\n${fence('제목', '체험학습 실시')}\n\n${fence('기안문', '1. 관련\n2. 실시합니다.  끝.')}`}]
  await scene('파일 없이 기안문만 있어도 탭으로 열고 제목과 본문을 나눠 복사한다', {works: job([], gian)}, async ({page, open, rig, wait}) => {
    await open('첫째'); await wait(80)
    assert.deepEqual(await page.locator('#tabs button').allTextContents(), ['기안문']); assert.equal(await page.isVisible('#draftbox'), true)
    for (const id of ['open', 'saveas', 'where', 'copyto', 'versions', 'restore', 'versus', 'size', 'savebundle', 'page', 'empty', 'hold']) assert.equal(await page.isVisible('#' + id), false, id)
    for (const name of ['제목 복사', '본문 복사', '제목·본문 함께 복사']) await page.click(`#draftbox button:text-is("${name}")`)
    assert.deepEqual((await passed(rig)).map(([, a]) => a.text), ['체험학습 실시', '1. 관련\n2. 실시합니다.  끝.', '체험학습 실시\n\n1. 관련\n2. 실시합니다.  끝.'])
  })
  await scene('본문만 두 번 고쳐도 기안문 제목이 남는다', {works: job([], [...gian, ...['둘째 본문', '셋째 본문'].flatMap(body => [{who: 'teacher', at, text: '본문만 고쳐 줘'}, {who: 'agent', at, text: fence('기안문', body)}])])}, async ({page, open, wait}) => {
    await open('첫째'); await wait(80); assert.deepEqual(await page.locator('#draftbox pre').allTextContents(), ['체험학습 실시', '셋째 본문'])
  })
  await scene('검산에서 기안문을 누르면 기안문 탭으로 가고 문서로 돌아올 수 있다', {works: job([file('안내.hwpx')], gian), verify: {looked: {인원: 2}, unread: 0, list: [{kind: '같은 줄', name: '기안문', shown: '45명', spot: ''}]}}, async ({page, open, wait}) => {
    const seen = () => page.locator('#tabs [aria-selected=true]').getAttribute('title')
    await open('첫째'); await wait(150); assert.equal(await seen(), '안내.hwpx'); assert.equal(await page.isVisible('#draftbox'), false)
    await page.click('.verify .number'); await wait(80); assert.equal(await page.locator('#tabs [aria-selected=true]').textContent(), '기안문')
    assert.deepEqual([await page.isVisible('#draftbox'), await page.isVisible('#page'), await page.isVisible('#open')], [true, false, false])
    await page.click('#tabs button[title="안내.hwpx"]'); await wait(150)
    assert.deepEqual([await page.isVisible('#draftbox'), await page.isVisible('#page'), await page.isVisible('#open')], [false, true, true])
  })

  await scene('기다리는 문서가 둘이면 모두 적용하고 못 한 것을 알린다', {works: job([...pend('안내.hwpx'), ...pend('표.xlsx')]), view: {...page2, changes: [], version: 3, prior: 2}, replies: {acceptAll: {applied: ['안내.hwpx'], failed: [{name: '표.xlsx', error: '파일이 열려 있습니다'}]}}}, async ({page, open, rig, wait, text}) => {
    await open('첫째'); await wait(150); assert.equal(await text('#acceptall'), '문서 2개 모두 적용')
    await page.click('#acceptall'); await wait(80); assert.deepEqual(await passed(rig), [['acceptAll', {id: '첫째'}]])
    assert.match(await text('#notice'), /1개를 적용.*표\.xlsx \(파일이 열려 있습니다\)/); assert.equal(await page.locator('#acceptall').isEnabled(), true)
    await rig(documents => rig.push('첫째', {documents}), [...pend('안내.hwpx'), file('표.xlsx')]); await wait(80); assert.equal(await page.isVisible('#acceptall'), false)
  })
  await scene('문서가 둘 이상이면 한 폴더에 묶어 저장한다', {works: job([file('안내.hwpx'), file('표.xlsx')]), view: plan, replies: {saveBundle: {saved: ['안내.hwpx'], skipped: [{name: '표.xlsx', reason: '같은 이름이 있습니다'}], folder: 'D:/결과'}}}, async ({page, open, rig, wait, text}) => {
    await open('첫째'); await wait(150); await page.click('#savebundle'); await wait(80)
    assert.deepEqual(await passed(rig), [['saveBundle', {id: '첫째'}]]); assert.match(await text('#notice'), /1개를 저장.*D:\/결과.*표\.xlsx \(같은 이름이 있습니다\)/)
    await rig(documents => rig.push('첫째', {documents}), [file('안내.hwpx'), file('도구.html')]); await wait(80); assert.equal(await page.isVisible('#savebundle'), false) // 화면 도구는 세지 않는다
  })

  const wrong = {kind: '같은 줄', name: '안내.hwpx', shown: '45명', spot: 'a', suggest: '46명', source: {name: '명단.jpg', ocr: true}}
  for (const [name, was, reply, text] of [['값만 있는 칸', '45명', {version: 2}, '46명'], ['문장 속 값', '참가 45명, 인솔 145명', {version: 2}, '참가 46명, 인솔 145명'], ['같은 값이 둘인 문장', '45명 가운데 45명', {version: 2}, null], ['고치지 못한 칸', '45명', {error: '고치지 못했습니다'}, '46명']]) await scene(`검산에서 출처를 보이고 그 값으로 맞춘다: ${name}`, {works: job([file('안내.hwpx')]), view: {...plan, spots: {a: was}}, verify: {looked: {인원: 2}, unread: 0, list: [wrong]}, replies: {quickEdit: reply}}, async ({page, open, rig, wait}) => {
    await open('첫째'); await wait(150); assert.equal(await page.textContent('.verify .src'), '출처: 명단.jpg (사진 OCR · 확인 필요)')
    assert.equal(await page.textContent('.verify .fit'), '"46명"(으)로 맞추기'); await page.click('.verify .fit'); await wait(150)
    assert.deepEqual(await passed(rig), text === null ? [] : [['quickEdit', {id: '첫째', name: '안내.hwpx', version: 1, spot: 'a', op: 'replace', text}]])
    assert.equal(await page.inputValue('#input'), text === null || reply.error ? '"안내.hwpx"의 45명 값을 46명(으)로 맞춰 주세요.' : '')
    assert.equal(await rig(() => rig.said.length), 0)
  })

  await scene('다시 검산하는 동안에는 앞 결과로 맞추지 못하고, 맞출 때는 검산한 버전을 넘긴다', {works: job([file('안내.hwpx')]), view: {...plan, spots: {a: '45명'}}, verify: {looked: {인원: 2}, unread: 0, list: [wrong]}, replies: {quickEdit: {version: 3}}}, async ({page, open, rig, wait}) => {
    const fit = page.locator('.verify .fit'), sent = async () => (await passed(rig)).map(([, a]) => a.version)
    await open('첫째'); await wait(150); assert.equal(await fit.isEnabled(), true)
    await rig(() => { rig.waits = {verify: []}; rig.old = document.querySelector('.verify .fit') })
    await rig(documents => rig.push('첫째', {documents}), [file('안내.hwpx', {versions: [{n: 1, at}, {n: 2, at}]})]); await wait(150)
    assert.equal(await fit.isDisabled(), true); assert.equal(await rig(() => rig.waits.verify.length), 1)
    // 화면이 바뀌기 전에 누른 단추여도 최신 버전이 아니라 검산한 버전을 넘겨 엔진이 막게 한다
    await rig(() => rig.old.click()); await wait(150); assert.deepEqual(await sent(), [1])
    await rig(() => { const go = rig.waits.verify; rig.waits = null; go.forEach(yes => yes()) }); await wait(150)
    assert.equal(await fit.isEnabled(), true); await fit.click(); await wait(150); assert.deepEqual(await sent(), [1, 2])
  })

  await scene('세특 확인을 적는 동안 목록과 카드의 단추를 함께 막는다', {works: job(sheets), waits: {sure: []}, view: {...page2, changes: [], setuk: {title: '세특', rows: [student(1, {spot: '0!C2'}), student(2, {spot: '0!C3'})]}}}, async ({page, open, rig, wait}) => {
    await open('첫째'); await wait(150); await page.click('button:text-is("한 명씩 나란히 보기")')
    const both = [page.locator('.setuk-card button[aria-pressed]'), page.locator('.students li').nth(0).locator('button[aria-pressed]')], look = () => Promise.all(both.map(async b => [await b.isDisabled(), await b.getAttribute('aria-pressed')]))
    await both[0].click(); await wait(50); assert.deepEqual(await look(), [[true, 'false'], [true, 'false']])
    assert.equal(await page.locator('.students li').nth(1).locator('button[aria-pressed]').isEnabled(), true) // 다른 학생은 막지 않는다
    await rig(() => rig.waits.sure.shift()()); await wait(50); assert.deepEqual(await look(), [[false, 'true'], [false, 'true']])
    assert.deepEqual((await passed(rig)).map(([, a]) => [a.row.이름, a.on]), [['학생1', true]])
  })

  await scene('세특을 한 명씩 근거, 초안, 점검으로 나란히 본다', {works: job(sheets), view: {...page2, changes: [], setuk: {title: '세특', rows: [student(1, {limit: 750, year: 2026}), student(2, {근거: '', noEvidence: true, issues: ['근거가 없습니다.']})]}}}, async ({page, open, rig, wait, text}) => {
    await open('첫째'); await wait(150); assert.equal(await page.locator('.setuk-card').count(), 0)
    await page.click('button:text-is("한 명씩 나란히 보기")'); const card = page.locator('.setuk-card'), press = name => card.locator(`button:text-is("${name}")`)
    assert.deepEqual(await card.locator('h4').allTextContents(), ['근거 원문', '세특 초안', '점검 결과'])
    assert.match(await text('.setuk-card'), /학생1.*발표.*근거 수준: 중.*초안.*6 \/ 750바이트 · 2026학년도 기재요령.*걸린 항목이 없습니다/s)
    await press('확인').click(); await wait(50); assert.equal(await press('확인함').getAttribute('aria-pressed'), 'true'); assert.equal((await passed(rig))[0][1].row.이름, '학생1')
    assert.equal(await press('이전 학생').isDisabled(), true); await press('다음 학생').click()
    assert.match(await text('.setuk-card'), /학생2.*근거가 비어 있습니다.*근거가 없습니다/s); assert.deepEqual([await press('확인').isDisabled(), await press('다음 학생').isDisabled()], [true, true])
    await press('이전 학생').click(); assert.match(await text('.setuk-card h3'), /학생1/)
  })

  const blank = {...plan, spots: {a: '[명단:이름]', b: '칸'}}, group = (id, n) => ({id, name: `${id}반`, people: Array.from({length: n}, () => ({name: '가상'}))})
  await scene('명단 자리가 있는 문서를 넣어 둔 명단으로 채운다', {works: job([file('명렬.hwpx')]), view: blank, replies: {fillRoster: {version: 2, filled: 3}, roster: {lists: [], words: []}}}, async ({page, open, rig, wait, text}) => {
    await open('첫째'); await wait(150); await page.click('#fillroster'); await wait(50)
    assert.match(await text('#notice'), /명단을 먼저 넣어 주세요/); assert.deepEqual(await passed(rig), [])
    await rig(lists => { rig.replies.roster.lists = lists }, [group('1', 3)]); await page.click('#fillroster'); await wait(150)
    assert.deepEqual(await passed(rig), [['fillRoster', {id: '첫째', name: '명렬.hwpx', listId: '1'}]]); assert.match(await text('#notice'), /학생 3명으로 채웠습니다/)
    // 명단이 여럿이면 고른 것으로만 채운다
    await rig(lists => { rig.replies.roster.lists = lists }, [group('1', 3), group('2', 4)]); await page.click('#fillroster'); await wait(50); assert.equal((await passed(rig)).length, 1)
    await page.click('#rosterpick button:text-is("2반 (4명)")'); await wait(150); assert.equal((await passed(rig))[1][1].listId, '2')
    await rig(() => rig.push('첫째', {state: 'working', status: '읽는 중'})); await wait(80); assert.equal(await page.isVisible('#fillroster'), false)
  })
  await scene('명단 자리가 없으면 채우기 단추를 두지 않는다', {works: job([file('안내.hwpx')]), view: plan}, async ({page, open, wait}) => { await open('첫째'); await wait(150); assert.equal(await page.isVisible('#fillroster'), false) })
  for (const [name, spots] of [['명렬.hwpx', {a: '[명단:오타]'}], ['발표.pptx', {a: '[명단:이름]'}], ['표.xlsx', {a: '="[명단:이름]"'}]]) await scene(`채울 수 없는 명단 자리에는 채우기 단추를 두지 않는다: ${name}`, {works: job([file(name)]), view: {...plan, spots}}, async ({page, open, wait}) => {
    await open('첫째'); await wait(150); assert.equal(await page.isVisible('#page'), true); assert.equal(await page.isVisible('#fillroster'), false)
  })
  // 묶음 E: 숫자로 가기, 글자 끌어 고르기, Tab
  const sums = {...one, html: '<!doctype html><p data-spot="a">총 1,406,000원</p><p data-spot="b">지원 406,000원</p><p data-spot="c">간식 21,500원씩</p><p data-spot="d">차감 -5,000원</p><p data-spot="e">정산 5,000원</p><p data-spot="f">단가 58원</p><p data-spot="g">참가 58명</p>', spots: {a: '총 1,406,000원', b: '지원 406,000원', c: '간식 21,500원씩', d: '차감 -5,000원', e: '정산 5,000원', f: '단가 58원', g: '참가 58명'}}
  const numbers = [{what: '지원금', after: '406,000원'}, {what: '간식', after: '약 21,500원'}, {what: '정산', after: '5,000원'}, {what: '인원', after: '약 58명'}, {what: '없는 값', after: '1,500원'}]
  await scene('숫자의 근거를 누르면 더 긴 수나 부호·단위가 다른 값이 아니라 그 자리로 간다', {works: job([file('안내.hwpx')], [...talk(1), {who: 'agent', at, text: '만들었습니다.', numbers}]), view: sums}, async ({page, open, rig, wait, text}) => {
    await open('첫째'); await wait(150)
    await rig(() => { document.getElementById('page').contentWindow.Element.prototype.scrollIntoView = function () { rig.went = this.dataset.spot } })
    const jump = async k => { await rig(() => { rig.went = null }); await page.locator('#summary button.number').nth(k).click(); await wait(50); return rig(() => rig.went) }
    assert.deepEqual([await jump(0), await jump(1), await jump(2), await jump(3), await jump(4)], ['b', 'c', 'e', 'g', null]); assert.match(await text('#notice'), /이 값이 없습니다/)
  })
  await scene('미리보기에서 글자를 끌어 고르면 자리를 짚지 않고, 그냥 누르면 짚는다', {works: job([file('안내.hwpx')]), view: {...one, html: '<!doctype html><p data-spot="a">끌어서 복사할 만큼 넉넉히 긴 문단입니다</p>', spots: {a: '끌어서 복사할 만큼 넉넉히 긴 문단입니다'}}}, async ({page, open, rig, wait}) => {
    await open('첫째'); await wait(150)
    // sandbox="allow-same-origin" iframe에서는 CDP mouse 이벤트가 멈출 수 있어, iframe 내부 이벤트와 선택 범위로 드래그·클릭 분기를 직접 확인한다
    await rig(() => {
      const doc = document.getElementById('page').contentDocument, p = doc.querySelector('[data-spot=a]'), r = doc.createRange()
      p.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true, clientX: 10, clientY: 10}))
      r.setStart(p.firstChild, 0); r.setEnd(p.firstChild, 6); doc.getSelection().removeAllRanges(); doc.getSelection().addRange(r)
      p.dispatchEvent(new MouseEvent('click', {bubbles: true, detail: 1, clientX: 90, clientY: 10}))
    }); await wait(50)
    assert.equal(await rig(() => document.getElementById('page').contentDocument.getSelection().toString()), '끌어서 복사')
    assert.equal(await page.isVisible('#spot'), false)
    await rig(() => {
      const doc = document.getElementById('page').contentDocument, p = doc.querySelector('[data-spot=a]')
      p.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true, clientX: 40, clientY: 10}))
      p.dispatchEvent(new MouseEvent('click', {bubbles: true, detail: 1, clientX: 40, clientY: 10}))
    }); await wait(50) // 골라 둔 글자 위를 제자리에서 누르면 한 번에 짚는다
    assert.equal(await page.isVisible('#spot'), true)
  })
  const reply = next => [...talk(1), {who: 'agent', at, text: '답입니다.', next}]
  await scene('Tab은 흐린 다음 말이 보일 때만 채우고, 없으면 다음 단추로 간다', {works: [work('main'), work('첫째', {messages: reply(['다음 말'])}), work('둘째', {messages: reply([])})]}, async ({page, open, rig, wait}) => {
    const press = async key => { await page.focus('#input'); await page.keyboard.press(key); return [await page.inputValue('#input'), await rig(() => document.activeElement.id === 'input')] }
    await open('둘째'); assert.deepEqual(await press('Tab'), ['', false])
    await open('첫째'); assert.match(await page.getAttribute('#input', 'placeholder'), /^다음 말/)
    assert.deepEqual(await press('Shift+Tab'), ['', false]); assert.deepEqual(await press('Tab'), ['다음 말', true])
    // 로그인이 풀려 다음 말 대신 다른 안내가 보이면 채우지 않는다
    await page.fill('#input', ''); await rig(() => rig.push('둘째', {state: 'failed', fail: {kind: 'login'}})); await wait(80)
    assert.match(await page.getAttribute('#input', 'placeholder'), /다시 연결/); assert.deepEqual(await press('Tab'), ['', false])
  })
  const row = (id, name, more) => ({id, name, state: 'login', now: false, ...more}), prefs = agreed => ({zooms: [], agreed})
  const count = (rig, name) => rig(name => rig.calls.filter(c => c === name).length, name), agree = page => page.click('#connect button:has-text("동의하고 연결")')
  await scene('AI를 처음 연결할 때 보낼 곳을 알리고, 동의하기 전에는 연결하지 않는다', {works: works(), replies: {beta: {told: true}, ais: [row('chatgpt', 'ChatGPT'), row('claude', 'Claude')], connect: 'failed'}}, async ({page, rig, wait}) => {
    await page.click('#connect .row:has-text("ChatGPT")'); assert.match(await page.textContent('#connect'), /보낼 곳은 ChatGPT입니다/); assert.equal(await count(rig, 'connect'), 0)
    if (process.env.SHOT) await page.screenshot({path: process.env.SHOT})
    await page.click('#connect button:has-text("취소")'); assert.equal(await page.isVisible('#connect .row:has-text("Claude")'), true); assert.equal(await count(rig, 'setPrefs'), 0)
    await page.click('#connect .row:has-text("ChatGPT")'); await agree(page); await wait(80)
    assert.equal(await count(rig, 'connect'), 1); assert.equal(await count(rig, 'setPrefs'), 1)
    await page.click('#connect button:has-text("다시 연결하기")'); await wait(80); assert.equal(await count(rig, 'connect'), 2) // 동의한 AI는 다시 묻지 않는다
  })
  await scene('이미 로그인된 다른 AI로 바꿀 때도 처음 한 번 동의를 받는다', {works: works(), replies: {prefs: prefs(['chatgpt']), ais: [row('chatgpt', 'ChatGPT', {state: 'on', now: true}), row('claude', 'Claude', {state: 'on'})]}}, async ({page, rig, wait}) => {
    const swap = async () => { await page.click('#brain'); await wait(50); await page.click('#brains [role=menuitemradio]:has-text("Claude")') }
    await swap(); assert.match(await page.textContent('#connect'), /보낼 곳은 Claude입니다/); assert.equal(await count(rig, 'use'), 0)
    await page.click('#connect button:has-text("취소")'); assert.equal(await page.isVisible('#connect'), false)
    await swap(); await agree(page); await wait(80); assert.equal(await count(rig, 'use'), 1); assert.equal(await page.isVisible('#connect'), false)
  })
  await scene('직접 넣은 주소는 주소마다 동의를 받는다', {works: works(), replies: {prefs: prefs(['http://10.0.0.1/v1']), ais: [row('chatgpt', 'ChatGPT')], others: [{id: 'custom:athena', name: '직접 넣는 주소', kind: 'address', model: '', address: '', ask: 'need'}], models: [], said: '', connect: 'done'}}, async ({page, rig, wait}) => {
    const join = async address => { await page.click('#connect button:has-text("다른 AI 연결하기")'); await page.click('#connect .row'); await page.fill('[name=address]', address); await page.fill('[name=model]', '합성'); await page.click('.join button') }
    await join('http://10.0.0.2/v1'); assert.match(await page.textContent('#connect'), /보낼 곳은 http:\/\/10\.0\.0\.2\/v1입니다/); assert.equal(await count(rig, 'connect'), 0)
    await page.click('#connect button:has-text("취소")'); await join('http://10.0.0.1/v1'); await wait(80); assert.equal(await count(rig, 'connect'), 1)
  })
  await scene('설정의 AI 목록에서 바꿀 때와 연결할 때도 동의를 받는다', {works: works(), replies: {beta: {told: true}, prefs: prefs(['chatgpt', 'http://10.0.0.1/v1']), ais: [row('chatgpt', 'ChatGPT', {state: 'on', now: true}), row('claude', 'Claude'), row('gemini', 'Gemini', {state: 'on', picked: true}), row('custom:athena-1', '직접 넣는 주소', {state: 'on', picked: true, address: 'http://10.0.0.1/v1/'})], connect: 'done'}}, async ({page, rig, wait}) => {
    const press = async name => { await page.click(`#ais button:has(b:text-is("${name}"))`); await wait(50) }, cancel = () => page.click('#connect button:has-text("취소")')
    await page.click('#prefs'); await press('Gemini'); assert.match(await page.textContent('#connect'), /보낼 곳은 Gemini입니다/); assert.equal(await count(rig, 'use'), 0); await cancel()
    await press('Claude'); assert.match(await page.textContent('#connect'), /보낼 곳은 Claude입니다/); assert.equal(await count(rig, 'connect'), 0); await cancel()
    await press('직접 넣는 주소'); assert.equal(await count(rig, 'use'), 1) // 동의한 주소는 묻지 않는다
  })
  await scene('목록에서 고른 AI도 동의를 받고, 주소를 함께 넣으면 주소마다 묻고 암호와 키는 적지 않는다', {works: works(), replies: {beta: {told: true}, ais: [row('chatgpt', 'ChatGPT')], others: [{id: 'lmstudio', name: 'LM Studio', kind: 'key', model: '합성', address: 'http://127.0.0.1:1234/v1', ask: 'may'}, {id: 'gemini', name: 'Gemini', kind: 'key', model: '합성', address: '', ask: ''}], models: [], said: '', connect: 'failed'}}, async ({page, rig, wait}) => {
    await rig(() => { const go = agent.do; agent.do = (name, a) => { if (name === 'setPrefs') rig.kept = structuredClone(a.agreed); return go(name, a) } })
    const join = async (name, fill) => { await page.click('#connect button:has-text("다른 AI 연결하기")'); await page.click(`#connect .row:has-text("${name}")`); for (const key in fill) await page.fill(`[name=${key}]`, fill[key]); await page.click('.join button'); await wait(80) }
    const back = async () => { await page.click('#connect button:has-text("다른 AI 고르기")') }
    await join('Gemini', {key: '열쇠'}); assert.match(await page.textContent('#connect'), /보낼 곳은 Gemini입니다/); assert.equal(await count(rig, 'connect'), 0); await page.click('#connect button:has-text("취소")')
    await join('LM Studio', {}); assert.match(await page.textContent('#connect'), /보낼 곳은 LM Studio입니다/); await agree(page); await wait(80); assert.equal(await count(rig, 'connect'), 1); await back()
    await join('LM Studio', {address: ' https://me:pw@outside.example/v1/?key=1 '}); assert.match(await page.textContent('#connect'), /보낼 곳은 LM Studio \(https:\/\/outside\.example\/v1\)입니다/); assert.equal(await count(rig, 'connect'), 1)
    await agree(page); await wait(80); assert.equal(await count(rig, 'connect'), 2); assert.deepEqual(await rig(() => rig.kept), ['lmstudio', 'https://outside.example/v1'])
  })
  assert.deepEqual(failed, [], '떨어진 장면이 있습니다')
} finally { await browser.close() }
