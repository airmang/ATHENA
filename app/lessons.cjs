// 수업 메모. 반과 과목마다 어디까지 했는지 한 줄씩 적고 그 수업의 자료를 이어 둔다. 학생 이름이 들 수 있어, AI에는 교사가 묻거나 시킬 때(change.cjs)와 입력 칸에 옮겨 보낼 때만 다른 말처럼 가려서 간다.
// 반 이름은 해마다 되풀이되어 학년도(3월부터)마다 따로 둔다.
// [{class, subject, year, notes: [{day, period, text, from}], links: [{work: 일의 id} | {file: PC의 파일}]}]
const fs = require('node:fs')
const path = require('node:path')
const {WorkError, keep} = require('./document.cjs')
const NAME = '수업 메모.json', yearOf = day => Number(day.slice(0, 4)) - (day.slice(5) < '03-01' ? 1 : 0)

function read(data) {
  const file = path.join(data, NAME)
  if (!fs.existsSync(file)) return []
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { throw new WorkError('수업 메모를 적어 둔 파일을 읽지 못했습니다. 파일은 고치지 않고 그대로 두었습니다.') }
}
const find = (list, {class: group, subject, day}) => list.find(l => l.class === group && l.subject === subject && l.year === yearOf(day))
function change(data, at, edit) {
  if (!/^\d{4}-\d\d-\d\d$/.test(at.day)) throw new WorkError('수업 날짜를 알 수 없습니다. 시간표에서 다시 눌러 주세요.')
  const list = read(data), old = find(list, at), lesson = old || {class: String(at.class), subject: String(at.subject), year: yearOf(at.day), notes: [], links: []}
  edit(lesson)
  const next = (old ? list : [...list, lesson]).filter(l => l.notes.length || l.links.length), file = path.join(data, NAME)
  keep(file, JSON.stringify(next, null, 1))
  return next
}
const same = (a, b) => a.work === b.work && a.file === b.file

module.exports = {
  read, find,
  // 한 시간에 한 줄. 비우면 지운다. from은 대화로 적은 일의 번호로, 맡은 일의 from과 같게 쓴다. 교사가 화면에서 고치면 그대로 둔다.
  keep(data, {period, text, from, ...at}) {
    if (!Number.isInteger(period)) throw new WorkError('수업 날짜를 알 수 없습니다. 시간표에서 다시 눌러 주세요.')
    const line = String(text).trim().replace(/\s+/g, ' ').slice(0, 300), {day} = at
    return change(data, at, lesson => { const old = n => n.day === day && n.period === period, by = from ?? lesson.notes.find(old)?.from; lesson.notes = [...lesson.notes.filter(n => !old(n)), ...(line ? [{day, period, text: line, ...(by && {from: by})}] : [])].sort((a, b) => a.day.localeCompare(b.day) || a.period - b.period) })
  },
  link: (data, at, links) => change(data, at, lesson => { for (const one of links) if (!lesson.links.some(l => same(l, one))) lesson.links.push(one) }),
  unlink: (data, at, one) => change(data, at, lesson => { lesson.links = lesson.links.filter(l => !same(l, one)) })
}
