// 베타 동안만 쓰는 사용 기록. 정식 판에는 이 파일을 넣지 않는다(installer.yml, store.yml).
// 이 PC에서 하루치를 횟수로만 합쳐 하루 한 번 보낸다. 값은 아래 목록의 낱말과 정수뿐이고, 말이나 이름, 파일 이름은 들어오는 길이 없다. 사람을 가르는 번호도 없다.
const fs = require('node:fs')
const path = require('node:path')

const END = '2027-03-31' // 베타가 끝나는 날. 지나면 세지도 보내지도 않고 남은 기록을 지운다(마지막 날 것은 보내지 못하고 버린다)
const PLACE = 'https://athena-beta.athena-school.workers.dev' // 받는 곳의 https 주소. 비어 있으면 세기만 하고 보내지 않는다
const FILE = '사용 기록.json'
const KINDS = ['login', 'usage', 'net', 'busy', 'refused', 'late', 'answer', 'start', 'off', 'again']
const AIS = ['chatgpt', 'claude'], MADE = ['hwpx', 'xlsx', 'pptx']
const NAMES = new Set(['retry', 'spot', 'restore', 'save_as', 'review', 'review_added', 'review_freed', 'review_skipped', 'names_found', 'names_added', 'names_unsure', 'unsure_freed',
  ...['work', 'main'].flatMap(who => ['done', 'failed', 'stopped'].map(state => `${who}_${state}`)),
  ...AIS.flatMap(ai => [...KINDS, 'other'].map(kind => `fail_${ai}_${kind}`)),
  'took_under_30s', 'took_30s_to_2m', 'took_2m_to_10m', 'took_over_10m', ...MADE.map(kind => `made_${kind}`),
  // 어디서 막혔는지: AI 연결, 이 PC의 첫 일, 결과 열기, 짚어 고치기, 다른 곳에 저장, 확인 창에서 돌아가기
  'connect_ok', 'connect_failed', 'first_done', 'first_failed', 'open_doc', 'spot_done', 'spot_failed', 'save_as_failed', 'review_back'])

const day = (at = new Date()) => `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`
const over = () => day() > END
const sending = /^https:\/\//.test(PLACE)
let file, version = '0.0.0', on = () => false, others = () => 0, book = {days: {}, sent: []}, began = new Map(), turn = 0, going = null

// 파일에서 읽은 것도, 보내기 직전의 것도 여기서 다시 거른다. 날짜, 판, 목록의 이름, 0에서 9999까지의 정수만 남는다.
function clean(date, record) {
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || !record || typeof record !== 'object') return null
  const counts = {}
  for (const name of NAMES) { const n = Object(record.counts)[name]; if (Number.isInteger(n) && n > 0 && n <= 9999) counts[name] = n }
  return {schema: 1, version: /^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(record.version) ? record.version : version, day: date, counts}
}
function read() {
  let now = {}
  try { now = JSON.parse(fs.readFileSync(file, 'utf8')) || {} } catch {}
  const days = Object.entries(Object(now.days)).map(([date, record]) => clean(date, record)).filter(Boolean)
  book = {days: Object.fromEntries(days.map(d => [d.day, {version: d.version, counts: d.counts}])), sent: (Array.isArray(now.sent) ? now.sent : []).map(b => clean(String(b?.day), b)).filter(Boolean).slice(-30)}
  if (prune()) write()
}
const write = () => { try { fs.writeFileSync(file + '.tmp', JSON.stringify(book)); fs.renameSync(file + '.tmp', file) } catch (error) { console.error(error) } }
// 보내지 못한 기록만 이 PC의 날짜로 두 주가 되면 버린다.
function prune() {
  const cutoff = new Date()
  cutoff.setDate(cutoff.getDate() - 14)
  const old = day(cutoff)
  let changed = false
  for (const date of Object.keys(book.days)) if (date <= old) { delete book.days[date]; changed = true }
  return changed
}
// 끄거나 베타가 끝났을 때. 하던 보내기의 답도 받지 않고, 이 PC에 남은 기록을 지운다. 지우지 못해도 앱은 멈추지 않는다.
function stop() {
  turn += 1; began.clear(); book = {days: {}, sent: []}
  if (file) for (const name of [file, file + '.tmp']) try { fs.rmSync(name, {force: true}) } catch (error) { console.error(error) }
}
const live = () => Boolean(file) && on() && !over()

// 한 번의 확인에서 나온 통계는 함께 저장한다.
function count(name) { if (NAMES.has(name)) add({[name]: 1}) }
function add(counts) {
  if (file && over()) return stop() // 켜 둔 채 끝나는 날을 넘겼다
  if (!live()) return
  const entries = Object.entries(counts).filter(([name, n]) => NAMES.has(name) && Number.isInteger(n) && n > 0)
  if (!entries.length) return
  prune()
  const today = day()
  const record = book.days[today] ||= {version, counts: {}}
  for (const [name, n] of entries) record.counts[name] = Math.min((record.counts[name] || 0) + Math.min(n, 200), 9999)
  write()
}

// 일 하나가 끝날 때. 일에서 읽는 것은 상태, 실패 종류, 어느 AI인지, 짚어서 시킨 말인지뿐이다.
function ended(work) {
  const who = work.id === 'main' ? 'main' : 'work', start = began.get(work.id); began.delete(work.id)
  if (!live() || !['done', 'failed', 'stopped'].includes(work.state)) return
  count(`${who}_${work.state}`)
  if (work.state === 'failed' && AIS.includes(work.fail?.ai)) count(`fail_${work.fail.ai}_${KINDS.includes(work.fail.kind) ? work.fail.kind : 'other'}`)
  if (who === 'main') return
  if (work.state !== 'stopped' && others(work.id) === 0 && (work.messages || []).filter(m => m.who === 'teacher').length + (work.unsent ? 1 : 0) <= 1) count(`first_${work.state}`) // 이 PC에 이 일 하나뿐이고 첫 말일 때. 이어 시킨 말은 세지 않는다
  const took = start ? (Date.now() - start) / 1000 : -1
  if (took >= 0) count(took < 30 ? 'took_under_30s' : took < 120 ? 'took_30s_to_2m' : took < 600 ? 'took_2m_to_10m' : 'took_over_10m')
  if ((work.unsent || work.messages.findLast(m => m.who === 'teacher'))?.spot) { count('spot'); if (work.state !== 'stopped') count(`spot_${work.state}`) }
}

// 지난 날의 기록을 하루치씩 보낸다. 오늘 것은 내일 보낸다. 한 번에 하나만 돌고, 실패하면 두었다가 다음에 다시 보낸다.
function send() {
  return going ||= (async () => {
    if (!file) return
    if (!live()) return stop()
    if (prune()) write()
    if (!sending) return
    for (const date of Object.keys(book.days).filter(d => d < day()).sort()) {
      const body = clean(date, book.days[date]), mine = turn
      if (!body) { delete book.days[date]; continue }
      let status = 0
      try { status = (await fetch(PLACE, {method: 'POST', redirect: 'error', headers: {'content-type': 'application/json'}, body: JSON.stringify(body), signal: AbortSignal.timeout(10000)})).status } catch {}
      if (mine !== turn) return // 그사이 껐다
      if (!live() || status === 410) return stop() // 410: 받는 곳이 베타를 끝냈다
      // 받았으면(204) 보낸 것으로 적는다. 받는 곳이 그 글을 받지 않겠다고 하면(400, 413) 버리고 다음 날 것으로 간다. 그 밖에는 두었다가 다시 보낸다.
      if (![204, 400, 413].includes(status)) return
      delete book.days[date]; if (status === 204) book.sent = [...book.sent, body].slice(-30)
      write()
    }
  })().catch(console.error).finally(() => { going = null })
}

function start({works, home, version: v, prefs}) {
  file = path.join(home, FILE); version = String(v).match(/^\d{1,3}\.\d{1,3}\.\d{1,3}(?!\d)/)?.[0] || '0.0.0'; on = () => prefs().share === true
  others = id => works.works ? [...works.works.values()].filter(w => w.id !== 'main' && w.id !== id).length : -1
  if (over()) return stop()
  if (live()) read(); else stop()
  works.on('change', work => { if (live() && work.state === 'working' && !began.has(work.id)) began.set(work.id, Date.now()) })
  works.on('end', work => { try { ended(work) } catch (error) { console.error(error) } })
  works.on('count', count)
  works.on('counts', add)
  send(); setInterval(send, 3600 * 1000).unref()
}

// 설정의 "보낸 기록"에 그대로 보여 줄 것. 보내는 글 그대로다.
const view = () => ({end: END, sending, waiting: Object.keys(book.days).sort().map(date => clean(date, book.days[date])).filter(Boolean), sent: book.sent})

module.exports = {start, count, add, send, stop, view, FILE, NAMES}
