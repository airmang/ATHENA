// 오늘 화면에 쓰는 셈. 화면과 떼어 두어 시험할 수 있게 한다.
export const dayKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const minutes = time => /^\d{1,2}:\d{2}$/.test(time || '') ? Number(time.split(':')[0]) * 60 + Number(time.split(':')[1]) : null
const plus = (key, days) => { const d = new Date(`${key}T00:00`); d.setDate(d.getDate() + days); return dayKey(d) }

// 교시 시각 파일. 예전에는 시작 시각 목록만 적었다. length는 한 교시의 분이다.
export const bellsOf = kept => Array.isArray(kept) ? {starts: kept, length: 50} : {starts: kept?.starts || [], length: kept?.length || 50}

// 한 교시의 분. 적어 둔 것이 없으면 정해 둔 학교의 이름으로 학교급을 본다.
export const lessonLength = (kept, school = '') => kept ? bellsOf(kept).length : school.includes('초등학교') ? 40 : school.includes('중학교') ? 45 : 50

// 교시 시각의 빈 칸을 앞 교시의 시작 + 한 교시 + 쉬는 시간 10분으로 채운다. own은 교사가 적거나 지운 칸이라 덮지 않는다.
// 점심의 자리와 길이는 학교마다 달라 5교시는 짐작하지 않는다. 교사가 5교시를 적으면 그 뒤를 채운다.
export function fillBells(cells, length) {
  const out = []
  for (const [k, {value, own}] of cells.entries()) {
    const from = minutes(out[k - 1]), at = from + length + 10
    out.push(own ? value : !k || k === 4 || from == null || at >= 1440 ? '' : `${String(Math.floor(at / 60)).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}`)
  }
  return out
}

// 화면이 "이번 주"로 보이는 주의 월요일. 일요일에는 다음 날인 월요일이다. 시간표 화면과 오늘 화면이 이 하나를 같이 쓴다.
export const mondayOf = (day, weeks = 0) => { const d = new Date(day); d.setDate(d.getDate() + 1 - d.getDay() + weeks * 7); return d }

// 이번 주부터 빈틈없이 받아 둔 주의 수업을 날짜순으로 편다. 받지 않은 주가 나오면 거기서 멈춘다. 이번 주를 받지 않았으면 다음 주가 있어도 비어 있다.
// 빠진 수업은 넣지 않고, 옮겨 온 수업은 옮겨 온 자리에 있다.
function ahead(weeks, today) {
  const found = [], byMonday = new Map(weeks.map(w => [w.monday, w]))
  for (let monday = dayKey(mondayOf(`${today}T00:00`)); byMonday.get(monday)?.known; monday = plus(monday, 7)) found.push(...byMonday.get(monday).lessons.filter(l => !l.gone).map(lesson => ({day: plus(monday, lesson.day - 1), lesson})))
  return found.sort((a, b) => a.day.localeCompare(b.day) || a.lesson.period - b.lesson.period)
}

// 지금 수업과 다음 수업. 교시 시각을 적지 않았거나 오늘 수업의 시각이 비었으면 어느 수업이 지났는지 알 수 없어 말하지 않는다(timed: false).
// 다음 수업이 없으면(방학이거나 그 뒤 주를 아직 받지 않음) next가 null이다.
export function lessonsAt(weeks, kept, now = new Date()) {
  const {starts, length} = bellsOf(kept), today = dayKey(now), at = now.getHours() * 60 + now.getMinutes()
  const list = ahead(weeks, today), start = p => minutes(starts[p - 1]), todays = list.filter(x => x.day === today)
  if (!starts.some(minutes) || todays.some(x => start(x.lesson.period) == null)) return {timed: false, now: null, next: null}
  const pick = x => x && {...x, start: starts[x.lesson.period - 1] || ''}
  // 한 교시는 정한 길이만큼이되, 시각을 적은 바로 다음 교시가 그보다 먼저 시작하면 거기서 끝난다.
  const end = p => { const after = starts.slice(p).map(minutes).find(m => m != null); return after > start(p) ? Math.min(start(p) + length, after) : start(p) + length }
  return {timed: true,
    now: pick(todays.find(x => start(x.lesson.period) <= at && at < end(x.lesson.period))) || null,
    next: pick(list.find(x => x.day > today || x.day === today && start(x.lesson.period) > at)) || null}
}

// 빈 메인 대화 위에 권하는 것. 먼저 정해 둘 것(학사일정, 학생 명단, 말투)이 남아 있으면 그것만, 다 했거나 닫았으면 지금 해 볼 만한 일 둘까지를 준다.
// 이 PC에 있는 것으로만 고르고 권할 것이 없으면 빈 목록이다. shut: 닫은 것('setup')과 오늘 그만 보기로 한 날짜.
export function nudges({year, lists = [], mine, duties = []}, shut = [], now = new Date()) {
  const today = dayKey(now), left = [!year && 'year', !lists.length && 'names', !mine && 'soul'].filter(Boolean)
  if (left.length && !shut.includes('setup')) return {setup: left}
  if (shut.includes(today)) return {}
  const duty = duties.filter(d => !d.done && d.due && d.due <= plus(today, 7)).sort((a, b) => a.due.localeCompare(b.due))[0]
  const event = (year?.events || []).filter(e => e.day >= plus(today, 2) && e.day <= plus(today, 21) && !e.off && !/휴업|공휴|방학/.test(`${e.name} ${e.note || ''}`)).sort((a, b) => a.day.localeCompare(b.day))[0]
  return {...(duty && {duty}), ...(event && {event})}
}

// 그 학년도, 그 반과 과목에 적어 둔 것(lessons.cjs와 같은 기준). 반 이름은 해마다 되풀이된다.
export const lessonOf = (list, {day, lesson}) => list.find(l => l.class === lesson.class && l.subject === lesson.subject && l.year === Number(day.slice(0, 4)) - (day.slice(5) < '03-01' ? 1 : 0))
// 한 수업 칸에 보일 메모. own: 그 시간에 적은 것, past: 같은 반·과목의 지난 시간 것, first: 지난 메모 뒤로 처음 오는 칸인지.
// today보다 앞선 칸은 세지 않아, 메모를 적지 않고 넘긴 시간이 있어도 다음 칸에 보인다.
export function lessonNote(list, weeks, {day, lesson}, today = '') {
  const later = (a, b) => a.day > b.day || a.day === b.day && a.period > b.period, here = {day, period: lesson.period}
  const notes = lessonOf(list, {day, lesson})?.notes || [], past = notes.findLast(n => later(here, n)) || null
  const between = past && weeks.some(w => w.lessons.some(l => { const at = {day: plus(w.monday, l.day - 1), period: l.period}; return !l.gone && l.class === lesson.class && l.subject === lesson.subject && at.day >= today && later(at, past) && later(here, at) }))
  return {own: notes.find(n => n.day === day && n.period === lesson.period) || null, past, first: Boolean(past) && !between}
}

// 오늘 화면에 아직 안 이은 것. 메뉴 단추의 id로 준다. 권하는 것을 닫았으면(nudges와 같은 'setup') 비운다.
export const lacks = ({ready, year, rosters, duties = []}, shut = []) => shut.includes('setup') ? [] : [!ready && 'clock', !year && 'year', !rosters && 'names', !duties.length && 'term'].filter(Boolean)

// 퇴근 전 정리. 평일에 그날 마지막 수업이 끝났거나 오후 4시가 지났을 때만 준다. 보일 것이 없으면 null이다.
// next: 주말과 학사일정의 쉬는 날을 건너뛴 다음 날의 첫 수업, 마감, 학교 일정
export function wrapUp({weeks = [], bells, duties = [], year, works = []}, now = new Date()) {
  const today = dayKey(now), at = lessonsAt(weeks, bells, now), list = ahead(weeks, today), todays = list.filter(x => x.day === today)
  const over = at.timed && todays.length && !at.now && at.next?.day !== today
  if ([0, 6].includes(now.getDay()) || !over && now.getHours() < 16) return null
  const on = time => time && dayKey(new Date(time)) === today, rest = key => [0, 6].includes(new Date(`${key}T00:00`).getDay()) || (year?.events || []).some(e => e.off && e.day === key)
  let day = plus(today, 1); while (rest(day)) day = plus(day, 1)
  const left = duties.filter(d => !d.done && d.due).sort((a, b) => a.due.localeCompare(b.due))
  const first = list.find(x => x.day === day)?.lesson || null
  const next = {day, word: day === plus(today, 1) ? '내일' : day <= plus(today, 6) ? `${'일월화수목금토'[new Date(`${day}T00:00`).getDay()]}요일` : '다음 등교일', lesson: first, start: first && bellsOf(bells).starts[first.period - 1] || '', duties: left.filter(d => d.due > today && d.due <= day), events: (year?.events || []).filter(e => e.day === day)}
  const out = {done: duties.filter(d => on(d.done)), works: works.filter(w => w.state === 'done' && on(w.updated)), left: left.filter(d => d.due <= today), next}
  return out.done.length || out.works.length || out.left.length || next.lesson || next.duties.length || next.events.length ? out : null
}
