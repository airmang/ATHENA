// 예약한 일. 때를 재는 것은 헤르메스 엔진의 예약(hermes cron)이 맡고, 일은 앱이 평소 보내는 길로 한다.
// 엔진에는 "때가 됐다"고 앱에 알리기만 하는 스크립트 작업을 건다(AI 없음). 할 말은 엔진에 두지 않고 앱의 이 파일에만 둔다.
// 엔진의 작업은 이 목록에서 만들어 내는 것이라, 둘이 다르면 늘 이 목록에 맞춘다(sync).
const {randomUUID} = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const {gather, MOST: LOAD, COUNT} = require('./gather.cjs')
const {WorkError, hashOf, keep} = require('./document.cjs')

const SCRIPT = 'athena-due.py', MOST = 20, ATTACH = 20, LATE = 5 * 60000 // LATE: 이보다 늦게 알게 된 회차는 저절로 하지 않고 묻는다
const DAYS = '일월화수목금토'
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/
const at = (day, time) => new Date(`${day}T${time}:00`), dayKey = d => d.toLocaleDateString('sv-SE')
const realDay = day => /^\d{4}-\d\d-\d\d$/.test(day) && !Number.isNaN(at(day, '00:00').getTime()) && dayKey(at(day, '00:00')) === day
// 매월은 그 날짜가 없는 달이면 그 달 말일에 한다. 그래서 말일은 31일로 적는다.
const monthDay = (s, d) => Math.min(s.day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())
// 그날 하는 때(분)를 이른 것부터. 몇 분마다는 시작 시각부터 세어 끝 시각까지 하고, 날마다 시작 시각에서 새로 센다.
const minutes = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3)), clock = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const turns = s => s.kind === 'every' ? Array.from({length: Math.floor((minutes(s.until) - minutes(s.time)) / s.every) + 1}, (_, n) => clock(minutes(s.time) + n * s.every)) : [s.time]
const onDay = (s, d) => s.kind === 'daily' || (s.kind === 'monthly' ? d.getDate() === monthDay(s, d) : s.days.includes(d.getDay()))
// now에서 가장 가까운 지난 때(dir -1)나 다음 때(dir 1). 없으면 null. 되풀이에 끝나는 날(end)이 있으면 그날까지만 한다.
function slot(s, now, dir = -1) {
  const fits = t => dir < 0 ? t <= now : t > now
  if (s.kind === 'once') { const t = at(s.date, s.time); return fits(t) ? t : null }
  const times = dir < 0 ? turns(s).reverse() : turns(s)
  const from = dir < 0 && s.end && s.end < dayKey(now) ? at(s.end, '00:00') : now // 끝난 지 오래여도 마지막 회차를 찾는다
  for (let n = 0; n <= 31; n++) {
    const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + dir * n), t = !(s.end && dayKey(d) > s.end) && onDay(s, d) && times.map(time => at(dayKey(d), time)).find(fits)
    if (t) return t
  }
  return null
}
const often = m => `${[m >= 60 && `${Math.floor(m / 60)}시간`, m % 60 && `${m % 60}분`].filter(Boolean).join(' ')}마다`
const daysTold = days => days.length === 7 ? '매일' : days.join() === '1,2,3,4,5' ? '평일' : `매주 ${days.map(d => DAYS[d]).join('·')}요일`
const told = s => (s.end ? `${at(s.end, '00:00').toLocaleDateString('ko-KR', {year: 'numeric', month: 'long', day: 'numeric'})}까지 ` : '') + ({once: () => `${at(s.date, s.time).toLocaleDateString('ko-KR', {year: 'numeric', month: 'long', day: 'numeric'})} ${s.time}에 한 번`, daily: () => `매일 ${s.time}`,
  weekly: () => `매주 ${s.days.map(d => DAYS[d]).join('·')}요일 ${s.time}`, monthly: () => `매월 ${s.day === 31 ? '말일' : `${s.day}일`} ${s.time}${[29, 30].includes(s.day) ? ' (없는 달은 말일)' : ''}`,
  every: () => `${daysTold(s.days)} ${s.time}~${s.until}에 ${often(s.every)}`})[s.kind]()
// 엔진에 거는 때. 한 번은 시각으로, 되풀이는 다섯 칸 cron으로 준다(요일은 둘 다 일요일이 0이다).
// cron이 적지 못하는 말일과 90분마다 같은 것은 더 자주 알리게 걸어 둔다. 하는 때가 맞는지는 알림을 받은 앱이 slot으로 가린다.
const cells = list => [...new Set(list)].sort((a, b) => a - b).join(',')
const when = s => s.kind === 'once' ? at(s.date, s.time).toISOString() : [cells(turns(s).map(t => minutes(t) % 60)), cells(turns(s).map(t => Math.floor(minutes(t) / 60))),
  s.kind !== 'monthly' ? '*' : s.day > 28 ? '28-31' : s.day, '*', s.days.length && s.days.length < 7 ? s.days.join(',') : '*'].join(' ')
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone
const jobName = s => `athena-${s.id}-${hashOf(when(s) + (s.kind === 'once' ? '' : zone())).slice(0, 8)}` // 때를 고치거나 PC의 시간대가 바뀌면 이름이 달라져 엔진의 작업도 새로 건다
const OURS = /^athena-[0-9a-f]{8}-[0-9a-f]{8}$/ // 우리가 건 작업의 이름 꼴. 이 꼴이 아니면 남의 작업이라 건드리지 않는다

// 때가 빠지거나 틀리면 던진다. 화면(keep)과 대화(change.cjs)가 이 하나로 본다.
function sound({kind, time, date, days, day, every, until, end}) {
  if (!['once', 'daily', 'weekly', 'monthly', 'every'].includes(kind) || !CLOCK.test(time)) throw new WorkError('시간을 다시 정해 주세요.')
  if (kind === 'once' && !realDay(date) || kind === 'monthly' && !(Number.isInteger(day) && day >= 1 && day <= 31)) throw new WorkError('날짜를 다시 정해 주세요.')
  if (end && !realDay(end)) throw new WorkError('끝나는 날을 다시 정해 주세요.')
  if (kind === 'every' && !(Number.isInteger(every) && every >= 5 && every <= 1440)) throw new WorkError('5분에서 24시간 사이로 정해 주세요.')
  if (kind === 'every' && !(CLOCK.test(until) && until >= time)) throw new WorkError('끝 시각을 시작 시각보다 뒤로 정해 주세요.')
  if (['weekly', 'every'].includes(kind) && (!days.length || !days.every(d => Number.isInteger(d) && d >= 0 && d <= 6))) throw new WorkError('요일을 하나 이상 골라 주세요.')
}

// 붙여 둔 파일과 폴더에서 이번 회차에 넘길 것을 모은다. 답: marks(파일 → 크기와 고친 때), lack(넘기지 못하는 것과 까닭).
// 새 것만 보는 예약(fresh)이면 앞 회차까지 넘긴 것(given)은 뺀다. 넣지 못했던 파일은 given에 '!'를 붙여 두어 다시 알리지 않는데, 교사가 놓친 일에서 다시 하라고 했으면(again) 그것도 다시 본다.
// copied: 앱이 사본으로 둔 그대로인 파일. 새 것만 볼 때는 새 파일로 치지 않는다.
const markOf = file => { const stat = fs.statSync(file, {throwIfNoEntry: false}); return stat && `${stat.size}/${stat.mtimeMs}` }
async function collect(s, {again = false, barred = () => false, copied = () => false} = {}) {
  const lost = s.paths.filter(p => !fs.existsSync(p)), {files, skipped, over} = await gather(s.paths.filter(p => !lost.includes(p)), {most: COUNT})
  const lack = [...lost.map(p => `${path.basename(p)}: 찾지 못했습니다. 옮겼거나 이름을 바꿨으면 예약한 일에서 다시 붙여 주세요.`),
    ...skipped.filter(x => x.why === '열지 못함').map(x => `${path.basename(x.path)}: 열지 못한 폴더입니다.`), ...(over ? ['폴더에 파일이 너무 많습니다. 볼 것만 모은 폴더를 붙여 주세요.'] : [])]
  const all = [...new Set(files.map(f => f.path))].filter(f => !barred(f)).map(f => [f, markOf(f)]).filter(([f, mark]) => mark && !(s.fresh && (again ? s.given?.[f] : s.given?.[f]?.replace('!', '')) === mark) && !(s.fresh && copied(f)))
  if (all.length > LOAD) lack.push(`파일이 많아 ${LOAD}개만 봤습니다. ${s.fresh ? '나머지는 다음 회차에 봅니다.' : '볼 것만 모은 폴더를 붙여 주세요.'}`)
  return {marks: new Map(all.slice(0, LOAD)), lack}
}

class Schedules {
  // cron(args): hermes cron 명령을 돌려 적힌 글을 준다. 못 돌리면 던진다. home: 엔진의 자리.
  constructor(data, {cron, home}) { Object.assign(this, {file: path.join(data, '정해 둔 때.json'), cron, home, known: new Set(), hung: new Set()}) } // hung: 엔진에 걸어 둔 예약. known: 제때 알았지만 앞일을 기다리는 회차. 차례가 늦어도 늦게 안 것이 아니다
  list() {
    if (!fs.existsSync(this.file)) return []
    try { return JSON.parse(fs.readFileSync(this.file, 'utf8')) } catch { throw new WorkError('예약한 일을 적어 둔 파일을 읽지 못했습니다. 파일은 고치지 않고 그대로 두었습니다.') }
  }
  #keep(list) { keep(this.file, JSON.stringify(list, null, 1)) }
  // 화면에 보일 목록. 다음에 하는 때와 때를 읽기 쉬운 말, 붙인 자료 가운데 지금 없는 것(gone)을 붙인다.
  shown(now = new Date()) { return this.list().map(({given, ...s}) => ({...s, told: told(s), next: slot(s, now, 1)?.toISOString() || '', ...(s.paths?.length && {gone: s.paths.filter(p => !fs.existsSync(p))})})) }
  // 새로 적거나 고친다. 고치면 그때부터 새로 센다(고치기 전의 지난 때를 놓친 것으로 보지 않는다).
  keep({id, text, kind, time, date = '', days = [], day, every, until, end, with: more = false, protect = true, hide = [], free = [], checked, on = true, paths, fresh, agent}, ai, now = new Date(), toggle = false) {
    const list = this.list(), old = id && list.find(s => s.id === id)
    if (id && !old) throw new WorkError('이미 지운 일입니다.')
    if (!old && list.length >= MOST) throw new WorkError(`예약은 ${MOST}개까지 둘 수 있습니다.`)
    const s = {...old, id: old?.id || randomUUID().slice(0, 8), text: String(text ?? '').trim(), kind, time, date: kind === 'once' ? date : '', days: ['weekly', 'every'].includes(kind) ? [...new Set(days)].sort() : [],
      day: kind === 'monthly' ? day : undefined, ...(kind === 'every' ? {every, until} : {every: undefined, until: undefined}),
      end: kind !== 'once' && end || undefined, with: Boolean(more), protect: Boolean(protect), hide, free, checked, on: Boolean(on), ai, agent: agent || undefined, seen: now.toISOString()}
    if (paths) s.paths = [...new Set(paths)] // 주지 않으면(말로 고칠 때) 붙여 둔 것을 그대로 둔다
    s.fresh = Boolean(s.paths?.length && (kind === 'every' || (fresh ?? old?.fresh) && kind !== 'once')) // 몇 분마다 같은 파일을 다시 넣으면 끝없이 쌓여 새 것만 넣는다
    if (!s.text) throw new WorkError('할 일을 적어 주세요.')
    if (s.text.length > 2000) throw new WorkError('할 일은 2,000자까지 적을 수 있습니다.')
    sound(s)
    if (s.paths?.length > ATTACH) throw new WorkError(`파일과 폴더는 ${ATTACH}개까지 붙일 수 있습니다. 폴더에 모아 붙여 주세요.`)
    if (!toggle && old?.kind === 'once' && !old.on) {
      // 이미 처리했거나 때가 지난 회차를 미래로 다시 잡을 때만 켠다.
      const previous = at(old.date, old.time)
      s.on = (old.seen === previous.toISOString() || previous <= now) && (kind !== 'once' || at(date, time) > now)
    }
    if (kind === 'once' && s.on && at(date, time) <= now) throw new WorkError('이미 지난 시간입니다. 앞으로 올 시간으로 정해 주세요.')
    if (s.end && s.on && !slot(s, now, 1)) throw new WorkError('끝나는 날까지 남은 때가 없습니다. 끝나는 날을 뒤로 정해 주세요.')
    this.#keep(old ? list.map(x => x === old ? s : x) : [...list, s])
    return s
  }
  drop(id) { this.#keep(this.list().filter(s => s.id !== id)) }
  // 이 회차로 연 일을 적는다. 화면이 지난 결과로 잇는다. marks: 이 회차에 넘긴 파일(collect). 연 일이 없으면 그것만 적는다.
  ran(id, work, now = new Date(), marks) {
    const list = this.list(), s = list.find(s => s.id === id)
    if (!s) return
    if (work) s.runs = [...(s.runs || []), {at: now.toISOString(), work}].slice(-10)
    if (s.fresh && marks) s.given = {...Object.fromEntries(Object.entries(s.given || {}).filter(([f]) => fs.existsSync(f))), ...Object.fromEntries(marks)}
    this.#keep(list)
  }
  // 때가 됐는데 아직 다루지 않은 회차. 여기서는 적지 않는다. 일을 열거나 놓친 일로 넘긴 쪽이 mark로 적는다
  // (먼저 적으면 일을 열기 전에 앱이 꺼졌을 때 그 회차가 흔적 없이 사라진다). 여러 번 놓친 되풀이도 한 번으로 묶인다.
  // why가 비면 제때다. 앱이 꺼져 있다 켜졌거나(asleep) 늦게 알았으면 'late', 그새 쓰는 AI가 바뀌었으면 'ai'로, 저절로 하지 않고 묻는다.
  // 몇 분마다 하는 것은 곧 다음 때가 오므로 놓친 회차를 묻지 않고 넘긴다. aiOf: 그 예약을 지금 하면 쓸 AI. 맡은 에이전트에 따로 정해 두었으면 지금 고른 AI와 다르다.
  due(ai, now = new Date(), asleep = false, list = this.list(), aiOf = () => ai) {
    return list.flatMap(s => {
      const t = s.on && slot(s, now)
      if (!t || t.toISOString() <= s.seen) return []
      const turn = t.toISOString(), key = s.id + turn
      if (!asleep && now - t <= LATE) this.known.add(key)
      const why = s.ai !== aiOf(s) ? 'ai' : asleep || !this.known.has(key) ? 'late' : ''
      return why === 'late' && s.kind === 'every' ? [] : [{id: s.id, text: s.text, with: s.with, protect: s.protect, slot: turn, told: told(s), ai: s.ai, ...(s.agent && {agent: s.agent}), why}]
    })
  }
  // PC가 절전에 들어간다. 기다리던 회차는 깨어난 뒤에는 꺼져 있어 놓친 일이다.
  slept() { this.known.clear() }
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
  // 걸어 둔 것 가운데 다시 올 때가 없어진 것이 있는가. 했든 놓쳤든 끝난 것은 엔진에서도 치운다.
  over(now = new Date()) {
    const live = new Set(this.list().filter(s => s.on && slot(s, now, 1)).map(s => s.id)), gone = [...this.hung].filter(id => !live.has(id))
    for (const id of gone) this.hung.delete(id)
    return gone.length > 0
  }
  // 엔진의 작업을 목록에 맞춘다. 목록에 없는 우리 작업은 지우고, 없는 것은 건다. 한 번도 정해 둔 적이 없으면 엔진을 부르지 않는다.
  sync(now = new Date()) {
    return this.syncing = (this.syncing || Promise.resolve()).catch(() => {}).then(async () => {
      if (!fs.existsSync(this.file)) return
      const live = this.list().filter(s => s.on && slot(s, now, 1)), want = new Map(live.map(s => [jobName(s), s]))
      this.hung = new Set(live.map(s => s.id))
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

module.exports = {Schedules, collect, sound, told, slot, dayKey, LATE}
