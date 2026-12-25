// 옆 창. 큰 창에서 일을 이어 하는 동안 다른 일의 대화와 문서를 나란히 띄워 읽는다.
// 보내기, 고치기, 묻는 상자는 두지 않는다. 쓰던 글과 보내는 일은 큰 창 하나가 맡고 있어, 같은 화면을 두 번 띄우면 서로 덮어쓰거나 두 번 보낸다.
const path = require('node:path')
const {pathToFileURL} = require('node:url')
const {reason, WorkError} = require('./document.cjs')
const {more} = require('./peek.cjs')
const {isTool} = require('./results.cjs')

const page = pathToFileURL(path.join(__dirname, 'aside.html')).href
const LEAST = 380 // 옆 창의 가장 좁은 너비
let works, show, box = null, at = '' // at: 옆 창에 보이는 일
let before = null // 나란히 놓으려고 큰 창을 줄였으면 {win, was: 줄이기 전, put: 줄인 뒤}
let look = {zoom: 1, color: '#fcfbf8'} // 설정의 화면 모양(desk.cjs)

const window = () => box?.isDestroyed() ? null : box
const changed = () => window()?.webContents.send('changed')
const same = (a, b) => ['x', 'y', 'width', 'height'].every(side => a[side] === b[side])
// 줄이기 전의 큰 창 자리. 그 뒤에 교사가 옮겼으면 없다. 최대화하거나 내려 둔 것은 옮긴 것이 아니므로 보통 크기의 자리로 견준다.
const was = win => before?.win === win && !win.isDestroyed() && same(win.getNormalBounds(), before.put) ? {...before.was, max: before.was.max || win.isMaximized()} : null
function back() {
  if (window()) return // 내려 둔 사이에 옆 창을 다시 띄웠다
  const win = before?.win, old = win && was(win)
  if (old && win.isMinimized()) return win.once('restore', back) // 내려 둔 창은 다시 올릴 때 되돌린다
  before = null
  if (!old) return
  const {max, ...bounds} = old
  if (win.isMaximized()) win.unmaximize()
  win.setBounds(bounds); if (max) win.maximize()
}
// 큰 창이 있는 모니터에 나란히 놓는다. 다른 모니터는 학생이 보는 화면일 수 있어 쓰지 않는다. 자리가 모자라면 큰 창은 그대로 둔다.
function seat(win) {
  const {workArea: a} = require('electron').screen.getDisplayMatching(win.getBounds()), room = a.width - win.getMinimumSize()[0]
  const width = Math.max(LEAST, Math.min(room, Math.round(a.width * 0.4))), beside = room >= LEAST && !win.isFullScreen()
  if (beside) {
    const old = was(win) || {...win.getNormalBounds(), max: win.isMaximized()}
    if (win.isMaximized()) win.unmaximize()
    win.setBounds({x: a.x, y: a.y, width: a.width - width, height: a.height}); before = {win, was: old, put: win.getNormalBounds()}
  }
  return {x: a.x + a.width - width, y: a.y, width, height: a.height}
}
function open(id, win) {
  works.get(id); at = id
  if (window()) { if (box.isMinimized()) box.restore(); box.moveTop(); return changed() }
  const {BrowserWindow, Menu, shell} = require('electron')
  const mine = box = new BrowserWindow({...seat(win), minWidth: LEAST, minHeight: 400, title: '아테나 옆 창', show: false, backgroundColor: look.color, autoHideMenuBar: true,
    webPreferences: {preload: path.join(__dirname, 'aside-preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true}})
  mine.webContents.setWindowOpenHandler(({url}) => { if (/^https?:\/\//i.test(url)) shell.openExternal(url).catch(console.error); return {action: 'deny'} })
  mine.webContents.on('will-navigate', event => event.preventDefault())
  mine.webContents.on('context-menu', (_, {selectionText}) => { if (selectionText.trim()) Menu.buildFromTemplate([{label: '복사', role: 'copy'}]).popup({window: mine}) })
  mine.webContents.on('did-finish-load', () => { mine.webContents.setZoomFactor(look.zoom); mine.showInactive() }) // 쓰던 입력칸에서 초점을 빼앗지 않는다
  mine.webContents.on('render-process-gone', () => setImmediate(() => { if (!mine.isDestroyed()) mine.destroy() })) // 빈 창으로 남으면 다시 띄울 길이 없다
  mine.on('closed', () => { if (box === mine) { box = null; back() } })
  mine.loadURL(page)
}
const close = () => window()?.destroy()

const asks = {
  look: () => {
    const {title, project, state, status, messages, documents} = works.get(at)
    return {id: at, title, project, state, status, messages: messages.map(m => m.work ? {...m, title: works.works.get(m.work)?.title} : m), documents: documents.map(d => ({name: d.name, n: d.versions.at(-1).n, tool: isTool(d)})), look}
  },
  view: async ({name}) => { const seen = await works.view(at, name); return seen.tool ? {kind: 'none', why: '도구는 큰 창에서 열 수 있습니다.'} : seen.peek || {kind: 'page', html: seen.html} },
  more: ask => more(ask),
  open: () => show(at)
}

module.exports = {
  open, close, was, window,
  start(given) {
    ({works, show} = given)
    works.on('change', work => { if (work.id === at) changed() })
    require('electron').ipcMain.handle('aside', async (event, name, ask) => {
      if (!window() || event.sender !== box.webContents || event.senderFrame?.url !== page || !Object.hasOwn(asks, name)) return {error: '허용되지 않은 요청입니다.'}
      try { return {ok: await asks[name](ask || {})} } catch (error) {
        if (!(error instanceof WorkError)) console.error(error)
        return {error: reason(error, '열지 못했습니다. 큰 창에서 열어 주세요.')}
      }
    })
  },
  gone() { if (window() && !works.works.has(at)) close() }, // 보이던 일을 지웠다
  // 화면 모양을 바꾸면 함께 바꾼다
  dress(next) { look = next; window()?.setBackgroundColor(look.color); window()?.webContents.setZoomFactor(look.zoom); changed() }
}
