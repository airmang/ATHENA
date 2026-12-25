// 일한 과정을 차례대로 펴 볼 때 보이는 줄. AI가 도구를 쓰기 전에 한 말(ACP)과, 확장이 적어 둔 쓴 도구와 그 결과(<대화>.used)로 만든다.
// ACP의 도구 결과는 앞 500자만 와서 결과의 끝을 보일 수 없다. 여기 적는 글은 모두 AI가 쓴 말이나 본 말(가명)이고, 화면에 보일 때만 원래 이름을 채운다.
const fs = require('node:fs'), path = require('node:path')
const {keep} = require('./document.cjs')
const LONG = 500, LINES = 5, MOST = 80 // 글 하나의 길이, 결과의 끝 몇 줄, 한 번에 보이는 줄. 적는 양도 이것이 정한다

const ASKED = ['school_rule', 'memory_held'] // 확장이 저장하지 않고 교사에게 묻기만 한 것. 한 일이 아니다

// 자른 자리에 가명이 반쪽만 남으면 원래 이름을 채울 수 없다. 자를 때는 걸친 낱말까지 뺀다.
const start = text => text.length > LONG ? text.slice(0, LONG).replace(/\S{0,40}$/, '') + '…' : text
const end = text => { const last = text.trimEnd().split('\n').slice(-LINES).join('\n'); return last.length > LONG ? '…' + last.slice(-LONG).replace(/^\S{0,40}/, '') : last }
const words = value => typeof value === 'string' ? value : ''

// 도구 한 번을 짧은 줄로 줄인다. 스킬과 도구를 고른 것은 일의 내용이 아니라 뺀다.
function row({name, args, result}) {
  if (name === 'tool_call') return row({name: args?.name || '', args: args?.arguments, result})
  if (ASKED.includes(name) || /^(skills?_(list|view)|tool_(search|describe))$/.test(name)) return null
  const inner = result?.result ?? result, run = args?.command || args?.code || args?.script
  const files = Object.values(args || {}).flat().filter(v => typeof v === 'string' && /^[^\n]{1,200}\.[a-z]\w{1,4}$/i.test(v) && !v.includes('://')).map(v => v.split(/[\\/]/).at(-1))
  const what = start(String(run || args?.url || args?.urls?.join?.(', ') || args?.query || args?.pattern || [...new Set(files)].slice(0, 3).join(', ')).trim())
  const code = inner?.exit_code ?? inner?.returncode, wrong = words(result?.error) || words(inner?.error)
  const bad = Boolean(code || wrong || inner?.success === false || /^(실패: |Error executing tool '|개인정보를 확인할 수 없어 도구 요청)/.test(words(inner)))
  const found = name === 'web_search' ? (inner?.data?.web || inner?.web || []).slice(0, LINES).map(w => w.url).join('\n') : ''
  const tail = run || bad ? end([words(inner) || words(inner?.output), wrong].filter(Boolean).join('\n')) : found
  return {name, ...(what && (/\n|.{121}/.test(what) ? {code: what} : {what})), ...(tail && {tail}), ...(bad && {bad})}
}
// "문서를 읽는 중"을 한 일의 말로 바꾼다: "문서를 읽음"
const past = doing => doing.replace('만드는', '만들는').replace(/(.)는 중$/, (_, last) => {
  const n = last.charCodeAt(0), under = (n - 0xac00) % 28
  return under === 0 ? String.fromCharCode(n + 16) : under === 8 ? String.fromCharCode(n + 2) : last + '음'
})
// 아직 도는 것은 하는 일의 말(status) 그대로 보인다.
const head = ({name, what, on}, status) => (on ? status(name) : /^terminal/.test(name) ? '명령을 돌림' : past(status(name))) + (what ? `: ${what}` : '')
// 뒤의 것만 남기고, 앞에서 줄인 수를 맨 앞에 둔다. 이미 줄인 것을 이어 또 줄여도 수가 맞는다.
const short = rows => {
  const all = rows.filter(r => !r.cut), cut = rows.reduce((sum, r) => sum + (r.cut || 0), 0) + Math.max(0, all.length - MOST)
  return [...(cut ? [{cut}] : []), ...all.slice(-MOST)]
}

// 한 번 말하는 동안의 과정. 도구 기록은 자라는 파일이라 새로 적힌 줄만 읽는다.
class Trail {
  constructor(file) { Object.assign(this, {file, at: 0, rows: [], on: new Map()}) }
  #catch() {
    const size = fs.statSync(this.file, {throwIfNoEntry: false})?.size || 0
    if (size <= this.at) return
    const more = Buffer.alloc(size - this.at), file = fs.openSync(this.file)
    try { fs.readSync(file, more, 0, more.length, this.at) } finally { fs.closeSync(file) }
    const whole = more.lastIndexOf(10) + 1; this.at += whole // 적는 중인 줄은 다음에 읽는다
    for (const line of more.toString('utf8', 0, whole).split('\n').filter(Boolean)) { let made; try { made = row(JSON.parse(line)) } catch { continue } if (made) this.rows.push(made) } // 읽지 못하는 줄은 line.used처럼 건너뛴다
    this.rows = short(this.rows)
  }
  said(text) { this.#catch(); this.last = text && {said: start(text)}; if (text) this.rows.push(this.last) }
  answered() { this.rows = this.rows.filter(r => r !== this.last) } // 마지막에 한 말이 답이 됐다. 답에 보이니 과정에서는 뺀다
  // 아직 돌고 있는 도구. 결과는 끝난 뒤 도구 기록에서 온다.
  start(id, title, text, input) {
    const [name, ...rest] = title.split(': '), made = row({name, args: input || (text.startsWith('$ ') ? {command: text.slice(2)} : {query: rest.join(': ')})})
    if (made) this.on.set(id, {...made, on: true})
  }
  done(id) { this.on.delete(id) }
  // 말이 끝나면 짧게 줄인 줄만 일의 폴더에 적어 둔다. to는 말을 정말 보낸 뒤에 정해진다(work.cjs의 #tell). AI에게는 다시 가지 않는다.
  keep() { this.on.clear(); const rows = this.to ? this.read() : []; if (rows.length) { fs.mkdirSync(path.dirname(this.to), {recursive: true}); keep(this.to, JSON.stringify(rows)) } }
  read() { this.#catch(); return short([...this.rows, ...this.on.values()]) }
}
module.exports = {Trail, row, head, short, ASKED}
