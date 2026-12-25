import {fit, measured} from './fit.mjs'
import {paging} from './pages.mjs'
import {prefs} from './prefs.mjs'
import {lessonsAt, bellsOf, dayKey, mondayOf, nudges} from './today.mjs'
import {unread, markRead} from './read.mjs'
import {rich} from './rich.mjs'
import {examples, grouped} from './skills.mjs'

const $ = id => document.getElementById(id)
const el = (tag, text, props = {}) => Object.assign(document.createElement(tag), {textContent: text ?? '', ...props})
const drafts = new Map() // 글, 짚은 곳, 고른 자료와 답한 말은 일마다 한 묶음으로 옮긴다
let hides = [], frees = [], ignored = [], skipNew = []
let place = null // 지금 쓰는 글의 자리. 일의 id이고, 새 일은 null, 보호를 끄고 여는 새 일은 'bare'다. 보호를 켜고 쓰던 글이 따라가지 않게 나눈다
// 살피는 동안에도 다른 자리는 그대로 쓴다. 보내기를 누른 자리만 sends에 둔다.
// 아직 거둘 수 있는 말(waiting)의 수가 바뀔 때마다 앱에 알려, 그런 말이 있을 때 창을 닫으면 앱이 묻게 한다. 앱에 넘긴 말은 앱이 세므로 뺀다.
const sends = new class extends Map {
  set(seat, send) { super.set(seat, send); this.tell(); return this }
  delete(seat) { const had = super.delete(seat); if (had) this.tell(); return had }
  tell() { Promise.resolve((window.athena?.pendingSends ?? window.agent?.pendingSends)?.([...this.values()].filter(s => s.waiting).length)).catch(() => {}) }
}, checks = new Map(), panels = new Map()
sends.tell() // 화면을 다시 띄우면 앞에서 기다리던 말은 쓰던 글로 돌아가 있다
const missed = new Set() // 다른 일을 보는 사이 말을 보내지 못한 자리. 그 일을 열면 푼다
let switching = false, checking = false, roster = 0
const sending = () => switching || sends.has(place)
const shownDialog = () => { const all = [...document.querySelectorAll('dialog[open]:not([hidden])')]; return all.find(d => !d.classList.contains('own')) || all[0] || null } // 다른 일에 떠 있는 자료 확인은 가려 둔다
let fresh = 0 // fresh: 새 일을 연 횟수. 보내는 사이 다시 연 새 일을 보낸 일로 바꾸지 않는다
let pages = [], naming2 = false, paged = null // 내 페이지(아래 drawPages). paged: 가운데에 띄운 도구·견본 페이지
let works = [], current = null, doc = null, version = null, files = [], spot = null, redo = null, aside = '', shown = '', loading = 0
let moved = false // 대화를 고른 적이 있는지. 켜지는 동안 교사가 먼저 고른 자리를 첫 화면으로 되돌리지 않는다
let board = false, desk = null, loaded = 0 // board: 오늘 화면을 보는지. desk: 오늘 화면에 쓸 자료와 받은 때(loaded)
let projects = [], newProject = '' // projects: 빈 것까지 모든 프로젝트 이름. newProject: 지금 여는 새 일이 들어갈 프로젝트. 쓰던 글과 한 묶음으로 옮긴다
let side = null // 왼쪽 자리에 연 것. null이면 기본(문서가 없을 때 목록), ''이면 접음. 'history'가 목록이다

const work = () => works.find(w => w.id === current)
// 끝난 뒤 아직 열어 보지 않은 일(read.mjs). 일마다 마지막으로 본 답의 때와 처음 센 때를 이 PC에 적어 둔다. 마지막으로 보던 일은 오늘 화면의 "이어서 하기"에 쓴다.
const stored = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback } catch { return fallback } }
let marks = stored('read', {}), lastWork = stored('lastWork', null)
const since = stored('readSince', null) ?? (() => { const at = new Date().toISOString(); localStorage.setItem('readSince', JSON.stringify(at)); return at })()
const isNew = w => w.id !== viewing() && unread(w, marks, since) // 지금 보고 있는 일은 새것이 아니다
const viewing = () => board || paged ? null : current
let drawnWork // 대화 칸을 마지막으로 그린 일
const scrolls = new Map() // 일마다 읽던 자리. 맨 아래를 보고 있었으면 적지 않는다(돌아오면 늘 맨 아래). 앱을 끄면 잊는다
// follow: 새 말을 따라가는지. 손으로 위로 굴리면 멈추고 맨 아래로 내리면 다시 따라간다. low: 지금 맨 아래에 붙어 있는지. placed: 마지막으로 아는 자리, scroller: 그 자리를 잰 칸, atop: 위를 읽을 때 맨 위에 보이던 말의 차례
let follow = true, low = true, placed = null, scroller = null, atop = 0
const talkBox = () => $(document.body.classList.contains('result') ? 'talk' : 'messages') // 문서가 있는 일은 바깥 칸이 구른다
const scrollTo_ = (box, top) => { box.scrollTop = top; placed = box.scrollTop; scroller = box }
// 앱이 맞춘 자리에서 달라졌으면 손으로 굴린 것이다.
function settle(box) {
  if (box !== scroller || !box.clientHeight || Math.abs(box.scrollTop - placed) <= 1) return
  const was = placed, left = box.scrollHeight - box.scrollTop - box.clientHeight; placed = box.scrollTop
  if (placed < was && left <= 1) return // 글이 줄거나 칸이 커져 저절로 밀려 올라간 것이다
  follow = low = left < 80
  if (follow) { $('newer').hidden = true; return scrolls.delete(box.dataset.seen) }
  const top = box.getBoundingClientRect().top
  atop = [...$('messages').children].findIndex(node => node.getBoundingClientRect().bottom > top); scrolls.set(box.dataset.seen, placed)
}
// 답을 맞춰 둔 뒤 그 아래에 검산 결과나 바뀐 곳이 늦게 붙으면, 그동안 손으로 굴리지 않았을 때만 다시 맞춘다.
function reaim() { const box = talkBox(); settle(box); if (box === scroller && box.clientHeight && follow && !low && $('seek').hidden) aim(box, work()) }
// 새 말로 데려간다. 문서와 함께 끝난 일은 마지막 답의 첫 줄부터, 나머지는 맨 아래를 보인다.
function aim(box, now) {
  const done = box === $('talk') && now?.state !== 'working' && now?.messages.findLast(m => m.who !== 'told')?.who === 'agent', answer = done && [...$('messages').children].findLast(node => node.classList.contains('agent'))
  scrollTo_(box, answer ? box.scrollTop + answer.getBoundingClientRect().top - box.getBoundingClientRect().top - (box.querySelector('header')?.offsetHeight || 0) - 12 : box.scrollHeight)
  follow = true; low = !answer; $('newer').hidden = true
}
function noteSeen() {
  const w = work(); if (board || paged || !w || !document.hasFocus() || shownDialog()) return false // 설정 같은 창이 대화를 가리고 있으면 아직 안 본 것이다
  const next = markRead(w, marks, works.map(w => w.id)); if (!next) return false
  marks = next; localStorage.setItem('read', JSON.stringify(marks)); return true
}
let ais = [], joining = '', joins = 0, joinee = 'chatgpt', keeping = false // ais: 고를 수 있는 AI, joinee: 지금 연결하는 AI, keeping: 끊긴 일만 잇고 AI는 바꾸지 않는지
let agreed = [], consenting = null // agreed: 자료를 보내도 된다고 동의한 AI, consenting: 동의를 기다리는 것(보낼 곳과 동의하면 할 일)
let others = null, tuning = false // others: 헤르메스가 연결할 수 있다고 한 나머지 AI(묻는 중이면 null), tuning: 연결해 둔 AI의 모델만 바꾸는 중인지
const other = id => others?.find(o => o.id === id) || (String(id).startsWith('custom:') ? (row => row && {...row, id})(others?.find(o => o.kind === 'address')) : undefined) // 직접 넣은 주소는 주소마다 이름이 다르다
const nameOf = id => ais.find(a => a.id === id)?.name || other(id)?.name || 'AI'
const on = () => ais.some(a => a.now && a.state === 'on')
const down = id => works.some(w => w.state === 'failed' && w.fail?.kind === 'login' && !w.fail.joined && (w.fail.ai || 'chatgpt') === id) // 쓰다가 로그인이 풀렸는지. 다시 연결했으면(joined) 멈춘 일이 남아 있어도 아니다
// 지금 보는 일을 하는 AI. 메인 대화와 새 일은 고른 AI로 한다.
const workerOf = now => now && now.id !== MAIN ? now.ai || 'chatgpt' : ais.find(a => a.now)?.id
const worker = () => workerOf(work())
const lost = (now = work()) => down(workerOf(now))
const MAIN = 'main', kept = {failed: '끝내지 못함', stopped: '멈춤', working: '하는 중'}
const stamp = new Intl.DateTimeFormat('ko-KR', {month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit'}), when = at => stamp.format(new Date(at)) // 12월 19일 오후 10:42
const day = at => { const ago = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 864e5); return ['오늘', '어제'][ago] || new Date(at).toLocaleDateString('ko-KR', {month: 'long', day: 'numeric'}) }
let timer, raised = null // raised: 알림이 난 자리
// 짧은 알림은 5초 뒤에 사라지고 다른 화면으로 가면 바로 닫힌다. 안 된 까닭(stay)과 한 문장을 넘는 긴 알림은 읽을 시간이 필요해 닫을 때까지 남는다.
const hush = () => { clearTimeout(timer); timer = 0; $('notice').hidden = true }, pass = () => { if (timer) hush() }
// 알림 자리: 열린 창, AI를 연결하는 화면, 아니면 입력칸 위. 알림이 떠 있는 채로 화면이 바뀌면 다시 정한다.
function seatNotice() { const box = joining ? document.body : shownDialog() || $('form'); if ($('notice').parentElement !== box) box === $('form') ? box.prepend($('notice')) : box.append($('notice')) }
function notice(text, stay = text.length > 40, go = null) { seatNotice(); raised = $('notice').parentElement; $('notice').replaceChildren(el('span', text), ...(go ? [el('button', '열기', {type: 'button', onclick: () => { hush(); go() }})] : []), el('button', '닫기', {type: 'button', onclick: () => { hush(); calm() }})); $('notice').hidden = false; clearTimeout(timer); timer = stay ? 0 : setTimeout(hush, 5000) }
document.addEventListener('close', event => { if (event.target === raised) hush(); else if (event.target.contains($('notice'))) seatNotice() }, true) // 창 안에서 난 알림은 그 창과 함께 닫는다
async function call(name, args) {
  const slow = ['keepRoster', 'rosterWord'].includes(name) && setTimeout(() => notice('명단을 바꾸는 중입니다. 보내던 말이 있으면 그 말이 나간 뒤에 바꿉니다.', true), 1000)
  try {
    const out = await agent.do(name, args)
    if (out?.listed || ['addShared', 'dropForm'].includes(name)) {
      // 명단에 새로 든 말은 쓰던 글이나 살피는 말에서 전에 풀어 두었어도 다시 가린다.
      const listed = new Set(out?.listed)
      for (const d of [draft(), ...drafts.values(), ...[...sends.values()].map(s => s.draft)]) {
        if (d.free) d.free.splice(0, d.free.length, ...d.free.filter(w => !listed.has(w)))
      }
      roster++; prompted = stored('rosterTip', false); draw()
    }
    return out
  } catch (error) { notice(error.message, true); throw error } finally { clearTimeout(slow) }
}
const quiet = promise => promise.catch(() => {})
// 일과 프로젝트 목록을 함께 새로 받는다. 빈 프로젝트가 바뀐 것은 앱이 따로 알리지 않는다.
const loadProjects = () => quiet(call('projects').then(list => { projects = list || [] }))
const reload = () => Promise.all([call('list').then(list => { works = list }), loadProjects()])

const draft = () => ({text: $('input').value, spot, files, hide: hides, free: frees, ignored, skip: skipNew, redo, aside, project: newProject})
const writing = seat => seat === place ? draft() : drafts.get(seat) || {files: []}
const filled = d => Boolean(d && [d.text, d.files, d.hide, d.free, d.ignored, d.skip].some(part => part?.length)) // 새 일의 자리에 쓰다 만 것이 있는지
const merge = (a, b) => [...new Set([...(a || []), ...(b || [])])]
// 두 묶음을 합친다. 고쳐서 다시 보내던 말(redo)이 있으면 그 글은 그대로 두고, 다른 글은 고치기를 끝낸 뒤 돌아올 글(aside)에 둔다.
function together(a, b) {
  const lines = (...list) => list.filter(Boolean).join('\n'), at = a.redo ? a : b.redo ? b : null, other = at === a ? b : a
  const out = {text: at ? at.text : lines(a.text, b.text), spot: at ? null : a.spot || b.spot, redo: at?.redo || null, aside: at ? lines(at.aside, other.aside, other.text) : '', project: a.project || b.project || ''}
  for (const name of ['files', 'hide', 'free', 'ignored', 'skip']) out[name] = merge(a[name], b[name])
  return out
}
function take(seat) {
  const d = drafts.get(seat) || {}
  $('input').value = d.text || ''; files = d.files || []; hides = d.hide || []; frees = d.free || []; ignored = d.ignored || []; skipNew = d.skip || []; redo = d.redo || null; aside = d.aside || ''; newProject = d.project || ''
  drafts.delete(seat)
  if (d.spot) doc = d.spot.document
  setSpot(d.spot || null)
}
// 고쳐서 다시 보내기를 그만둔다. 그 전에 쓰던 글이 있었으면 돌려놓는다.
function undone() { if (redo && aside) $('input').value = aside; redo = null; aside = '' }
// project: 새 일을 넣을 프로젝트. 주지 않으면 그 자리에서 쓰던 글의 것을 잇는다
function choose(id, {name = null, n = null, bare = false, project} = {}) {
  moved = true
  const to = bare ? 'bare' : id, changed = to !== place
  calm(); board = false; paged = null
  if (changed) { pass(); drafts.set(place, draft()) }
  if (name && !changed) unveil()
  current = id; place = to; doc = name || (changed ? null : doc); version = n
  if (id && id !== MAIN && id !== lastWork) { lastWork = id; localStorage.setItem('lastWork', JSON.stringify(id)) }
  if (changed) { take(to); side = null }
  if (id == null && project != null) newProject = project
  draw()
}
const spreads = new Map()
function setSpot(next) {
  spot = next; if (next && redo) undone() // 선택한 곳을 고치는 말은 앞의 말을 지우지 않는다
  const note = $('spot').querySelector('small'); note.textContent = ''
  // 여러 문서에 똑같이 적힌 사실이면 고치기 전에 어디까지 바뀌는지 알린다.
  const all = spot ? [spot, ...spot.more || []] : []
  if (!spot) spreads.clear()
  // 이미 물어본 자리는 다시 묻지 않는다. 하나를 알아내지 못해도 나머지는 알린다.
  const asked = p => { const text = p.shown || p.text, key = `${current}/${spot.document}/${text}`; if (!spreads.has(key)) spreads.set(key, agent.do('spread', {id: current, name: spot.document, text}).catch(() => [])); return spreads.get(key) }
  if (spot) Promise.all(all.map(asked)).then(lists => {
    const every = lists.flat(), list = every.filter((d, k) => every.findIndex(o => o.name === d.name) === k)
    const kinds = [...new Set(every.flatMap(d => d.kinds))].join(', ')
    if (spot === next && list.length) note.textContent = `${kinds ? `${kinds} 값을 고치면 다른 문서 ${list.length}개에도 반영됩니다.` : `같은 수가 다른 문서 ${list.length}개에도 있습니다.`} ${list.map(d => d.name).join(', ')}`
  }, () => {})
  $('spot').hidden = !spot
  // 짚은 자리마다 번호를 붙여 문서와 입력칸에 같이 보인다. 번호를 누르면 그 자리만 뺀다.
  const without = k => { const [head, ...more] = all.filter((_, i) => i !== k).map(({more, ...p}) => p); setSpot(head ? {document: spot.document, version: spot.version, ...head, more} : null); $('input').focus() }
  $('spot').querySelector('span').replaceChildren(...all.map((p, k) => { const text = p.shown || p.text || '(빈칸)', chip = el('button', '', {type: 'button', title: text + '\n눌러서 이 자리만 빼기', onclick: () => without(k)}); chip.append(el('b', k + 1), text.length > 24 ? text.slice(0, 24) + '…' : text); chip.setAttribute('aria-label', `${k + 1}번 자리 빼기: ${text}`); return chip }))
  $('spot').querySelector(':scope > button').title = all.length > 1 ? '선택 모두 해제' : '선택 해제'
  for (const node of $('page').contentDocument?.querySelectorAll('.picked') || []) { node.classList.remove('picked'); delete node.dataset.pick }
  all.forEach((p, k) => { const nodes = mark(p.spot, 'picked'); if (nodes[0]) nodes[0].dataset.pick = k + 1 })
  hint(); drawSpotActs()
}
// 한 곳만 선택했을 때 말로 시키지 않고 바로 고친다. 새 버전을 만들므로 되돌릴 수 있다. 하는 일이 있거나 적용을 기다리는 버전이 있으면 두지 않는다.
const xlsx = name => /\.xlsx$/i.test(name)
function drawSpotActs() {
  const box = $('spot').querySelector('.spot-acts'), at = spot, now = work(), file = at && now?.documents.find(d => d.name === at.document)
  const can = Boolean(file && !at.more?.length && now.state !== 'working' && !sending() && !file.pending && file.versions.at(-1).n === at.version)
  const place = can && $('page').dataset.at === [current, at.document, at.version].join('/') && $('page').contentDocument?.querySelector(selector(at.spot))
  const hwpx = /\.hwpx$/i.test(at?.document), inTable = Boolean(place && place.closest('td, th, [data-cell-spot]')), cell = can && (xlsx(at.document) || hwpx && inTable), plain = Boolean(place && hwpx && !inTable) // 파워포인트는 글만 바로 고친다
  const key = can ? JSON.stringify([current, at.document, at.version, at.spot, cell, plain]) : ''
  if (box.dataset.key === key) return // 다시 그려도 쓰던 글을 지우지 않는다
  box.dataset.key = key; box.hidden = !can; box.replaceChildren()
  if (!can) return
  const run = async (op, text, told) => {
    const id = current, name = at.document
    box.inert = true
    try { await call('quickEdit', {id, name, version: at.version, spot: at.spot, op, text}) } catch { box.inert = false; return box.querySelector('textarea')?.focus() } // 까닭은 call이 알린다
    box.inert = false
    if (current === id && doc === name) { version = null; shown = '' }
    if (spot === at) setSpot(null)
    draw(); notice(told)
    if (current === id) $('input').focus()
  }
  const close = () => { box.querySelector('.spot-edit')?.remove(); for (const button of box.querySelectorAll('[aria-expanded]')) button.setAttribute('aria-expanded', false) }
  // 글을 적는 단추. 누르면 아래에 한 줄 입력칸이 열리고, 다시 누르면 닫힌다.
  const writes = (label, op, first, about, told) => {
    const button = el('button', label, {type: 'button', ariaExpanded: 'false', onclick: () => {
      const open = button.getAttribute('aria-expanded') === 'true'; close()
      if (open) return
      const edit = el('div', '', {className: 'spot-edit'}), area = el('textarea', '', {rows: 1, value: first}), quit = () => { close(); button.focus() }
      const done = () => op === 'replace' && area.value === first ? quit() : run(op, area.value, told)
      area.setAttribute('aria-label', label)
      area.onkeydown = event => {
        if (event.isComposing) return
        if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); if (!event.repeat) done() }
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); quit() }
      }
      edit.append(area, el('button', '적용', {type: 'button', onclick: done}), el('button', '취소', {type: 'button', onclick: quit}), el('p', about))
      button.setAttribute('aria-expanded', true); box.append(edit); area.focus(); if (first.length > 20) area.setSelectionRange(first.length, first.length); else area.select() // 긴 문단은 몇 글자만 고치는 일이 많아 통째로 고르지 않는다
    }})
    return button
  }
  const change = writes('글 고치기', 'replace', at.text || '', '이 자리만 고칩니다. 다른 문서까지 함께 고치려면 말로 시켜 주세요.', '문서를 바로 고쳤습니다.')
  if (at.text?.startsWith('=') && xlsx(at.document)) { change.disabled = true; change.title = '수식 칸은 말로 고쳐 주세요' }
  box.append(change,
    ...(cell ? [el('button', '줄 추가', {type: 'button', title: '선택한 칸이 있는 줄 옆에 줄을 넣은 새 버전을 만듭니다', onclick: () => run('add_row', '', '표에 줄을 넣었습니다.')}), el('button', '줄 삭제', {type: 'button', title: '선택한 칸이 있는 줄을 뺀 새 버전을 만듭니다', onclick: () => run('delete_row', '', '표에서 줄을 뺐습니다.')})] : []),
    ...(plain ? [writes('문단 추가', 'add_paragraph', '', '비워 두면 빈 문단을 넣습니다.', '문단을 넣었습니다.'), el('button', '문단 삭제', {type: 'button', title: '선택한 문단을 뺀 새 버전을 만듭니다', onclick: () => run('delete_paragraph', '', '문단을 뺐습니다.')})] : []))
}
// 쓰다 만 글을 이 PC에 적어 둔다. 창을 닫거나 앱을 껐다 켜도 남는다.
let written_ = '', restored = false // restored: 지난번 글을 되살렸는지. 그 전에는 적어 둔 것을 덮지 않는다
function saveDrafts() {
  if (!restored) return
  // 지운 일의 글은 남기지 않는다.
  const all = new Map(drafts).set(place, draft())
  for (const [seat, send] of sends) if (!send.choice) all.set(seat, together(send.draft, all.get(seat) || {})) // 앱을 닫아도 살피던 글은 남긴다
  if (touched.soul) all.set('soul', {text: $('soul').querySelector('textarea').value, files: []})
  const list = [...all].filter(([seat, d]) => (d.text || d.aside || d.spot || d.files.length || d.hide?.length || d.free?.length || d.ignored?.length || d.skip?.length) && (seat === null || seat === 'bare' || seat === 'soul' || works.some(w => w.id === seat))), now = JSON.stringify(list)
  if (now !== written_) { written_ = now; agent.do('keepDrafts', {list}).catch(() => { written_ = '' }) }
}
// 빈 입력 칸에는 마지막 답이 권한 다음 말을 흐리게 보이고, Tab을 누르면 칸에 채운다. 보내지는 않는다.
function suggested() {
  const now = work(), last = now?.messages.findLast(m => m.who !== 'told')
  return now?.state === 'done' && last?.who === 'agent' && !lost() && !$('input').value && !files.length && !spot ? last.next?.[0]?.trim() || '' : ''
}
function hint(event) {
  saveDrafts()
  underline(event?.type === 'input')
  const working = work()?.state === 'working'
  $('redo').hidden = !redo; $('redo').querySelector('span').textContent = `${working ? '하는 일을 멈추고 ' : ''}이 말부터 다시 합니다. 보내면 뒤에 나눈 말은 지워지고, 만든 문서와 넣은 자료는 남습니다.`
  $('send').disabled = sending() || lost() || !$('input').value.trim()
  $('lost').hidden = !lost() || work()?.state === 'failed' && work().fail?.kind === 'login' && !work().fail.joined // 로그인이 풀려 멈춘 그 일에는 다시 연결하는 단추가 이미 있다
  $('input').placeholder = lost() ? '다시 연결하면 보낼 수 있습니다' : working ? '지금 하는 일이 끝나면 전할 말' : files.length ? '넣은 자료로 할 일을 적어 주세요' : spot ? spot.more?.length ? '선택한 곳들을 어떻게 고칠까요?' : '선택한 곳을 어떻게 고칠까요? 글자만 바꾸려면 문서에서 두 번 누르세요.' : suggested() ? `${suggested()}  (Tab을 누르면 채웁니다)` : current && current !== MAIN ? '이어서 할 말' : '맡길 일을 말해 주세요. 자료가 있으면 함께 넣어 주세요.' }
// 코드 블록은 기안문처럼 다른 곳에 붙여 넣을 글이다.
const paste = text => {
  const button = el('button', '복사', {type: 'button', onclick: () => quiet(call('copy', {text}).then(() => { button.textContent = '복사했습니다'; setTimeout(() => button.textContent = '복사', 2000) }))})
  const box = el('div', '', {className: 'paste'}); box.append(el('pre', text), button); return box
}
const selector = key => `[data-spot="${CSS.escape(key)}"], [data-cell-spot="${CSS.escape(key)}"]`
// only: 문단 안의 한 줄만 바뀐 곳이면 그 줄의 글. 화면에서 그 줄에 든 조각만 칠한다.
function mark(key, name, frame = $('page'), only = null) {
  const inside = frame.contentDocument
  if (!inside) return []
  const lines = [...inside.querySelectorAll(`[data-spot="${CSS.escape(key)}"]`)]
  const found = lines.length ? lines : [...inside.querySelectorAll(selector(key))]
  const bare = text => text.replace(/[\s\u200b]/g, ''), line = only == null ? '' : bare(only), part = line ? found.filter(node => bare(node.textContent) && line.includes(bare(node.textContent))) : []
  const hit = part.length ? part : found
  hit.forEach(node => node.classList.add(name))
  return hit
}

let drawn = '' // 조금 전까지 하던 일. 아바타가 끝난 순간을 안다
const faces = new CSSStyleSheet(); document.adoptedStyleSheets = [faces]
let looks = null, cheering = 0 // 아테나의 모습들, 다 한 모습을 보이는 중인지
// 모습 하나를 아바타 자리에 놓는다. 여러 장이면 칸을 넘기며 움직이고, 다 한 모습은 한 번만 돌고 쉬는 모습으로 돌아간다.
function show(box, look, once = false) {
  box.hidden = !look; box.className = 'look'
  if (!look) return
  box.style.setProperty('--src', `url(${look.src})`); box.style.setProperty('--n', look.n); box.style.setProperty('--t', `${look.n * look.ms}ms`)
  box.classList.add(look.n > 1 ? 'moves' : 'still'); if (once && look.n > 1) box.classList.add('once')
}
// 큰일을 나눠 맡긴 동안 맡은 담당이 아테나 옆에 나타난다. 그림이 없으면 이름 첫 글자를 둔다.
let crew = [], sought = ''
function drawSeats(seats = []) {
  const box = $('seats')
  box.hidden = !seats.length
  if (seats.some(seat => !crew.some(f => f.seat === seat)) && sought !== seats.join()) { sought = seats.join(); quiet(drawLooks()) } // 대화로 막 더한 담당은 모습 목록을 다시 받아야 보인다
  if (box.dataset.key === seats.join() && box.crew === crew) return // 모습을 새로 고르면 crew가 새것이다
  box.dataset.key = seats.join(); box.crew = crew
  box.replaceChildren(...seats.map(seat => crew.find(f => f.seat === seat)).filter(Boolean).map(face => {
    const name = face.name || face.role, look = el('i', face.poses ? '' : name.slice(0, 1), {ariaHidden: 'true'})
    if (face.poses) { const inner = el('span'); show(inner, face.poses.work || face.poses.rest); look.append(inner) }
    const item = el('span', '', {title: `${name}: 일하는 중`}); item.append(look, name); return item
  }))
}
let posed = ''
function pose(name) {
  if (name === posed && name !== 'done') return
  posed = name
  const look = looks?.[name] || looks?.rest, box = $('athena').firstChild
  show(box, look, name === 'done')
  clearTimeout(cheering); cheering = 0
  $('athena').classList.toggle('hop', name === 'done')
  if (name === 'done') cheering = setTimeout(() => pose('rest'), Math.max(1200, look ? look.n * look.ms : 0))
}
// light: 하는 일의 소식만 왔을 때. 달라지지 않은 대화는 그대로 두고 그 아래만 다시 그린다.
let talkTab = new Map() // 일마다 고른 왼쪽 탭('check' | 'chat'). 정할 것·바뀐 곳이 있으면 기본 'check'
function drawTalkTabs(now) {
  const box = $('talktabs'), hasCheck = Boolean(papered(now) && now?.state !== 'working' && (!$('summary').hidden || !$('changes').hidden))
  box.hidden = !hasCheck
  const fallback = now?.state === 'failed' ? 'chat' : 'check'
  const mode = hasCheck ? (talkTab.get(now.id) || fallback) : 'chat'
  document.body.classList.toggle('tab-check', hasCheck && mode === 'check')
  for (const btn of box.querySelectorAll('button')) btn.setAttribute('aria-selected', String(btn.dataset.tab === mode))
}
for (const btn of $('talktabs').querySelectorAll('button')) btn.onclick = () => {
  const now = work(); if (!now) return
  talkTab.set(now.id, btn.dataset.tab); drawTalkTabs(now); $('talk').scrollTop = 0
}
function draw(light = false) {
  const now = work(); held = waits()
  $('title').textContent = now?.title || '새 일'
  drawProject(now)
  const busy = now?.state === 'working' ? now : null, others = works.filter(w => w !== now && w.state === 'working').length // 맨 위에는 보고 있는 일의 상태만 보인다. 다른 일은 몇 개인지만 알리고, 누르면 펼친다
  $('status').hidden = now?.state !== 'working'
  const failed = works.filter(w => w.state === 'failed').length, wrong = joining && !['pick', 'more', 'form', 'agree', 'wait', 'missing', 'old'].includes(joining)
  $('doing').textContent = joining ? (['missing', 'old'].includes(joining) ? `Claude Code ${joining === 'old' ? '업데이트' : '설치'}를 기다리는 중` : wrong ? `${nameOf(joinee)}에 연결하지 못함` : joining === 'wait' ? `${nameOf(joinee)} 로그인을 기다리는 중` : 'AI 연결을 기다리는 중')
    : busy ? busy.status : lost() ? `${nameOf(worker())} 연결이 끊김` : !navigator.onLine ? '인터넷이 끊긴 것으로 보임' : others ? `다른 일 ${others}개 하는 중` : failed ? `끝내지 못한 일 ${failed}개` : '' // 기다리는 것은 목록에 있고, 알릴 것이 없으면 비운다
  $('peek').hidden = !$('doing').textContent; $('peek').disabled = !busy && !others || Boolean(joining) // 펼칠 것은 하는 일뿐이다
  $('doing').classList.toggle('fail', wrong || !joining && !busy && (failed > 0 && !others || !navigator.onLine))
  $('athena').classList.toggle('on', joining ? joining === 'wait' : Boolean(busy))
  // 정말 일할 때만 일하는 모습이다(로그인을 기다릴 때는 테두리만). 하던 일이 모두 끝난 순간에 다 한 모습을 한 번, 끝내지 못했으면 갸웃한다.
  // 끝났어도 그 일에 선생님이 답할 것이 남았거나 전해 둔 다음 말이 곧 시작되면 다 한 모습은 건너뛴다. 새 일이 시작되면 다 한 모습을 보이던 중이라도 일하는 모습으로 간다.
  const last = works.find(w => w.id === drawn), ended = !joining && !busy && last?.state === 'done' && (held.some(x => x.w === last) || last.queued?.length) ? 'rest' : !joining && !busy && last?.state
  $('athena').classList.toggle('busy', !joining && Boolean(busy)); drawn = !joining && busy ? busy.id : ''
  if (busy && !joining) { $('athena').classList.remove('tilt'); pose('work') } else if (ended === 'done') pose('done'); else if (ended === 'failed') { pose('rest'); $('athena').classList.add('tilt'); setTimeout(() => $('athena').classList.remove('tilt'), 900) } else if (!cheering || joining) pose('rest')
  drawSeats(!joining && busy?.seats || []); hint(); drawConnect(); drawPlan(); drawModel(); quiet(drawShelf())
  document.body.classList.toggle('home', current === MAIN)
  document.body.classList.toggle('board', board); $('board').hidden = !board; if (board) drawBoard()
  // 페이지 보기: 도구 자리(#toolbox)를 가운데 페이지 칸으로 옮겨 쓰고, 끝나면 문서 칸에 돌려놓는다
  document.body.classList.toggle('paged', Boolean(paged)); $('pageview').hidden = !paged
  if (paged && $('toolbox').parentElement !== $('pageview')) $('pageview').append($('toolbox'))
  if (!paged && $('toolbox').parentElement !== $('paper')) $('paper').insertBefore($('toolbox'), $('empty'))
  document.body.classList.toggle('blank', current === MAIN && !joining && !now?.messages.length) // 아직 아무 말도 없는 첫 화면
  document.body.classList.toggle('result', papered(now))
  drawFirst(now)
  drawSide(now)
  prepare(); drawFiles()
  drawChecks(); drawSummary(now); drawMessages(now, light); drawDocument(now); drawTalkTabs(now); drawSpotActs(); drawWorks(); drawDrop() // 이력의 판 목록은 지금 보는 문서를 따른다
  queueMicrotask(() => { if (noteSeen()) drawWorks() }) // 오늘 화면은 메인 대화를 고른 뒤에 켜지므로 그 뒤에 센다
}
window.addEventListener('focus', () => { if (noteSeen()) drawWorks() })
document.addEventListener('close', () => { if (noteSeen()) drawWorks() }, true) // 대화를 가리던 창을 닫으면 그때 본 것으로 친다 // 앱을 보지 않는 사이 끝난 일은 창으로 돌아왔을 때 본 것으로 친다
// 제목 아래의 프로젝트. 새 일이면 넣을 프로젝트를 보이고 뺄 수 있게 한다. 소식이 올 때마다 단추를 새로 만들지 않는다.
const goingTo = () => newProject || sends.get(place)?.draft.project || '' // 살피는 동안에는 보낸 말의 프로젝트
function drawProject(now) {
  const box = $('project'), name = now ? now.project || '' : goingTo(), free = !now && Boolean(newProject), key = JSON.stringify([name, free])
  if (box.dataset.key === key) return
  box.dataset.key = key
  box.replaceChildren(name, ...(free ? [el('button', '×', {type: 'button', title: '프로젝트에 넣지 않기', ariaLabel: `${name} 프로젝트에 넣지 않기`, onclick: () => { newProject = ''; draw(); $('input').focus() }})] : []))
}
// 자료 확인은 그 일을 볼 때만 보인다. 지운 일의 것은 닫는다.
function drawChecks() {
  for (const [seat, send] of panels) {
    if (seat && seat !== 'bare' && !works.some(w => w.id === seat)) { send.close(); continue }
    const was = send.box.hidden; send.box.hidden = seat !== place || Boolean(joining || board || paged)
    if (was && !send.box.hidden) { seatNotice(); (send.box.querySelector('.go:enabled') || send.box).focus({preventScroll: true}) } else if (!was && send.box.contains($('notice'))) seatNotice()
  }
  const here = shownDialog(), own = Boolean(here?.classList.contains('own'))
  document.body.classList.toggle('checking', own)
  for (const id of ['talk', 'form', 'paper', 'board', 'pageview']) $(id).inert = own
}
const MISSED = '보내지 못함'
const toCheck = seat => sends.get(seat)?.waiting ? '살피는 중, 끝나면 보냅니다' : ''
// 마지막 답의 정할 것과 숫자의 근거. 문서가 있으면 대화 아래에, 없으면 그 답 아래에 보인다. 어느 쪽이든 답을 먼저 읽는다.
function answer(id, choice) {
  const work = works.find(w => w.id === id)
  const send = () => {
    if (sends.has(id)) return choose(id) // 그 일에서 보내던 말이 있으면 그것부터 보인다
    const {hide = [], free = [], ignored = []} = writing(id)
    submit(id, {text: choice.say, files: [], hide, free, ignored}, true)
  }
  return el('button', choice.label, {type: 'button', disabled: lost(work) || work?.state === 'working', onclick: send})
}
function differBox(list) {
  const box = el('div', '', {className: 'differ'})
  box.append(...list.flatMap(d => [el('p', `${d.kind}: 되돌린 문서는 ${d.mine}, 다른 문서는 ${d.theirs}`), el('small', d.names.join(', '))]))
  return box
}
// 교사가 아직 답하지 않은 것: 저장할지 묻는 학교 규칙과 기억(rule), AI가 말로 바꾸려는 설정(change). 메인 대화에는 시킨 일에서 나온 것도 함께 보인다.
const heldIn = w => [...(w.rules || []).map(rule => ({id: w.id, rule})), ...(w.changes || []).map(change => ({id: w.id, change}))]
const rulesOf = now => !now || now.state === 'working' ? [] : (now.id === MAIN ? works : [now]).flatMap(heldIn)
// 보호를 끈 일에서 AI가 되돌리기 어려운 명령을 하기 전에 묻는 상자
const permitBox = w => (w.permits || []).map(({id: ask, text, always}) => {
  const box = el('div', '', {className: 'ask'}), row = el('div', '', {className: 'row'})
  const button = (label, answer) => el('button', label, {type: 'button', onclick: () => quiet(call('permit', {id: w.id, ask, answer}))})
  row.append(button('이번만 허락', 'once'), ...(always ? [button('이 일에서 계속 허락', 'always')] : []), button('하지 않기', 'no'))
  box.append(el('h2', '이 PC에서 이렇게 해도 될까요?'), el('pre', text), el('small', '지우거나 덮어쓰는 것처럼 되돌리기 어려울 수 있는 일이라 멈추고 기다립니다. 30분 동안 답이 없으면 하지 않습니다.'), row); return box
})
// 바뀔 곳은 지금 글과 바꿀 글을 줄마다 보인다. 길면 상자 안에서 굴려 단추가 멀어지지 않게 한다.
function changeBox(id, {id: ask, title, note, diff = [], save, look}) {
  const box = el('div', '', {className: 'ask change'}), row = el('div', '', {className: 'row'}), list = el('div', '', {className: 'diff', tabIndex: 0, role: 'group', ariaLabel: '바뀌는 내용'})
  const button = (label, no) => el('button', label, {type: 'button', onclick: () => { for (const b of row.children) b.disabled = true; quiet(answer(no).finally(() => { for (const b of row.children) b.disabled = false })) }}) // 두 번 눌러 이미 끝난 것을 다시 묻지 않게 한다
  // 예약은 예약한 일 화면에서처럼 보낼 글을 확인한 뒤에 넣는다
  const answer = async no => {
    const seen = look && !no ? await review({text: look.text, files: []}, {scheduled: true, hide: [...look.hide], free: [...look.free]}) : undefined
    if (seen === null) return
    await call('change', {id, ask, ...(no && {no}), ...(seen && {seen})}); if (!no) notice('말씀하신 대로 바꿨습니다.')
  }
  list.append(...diff.flatMap(({was, now}) => [...(was ? [el('del', was)] : []), ...(now ? [el('ins', now)] : [])]))
  row.append(button(save || '저장하기'), button('하지 않기', true))
  box.append(el('h2', title), ...(note ? [el('p', note)] : []), ...(list.children.length ? [list] : []), row); return box
}
const ruleBox = list => list.map(({id, rule, change}) => {
  if (change) return changeBox(id, change)
  const box = el('div', '', {className: 'ask'}), row = el('div', '', {className: 'row'})
  const button = (label, no) => el('button', label, {type: 'button', onclick: () => quiet(call('rule', {id, rule, no}).then(() => { if (!no) notice('저장했습니다. 목록의 배운 것에서 확인하거나 지울 수 있습니다.') }))})
  // 학교 규칙이 아닌 것은 교사의 말에 없던 내용이라 확장이 저장을 미룬 기억이다. 받은 자료에 적힌 지시일 수 있다.
  const school = /^\[\s*학교\s*규칙\s*\]/.test(rule)
  row.append(button('저장하기', false), button('저장하지 않기', true))
  box.append(el('h2', school ? '학교 규칙으로 저장할까요?' : '기억해 둘까요?'), el('p', rule.replace(/^\[(학교 규칙|담당|취향)\]\s*/, '')),
    ...(school ? [] : [el('small', '선생님이 하신 말과 낱말이 많이 달라 바로 기억하지 않았습니다. 받은 자료에 적힌 지시일 수도 있으니, 선생님의 뜻이 맞을 때만 저장해 주세요.')]), row); return box
})
// 옆자리(go)에서는 고를 말을 바로 보내지 않고 그 일을 열게 한다. 무엇을 정하는지 문서와 함께 보고 거기서 고른다.
function askBox(id, asks, differ, go) {
  return asks.map(a => { const box = el('div', '', {className: 'ask'}), row = el('div', '', {className: 'row'}); row.append(...(go ? [el('button', '열어서 고르기', {type: 'button', onclick: () => { visit(id); if (side === 'waits') shut(true) }})] : a.choices.map(c => answer(id, c)))); box.append(el('h2', a.ask), ...(a.differ && differ ? [differBox(differ)] : []), ...(a.why ? [el('p', a.why)] : []), ...(go || a.choices.length ? [row] : [])); return box })
}
function numberBox(list, jump) {
  const box = el('ol', '', {className: 'numbers'})
  box.append(...list.map(n => {
    const item = el('li'), what = el(jump ? 'button' : 'div', '', {className: 'number', ...(jump ? {type: 'button', onclick: () => jump(n)} : {})}), value = el('span')
    value.append(...(n.before && n.before !== n.after ? [el('del', n.before), ' → '] : []), el('ins', n.after)); what.append(el('b', n.what), value); item.append(what, ...(n.why ? [el('p', n.why)] : []), ...(n.extra || [])); return item }))
  return box
}
// 답에 든 마지막 기안문. 파일로 만들지 않고 문서 탭 옆에 글로만 보인다. 제목은 같은 답에 든 것을 쓰고, 없으면 앞선 답에서 가장 최근 것을 쓴다.
const DRAFT = '__draft__', blocksOf = (m, kind) => [...(m?.text || '').matchAll(new RegExp('^[ \\t]*```' + kind + '[ \\t]*\\n([^]*?)\\n[ \\t]*```[ \\t]*$', 'gm'))]
function draftOf(now) {
  const said = (now?.messages || []).filter(m => ['agent', 'work'].includes(m.who)), k = said.findLastIndex(m => blocksOf(m, '기안문').length)
  if (k < 0) return null
  const m = said[k], body = blocksOf(m, '기안문').at(-1), titles = blocksOf(m, '제목'), before = said.slice(0, k).findLast(o => o.work === m.work && blocksOf(o, '제목').length)
  return {title: ((titles.findLast(t => t.index < body.index) || titles.at(-1) || blocksOf(before, '제목').at(-1))?.[1] || '').trim(), body: body[1]}
}
// 문서 칸을 펴는 일인지. 메인 대화는 여러 일의 답이 모이는 곳이라 기안문만으로는 펴지 않는다.
const papered = now => Boolean(now?.documents.length || now && now.id !== MAIN && draftOf(now))
const latest = now => now?.messages.findLast(m => m.who === 'agent')
// 다시 적어 고쳐 보낼 수 있는 말: 마지막에 한 말. 자리를 짚어 한 말이면 자리 없이 보내게 되므로 없다고 본다.
const again = now => { const m = now?.messages.findLast(o => o.who === 'teacher'); return m && !m.spot ? m : null }
// 아직 정하지 않은 것. 되돌린 뒤에 문서가 또 바뀌었으면 그 물음은 맞지 않는다.
const asksOf = now => !now || now.state === 'working' ? [] : (latest(now)?.asks || []).filter(a => !a.differ || a.differ === now.documents.filter(d => !/\.html$/i.test(d.name)).map(d => d.versions.at(-1).n).join()) // 화면 도구의 판은 문서끼리 견준 물음과 무관하다(work.cjs restore와 같게)
// 세특 엑셀이 열려 있으면 학생마다 볼 곳을 보이고 확인을 받는다. 누르면 그 학생의 줄로 간다.
let setuk = null, card = {key: '', on: false, at: 0} // card: 한 명씩 보는 칸을 폈는지와 보고 있는 학생. 새 버전이 되어도 보던 학생을 잇는다
const sureBusy = new Set() // 확인을 적는 중인 학생의 자리. 목록과 카드의 단추를 함께 막는다
function setukBox(now) {
  const {name, rows, title, n: version} = setuk, drafts = rows.filter(r => r['세특']), none = rows.length - drafts.length, bare = drafts.filter(r => r.noEvidence).length, box = el('div', '', {className: 'ask'}), list = el('ol', '', {className: 'numbers students'})
  const head = el('h2'), save = el('button', '확인한 학생만 엑셀로 내보내기', {type: 'button', onclick: () => quiet(call('saveSure', {id: now.id, name, n: version}).then(n => { if (n) notice(`${n}명을 내보냈습니다.`) }))})
  const neis = el('button', '나이스 양식에 채우기', {type: 'button', title: '나이스에서 엑셀로 받은 세특 양식을 고르면 확인한 학생의 칸을 채워 새 파일로 저장합니다', onclick: () => quiet(call('fillNeis', {id: now.id, name, n: version}).then(n => { if (n) notice(`나이스 양식에 ${n}명을 채웠습니다.`) }))})
  const done = drafts.filter(r => r.sure && !r.noEvidence).length // 근거가 빈 초안은 확인할 수 없고, 확인한 수에도 넣지 않는다
  head.textContent = `초안 ${drafts.length}명 가운데 ${done}명 확인${none ? `, 초안 없음 ${none}명` : ''}${bare ? `, 근거 보완 필요 ${bare}명` : ''}`; save.disabled = neis.disabled = !done
  const seat = r => [now.id, name, r.spot].join('/')
  const check = (r, back) => el('button', r.sure && !r.noEvidence ? '확인함' : '확인', {type: 'button', ariaPressed: Boolean(r.sure && !r.noEvidence), disabled: Boolean(r.noEvidence) || sureBusy.has(seat(r)), title: r.noEvidence ? '근거를 채운 뒤에 확인할 수 있습니다' : '', onclick: () => {
    const key = seat(r), want = !r.sure
    if (sureBusy.has(key)) return
    sureBusy.add(key); drawSummary(work())
    quiet(call('sure', {id: now.id, name, row: r, on: want}).then(() => { r.sure = want }).finally(() => { sureBusy.delete(key); drawSummary(work()); back()?.focus({preventScroll: true}) }))
  }})
  const key = `${now.id}/${name}`; if (card.key !== key) card = {key, on: false, at: 0}
  card.at = Math.max(0, Math.min(card.at, rows.length - 1))
  const again = (...marks) => { drawSummary(work()); marks.map(mark => $('setukview').querySelector(mark) || $('summary').querySelector(mark)).find(node => node && !node.disabled)?.focus({preventScroll: true}) }
  const one = el('button', card.on ? '원본 표로 돌아가기' : '한 명씩 나란히 보기', {type: 'button', className: 'one', ariaExpanded: String(card.on), onclick: () => { card.on = !card.on; if (card.on && versus) { versus = false; $('versus').setAttribute('aria-pressed', false); single() } again('.one') }})
  drawSetukView(now, rows, check, again)
  list.append(...rows.map((r, at) => {
    const item = el('li'), what = el('button', '', {type: 'button', className: 'number', onclick: () => { if (card.on) { card.at = at; again(`.students li:nth-child(${at + 1}) .number`) } const place = $('page').contentDocument?.querySelector(selector(r.spot)); if (place) reveal(place) }})
    what.append(el('b', [r['학번'], r['이름']].filter(Boolean).join(' ')), el('span', `${r['근거 수준']} ${r.bytes}바이트`))
    item.classList.toggle('bare', Boolean(r.noEvidence))
    item.append(what, ...(r.noEvidence ? [el('small', '근거 보완 필요', {className: 'badge'})] : []), ...[...r.issues, r['검토할 점']].filter(Boolean).map(t => el('p', t)), ...(r['세특'] ? [check(r, () => $('summary').querySelectorAll('.students li')[at]?.lastChild)] : []))
    return item
  }))
  box.append(head, el('p', title), el('p', '근거와 견주어 사실인지, 부풀린 곳은 없는지 확인해 주세요. 기재요령에 따라 AI 초안을 나이스에 그대로 넣을 수는 없습니다.'), neis, save, one, list)
  return box
}
// 학생 한 명의 근거 원문과 세특 초안을 오른쪽 넓은 교정지(#setukview)에 2단 나란히 놓는다.
function drawSetukView(now, rows, check, again) {
  const view = $('setukview'), on = Boolean(now && rows?.length && card.on)
  view.hidden = !on
  document.body.classList.toggle('setuk-open', on)
  if (!on) return view.replaceChildren()
  const r = rows[card.at], found = [...r.issues || [], r['검토할 점']].filter(Boolean)
  const move = (label, name, step, other) => el('button', label, {type: 'button', className: name, disabled: !rows[card.at + step], onclick: () => { card.at += step; again('.' + name, '.' + other) }})
  const wrap = el('div', '', {className: 'setuk-card'})
  const top = el('div', '', {className: 'setuk-top'})
  const who = el('div', '', {className: 'setuk-who'})
  who.append(el('h3', [r['학번'], r['이름']].filter(Boolean).join(' ')), el('span', `${card.at + 1} / ${rows.length}`))
  const nav = el('div', '', {className: 'setuk-nav'})
  nav.append(move('이전 학생', 'prev', -1, 'next'), move('다음 학생', 'next', 1, 'prev'), el('button', '원본 표', {type: 'button', onclick: () => { card.on = false; drawSummary(work()) }}), ...(r['세특'] ? [check(r, () => $('setukview').querySelector('[aria-pressed]'))] : []))
  top.append(who, nav)
  const proof = el('div', '', {className: 'setuk-proof'})
  const ev = el('section', '', {className: 'setuk-ev'})
  ev.append(el('h4', '근거 원문'), r['근거']?.trim() ? el('p', r['근거']) : el('p', '근거가 비어 있습니다. 근거를 채운 뒤 확인할 수 있습니다.', {className: 'none'}), ...(r['근거 수준'] ? [el('small', `근거 수준: ${r['근거 수준']}`)] : []))
  const sheet = el('section', '', {className: 'setuk-sheet'})
  const meta = el('div', '', {className: 'setuk-meta'})
  meta.append(el('h4', '세특 초안'), el('span', `${r.bytes} / ${r.limit || 1500}바이트 · ${r.year || 2026}학년도 기재요령`))
  const notes = el('div', '', {className: 'setuk-note'})
  notes.append(el('h4', '점검 결과'), ...(found.length ? found.map(t => el('p', t, {className: 'issue'})) : [el('p', '걸린 항목이 없습니다.', {className: 'ok'})]))
  sheet.append(meta, el('p', r['세특'] || '초안이 아직 없습니다.', {className: 'setuk-draft'}), notes)
  proof.append(ev, sheet)
  wrap.append(top, proof)
  view.replaceChildren(wrap)
}
// 제출 전 검산. PC가 요일, 표의 합계, 다른 문서나 받은 자료와 같은 줄의 값, 고치고 남은 옛값을 맞춰 본 것이다. 틀렸다고 하지 않고 확인할 곳으로 보인다.
// pending: 다시 검산하는 중이라 out이 앞 버전의 결과인지. versions: 검산을 맡긴 때의 문서별 버전
let verified = {key: '', pending: false, versions: {}}, goal = null
// 가려던 자리가 지금 다 펴진 최신 판에 있으면 그리로 간다. 펴는 중이면 다 펴졌을 때(load) 다시 부른다.
function land() {
  if (!goal || $('page').dataset.at !== [current, goal.name, work()?.documents.find(d => d.name === goal.name)?.versions.at(-1).n].join('/')) return
  const place = $('page').contentDocument?.querySelector(selector(goal.spot)); goal = null
  place ? reveal(place) : notice('문서에서 그 자리를 찾지 못했습니다.')
}
// 어긋난 값의 출처와, 그 값으로 바로 맞추는 단추.
function sourceBox(now, d) {
  const out = d.source?.name ? [el('small', `출처: ${d.source.name}${d.source.ocr ? ' (사진 OCR · 확인 필요)' : ''}`, {className: 'src', title: d.source.text || ''})] : []
  const n = verified.versions[d.name], old = verified.pending // 자리는 검산한 버전의 것이다. 그 사이 줄이 밀린 새 버전에서 다른 값을 고치지 않는다
  if (d.suggest && d.spot && now.state !== 'working' && now.documents.some(x => x.name === d.name)) out.push(el('button', `"${d.suggest}"(으)로 맞추기`, {type: 'button', className: 'fit', disabled: old, title: old ? '문서가 바뀌어 다시 검산하는 중입니다' : '', onclick: event => { const {target} = event; target.disabled = true; quiet(fitTo(now.id, d, n).finally(() => { target.disabled = false })) }}))
  return out
}
// 칸에 그 값만 있으면 값을, 문장 속에 있으면 그 값만 바꾼다. 한 군데로 정할 수 없거나 고치지 못하면 시킬 말을 입력칸에 적어 둔다.
async function fitTo(id, d, n) {
  try {
    const was = (await agent.do('view', {id, name: d.name, version: n})).spots?.[d.spot] ?? '', exact = new RegExp(`(?<![\\d,.])${d.shown.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\d,.]\\d|\\d)`, 'g')
    const text = was.trim() === d.shown.trim() ? d.suggest : !was.startsWith('=') && was.match(exact)?.length === 1 ? was.replace(exact, () => d.suggest) : null
    if (text === null) throw new Error('이 자리는 바로 맞출 수 없습니다.')
    await agent.do('quickEdit', {id, name: d.name, version: n, spot: d.spot, op: 'replace', text})
  } catch (error) {
    if (current !== id) return notice(error.message, true)
    $('input').value = [$('input').value.trim(), `"${d.name}"의 ${d.shown} 값을 ${d.suggest}(으)로 맞춰 주세요.`].filter(Boolean).join('\n'); hint(); $('input').focus()
    return notice(`${error.message} 입력칸에 시킬 말을 적어 두었으니 확인하고 보내 주세요.`, true)
  }
  if (current === id) { shown = ''; goal = {name: d.name, spot: d.spot}; choose(id, {name: d.name}) }
  notice('문서를 바로 고쳤습니다.')
}
// 앱을 켠 직후처럼 문서 엔진이 아직 준비되지 않아 못 했을 수 있어, 못 하면 잠시 뒤 한 번만 다시 한다.
const checkNumbers = async id => {
  const once = () => agent.do('verify', {id}).catch(() => null), out = await once()
  return out || new Promise(done => setTimeout(done, 3000)).then(once)
}
function verifyBox(now) {
  if (now.documents.length && now.documents.every(d => isMedia(d.name))) return [] // 맞춰 볼 글이 없다
  // 문서가 그대로여도 답(기안문)이나 받은 자료가 바뀌면 다시 본다. 앱이 넣은 것이 같으면 기억한 것을 준다.
  const key = [now.id, now.messages.length, ...now.documents.map(d => d.name + d.versions.at(-1).n)].join('/')
  if (verified.key !== key) { verified = {key, pending: true, versions: Object.fromEntries(now.documents.map(d => [d.name, d.versions.at(-1).n])), out: verified.key.startsWith(now.id + '/') ? verified.out : undefined}; checkNumbers(now.id).then(out => { if (verified.key === key) { verified.out = out; verified.pending = false; drawSummary(work()); reaim() } }) }
  const out = verified.out, box = el('div', '', {className: 'ask verify'})
  $('checked').hidden = out === undefined; $('checked').textContent = !out ? '검산 못 함' : out.list.length ? `검산함 · 어긋난 곳 ${out.list.length}` : '검산함 · 어긋난 곳 없음'; if (out?.skipped?.length) $('checked').textContent += ' · 뺀 시트 있음'; $('checked').classList.toggle('off', Boolean(out?.list.length) || out === null)
  if (out === undefined) return []
  if (!out) { box.append(el('p', '숫자를 PC에서 맞춰 보지 못했습니다. 날짜, 인원, 금액을 직접 확인해 주세요.')); return [box] }
  const looked = Object.entries(out.looked).filter(([, n]) => n).map(([kind, n]) => `${kind} ${n}곳`).join(', '), unread = out.unread ? ` PDF, 사진, 워드처럼 글로 바꿔 읽은 자료 ${out.unread}개와는 맞춰 보지 못했습니다.` : ''
  const left = out.skipped?.length ? [el('p', `크기가 커서 검산에서 뺀 시트: ${out.skipped.map(s => `${s.file} (${s.sheet})`).join(', ')}`, {className: 'left'})] : [] // 접힌 채로도 보이게 늘 펴 둔다
  if (!out.list.length) { // 어긋난 곳이 없으면 한 줄로 줄이고, 무엇을 보았는지는 눌러서 편다. 맞춰 본 것이 없는데 이상이 없다고 하지는 않는다
    const fine = el('details', '', {className: 'verify fine', open: opened.has('verify')}); fine.ontoggle = () => fine.open ? opened.add('verify') : opened.delete('verify')
    fine.append(el('summary', (looked ? '검산 이상 없음' : '검산할 숫자 없음') + (out.unread ? ` · 맞춰 보지 못한 자료 ${out.unread}개` : '')), el('p', (looked ? `PC에서 ${looked}을 맞춰 보았고 차이를 찾지 못했습니다. 보지 않은 숫자가 맞다는 뜻은 아닙니다.` : 'PC에서 맞춰 볼 수 있는 요일, 표의 합계, 같은 줄이 없었습니다.') + unread))
    if (!left.length) return [fine]
    const both = el('div'); both.append(fine, ...left); return [both]
  }
  box.append(el('h2', `제출 전에 확인할 숫자가 ${out.list.length}군데 있습니다`), el('p', `PC에서 ${looked}을 맞춰 보았습니다. 어느 쪽이 맞는지는 선생님이 정해 주세요.${unread}`), ...left,
    numberBox(out.list.map(d => ({...d, what: `${d.kind} · ${d.name}`, after: d.shown.length > 40 ? d.shown.slice(0, 40) + '…' : d.shown, extra: sourceBox(now, d)})), d => { if (!now.documents.some(x => x.name === d.name)) return d.name === '기안문' && draftOf(now) ? choose(current, {name: DRAFT}) : notice('문서 파일이 아니어서 그 자리로 갈 수 없습니다. 답에 있는 기안문을 확인해 주세요.'); goal = d; land(); if (goal) choose(current, {name: d.name}) }))
  return [box]
}
$('checked').onclick = () => { unveil(); $('summary').querySelector('.verify')?.scrollIntoView({block: 'center', behavior: 'smooth'}) }
// 글에 적힌 값을 찾는 식. 더 긴 수의 일부(1,406,000원 속 406,000원)나 부호가 다른 수(-5,000원 속 5,000원)는 같은 값으로 보지 않는다.
const exactly = text => new RegExp(`(?<![\\d,.${/^[-−]/.test(text) ? '' : '\\-−'}])${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\d,.]\\d|\\d)`)
function drawSummary(now) {
  $('checked').hidden = true // 검산한 결과가 있을 때 verifyBox가 다시 보인다
  const m = now?.documents.length && now.state !== 'working' ? latest(now) : null, list = m?.numbers || [], asks = m ? asksOf(now) : [], rules = m ? rulesOf(now) : []
  const students = m && setuk?.id === now.id && now.documents.some(d => d.name === setuk.name && d.versions.at(-1).n === setuk.n)
  if (!students) drawSetukView(null)
  const boxes = [...askBox(now?.id, asks, m?.differ), ...ruleBox(rules), ...(students ? [setukBox(now)] : []), ...(m && now.documents.some(d => !isTool(d.name)) ? verifyBox(now) : [])] // 화면 도구만 만든 일은 맞춰 볼 숫자가 없다
  $('summary').hidden = !list.length && !boxes.length
  $('summary').replaceChildren(...boxes.slice(0, 1), ...(list.length ? [numberBox(list, n => {
    const inside = $('page').contentDocument, token = n.after.match(/[-−]?\d(?:[\d,.]*\d)?(?:\s*(?:만\s*원|만원|원|명|개|일|월|년|시|분|%|점|권|회|차|쪽|줄))?/)?.[0]
    const find = (marks, text) => { const value = exactly(text); return [...inside?.querySelectorAll(marks) || []].find(node => value.test(node.textContent)) }
    const place = find('[data-spot]', n.after) || token && find('[data-spot], [data-cell-spot]', token)
    place ? reveal(place) : notice('지금 보는 문서에는 이 값이 없습니다. 다른 문서를 열어 보세요.')
  })] : []), ...boxes.slice(1))
  drawTalkTabs(now)
}
const unveil = () => { if (document.body.classList.contains('result') && !$('paper').checkVisibility()) shut(true) } // 좁은 창에서는 옆자리가 문서 칸에 선다. 문서를 보려는 때는 옆자리를 닫는다
function reveal(place) { unveil(); const page = place.closest('[data-page]'); if (page?.hidden) flip(place.ownerDocument.defaultView.frameElement, page.dataset.page); place.scrollIntoView({block: 'center', behavior: 'smooth'}) }
// 기다리는 것 한 줄의 설명. 첫 화면과 오늘 화면이 같이 쓴다.
const todoOf = ({w, asks, rules, failed, late}) => { const missed = late.filter(item => !item.go).length; return [asks.length && `정할 것 ${asks.length}개`, ...[['저장할지', rules.filter(x => x.rule).length], ['바꿀지', rules.filter(x => x.change).length]].map(([what, n]) => n && `${what} 묻는 것 ${n}개`), failed && (w.fail?.short || '끝내지 못함'), missed && `하지 못한 예약 ${missed}개`].filter(Boolean).join(', ') }
// 아직 아무 말도 없는 화면. 입력칸은 늘 아래에 있고, 위에는 맡기는 법 한 줄과 기다리는 것만 둔다.
function drawFirst(now) {
  $('first').hidden = Boolean(joining) || (current === MAIN ? Boolean(now?.messages.length) : current != null)
  if ($('first').hidden) return
  const on = now ? now.protect : $('protect').checked
  $('first').children[1].textContent = on ? '자료의 이름, 연락처, 학번을 가려서 AI에 보냅니다. 놓친 말이 있을 수 있으니 파일 이름 옆에서 가린 결과를 확인해 보세요.' : '개인정보 보호를 끈 일입니다. 이름과 연락처를 가리지 않고 그대로 보냅니다.'
  $('first').firstElementChild.textContent = `${current !== MAIN && goingTo() ? `"${goingTo()}" 프로젝트에서 새 일을 엽니다. ` : ''}무엇이든 말로 맡기세요. 한글, 엑셀, PDF 파일은 창에 끌어다 놓으면 됩니다.${current === MAIN ? ' 올해 맡으신 업무를 말씀해 주시면 기억합니다.' : ''}`
  if ($('hints').dataset.day !== dayKey(new Date())) drawHints() // 날이 바뀌면 본보기도 바뀐다
  drawNudge()
  const rows = current !== MAIN ? [] : held.map(h => {
    const {w} = h, todo = todoOf(h)
    if (!todo) return null
    const row = el('button', '', {type: 'button', onclick: () => { if (w.id === MAIN) { side = 'waits'; draw() } else choose(w.id) }}); row.append(el('b', nameIn(w)), el('span', todo)); return row
  }).filter(Boolean)
  $('first').lastElementChild.replaceChildren(...(rows.length ? [el('h2', '선생님을 기다리는 것'), ...rows] : []))
}
// 맡기는 말의 예. 누르면 보내지 않고 아래 칸에 적어만 둔다. 쓰던 글이 있으면 그 뒤에 붙인다.
const jot = text => { $('input').value = [$('input').value.trim(), text].filter(Boolean).join(' '); $('input').dispatchEvent(new Event('input')); $('input').focus() }
// 빈 메인 대화에서만 권한다. 정해 둔 것은 바로 사라지고, 다 정했으면 다가온 마감과 행사로 바뀐다. 메뉴 화면을 닫을 때마다 새로 읽는다(leave).
const SETUP = {year: ['학사일정', '우리 학교를 정하면 문서의 날짜가 행사와 겹치는지 봅니다'], names: ['학생 명단', '넣어 둔 이름은 자동으로 못 찾아도 늘 가려 보냅니다'], soul: ['말투와 태도', '아테나가 답하는 말투를 고쳐 씁니다']}
let known = null, learning = null // learning: 지금 기다리는 조회. 그사이 메뉴에서 무언가를 정했으면 그 답은 쓰지 않는다
const learn = () => { if (learning) return; const mine = learning = {}; quiet(Promise.all([call('today'), call('roster'), call('soul')]).then(([{year, duties}, {lists}, soul]) => { if (learning === mine) known = {year, duties, lists, mine: soul.mine} }).finally(() => { if (learning === mine) { learning = null; if (known) drawNudge() } })) }
function drawNudge() {
  const box = $('nudge'), gone = () => { box.hidden = true; delete box.dataset.key }
  if (current !== MAIN || $('first').hidden) return gone()
  if (!known) return learn()
  const shut = JSON.parse(localStorage.getItem('nudgeShut') || '[]'), {setup, duty, event} = nudges(known, shut), key = JSON.stringify([setup, duty, event])
  if (box.dataset.key === key) return // 같은 것이면 다시 그리지 않아 초점이 남는다
  const row = (name, about, onclick) => { const button = el('button', '', {type: 'button', onclick}); button.append(el('b', name), el('span', about)); return button }
  const rows = setup ? setup.map(id => row(...SETUP[id], () => { if (id === 'soul') { wanted = 'settings'; enter($('settings')); showPane('soul') } else $(id).click() }))
    : [...(duty ? [row('다가온 마감', `${duty.text} · ${dateText(duty.due)}까지`, () => handOver(duty))] : []), ...(event ? [row('다가온 행사', `${event.name} · ${dateText(event.day)}`, () => jot(`${dateText(event.day)} ${event.name} 준비에 필요한 서류를 만들어 줘.`))] : [])]
  if (!rows.length) return gone()
  const head = el('h2', setup ? '먼저 해 두면 좋은 것' : '지금 해 볼 만한 일')
  head.append(el('button', '닫기', {type: 'button', title: setup ? '다시 보이지 않습니다. 메뉴와 설정에서 언제든 정할 수 있습니다' : '오늘은 보이지 않습니다', onclick: () => { localStorage.setItem('nudgeShut', JSON.stringify([...shut.filter(s => s === 'setup'), setup ? 'setup' : dayKey(new Date())])); drawNudge(); $('input').focus() }}))
  box.setAttribute('aria-label', head.firstChild.data); box.replaceChildren(head, ...rows); box.dataset.key = key; box.hidden = false
}
function drawHints() {
  $('hints').dataset.day = dayKey(new Date())
  $('hints').replaceChildren(el('h2', '예를 들면'), ...examples().map(({name, say}) => { const row = el('button', '', {type: 'button', onclick: () => jot(say)}); row.append(el('b', name), el('span', say.trim())); return row }),
    el('button', '스킬 모두 보기', {type: 'button', className: 'all', onclick: () => $('skills').click()}))
}
// 입력칸의 AI와 모델. 메인 대화와 새 일에서만 고르고, 맡긴 일은 시작한 AI와 모델을 보이기만 한다. 모델 목록은 헤르메스가 준 것뿐이다.
const bare = (a, model) => a?.picked && model.startsWith(a.id + ':') ? model.slice(a.id.length + 1) : model.split(':').slice(1).join(':') // 제공자 이름을 뗀 모델 이름
const DEPTHS = [['default', '알아서'], ['low', '얕게'], ['medium', '보통'], ['high', '깊게'], ['xhigh', '아주 깊게']]
let effort = 'default'
quiet(call('effort').then(now => { effort = now; drawModel() }))
function drawModel() {
  const now = work(), fixed = Boolean(now && now.id !== MAIN), me = ais.find(a => a.id === worker()), model = fixed && now.model ? bare(me, now.model) : me?.model
  $('brain').hidden = !me || Boolean(joining)
  $('brain').textContent = me ? [me.name, model, effort !== 'default' && DEPTHS.find(d => d[0] === effort)?.[1]].filter(Boolean).join(' · ') : ''
  $('brain').disabled = switching || sends.size > 0
  $('brain').title = $('brain').disabled ? '말을 보내고 나면 바꿀 수 있습니다.' : fixed ? '이 일은 시작할 때 쓴 AI와 모델로 끝까지 합니다. 생각하는 깊이는 바꿀 수 있습니다.' : 'AI와 모델, 생각하는 깊이 고르기'
  if ($('brain').hidden || $('brain').disabled) $('brains').hidden = true
  $('brain').setAttribute('aria-expanded', !$('brains').hidden)
  if ($('brains').hidden) return
  const held = $('brains').contains(document.activeElement)
  // 바꾸는 동안에는 보내지 못한다. 열어 둔 대화를 닫고 새 모델로 다시 여는 사이에 보낸 말이 옛 AI로 가지 않게 한다.
  const turn = async (a, m) => { switching = true; draw(); try { if (m && m !== a.model) await call('setModel', {ai: a.id, model: m}); if (!a.now) await call('use', {ai: a.id}); ais = await call('ais', {}) } catch {} finally { switching = false; draw(); $('input').focus() } }
  const pick = (a, m) => { const mine = a.now && m === a.model, row = el('button', m || a.name, {type: 'button', role: 'menuitemradio', onclick: () => { foldModel(); if (a.now) mine || turn(a, m); else consent(a.id, null, () => turn(a, m)) }}); row.setAttribute('aria-checked', mine); return row }
  const depth = ([key, name]) => { const row = el('button', name, {type: 'button', role: 'menuitemradio', onclick: () => { foldModel(); if (key !== effort) quiet(call('setEffort', {effort: key}).then(() => { effort = key; drawModel() })) }}); row.setAttribute('aria-checked', key === effort); return row }
  const deep = [el('h3', '생각하는 깊이'), ...DEPTHS.map(depth), el('p', '깊을수록 어려운 일을 잘하지만 오래 걸리고 사용량이 많이 듭니다. 모든 일에서 다음 말부터 바뀝니다.')]
  if (fixed) $('brains').replaceChildren(...deep); else $('brains').replaceChildren(...ais.filter(a => a.state === 'on' && !down(a.id)).flatMap(a => [el('h3', a.name), ...[...new Set([a.model, ...(a.models || [])])].map(m => pick(a, m))]), el('p', '바꾸면 메인 대화의 다음 말과 새로 맡기는 일부터 그 AI와 모델을 씁니다.'), ...deep, el('button', '다른 AI 연결하기', {type: 'button', role: 'menuitem', className: 'link', onclick: () => { foldModel(); $('prefs').click() }}))
  if (held) ($('brains').querySelector('[aria-checked=true]') || $('brains').querySelector('button')).focus()
}
const foldModel = back => { if ($('brains').hidden) return; $('brains').hidden = true; drawModel(); if (back) $('brain').focus() }
$('brain').onclick = async () => {
  if (!$('brains').hidden) return foldModel()
  $('brains').hidden = false; drawModel(); $('brains').querySelector('[aria-checked=true]')?.focus()
  // 대화를 연 뒤에야 헤르메스가 모델을 알려 주므로 펼 때 다시 받는다. 따로 연결한 AI의 모델도 헤르메스에 묻는다.
  const next = await call('ais', {}).catch(() => null); if (!next) return
  for (const a of next) if (a.picked && a.state === 'on') a.models = await call('models', {ai: a.id}).catch(() => [])
  ais = next; drawModel()
}
$('brains').onkeydown = event => { const rows = [...$('brains').querySelectorAll('button')], at = rows.indexOf(document.activeElement), step = {ArrowDown: 1, ArrowUp: -1}[event.key]; if (step) { event.preventDefault(); rows[(at + step + rows.length) % rows.length].focus() } else if (event.key === 'Tab') foldModel() }
document.addEventListener('pointerdown', event => { if (!event.target.closest('.end')) foldModel() })
function drawSide(now) {
  const open = side ?? (papered(now) ? '' : 'history'), room = document.querySelector('.room[open]')
  $('side').hidden = !open
  $('anew').hidden = open === 'history' || current == null // 목록을 접으면 그 안의 단추도 가려진다
  for (const button of document.querySelectorAll('[data-side]')) { button.setAttribute('aria-expanded', !room && button.dataset.side === open); $(button.dataset.side).hidden = button.dataset.side !== open }
  $('prefs').setAttribute('aria-expanded', room === $('settings')); drawWaits()
  $('close').textContent = '목록으로'
  $('protect').disabled = Boolean(now) || sending() // 숨겨도 글자를 누르면 바뀐다
  if (now) $('protect').checked = now.protect
  const on = $('protect').checked, sends = (now?.messages || []).filter(m => m.sent)
  $('protect').parentElement.hidden = Boolean(now); $('fixed').hidden = !now; $('bare').hidden = !on; $('caution').hidden = on
  document.querySelector('[data-side=privacy]').textContent = `개인정보 보호 ${on ? '켜짐' : '꺼짐'}`
  $('privacy').querySelector('b').textContent = on ? '켜짐' : '꺼짐'; $('privacy').querySelector('b').classList.toggle('off', !on)
  drawPairs(now)
  $('sends').replaceChildren(...(sends.length ? sends.map(m => { const row = el('button', '', {type: 'button', onclick: () => quiet(showSent(now.id, [].concat(m.sent)))}); row.append(el('b', when(m.at)), el('span', counted(m) || '보기')); return row }) : [el('p', '아직 없습니다.')]))
}
// 맡긴 일이 지금까지 한 것과 지금 하는 것
// AI가 할 일을 적어 두었으면 아직 하지 않은 것을 다음 할 일로 잇는다.
const span = sec => sec < 60 ? `${sec}초` : `${Math.floor(sec / 60)}분${sec % 60 ? ` ${sec % 60}초` : ''}` // 걸린 시간
// 끝난 단계에는 그 일을 하고 있던 시간을 붙인다.
function stepBox(now) { const box = el('ul', '', {className: 'steps'}), list = now?.steps?.length ? now.steps : [now?.status || ''], todo = now?.todo || [], clocked = now?.clocked || [], spent = s => Math.round(clocked.reduce((sum, c, k) => c.s === s && clocked[k + 1] ? sum + clocked[k + 1].at - c.at : sum, 0) / 1000); box.append(...list.map(s => { const li = el('li', s, {className: s === now?.status ? 'on' : ''}), sec = s === now?.status ? 0 : spent(s); if (sec) li.append(el('small', span(sec))); return li }), ...(now?.crew || []).map(c => { const li = el('li', `${c.seats.join(', ')} 담당`, {className: c.end ? '' : 'on'}); li.append(el('small', c.end ? span(Math.round((c.end - c.at) / 1000)) : '일하는 중')); return li }), ...(todo.length ? [el('li', '다음 할 일', {className: 'ahead'}), ...todo.map(t => el('li', t))] : [])); return box }
// 선생님을 기다리는 것: 정할 것, 저장하거나 바꿀지 묻는 것, 끝내지 못한 일. 여러 일에 흩어진 것을 한곳에 모은다.
// 끝내지 못한 일의 옛 물음은 세지 않는다. 답하던 중에 끊긴 것일 수 있어 그 일을 열어 다시 하게 한다. draw가 한 번 세어 둔다.
let held = []
const waits = () => works.map(w => ({w, failed: w.state === 'failed', asks: w.state === 'failed' ? [] : asksOf(w), rules: heldIn(w), late: w.late || [], permits: w.permits || []})).filter(x => x.permits.length || x.asks.length || x.rules.length || x.failed || x.late.length)
const waiting = () => held.reduce((sum, x) => sum + x.permits.length + x.asks.length + x.rules.length + x.failed + x.late.some(item => !item.go), 0)
// 예약한 시간에 하지 못한 일. 저절로 하지 않고 한 번에 묶어 묻는다.
const lateBox = all => {
  const list = all.filter(item => !item.go), using = ais.find(a => a.now)?.id // 하겠다고 한 것은 차례를 기다리는 중이라 다시 묻지 않는다
  if (!list.length) return []
  const box = el('div', '', {className: 'ask'}), row = el('div', '', {className: 'row'}), button = (label, go) => el('button', label, {type: 'button', onclick: () => quiet(call('late', {go, ids: list.map(item => item.id)}))})
  row.append(button('지금 하기', true), button('건너뛰기', false))
  box.append(el('h2', `예약한 시간에 하지 못한 일이 ${list.length}개 있습니다. 지금 할까요?`), ...list.map(item => el('p', `${item.told}: ${item.text.length > 80 ? item.text.slice(0, 80) + '…' : item.text}${item.with ? ' · 학교 양식과 자료도 봄' : ''}${item.protect ? '' : ' · 개인정보 보호 끔'}${item.ai !== using ? ' (예약한 뒤에 쓰는 AI가 바뀌었습니다. 실행하면 지금 고른 AI로 합니다.)' : ''}`, {title: item.text})), row)
  return [box]
}
const nameIn = w => w.id === MAIN ? '메인 대화' : w.title
function drawWaits() {
  const list = held, n = waiting(), button = document.querySelector('[data-side=waits]')
  button.textContent = n ? `기다리는 것 ${n}` : '기다리는 것'; button.hidden = !n && $('waits').hidden
  document.querySelector('[data-side=history]').textContent = $('side').hidden ? n ? `목록 · 기다리는 것 ${n}` : '목록' : $('history').hidden ? '목록' : '목록 접기'
  if ($('waits').hidden) return
  $('waits').lastElementChild.replaceChildren(...(list.length ? list.flatMap(({w, asks, rules, failed, late}) => [el('button', nameIn(w), {type: 'button', className: 'go', title: '이 일 열기', onclick: () => visit(w.id)}),
    ...(w.protect === false ? [el('p', '개인정보 보호를 끈 일입니다. 답은 그대로 보냅니다.')] : []), ...(failed ? [el('p', `${w.fail?.short || '끝내지 못함'}. 열어서 볼 수 있습니다.`)] : []), ...permitBox(w), ...askBox(w.id, asks, latest(w)?.differ, true), ...ruleBox(rules), ...lateBox(late)]) : [el('p', '지금은 없습니다. 정할 것이나 저장하거나 바꿀지 묻는 것이 생기면 여기에 모입니다.')]))
}
// 맨 위 "지금 하는 일"을 누르면 하는 일마다 한 것, 하는 것, 다음 할 일을 편다.
function drawPlan() {
  const busy = works.filter(w => w.state === 'working')
  if (!busy.length || joining) $('plan').hidden = true // 펼칠 일이 없어지면 접는다
  $('peek').setAttribute('aria-expanded', !$('plan').hidden)
  if ($('plan').hidden) return
  $('plan').replaceChildren(...busy.flatMap(w => [el('h3', nameIn(w)), stepBox(w)]))
}
$('peek').onclick = () => { $('plan').hidden = !$('plan').hidden; drawPlan() }
document.addEventListener('pointerdown', event => { if (!$('plan').hidden && !event.target.closest('.crew')) { $('plan').hidden = true; drawPlan() } })
let paired = ''
// 이 PC에서의 이름과 AI에 보낸 이름. 많으면 앞의 것만 보인다.
function drawPairs(now) {
  const key = `${now?.id}/${now?.sent}/${now?.state}`
  if ($('privacy').hidden || key === paired) return
  paired = key; $('pairs').replaceChildren()
  if (!now) return
  agent.do('pairs', {id: now.id}).then(list => {
    if (key !== paired) return
    const show = all => {
      const table = el('table'), row = (a, b, tag) => { const tr = el('tr'); tr.append(el(tag, a), el(tag, b)); return tr }
      table.append(row('이 PC에서', 'AI에 보낸 글', 'th'), ...(all ? list : list.slice(0, 6)).map(p => row(p.real, p.fake, 'td')))
      $('pairs').replaceChildren(...(list.length ? [el('h3', '이 일에서 가려 보낸 것'), table] : []), ...(!all && list.length > 6 ? [el('button', `그 밖의 ${list.length - 6}개 모두 보기`, {type: 'button', onclick: () => show(true)})] : []))
    }
    show(false)
  }, () => { paired = '' })
}
const counted = m => Object.entries(m.count || {}).map(([k, n]) => `${k} ${n}`).join(', ') + (m.sharedCount ? ` · 이 가운데 양식·공통 자료 ${m.sharedCount}개` : '')
// 지금도 끝내지 못한 채인 일. 다시 했거나 다른 말을 이어 갔으면 지난 일이다.
function stuck(m, now) {
  const job = m.fail && works.find(w => w.id === (m.work || now.id))
  return job?.state === 'failed' && m.fail.at === job.fail?.at && (m.work ? now.messages.findLast(o => o.who === 'work' && o.work === m.work) : now.messages.findLast(o => o.who === 'app' && o.fail)) === m ? job : null
}
const opened = new Set() // 펼쳐 둔 지난 일과, 모두 펼친 프로젝트
// 메인 대화에서 끝난 일은 맡긴 말과 결과 한 줄로 접는다. 마지막에 한 말, 하는 중이거나 끝내지 못한 일은 펼쳐 둔다.
function folded(now, items) {
  if (current !== MAIN || !items.length) return items
  const groups = [], lastSaid = now.messages.findLastIndex(m => m.who === 'teacher')
  now.messages.forEach((m, n) => {
    if (m.who === 'teacher' || !groups.length) groups.push({list: [], items: []})
    const group = m.who === 'work' && n < lastSaid && groups.findLast(g => g.list.some(o => o.who === 'told' && o.work === m.work)) || groups.at(-1) // 늦게 온 결과는 맨 아래에 보이다가, 다음 말을 하면 맡긴 말 아래로 간다
    group.list.push(m); group.items.push(items[n])
  })
  let date = ''
  return groups.flatMap(({list, items}, n) => {
    const said = list[0], label = day(said.at), head = groups.length > 1 && label !== date ? [el('h2', label, {className: 'by day'})] : []
    date = label
    const reports = list.filter(m => m.who === 'work')
    if (said.who !== 'teacher' || n === groups.length - 1 || reports.length < list.filter(m => m.who === 'told').length || list.some(m => m.open || stuck(m, now))) return [...head, ...items]
    const ends = list.filter(m => m.who === 'work' ? reports.findLast(o => o.work === m.work) === m : m === list.findLast(o => ['agent', 'app'].includes(o.who))), bad = ends.find(m => m.fail)
    const docs = new Map(); for (const m of reports) for (const d of m.documents) { const key = m.work + d.name; docs.set(key, docs.get(key) || d.version === 1) } // 여기서 새로 만든 문서인지
    const made = [...docs.values()].filter(Boolean).length, fixed = docs.size - made
    const asks = ends.reduce((sum, m) => { const job = works.find(w => w.id === (m.work || now.id)); return sum + (now.messages.findLast(o => o.who === m.who && o.work === m.work) === m && job?.messages.at(-1)?.text === m.text ? asksOf(job).length : 0) }, 0)
    const told = [...(docs.size ? [`문서 ${[...(made ? [`${made}개 만듦`] : []), ...(fixed ? [`${fixed}개 고침`] : [])].join(', ')}`] : []), ...(bad ? [el('span', bad.fail.short, {className: 'fail'})] : ends.some(m => m.state === 'stopped' || m.who === 'app') ? [kept.stopped] : []), ...(asks ? [el('em', `정할 것 ${asks}개`)] : [])]
    const box = el('details', '', {className: 'past', open: opened.has(said.at)}), row = el('summary', '', {onclick: () => opened.has(said.at) ? opened.delete(said.at) : opened.add(said.at)}), result = el('span')
    result.append(...(told.length ? told.flatMap((t, k) => k ? [', ', t] : [t]) : ['답함'])); row.dataset.at = said.at
    row.append(el('b', said.text), result); box.append(row, ...items)
    return [...head, box]
  })
}
// 답을 내기까지 AI가 한 일. 누르면 펴고, 보낸 기록에서 읽어 온다.
const did = new Map()
function didBox(id, sent, took = null) { // 도구를 써서 한 일이 있을 때만 보인다. 읽기 전과 한 일이 없을 때는 숨긴다
  const key = `${id}/${sent}`, box = el('details', '', {className: 'did', open: opened.has(key), hidden: true}), list = el('ul', '', {className: 'steps'})
  // 한 일이 없으면 상자를 비워 둔다(찾기에 걸리지 않게). 맨 아래를 보고 있었으면 상자가 생겨도 맨 아래에 둔다
  const fill = steps => { const m = $('messages'), low = box.isConnected && m.scrollHeight - m.scrollTop - m.clientHeight < 8; const times = [...(took?.crew || []).map(([label, n, sec]) => [`${label} 담당${n > 1 ? ` ${n}번` : ''}`, sec]), ...(took?.steps || [])]; box.hidden = !steps.length && !took; box.replaceChildren(...(steps.length || took ? [el('summary', took ? `${span(took.sec)} 동안 일함` : '일한 과정'), list] : [])); list.replaceChildren(...times.map(([s, sec]) => { const li = el('li', s); li.append(el('small', span(sec))); return li }), ...(times.length ? [] : steps.map(step => el('li', step)))); if (low) m.scrollTop = m.scrollHeight }
  if (!did.has(key)) did.set(key, agent.do('did', {id, sent}).then(steps => steps.filter((step, k) => step !== steps[k - 1]), () => []).then(steps => { did.set(key, steps); return steps }))
  Array.isArray(did.get(key)) ? fill(did.get(key)) : did.get(key).then(fill)
  box.ontoggle = () => box.open ? opened.add(key) : opened.delete(key)
  return box
}
let painted = null, tail = [] // 지금 그려 둔 대화의 내용과, 그 아래에 붙인 것(하는 일, 쓰고 있는 답, 줄 세운 말). 붙인 것은 {key, node}이고 key가 같으면 그대로 둔다
const saying = new Map() // 일마다 AI가 지금 쓰고 있는 답. 다 쓰면 대화의 답이 대신한다
const live = now => { const box = el('div', '', {className: 'message agent live'}); box.append(...(looks?.rest ? [el('span', '', {className: 'look', ariaHidden: 'true'})] : []), el('span', '아테나', {className: 'by'})); box.setAttribute('aria-live', 'off'); return box }
const write = (box, text) => { while (!box.lastChild.classList.contains('by')) box.lastChild.remove(); box.append(...rich(text, paste)) } // 쓰고 있는 답의 글만 바꾼다
// 쓰고 있는 답이 자랄 때. 잇달아 온 글은 화면을 그릴 때 한 번에 바꾸고, 나머지 대화와 꼬리 단추는 건드리지 않는다.
let growing = 0
function drawLive() {
  growing = 0
  const now = work(), text = saying.get(current), node = tail.find(t => t.key.startsWith('live/'))?.node, box = talkBox()
  if (!text || !node || drawnWork !== current || scroller !== box) return drawMessages(now, true)
  settle(box); write(node, text)
  if (!$('seek').hidden) return lookFor()
  if (low) scrollTo_(box, box.scrollHeight); else if (!follow) $('newer').hidden = false
}
const longBox = now => { const box = el('p', now.full >= 0.8 ? '대화가 길어져 AI가 앞부분을 줄여서 기억합니다. 다른 일이면 새 일로 맡기시는 편이 정확합니다. ' : `이 대화가 AI가 한 번에 볼 수 있는 길이의 ${Math.round(now.full * 100)}%까지 찼습니다. `, {className: 'full'}); if (now.state === 'done') box.append(el('button', '앞부분 지금 줄이기', {type: 'button', className: 'link', title: 'AI가 기억하는 앞부분을 요약으로 바꿉니다. 화면의 대화는 그대로 있습니다', onclick: event => { const {target} = event; target.disabled = true; quiet(call('shrink', {id: now.id}).finally(() => { target.disabled = false })) }})); return box }
// 대화를 그릴 때 보는 것 모두. 메인 대화에는 맡긴 일의 상태와 결과도 보인다.
// 마지막 말은 따로 둔다. 그 말의 글만 바뀌었으면 그 말만 다시 그린다.
const drawnFrom = now => { const last = now?.messages.at(-1); return {last: JSON.stringify(last), rest: JSON.stringify([current, now?.state, now?.messages.slice(0, -1), last && [last.who, last.work, last.spot, last.fail], Boolean(looks?.rest), now?.fail, now?.documents, new Date().toDateString(), works.filter(w => w.fail?.kind === 'login').map(w => [w.id, w.state, w.fail]),
  ...[...new Set(now?.messages.map(m => m.work).filter(Boolean))].map(id => works.find(w => w.id === id)).filter(Boolean).map(w => [w.id, w.title, w.state, w.fail, w.documents, w.messages.map(m => [m.who, m.sent, m.took]), w.messages.at(-1), latest(w), ...(now.messages.some(m => m.open && m.work === w.id) ? [w.status, w.steps, w.todo, w.clocked, w.crew] : [])])])} }
function drawMessages(now, light) {
  // 다른 일을 열었거나 새 말을 따라가는 중이면 새 말로 가고, 위를 읽는 중이면 그대로 두고 "새 답"만 알린다.
  // 읽던 곳에서 다른 일로 갔다가 돌아왔고 그 사이 새 말이 없으면 읽던 자리로 돌아간다.
  const box = talkBox(), seen = `${current}/${now?.messages.length}/${now?.state}`
  const switched = drawnWork !== current, moved = !switched && scroller !== box; drawnWork = current // moved: 일하는 사이 문서가 생겨 구르는 칸이 바뀌었다
  if (switched) { follow = low = true; $('newer').hidden = true } else if (!moved) settle(box)
  const back = switched ? scrolls.get(seen) : undefined, turned = box.dataset.seen !== seen
  box.dataset.seen = seen
  const held = $('messages').contains(document.activeElement) && document.activeElement.dataset.at
  const from = drawnFrom(now), tailOnly = light && from.rest === painted?.rest, same = tailOnly && from.last === painted.last; painted = from
  const items = same ? [] : (now?.messages || []).map((m, n) => {
    if (tailOnly && n < now.messages.length - 1) return null
    const isLatest = m === latest(now)
    const item = el('div', '', {className: `message ${m.who}${m.who === 'app' && m.fail ? ' failed' : ''}${m.via ? ' via' : ''}${isLatest ? ' latest-reply' : ''}`})
    if (looks?.rest && (['agent', 'work'].includes(m.who) || m.who === 'app' && m.fail)) { const face = el('span', '', {ariaHidden: 'true'}); face.className = 'look'; item.append(face) } // 올려 둔 모습이 있으면 답 옆에 둔다. 움직이지 않는 첫 칸만
    if ((m.who !== 'app' || m.fail) && m.who !== 'told') item.append(el('span', m.who === 'teacher' && !m.via ? '선생님' : '아테나', {className: 'by'}))
    if (m.via) item.append(el('span', '메인 대화에서 전한 말', {className: 'quote'}))
    if (m.work) {
      const on = works.find(w => w.id === m.work)
      item.append(el('button', `${m.who === 'told' ? '시킨 일' : m.fail ? '끝내지 못한 일' : kept[m.state] || '끝난 일'}: ${on?.title || ''}`, {type: 'button', className: 'go', onclick: () => choose(m.work)}))
      if (m.who === 'told' && m.open) item.append(stepBox(on))
    }
    if (m.fail) item.append(el('h2', m.fail.head))
    for (const p of m.spot ? [m.spot, ...m.spot.more || []] : []) item.append(el('span', p.text || '(빈칸)', {className: 'quote'}))
    const said = ['agent', 'work'].includes(m.who)
    const job = m.fail?.again && stuck(m, now), cut = m.fail?.kind === 'login' && !job?.fail.joined // 다른 일에서 이미 다시 연결했으면 이 일은 다시 하기만 하면 된다
    const text = job && m.fail.kind === 'login' && !cut ? '다시 연결했습니다. 다시 하기를 누르면 이 일을 이어서 합니다.' : m.text
    if (m.who === 'told' && text.trim()) { // 담당에게 넘긴 글은 접어 둔다. 무엇을 시켰는지는 위의 일 이름이 말한다
      const key = `told/${m.at}`, more = el('details', '', {className: 'did', open: opened.has(key)}); more.append(el('summary', '담당에게 넘긴 글'), el('div', text.trim())); more.ontoggle = () => more.open ? opened.add(key) : opened.delete(key)
      item.append(more)
    } else if (text.trim()) item.append(...(said ? rich(text.trim(), paste) : [el('div', text.trim())]))
    for (const more of m.added || []) item.append(el('div', more), el('span', '일하는 중에 덧붙인 말', {className: 'quote'}))
    if (m.files?.length) item.append(el('span', m.files.join(', '), {className: 'quote'}))
    if (m.sent) {
      const count = counted(m)
      if (m.sensitive) { item.classList.add('warn'); item.append(el('span', '민감한 내용이 들어 있습니다. 보낸 내용을 확인해 주세요.', {className: 'quote'})) }
      if (m.local && !['off', 'ok'].includes(m.local)) { item.classList.add('warn'); item.append(el('span', m.local === 'partial' ? '학교 AI가 글의 일부를 확인하지 못했습니다. 그 부분은 기본 방식으로만 확인했습니다.' : `학교 AI로 확인하지 못해 기본 방식으로만 확인했습니다. ${m.local}.`, {className: 'quote'})) }
      item.append(el('button', count ? `보낸 내용 보기 (가려 보냄 ${count})` : '보낸 내용 보기', {type: 'button', className: 'link', onclick: () => quiet(showSent(current, [].concat(m.sent)))}))
      if (m.answered === false && now.state !== 'working') { item.classList.add('warn'); item.append(el('span', '보냈지만 답을 끝까지 받지 못했습니다. 내용은 이미 AI에 전달됐을 수 있습니다.', {className: 'quote'})) }
    }
    // 메인 대화에 온 결과는 그 일의 답과 뒤에서부터 같은 차례로 짝짓고, 글이 다르면 붙이지 않는다. 선생님 말 바로 다음 답에만 붙인다(되돌리기 안내 같은 것은 AI가 한 일이 아니다).
    const doer = said && (m.work ? works.find(w => w.id === m.work) : now), nth = list => list.filter(o => o.who === (m.work ? 'work' : 'agent') && (!m.work || o.work === m.work))
    const twin = doer && (m.work ? doer.messages.filter(o => o.who === 'agent').at(nth(now.messages).indexOf(m) - nth(now.messages).length) : m), k = twin?.text === m.text ? doer.messages.indexOf(twin) : -1
    const asked = k > 0 && doer.messages.slice(0, k).findLast(o => ['teacher', 'agent'].includes(o.who))
    if (asked?.who === 'teacher' && asked.sent) item.append(didBox(doer.id, [].concat(asked.sent), asked.took))
    const last = m.who === 'work' ? now.messages.findLast(o => o.work === m.work) === m && works.find(w => w.id === m.work)?.messages.at(-1)?.text === m.text : m === latest(now)
    if (m.differ && !last) item.append(differBox(m.differ))
    if (m.numbers?.length && (!last || !now.documents.length)) item.append(numberBox(m.numbers))
    if (m.asks?.length && !last) item.append(...m.asks.map(a => el('span', `정할 것: ${a.ask}`, {className: 'quote'})))
    else if (m.asks?.length && !now.documents.length) item.append(...askBox(m.work || now.id, m.asks))
    for (const d of m.documents || []) {
      const row = el('button', '', {type: 'button', className: 'file', onclick: () => choose(m.work || current, {name: d.name, n: d.version})})
      row.append(el('b', d.name), el('span', `버전 ${d.version} 보기`)); item.append(row)
    }
    // 이어서 맡길 만한 일. 마지막 답에만 보이고, 누르면 보내지 않고 아래 칸에 적어만 둔다. 메인 대화에서는 그 일을 열어 적는다.
    if (m.next?.length && last && (m.work ? works.find(w => w.id === m.work) : now)?.state === 'done') {
      const row = el('div', '', {className: 'next'}); row.append(el('p', '이어서 맡길 수 있습니다. 누르면 아래 칸에 적히니 고쳐서 보내면 됩니다.'), ...m.next.map(text => el('button', text, {type: 'button', onclick: () => { if (m.work) choose(m.work); jot(text) }})))
      item.append(row)
    }
    // 답은 통째로 복사하고, 앞에 한 말은 아래 칸에 다시 적어 고쳐 보낸다. 보내면 그 말부터 뒤가 지워지고 그 자리부터 다시 한다.
    if (said && m.text.trim()) { const button = el('button', '답 복사', {type: 'button', className: 'link', onclick: () => quiet(call('copy', {text}).then(() => { button.textContent = '복사했습니다'; setTimeout(() => button.textContent = '답 복사', 2000) }))}); item.append(button) }
    if (m.who === 'agent') item.append(el('button', '여기서 새 일로 가르기', {type: 'button', className: 'link', title: '이 답까지 나눈 대화와 문서로 새 일을 하나 더 엽니다. 이 일은 그대로 있습니다', onclick: () => quiet(call('fork', {id: now.id, at: m.at}).then(async id => { await reload(); choose(id); $('input').focus() }))}))
    if (m.who === 'teacher' && !m.via && !m.spot) item.append(el('button', '고쳐서 다시 보내기', {type: 'button', className: 'link', title: '아래 칸에 다시 적습니다. 고쳐서 보내면 이 말부터 다시 합니다', onclick: () => { setSpot(null); if (!redo) aside = $('input').value; $('input').value = m.text; redo = m.at; hint(); $('input').focus() }}))
    if (job) item.append(el('button', m.fail.kind === 'login' && !cut ? '다시 하기' : m.fail.again, {type: 'button', className: 'again', disabled: !cut && (m.fail.kind === 'login' ? down(job.fail.ai || 'chatgpt') : lost()), onclick: () => cut ? join(m.fail.ai || 'chatgpt', true) : quiet(call('retry', {id: job.id}))}))
    if (job?.fail.until) item.append(el('p', `${when(job.fail.until)}쯤 사용량이 다시 생기면 저절로 다시 합니다. 그때까지 아테나를 켜 두세요.`), el('button', '저절로 하지 않기', {type: 'button', className: 'link', onclick: () => quiet(call('unwait', {id: job.id}))}))
    if (job) item.append(el('button', '의견 보내기', {type: 'button', className: 'tell', onclick: () => { wanted = 'settings'; enter($('settings')); showPane('trouble') }}))
    return item
  })
  const under = (key, make) => ({key: key + '/' + now?.id, make}) // key에는 그 단추가 쓰는 값이 모두 들어야 한다
  const below = [...(now?.permits || []).map(p => under('permit' + p.id, () => permitBox({...now, permits: [p]})[0])), ...(now?.documents.length ? [] : rulesOf(now).map(rule => under('rule' + JSON.stringify(rule), () => ruleBox([rule])[0]))), ...(now?.state === 'working' && now.steps?.length ? [under('steps' + JSON.stringify([now.status, now.steps, now.todo, now.clocked, now.crew]), () => stepBox(now))] : []),
    ...(now?.state === 'working' && saying.get(now.id) ? [under('live/' + Boolean(looks?.rest), () => live(now))] : []),
    // 대화가 꽤 찼을 때만 한 줄 알린다. 가득 차면 헤르메스가 스스로 앞부분을 줄여 기억하므로 오래된 내용은 흐려질 수 있다.
    ...(now && now.state !== 'working' && now.full >= 0.5 ? [under(`full${now.full}/${now.state}`, () => longBox(now))] : []),
    // 줄 세운 말. 자료와 짚은 자리도 함께 선다. 전하려던 때 자료나 문서가 달라져 못 전한 말은 까닭과 함께 남고, 입력 칸에 다시 놓아 보낸다.
    ...(now?.queued || []).map((item, n) => under('queued' + JSON.stringify([item, n, now.queued[0].held, now.paused, now.state]), () => {
      const {text, files: given = [], spot: at, held} = typeof item === 'string' ? {text: item} : item, row = el('p', '', {className: 'queued'}), spots = at ? 1 + (at.more?.length || 0) : 0
      const out = () => call('unqueue', {id: now.id, n, text})
      const toInput = () => quiet(out().then(taken => {
        if (!taken) return
        drafts.set(now.id, together(writing(now.id), typeof item === 'string' ? {text} : item))
        if (current === now.id) { take(now.id); $('input').focus() }
        draw()
      }))
      row.append(el('small', held ? `전하지 못한 말 · ${held}` : n && now.queued[0].held ? '앞의 말을 다시 보내거나 빼면 전할 말' : now.paused ? n ? '멈춰 둔 말' : '멈춰 둔 말 · 다시 전하기를 누르면 차례로 전합니다' : now.state === 'working' ? '지금 하는 일이 끝나면 전할 말' : '다음 일이 끝나면 전할 말'), text,
        ...(given.length || spots ? [el('span', [...given.map(f => f.split(/[\\/]/).pop()), ...(spots ? [`선택한 곳 ${spots}곳`] : [])].join(', '))] : []),
        // 고치기: 줄에서 빼 입력 칸에 다시 놓는다. 고쳐 보내면 다시 줄 끝에 선다.
        ...(held ? [el('button', '입력 칸에 다시 넣기', {type: 'button', className: 'link', onclick: toInput})] : !spots ? [el('button', '고치기', {type: 'button', className: 'link', onclick: toInput})] : []),
        ...(now.state === 'working' && !held && !given.length && !spots ? [el('button', '지금 전하기', {type: 'button', className: 'link', title: '하는 일을 멈추지 않고 이 말을 전합니다', onclick: event => { const {target} = event; target.disabled = true; quiet(call('steer', {id: now.id, n, text}).finally(() => { target.disabled = false; draw() })) }})] : []),
        el('button', '빼기', {type: 'button', className: 'link', onclick: () => quiet(out())}),
        ...(n === 0 && !held ? [el('button', now.paused ? '다시 전하기' : '잠시 멈추기', {type: 'button', className: 'link', title: now.paused ? '멈춰 둔 말을 차례로 전합니다' : '일이 끝나도 이 말들을 전하지 않고 기다립니다', onclick: () => quiet(call('holdQueue', {id: now.id, on: !now.paused}))})] : []))
      return row
    }))]
  // 꼬리에서 달라지지 않은 것은 자리도 옮기지 않는다. 누르고 있던 단추가 사라지면 누른 것이 없던 일이 된다.
  const list = $('messages'), old = new Map(tail.filter(t => t.node.parentElement === list).map(t => [t.key, t.node])), next = below.map(({key, make}) => ({key, node: old.get(key) || make()}))
  for (const [key, node] of old) if (!next.some(t => t.key === key)) node.remove()
  let cursor = tail.find(t => t.node.parentElement === list)?.node || null
  if (tailOnly && !same) { const last = cursor ? cursor.previousElementSibling : list.lastElementChild; if (last) last.replaceWith(items.at(-1)) }
  else if (!same) { while (list.firstChild && list.firstChild !== cursor) list.firstChild.remove(); for (const node of folded(now, items)) list.insertBefore(node, cursor) }
  for (const {node} of next) if (node === cursor) cursor = cursor.nextElementSibling; else list.insertBefore(node, cursor)
  tail = next
  const writing = tail.find(t => t.key.startsWith('live/')); if (writing) write(writing.node, saying.get(now.id))
  if (held) list.querySelector(`[data-at="${held}"]`)?.focus({preventScroll: true}) // 새로 그려도 고르던 줄에 초점을 남긴다
  if (!$('seek').hidden) { scrollTo_(box, box.scrollTop); return lookFor() }
  if (back !== undefined) { scrollTo_(box, back); follow = low = box.scrollHeight - placed - box.clientHeight < 80 }
  else if (follow && (switched || turned || moved)) aim(box, now)
  else if (low) scrollTo_(box, box.scrollHeight)
  else if (moved) { const node = list.children[atop]; scrollTo_(box, node ? box.scrollTop + node.getBoundingClientRect().top - box.getBoundingClientRect().top - (box.querySelector('header')?.offsetHeight || 0) : 0) } // 읽던 말을 새 칸의 맨 위에 둔다
  else if (scroller === box && box.clientHeight) scrollTo_(box, placed)
  if (!follow && !switched && (turned || writing)) $('newer').hidden = false
}
$('newer').onclick = () => { aim(talkBox(), work()); $('input').focus({preventScroll: true}) }
// 이 대화에서 찾기(Ctrl+F). 찾은 말에 색을 입히고 Enter로 다음 곳, Shift+Enter로 앞 곳에 간다. 접어 둔 지난 일 속이면 펴서 보인다.
let hits = [], hit = 0
function lookFor(step) { // step: 옮길 칸. 없으면 색만 다시 입힌다
  const word = $('seek').hidden ? '' : $('seekword').value.trim().toLowerCase(), [count, prev, next] = $('seek').querySelectorAll('span, button')
  // 대화 다음에 열어 둔 문서를 찾는다. 문서는 다른 시트에 있는 글도 찾고, 그 자리로 갈 때 시트를 바꾼다.
  const paper = !$('page').hidden && $('page').checkVisibility() && $('page').contentDocument?.body
  hits = []
  for (const root of [$('messages'), ...(paper ? [paper] : [])]) {
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), view = root.ownerDocument.defaultView
    for (let node; word && (node = walk.nextNode());) {
      if (root === paper ? node.parentElement.closest('style, script, [data-sheet], .hwpx-engine-page-status') : getComputedStyle(node.parentElement).display === 'none') continue // 접힌 줄에서 감춘 글은 세지 않는다
      const text = node.data.toLowerCase()
      for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + word.length)) { const range = new view.Range(); range.setStart(node, at); range.setEnd(node, at + word.length); hits.push(range) }
    }
  }
  hit = hits.length ? (Math.min(hit, hits.length - 1) + (step || 0) + hits.length) % hits.length : 0
  for (const view of [window, ...(paper ? [paper.ownerDocument.defaultView] : [])]) { // 색은 글이 든 문서마다 따로 입힌다
    const mine = range => range.startContainer.ownerDocument === view.document
    view.CSS.highlights.set('found', new view.Highlight(...hits.filter(mine))); view.CSS.highlights.set('here', new view.Highlight(...hits.slice(hit, hit + 1).filter(mine)))
  }
  count.textContent = !word ? '' : hits.length ? `${hit + 1} / ${hits.length}` : '없습니다'; prev.disabled = next.disabled = hits.length < 2
  const place = step != null && hits[hit]?.startContainer.parentElement
  if (!place) return
  if (place.ownerDocument !== document) return reveal(place)
  for (let fold; (fold = place.closest('details:not([open])'));) { fold.open = true; if (fold.classList.contains('past')) opened.add(fold.firstChild.dataset.at) }
  // 긴 문단에서도 찾은 글자가 보이게, 글자의 자리로 맞춘다.
  const box = $(document.body.classList.contains('result') ? 'talk' : 'messages'), at = hits[hit].getBoundingClientRect(), room = box.getBoundingClientRect()
  if (at.top < room.top + 64 || at.bottom > room.bottom - 16) box.scrollTop += at.top - room.top - box.clientHeight / 2
}
function seekBar(on) {
  if (on && (board || paged)) { board = false; paged = null; draw() } // 오늘 화면에는 찾을 대화가 없으니 메인 대화에서 찾는다
  if (on && document.body.classList.contains('tab-check') && work()) { talkTab.set(work().id, 'chat'); drawTalkTabs(work()) }
  if (on) { leave(); unveil() } // 좁은 창에서 옆자리가 문서 칸에 서 있으면 닫아, 찾는 문서가 보이게 한다
  $('seek').hidden = !on; $('seeker').setAttribute('aria-expanded', on); hit = 0
  if (on) { $('seekword').focus(); $('seekword').select() } else $('input').focus()
  lookFor(on ? 0 : undefined)
}
$('seeker').onclick = () => seekBar($('seek').hidden)
$('seekword').oninput = () => { hit = 0; lookFor(0) }
$('seekword').onkeydown = event => {
  if (event.isComposing || !['Enter', 'Escape'].includes(event.key)) return
  event.preventDefault(); event.stopPropagation()
  if (event.key === 'Enter') lookFor(event.shiftKey ? -1 : 1); else seekBar(false)
}
{ const [prev, next, close] = $('seek').querySelectorAll('button'); prev.onclick = () => lookFor(-1); next.onclick = () => lookFor(1); close.onclick = () => seekBar(false) }
// 바뀐 곳 목록이나 옆자리가 열려 대화 칸이 줄어도 맨 아래를 보고 있었으면 그대로 맨 아래를 보인다.
for (const box of [$('messages'), $('talk')]) {
  box.addEventListener('scroll', () => { if (box === talkBox()) settle(box) })
  new ResizeObserver(() => { if (low && box === scroller && box === talkBox()) scrollTo_(box, box.scrollHeight) }).observe(box)
}
async function showSent(id, all) {
  const items = await Promise.all(all.map(n => call('sent', {id, n}))), body = $('sent').querySelector('div')
  const plain = value => typeof value === 'string' ? value : JSON.stringify(value, null, 1)
  const part = ([name, value]) => [el('h3', name), el('pre', value)]
  const fold = (name, rows, note) => { if (!rows.length) return []; const box = el('details'); box.append(el('summary', name), ...(note ? [el('p', note)] : []), ...rows); return [box] }
  // 이번에 보낸 말(선생님 말, 메인 대화가 전한 말, 짚어 고친 뒤 앱이 이어 시킨 말)만 펴 보인다. 놓아 둔 자료, 앱이 붙인 안내, 도구 기록도 나간 것이라 빼지 않고 접어 둔다. 보낸 말을 따로 적지 않던 때의 기록은 전체 글을 편다.
  body.replaceChildren(...items.flatMap(({text, said, files, used = [], added = [], guide}) => [
    ...part(typeof said === 'string' ? ['이번에 보낸 말', said] : ['AI에게 간 글 전체', text]), ...added.flatMap(more => part(['일하는 중에 덧붙인 말', more])),
    ...fold(`AI가 열 수 있게 놓은 자료 ${files.length}개 (${files.slice(0, 3).map(f => f.name).join(', ')}${files.length > 3 ? ' 등' : ''})`, files.flatMap(f => part([f.name + (f.unread ? ' (그림이나 끼워 넣은 개체는 살피지 못했습니다)' : ''), f.text])), '일하는 데 필요하면 AI가 열어 봅니다. 열어 본 것은 아래 AI가 한 일에 나옵니다.'),
    ...fold(`AI가 한 일 ${used.length}가지`, used.flatMap(u => part([u.label, `${plain(u.args)}\n\n${plain(u.result)}`]))),
    ...(typeof said === 'string' ? fold('AI에게 간 글 전체', part(['', text]).slice(1), typeof guide === 'string' ? '선생님 말씀 뒤에 오늘 날짜처럼 이번에 필요한 것을 아테나가 덧붙입니다.' : '선생님 말씀 뒤의 긴 글은 아테나가 일하는 방법을 적은 안내입니다.') : []),
    ...(guide ? fold('아테나가 일하는 방법', part(['', guide]).slice(1), '대화를 시작할 때 AI에게 한 번만 준 안내입니다. 어느 일에나 같고, 선생님 자료나 학생 정보는 들어 있지 않습니다.') : [])]))
  if (current !== id || document.querySelector('.room[open]')) return // 그새 다른 일이나 화면으로 갔다
  $('sent').dataset.work = id; $('sent').showModal()
}
let naming = false // 지난 일의 이름을 고치는 중. 그동안 목록을 다시 그리지 않는다
// 맨 위에 고정한 일. 이 PC의 화면 설정으로 기억한다(영역 넓이와 같은 자리).
const DIRECT = Symbol('직접 연 대화'), direct = w => !w.timed && !w.messages[0]?.via // 교사가 "새 일"로 직접 열고 프로젝트에 넣지 않은 것
const ACTIVE = Symbol('진행 중'), LOOSE = Symbol('프로젝트 없음')
const PINNED = Symbol('고정') // 프로젝트 이름이 "고정"이어도 섞이지 않는다
const pins = new Set((() => { try { return [].concat(JSON.parse(localStorage.getItem('pins')) || []) } catch { return [] } })())
const pin = id => { pins.has(id) ? pins.delete(id) : (pins.add(id), stash.delete(id), localStorage.setItem('archived', JSON.stringify([...stash]))); localStorage.setItem('pins', JSON.stringify([...pins].filter(id => works.some(w => w.id === id)))); drawWorks() }
// 보관한 일. 지우지 않고 목록 맨 아래 "보관한 일"에 접어 둔다. 찾으면 함께 나온다. 고정과 같은 자리에 기억한다.
const ARCHIVED = Symbol('보관한 일')
const stash = new Set((() => { try { return [].concat(JSON.parse(localStorage.getItem('archived')) || []) } catch { return [] } })())
const archive = id => { stash.has(id) ? stash.delete(id) : (stash.add(id), pins.delete(id), localStorage.setItem('pins', JSON.stringify([...pins]))); localStorage.setItem('archived', JSON.stringify([...stash].filter(id => works.some(w => w.id === id)))); drawWorks() }
const stashed = w => stash.has(w.id) && w.state !== 'working' && w.id !== current // 보는 일이나 하는 중인 일은 제자리에 둔다
// 메뉴 화면이 열려 있으면 왼쪽 목록에서 그 메뉴를 짚는다. 열린 화면을 돌려준다.
const DOORS = {duties: 'term', timed: 'later', timetable: 'clock', calendar: 'year', forms: 'shelf', roster: 'names', memory: 'learned', skillroom: 'skills', settings: 'prefs', pagepick: 'addpage'}
function markMenu() {
  const room = document.querySelector('.room[open]'), door = room && (room.id === 'docs' ? toolsOnly ? 'mine' : 'made' : DOORS[room.id])
  for (const button of [...$('menu').children, $('prefs'), $('addpage')]) button.setAttribute('aria-current', button.id === door)
  return room
}
const redrawRoom = () => { showDocs(true); if ($('pagepick').open) drawPick() } // 만든 문서나 붙이기 화면을 연 사이에 다 만들거나 지운 것도 맞게 보이게
const visit = (...to) => { leave(); choose(...to) } // 왼쪽 목록에서 일을 고르면 메뉴 화면을 닫고 그 일로 간다
const groupOf = w => stashed(w) ? ARCHIVED : pins.has(w.id) ? PINNED : w.project || (direct(w) ? DIRECT : w.state === 'working' ? ACTIVE : LOOSE)
// 이름을 적거나 한 번 확인받는 작은 창. value가 null이면 확인만 받는다. go가 실패하면 까닭(call이 알린다)을 보고 고칠 수 있게 창을 그대로 둔다.
function askProject({title, about = '', value = null, label, go, done}) {
  const box = $('projectbox'), form = box.querySelector('form'), input = form.querySelector('input'), save = form.querySelector('.row button')
  let busy = false
  form.querySelector('h2').textContent = title; form.querySelector('p').textContent = about; form.querySelector('p').hidden = !about
  input.hidden = value == null; input.value = value || ''; save.textContent = label; save.disabled = false
  form.querySelector('.shut').onclick = () => { if (!busy) box.close() }
  box.oncancel = event => { if (busy) event.preventDefault() }
  form.onsubmit = async event => {
    event.preventDefault()
    const name = input.value.trim()
    if (busy) return
    if (value != null && !name) return input.focus()
    busy = save.disabled = true
    let out
    try { out = await go(name) } catch { busy = save.disabled = false; return (input.hidden ? save : input).focus() }
    box.close(); quiet(done(out))
  }
  box.showModal(); if (input.hidden) save.focus(); else { input.focus(); input.select() }
}
const plusOf = name => [...$('works').querySelectorAll('h3 > button')].find(b => b.dataset.project === name)
const seeProject = name => { const plus = plusOf(name); plus?.scrollIntoView({block: 'nearest'}); plus?.focus() }
const newIn = project => {
  leave()
  const send = sends.get(null); if (!send || send.draft.project !== project) fresh++ // 다른 프로젝트로 보내던 말이 끝나도 지금 여는 새 일을 바꾸지 않는다
  choose(null, {project}); $('protect').checked = true; draw(); $('input').focus()
}
// 이름을 바꾸거나 없앤 프로젝트를 쓰던 글과 살피는 말, 펴 둔 목록에도 맞춘다.
function retarget(from, to) {
  if (newProject === from) newProject = to
  for (const d of [...drafts.values(), ...[...sends.values()].map(s => s.draft)]) if (d.project === from) d.project = to
  if (opened.delete(from) && to) opened.add(to)
}
async function moveWork(id, project) {
  const name = await call('moveProject', {id, project})
  await reload(); draw(); redrawRoom()
  return name
}
const tellMoved = name => notice(name ? `"${name}" 프로젝트로 옮겼습니다.` : '프로젝트에서 뺐습니다.')
async function projectMenu(name) {
  const pick = await call('projectMenu', {name}).catch(() => '')
  const refresh = async to => { retarget(name, to); await Promise.all([reload(), call('places').then(now => { places = now || {} })]); draw(); redrawRoom() }
  if (pick === 'new') return newIn(name)
  if (pick === 'place') { places = await call('pickPlace', {project: name}) || {}; return draw() }
  if (pick === 'rename') return askProject({title: '프로젝트 이름 바꾸기', value: name, label: '바꾸기', go: to => call('renameProject', {from: name, to}), done: async to => { await refresh(to); seeProject(to) }})
  if (pick !== 'drop') return
  const n = works.filter(w => w.id !== MAIN && w.project === name).length
  const drop = () => call('dropProject', {name}), done = async () => { await refresh(''); notice(n ? `프로젝트를 없앴습니다. 일 ${n}개는 그대로 있습니다.` : '프로젝트를 없앴습니다.') }
  if (!n) return drop().then(done)
  askProject({title: `"${name}" 프로젝트를 없앨까요?`, about: `안에 있는 일 ${n}개는 지우지 않고 묶음만 풉니다.`, label: '없애기', go: drop, done})
}
$('addproject').onclick = () => askProject({title: '새 프로젝트', value: '', label: '만들기', go: name => call('addProject', {name}), done: async name => { await loadProjects(); $('find').value = ''; drawWorks(); seeProject(name) }})
// 오른쪽 단추 메뉴를 눌러서도 여는 단추
const dots = (name, onclick) => el('button', '⋯', {type: 'button', className: 'dots', title: '이름 바꾸기, 옮기기, 지우기 등', ariaLabel: `${name} 메뉴`, onclick})
// 묶음의 제목. 프로젝트에는 새 일 단추와 오른쪽 단추 메뉴가 붙는다. 키보드로는 + 단추에서 메뉴 키(Shift+F10)로 연다.
function groupHead(name) {
  if (typeof name === 'symbol') return el('h3', name.description)
  const head = el('h3', '', {title: '오른쪽 단추로 이름을 바꾸거나 없앱니다', oncontextmenu: event => { event.preventDefault(); quiet(projectMenu(name)) }}), more = dots(`${name} 프로젝트`, () => quiet(projectMenu(name))), plus = el('button', '+', {type: 'button', title: '이 프로젝트에서 새 일 시작', ariaLabel: `${name} 프로젝트에서 새 일 시작`, onclick: () => newIn(name)})
  plus.dataset.project = name; head.append(el('span', name), plus, more)
  return head
}
function drawWorks() {
  drawPages() // 도구를 만든 일을 지웠거나 보고 있는 도구가 바뀌었을 수 있다
  if (naming) return
  const groups = new Map(), words = $('find').value.toLowerCase().split(/\s+/).filter(Boolean)
  const yearOf = w => { const d = new Date(w.updated); return d.getFullYear() - (d.getMonth() < 2 ? 1 : 0) }, thisYear = yearOf({updated: Date.now()}) // 학년도는 3월에 시작한다
  const has = w => { if (!words.length) return true; const text = [w.title, w.project, `${yearOf(w)}학년도`, ...w.documents.map(d => d.name), ...w.messages.flatMap(m => [m.text, ...(m.files || [])])].join('\n').toLowerCase(); return words.every(word => text.includes(word)) }
  const main = works.find(w => w.id === MAIN)
  const room = markMenu(); if (!room && !board && !paged) missed.delete(place)
  $('main').setAttribute('aria-current', !room && current === MAIN && !board && !paged); $('today').setAttribute('aria-current', !room && board); $('new').setAttribute('aria-current', !room && current == null)
  $('new').replaceChildren('새 일 시작', ...(toCheck(null) && place !== null ? [el('small', toCheck(null))] : missed.has(null) || missed.has('bare') ? [el('small', MISSED)] : []))
  $('main').replaceChildren('메인 대화', ...(toCheck(MAIN) ? [el('small', toCheck(MAIN), {className: 'new'})] : missed.has(MAIN) ? [el('small', MISSED, {className: 'fail'})] : main?.state === 'working' ? [el('small', main.status)] : main && isNew(main) ? [el('small', '새 답', {className: 'new'})] : []))
  const found = works.filter(w => w !== main && has(w))
  const mainHit = words.length > 0 && main && has(main)
  for (const key of [PINNED, DIRECT]) if (found.some(w => groupOf(w) === key)) groups.set(key, [])
  for (const w of found) { const key = groupOf(w); groups.set(key, [...(groups.get(key) || []), w]) }
  for (const name of projects) if (!groups.has(name) && words.every(word => name.toLowerCase().includes(word))) groups.set(name, []) // 여기에 보일 일이 없는 프로젝트
  if (groups.has(ARCHIVED)) { const list = groups.get(ARCHIVED); groups.delete(ARCHIVED); groups.set(ARCHIVED, list) } // 보관한 일은 늘 맨 아래
  const mainRow = mainHit ? [el('h3', '메인 대화'), (() => { const b = el('button', '', {type: 'button', title: when(main.updated), onclick: () => visit(MAIN)}); b.setAttribute('aria-current', !room && current === MAIN && !board && !paged); b.dataset.id = MAIN; b.append(el('b', '메인 대화'), el('span', day(main.updated))); return b })()] : []
  $('works').replaceChildren(...(groups.size || mainHit ? [] : [el('p', words.length ? '찾는 말이 들어간 일이 없습니다.' : '맡기신 일이 프로젝트별로 여기에 쌓입니다.')]), ...mainRow, ...[...groups].flatMap(([name, list]) => {
    // 프로젝트마다 최근 3개만 보인다. 보고 있는 일, 하는 중이거나 끝내지 못한 일은 늘 보인다.
    const all = words.length > 0 || opened.has(name) || name === PINNED, seen = list.filter((w, n) => all || name !== ARCHIVED && (n < 3 || missed.has(w.id) || w.id === current || ['working', 'failed'].includes(w.state))), rest = list.filter(w => !seen.includes(w)), left = rest.reduce((sum, w) => sum + asksOf(w).length, 0)
    const label = typeof name === 'symbol' ? name.description : name
    return [groupHead(name), ...(list.length ? [] : [el('p', works.some(w => w !== main && w.project === name) ? '고정하거나 보관한 일만 있습니다.' : '아직 대화가 없습니다.', {className: 'none'})]), ...seen.flatMap((w, n) => {
      const button = el('button', '', {type: 'button', title: when(w.updated), onclick: () => visit(w.id)}), asks = asksOf(w).length
      button.setAttribute('aria-current', !room && w.id === current); button.dataset.id = w.id
      button.append(el('b', w.title), el('span', day(w.updated)), ...(toCheck(w.id) ? [el('small', toCheck(w.id), {className: 'new'})] : missed.has(w.id) ? [el('small', MISSED, {className: 'fail'})] : kept[w.state] ? [el('small', w.state === 'working' ? w.status : w.state === 'failed' && w.fail?.short || kept[w.state], {className: w.state === 'failed' ? 'fail' : ''})] : asks ? [el('small', `정할 것 ${asks}개`, {className: 'ask-left'})] : isNew(w) ? [el('small', '새 답', {className: 'new'})] : []))
      // 오른쪽 단추: 이름 바꾸기와 지우기. 이름은 그 자리에서 고치고 Enter로 정한다.
      const menu = async () => {
        const pick = await call('workMenu', {id: w.id, pinned: pins.has(w.id), archived: stash.has(w.id)}).catch(() => '')
        if (pick === 'pin') return pin(w.id)
        if (pick === 'archive') return archive(w.id)
        if (pick && typeof pick === 'object' && 'move' in pick) return quiet(moveWork(w.id, pick.move).then(tellMoved)) // ''이면 프로젝트에서 뺀다
        if (pick === 'move:new') return askProject({title: '새 프로젝트로 옮기기', about: `"${w.title}" 일을 새 프로젝트로 옮깁니다.`, value: '', label: '옮기기', go: name => moveWork(w.id, name), done: async name => tellMoved(name)})
        if (pick === 'remove') { button.disabled = true; quiet(call('remove', {ids: [w.id]}).then(gone => gone.length, () => 0).then(async gone => { await reload(); if (current != null && !work()) choose(MAIN); else draw(); redrawRoom(); if (gone) notice('지웠습니다.') })) }
        const live = [...$('works').querySelectorAll('button')].find(b => b.dataset.id === w.id) // 메뉴가 떠 있는 사이 목록을 다시 그렸을 수 있다
        if (pick !== 'rename' || !live) return
        const name = live.querySelector('b'), end = keep => { if (!naming) return; naming = false; name.contentEditable = 'false'; const title = name.textContent.trim(); (keep && title && title !== w.title ? call('rename', {id: w.id, title}) : Promise.resolve()).catch(() => {}).finally(async () => { await reload(); draw() }) }
        naming = true; name.contentEditable = 'plaintext-only'; name.focus(); getSelection().selectAllChildren(name)
        name.onkeydown = e => { e.stopPropagation(); if ((e.key === 'Enter' || e.key === 'Escape') && !e.isComposing) { e.preventDefault(); end(e.key === 'Enter') } }
        name.onkeyup = e => e.preventDefault(); name.onclick = e => e.stopPropagation(); name.onblur = () => end(true)
      }
      button.oncontextmenu = event => { event.preventDefault(); menu() }
      // 지난 학년도의 일은 그 학년도 이름 아래에 둔다. 올해 일만 있으면 아무것도 붙지 않는다.
      return [...(yearOf(w) !== (n ? yearOf(seen[n - 1]) : thisYear) ? [el('small', `${yearOf(w)}학년도`, {className: 'year'})] : []), button, ...(w.id === current && !room ? [dots(w.title, menu)] : []), ...(w.id === current && w.documents.length ? [versionBox(w)] : [])]
    }), ...(rest.length || all && !words.length && (list.length > 3 || name === ARCHIVED) && name !== PINNED ? [el('button', rest.length ? `${name === ARCHIVED ? '펴기' : '그 밖의'} ${rest.length}개${left ? `, 정할 것 ${left}개` : ''}` : name === ARCHIVED ? '접기' : '최근 것만 보기', {type: 'button', className: 'rest', onclick: () => { all ? opened.delete(name) : opened.add(name); drawWorks(); [...$('works').querySelectorAll('.rest')].find(b => b.title === label)?.focus() }, title: label})] : [])]
  }))
  if (words.length) $('works').append(...foundElse(words))
}
// Ctrl+K로 찾을 때 일 말고도 만든 문서, 메뉴, 설정 자리가 함께 나온다. 누르면 그 자리로 간다.
function foundElse(words) {
  const hit = text => words.every(word => text.toLowerCase().includes(word))
  const row = (title, about, go) => { const button = el('button', '', {type: 'button', onclick: go}); button.append(el('b', title), el('span', about)); return button }
  const docs = works.flatMap(w => w.documents.map(d => ({w, d}))).filter(({d}) => hit(d.name)).slice(0, 8)
    .map(({w, d}) => row(isTool(d.name) ? d.name.replace(/\.html$/i, '') : d.name, nameIn(w), () => visit(w.id, {name: d.name})))
  const menus = [...$('menu').querySelectorAll(':scope > button')].filter(b => !b.hidden && hit(`${b.textContent}\n${b.title}`)).map(b => row(b.textContent, '메뉴', () => b.click()))
  const panes = [...document.querySelectorAll('#settings .panes > section')].filter(p => (p.id !== 'beta' || testing) && hit([p.querySelector('h2')?.textContent, ...[...p.querySelectorAll('h3, p')].slice(0, 3).map(x => x.textContent)].join('\n')))
    .map(p => row(p.querySelector('h2').textContent, '설정', () => { if (!$('settings').open) $('prefs').click(); showPane(p.id) }))
  return [[docs, '만든 문서'], [[...menus, ...panes], '메뉴와 설정']].flatMap(([list, head]) => list.length ? [el('h3', head), ...list] : [])
}
// 보고 있는 일의 문서와 판. 문서를 누르면 그 문서의 판이 펴지고, 판을 누르면 그 판을 본다. 되돌리기는 앞 판의 내용으로 새 판을 만든다.
function versionBox(w) {
  const box = el('div', '', {className: 'versions'}), busy = w.state === 'working'
  for (const d of w.documents) {
    const last = d.versions.at(-1).n, on = d.name === doc, row = el('div')
    const name = el('button', d.name, {type: 'button', title: d.name, onclick: () => visit(w.id, {name: d.name})}); name.setAttribute('aria-expanded', on)
    row.append(name, ...(d.versions.length > 1 ? [el('button', '되돌리기', {type: 'button', className: 'link', disabled: busy, title: `버전 ${d.versions.at(-2)?.n}의 내용으로 되돌립니다`, onclick: () => quiet(call('restore', {id: w.id, name: d.name, version: d.versions.at(-2).n}).then(() => choose(w.id, {name: d.name})))})] : []))
    box.append(row)
    if (on && d.versions.length + (d.pending ? 1 : 0) > 1) box.appendChild(el('ol')).append(...[...(d.pending ? [d.pending] : []), ...d.versions.toReversed()].map(v => { // 적용을 기다리는 판은 맨 위에 따로 보인다
      const item = el('li'), seen = v.n === (version ?? d.pending?.n ?? last), pick = el('button', '', {type: 'button', onclick: () => visit(w.id, {name: d.name, n: v.n === (d.pending?.n ?? last) ? null : v.n})})
      pick.setAttribute('aria-current', seen); pick.append(el('b', `버전 ${v.n}${v === d.pending ? ' (적용 전)' : v.n === last ? ' (최신)' : ''}`), el('span', when(v.at)), ...(v.note ? [el('small', v.note)] : [])); item.append(pick)
      if (seen && v.n !== last && v !== d.pending) item.append(el('button', '이 버전으로 되돌리기', {type: 'button', className: 'link', disabled: busy, onclick: () => quiet(call('restore', {id: w.id, name: d.name, version: v.n}).then(() => choose(w.id, {name: d.name})))}))
      return item
    }))
  }
  return box
}
// 보고 있는 일과 그 프로젝트의 일을 지운다. 묻는 창은 앱이 띄운다.
function drawDrop() {
  const now = work(), [one, all] = $('drop').children, mates = now && now.id !== MAIN ? works.filter(w => w.id !== MAIN && (w.project || '') === (now.project || '')) : []
  $('drop').hidden = !mates.length
  if (!mates.length) return
  const drop = ids => { one.disabled = all.disabled = true; quiet(call('remove', {ids}).then(async gone => { if (!gone.length) return draw(); await reload(); choose(MAIN); notice(gone.length > 1 ? `일 ${gone.length}개를 지웠습니다.` : '지웠습니다.') }, async () => { await reload(); if (!work()) choose(MAIN); else draw() })) }
  one.textContent = '이 일 지우기'; one.disabled = now.state === 'working'; one.onclick = () => drop([now.id])
  all.hidden = mates.length < 2 || !now.project; all.textContent = `"${now.project}"의 일 ${mates.length}개 모두 지우기`; all.disabled = mates.some(w => w.state === 'working'); all.onclick = () => drop(mates.map(w => w.id))
}
$('tabs').onwheel = event => { const tabs = $('tabs'); if (event.deltaX || event.ctrlKey || tabs.scrollWidth <= tabs.clientWidth) return; event.preventDefault(); tabs.scrollLeft += event.deltaY } // 탭이 넘치면 휠로 옆으로 민다
const HOLD = $('hold').querySelector('span').textContent
// 기안문 탭. 파일이 아니라서 파일에 쓰는 단추는 모두 감춘다.
function drawDraft({title, body}) {
  const key = current + '/' + DRAFT, box = $('draftbox')
  if (shown !== key) {
    shown = key; loading++; dropMedia(); rostered = ''; went = pair = null
    closeTool(); single(); if (spot) setSpot(null)
    $('page').hidden = true; $('page').removeAttribute('srcdoc'); delete $('page').dataset.at // 감춘 문서에서 숫자의 자리를 찾지 않게 비운다
    if (setuk) { setuk = null; drawSummary(work()) }
  }
  for (const id of ['empty', 'changes', 'hold', 'open', 'saveas', 'savebundle', 'where', 'copyto', 'versions', 'restore', 'versus', 'size']) $(id).hidden = true
  drawFill(); box.hidden = false
  const now = JSON.stringify([current, title, body]); if (box.dataset.key === now) return // 그대로면 누르던 단추와 읽던 자리를 남긴다
  box.dataset.key = now
  const copy = (label, text) => { const button = el('button', label, {type: 'button', onclick: () => quiet(call('copy', {text}).then(() => { button.textContent = '복사했습니다'; setTimeout(() => button.textContent = label, 2000) }))}); return button }
  const part = (head, text) => { const section = el('section'); section.append(el('h2', head), el('pre', text), copy(`${head} 복사`, text)); return section }
  box.replaceChildren(el('p', '에듀파인에 복사해 붙일 글입니다. 파일로는 만들지 않습니다.'), ...(title ? [part('제목', title)] : []), part('본문', body), ...(title ? [copy('제목·본문 함께 복사', `${title}\n\n${body}`)] : []))
  box.scrollTop = 0
}
function drawDocument(now) {
  if (paged) return // 페이지를 보는 동안 도구 자리는 페이지 것이다
  const docs = now?.documents || [], draft = papered(now) ? draftOf(now) : null, drafting = Boolean(draft && (doc === DRAFT || !docs.length)) // 기안문만 있으면 고르지 않아도 그것을 보인다
  if (!(drafting && doc === DRAFT) && !docs.some(d => d.name === doc)) { doc = (docs.find(d => /\.hwpx$/i.test(d.name)) || docs[0])?.name || null; version = null }
  const chosen = docs.find(d => d.name === doc)
  $('waiting').hidden = !now?.waiting?.length
  if (docs.length || draft) drawTabs(docs, draft, drafting)
  if (drafting) return drawDraft(draft)
  $('draftbox').hidden = true
  if (!chosen) { shown = ''; loading++; dropMedia(); $('changes').hidden = true; closeTool(); return }
  if (version != null && version !== chosen.pending?.n && !chosen.versions.some(v => v.n === version)) version = null // 버렸거나 없어진 판을 보고 있었으면 지금 것으로 돌아간다
  const held = chosen.pending || null, last = chosen.versions.at(-1).n, n = version ?? held?.n ?? last // held: 편집 전 확인하기로 적용을 기다리는 판. 판 목록에는 없다
  $('versions').hidden = chosen.versions.length + (held ? 1 : 0) < 2; $('versions').textContent = n === held?.n ? `버전 ${n} (적용 전)` : n === last ? `버전 ${last}` : `버전 ${n} 보는 중 (최신은 버전 ${last})`
  const locked = (held?.reason === 'locked' || (!held?.reason && held?.locked)) && (/\.hwpx?$/i.test(doc) ? '한글에서 파일을 닫은 뒤 적용해 주세요' : '열어 둔 프로그램에서 파일을 닫은 뒤 적용해 주세요') // 파일이 열려 있어 넣지 못한 판. 닫고 적용만 누르면 된다
  const blocked = held?.reason && held.reason !== 'locked' && (held.why || '저장 위치나 여유 공간을 확인한 뒤 적용을 눌러 주세요.') // 공간 부족처럼 다른 까닭으로 넣지 못한 판
  $('hold').querySelector('span').textContent = locked ? `${locked}. 고친 내용은 보관해 두었으니 다시 시키지 않으셔도 됩니다.` : blocked || HOLD; $('accept').title = locked || blocked || ''
  $('hold').hidden = n !== held?.n; $('accept').disabled = $('reject').disabled = $('acceptall').disabled = now.state === 'working' || accepting
  { const count = docs.filter(d => d.pending).length; $('acceptall').hidden = count < 2; $('acceptall').textContent = `문서 ${count}개 모두 적용` }
  if (spot && spot.version !== last) setSpot(null)
  $('restore').hidden = n === last || n === held?.n
  $('restore').disabled = now.state === 'working'
  if (n !== last) $('checked').hidden = true // 검산은 적용된 최신 판을 본 것이다
  { const folder = now.project && places[now.project]; $('copyto').hidden = n !== last || isTool(doc) || !now.project; $('copyto').textContent = folder ? `사본 폴더: ${folder.split(/[\\/]/).filter(Boolean).at(-1)}` : '사본 폴더 정하기'; $('copyto').title = folder ? `${folder}\n"${now.project}"의 문서가 적용될 때마다 이 폴더에 사본을 함께 둡니다` : `"${now.project}"의 문서가 적용될 때마다 사본을 함께 둘 폴더를 고릅니다` }
  $('open').hidden = $('saveas').hidden = $('where').hidden = n !== last || isTool(doc) // 도구는 앱 안에서만 띄운다
  $('savebundle').hidden = n !== last || isTool(doc) || docs.filter(d => !isTool(d.name)).length < 2
  $('size').hidden = isTool(doc) || isMedia(doc)
  $('open').textContent = /\.hwpx$/i.test(doc) ? '한글에서 열기' : '열기'
  // 도구는 연결한 엑셀이 새 판이 되어도 다시 띄워 새 값을 읽게 한다
  const key = [current, doc, n, ...(isTool(doc) ? docs.map(d => d.name + d.versions.at(-1).n) : [])].join('/')
  if (shown !== key) { shown = key; if (spot?.document !== doc) setSpot(null); load(current, doc, n) }
  drawFill()
}
// 문서 탭. 답에 기안문이 있으면 맨 끝에 붙인다. 긴 이름은 가운데를 줄인다. 서로 다른 끝말과 확장자는 늘 남는다.
function drawTabs(docs, draft, drafting) {
  const seen = drafting ? DRAFT : doc
  $('tabs').style.setProperty('--count', docs.length + (draft ? 1 : 0))
  $('tabs').replaceChildren(...docs.map(d => {
    const tail = d.name.match(/\S{1,10}$/u)?.[0] || '', tab = el('button', '', {type: 'button', role: 'tab', title: d.name, onclick: () => choose(current, {name: d.name})})
    tab.append(el('span', d.name.slice(0, d.name.length - tail.length)), isTool(d.name) ? tail.replace(/\.html$/i, '') : tail)
    tab.setAttribute('aria-label', d.name)
    tab.setAttribute('aria-selected', d.name === seen)
    return tab
  }), ...(draft ? [el('button', '기안문', {type: 'button', role: 'tab', title: '에듀파인에 붙일 제목과 본문', ariaSelected: String(drafting), onclick: () => choose(current, {name: DRAFT})})] : []))
  if ($('tabs').dataset.at !== current + '/' + seen) { $('tabs').dataset.at = current + '/' + seen; $('tabs').querySelector('[aria-selected=true]')?.scrollIntoView({block: 'nearest', inline: 'nearest'}) } // 고른 문서가 바뀌었을 때만 보이는 자리로 민다
}
// 명단 자리([명단:이름])가 있는 문서를 넣어 둔 학생 명단으로 채운다. rostered: 그런 자리가 있는 것으로 확인한 문서와 버전
// 채울 수 있는 것만 본다(roster.py와 같게). 한글과 엑셀 문서의 이름, 성명, 학번, 번호 자리이고 엑셀 수식 속 자리는 뺀다.
const fillable = (name, spots) => /\.(hwpx|xlsx)$/i.test(name) && Object.values(spots || {}).some(text => /\[명단:(?:이름|성명|학번|번호)\]/.test(text) && !(xlsx(name) && String(text).startsWith('=')))
let rostered = ''
function drawFill() {
  const now = work(), file = now?.documents.find(d => d.name === doc), on = Boolean(rostered && file && !file.pending && now.state !== 'working' && !isTool(doc) && rostered === [current, doc, file.versions.at(-1).n].join('/'))
  $('fillroster').hidden = !on; if (!on) $('rosterpick').hidden = true
}
$('fillroster').onclick = () => { const id = current, name = doc; quiet(call('roster').then(({lists}) => {
  if (current !== id || doc !== name) return // 그새 다른 문서로 갔다
  if (!lists?.length) return notice('목록의 학생 명단에서 명단을 먼저 넣어 주세요.')
  const box = $('rosterpick')
  const fill = list => {
    box.hidden = true; $('fillroster').disabled = true
    quiet(call('fillRoster', {id, name, listId: list.id}).then(({filled}) => { if (current === id && doc === name) { version = null; shown = '' } draw(); notice(`학생 ${filled}명으로 채웠습니다.`) }).finally(() => { $('fillroster').disabled = false }))
  }
  if (lists.length === 1) return fill(lists[0])
  // 명단이 여럿이면 다른 반으로 채우지 않게 고르게 한다
  box.replaceChildren('어느 명단으로 채울까요?', ...lists.map(list => el('button', `${list.name} (${list.people?.length || 0}명)`, {type: 'button', onclick: () => fill(list)})), el('button', '취소', {type: 'button', onclick: () => { box.hidden = true; $('fillroster').focus() }}))
  box.hidden = $('fillroster').hidden; box.querySelector('button').focus()
})) }
// 줄을 누르면 그 줄, 칸의 빈 곳을 누르면 그 칸에서 가장 가까운 줄, 빈칸이면 그 칸을 고른다.
function spotAt(event) {
  const target = event.target.closest('[data-spot], [data-cell-spot]')
  if (!target || target.dataset.spot) return target?.dataset.spot
  const gap = line => { const box = line.getBoundingClientRect(); return Math.max(box.top - event.clientY, event.clientY - box.bottom, 0) }
  const lines = [...target.querySelectorAll('[data-spot]')].sort((a, b) => gap(a) - gap(b))
  return lines[0]?.dataset.spot || target.dataset.cellSpot
}
// 엑셀의 시트를 바꿔 본다.
function flip(frame, number) {
  const inside = frame.contentDocument
  for (const page of inside.querySelectorAll('[data-page]')) page.hidden = page.dataset.page !== number
  for (const tab of inside.querySelectorAll('[data-sheet]')) tab.setAttribute('aria-current', tab.dataset.sheet === number)
  zoom(frame)
}
// 종이 폭을 창에 맞춘다.
function zoom(frame = $('page')) {
  const inside = frame.contentDocument, paper = inside?.querySelector('.hwpx-preview-page, .paper:not([hidden])')
  if (!paper) return
  lead = null // 배율을 바꾸며 자리를 되돌린 것은 손으로 굴린 것이 아니다. 나란히 볼 때 두 쪽이 저마다 보던 곳에 남는다
  const sheet = paper.dataset.page // 엑셀은 글자가 작아지지 않게 조금만 줄이고 나머지는 옆으로 밀어 본다
  inside.body.style.padding = '12px'
  measured(inside, () => {
    const room = inside.documentElement.clientWidth - 28, wide = paper.offsetWidth
    return Math.min(sheet ? 1 : 1.25, Math.max(sheet ? 0.8 : 0.3, room / wide)) * (frame === $('page') || frame === $('before') ? grown : 1)
  })
}
// 창에 맞춘 크기에서 손으로 더 키우거나 줄인다. 문서를 바꿔도 그대로 두고, "맞춤"을 누르면 돌아간다.
let grown = 1
function grow(step) {
  grown = step ? Math.min(3, Math.max(0.5, Math.round(grown * (step > 0 ? 1.2 : 1 / 1.2) * 100) / 100)) : 1
  const [less, fitted, more] = $('size').children
  fitted.textContent = grown === 1 ? '맞춤' : `${Math.round(grown * 100)}%`; less.disabled = grown <= 0.5; more.disabled = grown >= 3
  zoom(); if (!$('before').hidden) zoom($('before'))
}
{ const [less, fitted, more] = $('size').children; less.onclick = () => grow(-1); fitted.onclick = () => grow(0); more.onclick = () => grow(1) }
const fitting = new ResizeObserver(list => list.forEach(({target}) => zoom(target)))
fitting.observe($('page')); fitting.observe($('before')); fitting.observe($('forms').querySelector('iframe'))

// 긴 문단은 달라진 곳 둘레만 보인다.
function around(a, b, room = 8) {
  let start = 0, end = 0
  while (start < Math.min(a.length, b.length) && a[start] === b[start]) start++
  while (end < Math.min(a.length, b.length) - start && a.at(-1 - end) === b.at(-1 - end)) end++
  const from = Math.max(0, start - room)
  return [a, b].map(t => { const to = Math.min(t.length, t.length - end + room); return t && (from ? '…' : '') + t.slice(from, Math.min(to, from + 48)) + (to < t.length || to > from + 48 ? '…' : '') })
}
// 화면 도구. 코드는 따로 둔 창(tool.cjs)에서 돌고, 여기서는 그 창이 놓일 자리만 알린다. 다른 화면이나 창이 위에 뜨면 감춘다.
const isTool = name => /\.html$/i.test(name), isMedia = name => /\.(mp4|webm|gif|png|jpe?g|webp|mp3|wav|m4a|pdf|zip)$/i.test(name) // 코드로 만든 동영상, 그림, 소리와 묶음. 글로 읽지 않는다
let tooled = null, seated = ''
function seatTool() {
  if (!tooled) return
  const box = $('toolseat'), r = box.getBoundingClientRect()
  // 도구 창은 앱 화면 위에 덮여 뜬다. 자리의 네 귀와 가운데에 다른 것(펼친 목록, 다른 화면)이 올라와 있으면 감춘다
  const clear = () => [[.5, .5], [.02, .02], [.98, .02], [.02, .98], [.98, .98]].every(([x, y]) => box.contains(document.elementFromPoint(r.x + r.width * x, r.y + r.height * y)))
  const on = !$('toolbox').hidden && box.offsetParent && !shownDialog() && r.width > 0 && clear()
  const rect = on ? {x: r.x, y: r.y, width: r.width, height: r.height} : null, key = JSON.stringify(rect)
  if (key !== seated) { seated = key; quiet(agent.do('toolSeat', {rect})) }
}
function closeTool() { $('toolbox').hidden = true; if (!tooled) return; tooled = null; seated = ''; quiet(agent.do('toolClose')) }
// ask: 일의 도구는 {id, name, version}, 내 페이지는 {page}. label은 머리 줄에 앱이 적는 이름이다.
async function openTool(ask, label) {
  $('toolbox').querySelector('span').textContent = label
  $('toolwork').hidden = !(ask.page && ask.work) // 페이지로 띄운 도구도 만든 일이 남아 있으면 그 일에서 말로 고친다
  $('empty').hidden = true; $('toolbox').hidden = false; $('toolwarn').hidden = true
  tooled = {...ask, label}; seated = ''
  const mine = tooled
  try { await agent.do('toolOpen', ask.page ? {page: ask.page} : {id: ask.id, name: ask.name, version: ask.version}); seatTool() } catch (error) {
    if (tooled !== mine) return
    closeTool(); shown = ''; tooled = mine // 다시 띄우기를 누르면 다시 해 본다
    if (paged) { $('toolbox').hidden = false; $('toolwarn').textContent = error.message; $('toolwarn').hidden = false } else { $('empty').hidden = false; $('empty').textContent = error.message } // shown을 비워 같은 도구를 다시 누르면 다시 해 본다
  }
}
$('toolagain').onclick = () => { if (paged) return openPage(paged); if (tooled) { const {label, ...ask} = tooled; openTool(ask, label).catch(() => {}) } } // 페이지는 처음 띄우듯 다시(만든 일이 그새 없어졌을 수 있다)
$('toolwork').onclick = () => { const page = paged; if (page?.kind === 'tool') { leave(); choose(page.key.work, {name: page.key.name}) } }
{ let waiting = 0; const soon = () => { cancelAnimationFrame(waiting); waiting = requestAnimationFrame(seatTool) }
  new ResizeObserver(soon).observe($('toolseat')); addEventListener('resize', soon)
  new MutationObserver(soon).observe(document.body, {subtree: true, attributes: true, attributeFilter: ['open', 'hidden', 'class', 'style']}) }
quiet(agent.do('toolClose')) // 화면만 다시 띄웠을 때 앞에 떠 있던 도구를 걷는다
// 숫자의 근거 목록의 번호를 문서 속 그 값에 붙인다. 글과 자리는 그대로 두고 값만 감싸 번호를 위에 얹는다. 더 긴 수의 일부(1,406,000원 속 406,000원)에는 붙이지 않는다.
function numberIn(inside, list) {
  list.forEach((n, k) => {
    const value = exactly(n.after), walk = inside.createTreeWalker(inside.body, NodeFilter.SHOW_TEXT), found = []
    for (let node; found.length < 8 && (node = walk.nextNode());) if (node.parentElement.closest('[data-spot], [data-cell-spot]') && !node.parentElement.closest('.no') && value.test(node.data)) found.push(node)
    for (const node of found) { const at = node.data.search(value), range = inside.createRange(); range.setStart(node, at); range.setEnd(node, at + n.after.length); const wrap = inside.createElement('span'); wrap.className = 'no'; wrap.dataset.no = k + 1; range.surroundContents(wrap) }
  })
}
// 미리보기 틀을 꾸민다: 바뀐 곳 색, 창에 맞추기, Ctrl+휠, 단축키, 두 판 함께 굴리기. pick: 눌러 짚을 수 있는 쪽인지.
const stays = new Set() // 그대로 두기로 한 바뀐 곳. 앱을 켜 둔 동안만 기억한다
let opened_ = '' // 미리보기에 펴고 있는 문서
const STEP = 100; let spread = {at: '', n: STEP} // 바뀐 곳 목록을 문서마다 몇 군데까지 폈는지. 하나를 되돌려 새 판이 되어도 편 만큼 다시 편다
let versus = false, lead = null, pair = null, went = null // versus: 앞 판과 나란히 보는지, lead: 지금 손으로 굴리는 쪽, pair: 지금 편 문서에서 견줄 것, went: 목록에서 마지막에 누른 바뀐 곳
function dress(frame, pick) {
  const inside = frame.contentDocument
  inside.head.append(Object.assign(inside.createElement('style'), {textContent: `
    * { scrollbar-width: thin; scrollbar-color: #838b88 transparent; } body { background: transparent !important; }
    ${pick ? '[data-spot], [data-cell-spot] { cursor: pointer; pointer-events: auto; } [data-cell-spot]:hover { box-shadow: inset 0 0 0 1px rgba(28,27,25,.45); }' : ''}
    .no { position: relative; text-decoration: underline 2px #1c1b19; text-underline-offset: 3px; } .no::after { content: attr(data-no); position: absolute; left: 100%; top: -.5em; margin-left: -.15em; font: 700 .72em/1 sans-serif; color: #1c1b19; text-decoration: none; }
    .changed { background: rgba(184,123,26,.2) !important; } .picked { background: rgba(28,27,25,.16) !important; }
    [data-pick] { position: relative; } [data-pick]::before { content: attr(data-pick); position: absolute; left: -9px; top: -9px; z-index: 1; width: 18px; height: 18px; border-radius: 50%; background: #1c1b19; color: #fff; font: 700 11px/18px sans-serif; text-align: center; text-indent: 0; text-decoration: none; } td[data-pick]::before { left: 0; top: 0; border-radius: 0 0 9px 0; } .over { background: rgba(28,27,25,.08); }
    .gone { background: rgba(181,52,42,.14) !important; }
    ::highlight(found) { background-color: #f3dcae; } ::highlight(here) { background-color: #1c1b19; color: #fff; }`}))
  fit(inside); zoom(frame); paging(inside)
  // Ctrl을 누른 채 휠을 굴리면 키우고 줄인다. 문서 안에서 누른 단축키도 앱이 받는다.
  inside.addEventListener('wheel', event => { lead = frame; if (event.ctrlKey) { event.preventDefault(); grow(-event.deltaY) } }, {passive: false})
  inside.addEventListener('keydown', event => { if (/^(Arrow|Page|Home|End| $)/.test(event.key)) lead = frame; hotkey(event); escape(event) })
  inside.addEventListener('pointerdown', () => { lead = frame })
  // 나란히 볼 때는 손으로 굴리는 쪽을 따라 다른 쪽도 같은 비율만큼 굴린다.
  inside.addEventListener('scroll', () => {
    const other = frame === $('page') ? $('before') : $('page'), mine = inside.scrollingElement, yours = !other.hidden && other.contentDocument?.scrollingElement
    if (lead === frame && yours) yours.scrollTop = mine.scrollTop / Math.max(1, mine.scrollHeight - mine.clientHeight) * (yours.scrollHeight - yours.clientHeight)
  })
  return inside
}
// 앞 판을 왼쪽에 펴고 바뀌기 전의 자리를 칠한다.
async function beside({id, name, prior, n, changes, turn}) {
  const old = await agent.do('view', {id, name, version: prior}).catch(() => null)
  if (turn !== loading || !versus) return
  if (!old?.html) { versus = false; $('versus').setAttribute('aria-pressed', false); return notice('이전 버전을 열지 못했습니다.', true) }
  const frame = $('before')
  frame.onload = () => {
    if (turn !== loading) return
    const inside = dress(frame)
    inside.addEventListener('click', event => { event.preventDefault(); const tab = event.target.closest('[data-sheet]'); if (tab) flip(frame, tab.dataset.sheet) })
    for (const c of changes) { const key = c.was === undefined ? c.spot : c.was; if (key) mark(key, 'gone', frame, c.line == null ? null : c.before) }
    const key = went && (went.was === undefined ? went.spot : went.was), first = key && mark(key, 'gone', frame, went.line == null ? null : went.before)[0] || inside.querySelector('.gone'), page = first?.closest('[data-page]') // 기다리는 사이 목록에서 누른 곳이 있으면 거기로 간다
    if (page?.hidden) flip(frame, page.dataset.page)
    // 폭이 반으로 줄며 크기가 다시 맞춰진 뒤에 두 쪽을 같은 바뀐 곳으로 데려간다
    setTimeout(() => { if (turn !== loading) return; lead = null; first?.scrollIntoView({block: 'center'}); const mine = went?.spot ? mark(went.spot, 'changed', $('page'), went.line == null ? null : went.after)[0] : $('page').contentDocument?.querySelector('.changed'); mine?.scrollIntoView({block: 'center'}) }, 150)
  }
  frame.srcdoc = old.html; frame.hidden = false
  $('sides').replaceChildren(el('span', `이전 버전 ${prior}`), el('span', `이 버전 ${n}`)); $('sides').hidden = false
  document.body.classList.add('versus')
}
// 오른쪽 문서와 짚은 자리는 그대로 두고 앞 판만 펴거나 접는다. 견줄 때는 목록을 접어 문서를 넓게 본다.
function single() { $('before').hidden = $('sides').hidden = true; $('before').removeAttribute('srcdoc'); document.body.classList.remove('versus'); lead = null }
for (const [button, command] of [[$('accept'), 'accept'], [$('reject'), 'reject']]) button.onclick = () => quiet(call(command, {id: current, name: doc}).then(() => { version = null; shown = ''; draw() }, error => notice(error.message, true)))
// 적용을 기다리는 문서를 한꺼번에 적용한다. 넣지 못한 것은 그대로 기다리고 까닭을 알린다.
let accepting = false
const sum = done => Array.isArray(done) ? done.length : done || 0 // 이름 목록으로 와도 개수로 와도 센다
$('acceptall').onclick = () => {
  const id = current; accepting = true; draw()
  quiet(call('acceptAll', {id}).then(({applied, failed}) => {
    if (current === id) { version = null; shown = '' }
    failed.length ? notice(`${sum(applied) ? `문서 ${sum(applied)}개를 적용했습니다. ` : ''}적용하지 못한 문서 ${failed.length}개: ${failed.map(f => `${f.name} (${f.error})`).join(', ')}`, true) : notice(`문서 ${sum(applied)}개를 모두 적용했습니다.`)
  }).finally(() => { accepting = false; draw() }))
}
$('savebundle').onclick = () => {
  $('savebundle').disabled = true
  quiet(call('saveBundle', {id: current}).then(out => {
    if (!out) return // 폴더를 고르지 않았다
    const {saved, skipped, folder} = out
    notice(`${sum(saved) ? `문서 ${sum(saved)}개를 저장했습니다. ${folder}` : '저장한 문서가 없습니다.'}${skipped.length ? ` · 저장하지 못한 문서 ${skipped.length}개: ${skipped.map(s => `${s.name} (${s.reason})`).join(', ')}` : ''}`, skipped.length > 0 || undefined)
  }).finally(() => { $('savebundle').disabled = false }))
}
// 이번 일에 함께 볼 학교 양식과 공통 자료. 기본은 모두 보고, 여기서 뺀 것은 이 일에만 놓지 않는다. 새 일은 보낼 때 함께 전한다.
let shelf = []
const skipped = () => work() ? work().skip || [] : skipNew
async function drawShelf(fresh) {
  if (fresh) shelf = (await call('forms').catch(() => [])).filter(f => !f.kit).map(f => ({key: f.shared ? `공통/${f.name}` : f.name, name: f.name, shared: Boolean(f.shared)}))
  const now = work(), off = skipped().filter(k => shelf.some(f => f.key === k)), used = shelf.length - off.length, busy = now?.state === 'working' || sending()
  $('shelfpick').hidden = !shelf.length || Boolean(joining); $('shelfpick').textContent = `양식·자료 ${used}개 함께 봄`; $('shelfpick').title = '이번 일에 함께 볼 학교 양식과 공통 자료를 고릅니다'
  if ($('shelfpick').hidden) $('shelfmenu').hidden = true
  $('shelfpick').setAttribute('aria-expanded', !$('shelfmenu').hidden)
  if ($('shelfmenu').hidden) return
  const row = f => { const box = el('input', '', {type: 'checkbox', checked: !off.includes(f.key), disabled: busy, onchange: () => { const next = box.checked ? skipped().filter(k => k !== f.key) : [...skipped(), f.key]; if (work()) quiet(call('skipForms', {id: work().id, skip: next}).then(async () => { works = await call('list'); drawShelf() }, error => { notice(error.message, true); drawShelf() })); else { skipNew = next; saveDrafts(); drawShelf() } }}), label = el('label'); label.append(box, f.name); return label }
  const part = (title, list) => list.length ? [el('h3', title), ...list.map(row)] : []
  $('shelfmenu').replaceChildren(...part('학교 양식', shelf.filter(f => !f.shared)), ...part('공통 자료', shelf.filter(f => f.shared)), el('p', busy ? '지금 하는 일이 끝나면 바꿀 수 있습니다.' : '이 일에만 해당합니다. 양식을 넣거나 빼려면 목록의 학교 양식에서 하면 됩니다.'))
}
$('shelfpick').onclick = () => { $('shelfmenu').hidden = !$('shelfmenu').hidden; quiet(drawShelf(true)) }
document.addEventListener('pointerdown', event => {
  if (!$('shelfmenu').hidden && !event.target.closest('.start')) { $('shelfmenu').hidden = true; drawShelf() }
  if (!$('rosterpick').hidden && !event.target.closest('#rosterpick, #fillroster')) $('rosterpick').hidden = true
})
quiet(drawShelf(true))
// 프로젝트마다 고른 사본 폴더
let places = {}
quiet(call('places').then(now => { places = now || {}; draw() }))
$('copyto').onclick = () => { const project = work()?.project; if (project) quiet(call('pickPlace', {project}).then(now => { places = now || {}; draw() }, error => notice(error.message, true))) }
// 편집 전 확인하기. 설정과 입력칸의 단추가 같은 값을 쓴다.
const drawAsk = on => $('ask').setAttribute('aria-pressed', on === true)
$('ask').onclick = () => quiet(call('setPrefs', {confirm: $('ask').getAttribute('aria-pressed') !== 'true'}).then(now => { drawAsk(now.confirm); const box = document.querySelector('[data-pref=confirm]'); if (box) box.checked = now.confirm === true }))
document.querySelector('[data-pref=confirm]')?.addEventListener('change', event => drawAsk(event.target.checked))
quiet(call('prefs').then(now => drawAsk(now.confirm)))
$('versus').onclick = () => {
  if (!pair) return
  versus = !versus; $('versus').setAttribute('aria-pressed', versus)
  if (!versus) return single()
  if (card.on) { card.on = false; drawSummary(work()) }
  if (side) { wanted = ''; side = ''; drawSide(work()) }
  beside(pair)
}
// 코드로 만든 동영상, 그림, 소리를 문서 자리에서 바로 보인다.
let mediaAt = ''
function dropMedia() { $('media').replaceChildren(); $('media').hidden = true; if (mediaAt) URL.revokeObjectURL(mediaAt); mediaAt = '' }
function showMedia(name, {type, data}) {
  mediaAt = URL.createObjectURL(new Blob([data], {type}))
  const kind = type.split('/')[0], node = el(kind === 'image' ? 'img' : kind, '', kind === 'image' ? {src: mediaAt, alt: name} : {src: mediaAt, controls: true})
  node.onerror = () => { dropMedia(); $('empty').hidden = false; $('empty').textContent = '이 파일은 여기서 재생할 수 없습니다. 열기를 눌러 확인해 주세요.' }
  $('media').append(node); $('media').hidden = false; $('empty').hidden = true
}
async function load(id, name, n) {
  const turn = ++loading; rostered = ''; dropMedia()
  closeTool()
  single(); $('versus').hidden = true; went = null
  if (opened_ !== id + '/' + name) versus = false // 다른 문서를 열면 다시 한 판으로 본다
  if (work()?.documents.find(d => d.name === name)?.pending?.n === n) { versus = true; if (side) { wanted = ''; side = ''; drawSide(work()) } } // 적용을 기다리는 판은 앞 판과 나란히 편다
  opened_ = id + '/' + name; pair = null
  $('page').hidden = $('changes').hidden = true; $('empty').hidden = false; $('empty').textContent = '문서를 여는 중입니다.'; delete $('page').dataset.at
  if (!$('seek').hidden) lookFor() // 앞 문서에서 찾은 것은 센 데서 뺀다
  if (setuk) { setuk = null; drawSummary(work()) }
  let seen
  try { seen = await agent.do('view', {id, name, version: n}) } catch (error) { if (turn === loading) { shown = ''; $('empty').textContent = error.message } return }
  if (turn !== loading) return
  if (seen.setuk) { setuk = {...seen.setuk, id, name, n}; drawSummary(work()) }
  if (seen.tool) return openTool({id, name, version: seen.version}, seen.tool.about ? `${name.replace(/\.html$/i, '')} · ${seen.tool.about}` : name.replace(/\.html$/i, ''))
  if (seen.media) return showMedia(name, seen.media)
  if (!seen.html) { $('empty').textContent = '이 형식은 아테나에서 미리 볼 수 없습니다. 열기를 눌러 확인해 주세요.'; return }
  if (fillable(name, seen.spots)) { rostered = [id, name, n].join('/'); drawFill() }
  const frame = $('page')
  frame.onload = () => {
    if (turn !== loading) return
    const inside = dress(frame, true)
    for (const change of seen.changes || []) if (change.spot) mark(change.spot, 'changed', frame, change.line == null ? null : change.after)
    const now = work(), told = now?.id === id && now.state !== 'working' && now.documents.find(d => d.name === name)?.versions.at(-1).n === n ? latest(now)?.numbers || [] : []
    numberIn(inside, told)
    let over = ''
    inside.addEventListener('mouseover', event => { const key = event.target.closest('[data-spot]')?.dataset.spot || ''; if (key === over) return; over = key; for (const node of inside.querySelectorAll('.over')) node.classList.remove('over'); if (key) for (const node of inside.querySelectorAll(`[data-spot="${CSS.escape(key)}"]`)) node.classList.add('over') })
    let pressed = null // 누르기 시작한 자리
    const pick = key => ({spot: key, text: seen.spots[key] || '', ...(seen.spots[key]?.startsWith('=') ? {shown: inside.querySelector(selector(key)).textContent} : {})})
    inside.addEventListener('pointerdown', event => { pressed = [event.clientX, event.clientY] })
    inside.addEventListener('click', event => {
      event.preventDefault()
      const tab = event.target.closest('[data-sheet]')
      if (tab) return flip(frame, tab.dataset.sheet)
      // 복사하려고 글자를 끌어 고른 직후에는 자리를 짚어 초점을 옮기지 않는다. 골라 둔 글자 위를 그냥 한 번 누르면(고른 것은 그 뒤에 풀린다) 자리를 짚는다.
      const still = event.detail === 1 && pressed && Math.hypot(event.clientX - pressed[0], event.clientY - pressed[1]) < 4
      if (!still && inside.getSelection()?.toString()) return
      const key = spotAt(event)
      if (!key) return // 빈 곳을 눌러도 짚은 자리는 남는다. 다시 누르거나 ×로 지운다
      if (work()?.documents.find(d => d.name === name)?.pending?.n === n) return notice('적용 전인 버전입니다. 먼저 적용하거나 버려 주세요.')
      if (work()?.documents.find(d => d.name === name)?.versions.at(-1).n !== n) return notice('지난 버전입니다. 고치려면 최신 버전을 고르거나 이 버전으로 되돌려 주세요.')
      // 누를 때마다 짚은 자리에 더하고, 짚은 자리를 다시 누르면 뺀다. 다른 문서나 지난 판에서 짚은 것은 새로 시작한다.
      const here = spot?.document === name && spot.version === n ? [spot, ...spot.more || []].map(({more, ...p}) => p) : [], had = here.some(p => p.spot === key)
      if (!had && here.length >= 20) return notice('한 번에 스무 곳까지 선택할 수 있습니다.')
      const [head, ...more] = had ? here.filter(p => p.spot !== key) : [...here, pick(key)]
      setSpot(head ? {document: name, version: n, ...head, more} : null)
      $('input').focus()
    })
    // 두 번 누르면 그 자리만 골라 글 고치기를 바로 연다. 첫 누름이 이미 고른 자리를 뺐을 수 있어 다시 고른다.
    inside.addEventListener('dblclick', event => {
      const key = spotAt(event), now = work()?.documents.find(d => d.name === name)
      if (pressed && Math.hypot(event.clientX - pressed[0], event.clientY - pressed[1]) >= 4) return // 낱말 단위로 끌어 고른 것이다
      if (!key || work().state === 'working' || sending() || now?.pending || now?.versions.at(-1).n !== n) return
      inside.getSelection()?.removeAllRanges()
      setSpot({document: name, version: n, ...pick(key)})
      const change = $('spot').querySelector('.spot-acts > button')
      if (change?.getAttribute('aria-expanded') === 'false') change.click()
    })
    const first = inside.querySelector('.changed'), page = first?.closest('[data-page]')
    if (page?.hidden) flip(frame, page.dataset.page)
    first?.scrollIntoView({block: 'center'})
    frame.dataset.at = [id, name, n].join('/'); land(); goal = null; drawSpotActs()
  }
  frame.srcdoc = seen.html
  $('empty').hidden = true; frame.hidden = false
  const compared = Boolean(seen.changes), changes = seen.changes || []
  const versions = work()?.documents.find(d => d.name === name)?.versions || [], prior = seen.prior, newest = versions.at(-1)?.n === seen.version // 적용을 기다리는 판은 판 목록에 없어 여기서 빠진다
  pair = compared && prior != null ? {id, name, prior, n: seen.version, changes, turn} : {id, name}
  $('versus').hidden = !pair.changes; $('versus').setAttribute('aria-pressed', versus && !$('versus').hidden)
  if (versus && pair.changes) { if (card.on) { card.on = false; drawSetukView(null) } beside(pair) }
  $('changes').hidden = compared && !changes.length
  $('changes').open = !compared || $('summary').querySelector('.numbers') === null
  if (spread.at !== opened_) spread = {at: opened_, n: STEP}
  const changeRow = (c, k) => {
    const item = el('button', '', {type: 'button', onclick: () => {
      const part = c.line != null, place = c.spot && mark(c.spot, 'changed', $('page'), part ? c.after : null)[0], was = c.was === undefined ? c.spot : c.was, old = !$('before').hidden && was && mark(was, 'gone', $('before'), part ? c.before : null)[0]
      lead = null; went = c // 두 쪽을 저마다 제자리로 데려간다
      if (place) reveal(place)
      if (old) reveal(old)
    }})
    const what = el('span'); const [was, came] = around(c.before, c.after); what.append(el('del', was || '(빈칸)'), ' → ', el('ins', came || '(지움)'))
    item.append(el('b', k + 1), what)
    if (!newest) return item
    // 최신 판에서는 바뀐 곳마다 그대로 둘지 앞 판의 글로 되돌릴지 정한다. 문단을 넣거나 지운 곳과 수식 칸은 따로 되돌리지 못한다.
    const mark_ = [id, name, seen.prior, c.spot, c.line, c.before, c.after].join('/'), gone = c.was === undefined ? c.spot : c.was, sheet = /\.xlsx$/i.test(name), formula = sheet && c.revertable === false, can = Boolean(c.spot && gone && c.revertable !== false) // =로 시작하는 보통 글도 있어 수식인지는 엔진이 준 값만 믿는다
    const row = el('div', '', {className: 'change'}), acts = el('div', '', {className: 'acts'})
    const keep = el('button', stays.has(mark_) ? '유지함' : '유지', {type: 'button', disabled: stays.has(mark_), onclick: () => { stays.add(mark_); keep.textContent = '유지함'; keep.disabled = true; row.classList.add('kept') }})
    const back = can ? el('button', '되돌리기', {type: 'button', title: '이 곳만 이전 버전의 글로 되돌린 새 버전을 만듭니다', onclick: () => { back.disabled = true; quiet(call('undo', {id, name, version: seen.version, index: k}).then(() => { if (current === id && doc === name) { version = null; shown = '' } draw() }, error => { back.disabled = false; notice(error.message, true) })) }}) : el('span', formula ? '수식 칸' : '따로 되돌릴 수 없음', {className: 'fixed', title: '문단을 넣거나 지운 곳과 수식 칸은 따로 되돌릴 수 없습니다. 말로 시키거나 버전 전체를 되돌려 주세요.'})
    keep.setAttribute('aria-label', `${k + 1}번 바뀐 곳 유지`); if (can) back.setAttribute('aria-label', `${k + 1}번 바뀐 곳 되돌리기`)
    row.classList.toggle('kept', stays.has(mark_)); acts.append(keep, back); row.append(item, acts)
    return row
  }
  const count = el('p'), more = el('button', '', {type: 'button', className: 'more', onclick: () => { const from = spread.n; spread.n += STEP; const rows = changes.slice(from, spread.n).map((c, k) => changeRow(c, from + k)); more.before(...rows); tally(); (rows[0].matches('button') ? rows[0] : rows[0].querySelector('button')).focus() }})
  const tally = () => { const rest = changes.length - spread.n; count.textContent = rest > 0 ? `앞의 ${spread.n}군데를 보입니다.` : '모두 폈습니다.'; more.hidden = rest <= 0; more.textContent = `더 보기 (+${Math.min(rest, STEP)}건)` }
  tally()
  $('changes').replaceChildren(el('summary', compared ? `이 문서에서 바뀐 곳 ${changes.length}군데` : '이전 버전과 견주지 못했습니다'), ...(compared ? [] : [el('p', '바뀐 곳이 없다는 뜻이 아닙니다. 문서를 직접 확인해 주세요.')]), ...(changes.length > STEP ? [count] : []), ...changes.slice(0, spread.n).map(changeRow), ...(changes.length > STEP ? [more] : []))
  reaim()
}

// 일마다 지금 자료로 살핀 값 하나만 둔다. 글은 보내기를 누를 때 따로 가린다.
function discard(seat) {
  const job = checks.get(seat)
  if (!job) return
  checks.delete(seat)
  if (job.started) quiet(agent.do('uncheck', {at: job.ask.at, back: false}))
}
function changed(seat, send) {
  discard(seat)
  restore(seat, send, new Error('살피는 동안 자료나 프로젝트, 가릴 말, 명단, AI가 바뀌어 보내지 않았습니다.'))
}
// 자료 확인에서 잇달아 고친 것은 모아서 한 번만 다시 살핀다. 닫거나 보내면 기다리지 않고 바로 한다.
const later = new Map()
function recheck(seat) {
  clearTimeout(later.get(seat))
  later.set(seat, setTimeout(() => { flush(seat); panels.get(seat)?.refresh() }, 250))
}
function flush(seat) {
  if (!later.has(seat)) return
  clearTimeout(later.get(seat)); later.delete(seat)
  prepare(); drawFiles()
}
// 이 말과 가릴 말을 나누는 같은 프로젝트의 보호 일들. 들고 나거나 가릴 말이 바뀌거나 한 일이 끝나면 다시 살핀다.
// 일하는 동안에는 날짜(updated)가 걸음마다 바뀌므로 넣지 않는다. 넣으면 살피기가 되풀이되고 보내던 말이 그때마다 멈춘다.
function projectPeers(w, project) {
  const name = w ? w.projectChosen && w.project : project
  return name ? works.filter(o => o !== w && o.protect && o.project === name).map(o => JSON.stringify([o.id, o.hide, o.state !== 'working' && o.updated])).sort() : []
}
function prepare() {
  if (!restored || switching) return
  for (const seat of new Set([place, ...drafts.keys(), ...checks.keys(), ...sends.keys()])) {
    const send = sends.get(seat)
    if (send && !send.waiting || later.has(seat)) continue
    const d = send?.draft || writing(seat), w = seat && works.find(w => w.id === seat)
    if (seat && seat !== 'bare' && !w) { discard(seat); sends.delete(seat); continue }
    const docs = w && w.state !== 'working' && w.documents.map(doc => { const {n, hash, reviewed} = doc.versions.at(-1); return [doc.name, n, hash, reviewed] })
    if (seat === 'bare' || w?.protect === false || (!d.files.length && !docs?.length)) {
      if (send && checks.has(seat)) return changed(seat, send)
      discard(seat)
      if (send) deliver(seat, send)
      continue
    }
    const ask = {id: seat, files: d.files, hide: d.hide || [], free: d.free || [], ignored: d.ignored || [], materials: true, at: '자료/' + (seat || '새 일'), project: seat ? '' : d.project || ''} // 있는 일의 프로젝트는 엔진이 id로 안다
    const key = JSON.stringify([ask.files, ask.hide, ask.free, w ? w.project : ask.project, projectPeers(w, ask.project), w?.hide, w?.free, w?.ignored, docs, roster, workerOf(w), w?.state === 'working'])
    let job = checks.get(seat)
    if (job?.key !== key) {
      if (send && job) return changed(seat, send)
      discard(seat)
      job = {ask, key, ready: Boolean(ask.files.length)}
      checks.set(seat, job)
      // 고친 판이 있는지 묻는 동안에는 가리개를 쓰지 않는다. 다른 일의 긴 자료 뒤에서 기다리지 않는다.
      if (!job.ready) agent.do('toSee', ask).then(edited => {
        job.ready = edited; job.done = !edited
      }, error => { job.error = error; job.done = true }).then(() => { if (checks.get(seat) === job) draw() })
    }
    if (send && job.done) deliver(seat, send, job)
  }
  inspect()
}
// 가리개에 줄을 세우기 전에 다음 자리 하나를 고른다.
async function inspect() {
  if (checking || switching) return
  const todo = [...checks].filter(([, job]) => job.ready && !job.done)
  if (!todo.length) return
  const [seat, job] = todo.find(([seat]) => sends.has(seat)) || todo[0], {ask} = job
  checking = true
  try {
    job.started = true
    const out = await agent.do('check', ask)
    if (checks.get(seat) !== job) return
    if (out.gone) {
      if (sends.has(seat)) changed(seat, sends.get(seat))
      else checks.delete(seat)
      return
    }
    if (out.bad) return without(seat, out)
    if (out.refused.length) {
      for (const word of out.refused) {
        if (ask.free.includes(word)) ask.free.splice(ask.free.indexOf(word), 1)
        refused(word)
      }
      discard(seat)
      if (sends.has(seat)) restore(seat, sends.get(seat), new Error('그대로 둘 수 없는 말이 있어 보내지 않았습니다.'))
      return
    }
    job.out = out
  } catch (error) {
    job.error = error
    if (seat === place && checks.get(seat) === job && !sends.has(seat)) notice(error.message, true) // 보내기를 기다리던 말은 돌려놓으며 알린다
  }
  finally {
    checking = false; job.done = true
    if (checks.get(seat) === job) panels.get(seat)?.refresh(job)
    draw()
  }
}
// 읽지 못한 파일만 빼고 까닭을 알린다. 남은 파일은 다시 그리면서 살핀다. 기다리던 말은 빠진 채로 보내지 않고 돌려놓는다.
function without(seat, {bad, why}) {
  const send = sends.get(seat), d = send?.draft || writing(seat), left = d.files.filter(f => !bad.includes(f))
  discard(seat)
  if (send) { send.draft = {...d, files: left}; return restore(seat, send, new Error(`${why}\n아직 보내지 않았습니다. 확인하고 다시 보내 주세요.`)) }
  if (seat === place) files = left; else drafts.set(seat, {...d, files: left})
  refuse(why)
}
// 넣자마자 뺀 파일의 까닭이 아직 보이면, 살피다가 뺀 파일의 까닭을 그 아래에 잇는다.
let refusal = ''
const refusing = () => !$('notice').hidden && refusal && $('notice').firstChild?.textContent === refusal
function refuse(why) { notice(refusal = refusing() ? `${refusal}\n${why}` : why, true) }
const questions = (out, ignored, hide = []) => (out.questions || []).filter(q => !ignored.includes(q.key || q.word) && (q.split || !hide.includes(q.word))) // key: 줄이 갈린 말은 앞뒤 글까지 같아야 같은 물음이다
// 파일에서 실제로 가린 것을 종류별로 센다. 성을 뗀 표시([학생이름1])는 같은 사람이고, 문서에 원래 적힌 [택1]은 세지 않는다.
const KIND = {전화: '연락처', 전자우편: '이메일'}
function hidden(out, file) {
  const kinds = new Map([['이름', new Set()]])
  for (const mark of `${file.name}\n${file.text || ''}`.match(/\[[가-힣]+\d+\]/g) || []) {
    if (!out.marks?.includes(mark)) continue
    const [, kind, n] = mark.match(/^\[(.+?)(\d+)\]$/), who = kind.replace(/(.)이름$/, '$1'), name = ['학생', '교사', '보호자', '이름'].includes(who) ? '이름' : KIND[kind] || kind
    kinds.set(name, (kinds.get(name) || new Set()).add(who + n))
  }
  const list = [...kinds].map(([name, set]) => [name, name === '이름' ? Math.max(set.size, file.people || 0) : set.size]).filter(([, n]) => n)
  return !list.length ? '가린 것 없음' : list.length === 1 ? `${list[0][0]} ${list[0][1]}개 가림` : list.map(([name, n]) => `${name} ${n}`).join(' · ') + ' 가림'
}
// 지금 보는 일의 자료 확인을 연다. soon: 다시 살피는 중이어도 열어 두고 끝나면 채운다.
function openCheck(soon = false) {
  const job = checks.get(place)
  if (!job?.out && !(soon && job?.ready && !job.done) || panels.has(place)) return
  foldModel(); if (board || paged) { board = false; paged = null; draw() } // 오늘 화면과 내 페이지에서는 자료 확인이 가려진다
  review(job.ask, {seat: place, hide: hides, free: frees, ignored})
}
$('asking').onclick = () => openCheck()
let tip, prompted = stored('rosterTip', false)
function drawFiles() {
  const send = sends.get(place), seat = place, job = checks.get(seat), out = job?.out, asking = !send && out ? questions(out, ignored, hides) : []
  $('asking').hidden = !asking.length || out.files.length === 1 // 파일이 하나면 파일 이름 옆에 같은 수가 보인다
  $('asking').textContent = `확인할 이름 ${asking.length}개 · 보기` // 알리기만 하고 보내기는 막지 않는다
  $('awaiting').hidden = !send?.waiting
  if (send?.waiting) $('awaiting').replaceChildren(el('small', toCheck(seat)), el('span', send.draft.text), el('button', '거두기', {type: 'button', onclick: () => restore(seat, send)}))
  const rows = [], given = send ? [] : [...files]
  if (!send && out) given.push(...out.files.slice(files.length).map(f => f.name))
  if (!send && !given.length && job && (!job.done || job.error)) given.push('결과 문서')
  given.forEach((file, n) => {
    const name = file.split(/[\\/]/).pop(), item = el('span', name)
    if (job) {
      // 물음은 그 말이 든 파일에만 센다. 모두 몇 개인지는 보내기 옆에서 한 번 알린다.
      const count = asking.filter(q => out.files.length === 1 || out.files[n].text?.includes(q.word)).length
      const label = job.error ? '살피지 못함 · 다시 살피기' : !out ? '살피는 중' : `${hidden(out, out.files[n])} · ${count ? `확인할 말 ${count}개` : '확인'}`
      item.append(el('button', label, {type: 'button', disabled: !out && !job.error, title: job.error?.message || name, onclick: () => {
        if (job.error) { notice(job.error.message, true); discard(seat); draw() }
        else openCheck()
      }}))
    }
    if (n < files.length) item.append(el('button', '×', {type: 'button', title: name + ' 빼기', ariaLabel: name + ' 빼기', disabled: sending(), onclick: () => { files = files.filter(f => f !== file); draw(); $('input').focus() }}))
    rows.push(item)
  })
  if (job && files.length && !send && !prompted) {
    prompted = true
    quiet(agent.do('roster').then(({lists}) => {
      if (lists.length) return
      if (seat !== place || !files.length || sending()) { prompted = false; return }
      localStorage.setItem('rosterTip', 'true'); tip = seat; drawFiles()
    }))
  }
  if (tip === place && (!job || !files.length || send)) tip = undefined
  if (tip === place) {
    const close = () => { tip = undefined; drawFiles() }, line = el('span')
    line.append(el('button', '학생 명단을 넣어 두면 덜 놓칩니다', {type: 'button', onclick: () => { close(); quiet(showRoster()) }}), el('button', '닫기', {type: 'button', onclick: close}))
    rows.push(line)
  }
  $('files').replaceChildren(...rows)
}
// 가리라고 했는데 남은 말이 있는 곳. 긴 자료는 앞부분만 펴 두므로 파일 이름과 둘레 글을 따로 보인다.
function leftovers(out, most = 10) {
  const list = []
  for (const {name, text = ''} of out.files) for (const word of new Set(out.remaining)) for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + word.length)) {
    list.push(`${name}: …${text.slice(Math.max(0, at - 15), at + word.length + 15).replace(/\s+/g, ' ')}…`)
  }
  return list.length > most ? [...list.slice(0, most), `이 밖에 ${list.length - most}곳`] : list
}
// 예약과 공통 자료는 이 창에서 확정한다. 일반 자료는 이미 살핀 값을 펴서 본다.
function review(ask, {keep = false, scheduled = false, hide = [], free = [], ignored = [], seat} = {}) {
  const own = !keep && !scheduled, at = ask.at || '', box = $('check').cloneNode(true), LINES = 200
  let closed = false; box.removeAttribute('id')
  let unsure = new Set(); const tally = {seen: new Set()} // unsure: 이름인지 애매한 말의 가명. 글에서 노랗게 보인다. tally: 베타 기록에 셀 애매한 말의 수
  const typed = mark => ask.text?.includes(mark) // 교사가 직접 적은 [학번20315] 꼴은 가린 것이 아니다
  const marked = (text, own) => { const pre = el('pre'); let at = 0; for (const m of text.matchAll(/\[[가-힣]+\d+\]/g)) { if (own && typed(m[0])) continue; pre.append(text.slice(at, m.index), el('mark', m[0], unsure.has(m[0]) ? {className: 'unsure'} : {})); at = m.index + m[0].length } pre.append(text.slice(at)); return pre }
  // 긴 자료는 앞부분만 펴 두고, 누르면 모두 보인다.
  const shown = text => {
    const lines = text.split('\n')
    if (lines.length <= LINES) return [marked(text)]
    const part = marked(lines.slice(0, LINES).join('\n')), all = el('button', `앞 ${LINES}줄만 보입니다. 모두 ${lines.length.toLocaleString()}줄 보기`, {type: 'button', onclick: () => { part.replaceWith(marked(text)); all.remove() }})
    return [part, all]
  }
  return new Promise(resolve => {
    let seal = null, last = null // last: 방금 풀기 전에 바꾸던 말들
    const clear = () => { box.querySelector('.seen').replaceChildren(); box.querySelector('table').replaceChildren(); box.querySelector('.unsure').replaceChildren(); box.querySelector('.unsure').hidden = true; box.querySelector('.find').value = '' } // 다시 그리기 전에 비운다
    const done = (value, back = true) => {
      if (closed) return
      closed = true; box.onclose = null; if (box.open) box.close(); box.hidden = true
      if (box.contains($('notice'))) { seatNotice(); hush() }
      box.remove()
      if (own) { panels.delete(seat); flush(seat); drawChecks(); if (seat === place) $('input').focus() }
      else if (!value?.seal) quiet(call('uncheck', {at, back: !value && back}))
      resolve(value)
    }
    // 이름인지 묻는 말과 줄이 갈려 가리지 못한 말. 이름 물음은 답한 줄을 자리에 남겨 두어, 잇달아 누르는 사이 줄이 밀려 다른 말을 누르지 않게 한다.
    const asked = new Map(); let found = new Set(), splits = []
    const left = () => [...asked.keys()].filter(word => found.has(word) && !hide.includes(word) && !ignored.includes(word))
    const openSplits = () => splits.filter(q => !ignored.includes(q.key || q.word))
    const drawQuestions = () => {
      const list = box.querySelector('.questions'), open = left(), broken = openSplits(), at = list.contains(document.activeElement) && document.activeElement.dataset
      const rows = [...asked.values()].filter(({word}) => open.includes(word) || hide.includes(word) || ignored.includes(word))
      list.hidden = !open.length && !broken.length
      list.replaceChildren(
        ...(open.length ? [el('h3', '혹시 이름인가요?'), ...rows.map(({word, context}) => {
          const row = el('div'), line = el('span')
          const button = (label, go) => { const b = el('button', label, {type: 'button', onclick: go}); Object.assign(b.dataset, {word, label}); return b }
          line.append(el('b', word), el('small', context))
          row.append(line, ...(open.includes(word) ? [button('가리기', () => addWord(word)), button('이름 아님', () => { ignored.push(word); if (later.has(seat) || !checks.get(seat)?.out) { saveDrafts(); drawFiles(); drawQuestions() } else look() })] : [el('em', hide.includes(word) ? '가리기로 함' : '이름 아님으로 둠')]))
          return row
        })] : []),
        ...(broken.length ? [el('h3', '줄이 갈려 가리지 못했습니다'), el('p', '이대로 보내면 이 말의 일부나 전부가 AI에 그대로 갑니다. 가리려면 문서에서 한 줄로 이어 적고, 넣은 자료를 ×로 뺀 뒤 다시 넣어 주세요.'), ...broken.map(q => {
          const row = el('div'), line = el('span')
          line.append(el('b', q.word), el('small', q.context))
          row.append(line, el('button', '괜찮음', {type: 'button', onclick: () => { ignored.push(q.key || q.word); if (later.has(seat) || !checks.get(seat)?.out) { saveDrafts(); drawFiles(); drawQuestions() } else look() }}))
          return row
        })] : []))
      // 키보드로 답하던 중이면 같은 단추나, 답한 말 다음 말의 같은 단추로 옮긴다.
      if (at) { const same = [...list.querySelectorAll('button')].filter(b => b.dataset.label === at.label), order = [...asked.keys()]; (same.find(b => order.indexOf(b.dataset.word) >= order.indexOf(at.word)) || same[0] || box).focus({preventScroll: true}) }
    }
    let round = 0
    const look = async job => {
      const turn = ++round
      seal = null; box.setAttribute('aria-busy', 'true'); box.querySelector('.go').disabled = !own; box.querySelector('.count').textContent = '이 PC에서 확인하는 중입니다.'
      let out
      if (own) {
        saveDrafts()
        underline()
        if (!job) { prepare(); drawFiles(); job = checks.get(seat) }
        if (!job || job.error || (job.done && !job.out)) { done(null); if (job?.error) notice(job.error.message, true); return }
        if (!job.out) return // 다시 살피는 동안에도 앞서 본 것을 두어 이어서 답할 수 있다
        out = job.out
      } else try { out = await agent.do(ask.kit ? 'checkKit' : 'check', {...ask, hide, free, at}); if (out.bad) throw new Error(out.why) } catch (error) {
        if (turn === round && !closed) { done(null, false); notice(error.message, true) }
        return
      }
      if (turn !== round || closed) return // 그새 닫았거나 다시 살피는 중이다
      if (out.gone) return look() // 살피는 사이 학생 명단이 바뀌었다
      for (const word of out.refused) { free.splice(free.indexOf(word), 1); notice(`그대로 둘 수 없는 말입니다: "${word}". 이미 가려 보냈거나 다른 일에서 개인정보로 본 말입니다.`) }
      if (out.refused.length) return look()
      seal = out.seal
      // 이름을 풀면 그 이름에 딸려 바꾸던 번호도 함께 풀린다. 긴 자료에서는 눈에 안 띄니 알린다.
      const loose = last ? last.reals.filter(real => real !== last.word && !out.pairs.some(p => p.real === real)) : []
      if (loose.length) notice(`"${last.word}"도 그대로 두기로 해서 ${loose.slice(0, 5).map(real => `"${real}"`).join(', ')}${loose.length > 5 ? ` 등 ${loose.length}개` : ''}도 가리지 않게 됐습니다. 가려야 하면 아래에 적어 주세요.`)
      last = null
      // 나가는 글에 든 표시를 종류별로 센다. 문서에 원래 적힌 [택1]은 세지 않는다. 이번에 새로 찾은 것만이 아니라 전에 알던 이름도 바뀌어 나간다. 성을 뗀 표시([학생이름1])는 같은 사람이라 세지 않는다
      const kinds = {}
      for (const fake of [...new Set([...(out.text.match(/\[[가-힣]+\d+\]/g) || []).filter(mark => !typed(mark)), ...(out.files.map(f => f.text).join('\n').match(/\[[가-힣]+\d+\]/g) || [])])].filter(mark => out.marks.includes(mark))) { const kind = fake.slice(1).replace(/\d+\]$/, ''); if (!kind.endsWith('이름') || kind === '이름') kinds[kind] = (kinds[kind] || 0) + 1 }
      const counted = Object.entries(kinds).map(([kind, n]) => `${kind} ${n}개`).join(', '), total = Object.values(kinds).reduce((a, b) => a + b, 0)
      unsure = new Set(out.pairs.filter(p => p.unsure).map(p => p.fake)); for (const p of out.pairs) if (p.unsure) tally.seen.add(p.real)
      box.querySelector('.to').textContent = (keep ? `${keep}에 넣어 둡니다. 원래 글은 이 PC에만 두고 앞으로 맡기는 일마다 아래처럼 이름과 연락처를 가린 사본을 그 일의 AI가 봅니다. 개인정보 보호를 끈 일에는 원래 글을 그대로 보냅니다. [학생1] 같은 표시는 일마다 달라질 수 있습니다.` : scheduled ? `예약한 시간에 ${out.ai}에 보냅니다. 그때는 다시 확인하지 않습니다.` : `받는 곳: ${out.ai}. 아래처럼 보냅니다.`) + (out.sensitive ? ' 상담, 학교폭력, 건강처럼 민감한 내용이 있습니다.' : '')
      const going = scheduled ? '하신 말' : '자료 ' + out.files.length + '개'
      if (own) { const words = out.questions || []; for (const q of words) if (!q.split) asked.set(q.word, q); found = new Set(words.filter(q => !q.split).map(q => q.word)); splits = words.filter(q => q.split); drawQuestions() }
      box.querySelector('.count').textContent = (counted ? `${going}에서 ${total}개를 가려 ${keep ? '넣어 둡니다' : '보냅니다'}: ${counted}.` : `${going}에서 가린 것이 없습니다. 이름이나 연락처가 그대로 보이면 아래에 적어 주세요.`) + (unsure.size ? ` 이름인지 확실하지 않은 ${unsure.size}개는 노랗게 표시했습니다.` : '')
      if (own && out.remaining?.length) box.querySelector('.count').append(' “' + out.remaining.join('”, “') + '”을 가리지 못한 곳이 있습니다. 자료를 확인해 주세요.', ...leftovers(out).flatMap(line => [el('br'), el('small', line)]))
      // 애매한 것은 접지 않고 먼저 보인다. 이름이 아니면 여기서 바로 풀 수 있다
      box.querySelector('.unsure').replaceChildren(...out.pairs.filter(p => p.unsure).map(p => { const item = el('li'); item.append(`${p.real} → `, el('mark', p.fake, {className: 'unsure'}), ...(keep ? [] : [el('button', '이름 아님, 그대로 두기', {type: 'button', onclick: () => { free.push(p.real); last = {word: p.real, reals: out.pairs.map(q => q.real)}; look() }})])); return item }))
      box.querySelector('.unsure').hidden = !unsure.size
      box.querySelector('.seen').replaceChildren(...(scheduled ? [el('h3', '하신 말'), marked(out.text, true)] : []), ...out.files.flatMap(f => [el('h3', `자료: ${f.name}${out.scanned.some(name => f.name.startsWith(name)) ? ' (그림에서 읽은 글이라 이름을 틀리게 읽어 놓쳤을 수 있습니다)' : ''}${f.unread ? ' (그림이나 끼워 넣은 개체는 살피지 못했습니다)' : ''}`), ...shown(f.text)]))
      // 잘못 바꾸기 쉬운 것은 이름이라 이름을 앞에 둔다
      const digits = p => /\d/.test(p.real) ? 1 : 0
      box.querySelector('table').replaceChildren(...[...out.pairs].sort((a, b) => digits(a) - digits(b)).map(p => { const row = el('tr'), cell = el('td'); if (!keep) cell.append(el('button', '가리지 않기', {type: 'button', onclick: () => { free.push(p.real); last = {word: p.real, reals: out.pairs.map(q => q.real)}; box.querySelector('.find').value = ''; look() }})); row.append(el('td', p.real), el('td', p.fake), cell); return row }))
      box.querySelector('details').hidden = !out.pairs.length; box.querySelector('.find').hidden = out.pairs.length < 10; box.querySelector('.find').oninput()
      if (!later.has(seat)) box.removeAttribute('aria-busy')
      box.querySelector('.go').disabled = false
      if (own) job.unsure = {shown: tally.seen.size, freed: [...tally.seen].filter(real => free.includes(real)).length}
      if (!box.hidden && (box.contains(document.activeElement) || document.activeElement === document.body) && !box.querySelector('form').contains(document.activeElement) && !box.querySelector('.questions').contains(document.activeElement)) box.querySelector('.go').focus({preventScroll: true}) // 보고 나서 Enter로 보낸다. 더 가릴 말을 적는 중이면 그대로 둔다
    }
    box.querySelector('.find').oninput = () => { const word = box.querySelector('.find').value.trim(); for (const row of box.querySelectorAll('tr')) row.hidden = Boolean(word) && !row.textContent.includes(word) }
    box.querySelector('details').ontoggle = () => { if (box.querySelector('details').open) box.querySelector('summary').scrollIntoView({block: 'start'}) }
    box.querySelector('details').open = false; box.querySelector('form input').value = ''; clear()
    // 답한 것은 바로 보이고 다시 살피기는 잠깐 모은다. 더 물을 것이 없으면 기다릴 까닭이 없어 바로 살핀다.
    const addWord = word => {
      hideWord(word, hide, free)
      if (!own) return look()
      box.setAttribute('aria-busy', 'true'); box.querySelector('.count').textContent = `“${word}”도 가려 다시 살피는 중입니다. 이어서 고르셔도 됩니다.`
      drawQuestions(); recheck(seat); saveDrafts(); underline(); drawFiles()
      if (!left().length) { flush(seat); look() }
    }
    box.querySelector('form').onsubmit = event => { event.preventDefault(); const input = box.querySelector('form input'), word = input.value.trim(); if (!word) return box.querySelector('.go').focus(); if (word.length < 2) return notice('두 글자 이상으로 적어 주세요.'); input.value = ''; addWord(word) }
    box.querySelector('.back').onclick = () => done(null)
    box.querySelector('.go').onkeydown = event => { if (event.repeat) event.preventDefault() } // 입력 칸에서 누르고 있던 Enter로는 보내지 않는다
    box.querySelector('.go').onclick = () => {
      // 적어 두고 아직 누르지 않은 말까지 살핀 뒤 닫거나 확정한다. 적은 말 없이 닫으려면 Esc를 누른다.
      if (box.querySelector('form input').value.trim()) { notice(`적어 두신 말을 먼저 바꿨습니다. 바뀐 모습을 보고 다시 ${own ? '닫아' : '눌러'} 주세요.`); box.querySelector('form').requestSubmit(); return own && flush(seat) }
      if (own) return done(null)
      if (seal) done({at, hide, free, seal, unsure: {shown: tally.seen.size, freed: [...tally.seen].filter(real => free.includes(real)).length}})
    }
    box.onclose = () => done(null)
    const title = keep ? '넣기 전 확인' : scheduled ? '예약 전 확인' : '자료 확인'
    box.querySelector('header strong').textContent = title; box.setAttribute('aria-label', title)
    box.querySelector('.go').textContent = keep ? '넣어 두기' : scheduled ? '예약하기' : '닫기'
    box.querySelector('.to').textContent = ''
    box.tabIndex = -1
    if (own) {
      box.querySelector('.back').hidden = true
      const seen = box.querySelector('.seen'), button = box.querySelector('.hide')
      seen.onmouseup = seen.onkeyup = () => {
        const selection = getSelection(), word = selection.toString().trim()
        button.hidden = !seen.contains(selection.anchorNode) || !seen.contains(selection.focusNode) || !word
        button.onclick = () => {
          if (word.length < 2 || word.length > 40) return notice('두 글자 이상, 40자까지 골라 주세요.')
          if (word.includes('\n')) return notice('한 줄 안에서 골라 주세요. 여러 줄을 함께 가리면 다른 자료의 줄까지 합쳐질 수 있습니다.')
          button.hidden = true; addWord(word)
        }
      }
      box.classList.add('own'); $('work').append(box); box.show()
      panels.set(seat, {box, refresh: look, close: () => done(null)})
      drawChecks()
    } else { document.body.append(box); box.showModal() }
    box.focus(); look()
  })
}
// 살피는 말은 입력칸에서 꺼내 둔다. 거두거나 보내지 못하면 누른 자리로 돌려놓는다.
// check: 자료에 남은 말을 보이도록 자료 확인을 연다. 다른 화면을 보고 있으면 알림의 열기를 누를 때 연다.
function restore(seat, send, error, check = false) {
  if (sends.get(seat) !== send || !send.waiting && !error) return
  sends.delete(seat)
  if (!send.choice) {
    drafts.set(seat, together(send.draft, writing(seat)))
    if (seat === place) take(seat)
  }
  const away = error && (seat !== place || board || paged || document.querySelector('.room[open]')), w = works.find(w => w.id === seat)
  if (away) missed.add(seat)
  draw()
  if (check && !away) openCheck(true) // 알림이 그 창 안에 보이도록 먼저 연다
  if (away) notice(`${seat === MAIN ? '메인 대화' : w ? `${w.title} 일` : '새 일'}의 말을 보내지 못했습니다. ${error.message}`, true, () => { $('sent').close(); leave(); choose(w ? seat : null, {bare: seat === 'bare'}); $('input').focus(); if (check) openCheck(true) })
  else if (error) notice(error.message, true)
}
function submit(seat, d, choice = false) {
  const send = {draft: d, choice, guarded: guarded(seat), turn: fresh, waiting: true}
  if (choice && checks.get(seat)?.ask.files.length || checks.get(seat)?.error) discard(seat)
  flush(seat) // 미뤄 둔 다시 살피기를 먼저 시작해, 그 결과를 기다렸다가 보낸다
  hush() // 앞서 보내지 못했다는 알림은 다시 보내면 거둔다
  missed.delete(seat)
  if (seat === place) { settle(talkBox()); follow = low = true; $('newer').hidden = true } // 내가 한 말은 따라가서 보인다
  sends.set(seat, send)
  if (!choice) { board = false; paged = null; if (d.aside) drafts.set(seat, {text: d.aside}); d.aside = ''; take(seat) } // 고치기 전에 쓰던 글은 바로 돌려놓는다
  draw()
}
async function deliver(seat, send, job) {
  if (job?.error) return restore(seat, send, job.error)
  // 가리라고 한 말이 남은 자료는 보내지 않는다. 답하지 않은 이름 물음(questions)은 막지 않는다.
  if (job?.out?.remaining?.length) return restore(seat, send, new Error(`가리라고 하신 “${job.out.remaining.join('”, “')}”을 다 가리지 못해 보내지 않았습니다. 자료 확인에서 남은 곳을 봐 주세요.`), true)
  send.waiting = false; sends.tell()
  checks.delete(seat) // 이 봉인은 이 말에 한 번만 쓴다
  const d = send.draft, id = seat === 'bare' ? null : seat
  const ask = {id, text: d.text.trim(), files: d.files, spot: d.spot, protect: send.guarded, skip: d.skip, redo: d.redo}
  if (!id) ask.project = d.project || ''
  if (send.guarded) Object.assign(ask, {hide: d.hide, free: d.free, ignored: d.ignored})
  if (job?.out) Object.assign(ask, {at: job.ask.at, seal: job.out.seal, materials: true, unsure: job.unsure})
  let started
  try {
    started = await agent.do(id ? 'say' : 'start', ask)
  } catch (error) { return restore(seat, send, error) }
  sends.delete(seat); saveDrafts()
  if (!id) {
    try { await reload() } catch { draw(); return }
    if (place === seat && send.turn === fresh) return choose(started)
  }
  draw()
}
$('form').onsubmit = event => {
  event.preventDefault()
  if (!$('input').value.trim() || $('send').disabled) return
  if (work()?.protect && work().state === 'working' && files.length) return notice('자료를 넣은 말은 지금 하는 일이 끝난 뒤에 보내 주세요. 쓰신 글과 자료는 그대로 두었습니다.')
  submit(place, draft())
}
const input = $('input'), under = $('under'), wordButton = $('word'), limit = 2048
let composing = false, underlining = false, pending, previous, spans = []
const refused = word => notice('이미 가려 보냈거나 다른 일에서 개인정보로 본 말이라 그대로 둘 수 없습니다. “' + word + '”')
function hideWord(word, hide, free) {
  if (free.includes(word)) free.splice(free.indexOf(word), 1)
  if (!hide.includes(word)) hide.push(word)
}
new ResizeObserver(() => {
  if (!under.hidden && !composing) under.style.width = input.clientWidth + 'px'
}).observe(input)
function underline(force = false, keep = false) {
  const w = work(), text = input.value, job = checks.get(place)
  const key = force ? previous?.key : JSON.stringify([place, w ? w.project : newProject, projectPeers(w, newProject), roster, w?.protect, w?.hide, w?.free, hides, frees, files, sending(), job?.done])
  if (!force && previous?.text === text && previous.key === key) return
  const turn = previous = {text, key}
  clearTimeout(pending)
  if (!keep) {
    spans = []
    under.hidden = wordButton.hidden = true
    wordButton.onclick = null
    if (under.firstChild) under.replaceChildren()
  }
  input.title = ''
  if (composing || !text || place === 'bare' || w?.protect === false || sending()) { if (keep) { under.hidden = wordButton.hidden = true } return }
  const look = async () => {
    if (turn !== previous) return
    if (underlining || checking || sends.size) return pending = setTimeout(look, 100)
    underlining = true
    try {
      let offset = 0
      under.hidden = false
      under.style.width = input.clientWidth + 'px'
      if (text.length > limit) {
        // 긴 글은 맨 위에 보이는 줄을 찾아 그 앞뒤만 가리개에 준다.
        under.textContent = text
        under.scrollTop = input.scrollTop
        const range = document.createRange(), top = under.getBoundingClientRect().top
        let end = text.length
        while (offset < end) {
          const mid = Math.floor((offset + end) / 2)
          range.setStart(under.firstChild, mid)
          range.collapse(true)
          if (range.getBoundingClientRect().bottom < top) offset = mid + 1
          else end = mid
        }
        offset = Math.max(0, Math.min(text.length - limit, offset - 128))
      }
      const out = await agent.do('underline', {id: place, text: text.slice(offset, offset + limit).toWellFormed(),
        hide: hides, free: frees, at: checks.get(place)?.ask.at, project: place ? '' : newProject})
      if (turn !== previous || text !== input.value) return
      if (out.busy) return pending = setTimeout(look, 100)
      spans = out.spans.map(([a, b, word]) => [a + offset, b + offset, word])
      const parts = []
      let at = 0
      for (const [a, b] of spans) {
        parts.push(text.slice(at, a), el('u', text.slice(a, b)))
        at = b
      }
      under.replaceChildren(...parts, text.slice(at) + '\u200b')
      under.scrollTop = input.scrollTop
    } catch { if (turn === previous) under.hidden = true }
    finally { underlining = false }
  }
  pending = setTimeout(look, 300)
}
input.addEventListener('compositionstart', () => { composing = true; clearTimeout(pending) })
input.addEventListener('compositionend', () => { composing = false; underline(true) })
input.onscroll = () => {
  if (under.hidden) return
  under.scrollTop = input.scrollTop
  if (input.value.length > limit) underline(true, true)
}
const pointed = ({clientX: x, clientY: y}) => spans.length && spans[[...under.children].findIndex(node =>
  [...node.getClientRects()].some(r => r.left <= x && r.right >= x && r.top <= y && r.bottom >= y))]
input.onmousemove = event => { input.title = pointed(event) ? '가려질 것으로 보입니다. 밑줄이 없어도 안전하다는 뜻은 아닙니다.' : '' }
input.onmouseup = input.onkeyup = event => {
  wordButton.hidden = true
  if (composing || place === 'bare' || work()?.protect === false || sending()) return
  const at = input.selectionStart, selected = input.value.slice(at, input.selectionEnd).trim()
  const hit = event.type === 'mouseup' ? pointed(event) : spans.find(([a, b]) => a <= at && at < b)
  if (selected ? !/^.{2,40}$/.test(selected) : !hit || at < hit[0] || at > hit[1]) return
  wordButton.hidden = false
  wordButton.textContent = selected ? '가리기' : '그대로 두기'
  wordButton.onclick = () => {
    wordButton.hidden = true
    input.focus({preventScroll: true})
    if (selected) hideWord(selected, hides, frees)
    else if (!hit[2]) return refused(input.value.slice(hit[0], hit[1]))
    else if (!frees.includes(hit[2])) frees.push(hit[2])
    draw()
  }
}
input.addEventListener('input', hint)
$('lost').querySelector('button').onclick = () => join(workerOf(work()), 'hold') // 연결만 한다. 멈춘 일은 그 일의 단추로 다시 보낸다
$('input').onkeydown = event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); if (!event.repeat) $('form').requestSubmit() } // 다른 단추에서 누르고 있던 Enter로는 보내지 않는다
  // 빈 칸에서 ↑를 누르면 이 대화에서 앞에 한 말을 다시 적는다. 보내지는 않는다.
  const said = event.key === 'ArrowUp' && !$('input').value && !event.isComposing && again(work())
  if (said) { event.preventDefault(); $('input').value = said.text; hint() }
  // 흐리게 보이는 다음 말이 있을 때만 Tab을 받는다. 없으면 평소처럼 다음 단추로 간다.
  const next = event.key === 'Tab' && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey && !event.isComposing && suggested()
  if (next) { event.preventDefault(); $('input').value = next; hint() }
}
// 고르는 사이 다른 일로 옮겼으면 고를 때 보던 일의 쓰다 만 글에 넣는다. 앞서 넣다가 뺀 파일의 알림은 지운다. 보호를 끄고 다시 넣으면 그 파일도 들어간다.
const guarded = seat => seat !== 'bare' && works.find(w => w.id === seat)?.protect !== false
const add = (job, seat = place) => quiet(job.then(list => list.length ? call('sift', {files: list, protect: guarded(seat)}) : {files: []}).then(({files: list, why}) => { if ((list.length || why) && refusing()) hush(); if (why) refuse(why); const kept = seat === place ? {files} : drafts.get(seat) || {text: '', files: []}, all = [...new Set([...kept.files, ...list])]; if (seat === place) files = all; else drafts.set(seat, {...kept, files: all}); draw() }))
$('attach').onclick = () => add(call('pick'))
// 파일을 창에 끌어다 놓거나 붙여 넣어도 넣는다. 화면을 찍은 그림은 붙여 넣으면 파일이 된다.
const dropped = data => [...data?.files || []].map(file => agent.pathOf(file)).filter(Boolean)
document.addEventListener('dragover', event => { if (event.dataTransfer?.types.includes('Files')) { event.preventDefault(); event.dataTransfer.dropEffect = sending() || joining || shownDialog() ? 'none' : 'copy' } })
document.addEventListener('drop', event => { event.preventDefault(); const list = dropped(event.dataTransfer); if (list.length && !sending() && !joining && !shownDialog()) add(call('drop', {files: list})) })
$('input').addEventListener('paste', event => {
  const list = dropped(event.clipboardData), image = [...event.clipboardData?.items || []].some(item => item.kind === 'file' && item.type.startsWith('image/'))
  if (list.length || image) { event.preventDefault(); return add(list.length ? call('drop', {files: list}) : call('paste')) }
  // 긴 글(헤르메스 데스크톱과 같은 3,000자)은 자료로 바꾼다. Ctrl+Shift+V는 그대로 적는다. 일하는 중에는 자료를 받지 못하므로 그대로 적는다.
  const text = event.clipboardData?.getData('text/plain') || ''
  if (text.length <= 3000 || plainly || work()?.state === 'working') return
  event.preventDefault(); add(call('pasteText', {text}).then(files => { notice('붙여 넣은 글이 길어 자료로 넣었습니다. 입력 칸에 그대로 적으려면 Ctrl+Shift+V로 붙여 넣으세요.'); return files }))
})
let plainly = false
document.addEventListener('keydown', event => { plainly = event.shiftKey && (event.ctrlKey || event.metaKey) && event.code === 'KeyV' }, true)
document.addEventListener('keyup', () => { plainly = false }, true)
$('redo').querySelector('button').onclick = () => { undone(); hint(); $('input').focus() }
$('spot').querySelector('button').onclick = () => setSpot(null)
$('stop').onclick = () => quiet(call('stop', {id: current}))
// 쓰던 글은 그대로 들고 간다. 쓴 것이 없거나 가는 자리에 쓰다 만 글이 있으면 자리를 바꿔 둘 다 남긴다. 새 일에서만 바꿀 수 있다.
$('protect').onchange = () => {
  const bare = !$('protect').checked, to = bare ? 'bare' : null, taken = filled(drafts.get(to)) || sends.has(to)
  // 가는 자리에 쓰다 만 글이나 보내던 말이 있으면 그 프로젝트를 그대로 둔다. 비었을 때만 지금 프로젝트를 들고 간다.
  // 자리를 바꾸면 자료 목록도 바뀌므로 앞 목록에서 뺀 파일의 알림을 지운다. 글을 들고 가면 뺀 것도 그대로라 남긴다.
  if (filled(draft()) && !taken) place = to; else { if (refusing()) hush(); choose(null, {bare, ...(!taken && {project: newProject})}); side = 'privacy' }
  draw()
}
$('sent').querySelector('form').onsubmit = event => {
  event.preventDefault()
  const input = event.target.querySelector('input'), word = input.value.trim(), id = $('sent').dataset.work
  const always = event.target.querySelector('[type=checkbox]')
  if (word) quiet(call('hide', {id, word}).then(() => always.checked && call('rosterWord', {word})).then(() => { input.value = ''; always.checked = false; $('sent').close(); notice(`${works.find(w => w.id === id).protect ? `다음에 보낼 때부터 "${word}"도 가려 보냅니다.` : `보호를 끈 일이라 "${word}"도 가리지 않고 그대로 보냅니다.`} 이미 보낸 내용은 되돌릴 수 없습니다.`) }))
}
// 메뉴에서 여는 화면. 왼쪽에 목록, 오른쪽에 고른 것을 크게 보인다.
const roomRow = (label, note, on, onclick) => { const row = el('button', '', {type: 'button', onclick}); row.append(el('b', label), ...(note ? [el('small', note)] : [])); row.setAttribute('aria-current', on); return row }
// 목록을 새로 그려도 키보드 초점은 고른 줄에 남긴다. 지우기를 눌러 초점이 사라졌을 때도 그렇다.
const fill = (list, rows) => {
  const at = document.activeElement, held = at === document.body || at.disabled || list.contains(at)
  list.replaceChildren(...rows)
  if (held) (list.querySelector('[aria-current=true]') || list.parentElement.querySelector('.back')).focus()
}
let wanted = '' // 마지막에 고른 화면. 늦게 온 답이 다른 화면을 열지 않게 한다
let opener = null // 화면 전체를 연 단추. 닫으면 초점이 돌아간다
const leave = () => {
  foldModel()
  const room = document.querySelector('.room[open]'); wanted = ''
  if (!room) return
  pass()
  room.close(); if (raised === room) hush(); seatNotice()
  known = learning = null; drawNudge() // 학사일정, 명단, 말투를 정하고 돌아왔을 수 있다
  drawSide(work()); drawWorks()
  if (board) quiet(loadBoard()) // 시간표, 맡은 일, 학사일정을 바꾸고 돌아왔을 수 있다
}
const enter = box => { if (box.open || wanted !== box.id) return; opener = $('works').contains(document.activeElement) ? $('find') : document.activeElement; calm(); pass(); const old = document.querySelector('.room[open]'); old?.close(); if (old && raised === old) hush(); box.show(); seatNotice(); drawSide(work()); drawWorks() }
// 나가는 길은 둘이다. 화면 전체는 대화로 돌아가고, 옆자리는 닫는다. 초점은 연 단추로 돌아간다.
const back = () => { leave(); const again = !opener?.isConnected && opener?.dataset.id && $('mypages').querySelector(`[data-id="${opener.dataset.id}"]`); (again || (opener?.checkVisibility() ? opener : $('input'))).focus() } // 내 페이지 목록은 그사이 다시 그렸을 수 있어 같은 페이지 줄로 돌아간다
// 기다리는 것과 개인정보 보호를 닫으면 목록으로 돌아가고, 목록을 닫으면 접힌다. all이면 한 번에 접는다.
const shut = all => { const panel = !$('history').hidden ? '' : 'history'; wanted = ''; side = all === true ? '' : panel; drawSide(work()); (side ? $('main') : document.querySelector('[data-side=history]')).focus() }
// 스킬. 처음부터 든 것은 묶음으로, 교사와 만들거나 받은 것은 맨 위에 보인다. 받은 스킬 넣기, 끄기, 내보내기는 배운 것에서 한다.
let skill = ''
async function showSkills() {
  wanted = 'skillroom'
  const [list, {skills}] = await Promise.all([call('skills'), call('learned')]), box = $('skillroom'), article = box.querySelector('article')
  const own = skills.map(s => ({id: s.id, name: s.text, about: s.about || '', own: s, say: `‘${s.text}’ 스킬대로 해 주세요.`}))
  const groups = [...(own.length ? [['함께 익힌 것', own]] : []), ...grouped(list)], all = groups.flatMap(([, skills]) => skills)
  const show = chosen => {
    fill(box.querySelector('.list'), groups.flatMap(([name, skills]) => [el('h2', name), ...skills.map(s => roomRow(s.name, s.about, s === chosen, () => { skill = s.id; show(s) }))]))
    box.querySelector('header').hidden = article.hidden = !chosen
    if (!chosen) return
    box.querySelector('header b').textContent = chosen.name
    article.replaceChildren(el('p', chosen.about), ...(chosen.needs ? [el('h3', '있으면 좋은 자료'), el('p', chosen.needs)] : []), el('h3', '이렇게 맡깁니다'), el('p', chosen.say.trim()),
      el('button', '맡기기', {type: 'button', onclick: () => { leave(); $('new').onclick(); jot(chosen.say) }}), ...(chosen.own ? [el('button', '읽고 고치기', {type: 'button', className: 'folder', onclick: () => { reading = learnedKey(chosen.own); quiet(showLearned()) }})] : [el('small', '맡기기를 누르면 이 말이 새 일의 입력칸에 적힙니다. 고쳐서 자료와 함께 보내세요.')]))
  }
  show(all.find(s => s.id === skill) || all[0]); enter(box)
}
const learnedKey = item => [item.kind, item.id, item.text, item.mark, item.off].join('/')
let reading = ''
async function showLearned(again) { // again: 열려 있을 때만 다시 그린다
  if (!again) wanted = 'memory'
  const {on, memory, skills, changed, off, history} = await call('learned'), box = $('memory'), [head, use, give, allow, fix, turn, button] = box.querySelector('header').children
  if (again && !box.open) return
  for (const item of off) (item.kind === 'skill' ? skills : memory).push(item) // 꺼 둔 것은 목록 끝에 둔다
  const log = {kind: 'history', id: '', text: '기억이 바뀐 내역', about: `최근 ${history.length}건`}
  const items = [...memory, ...skills, ...changed, ...(history.length ? [log] : [])], key = learnedKey, label = item => item.kind === 'memory' && item.text.match(/^\[(담당|취향|학교 규칙)\]\s*/) || ['', ''], name = item => item.kind === 'skill' && item.about || item.text.slice(label(item)[0].length)
  const chosen = items.find(item => key(item) === reading) || items[0]
  reading = chosen ? key(chosen) : ''
  const rows = list => list.map(item => roomRow(name(item), [item.off && '꺼 둠', label(item)[1], item.kind === 'skill' ? item.about && item.text : item.about].filter(Boolean).join(' · '), item === chosen, () => { reading = key(item); quiet(showLearned(true)) }))
  fill(box.querySelector('.list'), [
    ...(on ? [] : [el('p', '학생 정보를 거르는 기능이 켜져 있지 않아 지금은 새로 기억하지 않습니다.')]),
    el('h2', '기억'), ...(memory.length ? rows(memory) : [el('p', '아직 없습니다. 올해 맡은 업무를 말씀해 주시면 기억합니다.')]),
    el('h2', '스킬'), ...(skills.length ? rows(skills) : [el('p', '함께 익히거나 받은 스킬이 아직 없습니다.')]), el('button', '처음부터 있는 스킬 보기', {type: 'button', className: 'folder', onclick: () => $('skills').click()}),
    ...(changed.length ? [el('h2', '처음부터 있던 스킬에서 바뀐 것'), ...rows(changed)] : []),
    ...(history.length ? [el('h2', '바뀐 내역'), ...rows([log])] : [])])
  box.querySelector('header').hidden = box.querySelector('article').hidden = !chosen
  if (chosen?.kind === 'history') {
    head.textContent = '기억이 바뀐 내역'; for (const b of [use, give, allow, fix, turn, button]) b.hidden = true
    box.querySelector('article').replaceChildren(el('p', '누가 언제 기억을 더하거나 뺐는지입니다. 매주 하는 기억 정리도 여기에 남습니다. AI가 뺀 기억은 다시 넣을 수 있습니다.'), historyList(history, memory))
  } else if (chosen) {
    button.hidden = false
    head.textContent = {memory: '기억', skill: '스킬', changed: '처음부터 있던 스킬에서 바뀐 것'}[chosen.kind]; button.textContent = chosen.kind === 'changed' ? '처음으로 되돌리기' : '지우기'; button.disabled = false
    button.onclick = () => { button.disabled = true; quiet(call('forget', chosen).finally(() => showLearned(true))) }
    use.hidden = chosen.kind !== 'skill' || Boolean(chosen.off); use.onclick = () => { leave(); $('new').onclick(); $('input').value = `‘${chosen.text}’ 스킬대로 해 주세요. ${$('input').value}`; $('input').dispatchEvent(new Event('input')) }
    give.hidden = chosen.kind === 'memory' || Boolean(chosen.off); give.onclick = () => quiet(call('giveSkill', chosen).then(done => { if (done) notice('내보냈습니다.') }))
    // 스크립트가 든 스킬은 교사가 따로 허락해야 AI가 그 스크립트를 돌린다. 스킬이 바뀌면 허락이 사라진다.
    allow.hidden = chosen.kind !== 'skill' || Boolean(chosen.off) || !chosen.scripts?.length; allow.textContent = chosen.allowed ? '스크립트 허락 취소' : '스크립트 허락하기'; allow.disabled = false
    allow.onclick = () => { allow.disabled = true; if (!chosen.allowed && chosen.parts?.length) allow.textContent = '부품을 받는 중'; quiet(call('allowScripts', {item: chosen, on: !chosen.allowed}).finally(() => showLearned(true))) }
    turn.hidden = chosen.kind === 'changed'; turn.textContent = chosen.off ? '켜기' : '끄기'; turn.disabled = false
    turn.onclick = () => { turn.disabled = true; quiet(call('turn', {item: chosen, on: Boolean(chosen.off)}).then(done => { if (done !== false) reading = key({...chosen, off: chosen.off ? undefined : true}) }).finally(() => showLearned(true))) }
    const read = () => box.querySelector('article').replaceChildren(el('p', name(chosen)), ...(chosen.about ? [el('small', chosen.kind === 'skill' ? chosen.text : chosen.about)] : []), ...(chosen.body ? rich(chosen.body) : []))
    // 기억은 그 자리에서 고쳐 쓴다. [담당] 같은 갈래는 그대로 두고 글만 고친다.
    // 스킬은 설명 한 줄과 하는 방법을 고친다.
    fix.hidden = chosen.kind === 'changed' || Boolean(chosen.off); fix.disabled = false
    fix.onclick = () => {
      if (chosen.kind === 'skill') return fixSkill()
      const form = el('form', '', {className: 'rewrite'}), input = el('textarea', '', {value: name(chosen), maxLength: 900, ariaLabel: '고쳐 쓸 기억'}), row = el('div', '', {className: 'row'}), save = el('button', '저장하기')
      row.append(save, el('button', '그만두기', {type: 'button', onclick: () => { read(); fix.disabled = false; fix.focus() }}))
      form.append(input, el('small', '다음에 맡기는 일부터 고친 대로 따릅니다. 학생 정보는 적지 않습니다.'), row)
      form.onsubmit = event => { event.preventDefault(); if (!input.value.trim()) return notice('비워 둘 수는 없습니다. 필요 없는 기억은 지우기를 눌러 주세요.'); const text = label(chosen)[0] + input.value.trim(); save.disabled = true; call('rewrite', {item: chosen, text}).then(() => { reading = key({...chosen, text}); notice('고쳐 썼습니다.'); return showLearned(true) }, () => { save.disabled = false }) }
      box.querySelector('article').replaceChildren(form); fix.disabled = true; input.focus()
    }
    const fixSkill = () => {
      const form = el('form', '', {className: 'rewrite'}), about = el('textarea', '', {value: chosen.about, rows: 2, maxLength: 1000, disabled: !chosen.about}), body = el('textarea', '', {value: chosen.own, maxLength: 90000}), row = el('div', '', {className: 'row'}), save = el('button', '저장하기')
      const field = (name, input) => { const label = el('label', name); label.append(input); return label }
      row.append(save, el('button', '그만두기', {type: 'button', onclick: () => { read(); fix.disabled = false; fix.focus() }}))
      form.append(field('언제 쓰는 스킬인지', about), field('하는 방법', body), el('small', `다음에 맡기는 일부터 고친 대로 따릅니다. 학생 정보는 적지 않습니다.${chosen.body !== chosen.own ? ' 딸린 파일은 그대로 둡니다.' : ''}${chosen.allowed ? ' 고치면 스크립트 허락을 다시 받습니다.' : ''}`), row)
      form.onsubmit = event => { event.preventDefault(); save.disabled = true; call('rewriteSkill', {item: chosen, about: about.value, body: body.value}).then(mark => { reading = key({...chosen, mark}); notice('고쳐 썼습니다.'); return showLearned(true) }, () => { save.disabled = false }) }
      box.querySelector('article').replaceChildren(form); fix.disabled = true; body.setSelectionRange(0, 0); body.focus({preventScroll: true})
    }
    read()
  }
  enter(box)
}
// 기억이 바뀐 내역. 새것부터. 검사가 뺀 것은 학생 정보이거나 선생님이 저장을 누르지 않은 학교 규칙이라 다시 넣지 않는다.
function historyList(history, memory) {
  const who = h => h.by === '검사' ? '학생 정보나 저장을 누르지 않은 학교 규칙이라 앱이 뺌' : `${h.by === 'AI' ? 'AI가' : '선생님이'} ${h.add ? '더함' : '뺌'}`
  const list = el('ol', '', {className: 'history'})
  list.append(...history.map(h => {
    const item = el('li'), back = !h.add && h.by === 'AI' && !memory.some(m => m.text === h.text) && history.find(o => o.text === h.text) === h
    item.append(el('small', `${new Date(h.at).toLocaleString('ko-KR', {month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit'})} · ${who(h)}`), el('p', h.add ? h.text : ''),
      ...(back ? [el('button', '다시 넣기', {type: 'button', onclick: () => quiet(call('restoreMemory', {text: h.text}).then(() => { notice('다시 넣었습니다.'); return showLearned(true) }))})] : []))
    if (!h.add && h.text) item.querySelector('p').append(el('del', h.text)) // 뺀 것은 줄을 그어 보인다. 검사가 뺀 것은 글을 남기지 않는다
    return item
  }))
  return list
}
$('take').onclick = () => quiet(call('takeSkill').then(item => { if (!item) return; reading = [item.kind, item.id, item.text, item.mark, true].join('/'); notice(`꺼 둔 채로 넣었습니다. 읽어 보고 켜기를 누르면 씁니다.${item.found.length ? ` 사람 이름일 수 있는 말: ${item.found.slice(0, 8).join(', ')}` : ''}`); return showLearned(true) }))
// 여러 일에서 만든 문서를 한곳에 모은다. 프로젝트별로, 새로 고친 것부터 보인다. 누르면 그 일에서 문서를 연다.
let toolsOnly = false // 메뉴의 "내 도구"로 열면 도구만 보인다
function showDocs(again) {
  const box = $('docs'), words = box.querySelector('.find').value.toLowerCase().split(/\s+/).filter(Boolean), groups = new Map()
  if (again && !box.open) return
  const what = toolsOnly ? '도구' : '문서'
  box.querySelector('.find').placeholder = `${what}, 일, 프로젝트 이름으로 찾기`
  box.querySelector('h1').textContent = toolsOnly ? '내 도구' : '만든 문서'; box.querySelector('section > p').textContent = toolsOnly ? '필요한 화면을 말로 만들어 씁니다. 누르면 만든 일에서 열리고 거기서 말로 고칩니다. 자주 쓰는 도구는 왼쪽 "+ 페이지 붙이기"로 붙여 둡니다.' : '여러 일에서 만든 문서입니다. 누르면 그 일에서 문서를 엽니다.'
  const all = works.flatMap(w => w.documents.filter(d => !toolsOnly || isTool(d.name)).map(d => ({w, d, at: d.versions.at(-1).at}))).sort((a, b) => b.at.localeCompare(a.at))
  const found = all.filter(({w, d}) => words.every(word => [d.name, w.title, w.project].join('\n').toLowerCase().includes(word)))
  for (const item of found) { const key = item.w.project || LOOSE.description; groups.set(key, [...(groups.get(key) || []), item]) }
  box.querySelector('header b').textContent = words.length ? `${what} ${all.length}개 가운데 ${found.length}개` : `${what} ${all.length}개`
  const list = box.querySelector('.list'), held = [...list.querySelectorAll('button')].indexOf(document.activeElement) // 다른 일이 바뀌어 다시 그려도 보던 줄에 초점을 남긴다
  list.replaceChildren(...(toolsOnly && !words.length ? [makeRow()] : []), ...(found.length ? [...groups].flatMap(([name, list]) => [el('h2', name), ...list.map(({w, d, at}) =>
    roomRow(isTool(d.name) ? d.name.replace(/\.html$/i, '') : d.name, [isTool(d.name) && (d.versions.at(-1).about || '화면 도구'), w.title, day(at), d.versions.length > 1 && `버전 ${d.versions.at(-1).n}`].filter(Boolean).join(' · '), false, () => { leave(); choose(w.id, {name: d.name}) }))])
    : [el('p', all.length || words.length && toolsOnly ? `찾는 말이 들어간 ${what}가 없습니다.` : toolsOnly ? '아직 만든 도구가 없습니다. "모둠을 짜고 자리를 바꿔 보는 화면 만들어 줘"처럼 맡기면 여기에 모입니다.' : '아직 만든 문서가 없습니다. 일을 맡기면 만든 문서가 여기에 모입니다.')]))
  if (held >= 0) (list.querySelectorAll('button')[held] || box.querySelector('.back')).focus()
}
$('docs').querySelector('.find').oninput = () => showDocs(true)
$('made').onclick = () => { wanted = 'docs'; toolsOnly = false; $('docs').querySelector('.find').value = ''; showDocs(); enter($('docs')); markMenu() }
$('mine').onclick = () => { wanted = 'docs'; toolsOnly = true; $('docs').querySelector('.find').value = ''; showDocs(); enter($('docs')); markMenu() }
// 내 페이지. 기본 메뉴나 내 도구를 왼쪽 목록에 붙여 두고 바로 연다. 붙인 것과 차례는 이 PC의 페이지.json에 둔다(school.cjs pages).
const baseOf = key => $('menu').querySelector(`#${key}`)
const toolOf = page => works.find(w => w.id === page.key.work)?.documents.find(d => d.name === page.key.name)
const samePage = (a, b) => a.kind === b.kind && (a.kind === 'tool' ? a.key.work === b.key.work && a.key.name === b.key.name : a.key === b.key)
// 저장했으면 true. 못 했으면 알림을 띄우고 목록은 그대로 둔다.
async function keepPages(list, focus) {
  const done = await call('keepPages', {list}).then(kept => { pages = kept; return true }, () => false)
  drawPages(); if (focus) $('mypages').querySelector(`[data-id="${focus}"]`)?.focus()
  if ($('pagepick').open) { detached = await call('detachedPages').catch(() => detached); drawPick() } // 방금 뗀 것도 "떼어 둔 페이지"에 바로 보이게
  return done
}
// 기본 메뉴는 그 화면을 열고, 도구와 견본은 가운데에 페이지로 띄운다. 페이지는 메인 대화 위에 얹혀, 입력창에 쓰면 메인 대화로 간다.
function openPage(page) {
  if (page.kind === 'base') return baseOf(page.key).click()
  closeTool(); leave(); choose(MAIN); paged = page; draw(); drawPages()
  openTool({page: page.id, work: page.kind === 'tool' && toolOf(page) ? page.key.work : null}, page.name)
}
function drawPages() {
  if (naming2) return
  const list = $('mypages'), held = list.contains(document.activeElement) && document.activeElement.closest('[data-id]')?.dataset.id, dotted = held && document.activeElement.className === 'dots' // 다시 그려도 보던 줄에 초점을 남긴다
  list.replaceChildren(...pages.flatMap((page, n) => {
    const gone = page.kind === 'tool' && !toolOf(page) && works.length, row = el('button', '', {type: 'button', onclick: () => openPage(page), draggable: true})
    row.dataset.id = page.id; row.append(el('b', page.name), ...(gone ? [el('small', '만든 일을 지움 · 말로 고칠 수 없음')] : []))
    row.setAttribute('aria-current', !document.querySelector('.room[open]') && (paged?.id === page.id || page.kind === 'tool' && !board && !paged && current === page.key.work && doc === page.key.name))
    row.title = '끌어서 차례를 바꿉니다. 오른쪽 단추로 이름을 바꾸거나 뗍니다'
    // 오른쪽 단추: 위로·아래로·이름 바꾸기·떼기. 키보드로는 메뉴 키(Shift+F10)로 연다.
    const menu = async () => {
      const pick = await call('pageMenu', {first: n === 0, last: n === pages.length - 1, kept: page.kind !== 'base'}).catch(() => '')
      const at = pages.findIndex(p => p.id === page.id)
      if (at < 0) return
      if (pick === 'up' || pick === 'down') { const next = [...pages], to = at + (pick === 'up' ? -1 : 1); [next[at], next[to]] = [next[to], next[at]]; return keepPages(next, page.id) }
      const off = () => { if (paged?.id === page.id) { closeTool(); paged = null; draw() } } // 띄워 둔 그 페이지를 떼면 메인 대화로 돌아간다. 다른 페이지는 그대로 둔다
      if (pick === 'remove') { off(); return keepPages(pages.filter(p => p.id !== page.id)).then(() => $('addpage').focus()) }
      if (pick === 'erase') {
        const left = await call('dropPage', {id: page.id, name: page.name}).catch(() => null) // 닫고 마지막 것을 적은 뒤 지우는 것은 앱이 차례로 한다
        if (left) { off(); pages = left; drawPages(); notice('페이지를 떼고 기록을 지웠습니다.'); $('addpage').focus(); if (!paged && page.kind === 'tool' && current === page.key.work && doc === page.key.name) { shown = ''; draw() } } // 일에서 같은 도구를 띄워 두었으면 빈 기록으로 다시 띄운다
        return
      }
      if (pick !== 'rename') return
      const live = list.querySelector(`[data-id="${page.id}"]`), name = live?.querySelector('b')
      if (!name) return
      // Enter·Esc로 끝내면 그 줄에 초점을 두고, 다른 곳을 눌러 끝내면 초점을 끌어오지 않는다
      const end = (keep, stay) => { if (!naming2) return; naming2 = false; name.contentEditable = 'false'; const text = name.textContent.trim(); if (keep && text && text !== page.name) keepPages(pages.map(p => p.id === page.id ? {...p, name: text} : p), stay && page.id); else { name.textContent = page.name; drawPages(); if (stay) list.querySelector(`[data-id="${page.id}"]`)?.focus() } }
      naming2 = true; name.contentEditable = 'plaintext-only'; name.focus(); getSelection().selectAllChildren(name)
      name.onkeydown = e => { e.stopPropagation(); if ((e.key === 'Enter' || e.key === 'Escape') && !e.isComposing) { e.preventDefault(); end(e.key === 'Enter', true) } }
      name.onkeyup = e => e.preventDefault(); name.onclick = e => e.stopPropagation(); name.onblur = () => end(true)
    }
    row.oncontextmenu = event => { event.preventDefault(); menu() }
    row.ondragstart = event => { event.dataTransfer.setData('text/x-page', page.id); event.dataTransfer.effectAllowed = 'move' }
    const more = dots(page.name, menu); more.dataset.id = page.id
    return [row, more]
  }))
  if (held) (list.querySelector(`${dotted ? '.dots' : ''}[data-id="${held}"]`) || $('addpage')).focus()
  if (paged?.kind === 'tool') $('toolwork').hidden = !toolOf(paged) // 띄운 사이 만든 일을 지웠으면 고치러 갈 곳이 없다
}
// 끌어 놓은 자리의 위아래 절반으로 앞에 놓을지 뒤에 놓을지 정한다.
$('mypages').ondragover = event => { if (event.dataTransfer.types.includes('text/x-page')) { event.preventDefault(); event.dataTransfer.dropEffect = 'move' } }
$('mypages').ondrop = event => {
  const id = event.dataTransfer.getData('text/x-page'), moving = pages.find(p => p.id === id), over = event.target.closest('[data-id]')
  if (!moving || !over || over.dataset.id === id) return
  event.preventDefault()
  const r = over.getBoundingClientRect(), rest = pages.filter(p => p !== moving), at = rest.findIndex(p => p.id === over.dataset.id) + (event.clientY > r.y + r.height / 2 ? 1 : 0)
  keepPages([...rest.slice(0, at), moving, ...rest.slice(at)], id)
}
// 붙일 수 있는 것 한 줄. 이미 붙인 것은 누르면 그 페이지를 열고, 아니면 붙이고 연다.
const keyOf = page => typeof page.key === 'string' ? `${page.kind}:${page.key}` : `${page.key.work}/${page.key.name}`
const pageRow = (page, note) => { const on = pages.find(p => samePage(p, page)); const r = roomRow(page.name, on ? '붙어 있음 · 누르면 엽니다' : note, false, () => on ? (leave(), openPage(on)) : keepPages([...pages, page]).then(done => { const added = done && pages.find(p => samePage(p, page)); if (added) { leave(); openPage(added) } })); r.dataset.at = keyOf(page); return r }
// 말로 새로 만들기. 내 도구와 붙이기 화면에 함께 보인다. 쓰던 글이나 넣은 자료가 있으면 덮지 않는다.
const makeRow = () => {
  const make = el('button', '', {type: 'button', onclick: () => { leave(); $('new').click(); const input = $('input'); if (input.value.trim() || files.length) return; input.value = '화면 도구 만들어 줘. '; input.dispatchEvent(new Event('input')); input.setSelectionRange(input.value.length, input.value.length) }})
  make.dataset.at = 'new'; make.append(el('b', '말로 새로 만들기'), el('small', '새 일에서 어떤 화면이 필요한지 말하면 도구를 만듭니다.')); return make
}
// 붙이기 화면: 내 도구, 말로 새로 만들기, 기본 메뉴.
function drawPick() {
  const box = $('pagepick'), list = box.querySelector('.list')
  const row = pageRow
  const bases = [...$('menu').querySelectorAll('button')].map(b => row({kind: 'base', key: b.id, name: b.textContent}, b.title))
  const tools = works.flatMap(w => w.documents.filter(d => isTool(d.name)).map(d => ({w, d}))).sort((a, b) => b.d.versions.at(-1).at.localeCompare(a.d.versions.at(-1).at))
    .map(({w, d}) => row({kind: 'tool', key: {work: w.id, name: d.name}, name: d.name.replace(/\.html$/i, '')}, [d.versions.at(-1).about, w.title].filter(Boolean).join(' · ')))
  const parked = detached.filter(p => !pages.some(q => q.id === p.id)).map(p => row(p, '뗀 페이지입니다. 적어 둔 기록이 그대로 남아 있습니다.'))
  box.querySelector('header b').textContent = `붙인 페이지 ${pages.length}개`
  const held = list.contains(document.activeElement) && document.activeElement.dataset.at // 다시 그려도 보던 줄에 초점을 남긴다. 줄이 늘어도 같은 것에
  list.replaceChildren(...[...(parked.length ? [el('h2', '떼어 둔 페이지'), ...parked] : []), el('h2', '내 도구'), ...tools, makeRow(), el('h2', '기본 메뉴'), ...bases])
  if (held) (list.querySelector(`[data-at="${CSS.escape(held)}"]`) || box.querySelector('.back')).focus()
}
let detached = [] // 떼었지만 기록이 남은 페이지. 붙이기 화면을 열 때 읽는다
$('addpage').onclick = async () => { wanted = 'pagepick'; detached = await call('detachedPages').catch(() => []); if (wanted !== 'pagepick') return; drawPick(); enter($('pagepick')) }
// 아래 기본 메뉴는 접어 둘 수 있다. 고른 것은 이 PC에 기억한다('1' 접음, '0' 폄).
// 고른 적이 없으면 켤 때 한 번 정한다. 화면이 낮고 지난 일이 있으면 접어 지난 일이 보일 자리를 낸다.
const foldMenu = on => { $('menu').hidden = on; $('foldmenu').setAttribute('aria-expanded', !on) }
const menuFolded = () => { const kept = localStorage.getItem('menuFolded'); return kept ? kept === '1' : works.some(w => w.id !== MAIN) && matchMedia('(max-height: 46rem)').matches }
$('foldmenu').onclick = () => { foldMenu(!$('menu').hidden); localStorage.setItem('menuFolded', $('menu').hidden ? '1' : '0'); if (!$('menu').hidden) $('history').scrollTop = $('history').scrollHeight }
quiet(call('pages').then(list => { pages = list; drawPages() }))
// 맡은 일과 마감. 교사가 적고 고치고 끝낸다. 마감과 같은 날의 학사일정은 받아 둔 것에서 찾아 곁들인다.
let duties = {list: [], year: null}, fixing = '', charging = false
function drawDuties() {
  const box = $('duties'), form = box.querySelector('.quick-duty'), [save, stop] = form.querySelectorAll('button'), today = new Date(), sunday = new Date(today); sunday.setDate(today.getDate() + (7 - today.getDay()) % 7)
  const date = key => new Date(`${key}T00:00`), left = duties.list.filter(d => !d.done).sort((a, b) => (a.due || '9').localeCompare(b.due || '9')), done = duties.list.filter(d => d.done).sort((a, b) => b.done.localeCompare(a.done))
  const group = d => !d.due ? '마감을 정하지 않은 일' : d.due < dayKey(today) ? '마감이 지난 일' : d.due <= dayKey(sunday) ? '이번 주' : date(d.due).toLocaleDateString('ko-KR', {year: 'numeric', month: 'long'})
  const act = (text, d, onclick) => { const button = el('button', text, {type: 'button', onclick, ariaLabel: `${d.text} ${text}`}); button.dataset.at = `${d.id}/${text}`; return button }, change = job => quiet(job.catch(() => {}).then(showDuties)) // 하지 못했으면 표시를 저장된 대로 되돌린다
  const row = d => {
    const line = el('div'), check = el('input', '', {type: 'checkbox', checked: Boolean(d.done), onchange: () => change(call('keepDuty', {id: d.id, done: check.checked}))}), name = el('label'), days = d.due ? Math.round((date(d.due) - new Date().setHours(0, 0, 0, 0)) / 864e5) : 0
    const events = d.due && !d.done ? [...new Set((duties.year?.events || []).filter(e => e.day === d.due && !PLAIN.includes(e.name)).map(e => e.name))] : []
    name.append(check, el('b', d.text)); check.setAttribute('aria-label', `${d.text} 끝냄`); check.dataset.at = d.id
    // 맡기기는 메인 대화의 쓰던 글 뒤에 적어만 둔다. 무엇을 해 달라고 할지는 교사가 덧붙여 보낸다.
    const hand = () => handOver(d)
    line.append(name, ...(d.done ? [] : [act('맡기기', d, hand)]), act('고치기', d, () => { fixing = d.id; $('duty').value = d.text; $('due').value = d.due; drawDuties(); $('duty').focus() }), act('지우기', d, () => change(call('dropDuty', d))),
      ...(d.done ? [el('small', `${day(d.done)} 끝냄`)] : d.due ? [el('small', `${date(d.due).toLocaleDateString('ko-KR', {month: 'long', day: 'numeric', weekday: 'short'})} · ${['오늘', '내일'][days] || (days > 0 ? `${days}일 남음` : `${-days}일 지남`)}`)] : []),
      ...(events.length ? [el('small', `같은 날 학사일정: ${events.join(', ')}`)] : []))
    return line
  }
  if (fixing && !duties.list.some(d => d.id === fixing)) { fixing = ''; form.reset() } // 고치던 일을 지웠다
  save.textContent = fixing ? '고쳐 적기' : '적어 두기'; stop.hidden = !fixing
  box.querySelector('header b').textContent = `남은 일 ${left.length}개`
  const groups = new Map(), old = el('details'); for (const d of left) groups.set(group(d), [...(groups.get(group(d)) || []), d])
  old.append(el('summary', `끝낸 일 ${done.length}개`), ...done.map(row)); old.open = box.querySelector('details')?.open
  const list = box.querySelector('.list'), held = list.contains(document.activeElement) && (document.activeElement.dataset.at || 'summary') // 다시 그려도 보던 일의 같은 단추에 초점을 남긴다
  list.replaceChildren(...[...(left.length ? [...groups].flatMap(([name, list]) => [el('h2', name), ...list.map(row)]) : [el('p', done.length ? '남은 일이 없습니다.' : '아직 적어 둔 일이 없습니다. 위에 맡은 일과 마감을 적으면 날짜순으로 모입니다.')]), ...(done.length ? [old] : [])])
  if (held) { const to = list.querySelector(held === 'summary' ? held : `[data-at="${held}"]`); (to?.checkVisibility() ? to : list.querySelector('summary') || box.querySelector('.back')).focus() }
}
// 업무분장. 교사가 적은 글 그대로 보이고, 고치는 동안에는 다시 그려도 쓰던 글을 건드리지 않는다.
function drawCharge() {
  const box = $('duties').querySelector('.charge'), open = box.querySelector('header button'), text = duties.charge || ''
  box.querySelector('form').hidden = !charging; open.hidden = charging; box.querySelector('p').hidden = charging || !text
  box.querySelector('p').textContent = text; open.textContent = text ? '고치기' : '적기'; open.setAttribute('aria-label', `업무분장 ${open.textContent}`)
}
const gotDuties = got => { if (charging && got.charge !== duties.charge) notice('업무분장이 바뀌었습니다. 쓰시던 글을 적으면 방금 바뀐 것이 사라집니다.', true); duties = got }
const showDuties = async () => { gotDuties(await call('duties')); if ($('duties').open || wanted === 'duties') { drawDuties(); drawCharge() } enter($('duties')) }
{
  const form = $('duties').querySelector('.quick-duty'), clear = () => { fixing = ''; form.reset(); drawDuties() }
  form.onsubmit = event => { event.preventDefault(); const save = form.querySelector('button'); if (save.disabled) return; save.disabled = true; quiet(call('keepDuty', {...(fixing && {id: fixing}), text: $('duty').value, due: $('due').value}).then(() => { fixing = ''; form.reset(); $('duty').focus(); return showDuties() }).finally(() => { save.disabled = false })) }
  form.querySelector('.folder').onclick = clear
  const box = $('duties').querySelector('.charge'), write = box.querySelector('form'), [save, stop] = write.querySelectorAll('.row button'), [table, find, rows] = ['.table', '[type=search]', '.rows'].map(s => write.querySelector(s)), open = box.querySelector('header button')
  const close = () => { charging = false; find.hidden = rows.hidden = true; rows.replaceChildren(); find.value = ''; drawCharge(); open.focus() }
  open.onclick = () => { charging = true; $('charge').value = duties.charge || ''; drawCharge(); $('charge').focus() }
  write.onsubmit = event => { event.preventDefault(); if (save.disabled) return; save.disabled = true; quiet(call('keepCharge', $('charge').value).then(async () => { duties = await call('duties'); close() }).finally(() => { save.disabled = false })) }
  stop.onclick = close
  // 업무분장표는 이 PC에서 읽는다. 누른 줄만 쓰던 글 뒤에 붙고, 동료의 줄은 어디에도 적지 않는다.
  table.onclick = () => { table.disabled = true; table.textContent = '읽는 중'; quiet(call('readCharge').then(list => {
    if (!list || !charging) return // 읽는 동안 닫았다
    rows.replaceChildren(...list.map(({place, name, text}) => { const line = el('button', '', {type: 'button', onclick: () => { $('charge').value = [$('charge').value.trim(), [place, text].filter(Boolean).join('\n')].filter(Boolean).join('\n\n'); line.disabled = true } }); line.append(el('b', [place, name].filter(Boolean).join(' · ')), el('small', text)); return line }))
    find.hidden = rows.hidden = false; find.value = ''; find.focus()
  }).finally(() => { table.disabled = false; table.textContent = '업무분장표에서 고르기' })) }
  find.oninput = () => { for (const line of rows.children) line.hidden = !line.textContent.replace(/\s/g, '').includes(find.value.replace(/\s/g, '')) }
  find.onkeydown = event => { if (event.key === 'Enter') event.preventDefault() } // 찾는 말에서 Enter가 적어 두기를 누르지 않게 한다
  $('term').onclick = () => { wanted = 'duties'; quiet(showDuties()) }
}
// 예약한 일. 때는 엔진의 예약이 재고, 때가 되면 적어 둔 글로 새 일을 연다. 짜임은 맡은 일 화면을 따른다.
let timed = [], retiming = '', unarmed = false
function drawTimed() {
  const box = $('timed'), form = box.querySelector('form'), [save, stop] = form.querySelectorAll('button'), kind = $('tkind').value
  $('tdays').hidden = kind !== 'weekly'; $('tdate').hidden = $('tdate').previousElementSibling.hidden = kind !== 'once'; $('tdate').required = kind === 'once'
  save.textContent = retiming ? '고쳐 두기' : '예약하기'; stop.hidden = !retiming
  const on = timed.filter(s => s.on), act = (text, s, onclick) => { const button = el('button', text, {type: 'button', onclick, ariaLabel: `${s.text} ${text}`}); button.dataset.at = `${s.id}/${text}`; return button }
  const change = job => quiet(job.catch(() => {}).then(showTimed)), when = at => new Date(at).toLocaleString('ko-KR', {month: 'long', day: 'numeric', weekday: 'short', hour: 'numeric', minute: '2-digit'})
  const edit = s => { retiming = s.id; $('tdo').value = s.text; $('tkind').value = s.kind; $('ttime').value = s.time; $('tdate').value = s.date; $('twith').checked = s.with; $('tprotect').checked = s.protect; for (const day of $('tdays').querySelectorAll('input')) day.checked = s.days.includes(Number(day.value)); drawTimed(); $('tdo').focus() }
  const row = s => {
    const line = el('div'), name = el('label'), past = s.kind === 'once' && !s.next, last = (s.runs || []).findLast(run => works.some(w => w.id === run.work))
    const status = s.needsReview
      ? `${s.on ? '' : '꺼 둠 · '}확인 필요 · 고치기를 눌러 ${past ? '새 시간을 정하고 확인해 주세요' : s.on ? '확인하면 다시 돕니다' : '확인해 주세요'}`
      : past ? '끝남' : s.on ? `다음 ${when(s.next)}` : '꺼 둠'
    const check = el('input', '', {type: 'checkbox', checked: s.on, disabled: past, onchange: () => change(call('toggleTimed', {id: s.id, on: check.checked}))})
    check.setAttribute('aria-label', `${s.text} 켜기`); check.dataset.at = s.id; name.append(check, el('b', s.text))
    line.append(name, ...(last ? [act('지난 결과', s, () => { leave(); choose(last.work) })] : [el('span')]), act('고치기', s, () => edit(s)), act('지우기', s, () => change(call('dropTimed', s))),
      el('small', `${s.told} · ${status}${last ? ` · 지난번 ${when(last.at)}` : ''}${s.with ? ' · 학교 양식과 자료도 봄' : ''}${s.protect ? '' : ' · 개인정보 보호 끔'}`))
    return line
  }
  if (retiming && !timed.some(s => s.id === retiming)) { retiming = ''; form.reset() }
  box.querySelector('header b').textContent = `켜 둔 일 ${on.length}개` + (unarmed && on.length ? ' · 이 시간에 시작하도록 예약하지 못했습니다. 아테나를 다시 켜 주세요.' : '')
  const list = box.querySelector('.list'), held = list.contains(document.activeElement) && document.activeElement.dataset.at
  list.replaceChildren(...(timed.length ? timed.map(row) : [el('p', '아직 예약한 일이 없습니다. 왼쪽에 할 일과 시간을 적으면 그때 아테나가 맡아 합니다.')]))
  if (held) (list.querySelector(`[data-at="${held}"]`) || box.querySelector('.back')).focus()
}
const showTimed = async () => { const got = await call('timed'); timed = got.list; unarmed = got.unarmed; if ($('timed').open || wanted === 'timed') drawTimed(); enter($('timed')) }
{
  const form = $('timed').querySelector('form'), clear = () => { retiming = ''; form.reset(); drawTimed() }
  $('tkind').onchange = drawTimed
  form.onsubmit = async event => {
    event.preventDefault(); const save = form.querySelector('button'); if (save.disabled) return; save.disabled = true
    const old = timed.find(s => s.id === retiming), text = $('tdo').value.trim(), protect = $('tprotect').checked
    const ended = old?.kind === 'once' && new Date(`${old.date}T${old.time}`) <= new Date() // 때가 지나 끝난 한 번짜리만 새 시간으로 다시 켠다. 아직 오지 않은 것은 꺼 둔 대로 둔다
    const ask = {...(old && {id: old.id, on: old.on || ended}), text, kind: $('tkind').value, time: $('ttime').value, date: $('tdate').value, days: [...$('tdays').querySelectorAll(':checked')].map(day => Number(day.value)), with: $('twith').checked, protect}
    try {
      const seen = protect ? await review({text, files: []}, {scheduled: true, hide: old?.hide?.slice(), free: old?.free?.slice()}) : {}
      if (!seen) return
      await call('keepTimed', {...ask, ...seen})
      retiming = ''; form.reset(); $('tdo').focus(); await showTimed()
    } catch { /* 알림은 이미 띄웠다 */ } finally { save.disabled = false }
  }
  form.querySelector('.folder').onclick = clear
  $('later').onclick = () => { wanted = 'timed'; quiet(showTimed()) }
}
let looking = null
async function showForms(again) {
  if (!again) wanted = 'forms'
  quiet(drawShelf(true)) // 양식을 넣고 뺐으면 입력칸의 수도 맞춘다
  const all = await call('forms'), list = all.filter(f => !f.pending), box = $('forms'), [head, drop] = box.querySelector('header').children
  if (again && !box.open) return
  const key = f => (f.shared ? '공통 자료/' : '') + f.name, seen = list.find(f => key(f) === looking) // 양식과 공통 자료는 이름이 같을 수 있다
  if (!seen) { looking = null; box.querySelector('iframe').hidden = true }
  const row = form => {
    const name = roomRow(form.name, '', key(form) === looking, () => quiet(lookAt(form.name, form.shared)))
    if (form.sensitive) name.append(el('small', '상담, 학교폭력, 건강처럼 민감한 내용이 있습니다.'))
    if (form.found.length) name.append(el('small', `이름이나 연락처로 보이는 말이 있습니다: ${form.found.slice(0, 3).join(', ')}${form.found.length > 3 ? ' 등' : ''}. ${$('protect').checked ? '보낼 때 가려 보냅니다.' : '개인정보 보호를 끈 일에는 그대로 보냅니다.'}`))
    if (form.unchecked) name.append(el('small', '학교 AI로 전부 확인하지 못했습니다. 다시 넣으면 다시 확인합니다.'))
    return name
  }
  const forms = list.filter(f => !f.shared), shared = list.filter(f => f.shared)
  const pending = all.filter(f => f.pending).map(({name, kit}) => {
    const row = el('div', '', {className: 'row'})
    row.append(roomRow(name, '눌러서 양식과 설정 확인하기', false, async () => {
      const seen = await review({kit}, {keep: `“${name}” 양식을 학교 양식`})
      if (seen) quiet(call('addKit', {kit, hide: seen.hide, seal: seen.seal}).then(() => lookAt(name)).finally(() => showForms(true)))
    }), el('button', '빼기', {type: 'button', ariaLabel: name + ' 등록 취소', onclick: () => quiet(call('dropForm', {name, pending: true}).finally(() => showForms(true)))}))
    return row
  })
  fill(box.querySelector('.list'), all.length ? [...(pending.length ? [el('h2', '넣기 전 확인'), ...pending, ...(forms.length ? [el('h2', '넣어 둔 양식')] : [])] : []), ...forms.map(row), ...(shared.length ? [el('h2', '공통 자료'), ...shared.map(row)] : [])] : [el('p', '아직 없습니다.')])
  const name = seen?.name // 제목에 보이는 것만 뺀다
  box.querySelector('header').hidden = !name; head.textContent = name; drop.disabled = false
  drop.onclick = () => { drop.disabled = true; quiet(call('dropForm', {name, shared: seen.shared}).finally(() => showForms(true))) }
  enter(box)
  if (!looking && list.length) quiet(lookAt(list[0].name, list[0].shared))
}
async function lookAt(name, shared = false) {
  const frame = $('forms').querySelector('iframe'), mine = (shared ? '공통 자료/' : '') + name
  looking = mine; frame.hidden = true; quiet(showForms(true))
  const html = await call('viewForm', {name, shared})
  if (looking !== mine) return
  frame.onload = () => { const inside = frame.contentDocument; inside.head.append(Object.assign(inside.createElement('style'), {textContent: '* { scrollbar-width: thin; scrollbar-color: #838b88 transparent; }'})); fit(inside); inside.addEventListener('keydown', event => { if (event.key === 'Escape') back() }); inside.addEventListener('click', event => { event.preventDefault(); const tab = event.target.closest('[data-sheet]'); if (tab) flip(frame, tab.dataset.sheet) }); zoom(frame); paging(inside) }
  frame.hidden = false; frame.srcdoc = html
}
// 학생 명단. 파일을 읽은 것을 먼저 보이고, 교사가 넣으라고 한 것만 넣는다. 고른 명단의 이름은 오른쪽에 보인다.
let listing = null, read = null
async function showRoster(again) {
  if (!again) { wanted = 'roster'; read = null }
  const {lists, words} = await call('roster'), box = $('roster'), [head, drop] = box.querySelector('header').children, page = box.querySelector('article')
  if (again && !box.open) return
  const year = new Date().getFullYear() - (new Date().getMonth() < 2), seen = read || lists.find(l => l.id === listing) || lists[0]
  listing = seen?.id
  const row = list => roomRow(list.name, `${list.group ? list.group + ', ' : ''}${list.people.length}명, ${list.year}학년도${list.year < year ? '. 지난 학년도 명단입니다. 올해 것을 넣고 이것은 빼 주세요.' : ''}`, list === seen, () => { read = null; listing = list.id; quiet(showRoster(true)) })
  const word = text => { const line = el('div', text), out = el('button', '빼기', {type: 'button', className: 'folder', onclick: () => quiet(call('rosterWord', {word: text, on: false}).finally(() => showRoster(true)))}); line.append(' ', out); return line }
  fill(box.querySelector('.list'), lists.length || words.length ? [...lists.map(row), ...(words.length ? [el('h2', '직접 넣은 말'), ...words.map(word)] : [])] : [el('p', '아직 없습니다.')])
  box.querySelector('header').hidden = page.hidden = !seen
  if (seen) {
    head.textContent = read ? `${seen.name}에서 ${seen.people.length}명을 읽었습니다. 맞으면 넣어 주세요.` : seen.name
    drop.textContent = read ? '이 명단 넣기' : '빼기'; drop.disabled = false
    drop.onclick = () => { drop.disabled = true; quiet((read ? call('keepRoster', {id: seen.id}).then(({replaced}) => { read = null; notice(`${replaced ? '같은 이름의 명단을 새것으로 바꿨습니다. ' : ''}다음에 보낼 때부터 이 이름들을 가려 보냅니다. 이미 보낸 내용은 되돌릴 수 없습니다.`) }) : call('dropRoster', {id: seen.id, name: seen.name})).finally(() => showRoster(true))) }
    page.replaceChildren(...(seen.skipped?.length ? [el('p', `이름으로 읽지 못해 뺀 칸: ${seen.skipped.join(', ')}`)] : []), seen.people.map(p => [p.no, p.name, p.number].filter(Boolean).join(' ')).join('\n'))
  }
  enter(box)
}
$('names').onclick = () => quiet(showRoster())
$('addroster').onclick = async () => {
  $('addroster').disabled = true; $('addroster').textContent = '읽는 중'
  try { read = await call('addRoster') || read } catch { /* 알림은 이미 띄웠다. */ }
  $('addroster').disabled = false; $('addroster').textContent = '명단 넣기'
  quiet(showRoster(true))
}
$('roster').querySelector('form').onsubmit = event => {
  event.preventDefault()
  const input = event.target.querySelector('input'), word = input.value.trim()
  if (word) quiet(call('rosterWord', {word}).then(() => { input.value = ''; notice(`다음에 보낼 때부터 "${word}"도 가려 보냅니다.`) }).finally(() => showRoster(true)))
}
// 학교 양식과 공통 자료는 하나씩 가린 사본을 보이고 교사가 확인한 것만 넣는다.
for (const form of [true, false]) {
  const button = $(form ? 'addforms' : 'addshared'), label = button.textContent
  button.onclick = async () => {
    button.disabled = true
    try {
      for (const file of await call(form ? 'pickForms' : 'pick')) {
        const seen = await review({files: [file], text: ''}, {keep: form ? '학교 양식' : '공통 자료'})
        if (!seen) continue
        button.textContent = '넣는 중'
        const done = await call('addShared', {file, form, hide: seen.hide, seal: seen.seal}).catch(() => null)
        button.textContent = label
        if (done) {
          notice(done.replaced ? `같은 이름의 ${form ? '양식을' : '자료를'} 새것으로 바꿨습니다. ${done.name}` : `${done.name} 파일을 넣어 두었습니다.`)
          await lookAt(done.name, !form)
        }
      }
    } catch { /* 알림은 이미 띄웠다. */ }
    button.disabled = false; button.textContent = label
    quiet(showForms(true))
  }
}
// 일요일에는 다음 날부터의 주를 보여 준다.
let clock = null, weeksAway = 0
function drawTimetable() {
  const box = $('timetable'), select = box.querySelector('select'), table = box.querySelector('table'), head = box.querySelector('header'), monday = mondayOf(new Date(), weeksAway), week = clock.weeks.find(w => w.monday === dayKey(monday))
  box.querySelector('p').textContent = clock.error ? clock.error : !clock.found ? (clock.picked ? '고른 폴더에서 시간표를 찾지 못했습니다. 알리미를 설치한 폴더를 다시 골라 주세요.' : '이 PC에서 컴시간알리미를 찾지 못했습니다. 설치하면 자동으로 연결되고 다른 곳에 설치했으면 폴더를 골라 주세요.')
    : !clock.teacher ? '이름을 고르면 시간표가 보이고 아테나도 선생님의 수업과 빈 시간을 알고 일합니다.'
    : !clock.teachers.includes(clock.teacher) ? `시간표에 ${clock.teacher} 선생님이 없습니다. 이름을 다시 골라 주세요.`
    : `컴시간알리미가 ${when(clock.at)}에 받은 시간표입니다.`
  select.hidden = !clock.teachers.length; head.hidden = !clock.weeks.length; head.firstChild.textContent = `${monday.getMonth() + 1}월 ${monday.getDate()}일 주`; head.children[2].setAttribute('aria-current', !weeksAway)
  select.replaceChildren(el('option', '이름 고르기', {value: ''}), ...clock.teachers.map(name => el('option', name, {value: name}))); select.value = clock.teachers.includes(clock.teacher) ? clock.teacher : ''
  table.hidden = !clock.weeks.length; box.querySelector('.list').replaceChildren()
  if (!week?.known) { const row = el('tr'); row.append(el('td', `${monday.getMonth() + 1}월 ${monday.getDate()}일 주의 시간표는 아직 없습니다.`)); table.replaceChildren(row); return }
  const thead = el('thead'), top = el('tr'), body = el('tbody'), today = dayKey(new Date())
  const dates = [0, 1, 2, 3, 4].map(n => { const d = new Date(monday); d.setDate(d.getDate() + n); return d })
  top.append(el('th'), ...dates.map((d, n) => el('th', `${'월화수목금'[n]} ${d.getMonth() + 1}/${d.getDate()}`, {className: dayKey(d) === today ? 'today' : ''}))); thead.append(top)
  for (let period = 1; period <= week.periods; period++) {
    const row = el('tr'); row.append(el('th', period), ...dates.map((d, n) => lessonCell(week, d, n, period)))
    body.append(row)
  }
  table.replaceChildren(thead, body)
  drawMoves(week, dates)
}
// 시간표 한 칸. 시간표 화면과 오늘 화면이 같이 쓴다.
function lessonCell(week, d, n, period, weeks = clock.weeks) { // weeks: 옮겨 간 자리를 찾을 받아 둔 모든 주
  const lesson = week.lessons.find(l => l.day === n + 1 && l.period === period), cell = el('td', lesson?.subject, {className: dayKey(d) === dayKey(new Date()) ? 'today' : ''})
  if (lesson) cell.append(el('small', lesson.class))
  if (lesson?.gone) { const to = movedTo(d, lesson, weeks); cell.classList.add('gone'); cell.append(el('small', to ? `${to[0]}월 ${to[1]}일 ${to[2]}교시로` : '빠짐')) }
  if (lesson?.from) { cell.classList.add('moved'); cell.append(el('small', `${lesson.from[0]}월 ${lesson.from[1]}일 ${lesson.from[2]}교시에서`)) }
  if (!lesson && period > week.hours[n]) cell.classList.add('closed')
  return cell
}
// 받아 둔 모든 주에서 자리를 옮긴 수업. from은 [월, 일, 교시]
const movedLessons = (weeks = clock.weeks) => weeks.flatMap(week => week.lessons.filter(l => l.from).map(l => { const d = new Date(`${week.monday}T00:00`); d.setDate(d.getDate() + l.day - 1); return {...l, to: [d.getMonth() + 1, d.getDate(), l.period]} }))
const movedTo = (d, l, weeks) => movedLessons(weeks).find(m => m.from.join() === [d.getMonth() + 1, d.getDate(), l.period].join() && m.subject === l.subject && m.class === l.class)?.to
// 이 주에 바뀐 수업을 글로 모은다.
function drawMoves(week, dates) {
  const nth = ([month, date]) => dates.findIndex(d => d.getMonth() + 1 === month && d.getDate() === date)
  const spot = at => `${nth(at) < 0 ? `${at[0]}월 ${at[1]}일` : `${'월화수목금'[nth(at)]}요일`} ${at[2]}교시`
  const moves = [...movedLessons().filter(m => nth(m.to) >= 0 || nth(m.from) >= 0).map(m => [m, `${spot(m.from)}에서 ${spot(m.to)}로 옮겨 ${nth(m.to) < 0 ? '갔습니다' : '왔습니다'}.`]),
    ...week.lessons.filter(l => l.gone && !movedTo(dates[l.day - 1], l)).map(l => [l, `${'월화수목금'[l.day - 1]}요일 ${l.period}교시가 빠졌습니다.`])]
  if (moves.length) $('timetable').querySelector('.list').append(el('h2', weeksAway ? '이 주에 바뀐 수업' : '이번 주에 바뀐 수업'), ...moves.map(([l, text]) => { const row = el('div'); row.append(el('b', `${l.subject} ${l.class}`), el('small', text)); return row }))
}
let asked = 0
async function showTimetable(next, opening) {
  if (opening) wanted = 'timetable'
  const turn = ++asked, found = await next
  if (turn !== asked || !opening && !$('timetable').open) return // 나중에 고른 것만 보인다
  clock = found; drawTimetable(); enter($('timetable'))
}
{
  const [back, now, ahead] = $('timetable').querySelectorAll('header button')
  back.onclick = () => { weeksAway--; drawTimetable() }; now.onclick = () => { weeksAway = 0; drawTimetable() }; ahead.onclick = () => { weeksAway++; drawTimetable() }
  $('timetable').querySelector('.folder').onclick = () => quiet(showTimetable(call('alrimi')))
  $('timetable').querySelector('select').onchange = event => quiet(showTimetable(call('teacher', {teacher: event.target.value})))
  $('clock').onclick = () => { weeksAway = 0; quiet(showTimetable(call('timetable'), true)) }
}
// 나이스 학사일정. year가 비어 있으면 받는 중이고, seeking이면 인증키와 학교를 다시 고르는 중이다.
// 맡은 일을 메인 대화의 쓰던 글 뒤에 적어만 둔다. 무엇을 해 달라고 할지는 교사가 덧붙여 보낸다.
function handOver(d) {
  leave(); choose(MAIN)
  const was = $('input').value
  $('input').value = was + (was && !/\s$/.test(was) ? ' ' : '') + d.text + (d.due ? ` (마감 ${new Date(`${d.due}T00:00`).toLocaleDateString('ko-KR', {year: 'numeric', month: 'long', day: 'numeric'})})` : '')
  $('input').dispatchEvent(new Event('input')); $('input').focus()
}
// 오늘. 앱을 켜면 먼저 보인다. 이 PC에 받아 둔 시간표, 학사일정, 맡은 일과 기다리는 것으로만 그리고 AI는 부르지 않는다.
// 입력칸은 그대로 아래에 있고, 보내면 메인 대화로 넘어간다. 먼저 말을 걸거나 알림을 띄우지 않는다.
function showBoard(focus = true) { board = false; paged = null; leave(); $('seek').hidden = true; $('seeker').setAttribute('aria-expanded', false); lookFor() // 오늘 화면에는 찾을 대화가 없어 찾기 칸을 닫는다
  choose(MAIN); board = true; draw(); quiet(loadBoard()); if (focus) $('board').querySelector('h1').focus() }
async function loadBoard() { const next = await call('today'); desk = next; loaded = Date.now(); if (board) drawBoard() }
const clockText = time => time.replace(/^0/, '')
const lessonText = l => `${l.lesson.period}교시 ${l.lesson.class} ${l.lesson.subject}`.trim()
const dateText = key => new Date(`${key}T00:00`).toLocaleDateString('ko-KR', {month: 'long', day: 'numeric', weekday: 'short'})
function drawBoard() {
  const box = $('board'), now = new Date(), today = dayKey(now), [line, title, more] = box.querySelector('header').children, clock = desk?.clock, bells = bellsOf(desk?.bells).starts
  const ready = clock?.found && !clock.error && clock.teachers?.includes(clock.teacher), at = ready ? lessonsAt(clock.weeks, desk.bells, now) : {timed: false}
  const link = (text, onclick) => el('button', text, {type: 'button', onclick})
  const openClock = () => $('clock').click(), openBells = () => drawBells()
  line.textContent = [now.toLocaleDateString('ko-KR', {month: 'long', day: 'numeric', weekday: 'long'}), now.toLocaleTimeString('ko-KR', {hour: 'numeric', minute: '2-digit'}), at.now && `지금 ${lessonText(at.now)}`].filter(Boolean).join(' · ')
  // 맨 위 한 줄. 교시 시각을 적지 않았으면 어느 수업이 지났는지 알 수 없어 다음 수업을 말하지 않는다.
  if (at.timed && at.next) {
    const left = at.next.day === today && (Number(at.next.start.slice(0, -3)) * 60 + Number(at.next.start.slice(-2))) - (now.getHours() * 60 + now.getMinutes())
    title.replaceChildren(`다음 수업 ${at.next.day === today ? '' : dateText(at.next.day) + ' '}${lessonText(at.next)}${at.next.start ? ` · ${clockText(at.next.start)} 시작` : ''}`, ...(left ? [' ', el('em', `(${left >= 60 ? `${Math.floor(left / 60)}시간 ${left % 60 ? `${left % 60}분 ` : ''}` : `${left}분 `}뒤)`)] : []))
  } else title.textContent = at.timed ? '받아 둔 시간표에 남은 수업이 없습니다' : desk ? '오늘' : ''
  more.replaceChildren(...(ready && !at.timed ? ['교시마다 시작 시각을 적으면 지금 수업과 다음 수업을 알려 드립니다.', link('교시 시각 적기', openBells)] : []))
  // 이번 주 시간표. 일요일에는 다음 주를 보인다.
  const monday = mondayOf(now), week = ready && clock.weeks.find(w => w.monday === dayKey(monday)), head = el('h2', '이번 주 시간표')
  head.append(el('span', '', {}))
  head.lastChild.append(...(ready ? [link('교시 시각', openBells), ' ', link('시간표 열기', openClock)] : []))
  const weekBox = [head]
  if (week?.known) {
    const dates = [0, 1, 2, 3, 4].map(n => { const d = new Date(monday); d.setDate(d.getDate() + n); return d }), table = el('table'), thead = el('thead'), top = el('tr'), body = el('tbody')
    top.append(el('th'), ...dates.map((d, n) => el('th', `${'월화수목금'[n]} ${d.getMonth() + 1}/${d.getDate()}`, {className: dayKey(d) === today ? 'today' : ''}))); thead.append(top)
    for (let period = 1; period <= week.periods; period++) {
      const row = el('tr'), th = el('th', period); if (bells[period - 1]) th.append(el('small', clockText(bells[period - 1])))
      row.append(th, ...dates.map((d, n) => {
        const cell = lessonCell(week, d, n, period, clock.weeks), key = dayKey(d)
        if (at.now?.day === key && at.now.lesson.period === period) cell.append(el('small', '지금'))
        if (at.next?.day === key && at.next.lesson.period === period) cell.classList.add('next')
        return cell
      }))
      body.append(row)
    }
    table.append(thead, body); weekBox.push(table, el('small', `컴시간알리미가 ${when(clock.at)}에 받은 시간표`))
  } else if (ready) weekBox.push(el('p', '이번 주 시간표는 아직 받지 않았습니다.'))
  else if (desk) { const p = el('p', clock?.error || '시간표를 연결하면 이번 주 수업과 다음 수업이 여기에 보입니다. '); p.append(link('시간표 열기', openClock)); weekBox.push(p) }
  // 오른쪽: 이번 주 학교 일정과 챙길 것.
  const sunday = new Date(monday); sunday.setDate(monday.getDate() + 6)
  const from = dayKey(monday) > today ? dayKey(monday) : today // 일요일에는 시간표처럼 다음 주를 보인다
  const events = (desk?.year?.events || []).filter(e => e.day >= from && e.day <= dayKey(sunday) && !PLAIN.includes(e.name))
  const row = (kind, name, note, button, fail) => { const box = el('div'); box.append(el('small', kind, {className: `kind${fail ? ' fail' : ''}`}), el('b', name), ...(note ? [el('small', note)] : []), ...(button ? [button] : [])); return box }
  const yearHead = el('h2', '이번 주 학교 일정'); yearHead.append(link('학사일정 열기', () => $('year').click()))
  const yearList = el('div'); yearList.append(...(!desk?.year ? [el('p', '학사일정을 받아 두면 여기에 보입니다.')] : events.length ? events.map(e => row(e.day === today ? '오늘' : dateText(e.day), e.name, [e.grades?.length && gradesOf(e), e.note].filter(Boolean).join(' · '))) : [el('p', '남은 학교 일정이 없습니다.')]))
  // 챙길 것: 선생님을 기다리는 것은 그 일로, 마감이 사흘 안인 맡은 일은 맡기기로, 오늘 예약한 일은 결과로 잇는다.
  const care = [], days = key => Math.round((new Date(`${key}T00:00`) - new Date(now).setHours(0, 0, 0, 0)) / 864e5)
  for (const h of held) { const {w} = h, todo = todoOf(h); if (todo) care.push(row('기다리는 것', nameIn(w), todo, link('열어 보기', () => { if (w.id === MAIN) { side = 'waits'; draw() } else choose(w.id) }), Boolean(h.failed))) }
  // 끝났는데 아직 열어 보지 않은 일. 기다리는 것이나 예약한 일로 이미 보이는 일은 빼고, 최근 것 다섯까지.
  const listed = new Set([...held.map(h => h.w.id), ...works.filter(w => w.timed && dayKey(new Date(w.created)) === today).map(w => w.id)])
  for (const w of works.filter(w => !listed.has(w.id) && isNew(w)).slice(0, 5)) { listed.add(w.id); care.push(row('새 답', nameIn(w), day(w.updated), link('열어 보기', () => choose(w.id)), w.state === 'failed')) }
  // 마지막으로 보던 일. 앱을 켤 때 저절로 열지 않고(오늘이 먼저) 한 번 눌러 잇는다.
  const last = works.find(w => w.id === lastWork)
  if (last && !listed.has(last.id)) care.push(row('이어서 하기', last.title, `${day(last.updated)} 마지막으로 본 일`, link('열기', () => choose(last.id))))
  // 오늘과 내일 바뀐 수업. 맡기기는 바뀐 것을 입력칸에 적어만 둔다.
  if (ready) for (const week of clock.weeks) for (const l of week.lessons.filter(l => l.gone || l.from)) {
    const d = new Date(`${week.monday}T00:00`); d.setDate(d.getDate() + l.day - 1); const n = days(dayKey(d)), to = l.gone && movedTo(d, l, clock.weeks)
    if (n < 0 || n > 1 || to) continue // 다른 날로 옮겨 간 수업은 옮겨 온 쪽에서 한 번만 보인다
    const what = `${['오늘', '내일'][n]} ${l.period}교시 ${l.class} ${l.subject}`.trim(), how = l.gone ? '빠짐' : `${l.from[0]}월 ${l.from[1]}일 ${l.from[2]}교시에서 옮겨 옴`
    care.push(row('바뀐 수업', what, how, link('맡기기', () => handOver({text: `${what} 수업 ${how}.`}))))
  }
  for (const d of (desk?.duties || []).filter(d => !d.done && d.due && days(d.due) <= 3).sort((a, b) => a.due.localeCompare(b.due))) {
    const n = days(d.due); care.push(row(n < 0 ? `마감 ${-n}일 지남` : ['오늘 마감', '마감 내일'][n] || `마감 ${n}일 남음`, d.text, `맡은 일 · ${dateText(d.due)}`, link('맡기기', () => handOver(d)), n < 0))
  }
  for (const w of works.filter(w => w.timed && w.state !== 'working' && dayKey(new Date(w.created)) === today)) care.push(row('예약한 일', w.title, w.state === 'failed' ? w.fail?.short || '끝내지 못함' : kept[w.state] || '끝남', link('결과 보기', () => choose(w.id)), w.state === 'failed'))
  const careList = el('div'); careList.append(...(care.length ? care : [el('p', desk ? '지금은 챙길 것이 없습니다.' : '')]))
  // 30초마다 다시 그려도 누르려던 단추에 초점을 남긴다.
  for (const button of [...weekBox, yearHead, careList].flatMap(x => [...x.querySelectorAll('button')])) button.dataset.at = `${button.parentElement.querySelector('b')?.textContent || ''}/${button.textContent}`
  const focused = box.contains(document.activeElement) && document.activeElement.dataset.at
  box.querySelector('.week').replaceChildren(...weekBox)
  box.querySelector('.aside').replaceChildren(yearHead, yearList, el('h2', '챙길 것'), careList)
  if (focused) [...box.querySelectorAll('button')].find(b => b.dataset.at === focused)?.focus()
}
// 켜 둔 동안 30초마다 다시 그린다. 날이 바뀌었거나 5분이 지났으면 시간표와 일정을 새로 읽는다(알리미가 시간표를 새로 받았을 수 있다).
let drawnDay = dayKey(new Date())
setInterval(() => { if (!board || document.hidden) return; const today = dayKey(new Date()); if (today !== drawnDay || Date.now() - loaded > 300_000) { drawnDay = today; quiet(loadBoard()) } else drawBoard() }, 30_000)
$('today').onclick = () => showBoard()
// 교시 시각. 받아 둔 시간표의 교시 수만큼 칸을 보인다.
function drawBells() {
  const box = $('bells'), {starts, length} = bellsOf(desk?.bells), most = Math.max(7, ...(desk?.clock?.weeks || []).map(w => w.periods || 0))
  box.querySelector('.list').replaceChildren(...Array.from({length: Math.min(8, most)}, (_, k) => { const label = el('label', `${k + 1}교시`), input = el('input', '', {type: 'time', value: starts[k] || ''}); label.append(input); return label }))
  box.querySelector('select').value = String(length)
  box.showModal(); box.querySelector('input').focus()
}
$('bells').querySelector('.shut').onclick = () => $('bells').close()
$('bells').querySelector('form').onsubmit = event => {
  event.preventDefault()
  const list = [...$('bells').querySelectorAll('input')].map(input => input.value), length = Number($('bells').querySelector('select').value), save = $('bells').querySelector('form > .row button')
  save.disabled = true
  quiet(call('keepBells', {list, length}).then(() => { $('bells').close(); return loadBoard() }).finally(() => { save.disabled = false }))
}
const PLAIN = ['토요휴업일'] // 달력 칸에 글로 적지 않고 회색으로만 둘 일정 이름
let year = null, seeking = false, schools = null, monthsAway = 0, picked = '', received = 0, searched = 0
const gradesOf = event => `${event.grades.join(', ')}학년`
function drawCalendar() {
  const box = $('calendar'), [form, trouble, list, change] = ['form', '.trouble', '.list', '.folder'].map(s => box.querySelector(s)), [title, ...months] = box.querySelector('header').children, table = box.querySelector('table'), found = table.nextElementSibling
  const asking = year && (seeking || !year.school), shown = year?.at && !asking, failed = year?.error && !asking
  box.querySelector('p').textContent = !year ? '나이스에서 학사일정을 받는 중입니다.' : shown ? `나이스에서 ${when(year.at)}에 받은 ${year.school.name}의 일정입니다. 아테나도 이 일정을 보고, 정한 날짜가 겹치면 알려 드립니다.` : '나이스에 올라온 우리 학교 일정을 받아 옵니다. 아테나도 이 일정을 보고 일합니다.'
  form.hidden = !asking; $('neis').required = !year?.key || year.kind === 'key'; $('neis').placeholder = $('neis').required ? '' : '넣어 둔 키를 바꿀 때만 적어 주세요'
  trouble.hidden = !failed
  if (failed) {
    const [head, why, again] = trouble.children
    head.textContent = `학사일정을 ${year.at ? '새로 ' : ''}받지 못했습니다`; why.textContent = year.error
    again.hidden = year.kind === 'usage'; again.disabled = false; again.textContent = year.kind === 'key' ? '인증키 다시 넣기' : '다시 받기'
    again.onclick = () => { if (year.kind === 'key') return seek(true); again.disabled = true; again.textContent = '받는 중'; showCalendar(call('calendar')) }
  }
  change.hidden = !year?.school; change.textContent = asking ? '바꾸지 않기' : '학교 바꾸기'
  box.querySelector('header').hidden = !shown && !(asking && schools); for (const button of months) button.hidden = !shown
  table.hidden = !shown; list.replaceChildren()
  found.replaceChildren(...(asking && schools || []).map(s => roomRow(s.name, s.place, s.name === year.school?.name && s.place === year.school.place, () => { seeking = false; showCalendar(call('setSchool', s), true) })))
  if (asking && schools) title.textContent = schools.length ? `찾은 학교 ${schools.length}곳 가운데 우리 학교를 눌러 주세요` : '찾은 학교가 없습니다. 이름을 다시 적어 주세요.'
  if (shown) drawMonth(title, months, table, list)
  const at = document.activeElement
  if (box.open && (at === document.body || !at.checkVisibility())) box.querySelector('.back').focus() // 누른 단추가 사라졌다
}
function drawMonth(title, [back, now, ahead], table, list) {
  const first = new Date(); first.setDate(1); first.setMonth(first.getMonth() + monthsAway)
  const date = n => { const d = new Date(first); d.setDate(n); return d }, today = dayKey(new Date()), all = new Set(year.events.flatMap(e => e.grades)).size
  title.textContent = first.toLocaleDateString('ko-KR', {year: 'numeric', month: 'long'}); now.setAttribute('aria-current', !monthsAway)
  // 받은 날의 학년도와 다음 학년도만 있다. 받지 않은 달로는 넘기지 않는다. nth: 받은 첫 달부터 몇째 달인지
  const got = new Date(year.at), nth = (got.getMonth() + 10) % 12 + (first.getFullYear() - got.getFullYear()) * 12 + first.getMonth() - got.getMonth(); back.disabled = nth <= 0; ahead.disabled = nth >= 23
  const thead = el('thead'), top = el('tr'), body = el('tbody'); top.append(...[...'월화수목금토일'].map(d => el('th', d))); thead.append(top)
  for (let n = 1 - (first.getDay() + 6) % 7; n <= 1 || date(n).getMonth() === first.getMonth(); n += 7) {
    const row = el('tr')
    for (let m = n; m < n + 7; m++) {
      const d = date(m), key = dayKey(d), cell = el('td'); row.append(cell)
      if (d.getMonth() !== first.getMonth()) continue
      const events = year.events.filter(e => e.day === key), named = events.filter(e => !PLAIN.includes(e.name)), button = el('button', '', {type: 'button', onclick: () => { picked = key; drawCalendar(); table.querySelector('[aria-pressed=true]').focus() }}), line = el('span', m)
      const mark = [key === today && '오늘', named.some(e => e.off) && '쉬는 날'].filter(Boolean).join(', ')
      if (mark) line.append(el('span', mark))
      button.append(line, ...named.flatMap(e => [el('b', e.name), ...(e.grades.length && e.grades.length < all ? [el('small', gradesOf(e))] : [])]))
      button.setAttribute('aria-pressed', key === picked); button.setAttribute('aria-label', [`${m}일`, mark, ...events.map(e => e.name)].filter(Boolean).join(', '))
      cell.className = `${key === today ? 'today ' : ''}${events.some(e => e.off) || !d.getDay() ? 'closed' : ''}`; cell.append(button)
    }
    body.append(row)
  }
  table.replaceChildren(thead, body)
  if (!picked) return
  const events = year.events.filter(e => e.day === picked)
  list.append(el('h2', new Date(`${picked}T00:00`).toLocaleDateString('ko-KR', {month: 'long', day: 'numeric', weekday: 'long'})), ...(events.length ? events.map(e => { const row = el('div'); row.append(el('b', e.name), ...[e.off && '쉬는 날', e.grades.length && gradesOf(e), e.note].filter(Boolean).map(text => el('small', text))); return row }) : [el('p', '일정이 없습니다.')]))
}
async function showCalendar(next, anew) { // anew: 전에 받은 것을 치우고 받는다
  const turn = ++received, before = year
  if (anew) year = null
  if (anew || !$('calendar').open) drawCalendar()
  const found = await next.catch(() => before || {events: []}) // 알림은 이미 띄웠다
  if (turn === received) { year = found; drawCalendar() }
}
function seek(open) { searched++; seeking = open; schools = null; $('neis').value = ''; $('school').value = open && year.school?.name || ''; drawCalendar(); if (open) (year.kind === 'key' ? $('neis') : $('school')).focus() }
{
  const box = $('calendar'), form = box.querySelector('form'), find = form.querySelector('button'), turnTo = months => { monthsAway = months; picked = months ? '' : dayKey(new Date()) }
  box.querySelectorAll('header button').forEach((button, n) => { button.onclick = () => { turnTo([monthsAway - 1, 0, monthsAway + 1][n]); drawCalendar() } })
  box.querySelector('.folder').onclick = () => seek(!seeking)
  form.onsubmit = async event => {
    event.preventDefault()
    const turn = ++searched, key = $('neis').value, name = $('school').value
    find.disabled = true; schools = null; drawCalendar()
    const list = await call('findSchools', {name, key}).catch(() => null) // 알림은 이미 띄웠다
    find.disabled = false // 앞의 찾기가 끝나야 다시 찾는다. 늦게 끝난 옛 인증키가 새것을 덮지 않게 한다
    if (!list || turn !== searched) return // 그새 그만두었거나 화면을 닫았다
    const renewed = year.kind === 'key'
    $('neis').value = ''; year.key = true; if (renewed) year.kind = 'other'
    if (renewed && name === year.school?.name) { seeking = false; return showCalendar(call('calendar'), true) } // 키만 다시 넣었으면 학교는 그대로다
    schools = list; drawCalendar(); (box.querySelector('table + .list button') || $('school')).focus()
  }
  box.onclose = () => { searched++; form.reset() } // 인증키를 화면에 남기지 않는다
  $('year').onclick = () => { wanted = 'calendar'; seeking = false; schools = null; turnTo(0); showCalendar(call('calendar')); enter(box) }
}
// AI를 연결하는 첫 화면. joining이 비어 있으면 닫혀 있고, 아니면 pick(고르기), wait(로그인을 기다림), 또는 연결하지 못한 까닭이다.
const WHY = {
  late: '5분 동안 로그인이 끝나지 않았습니다. 다시 누르면 처음부터 다시 연결합니다.',
  busy: '다른 프로그램이 OpenAI 로그인을 기다리고 있습니다. 그 로그인을 끝내거나 닫고 다시 눌러 주세요.',
  failed: '로그인을 끝냈는지 확인하고 다시 눌러 주세요.',
  unsaved: '연결을 저장하지 못했습니다. 적은 내용을 확인하고 다시 해 주세요.',
  nopc: '이 PC에서 그 클라우드의 계정을 찾지 못했습니다. AWS Bedrock과 Google Vertex는 이번 버전에서 연결되지 않을 수 있습니다. 연결에 필요한 프로그램이 아테나 설치 파일에 들어 있지 않고 Vertex는 계정을 확인할 방법이 없습니다.'
}
// 헤르메스가 지원하는 나머지 AI. 명단과 이름, 모델은 헤르메스가 주는 그대로 보인다.
const KINDS = {login: '로그인', key: 'API 키', address: '주소', pc: '이 PC의 클라우드 계정'}
async function more() {
  const turn = ++joins; joining = 'more'; tuning = false; keeping = false; others = null; draw()
  const list = await call('others').catch(() => []); if (turn !== joins) return
  others = list || []; draw()
}
// AI마다 처음 한 번, 자료가 그 AI로 간다는 것을 알리고 동의를 받는다. 동의하기 전에는 연결하지도 바꾸지도 않는다.
// 주소를 넣은 AI는 주소마다 다른 곳이다. 주소에 섞인 아이디, 암호, 키는 화면에도 설정에도 남기지 않는다.
const bareAddress = address => { try { const {protocol, host, pathname} = new URL(address.trim()); return `${protocol}//${host}${pathname.replace(/\/+$/, '')}` } catch { return address.trim() } }
function consent(ai, address, go) {
  const place = bareAddress(address || ais.find(a => a.id === ai)?.address || ''), custom = String(ai).startsWith('custom:'), to = place || ai
  if (agreed.includes(to)) return go()
  // 주소를 함께 넣는 AI는 나중에 목록에서 바꿀 때 주소를 알 수 없어 이름도 함께 적는다
  joins++; joinee = ai; consenting = {to: custom ? [to] : [...new Set([to, ai])], name: custom ? to : place ? `${nameOf(ai)} (${place})` : nameOf(ai), go}; joining = 'agree'; draw()
}
// 고른 AI에 넣을 것을 묻는다. 키와 주소는 헤르메스에 넘기고 화면에 남기지 않는다.
function joinForm(row) {
  const form = el('form', '', {className: 'join'}), field = (name, label, props) => { const input = el('input', '', {name, autocomplete: 'off', spellcheck: false, ...props}), box = el('label', label); box.append(input); form.append(box); return input }
  if (!tuning && row.ask) field('address', row.ask === 'need' ? '주소' : '주소 (비우면 아래 주소)', {placeholder: row.address || 'http://192.168.0.10:8000/v1', required: row.ask === 'need', value: ais.find(a => a.id === row.id)?.address || ''})
  if (!tuning && ['key', 'address'].includes(row.kind)) field('key', row.ask ? 'API 키 (없으면 비워 두세요)' : 'API 키', {type: 'password', required: !row.ask})
  const model = field('model', '모델', {value: ais.find(a => a.id === row.id)?.model || row.model || '', placeholder: row.model ? '' : '모델 이름을 적어 주세요', required: !row.model}), names = el('datalist', '', {id: 'models'})
  model.setAttribute('list', 'models'); form.append(names)
  quiet(call('models', {ai: row.id}).then(list => names.replaceChildren(...list.map(value => el('option', '', {value}))))) // 헤르메스가 아는 그 AI의 모델. 없으면 직접 적는다
  form.append(el('button', tuning ? '바꾸기' : '연결하기'))
  form.onsubmit = event => {
    event.preventDefault()
    const told = Object.fromEntries(new FormData(form)); form.reset()
    if (!tuning) return join(row.id, keeping, told)
    quiet(call('setModel', {ai: row.id, model: told.model}).then(() => call('ais', {})).then(next => { ais = next; joining = ''; draw() }, error => notice(error.message, true)))
  }
  return form
}
function drawConnect() {
  document.body.classList.toggle('joining', Boolean(joining)); $('connect').hidden = !joining; if (!document.querySelector('dialog:modal')) seatNotice()
  const chosen = ais.find(a => a.now), button = (label, onclick, className = '') => el('button', label, {type: 'button', onclick, className})
  const list = $('ais').querySelector('div'), seen = JSON.stringify(ais.map(a => [a, down(a.id)]))
  // 일하는 동안 자주 다시 그려도 누르던 단추와 초점이 사라지지 않게, 바뀌었을 때만 새로 만든다.
  if (list.dataset.seen !== seen) {
    const at = [...list.children].indexOf(document.activeElement)
    list.dataset.seen = seen; if ($('settings').open) quiet(drawUsage()) // AI를 바꾸거나 끊으면 앞 AI의 사용량을 치운다
    list.replaceChildren(...ais.map(a => {
      const ready = a.state === 'on' && !down(a.id), row = button('', () => ready ? a.now || consent(a.id, null, () => quiet(call('use', {ai: a.id}).then(() => call('ais', {})).then(next => { ais = next; draw() }))) : join(a.id))
      row.append(el('b', a.name), el('small', !ready ? (down(a.id) ? '연결이 끊김, 누르면 다시 연결합니다' : '연결하기') : a.now ? '지금 이 AI로 일합니다' : '연결됨, 누르면 이 AI로 바꿉니다', {className: down(a.id) ? 'fail' : ready && a.now ? 'now' : ''}))
      if (a.state !== 'on') return row
      // 학교를 옮기거나 PC를 돌려줄 때 로그인을 뺀다.
      if (a.picked) row.querySelector('small').textContent += ` · ${a.model}`
      const off = button(a.id === 'claude' ? 'Claude Code에서 로그아웃' : '연결 끊기', () => quiet(call('disconnect', {ai: a.id}).then(async done => {
        if (!done) return
        ais = await call('ais', {}); if (!on()) { leave(); joining = 'pick' }
        draw()
      })), 'link')
      // 모델은 헤르메스의 목록에서 고른 AI만 바꾼다.
      return [row, ...(a.picked ? [button('모델 바꾸기', () => { joins++; tuning = true; joinee = a.id; others = [{...a, kind: ''}]; joining = 'form'; draw() }, 'link')] : []), off]
    }).flat(), button('다른 AI 연결하기', () => quiet(more())))
    list.children[at]?.focus()
  }
  if (!joining) return
  const name = nameOf(joinee), claude = joinee === 'claude', row = other(joinee)
  const [head, text] = joining === 'more' ? ['다른 AI를 연결합니다.', others ? others.length ? '아테나에 연결할 수 있는 AI입니다. 쓰는 곳을 고른 뒤 로그인하거나 API 키를 넣으면 됩니다. 개인정보 보호는 어느 AI를 쓰든 똑같이 이 PC에서 먼저 합니다.' : '목록을 불러오지 못했습니다. 조금 뒤 다시 해 주세요.' : '연결할 수 있는 AI를 찾는 중입니다.']
    : joining === 'form' ? [tuning ? `${name}의 모델을 바꿉니다.` : `${name}에 연결합니다.`, tuning ? '새로 맡기는 말부터 이 모델을 씁니다.' : {login: '연결하기를 누르면 브라우저에 로그인 화면이 열립니다.', key: '그 AI에서 받은 API 키를 넣어 주세요. 키는 이 PC에만 저장합니다. 쓴 만큼 그 AI에서 요금이 나올 수 있습니다.', address: '학교나 이 PC에서 돌아가는 AI처럼 주소를 아는 곳에 연결합니다. OpenAI와 같은 방식으로 답하는 주소여야 합니다.', pc: '이 PC에 로그인해 둔 클라우드 계정으로 일합니다. 쓴 만큼 그 계정에 요금이 나옵니다.'}[row?.ask ? 'address' : row?.kind]]
    : joining === 'agree' ? ['맡긴 내용은 고른 AI로 보냅니다.', `보낼 곳은 ${consenting.name}입니다. 선생님이 쓴 말과 넣은 자료 가운데 일에 필요한 내용을 보냅니다. 학생 이름, 연락처, 학번은 이 PC에서 먼저 가립니다. 자동으로 찾기 때문에 놓칠 수 있고, 개인정보 보호를 끈 일은 가리지 않고 보냅니다. 무엇을 보냈는지는 대화의 "보낸 내용 보기"에서 볼 수 있습니다.`]
    : joining === 'pick' ? ['어느 AI로 일할까요?', '쓰고 계신 AI를 하나만 연결하면 바로 시작할 수 있습니다. 누르면 연결을 시작하고 로그인이 필요하면 안내해 드립니다. 비밀번호는 그 AI의 로그인 화면에만 넣으며 아테나는 보지 않습니다.']
    : joining === 'missing' ? ['먼저 Claude Code를 설치해 주세요.', '아테나는 Claude Code를 켜서 Claude로 일하는데 이 PC에서 Claude Code를 찾지 못했습니다. Claude Code는 Anthropic이 만든 프로그램이고 무료 계정으로는 쓸 수 없습니다. 설치를 마치면 여기로 돌아와 다시 찾기를 눌러 주세요.']
    : joining === 'old' ? ['Claude Code를 업데이트해 주세요.', '이 PC의 Claude Code가 오래된 버전이라 아테나와 함께 쓸 수 없습니다. 명령 프롬프트에서 claude update를 실행하고 끝나면 여기로 돌아와 다시 찾기를 눌러 주세요.']
    : joining === 'wait' && claude ? ['Claude Code에서 로그인해 주세요.', '아테나는 이 PC의 Claude Code를 켜서 Claude로 일합니다. Claude Code를 열면 브라우저에 로그인 화면이 나옵니다. 번호가 나오면 Claude Code 창에 붙여 넣어 주세요. 로그인을 마치면 이 화면이 저절로 바뀝니다.']
    : joining === 'wait' && row && row.kind !== 'login' ? [`${name}에 연결하는 중입니다.`, '']
    : joining === 'wait' ? [`브라우저에서 ${name} 로그인을 마쳐 주세요.`, '로그인이 끝나면 이 화면이 저절로 대화로 바뀝니다. 브라우저를 닫았거나 로그인 화면이 보이지 않으면 다시 열어 주세요.']
    : [`${name}에 연결하지 못했습니다.`, WHY[joining] || joining]
  $('connect').querySelector('h1').textContent = head; $('connect').querySelector('h1 + p').textContent = text
  const back = button(on() ? '돌아가기' : '다른 AI 고르기', () => { if (joining === 'wait') quiet(call('cancelConnect').then(panes.ais)); joins++; joining = on() ? '' : 'pick'; draw() }, 'link')
  const shown = $('connect').querySelector('div'), view = joining === 'more' ? `more${others?.length}` : joining === 'form' ? `form${joinee}${tuning}` : joining === 'agree' ? `agree${consenting.to}` : ''
  if (view && shown.dataset.view === view) return // 목록과 적는 칸은 다시 그리지 않는다. 적던 것과 스크롤이 남는다
  shown.dataset.view = view
  if (joining === 'more') return shown.replaceChildren(...(others || []).map(o => { const line = el('button', '', {type: 'button', className: 'row', onclick: () => { joins++; tuning = false; joinee = o.id; joining = 'form'; draw() }}); line.append(el('b', o.name), el('small', KINDS[o.kind]), el('span', '연결하기')); return line }), back)
  if (joining === 'agree') return shown.replaceChildren(button('동의하고 연결', () => { const {to, go} = consenting; consenting = null; agreed = [...new Set([...agreed, ...to])]; quiet(call('setPrefs', {agreed})); joining = on() ? '' : 'pick'; go(); draw() }), button('취소', () => { consenting = null; joins++; joining = on() ? '' : 'pick'; draw() }, 'link'))
  if (joining === 'form') return shown.replaceChildren(...(row ? [joinForm(row)] : []), tuning ? back : button('다른 AI 고르기', () => quiet(more()), 'link'))
  $('connect').querySelector('div').replaceChildren(...(joining === 'pick' ? [...ais.map(a => { const row = el('button', '', {type: 'button', className: 'row', onclick: () => join(a.id)}); row.append(el('b', a.name), el('span', '연결하기')); return row }), button('다른 AI 연결하기', () => quiet(more()), 'link'), ...(works.some(w => w.id !== MAIN || w.messages.length) ? [button('아테나에 둔 것 모두 지우기', () => quiet(call('wipe')), 'link')] : [])]
    : [...(['missing', 'old'].includes(joining) ? [button(joining === 'old' ? '업데이트 방법 보기' : '설치 방법 보기', () => quiet(call('claudeSetup'))), button('다시 찾기', () => join(joinee, keeping))]
      : [joining !== 'wait' ? button('다시 연결하기', () => row ? (joins++, joining = 'form', draw()) : join(joinee, keeping)) : claude ? button('Claude Code 열기', () => quiet(call('openClaude'))) : row && row.kind !== 'login' ? '' : button('로그인 화면 다시 열기', () => quiet(call('reopen')))]), ...(joining === 'wait' && row?.kind === 'login' ? [el('pre', '', {className: 'said'})] : []), back]))
}
// told: 헤르메스의 목록에서 고른 AI에 넣을 것(키, 주소, 모델). 끊긴 연결을 다시 이을 때는 목록부터 다시 연다.
async function join(ai, keep = false, told = null, consented = false) {
  if (!told && !['chatgpt', 'claude'].includes(ai)) { await more(); keeping = keep; if (other(ai)) { joinee = ai; joining = 'form'; draw() } return }
  if (!consented) return consent(ai, told?.address, () => join(ai, keep, told, true))
  const turn = ++joins, inside = $('settings').open; joinee = ai; keeping = keep
  if (ai === 'claude') { const next = await call('ais', {}).catch(() => ais); if (turn !== joins || inside && !$('settings').open) return; ais = next }
  if (told || ai === 'chatgpt' || down(ai) || ais.find(a => a.id === ai).state === 'login') joining = 'wait' // 이미 로그인되어 있으면 안내 없이 바로 넘어간다
  draw()
  // 로그인하는 동안 헤르메스가 적는 안내(옮겨 적을 번호 등)를 그대로 보인다.
  const hear = told && setInterval(() => quiet(call('said').then(said => { const box = $('connect').querySelector('.said'); if (box && turn === joins) box.textContent = said })), 1500)
  const kind = other(ai)?.kind, result = await call('connect', {ai, keep, ...told}).catch(error => told && error.message || 'failed').then(r => r === 'failed' && told && kind !== 'login' ? kind === 'pc' ? 'nopc' : 'unsaved' : r), next = await call('ais', {}).catch(() => ais)
  clearInterval(hear)
  ais = next // 그만두기 직전에 연결이 끝났을 수도 있어 지금 쓰는 AI는 늘 맞춘다
  if (turn === joins && (!inside || $('settings').open)) joining = result === 'done' ? '' : result // 그새 그만두었거나 다시 눌렀으면 그대로 둔다
  draw()
}
$('shelf').onclick = () => quiet(showForms())
for (const button of document.querySelectorAll('.back')) button.onclick = back
function escape(event) {
  // 열린 것 하나만 닫는다. 작은 창은 브라우저가 닫는다.
  if (event.key !== 'Escape' || event.isComposing || joining || document.querySelector('dialog:modal')) return
  if (document.body.classList.contains('checking') && !document.querySelector('.room[open]') && $('brains').hidden && $('plan').hidden) { event.preventDefault(); return panels.get(place).close() }
  if (!$('brains').hidden) foldModel(true)
  else if (!$('shelfmenu').hidden) { $('shelfmenu').hidden = true; drawShelf() }
  else if (!$('rosterpick').hidden) $('rosterpick').hidden = true
  else if (!$('plan').hidden) $('peek').click()
  else if (document.querySelector('.room[open]')) back()
  else if (!$('seek').hidden) seekBar(false)
  else if (redo) { undone(); hint(); $('input').focus() }
  else if (spot) setSpot(null)
  else if (!$('side').hidden && ($('history').hidden || document.body.classList.contains('result'))) shut()
  else if (work()?.state === 'working' && !event.repeat) halt()
  else return
  event.preventDefault() // 찾기 칸에 쓴 글을 지우지 않는다
}
document.addEventListener('keydown', escape)
// 닫을 것이 없을 때 Esc를 두 번 누르면 보고 있는 일을 멈춘다. 몇 분 걸린 일을 잘못 눌러 멈추지 않게 한 번은 묻는다.
// 한 번 누른 것은 그 일에서 5초 동안만 친다. 다른 일이나 다른 화면으로 가면 잊는다.
let halting = null, cooling
const calm = () => { clearTimeout(cooling); if (halting && $('notice').firstChild?.textContent === HALT) hush(); halting = null }
const HALT = 'Esc를 한 번 더 누르면 이 일을 멈춥니다.'
function halt() {
  if (halting !== current) { calm(); halting = current; notice(HALT); cooling = setTimeout(calm, 5000); return }
  calm(); $('stop').click()
}
// 아테나 안에서 쓰는 단축키. 목록은 설정의 단축키에 있다.
const keys = {
  KeyF: () => seekBar(true),
  KeyN: () => $('new').click(),
  KeyK: () => { leave(); side = 'history'; draw(); $('find').focus(); $('find').select() },
  Comma: () => { if (!$('settings').open) $('prefs').click() },
  Slash: () => { if (!$('settings').open) $('prefs').click(); showPane('keys'); $('settings').querySelector('[aria-current=true]').focus() }
}
function hotkey(event) {
  if (event.isComposing || !event.ctrlKey || event.altKey || event.shiftKey || event.metaKey || event.repeat || !keys[event.code] || joining || document.querySelector('dialog:modal') || naming || naming2) return
  if (document.querySelector('.room[open]') && !['Comma', 'Slash'].includes(event.code)) return
  event.preventDefault(); keys[event.code]()
}
document.addEventListener('keydown', hotkey)
$('find').oninput = drawWorks
// 인터넷이 끊긴 것으로 보이면 맡기기 전에 알린다. 학교 망에서는 이 판정이 틀릴 수 있어 보내기를 막지는 않는다.
const OFF = '인터넷이 끊긴 것으로 보입니다. 지금 맡기면 끝내지 못할 수 있습니다.'
window.addEventListener('offline', () => { notice(OFF, true); draw() })
window.addEventListener('online', () => { if ($('notice').firstChild?.textContent === OFF) hush(); draw() })
// 설정. 왼쪽에서 고른 것을 오른쪽에 연다.
let testing = false // 베타 판일 때만 사용 기록 칸을 보인다
const touched = {} // 학교 AI 칸이나 오류 글에 쓰다 만 것이 있는지. 다시 열어도 지우지 않는다
const panes = {
  ais: async () => { ais = await call('ais', {}); draw(); quiet(drawUsage()) },
  server: async () => {
    const now = await drawCampus()
    if (touched.server) return
    $('url').value = now.url; $('model').value = now.model; $('pass').value = ''; $('pass').placeholder = now.key ? '넣어 둔 키를 바꿀 때만 적어 주세요' : '없으면 비워 두세요'
  },
  move: async () => {},
  looks: drawLooks,
  soul: drawSoul,
  tools: async () => { $('tools').querySelector('pre').textContent = (await call('attach')).join('\n\n') },
  beta: async () => {
    const now = await call('beta'), box = $('beta'); if (!now) return
    const line = body => JSON.stringify(body)
    box.querySelector('.end').textContent = `${now.end}까지만 모으고 정식 버전에는 이 기능이 없습니다.${now.sending ? '' : ' 아직 받는 곳이 없어 보내지 않고 이 PC에서 세기만 합니다.'}`
    box.querySelector('pre').textContent = [now.sent.length ? '보낸 것' : '보낸 것이 아직 없습니다.', ...now.sent.map(line), '', now.waiting.length ? '보낼 것' : '', ...now.waiting.map(line)].join('\n').trim()
  },
  trouble: async () => {
    const {text, place} = await call('trouble'), box = $('trouble')
    if (!touched.trouble) { box.querySelector('.say').value = ''; box.querySelector('textarea:not(.say)').value = text }
    box.querySelector('.go').hidden = !place; box.querySelector('.how').textContent = place ? '글을 복사하고 보낼 곳을 브라우저에서 엽니다. 붙여 넣고 보내 주세요.' : '복사한 글을 아테나를 만든 사람에게 보내 주세요.'
  }
}
// 모습. 자리마다 그림을 고르고 이름을 붙인다. 맨 위에는 아테나의 것만 보인다.
async function drawLooks() {
  const list = await call('faces'), me = list.find(face => face.seat === 'athena'), redo = () => quiet(drawLooks())
  looks = me.poses; crew = list; posed = ''
  document.body.classList.toggle('faced', Boolean(looks?.rest))
  // 답마다 붙는 그림은 여기 한 곳에만 둔다. 답마다 그림을 통째로 넣으면 긴 대화에서 화면이 멈춘다.
  faces.replaceSync(looks?.rest ? `.message > .look { --src: url(${JSON.stringify(looks.rest.src)}); --n: ${Number(looks.rest.n)}; }` : '')
  draw()
  $('called').textContent = me.name; $('called').hidden = !me.name // 따로 지은 이름만 보인다. 기본 이름은 옆의 로고가 말한다
  if ($('looks').contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return document.activeElement.addEventListener('blur', redo, {once: true}) // 이름을 적는 중에는 다시 그리지 않고, 다 적고 나가면 그린다
  $('looks').querySelector('.list').replaceChildren(...list.map(face => {
    const row = el('div'), frame = el('span', '', {className: 'frame'}), name = el('input', '', {value: face.name, maxLength: 12, placeholder: face.role}), label = el('label', '이름'), acts = el('div', '', {className: 'row'})
    if (face.poses) { const look = el('span'); show(look, face.poses.rest); frame.append(look) }
    name.setAttribute('aria-label', `${face.role}의 이름`); name.onchange = () => quiet(call('nameFace', {seat: face.seat, name: name.value}).then(redo))
    label.prepend(el('b', face.role)); label.append(name)
    const pick = el('button', face.poses ? '다른 그림 고르기' : '그림 고르기', {type: 'button'})
    pick.onclick = () => { pick.disabled = true; pick.textContent = '그림을 나누는 중'; quiet(call('drawFace', {seat: face.seat}).finally(redo)) }
    acts.append(pick)
    if (face.mine) acts.append(el('button', '그림 빼기', {type: 'button', onclick: () => quiet(call('clearFace', {seat: face.seat}).then(redo))}))
    row.append(frame, label, acts)
    return row
  }))
}
// 말투와 태도(SOUL). 고쳐 쓰는 중이면 다시 열어도 덮지 않는다
let soulSeen
async function drawSoul() {
  const box = $('soul'), now = await call('soul'), moved = soulSeen !== undefined && soulSeen !== now.text; soulSeen = now.text
  box.querySelector('.reset').disabled = !now.mine || box.querySelector('textarea').readOnly // 저장하는 중에는 다시 열어도 잠가 둔다
  if (touched.soul) return moved && notice('말투가 바뀌었습니다. 설정에 쓰다 만 말투 글이 남아 있어, 그 글을 저장하면 방금 바뀐 것이 사라집니다.', true)
  box.querySelector('textarea').value = now.text; box.querySelector('.now').textContent = now.mine ? '선생님이 고친 글을 쓰고 있습니다.' : ''
}
$('soul').querySelector('textarea').oninput = () => { touched.soul = true; $('soul').querySelector('.now').textContent = ''; saveDrafts() }
$('soul').querySelector('.go').onclick = event => {
  // 이름을 찾는 동안 글을 더 고치거나 되돌리면 늦게 끝난 저장이 그것을 덮는다. 끝날 때까지 칸과 단추를 잠근다
  const button = event.currentTarget, area = $('soul').querySelector('textarea'); button.disabled = area.readOnly = $('soul').querySelector('.reset').disabled = true
  quiet(call('saveSoul', {text: area.value}).then(saved => { if (saved) { touched.soul = false; saveDrafts(); notice('저장했습니다. 하던 대화도 다음 말부터 이 말투로 합니다.') } }).finally(() => { button.disabled = area.readOnly = false; return drawSoul() }))
}
$('soul').querySelector('.reset').onclick = () => quiet(call('resetSoul').then(done => { if (!done) return; touched.soul = false; saveDrafts(); notice('처음 글로 되돌렸습니다. 하던 대화도 다음 말부터 바뀝니다.'); return drawSoul() }))
$('gemini').onclick = () => quiet(call('askGemini').then(() => notice('부탁할 글을 복사했습니다. Gemini에 붙여 넣어 주세요.')))
quiet(drawLooks())
// 지금 쓰는 AI의 남은 사용량. 설정의 AI를 열 때 한 번 묻고, 알 수 없으면 보이지 않는다.
const limitName = label => /session/i.test(label) ? '단기 한도' : /^(current )?week(ly)?$/i.test(label) ? '주간 한도' : label.replace(/ week$/i, ' 주간 한도')
let asking = 0
async function drawUsage() {
  const now = ais.find(a => a.now && a.state === 'on'), box = $('usage'), turn = ++asking
  box.hidden = true
  const list = now ? await agent.do('usage', {ai: now.id}).catch(() => []) : []
  if (turn !== asking || !list.length) return
  box.replaceChildren(el('h3', `${now.name} 남은 사용량`), ...list.map(w => { const row = el('p'); row.append(`${limitName(w.label)} `, el('b', `${Math.max(0, Math.round(100 - w.used))}% 남음`), w.reset ? `, ${when(w.reset)}에 다시 채워집니다` : ''); return row }), el('small', `${when(new Date())}에 확인했습니다.`))
  box.hidden = false
}
// 갈래 하나에 칸이 여럿 든다(data-pane에 칸 이름을 띄어 적는다). 칸 이름으로 열면 그 갈래를 열고 그 칸으로 내린다.
function showPane(name) {
  const tabs = [...document.querySelectorAll('[data-pane]')], tab = tabs.find(button => button.dataset.pane.split(' ').includes(name)), group = tab.dataset.pane.split(' ')
  for (const button of tabs) { button.setAttribute('aria-current', button === tab); for (const id of button.dataset.pane.split(' ')) $(id).hidden = button !== tab || id === 'beta' && !testing }
  if (name === group[0]) $(name).parentElement.scrollTop = 0; else $(name).scrollIntoView()
  for (const id of group) if (touched[id] === 'copied') touched[id] = false
  if (!group.includes('move')) for (const form of $('move').querySelectorAll('form')) form.reset() // 쓰다 만 암호를 남기지 않는다
  for (const fill of new Set(group.map(id => panes[id]))) quiet(fill())
}
for (const button of document.querySelectorAll('[data-pane]')) button.onclick = () => showPane(button.dataset.pane.split(' ')[0])
$('settings').onclose = () => { for (const form of $('move').querySelectorAll('form')) form.reset() } // 설정을 닫을 때도 쓰다 만 암호를 남기지 않는다
$('prefs').onclick = () => { if ($('settings').open) return back(); wanted = 'settings'; enter($('settings')); showPane('ais') }
$('tools').querySelector('pre + button').onclick = () => quiet(panes.tools().then(() => call('copy', {text: $('tools').querySelector('pre').textContent})).then(() => notice('복사했습니다.')))
quiet(call('notices').then(have => { $('notices').hidden = !have })); for (const button of $('about').querySelectorAll('[data-notice]')) button.onclick = () => quiet(call('notices', {open: button.dataset.notice}))
$('tools').ontoggle = () => { if ($('tools').open) quiet(panes.tools()) }
$('tools').querySelector('.folder').onclick = () => quiet(call('openShared'))
// 의견과 오류 기록. 누른 때 두 칸에 보이던 글만 나간다. 그사이 더 쓴 글이 없을 때만 다음에 열 때 새로 읽는다
const told = () => [...$('trouble').querySelectorAll('textarea')].map(t => t.value.trim()).filter(Boolean).join('\n\n')
for (const [button, open, done] of [['.copy', false, '복사했습니다.'], ['.go', true, '복사했습니다. 열린 창에 붙여 넣고 보내 주세요.']]) $('trouble').querySelector(button).onclick = () => {
  const text = told(); if (!text) return notice('보낼 글이 없습니다.')
  quiet(call('tell', {text, open}).then(sent => { if (!sent) return; if (touched.trouble && told() === text) touched.trouble = 'copied'; notice(done) }))
}
// 학교 안 AI 서버. 정하면 이름과 연락처를 한 번 더 찾는다.
async function drawCampus() {
  const now = await call('campus')
  $('campus').textContent = now.url ? '지금 쓰고 있습니다.' : '지금은 쓰지 않습니다.'
  return now
}
async function keepCampus(next) {
  const fields = [...$('server').querySelector('form').elements], use = $('server').querySelector('.row button'), label = use.textContent, lock = on => { for (const field of fields) field.disabled = on }
  lock(true); use.textContent = '확인하는 중'
  try { await call('setCampus', next); touched.server = false; notice(next.url ? '학교 AI를 씁니다.' : '학교 AI를 쓰지 않습니다.'); await panes.server() } finally { lock(false); use.textContent = label }
}
for (const name of ['server', 'trouble']) $(name).oninput = () => { touched[name] = true }
$('url').onchange = () => { $('pass').value = '' } // 앞 주소의 키가 다른 서버로 가지 않게 한다
$('server').querySelector('form').onsubmit = event => { event.preventDefault(); quiet(keepCampus({url: $('url').value.trim(), key: $('pass').value, model: $('model').value})) }
$('server').querySelector('form button[type=button]').onclick = () => quiet(keepCampus({url: '', key: '', model: ''}))
// 다른 PC로 옮기기. 암호는 칸에만 있다가 끝나면 지운다.
const [moveOut, moveIn] = $('move').querySelectorAll('form')
async function moving(form, work) {
  const fields = [...form.elements], go = form.querySelector('button'), label = go.textContent
  for (const field of fields) field.disabled = true; go.textContent = '하는 중'
  try { await work(); form.reset() } finally { for (const field of fields) field.disabled = false; go.textContent = label }
}
moveOut.onsubmit = event => {
  event.preventDefault()
  if ($('lock').value !== $('lock2').value) return notice('두 암호가 서로 다릅니다.')
  quiet(moving(moveOut, async () => { const done = await call('moveOut', {password: $('lock').value}); if (done) notice('옮길 파일을 만들었습니다. 새 PC의 아테나 설정에서 이 파일을 가져와 주세요.'); return done }))
}
moveIn.onsubmit = event => { event.preventDefault(); quiet(moving(moveIn, () => call('moveIn', {password: $('unlock').value}))) }
$('learned').onclick = () => quiet(showLearned())
$('skills').onclick = () => quiet(showSkills())
$('sent').querySelector('button').onclick = () => $('sent').close()
$('main').onclick = $('athena').onclick = $('logo').onclick = () => { leave(); if (on() && ['pick', 'more', 'form', 'agree'].includes(joining)) { joins++; joining = '' } choose(MAIN); $('input').focus() }
for (const button of document.querySelectorAll('[data-side]')) button.onclick = () => {
  const shown = button.getAttribute('aria-expanded') === 'true'
  leave()
  side = shown ? '' : button.dataset.side
  drawSide(work())
  if (!button.checkVisibility()) $('close').focus() // 기다리는 것과 개인정보 보호를 열면 누른 단추가 목록과 함께 숨는다
}
$('close').onclick = shut
$('bare').onclick = () => { if (!sends.has('bare')) fresh++; choose(null, {bare: true, ...(!filled(writing('bare')) && {project: ''})}); $('protect').checked = false; side = 'privacy'; draw(); $('input').focus() }
$('anew').onclick = () => $('new').click()
$('new').onclick = () => { leave(); if (!sends.has(null)) fresh++; // 아직 보내는 중이면 그 자리로 돌아간다. 쓰다 만 글이 있으면 그 프로젝트도 그대로 둔다
  choose(null, filled(writing(null)) ? {} : {project: ''}); $('protect').checked = true; draw(); $('input').focus() }
$('versions').onclick = () => { leave(); side = 'history'; draw(); $('works').querySelector('.versions [aria-current=true]')?.focus() } // 판은 이력에서 고른다
$('restore').onclick = () => quiet(call('restore', {id: current, name: doc, version}).then(() => { version = null; draw() }))
$('open').onclick = () => quiet(call('open', {id: current, name: doc}))
$('saveas').onclick = () => quiet(call('saveAs', {id: current, name: doc}).then(done => { if (done) notice('저장했습니다. 이후 아테나에서 고친 내용은 저장한 파일에 들어가지 않습니다.') }))
$('where').onclick = () => quiet(call('reveal', {id: current, name: doc}))
$('wipe').onclick = () => quiet(call('wipe'))
window.addEventListener('focus', () => { if (document.activeElement === document.body) $('input').focus({preventScroll: true}); quiet(call('refresh')); if (board) quiet(loadBoard()) })
// 한글이 잡고 있던 파일은 놓을 때까지 다시 본다.
setInterval(() => { if (works.some(w => w.waiting?.length)) quiet(agent.do('refresh')) }, 3000)
let ready = false, noted = null, quickText = [] // 큰 창이 준비되기 전에 누른 알림과 작은 창에서 넘긴 글
function showWork(id, text) {
  noted = id
  if (!ready) { if (text) quickText.push(text); return }
  if (!works.some(w => w.id === id)) return
  $('sent').close(); leave(); choose(id)
  if (text) {
    $('input').value = [$('input').value, text].filter(Boolean).join('\n')
    hint(); $('input').focus()
  }
}
agent.onShow(showWork)
// 탐색기의 "보내기"로 넘어온 파일은 지금 보는 일의 자료로 넣기만 한다. 보내는 것은 선생님이 한다.
let arrived = []
// say: 기본 도구에서 넘긴 기록이면 새 일을 열고 할 말도 적어 둔다.
function handed(list, say) {
  if (!ready) return arrived.push(...list)
  if (sending() || joining || document.querySelector('dialog:modal')) return notice('보내는 중이거나 확인하는 창이 열려 있어 파일을 넣지 않았습니다. 끝난 뒤에 다시 보내 주세요.')
  $('sent').close(); leave(); if (say) $('new').onclick(); add(Promise.resolve(list)); $('input').focus()
  notice(`${list.length > 1 ? `파일 ${list.length}개를` : `${list[0].split(/[\\/]/).pop()} 파일을`} "${work() ? nameIn(work()) : '새 일'}"의 자료로 넣었습니다. 아직 보내지 않았고 보내기 전에 뺄 수 있습니다.`)
  if (say) jot(say)
}
agent.onFiles(handed)
agent.onNotice(text => { if (tooled) { $('toolwarn').textContent = text; $('toolwarn').hidden = false } else notice(text, true) }) // 도구가 떠 있으면 알림이 도구 창에 가리므로 도구 머리 줄 아래에 둔다
// AI가 말을 듣고 화면을 연다. 이름은 설정의 칸이나 왼쪽 메뉴의 단추다. 쓰던 것이 사라질 수 있으면 열지 않고 어디서 여는지 알린다.
// 설정의 다른 칸은 다시 열어도 쓰던 글이 남고, 옮기기의 암호만 지워진다.
const midway = () => { const room = document.querySelector('.room[open]'); return room && [...room.querySelectorAll(room.id === 'settings' ? '#move input' : 'input:not([type=checkbox], [type=radio], [type=search]), textarea')].some(f => f.checkVisibility() && f.value !== f.defaultValue) }
agent.onPane(name => {
  const pane = [...document.querySelectorAll('#settings .panes > section')].find(p => p.id === name && (name !== 'beta' || testing)), button = [...$('menu').children, $('today')].find(b => b.id === name && !b.hidden)
  if (!pane && !button || !ready) return
  if (joining || naming || naming2 || document.querySelector('dialog:modal') || midway()) return notice(`쓰시던 것이 있어 "${(pane?.querySelector('h2') || button).textContent}" 화면을 열지 않았습니다. 다 하신 뒤 왼쪽 ${pane ? '"설정"' : '목록'}에서 열어 주세요.`, true)
  if (button) return button.click()
  if (!$('settings').open) $('prefs').click()
  showPane(name)
})
// 설정이나 맡은 일, 예약, 배운 것이 이 화면 밖(대화, 보기 메뉴)에서 바뀌었다. 보이는 것과 갖고 있던 것만 새로 읽고 쓰던 글은 그대로 둔다. 화면 모양과 일반은 prefs.mjs가 맡는다.
async function renew() {
  known = learning = null; drawNudge(); if (board) quiet(loadBoard())
  quiet(drawLooks()); quiet(drawSoul())
  quiet(call('prefs').then(now => { agreed = now.agreed || []; drawAsk(now.confirm) }))
  quiet(call('effort').then(now => { effort = now; drawModel() }))
  // Claude Code를 켜 보지 않고 빨리 받는다. 그래서 지금 쓰지 않는 Claude의 연결과 따로 연결한 AI의 모델은 알던 것을 쓴다. 바꾸는 중이면 그쪽이 끝나고 새로 받는다
  quiet(call('ais', {all: false}).then(next => { if (switching) return; ais = next.map(a => { const old = ais.find(b => b.id === a.id); return {...a, models: a.models || old?.models, ...(a.id === 'claude' && !a.now && old && {state: old.state})} }); draw(true) }))
  // 고치던 일을 AI가 지웠으면 쓰던 글은 새로 적는 글로 남긴다
  if ($('duties').open) quiet(call('duties').then(got => { gotDuties(got); if (!got.list.some(d => d.id === fixing)) fixing = ''; drawDuties(); drawCharge() }))
  if ($('timed').open) quiet(call('timed').then(got => { timed = got.list; unarmed = got.unarmed; if (!timed.some(s => s.id === retiming)) retiming = ''; drawTimed() }))
  if (!$('memory').querySelector('form.rewrite')) quiet(showLearned(true))
  if ($('skillroom').open) quiet(showSkills())
}
let renewing = 0
agent.onPrefs(() => { clearTimeout(renewing); if (ready) renewing = setTimeout(renew, 80) }) // 잇달아 온 것은 한 번에 읽는다
let soon = 0
agent.onChange(next => {
  const turned = next.id === current && work()?.state !== next.state // 일이 시작되거나 끝나면 바로 그린다. 앞 말의 멈추기 단추가 다음 말을 멈추지 않게 한다
  if ((works.find(w => w.id === next.id)?.project || '') !== (next.project || '')) loadProjects().then(drawWorks) // AI가 나누거나 옮긴 일
  works = [next, ...works.filter(w => w.id !== next.id)].sort((a, b) => b.updated.localeCompare(a.updated))
  if (next.id === current) underline()
  if (next.id === current && next.messages.at(-1)?.documents?.length && next.state === 'done') version = null
  if (next.state !== 'working') saying.delete(next.id)
  if (turned) return draw(true), redrawRoom()
  soon ||= setTimeout(() => { soon = 0; draw(true); redrawRoom() }, 50) // 잇달아 온 소식은 한 번에 그린다
})
agent.onSaying((id, text) => {
  if (works.find(w => w.id === id)?.state !== 'working') return
  saying.set(id, text)
  if (id === current) growing ||= requestAnimationFrame(drawLive)
})
// 영역 사이 경계. 정한 넓이는 이 PC에 기억한다. 보이는 넓이는 창에 맞춰 style.css가 더 줄인다.
const grips = {side: [240, 480], talk: [240, 560], list: [240, 560]}
function setWidth(name, value) {
  const [min, max] = grips[name], width = value != null && Math.round(Math.min(max, Math.max(min, value)))
  if (width) { document.documentElement.style.setProperty(`--${name}`, `${width}px`); localStorage.setItem(name, width) }
  else { document.documentElement.style.removeProperty(`--${name}`); localStorage.removeItem(name) }
}
for (const room of document.querySelectorAll('.room')) { const grip = document.querySelector('#work > .grip').cloneNode(); grip.dataset.grip = 'list'; grip.ariaLabel = '왼쪽 넓이'; room.append(grip) }
for (const grip of document.querySelectorAll('.grip')) {
  const name = grip.dataset.grip, way = 1, area = name === 'side' ? $('side') : name === 'talk' ? $('talk') : grip.parentElement.querySelector('section')
  grip.setAttribute('role', 'separator')
  const now = () => area.getBoundingClientRect().width
  // 창이 좁아 더 넓어지지 않으면 정해 둔 넓이를 그대로 둔다.
  const pull = value => {
    const was = now(), kept = localStorage.getItem(name)
    setWidth(name, value)
    setWidth(name, value > was && now() <= was ? kept && Number(kept) : now())
  }
  const tell = () => { const [min, max] = grips[name]; for (const [key, value] of [['min', min], ['max', max], ['now', Math.round(now())]]) grip.setAttribute(`aria-value${key}`, value) }
  tell()
  grip.onfocus = tell
  grip.onpointerdown = event => {
    if (event.button) return
    const from = event.clientX, width = now(); let moved = false
    grip.setPointerCapture(event.pointerId); grip.classList.add('held') // 문서 미리보기 위를 지나도 놓치지 않는다
    grip.onpointermove = move => { moved ||= Math.abs(move.clientX - from) > 2; if (moved) pull(width + way * (move.clientX - from)) }
    event.preventDefault() // 글이 선택되지 않게 한다
  }
  grip.onlostpointercapture = () => { grip.onpointermove = null; grip.classList.remove('held') }
  grip.ondblclick = () => { setWidth(name); tell() }
  grip.onkeydown = event => {
    if (event.key === 'Home' || event.key === 'Enter') { event.preventDefault(); setWidth(name); tell(); return }
    const step = {ArrowLeft: -16, ArrowRight: 16}[event.key]
    if (!step) return
    event.preventDefault(); pull(now() + way * step); tell()
  }
}
for (const name in grips) { const kept = Number(localStorage.getItem(name)); if (kept) setWidth(name, kept) }
await reload()
foldMenu(menuFolded())
// 지난번에 쓰다 만 글을 되살린다. 그새 알림을 눌러 다른 일을 보고 있거나 벌써 쓴 글이 있으면 그것은 건드리지 않는다.
for (const [seat, draft] of await call('drafts').catch(() => [])) if (!drafts.has(seat)) drafts.set(seat, draft)
if (drafts.has('soul')) { if (!touched.soul) { $('soul').querySelector('textarea').value = drafts.get('soul').text; touched.soul = true; $('soul').querySelector('.now').textContent = '아직 저장하지 않은 글입니다.' } drafts.delete('soul') }
if (drafts.has(place) && !$('input').value && !files.length) take(place)
restored = true
quiet(call('broken').then(({n, stuck}) => { if (n) notice(`읽지 못한 일 기록이 ${n}개 있어 목록에서 뺐습니다. 자료와 문서는 지우지 않고 ${stuck ? (stuck < n ? `따로 옮겨 두었고(${stuck}개는 옮기지 못해 제자리에 두었습니다)` : '제자리에 그대로 두었고') : '따로 옮겨 두었고'}, 다른 일은 그대로 쓸 수 있습니다.`) }))
ais = await call('ais', {all: false})
agreed = (await call('prefs')).agreed || []
if (!on()) joining = 'pick'
const drawPrefs = prefs(call)
quiet(call('beta').then(now => {
  testing = Boolean(now); if (!$('trouble').hidden) $('beta').hidden = !testing // 답이 오기 전에 이 갈래를 열어 두었으면 지금 보인다
  // 묻지는 않지만 처음 한 번은 알린다.
  if (now && !now.told) { notice('베타 동안 기능을 쓴 횟수와 실패 종류를 숫자로 모읍니다. 설정의 "의견·오류와 정보"에서 확인하거나 끌 수 있습니다.'); return call('setPrefs', {told: true}) }
}))
$('beta').onchange = () => setTimeout(() => quiet(panes.beta()), 300) // 끄면 지운 뒤의 모습을 다시 그린다
for (const name of ['general', 'alerts', 'keys', 'font', 'storage', 'about']) panes[name] = drawPrefs
quiet(drawPrefs())
quiet(drawCampus())
if (works.some(w => w.id === noted)) choose(noted); else if (joining) choose(MAIN); else if (!moved) showBoard(false) // 처음 AI를 연결할 때는 연결한 뒤 메인 대화로 간다
ready = true
if (quickText.length) showWork(MAIN, quickText.splice(0).join('\n'))
if (arrived.length) handed(arrived)
// 새 판으로 바뀐 뒤 처음 켰을 때 한 번 알린다. 바뀐 것은 설정의 정보에 늘 있다.
quiet(call('news').then(({fresh, list}) => { $('news').hidden = !list.length; $('news').querySelector('ul').replaceChildren(...list.map(line => el('li', line))); if (fresh && !arrived.length) notice(`아테나가 새 버전(${fresh})으로 바뀌었습니다.${list.length ? ' 바뀐 것은 설정의 "의견·오류와 정보"에서 볼 수 있습니다.' : ''}`) }))
