// 스킬의 스크립트를 격리 자리에서 한 번 돌린다. 가두는 일은 box/box.py(윈도 AppContainer)가 하고,
// 여기는 실행마다 새 자리를 만들어 고른 입력만 넣고, 정해진 꼴의 결과만 꺼낸 뒤 자리를 버린다.
// 스킬의 스크립트(run)가 찍은 글과 실제 경로는 누구에게도 넘기지 않는다. AI가 짠 코드(code)는 고칠 수 있게 찍은 글을 경로만 지워 돌려준다.
const {spawn} = require('node:child_process')
const {randomBytes} = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {PYTHON, BUNDLED, hashOf, hash} = require('./document.cjs')

const BOX = BUNDLED ? path.join(path.dirname(PYTHON), '..', 'box') : path.join(__dirname, 'box')
const PLAIN = /^[^\\/:*?"<>|\x00-\x1f]{1,100}\.(json|csv|txt|md)$/i // 넣고 꺼내는 파일. 글로 된 값과 표뿐이다
const MOST = {files: 20, bytes: 5_000_000}
const CODE = {files: 200, bytes: 500_000_000, text: 20_000} // 코드가 새로 만들거나 고칠 수 있는 파일의 수, 새로 쓸 수 있는 양, 돌려줄 글의 길이
const TOOLS = {python: 'uv', node: 'npm'} // 부품을 받는 도구

// 실행기는 짧게 도는 프로세스다. 한 줄을 주고 한 줄을 받는다. 죽이면 가둔 프로그램도 함께 죽는다(Job Object).
function launch(ask, run) {
  return new Promise(resolve => {
    const child = spawn(PYTHON, ['-B', path.join(BOX, 'box.py')], {windowsHide: true})
    let out = ''
    if (run) run.child = child
    child.stdout.setEncoding('utf8').on('data', data => { out += data })
    child.stderr.resume(); child.stdin.on('error', () => {})
    child.on('error', () => resolve({ok: false, kind: '실패'}))
    child.on('close', () => {
      if (run?.child === child) run.child = null
      try { resolve(JSON.parse(out)) } catch { resolve({ok: false, kind: '실패'}) }
    })
    child.stdin.end(JSON.stringify(ask) + '\n')
  })
}

class Box {
  // home: 앱 자료 폴더 안의 자리. sources: 돌릴 프로그램과 부품을 받는 도구의 원본 {python: {source, exe}, node, uv, npm}
  constructor(home, sources, start = launch) {
    Object.assign(this, {home, sources, start, line: Promise.resolve(), getting: Promise.resolve(), cleaned: Promise.resolve(), copies: new Map()})
    for (const name of ['자리', '기록', '사본', '부품']) fs.mkdirSync(path.join(home, name), {recursive: true})
  }

  // 앱을 켤 때 부른다. 끝을 못 본 실행이 남긴 권한과 프로필을 거두고 자리를 비운다. needs(허락한 스킬의 부품 목록)에 없는 부품도 지운다.
  clean(needs = []) {
    const turn = this.line.then(async () => {
      const records = path.join(this.home, '기록'), folders = [records, ...fs.readdirSync(records, {withFileTypes: true}).filter(item => item.isDirectory()).map(item => path.join(records, item.name))]
      let running = false
      for (const state of folders) running = await this.#sweep(state, state !== records) || running
      if (running) return
      for (const name of fs.readdirSync(path.join(this.home, '자리'))) fs.rmSync(path.join(this.home, '자리', name), {recursive: true, force: true})
      const keep = needs.map(need => path.basename(this.#parts(need)))
      for (const name of fs.readdirSync(path.join(this.home, '부품'))) if (!keep.includes(name)) fs.rmSync(path.join(this.home, '부품', name), {recursive: true, force: true})
    })
    this.line = this.getting = this.cleaned = turn.catch(() => {})
    return turn
  }

  // 원본은 그대로 두고 사본에 한 번만 권한을 준다. 앱이 새 판이 되면 사본도 새로 만들고 옛것은 지운다.
  ready(program) {
    if (this.copies.has(program)) return this.copies.get(program)
    const from = this.sources[program]
    if (!from?.source) return Promise.resolve(null)
    const name = `${program}-${hashOf(from.source + (from.mark || '')).slice(0, 8)}`, copy = path.join(this.home, '사본', name)
    const made = this.start({do: 'prepare', program, ...from, copy}).then(done => {
      if (!done.ok) { this.copies.delete(program); return null }
      for (const old of fs.readdirSync(path.join(this.home, '사본'))) if (old.startsWith(program + '-') && !old.startsWith(name)) fs.rmSync(path.join(this.home, '사본', old), {recursive: true, force: true})
      return copy
    })
    this.copies.set(program, made)
    return made
  }

  // 부품 목록(requirements.txt나 package.json, 있으면 package-lock.json까지)의 내용으로 정해지는 부품 자리. 목록이 같으면 같이 쓴다.
  #parts({program, manifest}) {
    const lists = [manifest, ...(program === 'node' ? [path.join(path.dirname(manifest), 'package-lock.json')] : [])].filter(file => fs.existsSync(file))
    return path.join(this.home, '부품', `${program}-${hashOf(lists.map(hash).join()).slice(0, 16)}`)
  }

  // 스킬의 부품 목록에 적힌 것을 받아 둔다. 이때만 인터넷이 열리고, 넣는 것은 목록뿐이다. 이미 받았으면 그대로 둔다. 답: {ok, kind}
  // 몇 분 걸릴 수 있어 스크립트 돌리기와 따로 줄을 세운다.
  // run이 멈추면 받던 것도 그친다.
  fetch({program, manifest}, run = null) {
    const turn = this.getting.then(async () => {
      if (run?.stopped) return {ok: false, kind: '멈춤'}
      const out = this.#parts({program, manifest})
      if (fs.existsSync(out)) return {ok: true, kind: '끝남'}
      const copy = await this.ready(program), tool = !run?.stopped && await this.ready(TOOLS[program])
      if (run?.stopped) return {ok: false, kind: '멈춤'}
      if (!copy || !tool) return {ok: false, kind: '지원 안 됨'}
      const state = this.#record(), done = await this.start({do: 'fetch', program, copy, tool, manifest, out, state, seconds: 300}, run)
      await this.#tidy(done, state, run?.stopped)
      return {ok: done.ok, kind: run?.stopped ? '멈춤' : done.kind}
    })
    this.getting = turn.catch(() => {})
    return turn
  }

  // 실행기가 답을 다 주지 못했으면(멈춤, 실행기 오류) 권한과 프로필이 남아 있다. 자리를 지우기 전에 먼저 거둔다.
  // 다 거두지 못했으면 기록을 남겨, 앱을 다시 켤 때 clean이 거둔다.
  async #tidy(done, state, stopped = false) {
    if (stopped || !done.id || done.left?.length) await this.#sweep(state)
    else this.#drop(state)
  }

  // 기록 자리 하나를 거두고, 다 거뒀으면 자리도 지운다. 답: 아직 도는 실행이 있는지
  async #sweep(state, drop = true) {
    const done = await this.start({do: 'clean', state}), running = Boolean(done.running?.length)
    if (drop && done.ok && !running) this.#drop(state)
    return running
  }
  #drop(folder) { // 막 끝난 프로세스가 아직 쥐고 있을 수 있다. 못 지운 것은 앱을 켤 때 지운다
    try { fs.rmSync(folder, {recursive: true, force: true, maxRetries: 10, retryDelay: 200}) } catch (error) { console.error(error) }
  }

  // 실행마다 따로 두는 기록 자리. 한 실행을 거둘 때 함께 도는 다른 실행의 기록과 찍은 글을 건드리지 않는다.
  #record() {
    const state = path.join(this.home, '기록', randomBytes(8).toString('hex'))
    fs.mkdirSync(state)
    return state
  }

  // files: 넣을 것 [{name, text}]. manifest: 스킬에 부품 목록이 있으면 그 파일. 받아 둔 부품을 읽기만 준다.
  //  답: {ok, kind, files: [{name, text}]}. 한 번에 하나만 돈다.
  // 끝까지 돌고 결과가 정해진 꼴일 때만 결과를 준다. 멈췄거나 시간이 넘었거나 꼴이 다르면 모두 버린다.
  run({program, scripts, script, manifest, args = [], files = [], seconds = 60}, run = null) {
    const turn = this.line.then(async () => {
      if (files.length > MOST.files || files.some(file => !PLAIN.test(file.name))) return {ok: false, kind: '입력 거절', files: []}
      const parts = manifest && this.#parts({program, manifest})
      if (parts && !fs.existsSync(parts)) return {ok: false, kind: '부품 없음', files: []}
      const copy = await this.ready(program)
      if (!copy) return {ok: false, kind: '지원 안 됨', files: []}
      const place = path.join(this.home, '자리', randomBytes(8).toString('hex')), [into, out] = ['in', 'out'].map(name => path.join(place, name))
      let done = {}, state
      try {
        for (const folder of [into, out]) fs.mkdirSync(folder, {recursive: true})
        for (const file of files) fs.writeFileSync(path.join(into, file.name), file.text)
        if (run?.stopped) return {ok: false, kind: '멈춤', files: []}
        state = this.#record()
        done = await this.start({do: 'run', program, copy, scripts, script, args, parts, in: into, out, state, seconds}, run)
        if (run?.stopped) return {ok: false, kind: '멈춤', files: []}
        if (!done.ok) return {ok: false, kind: done.kind === '시간 초과' ? '시간 초과' : done.kind === '끝남' ? '스크립트 오류' : '실패', files: []}
        return this.#results(out)
      } finally {
        if (state) await this.#tidy(done, state, run?.stopped)
        this.#drop(place)
      }
    })
    this.line = turn.catch(() => {})
    return turn
  }

  // AI가 짠 파이썬 코드를 한 번 돌린다. rooms({이름: 폴더})의 사본이 놓인 폴더에서 켜므로 문서 도구와 같은 자리("자료/명단.xlsx")로 열고 쓴다.
  // 원본은 건드리지 못한다. 끝까지 돌았을 때만, back에 적은 폴더에서 새로 생기거나 달라진 파일을 take([{name, at}])에 넘긴 뒤 자리를 버린다. take는 코드가 닿지 못한 자리(place)도 받아 잠시 쓸 수 있다.
  // 답: {ok, kind, text(찍은 글), ...take의 답}. 실행마다 자리와 프로필이 따로라 다른 일의 실행을 기다리지 않는다.
  async code({code, rooms, back, packages = [], seconds = 120}, take, run = null) {
    await this.cleaned
    const place = path.join(this.home, '자리', randomBytes(8).toString('hex')), [into, out, scripts] = ['in', 'out', 'code'].map(name => path.join(place, name))
    let done = {}, state
    try {
      for (const folder of [into, out, scripts]) fs.mkdirSync(folder, {recursive: true})
      fs.writeFileSync(path.join(scripts, 'code.py'), code)
      let parts
      if (packages.length) {
        const need = {program: 'python', manifest: path.join(place, 'requirements.txt')}
        fs.writeFileSync(need.manifest, [...packages].sort().join('\n'))
        const got = await this.fetch(need, run)
        if (!got.ok) return {ok: false, kind: ['지원 안 됨', '멈춤'].includes(got.kind) ? got.kind : '부품 없음', text: ''}
        parts = this.#parts(need)
      }
      const copy = await this.ready('python')
      if (!copy) return {ok: false, kind: '지원 안 됨', text: ''}
      for (const [name, from] of Object.entries(rooms)) if (!run?.stopped) await fs.promises.cp(from, path.join(out, name), {recursive: true, preserveTimestamps: true})
      const before = new Map(Object.keys(rooms).flatMap(name => this.#walk(out, name)).map(f => [f.name, f.mark])), size = [...before.values()].reduce((sum, mark) => sum + parseInt(mark), 0)
      if (run?.stopped) return {ok: false, kind: '멈춤', text: ''}
      state = this.#record()
      done = await this.start({do: 'run', program: 'python', copy, scripts, script: 'code.py', parts, in: into, out, state, seconds, disk: size + CODE.bytes}, run)
      if (run?.stopped) return {ok: false, kind: '멈춤', text: ''}
      const text = this.#said(done, [[out + path.sep, ''], [out, '.'], [scripts + path.sep, ''], [parts, '부품'], [copy, '파이썬'], [os.homedir(), '~']])
      if (!done.ok) return {ok: false, kind: done.kind === '끝남' ? '코드 오류' : done.kind || '실패', text}
      const changed = back.flatMap(name => this.#walk(out, name)).filter(f => before.get(f.name) !== f.mark)
      if (changed.length > CODE.files || changed.some(f => !f.plain)) return {ok: false, kind: '결과 거절', text}
      return {ok: true, kind: '끝남', text, ...await take(changed, place)}
    } finally {
      if (state) await this.#tidy(done, state, run?.stopped)
      this.#drop(place)
    }
  }

  // root 안 room 폴더의 파일. 링크는 따라가지 않고, 링크나 하드 링크(같은 파일이 다른 곳에도 있음)는 plain이 아니다.
  #walk(root, room) {
    const at = path.join(root, room), stat = fs.lstatSync(at, {throwIfNoEntry: false})
    if (!stat) return []
    if (stat.isDirectory()) return fs.readdirSync(at).flatMap(name => this.#walk(root, `${room}/${name}`))
    return [{name: room, at, mark: `${stat.size} ${stat.mtimeMs}`, plain: stat.isFile() && stat.nlink === 1}]
  }

  // 코드가 찍은 글. 실제 경로에는 교사의 윈도 계정 이름이 들어 있어 지운다. 대소문자와 빗금을 어떻게 적었든 같은 것으로 본다. 오류의 까닭은 맨 끝에 있어 길면 끝을 남긴다.
  #said(done, hide) {
    const plain = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const rules = hide.filter(([from]) => from).map(([from, to]) => [new RegExp(from.split(/[\\/]+/).map(plain).join('[\\\\/]+'), 'gi'), to])
    const read = (file, tail) => {
      let text = file && fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') : ''
      for (const [from, to] of rules) text = text.replace(from, to)
      return text.length <= CODE.text ? text : tail ? '(앞은 줄임)\n' + text.slice(-CODE.text) : text.slice(0, CODE.text) + '\n(뒤는 줄임)'
    }
    return [read(done.stdout), read(done.stderr, true)].filter(text => text.trim()).join('\n')
  }

  #results(out) {
    const bad = {ok: false, kind: '결과 거절', files: []}
    if (!fs.lstatSync(out).isDirectory()) return bad // out 자리가 링크로 바뀌었으면 읽지 않는다
    const names = fs.readdirSync(out, {withFileTypes: true})
    if (!names.length || names.length > MOST.files || names.some(item => !item.isFile() || !PLAIN.test(item.name))) return bad
    // 읽기 전에 크기부터 본다. 링크나 하드 링크(같은 파일이 다른 곳에도 있음)는 받지 않는다
    const stats = names.map(({name}) => fs.lstatSync(path.join(out, name)))
    if (stats.some(stat => !stat.isFile() || stat.nlink > 1) || stats.reduce((sum, stat) => sum + stat.size, 0) > MOST.bytes) return bad
    let bytes = 0
    const files = []
    for (const {name} of names) {
      const data = fs.readFileSync(path.join(out, name))
      if ((bytes += data.length) > MOST.bytes) return bad // 재고 읽는 사이 커졌다
      const text = data.toString('utf8')
      if (text.includes('\uFFFD') || text.includes('\0')) return bad // 글이 아닌 것
      files.push({name, text})
    }
    return {ok: true, kind: '끝남', files}
  }
}

module.exports = {Box, PLAIN}
