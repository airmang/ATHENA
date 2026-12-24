// 정해 둔 때에 하는 일. 때를 재는 것은 헤르메스 엔진의 예약(hermes cron)이 맡고, 일은 앱이 평소 보내는 길로 한다.
// 엔진에는 "때가 됐다"고 앱에 알리기만 하는 스크립트 작업을 건다(AI 없음). 할 말은 엔진에 두지 않고 앱의 이 파일에만 둔다.
// 엔진의 작업은 이 목록에서 만들어 내는 것이라, 둘이 다르면 늘 이 목록에 맞춘다(sync).
const {randomUUID} = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const {WorkError, hashOf} = require('./document.cjs')

const SCRIPT = 'athena-due.py', MOST = 20, LATE = 5 * 60000 // LATE: 이보다 늦게 알게 된 회차는 저절로 하지 않고 묻는다
const DAYS = '일월화수목금토'
const at = (day, time) => new Date(`${day}T${time}:00`), dayKey = d => d.toLocaleDateString('sv-SE')
const realDay = day => /^\d{4}-\d\d-\d\d$/.test(day) && !Number.isNaN(at(day, '00:00').getTime()) && dayKey(at(day, '00:00')) === day
// now에서 가장 가까운 지난 때(dir -1)나 다음 때(dir 1). 없으면 null.
function slot(s, now, dir = -1) {
  const fits = t => dir < 0 ? t <= now : t > now
  if (s.kind === 'once') { const t = at(s.date, s.time); return fits(t) ? t : null }
  for (let n = 0; n <= 7; n++) {
    const d = new Date(now); d.setDate(d.getDate() + dir * n)
    const t = at(dayKey(d), s.time)
    if (fits(t) && (s.kind === 'daily' || s.days.includes(t.getDay()))) return t
  }
  return null
}
const told = s => s.kind === 'once' ? `${at(s.date, s.time).toLocaleDateString('ko-KR', {year: 'numeric', month: 'long', day: 'numeric'})} ${s.time}에 한 번` : s.kind === 'daily' ? `매일 ${s.time}` : `매주 ${s.days.map(d => DAYS[d]).join('·')}요일 ${s.time}`
// 엔진에 거는 때. 한 번은 시각으로, 되풀이는 다섯 칸 cron으로 준다(요일은 둘 다 일요일이 0이다).
const when = s => s.kind === 'once' ? at(s.date, s.time).toISOString() : `${Number(s.time.slice(3))} ${Number(s.time.slice(0, 2))} * * ${s.kind === 'daily' ? '*' : s.days.join(',')}`
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone
const jobName = s => `athena-${s.id}-${hashOf(when(s) + (s.kind === 'once' ? '' : zone())).slice(0, 8)}` // 때를 고치거나 PC의 시간대가 바뀌면 이름이 달라져 엔진의 작업도 새로 건다
const OURS = /^athena-[0-9a-f]{8}-[0-9a-f]{8}$/ // 우리가 건 작업의 이름 꼴. 이 꼴이 아니면 남의 작업이라 건드리지 않는다

class Schedules {
  // cron(args): hermes cron 명령을 돌려 적힌 글을 준다. 못 돌리면 던진다. home: 엔진의 자리.
  constructor(data, {cron, home}) { Object.assign(this, {file: path.join(data, '정해 둔 때.json'), cron, home}) }
  list() {
    if (!fs.existsSync(this.file)) return []
    try { return JSON.parse(fs.readFileSync(this.file, 'utf8')) } catch { throw new WorkError('정해 둔 시간을 적어 둔 파일을 읽지 못했습니다. 파일은 고치지 않고 그대로 두었습니다.') }
  }
  #keep(list) { fs.writeFileSync(this.file + '.tmp', JSON.stringify(list, null, 1)); fs.renameSync(this.file + '.tmp', this.file) }
  // 화면에 보일 목록. 다음에 하는 때와 때를 읽기 쉬운 말로 붙인다.
  shown(now = new Date()) { return this.list().map(s => ({...s, told: told(s), next: slot(s, now, 1)?.toISOString() || ''})) }
  // 새로 적거나 고친다. 고치면 그때부터 새로 센다(고치기 전의 지난 때를 놓친 것으로 보지 않는다).
  keep({id, text, kind, time, date = '', days = [], with: more = false, protect = true, hide = [], free = [], checked, on = true}, ai, now = new Date(), toggle = false) {
    const list = this.list(), old = id && list.find(s => s.id === id)
    if (id && !old) throw new WorkError('이미 지운 일입니다.')
    if (!old && list.length >= MOST) throw new WorkError(`정해 둔 일은 ${MOST}개까지 둘 수 있습니다.`)
    const s = {...old, id: old?.id || randomUUID().slice(0, 8), text: String(text ?? '').trim(), kind, time, date: kind === 'once' ? date : '', days: kind === 'weekly' ? [...new Set(days)].sort() : [],
      with: Boolean(more), protect: Boolean(protect), hide, free, checked, on: Boolean(on), ai, seen: now.toISOString()}
    if (!s.text) throw new WorkError('할 일을 적어 주세요.')
    if (s.text.length > 2000) throw new WorkError('할 일은 2,000자까지 적을 수 있습니다.')
    if (!['once', 'daily', 'weekly'].includes(kind) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new WorkError('시간을 다시 정해 주세요.')
    if (kind === 'once' && !realDay(date)) throw new WorkError('날짜를 다시 정해 주세요.')
    if (!toggle && old?.kind === 'once' && !old.on) {
      // 이미 처리했거나 때가 지난 회차를 미래로 다시 잡을 때만 켠다.
      const previous = at(old.date, old.time)
      s.on = (old.seen === previous.toISOString() || previous <= now) && (kind !== 'once' || at(date, time) > now)
    }
    if (kind === 'once' && s.on && at(date, time) <= now) throw new WorkError('이미 지난 시간입니다. 앞으로 올 시간으로 정해 주세요.')
    if (kind === 'weekly' && (!s.days.length || !s.days.every(d => Number.isInteger(d) && d >= 0 && d <= 6))) throw new WorkError('요일을 하나 이상 골라 주세요.')
    this.#keep(old ? list.map(x => x === old ? s : x) : [...list, s])
    return s
  }
  drop(id) { this.#keep(this.list().filter(s => s.id !== id)) }
  // 이 회차로 연 일을 적는다. 화면이 지난 결과로 잇는다.
  ran(id, work, now = new Date()) { const list = this.list(), s = list.find(s => s.id === id); if (s) { s.runs = [...(s.runs || []), {at: now.toISOString(), work}].slice(-10); this.#keep(list) } }
  // 때가 됐는데 아직 다루지 않은 회차. 여기서는 적지 않는다. 일을 열거나 놓친 일로 넘긴 쪽이 mark로 적는다
  // (먼저 적으면 일을 열기 전에 앱이 꺼졌을 때 그 회차가 흔적 없이 사라진다). 여러 번 놓친 되풀이도 한 번으로 묶인다.
  // why가 비면 제때다. 앱이 꺼져 있다 켜졌거나(asleep) 늦게 알았으면 'late', 그새 쓰는 AI가 바뀌었으면 'ai'로, 저절로 하지 않고 묻는다.
  due(ai, now = new Date(), asleep = false, list = this.list()) {
    return list.flatMap(s => {
      const t = s.on && slot(s, now)
      return !t || t.toISOString() <= s.seen ? [] : [{id: s.id, text: s.text, with: s.with, protect: s.protect, slot: t.toISOString(), told: told(s), ai: s.ai, why: s.ai !== ai ? 'ai' : asleep || now - t > LATE ? 'late' : ''}]
    })
  }
  // 이 회차를 다뤘다고 적는다. 한 번 적은 회차는 다시 나오지 않는다. 그새 지웠거나 고쳤거나 이미 적었으면 null.
  mark(id, slot) {
    const list = this.list(), s = list.find(s => s.id === id)
    if (!s || slot <= s.seen) return null
    s.seen = slot; if (s.kind === 'once') s.on = false
    this.#keep(list); return s
  }
  // 놓친 일을 교사가 지금 하겠다고 했다. 바뀐 AI로 해도 된다는 뜻이므로 다음부터 그 AI로 한다.
  agree(id, ai) { const list = this.list(), s = list.find(s => s.id === id); if (s && s.ai !== ai) { s.ai = ai; this.#keep(list) }; return s }
  armed(now = new Date()) { return fs.existsSync(this.file) && this.list().some(s => s.on && slot(s, now, 1)) }
  // 엔진의 작업을 목록에 맞춘다. 목록에 없는 우리 작업은 지우고, 없는 것은 건다. 한 번도 정해 둔 적이 없으면 엔진을 부르지 않는다.
  sync(now = new Date()) {
    return this.syncing = (this.syncing || Promise.resolve()).catch(() => {}).then(async () => {
      if (!fs.existsSync(this.file)) return
      const want = new Map(this.list().filter(s => s.on && slot(s, now, 1)).map(s => [jobName(s), s]))
      const from = path.join(__dirname, 'hermes', SCRIPT), to = path.join(this.home, 'scripts', SCRIPT)
      if (!fs.existsSync(to) || !fs.readFileSync(to).equals(fs.readFileSync(from))) { fs.mkdirSync(path.dirname(to), {recursive: true}); fs.copyFileSync(from, to) }
      const listed = (await this.cron(['list', '--all'])).replace(/\x1b\[[\d;]*m/g, '').replace(/\r/g, '')
      const jobs = [...listed.matchAll(/^ *(\w+) \[(\w+)\].*\n +Name: +(\S+)/gm)].filter(([, , , name]) => OURS.test(name))
      // 목록의 꼴이 달라져 우리 작업을 다 읽어 내지 못했으면 손대지 않는다(겹쳐 걸리지 않게).
      if (jobs.length !== (listed.match(/athena-[0-9a-f]{8}-[0-9a-f]{8}(?!\S)/g) || []).length) throw new Error('hermes cron list: 읽지 못한 꼴')
      for (const [, job, state, name] of jobs) { if (state !== 'active' || !want.delete(name)) await this.cron(['remove', job]) } // 멈춘 것은 지우고 새로 건다
      // 엔진이 늦게라도 한 번은 알리게 한다(catch-up on). 늦은 것을 할지 묻는 것은 앱이 한다.
      for (const [name, s] of want) await this.cron(['create', when(s), '--name', name, '--script', SCRIPT, '--no-agent', '--deliver', 'local', '--catch-up', 'on',
        ...(s.kind === 'once' ? [] : ['--timezone', zone()])])
    })
  }
}

module.exports = {Schedules, slot, LATE}
