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
      onShow: show => show('main'), onFiles() {}, onChange() {}, onSaying() {}, onAis() {}, onPrefs() {}, onPane() {}, onFolder() {}, onNotice() {}, onWeb() {},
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
        return ({list: works, ais: [{id: 'chatgpt', name: '합성', state: 'on', now: true}], prefs: {zooms: [], paper: 'plain'}, papers: {now: 'plain', list: [{id: 'plain', name: '다듬은 양식', about: ''}]}, news: {list: []}, roster: {lists: [], words: []}})[name] || []
      },
      onSigning() {}, onTermOut() {}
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
  await click('#put'); await click('#attach') // 문서를 열어 좁으니 "넣기" 안에 있다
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
    const page = await browser.newPage({offline: true, viewport: {width: 1280, height: 720}, ...(process.env.SHOTS && {deviceScaleFactor: 2})}), errors = []
    page.on('pageerror', e => errors.push(e.message)); page.setDefaultTimeout(3000)
    await page.addInitScript(set => {
      const rig = window.rig = {picks: [], texts: {}, people: {}, marks: [], words: [], stuck: [], verify: null, slow: false, held: null, view: null, timed: [], ...set, passed: [], asks: [], gates: [], said: [], calls: [], sifts: [], counts: [], reads: 0}
      if (rig.watched) Object.defineProperty(rig.works.find(w => w.id === rig.watched).messages[0], 'text', {get() { rig.reads++; return '글' }})
      if (rig.bridge) window.athena = {pendingSends: n => { rig.counts.push(n) }}
      // 일이 달라졌다는 소식. 앱에서 오는 것처럼 늘 새 사본을 준다
      rig.push = (id, more) => { const next = structuredClone({...rig.works.find(w => w.id === id), ...more, updated: new Date().toISOString()}); rig.works = rig.works.map(w => w.id === id ? next : w); rig.change(next) }
      window.agent = {
        onShow() {}, onFiles() {}, onPrefs(f) { const was = rig.prefs; rig.prefs = moved => { was?.(moved); f(moved) } }, onPane() {}, onFolder() {}, onNotice() {}, onWeb() {}, onAis() {}, onChange(f) { rig.change = f }, onSaying(f) { rig.saying = f },
        async do(name, a) {
          rig.calls.push(name)
          if (name === 'pick') return rig.picks
          if (name === 'pickFolder') return ['상담 기록']
          if (name === 'sift') { rig.sifts.push(structuredClone(a)); if (a.files[0] === '상담 기록') return {files: rig.inside, why: '', folders: Object.fromEntries(rig.inside.map(f => [f, '상담 기록']))}; return {files: a.files.filter(f => !a.protect || !f.endsWith('.zip')), why: a.protect && a.files.some(f => f.endsWith('.zip')) ? '압축 파일은 넣지 않았습니다.' : '', ...(rig.raw && {raw: a.files.map(file => ({file, what: '사진'}))})} }
          if (name === 'remove') rig.passed.push([name, structuredClone(a)])
          if (name === 'drafts') return []
          if (name === 'keepDrafts') rig.drafts = structuredClone(a.list)
          if (name === 'underline') return {spans: []}
          if (name === 'toSee') return false
          if (['undo', 'savedAt', 'keepTimed', 'quickEdit', 'copy', 'acceptAll', 'saveBundle', 'fillRoster', 'sure', 'score', 'scoreAsked', 'rewriteSkill', 'keepDuty', 'remake'].includes(name)) rig.passed.push([name, structuredClone(a)])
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
              raw: (rig.late || []).filter(f => a.files.includes(f)).map(file => ({file, what: '형식'})), files: a.files.map(name => ({name, people: rig.people[name] || 0, text: rig.texts[name] || '', ...(rig.late?.includes(name) && {raw: true})})), questions: rig.words.filter(word => !hide.includes(word)).map(word => ({word, context: word + ' 둘레'}))}
          }
          if (name === 'say') { rig.said.push(structuredClone(a)); if (rig.held) await new Promise(yes => rig.held.push(yes)); if (rig.fail) throw new Error(rig.fail); return [] }
          return ({list: rig.works, ais: [{id: 'chatgpt', name: '합성', state: 'on', now: true}], prefs: {zooms: [], paper: 'plain'}, papers: {now: 'plain', list: [{id: 'plain', name: '다듬은 양식', about: ''}]}, news: {list: []}, roster: {lists: [{id: 1, name: '명단', people: []}], words: []}})[name] || []
        },
        onSigning() {}, onTermOut() {}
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

  await scene('프로젝트의 일 모두 지우기는 그 프로젝트의 일만 보낸다', {works: [work('main'), work('밖'), work('안1', {project: '행사'}), work('안2', {project: '행사', archived: true}), work('딴', {project: '연수'})], replies: {projects: ['행사', '연수'], projectMenu: 'empty', remove: ['안1', '안2']}}, async ({page, rig}) => {
    await page.click('#works button[aria-label="행사 프로젝트 메뉴"]')
    await page.waitForFunction(() => rig.passed.length)
    assert.deepEqual(await rig(() => window.rig.passed), [['remove', {ids: ['안1', '안2']}]])
  })

  await scene('파일 화면에서 찾는 것이 없으면 목록 첫 줄 자리에 알리고, 폴더 하나에서 찾았으면 다른 폴더에서도 찾는다', {works: works()}, async ({page, wait, rig, text}) => {
    await rig(() => { const was = agent.do, asked = rig.asked = [], file = {name: '3월 공문.hwpx', path: 'D:\\자료\\3월 공문.hwpx', kind: '한글', at: 1, size: 1}
      agent.do = async (name, a) => name === 'fileRoots' ? {roots: [{name: '내려받기', path: 'C:\\내려받기'}, {name: '자료', path: 'D:\\자료'}], usual: []} : name === 'fileFind' ? (asked.push([a.path, a.text]), {list: a.path || a.text !== '공문' ? [] : [file], more: false}) : was(name, a) })
    await page.click('#browse'); await page.dblclick('#filesroom [role=option]:has-text("내려받기")'); await wait(50)
    const top = () => rig(() => { const line = document.querySelector('#filesroom .told').getBoundingClientRect(), sorts = document.querySelector('#filesroom .sorts').getBoundingClientRect(); return line.top - sorts.bottom })
    assert.match(await text('#filesroom .told'), /빈 폴더/); assert.ok(await top() < 40)
    await page.fill('#filesroom .find', '공문'); await wait(400)
    assert.match(await text('#filesroom .told'), /^"내려받기" 안에는 찾는 이름이 없습니다\./); assert.ok(await top() < 40, '창 맨 아래가 아니라 목록 자리에 보인다')
    await page.click('#filesroom .told button:text-is("다른 폴더에서도 찾기")'); await wait(50)
    assert.deepEqual(await rig(() => rig.asked), [['C:\\내려받기', '공문'], [null, '공문']]); assert.equal(await page.locator('#filesroom [role=option]').count(), 1); assert.equal(await text('#filesroom .told'), ''); assert.equal(await page.inputValue('#filesroom .find'), '공문')
    await page.fill('#filesroom .find', '없는 말'); await wait(400); assert.equal(await text('#filesroom .told'), '찾는 이름이 없습니다.')
  })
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
    assert.deepEqual(await page.locator('#files > span > .name + button').allTextContents(), ['가린 것 없음 · 확인'])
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
  await scene('폴더째 넣은 자료는 한 줄로 접고, 펴서 하나씩 빼거나 통째로 뺀다', {works: works(), inside: ['상담 기록/가.txt', '상담 기록/3월/나.txt', '상담 기록/다.doc'], late: ['상담 기록/다.doc'], picks: ['라.txt'], texts: {'상담 기록/가.txt': '[학생1] [학생2]', '상담 기록/3월/나.txt': '[학생2] [학생3]'}, marks: ['[학생1]', '[학생2]', '[학생3]']}, async ({page, open, rig, wait, text, send}) => {
    await open('첫째'); await page.click('#attachfolder'); await wait(100); await page.click('#attach'); await wait(100)
    assert.equal(await page.locator('#files > span').count(), 2); assert.match(await text('#files'), /^상담 기록 폴더 · 3개이름 3개 가림 · 확인가리지 못함 1개×라\.txt/)
    await page.click('#files .name'); assert.equal(await page.locator('#files .folder > span').count(), 3)
    await page.click('#files button[title="나.txt 빼기"]'); await wait(100); assert.match(await text('#files .name'), /폴더 · 2개/)
    await send('맡길 말'); await wait(100); assert.deepEqual(await rig(() => rig.said[0].files), ['상담 기록/가.txt', '상담 기록/다.doc', '라.txt'])
    await page.click('#attachfolder'); await wait(100); await page.click('#files button[title="상담 기록 폴더 빼기"]'); assert.equal((await text('#files')).trim(), '')
  })
  await scene('고쳐서 다시 넣은 파일의 가리지 못함을 지우고, 자료를 모두 뺀 자리에는 경고를 새로 띄운다', {works: works(), picks: ['가.txt', '다.pdf'], late: ['다.pdf']}, async ({page, open, rig, wait, text, send}) => {
    const cautions = () => rig(() => rig.calls.filter(name => name === 'caution').length)
    await open('첫째'); await page.click('#attach'); await wait(100); assert.match(await text('#files'), /다\.pdf가리지 못함/); assert.equal(await cautions(), 1)
    await page.click('#attach'); await wait(100); assert.match(await text('#files'), /다\.pdf가리지 못함/); assert.equal(await cautions(), 1) // 그대로 다시 넣으면 다시 살펴 같은 결과를 보인다
    await rig(() => { rig.late = [] }); await page.click('#attach'); await wait(100); assert.doesNotMatch(await text('#files'), /가리지 못함/); assert.match(await text('#files'), /다\.pdf가린 것 없음/)
    await rig(() => { rig.late = ['다.pdf'] }); await page.click('#files button[title="다.pdf 빼기"]'); await page.click('#attach'); await wait(100); assert.equal(await cautions(), 1) // 다른 파일이 남아 있다
    await page.click('#files button[title="다.pdf 빼기"]'); await page.click('#files button[title="가.txt 빼기"]'); await page.click('#attach'); await wait(100); assert.equal(await cautions(), 2)
    await send('맡길 말'); await wait(100); assert.equal(await rig(() => rig.said.length), 1); await page.click('#attach'); await wait(100); assert.equal(await cautions(), 3)
  })
  await scene('사진을 넣는 사이 보내면 그림째 가기 전에 멈추고, 다시 누르면 간다', {works: works(), picks: ['가.png'], raw: true}, async ({page, open, rig, wait, text, send}) => {
    await open('첫째'); await rig(() => { const go = window.agent.do; window.agent.do = async (name, a) => { if (name === 'pick') await new Promise(yes => { rig.arrive = yes }); return go(name, a) } })
    await page.click('#attach'); await send('맡길 말'); await rig(() => rig.arrive()); await wait(150)
    assert.equal(await rig(() => rig.said.length), 0); assert.equal(await page.inputValue('#input'), '맡길 말'); assert.match(await text('#files'), /가\.png.*그림째 보냄/)
    assert.match(await text('#notice'), /가\.png: 사진 속 이름과 얼굴은 가리지 못합니다\. 아직 보내지 않았습니다/)
    await page.click('#send'); await wait(150); assert.deepEqual(await rig(() => rig.said.map(a => a.files)), [['가.png']])
    await open('둘째'); await page.click('#attach'); await send('다른 일'); await rig(() => rig.arrive()); await wait(150); assert.equal(await rig(() => rig.said.length), 1) // 다른 일에서 넣었던 사진도 이 말에서는 처음이다
  })
  await scene('기다리던 말의 파일이 가리지 못하는 것으로 드러나면 보내기 전에 보이고, 다시 누르면 간다', {works: works(), picks: ['가.txt', '다.pdf'], late: ['다.pdf'], slow: true}, async ({page, open, rig, wait, text, send}) => {
    await open('첫째'); await page.click('#attach'); await wait(50); await send('맡길 말')
    await rig(() => rig.gates.shift()()); await wait(100)
    assert.equal(await rig(() => rig.said.length), 0); assert.equal(await page.inputValue('#input'), '맡길 말')
    assert.match(await text('#files'), /다\.pdf가리지 못함/); assert.match(await text('#notice'), /다\.pdf: 읽지 못해 가리지 못합니다\. 아직 보내지 않았습니다/)
    assert.ok(await rig(() => rig.calls.includes('caution')))
    await page.click('#send'); await wait(100); assert.deepEqual(await rig(() => [rig.asks.length, rig.said.map(a => a.files)]), [1, [['가.txt', '다.pdf']]])
  })
  await scene('보호를 끈 새 일의 자료를 보호를 켜며 들고 가면 다시 거른다', {works: works(), picks: ['가.txt', '나.zip']}, async ({page, rig, wait, text}) => {
    await rig(() => document.getElementById('bare').click()); await page.click('#attach'); await wait(50); await page.fill('#input', '쓰던 글')
    await rig(() => document.getElementById('protect').click()); await wait(100)
    assert.deepEqual(await rig(() => rig.sifts.map(s => s.protect)), [false, true]); assert.match(await text('#files'), /가\.txt/); assert.doesNotMatch(await text('#files'), /나\.zip/)
  })
  const talked = [{who: 'teacher', text: '명찰을 읽어 줘', at, sent: [1], talk: 't'}, {who: 'agent', text: '읽었습니다.', at}]
  await scene('사진마다 그림째 보낼지 글자만 보낼지 바꾸고, 고른 대로 보낸다', {works: [work('main'), work('첫째', {messages: talked, queued: [{text: '이것도 봐 줘', files: ['C:/명찰.jpg'], letters: ['C:/명찰.jpg']}], paused: true}), work('셋째', {protect: false})], picks: ['C:/명찰.jpg', 'C:/칠판.png', 'C:/계획.hwpx'],
    replies: {sent: {text: '전체 글', said: '명찰을 읽어 줘', files: [], used: [], guide: '', count: null, pictures: ['사진1.jpg', '사진2.png']}}}, async ({page, open, rig, wait, send, text}) => {
    const how = () => page.locator('#files .how').allTextContents(), shot = async name => {
      if (!process.env.SHOTS) return
      for (const mode of ['light', 'dark']) { await page.evaluate(mode => { document.documentElement.dataset.mode = mode }, mode); await page.emulateMedia({colorScheme: mode}); await wait(200); await page.screenshot({path: `${process.env.SHOTS}/${name} ${mode === 'light' ? '밝은' : '어두운'} 화면.png`}) }
    }
    await open('첫째'); assert.match(await text('.queued'), /명찰\.jpg \(글자만\)/)
    await page.click('#attach'); await wait(100)
    assert.deepEqual(await how(), ['그림째 보냄', '그림째 보냄']) // 한글 문서에는 없다
    await page.click('#files .how >> nth=0'); assert.deepEqual(await how(), ['글자만 보냄', '그림째 보냄']); await shot('사진마다 보내는 방법 고르기')
    await open('셋째'); await open('첫째'); assert.deepEqual(await how(), ['글자만 보냄', '그림째 보냄']) // 다른 일을 보고 와도 남는다
    await send('맡길 말'); await wait(100)
    assert.deepEqual(await rig(() => rig.said[0].letters), ['C:/명찰.jpg'])
    await page.click('button:has-text("보낸 내용 보기")'); await page.waitForSelector('#sent[open]')
    assert.match(await text('#sent'), /그림째 보낸 사진 2장.*사진1\.jpg, 사진2\.png/s); await shot('보낸 내용에 적힌 그림')
    await page.keyboard.press('Escape')
    await open('셋째'); await page.click('#attach'); await wait(100); assert.deepEqual(await how(), []) // 보호를 끈 일은 고를 것이 없다
  })
  const shoot = page => async name => {
    if (!process.env.SHOTS) return
    for (const mode of ['light', 'dark']) { await page.evaluate(mode => { document.documentElement.dataset.mode = mode }, mode); await page.emulateMedia({colorScheme: mode}); await page.waitForTimeout(200); await page.screenshot({path: `${process.env.SHOTS}/${name} ${mode === 'light' ? '밝은' : '어두운'} 화면.png`}) }
  }
  await scene('고쳐서 다시 보낼 때 앞서 넣은 사진을 보이고 글자만으로 바꾼다', {works: [work('main'), work('첫째', {messages: [{...talked[0], files: ['명찰.jpg', '칠판.png', '글자만.png', '계획.hwpx']}, talked[1]], photos: {'명찰.jpg': {}, '칠판.png': {}, '글자만.png': {letters: true}}})]}, async ({page, open, rig, wait, send, text}) => {
    const how = () => page.locator('#files .how').allTextContents()
    await open('첫째'); assert.deepEqual(await how(), [])
    await page.click('button:has-text("고쳐서 다시 보내기")')
    assert.match(await text('#redo'), /앞서 넣은 사진 2장도 함께 보냅니다/); assert.deepEqual(await how(), ['그림째 보냄', '그림째 보냄'])
    await page.click('#files .how >> nth=0'); assert.deepEqual(await how(), ['글자만 보냄', '그림째 보냄'])
    assert.match(await text('#redo'), /앞서 넣은 사진 1장도 함께 보냅니다/); await shoot(page)('고쳐 다시 보낼 때 앞서 넣은 사진')
    await page.click('#redo button'); assert.deepEqual(await how(), []) // 새 말로 보내면 앞말의 사진은 따라가지 않는다
    await page.click('button:has-text("고쳐서 다시 보내기")'); assert.deepEqual(await how(), ['글자만 보냄', '그림째 보냄']) // 고른 것은 남아 있다
    await page.click('#files .how >> nth=1'); assert.doesNotMatch(await text('#redo'), /앞서 넣은 사진/)
    await send('글자만 읽어 줘'); await wait(100)
    assert.deepEqual(await rig(() => rig.said[0].letters), ['명찰.jpg', '칠판.png'])
  })
  await scene('고쳐서 다시 보내며 그때로 되돌리기를 고르면 계획, 앞서 넣은 사진과 함께 그대로 넘기고, 되돌릴 것이 없으면 묻지 않는다. 보호를 끈 메인 대화도 같다', {works: ['main', '첫째'].map(id => work(id, {protect: false, messages: [{...talked[0], plan: true, files: ['명찰.jpg']}, talked[1]], photos: {'명찰.jpg': {}},
    documents: [{name: '명단.xlsx', versions: [{n: 1, ai: true, hash: 'a', at: '2020-01-01T00:00:00Z', file: '1'}, {n: 2, ai: true, hash: 'b', at: '2099-01-01T00:00:00Z', file: '2'}]}]})).concat(work('둘째', {messages: talked}))}, async ({page, open, rig, wait, send}) => {
    const again = () => page.locator('button:text-is("고쳐서 다시 보내기")').first().click(), box = page.locator('#redo label'), go = async id => { if (id !== 'main') return open(id); await page.evaluate(() => document.getElementById('main').click()); await wait(50) }
    for (const id of ['main', '첫째']) {
      await go(id); await again(); assert.equal((await box.textContent()).trim(), '고친 문서 1개도 그때로 되돌리기'); assert.equal(await page.isChecked('#rewind'), false)
      await box.click(); await open('둘째'); await again(); assert.equal(await box.isVisible(), false); await page.click('#redo button') // 다른 일을 보고 와도 고른 것은 그 자리에 남는다
      await go(id); assert.equal(await page.isChecked('#rewind'), true); await send('고친 말'); await wait(100)
    }
    assert.deepEqual(await rig(() => rig.said.map(a => [a.id, a.text, a.redo === rig.works[0].messages[0].at, a.rewind, a.plan])), [['main', '고친 말', true, true, true], ['첫째', '고친 말', true, true, true]])
  })
  await scene('덜 가려져 멈춘 말을 입력 칸에 다시 넣으면 그 사진이 함께 가고, 빼면 가지 않는다', {works: [work('main'), work('첫째', {messages: talked, photos: {'명찰.jpg': {}, '칠판.png': {}}, queued: [{text: '읽어 줘', files: [], carry: ['명찰.jpg', '칠판.png'], held: '덜 가려지게 되어 보내지 않았습니다.'}]})], replies: {unqueue: true}}, async ({page, open, rig, wait, send}) => {
    await open('첫째'); await page.click('button:has-text("입력칸에 다시 넣기")'); await wait(100)
    assert.equal(await page.locator('#files .how').count(), 2)
    await page.click('#files button[aria-label="칠판.png 빼기"]'); assert.equal(await page.locator('#files .how').count(), 1)
    await send('읽어 줘'); await wait(100); assert.deepEqual(await rig(() => rig.said[0].carry), ['명찰.jpg'])
  })
  await scene('넣은 사진이 모두 빠진 자리에 다시 넣으면 경고 창을 또 띄운다', {works: [work('main'), work('첫째')], picks: ['C:/명찰.jpg'], raw: true}, async ({page, rig, wait}) => {
    const warned = () => rig(() => rig.calls.filter(c => c === 'caution').length)
    await page.click('#new'); await page.click('#attach'); await wait(50); await page.click('#attach'); await wait(50); assert.equal(await warned(), 1)
    await page.click('#files button[aria-label="명찰.jpg 빼기"]'); await page.click('#attach'); await wait(50); assert.equal(await warned(), 2)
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
  const asking = (...list) => [{who: 'teacher', at, text: '정리'}, {who: 'agent', at, text: '학급', asks: list.map(ask => ({ask, choices: [{label: '예', say: '예'}]}))}]
  await scene('자판으로 누른 단추가 사라져도 초점이 이어지고, 이어 누른 Enter가 글을 보내지 않는다', {works: [work('main'), work('첫째', {messages: asking('몇 반인가요?', '며칠인가요?')}), work('둘째')]}, async ({page, rig, wait}) => {
    const on = () => rig(() => { const a = document.activeElement; return a.id || a.dataset.id || a.ariaLabel || a.textContent }), key = async k => { await page.keyboard.press(k); await wait(100) }
    const push = async messages => { await page.evaluate(m => window.rig.push('첫째', {messages: m}), messages); await wait(100) }
    await page.focus('#works [data-id="첫째"]'); await key('Enter'); assert.equal(await on(), '첫째')
    await page.focus('#works .dots'); const dots = await on(); await rig(() => window.rig.push('둘째', {title: '새 이름'})); await wait(100); assert.equal(await on(), dots)
    await page.fill('#input', '쓰다 만 글')
    await page.focus('#talk .ask button'); await push(asking('며칠인가요?')); assert.equal(await on(), '며칠인가요?') // 남은 물음
    await page.focus('#talk .ask button'); await push([]); assert.notEqual(await on(), 'input'); await key('Enter'); assert.deepEqual(await rig(() => window.rig.said), [])
    await page.focus('#send'); await key('Enter'); assert.equal(await on(), 'input')
    const two = ['가.hwpx', '나.hwpx'].map(name => ({name, versions: [{n: 1, at}, {n: 2, at}]})); await page.evaluate(d => window.rig.push('첫째', {documents: d}), two); await wait(100)
    if (await page.isHidden('#works')) { await page.focus('[data-side=history]'); await key('Enter') }
    await page.locator('#works .versions button', {hasText: '되돌리기'}).nth(1).focus(); await rig(() => window.rig.push('둘째', {title: '또 새 이름'})); await wait(100); assert.equal(await on(), '첫째') // 보던 일의 줄로 가고, 첫 문서의 되돌리기로는 가지 않는다
    await page.focus('#works [data-id="첫째"]'); await page.mouse.click(900, 60); await page.evaluate(() => document.activeElement.blur()); await push([]); assert.equal(await rig(() => document.activeElement === document.body), true) // 마우스로 빈 곳을 누른 뒤에는 빼앗지 않는다
  })

  await scene('왼쪽 찾기는 메뉴 화면에서도 열리고, 화살표와 Enter로 고르고, Esc는 찾는 말부터 지운다', {works: [work('main'), work('첫째'), work('둘째', {project: '학급'})]}, async ({page, rig}) => {
    const on = () => rig(() => { const a = document.activeElement; return a.id || a.dataset.id || a.textContent }), find = () => page.inputValue('#find'), row = id => page.locator(`#works [data-id="${id}"]`)
    await rig(() => document.getElementById('duties').click()); await page.focus('#due'); await page.keyboard.press('Control+k'); assert.equal(await on(), 'find')
    await page.keyboard.type('둘째'); await page.keyboard.press('ArrowDown'); assert.equal(await on(), '둘째'); await page.keyboard.press('ArrowUp'); assert.equal(await on(), 'find')
    await page.keyboard.press('Enter'); assert.equal(await row('둘째').getAttribute('aria-current'), 'true')
    await page.focus('#find'); await page.keyboard.press('Escape'); assert.equal(await find(), ''); assert.equal(await row('첫째').isVisible(), true); assert.equal(await on(), 'find')
  })

  await scene('보호를 끄며 쓰다 만 다른 글로 가면 앞의 자료를 뺀 알림을 지운다', {works: works(), picks: ['가.txt', '나.zip']}, async ({page, open, rig, wait, text}) => {
    const click = id => rig(id => document.getElementById(id).click(), id)
    await click('bare'); await page.click('#attach'); await wait(50); assert.match(await text('#files'), /나\.zip/) // 보호를 끈 새 일에 쓰다 만 글
    await open('첫째'); await page.click('#new'); await page.click('#attach'); await wait(50)
    assert.match(await text('#notice'), /압축 파일은/); assert.doesNotMatch(await text('#files'), /나\.zip/)
    await click('protect'); assert.match(await text('#files'), /나\.zip/); assert.equal(await page.locator('#notice').isVisible(), false)
  })
  await scene('보내지 않은 새 일에서 고른 명령 허락은 그 자리를 떠나면 비우고, 보낸 말에는 떠나도 그대로 간다', {works: works()}, async ({page, open, rig, wait, text, send}) => {
    const bare = () => rig(() => document.getElementById('bare').click()), way = () => text('#permission')
    const never = async () => { await page.click('#permission'); await page.click('#permissions button:has-text("묻지 않기")'); assert.match(await text('#permissions'), /떠 있는 물음/); await page.click('#permissions button:text-is("켜기")'); assert.match(await way(), /묻지 않기/) }
    await bare(); await never(); await open('첫째'); await bare(); assert.match(await way(), /위험할 때만/)
    await never(); await page.fill('#input', '들고 갈 글'); for (let n = 0; n < 2; n++) await rig(() => document.getElementById('protect').click()); assert.match(await way(), /위험할 때만/)
    await rig(() => { const was = agent.do; agent.do = async (name, a) => { if (name !== 'start') return was(name, a); rig.said.push(structuredClone(a)); if (rig.fail) throw new Error(rig.fail); return '둘째' } })
    await rig(() => { rig.fail = '실패' }); await never(); await page.click('#send'); await wait(50); assert.match(await way(), /묻지 않기/) // 보내지 못했으면 글과 함께 돌려놓는다
    await rig(() => { rig.fail = ''; document.getElementById('send').click(); document.querySelector('#works [data-id="첫째"]').click() }); await wait(50)
    assert.deepEqual(await rig(() => rig.said.map(a => a.permission)), ['never', 'never']); await bare(); assert.match(await way(), /위험할 때만/)
  })
  await scene('새 일을 맡기면 온 소식으로 바로 넘어가고, 소식이 없을 때만 목록을 다시 받는다', {works: works()}, async ({page, rig, wait, send}) => {
    await rig(() => { const was = agent.do; rig.lists = 0; agent.do = async (name, a) => { if (name === 'list') rig.lists++; if (name !== 'start') return was(name, a); if (rig.told) rig.change(rig.made); else rig.works = [...rig.works, rig.made]; return rig.made.id } })
    for (const [id, told] of [['처음 듣는', false], ['소식 온', true]]) {
      await rig(next => Object.assign(rig, next), {told, made: {...work(id), title: `${id} 일`}})
      await page.click('#new'); await send('맡길 말'); await wait(50)
      assert.equal(await page.textContent('#title'), `${id} 일`); assert.equal(await rig(() => rig.lists), 1)
    }
  })
  await scene('허락 상자가 떠 있을 때 보낸 말은 답이 아니고, 쓴 말이 있을 때만 하지 않고 전하는 단추를 보인다', {picks: ['가.txt'], works: [work('main'), {...work('첫째'), protect: false, state: 'working', permits: [{id: 'p1', text: 'rm -rf 사진', why: 'recursive delete'}, {id: 'p2', text: 'rm b'}]}, {...work('둘째'), protect: false, state: 'working'}]}, async ({page, open, rig, wait, send, text}) => {
    const tell = page.locator('#messages .ask button:text-is("하지 않고 쓴 말 전하기")'), shown = async () => { await wait(30); return (await tell.all()).length && await tell.evaluateAll(all => all.filter(b => b.checkVisibility()).length) }
    await rig(() => { const was = agent.do; agent.do = async (name, a) => { if (name === 'permit') rig.passed.push([rig.said.length, structuredClone(a)]); return was(name, a) } })
    await open('첫째'); assert.doesNotMatch(await page.getAttribute('#input', 'placeholder'), /하지 않게/); assert.match(await text('#messages .ask'), /되돌리기 어려울/); assert.equal(await shown(), 0)
    await send('응 해 줘'); await wait(50); assert.deepEqual(await rig(() => [rig.said.length, rig.passed]), [1, []]) // 보낸 말은 줄에 설 뿐 물음에 답하지 않는다
    await page.fill('#input', ' '); assert.equal(await shown(), 0)
    await page.fill('#input', '아니, 이름만 알려 줘'); assert.equal(await shown(), 2)
    await rig(() => rig.push('첫째', {status: '찾는 중'})); assert.equal(await shown(), 2)
    await page.click('#attach'); assert.equal(await shown(), 0); await page.click('#files button[title$="빼기"]'); assert.equal(await shown(), 2)
    await page.locator('#messages .ask', {hasText: 'rm b'}).locator('button:text-is("하지 않고 쓴 말 전하기")').click(); await wait(50)
    assert.deepEqual(await rig(() => rig.passed), [[2, {id: '첫째', ask: 'p2', answer: 'no', said: '아니, 이름만 알려 줘'}]]); assert.equal(await page.inputValue('#input'), ''); assert.equal(await shown(), 0)
    await page.fill('#input', '계획부터'); assert.equal(await shown(), 2); await page.click('#ask'); await page.click('#ways button:has-text("계획 먼저")'); assert.equal(await shown(), 0); await page.click('#ask'); await page.click('#ways button:has-text("바로 하기")'); assert.equal(await shown(), 2)
    await rig(() => { rig.fail = '실패' }); await page.fill('#input', '다시'); await tell.first().click(); await wait(50) // 말을 보내지 못했으면 거절하지 않고 글을 돌려놓는다
    assert.equal(await rig(() => rig.passed.length), 1); assert.equal(await page.inputValue('#input'), '다시')
  })
  await scene('기다리는 것에 모인 다른 일의 허락 상자에는 입력 칸의 글을 전하는 단추가 없다', {works: [work('main'), {...work('첫째'), protect: false, state: 'working', permits: [{id: 'p1', text: 'rm -rf 사진'}]}, {...work('둘째'), protect: false}]}, async ({page, open, wait}) => {
    await open('둘째'); await page.fill('#input', '둘째에 할 말'); await page.evaluate(() => document.querySelector('[data-side=waits]').click()); await wait(50)
    assert.equal(await page.locator('#waits button:text-is("하지 않기")').isVisible(), true); assert.equal(await page.locator('#waits button:text-is("하지 않고 쓴 말 전하기")').evaluateAll(all => all.filter(b => b.checkVisibility()).length), 0)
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
    assert.match(await text('#notice'), /메인 대화의 말을 보내지 못했습니다.*살피기 실패/); assert.match(await text('#main'), /못 보냄/)
    await page.click('#notice button:text-is("열기")')
    assert.equal(await rig(() => document.body.classList.contains('board')), false); assert.equal(await page.inputValue('#input'), '돌아올 말'); assert.doesNotMatch(await text('#main'), /못 보냄/)
  })

  await scene('찾기 칸은 다른 일로 따라가지 않고, 보관하면 어디 있는지 알린다', {works: [work('main'), work('첫째', {messages: talk(4)}), work('둘째'), work('셋째', {state: 'working', status: '하는 중'})], replies: {workMenu: 'archive', learned: {skills: [], memories: []}}}, async ({page, open}) => {
    await open('첫째'); await page.click('#seeker'); await page.fill('#seekword', '긴'); assert.equal(await page.isVisible('#seek'), true)
    await open('둘째'); assert.equal(await page.isVisible('#seek'), false); assert.equal(await page.getAttribute('#seeker', 'aria-expanded'), 'false')
    const archive = async id => { await page.click(`#works [data-id="${id}"]`, {button: 'right'}); await page.waitForSelector('#notice:not([hidden])'); return page.innerText('#notice') }
    assert.match(await archive('둘째'), /다른 일을 열면/); assert.match(await page.innerText('#works'), /둘째/) // 보고 있는 일은 제자리에 둔다
    assert.match(await archive('첫째'), /맨 아래 "보관한 일"에 있습니다/); assert.match(await page.innerText('#works'), /보관한 일/)
    assert.match(await archive('셋째'), /일이 끝나면/)
    for (const id of ['13반', '3반', '3반']) { await page.evaluate(id => { window.rig.replies.skills = [{id, about: '표'}] }, id); await page.evaluate(() => document.getElementById('skills').click()); await page.click('.room[open] button:text-is("맡기기")') }
    assert.equal(await page.inputValue('#input'), '13반 스킬대로 해 줘. 3반 스킬대로 해 줘.') // 비슷한 말은 붙이고 같은 말은 한 번만
  })

  await scene('메인 대화는 멈춘 일을 끝난 일이라고 하지 않는다', {works: [work('main', {messages: [{who: 'work', at, work: '첫째', state: 'stopped', text: '멈췄습니다'}, {who: 'work', at, work: '둘째', state: 'done', text: '했습니다'}]}), work('첫째', {state: 'stopped'}), work('둘째')]}, async ({page, wait}) => {
    await page.click('#main'); await wait(50)
    assert.deepEqual(await page.locator('#messages .go').allTextContents(), ['멈춤: 첫째', '끝난 일: 둘째'])
  })

  const said = (who, text, more) => ({who, at, text, ...more}), later = n => new Date(Date.parse(at) + n * 1000).toISOString()
  await scene('접힌 말에 답을 받았으면 그 뒤에 되돌렸다는 앱의 말이 있어도 멈춤이라고 하지 않는다', {works: [work('main', {messages: [said('teacher', '폴더 정리해 줘'), said('agent', '정리했습니다.'), said('app', '작업 폴더의 파일을 그 말 앞으로 되돌렸습니다.'),
    said('teacher', '다시 해 줘', {at: later(1)}), said('app', '일을 멈췄습니다.'), said('app', '작업 폴더의 파일을 그 말 앞으로 되돌렸습니다.'), said('teacher', '끝', {at: later(2)}), said('agent', '네')]}), work('첫째')]}, async ({page, wait}) => {
    await page.click('#main'); await wait(50)
    assert.deepEqual(await page.locator('#messages details.past summary > span').allTextContents(), ['답함', '멈춤'])
  })
  const undone = (n, back) => ({n, at: later(n), back, count: 1, list: [{kind: '고침', path: '가.txt'}]}), took = [said('teacher', '고쳐 줘', {at: later(1)}), said('agent', '고쳤습니다.', {at: later(1.5)}), ...[2, 3].map(n => said('app', '되돌렸습니다', {at: later(n)}))]
  await scene('되돌리기를 뒤집는 단추는 그 뒤에 또 바꿨어도 있고, 취소한 것을 뒤집으면 다시 되돌리기라고 한다', {works: [work('main'), work('첫째', {protect: false, messages: took.slice(0, 3), edits: [undone(1), undone(2, true)]}), work('둘째', {protect: false, messages: took, edits: [undone(1), undone(2, true), undone(3, 'off')]}), work('셋째', {protect: false, messages: [...took, said('teacher', '또', {at: later(4)}), said('agent', '네', {at: later(5)})], edits: [undone(1), undone(2, true), undone(3, 'off'), undone(4)]})]}, async ({page, open, wait}) => {
    const names = async id => { await open(id); await wait(50); return (await page.locator('#messages .message > button.link').allTextContents()).filter(t => /되돌리기/.test(t)) }, first = '이 말 앞으로 파일 되돌리기'
    assert.deepEqual([await names('첫째'), await names('둘째'), await names('셋째')], [[first, '되돌리기 취소'], [first, '다시 되돌리기'], [first, '다시 되돌리기', first]])
  })
  await scene('고쳐서 다시 보내기를 그만두면 손대지 않은 글은 비우고, 손댄 글과 쓰던 글은 남긴다', {works: [work('main'), work('첫째', {messages: [said('teacher', '활동지 고쳐 줘'), said('agent', '고쳤습니다.')]})]}, async ({page, open}) => {
    const redo = () => page.click('#messages button:text-is("고쳐서 다시 보내기")'), now = () => page.inputValue('#input')
    await open('첫째'); await redo(); assert.equal(await now(), '활동지 고쳐 줘'); await page.click('#redo button'); assert.equal(await now(), '')
    await redo(); await page.keyboard.press('Escape'); assert.equal(await page.isVisible('#redo'), false); assert.equal(await now(), '')
    await redo(); await page.fill('#input', '활동지 2번만 고쳐 줘'); await page.click('#redo button'); assert.equal(await now(), '활동지 2번만 고쳐 줘')
    await page.fill('#input', '쓰던 글'); await redo(); await page.click('#redo button'); assert.equal(await now(), '쓰던 글')
    await redo(); await page.fill('#input', '길게 고쳐 쓴 글'); await redo(); assert.equal(await now(), '길게 고쳐 쓴 글') // 같은 단추를 또 눌러도 둔다
    await page.keyboard.press('Escape'); assert.equal(await now(), '쓰던 글\n\n길게 고쳐 쓴 글')
  })
  await scene('작업 폴더 단추는 보호를 끈 일에만 있고, 명령을 물을 때 폴더 안은 되돌릴 수 있다고 알린다', {works: [work('첫째'), work('둘째', {protect: false, state: 'working', folders: ['C:/자료'], permits: [{id: 'a', text: 'rm -r 자료/옛것'}]}), work('셋째', {protect: false, state: 'working', permits: [{id: 'b', text: 'rm -r 옛것'}]})]}, async ({page, open, wait, text}) => {
    await open('첫째'); assert.equal(await page.isVisible('#folderpick'), false)
    await page.fill('#find', '작업 폴더'); await wait(50); await page.click('#works button:has-text("작업 폴더 고르기")'); assert.equal(await page.isVisible('#protect'), true); await page.keyboard.press('Escape'); await page.fill('#find', '') // 이름으로 찾으면 켜고 끄는 곳으로 데려간다
    await open('둘째'); await wait(50); assert.equal(await page.isVisible('#folderpick'), true); assert.match(await text('.ask small'), /작업 폴더 안의 파일은 사본이 있어 되돌릴 수 있습니다/)
    await open('셋째'); await wait(50); assert.doesNotMatch(await text('.ask small'), /작업 폴더/)
    await page.click('#new'); assert.equal(await page.isVisible('#folderpick'), false)
    await page.evaluate(() => document.getElementById('protect').click()); assert.equal(await page.isVisible('#folderpick'), true)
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
    assert.deepEqual(await page.locator('#files > span > .name + button').allTextContents(), ['이름 2 · 연락처 1 가림 · 확인할 말 1개', '연락처 1개 가림 · 확인할 말 1개', '가린 것 없음 · 확인'])
  })

  await scene('확인할 말이 한 파일에 다 들어 있으면 보내기 옆에서 되풀이하지 않고, 파일에 없는 말이 있으면 알린다', {works: works(), ...two, texts: {'가.txt': '하늘 별빛', '나.txt': '아무 말', '다.txt': '아무 말'}}, async ({page, open, rig, wait, text}) => {
    await open('첫째'); await page.click('#attach'); await wait(50)
    assert.equal(await page.isVisible('#asking'), false)
    await page.click('#files button:has-text("확인할 말 2개")'); assert.equal(await page.locator('.check.own .questions > div').count(), 2); await page.click('.check.own .go')
    await rig(() => { rig.words = [...rig.words, '구름'] }); await page.click('#files button[title$="빼기"]'); await page.click('#attach'); await page.waitForSelector('#asking:visible')
    assert.equal(await text('#asking'), '확인할 이름 3개 · 보기'); await page.click('#asking'); assert.match(await text('.check.own .questions'), /구름/)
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
    assert.match(await text('#notice'), /새 일의 말을 보내지 못했습니다/); assert.match(await text('#new'), /못 보냄/)
    await page.click('#new'); assert.doesNotMatch(await text('#new'), /못 보냄/); assert.equal(await page.inputValue('#input'), '새 일의 말')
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

  const lastSpring = (d => { d.setFullYear(d.getFullYear() - 1); return d.toISOString() })(new Date())
  await scene('작년 이맘때의 긴 파일 이름은 잘리지 않고 줄을 바꾼다', {works: [work('main'), work('첫째', {created: lastSpring, documents: [{name: '2학년 현장체험학습 가정통신문 학부모 배부용 최종 확인본 2반 3반 4반.hwpx', versions: [{n: 1, at: lastSpring}]}]})]}, async ({page, wait}) => {
    await page.click('#today'); await wait(80)
    assert.equal(await page.locator('#board .past b').first().evaluate(b => b.scrollWidth <= b.clientWidth), true)
  })
  await scene('오늘 화면에서 다운로드나 다른 폴더를 그 자리에서 더해 새로 받은 파일을 본다', {works: works(), replies: {fileInbox: {list: [], none: true}}}, async ({page, rig, wait, text}) => {
    await rig(() => { const was = agent.do; agent.do = async (name, a) => { if (name === 'fileAdd') { rig.passed.push(structuredClone(a)); if (a.key) rig.replies.fileInbox = {list: [{name: '공문.hwpx', path: 'C:/공문.hwpx', kind: '한글', at: Date.now()}]} } return was(name, a) } })
    await page.click('#today'); await wait(80); await page.click('#inbox button:text-is("다른 폴더 고르기")'); await wait(50); assert.equal(await page.isVisible('#inbox button:text-is("다운로드 폴더 더하기")'), true) // 창을 그냥 닫았다
    await page.click('#inbox button:text-is("다운로드 폴더 더하기")'); await wait(80)
    assert.deepEqual(await rig(() => rig.passed), [{}, {key: 'downloads'}]); assert.match(await text('#inbox'), /공문\.hwpx/); assert.equal(await page.isVisible('#board'), true)
  })
  await scene('새로 받은 파일은 새 일에 넣기만 하고 시킬 말은 적지 않는다', {works: works(), replies: {fileInbox: {none: false, more: false, list: [{name: '안내.hwpx', path: 'C:/안내.hwpx', kind: '한글', at: Date.now()}]}, fileUse: ['C:/안내.hwpx']}}, async ({page, wait, text}) => {
    await page.click('#today'); await wait(80); await page.check('#inbox input'); await page.click('#inbox button:text-is("1개를 새 일에 넣기")'); await wait(150)
    assert.equal(await page.inputValue('#input'), ''); assert.equal(await page.isVisible('#board'), false); assert.match(await text('#notice'), /"새 일"의 자료로 넣었습니다/)
  })
  await scene('오늘 화면에 다녀와도 보던 자리로 돌아온다', {works: [work('main', {messages: talk(30)}), work('첫째')]}, async ({page, rig, wait}) => {
    const at = () => rig(() => { const m = document.getElementById('messages'); return [Math.round(m.scrollTop), Math.round(m.scrollHeight - m.scrollTop - m.clientHeight)] })
    await page.click('#main'); await wait(50); assert.ok((await at())[1] < 2)
    await page.click('#today'); await wait(50); await page.click('#main'); await wait(50); assert.ok((await at())[1] < 2, '맨 아래')
    await rig(() => { document.getElementById('messages').scrollTop = 250 }); await wait(50)
    await page.click('#today'); await wait(50); await page.click('#main'); await wait(50); assert.equal((await at())[0], 250)
  })

  const day3 = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('sv') }
  await scene('오늘 화면에서 마감을 적고, 적는 동안 다시 그려도 글자와 초점이 남는다', {works: [work('main'), work('첫째')], replies: {today: {clock: {found: false}, duties: [{id: 'a', text: '정산', due: day3(1)}, {id: 'b', text: '수합', due: day3(20)}], year: null, bells: null}}}, async ({page, rig, wait}) => {
    await page.click('#today'); await page.click('.adddue'); await page.keyboard.type('현장'); await page.evaluate(() => dispatchEvent(new Event('online'))); await wait(50) // 화면을 다시 그리는 소식
    assert.equal(await rig(() => document.activeElement.value), '현장')
    await page.fill('.due input[type=date]', day3(1)); await page.click('.due button >> nth=0'); await wait(100)
    assert.equal(await page.isVisible('.due'), false); assert.equal(await rig(() => document.activeElement.className), 'adddue')
    assert.match(await page.innerText('.later'), /1개/)
    await page.dblclick('.acts button:has-text("끝냄")'); await wait(50); assert.match(await page.innerText('#notice'), /정산[\s\S]*되돌리기/)
    assert.deepEqual((await rig(() => rig.passed)).filter(([n]) => n === 'keepDuty').map(([, a]) => a), [{text: '현장', due: day3(1)}, {id: 'a', done: true}])
  })

  await scene('오늘 화면은 지난 마감과 오늘 마감을 앞에, 이어서 하기를 맨 뒤에 둔다', {works: [work('main'), work('첫째'), work('예약', {timed: 'a', created: at})], replies: {today: {clock: {found: false}, duties: [{id: 'a', text: '셋', due: day3(1)}, {id: 'b', text: '둘', due: day3(0)}, {id: 'c', text: '하나', due: day3(-1)}], year: null, bells: null}}}, async ({page, open}) => {
    await open('첫째'); await page.click('#today'); await page.waitForSelector('.acts')
    assert.deepEqual(await page.locator('#board .aside > div > div > .kind').allInnerTexts(), ['마감 1일 지남', '오늘 마감', '마감 내일', '예약한 일', '이어서 하기'])
  })

  await scene('오늘 화면은 예약한 일이 한 답을 아직 열어 보지 않았으면 끝났다고 하지 않고 새 답이라고 알린다', {works: [work('main'), work('첫째'), work('예약', {timed: 'a', created: at, messages: [{who: 'teacher', text: '냉장고 온도를 적으라고 알려 줘', at}, {who: 'agent', text: '온도를 적어 주세요.', at: new Date(Date.now() + 6e4).toISOString()}]})]}, async ({page}) => {
    const line = page.locator('#board .aside > div > div').filter({has: page.locator('.kind', {hasText: '예약한 일'})})
    await page.click('#today'); await page.waitForSelector('#board .acts, #board .aside button'); assert.match(await line.innerText(), /새 답/); assert.doesNotMatch(await line.innerText(), /끝남/)
    await line.locator('button:text-is("결과 보기")').click(); await page.click('#today'); assert.match(await line.innerText(), /끝남/)
  })

  await scene('퇴근 전에는 맡은 일에 끝냄과 맡기기와 내일로가 하나씩 있고, 시간표가 없어도 자리가 겹치지 않는다', {works: works(), replies: {fileInbox: {none: false, more: false, list: [{path: '공문.hwpx', name: '공문.hwpx', kind: '한글', at}]}, today: {clock: {found: false}, duties: [{id: 'a', text: '정산', due: '2026-12-21'}, {id: 'b', text: '보고', due: '2026-12-22'}, {id: 'c', text: '나중', due: '2027-01-20'}], year: null, bells: null}}}, async ({page, rig, wait}) => {
    await page.clock.setFixedTime(new Date('2026-12-21T17:00:00')); await page.click('#today'); await page.waitForSelector('.wrapup'); await wait(50)
    assert.deepEqual(await page.locator('#board .aside .acts').evaluateAll(list => list.map(a => [...a.children].map(b => b.textContent))), [['끝냄', '맡기기', '내일로'], ['끝냄', '맡기기']])
    const boxes = await rig(() => ['#inbox', '.aside', '.week', '.wrapup'].map(s => { const {left, top, bottom} = document.querySelector('#board ' + s).getBoundingClientRect(); return {left, top, bottom} }))
    for (let n = 1; n < boxes.length; n++) assert.ok(boxes[n].left === boxes[0].left && boxes[n].top >= boxes[n - 1].bottom, JSON.stringify(boxes))
    await page.click('.acts button:has-text("내일로")'); await wait(50)
    assert.deepEqual((await rig(() => rig.passed)).filter(([n]) => n === 'keepDuty').map(([, a]) => a), [{id: 'a', due: '2026-12-22'}])
  })

  const lastly = new Date(); lastly.setFullYear(lastly.getFullYear() - 1)
  const old = id => work(id, {created: lastly.toISOString(), documents: [{name: '안내장.hwpx', versions: [{n: 1, at: lastly.toISOString()}, {n: 2, at}]}]})
  await scene('작년 문서를 다시 만들면 그 때의 판과 가릴 말을 넣고, 이름이 같은 문서가 둘이어도 초점이 남는다', {works: [work('main'), old('첫째'), old('둘째')], replies: {remake: {files: ['안내장.hwpx'], hide: ['까치']}}}, async ({page, rig, wait}) => {
    await page.click('#today'); await wait(100)
    const names = page.locator('#board .past b button'), again = page.locator('#board .past button:text-is("올해 것으로 다시 만들기")')
    for (const list of [names, again]) {
      await list.nth(1).focus(); await rig(() => rig.push('main', {})); await wait(100) // 소식이 오면 다시 그린다
      assert.equal(await list.nth(1).evaluate(b => b === document.activeElement), true)
    }
    await again.nth(1).click(); await wait(100)
    const [, asked] = await rig(() => rig.passed.find(([name]) => name === 'remake')); assert.equal(asked.n, 1)
    await page.click('#send'); await wait(100); assert.deepEqual(await rig(() => rig.asks.at(-1).hide), ['까치'])
  })

  const paper = [{name: '표.xlsx', versions: [{n: 1, at}]}], asks = [{ask: '날짜를 정해 주세요', choices: [{label: '월요일', say: '월요일'}]}]
  const result = [...talk(6), {who: 'teacher', at, text: '표 만들어 줘'}, {who: 'agent', at, text: '결과 요약입니다.', asks}]
  await scene('결과는 되물은 것을 먼저, 답과 어긋난 값을 그 아래에 보인다', {works: [work('main'), work('첫째', {messages: result, documents: paper})], verify: {looked: {요일: 3}, unread: 0, list: [{kind: '요일', name: '표.xlsx', shown: '12월 3일(월)', spot: 'a'}]}}, async ({page, open, rig, wait}) => {
    await open('첫째'); await wait(100)
    const y = await rig(() => { const top = e => e.getBoundingClientRect().top, box = document.getElementById('talk').getBoundingClientRect(); return {answer: top([...document.querySelectorAll('#talk .message.agent')].at(-1)), ask: top(document.querySelector('#talk .ask')), verify: top(document.querySelector('#talk .verify')), from: box.top, to: box.bottom} })
    assert.ok(y.ask < y.answer && y.answer < y.verify, JSON.stringify(y)); assert.ok(y.ask >= y.from && y.ask < y.from + 140, '열면 되물은 것이 맨 위에 보인다: ' + JSON.stringify(y))
    await page.click('#talktabs [data-tab=chat]'); await wait(50); assert.equal(await rig(() => document.getElementById('messages').nextElementSibling.id), 'asks', '대화에서는 말한 차례대로 아래에 둔다')
    assert.equal(await page.locator('#talk :text("결과 요약입니다.")').count(), 1)
    assert.match(await page.textContent('.verify'), /1군데/)
  })
  await scene('마지막 말이 앱의 알림이어도 되물은 것이 맨 위에 보인다', {works: [work('main'), work('첫째', {messages: [...result.slice(0, -1), {...result.at(-1), text: '긴 답입니다.\n\n'.repeat(60)}, {who: 'app', at, text: '문서를 바로 고쳤습니다.'}], documents: paper})]}, async ({page, open, wait}) => {
    await open('첫째'); await wait(150); const top = await page.evaluate(() => document.querySelector('#asks .ask').getBoundingClientRect().top - document.getElementById('talk').getBoundingClientRect().top)
    assert.ok(top >= 0 && top < 140, String(top))
  })
  await scene('받은 자료와 다른 값은 어긋난 곳으로 세지 않고 접어 둔다', {works: [work('main'), work('첫째', {messages: result, documents: paper})], verify: {looked: {'같은 줄': 3}, unread: 0, list: [{kind: '같은 줄', name: '표.xlsx', shown: '464명', spot: 'a', suggest: '461명', given: true, source: {name: '3분기에 낸 것.hwpx', text: '461명', ocr: false}}]}}, async ({page, open, wait, text}) => {
    await open('첫째'); await wait(150)
    assert.equal(await text('#checked'), '숫자 검산 · 자료와 다른 곳 1'); assert.equal(await page.isVisible('.verify .fit'), false)
    await page.click('.verify summary:has-text("받은 자료와 값이 다른 곳 1")'); assert.equal(await page.isVisible('.verify .fit'), true); assert.match(await text('.verify'), /때와 대상이 다르면/)
  })
  await scene('검산에 이상이 없으면 한 줄로 줄인다', {works: [work('main'), work('첫째', {messages: result, documents: paper})], verify: {looked: {요일: 3}, unread: 0, list: []}}, async ({page, open, wait}) => {
    await open('첫째'); await wait(100)
    assert.equal((await page.locator('.verify').innerText()).trim(), '숫자 검산 · 어긋난 곳 없음'); assert.ok((await page.locator('.verify').boundingBox()).height < 40)
    await page.click('.verify summary'); assert.match(await page.locator('.verify').innerText(), /맞다는 뜻은 아닙니다/)
  })
  await scene('메인 대화가 시킨 일이 명령 허락을 기다리면 메인 대화에서 바로 답한다', {works: [work('main', {messages: [{who: 'teacher', at, text: '정리해 줘'}, {who: 'told', at, text: '정리', work: '첫째', open: true}]}), work('첫째', {protect: false, state: 'working', permits: [{id: 'p1', text: '# 옛것을 지웁니다\nrm 옛것.txt', always: false}]}), work('둘째', {protect: false, state: 'working', permits: [{id: 'p1', text: 'rm 딴것.txt', always: false}]})]}, async ({page, rig, wait, text}) => {
    await rig(() => { const go = agent.do; agent.do = (name, a) => { if (name === 'permit') rig.permitted = structuredClone(a); return go(name, a) } })
    await page.click('#main'); await wait(80); assert.equal(await page.locator('#messages .ask').count(), 1) // 여기서 시키지 않은 일의 것은 두지 않는다
    assert.match(await text('#messages .ask'), /첫째.*아테나의 설명: 옛것을 지웁니다.*rm 옛것/s); await page.click('#messages .ask button:text-is("이번만 허락")')
    assert.deepEqual(await rig(() => rig.permitted), {id: '첫째', ask: 'p1', answer: 'once'})
    await rig(() => rig.push('첫째', {permits: undefined})); await wait(100); assert.equal(await page.locator('#messages .ask').count(), 0)
  })
  await scene('메인 대화에 시킨 일의 허락과 물음, 메인의 물음이 함께 있으면 어느 일의 것인지 적고, 입력칸이 답하는 메인의 물음을 맨 아래에 둔다', {works: [work('main', {state: 'working', question: {id: 1, text: '몇 학년인가요?', choices: []}, messages: [{who: 'teacher', at, text: '정리해 줘'}, {who: 'told', at, text: '정리', work: '첫째', open: true}, {who: 'told', at, text: '찾기', work: '둘째', open: true}]}),
    work('첫째', {protect: false, state: 'working', permits: [{id: 'p1', text: 'rm 옛것.txt', always: false}], question: {id: 2, text: '언제까지인가요?', choices: []}}), work('둘째', {protect: false, state: 'working', permits: [{id: 'p1', text: 'rm 딴것.txt', always: false}]})]}, async ({page, open, rig, wait, send, text}) => {
    await rig(() => { rig.went = []; const go = agent.do; agent.do = (name, a) => { if (['permit', 'reply', 'say'].includes(name)) rig.went.push([name, a.id, a.ask, a.answer || a.text]); return go(name, a) } })
    const boxes = () => page.locator('#messages > .ask').evaluateAll(list => list.map(box => [box.querySelector(':scope > small:first-child')?.textContent || '', (box.querySelector('pre') || box.querySelector('h2')).textContent]))
    await page.click('#main'); await wait(80)
    assert.deepEqual(await boxes(), [['첫째', 'rm 옛것.txt'], ['첫째', '언제까지인가요?'], ['둘째', 'rm 딴것.txt'], ['', '몇 학년인가요?']])
    // 메인에 쓴 말은 메인의 물음에만 답하고 시킨 일의 허락은 그대로 둔다. 시킨 일의 상자에는 메인의 글을 전하는 단추를 두지 않는다
    const tells = async () => { await page.fill('#input', '쓰던 말'); await wait(50); const n = await page.locator('#messages > .ask button:text-is("하지 않고 쓴 말 전하기")').evaluateAll(all => all.filter(b => b.checkVisibility()).length); await page.fill('#input', ''); return n }
    assert.equal(await tells(), 0)
    await send('2학년'); await wait(50); assert.deepEqual(await rig(() => rig.went), [['reply', 'main', 1, '2학년']])
    await page.locator('#messages > .ask', {hasText: 'rm 딴것'}).locator('button:text-is("하지 않기")').click(); assert.deepEqual(await rig(() => rig.went.at(-1)), ['permit', '둘째', 'p1', 'no'])
    await rig(() => rig.push('main', {question: undefined, state: 'done'})); await wait(80); await send('다른 말'); await wait(50); assert.deepEqual(await rig(() => rig.went.slice(2).map(w => w.slice(0, 2))), [['say', 'main']])
    // 한 일에 둘이 함께 있어도 입력칸이 답하는 물음이 아래에 있다
    await open('첫째'); assert.deepEqual(await boxes(), [['', 'rm 옛것.txt'], ['', '언제까지인가요?']]); assert.equal(await tells(), 0, '물음의 답으로 가는 글은 거절과 함께 전하지 않는다'); await send('금요일'); await wait(50); assert.deepEqual(await rig(() => rig.went.at(-1)), ['reply', '첫째', 2, '금요일'])
  })
  await scene('일을 멈춘 뒤에도 줄 서 있던 말을 바로 보낼 수 있다', {works: [work('main'), work('첫째', {state: 'working', queued: ['다음 말', '그다음 말'], messages: talk(1)})]}, async ({page, open, rig, wait}) => {
    await rig(() => { const go = agent.do; agent.do = (name, a) => { if (name === 'holdQueue') rig.freed = structuredClone(a); return go(name, a) } })
    await open('첫째'); const labels = () => page.locator('.queued').first().locator('button').allTextContents()
    assert.ok((await labels()).includes('잠시 멈추기')); assert.ok(!(await labels()).includes('지금 보내기'))
    await rig(() => rig.push('첫째', {state: 'stopped'})); await wait(100); assert.ok(!(await labels()).includes('잠시 멈추기'))
    assert.equal(await page.locator('.queued button:text-is("지금 보내기")').count(), 1); await page.click('.queued button:text-is("지금 보내기")')
    assert.deepEqual(await rig(() => rig.freed), {id: '첫째', on: false})
  })
  await scene('자료 확인에서 가려진 표시를 누르면 그 말을 풀 단추가 뜬다', {works: works(), picks: ['합성.xlsx']}, async ({page, rig, wait}) => {
    await rig(() => { const go = agent.do; rig.free = []; agent.do = (name, a) => {
      if (name === 'check') { rig.free = a.free; rig.hide = a.hide; const pairs = [...Array(30).keys()].map(n => ({real: n === 20 ? '계획' : `이름${n}`, fake: `[학생${n + 1}]`})).concat(a.hide.map(real => ({real, fake: '[학생31]'}))).filter(p => !a.free.includes(p.real)); return Promise.resolve({seal: a.at, text: '', ai: '합성', scanned: [], refused: [], pairs, marks: [...pairs.map(p => p.fake), '[학생99]'], files: a.files.map(f => ({name: f, text: [...pairs.map(p => p.fake), '[학생99] 계획'].join('\n')}))}) }
      return go(name, a)
    } })
    await page.click('#attach'); await wait(300); await page.locator('#files button', {hasText: '확인'}).first().click(); await wait(100)
    const button = page.locator('.check.own footer .hide'), press = fake => page.click(`.check.own .seen mark:text-is("${fake}")`)
    await press('[학생21]'); assert.equal(await button.textContent(), '“계획” 가리지 않기')
    await page.click('.check.own .count'); assert.deepEqual(await rig(() => rig.free), []) // 표시를 눌러 본 것만으로는 풀리지 않는다
    await press('[학생99]'); assert.equal(await button.isVisible(), false) // 앞서 가려 보낸 표시
    await press('[학생21]'); await button.click(); await wait(300); assert.deepEqual(await rig(() => rig.free), ['계획']); assert.equal(await button.isVisible(), false)
    await page.locator('.check.own .seen pre').evaluate(pre => { const range = document.createRange(); range.selectNodeContents(pre.lastChild); getSelection().removeAllRanges(); getSelection().addRange(range); pre.dispatchEvent(new MouseEvent('mouseup', {bubbles: true})) })
    assert.equal(await button.textContent(), '이 말 가리기')
    await button.click(); await wait(300); assert.equal(await rig(() => rig.hide.length), 1)
    await press('[학생31]'); await button.click(); await wait(300); assert.deepEqual(await rig(() => rig.hide), []) // 잘못 더한 말은 도로 풀린다
  })
  await scene('함께 저장할 폴더를 고르면 보던 문서를 바로 한 번 저장하고 알린다', {works: [work('main'), work('첫째', {project: '체험', messages: result, documents: paper})], replies: {places: {}, pickPlace: {체험: 'D:/함께'}}}, async ({page, open, rig, wait, text}) => {
    await rig(() => { const go = agent.do; rig.copied = []; agent.do = (name, a) => { if (name === 'copyNow') { rig.copied.push(structuredClone(a)); rig.push('첫째', {copied: {at: 'D:/함께', files: {[a.name]: '지문'}}}); return Promise.resolve({ok: true}) } return go(name, a) } })
    await open('첫째'); await page.click('#copyto'); await wait(80)
    assert.deepEqual(await rig(() => rig.copied), [{id: '첫째', name: '표.xlsx'}]); assert.match(await text('#notice'), /지금부터 여기에도 저장합니다/)
    await page.click('#copyto'); await wait(80); assert.equal(await rig(() => rig.copied.length), 1) // 그대로 두었으면 다시 저장하지 않는다
  })
  await scene('다른 곳에 저장한 문서는 만든 문서와 파일 화면에서 저장한 곳을 다시 연다', {works: [work('main'), work('첫째', {messages: result, documents: paper, savedTo: {'표.xlsx': 'D:/학년부/표.xlsx'}}), work('둘째', {messages: result, documents: paper})],
    replies: {fileRoots: {roots: [], usual: []}, fileList: ['첫째', '둘째'].map(id => ({name: '표.xlsx', path: `made:${id}/표.xlsx`, kind: '엑셀', at: 1, size: 1, made: {id, name: '표.xlsx', saved: id === '첫째'}}))}}, async ({page, rig, wait}) => {
    const button = 'button:text-is("저장한 곳 열기")', asked = () => rig(() => rig.passed.filter(p => p[0] === 'savedAt').map(p => p[1]))
    await rig(() => document.getElementById('made').click()); await wait(50); assert.equal(await page.locator(`#docs ${button}`).count(), 1) // 저장한 적이 없는 문서에는 없다
    await page.click(`#docs ${button}`); assert.deepEqual(await asked(), [{id: '첫째', name: '표.xlsx'}]); await page.click('#docs .back')
    await page.click('#browse'); await page.dblclick('#filesroom [role=option]:has-text("아테나가 만든 문서")'); await wait(50)
    const rows = page.locator('#filesroom [role=option]'); await rows.nth(0).click(); await page.click(`#filesroom ${button}`); assert.equal((await asked()).length, 2)
    await rows.nth(1).click(); assert.equal(await page.locator(`#filesroom ${button}`).count(), 0)
  })
  await scene('답을 복사하면 화면에 보이는 글을 준다. 인용과 굵은 글의 기호는 딸려 가지 않는다', {works: [work('main'), work('첫째', {messages: [{who: 'teacher', at, text: '답장 써 줘'}, {who: 'agent', at, text: '바꿨습니다.\n\n> 안녕하세요, **어머님**.\n> 시상은 [안내](https://a.go.kr/x)를 봐 주세요.\n>\n> 고맙습니다.\n\n- 하나\n  1. 안쪽\n- 둘\n\n| 이름 | 수 | 메모 |\n|---|---|---|\n| **가온** | | 한 줄<br>두 줄 |\n\nhttps://a.go.kr/공지사항\n\n![그래프](그래프.png)\n\n```\n1. 관련: 가\n  가. 나\n```'}]})]}, async ({page, open, rig}) => {
    await open('첫째'); await page.click('#messages button:text-is("답 복사")')
    assert.equal(await rig(() => rig.passed.find(p => p[0] === 'copy')[1].text), '바꿨습니다.\n\n안녕하세요, 어머님.\n시상은 안내(https://a.go.kr/x)를 봐 주세요.\n\n고맙습니다.\n\n• 하나\n  1. 안쪽\n• 둘\n\n이름\t수\t메모\n가온\t\t한 줄 두 줄\n\nhttps://a.go.kr/공지사항\n\n그래프\n\n1. 관련: 가\n  가. 나')
  })
  await scene('긴 알림도 다른 대화나 화면으로 가면 닫고, 안 된 까닭은 남긴다', {works: [work('main', {messages: result, documents: paper}), work('첫째', {messages: result, documents: paper}), work('둘째')], replies: {broken: {n: 0}, saveAs: {folder: 'D:/학년부'}}}, async ({page, open, rig, wait, text}) => {
    const shown = () => page.isVisible('#notice'), go = id => rig(id => document.getElementById(id).click(), id).then(() => wait(80))
    const save = async () => { await wait(80); await page.click('#saveas'); await wait(50); assert.equal(await shown(), true) }
    await open('첫째'); await save(); assert.match(await text('#notice'), /저장했습니다\. D:\/학년부/) // 어디에 두었는지 알려야 다시 찾는다
    await open('둘째'); assert.equal(await shown(), false)
    await go('main'); await save(); await go('today'); assert.equal(await shown(), false) // 오늘 화면은 메인 대화와 자리가 같다
    await rig(() => { rig.replies.saveAs = {error: '저장하지 못했습니다.'} })
    await open('첫째'); await save(); await open('둘째'); assert.equal(await shown(), true); await go('today'); assert.equal(await shown(), true)
  })
  await scene('켤 때 한 번 알리는 것은 대화를 옮겨도 닫을 때까지 남는다', {works: works(), replies: {beta: {told: true}, broken: {n: 2, stuck: 0}}}, async ({page, open}) => {
    await open('첫째'); await open('둘째'); assert.match(await page.locator('#notice').innerText(), /읽지 못한 일 기록이 2개/)
  })
  await scene('교사가 멈춘 말에는 답을 받지 못했다고 하지 않는다', {works: [work('main'), work('첫째', {state: 'stopped', messages: [{who: 'teacher', at, text: '하나', sent: 1, answered: false}, {who: 'app', at, text: '답이 끊겼습니다.'}, {who: 'teacher', at, text: '둘', sent: 2, answered: false}, {who: 'app', at, text: '일을 멈췄습니다.'}]})]}, async ({page, open}) => {
    await open('첫째'); assert.deepEqual((await page.locator('#messages .message.teacher').allTextContents()).map(t => /끝까지 받지 못했습니다/.test(t)), [true, false])
  })
  await scene('검산에 이상이 없으면 문서 위에는 되풀이하지 않고, 어긋난 곳이 있을 때만 보인다', {works: [work('main'), work('첫째', {messages: result, documents: paper})], verify: {looked: {요일: 3}, unread: 0, list: []}}, async ({page, open, rig, wait}) => {
    await open('첫째'); await wait(100); assert.equal(await page.locator('.verify').isVisible(), true); assert.equal(await page.isVisible('#checked'), false)
    await rig(() => { rig.verify = {looked: {요일: 3}, unread: 0, list: [{kind: '요일', name: '표.xlsx', shown: '12월 3일(월)', spot: 'a'}]}; rig.push('첫째', {documents: [{name: '표.xlsx', versions: [{n: 1, at: rig.works[1].updated}, {n: 2, at: rig.works[1].updated}]}]}) }); await wait(300)
    assert.equal(await page.isVisible('#checked'), true)
  })
  await scene('문서가 있는 일도 읽던 자리를 지킨다', {works: [work('main'), work('첫째', {messages: [...talk(20), ...result], documents: paper})], verify: {looked: {}, unread: 0, list: []}}, async ({page, open, rig, wait}) => {
    await open('첫째'); await wait(100); if (await page.isVisible('#talktabs [data-tab="chat"]')) await page.click('#talktabs [data-tab="chat"]')
    await rig(() => { document.getElementById('talk').scrollTop = 200 }); await wait(50)
    const seen = () => rig(() => Math.round(document.querySelector('#messages .message').getBoundingClientRect().top)), at = await seen() // 머리줄이 줄면 굴린 길이는 달라지므로 말이 보이는 자리로 본다
    await rig(() => rig.push('첫째', {state: 'working', messages: [...rig.works.find(w => w.id === '첫째').messages, {who: 'teacher', at: new Date().toISOString(), text: '더'}]})); await wait(80)
    assert.ok(Math.abs(await seen() - at) <= 1); assert.equal(await page.isVisible('#newer'), true)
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

  const rowsOf = n => Array.from({length: n}, (_, k) => ({head: `웹에서 찾음: ${k}`}))
  await scene('멈추거나 끝내지 못한 말에도 일한 과정을 붙이고, 뒤에 답이 있거나 보내지 않은 말에는 붙이지 않는다', {works: [work('main'), work('첫째', {state: 'stopped', messages: [
    {who: 'teacher', at, text: '하나', sent: [1]}, {who: 'app', at, text: '알림'}, {who: 'agent', at, text: '답'}, {who: 'teacher', at, text: '둘', sent: [2]}, {who: 'app', at, text: '못 함', fail: {head: '못 함', at}},
    {who: 'teacher', at, text: '셋'}, {who: 'app', at, text: '멈춤'}, {who: 'teacher', at, text: '넷', sent: [3]}, {who: 'app', at, text: '일을 멈췄습니다.'}]})], replies: {did: ['웹에서 찾는 중'], steps: [{cut: 5}, ...rowsOf(2)]}}, async ({page, open, wait}) => {
    await open('첫째'); await wait(100)
    assert.deepEqual(await page.locator('#messages .message').evaluateAll(list => list.map(node => node.querySelectorAll('.did').length)), [0, 0, 1, 0, 1, 0, 0, 0, 1])
    await page.locator('#messages .did summary').last().click(); await wait(100)
    assert.equal(await page.locator('#messages .did .trod').last().locator('li').first().textContent(), '앞의 5개는 줄였습니다.')
  })
  await scene('문서를 열어 입력칸이 좁으면 넣는 단추들을 "넣기" 하나로 묶어 두 줄 안에 두고, 키보드로 고른다', {works: [work('main'), work('첫째', {messages: result, documents: paper}), work('둘째', {protect: false, permission: 'never', folders: ['D:/수업 자료 모음 2027학년도'], messages: result, documents: paper}), work('셋째')], picks: ['가.txt'], replies: {forms: [{name: '가정통신문.hwpx'}]}}, async ({page, open, rig, wait, text}) => {
    await page.setViewportSize({width: 1366, height: 768}); const seen = id => page.isVisible('#' + id), rows = () => page.locator('#form .say > div').last().evaluate(box => box.getBoundingClientRect().height), at = () => rig(() => document.activeElement.id)
    for (const id of ['첫째', '둘째']) { await open(id); await wait(150); assert.equal(await seen('put'), true); assert.equal(await seen('attach'), false); assert.ok(await rows() < 82, `${id} ${await rows()}`) }
    assert.match(await text('#put'), /폴더 1개/); assert.match(await page.getAttribute('#permission', 'aria-label'), /묻지 않기/)
    // 메뉴에서 연 작업 폴더 상자도 닫으면 넣기 단추로 돌아온다
    await page.click('#put'); await page.click('#folderpick'); await wait(50); assert.equal(await seen('foldermenu'), true); assert.equal(await seen('folderpick'), false); await page.keyboard.press('Escape'); assert.equal(await at(), 'put')
    await open('첫째'); await wait(100); await page.focus('#put'); await page.keyboard.press('Enter'); assert.equal(await at(), 'attach'); assert.equal(await page.getAttribute('#put', 'aria-expanded'), 'true')
    await page.keyboard.press('ArrowDown'); assert.equal(await at(), 'attachfolder'); await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp'); assert.equal(await at(), 'shelfpick')
    await page.keyboard.press('Escape'); assert.equal(await seen('attach'), false); assert.equal(await at(), 'put')
    await page.click('#put'); await page.click('#attach'); await wait(80); assert.match(await text('#files'), /가\.txt/); assert.equal(await seen('attach'), false); assert.equal(await at(), 'put')
    await page.click('#put'); await page.click('#bar', {position: {x: 5, y: 5}}); assert.equal(await seen('attach'), false)
    await open('셋째'); await wait(100); assert.equal(await seen('attach'), true); assert.equal(await seen('put'), false) // 넓으면 바로 보인다
  })
  await scene('허락한 줄이 사이에 끼어도 일한 과정은 멈췄다는 줄에 한 번 붙는다', {works: [work('main'), work('첫째', {state: 'stopped', messages: [
    {who: 'teacher', at, text: '하나', sent: [1]}, {who: 'app', permit: true, at, text: '이번만 허락함: rm a'}, {who: 'app', at, text: '일을 멈췄습니다.'}]})], replies: {did: ['웹에서 찾는 중'], steps: rowsOf(2)}}, async ({page, open, rig, wait}) => {
    const boxes = () => page.locator('#messages .message').evaluateAll(list => list.map(node => node.querySelectorAll('.did').length))
    await open('첫째'); await wait(100); assert.deepEqual(await boxes(), [0, 0, 1])
    await rig(() => rig.push('첫째', {state: 'working', messages: [{who: 'teacher', at: rig.works[1].updated, text: '하나', sent: [1]}, ...['a', 'b'].map(k => ({who: 'app', permit: true, at: rig.works[1].updated, text: `이번만 허락함: rm ${k}`}))]})); await wait(100); assert.deepEqual(await boxes(), [0, 0, 0])
  })
  await scene('펴 둔 과정을 다시 그려도 새 말을 따라간다', {works: [work('main'), work('첫째', {documents: [{name: '표.xlsx', versions: [{n: 1, at}]}], messages: [...talk(8), {who: 'teacher', at, text: '물음', sent: [1]}, {who: 'agent', at, text: '답'}]})], replies: {did: ['웹에서 찾는 중'], steps: rowsOf(60)}}, async ({page, open, rig, wait}) => {
    await open('첫째'); await wait(100); if (await page.isVisible('#talktabs [data-tab="chat"]')) await page.click('#talktabs [data-tab="chat"]')
    await page.locator('#messages .did summary').click(); await wait(150)
    await rig(() => { const m = document.getElementById('talk'); m.scrollTop = m.scrollHeight }); await wait(50)
    const more = (state, ...said) => rig(([state, said]) => rig.push('첫째', {state, messages: [...rig.works.find(w => w.id === '첫째').messages, ...said]}), [state, said])
    const last = () => page.locator('#messages .message').last().evaluate(node => node.getBoundingClientRect().top - document.getElementById('talk').getBoundingClientRect().bottom)
    await more('working', {who: 'teacher', at, text: '더'}); await wait(100); await more('done', {who: 'agent', at, text: '긴 답입니다.\n\n'.repeat(60)}); await wait(150) // 긴 답은 첫 줄부터 보인다
    await more('working', {who: 'teacher', at, text: '또'}); await wait(150); assert.ok(await last() < 0, String(await last())); assert.equal(await page.isVisible('#newer'), false)
  })
  await scene('일하는 동안의 과정을 여닫아도 읽어 오는 고리는 하나다', {works: [work('main'), work('첫째', {state: 'working', began: true, messages: [{who: 'teacher', at, text: '일', sent: [1]}]})], replies: {steps: rowsOf(1)}}, async ({page, open, rig, wait}) => {
    await open('첫째'); for (let n = 0; n < 5; n++) { await page.click('#messages .did summary'); await wait(60) }
    await wait(1100); const had = await rig(() => rig.calls.filter(c => c === 'steps').length); await wait(2200)
    const more = await rig(() => rig.calls.filter(c => c === 'steps').length) - had; assert.ok(more >= 1 && more <= 3, String(more))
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

  const once = (id, date, on) => ({id, text: id, name: id, kind: 'once', time: '09:00', date, days: [], with: false, protect: false, on, told: '한 번', next: date > '2090' ? `${date}T00:00:00.000Z` : '', runs: []})
  await scene('꺼 둔 한 번짜리 예약은 고쳐도 꺼져 있고, 끝난 것은 새 시간으로 다시 켠다', {works: works(), timed: [once('앞일', '2099-01-05', false), once('켠일', '2099-01-05', true), once('끝난일', '2020-01-05', false)]}, async ({page, rig, wait}) => {
    await rig(() => document.getElementById('later').click()); await page.waitForSelector('#timed[open] .list b')
    for (const id of ['앞일', '켠일', '끝난일']) {
      await page.click(`#timed button[data-at="${id}/고치기"]`); await page.fill('#tdate', '2099-02-03')
      await page.click('#timed form button:text-is("고쳐 두기")'); await wait(80)
    }
    assert.deepEqual(await rig(() => rig.passed.map(([, a]) => [a.id, a.on, a.date])), [['앞일', false, '2099-02-03'], ['켠일', true, '2099-02-03'], ['끝난일', true, '2099-02-03']])
  })

  await scene('되풀이 예약에 끝나는 날을 적고, 끝난 예약은 끝났다고 보인다', {works: works(), timed: [{...once('지난 것', '', true), kind: 'daily', end: '2020-01-05', told: '2020년 1월 5일까지 매일 09:00'}]}, async ({page, rig, wait, text}) => {
    await rig(() => document.getElementById('later').click()); await page.waitForSelector('#timed[open] .list b')
    assert.match(await text('#timed .list'), /1월 5일까지 매일 09:00 · 끝남/); assert.match(await text('#timed header'), /켜 둔 일 0개/)
    await page.selectOption('#tkind', 'once'); assert.equal(await page.isVisible('#tend'), false); await page.selectOption('#tkind', 'daily')
    await page.fill('#tdo', '남은 날'); await page.fill('#ttime', '07:50'); await page.fill('#tend', '2099-01-08'); await page.uncheck('#tprotect')
    await page.click('#timed form button:text-is("예약하기")'); await wait(100)
    assert.deepEqual(await rig(() => rig.passed.filter(([n]) => n === 'keepTimed').map(([, a]) => [a.kind, a.end])), [['daily', '2099-01-08']])
  })
  const folder = 'C:\\\\자료\\\\상담 기록'.replaceAll('\\\\', '\\')
  await scene('몇 분마다와 매월 예약을 적고 폴더를 붙이면 확인 창이 가려 보낸다고 알린다', {works: works(), replies: {bindTimed: [folder], check: {seal: '확인', text: '새 자료 정리', ai: '합성', scanned: [], refused: [], pairs: [], marks: [], remaining: [], files: [], questions: []}}, timed: [{...once('말일일', '', true), kind: 'monthly', day: 31, told: '매월 말일 09:00', next: '2099-01-31T00:00:00.000Z', paths: [folder], gone: [folder], fresh: true}]}, async ({page, rig, wait, text}) => {
    await rig(() => document.getElementById('later').click()); await page.waitForSelector('#timed[open] .list b')
    assert.match(await text('#timed .list'), /매월 말일 09:00.*상담 기록에 새 파일이 있을 때만.*상담 기록: 이 PC에서 찾지 못했습니다/)
    assert.deepEqual([await page.isVisible('#tgap'), await page.isVisible('#tuntil'), await page.isVisible('#tfreshly')], [false, false, false])
    await page.fill('#tdo', '새 자료 정리'); await page.selectOption('#tkind', 'every')
    assert.deepEqual([await page.inputValue('#tevery'), await page.inputValue('#ttime'), await page.inputValue('#tuntil'), await page.locator('#tdays :checked').count()], ['30', '08:00', '17:00', 5])
    await page.click('#tfolder'); await page.waitForSelector('#tpaths li'); await page.click('#tfolder'); await wait(50)
    assert.deepEqual([await page.locator('#tpaths li').count(), await page.isChecked('#tfresh'), await page.isDisabled('#tfresh')], [1, true, true])
    await page.focus('#timed form .end button'); await page.keyboard.press('Enter'); await page.waitForSelector('.check:not(#check) .go:enabled'); await page.keyboard.press('Escape'); await wait(100); assert.equal(await rig(() => document.activeElement.textContent), '예약하기')
    await page.click('#timed form button:text-is("예약하기")'); await page.waitForSelector('.check:not(#check) .go:enabled')
    assert.match(await text('.check:not(#check) .to'), /이름과 연락처를 찾아 가려서 보냅니다. 자동으로 찾는 것이라 놓칠 수 있고, 사진이나 읽지 못하는 형식은 가리지 못한 채 보내고 답에서 알립니다/); await page.click('.check:not(#check) .go'); await wait(100)
    const [[, ask]] = await rig(() => rig.passed); assert.deepEqual([ask.kind, ask.every, ask.time, ask.until, ask.days, ask.paths, ask.fresh], ['every', 30, '08:00', '17:00', [1, 2, 3, 4, 5], [folder], true])
    assert.deepEqual([await page.locator('#tpaths li').count(), await page.isVisible('#tgap')], [0, false]) // 다음 예약에 딸려 가지 않는다
    await page.click('#timed button[data-at="말일일/고치기"]'); assert.deepEqual([await page.inputValue('#tday'), await page.isVisible('#tday'), await page.isVisible('#tshort'), await page.locator('#tpaths li').count(), await page.isDisabled('#tfresh')], ['31', true, false, 1, false])
    await page.selectOption('#tday', '30'); assert.equal(await page.isVisible('#tshort'), true)
    await page.click('#tpaths button'); await page.click('#timed form button:text-is("고쳐 두기")'); await wait(100)
    const [, [, next]] = await rig(() => rig.passed); assert.deepEqual([next.kind, next.day, next.paths], ['monthly', 30, []])
  })

  // 묶음 D: 바로 고치기, 기안문 탭, 묶음 적용과 저장, 검산 맞추기, 세특 카드, 명단 채우기
  const passed = rig => rig(() => rig.passed), file = (name, more) => ({name, versions: [{n: 1, at, ...(/\.html$/.test(name) && {uses: []})}], ...more}), one = {version: 1, prior: null, changes: []}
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
    // 헤르메스는 반쯤 차면 스스로 줄이므로 그 전에 단추가 보인다
    await rig(() => rig.push('첫째', {full: 0.29})); await wait(80); assert.equal(await page.locator('p.full button').count(), 0)
    await rig(() => rig.push('첫째', {full: 0.3})); await wait(80); assert.match(await page.textContent('p.full'), /30%.*저절로 줄입니다.*앞부분 지금 줄이기/)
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
    // 다른 대화에 다녀와도 문서에 짚은 자리의 번호가 남는다
    await page.click('#main'); await open('첫째'); await wait(150); assert.deepEqual(await page.evaluate(() => [...document.getElementById('page').contentDocument.querySelectorAll('.picked')].map(n => [n.dataset.spot, n.dataset.pick])), [['a', '1']])
    await rig(() => rig.push('첫째', {state: 'working', status: '읽는 중'})); await wait(80); assert.equal(await page.isVisible('.spot-acts'), false)
  })
  await scene('자리를 짚고 말을 쓰다가 다른 문서를 열면 짚은 자리가 풀린 것을 알린다', {works: job([file('안내.hwpx'), file('표.hwpx')]), view: plan, replies: {}}, async ({page, open, rig, wait, text}) => {
    const tab = name => page.locator('#tabs button', {hasText: name}).click()
    await open('첫째'); await wait(150); if (await page.isVisible('#notice')) await page.click('#notice button') // 켤 때의 안내
    await pickSpot(page, 'a'); await tab('표'); await wait(150); assert.doesNotMatch(await text('#notice'), /짚은 자리/) // 쓰던 말이 없으면 알리지 않는다
    await tab('안내'); await wait(150); await pickSpot(page, 'a'); await page.fill('#input', '이 줄을 고쳐 줘'); await tab('표'); await wait(150)
    assert.match(await text('#notice'), /짚은 자리가 풀렸습니다/); assert.equal(await page.isVisible('#spot'), false); assert.equal(await page.inputValue('#input'), '이 줄을 고쳐 줘')
    // 새 버전이 나와도 알리되, 하지 못한 까닭이 떠 있으면 덮지 않는다
    const next = n => rig(([files, n]) => rig.push('첫째', {documents: files.map(f => ({...f, versions: [...Array(n).keys()].map(k => ({...f.versions[0], n: k + 1}))}))}), [[file('안내.hwpx'), file('표.hwpx')], n])
    await tab('안내'); await wait(150); await page.click('#notice button'); await pickSpot(page, 'a'); await next(2); await wait(200); assert.match(await text('#notice'), /짚은 자리가 풀렸습니다/)
    await page.click('#notice button'); await pickSpot(page, 'a'); await rig(() => { rig.replies.quickEdit = {error: '그사이 새 버전이 생겼습니다'} }); await page.click('.spot-acts button:text-is("문단 삭제")'); await next(3); await wait(200)
    assert.match(await text('#notice'), /그사이 새 버전이/); assert.equal(await page.isVisible('#spot'), false)
  })
  await scene('문서에서 두 번 누르면 그 자리의 글 고치기가 바로 열린다', {works: job([file('안내.hwpx')]), view: plan, replies: {quickEdit: {version: 2}}}, async ({page, open, rig, wait, text}) => {
    const place = key => page.frameLocator('#page').locator(`[data-spot="${key}"]`), edit = page.locator('.spot-edit textarea')
    await open('첫째'); await wait(150); await place('a').dblclick(); assert.equal(await edit.inputValue(), '문서'); assert.equal(await edit.evaluate(n => n === document.activeElement), true)
    await place('b').dblclick(); assert.deepEqual([await edit.count(), await edit.inputValue()], [1, '칸']) // 먼저 고른 자리는 풀고 이 자리만
    await edit.fill('쓰다 만 글'); await place('a').dblclick(); assert.equal(await edit.inputValue(), '문서'); await place('b').dblclick(); assert.deepEqual([await edit.count(), await edit.inputValue()], [1, '쓰다 만 글']); await edit.press('Escape'); await place('b').dblclick(); assert.equal(await edit.inputValue(), '칸') // 다른 자리를 보고 와도 남고, 취소하면 버린다
    // 적용하지 않고 다른 자리로 가면 알리고, 그사이 새 버전이 되어도 다시 누르면 이어 쓴다. 글이 바뀐 자리에는 채우지 않는다
    const next = async (n, spots) => { await rig(([n, spots, documents]) => { rig.view = {...rig.view, version: n, spots}; rig.push('첫째', {documents}) }, [n, spots, [{...file('안내.hwpx'), versions: [{n: 1, at}, {n, at}]}]]); await wait(200) }
    await edit.fill('적던 칸'); await place('a').dblclick(); assert.match(await text('#notice'), /아직 적용하지 않았습니다/)
    await next(2, {a: '문서', b: '칸'}); await place('b').dblclick(); assert.equal(await edit.inputValue(), '적던 칸')
    await next(3, {a: '문서', b: '바뀐 칸'}); await place('b').dblclick(); assert.equal(await edit.inputValue(), '바뀐 칸')
    await edit.fill('새 칸'); await edit.press('Enter'); await wait(150)
    assert.deepEqual(await passed(rig), [['quickEdit', {id: '첫째', name: '안내.hwpx', version: 3, spot: 'b', op: 'replace', text: '새 칸'}]])
  })
  await scene('줄이 밀려 다른 사람의 줄이 된 빈칸에는 적다 만 글을 채우지 않는다', {works: job([file('명단.xlsx')]), view: {...plan, html: '<!doctype html><table><tr><th>1<td data-spot="n">1<td>김하나<td data-spot="a"><td data-spot="b"></table>', spots: {a: '', b: '', n: '1'}}}, async ({page, open, rig, wait}) => {
    const place = key => page.frameLocator('#page').locator(`[data-spot="${key}"]`), edit = page.locator('.spot-edit textarea')
    const next = async (n, from, to) => { await rig(([n, from, to, documents]) => { rig.view = {...rig.view, version: n, html: rig.view.html.replace(from, to)}; rig.push('첫째', {documents}) }, [n, from, to, [{...file('명단.xlsx'), versions: [{n: 1, at}, {n, at}]}]]); await wait(200) }
    await open('첫째'); await wait(150); await place('a').dblclick(); await edit.fill('조퇴'); await place('b').dblclick()
    await next(2, 'data-spot="b">', 'data-spot="b">확인'); await place('a').dblclick(); assert.equal(await edit.inputValue(), '조퇴') // 같은 줄의 다른 칸만 고쳤다
    await place('b').dblclick(); await next(3, '김하나', '이두리'); await place('a').dblclick(); assert.equal(await edit.inputValue(), '')
  })
  await scene('숫자 칸 경고는 읽을 때까지 남고, 되돌리거나 다른 일로 가면 닫힌다', {works: [...job([file('안내.hwpx')]), work('셋째')], view: {...plan, changes: [{before: '30', after: '새 글', spot: 'a', revertable: true}], prior: 1}, replies: {quickEdit: {version: 2, loose: true}, undo: {}, restore: {}}}, async ({page, open, wait, text}) => {
    await page.clock.install()
    const edit = async () => { await pickSpot(page, 'a'); await page.click('.spot-acts button:text-is("글 고치기")'); await page.locator('.spot-edit textarea').fill('새 글'); await page.keyboard.press('Enter'); await page.clock.runFor(200); assert.match(await text('#notice'), /합계나 금액이 틀릴 수/) }
    await open('첫째'); await page.clock.runFor(200); await edit()
    await page.clock.runFor(60000); assert.equal(await page.isVisible('#notice'), true)
    await open('셋째'); assert.equal(await page.isVisible('#notice'), false)
    await open('첫째'); await page.clock.runFor(200); await edit(); await page.evaluate(() => document.getElementById('restore').click()); await page.clock.runFor(200); assert.equal(await page.isVisible('#notice'), false)
  })
  await scene('플러그인을 끄고 켤 때 플러그인에서 난 알림만 거두고 다른 일의 알림은 남긴다', {works: works(), replies: {plugins: [{key: 'memo', name: 'memo', on: true, description: '', skills: [], servers: [], tools: [], hooks: [], middleware: []}], turnPlugin: {error: '플러그인을 끄지 못했습니다.'}}}, async ({page, rig, wait, text}) => {
    const turn = async () => { await page.click('#plugins .list button:text-is("끄기")'); await wait(80) }
    await page.evaluate(() => window.dispatchEvent(new Event('offline'))); await page.click('#prefs'); await page.click('#settings .list button:has-text("플러그인")'); await wait(80); assert.match(await text('#notice'), /인터넷이 끊긴/)
    await rig(() => { rig.plugged = rig.replies.turnPlugin; rig.replies.turnPlugin = {} }); await turn(); assert.equal(await page.isVisible('#notice'), true)
    await rig(() => { rig.replies.turnPlugin = rig.plugged }); await turn(); assert.match(await text('#notice'), /끄지 못했습니다/)
    await rig(() => { rig.replies.turnPlugin = {} }); await turn(); assert.equal(await page.isVisible('#notice'), false)
  })
  const shelf = {count: 3000, list: [{name: 'memo', title: 'Memo', about: 'notes', by: 'Nous', tier: 'official', version: '1', keyed: false}, {name: 'maps', title: '', about: 'maps', by: 'Kim', tier: 'verified', version: '2', keyed: true}]}
  await scene('플러그인 칸을 열면 헤르메스 마켓의 공식과 확인된 것이 저절로 보이고, 못 받았으면 까닭을 적고 다시 받는다', {works: works(), replies: {plugins: [{key: 'memo', name: 'memo', catalog: 'memo', on: true, description: '', skills: [], servers: [], tools: [], hooks: [], middleware: []}], findPlugins: {error: '목록을 받지 못했습니다.'}}}, async ({page, rig, wait, text}) => {
    await page.click('#prefs'); await page.click('#settings .list button:has-text("플러그인")'); await wait(80); assert.equal(await text('#plugins .count'), '목록을 받지 못했습니다.'); assert.doesNotMatch(await text('#notice'), /목록/)
    await rig(shelf => { rig.replies.findPlugins = shelf }, shelf); await page.click('#plugins form button'); await wait(80); assert.match(await text('#plugins .count'), /모두 3,000개 가운데 .* 2개/)
    assert.deepEqual(await page.locator('#plugins .found small').allTextContents(), ['설치됨 · 헤르메스 공식 · 만든이: Nous · 1', '확인된 만든이 · 키 필요 · 만든이: Kim · 2'])
    // 자판으로 눌러 살펴보고 그만두면 보던 줄로, 끄면 그 단추로 돌아온다. 살펴보는 글은 뒤늦게 온 목록이 덮지 않는다
    await rig(() => { rig.replies.lookPlugin = {id: 1, name: 'maps', description: '', skills: ['a'], servers: [], tools: [], hooks: [], middleware: [], capabilities: {declared: []}, needs: [], notes: [], keys: [], findings: [], source: 'x', sha: 'abc', verdict: 'safe'}; rig.waits = {lookPlugin: []} })
    const focused = () => page.evaluate(() => document.activeElement.textContent)
    await page.locator('#plugins .found button').nth(1).focus(); await page.keyboard.press('Enter'); await wait(60); assert.equal(await text('#plugins .count'), '받아서 살펴보는 중입니다.')
    await rig(() => { rig.waits.lookPlugin[0]() }); await wait(80); assert.match(await focused(), /^maps 플러그인을 설치할까요/); assert.match(await text('#plugins .count'), /모두 3,000개/)
    await page.click('#plugins .look button:text-is("그만두기")'); assert.match(await focused(), /^maps/)
    await rig(() => { rig.replies.turnPlugin = {} }); await page.locator('#plugins .list button:text-is("끄기")').focus(); await page.keyboard.press('Enter'); await wait(120); assert.equal(await focused(), '끄기')
  })
  const letter = {kind: 'skill', id: 'school/letter', text: 'letter', mark: 'm1', about: '가정통신문을 만든다', body: '1. 화요일에 낸다\n\n## 표.md\n\n딸린 글', own: '1. 화요일에 낸다', scripts: [], parts: []}
  await scene('목록을 누르고 있는 사이 일이 바뀌어도 누른 일이 열린다', {works: works()}, async ({page, open, rig, wait, text}) => {
    await open('첫째'); const row = await page.locator('#works [data-id="둘째"]').first().boundingBox()
    await page.mouse.move(row.x + 20, row.y + 8); await page.mouse.down(); await rig(() => rig.push('첫째', {title: '바뀐 이름'})); await wait(50); await page.mouse.up(); await wait(80)
    assert.equal(await text('#title'), '둘째'); assert.match(await text('#works'), /바뀐 이름/) // 미뤄 둔 소식도 뗀 뒤에 보인다
  })
  await scene('에이전트는 스킬 목록에 내부 이름으로 섞이지 않고, 배운 것에는 에이전트라고 적힌다', {works: works(), replies: {learned: {on: true, memory: [], skills: [letter, {...letter, id: 'role-abc', text: 'role-abc', about: '통계 도우미 - 집계'}], changed: [], off: [], history: []}, skills: []}}, async ({page, wait, text}) => {
    await page.evaluate(() => document.getElementById('skills').click()); await wait(80); assert.match(await text('#skillroom'), /letter/); assert.doesNotMatch(await text('#skillroom'), /role-abc/)
    await page.evaluate(() => document.getElementById('learned').click()); await wait(80); await page.click('#memory .list button:has-text("통계")'); await wait(50); assert.doesNotMatch(await text('#memory'), /role-abc/); assert.match(await text('#memory .list'), /통계 도우미 - 집계\s*에이전트/)
  })
  await scene('학교 AI의 주소를 비우고 확인을 누르면 적어 달라고 하고, 쓰던 것을 끄지 않는다', {works: works(), replies: {campus: {url: 'http://10.0.0.1/v1', model: '', key: false}, setCampus: true}}, async ({page, rig, wait, text}) => {
    await page.click('#prefs'); await wait(80); await page.fill('#url', ''); await page.click('#server form button:text-is("확인하고 쓰기")'); await wait(80)
    assert.match(await text('#notice'), /주소를 적어/); assert.equal(await rig(() => rig.calls.includes('setCampus')), false)
    await page.click('#server form button:text-is("쓰지 않기")'); await wait(80); assert.equal(await rig(() => rig.calls.includes('setCampus')), true)
  })
  await scene('명령을 허락받는 상자는 영어 까닭을 보이지 않고 우리말 까닭은 늘 남긴다', {works: [work('첫째', {protect: false, state: 'working', permission: 'always', permits: [{id: 'a', text: 'rm -rf 사진', why: 'recursive delete'}, {id: 'b', text: 'rm 옛것', why: '폴더째 지움'}, {id: 'c', text: 'dir'}]})]}, async ({page, open}) => {
    await open('첫째'); const boxes = await page.locator('#messages .ask').allTextContents()
    assert.doesNotMatch(boxes.join(), /recursive/); assert.match(boxes[0], /되돌리기 어려울/); assert.match(boxes[1], /폴더째 지움/); assert.match(boxes[2], /늘 묻기로/)
  })
  await scene('배운 것을 고쳐 쓰다 다른 줄을 보거나 닫아도 쓰던 글이 남는다', {works: works(), replies: {learned: {on: true, memory: [{kind: 'memory', id: 'a', text: '[취향] 짧게 쓴다'}, {kind: 'memory', id: 'b', text: '[담당] 정보부'}], skills: [], changed: [], off: [], history: []}, rewrite: true}}, async ({page, rig, wait}) => {
    const area = page.locator('.rewrite textarea'), show = () => page.evaluate(() => document.getElementById('learned').click())
    await show(); await page.click('#memory header button:text-is("고치기")'); await area.fill('길게 쓴다')
    await page.click('#memory .list button:has-text("정보부")'); await wait(50); assert.equal(await area.count(), 0)
    await page.click('#memory .list button:has-text("짧게")'); await wait(50); assert.equal(await area.inputValue(), '길게 쓴다')
    await area.press('Escape'); assert.equal(await page.isVisible('#memory'), false); await show(); await wait(50); assert.equal(await area.inputValue(), '길게 쓴다')
    await page.click('.rewrite button:text-is("그만두기")'); await page.click('#memory .list button:has-text("정보부")'); await page.click('#memory .list button:has-text("짧게")'); await wait(50); assert.equal(await area.count(), 0) // 그만두면 버린다
  })
  await scene('배운 스킬의 글을 그 자리에서 고친다', {works: works(), replies: {learned: {on: true, memory: [], skills: [letter], changed: [], off: [], history: []}, rewriteSkill: {error: '이름이 있습니다'}}}, async ({page, rig, wait, text}) => {
    await page.evaluate(() => document.getElementById('learned').click()); await page.click('#memory header button:text-is("고치기")')
    const [about, body] = [page.locator('.rewrite textarea').nth(0), page.locator('.rewrite textarea').nth(1)]
    assert.deepEqual([await about.inputValue(), await body.inputValue()], ['가정통신문을 만든다', '1. 화요일에 낸다']); assert.match(await text('.rewrite small'), /딸린 파일은 그대로/)
    await body.fill('1. 수요일에 낸다'); await wait(1200); assert.match(JSON.stringify(await rig(() => rig.drafts)), /1\. 수요일에 낸다/) // 저장하기 전에 창을 닫아도 남는다
    await page.click('.rewrite button:text-is("저장하기")'); await wait(80)
    assert.match(await text('#notice'), /이름이 있습니다/); assert.equal(await body.inputValue(), '1. 수요일에 낸다') // 못 저장하면 쓰던 글을 남긴다
    await body.fill('지울 글'); await rig(() => { rig.replies.forget = true }); await page.click('#memory header button:text-is("지우기")'); await wait(1200); assert.doesNotMatch(JSON.stringify(await rig(() => rig.drafts)), /지울 글/); await page.click('#memory header button:text-is("고치기")').catch(() => {}); await body.fill('1. 수요일에 낸다') // 지운 것의 쓰던 글은 남기지 않는다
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
  await scene('줄이 하나 늘어난 칸은 저쪽에 없는 줄만 칠한다', {works: job([file('안내.hwpx', {versions: [{n: 1, at}, {n: 2, at}]})]), view: {...plan, html: '<body><p data-spot="a">1. 길</p><p data-spot="a">2. 새로 넣은 말</p><p data-spot="a">3. 옷</p></body>', spots: {a: ''}, changes: [{spot: 'a', was: 'a', before: '1. 길\n3. 옷', after: '1. 길\n2. 새로 넣은 말\n3. 옷'}]}}, async ({page, open, wait}) => {
    await open('첫째'); await wait(200)
    assert.deepEqual(await page.frameLocator('#page').locator('.changed').allTextContents(), ['2. 새로 넣은 말'])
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
    await rig(() => { rig.replies.saveBundle = {saved: ['안내 (아테나 1).hwpx', '표.xlsx'], renamed: ['안내 (아테나 1).hwpx'], skipped: [], folder: 'D:/결과'} }); await page.click('#savebundle'); await wait(80)
    assert.doesNotMatch(await text('#notice'), /새것으로 바꾼/); assert.match(await text('#notice'), /같은 이름의 파일이 있어 새것은 다른 이름으로 두었습니다: 안내 \(아테나 1\)\.hwpx/)
    await rig(documents => rig.push('첫째', {documents}), [file('안내.hwpx'), file('도구.html')]); await wait(80); assert.equal(await page.isVisible('#savebundle'), false) // 화면 도구는 세지 않는다
  })

  // 줄인 이름도 끝말과 확장자는 다 보인다. 자리가 모자라면 탭 줄을 옆으로 민다. 넓으면 이름을 줄이지 않는다.
  const papers = ['2학년_현장체험학습_운영계획서.hwpx', '2학년_현장체험학습_예산표.xlsx', '2학년_현장체험학습_사전답사.pptx', '짧은 글.hwpx']
  for (const [width, zoom] of [[900, 1], [1366, 1.5], [1920, 1]]) await scene(`문서 탭과 "목록으로"의 글자가 잘리지 않는다: ${width}, ${zoom}배`, {works: job(papers.map(file)), view: plan}, async ({page, open, wait}) => {
    await page.setViewportSize({width: Math.round(width / zoom), height: 700}); await open('첫째'); await wait(150)
    const tabs = await page.evaluate(() => [...document.querySelectorAll('#tabs button')].map(b => { const range = document.createRange(), head = b.querySelector('span'); range.selectNodeContents(b.lastChild); return {over: Math.round(range.getBoundingClientRect().right - b.getBoundingClientRect().right + parseFloat(getComputedStyle(b).paddingRight)), head: head.clientWidth, whole: head.clientWidth >= head.scrollWidth} }))
    assert.deepEqual(tabs.map(t => t.over <= 0), [true, true, true, true], JSON.stringify(tabs)); assert.ok(tabs.slice(0, 3).every(t => t.head >= 20), JSON.stringify(tabs)); if (width === 1920) assert.ok(tabs.every(t => t.whole), JSON.stringify(tabs))
    if (await page.isHidden('#side')) await page.click('[data-side=history]')
    await page.evaluate(() => document.querySelector('[data-side=privacy]')?.click()); await wait(50)
    const edge = await page.evaluate(() => { const b = document.getElementById('close'), range = document.createRange(); range.selectNodeContents(b); return [range.getBoundingClientRect().left - b.getBoundingClientRect().left, b.checkVisibility()] })
    assert.ok(edge[1] && edge[0] >= 4, JSON.stringify(edge)) // 초점 테두리에 글자가 걸치지 않는다
  })

  const wrong = {kind: '같은 줄', name: '안내.hwpx', shown: '45명', spot: 'a', suggest: '46명', source: {name: '명단.jpg', ocr: true}}
  for (const [name, was, reply, text] of [['값만 있는 칸', '45명', {version: 2}, '46명'], ['문장 속 값', '참가 45명, 인솔 145명', {version: 2}, '참가 46명, 인솔 145명'], ['같은 값이 둘인 문장', '45명 가운데 45명', {version: 2}, null], ['고치지 못한 칸', '45명', {error: '고치지 못했습니다'}, '46명']]) await scene(`검산에서 출처를 보이고 그 값으로 맞춘다: ${name}`, {works: job([file('안내.hwpx')]), view: {...plan, spots: {a: was}}, verify: {looked: {인원: 2}, unread: 0, list: [wrong]}, replies: {quickEdit: reply}}, async ({page, open, rig, wait}) => {
    await open('첫째'); await wait(150); assert.equal(await page.textContent('.verify .src'), '출처: 명단.jpg (사진에서 읽은 값 · 확인 필요)')
    assert.equal(await page.textContent('.verify .fit'), '"46명" 값으로 맞추기'); await page.click('.verify .fit'); await wait(150)
    assert.deepEqual(await passed(rig), text === null ? [] : [['quickEdit', {id: '첫째', name: '안내.hwpx', version: 1, spot: 'a', op: 'replace', text}]])
    assert.equal(await page.inputValue('#input'), text === null || reply.error ? '"안내.hwpx"의 45명 값을 맞춰 주세요. 맞는 값은 46명입니다.' : '')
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
    // 자판으로 확인하면 저장 소식에 화면을 다시 그려도 초점이 그 학생에 남는다
    const kept = () => rig(() => [document.activeElement.ariaLabel, Boolean(document.activeElement.closest('.setuk-card, #setukview'))])
    const press = async (button, name, card) => { await button.focus(); await page.keyboard.press('Enter'); await wait(50); await rig(() => rig.waits.sure.shift()()); await wait(50); await rig(() => rig.push('첫째')); await wait(150); assert.deepEqual(await kept(), [name, card]) }
    await press(page.locator('.students li').nth(1).locator('button[aria-pressed]'), '10102 학생2 확인함', false); await press(both[0], '10101 학생1 확인', true)
  })

  await scene('통째로 저장할 수 없는 초안이면 까닭과 함께 학생별로 확인하는 자리로 데려간다', {works: [work('main'), work('첫째', {messages: [...talk(20), ...result], documents: sheets})], replies: {saveAs: {error: '세특, 행발, 창체 초안은 통째로 저장하지 않습니다.'}}, view: {...page2, changes: [], setuk: {title: '세특', rows: [student(1), student(2)]}}}, async ({page, open, rig, wait, text}) => {
    await open('첫째'); await wait(150); await page.click('#talktabs [data-tab="chat"]'); await page.click('#saveas'); await wait(80)
    assert.match(await text('#notice'), /통째로 저장하지 않습니다/)
    assert.equal(await page.locator('#talktabs [data-tab="check"]').getAttribute('aria-selected'), 'true')
    const inside = button => rig(name => { const node = [...document.querySelectorAll('#summary button')].find(b => b.textContent === name), a = node.getBoundingClientRect(), b = document.getElementById('talk').getBoundingClientRect(); return a.top >= b.top && a.bottom <= b.bottom && document.activeElement === node }, button)
    assert.equal(await inside('한 명씩 나란히 보기'), true) // 확인한 학생이 없으면 내보내기는 아직 누를 수 없다
    await page.locator('.students li').first().locator('button:text-is("확인")').click(); await wait(50); await page.click('#saveas'); await wait(80)
    assert.equal(await inside('확인한 학생만 엑셀로 내보내기'), true)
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

  const wrote = (who, item, more) => ({spot: 'a', 학번: `1010${who}`, 이름: `학생${who}`, 항목: item, 답안: `답${who}`, '제안 점수': '2', 근거: '까닭을 씀', '검토할 점': '', 배점: item === '1번' ? 3 : 12.5, '채점 기준': '기준', issues: [], blocked: '', ...more})
  const graded = () => ({title: '', issues: [], rubric: [{항목: '1번', 배점: 3}, {항목: '2번', 배점: 12.5}], rows: [wrote(1, '1번'), wrote(1, '2번'), wrote(2, '1번'), wrote(2, '2번'), wrote(3, '1번', {blocked: '겹친 줄입니다.'})]})
  for (const [name, seen] of [['한 명씩 나란히 보기', {setuk: {title: '세특', rows: [student(1)]}}], ['점수 매기기', {grade: graded()}]]) await scene(`좁은 창에서 목록을 편 채 눌러도 넓은 칸이 보이고, 크기 단추는 감춘다: ${name}`, {works: job(sheets), view: {...page2, changes: [], ...seen}}, async ({page, open, wait}) => {
    await page.setViewportSize({width: 911, height: 455}); await open('첫째'); await wait(150); assert.equal(await page.isVisible('#size'), true)
    await page.click('[data-side=history]'); assert.equal(await page.isVisible('#paper'), false)
    await page.click(`button:text-is("${name}")`); await wait(50); assert.deepEqual([await page.isVisible('.setuk-card'), await page.isVisible('#size')], [true, false])
  })
  await scene('화면 도구에는 크기 단추를 두지 않는다', {works: job([file('안내.hwpx'), file('뽑기.html')]), view: {version: 1, html: null, tool: {about: '', uses: []}}}, async ({page, open, wait}) => {
    await open('첫째'); await wait(150); await page.click('#tabs button[title="뽑기.html"]'); await wait(150); assert.equal(await page.isVisible('#size'), false)
  })
  await scene('열지 못한 문서는 할 일을 알리고 크기 단추를 감춘다', {works: [work('main'), work('첫째', {messages: result, documents: [file('안내.hwpx')], waiting: ['안내.hwpx']})], replies: {view: {error: '문서를 처리하지 못했습니다. 다시 해도 안 되면 설정의 "의견·오류와 정보"에서 알려 주세요.'}}}, async ({page, open, wait, text}) => {
    await open('첫째'); await wait(150); assert.match(await text('#empty'), /망가졌을 수 있습니다\. 다시 만들어 달라고/); assert.match(await text('#waiting'), /"안내\.hwpx"/); assert.equal(await page.isVisible('#size'), false)
  })
  await scene('확인할 것을 보다가 보낸 말이 실패하면 그 까닭으로 데려간다', {works: [work('main'), work('첫째', {messages: talk(6), documents: sheets})], view: {...page2, changes: [], setuk: {title: '세특', rows: Array.from({length: 20}, (_, k) => student(k + 1))}}}, async ({page, open, rig, wait}) => {
    await open('첫째'); await wait(150); await page.click('#talktabs [data-tab=check]'); await page.locator('.students li').last().scrollIntoViewIfNeeded(); await wait(50)
    const add = (state, more, fail) => rig(([state, more, fail]) => rig.push('첫째', {state, fail, messages: [...rig.works.find(w => w.id === '첫째').messages, more]}), [state, more, fail])
    const fail = {head: '시작하지 못했습니다', again: '다시 하기', at}
    await add('working', {who: 'teacher', at, text: '더'}); await wait(80); await add('failed', {who: 'app', at, text: '조금 뒤 다시 하면 됩니다.', fail}, fail); await wait(80)
    const [top, bottom] = await rig(() => { const a = document.querySelector('.message.failed').getBoundingClientRect(), b = document.getElementById('talk').getBoundingClientRect(); return [a.top - b.top, b.bottom - a.bottom] }); assert.ok(top >= 0 && bottom >= 0, JSON.stringify([top, bottom]))
  })
  await scene('엑셀을 견줄 때 바뀐 칸이 첫 화면에 보이면 항목 이름이 밀려나지 않는다', {works: job([file('표.xlsx', {versions: [{n: 1, at}, {n: 2, at}]})]), view: {html: '<!doctype html><div class="paper" data-page="1" style="width:900px"><table style="table-layout:fixed;width:900px"><col width="100"><col width="150"><col width="600"><tr><td data-cell-spot="A">버스</td><td data-cell-spot="F">1</td><td data-cell-spot="B">2</td><td></td></tr><tr><td></td><td data-cell-spot="C">3</td></tr></table></div>', spots: {}, changes: [{spot: 'B', before: '1', after: '2'}, {spot: 'C', before: '4', after: '3'}], version: 2, prior: 1}}, async ({page, open, rig, wait}) => {
    await open('첫째'); await wait(150); await page.click('#versus'); await wait(400)
    assert.deepEqual(await rig(() => ['before', 'page'].map(id => document.getElementById(id).contentDocument.scrollingElement.scrollLeft)), [0, 0])
  })
  await scene('끝말이 같은 문서가 여럿이면 이름표에서 서로 다른 곳이 보인다', {works: job(['가람솔', '나루별', '다온결', '라온샘', '마루한', '바다온', '사랑별', '아라찬'].map((who, k) => file(`2학년 3반 2030${k + 1} ${who} 학부모 상담주간 안내문(담임 확인용).hwpx`))), view: plan}, async ({page, open, wait}) => {
    await open('첫째'); await wait(150)
    const tabs = await page.evaluate(() => [...document.querySelectorAll('#tabs button')].map(b => { const same = b.querySelector('.same'), part = same?.nextSibling; return [b.title === b.textContent && b.title === b.ariaLabel, same?.textContent, part?.clientWidth >= 100] }))
    assert.ok(tabs.every(([whole, same, seen]) => whole && same === '2학년 3반 ' && seen), JSON.stringify(tabs))
  })
  await scene('채점표는 숫자와 화살표로 한 답안씩 정하고, 글을 쓰는 중에는 정하지 않는다', {works: job(sheets), view: {...page2, changes: [], grade: graded()}}, async ({page, open, rig, wait, text}) => {
    await open('첫째'); await wait(150); assert.match(await text('#summary'), /3명 × 2항목 가운데 0개 정함/)
    const put = async () => (await passed(rig)).map(([, a]) => [a.row.이름, a.row.항목, a.score, a.off]), who = () => text('.grade-card h3')
    await page.focus('#input'); await page.keyboard.press('1'); assert.deepEqual(await put(), [])
    await page.click('button:text-is("점수 매기기")'); await page.keyboard.press('9'); await page.keyboard.press('3'); await wait(80)
    assert.deepEqual([await put(), await who()], [[['학생1', '1번', 3, false]], '10102 학생2']) // 배점을 넘는 숫자는 듣지 않는다
    await page.click('.setuk-nav .hide'); assert.doesNotMatch(await text('.grade-card'), /까닭을 씀/)
    await page.keyboard.press('0'); await wait(80); assert.match(await text('.grade-card'), /10102 학생2.*까닭을 씀/s) // 가리고 매기면 정한 자리에서 제안을 보인다
    await page.keyboard.press('ArrowRight'); assert.match(await text('.grade-card'), /겹친 줄입니다/); assert.equal(await page.locator('.grade-score').count(), 0)
    await page.selectOption('.ask select', '2번'); await page.keyboard.press('Tab'); await page.keyboard.press('7'); await rig(() => rig.push('첫째', {})); await wait(80) // 다른 소식이 와도 적던 숫자가 남는다
    await page.keyboard.type('.5'); await page.keyboard.press('Enter'); await wait(80); assert.deepEqual((await put()).at(-1), ['학생1', '2번', 7.5, false])
  })
  await scene('새 버전에서 줄이 밀려도 보던 학생을 잇고, AI가 일하는 중에도 카드와 적던 점수가 남는다', {works: job(sheets), view: {...page2, changes: [], grade: graded()}}, async ({page, open, rig, wait, text}) => {
    const who = async () => `${await text('.grade-card h3')} ${await text('.grade-card .setuk-who span')}`
    const next = rows => rig(rows => { const w = rig.works.find(w => w.id === '첫째'), [d] = w.documents; rig.view.grade.rows = rows; rig.push('첫째', {state: 'done', documents: [{...d, versions: [...d.versions, {...d.versions.at(-1), n: d.versions.at(-1).n + 1}]}, ...w.documents.slice(1)]}) }, rows)
    await open('첫째'); await wait(150); await page.selectOption('.ask select', '2번'); await page.keyboard.press('Tab'); assert.match(await who(), /학생1 2번/)
    await page.keyboard.press('7'); await rig(() => rig.push('첫째', {state: 'working'})); await wait(80)
    assert.equal(await page.inputValue('.grade-score input'), '7'); await page.keyboard.type('.')
    await next([wrote(0, '1번'), wrote(0, '2번'), ...graded().rows]); await wait(200); assert.match(await who(), /학생1 2번/)
    await page.keyboard.type('5'); await page.keyboard.press('Enter'); await wait(80)
    assert.deepEqual((await passed(rig)).map(([, a]) => [a.row.이름, a.row.항목, a.score]), [['학생1', '2번', 7.5]]); assert.match(await who(), /학생2 2번/)
    await next([wrote(1, '1번'), wrote(1, '2번')]); await wait(200); assert.equal(await page.locator('.grade-card').count(), 0) // 보던 학생이 없어지면 접는다
  })
  await scene('정한 점수를 내보내면 몇 개를 어느 폴더에 두었는지 알린다', {works: job(sheets), view: {...page2, changes: [], grade: {...graded(), rows: [wrote(1, '1번', {score: 1})]}}, replies: {saveSure: {count: 1, folder: 'D:/국어과'}}}, async ({page, open, wait, text}) => {
    await open('첫째'); await wait(100)
    if (await page.locator('button:text-is("점수 매기기")').isVisible().catch(() => false)) await page.click('button:text-is("점수 매기기")')
    await page.click('button:text-is("정한 점수만 엑셀로 내보내기")'); await wait(80)
    assert.match(await text('#notice'), /정한 점수 1개를 내보냈습니다. D:\/국어과/)
  })
  await scene('이미 정한 줄은 숫자 키로 바뀌지 않고, 손잡이의 화살표는 학생을 넘기지 않으며, 목록이 지금 학생을 따라간다', {works: job(sheets), view: {...page2, changes: [], grade: {...graded(), rows: [wrote(1, '1번', {score: 1}), ...Array.from({length: 30}, (_, k) => wrote(k + 10, '1번', k ? {} : {astray: true}))]}}}, async ({page, open, rig, wait, text}) => {
    await open('첫째'); await wait(150); await page.locator('.students .number').first().click(); await page.keyboard.press('3'); await wait(80); assert.deepEqual(await passed(rig), [])
    await page.focus('#work > .grip'); await page.keyboard.press('ArrowRight'); assert.match(await text('.grade-card h3'), /학생1$/)
    await page.focus('.grade-card'); await page.keyboard.press('ArrowRight'); assert.match(await text('.grade-card .setuk-ev'), /답안이 넣은 자료의 글과 다릅니다/)
    for (let k = 0; k < 29; k++) await page.keyboard.press('ArrowRight')
    assert.equal(await rig(() => { const row = document.querySelector('.students [aria-current=true]').getBoundingClientRect(), box = document.getElementById('talk').getBoundingClientRect(); return row.top >= box.top && row.bottom <= box.bottom + 1 }), true)
    await page.locator('.grade-card button:text-is("이전")').focus(); await page.click('.students li:first-child .number'); await page.click('.grade-score button:text-is("2")'); await wait(80); assert.equal((await passed(rig))[0][1].score, 2)
  })
  await scene('말로 정한 점수는 눌러야 정해진다', {works: job(sheets).map(w => w.id === '첫째' ? {...w, asked: {'표.xlsx': [{학번: '10101', 이름: '학생1', 항목: '1번', score: 3, was: 1, same: true}]}} : w), replies: {scoreAsked: {done: 1, left: []}}}, async ({page, open, rig, wait, text}) => {
    await open('첫째'); await wait(150); assert.match(await text('#summary'), /말씀하신 점수 1개.*10101 학생1 · 1번 · AI 제안과 같음.*1점 → 3점/s); assert.deepEqual(await passed(rig), [])
    await page.click('button:text-is("이대로 정하기")'); await wait(80); assert.deepEqual((await passed(rig))[0][0], 'scoreAsked'); assert.match(await text('#notice'), /점수 1개를 정했습니다/)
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
    // 파일 이름이 같은 두 반의 명단은 반까지 적어 가린다
    await rig(lists => { rig.replies.roster.lists = lists }, ['2학년 1반', '2학년 2반'].map(g => ({...group(g, 4), name: '학급명렬표.xlsx', group: g}))); await page.click('#fillroster'); await wait(50)
    assert.deepEqual(await page.locator('#rosterpick button').allTextContents(), ['학급명렬표.xlsx, 2학년 1반 (4명)', '학급명렬표.xlsx, 2학년 2반 (4명)', '취소']); await page.click('#rosterpick button:text-is("취소")')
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
  await scene('단위 없는 작은 수의 근거 번호는 한 곳에만 있을 때 붙인다', {works: job([file('풀이.hwpx')], [...talk(1), {who: 'agent', at, text: '만들었습니다.', numbers: [{what: '3번 답', after: '4'}, {what: '문항 수', after: '6'}, {what: '간식비', after: '120,000원'}, {what: '답', after: '7'}]}]), view: {...one, html: '<!doctype html><p data-spot="a">4</p><p data-spot="b">x=-4 또는 x=2, 4번</p><p data-spot="c">4</p><p data-spot="d">6</p><p data-spot="g">7번의 답은 7입니다.</p><p data-spot="e">120,000원</p><p data-spot="f">간식 120,000원</p>', spots: {a: '4'}}}, async ({open, rig, wait}) => {
    await open('첫째'); await wait(150); assert.deepEqual(await rig(() => [...document.getElementById('page').contentDocument.querySelectorAll('.no')].map(n => n.textContent + '/' + n.dataset.no)), ['6/2', '120,000원/3', '120,000원/3'])
  })
  await scene('폴더를 정한 뒤 아직 거기 없는 문서는 그렇다고 알리고 누르면 바로 넣는다', {works: job([file('가.hwpx'), file('나.hwpx')]).map(w => ({...w, project: '체험', copied: {at: 'D:/보낼 것', files: {'가.hwpx': 'x'}}})), view: plan, replies: {places: {체험: 'D:/보낼 것'}, pickPlace: {체험: 'D:/보낼 것'}, copyNow: true}}, async ({page, open, rig, wait, text}) => {
    await open('첫째'); await wait(150); const now = async name => { await page.click(`#tabs button[title="${name}"]`); await wait(100); return text('#copyto') }
    assert.equal(await now('가.hwpx'), '함께 저장: 보낼 것'); assert.equal(await now('나.hwpx'), '이 문서도 함께 저장: 보낼 것')
    await page.click('#copyto'); await wait(80); assert.match(await text('#notice'), /이 문서도 폴더에 저장했습니다/)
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
  await scene('줄 세운 말의 고치기와 입력 칸에 다시 넣기를 누르면 그 말이 입력 칸에 온다', {works: [work('main'), work('첫째', {state: 'working', queued: ['고칠 말']}), work('둘째', {queued: [{text: '막힌 말', files: [], held: '전하지 못했습니다.'}]})], replies: {unqueue: true}}, async ({page, open}) => {
    for (const [id, button, text] of [['첫째', '고치기', '고칠 말'], ['둘째', '입력칸에 다시 넣기', '막힌 말']]) { await open(id); await page.click(`.queued button:text-is("${button}")`); await page.waitForFunction(text => document.getElementById('input').value === text, text) }
  })
  await scene('Tab은 흐린 다음 말이 보일 때만 채우고, 없으면 다음 단추로 간다', {works: [work('main'), work('첫째', {messages: reply(['다음 말'])}), work('둘째', {messages: reply([])})]}, async ({page, open, rig, wait}) => {
    const press = async key => { await page.focus('#input'); await page.keyboard.press(key); return [await page.inputValue('#input'), await rig(() => document.activeElement.id === 'input')] }
    await open('둘째'); assert.deepEqual(await press('Tab'), ['', false])
    await open('첫째'); assert.match(await page.getAttribute('#input', 'placeholder'), /^다음 말/)
    assert.deepEqual(await press('Shift+Tab'), ['', false]); assert.deepEqual(await press('Tab'), ['다음 말', true])
    // 로그인이 풀려 다음 말 대신 다른 안내가 보이면 채우지 않는다
    await page.fill('#input', ''); await rig(() => rig.push('둘째', {state: 'failed', fail: {kind: 'login'}})); await wait(80)
    assert.match(await page.getAttribute('#input', 'placeholder'), /다시 연결/); assert.deepEqual(await press('Tab'), ['', false])
  })
  await scene('명단을 바꾸는 중이라는 알림은 끝나면 사라지고, 실패한 까닭은 남긴다', {works: works(), waits: {rosterWord: []}}, async ({page, rig, text}) => {
    const add = async () => { await page.fill('#roster form input', '별빛마루'); await page.click('#roster form button'); await page.waitForSelector('#notice:has-text("명단을 바꾸는 중")') }
    const end = () => rig(() => rig.waits.rosterWord.shift()()), gone = () => page.waitForFunction(() => !document.querySelector('#notice').checkVisibility() || !document.querySelector('#notice').textContent.includes('바꾸는 중'))
    await rig(() => document.getElementById('names').click())
    await add(); await end(); await gone()
    await rig(() => { rig.replies = {rosterWord: {error: '명단을 적지 못했습니다.'}} }); await add(); await end(); await gone(); assert.equal(await text('#notice span'), '명단을 적지 못했습니다.')
  })
  await scene('명단에서 말을 뺀 뒤에는 바꾸는 중이라는 알림이 남지 않고, 그 사이에 난 다른 알림은 남는다', {works: works(), waits: {rosterWord: []}, replies: {roster: {lists: [], words: ['별빛마루']}}}, async ({page, rig, wait, text}) => {
    const drop = async () => { await page.click('#roster button:text-is("빼기")'); await page.waitForSelector('#notice:has-text("명단을 바꾸는 중")') }, end = async () => { await rig(() => rig.waits.rosterWord.shift()()); await wait(100) }
    await rig(() => document.getElementById('names').click()); await drop(); await end(); assert.equal(await page.isVisible('#notice'), false)
    await drop(); await rig(() => dispatchEvent(new Event('offline'))); const other = await text('#notice span'); assert.doesNotMatch(other, /바꾸는 중/)
    await end(); assert.equal(await page.isVisible('#notice'), true); assert.equal(await text('#notice span'), other)
  })
  await scene('학사일정을 읽기 전에는 받아 두라고 하지 않는다', {works: works(), waits: {today: []}, replies: {today: {duties: [], year: null}}}, async ({page, rig, wait, text}) => {
    const hint = /학사일정을 받아 두면|우리 학교를 정하면/ // 아직 안 이은 학사일정은 "먼저 해 두면 좋은 것"의 한 줄로 권한다
    await page.click('#today'); await wait(50); assert.doesNotMatch(await text('#board'), hint)
    await rig(() => { while (rig.waits.today.length) rig.waits.today.shift()() }); await wait(50); assert.match(await text('#board'), hint)
  })
  await scene('한도에 닿은 답의 정할 것은 기다리는 것에 보이고, 답하다 끊긴 일의 것은 보이지 않는다', {works: ['left', 'again'].map(kind => work(kind, {state: 'failed', fail: {kind, short: '끝내지 못함'}, messages: [...talk(1), {who: 'agent', at, text: '답', asks: [{ask: `${kind} 며칠로 할까요?`, why: '', choices: []}]}, {who: 'app', at, text: '멈춤', fail: {kind, head: '멈춤'}}]}))}, async ({page}) => {
    await page.click('[data-side=waits]'); assert.deepEqual(await page.locator('#waits .ask h2').allTextContents(), ['left 며칠로 할까요?'])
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
  await scene('맡긴 일에서는 그 일의 AI와 모델만 바꾸고, 하는 중에는 바꾸지 못하며, 처음 쓰는 AI면 동의를 받는다', {works: [work('main'), work('상담', {protect: true, ai: 'chatgpt', model: 'openai-codex:큰 모델', messages: talk(2)}), work('하는 일', {state: 'working', ai: 'chatgpt', model: 'openai-codex:큰 모델', messages: talk(1)})], replies: {prefs: prefs(['chatgpt']), ais: [row('chatgpt', 'ChatGPT', {state: 'on', now: true, model: '새 모델', models: ['새 모델', '큰 모델']}), row('claude', 'Claude', {state: 'on', model: '오퍼스', models: ['오퍼스', '소네트']})]}}, async ({page, rig, wait, open, text}) => {
    await rig(() => { const go = agent.do; rig.moved = []; agent.do = (name, a) => { if (name === 'move') rig.moved.push(structuredClone(a)); return go(name, a) } })
    await open('하는 일'); await page.click('#brain'); await wait(50); assert.match(await text('#brains'), /끝나거나 멈춘 뒤에/); assert.equal(await page.locator('#brains button:text-is("소네트")').count(), 0); await page.keyboard.press('Escape')
    await open('상담'); assert.match(await text('#brain'), /^ChatGPT · 큰 모델/); await page.click('#brain'); await wait(50)
    assert.deepEqual(await page.locator('#brains [aria-checked=true]').allTextContents(), ['큰 모델']); assert.match(await text('#brains'), /이 일만 다음 말부터[^]*똑같이 가립니다/)
    if (process.env.SHOT) for (const mode of ['light', 'dark']) { await page.evaluate(mode => { document.documentElement.dataset.mode = mode }, mode); await wait(200); await page.screenshot({path: process.env.SHOT.replace('.png', `-${mode}.png`)}) }
    await page.click('#brains button:text-is("새 모델")'); await wait(80); assert.deepEqual(await rig(() => rig.moved), [{id: '상담', ai: 'chatgpt', model: '새 모델'}])
    await page.click('#brain'); await wait(50); await page.click('#brains button:text-is("소네트")'); assert.match(await page.textContent('#connect'), /보낼 곳은 Claude입니다/); assert.equal(await count(rig, 'move'), 1)
    await agree(page); await wait(80); assert.deepEqual(await rig(() => rig.moved.at(-1)), {id: '상담', ai: 'claude', model: '소네트'}); assert.deepEqual([await count(rig, 'use'), await count(rig, 'setModel')], [0, 0])
  })
  await scene('직접 넣은 주소는 주소마다 동의를 받는다', {works: works(), replies: {prefs: prefs(['http://10.0.0.1/v1']), ais: [row('chatgpt', 'ChatGPT')], others: [{id: 'custom:athena', name: '직접 넣는 주소', kind: 'address', model: '', address: '', ask: 'need'}], models: [], said: '', connect: 'done'}}, async ({page, rig, wait}) => {
    const join = async address => { await page.click('#connect button:has-text("다른 AI 연결하기")'); await page.click('#connect .row'); await page.fill('[name=address]', address); await page.fill('[name=model]', '합성'); await page.click('.join button') }
    await join('http://10.0.0.2/v1'); assert.match(await page.textContent('#connect'), /보낼 곳은 http:\/\/10\.0\.0\.2\/v1입니다/); assert.equal(await count(rig, 'connect'), 0)
    await page.click('#connect button:has-text("취소")'); await join('http://10.0.0.1/v1'); await wait(80); assert.equal(await count(rig, 'connect'), 1)
  })
  await scene('http를 빼고 적은 주소는 이 PC와 내부망만 http로, 인터넷 주소는 https로 잇는다', {works: works(), replies: {prefs: prefs([]), ais: [row('chatgpt', 'ChatGPT')], others: [{id: 'custom:athena', name: '직접 넣는 주소', kind: 'address', model: '', address: '', ask: 'need'}], models: [], said: '', connect: 'done'}}, async ({page, wait, text}) => {
    for (const [typed, to] of [['localhost:8000/v1', 'http://localhost:8000/v1'], ['192.168.0.10:8000/v1', 'http://192.168.0.10:8000/v1'], ['ai-server:8000/v1', 'http://ai-server:8000/v1'], ['api.example.com/v1', 'https://api.example.com/v1'], ['http://ai.example.com/v1', 'http://ai.example.com/v1']]) {
      await page.click('#connect button:has-text("다른 AI 연결하기")'); await page.click('#connect .row'); await page.fill('[name=address]', typed); await page.fill('[name=model]', '합성'); await page.click('.join button'); await wait(50)
      assert.ok((await text('#connect')).includes(`보낼 곳은 ${to}입니다`), typed); await page.click('#connect button:has-text("취소")'); await wait(50)
    }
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
  const line = (who, text, more = {}) => ({who, text, at: new Date(Date.parse(at) + text.length).toISOString(), ...more}), mode = page => page.textContent('#ask'), pickWay = async (page, name) => { await page.click('#ask'); await page.click(`#ways button:has-text("${name}")`) }
  await scene('계획 상자는 말로 시작할 수 없는 보호를 끈 일에서 단추로만 시작한다고 알린다', {works: [work('main'), ...[['첫째', true], ['둘째', false]].map(([id, protect]) => work(id, {protect, messages: [line('teacher', '준비', {plan: true}), line('agent', '1. 할 일')]}))]}, async ({page, open, text}) => {
    await open('첫째'); assert.doesNotMatch(await text('.planned'), /단추로만/); await open('둘째'); assert.match(await text('.planned'), /시작은 아래 단추로만 합니다\./)
  })
  const both = [['기한은?', '4일'], ['버스는?', '2대']].map(([ask, label]) => ({ask, choices: [{label, say: `${ask} → ${label}`}, {label: '모름', say: `${ask} → 모름`}]}))
  await scene('이대로 시작을 누르면 입력 칸에 모은 정할 것의 답도 함께 가고, 고쳐 보내려던 글은 보내지 않는다', {works: [work('main'), work('첫째', {messages: [line('teacher', '준비', {plan: true}), line('agent', '1. 할 일', {asks: both})]})]}, async ({page, open, rig, wait}) => {
    const start = async () => { await page.click('.planned button'); await wait(80) }, said = () => rig(() => rig.said.map(a => [a.text, a.plan]))
    await open('첫째'); await page.locator('button:text-is("고쳐서 다시 보내기")').click(); await start(); assert.deepEqual(await said(), [['이대로 시작해 주세요.', false]]); await page.click('#redo button'); await page.fill('#input', '')
    await page.click('.ask button:text-is("4일")'); await page.click('.ask button:text-is("2대")'); await start()
    assert.deepEqual((await said())[1], ['기한은? → 4일\n버스는? → 2대\n이대로 시작해 주세요.', false]); assert.equal(await page.inputValue('#input'), '')
  })
  await scene('시작을 기다리는 계획은 기다리는 것에 나오고 끝난 일이라고 하지 않으며, 보호를 켜도 시작 단추가 남는다', {works: [work('main', {messages: [line('told', '준비', {work: '첫째'}), line('work', '1. 할 일', {work: '첫째', state: 'done', plan: true})]}), work('첫째', {messages: [line('teacher', '준비', {plan: true}), line('agent', '1. 할 일')]})]}, async ({page, rig, wait, text}) => {
    await page.click('#main'); assert.equal(await text('[data-side=waits]'), '기다림 1'); assert.ok((await page.locator('#main').boundingBox()).y < (await page.locator('[data-side=waits]').boundingBox()).y) /* 생기고 없어져도 위의 메뉴가 밀리지 않는다 */; assert.match(await text('#messages'), /계획을 세운 일: 첫째/); assert.match(await text('#history'), /첫째[^]*계획을 세웠습니다/); assert.doesNotMatch(await text('#messages'), /끝난 일/)
    await page.click('[data-side=waits]'); assert.match(await text('#waits'), /이 계획대로 시작할까요\?/); await page.click('#waits .ask button'); await wait(80); assert.equal(await text('#title'), '첫째')
    await rig(m => rig.push('main', {messages: m}), [line('teacher', '정리', {plan: true}), line('agent', '1. 할 일'), line('app', '개인정보 보호를 켰습니다.', {shield: true})]); await page.click('#main'); await wait(80)
    await page.click('.planned button'); await wait(80); assert.deepEqual(await rig(() => rig.said.map(a => [a.id, a.plan])), [['main', false]])
  })
  await scene('계획으로 보낸 말을 고쳐 다시 보내면 다시 계획부터 세우고, 그만두면 하던 대로 돌아간다', {works: [work('main'), work('첫째', {messages: [line('teacher', '준비', {plan: true}), line('agent', '1. 할 일'), line('teacher', '이대로 시작'), line('agent', '다 만들었습니다.')]})]}, async ({page, open, rig, wait}) => {
    await open('첫째'); assert.equal(await mode(page), '바로 하기')
    await page.locator('button:text-is("고쳐서 다시 보내기")').first().click(); assert.equal(await mode(page), '계획 먼저')
    await page.click('#redo button'); assert.equal(await mode(page), '바로 하기')
    await page.locator('button:text-is("고쳐서 다시 보내기")').first().click(); await page.click('#send'); await wait(80)
    assert.deepEqual(await rig(() => rig.said.map(a => [a.plan, Boolean(a.redo)])), [[true, true]])
  })
  await scene('메인 대화가 되물은 동안에는 계획 먼저가 이어지고 일을 맡긴 뒤에는 풀린다', {works: [work('main', {messages: [line('teacher', '준비', {plan: true}), line('agent', '몇 학년인가요?')]}), work('첫째')]}, async ({page, open, rig, wait}) => {
    await page.click('#main'); assert.equal(await mode(page), '계획 먼저'); assert.equal(await page.locator('.planned').count(), 0)
    await rig(m => rig.push('main', {messages: [...rig.works[0].messages, m]}), line('told', '준비', {work: '첫째'})); await wait(80); assert.equal(await mode(page), '바로 하기')
  })
  await scene('계획 먼저에서 바로 하기를 골라도 고치기 전에 묻기는 켜 둔 채 보이고, 거기서 한 번 더 골라야 꺼진다', {works: works(), replies: {prefs: {zooms: [], confirm: true}, setPrefs: {zooms: [], confirm: false}}}, async ({page, open, rig, wait}) => {
    await open('첫째'); assert.equal(await mode(page), '고치기 전에 묻기')
    const sets = () => rig(() => rig.calls.filter(c => c === 'setPrefs').length), before = await sets()
    await pickWay(page, '계획 먼저'); await pickWay(page, '바로 하기'); await wait(50)
    assert.equal(await mode(page), '고치기 전에 묻기'); assert.equal(await sets(), before)
    await pickWay(page, '바로 하기'); await wait(50); assert.equal(await mode(page), '바로 하기')
    assert.match(await page.textContent('#ways'), /새 문서 만들기와 예약한 일은 묻지 않습니다/)
  })
  await scene('찾은 말이 일하는 중에 덧붙인 말이면, 시킨 일 아래에 보이는 그 자리로 간다', {works: [work('main', {messages: [{who: 'teacher', at: '2026-12-01T00:00:00Z', text: '견학 준비', added: ['버스는 한빛관광으로'], addedAt: ['2026-12-01T00:00:09Z'], addedVia: [false]}, {who: 'told', work: '첫째', text: '계획서', at: '2026-12-01T00:00:05Z'}, {who: 'agent', at: '2026-12-01T00:00:20Z', text: '시켰습니다.'}]}), work('첫째')]}, async ({page, rig, wait}) => {
    await page.keyboard.press('Control+k'); await page.fill('#find', '한빛관광'); await wait(80); await page.click('#works [data-id="main"]'); await wait(80)
    assert.deepEqual(await rig(() => [...CSS.highlights.get('landed')].map(r => [r.toString(), Boolean(r.startContainer.parentElement.closest('.joined'))])), [['한빛관광', true]])
  })
  const question = {id: 7, text: '누가 읽을 글인가요?', choices: ['보호자', '학교 기록'], first: true, many: false}
  await scene('물음에 고른 것은 다른 일을 보고 와도 남고, 고른 것이 있어야 보내며, 다음 물음으로 넘어가지 않는다', {works: works()}, async ({page, open, rig, wait, text}) => {
    const picked = () => page.locator('#messages .question [aria-pressed]').evaluateAll(all => all.map(b => b.getAttribute('aria-pressed'))), choice = n => page.locator('#messages .question .row button').nth(n), ask = more => rig(more => rig.push('첫째', {state: 'working', messages: [{who: 'teacher', at: new Date().toISOString(), text: '써 줘'}], ...more}), more)
    const answer = page.locator('#messages .question button', {hasText: '고른 것으로 답하기'})
    await rig(() => { const go = agent.do; agent.do = async (name, a) => { if (name === 'reply') (rig.replied ||= []).push(structuredClone(a)); return go(name, a) } })
    await open('첫째'); await ask({question: {...question, many: true}}); await wait(80); assert.equal(await page.locator('#messages .question :is(input, textarea)').count(), 0) // 답을 쓰는 칸은 아래 하나다
    assert.equal(await answer.isDisabled(), true); await choice(1).click(); assert.match(await text('#answering'), /고른 것도 함께/); await open('둘째'); await open('첫째'); assert.deepEqual(await picked(), ['false', 'true'])
    await answer.click(); await wait(80); assert.deepEqual(await rig(() => rig.replied.at(-1).picks), [1])
    // 아래 칸에 답을 쓰고 고른 것으로 답하기를 눌러도 쓴 답을 빠뜨리지 않는다
    await page.fill('#input', '교감 선생님'); await answer.click(); await wait(80); assert.deepEqual(await rig(() => [rig.replied.at(-1).picks, rig.replied.at(-1).text]), [[1], '교감 선생님']); assert.equal(await page.inputValue('#input'), '')
    await ask({question: undefined}); await wait(80); await ask({question: {...question, many: true}}); await wait(80); assert.deepEqual(await picked(), ['false', 'false']) // 엔진을 다시 켜면 같은 번호가 또 온다
  })
  await scene('에이전트 화면 맨 위에 아테나가 있고, 누르면 캐릭터와 말투, 쓰는 AI를 정하는 설정으로 이어진다', {works: works(), replies: {beta: {told: true}}}, async ({page, open, wait, text}) => {
    await open('첫째'); const enter = async () => { await page.evaluate(() => document.getElementById('agents').click()); await page.waitForSelector('#agentroom[open]'); await wait(50) }
    for (const [label, id] of [['캐릭터와 이름', 'looks'], ['말투와 태도', 'soul'], ['쓰는 AI', 'ais']]) {
      await enter(); assert.match(await text('#agentroom .list [aria-current=true] b'), /^아테나$/); await page.locator('#agentroom article button', {hasText: label}).click(); await wait(50)
      assert.equal(await page.isVisible('#agentroom'), false)
      assert.equal(await page.locator('#' + id).evaluate(n => { const at = n.getBoundingClientRect(), room = n.closest('.panes').getBoundingClientRect(); return at.height > 0 && at.top >= room.top - 40 && at.top < room.top + 200 }), true, label)
    }
    await enter(); await page.click('#agentroom button:text-is("메인 대화로 가기")'); assert.equal(await page.evaluate(() => document.body.classList.contains('home')), true)
  })
  await scene('물음에 한 답과 일하는 중에 덧붙인 말은 저마다 제 이름으로 보인다', {works: [work('첫째', {messages: [{who: 'teacher', at, text: '써 줘', added: ['누가 읽나요? → 보호자', '표도'], addedVia: ['ask', false], sent: [1]}]})], replies: {sent: {text: '전체', said: '써 줘', files: [], added: ['누가 읽나요? → 보호자', '표도'], addedVia: ['ask', false]}}}, async ({page, open, wait}) => {
    await open('첫째'); const rows = await page.locator('#messages .joined').evaluateAll(all => all.map(row => [...row.childNodes].map(c => c.textContent)))
    assert.deepEqual(rows, [['물음에 한 답', '누가 읽나요? → 보호자'], ['일하는 중에 덧붙인 말', '표도']])
    await page.click('#messages button:has-text("보낸 내용 보기")'); await wait(80); assert.deepEqual((await page.locator('#sent h3').allTextContents()).slice(0, 3), ['이번에 보낸 말', '물음에 한 답', '일하는 중에 덧붙인 말'])
  })
  await scene('메인 대화의 @에는 에이전트가 제 이름으로 나오고, 첫 화면은 일하다 멈춰 묻는 일도 알린다', {works: works(), replies: {faces: [{seat: 'athena', role: '아테나', name: ''}, {seat: 'docs', role: '문서 담당', name: ''}, {seat: 'x', role: '통계 도우미', name: ''}]}}, async ({page, rig, wait, text}) => {
    await rig(more => rig.push('첫째', {state: 'working', ...more}), {question}); await page.click('#main'); await wait(80)
    assert.match(await text('#first'), /첫째일하다 멈춰 묻는 것/)
    await page.focus('#input'); await page.keyboard.type('@통계'); await wait(150)
    if (process.env.SHOTS) await page.screenshot({path: process.env.SHOTS + '/pick.png'})
    assert.match(await text('#picks'), /통계 도우미/); assert.doesNotMatch(await text('#picks'), /통계 도우미 담당/)
    await page.keyboard.press('Enter'); assert.equal((await page.inputValue('#input')).trim(), '@통계 도우미')
  })
  await scene('대화로 막 만든 에이전트의 "대화 시작"을 누르면 새 일에 그 에이전트의 이름이 보인다', {works: works(), replies: {faces: [{seat: 'athena', role: '아테나', name: ''}], agents: [], learned: {skills: [], memory: []}}}, async ({page, rig, wait, text}) => {
    await rig(() => { const one = {seat: 'reply', title: '학부모 답장 담당', does: '학부모 문자에 답장', made: true, item: {}}; rig.replies.agents = [one]; rig.replies.faces = [...rig.replies.faces, {seat: 'reply', role: one.title, name: ''}] }) // 일하는 사이 AI가 만들었다
    await page.evaluate(() => document.getElementById('agents').click()); await page.waitForSelector('#agentroom[open]')
    await page.locator('#agentroom section .list button', {hasText: '담당'}).first().click(); await page.click('#agentroom button:text-is("대화 시작")'); await wait(80)
    assert.match(await text('#project'), /학부모 답장 담당/)
  })
  await scene('물음이 뜨기 전부터 쓰던 말은 답이 되지 않고, 답이 될 때는 보내기 전에 알린다', {works: works()}, async ({page, open, rig, wait, text}) => {
    await rig(() => { const go = agent.do; agent.do = async (name, a) => { if (name === 'reply') (rig.replied ||= []).push(structuredClone(a)); return go(name, a) } })
    const ask = more => rig(more => rig.push('첫째', {state: 'working', ...more}), more), shown = async () => /^위 물음의 답으로 보냅니다/.test(await page.isVisible('#answering') ? await text('#answering') : '')
    await open('첫째'); await page.fill('#input', '표도 하나'); await ask({question}); await wait(80); assert.equal(await shown(), false)
    assert.match(await text('#answering'), /고르시거나 입력칸을 비우고/); assert.equal(await text('#send'), '보내기') // 그때도 답할 길을 알린다
    await page.fill('#input', '표도 하나 넣어 줘'); await page.press('#input', 'Enter'); await wait(80)
    assert.deepEqual(await rig(() => [rig.replied, rig.said.map(a => a.text)]), [undefined, ['표도 하나 넣어 줘']])
    await ask({question: {...question, id: 8}}); await wait(80); assert.equal(await shown(), true); await page.fill('#input', '교감 선생님'); await wait(50); assert.equal(await shown(), true); assert.deepEqual([await text('#answering'), await text('#send')], ['위 물음의 답으로 보냅니다.', '답하기'])
    await page.press('#input', 'Enter'); await wait(80); assert.deepEqual(await rig(() => [rig.replied.map(a => [a.ask, a.text]), rig.said.length]), [[[8, '교감 선생님']], 1])
    // 쓰던 말을 지우거나 보내 칸이 비면, 그다음 쓰는 말은 답이다
    await ask({question: undefined}); await page.fill('#input', '쓰던 말'); await ask({question: {...question, id: 9}}); await wait(80); assert.equal(await shown(), false)
    await page.fill('#input', ''); await page.fill('#input', '학부모회'); assert.equal(await shown(), true); await page.press('#input', 'Enter'); await wait(80); assert.deepEqual(await rig(() => [rig.replied.at(-1).text, rig.said.length]), ['학부모회', 1])
    await rig(() => { rig.picks = ['표.xlsx'] }); await page.click('#attach'); await wait(80); assert.equal(await shown(), false); await page.fill('#input', '이 표로'); await page.press('#input', 'Enter'); await wait(50)
    assert.match(await text('body'), /먼저 위 물음에 답하거나 “알아서 해 주세요”를 눌러 주세요/); assert.equal(await page.inputValue('#input'), '이 표로')
    await ask({question: undefined}); await wait(80); assert.equal(await shown(), false)
  })
  await scene('묻는 중에 앞의 말을 고치면 비우고 쓰라고 하지 않고, 고치기를 그만두면 답할 수 있다', {works: works()}, async ({page, open, rig, wait, text}) => {
    await rig(more => rig.push('첫째', {state: 'working', messages: [{who: 'teacher', at: new Date().toISOString(), text: '써 줘'}], ...more}), {question}); await open('첫째')
    await page.click('button:text-is("고쳐서 다시 보내기")'); await page.fill('#input', ''); assert.match(await text('#answering'), /고치기를 그만두셔야/); assert.doesNotMatch(await text('#answering'), /비우고/)
    await page.click('#redo button'); await page.fill('#input', '학부모회'); await page.press('#input', 'Enter'); await wait(80)
    assert.deepEqual(await rig(() => [rig.calls.includes('reply'), rig.said.length]), [true, 0])
  })
  await scene('물음이 떠 있을 때 입력 칸으로 답하면 고른 것도 함께 가고, 못 가면 모두 남는다', {works: works()}, async ({page, open, rig, wait}) => {
    const ask = more => rig(more => rig.push('첫째', {state: 'working', ...more}), more)
    await rig(() => { rig.deaf = true; const go = agent.do; agent.do = async (name, a) => { if (name === 'reply') { (rig.replied ||= []).push(structuredClone(a)); if (rig.deaf) throw new Error('학생 명단을 바꾸는 중입니다.') } return go(name, a) } })
    await open('첫째'); await ask({question: {...question, choices: ['보호자', '학교 기록', '학생'], many: true}}); await wait(80)
    for (const n of [2, 0]) await page.locator('#messages .question .row button').nth(n).click()
    await page.fill('#input', '학부모회도'); await page.press('#input', 'Enter'); await wait(80)
    assert.deepEqual([await page.inputValue('#input'), await page.locator('#messages .question [aria-pressed=true]').count()], ['학부모회도', 2])
    await rig(() => { rig.deaf = false }); await page.press('#input', 'Enter'); await wait(80) // 답을 돌려받은 것이라 다시 눌러도 답이다
    assert.deepEqual(await rig(() => rig.replied.map(a => [a.picks, a.text])), Array(2).fill([[0, 2], '학부모회도'])); assert.equal(await page.inputValue('#input'), '')
  })
  await scene('물음의 답에 @로 고른 것이 있으면 보내지 않고 알리며, 쓴 글은 남는다', {works: works()}, async ({page, open, rig, wait, text}) => {
    await rig(() => { const go = agent.do; agent.do = async (name, a) => { if (name === 'reply') (rig.replied ||= []).push(structuredClone(a)); return go(name, a) } })
    await open('첫째'); await rig(more => rig.push('첫째', {state: 'working', ...more}), {question: {...question, many: true}}); await wait(80)
    await page.focus('#input'); await page.keyboard.type('@둘째'); await wait(80); await page.keyboard.press('Enter'); await page.keyboard.type('처럼'); const said = await page.inputValue('#input'); await page.press('#input', 'Control+Enter'); await wait(80)
    assert.match(await text('body'), /물음의 답에는 @로 고른 것을 함께 보낼 수 없습니다/); assert.equal(await page.inputValue('#input'), said); assert.deepEqual(await rig(() => [rig.replied, rig.said.length]), [undefined, 0])
    await page.locator('#messages .question .row button').first().click(); await page.locator('#messages .question button', {hasText: '고른 것으로 답하기'}).click(); await wait(80); assert.equal(await page.inputValue('#input'), said); assert.equal(await rig(() => rig.replied), undefined) // 고른 것으로 답해도 같다
    await page.fill('#input', '둘째처럼'); await page.press('#input', 'Enter'); await wait(80); assert.equal(await rig(() => rig.replied.at(-1).text), '둘째처럼')
  })
  await scene('줄 세운 말의 고치기를 누르면 입력 칸에 돌아오고, 되돌아온 말은 물음의 답이 되지 않는다', {works: works()}, async ({page, open, rig, wait}) => {
    await rig(() => { const go = agent.do; agent.do = async (name, a) => { if (name === 'reply') (rig.replied ||= []).push(structuredClone(a)); if (name === 'unqueue') { rig.push(a.id, {queued: []}); return true } return go(name, a) } })
    const ask = more => rig(more => rig.push('첫째', {state: 'working', ...more}), more), label = () => page.textContent('#answering'), sent = () => rig(() => [rig.replied, rig.said.map(a => a.text)]), button = name => page.locator('#messages .queued button', {hasText: name})
    await open('첫째'); await ask({queued: ['표도 만들어 줘']}); await wait(80); await button('고치기').click(); await wait(80); assert.equal(await page.inputValue('#input'), '표도 만들어 줘')
    await page.fill('#input', ''); await ask({question, queued: [{text: '전하지 못한 표', held: '자료가 바뀌었습니다.'}]}); await wait(80); assert.match(await label(), /^위 물음의 답으로/)
    await button('입력칸에 다시 넣기').click(); await wait(80); assert.equal(await page.inputValue('#input'), '전하지 못한 표'); assert.match(await label(), /물음의 답이 아닙니다/)
    await page.press('#input', 'Enter'); await wait(80); assert.deepEqual(await sent(), [undefined, ['전하지 못한 표']])
    // 보내는 사이 물음이 뜨고, 보내지 못해 되돌아온 말도 같다
    await ask({question: undefined}); await rig(() => { rig.held = []; rig.fail = '학생 명단을 바꾸는 중입니다.' }); await page.fill('#input', '그림도 넣어 줘'); await page.press('#input', 'Enter'); await wait(80)
    await ask({question: {...question, id: 8}}); await wait(80); await rig(() => rig.held.forEach(go => go())); await wait(80); await rig(() => { rig.held = rig.fail = null })
    assert.equal(await page.inputValue('#input'), '그림도 넣어 줘'); assert.match(await label(), /물음의 답이 아닙니다/)
    await page.press('#input', 'Enter'); await wait(80); assert.deepEqual(await sent(), [undefined, ['전하지 못한 표', '그림도 넣어 줘', '그림도 넣어 줘']])
  })
  // 줄 세운 말, 켤 때, 연결할 때의 화면
  for (const [name, held, label] of [['고치기', '', '고치기'], ['전하지 못한 말을 다시 넣기', '문서가 달라졌습니다.', '입력칸에 다시 넣기']]) await scene(`줄 세운 말: ${name}를 누르면 입력 칸에 글이 온다`, {works: [work('main'), work('첫째', {state: 'working', queued: [{text: '다음 말', files: held ? ['가.txt'] : [], held}]})], replies: {unqueue: true}}, async ({page, open, text, wait}) => {
    await open('첫째'); await page.click(`.queued button:text-is("${label}")`); await wait(50)
    assert.equal(await page.inputValue('#input'), '다음 말'); if (held) assert.match(await text('#files'), /가\.txt/)
  })
  await scene('정할 것은 답하지 않고 넘길 수 있다', {works: [work('main'), work('첫째', {messages: [line('teacher', '채점해 줘'), line('agent', '했습니다.', {asks: ['몇 점인가요?', '언제인가요?'].map(ask => ({ask, choices: []}))})]})]}, async ({page, open, rig, wait}) => {
    await rig(() => { rig.over = []; const go = agent.do; agent.do = (name, a) => { if (name === 'passAsk') { rig.over.push(a); return Promise.resolve() } return go(name, a) } })
    await open('첫째'); await page.locator('.ask', {hasText: '몇 점인가요?'}).locator('button:text-is("넘기기")').click(); await wait(50)
    assert.deepEqual(await rig(() => rig.over), [{id: '첫째', ask: '몇 점인가요?'}])
    await page.click('[data-side=waits]'); assert.equal(await page.locator('#waits button:text-is("넘기기")').count(), 2)
  })
  await scene('메인 대화에서 정할 것을 고르면 그 일을 연다', {works: [work('main', {messages: [{who: 'work', at, work: '첫째', state: 'done', text: '날짜를 골라 주세요.', asks: [{ask: '언제인가요?', choices: [{label: '5월 4일', say: '5월 4일로 해 줘'}]}]}]}), work('첫째', {messages: [{who: 'agent', at, text: '날짜를 골라 주세요.', asks: [{ask: '언제인가요?', choices: [{label: '5월 4일', say: '5월 4일로 해 줘'}]}]}]})]}, async ({page, open, rig, wait, text}) => {
    await page.click('#main'); await page.click('#messages button:text-is("5월 4일")'); await wait(80)
    assert.deepEqual(await rig(() => rig.said.map(s => [s.id, s.text])), [['첫째', '5월 4일로 해 줘']]); assert.equal(await text('#title'), '첫째')
  })
  await scene('줄 세운 말과 긴 대화 안내는 말과 같은 줄에서 시작한다', {works: [work('main'), work('첫째', {messages: talk(2), full: 0.6, queued: ['다음 말']})]}, async ({page, open}) => {
    await open('첫째'); const left = s => page.evaluate(s => { const node = document.querySelector(s); return Math.round(node.getBoundingClientRect().left + parseFloat(getComputedStyle(node).paddingLeft)) }, s)
    const said = await left('#messages > .agent'); assert.equal(await left('.queued'), said); assert.equal(await left('#messages .full'), said)
  })
  await scene('AI 상태를 읽는 동안 쓴 글이 남는다', {works: works(), waits: {ais: []}}, async ({page, rig, wait}) => {
    assert.equal(await page.isVisible('#board'), true); await page.fill('#input', '계획서 만들어 줘'); await rig(() => { for (const go of rig.waits.ais.splice(0)) go(); delete rig.waits.ais }); await wait(150)
    assert.equal(await page.inputValue('#input'), '계획서 만들어 줘'); assert.equal(await page.isVisible('#board'), true); assert.equal(await page.isVisible('#connect'), false)
  })
  const own = {id: 'custom:athena', name: '직접 넣는 주소', kind: 'address', model: '', address: '', ask: 'need'}
  await scene('연결하지 못한 까닭은 알림 없이 그 자리에 쉬운 말로 보이고, 받은 글은 접어 둔다', {works: works(), waits: {connect: []}, replies: {beta: {told: true}, prefs: prefs(['http://10.0.0.2/v1']), ais: [row('chatgpt', 'ChatGPT')], others: [own], models: [], said: '', connect: {error: '적은 주소에서 답이 없습니다.\nfetch failed'}}}, async ({page, rig, wait, text}) => {
    await page.click('#connect button:has-text("다른 AI 연결하기")'); await page.click('#connect .row'); await page.fill('[name=address]', 'http://10.0.0.2/v1'); await page.fill('[name=model]', '합성'); await page.click('.join button'); await wait(50)
    assert.equal(await text('#doing'), '직접 넣는 주소에 연결하는 중') // 로그인이 없는 AI는 로그인을 기다린다고 하지 않는다
    await rig(() => rig.waits.connect.shift()()); await wait(80)
    assert.equal(await text('#connect h1 + p'), '적은 주소에서 답이 없습니다.'); assert.equal(await page.isVisible('#notice'), false)
    assert.equal(await page.isVisible('#connect details pre'), false); await page.click('#connect details summary'); assert.equal(await text('#connect details pre'), 'fetch failed')
  })
  await scene('연결을 그만두면 뒤늦은 실패를 알리지 않는다', {works: works(), waits: {connect: []}, replies: {beta: {told: true}, prefs: prefs(['http://10.0.0.2/v1']), ais: [row('chatgpt', 'ChatGPT')], others: [own], models: [], said: '', connect: {error: 'fetch failed'}}}, async ({page, rig, wait}) => {
    await page.click('#connect button:has-text("다른 AI 연결하기")'); await page.click('#connect .row'); await page.fill('[name=address]', 'http://10.0.0.2/v1'); await page.fill('[name=model]', '합성'); await page.click('.join button'); await wait(50)
    await page.click('#connect button:has-text("다른 AI 고르기")'); await rig(() => rig.waits.connect.shift()()); await wait(80)
    assert.equal(await page.isVisible('#notice'), false); assert.match(await page.textContent('#connect h1'), /어느 AI로/)
  })
  await scene('끝내지 못한 일만 있으면 위쪽 막대의 글을 눌러 그 일이 있는 "기다리는 것"을 연다', {works: [work('main'), work('첫째', {state: 'failed', fail: {kind: 'net', short: '인터넷이 끊김', again: '다시 하기', ai: 'chatgpt'}})]}, async ({page}) => {
    await page.context().setOffline(false); await page.click('#main'); await page.waitForFunction(() => document.getElementById('doing').textContent === '끝내지 못한 일 1개')
    await page.click('#peek'); assert.match(await page.innerText('#waits'), /첫째[\s\S]*인터넷이 끊김/)
  })
  await scene('찾을 대화가 없는 오늘과 빈 대화에는 찾기를 두지 않고, Ctrl+F도 오늘을 덮지 않는다', {works: [work('main'), work('첫째', {messages: talk(2)})]}, async ({page, open, wait}) => {
    await page.click('#main'); assert.equal(await page.isVisible('#seeker'), false); await page.keyboard.press('Control+F'); assert.equal(await page.isVisible('#seek'), false)
    await page.click('#today'); await wait(50); assert.equal(await page.isVisible('#seeker'), false); await page.keyboard.press('Control+F'); assert.deepEqual([await page.isVisible('#board'), await page.isVisible('#seek')], [true, false])
    await open('첫째'); assert.equal(await page.isVisible('#seeker'), true); await page.keyboard.press('Control+F'); assert.equal(await page.isVisible('#seek'), true)
  })
  await scene('다시 해서 되면 그 일의 실패 알림만 거둔다. 인터넷이 끊겼다는 알림은 남긴다', {works: works(), replies: {beta: {told: true}, keepTimed: {error: '5분에서 24시간 사이로 정해 주세요.'}}}, async ({page, rig, wait, text}) => {
    const keep = async () => { await rig(() => { document.getElementById('tdo').value = '공문 확인'; document.getElementById('tprotect').checked = false; document.getElementById('tkind').value = 'every'; document.getElementById('tkind').dispatchEvent(new Event('change')); document.querySelector('#timed .end button').click() }); await wait(100) }
    await rig(() => document.getElementById('later').click()); await wait(80); await keep(); assert.match(await text('#notice'), /5분에서/)
    await rig(() => { rig.failing = rig.replies.keepTimed; rig.replies.keepTimed = [] }); await keep(); assert.equal(await page.isVisible('#notice'), false)
    await rig(() => { rig.replies.keepTimed = rig.failing }); await keep(); await rig(() => { dispatchEvent(new Event('offline')); rig.replies.keepTimed = [] }); await keep(); assert.equal(await page.isVisible('#notice'), true); assert.match(await text('#notice'), /인터넷이 끊긴/)
  })
  await scene('메뉴 화면에서 다른 갈래나 줄로 가면 앞에서 난 알림을 거두고, 인터넷이 끊겼다는 알림은 남긴다', {works: works(), replies: {beta: {told: true}, learned: {on: true, memory: [{kind: 'memory', id: 'a', text: '정보부'}, {kind: 'memory', id: 'b', text: '2학년'}], skills: [], changed: [], off: [], history: []}, forget: {error: '기억을 지우지 못했습니다.'}}}, async ({page, wait, rig, text}) => {
    const tab = async name => { await page.click(`#settings [data-pane]:has-text("${name}")`); await wait(50) }
    await page.click('#prefs'); await tab('옮기기'); await page.fill('#lock', 'abcd1234'); await page.fill('#lock2', 'abcd1235'); await page.click('#move form button'); assert.match(await text('#notice'), /두 암호가/)
    await tab('단축키'); assert.equal(await page.isVisible('#notice'), false)
    await rig(() => dispatchEvent(new Event('offline'))); await tab('AI'); assert.equal(await page.isVisible('#notice'), true)
    await rig(() => { dispatchEvent(new Event('online')); document.getElementById('learned').click() }); await wait(80)
    await page.click('#memory header button:text-is("지우기")'); await wait(50); assert.match(await text('#notice'), /지우지 못했습니다/)
    await page.click('#memory .list button:has-text("2학년")'); await wait(50); assert.equal(await page.isVisible('#notice'), false)
  })
  await scene('메인 대화에 온 일의 물음으로 데려가고, 앞에 남은 옛 물음으로 가지 않는다', {works: [work('main', {messages: [...talk(3), {who: 'agent', at, text: '먼저 정해 주세요.', asks: [{ask: '옛 물음', choices: [{label: '하나', say: '하나'}, {label: '둘', say: '둘'}]}]}, {who: 'work', work: '첫째', at, state: 'done', text: '계획서를 만들었습니다. '.repeat(60), asks: ['언제로 할까요?', '보험에 넣을까요?', '버스는 몇 대로 할까요?', '점심은 어떻게 할까요?', '누가 함께 가나요?', '비가 오면 어떻게 할까요?'].map(ask => ({ask, choices: [{label: '하나', say: ask + ' 하나'}, {label: '둘', say: ask + ' 둘'}]}))}]}), work('첫째', {messages: [{who: 'teacher', at, text: '계획서'}, {who: 'agent', at, text: '계획서를 만들었습니다. '.repeat(60)}]})]}, async ({page, wait}) => {
    await page.click('#main'); await wait(150)
    const [ask, box] = await page.evaluate(() => [[...document.querySelectorAll('#messages > [data-n]')].at(-1).querySelector('.ask'), document.querySelector('#messages')].map(n => n.getBoundingClientRect())); assert.ok(ask.top >= box.top && ask.top < box.top + 60, `${ask.top}, ${box.top}`)
  })
  await scene('일하다 멈춰 묻거나 허락을 기다리는 일은 열면 무엇을 묻는지부터 보인다', {works: [work('main'), work('첫째', {state: 'working', messages: talk(6), question: {id: 'q', text: '회신 기한을 언제로 할까요?', choices: ['금요일', '다음 주 월요일', '다음 주 수요일', '정하지 않음'], first: true}}), work('둘째', {state: 'working', protect: false, messages: talk(6), permits: [{id: 'p', text: '# 낡은 사본을 지웁니다\nrm -r 사본', always: true, why: ''}]})]}, async ({page, open, wait}) => {
    await page.setViewportSize({width: 911, height: 455})
    for (const name of ['첫째', '둘째']) { await open(name); await wait(150); const [head, box] = await page.evaluate(() => ['#messages > .ask h2', '#messages'].map(s => document.querySelector(s).getBoundingClientRect())); assert.ok(head.top >= box.top - 1 && head.bottom <= box.bottom, `${name}: ${head.top}, ${box.top}, ${box.bottom}`) }
  })
  await scene('허락 상자가 여럿이면 먼저 물은 것부터 보이고, 답하면 다음 명령을 처음부터 보인다', {works: [work('main'), work('첫째', {state: 'working', protect: false, messages: talk(6), permits: ['가', '나', '다'].map(id => ({id, text: `# ${id} 지우기\nrm -rf ${id}`, why: ''}))})], replies: {permit: true}}, async ({page, open, rig, wait}) => {
    await page.setViewportSize({width: 1100, height: 500}); await open('첫째'); await wait(150)
    await rig(() => { const was = agent.do; agent.do = async (name, a) => { if (name === 'permit') { rig.passed.push([name, structuredClone(a)]); rig.push('첫째', {permits: rig.works[1].permits.filter(p => p.id !== a.ask)}) } return was(name, a) } })
    const seen = () => page.evaluate(() => { const box = document.querySelector('#messages').getBoundingClientRect(); return [...document.querySelectorAll('#messages > .ask')].filter(a => { const {top} = a.querySelector('h2').getBoundingClientRect(); return top >= box.top - 1 && top < box.bottom }).map(a => a.querySelector('pre').textContent.at(-1))[0] })
    assert.equal(await seen(), '가')
    await page.locator('#messages > .ask button', {hasText: '이번만 허락'}).first().dblclick(); assert.deepEqual((await rig(() => rig.passed.filter(([name]) => name === 'permit'))).map(([, a]) => a.ask), ['가'])
    await wait(150); assert.equal(await seen(), '나')
    // 보고 있는 동안 온 것도 첫 상자부터 보인다. 위로 굴려 읽는 중이면 자리를 빼앗지 않는다
    const permits = ['라', '마', '바'].map(id => ({id, text: `# ${id} 지우기\nrm -rf ${id}`, why: ''})), top = () => page.evaluate(() => document.querySelector('#messages').scrollTop)
    await rig(() => rig.push('첫째', {permits: []})); await wait(100); await rig(permits => rig.push('첫째', {permits}), permits); await wait(150); assert.equal(await seen(), '라')
    await page.hover('#messages'); await page.mouse.wheel(0, -1500); await wait(150); const at = await top(); await rig(() => rig.push('첫째', {permits: []})); await wait(100); await rig(permits => rig.push('첫째', {permits}), permits); await wait(150); assert.ok(Math.abs(await top() - at) < 5, `${await top()}, ${at}`)
  })
  await scene('적용을 기다리는 문서는 탭과 답에 표시되고, 모두 저장에서 빠졌다고 알리며, 버리면 한 장으로 돌아간다', {works: [work('main'), work('첫째', {messages: [{who: 'teacher', at, text: '고쳐 줘'}, {who: 'agent', at, text: '고쳤습니다.', documents: [{name: '표.xlsx', version: 3}]}], documents: [file('안내.hwpx'), {name: '표.xlsx', versions: [{n: 1, at}, {n: 2, at}], pending: {n: 3, at}}]})], replies: {saveBundle: {saved: ['안내.hwpx', '표.xlsx'], skipped: [], folder: 'C:'}, reject: true}, view: {...page2, changes: [{spot: '1', was: '1', before: '85', after: '38'}], version: 3, prior: 2}}, async ({page, open, rig, wait, text}) => {
    await open('첫째'); await wait(150); await page.locator('#tabs button', {hasText: '안내'}).click(); await wait(150)
    assert.match(await text('#tabs'), /표\.xlsx \(적용 전\)/); assert.match(await text('#messages .file'), /버전 3 \(적용 전\) 보기/)
    await page.click('#savebundle'); await wait(80); assert.match(await text('#notice'), /적용하지 않은 변경은 넣지 않았습니다: 표\.xlsx/)
    await page.locator('#tabs button', {hasText: '표'}).click(); await wait(400); assert.equal(await page.isVisible('#before'), true); assert.match(await text('#sides'), /적용할 버전 3/)
    await rig(() => { const was = agent.do; agent.do = async (name, a) => { if (name === 'reject') rig.push('첫째', {documents: rig.works[1].documents.map(({pending, ...d}) => d)}); return was(name, a) } })
    await page.click('#reject'); await wait(300)
    assert.equal(await page.isVisible('#before'), false); assert.match(await text('#notice'), /버렸습니다/)
  })
  await scene('보는 일이 다른 묶음으로 내려가면 목록도 따라가고, 쓰는 중인 표는 기호로 보이지 않는다', {works: [work('main'), work('첫째', {state: 'working', began: true}), ...Array.from({length: 24}, (_, n) => work(`일${n}`, {project: `가${n % 8}`}))]}, async ({page, open, rig, wait, text}) => {
    await page.setViewportSize({width: 1280, height: 600}); await open('첫째'); await wait(100)
    await rig(() => rig.saying('첫째', '정리했습니다.\n\n| 날짜 | 이야기 |\n|--')); await wait(100); assert.doesNotMatch(await text('#messages .live'), /\|/); assert.match(await text('#messages .live'), /정리했습니다/)
    await rig(() => rig.saying('첫째', '정리했습니다.\n\n| 날짜 | 이야기 |\n|--|--|\n| 3월')); await wait(100); assert.equal(await page.locator('#messages .live table').count(), 1)
    await rig(() => rig.saying('첫째', '정리했습니다.\n\n| 날짜 | 이야기 | 담당 | 비고 |\n|--|--|--|--|\n' + '| 3월 | 진로 상담 | 담임 | 없음 |\n'.repeat(6) + '\n이어서 씁니다.')); await wait(100); assert.match(await text('#messages .live'), /이어서 씁니다/) // 긴 표 뒤에 글이 이어져도 멈추지 않는다
    await rig(() => rig.push('첫째', {state: 'done', project: '하나'})); await wait(150)
    const [row, list] = await page.evaluate(() => ['#works [aria-current=true]', '#history'].map(s => { const {top, bottom} = document.querySelector(s).getBoundingClientRect(); return {top, bottom} })); assert.ok(row.top >= list.top && row.bottom <= list.bottom, `${row.top}, ${list.bottom}`)
  })
  await scene('캐릭터를 자판으로 고르면 고른 것에 초점이 남고, 글을 적는 사이 다시 그려도 캐릭터가 눌리지 않는다', {works: works(), replies: {beta: {told: true}, faces: [{seat: 'athena', role: '아테나', name: '', poses: null, pick: 'a'}, {seat: 'role-a', role: '도우미', name: '', poses: null}], agents: [{seat: 'role-a', title: '도우미', does: '돕기', made: true, item: {kind: 'skill', id: 'role-a'}, uses: []}], faceKinds: ['a', 'b'].map(id => ({id, title: id, look: {src: 'data:,', n: 1}})), drawFace: true, pickFace: true, learned: {skills: [], memory: []}, skills: []}}, async ({page, rig, wait}) => {
    await rig(() => { rig.picked = []; const was = agent.do; agent.do = async (name, a) => { if (name === 'pickFace') { rig.picked.push(a.id); Object.assign(rig.replies.faces.find(f => f.seat === a.seat), {pick: a.id, poses: {rest: {src: 'data:,', n: 1}}}) } if (name === 'drawFace') await new Promise(yes => setTimeout(yes, 300)); return was(name, a) } })
    await rig(() => document.getElementById('agents').click()); await wait(80); await page.locator('#agentroom section .list button', {hasText: '도우미'}).click(); await wait(80)
    await page.locator('#agentroom .facerow button', {hasText: '내 그림 고르기'}).click(); await page.click('#agentroom [name=tone]'); await page.keyboard.type('짧게'); await wait(500); await page.keyboard.type(' 말'); assert.deepEqual(await rig(() => rig.picked), [])
    await page.locator('#agentroom .kinds button').nth(1).focus(); await page.keyboard.press('Enter'); await wait(200)
    assert.deepEqual(await rig(() => [rig.picked, document.activeElement.textContent, document.activeElement.ariaPressed]), [['b'], 'b', 'true'])
  })
  await scene('연결의 단추를 자판으로 누르면 목록을 다시 그려도 그 단추나 제목에 초점이 남고, 무엇의 단추인지 읽힌다', {works: works(), replies: {beta: {told: true}, links: ['노션', '드라이브'].map(name => ({name, on: true, kind: 'web', tools: [], url: 'https://a.example'})), turnLink: true, dropLink: true}}, async ({page, rig, wait}) => {
    await page.click('#prefs'); await wait(50); await page.locator('#settings [data-pane]', {hasText: '연결'}).click(); await wait(80)
    const press = async label => { await page.keyboard.press('Shift'); await page.evaluate(label => document.querySelector(`#links [aria-label="${label}"]`).focus({focusVisible: true}), label); await page.keyboard.press('Enter'); await wait(150) }
    await rig(() => { const was = agent.do; agent.do = async (name, a) => { if (name === 'turnLink') rig.replies.links[0].on = false; if (name === 'dropLink') rig.replies.links = rig.replies.links.slice(1); return was(name, a) } })
    await press('노션 끄기'); assert.equal(await rig(() => document.activeElement.ariaLabel), '노션 켜기')
    await press('노션 지우기'); assert.equal(await rig(() => document.activeElement.textContent), '연결')
  })
  await scene('물음에 답해 상자가 사라지면 이어지는 글을 맨 아래까지 따라간다', {works: [work('main'), work('첫째', {state: 'working', messages: talk(6), question: {id: 'q', text: '회신 기한을 언제로 할까요?', choices: ['금요일', '월요일'], first: true}})]}, async ({page, open, rig, wait}) => {
    await open('첫째'); await wait(100); await rig(() => rig.push('첫째', {question: null, state: 'working'})); await wait(80); await rig(() => rig.saying('첫째', '이어서 씁니다.\n\n'.repeat(60))); await wait(150)
    const [left, all] = await page.evaluate(() => { const box = document.querySelector('#messages'); return [box.scrollHeight - box.scrollTop - box.clientHeight, box.scrollHeight] }); assert.ok(all > 1500 && left < 5, `${left}, ${all}`)
  })
  await scene('설정에서 저장하는 동안 꺼진 단추는 켜지면 초점을 되찾는다', {works: works(), replies: {beta: {told: true}, soul: {text: '짧게 답한다.', mine: true}, saveSoul: true}}, async ({page, rig, wait}) => {
    await page.click('#prefs'); await wait(50); await page.locator('#settings [data-pane]', {hasText: '캐릭터'}).click(); await wait(50)
    await page.fill('#soul textarea', '길게 답한다.'); await page.keyboard.press('Tab'); await page.focus('#soul .go'); await page.keyboard.press('Enter'); await wait(200)
    assert.equal(await rig(() => document.activeElement.className), 'go')
  })
  await scene('적용한 일을 다시 열면 마지막 답의 첫 줄부터 보인다', {works: [work('main'), work('첫째', {messages: [{who: 'teacher', at, text: '고쳐 줘'}, {who: 'agent', at, text: '고쳤습니다. '.repeat(400)}, {who: 'app', at, text: '문서 2개에 바꾼 내용을 적용했습니다.', applied: true}], documents: [file('안내.hwpx')]})]}, async ({page, open, wait}) => {
    await open('첫째'); await wait(150); await page.click('#talktabs [data-tab=talk]').catch(() => {}); const [said, box] = await page.evaluate(() => ['.message.agent', '#talk'].map(s => document.querySelector(s).getBoundingClientRect())); assert.ok(said.top >= box.top && said.top < box.bottom, `${said.top}, ${box.top}`)
  })
  await scene('모두 저장하지 못한 까닭은 같은 것끼리 한 번만 적는다', {works: [work('main'), work('첫째', {messages: result, documents: [file('가.hwpx'), file('나.hwpx')]}), work('둘째')], replies: {saveBundle: {saved: 0, skipped: [...'가나다라마'].map(n => ({name: n + '.hwpx', reason: '이 폴더에 저장할 수 없습니다.'})), folder: 'C:'}}}, async ({page, open, wait, text}) => {
    await open('첫째'); await wait(150); await page.click('#savebundle'); await wait(80); assert.match(await text('#notice'), /가\.hwpx, 나\.hwpx, 다\.hwpx 외 2개 \(이 폴더에 저장할 수 없습니다\.\)/)
  })
  await scene('어두운 화면에서도 엑셀의 고르지 않은 시트 이름이 바탕과 갈린다', {works: job([file('표.xlsx')]), view: {html: '<!doctype html><style>nav{background:#e9eae7}nav button{background:none;color:#50565e}</style><nav><button aria-current="true">첫 시트</button><button>둘째</button></nav><div class="paper" data-page="1">표</div>', spots: {}, changes: [], version: 1}}, async ({page, open, wait, rig}) => {
    await rig(() => { document.documentElement.dataset.mode = 'dark' }); await page.emulateMedia({colorScheme: 'dark'}); await open('첫째'); await wait(300)
    const [ink, paper] = await rig(() => { const nav = document.getElementById('page').contentDocument.querySelector('nav'); return [getComputedStyle(nav.lastElementChild).color, getComputedStyle(nav).backgroundColor].map(c => c.match(/\d+/g).slice(0, 3).reduce((a, b) => a + Number(b), 0) / 3) }); assert.ok(ink - paper > 90, `${ink}, ${paper}`)
  })
  await scene('문서가 없는 일도 되물은 것이 있으면 첫 물음부터 보인다', {works: [work('main'), work('첫째', {messages: [...talk(3), {who: 'agent', at, text: '정해 주세요. '.repeat(60), asks: ['언제로 할까요?', '보험에 넣을까요?'].map(ask => ({ask, choices: [{label: '하나', say: ask + ' 하나'}, {label: '둘', say: ask + ' 둘'}]})), next: ['가', '나', '다', '라', '마', '바']}]})]}, async ({page, open}) => {
    await page.setViewportSize({width: 911, height: 455}); await open('첫째')
    const [ask, box] = await page.evaluate(() => ['#messages .ask', '#messages'].map(s => document.querySelector(s).getBoundingClientRect())); assert.ok(ask.top >= box.top && ask.top < box.top + 60, `${ask.top}, ${box.top}`)
  })
  await scene('여러 자료를 넣었으면 누른 파일의 글부터 보인다', {works: works(), picks: ['가.txt', '나.txt', '다.txt'], texts: {'가.txt': '첫 줄\n'.repeat(80), '나.txt': '둘째 글\n'.repeat(80), '다.txt': '셋째 글\n'.repeat(80)}}, async ({page, wait}) => {
    await page.click('#new'); await page.click('#attach'); await wait(400); await page.locator('#files button:has-text("확인")').nth(2).click()
    assert.ok(await page.locator('dialog.check[open] h3:has-text("다.txt")').evaluate(node => { const box = node.closest('.body').getBoundingClientRect(), {top} = node.getBoundingClientRect(); return top >= box.top && top < box.top + 60 }))
  })
  await scene('작은 창에서 고칠 칸과 까닭을 보이는 자리로 데려간다', {works: works(), replies: {beta: {told: true}, today: {clock: {found: true, teacher: '가', teachers: ['가'], weeks: []}, duties: [], year: null, bells: {starts: [], length: 50}}, keepBells: {error: '2교시보다 늦은 시각이어야 합니다.'}}}, async ({page, rig, wait}) => {
    await page.setViewportSize({width: 911, height: 455}); await page.click('#today'); await page.click('#board h2 button:text-is("교시 시각")'); await page.fill('#bells input >> nth=0', '09:00'); await page.click('#bells button:text-is("저장")'); await wait(80)
    const [notice, bells] = await page.evaluate(() => ['#notice', '#bells'].map(s => document.querySelector(s).getBoundingClientRect())); assert.ok(notice.height && notice.bottom <= bells.bottom, `${notice.bottom}, ${bells.bottom}`); await page.keyboard.press('Escape')
    await rig(() => document.getElementById('later').click()); await wait(80)
    const keep = kind => rig(kind => { document.getElementById('tdo').value = '공문 확인'; document.getElementById('tkind').value = kind; document.getElementById('tkind').dispatchEvent(new Event('change')); document.getElementById('tdate').value = '2020-03-02'; document.getElementById('ttime').value = '08:00'; for (const day of document.querySelectorAll('#tdays input')) day.checked = false; document.querySelector('#timed .end button').click(); return [document.activeElement.id, document.activeElement.closest('fieldset')?.id] }, kind)
    assert.deepEqual(await keep('weekly'), ['', 'tdays']); assert.equal((await keep('once'))[0], 'tdate')
  })
  await scene('일 이름을 바꾸고 Enter나 Esc를 누르면 그 줄에 초점이 남고, 다른 곳을 눌러 끝내면 빼앗지 않는다', {works: works(), waits: {rename: []}, replies: {workMenu: 'rename'}}, async ({page, rig, wait}) => {
    const on = () => rig(() => document.activeElement.id || document.activeElement.dataset.id), start = async () => { await page.focus('#works [data-id="첫째"]'); await page.keyboard.press('Shift'); await rig(() => document.activeElement.dispatchEvent(new MouseEvent('contextmenu'))); await wait(50); await page.keyboard.type('새 이름') }
    const saved = async () => { await wait(100); await rig(() => rig.waits.rename.shift()()); await wait(100) } // 이름을 적는 사이 화면은 옛 줄을 두고 기다린다
    await start(); await page.keyboard.press('Enter'); await saved(); assert.equal(await on(), '첫째')
    await start(); await page.keyboard.press('Escape'); await wait(150); assert.equal(await on(), '첫째')
    await start(); await page.click('#input'); await saved(); assert.equal(await on(), 'input')
  })
  await scene('개인정보 보호와 기다리는 것을 닫으면 연 단추로 돌아간다', {works: [work('main'), work('첫째', {messages: [{who: 'agent', at, text: '글', asks}]})]}, async ({page, open, rig}) => {
    await open('첫째')
    for (const way of ['#shield', '#rail [data-side=waits]']) { await page.focus(way); await page.keyboard.press('Enter'); await page.keyboard.press('Escape'); assert.equal(await rig(way => document.activeElement === document.querySelector(way), way), true, way) }
    await page.focus('#shield'); await page.keyboard.press('Enter'); await page.focus('#close'); await page.keyboard.press('Enter'); assert.equal(await rig(() => document.activeElement.id), 'shield')
  })
  await scene('문서 이름표와 보기 전환은 화살표로 옮기고 Tab은 한 번에 지나간다', {works: [work('main'), work('첫째', {messages: result, documents: ['가.xlsx', '나.xlsx', '다.xlsx'].map(name => ({...paper[0], name}))})]}, async ({page, open, rig}) => {
    await open('첫째'); const on = () => rig(() => { const a = document.activeElement; return a.closest('[role=tablist]') && [a.ariaLabel || a.textContent, a.ariaSelected].join() }), key = async k => { await page.keyboard.press(k); return on() }
    await page.focus('#tabs [aria-selected=true]')
    assert.deepEqual([await key('ArrowRight'), await key('End'), await key('ArrowRight'), await key('ArrowLeft'), await key('Home')], ['나.xlsx,true', '다.xlsx,true', '가.xlsx,true', '다.xlsx,true', '가.xlsx,true'])
    assert.equal(await key('Tab'), null)
    await page.focus('#talktabs [aria-selected=true]'); assert.equal(await key('ArrowRight'), '대화,true'); assert.equal(await page.isVisible('#messages'), true)
  })
  const look = (ink, rest) => ({head: 'line', ink, text: '#1A1A1A', line: '#404040', shade: null, body: '함초롬바탕', label: '함초롬돋움', size: 20, align: 'left', mark: '1.', frame: 0.4, open: false, note: 'side', ...rest})
  const page1 = '<!doctype html><html><head></head><body><p>안내 줄</p><section id="hwpx-preview-page-1">견본</section></body></html>', kinds = {notice: '안내문', minutes: '회의록'}
  const styles = [{id: 'plain', name: '다듬은 양식', about: '바탕체', look: look('#1A1A1A')}, {id: 'green', name: '초록 제목 띠', about: '돋움체', look: look('#24503D')}, {id: '0123abcd', name: '우리 학교', about: '남색', mine: true, look: look('#1F3864')}, {id: 'aaaaaaaa', name: '받은 띠', about: '', mine: true, from: 'market', key: '9', look: look('#6B2142')}]
  const stood = page => page.evaluate(() => { const box = document.querySelector('#forms .stand'); return [box.querySelector('.pair h2')?.textContent || '', [...box.querySelectorAll('.acts button')].map(b => b.textContent).join(), [...box.querySelectorAll('.grid > button')].map(b => b.querySelector('b').textContent + (b.classList.contains('now') ? '*' : '')).join()] })
  const watch = rig => rig(() => { const was = agent.do; agent.do = (name, a) => { if (name === 'viewPapers') return Promise.resolve(was(name, a)).then(() => { rig.passed.push(['viewPapers', a.kind, a.list.length]); return a.list.map(() => rig.replies.page1) }); if (['getPaper', 'sharePaper', 'flagPaper', 'setPrefs'].includes(name)) rig.passed.push([name, structuredClone(a)]); if (name === 'setPrefs') rig.replies.papers.now = a.paper; if (name === 'getPaper') rig.replies.papers.list.push({...rig.replies.market.find(p => p.id === a.id), id: 'bbbbbbbb', mine: true, from: 'market', key: String(a.id)}); return was(name, a) }; document.getElementById('shelf').click() })
  await scene('내 서식은 견본을 늘어놓고, 문서 종류를 바꾸면 모두 그 문서로 보이며, 크게 연 것을 쓰고 되돌린다', {works: works(), replies: {page1, forms: [{name: '가.hwpx', found: []}], viewForm: '<p>양식</p>', papers: {now: 'plain', list: styles, kinds}}}, async ({page, rig, wait}) => {
    await watch(rig); await wait(150); assert.equal(await page.textContent('#forms header b'), '가.hwpx') // 처음에는 넣어 둔 양식이 보인다
    await page.click('#forms [data-wing=mine]'); await wait(200); await page.click('#forms [data-wing=forms]'); await wait(200); assert.equal(await page.isVisible('#forms iframe:not(.stand iframe)'), true) // 다녀와도 양식이 보인다
    await rig(() => { rig.passed.length = 0 }); await page.click('#forms [data-wing=mine]'); await wait(200); assert.deepEqual(await stood(page), ['', '', '다듬은 양식*,초록 제목 띠,우리 학교,받은 띠']); assert.equal(await page.isVisible('#addforms'), false)
    assert.deepEqual(await page.frameLocator('.stand .grid button:first-child iframe').locator('body > *').evaluateAll(all => all.map(one => getComputedStyle(one).display)), ['none', 'block']) // 견본에는 첫 쪽만 보인다
    await page.click('.stand .kinds button:text-is("회의록")'); await wait(200); assert.deepEqual(await rig(() => rig.passed), [['viewPapers', 'notice', 4], ['viewPapers', 'minutes', 4]]); assert.equal(await rig(() => document.activeElement.textContent), '회의록') // 한꺼번에 만들고, 초점은 누른 것에 남는다
    await page.click('.stand .grid button:has-text("초록 제목 띠")'); await wait(150); assert.deepEqual(await stood(page), ['초록 제목 띠', '이 서식 쓰기', '']); assert.equal(await rig(() => document.activeElement.dataset.key), 'name') // 보는 것만으로는 바뀌지 않는다
    await page.click('.stand .main'); await wait(150); assert.deepEqual(await stood(page), ['초록 제목 띠', '되돌리기', '']); assert.equal(await rig(() => rig.replies.papers.now), 'green'); assert.equal(await rig(() => document.activeElement.dataset.key), 'undo')
    await page.click('.stand .acts button:text-is("되돌리기")'); await wait(150); assert.equal(await rig(() => rig.replies.papers.now), 'plain'); assert.deepEqual(await stood(page), ['초록 제목 띠', '이 서식 쓰기', ''])
    await page.click('.stand .top button:text-is("다음 서식")'); await wait(150); assert.deepEqual(await stood(page), ['우리 학교', '이 서식 쓰기,파일로 내보내기,마켓에 올리기,빼기', '']) // 만든 서식만 빼고 내보낸다
    await page.click('.stand .top button:text-is("다음 서식")'); await wait(150); assert.deepEqual(await stood(page), ['받은 띠', '이 서식 쓰기,파일로 내보내기,빼기', '']) // 남이 만든 것은 다시 올리지 않는다
    await page.click('.stand .top button:text-is("← 내 서식")'); await wait(150); assert.match(await rig(() => document.activeElement.dataset.key), /^paper/); await page.click('.stand [data-key=add]'); assert.equal(await page.isVisible('.stand .add > div'), true); await page.keyboard.press('Escape'); assert.equal(await page.isVisible('.stand .add > div'), false); assert.equal(await page.isVisible('#forms'), true)
    await page.click('.stand [data-key=add]'); await page.click('.stand .add button:has-text("말로 만들기")'); await wait(100); assert.match(await page.inputValue('#input'), /서식을 새로 만들어 줘/); assert.equal(await page.isVisible('#forms'), false)
  })
  await scene('서식 마켓에서 한 번에 받아 쓰고, 만든 서식은 올린 사람을 적어 올리며, 비었거나 끊겼으면 까닭을 알린다', {works: works(), replies: {page1, forms: [], sharePaper: true, flagPaper: true, getPaper: {id: 'bbbbbbbb', name: '자주 띠'}, papers: {now: 'plain', list: styles, kinds, whys: {ad: '광고나 거짓 정보가 있음'}}, market: [{id: 7, name: '자주 띠', about: '행사 안내', by: '미술샘', look: look('#6B2142')}, {id: 9, name: '받은 띠', about: '', look: look('#6B2142')}, ...Array.from({length: 18}, (_, n) => ({id: 20 + n, name: `먹 ${n}`, about: '', look: look('#1A1A1A')}))]}}, async ({page, rig, wait}) => {
    await watch(rig); await wait(100); await page.click('#forms [data-wing=market]'); await wait(200)
    assert.equal((await stood(page))[2].split(',').length, 20); assert.match(await page.textContent('.stand .grid button:first-child small'), /^미술샘 올림$/); assert.match(await page.textContent('.stand .grid button:nth-child(2) small'), /^받은 서식$/)
    await page.click('.stand .hues button[title="자주"]'); await wait(100); assert.equal((await stood(page))[2], '자주 띠,받은 띠'); await page.fill('.stand input[type=search]', '미술샘'); assert.equal((await stood(page))[2], '자주 띠')
    await page.fill('.stand input[type=search]', '없는 말'); await page.click('.stand .empty button'); await wait(100); assert.equal((await stood(page))[2].split(',').length, 20)
    await page.click('.stand .grid button:first-child'); await wait(150); assert.deepEqual(await stood(page), ['자주 띠', '받아서 쓰기,내 서식에 담기만,나누기 규칙,신고하기', ''])
    await page.click('.stand .main'); await wait(200); assert.deepEqual(await stood(page), ['자주 띠', '되돌리기,나누기 규칙,신고하기', '']); assert.deepEqual(await rig(() => rig.passed.filter(p => p[0] !== 'viewPapers')), [['getPaper', {id: 7}], ['setPrefs', {paper: 'bbbbbbbb'}]])
    await page.click('.stand .acts button:text-is("신고하기")'); await wait(150); await page.selectOption('.stand form select', 'ad'); await page.click('.stand form button'); await wait(150); assert.deepEqual(await rig(() => rig.passed.findLast(p => p[0] === 'flagPaper')), ['flagPaper', {id: 7, why: 'ad'}]); assert.equal(await page.isVisible('.stand form'), false)
    await page.click('#forms [data-wing=mine]'); await wait(150); await page.click('.stand .grid button:has-text("우리 학교")'); await wait(100); await page.click('.stand .acts button:text-is("마켓에 올리기")'); await wait(150); await page.keyboard.type('정보샘'); await page.keyboard.press('Enter'); await wait(150)
    assert.deepEqual(await rig(() => rig.passed.findLast(p => p[0] === 'sharePaper')), ['sharePaper', {id: '0123abcd', by: '정보샘'}]); assert.equal(await page.isVisible('.stand form'), false)
    await rig(() => { rig.replies.market = [] }); await page.click('#forms [data-wing=market]'); await wait(150); assert.match(await page.textContent('.stand .empty'), /아직 올라온 서식이 없습니다/)
    await rig(() => { rig.replies.market = {closed: true} }); await page.click('#forms [data-wing=market]'); await wait(150); assert.match(await page.textContent('.stand .empty'), /준비하고 있습니다/)
    await rig(() => { rig.replies.market = {error: '서식 마켓에 연결하지 못했습니다.'} }); await page.click('#forms [data-wing=market]'); await wait(150); assert.match(await page.textContent('.stand .empty'), /마켓을 불러오지 못했습니다/); await page.click('.stand .empty button:text-is("내 서식 보기")'); await wait(150); assert.match((await stood(page))[2], /다듬은 양식/)
  })
  await scene('함께 볼 양식은 키보드로 열면 첫 칸에 서고, 고른 뒤에도 그 칸에 남고, 지나가면 닫힌다', {works: works(), replies: {forms: [{name: '가.hwpx'}, {name: '나.pdf', shared: true}]}}, async ({page, rig, wait}) => {
    await page.click('#new'); await page.fill('#input', '맡길 말'); await page.click('#shelfpick'); await wait(50); assert.equal(await rig(() => document.activeElement.id), 'shelfpick') // 마우스로 열면 초점을 옮기지 않는다
    await page.click('#shelfpick'); assert.equal(await page.isVisible('#shelfmenu'), false)
    const at = () => rig(() => [...document.querySelectorAll('#shelfmenu input')].indexOf(document.activeElement))
    await page.focus('#shelfpick'); await page.keyboard.press('Enter'); await wait(50); assert.equal(await at(), 0)
    await page.keyboard.press('Space'); await wait(50); assert.equal(await at(), 0); assert.equal(await page.isChecked('#shelfmenu input >> nth=0'), false)
    await page.keyboard.press('Tab'); assert.equal(await at(), 1); await page.keyboard.press('Tab'); assert.equal(await page.isVisible('#shelfmenu'), false)
  })
  await scene('다 보여서 굴릴 것이 없으면 "새 답"을 알리지 않는다', {works: [work('main'), work('첫째', {state: 'working', messages: talk(30)})]}, async ({page, open, rig, wait}) => {
    await open('첫째'); await rig(() => { document.getElementById('messages').scrollTop = 50 }); await wait(80)
    await rig(() => rig.push('첫째', {state: 'done', messages: [{who: 'agent', at: new Date().toISOString(), text: '다 했습니다.'}]})); await wait(100)
    assert.equal(await page.isVisible('#newer'), false)
  })
  await scene('되돌리기는 어느 문서의 것인지 알리고, 누른 뒤 Enter를 이어 눌러도 다시 되돌리지 않는다', {works: [work('main'), work('첫째', {documents: [{name: '가.hwpx', versions: [{n: 1, at}, {n: 2, at}]}]})]}, async ({page, open, rig, wait}) => {
    await open('첫째'); if (await page.isHidden('#works')) await page.click('#top [data-side=history]')
    await page.focus('#works button[aria-label="가.hwpx 되돌리기"]'); await page.keyboard.press('Enter'); await wait(100); await page.keyboard.press('Enter'); await wait(100)
    assert.equal(await rig(() => rig.calls.filter(name => name === 'restore').length), 1)
  })
  await scene('알림 자리는 글이 바뀔 때만 새로 쓰고, 일을 바꿔 여는 동안 지난 대화를 알리지 않는다', {works: [work('main'), work('첫째', {messages: [{who: 'agent', at, text: '글', asks}]}), work('둘째', {messages: talk(4)})]}, async ({page, open, rig, wait}) => {
    const live = () => page.getAttribute('#messages', 'aria-live')
    await rig(() => { rig.told = 0; new MutationObserver(list => { rig.told += list.length }).observe(document.querySelector('#rail [data-side=waits]'), {childList: true}) })
    await open('둘째'); assert.equal(await live(), 'off'); await rig(() => rig.push('둘째', {state: 'working'})); await wait(50); assert.equal(await live(), 'polite')
    assert.equal(await rig(() => rig.told), 0)
  })
  await scene('엑셀 칸처럼 글과 그림이 함께 오면 글로 받고, 그림만 오면 그림으로 넣는다', {works: works()}, async ({page, rig, wait}) => {
    await page.click('#new'); await rig(() => { agent.pathOf = () => '' }) // 갈무리한 그림은 PC에 파일이 없다
    const paste = text => page.evaluate(text => {
      const data = new DataTransfer(); if (text) data.setData('text/plain', text)
      data.items.add(new File(['그림'], 'image.png', {type: 'image/png'}))
      return document.getElementById('input').dispatchEvent(new ClipboardEvent('paste', {clipboardData: data, bubbles: true, cancelable: true}))
    }, text)
    const pasted = () => rig(() => rig.calls.filter(name => name === 'paste').length)
    assert.equal(await paste('번호\t점수\n1\t90'), true); await wait(50); assert.equal(await pasted(), 0) // true면 브라우저가 글을 그대로 적는다
    assert.equal(await paste(''), false); await wait(50); assert.equal(await pasted(), 1)
  })
  await scene('두 번 누르면 첫 단추만 눌리고, 같은 단추를 이어 누르는 것은 모두 받는다', {works: [work('main'), work('첫째', {documents: [file('안내.hwpx')]})]}, async ({page, open, rig, wait}) => {
    const press = async (selector, n) => { const b = await page.locator(selector).boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); for (let i = 1; i <= n; i++) { await page.mouse.down({clickCount: i}); await page.mouse.up({clickCount: i}); await wait(60) } }
    const pressed = () => page.locator('#kits [aria-pressed=true]').allInnerTexts()
    await open('첫째'); for (const [kit, name] of [['__mine__', '브라우저'], ['__files__', '파일'], ['__term__', '터미널']]) { await press(`[data-kit=${kit}]`, 2); assert.deepEqual(await pressed(), [name]); await press('#kits .shut', 2); assert.deepEqual(await pressed(), []) }
    await press('#prefs', 2); assert.equal(await page.isVisible('#settings'), true); await page.keyboard.press('Escape')
    await rig(() => { window.hits = 0; const $row = document.createElement('div'); $row.id = 'again'; $row.style.cssText = 'position:fixed;top:0;left:0;z-index:99'; const draw = () => { const b = document.createElement('button'); b.textContent = '다음'; b.onclick = () => { window.hits++; draw() }; $row.replaceChildren(b) }; draw(); document.body.append($row) })
    await press('#again button', 4); assert.equal(await rig(() => window.hits), 4) // 누를 때마다 다시 그리는 단추
  })
  await scene('쓰다 만 새 일은 대화로 바꾼 프로젝트의 새 이름을 따라간다', {works: [work('main'), work('첫째', {project: '예산'})], replies: {projects: ['예산']}}, async ({page, rig, wait, text}) => {
    if (await page.isHidden('#works')) await page.click('#top [data-side=history]')
    await page.click('#works [data-project="예산"]'); await page.fill('#input', '쓰던 말'); await page.click('#main')
    await rig(() => { rig.replies.projects = ['2027 예산']; rig.works = rig.works.map(w => w.project ? {...w, project: '2027 예산'} : w); rig.prefs({from: '예산', to: '2027 예산'}) }); await wait(200)
    await page.click('#new'); assert.equal(await page.inputValue('#input'), '쓰던 말'); assert.match(await text('#project'), /2027 예산/)
  })
  assert.deepEqual(failed, [], '떨어진 장면이 있습니다')
} finally { await browser.close() }
