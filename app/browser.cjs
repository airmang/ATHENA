// AI가 다루는 브라우저. Playwright MCP가 앱 안에 띄운 창(web.cjs)이나, 설정에서 그렇게 골랐으면 이 PC의 엣지를 연다. 교사가 보고, 로그인도 직접 한다.
// 어느 쪽이든 로그인은 일마다 따로이고 끝나면 남기지 않는다(엣지는 --isolated). 앱 안의 창만 교사가 설정에서 남기게 할 수 있다. 자리를 저장하면 엣지가 윈도 계정으로 저절로 로그인한다.
// 업무포털(나이스, 에듀파인)은 어느 일에서도 열지 않는다. config.json의 주소 규칙이 브라우저에서 막고, 규칙이 듣지 않는 망(프록시)에서도
// 여기서 주소를 보고 막는다. 옮겨 가서 열렸으면 AI는 그 화면을 읽지 못한다.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {createHash} = require('node:crypto')
const {DRAFTS} = require('./document.cjs')

const PORTAL = /^\s*(?:https?:)?\/*(?:[^\/?#\s]*[.@])?(?:neis|[^.\/?#\s]*(?:eduptl|klef|edufine|evpn)[^.\/?#\s]*)\./i, REFUSED = '나이스, 에듀파인 같은 업무포털은 이 앱의 브라우저로 열지 않는다. 교사가 직접 하도록 알린다.'
const REST = 1800000 // 30분 동안 AI도 교사도 쓰지 않으면 끈다
const TAKEN = '내려받음' // 작업 폴더 안에 내려받은 파일을 놓는 자리
// 이 PC에서 프로그램을 돌리는 도구(run_code)와 개발자용 도구는 뺀다.
const TOOLS = ['navigate', 'navigate_back', 'snapshot', 'find', 'click', 'type', 'fill_form', 'select_option', 'press_key', 'hover', 'drag', 'file_upload', 'take_screenshot', 'evaluate', 'wait_for', 'tabs', 'handle_dialog', 'close'].map(name => 'browser_' + name)

const SHOT = /^(page|element)-\d{4}-\d\d-\d\dT.*\.(png|jpe?g)$/i // Playwright가 찍은 화면에 붙이는 이름
// 클립보드를 쓰는 글쇠인지. Control+V, Shift+Insert, Paste처럼 온다
const clips = key => { const keys = String(key || '').toLowerCase().split('+').map(k => k.trim()), last = keys.pop(); return /^(copy|cut|paste)$/.test(last) || keys.length > 0 && /^((key)?[cxv]|insert|delete)$/.test(last) && keys.some(k => k !== 'shift' || /^(insert|delete)$/.test(last)) }

// home: 이 일의 브라우저 자리, desk: AI 폴더, onUse: 부를 때마다
// web: 앱 안의 창을 만드는 것(web.cjs). 엣지로 열기로 했으면 null을 준다. 부를 때마다 다시 물어, 설정을 바꾸면 다음에 부를 때부터 바뀐다
// place(파일): 내려받은 파일 하나를 작업 폴더에 놓고 그 이름을 준다. 보호를 켠 일에서는 넣은 자료처럼 가려서 놓는다
// masking(): 보호를 켠 일인지. 웹 화면 속에서 도는 코드(evaluate)와 찍은 화면은 가리개를 지나지 않아, 화면에 보이는 이름을 다른 사이트로 보낼 수 있으므로 받지 않는다.
// 교사가 다른 곳에서 베껴 둔 글은 이 일에 준 것이 아니고 가려지지도 않아, 붙여 넣는 글쇠를 받지 않는다
function browser(home, desk, onUse, place, web = () => null, masking = () => false) {
  const got = path.join(home, '받은 것'), failed = new Set(), news = [] // news: 놓았지만 아직 AI에 알리지 않은 것
  const mine = new Set() // 앱 안의 창에서 내려받은 것. AI가 찍은 화면과 달리 놓은 곳을 교사에게도 알린다
  const shots = new Map(), stamp = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex') // shots: AI가 찍은 화면의 내용과 크기. 다른 이름으로 베껴도 안다
  const shot = file => { // 폴더 밖의 자리는 열어 보지 않는다. 브라우저 도구가 거절한다
    const real = at => { try { return fs.realpathSync.native(at) } catch { return at } } // 같은 폴더를 다른 이름(바로가기, 짧은 이름)으로 적어도 알아본다
    const said = path.resolve(desk, String(file)); if (path.parse(said).root.toLowerCase() !== path.parse(path.resolve(desk)).root.toLowerCase()) return SHOT.test(path.basename(said)) // 다른 드라이브와 \\서버에는 닿지도 않는다
    const at = real(said), near = path.relative(real(desk), at)
    if (SHOT.test(path.basename(at))) return true
    if (near === '..' || near.startsWith('..' + path.sep) || path.isAbsolute(near)) return false
    const seen = fs.statSync(at, {throwIfNoEntry: false}), size = seen?.size
    return seen?.isFile() && [...shots.values()].includes(size) && shots.has(stamp(at))
  }
  let seat = null, over = false, calls = 0 // seat: 앱 안의 창, over: 이 일의 대화를 닫았다, calls: 지금 AI가 부르고 있는 도구의 수
  let turn = Promise.resolve() // 도구 둘이 함께 끝나도 파일은 차례로 옮긴다
  const move = async () => {
    const told = []
    for (const name of fs.readdirSync(got)) {
      const from = path.join(got, name), {size} = fs.statSync(from)
      if (/\.(yml|log)$/i.test(name)) { fs.rmSync(from, {force: true}); continue } // 화면을 적은 것은 답에 이미 있다
      if (failed.has(name) || !fs.statSync(from).isFile()) continue
      await new Promise(resolve => setTimeout(resolve, 200))
      if (fs.statSync(from).size !== size) continue // 아직 받는 중이면 다음에 옮긴다
      const down = mine.delete(name); if (!down && /\.(png|jpe?g)$/i.test(name)) shots.set(stamp(from), fs.statSync(from).size)
      try { const put = await place(from); for (const as of [].concat(put)) { told.push(`${DRAFTS}/${TAKEN}/${as}`); if (down) seat?.took(name, as) } if (put.lacks) told.push('묶음 속 파일 가운데 읽지 못해 놓지 못한 것이 있다') } catch (error) { console.error(error); failed.add(name); told.push(`${name}: 읽을 수 없는 파일이라 놓지 못했다`); if (down) seat?.took(name); continue }
      try { fs.rmSync(from, {force: true, maxRetries: 5, retryDelay: 200}) } catch (error) { console.error(error); failed.add(name) }
    }
    return told
  }
  const settle = name => { if (name) mine.add(name); return turn = turn.then(move).then(told => { news.push(...told) }).catch(console.error) }
  return {name: 'browser', command: process.execPath, only: TOOLS, rest: REST,
    get args() { return [path.join(__dirname, 'browser', 'start.cjs'), '--config', process.env.SCHOOL_BROWSER_CONFIG || path.join(__dirname, 'browser', 'config.json'), ...(seat?.at ? [] : ['--isolated']), '--output-dir', got] },
    get env() { return Object.entries({ELECTRON_RUN_AS_NODE: '1', USERPROFILE: os.homedir(), HOME: os.homedir(), ...(seat?.at && {PLAYWRIGHT_MCP_CDP_ENDPOINT: seat.at, NO_PROXY: '127.0.0.1'})}).map(([name, value]) => ({name, value})) },
    async before(args) {
      if (PORTAL.test(args?.url || '')) return REFUSED
      if (masking() && clips(args?.key)) return '복사와 붙여넣기 글쇠는 쓰지 않는다. 적을 글은 browser_type으로 적는다.'
      if (masking() && args?.function) return '보호를 켠 일에서는 웹 화면에서 코드를 돌리지 않는다. browser_snapshot과 browser_find로 읽고, browser_click과 browser_type으로 다룬다.'
      if (masking() && [].concat(args?.paths || []).some(shot)) return '찍은 화면에는 가리지 못한 이름이 있을 수 있어 올리지 않는다. 교사가 웹 화면에서 직접 올리도록 알린다.'
      if (args) delete args.filename // 답을 파일로 적는 자리. 일의 폴더 어디든 되어 넣은 자료와 결과를 웹의 글로 덮을 수 있다. 빼면 답으로 온다
      fs.mkdirSync(got, {recursive: true}); onUse()
      const inside = web()
      if (!inside) { await seat?.end(); seat = null } else { seat ||= inside(got, settle, () => calls > 0); await seat.open(); if (over) await seat.end() }
      calls++
    },
    done() { calls-- },
    used: () => Date.now() - (seat?.touched || 0) < REST, // 교사가 그 창을 쓰고 있으면 쉬는 것이 아니다
    close() { over = true; return seat?.end() },
    // 내려받은 파일과 찍은 화면을 작업 폴더로 옮긴다. 놓은 원본은 지운다. 답에 든 실제 경로에는 윈도 계정 이름이 있어 바꾼다.
    async after(answer) {
      const open = (answer.result?.content || []).flatMap(part => [...String(part.text || '').matchAll(/^- (?:Page URL: |\d+: \(current\).*\]\()(\S+)/gm)])
      if (seat?.refused || open.some(([, url]) => PORTAL.test(url))) return {error: {code: -32000, message: REFUSED}}
      await settle(); const told = news.splice(0)
      if (told.length) answer.result?.content?.push({type: 'text', text: `놓은 파일: ${told.join(', ')}`})
      const at = seat?.apart((answer.result?.content || []).map(part => /^- (\d+): \(current\)/m.exec(part.text || '')?.[1]).find(Boolean) ?? -1)
      if (at >= 0) answer.result?.content?.push({type: 'text', text: `교사는 지금 다른 탭(${at}번)을 보고 있다. 교사가 말하는 "이 화면"은 그 탭이니 browser_tabs로 골라서 본다.`})
      if (seat?.taking.size) answer.result?.content?.push({type: 'text', text: '받고 있는 파일이 있다. 다 받으면 다음 답에서 알린다.'})
      const plain = got.split(/[\\/]+/).map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\\\/]+'), near = path.relative(desk, got).split(/[\\/]+/).map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\\\/]+')
      for (const part of answer.result?.content || []) if (typeof part.text === 'string') part.text = part.text.replace(/^- \[Snapshot\]\(.*\.yml\)$/gm, '- browser_snapshot으로 본다').replace(new RegExp(`${plain}|${near}`, 'gi'), `${DRAFTS}/${TAKEN}`)
      return answer
    }}
}
module.exports = {browser, PORTAL, TAKEN}
