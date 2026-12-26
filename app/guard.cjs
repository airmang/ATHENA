// 가리개 하나를 켜 두고 요청과 답을 주고받는다. 같은 일의 요청은 차례로, 다른 일의 요청은 함께 보낸다. 실제 값이 있는 답과 stderr는 기록하지 않는다.
const {spawn} = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const {textual} = require('./intake.cjs')
const {ENGINE, PYTHON, WorkError, hash, hashOf, patient, read, load, document} = require('./document.cjs')

// sending: AI에 보내려던 것인지. 보내기 전 살피기나 AI가 답한 뒤의 되돌리기에서는 보내지 않았다고 하지 않는다.
const failure = (code = -32008, sending = true) => Object.assign(new WorkError(code === -32006
  ? '살펴본 뒤에 자료나 이 일이 바뀌었습니다. 다시 확인해 주세요.'
  : `개인정보를 ${sending ? '확인할 수 없어 보내지 않았습니다' : '확인하지 못했습니다'}. 자료를 살펴보고 다시 시도해 주세요.`), {guard: true, code})
const NO_ROSTER = '학생 명단 파일이 깨져 이름을 가릴 수 없어 보내지 않았습니다. "학생 명단"에서 명단을 다시 넣어 주세요.'
const hold = (child, on) => { for (const part of [child, child.stdin, child.stdout]) part[on ? 'ref' : 'unref']?.() }
// 앱 안의 필드명은 보내지 않는다. 답은 요청 때의 차례로 다시 맞춘다.
const encode = texts => Object.fromEntries(Object.values(texts).map((text, n) => ['t' + n, text]))
function decode(texts, result) {
  return Object.fromEntries(Object.keys(texts).map((key, n) => {
    const text = result?.['t' + n]
    if (typeof text !== 'string') throw failure()
    return [key, text]
  }))
}

const placeholder = /\[(\p{L}+)([1-9][0-9]{0,5})\]/gu
const given = /^\[(학생|교사|보호자)이름([1-9][0-9]{0,5})\]$/
// 생년월일은 해만 가려 [생년1]-07-09로 나간다(privacy.py shown_as). 교사에게 보일 때 쓰게 짝에 나간 글을 적는다. 규격의 답에는 표시만 있다
const sending = review => ({...review, pairs: review.pairs.map(p => /^\[생년\d+\]$/.test(p.fake) ? {...p, sent: p.fake + p.real.slice(p.real.search(/\D|$|(?<=\d)\d{4}(?!\d)/))} : p)})
// 실제 가린 표시만 센다. 한국 학교의 성을 뗀 표시는 같은 사람으로 묶는다.
function masked(known, texts) {
  const seen = new Set()
  for (const text of texts) for (const [mark] of text.matchAll(placeholder))
    if (known.has(mark)) seen.add(mark.replace(given, '[$1$2]'))
  return seen
}
function tally(added, literalKind) {
  const count = new Map()
  for (const fake of added) {
    const kind = fake.slice(1).replace(/\d+\]$/, '')
    if (kind !== literalKind && !given.test(fake)) count.set(kind, (count.get(kind) || 0) + 1)
  }
  return Object.fromEntries(count)
}

class Guard {
  constructor(root, {athena = true, underlineTimeout = 15000, command, invalidate = () => {}, torn = () => ''} = {}) {
    this.command = command
    this.invalidate = invalidate
    this.torn = torn // 이름표가 깨진 일의 번호 → 교사에게 할 말
    this.literalKind = null
    this.athena = athena
    this.underlineTimeout = underlineTimeout
    this.root = root
    this.lines = new Map() // 일마다 마지막 차례
    this.active = new Set() // 아직 끝나지 않은 모든 차례
    this.busy = new Set() // 그 가운데 지금 하는 것. 어느 일의 것인지 적는다
    this.whole = Promise.resolve() // 혼자 해야 하는 일(명단 바꾸기, 끄기)의 마지막 차례
    this.mark = this.asked = null // 가리개가 배운 명단과, 배우라고 줄 세운 명단
    this.waiting = new Map() // 보낸 요청 번호 → 답을 받을 곳
    this.number = 0
    this.old = new Map()
  }
  legacy(scope, file) { this.old.set(scope, file) }

  async #start(reading) {
    const home = path.join(this.root, '..', '가리개')
    // 도중에 꺼진 가리개가 남긴 임시 자리에는 실제 이름이 있다
    if (fs.existsSync(home)) for (const name of fs.readdirSync(home)) if (/^(draft-|tmp)/.test(name)) try { fs.rmSync(path.join(home, name), {recursive: true, force: true}) } catch (error) { console.error(error) }
    load(path.join(home, 'teach.json'), null) // 깨졌으면 치운다. 여기에 든 것은 켤 때마다 다시 알려 주는 명단의 자리뿐이다
    const [program, ...args] = this.command || [PYTHON, '-B', path.join(ENGINE, 'guard.py'), '--home', home, ...(this.athena ? ['--athena-root', this.root] : [])]
    const child = this.child = spawn(program, args, {windowsHide: true, stdio: ['pipe', 'pipe', 'ignore']})
    this.opened = new Set()
    this.ignored = new Set() // 이번 프로세스에서 기한이 지난 밑줄 요청
    this.mark = this.mark ? 'pending' : null // 이전 명단은 다시 가르치거나 해제할 때까지 미확인
    let buffer = ''
    const lost = this.lost = () => {
      if (this.child !== child) return
      this.child = null
      child.kill()
      for (const answer of [...this.waiting.values()]) answer(null)
    }
    child.on('error', lost); child.on('close', lost); child.stdin.on('error', lost); child.stdout.on('error', lost)
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', chunk => {
      if (this.child !== child) return
      buffer += chunk
      const lines = buffer.split('\n')
      buffer = lines.pop()
      for (const line of lines) {
        let message
        try { message = JSON.parse(line) } catch { return lost() }
        if (message?.jsonrpc !== '2.0') return lost()
        if (this.ignored.delete(message.id)) continue
        if (!this.waiting.has(message.id)) return lost()
        this.waiting.get(message.id)(message)
      }
    })
    const out = await this.#rpc('initialize', {protocol: '0.3', host: {name: 'athena', version: '1'}, profiles: ['ko-school', 'basic']}).catch(error => { lost(); throw error })
    if (out.protocol !== '0.3' || typeof out.profile !== 'string' || !Array.isArray(out.features) ||
        !Array.isArray(out.kinds) || typeof out.literal_kind !== 'string' || !out.kinds.includes(out.literal_kind) ||
        out.features.includes('files') && !Array.isArray(out.formats) ||
        out.extensions !== undefined && !Array.isArray(out.extensions)) { lost(); throw failure() }
    this.features = new Set(out.features)
    this.formats = new Set(out.formats)
    this.literalKind = out.literal_kind
    this.kinds = new Set(out.kinds)
    this.extensions = new Set(out.extensions)
    if (!reading) await this.#teach()
  }
  #need(feature) {
    if (this.features.has(feature)) return
    const what = {files: '파일 가리기', review: '가린 내용 확인', known: '다른 일의 이름표 사용',
      teach: '학생 명단 적용', reapply: '사본 다시 가리기', scan: '기억과 스킬 검사'}
    throw Object.assign(new WorkError(`이 가리개는 ${what[feature]} 기능을 지원하지 않아 보내지 않았습니다.`), {guard: true, code: -32010})
  }
  #files(files) {
    if (!files.length) return
    this.#need('files')
    if (files.some(f => !this.takes(f.path))) throw failure(-32004)
    return files
  }
  // 이 가리개가 가릴 수 있는 파일인지. 아테나의 가리개는 모르는 확장자도 내용이 글이면 가린다.
  takes(file) { return this.formats.has(path.extname(file).toLowerCase()) || this.extensions.has('athena/text@1') && textual(file) }
  #require(method) {
    const messages = {
      table: '이 가리개에서는 가린 표의 줄을 정렬하거나 학번을 나눌 수 없습니다.',
      legacy: '이 가리개에서는 옛 이름표를 옮길 수 없습니다.',
      export: '이 가리개에서는 다른 PC로 이름표를 내보낼 수 없습니다.',
      copy: '이 가리개에서는 이름표를 새 일로 옮길 수 없습니다.',
      mask: '양식 설정의 개인정보를 보호할 수 없어 보내지 않았습니다.',
      swap: '이 가리개에서는 다른 교사의 이름을 가릴 수 없어 시간표를 견주지 않았습니다.',
      free: '이 가리개에서는 이미 가려 보낸 이름을 풀 수 없습니다.'
    }
    if (!Object.hasOwn(messages, method)) throw failure()
    if (!this.extensions.has('athena/' + method + '@1'))
      throw Object.assign(new WorkError(messages[method]), {guard: true})
  }
  #rpc(method, params) {
    return new Promise((resolve, reject) => {
      const child = this.child
      if (!child) return reject(failure())
      const id = ++this.number, line = JSON.stringify({jsonrpc: '2.0', id, method, params}) + '\n'
      if (method === 'athena/underline') this.underlineId = id
      const timer = method === 'athena/underline' ? setTimeout(() => {
        this.waiting.delete(id)
        this.ignored.add(id)
        resolve({spans: []}) // busy로 답하면 화면이 같은 밑줄을 바로 다시 요청한다.
      }, this.underlineTimeout) : setTimeout(() => {
        if (this.child === child) this.child = null
        child.kill()
        for (const answer of [...this.waiting.values()]) answer(null)
      }, 600000) // 큰 표와 학교 AI(60초)가 겹쳐도 끊지 않게 넉넉히. 답이 없으면 보내지 않는다
      this.waiting.set(id, reply => {
        clearTimeout(timer)
        this.waiting.delete(id)
        // 답을 잃으면 다음 성공의 added가 비어도 이전 검사를 재사용할 수 없다.
        if ((method === 'commit' || method === 'athena/swap' || method === 'mask' && !params.draft) && (!reply || reply.result?.added?.length))
          this.invalidate(params.scope, !reply)
        if (!reply || reply.error || !reply.result || typeof reply.result !== 'object') reject(reply?.error?.code === -32008 && this.#torn(params) || failure(reply?.error?.code, params.draft !== true))
        else resolve(reply.result)
      })
      child.stdin.write(line)
    })
  }
  // 이름표가 깨진 일이 있어 가리지 못했으면 어느 일인지와 풀 길을 말한다. 일의 제목에는 이름이 있을 수 있다. 오류의 글은 도구를 거쳐 AI에게도 가므로 제목은 교사에게 보일 때만 쓰는 torn에 둔다(document.cjs의 reason).
  #torn({scope, known = []}) {
    try {
      const id = [scope, ...known].find(id => { try { JSON.parse(read(path.join(this.root, '..', '가리개', 'scopes', hashOf(id), 'book.json')) ?? read(path.join(this.root, id, '이름표.json'))) } catch (error) { if (error instanceof SyntaxError) return true; throw error } })
      return id && Object.assign(new WorkError('이름표 파일이 깨진 일이 있어 이름을 확인할 수 없어 멈췄습니다.'), {guard: true, torn: this.torn(id)})
    } catch (error) { console.error(error) }
  }
  // 긴 자료를 가리는 동안 다른 일의 짧은 확인이 기다리지 않게, 건드리는 일(scopes)이 겹칠 때만 줄을 세운다. null이면 혼자 한다.
  #line(scopes, job) {
    const before = scopes ? [this.whole, ...scopes.map(scope => this.lines.get(scope))] : [...this.active]
    const turn = Promise.all(before).then(async () => {
      const now = {scope: scopes?.[0]}
      this.busy.add(now)
      try { return await job() } finally { this.busy.delete(now) }
    }), end = turn.catch(() => {}).then(() => {
      this.active.delete(end)
      for (const scope of scopes || []) if (this.lines.get(scope) === end) this.lines.delete(scope)
      if (!this.active.size && !this.reading && this.child) hold(this.child, false)
    })
    this.active.add(end)
    if (scopes) for (const scope of scopes) this.lines.set(scope, end)
    else this.whole = end
    return turn
  }
  #roster() {
    const file = path.join(this.root, '..', '학생 명단.json')
    return fs.existsSync(file) ? {file, mark: patient(() => hash(file))} : {file: '', mark: ''}
  }
  async #on(reading = false) {
    if (this.child && !this.starting) hold(this.child, true)
    else await (this.starting ||= this.#start(reading).finally(() => { this.starting = null }))
  }
  async #teach() {
    const {file, mark} = this.#roster()
    if (this.mark === mark) return
    // 직전에 가르친 명단을 지운 경우에는 가리개를 다시 켰어도 해제한다.
    // 앱을 새로 켰을 때(mark가 null)는 전에 가르친 명단이 가리개에 남았을 수 있어 빈 명단도 알린다.
    if (file || this.mark || this.mark === null && this.features.has('teach')) {
      this.#need('teach')
      const text = file && read(file)
      if (file) try { JSON.parse(text) } catch { throw this.why = Object.assign(new WorkError(NO_ROSTER), {guard: true}) } // 까닭을 이미 적었으므로 번호를 붙이지 않는다. 번호가 있으면 부른 쪽이 보통 안내로 바꿔 적는다
      await this.#rpc('teach', {roster: file})
    }
    this.mark = mark; this.why = null
  }
  // 명단이 바뀌었으면 배우는 차례를 먼저 세우고, 받은 순서대로 바로 줄을 세운다. 명단이 바뀌면 모든 일의 이름표가 달라지므로 다른 일이 없을 때 배운다.
  #run(scopes, job) {
    let mark
    try { ({mark} = this.#roster()) } catch (error) { return Promise.reject(error) }
    if (this.asked !== mark) {
      this.asked = mark
      this.#line(null, async () => { await this.#on(); await this.#teach() }).catch(() => { this.asked = null })
    }
    return this.#line(scopes, async () => {
      try { await this.#on() } catch (error) { this.asked = null; throw error }
      if (mark) this.#need('teach')
      if (this.mark !== mark && this.mark !== this.#roster().mark) { this.asked = null; throw this.why || failure() } // 명단을 배우지 못한 채로는 가리지 않는다. 다음 요청은 다시 배우고 시작한다
      return job()
    })
  }
  async underline(ask) {
    if (this.active.size || this.reading || this.child && this.ignored.size) return {busy: true}
    this.reading = true
    try {
      if (!this.child) this.asked = null // 처음 켠 것이 밑줄이면 다음 보낼 때 명단을 배운다
      await this.#on(true)
      if (this.active.size) return {busy: true}
      if (!this.extensions.has('athena/underline@1')) return {spans: []}
      return await this.#rpc('athena/underline', {...ask, old: Object.fromEntries(this.old), relist: this.mark !== this.#roster().mark})
    } finally {
      this.reading = false
      if (!this.active.size && this.child) hold(this.child, false)
    }
  }
  // 멈춘 일의 계산을 그만둔다. 가리개는 하던 계산을 도중에 그만두지 못하므로 끄고, 다음 요청이 새로 켠다. 다른 일도 쓰고 있으면 끄지 않는다.
  quit(scope) { if (this.busy.size && [...this.busy].every(now => now.scope === scope)) this.lost?.() }
  close() {
    return this.#line(null, () => {
      if (this.child) { this.child.stdin.end(); hold(this.child, false); this.child = null }
      for (const answer of [...this.waiting.values()]) answer(null)
    })
  }
  async #open(scope) {
    if (this.opened.has(scope)) return
    if (this.old.has(scope) && fs.existsSync(this.old.get(scope))) {
      this.#require('legacy')
      await this.#rpc('athena/legacy', {scope, path: this.old.get(scope)})
    }
    const {created} = await this.#rpc('scope/open', {scope})
    // 옮긴 뒤에도 같은 자리에 판 표시가 남는다. 기존 범위는 그대로 이어 쓴다.
    if (created && !this.extensions.has('athena/legacy@1') && fs.existsSync(path.join(this.root, scope, '이름표.json'))) {
      await this.#rpc('scope/delete', {scope})
      this.#require('legacy')
    }
    this.opened.add(scope)
  }
  #call(scope, method, params = {}) {
    return this.#run([scope], async () => {
      await this.#open(scope)
      if (method === 'restore') params.files = this.#files(params.files)
      else this.#need('review')
      return this.#rpc(method, {...params, scope})
    })
  }
  // still: 차례를 기다린 뒤에도 할 일인지. 그 사이 교사가 멈췄으면 여기서 예외를 던져 하지 않는다.
  extra(scope, method, params, still = () => {}) {
    return this.#run([scope], async () => {
      this.#require(method)
      await this.#open(scope)
      // 밑줄은 전용 스레드에서 한다. 일반 일꾼 넷이 모두 바쁘면 멈출 수 있게 여기서 기다린다.
      while (this.waiting.size - Number(this.waiting.has(this.underlineId)) >= 4) await new Promise(resolve => setTimeout(resolve, 50))
      still()
      return this.#rpc('athena/' + method, {...params, scope})
    })
  }
  review(scope, draft) { return this.#read(async () => sending(await this.#call(scope, 'review', {draft}))) }
  async commit(scope, draft) { const out = await this.#call(scope, 'commit', {draft}); return {...out, count: tally(out.added, this.literalKind)} }
  discard(scope, draft) { return this.#call(scope, 'discard', {draft}) }
  export(scopes, target) {
    return this.#run(null, async () => {
      this.#require('export')
      for (const scope of scopes) await this.#open(scope)
      return this.#rpc('athena/export', {scope: 'main', scopes, target})
    })
  }
  // 이름표를 새 일에 베낀다. AI에게도 학교 안 AI에게도 묻지 않는다.
  copy(from, to) {
    return this.#run([from, to], async () => {
      this.#require('copy')
      for (const scope of [from, to]) await this.#open(scope)
      return this.#rpc('athena/copy', {scope: to, from})
    })
  }
  delete(scope) {
    return this.#run([scope], async () => {
      await this.#open(scope)
      await this.#rpc('scope/delete', {scope})
      this.opened.delete(scope)
      this.old.delete(scope)
    })
  }
  // 이름표를 바꾸지 않고 읽기만 하는 일. 그새 가리개가 꺼졌으면 새로 켜서 한 번 더 한다. AI의 답을 받은 뒤라면 답을 잃지 않는다.
  async #read(job) {
    try { return await job().catch(error => { if (!error.guard || this.child) throw error; return job() }) }
    catch (error) { throw error.guard && error.code && error.code !== -32010 ? failure(error.code, false) : error }
  }
  scan(texts, before = []) {
    return this.#read(() => this.#run([], async () => {
      this.#need('scan')
      const out = await this.#rpc('scan', {texts, before})
      if (!Array.isArray(out.bad) || out.bad.some(n => !Number.isInteger(n) || n < 0 || n >= texts.length) || out.clean !== !out.bad.length) throw failure()
      return out
    }))
  }
  async #check(scope, texts, files) {
    const keys = Object.keys(texts), values = Object.values(texts)
    const inputs = files.map((file, n) => ({id: 'f' + n, path: file}))
    // 이름은 파일 속 글과 별개로 검사하되, 어느 쪽이 걸려도 같은 사본을 다시 만든다.
    const names = encode([...values, ...files.map(file => path.basename(file))])
    const ids = new Map([...keys, ...inputs.map(f => f.id)].map((key, n) => ['t' + n, key]))
    for (const {id} of inputs) ids.set(id, id)
    const out = await this.#rpc('check', {scope, texts: names, files: this.#files(inputs)})
    if (!Array.isArray(out.left) || out.left.some(id => !ids.has(id)) || out.clean !== !out.left.length) throw failure()
    return {clean: out.clean, left: [...new Set(out.left.map(id => ids.get(id)))]}
  }
  check(scope, texts, files = []) {
    return this.#run([scope], async () => {
      await this.#open(scope)
      return this.#check(scope, texts, files)
    })
  }
  #outputs(inputs, out) {
    if (!Array.isArray(out.added) || (out.files?.length ?? 0) !== inputs.length) throw failure()
    return inputs.map(f => {
      const item = out.files.find(x => x.id === f.id)
      if (!item || path.basename(item.name) !== item.name || item.path !== path.join(f.out, item.name)) throw failure()
      return item
    })
  }
  // apart: 다른 일이 긴 자료를 가리고 있어도 기다리지 않고, 그 일의 이름표를 지금 적힌 대로 읽는다. 읽는 사이 이름표가 바뀌거나 지워지면 실패하므로 부른 쪽이 줄을 서서 다시 한다.
  // 양식을 먼저 가린 뒤 글이나 자료에서 새로 안 이름이 양식에도 있으면, 그 이름까지 아는 채로 한 번 더 가린다.
  mask(scope, ask) { return this.#mask(scope, ask).catch(error => { if (!error.again) throw error; return this.#mask(scope, ask) }) }
  #mask(scope, {texts = {}, files = [], known = [], hide = [], free = [], draft = false, marked = false, seen = false, reuse = null, apart = false}) {
    const calm = apart && this.child ? known.filter(name => this.opened.has(name)) : []
    return this.#run([scope, ...known.filter(name => !calm.includes(name))], async () => {
      const inputs = files.map(({name, path, folder}, n) => ({id: 'f' + n, name, path, out: folder}))
      this.#files(inputs)
      if (draft || free.length || files.some(f => f.form)) this.#need('review')
      if (known.length) this.#need('known')
      if (calm.some(name => !this.opened.has(name))) throw failure(-32003) // 그새 지운 일이다. 다시 만들지 않는다
      for (const name of [scope, ...known]) if (!calm.includes(name)) await this.#open(name)
      const send = (batch, words, draft) => {
        const hints = {}
        if (this.features.has('hints')) Object.keys(words).forEach((key, n) => {
          const hint = seen ? 'seen' : {text: 'typed', title: 'title', label: 'seen', past: 'seen'}[key]
          if (hint) hints['t' + n] = hint
        })
        return this.#rpc('mask', {scope, marked, texts: encode(words), hide, ...(batch.length && {files: batch}),
          ...(draft && {draft}), ...(free.length && {free}), ...(known.length && {known}), ...(Object.keys(hints).length && {hints})})
      }
      const preview = async (batch, out) => {
        if (!out.draft) throw failure()
        const review = await this.#rpc('review', {scope, draft: out.draft, preview: true})
        if (batch.some(f => typeof review.previews?.[f.id] !== 'string')) throw failure()
        return sending(review)
      }
      const old = draft ? (await this.#rpc('review', {scope})).pairs : undefined, before = old?.length
      // 양식은 학교 AI에 다시 보내지 않고, 양식 때문에 매번 민감하다고 알리지 않는다.
      const forms = inputs.filter((_, n) => !draft && files[n].form)
      const batch = inputs.filter(f => !forms.includes(f))
      const made = [], added = []
      let local = '', pairs, unsure = [], questions = []
      if (forms.length) {
        const out = await send(forms, {}, true)
        const {previews} = await preview(forms, out)
        made.push(...this.#outputs(forms, out).map(f => ({...f, text: previews[f.id]})))
        await this.#rpc('commit', {scope, draft: out.draft})
        added.push(...out.added)
      }
      // 초안 확정 뒤 양식이나 글에서 짝이 늘면 원본과 글을 함께 읽어 띄어 쓴 이름과 옆의 학번까지 찾는다.
      let ready
      if (reuse && !added.length && Object.keys(texts).length) {
        const first = await send([], texts, false)
        added.push(...first.added)
        if (!first.added.length) {
          for (const [n, file] of batch.entries()) {
            const {name, text, unread, path: from} = reuse[n], target = path.join(file.out, name)
            fs.copyFileSync(from, target, fs.constants.COPYFILE_EXCL)
            made.push({id: file.id, name, text, unread, path: target})
          }
          batch.length = 0
          ready = first
        }
      }
      const out = ready || (batch.length || Object.keys(texts).length ? await send(batch, texts, draft)
        : {texts: {}, files: [], added: [], sensitive: false, refused: []})
      const copies = this.#outputs(batch, out)
      added.push(...out.added)
      if (draft) {
        const review = await preview(batch, out)
        pairs = review.pairs
        // 이름인지 애매한 말. 확인 창이 노랗게 먼저 보인다. 아테나 가리개만 알려 준다
        if (this.extensions.has('athena/local-status@1')) {
          const status = await this.#rpc('athena/local-status', {scope})
          unsure = status.unsure || []
          questions = status.questions || []
        }
        made.push(...copies.map(f => ({...f, text: review.previews[f.id]})))
      } else {
        if (this.extensions.has('athena/local-status@1') && (batch.length || Object.keys(texts).length))
          local = (await this.#rpc('athena/local-status', {scope})).local
        try {
          if ((inputs.length || Object.keys(texts).length) && !(await this.#check(scope, out.texts, [...made, ...copies].map(f => f.path))).clean) throw Object.assign(failure(), {again: forms.length > 0 && added.length > 0})
          // 확정한 사본은 보낸 내용에 적기 위해 PC에서 직접 읽는다.
          if (copies.length) {
            const {shown} = await document({do: 'shown', files: copies.map(f => f.path)})
            made.push(...copies.map((f, n) => ({...f, text: shown[n]})))
          }
        } catch (error) { for (const f of [...made, ...copies]) fs.rmSync(f.path, {force: true}); throw error } // 결과 폴더에 남기면 AI가 만든 것으로 거둔다
      }
      const count = tally(added, this.literalKind)
      if (free.length && !Array.isArray(out.refused)) throw failure()
      return {...out, texts: decode(texts, out.texts), files: inputs.map(f => {
        const {name, text, unread} = made.find(item => item.id === f.id)
        return {name, text, ...(unread && {unread})}
      }), added, pairs, before, marks: old && [...old, ...pairs].filter(p => p.kind !== this.literalKind).map(p => p.fake), count, local, unsure, questions, refused: (out.refused || []).map(i => free[i])}
    })
  }
  reapply(scope, files) {
    return this.#run([scope], async () => {
      if (!files.length) return {changed: [], moved: new Map(), added: []}
      await this.#open(scope)
      const room = fs.mkdtempSync(path.join(this.root, '.재적용-'))
      try {
        const inputs = files.map((file, n) => ({id: 'f' + n, path: file, out: path.join(room, String(n))}))
        this.#need('reapply')
        const out = await this.#rpc('mask', {scope, marked: true, reapply: true, files: this.#files(inputs)})
        const copies = this.#outputs(inputs, out)
        if (!(await this.#check(scope, {}, copies.map(f => f.path))).clean) throw failure()
        const changed = [], moved = new Map()
        for (const [n, copy] of copies.entries()) {
          const old = files[n]
          let target = path.join(path.dirname(old), copy.name)
          if (old === target) {
            if (hash(old) === hash(copy.path)) continue
            const next = path.join(path.dirname(old), '.새-' + path.basename(room)) // 일 자리와 AI의 작업 자리가 다른 드라이브면 바로 옮길 수 없다
            try { fs.copyFileSync(copy.path, next); fs.renameSync(next, old) } finally { fs.rmSync(next, {force: true}) }
          } else {
            while (fs.existsSync(target)) target = path.join(path.dirname(old), '새 ' + path.basename(target))
            fs.copyFileSync(copy.path, target, fs.constants.COPYFILE_EXCL)
            fs.unlinkSync(old)
            moved.set(old, target)
          }
          changed.push(target)
        }
        return {changed, moved, added: out.added}
      } finally { fs.rmSync(room, {recursive: true, force: true}) }
    })
  }
  restore(scope, texts, files = []) { return this.#read(() => this.#restore(scope, texts, files)) }
  async #restore(scope, texts, files) {
    const made = [], rooms = []
    try {
      const inputs = scope && files.map(({path: from, target}, n) => {
        const out = fs.mkdtempSync(path.join(path.dirname(target), '.복원-'))
        rooms.push(out)
        return {id: 'f' + n, path: from, out}
      })
      const back = scope ? await this.#call(scope, 'restore', {texts: encode(texts), files: inputs}) : null
      if (scope && (!Array.isArray(back.unknown) || (back.files?.length ?? 0) !== files.length)) throw failure()
      for (const [n, file] of files.entries()) {
        const source = scope ? back.files.find(f => f.id === inputs[n].id)?.path : file.path
        if (!source || scope && path.dirname(source) !== inputs[n].out) throw failure()
        fs.copyFileSync(source, file.target, fs.constants.COPYFILE_EXCL)
        made.push(file.target)
      }
      // 문서의 [표1]처럼 이 가리개가 쓰지 않는 종류는 잃어버린 값이 아니다. 교사에게 알리지 않는다.
      return scope ? {texts: decode(texts, back.texts), unknown: back.unknown.filter(mark => this.kinds.has(mark.replace(placeholder, '$1')))} : {texts, unknown: []}
    } catch (error) {
      for (const file of made) fs.rmSync(file, {force: true})
      throw error
    } finally {
      for (const room of rooms) fs.rmSync(room, {recursive: true, force: true})
    }
  }
}

module.exports = {NO_ROSTER, Guard, masked, tally, placeholder, given}
