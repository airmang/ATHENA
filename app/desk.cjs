// 데스크톱 앱의 기본기. 설정, 쓰던 글, 트레이 상태, 절전 막기, 단축키, 작은 입력창을 맡는다.
const {app, BrowserWindow, dialog, globalShortcut, ipcMain, nativeImage, nativeTheme, powerSaveBlocker, screen, shell} = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const {pathToFileURL} = require('node:url')
const {WorkError} = require('./work.cjs')

const ZOOMS = [0.9, 1, 1.1, 1.25, 1.5]
const THEMES = ['inkgold', 'oxblood', 'clay', 'aubergine']
const MODES = ['light', 'dark', 'system']
const OVERLAY = {
  light: {
    inkgold: {color: '#fcfbf8', symbolColor: '#1c1b19'},
    oxblood: {color: '#fcfbfa', symbolColor: '#1d1719'},
    clay: {color: '#fcfaf6', symbolColor: '#1f1a17'},
    aubergine: {color: '#fcfbfd', symbolColor: '#1a171f'}
  },
  dark: {
    inkgold: {color: '#1a1917', symbolColor: '#f0ede6'},
    oxblood: {color: '#1c1518', symbolColor: '#f2eaec'},
    clay: {color: '#1d1815', symbolColor: '#f2ece6'},
    aubergine: {color: '#1a1720', symbolColor: '#eeeaf5'}
  }
}
const FONTS = ['hahmlet', 'maruburi', 'gowun', 'notoserif', 'songmyung', 'sans']
// close: 창을 닫을 때 'tray'(켜 둠)나 'quit'(끝냄). ''이면 아직 고르지 않았다
const KEYS = {summon: 'Control+Alt+A', quick: 'Control+Alt+Space'} // 다른 프로그램을 쓰다가 아테나를 부르는 단축키의 처음 값. 설정에서 바꾼다
const DEFAULTS = {close: '', awake: true, notify: true, zoom: 1, mode: 'light', theme: 'inkgold', font: 'hahmlet', summon: true, quick: true, keys: KEYS, share: true, told: false, confirm: false, agreed: [], unwarned: false} // share: 베타 동안 사용 기록 보내기, told: 그것을 한 번 알렸다, agreed: 자료를 보내도 된다고 동의한 AI(직접 넣은 주소는 그 주소)
const bool = v => typeof v === 'boolean'
// Ctrl, Alt, Shift 가운데 둘 이상과 글쇠 하나. 하나만 받으면 다른 프로그램의 흔한 단축키(Ctrl+C 따위)를 가로챈다.
const KEY = /^(?=(?:[A-Za-z]+\+){2})(?:Control\+)?(?:Alt\+)?(?:Shift\+)?(?:[A-Z0-9]|Space|F[1-9]|F1[01])$/ // F12는 윈도가 디버거용으로 잡아 둔다
const keys = v => Boolean(v) && Object.keys(KEYS).every(name => typeof v[name] === 'string' && KEY.test(v[name])) && new Set(Object.keys(KEYS).map(name => v[name])).size === Object.keys(KEYS).length
const VALID = {close: v => ['tray', 'quit'].includes(v), awake: bool, notify: bool, summon: bool, quick: bool, share: bool, told: bool, confirm: bool, unwarned: bool, zoom: v => ZOOMS.includes(v), mode: v => MODES.includes(v), theme: v => THEMES.includes(v), font: v => FONTS.includes(v), agreed: v => Array.isArray(v) && v.every(x => typeof x === 'string'), keys}
const quickPage = pathToFileURL(path.join(__dirname, 'quick.html')).href
const icon = path.join(__dirname, 'tray.png')

const prefs = {...DEFAULTS}
const bound = {} // 지금 윈도에 등록되어 있는 단축키
let resting = false // 설정에서 새 단축키를 받는 동안 걸어 둔 것을 잠시 푼다
let works, picked, open, login, tray, small, awake = null, busy = -1, soon, dot, held = false // held: 다른 PC로 옮기는 중이라 새 일을 받지 않는다
let fresh = '' // 새 판으로 바뀐 뒤 처음 켰으면 그 판 번호
let drafts = null, writing // drafts: 일마다 쓰다 만 글과 짚은 곳, 가림에 답한 말과 뺀 자료. 고른 파일은 앱이 켜져 있을 때만 둔다
const place = name => path.join(app.getPath('userData'), name)
const read = (name, none) => { try { return JSON.parse(fs.readFileSync(place(name), 'utf8')) } catch { return none } }
// 쓰다가 꺼져도 앞의 것이 남게 옆에 쓴 뒤 이름을 바꾼다.
const write = (name, value) => { try { fs.writeFileSync(place(name) + '.tmp', JSON.stringify(value)); fs.renameSync(place(name) + '.tmp', place(name)) } catch (error) { console.error(error) } }
const words = list => (Array.isArray(list) ? list : []).filter(w => typeof w === 'string').slice(0, 200)
// 붙여 넣어 앱이 만든 파일은 쓰던 글처럼 앱을 껐다 켜도 남긴다. 고른 파일은 앱이 켜져 있는 동안만 남는다.
const pasted = () => path.join(app.getPath('temp'), '아테나 붙여 넣은 그림'), made = file => path.dirname(file) === pasted()
const sweep = () => { const queued = works.list().flatMap(w => (w.queued || []).flatMap(q => q.files || [])), kept = [...commands.drafts().flatMap(([, d]) => d.files), ...queued]; queued.forEach(f => picked.add(f)); /* 줄에서 입력 칸으로 다시 꺼내 보낼 수 있게 한다 */ try { for (const name of fs.readdirSync(pasted())) if (!kept.includes(path.join(pasted(), name))) fs.rmSync(path.join(pasted(), name), {force: true}) } catch {} }
// redo: 고쳐서 다시 보낼 말의 때, aside: 고치기 전에 쓰던 글. stored: 파일에 적어 둔 것을 읽을 때는 앱이 만든 파일(pasted)만 남아 있다.
function draftsOf(list, stored = false) {
  if (!Array.isArray(list)) return []
  return list.filter(row => Array.isArray(row) && typeof row[1]?.text === 'string').map(([seat, d]) => [seat, {
    ...(typeof d.project === 'string' && d.project && {project: d.project}),
    text: d.text, spot: d.spot || null, files: stored ? [].concat(d.pasted || []).filter(f => typeof f === 'string' && made(f) && fs.existsSync(f)) : [].concat(d.files || []).filter(f => picked.has(f)),
    hide: words(d.hide), free: words(d.free), ignored: words(d.ignored), skip: words(d.skip), ...(typeof d.redo === 'string' && {redo: d.redo}), ...(typeof d.aside === 'string' && {aside: d.aside})
  }]).filter(([, d]) => d.text || d.aside || d.spot || d.files.length || d.hide.length || d.free.length || d.ignored.length || d.skip.length)
}
// 쓰던 글을 파일에 적는다. 창을 닫거나 앱을 끝낼 때는 기다리지 않고 바로 적는다.
function flush() {
  clearTimeout(writing); writing = null
  if (!drafts) return
  const list = drafts.map(([seat, {files, ...d}]) => [seat, {...d, pasted: files.filter(made)}])
  if (list.length) write('쓰던 글.json', list); else fs.rmSync(place('쓰던 글.json'), {force: true})
}
const window = () => BrowserWindow.getAllWindows().find(w => w !== small)
const isDark = () => prefs.mode === 'dark' || (prefs.mode === 'system' && Boolean(nativeTheme?.shouldUseDarkColors))
const overlay = () => {
  const palette = OVERLAY[isDark() ? 'dark' : 'light']
  return {...(palette[prefs.theme] || palette.inkgold), height: 47}
}

function syncTheme() {
  const tint = overlay()
  const win = window()
  if (win) {
    win.setBackgroundColor(tint.color)
    if (process.platform === 'win32') { try { win.setTitleBarOverlay(tint) } catch {} }
  }
  if (small && !small.isDestroyed()) small.setBackgroundColor(isDark() ? '#1a1917' : '#fcfbf8')
}

function apply() {
  // 껐거나 글쇠가 바뀐 것을 먼저 모두 푼 뒤에 건다. 다른 프로그램이 쓰고 있으면 걸리지 않고, 다음에 다시 걸어 본다.
  for (const name in KEYS) if (bound[name] && (resting || !prefs[name] || bound[name] !== prefs.keys[name])) { globalShortcut.unregister(bound[name]); delete bound[name] }
  for (const name in KEYS) if (!resting && prefs[name] && !bound[name] && globalShortcut.register(prefs.keys[name], name === 'summon' ? open : quick)) bound[name] = prefs.keys[name]
  if (nativeTheme) nativeTheme.themeSource = prefs.mode
  const win = window()
  win?.webContents.setZoomFactor(prefs.zoom)
  syncTheme()
  refresh()
}
function set(next) {
  for (const [name, value] of Object.entries(next)) if (Object.hasOwn(VALID, name) && VALID[name](value)) prefs[name] = value
  write('설정.json', prefs)
  apply()
}
// 일하는 동안 트레이 그림에 놋쇠색 점을 찍는다.
function dotted() {
  const image = nativeImage.createFromPath(icon).resize({width: 32, height: 32}), {width, height} = image.getSize(), data = image.toBitmap(), r = 7, cx = width - r - 1, cy = height - r - 1
  for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) data.set([0x2e, 0xa9, 0xd9, 0xff], (y * width + x) * 4) // BGRA
  return nativeImage.createFromBitmap(data, {width, height})
}
// 하는 일이 있는 동안 PC가 절전으로 들어가지 않게 하고, 트레이에 하는 일의 수를 보인다.
function refresh() {
  if (!works) return
  const n = works.running.size, need = prefs.awake && n > 0
  if (need && awake === null) awake = powerSaveBlocker.start('prevent-app-suspension')
  else if (!need && awake !== null) { powerSaveBlocker.stop(awake); awake = null }
  if (n === busy || !tray || tray.isDestroyed()) return
  busy = n
  bar()
  tray.setToolTip(n ? `아테나: 하는 일 ${n}개` : '아테나')
  tray.setImage(n ? dot ||= dotted() : icon)
}
// 작업 표시줄의 아테나 단추에도 일하는 중임을 보인다. 얼마나 남았는지는 알 수 없어 흐르는 막대로 둔다.
const bar = () => { for (const win of BrowserWindow.getAllWindows()) if (win !== small) win.setProgressBar(busy > 0 ? 2 : -1) }
const later = () => { soon ||= setTimeout(() => { soon = null; refresh() }, 200) } // 잇달아 오는 알림을 한 번으로 모은다

// 단축키로 뜨는 작은 입력창. 메인 대화에 말만 맡긴다. 다른 곳을 누르면 쓰던 글을 든 채 숨는다.
function quick() {
  // 마우스가 있는 모니터에 띄운다.
  const {workArea: a} = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()), width = 640, height = 176, x = Math.round(a.x + (a.width - width) / 2), y = Math.round(a.y + a.height * 0.22)
  if (small) { small.setPosition(x, y); small.show(); small.focus(); return }
  // thickFrame을 끄지 않으면 윈도에서 테두리 없는 고정 창이 정한 크기보다 작게 뜨고, 부를 때마다 더 줄어든다.
  small = new BrowserWindow({width, height, x, y, frame: false, thickFrame: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, show: false, backgroundColor: isDark() ? '#1a1917' : '#fcfbf8',
    webPreferences: {preload: path.join(__dirname, 'quick-preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true}})
  const box = small
  box.webContents.setWindowOpenHandler(() => ({action: 'deny'}))
  box.webContents.on('will-navigate', e => e.preventDefault())
  box.once('ready-to-show', () => box.show())
  box.on('blur', () => { if (!box.isDestroyed()) box.hide() })
  box.on('closed', () => { if (small === box) small = null })
  box.loadURL(quickPage)
}
const asks = {
  close: () => small.close(),
  rest: () => { if (!small.isVisible()) small.close() }, // 쓴 것 없이 숨었으면 닫는다. 그새 다시 불렀으면 둔다
  open: () => open(), // 작은 창은 초점을 잃고 숨는다. 쓰던 글은 남는다
  send: async text => {
    if (typeof text !== 'string' || !(text = text.trim())) return ''
    if (text.length > 20000) throw new WorkError('글이 너무 깁니다. 아테나를 열어 맡겨 주세요.')
    if (held) throw new WorkError('다른 PC로 옮기는 중입니다. 끝난 뒤에 맡겨 주세요.')
    if (!(await works.ais(false)).some(ai => ai.now && ai.state === 'on')) throw new WorkError('AI가 연결되어 있지 않습니다. 아테나를 열어 연결해 주세요.')
    works.quick(text)
    return prefs.notify ? '맡겼습니다. 끝나면 알려 드립니다.' : '맡겼습니다. 아테나를 열면 볼 수 있습니다.'
  }
}
ipcMain.handle('quick', async (event, name, text) => {
  if (!small || event.sender !== small.webContents || event.senderFrame?.url !== quickPage || !Object.hasOwn(asks, name)) return {error: '허용되지 않은 요청입니다.'}
  try { return {ok: await asks[name](text)} } catch (error) {
    if (!(error instanceof WorkError)) console.error(error)
    return {error: error instanceof WorkError ? error.message : '맡기지 못했습니다. 아테나를 열어 다시 해 주세요.'}
  }
})

// 화면이 부르는 명령
const commands = {
  prefs: () => ({...prefs, dark: isDark(), modes: MODES, zooms: ZOOMS, themes: THEMES, fonts: FONTS, keyOn: Object.fromEntries(Object.keys(KEYS).map(name => [name, Boolean(bound[name])])), version: app.getVersion(), home: app.getPath('userData'),
    // 로그인할 때 켜기. 스토어 앱은 윈도 설정에서 바꾸고, 개발 실행에서는 등록하지 않는다
    login: process.windowsStore ? 'store' : app.isPackaged ? app.getLoginItemSettings(login).launchItems.some(i => i.name === login.name && i.enabled) : null}),
  setPrefs: next => {
    if (bool(next.login) && app.isPackaged && !process.windowsStore) app.setLoginItemSettings({...login, openAtLogin: next.login})
    const {keys, ...rest} = next // 단축키 글쇠는 걸리는지 보고 바꾸는 setKey로만 바꾼다
    set(rest)
    return commands.prefs()
  },
  // 단축키의 글쇠를 바꾼다. 윈도에 걸리면 켜고 기억하고, 다른 프로그램이 쓰고 있어 걸리지 않으면 앞의 것으로 되돌린다.
  restKeys: ({rest}) => { resting = rest === true; apply() },
  setKey: ({name, key}) => {
    resting = false
    if (!Object.hasOwn(KEYS, name) || typeof key !== 'string' || !KEY.test(key)) throw new WorkError('Ctrl, Alt, Shift 가운데 둘 이상과 글자, 숫자, Space, F1~F11 가운데 하나를 함께 눌러 주세요.')
    if (Object.keys(KEYS).some(other => other !== name && prefs.keys[other] === key)) throw new WorkError('이미 다른 단축키로 쓰고 있습니다. 다른 것으로 골라 주세요.')
    const was = {keys: prefs.keys, [name]: prefs[name]}
    Object.assign(prefs, {keys: {...prefs.keys, [name]: key}, [name]: true}); apply()
    if (!bound[name]) { Object.assign(prefs, was); apply(); throw new WorkError('다른 프로그램이 이 단축키를 쓰고 있습니다. 다른 것으로 골라 주세요.') }
    write('설정.json', prefs)
    return commands.prefs()
  },
  // 이 판에서 바뀐 것(app/news.json)과, 새 판으로 바뀐 뒤 처음 켰는지. 알림은 한 번만 한다.
  news: () => { const told = fresh; fresh = ''; if (told) write('판.json', told); return {fresh: told, list: [].concat(require('./news.json')[app.getVersion()] || [])} },
  // 묶음에 든 공개 프로그램의 라이선스 글(설치 파일을 만들 때 app/notices.mjs가 적는다). 개발용 실행에는 없다.
  // Electron과 Chromium의 것은 설치한 폴더에 따로 있다. 스토어판은 그 폴더를 찾아 들어가기 어려워 여기서 연다. license는 아테나 자신의 라이선스(AGPL) 전문이다.
  notices: ({open} = {}) => {
    const files = {license: path.join(__dirname, '..', 'LICENSE.txt'), own: path.join(process.resourcesPath, 'runtime', 'NOTICES.txt'), electron: path.join(process.resourcesPath, '..', 'LICENSE.electron.txt'), chromium: path.join(process.resourcesPath, '..', 'LICENSES.chromium.html')}
    if (!open) return fs.existsSync(files.own)
    if (!Object.hasOwn(files, open)) throw new WorkError('없는 고지입니다.')
    return shell.openPath(files[open]).then(error => { if (error) throw new WorkError('고지를 열지 못했습니다.'); return true })
  },
  openHome: () => shell.openPath(app.getPath('userData')),
  windows: ({page}) => { if (['notifications', 'startupapps'].includes(page)) return shell.openExternal(`ms-settings:${page}`) },
  // 일마다 쓰다 만 글. 창을 닫거나 앱을 껐다 켜도 남는다. 고른 자료는 앱이 켜져 있는 동안만 남는다.
  drafts: () => {
    if (!drafts) { drafts = draftsOf(read('쓰던 글.json', []), true); for (const [, d] of drafts) d.files.forEach(f => picked.add(f)) }
    return drafts
  },
  keepDrafts: ({list}) => {
    drafts = draftsOf(list)
    writing ||= setTimeout(flush, 1000)
  }
}

module.exports = {
  prefs, commands, pasted, overlay,
  // 앱이 준비되면 한 번 부른다. open: 큰 창을 여는 함수, login: 로그인할 때 켜기 등록 값
  start(given) {
    ({works, picked, open, login, tray} = given)
    const kept = read('설정.json', {})
    for (const [name, value] of Object.entries(kept || {})) if (Object.hasOwn(VALID, name) && VALID[name](value)) prefs[name] = value
    // 앞에 켰던 판과 다르면 새 판으로 바뀐 것이다. 처음 깐 것은 알리지 않는다.
    const was = read('판.json', null), now = app.getVersion()
    if (typeof was !== 'string') write('판.json', now); else if (was !== now) fresh = now // 알린 뒤에 적는다. 창 없이 켜졌다 꺼지면 다음에 알린다
    for (const event of ['change', 'end', 'idle']) works.on(event, later)
    nativeTheme?.on('updated', () => { if (prefs.mode === 'system') { syncTheme(); window()?.webContents.send('prefs') } })
    sweep(); apply()
  },
  // 새로 연 큰 창에 글자 크기를 맞춘다. 단축키를 받다가 창이 닫혀도 다시 건다.
  dress(win) { bar(); win.webContents.on('did-finish-load', () => win.webContents.setZoomFactor(prefs.zoom)); if (process.platform === 'win32') { try { win.setTitleBarOverlay(overlay()) } catch {} } win.on('closed', () => { if (resting) { resting = false; apply() } }) },
  // 보기 메뉴의 크게, 작게, 원래 크기
  zoom(step) { set({zoom: step ? ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, ZOOMS.indexOf(prefs.zoom) + step))] : 1}); window()?.webContents.send('prefs') },
  // 트레이 메뉴 맨 위에 보일 것. 일의 이름에는 학생 이름이 있을 수 있어 수만 보인다.
  lines() { const n = works.running.size; return [{label: n ? `하는 일 ${n}개` : '하는 일 없음', enabled: false}, {label: '작은 입력창', click: quick}, {type: 'separator'}] },
  flush,
  // 모두 지우거나 다른 PC의 것으로 바꿀 때 쓰던 글을 버린다.
  forget() { clearTimeout(writing); writing = null; drafts = []; fs.rmSync(place('쓰던 글.json'), {force: true}) },
  // 다른 PC로 옮길 파일을 만드는 동안 작은 입력창이 새 일을 받지 않게 한다.
  hold(on) { held = on },
  // 창을 닫으면 끝낼지. 처음 닫을 때 한 번 묻고 고른 대로 기억한다.
  leaves(win) {
    if (!prefs.close) set({close: dialog.showMessageBoxSync(win, {type: 'question', message: '창을 닫아도 아테나를 켜 둘까요?', detail: '켜 두면 맡긴 일을 계속하고 끝나면 알려 드립니다. 작업 표시줄 오른쪽 끝의 아테나 아이콘을 누르면 다시 열립니다.\n\n설정의 일반에서 언제든 바꿀 수 있습니다.', buttons: ['켜 두기', '완전히 끝내기'], defaultId: 0, cancelId: 0, noLink: true}) === 1 ? 'quit' : 'tray'})
    return prefs.close === 'quit'
  }
}
