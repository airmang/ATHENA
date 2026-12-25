// 오늘 화면의 수업 메모, 먼저 해 둘 것, 퇴근 전 정리. 셈은 today.mjs가 하고 여기서는 그린다. AI는 부르지 않는다.
import {lessonNote, lessonOf, wrapUp, lacks, dayKey} from './today.mjs'

// 화면(screen.mjs)의 것을 받아 쓴다. desk(): 받아 둔 오늘 자료, reload(): 다시 읽어 그리기, hand(글): 메인 입력 칸에 적기만 하기, go(일 id): 그 일 열기, waits(일 id): 정할 것이 남은 일인지
export function dayParts({el, call, quiet, dateText, clockText, desk, works, reload, hand, go, waits}) {
  const box = document.getElementById('lesson'), [title, past, older] = ['h2', '.lately', 'details'].map(s => box.querySelector(s)), memo = box.querySelector('input'), links = box.querySelector('.links'), pick = box.querySelector('select')
  const key = (button, at) => { button.dataset.at = at; return button } // 다시 그려도 초점을 남길 자리 이름
  const button = (text, onclick, at, label) => key(el('button', text, {type: 'button', onclick, ...(label && {ariaLabel: label})}), at)
  const row = (name, note, ...buttons) => { const line = el('div'), acts = el('span', ''); acts.append(...buttons); line.append(el('b', name), ...(note ? [el('small', note)] : []), acts); return line }
  const noteAt = at => lessonNote(desk().lessons || [], desk().clock.weeks, at, dayKey(new Date()))
  const keptOf = at => lessonOf(desk().lessons || [], at), moved = new Map() // 정리에서 마감을 옮긴 일의 앞 마감 {was, to}
  let first = '' // 열었을 때의 메모
  let open = null // 지금 연 수업 칸 {day, lesson}

  function drawLinks() {
    const {lesson, day} = open, at = {class: lesson.class, subject: lesson.subject, day}, kept = keptOf(open)?.links || []
    const change = job => quiet(job.then(list => { desk().lessons = list; drawLinks() }))
    links.replaceChildren(...kept.flatMap(link => {
      const work = link.work && works().find(w => w.id === link.work), name = link.file ? link.file.split(/[\\/]/).pop() : work?.title
      if (!name) return [] // 이어 둔 일을 지웠다
      return [row(name, link.file ? '파일' : '맡긴 일', button('열기', () => link.file ? quiet(call('openLesson', {at, file: link.file})) : shut(() => go(link.work)), '', `${name} 열기`), button('빼기', () => change(call('unlinkLesson', {at, link})), '', `${name} 빼기`))]
    }))
    pick.replaceChildren(el('option', '맡긴 일 잇기', {value: ''}), ...works().filter(w => w.id !== 'main' && !kept.some(l => l.work === w.id)).slice(0, 50).map(w => el('option', w.title, {value: w.id})))
    pick.hidden = pick.options.length < 2
    pick.onchange = () => { if (pick.value) change(call('linkLesson', {at, work: pick.value})) }
    box.querySelector('.attach').onclick = () => change(call('linkLesson', {at}))
  }
  function show(at) {
    open = at
    const {lesson, day} = at, {own, past: last} = noteAt(at), notes = (keptOf(at)?.notes || []).filter(n => last && n !== own && (n.day < last.day || n.day === last.day && n.period < last.period))
    title.textContent = `${lesson.class} ${lesson.subject} · ${dateText(day)} ${lesson.period}교시`.trim()
    past.replaceChildren(...(last ? [el('b', `지난 시간 ${dateText(last.day)}`), ` ${last.text}`] : [desk().unread || '지난 시간에 적은 메모가 없습니다.']))
    older.hidden = !notes.length; older.open = false
    older.replaceChildren(el('summary', `앞서 적은 메모 ${notes.length}개`), ...notes.reverse().map(n => el('p', `${dateText(n.day)} ${n.text}`)))
    memo.value = first = own?.text || ''
    drawLinks(); box.showModal(); memo.focus()
  }
  // 어떻게 닫아도 바뀐 메모는 저장한다. 저장하지 못하면 열어 둔 채 까닭을 알린다.
  const save = async () => { if (memo.value.trim() === first) return; const {lesson, day} = open, text = memo.value; return call('keepLesson', {class: lesson.class, subject: lesson.subject, day, period: lesson.period, text}).then(list => { desk().lessons = list; first = text.trim() }) }
  const shut = then => quiet(save().then(() => { box.close(); return then?.() }))
  box.oncancel = event => { event.preventDefault(); shut() }
  box.querySelector('form').onsubmit = event => { event.preventDefault(); shut() }
  // 보내지 않는다. 메인 대화의 입력 칸에 적기만 하고, 보낼 때는 다른 말처럼 가려서 간다.
  box.querySelector('.hand').onclick = () => quiet(save().then(() => {
    const {lesson, day} = open, {own, past} = noteAt(open), end = text => /[.!?]$/.test(text) ? text : text + '.'
    box.close()
    hand([`${dateText(day)} ${lesson.period}교시 ${lesson.class} ${lesson.subject} 수업 준비를 도와줘.`, past && end(`지난 시간 메모: ${past.text}`), own && end(`이번 시간 메모: ${own.text}`)].filter(Boolean).join(' '))
  }))
  box.onclose = () => { if (open) quiet(save().then(reload)); open = null } // 크로뮴은 Esc를 잇달아 누르면 묻지 않고 닫는다

  return {
    show,
    // 시간표의 수업 칸을 누를 수 있게 하고 메모를 작게 곁들인다. 지난 칸에는 그때 적은 것만 보인다.
    lesson(cell, at) {
      const {own, past, first} = noteAt(at), text = own?.text || (first && at.day >= dayKey(new Date()) ? past.text : ''), press = button('', () => show(at), `수업/${at.day}/${at.lesson.period}`)
      press.replaceChildren(...cell.childNodes)
      if (text) press.append(el('small', own ? text : `지난: ${text}`, {className: 'memo', title: text}))
      press.title = text || '수업 메모 적기'
      cell.replaceChildren(press)
    },
    next: at => noteAt(at),
    // 아직 안 이은 것. rows: [메뉴 단추 id, 이름, 무엇이 좋아지는지]
    setup(have, names) {
      const shut = JSON.parse(localStorage.getItem('nudgeShut') || '[]'), left = lacks(have, shut)
      if (!left.length) return {left, parts: []}
      const head = el('h2', '먼저 해 두면 좋은 것'), list = el('div', '', {className: 'lines'})
      head.append(button('닫기', () => { localStorage.setItem('nudgeShut', JSON.stringify([...shut, 'setup'])); quiet(reload()) }, 'setup/닫기')); head.lastChild.title = '다시 보이지 않습니다. 메뉴에서 언제든 정할 수 있습니다'
      list.append(...left.map(id => row(names[id][0], names[id][1], button('넣기', () => document.getElementById(id).click(), `setup/${id}`, `${names[id][0]} 넣기`))))
      return {left, parts: [head, list]}
    },
    // 퇴근 전 정리. 남은 맡은 일은 "챙길 것"에 그대로 두고 거기에 마감을 옮기는 단추를 더한다(acts). until: 챙길 것에 함께 보일 마감
    wrap(ready) {
      const {clock, bells, duties, year} = desk() || {}, out = desk() && wrapUp({weeks: ready ? clock.weeks : [], bells, duties, year, works: works().filter(w => w.id !== 'main' && !waits(w.id))}), change = ask => quiet(call('keepDuty', ask).then(reload, error => { reload(); throw error }))
      if (!out) return {until: '', acts: () => [], parts: []}
      const {done, left, next} = out, column = (name, lines, none) => { const part = el('section', ''), list = el('div', '', {className: 'lines'}); list.append(...(lines.length ? lines : [el('p', none)])); part.append(el('h3', name), list); return part }
      const act = (d, text, ask) => button(text, () => change({id: d.id, ...ask}), `${d.id}/${text}`, `${d.text} ${text}`)
      const later = d => { const old = moved.get(d.id)
        if (old?.to === d.due) return [act(d, '되돌리기', {due: old.was})] // 옮긴 자리에서 앞 마감으로 돌린다
        if (d.due > dayKey(new Date())) return []
        const move = act(d, `${next.word}로`, {due: next.day}), go = move.onclick; move.title = dateText(next.day); move.onclick = () => { moved.set(d.id, {was: d.due, to: next.day}); go() }; return [move] }
      return {until: next.day, acts: later, parts: [el('h2', '퇴근 전 정리'), ...(left.length ? [el('p', `오늘까지인데 남은 맡은 일 ${left.length}개는 위의 "챙길 것"에 있습니다.`)] : []),
        column('오늘 끝낸 일', [...done.map(d => row(d.text, '맡은 일', act(d, '되돌리기', {done: false}))), ...out.works.slice(0, 6).map(w => row(w.title, '맡긴 일', button('열기', () => go(w.id), `끝/${w.id}`, `${w.title} 열기`)))], '오늘 끝낸 일이 없습니다.'),
        column(`${next.word} ${next.word.endsWith('요일') ? dateText(next.day).replace(/ \(.\)$/, '') : dateText(next.day)}`, [...(next.lesson ? [row(`${next.lesson.period}교시 ${next.lesson.class} ${next.lesson.subject}`.trim(), `첫 수업${next.start ? ` · ${clockText(next.start)} 시작` : ''}`)] : []), ...next.events.map(e => row(e.name, '학교 일정'))], '정해진 수업과 학교 일정이 없습니다.')]}
    }
  }
}
