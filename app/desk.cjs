// 데스크톱 앱의 기본기. 설정, 쓰던 글, 트레이 상태, 절전 막기, 단축키, 작은 입력창을 맡는다.
const {app, BrowserWindow, clipboard, dialog, globalShortcut, ipcMain, nativeImage, Notification, nativeTheme, powerSaveBlocker, screen, shell} = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const {pathToFileURL} = require('node:url')
const {WorkError, keep, load, reason} = require('./document.cjs')
const {guarded, send} = require('./quick.cjs')
const aside = require('./aside.cjs')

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
const DEFAULTS = {close: '', awake: true, notify: true, zoom: 1, mode: 'light', theme: 'inkgold', font: 'hahmlet', summon: true, quick: true, keys: KEYS, share: true, told: false, confirm: false, agreed: [], unwarned: false, web: 'app', weblogin: false, paper: 'plain'} // share: 베타 동안 사용 기록 보내기, told: 그것을 한 번 알렸다, web: 브라우저를 앱 안에 띄울지('app') 엣지 창으로 띄울지('edge'), weblogin: 앱 안에서 연 사이트의 로그인을 이 PC에 남겨 모든 일이 함께 쓸지, agreed: 자료를 보내도 된다고 동의한 AI(직접 넣은 주소는 그 주소)
const bool = v => typeof v === 'boolean'
// Ctrl, Alt, Shift 가운데 둘 이상과 글쇠 하나. 하나만 받으면 다른 프로그램의 흔한 단축키(Ctrl+C 따위)를 가로챈다.
const KEY = /^(?=(?:[A-Za-z]+\+){2})(?:Control\+)?(?:Alt\+)?(?:Shift\+)?(?:[A-Z0-9]|Space|F[1-9]|F1[01])$/ // F12는 윈도가 디버거용으로 잡아 둔다
const keys = v => Boolean(v) && Object.keys(KEYS).every(name => typeof v[name] === 'string' && KEY.test(v[name])) && new Set(Object.keys(KEYS).map(name => v[name])).size === Object.keys(KEYS).length
const VALID = {close: v => ['tray', 'quit'].includes(v), awake: bool, notify: bool, summon: bool, quick: bool, share: bool, told: bool, confirm: bool, unwarned: bool, web: v => ['app', 'edge'].includes(v), paper: v => /^(plain|green|exam|[0-9a-f]{8})$/.test(v), weblogin: bool, zoom: v => ZOOMS.includes(v), mode: v => MODES.includes(v), theme: v => THEMES.includes(v), font: v => FONTS.includes(v), agreed: v => Array.isArray(v) && v.every(x => typeof x === 'string'), keys}
const quickPage = pathToFileURL(path.join(__dirname, 'quick.html')).href
const icon = path.join(__dirname, 'tray.png')

const prefs = {...DEFAULTS}
const bound = {} // 지금 윈도에 등록되어 있는 단축키
let resting = false // 설정에서 새 단축키를 받는 동안 걸어 둔 것을 잠시 푼다
let works, picked, bring, caution, open, login, tray, small, awake = null, busy = -1, told = null, soon, dot
let fresh = '' // 새 판으로 바뀐 뒤 처음 켰으면 그 판 번호
let lacking = false // 쓰던 글을 적지 못하고 있다. 한 번만 알린다
let drafts = null, writing // drafts: 일마다 쓰다 만 글과 짚은 곳, 가림에 답한 말과 뺀 자료, @로 고른 것. 고른 파일은 앱이 켜져 있을 때만 둔다
const place = name => path.join(app.getPath('userData'), name)
let torn = false // 쓰던 글이 깨져 옮겨 두었다. 무엇이 쓰던 그림인지 모르므로 이번에 켠 동안은 치우지 않는다
const read = (name, none) => { try { return JSON.parse(fs.readFileSync(place(name), 'utf8')) } catch { return none } }
const write = (name, value) => { try { keep(place(name), JSON.stringify(value)); return true } catch (error) { console.error(error); return false } }
const words = list => (Array.isArray(list) ? list : []).filter(w => typeof w === 'string').slice(0, 200)
// 붙여 넣어 앱이 만든 파일은 쓰던 글처럼 앱을 껐다 켜도 남긴다. 고른 파일은 앱이 켜져 있는 동안만 남는다.
const pasted = () => path.join(app.getPath('temp'), '아테나 붙여 넣은 그림'), made = file => path.dirname(file) === pasted()
// old: 이만큼(밀리초) 묵은 것만. 막 붙여 넣은 것은 아직 쓰던 글에 적히지 않았을 수 있다. 작은 입력창이 든 것(held)은 앱을 켜고 끌 때(old가 0)만 치운다.
const sweep = (old = 0) => { const queued = works.list().flatMap(w => (w.queued || []).flatMap(q => q.files || [])), kept = [...commands.drafts().flatMap(([, d]) => d.files), ...queued, ...(old && alive() ? held : [])]; queued.forEach(f => picked.add(f)); /* 줄에서 입력 칸으로 다시 꺼내 보낼 수 있게 한다 */ if (!torn) try { for (const name of fs.readdirSync(pasted())) if (!kept.some(f => f === path.join(pasted(), name) || f.startsWith(path.join(pasted(), name) + path.sep)) && Date.now() - fs.statSync(path.join(pasted(), name)).mtimeMs >= old) fs.rmSync(path.join(pasted(), name), {recursive: true, force: true}) } catch {} }
// base: 프로젝트 지침을 고쳐 쓰기 시작한 때의 지침, redo: 고쳐서 다시 보낼 말의 때, aside: 고치기 전에 쓰던 글. stored: 파일에 적어 둔 것을 읽을 때는 앱이 만든 파일(pasted)만 남아 있다.
function draftsOf(list, stored = false) {
  if (!Array.isArray(list)) return []
  return list.filter(row => Array.isArray(row) && typeof row[1]?.text === 'string').map(([seat, d]) => [seat, {
    ...(typeof d.project === 'string' && d.project && {project: d.project}), ...(typeof d.agent === 'string' && d.agent && {agent: d.agent}),
    ...(typeof d.plan === 'boolean' && {plan: d.plan}),
    ...(typeof d.base === 'string' && {base: d.base}), text: d.text, spot: d.spot || null, files: stored ? [].concat(d.pasted || []).filter(f => typeof f === 'string' && made(f) && fs.existsSync(f)) : [].concat(d.files || []).filter(f => picked.has(f)),
    letters: [].concat(d.letters || []).filter(f => typeof f === 'string'), // 글자만 보내기로 한 사진
    carry: [].concat(d.carry || []).filter(f => typeof f === 'string'), // 멈췄던 말에 넣어 함께 갈 사진
    hide: words(d.hide), free: words(d.free), ignored: words(d.ignored), skip: words(d.skip), folders: words(d.folders).filter(f => picked.has(f)), called: (Array.isArray(d.called) ? d.called : []).filter(c => typeof c?.call === 'string'), ...(typeof d.redo === 'string' && {redo: d.redo}), ...(typeof d.aside === 'string' && {aside: d.aside}), ...(d.lost === true && {lost: true}) // lost: 앱을 끄며 고른 파일이 빠졌다. 그 글을 다시 열 때 한 번 알린다
  }]).filter(([, d]) => d.text || d.lost || d.aside || d.spot || d.files.length || d.hide.length || d.free.length || d.ignored.length || d.skip.length || d.folders.length)
}
// 일이 받은 말을 쓰던 글에서 뺀다. 보내는 사이에 더 쓴 글과 자료, 고치기 전에 쓰던 글은 남긴다.
function unsent(list, seat, {text, files = []}) {
  return list.flatMap(([at, d]) => {
    if (at !== seat || !d.text.trim().startsWith(text)) return [[at, d]]
    const {redo, aside, ...kept} = d, rest = [d.text.trim().slice(text.length).trim(), aside].filter(Boolean).join('\n'), left = d.files.filter(f => !files.includes(f))
    return rest || left.length ? [[at, {...kept, text: rest, files: left, spot: null, free: [], ignored: []}]] : []
  })
}
// 쓰던 글을 파일에 적는다. 창을 닫거나 앱을 끝낼 때는 기다리지 않고 바로 적는다.
function flush() {
  clearTimeout(writing); writing = null
  if (!drafts) return
  const list = drafts.map(([seat, {files, ...d}]) => [seat, {...d, pasted: files.filter(made), ...(files.some(f => !made(f)) && {lost: true})}])
  if (list.length) { const was = lacking; lacking = !write('쓰던 글.json', list); if (lacking && !was) window()?.webContents.send('notice', '쓰시던 글을 이 PC에 적어 두지 못했습니다. 지금 앱을 끄면 없어지니, 저장 공간을 비우거나 글을 복사해 두세요.') } else fs.rmSync(place('쓰던 글.json'), {force: true})
}
const alive = () => small?.isDestroyed() ? null : small // 작은 입력창. 창이 없어지고 'closed' 소식이 오기 전에 만지면 던지므로 여기서 얻어 쓴다
const window = () => BrowserWindow.getAllWindows().find(w => w !== small && w !== aside.window())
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
  aside.dress({zoom: prefs.zoom, dark: isDark(), theme: prefs.theme, font: prefs.font, color: tint.color})
  alive()?.setBackgroundColor(isDark() ? '#1a1917' : '#fcfbf8')
}

function apply() {
  // 껐거나 글쇠가 바뀐 것을 먼저 모두 푼 뒤에 건다. 다른 프로그램이 쓰고 있으면 걸리지 않고, 다음에 다시 걸어 본다.
  for (const name in KEYS) if (bound[name] && (resting || !prefs[name] || bound[name] !== prefs.keys[name])) { globalShortcut.unregister(bound[name]); delete bound[name] }
  for (const name in KEYS) if (!resting && prefs[name] && !bound[name] && globalShortcut.register(prefs.keys[name], name === 'summon' ? open : quick)) bound[name] = prefs.keys[name]
  if (nativeTheme) nativeTheme.themeSource = prefs.mode
  const win = window()
  win?.webContents.setZoomFactor(prefs.zoom); alive()?.webContents.setZoomFactor(prefs.zoom)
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
// 트레이에 보일 하는 일의 수. 선생님의 허락을 기다리는 일이 있으면 함께 알린다.
const doing = () => { const n = works.running.size, held = [...works.permits.values()].filter(list => list.length).length; return n ? `하는 일 ${n}개${held ? ` · 허락을 기다리는 일 ${held}개` : ''}` : '' }
// 하는 일이 있는 동안 PC가 절전으로 들어가지 않게 하고, 트레이에 하는 일의 수를 보인다.
function refresh() {
  if (!works) return
  const n = works.running.size, need = prefs.awake && n > 0
  if (need && awake === null) awake = powerSaveBlocker.start('prevent-app-suspension')
  else if (!need && awake !== null) { powerSaveBlocker.stop(awake); awake = null }
  if (doing() === told || !tray || tray.isDestroyed()) return
  busy = n; told = doing()
  bar()
  tray.setToolTip(told ? `아테나: ${told}` : '아테나')
  tray.setImage(n ? dot ||= dotted() : icon)
}
// 작업 표시줄의 아테나 단추에도 일하는 중임을 보인다. 얼마나 남았는지는 알 수 없어 흐르는 막대로 둔다.
const bar = () => { for (const win of BrowserWindow.getAllWindows()) if (win !== small) win.setProgressBar(busy > 0 ? 2 : -1) }
const later = () => { soon ||= setTimeout(() => { soon = null; refresh() }, 200) } // 잇달아 오는 알림을 한 번으로 모은다

// 단축키로 뜨는 작은 입력창. 메인 대화나 새 일에 말과 자료를 맡긴다. 다른 곳을 누르면 그 창 뒤로 가고, 잠시 뒤 쓰던 것을 든 채 숨는다.
const LINGER = 20000 // 탐색기를 눌러 파일을 끌어 올 동안은 숨지 않는다(밀리초)
let away, choosing = false, sending = false // choosing: 파일 고르기 창이 떠 있다, sending: 맡긴 것을 살피고 보내는 중
let held = [] // 이번 작은 입력창에 넣은 자료
let late = [] // 열어 보고서야 가리지 못하는 것으로 드러나, 창에 보이려고 돌려놓은 파일
let copied = '', offered = '' // copied: 창에 "복사한 글 넣기"로 보인 글, offered: 앞서 보였던 글. 새로 복사한 것만 권한다. 둘 다 적어 두지 않는다
function quick() {
  // 마우스가 있는 모니터에 띄운다.
  const {workArea: a} = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()), width = Math.round(640 * prefs.zoom), height = Math.round(208 * prefs.zoom), x = Math.round(a.x + (a.width - width) / 2), y = Math.round(a.y + a.height * 0.22)
  if (alive()) { small.setBounds({...small.getBounds(), x, y, width}); small.show(); small.focus(); return }
  // thickFrame을 끄지 않으면 윈도에서 테두리 없는 고정 창이 정한 크기보다 작게 뜨고, 부를 때마다 더 줄어든다.
  // 맨 위에 붙여 두지 않는다. 다른 창을 누르면 그 창이 앞에 온다.
  held = []; small = new BrowserWindow({width, height, x, y, frame: false, thickFrame: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, show: false, backgroundColor: isDark() ? '#1a1917' : '#fcfbf8',
    webPreferences: {preload: path.join(__dirname, 'quick-preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true}})
  const box = small
  box.webContents.setWindowOpenHandler(() => ({action: 'deny'}))
  box.webContents.on('will-navigate', e => e.preventDefault())
  box.webContents.on('did-finish-load', () => box.webContents.setZoomFactor(prefs.zoom))
  box.on('focus', () => clearTimeout(away))
  box.on('blur', () => { clearTimeout(away); if (!choosing) away = setTimeout(() => { if (!box.isDestroyed()) box.hide() }, LINGER) })
  // 보내는 동안 닫으면(Alt+F4) 받지 못했을 때 쓴 것이 없어진다. 닫지 않고 숨기기만 한다.
  box.on('close', event => { if (sending && !works.closing) { event.preventDefault(); box.hide() } })
  box.on('closed', () => { clearTimeout(away); offered = copied || offered; copied = ''; if (small === box) small = null })
  box.loadURL(quickPage)
}
// 작은 창에 보일 자료. 그림은 이름만으로 무엇인지 알기 어려워 작게 함께 보인다.
// 큰 사진을 앱이 직접 펴면 그동안 모든 창이 멈추므로 윈도가 만드는 작은 그림을 쓴다.
// what: 가리지 못한 채 가는 까닭('사진', '형식'). 큰 창의 plainFiles와 같다
const shown = async ({files, why = '', raw = []}) => ({why, files: await Promise.all(files.map(async file => {
  const image = /\.(png|jpe?g|gif|bmp)$/i.test(file) && (process.platform === 'linux' ? nativeImage.createFromPath(file) : await nativeImage.createThumbnailFromPath(file, {width: 144, height: 56}).catch(() => null)) // 리눅스(개발)에는 그 기능이 없다
  return {file, name: path.basename(file), what: raw.find(r => r.file === file)?.what, ...(image && !image.isEmpty() && {look: image.resize({height: 56}).toDataURL()})}
}))})
const clip = () => clipboard.readText().then(text => text.trim(), () => '') // 다른 프로그램이 클립보드를 쥐고 있으면 빈 것으로 본다
const taken = async ({to}, files) => { const out = await bring.sift({files: await files, protect: guarded(works, to)}); held.push(...out.files); return shown(out) }
const asks = {
  close: ({keep}) => keep ? small.hide() : small.close(), // keep: 쓰던 글이나 자료가 있다. 지우지 않고 숨기기만 한다
  rest: () => { if (alive() && !small.isVisible()) small.close() }, // 쓴 것 없이 숨었으면 닫는다. 그새 다시 불렀으면 둔다
  open: () => { small.hide(); open() }, // 쓰던 것은 남는다
  // 창은 처음 크기를 알려 올 때 보인다. 첫 그림(ready-to-show)을 기다리면 그림이 늦는 PC에서는 창이 뜨지 않는다.
  fit: ({height, first}) => {
    const {x, y, width} = small.getBounds()
    if (Number.isFinite(height)) small.setBounds({x, y, width, height: Math.round(Math.min(560, Math.max(120, height)) * prefs.zoom)})
    if (first) { small.show(); small.focus() }
  },
  // 창이 앞에 올 때마다 묻는다. 보낼 곳마다 가려서 가는지와, 새로 복사한 글의 길이. 수업 화면에 비밀번호나 이름이 뜨지 않게 글은 보내지 않는다
  look: async () => {
    works.dawn()
    const text = await clip(); copied = text && text !== offered ? text : ''
    return {theme: prefs.theme, main: guarded(works, 'main'), new: guarded(works, 'new'), leaky: works.hermes.runningPlugins().length > 0, copied: copied.length, late: late.splice(0)}
  },
  copied: async ask => { const text = offered = ask.skip ? await clip() : copied; copied = ''; return ask.skip ? null : text.length > 3000 ? taken(ask, bring.pasteText({text})) : {text} }, // 긴 글은 큰 창에 붙여 넣을 때처럼 자료로 넣는다
  long: async ask => taken(ask, bring.pasteText({text: String(ask.text)})),
  drop: async ask => { small.focus(); return taken(ask, bring.drop({files: [].concat(ask.files || [])})) },
  paste: async ask => taken(ask, bring.paste()),
  again: async ask => taken(ask, [].concat(ask.files || [])), // 가려서 보내는 곳으로 바꿨다. 압축 파일을 풀고 가리지 못하는 자료를 찾는다
  caution: async ({what}) => { choosing = true; try { await caution(what, small) } finally { choosing = false } },
  pick: async ask => {
    choosing = true
    try {
      const {filePaths} = await dialog.showOpenDialog(small, {title: '자료 고르기', properties: ['openFile', 'multiSelections']})
      filePaths.forEach(f => picked.add(f)); return await taken(ask, filePaths)
    } finally { choosing = false; alive()?.focus() }
  },
  // 맡길 수 있으면 창부터 숨기고, 다 보낸 뒤에 닫는다. 받지 못하면 쓴 것을 든 창이 그대로 있어 다시 부르면 보인다.
  send: async ({text, files, to, protect, letters, plain}) => {
    if (typeof text !== 'string' || !(text = text.trim())) throw new WorkError('무엇을 할지 한 줄 적어 주세요.')
    files = [].concat(files || [])
    if (text.length > 20000) throw new WorkError('글이 너무 깁니다. 아테나를 열어 맡겨 주세요.')
    if (!files.every(f => picked.has(f))) throw new WorkError('고른 파일만 넣을 수 있습니다.')
    if (works.moving) throw new WorkError('다른 PC로 옮기는 중입니다. 끝난 뒤에 맡겨 주세요.')
    if (sending) throw new WorkError('앞의 말을 보내는 중입니다.')
    sending = true
    const box = small, going = (async () => {
      if (!(await works.ais(false)).some(ai => ai.now && ai.state === 'on')) throw new WorkError('AI가 연결되어 있지 않습니다. 아테나를 열어 연결해 주세요.')
      await send(works, {text, files, to, protect, letters: [].concat(letters || []), plain: [].concat(plain || [])}).catch(error => { late = error.late || []; throw error })
    })().finally(() => { sending = false })
    // 바로 받지 못하는 것(일하는 중, 넣지 못하는 파일)은 창을 숨기기 전에 알린다.
    if (await Promise.race([going.then(() => false, () => true), new Promise(done => setTimeout(done, 50))])) return going
    box.hide()
    try { await going } catch (error) { undelivered(box); throw error }
    if (!box.isDestroyed()) box.destroy()
  }
}
// 숨은 뒤에 보내지 못했다. 수업 화면에 쓴 글이 저절로 뜨지 않게 창 대신 알림으로 알린다. 보낸 줄 알고 지나치지 않게 "끝나면 알림"을 꺼 두었어도 알린다.
function undelivered(box) {
  clearTimeout(away)
  if (box.isDestroyed() || box.isVisible()) return
  if (!Notification.isSupported()) return box.showInactive()
  const note = new Notification({title: '보내지 못했습니다', body: '쓰신 글과 자료는 작은 입력창에 남아 있습니다.'})
  note.on('click', quick); note.show()
}
ipcMain.handle('quick', async (event, name, ask) => {
  if (!alive() || event.sender !== small.webContents || event.senderFrame?.url !== quickPage || !Object.hasOwn(asks, name)) return {error: '허용되지 않은 요청입니다.'}
  try { return {ok: await asks[name](ask || {})} } catch (error) {
    if (!(error instanceof WorkError)) console.error(error)
    return {error: reason(error, '맡기지 못했습니다. 아테나를 열어 다시 해 주세요.')}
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
    if (key === 'Control+Shift+V' || Object.keys(KEYS).some(other => other !== name && prefs.keys[other] === key)) throw new WorkError('이미 다른 단축키로 쓰고 있습니다. 다른 것으로 골라 주세요.') // Ctrl+Shift+V는 앱 안의 "그대로 붙여 넣기"다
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
    if (!drafts) { drafts = draftsOf(load(place('쓰던 글.json'), [], () => { torn = true; works.spoiled.push('쓰던 글') }), true); for (const [, d] of drafts) d.files.forEach(f => picked.add(f)) }
    return drafts
  },
  keepDrafts: ({list}) => {
    drafts = draftsOf(list)
    writing ||= setTimeout(flush, 1000)
  }
}

module.exports = {
  prefs, commands, pasted, overlay, sweep,
  // 앱이 준비되면 한 번 부른다. open: 큰 창을 여는 함수, bring: 자료를 넣는 명령, caution: 가리지 못하는 자료의 경고 창(main.cjs), login: 로그인할 때 켜기 등록 값
  start(given) {
    ({works, picked, bring, caution, open, login, tray} = given)
    const kept = load(place('설정.json'), {}, () => { // 껐던 것이 되살아나지 않게 사용 기록은 끄고, 켜져 있다는 안내도 하지 않는다
      works.spoiled.push('화면과 알림 설정'); Object.assign(prefs, {share: false, told: true}); write('설정.json', prefs)
    })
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
  lines() { return [{label: doing() || '하는 일 없음', enabled: false}, {label: '작은 입력창', click: quick}, {type: 'separator'}] },
  flush,
  // 보낸 말은 화면이 쓰던 글에서 빼지만, 일이 받기 전에 창을 닫으면 뺄 화면이 없다. 다시 열 때 보낸 말과 자료가 새 일에 남아 있지 않게 여기서도 뺀다.
  sent(seat, said) { drafts = unsent(commands.drafts(), seat, said); flush() },
  // 모두 지우거나 다른 PC의 것으로 바꿀 때 쓰던 글을 버린다.
  forget() { clearTimeout(writing); writing = null; drafts = []; fs.rmSync(place('쓰던 글.json'), {force: true}) },
  sending: () => sending, // 작은 입력창에서 맡긴 것을 아직 보내는 중인지
  // 창을 닫으면 끝낼지. 처음 닫을 때 한 번 묻고 고른 대로 기억한다.
  leaves(win) {
    if (!prefs.close) set({close: dialog.showMessageBoxSync(win, {type: 'question', message: '창을 닫아도 아테나를 켜 둘까요?', detail: '켜 두면 맡긴 일을 계속하고 끝나면 알려 드립니다. 작업 표시줄 오른쪽 끝의 아테나 아이콘을 누르면 다시 열립니다.\n\n설정의 일반에서 언제든 바꿀 수 있습니다.', buttons: ['켜 두기', '끝내기'], defaultId: 0, cancelId: 0, noLink: true}) === 1 ? 'quit' : 'tray'})
    return prefs.close === 'quit'
  }
}
