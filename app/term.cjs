// 대화 옆의 터미널. 교사가 직접 쓰는 셸 하나를 앱 화면 위에 따로 둔 창(WebContentsView)에 띄운다.
// AI의 도구와는 이어져 있지 않다. 여기에 적은 것과 나온 글은 AI에 가지 않는다.
// 앱 화면은 AI가 쓴 글과 문서를 그리는 곳이라, 셸에 글을 넣는 길은 그 화면에 주지 않고 이 창에만 둔다. 앱 화면은 놓일 자리만 알린다.
const {app, ipcMain, Menu, WebContentsView} = require('electron')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {pathToFileURL} = require('node:url')
const {WorkError} = require('./document.cjs')

const page = pathToFileURL(path.join(__dirname, 'term.html')).href
const PACKED = path.join(process.resourcesPath, 'runtime', 'term', 'node_modules', 'node-pty') // 묶은 앱에는 엔진 묶음(bundle.mjs)에 든다
const pty = () => require(fs.existsSync(PACKED) ? PACKED : path.join(__dirname, 'term', 'node_modules', 'node-pty'))
let host = () => null, folderOf = () => '', view = null, shell = null, size = {cols: 80, rows: 24}

const tell = (name, ...args) => { if (view && !view.webContents.isDestroyed()) view.webContents.send(name, ...args) }
function begin(id) {
  const win32 = process.platform === 'win32', folder = [folderOf(id), os.homedir()].find(at => at && fs.existsSync(at))
  const program = win32 ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') : process.env.SHELL || '/bin/bash'
  let mine
  try { mine = pty().spawn(program, win32 ? ['-NoLogo'] : [], {name: 'xterm-256color', ...size, cwd: folder, env: process.env}) } catch (error) { console.error(error); return tell('off', '이 PC에서는 터미널을 열지 못했습니다.') }
  shell = mine
  mine.onData(text => { if (shell === mine) tell('text', text) })
  mine.onExit(() => { if (shell === mine) { shell = null; tell('off', '터미널이 끝났습니다. "처음부터 다시"를 누르면 새로 엽니다.') } })
}
const end = () => { const old = shell; shell = null; try { old?.kill() } catch (error) { console.error(error) } } // 스스로 막 끝난 셸이면 할 것이 없다
const whole = n => Number.isInteger(n) && n > 0 && n < 1000
const asks = {
  write: text => { shell?.write(String(text)) },
  size: ({cols, rows}) => { if (!whole(cols) || !whole(rows)) return; size = {cols, rows}; try { shell?.resize(cols, rows) } catch (error) { console.error(error) } } // 셸이 끝나고 끝났다는 소식이 오기까지 1초쯤은 크기를 바꾸지 못한다
}
function open(id) {
  view = new WebContentsView({webPreferences: {preload: path.join(__dirname, 'term-preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true}})
  const {webContents} = view
  webContents.setWindowOpenHandler(() => ({action: 'deny'}))
  webContents.on('will-navigate', event => event.preventDefault())
  // Tab도 셸이 쓰므로 키보드로 빠져나올 길을 따로 둔다
  webContents.on('before-input-event', (event, key) => { if (key.type === 'keyDown' && key.key === 'F6') { event.preventDefault(); const win = host(); win?.webContents.focus(); win?.webContents.send('term-out') } })
  webContents.on('context-menu', (_, {selectionText}) => Menu.buildFromTemplate([{label: '복사', role: 'copy', enabled: Boolean(selectionText)}, {label: '붙여넣기', role: 'paste'}]).popup({window: host()}))
  webContents.once('did-finish-load', () => begin(id))
  webContents.loadURL(page)
}
module.exports = {
  // window: 앱의 큰 창, folder(일의 번호): 그 일에서 고른 작업 폴더. 없으면 사용자 폴더에서 연다
  start(window, folder) {
    host = window; folderOf = folder; app.on('will-quit', end)
    ipcMain.on('term', (event, name, ask) => { if (view && event.sender === view.webContents && event.senderFrame?.url === page && Object.hasOwn(asks, name)) asks[name](ask) })
  },
  // 자리를 처음 받을 때 연다. 자리가 없으면 감추고, 셸은 창을 닫아도 앱을 끝낼 때까지 그대로 둔다.
  seat({id, rect}) {
    const win = host(), z = win?.webContents.getZoomFactor(), on = Boolean(win && rect && Object.values(rect).every(Number.isFinite) && rect.width > 0 && rect.height > 0)
    if (!view) { if (!on) return; open(id) }
    if (on) {
      if (!win.contentView.children.includes(view)) win.contentView.addChildView(view)
      view.webContents.setZoomFactor(z)
      view.setBounds({x: Math.round(rect.x * z), y: Math.round(rect.y * z), width: Math.round(rect.width * z), height: Math.round(rect.height * z)})
    }
    view.setVisible(on)
  },
  focus() { view?.webContents.focus() },
  again(id) { if (!view) throw new WorkError('터미널을 먼저 열어 주세요.'); end(); tell('clear'); begin(id); view.webContents.focus() }
}
