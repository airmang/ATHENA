// 파일 화면의 뒤쪽. 교사가 고른 폴더 안의 실제 자리만 다룬다. 화면이 넘긴 경로는 믿지 않고 부를 때마다 링크를 풀어 다시 본다.
// 여기서 읽은 이름과 내용은 화면에만 간다. AI에게는 교사가 일에 넣은 파일만, 넣는 길(main.cjs picked)을 거쳐 간다.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {createHash} = require('node:crypto')
const {WorkError, keep, load, document, VERSIONS} = require('./document.cjs')
const {isTool, MASKED} = require('./results.cjs'), {peek} = require('./peek.cjs')

const KINDS = {한글: 'hwp hwpx', 워드: 'doc docx', 엑셀: 'xls xlsx xlsm', 발표: 'ppt pptx', PDF: 'pdf', 표: 'csv', 글: 'txt md json log srt vtt tsv', 그림: 'png jpg jpeg gif webp bmp tif tiff heic', 압축: 'zip 7z rar alz egg', 영상: 'mp4 webm mov avi mkv wmv', 소리: 'mp3 wav m4a'}
const KIND = new Map(Object.entries(KINDS).flatMap(([kind, list]) => list.split(' ').map(ext => ['.' + ext, kind])))
const kindOf = name => KIND.get(path.extname(name).toLowerCase()) || ''
const PICTURE = {png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp'}
const HIDDEN = /^(\.|~\$|\$)|^(desktop\.ini|thumbs\.db|appdata|ntuser\..*)$/i // 점으로 시작하는 것, 오피스가 열어 둔 표시, 윈도가 숨겨 두는 것
const OUT = '고른 폴더 안에 있는 파일만 열 수 있습니다. 옮기거나 지운 파일일 수도 있습니다.', MADE = 'made:'
const RECEIVED = new Set(['한글', '워드', '엑셀', '발표', 'PDF', '압축']), DAYS = 3 * 864e5 // 새로 받은 파일로 보는 종류와 기간
const BIG = 60_000_000, LETTERS = 300_000

// file이 root이거나 그 안인지. 다른 드라이브와 네트워크 자리는 relative가 절대 경로로 답한다.
function within(root, file, p = path) { const rel = p.relative(root, file); return rel !== '..' && !rel.startsWith('..' + p.sep) && !p.isAbsolute(rel) }
const plain = text => String(text).normalize('NFC').toLowerCase() // 맥이나 웹에서 받은 파일은 이름이 풀어 쓴 한글이기도 하다
const soon = (job, ms, none) => { let timer; return Promise.race([job, new Promise(done => { timer = setTimeout(done, ms, none) })]).finally(() => clearTimeout(timer)) }
const named = name => { const text = String(name ?? '').trim(); if (!text || text.length > 200 || /[\\/:*?"<>|\x00-\x1f]|^\.+$|[. ]$|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(text)) throw new WorkError('쓸 수 없는 이름입니다. \\ / : * ? " < > | 를 빼고 짧게 적어 주세요.'); return text }

class Files {
  #looks = new Map() // 그려 둔 미리보기 몇 개
  #places = new Map() // 고른 폴더의 실제 자리. 부를 때마다 다시 풀면 끊긴 폴더 하나가 다른 폴더까지 세운다
  #turn = 0; #run = null; #hunt = 0
  #watching = new Map(); #hashes = new Map()
  // home: 앱 자료 폴더. secret: 보이지 않을 자리(앱 자료, 엔진). made: 아테나가 만든 문서 {id, title, name, path, file}. ours: 그 문서 판들의 {해시: 크기}
  constructor({home, secret = () => [home], made = () => [], ours = () => new Map(), document: engine = document}) {
    Object.assign(this, {file: path.join(home, '파일.json'), secret, made, ours, engine})
    this.kept = load(this.file, {}) || {}
    this.kept.roots = [].concat(this.kept.roots || []).filter(r => typeof r === 'string')
  }
  get roots() { return this.kept.roots }
  save() { keep(this.file, JSON.stringify(this.kept)) }
  add(folder) {
    if (this.#secrets().some(s => within(s, fs.realpathSync.native(folder)))) throw new WorkError('아테나가 쓰는 폴더는 고를 수 없습니다. 다른 폴더를 골라 주세요.')
    if (!this.roots.some(r => !path.relative(r, folder))) { this.roots.push(folder); this.save(); if (this.tell) this.watch() }
  }
  drop(folder) { this.kept.roots = this.roots.filter(r => r !== folder); this.save(); if (this.tell) this.watch() }
  #secrets() { return this.secret().map(s => { try { return fs.realpathSync.native(s) } catch { return path.resolve(s) } }) }
  async #place(root) { if (!this.#places.has(root)) await this.reach(root, 0); return this.#places.get(root) }
  // 고른 폴더가 지금 닿는지 다시 본다. ms가 지나면 끊긴 것으로 보고 기다리지 않는다.
  reach(root, ms = 1500) {
    const job = fs.promises.realpath(root).then(real => { this.#places.set(root, real); return real }, () => { this.#places.delete(root); return null })
    return ms ? soon(job, ms, null) : job
  }
  // 고른 폴더 안의 실제 자리. 아니면 던진다.
  async real(file) {
    if (typeof file !== 'string') throw new WorkError(OUT)
    if (file.startsWith(MADE)) { const doc = this.made().find(d => d.path === file); if (!doc) throw new WorkError('지운 문서입니다. 새로 고쳐 주세요.'); return doc.file }
    if (!path.isAbsolute(file)) throw new WorkError(OUT)
    const real = await fs.promises.realpath(file).catch(() => null)
    const roots = real && await Promise.all(this.roots.filter(r => within(r, file)).map(r => this.#place(r)))
    if (!real || !roots.some(r => r && within(r, real)) || this.#secrets().some(s => within(s, real))) throw new WorkError(OUT)
    return real
  }
  // 이름을 바꾸거나 휴지통으로 보낼 자리. 링크는 가리키는 것이 아니라 링크를 다루고, 앱의 자리를 품은 폴더는 건드리지 않는다.
  async movable(file) {
    // 화면이 넘긴 이름은 짧은 이름처럼 진짜와 다를 수 있어 실제 자리로도 견준다
    const real = await this.real(file), at = path.join(await this.real(path.dirname(file)).catch(() => { throw new WorkError('고른 폴더 자체는 여기서 바꾸거나 지울 수 없습니다.') }), path.basename(file))
    if (this.roots.some(r => !path.relative(this.#places.get(r) || r, real))) throw new WorkError('고른 폴더 자체는 여기서 바꾸거나 지울 수 없습니다.')
    if (this.#secrets().some(s => within(at, s) || within(real, s))) throw new WorkError('아테나가 쓰는 자료가 들어 있는 폴더라 바꾸거나 지울 수 없습니다.')
    return at
  }
  async #read(folder, hidden) {
    const real = await this.real(folder), secrets = this.#secrets()
    const found = await fs.promises.readdir(real, {withFileTypes: true}).catch(error => { console.error(error); throw new WorkError('이 폴더를 열지 못했습니다. 권한이 없거나 연결이 끊긴 폴더일 수 있습니다.') })
    return (await Promise.all(found.map(async entry => {
      if (!hidden && HIDDEN.test(entry.name) || secrets.some(s => within(s, path.join(real, entry.name)))) return null
      const file = path.join(folder, entry.name)
      if (!entry.isSymbolicLink()) return entry.isDirectory() || entry.isFile() ? {name: entry.name, path: file, dir: entry.isDirectory()} : null
      const to = await this.real(file).then(r => fs.promises.stat(r)).catch(() => null) // 밖으로 이어진 링크는 보이지 않는다
      return to && {name: entry.name, path: file, dir: to.isDirectory(), link: true}
    }))).filter(Boolean)
  }
  async #dated(list) {
    return (await Promise.all(list.map(async f => {
      const s = await fs.promises.stat(f.path).catch(() => null) // 그사이 지운 파일
      return s && {...f, kind: f.dir ? '폴더' : kindOf(f.name), size: f.dir ? 0 : s.size, at: s.mtimeMs}
    }))).filter(Boolean)
  }
  #madeList() { return this.#dated(this.made().map(d => ({name: d.name, path: d.file, dir: false, was: d}))).then(list => list.map(({was, ...f}) => ({...f, path: was.path, made: {id: was.id, name: was.name, saved: was.saved}, where: was.title}))) }
  async list(folder, hidden = false) { return folder === MADE ? this.#madeList() : this.#dated(await this.#read(folder, hidden)) }
  // 얕은 곳부터 훑는다. 본 수(seen)나 시간이 다 되면 멈추고 true를 돌려준다. on이 false를 돌려주어도 멈춘다.
  async #walk(root, {hidden = false, deep = 12, seen = 60_000, ms = 6000}, on) {
    const until = Date.now() + ms, queue = [[root, 0]]
    for (let n = 0; n < queue.length; n++) {
      const [folder, depth] = queue[n]
      for (const f of await this.#read(folder, hidden).catch(error => { if (!n) throw error; return [] })) {
        if (on(f) === false || --seen <= 0) return true
        if (f.dir && !f.link) { if (depth < deep) queue.push([f.path, depth + 1]) }
      }
      if (Date.now() > until) return n + 1 < queue.length
    }
    return false
  }
  // 이름에 낱말이 모두 든 것. folder가 없으면 고른 폴더와 만든 문서를 모두 찾는다. 새로 찾으면 앞의 찾기는 그만둔다.
  async find(folder, text, {hits = 500, ...limit} = {}) {
    const turn = ++this.#hunt, want = plain(text).split(/\s+/).filter(Boolean), fits = f => want.every(word => plain(f.name).includes(word)), list = new Map()
    let more = false
    if (!folder || folder === MADE) for (const f of await this.#madeList()) if (fits(f)) list.set(f.path, f)
    for (const root of folder ? folder === MADE ? [] : [folder] : this.roots) {
      const found = []
      if (!folder && !await this.reach(root)) { more = true; continue }
      more = await this.#walk(root, limit, f => { if (fits(f) && found.length + list.size < hits) found.push(f); else if (fits(f)) return false; return turn === this.#hunt }).catch(error => { if (folder) throw error; return true }) || more
      for (const f of await this.#dated(found)) list.set(f.path, {...f, where: path.relative(folder || path.dirname(root), path.dirname(f.path))})
    }
    return {list: [...list.values()], more}
  }
  // 고른 폴더에 사흘 안에 새로 생긴 문서. 아직 일에 넣지 않았고 보지 않기로 하지 않은 것만 새것부터 준다. more: 더 있을 수 있는지, none: 고른 폴더가 없는지
  // 브라우저가 받는 중인 파일은 확장자(.crdownload, .part)로 빠지고, 그 옆에 먼저 만들어 두는 빈 파일은 크기로 뺀다.
  async fresh({now = Date.now(), most = 6} = {}) {
    const found = new Map(), passed = this.kept.passed || {}
    for (const root of this.roots) {
      if (!await this.reach(root)) continue // 끊긴 폴더는 건너뛴다
      const list = []; await this.#walk(root, {deep: 3, seen: 20_000, ms: 3000}, f => { if (!f.dir && RECEIVED.has(kindOf(f.name))) list.push(f) }).catch(() => {})
      for (const f of await Promise.all(list.map(async f => ({...f, ...await this.#born(f.path)})))) if (f.size && now - f.born < DAYS && !Object.hasOwn(passed, f.key)) found.set(f.key, f)
    }
    const list = [], all = [...found.values()].sort((a, b) => b.born - a.born), ours = this.ours(), sizes = new Set(ours.values())
    let more = false
    for (const f of all) {
      if (list.length === most) { more = true; break }
      // 크기가 같은 것만 읽는다. 온라인에만 있는 파일을 보이기만 하려고 모두 내려받지 않는다. 잠겨서 못 읽은 것은 다음에 다시 본다
      const key = `${f.key}|${f.size}|${f.edited}`
      if (sizes.has(f.size) && !this.#hashes.has(key)) await fs.promises.readFile(f.path).then(data => this.#hashes.set(key, createHash('sha256').update(data).digest('hex')), () => {})
      if (!ours.has(this.#hashes.get(key))) list.push({name: f.name, path: f.path, kind: kindOf(f.name), at: f.born}) // "다른 곳에 저장"이나 사본 폴더로 나간 아테나의 문서는 받은 것이 아니다
    }
    return {list, more, none: !this.roots.length}
  }
  // 이름과 생긴 때로 알아본다. 다른 폴더로 옮기거나 내용을 고쳐도 같은 파일이다.
  #born(file) { return fs.promises.stat(file).then(s => { const born = Math.round(s.birthtimeMs || s.mtimeMs); return {born, edited: s.mtimeMs, size: s.size, key: `${path.basename(file)}|${born}`} }, () => ({size: 0})) }
  // 일에 넣었거나 보지 않기로 한 파일은 새로 받은 파일에서 뺀다. 사흘이 지난 것은 잊는다.
  async pass(list) {
    const keys = []; for (const file of list) if (await this.real(file).catch(() => null)) { const {key, born} = await this.#born(file); if (key && Date.now() - born < DAYS) keys.push([key, born]) }
    if (!keys.length) return
    this.kept.passed = Object.fromEntries([...Object.entries(this.kept.passed || {}).filter(([, born]) => Date.now() - born < DAYS), ...keys]); this.save()
  }
  // 고른 폴더에 무언가 생기거나 바뀌면 알린다. 뽑는 USB나 끊기는 네트워크 폴더를 붙잡지 않게 앱과 같은 드라이브의 것만 지켜본다. 나머지는 창으로 돌아올 때 다시 읽는다.
  watch(tell = this.tell, ms = this.pause ?? 1500) {
    this.tell = tell; this.pause = ms
    for (const [root, watcher] of this.#watching) if (!this.roots.includes(root)) { watcher.close(); this.#watching.delete(root) }
    for (const root of this.roots) {
      if (this.#watching.has(root) || path.parse(root).root.toLowerCase() !== path.parse(this.file).root.toLowerCase()) continue
      try {
        const watcher = fs.watch(root, {recursive: process.platform !== 'linux'}, (_, name) => {
          // 아테나 자신의 저장이나 오피스가 열어 둔 표시처럼 어차피 보이지 않는 것이 바뀐 것은 알리지 않는다
          if (this.soon || name && (String(name).split(/[\\/]/).some(part => HIDDEN.test(part)) || this.#secrets().some(s => within(s, path.join(this.#places.get(root) || root, String(name)))))) return
          this.soon = setTimeout(() => { this.soon = null; this.tell() }, ms)
        })
        watcher.on('error', () => { watcher.close(); this.#watching.delete(root) }); this.#watching.set(root, watcher)
      } catch (error) { console.error(error) }
    }
  }
  unwatch() { for (const watcher of this.#watching.values()) watcher.close(); this.#watching.clear(); clearTimeout(this.soon) }
  // 일에 넣을 파일의 실제 자리. 하나라도 넣을 수 없으면 무엇 때문인지 알리고 모두 넣지 않는다.
  async use(paths) {
    if (paths.length > 200) throw new WorkError('한 번에 200개까지 넣을 수 있습니다. 나누어 넣어 주세요.')
    const lost = [], list = await Promise.all(paths.map(p => this.real(p).catch(() => { lost.push(path.basename(String(p))) })))
    if (lost.length) throw new WorkError(`옮기거나 지워 열 수 없는 파일이 있어 넣지 않았습니다: ${lost.slice(0, 5).join(', ')}${lost.length > 5 ? ` 그 밖에 ${lost.length - 5}개` : ''}. 새로 고친 뒤 다시 골라 주세요.`)
    for (const file of list) if (!(await fs.promises.stat(file)).isFile()) throw new WorkError('폴더는 넣을 수 없습니다. 폴더에 들어가 파일을 골라 넣어 주세요.')
    return list
  }
  async rename(file, name) {
    const at = await this.movable(file), old = path.basename(at), ext = (await fs.promises.stat(at)).isDirectory() ? '' : path.extname(old)
    let next = named(name); if (ext && !next.toLowerCase().endsWith(ext.toLowerCase())) next = named(next + ext) // 확장자가 바뀌면 열리지 않는 파일이 된다
    const to = path.join(path.dirname(at), next)
    if (next.toLowerCase() !== old.toLowerCase() && fs.existsSync(to)) throw new WorkError('같은 이름이 이미 있습니다.')
    await fs.promises.rename(at, to).catch(error => { console.error(error); throw new WorkError('이름을 바꾸지 못했습니다. 다른 프로그램에서 열려 있으면 닫고 다시 해 주세요.') })
    return path.join(path.dirname(file), next)
  }
  async folder(parent, name) {
    const real = await this.real(parent), next = named(name)
    await fs.promises.mkdir(path.join(real, next)).catch(error => { if (error.code === 'EEXIST') throw new WorkError('같은 이름이 이미 있습니다.'); console.error(error); throw new WorkError('여기에는 폴더를 만들 수 없습니다.') })
    return path.join(parent, next)
  }
  // 고른 파일 하나를 화면에 그릴 것으로 바꾼다. 원본은 읽기만 한다. {html}(문서, PDF), {image}, {text, as}, {none}(그릴 수 없는 형식), {big} 가운데 하나.
  // 다른 미리보기로 바꾸려면 #draw만 갈아 끼운다.
  async peek(file) {
    const real = await this.real(file), turn = ++this.#turn, s = await fs.promises.stat(real), key = `${real}|${s.mtimeMs}|${s.size}`
    if (!s.isFile()) throw new WorkError(OUT)
    if (this.#run) { this.#run.off = true; this.#run.child?.kill(); this.#run = null } // 앞서 그리던 것은 볼 사람이 없다. 큰 문서를 넘겨 가며 볼 때 엔진이 쌓이지 않게 한다
    if (this.#looks.has(key)) return this.#looks.get(key)
    const run = {}; this.#run = run
    try {
      const seen = await this.#draw(real, s.size, run)
      if (seen.html) { this.#looks.set(key, seen); if (this.#looks.size > 6) this.#looks.delete(this.#looks.keys().next().value) }
      return seen
    } catch (error) { if (turn !== this.#turn) return {none: true}; throw error.message === '문서를 처리하지 못했습니다.' ? new WorkError('이 문서를 읽지 못했습니다. 망가졌거나 암호가 걸려 있을 수 있습니다. "열기"로 확인해 주세요.') : error } finally { if (this.#run === run) this.#run = null }
  }
  async #draw(real, size, run) {
    const ext = path.extname(real).slice(1).toLowerCase(), engine = ask => { if (run.off) throw new WorkError('그만둔 미리보기입니다.'); return this.engine(ask, run) }
    if (/^(txt|md|csv|json|log)$/.test(ext)) {
      const handle = await fs.promises.open(real), data = Buffer.alloc(Math.min(size, LETTERS)); let n
      try { n = (await handle.read(data, 0, data.length, 0)).bytesRead } finally { await handle.close() }
      const cut = n < size; let text; const bytes = data.subarray(0, n)
      try { text = new TextDecoder('utf-8', {fatal: true}).decode(bytes, {stream: cut}) } catch { text = new TextDecoder(bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : 'euc-kr').decode(bytes, {stream: cut}) } // 엑셀과 메모장이 저장한 옛 한글
      return {text, as: ext, cut}
    }
    const known = PICTURE[ext] || /^(hwpx?|docx|xlsx|pptx|pdf)$/.test(ext)
    if (known && size > BIG) return {big: true}
    if (!known) { const seen = MASKED.test(real) || ext === 'zip' ? await peek(real) : {}; return ['text', 'table', 'list'].includes(seen.kind) ? {peek: seen} : {none: true} } // 자막, 코드, 압축 파일은 결과 화면과 같은 미리보기로 보인다
    if (PICTURE[ext]) return {image: {type: PICTURE[ext], data: await fs.promises.readFile(real)}}
    if (ext === 'pdf') return engine({do: 'pages', path: real})
    if (ext === 'docx') return {html: (await engine({do: 'peek', as: 'word', path: real})).html}
    if (ext !== 'hwp') return {html: (await engine({do: 'open', path: real})).html}
    const folder = await fs.promises.mkdtemp(path.join(os.tmpdir(), '아테나 미리보기-')), target = path.join(folder, '사본.hwpx')
    try {
      await engine({do: 'hwpx', path: real, target})
      return {html: (await engine({do: 'open', path: target})).html}
    } finally { await fs.promises.rm(folder, {recursive: true, force: true, maxRetries: 3}) }
  }
}

// 화면이 부르는 것. 앱이 켜진 뒤 main.cjs가 명령 표에 더한다.
function commands({works, win, picked, sure}) {
  const {app, dialog, shell} = require('electron'), sizes = new Map(); let files
  const sizeOf = (w, v) => { if (!sizes.has(v.hash)) try { sizes.set(v.hash, fs.statSync(works.folder(w, VERSIONS, v.file)).size) } catch { return -1 } return sizes.get(v.hash) }
  const seat = () => files ||= new Files({home: app.getPath('userData'), secret: () => [app.getPath('userData'), works.deskRoot, works.hermes.home(), ...(app.isPackaged ? [process.resourcesPath] : [])],
    made: () => works.list().flatMap(w => w.documents.filter(d => !isTool(d)).map(d => ({id: w.id, title: w.title, name: d.name, path: `${MADE}${w.id}/${d.name}`, file: works.file(w.id, d.name), saved: Boolean(w.savedTo?.[d.name])}))),
    ours: () => new Map(works.list().flatMap(w => w.documents.flatMap(d => d.versions.map(v => [v.hash, sizeOf(w, v)]))))})
  const usual = () => [['다운로드', 'downloads'], ['문서', 'documents'], ['바탕 화면', 'desktop']].map(([name, key]) => ({name, key, path: app.getPath(key)}))
  const nameOf = root => usual().find(u => !path.relative(u.path, root))?.name || path.basename(root) || root
  const roots = async () => ({
    roots: await Promise.all(seat().roots.map(async root => ({name: nameOf(root), path: root, gone: !await seat().reach(root)}))), // 끊긴 네트워크 폴더를 오래 기다리지 않는다
    usual: usual().filter(u => fs.existsSync(u.path) && !seat().roots.some(r => !path.relative(r, u.path))).map(({name, key}) => ({name, key}))
  })
  // 어느 창에서 맡겼든 일이 받은 파일과, 작업 폴더에서 아테나가 만들거나 바꾸거나 되돌린 파일은 새로 받은 파일에서 뺀다.
  works.on('took', list => { seat().pass(list).then(() => win()?.webContents.send('folder')).catch(console.error) })
  return {
    fileInbox: () => { seat().watch(() => win()?.webContents.send('folder')); return seat().fresh() },
    filePass: ({paths}) => seat().pass([].concat(paths)),
    fileRoots: roots,
    // 흔히 쓰는 폴더는 이름으로만 받고, 나머지는 고르는 창에서 교사가 고른 것만 더한다.
    fileAdd: async ({key}) => {
      const known = usual().find(u => u.key === key), folders = known ? [known.path] : (await dialog.showOpenDialog(win(), {title: '파일 화면에서 볼 폴더 고르기', properties: ['openDirectory', 'multiSelections']})).filePaths
      for (const folder of folders) seat().add(folder)
      return roots()
    },
    fileDrop: ({path: root}) => { seat().drop(root); return roots() },
    fileList: ({path: folder, hidden}) => seat().list(folder, hidden === true),
    fileFind: ({path: folder, text, hidden}) => seat().find(folder || null, String(text), {hidden: hidden === true}),
    filePeek: ({path: file}) => seat().peek(file),
    // 일에 넣을 파일. 고르는 창에서 고른 것과 똑같이 받아, 살피고 가리는 것도 그 길을 그대로 탄다.
    fileUse: async ({paths}) => {
      const list = await seat().use([].concat(paths))
      list.forEach(f => picked.add(f)); return list
    },
    fileOpen: async ({path: file}) => {
      const real = await seat().real(file)
      if (!kindOf(real)) throw new WorkError('여기서는 문서, 그림, 영상만 엽니다. "탐색기에서 보기"를 눌러 열어 주세요.') // 받은 설치 파일을 두 번 눌러 바로 돌리지 않게 한다
      if (await shell.openPath(real)) throw new WorkError('이 파일을 열 프로그램을 찾지 못했습니다.')
    },
    fileShow: async ({path: file}) => shell.showItemInFolder(await seat().real(file)),
    fileRename: ({path: file, name}) => seat().rename(file, name),
    fileFolder: ({path: parent, name}) => seat().folder(parent, name),
    fileTrash: async ({paths}) => {
      const list = await Promise.all([].concat(paths).map(p => seat().movable(p)))
      if (!list.length || !sure(list.length > 1 ? `${list.length}개를 휴지통으로 보낼까요?` : '휴지통으로 보낼까요?', `${list.slice(0, 12).map(f => path.basename(f)).join('\n')}${list.length > 12 ? `\n그 밖에 ${list.length - 12}개` : ''}\n\n이 PC의 휴지통에서 되살릴 수 있습니다. 이미 일에 넣은 자료는 그대로 남습니다.`, '휴지통으로 보내기')) return false
      const left = []; for (const file of list) await shell.trashItem(file).catch(error => { console.error(error); left.push(path.basename(file)) })
      if (left.length) throw new WorkError(`휴지통으로 보내지 못했습니다: ${left.slice(0, 5).join(', ')}. 열려 있으면 닫고 다시 해 주세요. USB나 네트워크 폴더의 파일은 휴지통으로 보내지 못할 수 있습니다. 그때는 탐색기에서 지워 주세요.`)
      return true
    }
  }
}

module.exports = {Files, within, kindOf, commands}
