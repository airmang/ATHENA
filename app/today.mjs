// 오늘 화면에 쓰는 셈. 화면과 떼어 두어 시험할 수 있게 한다.
export const dayKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const minutes = time => /^\d{1,2}:\d{2}$/.test(time || '') ? Number(time.split(':')[0]) * 60 + Number(time.split(':')[1]) : null
const plus = (key, days) => { const d = new Date(`${key}T00:00`); d.setDate(d.getDate() + days); return dayKey(d) }

// 교시 시각 파일. 예전에는 시작 시각 목록만 적었다. length는 한 교시의 분이다.
export const bellsOf = kept => Array.isArray(kept) ? {starts: kept, length: 50} : {starts: kept?.starts || [], length: kept?.length || 50}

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
