// 작업 폴더. 보호를 끈 일에서 교사가 고른 폴더 안의 파일을 AI가 바로 고친다. 엔진의 일 폴더(cwd)는 그대로 두고 위치만 말과 함께 알린다.
// 말마다 시작하기 전에 폴더의 사본을 앱 자료 폴더에 남긴다. 헤르메스에도 사본(checkpoint)이 있지만 ACP에는 되돌리는 길이 없고(/rollback을 받지 않는다),
// zip·동영상·10MB 넘는 파일과 많은 명령을 말없이 빠뜨린다. 여기서는 어느 도구로 바꿨든 잡히고, 사본을 못 남기면 시작하지 않는다.
const fs = require('node:fs')
const path = require('node:path')
const {randomUUID, createHash} = require('node:crypto')
const {pipeline} = require('node:stream/promises')
const {WorkError, keep, load, now, sink} = require('./document.cjs')

const FILES = 20000, BYTES = 2 * 2 ** 30, BIG = 100 * 2 ** 20 // 폴더의 파일 수와 크기의 한도, 이보다 큰 파일은 사본을 남기지 않고 알린다
const RULES = ['AGENTS.md', 'CLAUDE.md', '.hermes.md'], SHOWN = 100
const name = file => path.basename(file) || file
const names = (list, n = 3) => list.slice(0, n).map(name).join(', ') + (list.length > n ? ` 외 ${list.length - n}개` : '')
// 파일 하나를 가리키는 말. 같은 파일을 옮기거나 이름만 바꾸면 그대로고, 고치면 달라진다.
const keyOf = s => [s.dev, s.ino, s.size, s.mtimeNs].join(':'), sizeOf = key => Number(key.split(':')[2])
const look = file => fs.promises.stat(file, {bigint: true}).then(s => s.isFile() ? keyOf(s) : null, () => null)
const write = (file, value) => { keep(file, JSON.stringify(value)) }, there = file => fs.promises.access(file).then(() => true, () => false)
// 내용의 지문. 원드라이브가 올리며 시각만 바꾼 파일을 교사가 고친 것과 가른다
const sumOf = async file => { const sum = createHash('sha256'); try { await pipeline(fs.createReadStream(file), sum); return sum.digest('hex') } catch { return null } }
const under = (folder, file) => file.startsWith(folder.endsWith(path.sep) ? folder : folder + path.sep) // 훑어서 얻은 경로끼리 글자로 견준다
const each = async (list, job) => { for (let n = 0; n < list.length; n += 8) await Promise.all(list.slice(n, n + 8).map(job)) }
// 아직 없는 파일이면 있는 윗폴더까지만 진짜 자리로 푼다. 끊긴 바로 가기는 어디에 쓰일지 알 수 없어 던진다.
function real(file) {
  try { return fs.realpathSync.native(file) } catch {
    if (fs.lstatSync(file, {throwIfNoEntry: false})) throw new Error('자리를 알 수 없는 파일')
    const up = path.dirname(file); return up === file ? file : path.join(real(up), path.basename(file))
  }
}
function within(folder, file) { const rest = path.relative(real(folder), real(file)); return !rest || !path.isAbsolute(rest) && rest.split(path.sep)[0] !== '..' }

// 여러 파일을 한 번에 고치는 patch의 글을 줄로 나눈다. 가르는 법은 엔진의 patch_shape, _V4A_FILE_RE와 같다. 다른 도구에 섞인 patch 인자는 엔진이 쓰지 않으므로 보지 않는다.
function patchOf({tool, args}) {
  if (tool !== 'patch' || typeof args?.patch !== 'string' || !args.patch.trim() || (args.path || args.old_string) && args.mode !== 'patch') return null
  return args.patch.split('\n').map(line => /^\*\*\*\s*(Update|Add|Delete|Move)\s+File:\s*(.+)$/s.exec(line.replace(/\r$/, ''))).filter(Boolean).map(([, kind, rest]) => ({kind, files: (kind === 'Move' ? rest.split(/\s+->\s+/) : [rest]).map(f => f.trim())}))
}
const deletes = edit => Boolean(patchOf(edit)?.some(p => p.kind === 'Delete'))
// 교사에게 묻는 말. 헤르메스는 지우는 고침도 "Approve edit"로만 적는다.
const asks = edit => `${deletes(edit) ? '파일을 지우거나 고치기' : '파일 고치기'}: ${edit.path}`

class Folders {
  // inside: 앱이 쓰는 폴더 안인지, own: 앱이 쓰는 폴더들, left(files): 말이 끝나거나 되돌린 뒤에 새로 생겼거나 바뀌어 있는 파일을 알린다, idle(work): 일이 있고 쉬는 중인지, settled(work): 늦게 적은 것을 일에 남긴다
  constructor(root, {inside, own, left = () => {}, idle = () => true, settled = () => {}}) { Object.assign(this, {root, inside, own, left, idle, settled, busy: new Map(), again: new Map(), wait: 10000}) } // busy: 지금 폴더를 만지는 일(일하는 중이거나 되돌리는 중)
  #at(work, ...rest) { return path.join(this.root, work.id, ...rest) }
  #turn(work, n) { return load(this.#at(work, `${n}.json`), null) } // 깨졌거나 없으면 null
  // 사본의 목록(가리키는 말 → 사본의 이름). 깨졌으면 사본의 이름으로 다시 만든다. 앞 판이 번호로 이름 지은 사본은 목록이 있어야 찾는다.
  #copies(work) {
    const kept = load(this.#at(work, '사본.json'), null), at = this.#at(work, '사본'); if (kept) return kept
    return Object.fromEntries((fs.existsSync(at) ? fs.readdirSync(at) : []).map(id => [id.replaceAll('_', ':'), id]).filter(([key]) => /^(-?\d+:){3}-?\d+$/.test(key)))
  }

  // 고른 폴더를 받을 수 있는지. 서로 품은 폴더는 바깥 것 하나만 남긴다.
  fine(list) {
    for (const folder of list) {
      if (!fs.statSync(folder, {throwIfNoEntry: false})?.isDirectory()) throw new WorkError(`"${name(folder)}" 폴더를 찾지 못했습니다. USB나 네트워크 폴더면 다시 이은 뒤에 하고, 아니면 작업 폴더에서 빼거나 다시 골라 주세요.`, 'start')
      if (this.inside(path.join(folder, 'x')) || this.own.some(at => within(folder, at))) throw new WorkError('아테나가 쓰는 폴더가 들어 있어 고를 수 없습니다. 자료가 든 폴더만 골라 주세요.')
    }
    return list.filter((folder, k) => !list.some((other, n) => n !== k && within(other, folder) && (n < k || !within(folder, other))))
  }
  // 한 폴더는 한 번에 한 일만 만진다. 둘이 함께 고치면 누가 바꿨는지 알 수 없어, 한 일을 되돌릴 때 다른 일이 고친 것까지 되돌아간다.
  taken(folders) { return [...this.busy.values()].find(b => b.folders.some(a => folders.some(f => within(a, f) || within(f, a)))) }
  hold(work, folders = work.folders || []) { const {promise, resolve} = Promise.withResolvers(); this.busy.set(work.id, {id: work.id, folders, done: promise}); return () => { this.busy.delete(work.id); resolve() } } // 놓는 함수를 돌려준다
  // 폴더 안을 훑는다. {files: 파일 → 가리키는 말, dirs: 폴더들, big: 사본을 남기지 않을 큰 파일, unread: 읽지 못한 안쪽 폴더}. 바로 가기로 이어진 것은 보지 않는다.
  // mine: 끊겨 있으면 던질 폴더. 교사가 작업 폴더에서 뺀 것은 읽지 못한 것으로 두고 넘어간다.
  // open: 말을 시작할 때가 아니라 이미 바뀐 것을 볼 때다. 한도를 넘거나 고른 폴더가 없어졌어도 있는 대로 훑는다. 그래야 AI가 크게 망가뜨린 것도 되돌린다.
  async walk(list, open = false, mine = list) {
    const files = new Map(), dirs = [], big = [], unread = [], gone = []; let bytes = 0
    const away = dir => { if (!mine.includes(dir)) return unread.push(dir); throw new WorkError(open ? `"${name(dir)}" 폴더를 읽지 못해 무엇이 바뀌었는지 살피지 못했습니다. USB나 네트워크 폴더면 다시 이은 뒤에 해 주세요. 이을 수 없으면 작업 폴더에서 빼 주세요. 빼면 그 폴더에서 바꾼 것은 되돌리지 못할 수 있습니다.` : `"${name(dir)}" 폴더를 읽지 못했습니다. 작업 폴더에서 빼거나 다른 폴더를 골라 주세요.`) }
    const visit = async (dir, top) => {
      let rows; try { rows = await fs.promises.readdir(dir, {withFileTypes: true}) } catch (error) {
        if (error.code === 'ENOENT' && (open || !top)) { if (top) gone.push(dir); return }
        console.error(error); return top ? away(dir) : unread.push(dir)
      }
      // 원드라이브의 파일은 윈도에서 종류가 파일로 오지 않을 수 있어 다시 본다
      const kinds = await Promise.all(rows.map(row => row.isFile() || row.isDirectory() ? row : fs.promises.lstat(path.join(dir, row.name)).catch(() => row)))
      const found = rows.filter((row, k) => kinds[k].isFile() && !row.name.startsWith('~$')).map(row => path.join(dir, row.name)) // ~$: 오피스가 문서를 열어 둔 동안만 두는 잠금 파일
      const keys = await Promise.all(found.map(look))
      found.forEach((file, k) => { if (!keys[k]) return; files.set(file, keys[k]); if (sizeOf(keys[k]) > BIG) big.push(file); else bytes += sizeOf(keys[k]) })
      if (!open && (files.size > FILES || bytes > BYTES)) throw new WorkError(`작업 폴더가 너무 커서(파일 ${FILES.toLocaleString('ko-KR')}개나 2GB를 넘음) 되돌릴 사본을 남길 수 없습니다. 안에 있는 작은 폴더를 골라 주세요.`)
      for (const [k, row] of rows.entries()) if (kinds[k].isDirectory()) { dirs.push(path.join(dir, row.name)); await visit(path.join(dir, row.name)) }
    }
    for (const folder of list) await visit(folder, true)
    for (const folder of list) { const up = await there(path.dirname(folder)), here = await there(folder); if (gone.includes(folder) ? here || !up : !here) away(folder) } // 윗자리까지 없거나 훑는 사이 끊기거나 이어졌으면 없앤 것이 아니라 끊긴 것이다. 윗자리를 먼저 본다
    return {files, dirs, big, unread}
  }
  async fit(list) { const kept = this.fine(list), {big, unread} = await this.walk(kept); return {folders: kept, big: big.map(name), unread: unread.map(name)} }

  // 말을 시작하기 전에 폴더의 사본을 남긴다. 앞에서 남긴 그대로인 파일은 다시 뜨지 않는다. 돌려주는 것은 이번에 처음 알릴 말이다.
  // at: 그 말의 때. only: 되돌릴 때 손댈 파일들. 그것만 사본을 남긴다.
  async before(work, {at, only, folders = work.folders, stopped = () => false, step = () => {}} = {}) {
    if (work.editing) await this.after(work, {late: true}) // 하던 중에 앱이 꺼졌다
    const {files, dirs, big, unread} = await this.walk(only ? folders : this.fine(folders), Boolean(only), only ? work.folders || [] : folders), index = this.#at(work, '사본.json')
    const kept = this.#copies(work), list = [...files].filter(([file, key]) => !kept[key] && sizeOf(key) <= BIG && (!only || only.has(file)))
    fs.mkdirSync(this.#at(work, '사본'), {recursive: true})
    if (list.length) step('되돌릴 사본을 남기는 중')
    const copy = async ([file, key]) => {
      if (stopped()) throw new WorkError('일을 멈췄습니다.')
      try {
        for (let n = 0; n < 5; n++) {
          const id = randomUUID(); await fs.promises.copyFile(file, this.#at(work, '사본', id), fs.constants.COPYFILE_FICLONE); await sink(this.#at(work, '사본', id)) // 다음 말도 이 사본을 믿으므로 전원이 나가도 남게 한다
          const now = await look(file); if (now === key) { const at = key.replaceAll(':', '_'); kept[key] = await fs.promises.rename(this.#at(work, '사본', id), this.#at(work, '사본', at)).then(() => at, () => id); return files.set(file, key) } // 다 뜬 것만 가리키는 말로 이름 짓는다
          fs.rmSync(this.#at(work, '사본', id), {force: true}); if (!now) return files.delete(file); key = now // 뜨는 사이 저장된 파일은 다시 뜬다
        }
        throw new Error('계속 바뀌는 파일')
      } catch (error) {
        if (error.code === 'ENOENT' && !fs.existsSync(file)) return files.delete(file) // 그새 없어진 파일
        console.error(error); throw new WorkError(`"${name(file)}" 파일의 사본을 남기지 못해 시작하지 않았습니다. 다른 프로그램에서 열려 있으면 닫고, PC에 빈 공간이 있는지 확인한 뒤 다시 해 주세요.`)
      }
    }
    await each(list, copy); write(index, kept)
    const n = (work.edits?.at(-1)?.n || 0) + 1
    write(this.#at(work, `${n}.json`), {folders, files: Object.fromEntries(files), dirs, unread, at})
    work.editing = n
    if (only) return {files, kept, unread}
    const told = [...big, ...unread].map(name).join(), fresh = told && told !== work.folderBig; if (told) work.folderBig = told; else delete work.folderBig
    return fresh ? [...(big.length ? [`100MB가 넘어 사본을 남기지 않은 파일이 있습니다: ${names(big)}. 이 파일은 내용이 바뀌면 되돌릴 수 없습니다.`] : []), ...(unread.length ? [`읽지 못해 사본을 남기지 않은 폴더가 있습니다: ${names(unread)}.`] : [])].join('\n') : ''
  }
  // 말이 끝난 뒤 무엇이 바뀌었는지 적는다(work.edits). at: 그 말의 때, late: 끝난 때를 놓치고 늦게 적는다, did: 되돌리기가 스스로 바꾼 파일과 바꾼 뒤의 모습. 그 사이 교사가 저장한 것을 되돌리기의 것으로 적으면 취소할 때 없어진다
  // 고른 폴더가 끊겨 있으면 던지고 editing을 남긴다. 다시 이어졌을 때 살핀다.
  async after(work, {did, ...more} = {}) {
    const n = work.editing, file = this.#at(work, `${n}.json`), was = this.#turn(work, n)
    if (!was) { delete work.editing; return void work.messages?.push({who: 'app', at: now(), text: '작업 폴더의 기록이 깨져, 끝까지 하지 못한 말이 바꾼 파일은 되돌릴 수 없습니다. 지금 파일은 그대로 두었으니 폴더를 직접 확인해 주세요.'}) }
    const turn = was.before ? was : await this.#ended(work, was, did) // before가 있으면 다 적고 일에 남기기 전에 꺼졌다
    const {before, after, made} = turn, changed = Object.keys(before)
    if (!changed.length && !made.length) { delete work.editing; return write(file, turn) }
    const show = file => { const folder = was.folders.find(f => under(f, file)); return [name(folder), path.relative(folder, file)].join('/').replaceAll('\\', '/') }
    const gone = new Map(changed.filter(file => !after[file]).map(file => [before[file], file])), moved = new Set(), list = []
    for (const file of changed.filter(file => after[file])) {
      const from = !before[file] && gone.get(after[file]); if (from) moved.add(from)
      list.push({kind: from ? '옮김' : before[file] ? '고침' : '새로', path: show(file), ...(from && {from: show(from)})})
    }
    for (const file of changed) if (!after[file] && !moved.has(file)) list.push({kind: '없앰', path: show(file)})
    write(file, turn)
    delete work.editing // 다 적은 뒤에 지운다. 적다가 실패하면 다음에 다시 살핀다
    work.edits = [...(work.edits || []), {n, ...(was.at && {at: was.at}), ...more, count: list.length, list: list.slice(0, SHOWN)}]
    this.left(changed.filter(file => after[file]))
  }
  // 바뀐 파일의 앞뒤 모습. sums: 고친 파일의 지문
  async #ended(work, was, did) {
    const {files, dirs, unread} = await this.walk(was.folders, true, work.folders || []), before = new Map(Object.entries(was.files)), had = new Set(was.dirs), sums = {}, olds = new Set(before.values())
    for (const dir of unread) for (const [file, key] of before) if (under(dir, file)) files.set(file, key) // 읽지 못한 폴더의 파일을 없앤 것으로 적지 않는다
    const blind = at => (was.unread || []).some(dir => under(dir, at)) // 시작할 때 읽지 못한 폴더에 있는 것은 새로 만든 것인지 알 수 없다
    const changed = [...new Set([...before.keys(), ...files.keys()])].filter(file => before.get(file) !== files.get(file) && !blind(file) && (!did || did.has(file) && did.get(file) === (files.get(file) || null)))
    await each(changed.filter(file => files.has(file) && !olds.has(files.get(file)) && sizeOf(files.get(file)) <= BIG), async file => { const sum = await sumOf(file); if (sum && await look(file) === files.get(file)) sums[file] = sum })
    return {folders: was.folders, at: was.at, before: Object.fromEntries(changed.map(file => [file, before.get(file) || null])), after: Object.fromEntries(changed.map(file => [file, files.get(file) || null])), sums, made: dirs.filter(dir => !had.has(dir) && !blind(dir))}
  }
  // 끝 모습을 적지 못한 말을 적는다. 앱을 켠 뒤와, 적지 못한 뒤 될 때까지 부른다. 늦을수록 그사이 교사가 고친 것이 AI의 것으로 섞인다.
  async late(work) {
    clearTimeout(this.again.get(work.id))
    const on = work.editing && (await Promise.all((work.folders || []).map(f => there(path.dirname(f))))).every(Boolean)
    if (on && work.editing && this.idle(work) && !this.busy.has(work.id)) try {
      if (!this.taken(work.folders || [])) { const letGo = this.hold(work); try { await this.after(work, {late: true}); this.settled(work) } finally { letGo() } }
    } catch (error) { console.error(error) }
    if (work.editing) this.again.set(work.id, setTimeout(() => this.late(work), this.wait).unref())
  }
  // n번째 말부터 바꾼 폴더들. 그새 메뉴에서 뺀 폴더도 되돌린다.
  since(work, n) { return [...new Set((work.edits || []).filter(e => e.n >= n).flatMap(e => this.#turn(work, e.n)?.folders || []))] }
  // n번째 말 앞으로 되돌린다. 되돌리기도 바꾼 것으로 적으므로 다시 되돌릴 수 있다. AI가 바꾼 뒤에 교사가 고친 파일은, 다음 말에서 AI가 또 고쳤어도 그대로 두고 알린다.
  // 규칙 하나: 원래 내용을 가진 파일은 그 내용이 제자리에 놓인 것을 본 뒤에만, 다른 파일은 사본이 있을 때만 없앤다.
  // 그래서 손댈 파일을 모두 옆 이름으로 비켜 두고, 제자리에 놓고, 남은 것을 이 규칙으로 치우며, 치울 수 없으면 있던 자리로 돌려놓는다.
  // save: 일을 적는 것. 손대기 전에 불러, 도중에 앱이 꺼져도 다음에 이어서 되돌릴 수 있게 한다.
  async undo(work, n, save = () => {}) {
    if (work.editing) await this.after(work, {late: true})
    const want = new Map(), last = new Map(), made = new Set(), kept = [], failed = new Set(), lost = new Set(), mine = new Set(), owed = new Set(), sums = new Map() // lost: 사본이 없어 다시 해도 못 되돌릴 파일, mine: 말과 말 사이에 교사가 고친 파일, owed: 아직 제자리에 놓이지 않은 원래 내용
    let copies = this.#copies(work), broken = false // broken: 기록이 깨진 말이 있다. 그 말이 바꾼 것은 손대지 않는다
    // 지금 모습(key)이 AI가 남긴 그대로인지. 시각만 다르면 내용의 지문으로 한 번 더 본다
    const copy = key => this.#at(work, '사본', copies[key]), ours = async (file, key) => {
      const old = last.get(file); if (key === old) return true
      if (!key || !old || !copies[key] || sizeOf(key) !== sizeOf(old)) return false
      const sum = sums.get(file) || copies[old] && await sumOf(copy(old)); return Boolean(sum) && sum === await sumOf(copy(key))
    }
    for (const edit of (work.edits || []).filter(e => e.n >= n)) {
      const turn = this.#turn(work, edit.n); if (!turn) { broken = true; continue }
      turn.made.forEach(dir => made.add(dir))
      for (const [file, key] of Object.entries(turn.before)) {
        if (last.has(file) && !await ours(file, key)) { mine.add(file); if (want.get(file)) owed.add(want.get(file)); want.delete(file) } // 앞의 말이 끝난 모습과 다르다
        if (!want.has(file)) want.set(file, key); last.set(file, turn.after[file]); sums.set(file, turn.sums?.[file])
      }
    }
    if (!last.size && !made.size) throw new WorkError(broken ? '작업 폴더의 기록이 깨져 되돌릴 수 없습니다. 지금 파일은 그대로 두었으니 폴더를 직접 확인해 주세요.' : '되돌릴 것을 찾지 못했습니다.')
    const spots = this.since(work, n), {files, kept: found, unread} = await this.before(work, {folders: spots, only: want}), moved = (work.folders || []).find(f => spots.includes(f) && !fs.existsSync(f) && [...last].some(([file, key]) => key && under(f, file))) // AI가 없앤 폴더가 아닌데 없다
    if (moved) { delete work.editing; throw new WorkError(`"${name(moved)}" 폴더를 찾지 못해 되돌리지 않았습니다. 이름을 바꾸거나 옮기셨으면 원래대로 돌려놓고 다시 눌러 주세요. 없애셨으면 작업 폴더에서 빼고 다시 눌러 주세요.`) }
    copies = found; save() // 있는지는 훑은 이름으로 본다. 윈도에서는 대소문자만 다른 이름도 있다고 나온다
    const here = file => files.get(file) || null
    for (const [file, key] of [...want]) { // 교사가 고친 파일을 AI가 옮기거나 없앴으면 교사가 저장한 모습을 제자리에 놓는다
      if (unread.some(dir => under(dir, file))) { failed.add(file); want.delete(file); if (key) owed.add(key) } // 지금 읽지 못하는 폴더에 있다
      else if (mine.has(file) && here(file) || here(file) !== key && !await ours(file, here(file))) { kept.push(file); want.delete(file); if (key) owed.add(key) } else if (here(file) === key) want.delete(file)
    }
    for (const file of [...want.keys()]) if (owed.has(here(file))) { kept.push(file); want.delete(file) } // 원래 자리를 교사가 쓰고 있어 제자리로 갈 수 없는 파일은 지금 자리에 둔다
    const wanted = new Set([...want.values()].filter(Boolean)), aside = new Map(), placed = new Set() // aside: 비켜 둔 파일의 원래 이름 → 지금 이름
    const there = file => fs.lstatSync(file, {throwIfNoEntry: false})
    const spare = (head, tail = '') => { for (let n = 1; ; n++) { const next = `${head}${n > 1 ? ` ${n}` : ''}${tail}`; if (!there(next) && !want.has(next)) return next } }, free = file => spare(`${file}.되돌리는 중`)
    const saved = [], taken = new Set(), did = new Map() // saved: 제자리를 내주고 새 이름으로 남긴 교사의 글, taken: 비켜 둔 사이 교사가 새로 저장한 자리, did: after()에 줄 것
    const none = new Error('사본이 없는 파일'), attempt = async (file, job) => { try { await job() } catch (error) { console.error(error); (error === none ? lost : failed).add(file) } }
    let done = 0 // 되돌린 것의 수
    for (const key of wanted) owed.add(key)
    await each([...want.keys()].filter(here), file => attempt(file, async () => {
      if (!copies[here(file)] && !wanted.has(here(file))) throw none
      const next = free(file); await fs.promises.rename(file, next); aside.set(file, next); did.set(file, null); did.set(next, here(file))
    }))
    const spot = new Map([...aside.keys()].map(file => [here(file), file]))
    await each([...want].filter(([file, key]) => key && !lost.has(file)), ([file, key]) => attempt(file, async () => {
      const keep = () => { taken.add(file); kept.push(file) }; if (there(file)) { if (here(file) && !aside.has(file) || !await look(file)) throw new Error('자리가 비지 않은 파일'); return keep() }
      fs.mkdirSync(path.dirname(file), {recursive: true})
      const from = spot.get(key); spot.delete(key)
      if (from && await look(aside.get(from)) === key) { // 훑은 뒤에 교사가 저장했으면 원래 내용이 아니다
        await fs.promises.rename(aside.get(from), file); aside.delete(from) } else {
        if (!copies[key] || await fs.promises.stat(copy(key)).then(s => s.size, () => -1) !== sizeOf(key)) throw none
        try { await fs.promises.copyFile(copy(key), file, fs.constants.COPYFILE_EXCL) } catch (error) { if (error.code === 'EEXIST') return keep(); fs.rmSync(file, {force: true}); throw error } // 쓰다 만 것
        await sink(file) // 되돌렸다고 알린 뒤에 전원이 나가도 남게 한다
        const at = new Date(); await fs.promises.utimes(file, at, at).catch(() => {}) // 윈도는 사본의 옛 시각까지 옮긴다. USB(FAT)는 파일 번호를 다시 써서, 시각과 크기까지 같으면 다른 파일의 사본을 가리키게 된다
      }
      placed.add(file); did.set(file, await look(file)); owed.delete(key); done++
    }))
    const tied = new Set([...lost].map(file => want.get(file))) // 사본 없는 파일이 차지한 자리로 가야 할 내용
    const held = new Set([...taken].map(file => want.get(file))) // 교사가 새로 저장한 자리로 가야 할 내용
    for (const [file, now] of aside) await attempt(file, async () => {
      if (await look(now) !== here(file)) { // 훑은 뒤에 교사가 저장한 글이라 여기에만 있다
        if (!there(file)) { await fs.promises.rename(now, file); failed.delete(file); return kept.push(file) }
        const {dir, name, ext} = path.parse(file), next = spare(path.join(dir, `${name} (되돌리는 사이 저장`), `)${ext}`), at = await fs.promises.rename(now, next).then(() => next, () => now) // 끝이 원래대로라야 두 번 눌러 열린다
        return saved.push(at)
      }
      if (copies[here(file)] && !owed.has(here(file)) && (!want.get(file) || placed.has(file) || taken.has(file))) try { await fs.promises.rm(now); if (!taken.has(file)) done++; return } catch (error) { console.error(error) }
      if (!lost.has(file)) held.has(here(file)) ? kept.push(file) : (tied.has(here(file)) ? lost : failed).add(file)
      did.set(now, here(file)); if (!there(file)) await fs.promises.rename(now, file); else if (failed.delete(file)) failed.add(now) // 못 옮겨도 다시 되돌릴 때 찾게 먼저 적는다
    })
    for (const dir of [...made].sort((a, b) => b.length - a.length)) try { fs.rmdirSync(dir); done++ } catch {} // 비어 있을 때만 없어진다
    return {kept, failed: [...failed], lost: [...lost], saved, broken, done, did}
  }
  // 엔진이 파일을 고쳐도 되는지 물었을 때 고른 폴더 안이면 참. 파일을 지우는 고침은 교사에게 묻는다. 사본을 남긴 말에만 연다.
  allows(work, edit) {
    if (!edit || !work.editing) return false
    if (!['write_file', 'patch'].includes(edit.tool) || deletes(edit)) return false
    const list = patchOf(edit)?.flatMap(p => p.files) || [edit.path]
    try { return list.length > 0 && list.every(file => { const at = process.platform === 'win32' ? file.trim().replace(/^\/([a-z])\//i, '$1:/') : file.trim(); return path.isAbsolute(at) && work.folders.some(folder => within(folder, at)) }) } catch { return false }
  }
  // 말과 함께 AI에게 알리는 글. beside: 이 대화가 시킨 일이 지금 그 폴더에서 일하고 있어 사본 없이 한다
  told(work, beside = false) {
    if (!work.folders?.length || work.protect) return ''
    const rules = work.folders.flatMap(folder => RULES.map(file => path.join(folder, file)).filter(file => fs.existsSync(file)))
    const show = list => list.map(file => `"${file.replaceAll('\\', '/')}"`).join(', ')
    const back = work.rolled; delete work.rolled
    return `(교사가 고른 작업 폴더: ${show(work.folders)}.${rules.length ? ` 이 폴더에서 일할 때 따를 지침이 있으니 일하기 전에 읽는다: ${show(rules)}.` : ''}${back ? ' 교사가 앞에서 바꾼 파일이나 그 되돌리기를 되돌렸으니, 어느 쪽인지 짐작하지 말고 지금 있는 파일을 다시 본다.' : ''}${beside ? ' 지금은 앞서 시킨 일이 이 폴더에서 일하고 있어 되돌릴 사본이 없다. 이번 말에는 폴더를 읽기만 하고, 만들거나 고치거나 지우지 않는다. 바꿀 것은 work_tell로 그 일에 전한다.' : ''})`
  }
  drop(work) { clearTimeout(this.again.get(work.id)); fs.rmSync(this.#at(work), {recursive: true, force: true, maxRetries: 5, retryDelay: 200}) }
}
// 되돌린 뒤 대화에 남기는 말
const undone = ({kept, failed, lost, saved = [], broken, done}, back, short = list => [...new Set(list.map(name))]) => [!done ? '되돌린 파일이 없습니다.' : back ? '되돌리기를 취소해 작업 폴더의 파일을 되돌리기 전으로 바꿨습니다.' : '작업 폴더의 파일을 그 말 앞으로 되돌렸습니다. AI가 일하는 동안 직접 저장한 파일이 있으면 그것도 함께 되돌아갔으니 아래 목록을 보세요. 되돌리기를 취소하면 다시 돌아옵니다.', ...(kept.length ? [`답이 끝난 뒤에 직접 고쳤거나 뒤에서 돌던 명령이 바꾼 파일은 그대로 두었습니다: ${names(short(kept), 5)}.`] : []), ...(saved.length ? [`되돌리는 사이에 직접 저장한 글은 지우지 않고 이 이름으로 남겼습니다: ${names(saved, 5)}.`] : []), ...(failed.length ? [`되돌리지 못한 파일이 있습니다: ${names(short(failed), 5)}. 다른 프로그램에서 열려 있으면 닫고 다시 되돌려 주세요.`] : []), ...(lost.length ? [`100MB가 넘거나 사본이 깨져 되돌리지 못하는 파일은 그대로 두었습니다: ${names(short(lost), 5)}.`] : []), ...(broken ? ['기록이 깨진 말이 있어 그때 바꾼 파일은 되돌리지 못하고 그대로 두었습니다. 폴더를 직접 확인해 주세요.'] : [])].join('\n')

// 화면이 부르는 것. main.cjs가 폴더 고르기 창과 고른 것의 목록(picked)을 준다. 고르지 않은 폴더는 받지 않는다.
const commands = ({works, picked, ask}) => ({
  pickFolders: async ({folders = []}) => {
    const {filePaths} = await ask({title: '작업 폴더 고르기', properties: ['openDirectory', 'multiSelections', 'createDirectory']})
    if (!filePaths.length) return null
    const out = await works().folders.fit([...new Set([...folders, ...filePaths])])
    out.folders.forEach(f => picked.add(f)); return out
  },
  setFolders: ({id, folders}) => { const had = works().get(id).folders || []; if (!folders.every(f => picked.has(f) || had.includes(f))) throw new WorkError('고른 폴더만 쓸 수 있습니다.'); return works().setFolders({id, folders}) },
  undoFolder: ({id, n}) => works().undoFolder({id, n})
})
module.exports = {Folders, commands, undone, asks}
