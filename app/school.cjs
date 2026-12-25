// 모든 일에서 함께 쓰는 학교 자료: 양식, 시간표, 학사일정
const {createHash, randomUUID} = require('node:crypto')
const {execFile} = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const {given, NO_ROSTER} = require('./guard.cjs')
const path = require('node:path')
const {put, WorkError, same, hash, hashOf, now, keep, read, load, aside, document, ENGINE, HWPX_PYTHON} = require('./document.cjs')
const {paperOf, mend} = require('./look.cjs')
const neis = require('./neis.cjs')

const PRINT = createHash('sha256').update(['school_look.py', 'samples.json'].map(name => fs.readFileSync(path.join(ENGINE, name), 'utf8')).join()).update(require('../package.json').version).digest('hex').slice(0, 12) // 그리는 법이나 견본의 글이 바뀌면 둔 견본을 다시 만든다
const KINDS = Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(path.join(ENGINE, 'samples.json'), 'utf8'))).map(([kind, {name}]) => [kind, name]))

// 2027-03-19처럼 적은, 달력에 있는 날인지
const realDay = text => /^\d{4}-\d\d-\d\d$/.test(text) && !isNaN(new Date(text)) && new Date(text).toISOString().slice(0, 10) === text
// 내 페이지에 붙일 수 있는 기본 메뉴. 화면의 메뉴 단추 id와 같다.
const BASES = ['agents', 'term', 'later', 'clock', 'year', 'made', 'shelf', 'names', 'skills', 'learned', 'mine']
// 0.2.0까지 기본 도구로 갖고 오던 업무 견본(app/samples/<이름>.html). 새로 권하거나 붙이지 않고, 거기에 적어 둔 기록이 있는 교사에게만 남긴다.
const SAMPLES = ['상담 기록', '제출물 확인', '관찰 기록', '세특 점검']
// 도구와 견본 페이지는 붙일 때마다 같은 id를 받아, 떼었다 다시 붙여도 그 페이지의 기록(<data>/페이지/<id>/)을 그대로 찾는다.
const pageIdOf = (kind, key) => kind === 'tool' ? 't' + hashOf(`${key.work}/${key.name}`).slice(0, 16) : kind === 'sample' ? 's' + hashOf(key).slice(0, 16) : null

// 깨진 양식은 AI에게 주지 않고 치운다. 가리개 자체가 답하지 않으면 일도 멈춘다.
function kitError(error) {
  if (error.guard && ![-32005, -32009].includes(error.code)) throw error
  if (!error.guard) console.error(error)
}

const yearNow = () => { const today = new Date(); return today.getFullYear() - (today.getMonth() < 2) } // 학년도는 3월에 시작한다
const thisYear = l => l.year === yearNow() || new Date(l.at).getFullYear() === yearNow() && new Date(l.at).getMonth() === 1 // 2월에 넣은 명단은 미리 받은 새 학년 것일 수 있어 3월부터도 올해 것으로 본다
class School {
  constructor(data, guard, lost = []) { Object.assign(this, {data, guard, lost}) } // lost: 깨져서 비우고 시작한 것의 이름. 처음 화면에서 알린다
  // 일을 보내기 전에 한 번 읽어 깨진 것을 미리 치우고 알린다.
  mend() { this.forms(); this.shared(); this.#clock(); this.#year(); this.campus(); this.duties() }
  // 교사가 한 번 넣어 두면 모든 일에서 쓰는 학교 양식. 넣은 그대로 PC에 두고, 일마다 이름을 바꾼 사본을 놓는다.
  #shelf(...rest) { return path.join(this.data, '학교 양식', ...rest) }
  forms() {
    return load(this.#shelf('목록.json'), [], () => this.lost.push('학교 양식 목록')).filter(f => fs.existsSync(this.#shelf('파일', f.name)))
  }
  // 양식 하나를 정한 자리에 복사한다. 그새 뺐으면 거짓을 돌려준다.
  copyForm(name, target) { try { fs.copyFileSync(this.#shelf('파일', name), target); return true } catch { return false } }
  #saveForms(list) {
    keep(this.#shelf('목록.json'), JSON.stringify(list.sort((a, b) => a.name.localeCompare(b.name, 'ko')), null, 1))
  }
  // 양식을 복사하고 이름표를 확정하지 않은 채 가린 사본을 만들 수 있는지 확인한다.
  async #checkForm(file, target, known = []) {
    const scope = 'form-' + randomUUID(), name = path.parse(file).name + path.extname(target)
    if (/\.hwp$/i.test(file)) await document({do: 'hwpx', path: file, target})
    else fs.copyFileSync(file, target, fs.constants.COPYFILE_EXCL)
    try {
      const {pairs, draft} = await this.guard.mask(scope, {marked: false, draft: true, known, files: [{path: target, name, folder: path.dirname(target)}]})
      await this.guard.discard(scope, draft)
      return pairs.filter(p => p.kind !== this.guard.literalKind && !given.test(p.fake)).map(p => p.real)
    } finally { await this.guard.delete(scope) }
  }
  // 양식과 공통 자료를 넣을 때 확정한 이름표. 구판 양식에는 없다.
  scopes() { return [...this.forms(), ...this.shared()].map(f => f.scope).filter(Boolean) }
  #keepForm(name) {
    const kept = path.join(this.data, '지운 것')
    fs.mkdirSync(kept, {recursive: true})
    put(this.#shelf('파일', name), path.join(kept, `${Date.now()} ${name}`))
  }
  dropForm(name, pending = false) {
    const kit = this.#kit(name, pending)
    if (pending && !kit) throw new WorkError('이미 뺀 양식입니다.')
    if (kit) { fs.mkdirSync(path.join(this.data, '지운 것'), {recursive: true}); return fs.renameSync(kit, path.join(this.data, '지운 것', `${Date.now()} ${path.basename(kit)}`)) }
    const old = this.forms().find(f => f.name === name)
    if (!old) throw new WorkError('이미 뺀 양식입니다.')
    this.#keepForm(name)
    fs.rmSync(this.#shelf('파일', name))
    this.#saveForms(this.forms())
    if (old.scope) return this.guard.delete(old.scope)
  }
  async viewForm(name) {
    const kit = this.#kit(name)
    if (kit) return (await document({do: 'open', path: path.join(kit, this.#kitForms(kit)[0])})).html
    if (!this.forms().some(f => f.name === name)) throw new WorkError('이미 뺀 양식입니다.')
    return (await document({do: 'open', path: this.#shelf('파일', name)})).html
  }
  // 맞는 학교 양식이 없는 문서의 서식(모양 값의 묶음, look.cjs). 기본 셋은 engine/looks.json에, 만들거나 받은 것은 '학교 양식/모양'에 하나씩 둔다. from: 'file'이나 'market'이면 받은 것이다.
  papers() {
    const at = this.#shelf('모양'), mine = !fs.existsSync(at) ? [] : fs.readdirSync(at).filter(f => /^[0-9a-f]{8}\.json$/.test(f)).flatMap(f => {
      const kept = load(path.join(at, f), null, () => this.lost.push('새 문서의 서식'))
      try { return kept ? [{id: f.slice(0, 8), mine: true, ...(kept.from && {from: String(kept.from)}), ...(kept.key && {key: String(kept.key)}), ...paperOf(kept)}] : [] } catch (error) { console.error(error); return [] }
    })
    return [...Object.entries(JSON.parse(fs.readFileSync(path.join(ENGINE, 'looks.json'), 'utf8'))).map(([id, p]) => ({id, ...p})), ...mine.sort((a, b) => a.name.localeCompare(b.name, 'ko'))]
  }
  get looks() { return this.#shelf('모양') }
  paper(id) { const found = this.papers().find(p => p.id === id); if (!found) throw new WorkError('없는 서식입니다.'); return found }
  soundPaper(given) { try { return paperOf(given) } catch (error) { throw new WorkError(error.message) } }
  // 서식을 두거나(id가 없으면 새로) 고친다. 이름이 겹치면 번호를 붙인다. 받은 서식을 고치면 받은 것은 두고 내 것으로 따로 둔다.
  keepPaper(given, {id, from, key} = {}) {
    const all = this.papers(), old = id && this.paper(id)
    const kept = this.soundPaper(given)
    if (old && !old.mine) throw new WorkError('기본 서식은 고치지 못합니다. 새 서식으로 만들어 주세요.')
    if (!old && all.length >= 60) throw new WorkError('서식은 60개까지 둡니다. 쓰지 않는 것을 뺀 뒤 다시 해 주세요.')
    const to = old && !old.from ? old.id : randomUUID().slice(0, 8), taken = name => all.some(p => p.id !== to && p.name === name), stem = kept.name
    for (let n = 2; taken(kept.name); n++) kept.name = `${stem.slice(0, 16)} ${n}`
    fs.mkdirSync(this.#shelf('모양'), {recursive: true})
    if (to === old?.id) { fs.mkdirSync(path.join(this.data, '지운 것'), {recursive: true}); fs.copyFileSync(this.#shelf('모양', `${to}.json`), path.join(this.data, '지운 것', `${Date.now()} 서식 ${old.name}.json`)) } // 고치기 전 모양
    keep(this.#shelf('모양', `${to}.json`), JSON.stringify({...kept, ...(from && {from}), ...(key && {key})}, null, 1))
    return {id: to, name: kept.name}
  }
  dropPaper(id) {
    const {mine, name} = this.paper(id)
    if (!mine) throw new WorkError('기본 서식은 빼지 못합니다.')
    fs.mkdirSync(path.join(this.data, '지운 것'), {recursive: true})
    fs.renameSync(this.#shelf('모양', `${id}.json`), path.join(this.data, '지운 것', `${Date.now()} 서식 ${name}.json`))
  }
  #paperTool(args, input = '') {
    return new Promise((done, fail) => { const child = execFile(HWPX_PYTHON, ['-B', '-X', 'utf8', path.join(ENGINE, 'paper.py'), ...args], {windowsHide: true, timeout: 60000, maxBuffer: 1e6}, (error, out) => error ? fail(error) : done(out)); child.stdin.on('error', () => {}); child.stdin.end(input) })
  }
  get kinds() { return KINDS }
  // 여러 서식을 같은 견본 문서에 입혀 보인다. 파이썬을 켜는 것이 가장 느려 한 번에 만들고, 만든 것은 PC에 두어 다음에는 바로 보인다. 마켓의 것은 아직 두지 않은 모양 값으로 온다. 견본의 글은 지어낸 것이다.
  async viewPapers(list, kind) {
    if (!Object.hasOwn(KINDS, kind)) throw new WorkError('없는 견본입니다.')
    const looks = list.map(({id, look}) => look ? paperOf({name: '견본', look}).look : this.paper(id).look), all = path.join(this.data, '견본'), room = path.join(all, PRINT)
    const files = looks.map(look => path.join(room, `${createHash('sha256').update(JSON.stringify([kind, look])).digest('hex').slice(0, 24)}.html`)), missing = [...new Set(files.filter(file => !fs.existsSync(file)))]
    if (missing.length) {
      const folder = fs.mkdtempSync(path.join(os.tmpdir(), '아테나-견본-'))
      try {
        await this.#paperTool(['sample', folder], JSON.stringify(missing.map(file => [looks[files.indexOf(file)], kind])))
        fs.mkdirSync(room, {recursive: true})
        for (const old of fs.readdirSync(all)) if (old !== PRINT) fs.rmSync(path.join(all, old), {recursive: true, force: true})
        for (const [n, file] of missing.entries()) keep(file, (await document({do: 'open', path: path.join(folder, `${n}.hwpx`)})).html)
      } finally { fs.rmSync(folder, {recursive: true, force: true}) }
    }
    const pages = files.map(file => fs.readFileSync(file, 'utf8')), kept = fs.readdirSync(room)
    if (kept.length > 400) for (const {file} of kept.map(name => ({file: path.join(room, name), at: fs.statSync(path.join(room, name)).mtimeMs})).sort((a, b) => a.at - b.at).slice(0, kept.length - 300)) fs.rmSync(file, {force: true}) // 하나가 50KB쯤이라 20MB를 넘기지 않는다
    return pages
  }
  // 서식 파일은 그대로 넣고, 한글 문서는 모양 값만 읽어 비슷한 서식을 만든다. 문서의 글과 파일 이름에는 학생 이름이 있을 수 있어 남기지 않는다.
  async takePaper(file) {
    if (/\.json$/i.test(file)) {
      if (fs.statSync(file).size > 20000) throw new WorkError('아테나 서식 파일이 아닙니다.')
      let given; try { given = JSON.parse(fs.readFileSync(file, 'utf8')) } catch { throw new WorkError('아테나 서식 파일이 아닙니다.') }
      if (given?.athena !== 'paper/1') throw new WorkError('아테나 서식 파일이 아닙니다.')
      return {...this.keepPaper(given, {from: 'file'}), notes: []}
    }
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), '아테나-서식-'))
    try {
      const target = path.join(folder, '문서.hwpx')
      if (/\.hwp$/i.test(file)) await document({do: 'hwpx', path: file, target}); else fs.copyFileSync(file, target)
      const seen = await this.#paperTool(['read', target]).then(JSON.parse, () => { throw new WorkError('이 문서의 모양을 읽지 못했습니다. 암호가 걸렸거나 한글 문서가 아닐 수 있습니다.') })
      if (seen.missed.length > 1) throw new WorkError('문서에 제목과 표가 없어 모양을 가져올 것이 없습니다.')
      const {look, changed} = mend(seen.look, this.paper('plain').look)
      return {...this.keepPaper({name: '가져온 서식', about: '한글 문서에서 본뜬 모양', look}), notes: [...seen.missed.map(what => `${what}을(를) 찾지 못해 다듬은 양식의 모양으로 두었습니다.`), ...(changed.length ? [`그대로 옮기지 못해 바꾼 것: ${changed.join(', ')}.`] : [])]}
    } finally { fs.rmSync(folder, {recursive: true, force: true}) }
  }
  givePaper(id) { const {name, about, look} = this.paper(id); return JSON.stringify({athena: 'paper/1', name, about, look}, null, 1) }
  // 여러 일이 함께 보는 공통 자료(올해 지침, 학사 운영 계획). 읽을 수 있게 바꾼 것을 원래 글 그대로 PC에 두고, 일마다 그 일의 가명으로 가린 사본을 놓는다.
  // 넣을 때 찾은 이름과 연락처, 교사가 더 가리라고 한 말은 자료마다 별도 범위에 둔다. 일마다 이 범위가 아는 말을 종류 그대로 다시 가린다.
  // found는 화면에 알릴 말, local은 학교 안 AI가 살핀 상태, hash는 글이나 가릴 말이 바뀌면 달라진다.
  // sensitive는 상담, 학교폭력, 건강 같은 내용이 있는지다. 일마다 알리면 지침 하나로 모든 일이 민감해 보이므로 넣을 때와 목록에서 알린다.
  shared() {
    return load(this.#shelf('자료', '목록.json'), [], () => this.lost.push('공통 자료 목록')).filter(f => fs.existsSync(this.#shelf('자료', '파일', f.name))).map(f => {
      const legacy = 'shared-' + hashOf(f.name), scope = f.scope || legacy
      if (scope === legacy) this.guard.legacy(scope, this.#shelf('자료', '이름표', f.name + '.json'))
      return {...f, scope}
    })
  }
  copyShared(name, target) { try { fs.copyFileSync(this.#shelf('자료', '파일', name), target); return true } catch { return false } }
  #saveShared(list) {
    keep(this.#shelf('자료', '목록.json'), JSON.stringify(list.sort((a, b) => a.name.localeCompare(b.name, 'ko')), null, 1))
  }
  #binShared(name) {
    fs.mkdirSync(path.join(this.data, '지운 것'), {recursive: true})
    fs.renameSync(this.#shelf('자료', '파일', name), path.join(this.data, '지운 것', `${Date.now()} ${name}`))
  }
  // file은 읽을 수 있게 바꾼 것, from은 교사가 넣은 파일의 이름이다. 같은 이름으로 다시 넣으면 새것으로 바꾼다.
  async keepShared(file, from, {scope, found, local, sensitive, form}) {
    if (form) from = path.parse(from).name + path.extname(from).toLowerCase()
    const all = form ? this.forms() : this.shared(), old = all.find(f => same(f.from || f.name, from))
    const {name: stem, ext} = path.parse(file), end = form ? ext.toLowerCase() : ext
    let name = old?.name || stem + end
    for (let n = 2; !old && all.some(f => same(f.name, name)); n++) name = `${stem} (${n})${end}`
    const folder = form ? this.#shelf() : this.#shelf('자료')
    fs.mkdirSync(path.join(folder, '파일'), {recursive: true})
    if (!form) fs.mkdirSync(path.join(folder, '이름표'), {recursive: true})
    const fresh = path.join(folder, '새-' + randomUUID())
    try {
      put(file, fresh)
      if (old) form ? this.#keepForm(old.name) : this.#binShared(old.name)
      fs.renameSync(fresh, path.join(folder, '파일', name))
    } finally { fs.rmSync(fresh, {force: true}) }
    const list = [...all.filter(f => f !== old), {name, from, scope, at: now(), hash: hashOf(hash(file) + JSON.stringify(found)), found, local, sensitive}]
    if (form) this.#saveForms(list)
    else this.#saveShared(list)
    if (old?.scope && old.scope !== scope) await this.guard.delete(old.scope)
    return {name, found, replaced: Boolean(old)}
  }
  // 민감 여부를 적지 않던 판에서 넣은 자료는 한 번 읽어 보고 적어 둔다.
  async senseShared() {
    const all = this.shared(), old = all.filter(f => typeof f.sensitive !== 'boolean')
    if (!old.length) return
    for (const f of old) f.sensitive = (await document({do: 'sensitive', path: this.#shelf('자료', '파일', f.name)})).sensitive
    this.#saveShared(all)
  }
  dropShared(name) {
    const all = this.shared(), old = all.find(f => f.name === name)
    if (!old) throw new WorkError('이미 뺀 자료입니다.')
    this.#binShared(name)
    this.#saveShared(all.filter(f => f !== old))
    return this.guard.delete(old.scope)
  }
  async viewShared(name) {
    if (!this.shared().some(f => f.name === name)) throw new WorkError('이미 뺀 자료입니다.')
    const file = this.#shelf('자료', '파일', name)
    if (/\.(hwpx|xlsx|pptx)$/i.test(name)) return (await document({do: 'open', path: file})).html
    const safe = fs.readFileSync(file, 'utf8').replace(/[&<>]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;'})[c])
    return `<!doctype html><meta charset="utf-8"><pre style="margin:24px;white-space:pre-wrap;font:15px/1.7 'IBM Plex Sans KR',sans-serif">${safe}</pre>`
  }
  // 등록을 마친 시험지 양식과 서식 설정. 쓰는 파일만 '학교 양식/킷/이름'에 원래 글로 두고, 일마다 그 일의 가명으로 가린 사본을 놓는다.
  kits(pending = false) {
    const at = this.#shelf(pending ? '확인할 양식' : '킷'), found = kit => { try { const words = JSON.parse(fs.readFileSync(path.join(at, kit, '찾은 말.json'), 'utf8')); if (Array.isArray(words)) return words.every(w => typeof w === 'string') ? words : [...words.filter(w => typeof w === 'string'), '확인하지 못함'] } catch {} return ['확인하지 못함'] } // 읽지 못하면 있는 것으로 본다
    const kind = kit => { try { return JSON.parse(fs.readFileSync(path.join(at, kit, 'kit.json'), 'utf8')).서식 ? '서식' : '시험지' } catch { return '시험지' } }
    return fs.existsSync(at) ? fs.readdirSync(at).filter(n => !n.startsWith('.') && fs.existsSync(path.join(at, n, 'kit.json'))).map(kit => ({name: `${kit} (${kind(kit)})`, kit, found: found(kit)})) : []
  }
  #kit(name, pending = false) { const kit = this.kits(pending).find(k => k.name === name); return kit && this.#shelf(pending ? '확인할 양식' : '킷', kit.kit) }
  // 설정이 쓰는 한글 파일. 시험지 양식은 원안지 하나, 서식 설정은 서식마다 하나다.
  #kitForms(folder) {
    const kit = JSON.parse(fs.readFileSync(path.join(folder, 'kit.json'), 'utf8'))
    return (kit.form ? [kit.form.basename] : Object.values(kit.서식 || {}).map(spec => spec.파일)).filter(Boolean).map(file => path.basename(file))
  }
  // 파일의 글이나 이름이 바뀌면 설정에 적힌 파일 이름과 원안지의 내용 지문을 다시 맞춘다. 엔진은 지문이 다르면 조판하지 않는다. names는 #kitForms와 같은 차례다.
  #pin(folder, names, sha) {
    const file = path.join(folder, 'kit.json'), kit = JSON.parse(fs.readFileSync(file, 'utf8')), rest = [...names]
    if (kit.form) Object.assign(kit.form, {basename: rest[0], sha256: fs.existsSync(path.join(folder, rest[0])) ? hash(path.join(folder, rest.shift())) : sha ?? kit.form.sha256}) // 아직 없는 원안지의 지문은 도구가 뜬다
    else for (const spec of Object.values(kit.서식 || {})) if (spec.파일) spec.파일 = rest.shift()
    keep(file, JSON.stringify(kit, null, 2))
  }
  // 일의 도구가 등록을 마치고 부탁한 것. 그 일의 가명을 원래 글로 되돌려 넣고, AI에게 줄 글을 돌려준다. 찾은 말은 AI에게 돌려주지 않는다.
  async saveKit(desk, name, scope) {
    if (scope && path.isAbsolute(scope)) scope = path.basename(desk) // 구판 호출자가 넘긴 이름표 경로를 읽지 않는다
    const from = path.join(desk, '학교양식', name), to = this.#shelf('확인할 양식', name), fresh = this.#shelf('확인할 양식', `.새-${randomUUID()}`)
    if (!name || name.startsWith('.') || !fs.existsSync(path.join(from, 'kit.json'))) throw new WorkError('등록을 마친 양식이 없다.')
    const forms = this.#kitForms(from), files = ['kit.json', 'habits.json', 'rules.json'].filter(f => fs.existsSync(path.join(from, f)))
    if (!forms.length || forms.some(form => !fs.existsSync(path.join(from, form)))) throw new WorkError('등록을 마친 양식이 없다.')
    // 서식 설정은 칸을 다 짝짓기 전에도 맞다고 나올 수 있어, 이 일이 넣은 것은 이 일이 더 고친 뒤 다시 넣을 수 있다. 다른 일이나 교사가 넣은 같은 이름은 덮지 않는다.
    const mark = file => { try { return fs.readFileSync(path.join(file, '.넣음'), 'utf8') } catch { return '' } }, keys = Object.keys(JSON.parse(fs.readFileSync(path.join(from, 'kit.json'), 'utf8')).서식 || {}).join('\n')
    const occupied = () => {
      const earlier = fs.existsSync(to) ? to : this.#shelf('킷', name)
      return fs.existsSync(earlier) && !(keys && mark(from) && mark(from) === mark(earlier))
    }
    if (occupied()) return `학교 양식에 '${name}'이 이미 있어 그대로 두었다. 이 일에서는 지금 것을 쓴다. 바꿔 넣으려면 교사가 학교 양식 창에서 '${this.kits().find(k => k.kit === name)?.name || name}'를 뺀 뒤 다시 마친다.`
    const text = folder => files.map(f => fs.readFileSync(path.join(folder, f), 'utf8')).join('\n')
    fs.mkdirSync(path.join(fresh, '되돌린'), {recursive: true})
    try {
      const back = await this.guard.restore(scope, {name, keys, ...forms}, forms.map((form, n) => ({path: path.join(from, form), target: path.join(fresh, `${n}.hwpx`)})))
      if (back.texts.name !== name || back.texts.keys !== keys) return '양식 이름에 [학생1] 같은 가린 표시가 들어 있어 학교 양식에는 넣지 않았다. 이 일에서는 그대로 쓴다. 다른 일에서도 쓰려면 표시가 없는 이름으로 다시 등록한다.'
      const found = [], reals = forms.map((_, n) => path.basename(back.texts[n]))
      for (const [n, real] of reals.entries()) {
        fs.renameSync(path.join(fresh, `${n}.hwpx`), path.join(fresh, '되돌린', real))
        // 양식을 넣을 때와 같은 검사. 일마다 가린 사본을 만들 수 있는지 미리 보고, 사람이나 연락처로 보이는 말을 목록에 알린다.
        // 교사가 손으로 알려 준 말처럼 다시 찾지 못하는 것은 이 일의 이름표로 알아본다. 빠지면 다음 일에서 가려지지 않는다.
        const file = path.join(fresh, '되돌린', real), target = path.join(fresh, real)
        found.push(...(scope ? await this.#checkForm(file, target, [scope]) : (await document({do: 'form', path: file, target})).found))
      }
      fs.rmSync(path.join(fresh, '되돌린'), {recursive: true})
      for (const f of files) fs.copyFileSync(path.join(from, f), path.join(fresh, f))
      if (scope) fs.writeFileSync(path.join(fresh, '.살핌'), '') // 설정은 AI가 가린 글만 보고 적었다. 보호를 끈 일에서 온 것에는 실명이 있을 수 있다
      if (scope) await this.guard.extra(scope, 'mask', {back: true, files: files.map(f => path.join(fresh, f))})
      // 원안지에는 없고 설정에만 있던 가명이 되돌려진 말도 적어 두어, 다음 일에서 함께 가린다.
      if (scope) {
        const before = text(from), after = text(fresh)
        for (const {kind, real} of (await this.guard.review(scope)).pairs) if (kind !== this.guard.literalKind && after.includes(real) && !before.includes(real)) found.push(real)
      }
      this.#pin(fresh, reals); fs.writeFileSync(path.join(fresh, '찾은 말.json'), JSON.stringify([...new Set(found)]))
      if (occupied()) throw new WorkError('다른 일이 먼저 같은 이름으로 등록했다.')
      const id = mark(from) || randomUUID(); fs.writeFileSync(path.join(fresh, '.넣음'), id)
      fs.rmSync(to, {recursive: true, force: true}); fs.renameSync(fresh, to); fs.writeFileSync(path.join(from, '.넣음'), id)
      return '이 일에서는 바로 쓴다. 다른 일에서도 쓰려면 교사가 학교 양식 창에서 확인하고 넣어야 한다고 답에 한 줄로 알린다.'
    } finally { fs.rmSync(fresh, {recursive: true, force: true}) }
  }
  // 원안지와 설정을 한꺼번에 확인한다. 폴더 이름과 설정 키는 도구가 그대로 써야 한다.
  pendingKit(kit, hide = []) {
    const item = this.kits(true).find(k => k.kit === kit)
    if (!item) throw new WorkError('확인할 양식이 없습니다. 목록을 다시 열어 주세요.')
    const folder = this.#shelf('확인할 양식', kit), keys = new Set()
    const files = fs.readdirSync(folder).filter(f => f.endsWith('.json') && f !== '찾은 말.json')
    for (const file of files) JSON.parse(fs.readFileSync(path.join(folder, file), 'utf8'), function (key, value) {
      if (key && !Array.isArray(this)) keys.add(key)
      return value
    })
    return {text: JSON.stringify({양식: kit, 설정항목: [...keys]}), files: [...this.#kitForms(folder), ...files].map(f => path.join(folder, f)), hide: [...item.found, ...hide], looked: fs.existsSync(path.join(folder, '.살핌'))}
  }
  keepKit(kit, found) {
    const from = this.#shelf('확인할 양식', kit), to = this.#shelf('킷', kit)
    keep(path.join(from, '찾은 말.json'), JSON.stringify([...new Set(found)]))
    fs.rmSync(path.join(from, '.살핌'), {force: true})
    fs.mkdirSync(this.#shelf('킷'), {recursive: true})
    const old = this.kits().find(k => k.kit === kit)
    if (old) this.dropForm(old.name)
    fs.renameSync(from, to)
  }
  // 넣어 둔 시험지 양식과 서식 설정을 놓는다. 그 일에서 등록했거나 이미 놓은 같은 이름은 덮지 않는다. 보호를 끈 일에는 원래 글 그대로 놓는다.
  async #placeKits(work, folder, scope) {
    const placed = []
    for (const {kit, found} of work.id === 'main' ? [] : this.kits()) {
      // 가리기 전의 글이 AI 폴더에 놓이지 않게 앱의 자리에서 다 만든 뒤 옮긴다.
      const from = this.#shelf('킷', kit), to = path.join(folder, '학교양식', kit), fresh = this.#shelf('킷', `.놓는-${randomUUID()}`), half = path.join(folder, '학교양식', '.새-' + kit)
      if (fs.existsSync(to)) continue
      try {
        const forms = this.#kitForms(from), files = fs.readdirSync(from).filter(f => f.endsWith('.json') && f !== '찾은 말.json')
        fs.mkdirSync(fresh, {recursive: true})
        for (const f of files) fs.copyFileSync(path.join(from, f), path.join(fresh, f))
        if (work.protect) {
          const out = await this.guard.mask(scope, {marked: false, texts: {}, hide: found, files: forms.map(form => ({path: path.join(from, form), name: form, folder: fresh, form: true}))})
          await this.guard.extra(scope, 'mask', {files: files.map(f => path.join(fresh, f))})
          this.#pin(fresh, out.files.map(file => file.name))
          work.remask = true // 설정에만 있는 명단의 말도 발송 전에 다시 살핀다.
        } else for (const form of forms) fs.copyFileSync(path.join(from, form), path.join(fresh, form))
        fs.writeFileSync(path.join(fresh, '.놓음'), '') // 학교 양식에서 온 것. 일의 도구가 이 이름으로 다른 것을 등록하지 않는다
        fs.rmSync(half, {recursive: true, force: true}); fs.cpSync(fresh, half, {recursive: true}); fs.renameSync(half, to); placed.push(kit)
      } catch (error) { kitError(error) } finally { for (const made of [fresh, half]) fs.rmSync(made, {recursive: true, force: true}) }
    }
    return placed.length ? {name: '등록한 시험지 양식과 서식(AI가 필요할 때 씀)', text: placed.join('\n')} : null
  }
  // 컴시간알리미가 받아 둔 시간표. 교사 이름과 폴더만 적어 두고 볼 때마다 새로 읽는다.
  #clock() { return load(path.join(this.data, '시간표.json'), {}, () => this.lost.push('시간표')) }
  async timetable() {
    const {folder = '', teacher = ''} = this.#clock()
    try { return {...await document({do: 'timetable', folder, teacher}), teacher, picked: Boolean(folder)} } catch (error) {
      if (!(error instanceof WorkError)) throw error
      return {found: true, error: error.message, teachers: [], weeks: [], teacher, picked: Boolean(folder)} // 다른 폴더를 고를 수 있게 창은 연다
    }
  }
  // 수업을 바꿀 자리와 대신 들어갈 교사. 다른 교사의 시간표는 여기서만 견주고, 찾은 자리와 이름만 돌려준다.
  // scope가 있으면 찾은 이름을 그 일의 가명으로 바꾼 글을 받아, 실명은 엔진 밖으로 나오지 않는다.
  async swap({day, period, first, last}, scope) {
    const {folder = '', teacher = ''} = this.#clock(), ask = {picked: folder, teacher, day, period, first, last}
    const out = scope ? await this.guard.extra(scope, 'swap', {ask}) : await document({do: 'swap', ask})
    if (out.problem) throw new WorkError(out.problem)
    return out
  }
  async setTimetable({folder, teacher}) {
    const next = {...this.#clock(), ...(folder === undefined ? {} : {folder, teacher: ''}), ...(teacher === undefined ? {} : {teacher})}
    if (folder && !(await document({do: 'timetable', folder})).found) throw new WorkError('이 폴더에서 컴시간알리미 시간표를 찾지 못했습니다. 알리미를 설치한 폴더를 골라 주세요.')
    keep(path.join(this.data, '시간표.json'), JSON.stringify(next))
    return this.timetable()
  }
  // 교시마다 시작 시각('09:00')과 한 교시의 분. 알리미 파일에는 없어서 교사가 한 번 적는다. 오늘 화면이 지금과 다음 수업을 고르는 데만 쓴다.
  bells() { try { return JSON.parse(fs.readFileSync(path.join(this.data, '교시 시각.json'), 'utf8')) } catch { return null } } // 예전 꼴(시작 시각 목록)은 화면이 읽어 맞춘다(today.mjs bellsOf)
  fitBells({list, length}) {
    const starts = [].concat(list || []).slice(0, 8).map(t => String(t).trim()), minutes = Number(length)
    if (starts.some(t => t && !/^([01]?\d|2[0-3]):[0-5]\d$/.test(t)) || ![40, 45, 50].includes(minutes)) throw new WorkError('시각을 다시 골라 주세요.')
    while (starts.length && !starts.at(-1)) starts.pop()
    const written = starts.filter(Boolean).map(t => t.padStart(5, '0')) // 빈칸은 건너뛰고 적은 시각끼리 견준다
    if (written.some((t, k) => k && t <= written[k - 1])) throw new WorkError('뒤 교시가 앞 교시보다 늦게 시작해야 합니다.')
    return {starts: starts.map(t => t && t.padStart(5, '0')), length: minutes}
  }
  keepBells(next) { keep(path.join(this.data, '교시 시각.json'), JSON.stringify(this.fitBells(next))) }
  // 학교 안 AI 서버. 정했으면 이름과 연락처를 한 번 더 찾는 데만 쓴다. 되는지 먼저 해 보고 적는다.
  campus() { return load(path.join(this.data, '학교 AI.json'), null, () => this.lost.push('학교 AI')) }
  async setCampus({url, key, model}) {
    const file = path.join(this.data, '학교 AI.json'), turn = this.turns = (this.turns || 0) + 1
    if (!url) return keep(file, JSON.stringify({url: '', key: '', model: ''}))
    const old = this.campus(), same = old?.url && old.url.replace(/\/v1$/, '') === url.replace(/\/+$/, '').replace(/\/v1$/, ''), use = key || (same ? old.key : '') // 다른 서버에 앞 서버의 키를 보내지 않는다
    const found = await document({do: 'local', url, key: use, model})
    if (turn !== this.turns) throw new WorkError('그새 설정을 바꿔서 이 주소는 쓰지 않습니다.')
    keep(file, JSON.stringify({...found, key: use}))
  }
  // 나이스 학사일정. 인증키와 학교, 마지막으로 받은 일정을 이 PC에 적어 둔다. 인증키는 화면과 AI에게 주지 않는다.
  #year() { return load(path.join(this.data, '학사일정.json'), {}, () => this.lost.push('학사일정')) }
  #keepYear(year) { keep(path.join(this.data, '학사일정.json'), JSON.stringify(year)) }
  // 하루에 한 번 새로 받는다. 받지 못하면 지난번에 받은 것과 그 까닭을 함께 준다.
  // 말을 보내는 길(sending)에서는 받지 못한 뒤 10분 동안 다시 묻지 않는다. 나이스가 답하지 않으면 보내는 말마다 20초씩 기다리게 된다.
  async calendar(fresh, sending) {
    const year = this.#year(), today = new Date().toLocaleDateString('sv-SE'), show = (error, kind = 'other') => ({key: Boolean(year.key), school: year.school || null, at: year.at || null, events: year.events || [], ...(error && {error, kind})})
    if (!year.key || !year.school || !fresh && year.at && new Date(year.at).toLocaleDateString('sv-SE') === today) return show()
    if (sending && Date.now() < this.missed?.until) return show(this.missed.error, this.missed.kind)
    const start = Number(today.slice(0, 4)) - (today.slice(5) < '03-01' ? 1 : 0) // 이번 학년도와 다음 학년도
    const end = new Date(start + 2, 2, 0)
    try { year.events = await neis.events(year.key, year.school, `${start}-03-01`, `${start + 2}-02-${end.getDate()}`) } catch (error) {
      if (!(error instanceof WorkError)) throw error
      this.missed = {until: Date.now() + 600000, error: error.message, kind: error.kind}; return show(error.message, error.kind)
    }
    const newer = this.#year()
    if (newer.key !== year.key || newer.school?.code !== year.school.code) return this.calendar() // 받는 사이에 학교를 바꿨다
    year.at = now(); this.#keepYear(year)
    return show()
  }
  async findSchools({name, key}) {
    const year = this.#year(), use = key?.trim() || year.key
    if (!use) throw new WorkError('나이스 교육정보 개방포털에서 받은 인증키를 먼저 넣어 주세요.')
    const found = await neis.schools(use, name.trim())
    if (use !== year.key) this.#keepYear({...this.#year(), key: use}) // 받아졌으니 맞는 키다
    return found
  }
  async setSchool({office, code, name, place}) {
    const {key, school, at, events} = this.#year()
    this.#keepYear({key, school: {office, code, name, place}, ...(school?.code === code && {at, events})}) // 같은 학교면 새로 받지 못해도 받아 둔 것을 보인다
    return this.calendar(true)
  }
  // 교사가 적어 두는 맡은 일과 마감. 이 PC에 두고, 교사가 물을 때만 메인 대화가 가명으로 가려 읽는다(work.cjs #reply).
  duties() { return load(path.join(this.data, '맡은 일.json'), [], () => this.lost.push('맡은 일과 마감')) }
  // id가 있으면 준 것만 고치고, 없으면 새로 적는다. done은 끝낸 때이고 비우면 다시 남은 일이 된다. from은 대화로 적은 일의 번호로, 보호를 켠 일에서 적은 글을 보호를 끈 일에 보이지 않는 데 쓴다.
  keepDuty({id, text, due, done, from}) {
    const list = this.duties(), old = id && list.find(d => d.id === id), duty = old || {id: randomUUID(), text: '', due: '', done: ''}
    if (id && !old) throw new WorkError('그새 지운 일입니다.')
    if (text !== undefined) duty.text = String(text).trim().replace(/\s+/g, ' ').slice(0, 80)
    if (due !== undefined) duty.due = String(due)
    if (done !== undefined) duty.done = done ? duty.done || now() : ''
    if (from) duty.from = String(from)
    if (!duty.text) throw new WorkError('맡은 일을 적어 주세요.')
    if (duty.due && !realDay(duty.due)) throw new WorkError('마감 날짜를 다시 골라 주세요.')
    this.#keepDuties(old ? list : [...list, duty])
  }
  // 학교가 나눠 맡긴 업무(업무분장). 마감이 없고 한 해 내내 같아 목록에 섞지 않고 교사가 적은 글 그대로 둔다. 맡은 일처럼 교사가 물을 때만 가려 읽는다.
  charge() { const file = path.join(this.data, '업무분장.txt'); return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '' }
  // from은 대화로 적은 일의 번호로, 맡은 일의 from과 같게 쓴다. 파일에는 그 번호 아래에, 그 대화가 적기 전부터 있던 줄을 적어 둔다. 그 줄에는 from이 없다. 교사가 화면에서 고치면 파일은 그대로 둔다.
  chargeRows() {
    const file = path.join(this.data, '업무분장 적은 일.txt'), [from, ...own] = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n') : ['']
    return this.charge().split('\n').filter(line => line.trim()).map(text => ({text, from: own.includes(text) ? '' : from}))
  }
  keepCharge(text, from) {
    const file = path.join(this.data, '업무분장.txt'), clean = String(text).replace(/\r\n?/g, '\n').trim()
    if (clean.length > 4000) throw new WorkError('업무분장은 4,000자까지 적을 수 있습니다.')
    if (from) keep(path.join(this.data, '업무분장 적은 일.txt'), [from, ...this.chargeRows().filter(row => !row.from).map(row => row.text)].join('\n')) // 글보다 먼저 적는다
    keep(file, clean)
    if (from === '' || !clean) fs.rmSync(path.join(this.data, '업무분장 적은 일.txt'), {force: true})
  }
  // 업무분장표 파일의 줄들. 교사가 고를 때까지 화면에만 보이고 저장하지 않는다.
  async readCharge(file) {
    const {rows} = await document({do: 'charges', path: file}).catch(error => { throw error instanceof WorkError && error.message === '문서를 처리하지 못했습니다.' ? new WorkError('업무분장표를 읽지 못했습니다. 표에서 맡은 업무를 복사해 붙여 넣어 주세요.') : error })
    return rows
  }
  dropDuty(id) { this.#keepDuties(this.duties().filter(d => d.id !== id)) }
  #keepDuties(list) { keep(path.join(this.data, '맡은 일.json'), JSON.stringify(list, null, 1)) }
  // 왼쪽 목록 "내 페이지"에 붙인 것과 그 차례. base는 기본 메뉴(key = 메뉴 단추 id)의 바로가기, tool은 내 도구(key = 일 id와 도구 파일 이름)의 바로가기다.
  // 떼어도 자료는 지우지 않는다. 읽지 못하는 파일은 빈 목록으로 보고 덮어쓰지 않는다.
  pages() {
    const file = path.join(this.data, '페이지.json')
    if (!fs.existsSync(file)) return []
    let list
    try { list = JSON.parse(fs.readFileSync(file, 'utf8')) } catch { throw new WorkError('내 페이지 목록 파일을 읽지 못했습니다. 파일은 고치지 않고 그대로 두었습니다.') }
    return list.map(p => ({...p, id: pageIdOf(p.kind, p.key) || p.id})).filter(p => this.#stays(p.kind, p.id)) // 앞 판에서 붙인 도구 페이지도 지금의 id로 읽는다
  }
  #stays(kind, id) { return kind !== 'sample' || this.hasPageStore(id) } // 업무 견본은 적어 둔 기록이 있을 때만 남는다
  keepPages(list) {
    this.pages() // 읽지 못하는 파일은 덮어쓰지 않는다
    if ([].concat(list || []).length > 60) throw new WorkError('페이지는 60개까지 붙일 수 있습니다. 쓰지 않는 페이지를 먼저 떼어 주세요.')
    const seen = new Set(), pages = [].concat(list || []).map(p => {
      const kind = p?.kind, name = String(p?.name || '').trim().replace(/\s+/g, ' ').slice(0, 40)
      const key = ['base', 'sample'].includes(kind) ? String(p.key) : kind === 'tool' ? {work: String(p.key?.work || ''), name: String(p.key?.name || '')} : null
      if (kind === 'base' && !BASES.includes(key) || kind === 'sample' && !SAMPLES.includes(key) || kind === 'tool' && !(key.work && /\.html$/i.test(key.name)) || !key || !name) throw new WorkError('붙일 수 없는 페이지입니다.')
      const id = pageIdOf(kind, key) || (/^[\w-]{1,40}$/.test(p.id || '') && !seen.has(p.id) ? p.id : randomUUID())
      if (!this.#stays(kind, id)) throw new WorkError('붙일 수 없는 페이지입니다.')
      if (seen.has(id)) throw new WorkError('이미 붙인 페이지입니다.')
      seen.add(id)
      return {id, kind, key, name}
    })
    keep(path.join(this.data, '페이지.json'), JSON.stringify(pages, null, 1))
    // 도구·견본 페이지는 폴더에 무엇인지 적어 둔다. 떼어도 기록은 남고, 붙이기 화면의 "떼어 둔 페이지"에서 다시 찾는다
    for (const page of pages.filter(p => p.kind !== 'base')) { const dir = this.pageDir(page.id); fs.mkdirSync(dir, {recursive: true}); keep(path.join(dir, '정보.json'), JSON.stringify({kind: page.kind, key: page.key, name: page.name})) }
    return pages
  }
  pageIdOf(kind, key) { return pageIdOf(kind, key) }
  wasPage(id) { return this.pages().some(p => p.id === id) || fs.existsSync(path.join(this.pageDir(id), '정보.json')) } // 지금 붙어 있거나, 붙였다 뗀 페이지
  // 떼어 두었지만 기록이 남은 페이지
  detachedPages() {
    const root = path.join(this.data, '페이지'), on = new Set(this.pages().map(p => p.id))
    if (!fs.existsSync(root)) return []
    return fs.readdirSync(root).filter(id => /^[ts][0-9a-f]{16}$/.test(id) && !on.has(id)).flatMap(id => {
      try { const {kind, key, name} = JSON.parse(fs.readFileSync(path.join(root, id, '정보.json'), 'utf8')); return pageIdOf(kind, key) === id && this.#stays(kind, id) ? [{id, kind, key, name}] : [] } catch { return [] }
    })
  }
  // 도구·견본 페이지의 기록. 페이지마다 따로 두어 일을 지워도 남고, 다른 페이지나 도구는 읽지 못한다. AI에게는 주지 않는다.
  // 도구.html: 페이지에 띄울 코드의 사본(만든 일을 지워도 띄울 수 있게). 저장소.json: 페이지가 브라우저 저장소(localStorage)에 적은 것.
  // 저장할 때마다 바로 앞의 저장소를 하나 남겨, 고친 도구가 적은 것을 망가뜨려도 되살릴 수 있게 한다. 읽지 못하면 남긴 것을 덮지 않고 페이지를 띄우지 않는다.
  pageDir(id) { if (!/^[ts][0-9a-f]{16}$/.test(String(id))) throw new WorkError('없는 페이지입니다.'); return path.join(this.data, '페이지', id) }
  pageOf(kind, key) { const id = pageIdOf(kind, key); return this.pages().find(p => p.id === id) || null }
  sample(key) { if (!SAMPLES.includes(key)) throw new WorkError('없는 견본입니다.'); const read = name => fs.readFileSync(path.join(__dirname, 'samples', name), 'utf8'); return read(`${key}.html`).replace('/*공통 모양*/', () => read('공통.css')).replace('/*공통*/', () => read('공통.js')) } // 도구는 파일 하나로 띄우므로 함께 쓰는 것을 넣어 준다
  pageCode(id) { const file = path.join(this.pageDir(id), '도구.html'); return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null }
  keepPageCode(id, html) { const dir = this.pageDir(id), file = path.join(dir, '도구.html'); if (this.pageCode(id) === html) return; fs.mkdirSync(dir, {recursive: true}); if (this.pageCode(id) !== null && this.hasPageStore(id)) put(path.join(dir, '저장소.json'), path.join(dir, `저장소 ${Date.now()}.json`)); /* 고친 도구가 앞 기록을 읽지 못해 새로 적어도 되찾을 수 있다 */ keep(file, html) }
  hasPageStore(id) { return fs.existsSync(path.join(this.pageDir(id), '저장소.json')) }
  pageStore(id) {
    const file = path.join(this.pageDir(id), '저장소.json')
    if (!fs.existsSync(file)) return {}
    let kept
    try { kept = JSON.parse(fs.readFileSync(file, 'utf8')) } catch (error) { console.error(error); throw new WorkError('이 페이지에 적어 둔 것을 읽지 못했습니다. 앞에 적은 것은 페이지 폴더에 남아 있습니다("저장소 이전.json").') }
    return Object.fromEntries(Object.entries(kept).filter(([, v]) => typeof v === 'string'))
  }
  // 새로 적을 때마다 바로 앞에 저장된 것을 하나 남긴다
  keepPageStore(id, kept) {
    const dir = this.pageDir(id), file = path.join(dir, '저장소.json'); fs.mkdirSync(dir, {recursive: true})
    if (fs.existsSync(file)) fs.copyFileSync(file, file.replace(/\.json$/, ' 이전.json'))
    keep(file, JSON.stringify(kept))
  }
  // 페이지를 뗀 뒤 그 기록까지 지운다. 붙어 있는 페이지는 지우지 않는다.
  dropPageData(id) { if (this.pages().some(p => p.id === id)) throw new WorkError('붙어 있는 페이지는 먼저 떼어 주세요.'); fs.rmSync(this.pageDir(id), {recursive: true, force: true}) }
  // 교사가 넣어 둔 학생 명단. 출석부나 명렬표에서 이름과 학번만 읽어 이 PC에만 두고, AI가 보는 폴더에는 놓지 않는다.
  // 보낼 때 엔진이 글에 실제로 나온 이름만 그 일의 이름표에 더한다. 되돌릴 때는 일의 이름표를 쓰므로 명단을 빼도 지난 일은 그대로다.
  rosterFile() { return path.join(this.data, '학생 명단.json') }
  rosterMark() { return fs.existsSync(this.rosterFile()) ? hash(this.rosterFile()) : '' } // 명단이 바뀌면 달라진다
  roster() {
    const text = read(this.rosterFile())
    if (text === null) return {lists: [], words: []}
    try { const {lists = [], words = []} = JSON.parse(text); return {lists, words} } catch { throw new WorkError(NO_ROSTER) }
  }
  listed() { const {lists, words} = this.roster(); return {lists: lists.map(l => ({...l, old: !thisYear(l)})), words} } // 화면에 보일 명단. old: 지난 학년도 것
  // 깨진 명단은 비우고 넘어가지 않는다. 교사가 명단을 다시 넣을 때까지 보호를 켠 일은 보내지 않는다.
  rosterBroken() { try { this.roster(); return false } catch (error) { return error.message === NO_ROSTER } }
  #keepRoster({lists, words}) {
    const file = this.rosterFile()
    if (!lists.length && !words.length) return fs.rmSync(file, {force: true})
    keep(file, JSON.stringify({주의: '실명이 든 파일입니다. 다른 사람이나 AI에게 보내지 마세요.', lists, words}, null, 1))
  }
  // 파일을 읽어 교사에게 먼저 보인다. 교사가 넣으라고 해야 넣는다.
  async readRoster(file) {
    const out = await document({do: 'roster', path: file}).catch(error => { throw error instanceof WorkError && error.message === '문서를 처리하지 못했습니다.' ? new WorkError('명단을 읽지 못했습니다. 암호가 걸려 있으면 풀고 엑셀에서 xlsx로 저장해 다시 넣어 주세요.') : error })
    return this.read = {id: randomUUID(), name: path.basename(file), ...out}
  }
  // 같은 이름의 파일을 다시 넣으면 새것으로 바꾼다. 새 학년에 같은 이름으로 받은 출석부를 넣으면 된다. 같은 학년도인데 앞 명단의 학생이 반도 들어 있지 않으면 다른 반 것이라 함께 둔다.
  keepRoster(id) {
    const read = this.read
    if (read?.id !== id) throw new WorkError('다시 골라 주세요.')
    const broken = this.rosterBroken(), {lists, words} = broken ? {lists: [], words: []} : this.roster()
    if (broken) aside(this.rosterFile(), fs.copyFileSync) // 새 명단을 적을 때까지 제자리에 둔다. 먼저 옮기면 적지 못했을 때 명단이 없는 것이 되어 이름이 그대로 나간다
    const year = yearNow(), {name, group, people} = read, names = new Set(people.map(p => p.name))
    const old = l => same(l.name, name) && !(thisYear(l) && l.people.filter(p => names.has(p.name)).length * 2 < l.people.length)
    this.#keepRoster({lists: [...lists.filter(l => !old(l)), {id, name, group, at: now(), year, people}], words})
    this.read = null
    return {replaced: lists.some(old)}
  }
  dropRoster(id) { const {lists, words} = this.roster(); this.#keepRoster({lists: lists.filter(l => l.id !== id), words}) }
  // 별명처럼 명단에 없지만 늘 바꿔 보낼 말.
  keepWord(word, on = true) {
    const name = String(word).trim(), {lists, words} = this.roster()
    if (on && (name.length < 2 || name.length > 40)) throw new WorkError('한 글자는 다른 낱말까지 가려져 넣지 않습니다. 두 글자부터 40자까지 적어 주세요.')
    this.#keepRoster({lists, words: [...words.filter(w => w !== name), ...(on ? [name] : [])]})
  }
  // 받아 둔 학사일정만 본다. 나이스에 새로 묻지 않고, 인증키는 주지 않는다.
  keptCalendar() { try { const {school, at, events} = this.#year(); return at ? {school: school.name, at, events} : null } catch { return null } } // 곁들이는 것이라 읽지 못하면 없이 보인다
  // 날짜와 숫자, 도구가 찾는 키는 그대로 두고 글만 일의 이름표로 가린다. 보낸 내용도 같은 사본에서 뽑는다.
  async #schedule(work, file, data, known, {marked = false, seen = false} = {}) {
    if (work.protect) {
      const fields = []
      data = JSON.parse(JSON.stringify(data), function (key, value) {
        if (typeof value === 'string' && !['at', 'day', 'monday'].includes(key)) fields.push([this, key])
        return value
      })
      const {texts, added} = await this.guard.mask(work.id, {...known, marked, seen, texts: fields.map(([row, key]) => row[key])})
      fields.forEach(([row, key], i) => { row[key] = texts[i] })
      if (added.length && work.id !== 'main') work.remask = true
    }
    const text = JSON.stringify(data)
    if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text) return null
    fs.writeFileSync(file, text)
    return data
  }
  async #placeCalendar(work, folder, known) {
    const file = path.join(folder, '학사일정.json'), {school, at, events, error} = await this.calendar(false, true)
    if (!at) return fs.rmSync(file, {force: true}), null
    const copy = await this.#schedule(work, file, {school: school.name, at: new Date(at).toLocaleString('sv-SE'), events, ...(error && {error})}, known, {seen: true}) // 나이스에 공개된 글이라 이미 아는 이름만 가린다. 새로 찾으면 '신정'이 학생이 된다
    return copy && {name: '학사일정(AI가 필요할 때 봄)', text: `${copy.school}\n` + copy.events.map(e => `${e.day} ${e.name}${e.note ? ' ' + e.note : ''}`).join('\n')}
  }
  // 시간표와 학사일정, 시험지 양식을 놓고, 새로 놓은 것을 나간 내용에 남기게 돌려준다.
  // 일하는 중에 새로 안 이름을 이미 놓인 양식에도 가린다. 그 일에서 고친 설정을 잃지 않게 놓인 것의 사본을 앱의 자리에서 고쳐 바꿔 놓는다.
  // 가리지 못한 양식은 지우지 않고 AI 폴더 밖(park)으로 치운다. 양식 하나 때문에 일이 막히지 않고, AI 폴더에는 다 가린 것만 남는다.
  // 치운 것 가운데 이 일에서 만든 양식의 자리를 돌려준다. 학교 양식에서 놓은 것(.놓음)은 다시 놓인다.
  async remask(folder, scope, park) {
    const parked = []
    const at = path.join(folder, '학교양식'), all = (dir, sub = '') => fs.readdirSync(path.join(dir, sub), {withFileTypes: true}).flatMap(e => e.isDirectory() ? all(dir, path.join(sub, e.name)) : [path.join(sub, e.name)])
    const dirs = sub => fs.existsSync(path.join(at, sub)) ? fs.readdirSync(path.join(at, sub)).filter(n => fs.statSync(path.join(at, sub, n)).isDirectory()).map(n => path.join(sub, n)) : []
    // 바꿔 놓다 끊겨 남은 것. 제자리가 비었으면 옛 것을 되돌려 놓고, 아니면 지운다
    for (const left of [...dirs(''), ...dirs('.초안')].filter(n => /^\.(새|옛)-/.test(path.basename(n)))) {
      const home = path.join(at, path.dirname(left), path.basename(left).slice(3))
      if (path.basename(left).startsWith('.옛-') && !fs.existsSync(home)) fs.renameSync(path.join(at, left), home); else fs.rmSync(path.join(at, left), {recursive: true, force: true})
    }
    for (const kit of [...dirs(''), ...dirs('.초안')].filter(n => n !== '.초안')) { // 등록하고 있는 것(.초안)도 하나씩 본다
      const to = path.join(at, kit), fresh = this.#shelf('킷', `.다시-${randomUUID()}`), half = path.join(path.dirname(to), '.새-' + path.basename(to)), away = () => { fs.mkdirSync(park, {recursive: true}); fs.cpSync(to, path.join(park, `${path.basename(kit)}-${randomUUID()}`), {recursive: true}); fs.rmSync(to, {recursive: true, force: true}) }
      let done = false
      try {
        fs.cpSync(to, fresh, {recursive: true})
        const config = path.join(fresh, 'kit.json')
        let forms = [], settings
        try { forms = this.#kitForms(fresh); settings = JSON.parse(fs.readFileSync(config, 'utf8')) } catch {}
        // 설정 키는 도구가 찾는 이름이다. 글과 숫자 값만 순서대로 가린 뒤 같은 자리에 채운다.
        const setting = v => typeof v === 'string' || typeof v === 'number'
        if (settings) {
          const values = [], keys = new Set([path.basename(kit)])
          JSON.stringify(settings, function (key, v) {
            if (key && !Array.isArray(this)) keys.add(key)
            if (setting(v)) values.push(v)
            return v
          })
          // 구조를 복원할 때 명단의 이름까지 되살아날 수 있으면 양식 전체를 치운다.
          if (!(await this.guard.scan([...keys], [...keys])).clean) continue
          fs.writeFileSync(config, JSON.stringify(values))
        }
        const files = all(fresh).filter(f => /\.(hwpx|xlsx|pptx|json|md|txt|csv)$/i.test(f)).map(f => path.join(fresh, f))
        const {changed, moved} = await this.guard.reapply(scope, files)
        if (changed.length) {
          if (settings) {
            const values = JSON.parse(fs.readFileSync(config, 'utf8'))
            let i = 0
            fs.writeFileSync(config, JSON.stringify(settings, (_, v) => setting(v) ? values[i++] : v, 2))
          }
          const masked = settings ? this.#kitForms(fresh) : []
          const names = forms.map((name, i) => {
            const old = path.join(fresh, name), next = moved.get(old)
            if (!next) return masked[i]
            if (!Object.hasOwn(settings.서식 || {}, path.parse(name).name)) return path.basename(next)
            // 서식 키와 같은 이름으로 읽는 파일은 키와 함께 유지한다.
            fs.renameSync(next, old)
            return name
          })
          if (names.length) this.#pin(fresh, names, settings.form?.sha256)
          fs.cpSync(fresh, half, {recursive: true}); away(); fs.renameSync(half, to) // 다 만든 뒤 한 번에 바꿔 놓는다
        }
        done = true
      } catch (error) { done = true; kitError(error); done = false } finally { // 가리개가 꺼져 가리지 못한 것은 그대로 둔다. 오류가 올라가 보내기를 멈추고, 다음 말을 보내기 전에 다시 가린다
        for (const made of [fresh, half]) fs.rmSync(made, {recursive: true, force: true})
        if (!done && fs.existsSync(to)) { if (!fs.existsSync(path.join(to, '.놓음'))) parked.push(kit); away() } // 치우지도 못하면 가리지 않은 것이 AI 폴더에 남으므로 그때만 오류가 올라가 보내기를 멈춘다
      }
    }
    return parked
  }
  async place(work, folder, scope, known) { return (await Promise.all([this.#placeTimetable(work, folder, known), this.#placeCalendar(work, folder, known), this.#placeKits(work, folder, scope)])).filter(Boolean) }
  // 고른 교사의 시간표만 AI가 볼 수 있게 놓는다. 교사 이름과 다른 교사의 시간표는 넣지 않는다(수업을 바꿀 자리는 swap이 이 PC에서 찾아 준다).
  async #placeTimetable(work, folder, known) {
    const file = path.join(folder, '시간표.json'), owner = JSON.stringify(this.#clock())
    if (work.clock !== owner) { fs.rmSync(file, {force: true}); work.clock = owner }
    if (!this.#clock().teacher) return null
    const found = await this.timetable()
    if (found.error && (!work.protect || !fs.existsSync(file))) return null
    if (!found.error && !found.weeks.length) return fs.rmSync(file, {force: true}), null
    // 알리미가 쓰는 중이면 같은 교사의 지난번 사본에서 기존 가명은 보존하고 새로 알게 된 말만 더 가린다.
    const data = found.error ? JSON.parse(fs.readFileSync(file, 'utf8')) : {at: new Date(found.at).toLocaleString('sv-SE'), weeks: found.weeks}
    const copy = await this.#schedule(work, file, data, known, {marked: Boolean(found.error)})
    if (!copy) return null
    const days = '월화수목금'
    return {name: '시간표(AI가 필요할 때 봄)', text: copy.weeks.filter(w => w.known).map(w => `${w.monday} 주\n` + w.lessons.map(l => `${days[l.day - 1]} ${l.period}교시 ${l.subject} ${l.class}${l.gone ? ' (빠짐)' : l.from ? ' (옮겨 옴)' : ''}`).join('\n')).join('\n\n')}
  }
}

module.exports = {School, realDay}
