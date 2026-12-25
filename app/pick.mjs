// 입력칸에서 "/"와 "@"를 치면 뜨는 고르기 목록. 무엇을 고를 수 있는지는 screen.mjs가 주고, 여기서는 좁히기와 글쇠, 그리기만 한다.
// @로 고른 것은 글에 들어간 이름(call)과 그것이 무엇인지(kind, 일 id, 파일 이름)를 함께 들고 다닌다(called). 이름만 남기고 다시 풀면 이름이 비슷한 다른 일의 번호가 나간다.
const MAIN = 'main', TOOL = /\.html$/i
const stamp = at => { const d = new Date(at); return `${d.getMonth() + 1}월 ${d.getDate()}일 ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` }

// here: 지금 쓰는 일, works: 모든 일, drafts: 이번 말에 넣는 자료 [{name}], forms: 학교 양식과 공통 자료 [{name, shared}], roles: 에이전트의 이름(통계 담당, 수학 도우미).
// as: 그 일에 놓인 자료의 이름. 이름이 겹치면 뒤에 무엇인지를 붙인다. 같은 이름의 일은 어느 쪽이 먼저인지 바뀔 수 있어 모두 만든 때를 붙인다.
export function callable(here, works, {drafts = [], forms = [], roles = []} = {}) {
  const out = [], used = new Set()
  const put = (kind, name, again, more) => { let call = name; for (let n = 1; used.has(call); n++) call = `${name}(${again}${n > 1 ? ' ' + n : ''})`; used.add(call); out.push({kind, call, ...more}) }
  for (const {name} of here.documents) put('doc', name, '', {name})
  for (const name of new Set(here.messages.flatMap(m => m.files || []))) put('source', name, '넣은 자료', {as: name})
  for (const draft of drafts) put('draft', draft.name, '이번 자료', {file: draft.file})
  const others = works.filter(w => w.id !== MAIN && w.id !== here.id), titles = new Map()
  for (const w of others) titles.set(w.title, (titles.get(w.title) || 0) + 1)
  const called = w => titles.get(w.title) > 1 ? `${w.title}(${stamp(w.created)})` : w.title
  // 보호를 끈 일에는 보호를 켠 일의 이야기를 주지 않는다(work.cjs의 #pasts). 문서는 교사가 고른 자료로 들어간다.
  for (const w of others) if (here.protect !== false || !w.protect) put('work', called(w), '지난 일', {work: w.id})
  for (const w of others) for (const d of w.documents) if (!TOOL.test(d.name) && !d.versions.at(-1).localRoster) {
    // 보호를 끈 일의 글에는 보호를 켠 일의 제목을 적지 않는다. 제목에 학생 이름이 있을 수 있다.
    if (here.protect === false && w.protect) put('workdoc', d.name, stamp(w.created), {work: w.id, name: d.name}); else put('workdoc', `${called(w)}의 ${d.name}`, '문서', {work: w.id, name: d.name})
  }
  for (const shared of [false, true]) for (const form of forms) if (Boolean(form.shared) === shared) put('form', form.name, shared ? '공통 자료' : '학교 양식', {key: form.key, shared})
  for (const name of roles) put('role', name, '에이전트', {name})
  return out
}
// 골라 둔 것(items) 가운데 글에 아직 남아 있는 것을 적힌 차례대로. 고른 이름끼리 앞이 같을 수 있어 긴 이름부터 본다.
// 이미 고른 이름이므로 앞에 글이 붙어 있어도 센다. 놓치면 그 일이 아는 이름이 가려지지 않고 나간다.
export function calledIn(text, items) {
  const long = [...items].sort((a, b) => b.call.length - a.call.length)
  return [...new Set([...text.matchAll(/@/g)].map(m => long.find(item => text.startsWith(item.call, m.index + 1))).filter(Boolean))]
}

// 쓰는 자리 바로 앞의 "/말"이나 "@말". 글머리나 빈칸 뒤에서만 뜬다. 3/4, 주소, 이메일은 아니다.
export function tokenAt(text, caret) {
  const m = text.slice(0, caret).match(/(?<!\S)([/@])(?!\s)([^\n/@]{0,60})$/)
  return m && {kind: m[1], query: m[2], start: m.index}
}
// 한글을 친 글쇠 차례로 푼다. "현자"까지 쳤을 때도 "현장"에 맞고, 겹받침이 되었다 풀리는 "학ㅅ"도 맞는다.
const CHO = [...'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'], JUNG = 'ㅏ ㅐ ㅑ ㅒ ㅓ ㅔ ㅕ ㅖ ㅗ ㅗㅏ ㅗㅐ ㅗㅣ ㅛ ㅜ ㅜㅓ ㅜㅔ ㅜㅣ ㅠ ㅡ ㅡㅣ ㅣ'.split(' '), JONG = ' ㄱ ㄲ ㄱㅅ ㄴ ㄴㅈ ㄴㅎ ㄷ ㄹ ㄹㄱ ㄹㅁ ㄹㅂ ㄹㅅ ㄹㅌ ㄹㅍ ㄹㅎ ㅁ ㅂ ㅂㅅ ㅅ ㅆ ㅇ ㅈ ㅊ ㅋ ㅌ ㅍ ㅎ'.split(' ')
const TIED = {ㄳ: 'ㄱㅅ', ㄵ: 'ㄴㅈ', ㄶ: 'ㄴㅎ', ㄺ: 'ㄹㄱ', ㄻ: 'ㄹㅁ', ㄼ: 'ㄹㅂ', ㄽ: 'ㄹㅅ', ㄾ: 'ㄹㅌ', ㄿ: 'ㄹㅍ', ㅀ: 'ㄹㅎ', ㅄ: 'ㅂㅅ'}
const spell = (text, first) => [...text.normalize('NFC').toLowerCase().replace(/\s/g, '')].map(c => {
  const n = c.charCodeAt(0) - 0xac00
  return n < 0 || n > 11171 ? TIED[c] || c : CHO[Math.floor(n / 588)] + (first ? '' : JUNG[Math.floor(n % 588 / 28)] + JONG[n % 28])
}).join('')
// 맞는 정도. 낮을수록 잘 맞고, 맞지 않으면 -1. 설명은 두 글자부터 본다.
export function fits(query, {name, about = ''}) {
  const q = spell(query), at = spell(name).indexOf(q)
  if (at >= 0) return at ? 1 : 0
  if (/^[ㄱ-ㅎ]+$/.test(q)) return spell(name, true).includes(q) ? 2 : -1
  return query.replace(/\s/g, '').length > 1 && spell(about).includes(q) ? 3 : -1
}
// groups: [{title, rows: [{name, about, call}]}]. 이름을 다 적고 띄어 쓴 뒤로는 고른 것으로 보고 닫는다.
export function narrow(query, groups) {
  if (groups.some(g => g.rows.some(row => row.call && query.startsWith(row.call + ' ')))) return {groups: [], best: null}
  const left = groups.map(({title, rows}) => ({title, rows: rows.map(row => ({row, fit: fits(query, row)})).filter(r => r.fit >= 0).sort((a, b) => a.fit - b.fit).slice(0, !query && rows[0]?.call ? 5 : 8)})).filter(g => g.rows.length)
  const best = left.flatMap(g => g.rows).reduce((a, b) => a && a.fit <= b.fit ? a : b, null)
  return {groups: left.map(g => ({title: g.title, rows: g.rows.map(r => r.row)})), best: best?.row || null}
}

// source(kind, fresh): 고를 것의 묶음. fresh는 목록이 막 뜰 때만 참이라 그때 자료를 새로 받고 look을 다시 부른다.
// 줄마다 text(그 자리에 들어갈 글)와 run(고른 뒤 할 일)을 둔다.
export function picker({input, box, source}) {
  let open = null, shut = null, chosen = null, rows = [], composing = false // shut: 닫거나 고른 자리. 그 글자가 남아 있는 동안 다시 띄우지 않는다
  const el = (tag, text, props) => Object.assign(document.createElement(tag), {textContent: text, ...props})
  const close = () => {
    open = chosen = null; rows = []; box.hidden = true; box.replaceChildren()
    for (const name of ['role', 'aria-expanded', 'aria-controls', 'aria-autocomplete', 'aria-activedescendant']) input.removeAttribute(name)
  }
  const point = row => {
    chosen = row
    rows.forEach((one, n) => { const node = box.querySelector(`#pick${n}`); node.setAttribute('aria-selected', one === row); if (one === row) { input.setAttribute('aria-activedescendant', node.id); node.scrollIntoView({block: 'nearest'}) } })
  }
  // event: 글을 쳤을 때의 input. 그때만 새로 띄우고, 그 밖에는 떠 있는 목록을 맞추거나 닫기만 한다.
  function look(event) {
    const typed = event?.type === 'input'
    const token = document.activeElement === input && input.selectionStart === input.selectionEnd && tokenAt(input.value, input.selectionStart), mark = token && token.kind + token.start
    if (shut && (input.value[shut.slice(1)] !== shut[0] || typed && event.data === shut[0] && mark === shut)) shut = null // 보내서 비었거나 그 글자를 다시 쳤다
    if (!token || mark === shut || !open && !typed) return open && close()
    const fresh = open !== mark, held = chosen?.name, {groups, best} = narrow(token.query, source(token.kind, fresh))
    if (!groups.length) return open && close()
    open = mark; rows = groups.flatMap(g => g.rows)
    let n = 0
    box.replaceChildren(...groups.map(({title, rows}) => {
      const group = el('div', '', {role: 'group'}); group.setAttribute('aria-label', title)
      group.append(el('h3', title, {ariaHidden: 'true'}), ...rows.map(row => { const line = el('div', '', {id: 'pick' + n++, role: 'option', onclick: () => choose(row)}); line.append(el('b', row.name), ...(row.about ? [el('span', row.about)] : [])); return line }))
      return group
    }))
    box.setAttribute('aria-label', token.kind === '/' ? '할 일과 스킬' : '가리킬 자료와 일'); box.hidden = false
    for (const [name, value] of [['role', 'combobox'], ['aria-expanded', 'true'], ['aria-controls', box.id], ['aria-autocomplete', 'list']]) input.setAttribute(name, value)
    point(!typed && rows.find(row => row.name === held) || best) // 자료가 늦게 와 다시 그릴 때는 짚던 줄을 지킨다
  }
  function choose(row) {
    if (composing) { input.blur(); input.focus() } // 조합하던 글자를 먼저 맺는다. 그대로 바꾸면 그 글자가 뒤에 또 들어간다
    const {start, kind} = tokenAt(input.value, input.selectionStart) || {}
    close(); if (start == null) return
    input.setRangeText(row.text || '', start, input.selectionStart, 'end')
    shut = row.text?.[0] === kind ? kind + start : null
    input.dispatchEvent(new Event('input')); row.run?.()
  }
  input.addEventListener('compositionstart', () => { composing = true }); input.addEventListener('compositionend', () => { composing = false })
  input.addEventListener('blur', () => { if (!composing) close() })
  document.addEventListener('selectionchange', () => { if (open) look() })
  box.onmousedown = event => event.preventDefault() // 초점은 입력칸에 둔다
  return {
    look,
    // 목록이 쓴 글쇠면 참. 떠 있지 않으면 아무 글쇠도 받지 않는다.
    key(event) {
      if (!open || event.isComposing || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return false
      const step = {ArrowDown: 1, ArrowUp: -1}[event.key]
      if (step) point(rows[(rows.indexOf(chosen) + step + rows.length) % rows.length])
      else if (event.key === 'Escape') { shut = open; close(); event.stopPropagation() } // 화면의 Esc(하던 일 멈추기)로 넘기지 않는다
      else if (event.key === 'Enter' || event.key === 'Tab') { if (!event.repeat) choose(chosen) }
      else return false
      event.preventDefault(); return true
    }
  }
}
