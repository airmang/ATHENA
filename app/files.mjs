// 파일 화면. 교사가 고른 폴더와 아테나가 만든 문서를 훑고, 고른 파일을 일에 넣는다.
// 경로가 맞는지는 앱(files.cjs)이 부를 때마다 본다. 여기서는 그리기와 고르기만 한다.
import {rich} from './rich.mjs'
import {showPeek} from './peek.mjs'

const collator = new Intl.Collator('ko', {numeric: true, sensitivity: 'base'})
const UNITS = ['B', 'KB', 'MB', 'GB', 'TB']
export const words = {
  size: n => { let k = 0; while (n >= 1000 && k < UNITS.length - 1) { n /= 1024; k++ } return `${k && n < 10 ? Math.round(n * 10) / 10 : Math.round(n)}${UNITS[k]}` },
  date: (at, now = new Date()) => { const d = new Date(at), today = d.toDateString() === now.toDateString(); return today ? d.toLocaleTimeString('ko-KR', {hour: 'numeric', minute: '2-digit'}) : d.getFullYear() === now.getFullYear() ? `${d.getMonth() + 1}월 ${d.getDate()}일` : `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.` }
}
// 폴더가 늘 먼저다. 같은 값끼리는 이름으로 견준다.
export function order(list, by = 'name', down = false) {
  const way = down ? -1 : 1, name = (a, b) => collator.compare(a.name, b.name)
  return [...list].sort((a, b) => b.dir - a.dir || (by === 'name' || a.dir && by === 'size' ? (by === 'name' ? way : 1) * name(a, b) : way * (a[by] - b[by]) || name(a, b)))
}
// 쉼표로 나눈 표를 칸으로 푼다. 따옴표 안의 쉼표와 줄바꿈은 그대로 둔다.
export function cells(text, most = 200) {
  const rows = [[]]; let cell = '', inside = false
  for (let n = 0; n < text.length && rows.length <= most; n++) {
    const c = text[n]
    if (inside) { if (c !== '"') cell += c; else if (text[n + 1] === '"') { cell += c; n++ } else inside = false }
    else if (c === '"' && !cell) inside = true
    else if (c === ',') { rows.at(-1).push(cell); cell = '' }
    else if (c === '\n') { rows.at(-1).push(cell.replace(/\r$/, '')); cell = ''; rows.push([]) }
    else cell += c
  }
  if (cell || rows.at(-1).length) rows.at(-1).push(cell); else rows.pop()
  return rows.slice(0, most)
}

// 한 번에 하나만 돈다. 도는 사이에 온 것은 끝난 뒤 한 번만 더 돌려, 겹치거나 늦은 답이 새 답을 덮지 않게 한다.
export function once(job) {
  let now = null, again = false
  const run = async () => { do { again = false; await job() } while (again) }
  return () => { if (now) { again = true; return now } return now = run().finally(() => { now = null }) }
}

const MADE = 'made:', ROW = 36, CARRY = 'text/x-files'
// pane: 화면 전체 대신 대화 옆 칸에 그릴 자리. 이때 넣기는 보고 있는 대화에만 한다.
// 앞 화면(screen.mjs)이 넘기는 것: call, quiet, el, notice, ask(이름을 적는 작은 창), open(이 화면을 연다), here(지금 보던 일), put(목록을 그 자리에 넣는다), frame(문서 미리보기를 창에 맞춘다)
export function filing({call, quiet, el, notice, ask, open, here, put, frame, pane = null}) {
  const button = (text, onclick, props = {}) => el('button', text, {type: 'button', onclick, ...props})
  const box = pane || el('dialog', '', {id: 'filesroom', className: 'room', ariaLabel: '파일'}), seen_ = () => pane ? !pane.hidden : box.open, section = el('section'), head = el('div', '', {className: 'head'})
  const crumbs = el('nav', '', {ariaLabel: '지금 폴더'}), find = el('input', '', {type: 'search', className: 'find', ariaLabel: '파일 이름으로 찾기'}), tools = el('div', '', {className: 'tools'})
  const sorts = el('div', '', {className: 'sorts', role: 'group', ariaLabel: '차례'}), rows = el('div', '', {className: 'rows', tabIndex: 0, role: 'listbox', ariaMultiSelectable: 'true', ariaLabel: '파일 목록'}), sheet = el('div', '', {role: 'presentation'}), places = el('div', '', {className: 'places'}), told = el('p', '', {className: 'told', role: 'status'})
  const top = el('header'), name = el('b'), about = el('small'), acts = el('div', '', {className: 'acts'}), look = el('div', '', {className: 'look'})
  head.append(el('h1', '파일', {tabIndex: -1}), button('돌아가기', null, {className: 'back'}))
  rows.append(sheet); top.append(name, about, acts); section.append(head, crumbs, find, tools, sorts, rows, told, places); box.append(section, top, look); if (pane) head.remove(); else document.body.insertBefore(box, document.getElementById('notice'))
  // here_: 지금 폴더(null이면 고른 폴더들의 목록). all: 받은 목록, list: 보이는 차례. at: 화살표로 옮기는 자리, from: Shift로 넓히는 처음 자리
  let roots = [], usual = [], place = null, all = [], list = [], picked = new Set(), at = -1, from = -1, by = 'name', down = false, hidden = false, more = false, turn = 0, peeking = 0, seen = '', wait, typing, framed = '', dragging = false, pressing = null, release = null // pressing: 줄을 누르고 있는 동안의 약속. 뗀 뒤에 풀린다
  const chosen = () => list.filter(f => picked.has(f.path)), sepOf = root => root.includes('\\') ? '\\' : '/'
  // 지금 폴더까지의 자취. 고른 폴더에서 시작한다. 찾아서 바로 들어간 폴더도 같다.
  function trail() {
    if (!place) return []
    if (place === MADE) return [{name: '아테나가 만든 문서', path: MADE}]
    const root = roots.filter(r => place === r.path || place.startsWith(r.path.replace(/[\\/]$/, '') + sepOf(r.path))).sort((a, b) => b.path.length - a.path.length)[0]
    if (!root) return []
    const out = [{name: root.name, path: root.path}], sep = sepOf(root.path); let path = root.path.replace(/[\\/]$/, '')
    for (const part of place.slice(root.path.length).split(sep).filter(Boolean)) out.push({name: part, path: path += sep + part})
    return out
  }
  const topRows = () => [...roots.map(r => ({name: r.name, path: r.path, dir: true, root: true, gone: r.gone, kind: r.gone ? '연결 안 됨' : '폴더', at: 0, size: 0})), {name: '아테나가 만든 문서', path: MADE, dir: true, root: true, kind: '모음', at: 0, size: 0}]
  // 목록을 받는다. 같은 폴더를 다시 받을 때(keep)는 고른 것과 굴린 자리를 그대로 둔다.
  async function load(keep = false) {
    const mine = ++turn, text = find.value.trim()
    if (!keep) { picked = new Set(); at = from = -1; list = all = []; told.textContent = place || text ? '여는 중입니다.' : ''; draw(); rows.scrollTop = 0 }
    let next = [], cut = false
    try {
      if (text) { const out = await call('fileFind', {path: place, text, hidden}); next = out.list; cut = out.more } else if (place) next = await call('fileList', {path: place, hidden}); else { const now = await call('fileRoots'); roots = now.roots; usual = now.usual; next = topRows() }
    } catch { if (mine === turn) { told.textContent = text ? '찾지 못했습니다.' : '이 폴더를 열지 못했습니다.' } return }
    await pressing
    if (mine !== turn) return
    all = next; more = cut; sort(); told.textContent = !list.length ? text ? `${place ? `"${trail().at(-1)?.name || ''}" 안에는 ` : ''}찾는 이름이 없습니다.` : '빈 폴더입니다.' : ''
    if (more) told.textContent = `${told.textContent} 많아서 다 보지 못했습니다. 폴더에 들어가 찾거나 낱말을 더 적어 주세요.`.trim()
    if (!list.length && text && place && (place !== MADE || roots.length)) told.append(button('다른 폴더에서도 찾기', () => { place = null; find.focus(); quiet(load()) }, {className: 'link'}))
    if (!place && !text && !roots.length) told.textContent = '훑어볼 폴더를 고르세요. 고른 폴더만 보이고, 일에 넣어 보내기 전에는 AI에 아무것도 가지 않습니다.'
    show()
  }
  function sort() { const held = list[at]?.path, start = list[from]?.path; list = !place && !find.value.trim() ? all : order(all, by, down); const there = new Set(list.map(f => f.path)); picked = new Set([...picked].filter(p => there.has(p))); at = list.findIndex(f => f.path === held); from = list.findIndex(f => f.path === start) }
  const go = path => { place = path; find.value = ''; clearTimeout(typing); return quiet(load()) }
  function up() { if (find.value) return go(place); const path = trail(), last = path.at(-1)?.path; if (path.length) quiet(go(path.at(-2)?.path || null).then(() => { const n = list.findIndex(f => f.path === last); if (n >= 0) select(n) })) }
  // 수천 개여도 보이는 줄만 만든다.
  function draw() {
    if (dragging) return // 끌리는 줄을 없애면 끌기가 끊긴다. 놓은 뒤에 그린다
    if (pressing) return void pressing.then(draw) // 누르고 떼는 사이에 줄을 새로 만들면 누른 것이 먹지 않는다
    sheet.style.height = `${list.length * ROW}px`; section.classList.toggle('none', !list.length)
    const first = Math.max(0, Math.floor(rows.scrollTop / ROW) - 8), last = Math.min(list.length, first + Math.ceil((rows.clientHeight || 600) / ROW) + 16)
    sheet.replaceChildren(...list.slice(first, last).map((f, k) => {
      const n = first + k, row = el('div', '', {role: 'option', id: `${box.id}-${n}`, className: `${f.dir ? 'dir' : ''}${n === at ? ' at' : ''}`, draggable: !f.dir, title: f.where ? `${f.name}\n${f.where}` : f.name})
      row.style.top = `${n * ROW}px`; row.dataset.n = n; row.ariaSelected = String(picked.has(f.path)); row.ariaSetSize = String(list.length); row.ariaPosInSet = String(n + 1)
      const label = el('span', f.name); if (f.where) label.append(el('small', f.where))
      row.append(label, el('small', f.kind || '그 밖'), ...(f.root ? [] : [el('small', words.date(f.at)), el('small', f.dir ? '' : words.size(f.size))])); return row
    }))
    if (at >= first && at < last) rows.setAttribute('aria-activedescendant', `${box.id}-${at}`); else rows.removeAttribute('aria-activedescendant')
  }
  function show() {
    const path = trail(), text = find.value.trim()
    const key = JSON.stringify([path, text, by, down, usual])
    if (key === framed) { draw(); return drawPicked() } // 목록만 바뀌었으면 단추를 그대로 두어 초점을 잃지 않는다
    framed = key; const held = section.contains(document.activeElement)
    crumbs.replaceChildren(...[{name: '전체', path: null}, ...path].flatMap((step, n, whole) => { const last = n === whole.length - 1, b = button(step.name, () => go(step.path)); if (last) b.setAttribute('aria-current', 'page'); return n ? [el('span', '›', {ariaHidden: 'true'}), b] : [b] }))
    find.placeholder = place ? `"${path.at(-1)?.name || ''}" 안에서 찾기` : '파일 이름으로 찾기'
    const above = button('위로', up, {disabled: !place && !text, title: 'Backspace'}), secret = el('label'), check = el('input', '', {type: 'checkbox', checked: hidden, onchange: () => { hidden = check.checked; quiet(load(true)) }})
    secret.append(check, ' 숨은 파일 보기')
    tools.replaceChildren(above, ...(place && place !== MADE && !text ? [button('새 폴더', make)] : []), button('새로 고침', () => load(true), {title: 'F5'}), secret); secret.hidden = place === MADE || !place && !text
    sorts.hidden = !place && !text; section.classList.toggle('first', sorts.hidden)
    sorts.replaceChildren(...[['name', '이름'], ['at', '날짜'], ['size', '크기']].map(([key, label]) => { const b = button(`${label}${by === key ? down ? ' ↓' : ' ↑' : ''}`, () => { if (by === key) down = !down; else { by = key; down = key !== 'name' } sort(); show(); sorts.querySelector('[aria-pressed=true]').focus() }); b.setAttribute('aria-pressed', by === key); b.ariaLabel = `${label} 차례${by === key ? down ? ', 큰 것부터' : ', 작은 것부터' : ''}`; return b }))
    places.hidden = Boolean(place || text)
    places.replaceChildren(...usual.map(u => button(`+ ${u.name}`, () => more_({key: u.key}))), button('+ 다른 폴더 고르기', () => more_({})))
    if (held && !section.contains(document.activeElement)) rows.focus()
    draw(); drawPicked()
  }
  const more_ = what => quiet(call('fileAdd', what).then(() => { rows.focus(); return load(true) }))
  const make = () => ask({title: '새 폴더', value: '', label: '만들기', most: 100, hint: '폴더 이름', sample: '예: 3월 공문', go: text => call('fileFolder', {path: place, name: text}), done: async made => { await load(true); select(list.findIndex(f => f.path === made)) }})
  function rename() { const [f] = chosen(); if (!f || f.root || f.made || picked.size > 1) return
    const dot = f.dir ? -1 : f.name.lastIndexOf('.'), stem = dot > 0 ? f.name.slice(0, dot) : f.name
    ask({title: '이름 바꾸기', about: dot > 0 ? `파일 형식(${f.name.slice(dot)})은 그대로 둡니다.` : '', value: stem, label: '바꾸기', most: 200, hint: '새 이름', sample: '', go: text => call('fileRename', {path: f.path, name: text}), done: async made => { picked = new Set(); await load(true); select(list.findIndex(x => x.path === made)) }}) }
  const trash = () => { const list_ = chosen().filter(f => !f.root && !f.made); if (list_.length) quiet(call('fileTrash', {paths: list_.map(f => f.path)}).then(done => { if (done) { const n = at; return load(true).then(() => { if (list.length) select(Math.min(n, list.length - 1)) }) } }, () => load(true)).then(() => rows.focus())) }
  // 고른 것 바꾸기. how: ''이면 그 하나만, 'add'면 넣고 빼기, 'range'면 처음 자리부터 여기까지, 'move'면 자리만 옮긴다.
  function select(n, how = '') {
    if (!list[n]) return
    if (how === 'range') { if (from < 0) from = n; picked = new Set(list.slice(Math.min(from, n), Math.max(from, n) + 1).map(f => f.path)) }
    else if (how === 'add') { const {path} = list[n]; picked.has(path) ? picked.delete(path) : picked.add(path); from = n }
    else if (how !== 'move') { picked = new Set([list[n].path]); from = n }
    at = n
    if (n * ROW < rows.scrollTop) rows.scrollTop = n * ROW; else if ((n + 1) * ROW > rows.scrollTop + rows.clientHeight) rows.scrollTop = (n + 1) * ROW - rows.clientHeight
    draw(); drawPicked()
  }
  const enter = f => { if (!f) return; if (f.dir) return f.gone ? notice('지금은 연결되지 않은 폴더입니다. 연결한 뒤 새로 고쳐 주세요.') : go(f.path); quiet(f.made ? call('open', f.made) : call('fileOpen', {path: f.path})) }
  const send = to => { const files = chosen().filter(f => !f.dir); if (!files.length) return notice('폴더는 넣을 수 없습니다. 폴더에 들어가 파일을 골라 주세요.'); const left = chosen().length - files.length; quiet(call('fileUse', {paths: files.map(f => f.path)}).then(list => { if (put(list, to) && left) notice(`파일 ${files.length}개만 넣었습니다. 폴더 ${left}개는 넣지 않았으니 입력칸의 "폴더 넣기"로 넣어 주세요.`, false) })) }
  // 오른쪽: 고른 것의 이름과 할 수 있는 일, 하나만 골랐으면 미리보기.
  function drawPicked() {
    const list_ = chosen(), [f] = list_, files = list_.filter(x => !x.dir), now = here?.(), one = list_.length === 1, mine = list_.every(x => !x.root && !x.made)
    name.textContent = !f ? '' : one ? f.name : `${list_.length}개 고름`
    about.textContent = !f ? '' : one ? [f.kind || '그 밖', !f.dir && words.size(f.size), !f.root && new Date(f.at).toLocaleString('ko-KR', {year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit'})].filter(Boolean).join(' · ') : `파일 ${files.length}개 · ${words.size(files.reduce((sum, x) => sum + x.size, 0))}`
    const held = acts.contains(document.activeElement) && document.activeElement.textContent
    acts.replaceChildren(...(files.length ? pane ? [button('이 대화에 넣기', () => send(), {className: 'main'})] : [button('새 일에 넣기', () => send('new'), {className: 'main'}), button('메인 대화에 넣기', () => send('main')), ...(now ? [button(`"${now.name.length > 14 ? now.name.slice(0, 14) + '…' : now.name}"에 넣기`, () => send(now.id), {title: `지금 보던 일: ${now.name}`})] : [])] : []),
      ...(one && f.dir ? [button('들어가기', () => enter(f))] : []), ...(one && !f.dir && f.kind ? [button('열기', () => enter(f), {title: '기본 프로그램으로 엽니다'})] : []), ...(one && f.path !== MADE && !f.gone ? [button('탐색기에서 보기', () => quiet(call('fileShow', {path: f.path})))] : []),
      ...(one && f.made?.saved ? [button('저장한 곳 열기', () => quiet(call('savedAt', {id: f.made.id, name: f.made.name})), {title: '"다른 곳에 저장"으로 둔 파일을 탐색기에서 봅니다'})] : []),
      ...(one && mine ? [button('이름 바꾸기', rename, {title: 'F2'})] : []), ...(f && mine ? [button('휴지통으로', trash, {title: 'Delete'})] : []),
      ...(one && f.root && f.path !== MADE ? [button('이 목록에서 빼기', () => quiet(call('fileDrop', {path: f.path}).then(() => { picked = new Set(); rows.focus(); return load(true) })), {title: '폴더와 파일은 그대로 남습니다'})] : []))
    if (held) [...acts.children].find(b => b.textContent === held)?.focus()
    const key = one && !f.dir ? `${f.path}|${f.at}|${f.size}` : one ? f.path : list_.length ? `n${list_.length}` : ''
    if (key === seen && look.childNodes.length) return
    seen = key; const mine_ = ++peeking; clearTimeout(wait)
    if (!f) return look.replaceChildren(el('p', '파일을 고르면 여기에서 미리 봅니다. 고르기만 해서는 AI에 가지 않습니다.'), el('p', `여러 개는 Ctrl이나 Shift를 누른 채 고릅니다. 고른 파일은 ${pane ? '입력칸으로' : '왼쪽 목록의 일로'} 끌어다 놓아도 됩니다.`))
    if (!one) { const names = el('ul'); names.append(...list_.slice(0, 100).map(x => el('li', x.name)), ...(list_.length > 100 ? [el('li', `그 밖에 ${list_.length - 100}개`)] : [])); return look.replaceChildren(names) }
    if (f.dir) return look.replaceChildren(el('p', f.gone ? '지금은 연결되지 않은 폴더입니다.' : f.path === MADE ? '여러 일에서 만든 문서의 최신본입니다.' : 'Enter를 누르거나 두 번 누르면 들어갑니다.'))
    look.replaceChildren(el('p', '미리보기를 여는 중입니다.'))
    wait = setTimeout(() => peek(f, mine_), 200) // 화살표로 훑고 지나가는 파일까지 그리지 않는다
  }
  async function peek(f, mine) {
    let out
    try { out = await agent.do('filePeek', {path: f.path}) } catch (error) { if (mine === peeking) look.replaceChildren(el('p', error.message)); return }
    if (mine !== peeking || !seen_()) return
    try { paint(f, out) } catch (error) { console.error(error); look.replaceChildren(el('p', '미리보기를 그리지 못했습니다. "열기"로 확인해 주세요.')) }
  }
  // 앱이 준 것 하나를 그린다. 다른 미리보기로 바꾸면 여기와 files.cjs의 #draw만 고친다.
  function paint(f, out) {
    if (out.peek) { const seat = el('div', '', {className: 'seat'}); look.replaceChildren(seat); return void showPeek(seat, out.peek, {name: f.name}) }
    if (out.html) { const page = el('iframe', '', {title: `${f.name} 미리보기`}); page.setAttribute('sandbox', 'allow-same-origin'); page.onload = () => frame(page); page.srcdoc = out.html; return look.replaceChildren(page) }
    if (out.image) { const src = URL.createObjectURL(new Blob([out.image.data], {type: out.image.type})), img = el('img', '', {src, alt: f.name}); img.onload = () => URL.revokeObjectURL(src); img.onerror = () => { URL.revokeObjectURL(src); look.replaceChildren(el('p', '그림을 읽지 못했습니다. "열기"로 확인해 주세요.')) }; return look.replaceChildren(img) }
    if (out.text != null) {
      const rest = out.cut ? [el('p', '앞부분만 보입니다. 나머지는 열어서 보세요.')] : []
      if (out.as === 'md') { const page = el('div', '', {className: 'message'}); page.append(...rich(out.text)); return look.replaceChildren(page, ...rest) }
      if (out.as !== 'csv') return look.replaceChildren(el('pre', out.text || '(빈 파일)'), ...rest)
      const table = el('table'), grid = cells(out.text); table.append(...grid.map((row, n) => { const tr = el('tr'); tr.append(...row.map(cell => el(n ? 'td' : 'th', cell))); return tr }))
      return look.replaceChildren(table, ...(out.cut || grid.length === 200 ? [el('p', '앞부분만 보입니다. 나머지는 열어서 보세요.')] : []))
    }
    look.replaceChildren(el('p', out.big ? '파일이 커서 여기서는 미리 보지 않습니다. "열기"로 확인해 주세요.' : `이 형식은 여기서 미리 볼 수 없습니다. "${f.kind ? '열기' : '탐색기에서 보기'}"로 확인해 주세요.`))
  }
  rows.onscroll = () => draw()
  new ResizeObserver(() => { if (seen_()) draw() }).observe(rows)
  const rowOf = event => { const n = event.target.closest('[role=option]')?.dataset.n; return n == null ? -1 : Number(n) }
  rows.onpointerdown = event => { if (rowOf(event) >= 0) pressing = new Promise(done => { release = () => { release = null; setTimeout(() => { pressing = null; done() }) } }) } // 누른 것(click)까지 온 뒤에 푼다
  for (const name of ['pointerup', 'pointercancel']) addEventListener(name, () => release?.())
  rows.onclick = event => { const n = rowOf(event); if (n < 0) { picked = new Set(); draw(); return drawPicked() } if (event.detail > 1 && !event.ctrlKey && !event.shiftKey) return; select(n, event.shiftKey ? 'range' : event.ctrlKey || event.metaKey ? 'add' : '') }
  rows.ondblclick = event => { if (!event.ctrlKey && !event.shiftKey) enter(list[rowOf(event)]) }
  rows.onkeydown = event => {
    const page = Math.max(1, Math.floor(rows.clientHeight / ROW) - 1), to = {ArrowDown: at + 1, ArrowUp: at < 0 ? 0 : at - 1, Home: 0, End: list.length - 1, PageDown: at + page, PageUp: at - page}[event.key], ctrl = event.ctrlKey || event.metaKey
    if (event.altKey ? event.key === 'ArrowUp' : event.key === 'Backspace') up()
    else if (event.altKey) return
    else if (to != null) select(Math.max(0, Math.min(list.length - 1, to)), event.shiftKey ? 'range' : ctrl ? 'move' : '')
    else if (event.key === ' ' && at >= 0) select(at, 'add')
    else if (event.key === 'Enter' && !event.repeat) enter(list[at])
    else if (event.key === 'F2') rename()
    else if (event.key === 'Delete') trash()
    else if (event.code === 'KeyA' && ctrl) { picked = new Set(list.map(f => f.path)); draw(); drawPicked() }
    else return
    event.preventDefault()
  }
  box.addEventListener('keydown', event => { if (event.key === 'F5') { event.preventDefault(); quiet(load(true)) } else if (event.code === 'KeyF' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); find.focus(); find.select() } })
  find.oninput = () => { clearTimeout(typing); typing = setTimeout(() => load(), 250) }
  find.onkeydown = event => { if (event.key === 'Escape' && find.value) { event.stopPropagation(); event.preventDefault(); go(place) } else if (event.key === 'ArrowDown' && list.length) { event.preventDefault(); rows.focus(); select(0) } }
  // 끌어다 놓기. 왼쪽 목록의 새 일, 메인 대화, 일 이름에 놓는다.
  const seatOf = event => event.dataTransfer?.types.includes(CARRY) ?
    pane ? event.target.closest?.('#form') : event.target.closest?.('#new, #main, #works button[data-id]') : null
  const mark = (node = null) => { for (const old of document.querySelectorAll('.drop-here')) if (old !== node) old.classList.remove('drop-here'); node?.classList.add('drop-here') }
  rows.ondragstart = event => {
    const n = rowOf(event); if (n < 0) return
    dragging = true
    if (!picked.has(list[n].path)) { picked = new Set([list[n].path]); at = from = n; for (const row of sheet.children) row.ariaSelected = String(row.dataset.n === String(n)); drawPicked() }
    event.dataTransfer.setData(CARRY, String(picked.size)); event.dataTransfer.effectAllowed = 'copy'
  }
  const dropped = () => { if (dragging) { dragging = false; mark(); draw() } }
  rows.ondragend = dropped; document.addEventListener('pointermove', dropped) // 끄는 동안에는 포인터가 움직였다는 소식이 오지 않는다. 끝났다는 소식을 놓쳐도 목록이 멈추지 않는다
  // 파일 화면과 대화 옆 칸이 함께 듣는다. 끌고 있는 쪽만 받는다
  document.addEventListener('dragover', event => { if (!dragging) return; const seat = seatOf(event); mark(seat); if (seat) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy' } })
  document.addEventListener('drop', event => { if (!dragging) return; const seat = seatOf(event); mark(); if (seat) { event.preventDefault(); send(pane ? undefined : seat.id === 'new' ? 'new' : seat.id === 'main' ? 'main' : seat.dataset.id) } })
  window.addEventListener('focus', () => { if (seen_()) quiet(load(true)) }) // 탐색기에서 옮기고 돌아왔을 수 있다
  // 파일 하나를 그 폴더에서 골라 보인다.
  async function reveal(path) { roots = (await call('fileRoots')).roots; open(box); rows.focus(); await go(path.replace(/[^\\/]*$/, '').replace(/(?<=[^:\\/])[\\/]$/, '')); select(list.findIndex(f => f.path === path)) }
  const again = once(() => load(true))
  return {reveal, changed: () => { if (seen_() && !find.value) quiet(again()) }, show: () => { if (!pane) open(box); rows.focus(); seen = ''; return load(all.length > 0) }}
}
