// AI가 다루는 브라우저. Playwright MCP가 이 PC의 엣지를 창이 보이게 연다. 교사가 보고, 로그인도 직접 한다.
// 일마다 새 자리에서 열고, 끝나면 쿠키와 로그인을 남기지 않는다(--isolated). 자리를 저장하면 엣지가 윈도 계정으로 저절로 로그인한다.
// 업무포털(나이스, 에듀파인)은 어느 일에서도 열지 않는다. config.json의 주소 규칙이 브라우저에서 막고, 규칙이 듣지 않는 망(프록시)에서도
// 여기서 주소를 보고 막는다. 옮겨 가서 열렸으면 AI는 그 화면을 읽지 못한다.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {DRAFTS} = require('./document.cjs')

const PORTAL = /^\s*(?:https?:)?\/*(?:[^\/?#\s]*[.@])?(?:neis|[^.\/?#\s]*(?:eduptl|klef|edufine|evpn)[^.\/?#\s]*)\./i, REFUSED = '나이스, 에듀파인 같은 업무포털은 이 앱의 브라우저로 열지 않는다. 교사가 직접 하도록 알린다.'
const TAKEN = '내려받음' // 작업 폴더 안에 내려받은 파일을 놓는 자리
// 이 PC에서 프로그램을 돌리는 도구(run_code)와 개발자용 도구는 뺀다.
const TOOLS = ['navigate', 'navigate_back', 'snapshot', 'find', 'click', 'type', 'fill_form', 'select_option', 'press_key', 'hover', 'drag', 'file_upload', 'take_screenshot', 'evaluate', 'wait_for', 'tabs', 'handle_dialog', 'close'].map(name => 'browser_' + name)

// home: 이 일의 브라우저 자리, desk: AI 폴더, onUse: 부를 때마다
// place(파일): 내려받은 파일 하나를 작업 폴더에 놓고 그 이름을 준다. 보호를 켠 일에서는 넣은 자료처럼 가려서 놓는다
function browser(home, desk, onUse, place) {
  const got = path.join(home, '받은 것'), failed = new Set()
  let turn = Promise.resolve() // 도구 둘이 함께 끝나도 파일은 차례로 옮긴다
  const move = async () => {
    const told = []
    for (const name of fs.readdirSync(got)) {
      const from = path.join(got, name), {size} = fs.statSync(from)
      if (/\.(yml|log)$/i.test(name)) { fs.rmSync(from, {force: true}); continue } // 화면을 적은 것은 답에 이미 있다
      if (failed.has(name) || !fs.statSync(from).isFile()) continue
      await new Promise(resolve => setTimeout(resolve, 200))
      if (fs.statSync(from).size !== size) continue // 아직 받는 중이면 다음에 옮긴다
      try { told.push(`${DRAFTS}/${TAKEN}/${await place(from)}`) } catch (error) { console.error(error); failed.add(name); told.push(`${name}: 읽을 수 없는 파일이라 놓지 못했다`); continue }
      try { fs.rmSync(from, {force: true, maxRetries: 5, retryDelay: 200}) } catch (error) { console.error(error); failed.add(name) }
    }
    return told
  }
  return {name: 'browser', command: process.execPath, only: TOOLS, rest: 1800000,
    args: [path.join(__dirname, 'browser', 'node_modules', '@playwright', 'mcp', 'cli.js'), '--config', process.env.SCHOOL_BROWSER_CONFIG || path.join(__dirname, 'browser', 'config.json'), '--isolated', '--output-dir', got],
    env: Object.entries({ELECTRON_RUN_AS_NODE: '1', USERPROFILE: os.homedir(), HOME: os.homedir()}).map(([name, value]) => ({name, value})),
    before(args) { if (PORTAL.test(args?.url || '')) return REFUSED; fs.mkdirSync(got, {recursive: true}); onUse() },
    // 내려받은 파일과 찍은 화면을 작업 폴더로 옮긴다. 놓은 원본은 지운다. 답에 든 실제 경로에는 윈도 계정 이름이 있어 바꾼다.
    async after(answer) {
      const open = (answer.result?.content || []).flatMap(part => [...String(part.text || '').matchAll(/^- (?:Page URL: |\d+: \(current\).*\]\()(\S+)/gm)])
      if (open.some(([, url]) => PORTAL.test(url))) return {error: {code: -32000, message: REFUSED}}
      const told = await (turn = turn.then(move).catch(error => { console.error(error); return [] }))
      if (told.length) answer.result?.content?.push({type: 'text', text: `놓은 파일: ${told.join(', ')}`})
      const plain = got.split(/[\\/]+/).map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\\\/]+'), near = path.relative(desk, got).split(/[\\/]+/).map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\\\/]+')
      for (const part of answer.result?.content || []) if (typeof part.text === 'string') part.text = part.text.replace(/^- \[Snapshot\]\(.*\.yml\)$/gm, '- browser_snapshot으로 본다').replace(new RegExp(`${plain}|${near}`, 'gi'), `${DRAFTS}/${TAKEN}`)
      return answer
    }}
}
module.exports = {browser, TAKEN}
