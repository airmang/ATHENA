import {fit, scale, step} from './fit.mjs'
import {paging} from './pages.mjs'
import {prefs} from './prefs.mjs'
import {lessonsAt, bellsOf, dayKey, fillBells, lessonLength, mondayOf, nudges} from './today.mjs'
import {dayParts} from './day.mjs'
import {lastYear, remakeText} from './lastyear.mjs'
import {drawSpent} from './spent.mjs'
import {unread, markRead} from './read.mjs'
import {rich, plain} from './rich.mjs'
import {ways} from './way.mjs'
import {putting} from './put.mjs'
import {planOf, planned} from './plan.mjs'
import {permission} from './permit.mjs'
import {talkOf, wordsOf as talkWords, talkPage} from './talk.mjs'
import {showPeek} from './peek.mjs'
import {wordsOf, rule, bodyOf, findIn, excerpt} from './find.mjs'
import {examples, grouped} from './skills.mjs'
import {HUES, MANY, cover, sift} from './stall.mjs'
import {filing} from './files.mjs'
import {receiving} from './inbox.mjs'
import {editsAt, folding, rewinding} from './folders.mjs'
import {pasted, told as linkTold} from './links.mjs'
import {callable, calledIn, picker} from './pick.mjs'

const $ = id => document.getElementById(id)
const el = (tag, text, props = {}) => Object.assign(document.createElement(tag), {textContent: text ?? '', ...props})
const drafts = new Map() // 글, 짚은 곳, 고른 자료와 답한 말은 일마다 한 묶음으로 옮긴다
let hides = [], frees = [], ignored = [], skipNew = [], foldersNew = [], planNew, letters = [], carry = [] // planNew: 지금 쓰는 말의 계획 먼저. 고른 적이 없으면 그 일이 하던 대로다. letters: 글자만 보내기로 한 사진, carry: 덜 가려져 멈춘 말을 다시 적을 때 함께 가는 그 말의 사진
let called = [] // 이 글을 쓰며 @로 고른 것(pick.mjs). 지웠다 되살릴 수 있어 쓰는 동안은 버리지 않고, 글에 남은 것만 쓴다(picksIn)
let permitNew = '' // 보호를 끈 새 일에서 고른 명령 허락 방식. 그 자리를 떠나거나 보내면 비워 다른 새 일로 번지지 않게 한다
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
const anew = (seat, same = () => true) => { const send = sends.get(seat); if (!send || place === seat || !same(send.draft)) fresh++ } // 다른 일을 보다가 누르면 아직 보내는 중인 그 자리로 돌아간다. 그 자리에서 또 누르거나 프로젝트나 에이전트가 다르면(same) 다음 일을 새로 연다
let pages = [], naming2 = false, paged = null // 내 페이지(아래 drawPages). paged: 가운데에 띄운 도구·견본 페이지
let works = [], current = null, doc = null, version = null, files = [], spot = null, redo = null, aside = '', emptied = false, shown = '', loading = 0
let moved = false // 대화를 고른 적이 있는지. 켜지는 동안 교사가 먼저 고른 자리를 첫 화면으로 되돌리지 않는다
let pastAll = false // 오늘 화면의 작년 이맘때를 모두 폈는지
let board = false, desk = null, loaded = 0 // board: 오늘 화면을 보는지. desk: 오늘 화면에 쓸 자료와 받은 때(loaded)
let newAgent = '', agents = [] // newAgent: 지금 여는 새 일을 맡을 에이전트의 자리. newProject처럼 쓰던 글과 한 묶음으로 옮긴다
let projects = [], directions = {}, newProject = '' // directions: 프로젝트마다 적어 둔 지침. projects: 빈 것까지 모든 프로젝트 이름. newProject: 지금 여는 새 일이 들어갈 프로젝트. 쓰던 글과 한 묶음으로 옮긴다
let side = null // 왼쪽 자리에 연 것. null이면 기본(문서가 없을 때 목록), ''이면 접음. 'history'가 목록이다
let before = null // 기다림이나 보호를 열기 전의 side. 닫으면 이리로 돌아간다
const lookIn = name => { if (!['waits', 'privacy'].includes(side)) before = side; side = name }

const work = () => works.find(w => w.id === current)
// 끝난 뒤 아직 열어 보지 않은 일(read.mjs). 일마다 마지막으로 본 답의 때와 처음 센 때를 이 PC에 적어 둔다. 마지막으로 보던 일은 오늘 화면의 "이어서 하기"에 쓴다.
const stored = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback } catch { return fallback } }
let marks = stored('read', {}), lastWork = stored('lastWork', null)
const since = stored('readSince', null) ?? (() => { const at = new Date().toISOString(); localStorage.setItem('readSince', JSON.stringify(at)); return at })()
const isNew = w => w.id !== viewing() && unread(w, marks, since) // 지금 보고 있는 일은 새것이 아니다
const viewing = () => board || paged ? null : current
let drawnWork // 대화 칸을 마지막으로 그린 일
const scrolls = new Map() // 일마다 읽던 자리(맨 위에 보이던 말의 차례와 그 말이 놓인 높이. 보이지 않는 말은 자리를 어림해 두어 굴린 길이로는 못 돌아온다). 맨 아래를 보고 있었으면 적지 않는다(돌아오면 늘 맨 아래). 앱을 끄면 잊는다
// follow: 새 말을 따라가는지. 손으로 위로 굴리면 멈추고 맨 아래로 내리면 다시 따라간다. low: 지금 맨 아래에 붙어 있는지. placed: 마지막으로 아는 자리, scroller: 그 자리를 잰 칸, atop: 위를 읽을 때 맨 위에 보이던 말의 차례
let follow = true, low = true, placed = null, scroller = null, atop = 0, kept_ = null // kept_: 마지막으로 맞췄을 때 맨 위에 보이던 말과 그 높이
const talkBox = () => $(document.body.classList.contains('result') ? 'talk' : 'messages') // 문서가 있는 일은 바깥 칸이 구른다
const scrollTo_ = (box, top) => { if (box === scroller && !box.clientHeight) return; box.scrollTop = top; placed = box.scrollTop; scroller = box; kept_ = topmost(box) }
// 보이지 않아 자리를 어림해 둔 말로 옮겨 가기 전에, 그 둘레의 말까지 제 높이로 잡는다.
const realHeight = node => { const all = [...$('messages').children], n = all.findIndex(said => said.contains(node)); for (const said of all.slice(Math.max(0, n - 10), n + 11)) said.style.contentVisibility = 'visible'; return node }
// 맨 위에 보이는 말의 차례와 그 말이 놓인 높이, 그리고 그 자리로 돌아가기.
const topmost = box => { const top = box.getBoundingClientRect().top, all = [...$('messages').children], at = all.findIndex(node => node.getBoundingClientRect().bottom > top); return {at, off: at < 0 ? 0 : all[at].getBoundingClientRect().top - top} }
const stand = (box, {at, off}) => scrollTo_(box, box.scrollTop + realHeight($('messages').children[at]).getBoundingClientRect().top - box.getBoundingClientRect().top - off)
// 앱이 맞춘 자리에서 달라졌으면 손으로 굴린 것이다.
function settle(box) {
  if (box !== scroller || !box.clientHeight || Math.abs(box.scrollTop - placed) <= 1) return
  const now = topmost(box); if (now.at >= 0 && now.at === kept_?.at && Math.abs(now.off - kept_.off) <= 1) { placed = box.scrollTop; return } // 보이지 않던 위쪽 말의 높이가 잡혀 브라우저가 메운 것이다. 읽는 자리는 그대로다
  const was = placed, left = box.scrollHeight - box.scrollTop - box.clientHeight; placed = box.scrollTop
  if (placed < was && left <= 1) return // 글이 줄거나 칸이 커져 저절로 밀려 올라간 것이다
  follow = low = left < 80
  if (follow) { $('newer').hidden = true; return scrolls.delete(box.dataset.seen) }
  kept_ = now; atop = now.at; scrolls.set(box.dataset.seen, now)
}
// 답을 맞춰 둔 뒤 그 아래에 검산 결과나 바뀐 곳이 늦게 붙으면, 그동안 손으로 굴리지 않았을 때만 다시 맞춘다.
function reaim() { const box = talkBox(); settle(box); if (box === scroller && box.clientHeight && follow && !low && $('seek').hidden) aim(box, work()) }
// 새 말로 데려간다. 답을 기다리는 허락이나 물음이 있으면 그 첫머리부터 보인다. 문서가 있는 일은 끝내지 못한 까닭이나 되물은 것, 마지막 답의 첫 줄부터, 문서가 없으면 되물은 것부터, 나머지는 맨 아래를 보인다.
let awaited = '' // 맞춰 둔 물음이나 허락. 답해서 사라지면 다음 것이나 이어지는 글로 다시 간다
const asksNow = now => now?.question ? 'question' : now?.permits?.length ? `permit${now.permits[0].id}` : ''
function aim(box, now) {
  const said = kind => [...$('messages').children].findLast(node => node.classList.contains(kind)), rest = now?.state !== 'working', done = rest && now?.messages.findLast(m => m.who !== 'told' && !m.applied && !m.rejected && !m.restored)?.who === 'agent'
  const boxes = [...$('messages').children].filter(node => !node.dataset.n), held = asksNow(now) && (now.question ? boxes.findLast(node => node.matches('.question')) : boxes.find(node => node.matches('.ask'))) // 허락이 여럿이면 먼저 물은 것부터 본다
  const answer = held || (box === $('messages') ? rest && now?.messages.at(-1)?.asks?.length && [...$('messages').children].findLast(node => node.dataset.n)?.querySelector('.ask')
    : box === $('talk') && (now?.state === 'failed' && said('failed') || (document.body.classList.contains('tab-check') && !$('asks').hidden ? $('asks') : done && said('agent'))))
  scrollTo_(box, answer ? box.scrollTop + answer.getBoundingClientRect().top - box.getBoundingClientRect().top - (box.querySelector('header')?.offsetHeight || 0) - 12 : box.scrollHeight)
  follow = true; low = !answer; $('newer').hidden = true
}
function noteSeen() {
  const w = work(); if (board || paged || !w || !document.hasFocus() || shownDialog()) return false // 설정 같은 창이 대화를 가리고 있으면 아직 안 본 것이다
  return see(w)
}
function see(w) {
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
// 지금 보는 일을 하는 AI. 메인 대화와 새 일은 고른 AI로 하되, 그 AI의 사용량이 찼으면 다시 생길 때(until)까지 정해 둔 AI가 대신한다.
const standIn = () => ais.find(a => a.until > Date.now()), chosen = () => standIn() || ais.find(a => a.now), settled = a => a.now && a === chosen()
const workerOf = now => now && now.id !== MAIN ? now.ai || 'chatgpt' : chosen()?.id
const chosenAi = () => !work() && agents.find(a => a.seat === newAgent)?.ai || '' // 새 일을 맡을 에이전트에 따로 정해 둔 AI
const worker = () => chosenAi() || workerOf(work())
const lost = (now = work()) => down(now ? workerOf(now) : worker())
const MAIN = 'main', kept = {failed: '끝내지 못함', stopped: '멈춤', working: '하는 중', unsent: '말을 전하지 못한 일'}
const stamp = new Intl.DateTimeFormat('ko-KR', {month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit'}), when = at => stamp.format(new Date(at)) // 12월 19일 오후 10:42
const day = at => { const ago = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 864e5); return ['오늘', '어제'][ago] || new Date(at).toLocaleDateString('ko-KR', {...(new Date(at).getFullYear() !== new Date().getFullYear() && {year: 'numeric'}), month: 'long', day: 'numeric'}) }
let timer, raised = null, pressed = null, aimed = null // aimed: 마우스로 마지막에 누른 단추. raised: 알림이 난 자리. pressed: 마지막에 누른 단추. 알림이 떠 칸이 짧아져도 보이게 한다
// 첫 누름에 화면이 밀리면 두 번 누른 둘째가 그 자리에 온 다른 단추에 떨어진다. 그것은 버린다. 다시 그린 같은 단추를 이어 누르는 것은 받는다. 메뉴나 목록을 여닫는 단추는 연 것을 도로 닫지 않게 둘째를 버린다
addEventListener('click', event => {
  const button = event.target.closest?.('button')
  if (event.detail > 1 && (button !== aimed && button?.textContent !== aimed?.textContent || button?.matches('[popovertarget], [data-side]'))) { event.preventDefault(); event.stopImmediatePropagation(); return }
  pressed = button; if (event.detail) aimed = button // 키보드나 앱이 누른 것(0)은 세지 않는다
}, true)
// 짧은 알림은 5초 뒤에 사라지고 한 문장을 넘는 긴 알림은 남는다. 둘 다 다른 대화나 화면으로 가면 닫힌다. 안 된 까닭과 어느 대화에나 해당하는 알림(stay)은 닫을 때까지 남는다. 길어도 잘 끝났다는 알림은 stay를 false로 불러 글 길이만큼 두었다가 치운다.
let firm = false
const hush = () => { clearTimeout(timer); timer = 0; $('notice').hidden = true }, pass = () => { if (!firm) hush() }
// 알림 자리: 열린 창, AI를 연결하는 화면, 아니면 입력칸 위. 알림이 떠 있는 채로 화면이 바뀌면 다시 정한다.
function seatNotice() { const box = joining ? document.body : shownDialog() || $('form'); if ($('notice').parentElement !== box) box === $('form') ? box.prepend($('notice')) : box.append($('notice')) }
function notice(text, stay = text.length > 40 && 'here', go = null, label = '열기') { firm = stay === true; seatNotice(); raised = $('notice').parentElement; $('notice').replaceChildren(el('span', text), ...(go ? [el('button', label, {type: 'button', onclick: () => { hush(); go() }})] : []), el('button', '닫기', {type: 'button', onclick: () => { hush(); calm() }})); $('notice').hidden = false; if (raised.matches('dialog:modal')) $('notice').scrollIntoView({block: 'nearest'}); else if (raised.contains(pressed)) pressed.scrollIntoView({block: 'nearest'}); clearTimeout(timer); timer = stay ? 0 : setTimeout(hush, 5000 + Math.max(0, text.length - 40) * 100) }
document.addEventListener('close', event => { if (event.target === raised) hush(); else if (event.target.contains($('notice'))) seatNotice() }, true) // 창 안에서 난 알림은 그 창과 함께 닫는다
// 메뉴 화면에서 다른 갈래나 줄로 가면 그 화면에서 난 알림은 거둔다. 인터넷이 끊겼다는 것과 누를 것(되돌리기, 열기)이 붙은 알림은 남긴다.
const turnAway = () => { if (raised?.matches('.room') && $('notice').children.length < 3 && !saidNow(OFF)) hush() }
let lapse = null // 마지막에 안 된 일의 이름(name)과 그 알림(told). 같은 일이 다시 되면 거둔다
async function call(name, args) {
  let mine // 기다리는 동안 띄운 알림. 끝났을 때 그대로 떠 있으면 거둔다
  const slow = ['keepRoster', 'rosterWord'].includes(name) && setTimeout(() => { notice('명단을 바꾸는 중입니다. 보내던 말이 있으면 그 말이 나간 뒤에 바꿉니다.', true); mine = $('notice').firstChild }, 1000)
  try {
    const out = await agent.do(name, args)
    if (lapse?.name === name && lapse.told === $('notice').firstChild) hush()
    if (['undo', 'restore'].includes(name) && saidNow(MIXED)) hush()
    if (out?.listed || ['addShared', 'dropForm'].includes(name)) {
      // 명단에 새로 든 말은 쓰던 글이나 살피는 말에서 전에 풀어 두었어도 다시 가린다.
      const listed = new Set(out?.listed)
      for (const d of [draft(), ...drafts.values(), ...[...sends.values()].map(s => s.draft)]) {
        if (d.free) d.free.splice(0, d.free.length, ...d.free.filter(w => !listed.has(w)))
      }
      roster++; prompted = stored('rosterTip', false); draw()
    }
    return out
  } catch (error) { notice(error.message, true); lapse = {name, told: $('notice').firstChild}; throw error } finally { clearTimeout(slow); if (mine?.isConnected) hush() }
}
const quiet = promise => promise.catch(() => {})
// 일과 프로젝트 목록을 함께 새로 받는다. 빈 프로젝트가 바뀐 것은 앱이 따로 알리지 않는다.
const loadProjects = () => Promise.all([quiet(call('projects').then(list => { projects = list || [] })), quiet(call('directions').then(texts => { directions = texts || {} }))])
const reload = () => Promise.all([call('list').then(list => { works = list }), loadProjects()])

// 이번 말에 함께 갈 앞말의 사진. 고쳐서 다시 보내면 그 말부터 뒤에 넣은 사진이 모두 새 말로 옮겨 간다.
function earlier() {
  const now = work(), at = redo ? now?.messages.findIndex(m => m.who === 'teacher' && m.at === redo) ?? -1 : -1
  return [...new Set([...(at < 0 ? [] : now.messages.slice(at).flatMap(m => m.who === 'teacher' ? m.files || [] : [])), ...carry])].filter(name => now?.photos?.[name] && !now.photos[name].letters)
}
const draft = () => ({text: $('input').value, spot, files, carry, letters: letters.filter(f => files.includes(f) || earlier().includes(f)), hide: hides, free: frees, ignored, skip: skipNew, folders: foldersNew, called, redo, rewind: Boolean(redo) && $('rewind').checked, aside, project: newProject, agent: newAgent, ...(emptied && {lost: true}), plan: planNew})
const writing = seat => seat === place ? draft() : drafts.get(seat) || {files: []}
const filled = d => Boolean(d && [d.text, d.files, d.hide, d.free, d.ignored, d.skip, d.folders].some(part => part?.length)) // 새 일의 자리에 쓰다 만 것이 있는지
const merge = (a, b) => [...new Set([...(a || []), ...(b || [])])]
// 두 묶음을 합친다. 고쳐서 다시 보내던 말(redo)이 있으면 그 글은 그대로 두고, 다른 글은 고치기를 끝낸 뒤 돌아올 글(aside)에 둔다.
function together(a, b) {
  const lines = (...list) => list.filter(Boolean).join('\n'), at = a.redo ? a : b.redo ? b : null, other = at === a ? b : a
  const out = {text: at ? at.text : lines(a.text, b.text), spot: at ? null : a.spot || b.spot, redo: at?.redo || null, rewind: Boolean(at?.rewind), aside: at ? lines(at.aside, other.aside, other.text) : '', project: a.project || b.project || '', agent: a.agent || b.agent || '', plan: at ? at.plan : a.plan ?? b.plan}
  for (const name of ['files', 'letters', 'carry', 'hide', 'free', 'ignored', 'skip', 'folders', 'called']) out[name] = merge(a[name], b[name])
  return out
}
const saidNow = text => !$('notice').hidden && $('notice').firstChild?.textContent.startsWith(text)
const LOST = '앱을 껐다 켜서 넣어 두신 자료가 빠졌습니다. 다시 넣어 주세요.'
const MIXED = '숫자이던 칸에 글이 들어가, 이 칸을 쓰는 합계나 금액이 틀릴 수 있습니다. 숫자만 적으면 다시 맞게 계산합니다.' // 읽을 때까지 두고, 되돌리거나 다른 일로 가면 닫는다
function sayLost() { if (emptied && restored) { emptied = false; notice(LOST, true) } }
function take(seat) {
  const d = drafts.get(seat) || {}
  $('input').value = d.text || ''; files = d.files || []; letters = d.letters || []; carry = d.carry || []; hides = d.hide || []; frees = d.free || []; ignored = d.ignored || []; skipNew = d.skip || []; foldersNew = d.folders || []; planNew = d.plan; called = d.called || []; redo = d.redo || null; $('rewind').checked = Boolean(d.rewind); aside = d.aside || ''; newProject = d.project || ''; newAgent = d.agent || ''
  drafts.delete(seat)
  emptied = Boolean(d.lost); sayLost() // 켜는 중에 거쳐 가는 자리에서는 알리지 않고 둔다
  if (d.spot) doc = d.spot.document
  setSpot(d.spot || null)
}
// 고쳐서 다시 보내기를 그만둔다. 그 전에 쓰던 글이 있었으면 돌려놓는다.
// 고쳐 쓴 글이 있으면 그것도 남긴다.
function undone() { if (redo) { const own = $('input').value, same = own === work()?.messages.find(m => m.at === redo)?.text; $('input').value = [aside, same ? '' : own].filter(Boolean).join('\n\n') } redo = null; aside = ''; planNew = undefined; way.draw(); drawFiles() }
// project, agent: 새 일을 넣을 프로젝트와 맡을 에이전트. 주지 않으면 그 자리에서 쓰던 글의 것을 잇는다
// hold: 새 일이 막 시작됐다. 살피는 동안 이어 적은 글과 자료를 그 일로 들고 간다
function choose(id, {name = null, n = null, bare = false, project, agent, hold = false} = {}) {
  moved = true
  const to = bare ? 'bare' : id, changed = to !== place
  calm(); if (board || paged) pass(); board = false; paged = null
  if (changed) { pass(); if (saidNow(LOST) || saidNow(MIXED)) hush(); if (!hold) drafts.set(place, draft()); permitNew = '' }
  if (name && !changed) unveil()
  current = id; place = to; doc = name || (!changed ? doc : webs.has(id) && work()?.state === 'working' ? WEB : null); version = n
  if (id && id !== MAIN && id !== lastWork) { lastWork = id; localStorage.setItem('lastWork', JSON.stringify(id)) }
  if (changed) { if (!hold) take(to); side = null; $('seek').hidden = true; $('seeker').setAttribute('aria-expanded', false) } else sayLost() // 앞 일에서 찾던 말은 따라오지 않는다
  if (id == null && project != null) newProject = project
  if (id == null && agent != null) newAgent = agent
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
    if (spot === next && list.length) note.textContent = `${kinds ? `${kinds} 값은 말로 고치면 다른 문서 ${list.length}개에도 반영됩니다.` : `같은 수가 다른 문서 ${list.length}개에도 있습니다.`} ${list.map(d => d.name).join(', ')}`
  }, () => {})
  $('spot').hidden = !spot
  // 짚은 자리마다 번호를 붙여 문서와 입력칸에 같이 보인다. 번호를 누르면 그 자리만 뺀다.
  const without = k => { const [head, ...more] = all.filter((_, i) => i !== k).map(({more, ...p}) => p); setSpot(head ? {document: spot.document, version: spot.version, ...head, more} : null); $('input').focus() }
  $('spot').querySelector('span').replaceChildren(...all.map((p, k) => { const text = (p.shown || p.text || '').trim() || '(빈칸)', chip = el('button', '', {type: 'button', title: text + '\n눌러서 이 자리만 빼기', onclick: () => without(k)}); chip.append(el('b', k + 1), text.length > 24 ? text.slice(0, 24) + '…' : text); chip.setAttribute('aria-label', `${k + 1}번 자리 빼기: ${text}`); return chip }))
  $('spot').querySelector(':scope > button').title = all.length > 1 ? '선택 모두 해제' : '선택 해제'
  showPicks(); hint(); drawSpotActs()
}
// 보던 문서나 버전이 바뀌면 짚은 자리를 푼다. 쓰던 말이 있으면 자리 없이 보내지 않게 알린다. 하지 못한 까닭(firm)이 떠 있으면 덮지 않는다.
function dropSpot() {
  if (spot && $('input').value.trim() && !(firm && !$('notice').hidden)) notice('보던 문서가 바뀌어 짚은 자리가 풀렸습니다. 다시 눌러 주세요.')
  setSpot(null)
}
// 짚은 자리를 문서에 표시한다. 다른 화면에 다녀와 문서를 다시 열었을 때도 부른다.
function showPicks() {
  for (const node of $('page').contentDocument?.querySelectorAll('.picked') || []) { node.classList.remove('picked'); delete node.dataset.pick }
  if (!spot || $('page').dataset.at !== [current, spot.document, spot.version].join('/')) return // 이전 버전을 보는 중이다
  for (const [k, p] of [spot, ...spot.more || []].entries()) { const nodes = mark(p.spot, 'picked'); if (nodes[0]) nodes[0].dataset.pick = k + 1 }
}
// 한 곳만 선택했을 때 말로 시키지 않고 바로 고친다. 새 버전을 만들므로 되돌릴 수 있다. 하는 일이 있거나 적용을 기다리는 버전이 있으면 두지 않는다.
const xlsx = name => /\.xlsx$/i.test(name)
const rewording = new Map() // 자리마다 "글 고치기"에 쓰다 만 글. 다른 일이나 문서를 보고 와도 남는다
function drawSpotActs() {
  const box = $('spot').querySelector('.spot-acts'), at = spot, now = work(), file = at && now?.documents.find(d => d.name === at.document)
  const can = Boolean(file && !at.more?.length && now.state !== 'working' && !sending() && !file.pending && file.versions.at(-1).n === at.version)
  const place = can && $('page').dataset.at === [current, at.document, at.version].join('/') && $('page').contentDocument?.querySelector(selector(at.spot))
  const hwpx = /\.hwpx$/i.test(at?.document), inTable = Boolean(place && place.closest('td, th, [data-cell-spot]')), cell = can && (xlsx(at.document) || hwpx && inTable), plain = Boolean(place && hwpx && !inTable) // 파워포인트는 글만 바로 고친다
  const cells = [...place?.closest?.('tr')?.querySelectorAll('td') || []].map(td => td.textContent.trim()), who = cells.slice(0, cells.findIndex(text => /\p{L}/u.test(text)) + 1 || undefined) // 그 줄이 누구의 줄인지. 번호부터 처음 나오는 글(이름)까지다
  const seat = can && JSON.stringify([current, at.document, at.spot, at.text, who]), key = can ? JSON.stringify([seat, at.version, cell, plain]) : '' // seat: 쓰다 만 글을 두는 자리. 다른 칸을 고쳐 새 버전이 되어도 이어지고, 글이 바뀌었거나 줄이 밀려 다른 사람의 줄이 된 자리에는 채우지 않는다
  if (box.dataset.key === key) return // 다시 그려도 쓰던 글을 지우지 않는다
  if (at && rewording.has(box.querySelector('textarea')?.name)) notice('앞에서 적던 글은 아직 적용하지 않았습니다. 그 자리를 다시 누르면 이어 씁니다.')
  box.dataset.key = key; box.hidden = !can; box.replaceChildren()
  if (!can) return
  const run = async (op, text, told) => {
    const id = current, name = at.document
    box.inert = true
    let loose
    try { ({loose} = await call('quickEdit', {id, name, version: at.version, spot: at.spot, op, text})) } catch { box.inert = false; return box.querySelector('textarea')?.focus() } // 까닭은 call이 알린다
    box.inert = false; rewording.delete(op + seat)
    if (current === id && doc === name) { version = null; shown = '' }
    if (spot === at) setSpot(null)
    draw(); notice(loose ? MIXED : told, loose)
    if (current === id) $('input').focus()
  }
  const close = () => { box.querySelector('.spot-edit')?.remove(); for (const button of box.querySelectorAll('[aria-expanded]')) button.setAttribute('aria-expanded', false) }
  // 글을 적는 단추. 누르면 아래에 한 줄 입력칸이 열리고, 다시 누르면 닫힌다.
  const writes = (label, op, first, about, told) => {
    const button = el('button', label, {type: 'button', ariaExpanded: 'false', onclick: event => {
      const open = button.getAttribute('aria-expanded') === 'true'; close()
      if (open) return
      const edit = el('div', '', {className: 'spot-edit'}), area = el('textarea', '', {rows: 1, name: op + seat, value: rewording.get(op + seat) ?? first, oninput: () => rewording.set(op + seat, area.value)}), quit = () => { rewording.delete(op + seat); close(); button.focus() }
      const done = () => op === 'replace' && area.value === first ? quit() : run(op, area.value, told)
      area.setAttribute('aria-label', label)
      area.onkeydown = event => {
        if (event.isComposing) return
        if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); if (!event.repeat) done() }
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); quit() }
      }
      edit.append(area, el('button', '적용', {type: 'button', onclick: done}), el('button', '취소', {type: 'button', onclick: quit}), el('p', about))
      button.setAttribute('aria-expanded', true); box.append(edit); if (!event) return // 쓰다 만 글을 다시 보일 때는 쓰던 칸을 옮기지 않는다
      area.focus(); if (first.length > 20) area.setSelectionRange(first.length, first.length); else area.select() // 긴 문단은 몇 글자만 고치는 일이 많아 통째로 고르지 않는다
    }})
    if (rewording.has(op + seat)) queueMicrotask(() => { if (button.isConnected && button.ariaExpanded === 'false') button.onclick() }) // 두 번 눌러 이미 열었으면 둔다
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
  for (const [name, d] of unsaved) all.set(RULE + name, {...d, files: []})
  const forms = {agents: [...agentDrafts], learned: [...rewriting], charge: chargeDraft, timed: retiming ? timedNew : $('tdo').value} // 다른 칸에 쓰다 만 글
  if (Object.values(forms).some(v => v?.length)) all.set('forms', {text: JSON.stringify(forms), files: []})
  if (touched.soul) all.set('soul', {text: $('soul').querySelector('textarea').value, files: []})
  const list = [...all].filter(([seat, d]) => (d.text || d.lost || d.aside || d.spot || d.files.length || d.hide?.length || d.free?.length || d.ignored?.length || d.skip?.length || d.folders?.length) && (seat === null || seat === 'bare' || seat === 'soul' || seat === 'forms' || seat.startsWith(RULE) || works.some(w => w.id === seat))), now = JSON.stringify(list)
  if (now !== written_) { written_ = now; agent.do('keepDrafts', {list}).catch(() => { written_ = '' }) }
}
// 빈 입력 칸에는 마지막 답이 권한 다음 말을 흐리게 보이고, Tab을 누르면 칸에 채운다. 보내지는 않는다.
function suggested() {
  const now = work(), last = now?.messages.findLast(m => m.who !== 'told')
  return now?.state === 'done' && last?.who === 'agent' && !lost() && !$('input').value && !files.length && !spot ? last.next?.[0]?.trim() || '' : ''
}
function hint(event) {
  saveDrafts(); markPicks()
  underline(event?.type === 'input'); picks.look(event)
  const working = work()?.state === 'working'
  const along = redo ? earlier().filter(name => !letters.includes(name)).length : 0
  $('redo').hidden = !redo; $('redo').querySelector('span').textContent = `${working ? '하는 일을 멈추고 ' : ''}이 말부터 다시 합니다. 보내면 뒤에 나눈 말은 지워지고, 만든 문서와 넣은 자료는 남습니다.${along ? ` 앞서 넣은 사진 ${along}장도 함께 보냅니다.` : ''}`
  const also = redo ? rewinding(work(), redo) : ''; $('rewind').parentNode.hidden = !also; $('rewind').nextSibling.data = also
  $('send').disabled = sending() || lost() || !$('input').value.trim()
  for (const button of document.querySelectorAll('.ask [data-tell]')) button.hidden = !telling(button.dataset.tell)
  if (facing()) { const kept = replyOf(work()); kept.wrote = Boolean($('input').value.trim()) && (kept.wrote ?? true) } // 칸이 비면 그다음 쓰는 말은 답이다
  const asked = facing()?.question, note = answering() ? `위 물음의 답으로 보냅니다.${replyOf(work()).picks.size ? ' 고른 것도 함께 갑니다.' : ''}` : redo ? `입력칸에 있는 것은 고쳐서 다시 보낼 말입니다. ${asked?.choices.length ? '위에서 고르시거나 ' : ''}×를 눌러 고치기를 그만두셔야 답할 수 있습니다.` : `입력칸에 있는 것은 위 물음의 답이 아닙니다. ${asked?.choices.length ? '위에서 고르시거나 ' : ''}입력칸을 비우고 쓰시면 답이 됩니다.`
  $('answering').hidden = !asked; if ($('answering').textContent !== note) $('answering').textContent = note
  $('send').textContent = answering() ? '답하기' : '보내기'
  $('lost').hidden = !lost() || work()?.state === 'failed' && work().fail?.kind === 'login' && !work().fail.joined // 로그인이 풀려 멈춘 그 일에는 다시 연결하는 단추가 이미 있다
  $('input').placeholder = lost() ? '다시 연결하면 보낼 수 있습니다' : answering() ? '위 물음의 답을 써 주세요' : working ? files.length && work().protect ? '지금 하는 일이 끝난 뒤에 보낼 말' : files.length || spot ? '지금 하는 일이 끝나면 전할 말' : '하는 일에 바로 덧붙일 말 (끝난 뒤에 전하려면 Ctrl+Enter)' : files.length ? '넣은 자료로 할 일을 적어 주세요' : spot ? spot.more?.length ? '선택한 곳들을 어떻게 고칠까요?' : spot.text?.startsWith('=') && xlsx(spot.document) ? '선택한 곳을 어떻게 고칠까요? 수식 칸은 말로만 고칠 수 있습니다.' : '선택한 곳을 어떻게 고칠까요? 글자만 바꾸려면 문서에서 두 번 누르세요.' : suggested() ? `${suggested()}  (Tab을 누르면 채웁니다)` : current && current !== MAIN ? '이어서 할 말' : '맡길 일을 말해 주세요. /로 스킬, @로 자료를 고를 수 있습니다.' }
// 코드 블록은 기안문처럼 다른 곳에 붙여 넣을 글이다.
const paste = text => {
  const button = el('button', '복사', {type: 'button', onclick: () => quiet(call('copy', {text}).then(() => { button.textContent = '복사했습니다'; setTimeout(() => button.textContent = '복사', 2000) }))})
  const box = el('div', '', {className: 'paste'}); box.append(el('pre', text), button); return box
}
const selector = key => `[data-spot="${CSS.escape(key)}"], [data-cell-spot="${CSS.escape(key)}"]`
// 줄이 늘거나 준 칸에서 저쪽에 없는 줄만. 가를 수 없으면 null이고 칸 전체를 칠한다
const onlyHere = (text, other) => { if (!text || !other || !(text + other).includes('\n')) return null; const left = other.split('\n').map(l => l.trim()); return text.split('\n').filter(l => { const n = left.indexOf(l.trim()); if (n >= 0) left.splice(n, 1); return n < 0 }).join('') || null }
const cameLines = c => c.line == null ? onlyHere(c.after, c.before) : c.after, goneLines = c => c.line == null ? onlyHere(c.before, c.after) : c.before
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
function show(box, look) {
  box.hidden = !look; box.className = 'look'
  if (!look) return
  box.style.setProperty('--src', `url(${look.src})`); box.style.setProperty('--n', look.n); box.style.setProperty('--t', `${look.n * look.ms}ms`)
  box.classList.add(look.n > 1 ? 'moves' : 'still')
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
    const name = face.name || face.role, look = el('i', face.poses ? '' : name.slice(0, 1), {ariaHidden: 'true', className: face.pick ? 'plain' : ''})
    if (face.poses) { const inner = el('span'); show(inner, face.poses.work || face.poses.rest); look.append(inner) }
    const item = el('span', '', {title: `${name}: 일하는 중`}); item.append(look, name); return item
  }))
}
// 크게 보이는 아테나는 칸을 하나씩 그린다. 칸을 이은 긴 그림을 CSS로 밀면 이 크기에서는 다음 칸이 늦게 풀려 자리가 빈다.
// 다 푼 뒤에 바꾸므로 그동안은 앞 모습이 남는다. once는 한 번만 돌고 끝 칸에 멈춘다.
let reel, film, rolled = 0
async function roll(box, look, once) {
  const turn = ++rolled, image = Object.assign(new Image(), {src: look.src}); await image.decode()
  const sheet = await createImageBitmap(image); if (turn !== rolled) return sheet.close()
  clearInterval(reel); show(box, look); film?.close(); film = sheet
  const size = sheet.height, page = Object.assign(document.createElement('canvas'), {width: size, height: size}), pen = page.getContext('2d')
  const held = document.body.classList.contains('plain') && matchMedia('(prefers-reduced-motion: reduce)').matches; let at = held ? look.n >> 1 : 0 // 움직임을 끈 PC에서 기본 캐릭터는 자세가 갈리는 가운데 칸에 멈춘다
  const next = () => { pen.clearRect(0, 0, size, size); pen.drawImage(sheet, at * size, 0, size, size, 0, 0, size, size); if (once && at === look.n - 1) clearInterval(reel); at = (at + 1) % look.n }
  const was = held ? null : box.lastElementChild; box.replaceChildren(...(was ? [was] : []), page); next()
  if (was) { page.animate([{opacity: 0}, {opacity: 1}], 160); was.animate([{opacity: 1}, {opacity: 0}], {duration: 160, fill: 'forwards'}).onfinish = () => was.remove() } // 자세가 뚝 끊기지 않게 겹쳐 넘긴다
  if (!held) reel = setInterval(next, look.ms)
}
let posed = ''
function pose(name) {
  if (name === posed && name !== 'done') return
  posed = name
  const look = looks?.[name] || looks?.rest, box = $('athena').firstChild
  if (look?.n > 1) quiet(roll(box, look, name === 'done')); else { clearInterval(reel); rolled++; box.replaceChildren(); show(box, look) }
  clearTimeout(cheering); cheering = 0
  $('athena').classList.toggle('hop', name === 'done')
  if (name === 'done') cheering = setTimeout(() => pose('rest'), Math.max(1200, look ? look.n * look.ms : 0))
}
let talkTab = new Map() // 일마다 고른 왼쪽 탭('check' | 'chat'). 정할 것·바뀐 곳이 있으면 기본 'check'
function drawTalkTabs(now) {
  const box = $('talktabs'), hasCheck = Boolean(papered(now) && now?.state !== 'working' && (!$('asks').hidden || !$('summary').hidden || !$('changes').hidden))
  box.hidden = !hasCheck
  const fallback = now?.state === 'failed' ? 'chat' : 'check'
  const mode = hasCheck ? (talkTab.get(now.id) || fallback) : 'chat'
  document.body.classList.toggle('tab-check', hasCheck && mode === 'check')
  // 되물은 것은 답을 기다리는 것이라 '확인할 것'에서는 답보다 위에, 대화에서는 말한 차례대로 아래에 둔다.
  const asks = $('asks'), first = hasCheck && mode === 'check'
  if ((asks.nextElementSibling === $('messages')) !== first) first ? $('messages').before(asks) : $('messages').after(asks)
  for (const btn of box.querySelectorAll('button')) btn.setAttribute('aria-selected', String(btn.dataset.tab === mode))
  stops(box)
}
for (const btn of $('talktabs').querySelectorAll('button')) btn.onclick = () => {
  const now = work(); if (!now) return
  talkTab.set(now.id, btn.dataset.tab); drawTalkTabs(now); if (btn.dataset.tab === 'chat') aim($('talk'), now); else $('talk').scrollTop = 0
}
const brief = (status = '') => status.slice(status.lastIndexOf(': ') + 1).trim() // 좁은 자리에는 파일 이름을 빼고 하는 일만 적는다. 다 적힌 것은 대화와 펼친 것에 있다
function draw() {
  const now = work(); held = waits()
  for (const id of replies.keys()) if (!works.some(w => w.id === id && w.question)) replies.delete(id) // 엔진을 다시 켜면 같은 번호의 물음이 또 온다
  $('title').textContent = $('title').title = now?.title || '새 일'
  $('beside').hidden = !now?.messages.length || board || Boolean(paged); $('seeker').hidden = board || !now?.messages.length && !now?.documents.length // 찾을 대화도 문서도 없다
  drawProject(now)
  const busy = now?.state === 'working' ? now : null, others = works.filter(w => w !== now && w.state === 'working').length // 맨 위에는 보고 있는 일의 상태만 보인다. 다른 일은 몇 개인지만 알리고, 누르면 펼친다
  $('status').hidden = now?.state !== 'working'
  const failed = works.filter(w => w.state === 'failed').length, wrong = joining && !['pick', 'more', 'form', 'agree', 'wait', 'missing', 'old'].includes(joining)
  tell($('doing'), joining ? (['missing', 'old'].includes(joining) ? `Claude Code ${joining === 'old' ? '업데이트' : '설치'}를 기다리는 중` : wrong ? `${nameOf(joinee)}에 연결하지 못함` : joining === 'wait' ? other(joinee) && other(joinee).kind !== 'login' ? `${nameOf(joinee)}에 연결하는 중` : `${nameOf(joinee)} 로그인을 기다리는 중` : 'AI 연결을 기다리는 중')
    : busy ? brief(busy.status) : lost() ? `${nameOf(worker())} 연결이 끊김` : !navigator.onLine ? '인터넷이 끊긴 것으로 보임' : others ? `다른 일 ${others}개 하는 중` : failed ? `끝내지 못한 일 ${failed}개` : '') // 기다리는 것은 목록에 있고, 알릴 것이 없으면 비운다
  $('peek').ariaLabel = $('doing').textContent // 알림 자리(role=status)의 글은 단추 이름에 들어가지 않는다
  $('peek').hidden = !$('doing').textContent; $('peek').disabled = !busy && !others && !failed || Boolean(joining); $('peek').title = busy || others || !failed ? '지금 하는 일 펼치기' : '끝내지 못한 일 보기' // 하는 일은 펼치고, 끝내지 못한 일만 있으면 기다리는 것을 연다
  $('doing').classList.toggle('fail', wrong || !joining && !busy && (failed > 0 && !others || !navigator.onLine))
  $('athena').classList.toggle('on', joining ? joining === 'wait' : Boolean(busy))
  // 정말 일할 때만 일하는 모습이다(로그인을 기다릴 때는 테두리만). 하던 일이 모두 끝난 순간에 다 한 모습을 한 번, 끝내지 못했으면 갸웃한다.
  // 끝났어도 그 일에 선생님이 답할 것이 남았거나 전해 둔 다음 말이 곧 시작되면 다 한 모습은 건너뛴다. 새 일이 시작되면 다 한 모습을 보이던 중이라도 일하는 모습으로 간다.
  const last = works.find(w => w.id === drawn), ended = !joining && !busy && last?.state === 'done' && (held.some(x => x.w === last) || last.queued?.length) ? 'rest' : !joining && !busy && last?.state
  $('athena').classList.toggle('busy', !joining && Boolean(busy)); drawn = !joining && busy ? busy.id : ''
  if (busy && !joining) { $('athena').classList.remove('tilt'); pose(looks?.ask && held.some(x => x.w === busy && (x.w.question || x.permits.length)) ? 'ask' : 'work') } else if (ended === 'done') pose('done'); else if (ended === 'failed') { pose('rest'); $('athena').classList.add('tilt'); setTimeout(() => $('athena').classList.remove('tilt'), 900) } else if (!cheering || joining) pose('rest')
  drawSeats(!joining && busy?.seats || []); hint(); drawConnect(); drawPlan(); drawModel(); way.draw(); permits.draw(); quiet(drawShelf()); folders.draw()
  document.body.classList.toggle('home', current === MAIN)
  document.body.classList.toggle('board', board); $('board').hidden = !board; if (board) drawBoard()
  // 페이지 보기: 도구 자리(#toolbox)를 가운데 페이지 칸으로 옮겨 쓰고, 끝나면 문서 칸에 돌려놓는다
  document.body.classList.toggle('paged', Boolean(paged)); $('pageview').hidden = !paged
  if (paged && $('toolbox').parentElement !== $('pageview')) $('pageview').append($('toolbox'))
  if (!paged && $('toolbox').parentElement !== $('paper')) $('paper').insertBefore($('toolbox'), $('empty'))
  document.body.classList.toggle('blank', !joining && !now?.messages.length) // 아직 아무 말도 없는 첫 화면
  document.body.classList.toggle('result', widened(now))
  drawKits(now); drawFirst(now)
  drawSide(now)
  prepare(); drawFiles()
  drawChecks(); drawSummary(now); drawMessages(now); drawDocument(now); drawTalkTabs(now); drawSpotActs(); drawWorks() // 이력의 판 목록은 지금 보는 문서를 따른다
  queueMicrotask(() => { if (noteSeen()) drawWorks() }) // 오늘 화면은 메인 대화를 고른 뒤에 켜지므로 그 뒤에 센다
}
window.addEventListener('focus', () => { if (noteSeen()) drawWorks() })
document.addEventListener('close', () => { if (noteSeen()) drawWorks() }, true) // 대화를 가리던 창을 닫으면 그때 본 것으로 친다 // 앱을 보지 않는 사이 끝난 일은 창으로 돌아왔을 때 본 것으로 친다
// 이 일을 맡은 에이전트의 이름과 모습. 아테나가 하는 일이면 없다.
const faceOf = seat => { const face = seat && crew.find(f => f.seat === seat); return face ? {seat, name: face.name || face.role, drawn: Boolean(face.poses?.rest)} : null }
// 제목 아래의 에이전트와 프로젝트. 새 일이면 넣을 프로젝트를 보이고 뺄 수 있게 한다. 소식이 올 때마다 단추를 새로 만들지 않는다.
const goingTo = () => newProject || sends.get(place)?.draft.project || '' // 살피는 동안에는 보낸 말의 프로젝트
function drawProject(now) {
  const box = $('project'), name = now ? now.project || '' : goingTo(), free = !now && Boolean(newProject), who = faceOf(now ? now.id !== MAIN && now.agent : newAgent), led = Boolean(directions[name]), key = JSON.stringify([name, free, who?.name, !now, led])
  if (box.dataset.key === key) return
  box.dataset.key = key
  const mine = who && el('span', who.name, {className: 'who', title: `${who.name} 에이전트가 맡습니다`})
  if (mine && !now) mine.append(el('button', '×', {type: 'button', title: '아테나에게 맡기기', ariaLabel: `${who.name}에게 맡기지 않기`, onclick: () => { newAgent = ''; draw(); $('input').focus() }}))
  box.replaceChildren(...(mine ? [mine, ...(name ? [' · '] : [])] : []), name, ...(name ? [' · ', el('button', led ? '지침' : '지침 적기', {type: 'button', className: 'link', title: '이 프로젝트의 모든 일이 늘 따를 것을 적어 둡니다', onclick: () => editDirection(name)})] : []), ...(free ? [el('button', '×', {type: 'button', title: '프로젝트에 넣지 않기', ariaLabel: `${name} 프로젝트에 넣지 않기`, onclick: () => { newProject = ''; draw(); $('input').focus() }})] : []))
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
    if (place !== id) choose(id) // 답은 그 일에 오므로 메인 대화에서 골라도 그 일을 연다
    if (sends.has(id)) return // 그 일에서 보내던 말이 있으면 그것부터 보인다
    if (choice.plan === false && filled(draft()) && !redo && !spot) { // 입력 칸에 모은 정할 것의 답을 빼놓고 시작하지 않는다
      planNew = false; way.draw(); if (!jotted(choice.say)) typed([$('input').value.trimEnd(), choice.say].filter(Boolean).join('\n'))
      return $('form').requestSubmit()
    }
    const {hide = [], free = [], ignored = []} = writing(id)
    submit(id, {text: choice.say, files: [], hide, free, ignored, plan: choice.plan}, true)
  }
  return el('button', choice.label, {type: 'button', disabled: lost(work) || work?.state === 'working', onclick: send})
}
// go: 다른 자리에서는 그 일을 열어 계획을 보고 시작하게 한다
function planBox(w, go) {
  const box = el('div', '', {className: 'planned'}), row = el('div', '', {className: 'row'})
  if (go) { row.append(el('button', '열어서 보기', {type: 'button', onclick: go})); box.className = 'ask'; box.append(el('h2', '이 계획대로 시작할까요?'), row); return box }
  row.append(answer(w.id, {label: '이대로 시작', say: '이대로 시작해 주세요.', plan: false}))
  box.append(el('h2', '이 계획대로 시작할까요?'), el('p', `시작하기 전에는 문서를 바꾸지 않습니다. 고칠 곳이 있으면 이 ${w.id === MAIN ? '대화' : '일'}에 말해 주세요. 계획을 고쳐 다시 보여 드립니다.${w.protect && w.id !== MAIN ? '' : ' 시작은 아래 단추로만 합니다.'}`), row); return box
}
function differBox(list) {
  const box = el('div', '', {className: 'differ'})
  box.append(...list.flatMap(d => [el('p', `${d.kind}: 되돌린 문서는 ${d.mine}, 다른 문서는 ${d.theirs}`), el('small', d.names.join(', '))]))
  return box
}
// 교사가 아직 답하지 않은 것: 저장할지 묻는 학교 규칙과 기억(rule), AI가 말로 바꾸려는 설정(change). 메인 대화에는 시킨 일에서 나온 것도 함께 보인다.
const heldIn = w => [...(w.rules || []).map(rule => ({id: w.id, rule})), ...(w.changes || []).map(change => ({id: w.id, change, from: w.title}))] // from은 상자에 적는 이름이라 바뀌면 다시 그린다
const rulesOf = now => !now || now.state === 'working' ? [] : (now.id === MAIN ? works : [now]).flatMap(heldIn)
// 허락 상자에서 입력 칸의 글을 거절과 함께 전할 수 있는지. 그 일에 쓴 글만 있을 때다. 자료나 짚은 자리, @로 고른 것, 진행 방식을 바꾼 말은 하던 일에 끼워 넣지 못한다. 메인에 뜬 시킨 일의 상자에는 두지 않는다. 메인에 쓴 글은 메인에 할 말이다
const telling = id => id === place && !$('send').disabled && !files.length && !spot && !redo && !carry.length && !picksIn(draft()).length && !answering() && (planNew ?? planOf(work())) === planOf(work())
// 보호를 끈 일에서 AI가 되돌리기 어려운 명령을 하기 전에 묻는 상자. 보낸 말은 답이 아니다. 말과 함께 거절하려면 상자의 단추를 누른다
// 명령 맨 위의 # 줄은 AI가 교사에게 적은 설명이다(prompts.cjs). 명령은 그대로 다 보인다
const permitBox = w => (w.permits || []).map(({id: ask, text, at, always, why}) => {
  const told = text.match(/^#(?!!)[ \t]*(\S.*)/)?.[1]
  const box = el('div', '', {className: 'ask'}), row = el('div', '', {className: 'row'})
  const button = (label, answer) => el('button', label, {type: 'button', onclick: event => { if (event.detail < 2) quiet(call('permit', {id: w.id, ask, answer})) }}) // 두 번 누르면 같은 자리로 올라온 다음 명령까지 허락된다
  row.append(button('이번만 허락', 'once'), ...(always ? [button('이 일에서 계속 허락', 'always')] : []), button('하지 않기', 'no'))
  const tell = el('button', '하지 않고 쓴 말 전하기', {type: 'button', hidden: !telling(w.id), onclick: () => { if (telling(w.id)) submit(place, draft(), false, false, ask) }}); tell.dataset.tell = w.id; row.append(tell)
  box.append(el('h2', '이 PC에서 이렇게 해도 될까요?'), ...(/[가-힣]/.test(why) ? [el('p', `아테나의 엔진이 위험하다고 본 까닭: ${why}`)] : []), ...(told ? [el('p', `아테나의 설명: ${told}`), el('small', 'AI가 쓴 설명이라 명령과 다를 수 있습니다.')] : []), el('pre', text), ...(at ? [el('p', `돌리는 폴더: ${at}`)] : []), el('small', `${w.permission === 'always' && !why ? '늘 묻기로 해 두어' : '지우거나 덮어쓰는 것처럼 되돌리기 어려울 수 있는 일이라'} 멈추고 기다립니다. 30분 동안 답이 없으면 하지 않습니다.` + (w.folders?.length ? ' 작업 폴더 안의 파일은 사본이 있어 되돌릴 수 있습니다(100MB가 넘는 파일은 빼고).' : '')), row); return box
})
// 물음에서 고른 것. 상자는 다른 일을 보면 새로 그리므로 밖에 둔다. wrote: 물음이 처음 보일 때 입력 칸에 있던 말이 아직 있는지
const replies = new Map()
const replyOf = w => { if (replies.get(w.id)?.ask !== w.question.id) replies.set(w.id, {ask: w.question.id, picks: new Set()}); return replies.get(w.id) }
const facing = () => !board && !paged && work()?.question ? work() : null // 지금 보고 있는 물음의 일
// 입력 칸의 말이 물음의 답으로 가는지. 물음이 뜨기 전부터 쓰던 말은 아니다
const answering = () => Boolean(facing() && !files.length && !spot && !redo && replyOf(work()).wrote === false)
// 앱이 입력 칸에 되돌려 놓는 말도 물음의 답이 아니다
const notReply = id => { const w = works.find(w => w.id === id); if (w?.question) replyOf(w).wrote = true }
// AI가 일하다 멈춰 묻는 상자. 답하면 하던 일을 이어서 한다. 고르기만 두고, 다른 답은 입력 칸에 쓴다. go: 다른 자리에서는 그 일을 열어서 답하게 한다
function questionBox(w, go) {
  const {text, choices, first, many} = w.question, {ask, picks} = replyOf(w), box = el('div', '', {className: 'ask question'}), row = el('div', '', {className: 'row'})
  if (go) { row.append(el('button', '열어서 답하기', {type: 'button', onclick: go})); box.append(el('h2', text), row); return box }
  const reply = more => quiet(call('reply', {id: w.id, ask, ...more}))
  const done = el('button', '고른 것으로 답하기', {type: 'button', disabled: !picks.size, onclick: () => answering() ? replyTo(w, draft()) : reply({picks: [...picks].sort()})})
  row.append(...choices.map((label, n) => {
    const button = el('button', label, {type: 'button', onclick: () => { if (!many) return reply({picks: [n]}); picks.has(n) ? picks.delete(n) : picks.add(n); button.setAttribute('aria-pressed', picks.has(n)); done.disabled = !picks.size; hint() }})
    if (many) button.setAttribute('aria-pressed', picks.has(n))
    if (!n && first) button.append(el('small', '권함'))
    return button
  }))
  const last = el('div', '', {className: 'row'}); last.append(...(many ? [done] : []), el('button', '알아서 해 주세요', {type: 'button', className: 'link', onclick: () => reply({})}))
  box.append(el('h2', text), el('p', `${!choices.length ? '답은 아래 입력칸에 써 주세요.' : `${many ? '여러 개를 고르실 수 있습니다. ' : ''}다른 답은 아래 입력칸에 써 주세요.`} 답하시면 하던 일을 이어서 합니다.`), ...(choices.length ? [row] : []), last)
  return box
}
// 바뀔 곳은 지금 글과 바꿀 글을 줄마다 보인다. 길면 상자 안에서 굴려 단추가 멀어지지 않게 한다.
function changeBox(id, {id: ask, what, title, note, diff = [], save, no, look}) {
  const box = el('div', '', {className: 'ask change'}), row = el('div', '', {className: 'row'}), list = el('div', '', {className: 'diff', tabIndex: 0, role: 'group', ariaLabel: '바뀌는 내용'})
  const button = (label, no) => el('button', label, {type: 'button', onclick: () => { for (const b of row.children) b.disabled = true; quiet(answer(no).finally(() => { for (const b of row.children) b.disabled = false })) }}) // 두 번 눌러 이미 끝난 것을 다시 묻지 않게 한다
  // 예약은 예약한 일 화면에서처럼 보낼 글을 확인한 뒤에 넣는다
  const answer = async no => {
    const seen = look && !no ? await review({text: look.text, agent: look.agent, files: []}, {scheduled: true, bound: look.bound, hide: [...look.hide], free: [...look.free]}) : undefined
    if (seen === null) return
    await call('change', {id, ask, ...(no && {no}), ...(seen && {seen})}); if (!no) notice(look ? '예약을 저장했습니다. "예약한 일"에서 보실 수 있습니다.' : save === '이름 알려 주기' ? '이 일에서만 이름을 알려 주고 하던 일을 이어서 합니다.' : '말씀하신 대로 바꿨습니다.')
    if (what === '가린 말' && !no && place !== id && works.some(w => w.id === id)) choose(id) // 하던 일을 이어서 하므로 그 일을 연다
  }
  list.append(...diff.flatMap(({was, now}) => [...(was ? [el('del', was)] : []), ...(now ? [el('ins', now)] : [])]))
  row.append(button(save || '저장하기'), button(no || '하지 않기', true))
  const from = id !== current && id !== MAIN && works.find(w => w.id === id) // 메인 대화에는 여러 일의 상자가 함께 보인다
  box.append(...(from ? [el('small', `"${from.title}" 일에서 드린 물음`)] : []), el('h2', title), ...(note ? [el('p', note)] : []), ...(list.children.length ? [list] : []), row); return box
}
const ruleBox = list => list.map(({id, rule, change}) => {
  if (change) return changeBox(id, change)
  const box = el('div', '', {className: 'ask'}), row = el('div', '', {className: 'row'})
  const button = (label, no) => el('button', label, {type: 'button', onclick: () => quiet(call('rule', {id, rule, no}).then(() => { if (!no) notice('저장했습니다. 왼쪽 "업무"의 배운 것에서 확인하거나 지울 수 있습니다.', false) }))})
  // 학교 규칙이 아닌 것은 교사의 말에 없던 내용이라 확장이 저장을 미룬 기억이다. 받은 자료에 적힌 지시일 수 있다.
  const school = /^\[\s*학교\s*규칙\s*\]/.test(rule)
  row.append(button('저장하기', false), button('저장하지 않기', true))
  box.append(el('h2', school ? '학교 규칙으로 저장할까요?' : '기억해 둘까요?'), el('p', rule.replace(/^\[(학교 규칙|담당|취향)\]\s*/, '')),
    ...(school ? [] : [el('small', '선생님이 하신 말과 낱말이 많이 달라 바로 기억하지 않았습니다. 받은 자료에 적힌 지시일 수도 있으니, 선생님의 뜻이 맞을 때만 저장해 주세요.')]), row); return box
})
// 옆자리(go)에서는 고를 말을 바로 보내지 않고 그 일을 열게 한다. 무엇을 정하는지 문서와 함께 보고 거기서 고른다.
function askBox(id, asks, differ, go) {
  return asks.map((a, n) => { const box = el('div', '', {className: 'ask'}), row = el('div', '', {className: 'row'}); row.append(...(go ? [el('button', '열어서 고르기', {type: 'button', onclick: () => { visit(id); if (side === 'waits') shut(true) }})] : a.choices.length ? a.choices.map(c => asks.length > 1 ? pick(id, a, c) : answer(id, c)) : [el('button', '답 적기', {type: 'button', onclick: () => pen(id, a)})]), el('button', '넘기기', {type: 'button', className: 'link', ariaLabel: `${a.ask} 넘기기`, title: '답하지 않고 목록에서 뺍니다. 아테나가 만든 대로 둡니다', onclick: event => { event.target.disabled = true; quiet(call('passAsk', {id, ask: a.ask}).then(() => unjot(id, a))) }})); box.append(el('h2', a.ask), ...(a.differ && differ ? [differBox(differ)] : []), ...(a.why ? [el('p', a.why)] : []), row, ...(!go && n && n === asks.length - 1 ? [el('p', '정한 답은 아래 입력칸에 모입니다. 한 번에 보내세요.')] : [])); return box })
}
// 정할 것이 여럿이면 하나를 눌러도 보내지 않고 입력칸에 한 줄씩 모은다. 같은 물음의 다른 답을 누르면 바꾸고, 다시 누르면 뺀다.
const jotted = say => `\n${$('input').value}\n`.includes(`\n${say}\n`), markPicks = () => { for (const b of document.querySelectorAll('.ask button[data-say]')) b.ariaPressed = jotted(b.dataset.say) }
const unpicked = (text, choices) => choices.reduce((text, c) => text.replace(`\n${c.say}\n`, '\n'), `\n${text}\n`).slice(1).replace(/\n+$/, '') // 다른 물음의 꼬리와 같을 수 있어 줄이 통째로 같을 때만 뺀다
// 넘긴 물음에 골라 둔 답은 입력칸에서도 뺀다. 메인 대화에서 넘겼으면 그 일에 쓰다 만 글에서 뺀다
function unjot(id, {ask, choices}) {
  const lines = [...choices, {say: `${ask} → `}], d = drafts.get(id)
  if (id === place) typed(unpicked($('input').value, lines)); else if (d) d.text = unpicked(d.text, lines)
}
const typed = lines => { $('input').value = lines; $('input').dispatchEvent(new Event('input')) }
function pick(id, {choices}, {label, say}) {
  const button = el('button', label, {type: 'button', disabled: lost(works.find(w => w.id === id)), ariaPressed: id === current && jotted(say), onclick: () => {
    if (id !== current) choose(id) // 메인 대화에 온 물음은 그 일을 열어 적는다
    const on = jotted(say), rest = unpicked($('input').value, choices)
    typed(on ? rest : [rest, say].filter(Boolean).join('\n'))
  }})
  button.dataset.say = say; return button
}
// 고르기가 없는 물음은 물음을 입력칸에 적어 두고 그 뒤에 답을 쓰게 한다
function pen(id, {ask}) {
  if (id !== current) choose(id)
  const box = $('input'), head = `${ask} → `
  const spot = () => `\n${box.value}`.indexOf(`\n${head}`)
  if (spot() < 0) typed([box.value.replace(/\n+$/, ''), head].filter(Boolean).join('\n'))
  const from = spot() + head.length, end = box.value.indexOf('\n', from)
  box.focus(); box.setSelectionRange(end < 0 ? box.value.length : end, end < 0 ? box.value.length : end)
}
function numberBox(list, jump) {
  const box = el('ol', '', {className: 'numbers'})
  box.append(...list.map(n => {
    const item = el('li'), what = el(jump ? 'button' : 'div', '', {className: 'number', ...(jump ? {type: 'button', onclick: () => jump(n)} : {})}), value = el('span')
    value.append(...(n.before && n.before !== n.after ? [el('del', n.before), ' → '] : []), el('ins', n.after)); what.append(el('b', n.what), value); item.append(what, ...(n.why ? [el('p', n.why)] : []), ...(n.extra || [])); return item }))
  return box
}
// 답에 든 마지막 기안문. 파일로 만들지 않고 문서 탭 옆에 글로만 보인다. 제목은 같은 답에 든 것을 쓰고, 없으면 앞선 답에서 가장 최근 것을 쓴다.
const DRAFT = '__draft__', WEB = '__web__', OWNWEB = '__mine__', FILES = '__files__', TERM = '__term__', MINE = 'mine', webs = new Map() // webs: 앱 안에서 연 웹 화면(web.cjs)의 지금 모습. 일마다 하나다
const blocksOf = (m, kind) => [...(m?.text || '').matchAll(new RegExp('^[ \\t]*```' + kind + '[ \\t]*\\n([^]*?)\\n[ \\t]*```[ \\t]*$', 'gm'))]
function draftOf(now) {
  const said = (now?.messages || []).filter(m => ['agent', 'work'].includes(m.who)), k = said.findLastIndex(m => blocksOf(m, '기안문').length)
  if (k < 0) return null
  const m = said[k], body = blocksOf(m, '기안문').at(-1), titles = blocksOf(m, '제목'), before = said.slice(0, k).findLast(o => o.work === m.work && blocksOf(o, '제목').length)
  return {title: ((titles.findLast(t => t.index < body.index) || titles.at(-1) || blocksOf(before, '제목').at(-1))?.[1] || '').trim(), body: body[1]}
}
// 문서 칸을 펴는 일인지. 메인 대화는 여러 일의 답이 모이는 곳이라 기안문만으로는 펴지 않는다.
const papered = now => Boolean(now?.documents.length || webs.has(now?.id) || now && now.id !== MAIN && draftOf(now))
// 대화 옆에 교사가 연 것(브라우저, 파일, 터미널). 닫을 때까지 어느 대화에서든 옆에 남고, 문서가 있는 일로 가면 문서부터 보인다.
let kit = ''
const widened = now => papered(now) || Boolean(kit)
const latest = now => now?.messages.findLast(m => m.who === 'agent')
// 다시 적어 고쳐 보낼 수 있는 말: 마지막에 한 말. 자리를 짚어 한 말이면 자리 없이 보내게 되므로 없다고 본다.
const again = now => { const m = now?.messages.findLast(o => o.who === 'teacher' && !o.passed && !o.auto); return m && !m.spot ? m : null }
// 아직 정하지 않은 것. 되돌린 뒤에 문서가 또 바뀌었으면 그 물음은 맞지 않는다.
const finalOf = w => w?.messages.findLast(m => m.shield === undefined) // 보호를 바꿨다는 줄은 결과가 아니다
const asksOf = now => !now || now.state === 'working' ? [] : (latest(now)?.asks || []).filter(a => !a.differ || a.differ === now.documents.filter(d => !isTool(d)).map(d => d.versions.at(-1).n).join()) // 화면 도구의 판은 문서끼리 견준 물음과 무관하다(work.cjs restore와 같게)
// setuk: 열려 있는 세특 초안이나 채점표(rubric이 있다)의 내용. 세특이면 학생마다 볼 곳을 보이고 확인을 받는다. 누르면 그 학생의 줄로 간다.
// card: 한 명씩 보는 칸을 폈는지와 보고 있는 학생(세특은 줄 번호 at, 채점표는 줄 row). 새 버전이 되어도 보던 학생을 잇는다.
let setuk = null, card = {key: '', on: false, at: 0}
const unpair = () => { if (card.on && versus) { versus = false; $('versus').setAttribute('aria-pressed', false); single() } } // 넓은 칸을 펴면 견주기는 접는다
const sureBusy = new Set() // 확인을 적는 중인 학생의 자리. 목록과 카드의 단추를 함께 막는다
function setukBox(now) {
  const {name, rows, title, n: version} = setuk, drafts = rows.filter(r => r['세특']), none = rows.length - drafts.length, bare = drafts.filter(r => r.noEvidence).length, box = el('div', '', {className: 'ask'}), list = el('ol', '', {className: 'numbers students'}), acts = el('div', '', {className: 'row'})
  const head = el('h2'), save = el('button', '확인한 학생만 엑셀로 내보내기', {type: 'button', className: 'save', onclick: () => quiet(call('saveSure', {id: now.id, name, n: version}).then(done => { if (done) notice(`${done.count}명을 내보냈습니다. ${done.folder}`) }))})
  const neis = el('button', '나이스 양식에 채우기', {type: 'button', title: '나이스에서 엑셀로 받은 양식을 고르면 확인한 학생의 칸을 채워 새 파일로 저장합니다', onclick: () => quiet(call('fillNeis', {id: now.id, name, n: version}).then(done => { if (done) notice(`나이스 양식에 ${done.count}명을 채웠습니다. ${done.folder}`) }))})
  const done = drafts.filter(r => r.sure && !r.noEvidence).length // 근거가 빈 초안은 확인할 수 없고, 확인한 수에도 넣지 않는다
  head.textContent = `초안 ${drafts.length}명 가운데 ${done}명 확인${none ? `, 초안 없음 ${none}명` : ''}${bare ? `, 근거 보완 필요 ${bare}명` : ''}`; save.disabled = neis.disabled = !done
  const seat = r => [now.id, name, r.spot].join('/')
  const check = (r, back) => el('button', r.sure && !r.noEvidence ? '확인함' : '확인', {type: 'button', ariaLabel: `${[r['학번'], r['이름']].filter(Boolean).join(' ')} ${r.sure && !r.noEvidence ? '확인함' : '확인'}`, ariaPressed: Boolean(r.sure && !r.noEvidence), disabled: Boolean(r.noEvidence) || sureBusy.has(seat(r)), title: r.noEvidence ? '근거를 채운 뒤에 확인할 수 있습니다' : '', onclick: () => {
    const key = seat(r), want = !r.sure
    if (sureBusy.has(key)) return
    sureBusy.add(key); drawSummary(work())
    quiet(call('sure', {id: now.id, name, row: r, on: want}).then(() => { r.sure = want }).finally(() => { sureBusy.delete(key); drawSummary(work()); back()?.focus({preventScroll: true}) }))
  }})
  const key = `${now.id}/${name}`; if (card.key !== key) card = {key, on: false, at: 0}
  card.at = Math.max(0, Math.min(card.at, rows.length - 1))
  const again = (...marks) => { drawSummary(work()); marks.map(mark => $('setukview').querySelector(mark) || $('summary').querySelector(mark)).find(node => node && !node.disabled)?.focus({preventScroll: true}) }
  const one = el('button', card.on ? '원본 표로 돌아가기' : '한 명씩 나란히 보기', {type: 'button', className: 'one', ariaExpanded: String(card.on), onclick: () => { card.on = !card.on; unpair(); if (card.on) unveil(); again('.one') }})
  acts.append(neis, save, one)
  drawSetukView(now, rows, check, again)
  list.append(...rows.map((r, at) => {
    const item = el('li'), what = el('button', '', {type: 'button', className: 'number', onclick: () => { if (card.on) { card.at = at; again(`.students li:nth-child(${at + 1}) .number`) } const place = $('page').contentDocument?.querySelector(selector(r.spot)); if (place) reveal(place) }})
    what.append(el('b', [r['학번'], r['이름']].filter(Boolean).join(' ')), el('span', `${rows.some(o => o.area !== r.area) ? `${r.area} · ` : ''}${r['근거 수준']} ${r.bytes}바이트`))
    item.classList.toggle('bare', Boolean(r.noEvidence))
    item.append(what, ...(r.noEvidence ? [el('small', '근거 보완 필요', {className: 'badge'})] : []), ...[...r.issues, r['검토할 점']].filter(Boolean).map(t => el('p', t)), ...(r['세특'] ? [check(r, () => $('summary').querySelectorAll('.students li')[at]?.lastChild)] : []))
    return item
  }))
  box.append(head, el('p', title), el('p', '근거와 견주어 사실인지, 부풀린 곳은 없는지 확인해 주세요. 기재요령에 따라 AI 초안을 나이스에 그대로 넣을 수는 없습니다.'), acts, list)
  return box
}
// 학생별로 확인하고 내보내는 자리로 간다. 이런 초안은 "다른 곳에 저장"이 되지 않는데, 이 자리는 답 아래에 있어 안 보일 때가 많다.
function toStudents({id, name}) {
  if (current !== id || doc !== name || setuk?.id !== id || setuk.name !== name) return
  talkTab.set(id, 'check'); drawTalkTabs(work())
  const box = $('summary').querySelector('.students')?.closest('.ask'), next = box && [...box.querySelectorAll('.save, .one')].find(b => !b.disabled)
  next?.focus(); (next || box)?.scrollIntoView({block: 'center'}) // 낮은 창에서는 까닭을 적은 알림에 밀려 칸이 단추 하나만큼 낮아진다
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
  meta.append(el('h4', `${r.area || '세특'} 초안`), el('span', `${r.bytes} / ${r.limit || 1500}바이트 · ${r.year || 2026}학년도 기재요령`))
  const notes = el('div', '', {className: 'setuk-note'})
  notes.append(el('h4', '점검 결과'), ...(found.length ? found.map(t => el('p', t, {className: 'issue'})) : [el('p', '걸린 항목이 없습니다.', {className: 'ok'})]))
  sheet.append(meta, el('p', r['세특'] || '초안이 아직 없습니다.', {className: 'setuk-draft'}), notes)
  proof.append(ev, sheet)
  wrap.append(top, proof)
  view.replaceChildren(wrap)
}
// 채점표가 열려 있으면 정한 만큼을 보이고, 넓은 칸(#setukview)에서 한 답안씩 점수를 받는다. 점수는 교사가 하나씩만 정한다. 한꺼번에 정하는 단추는 두지 않는다.
// card.by: 무엇끼리 묶어 이어 볼지. card.hide: 정하기 전에는 AI의 제안을 가린다.
const seatOf = r => JSON.stringify([r['학번'], r['이름'], r['항목']]) // 새 버전에서 줄이 밀려도 같은 답안을 찾는다
const whoOf = r => [r['학번'], r['이름']].filter(Boolean).join(' ') || '이름 없음', BY = {항목: r => r['항목'] || '항목 없음', 학생: whoOf}
let scoring = false // 점수를 적는 중. 숫자를 잇달아 눌러 다음 학생의 점수까지 정하지 않게 한다
let carded = [] // 지금 넓은 칸에 그려 둔 것. 다른 소식으로 다시 그릴 때 적던 숫자와 초점을 잃지 않게, 그대로면 두고 바뀌었을 때만 새로 그린다
function gradeBox(now) {
  const {name, rows, rubric, issues, n: version} = setuk, box = el('div', '', {className: 'ask'}), list = el('ol', '', {className: 'numbers students'})
  const key = `${now.id}/${name}`; if (card.key !== key) card = {key, on: false, row: null, by: '항목', hide: card.hide}
  if (card.row && !rows.includes(card.row)) card.row = rows.find(r => seatOf(r) === seatOf(card.row))
  if (!card.row) card.on = false // 보던 답안이 없어졌으면 접는다. 다른 학생을 대신 보이면 그 학생에게 점수를 매기게 된다
  const groups = new Map(); for (const r of rows) groups.set(BY[card.by](r), [...(groups.get(BY[card.by](r)) || []), r])
  const line = [...groups.values()].flat(), r = card.row || line[0], here = r ? groups.get(BY[card.by](r)) : []
  const open = r => r.score === undefined && !r.blocked, left = rows.filter(open).length, done = rows.filter(r => r.score !== undefined).length, stale = rows.filter(r => r.was !== undefined).length
  const redraw = (mark = '.grade-card') => { drawSummary(work()); ($('setukview').querySelector(mark) || $('summary').querySelector('.one'))?.focus({preventScroll: true}); $('summary').querySelector('.students [aria-current=true]')?.scrollIntoView({block: 'nearest'}) }
  const go = (r, mark) => { card.row = r; card.on = true; unpair(); unveil(); redraw(mark) }
  const put = (r, score, off = false) => {
    if (scoring) return
    scoring = true
    quiet(call('score', {id: now.id, name, row: r, score, off}).then(() => {
      r.was = undefined; r.score = off ? undefined : score
      const at = line.indexOf(r), next = [...line.slice(at + 1), ...line.slice(0, at)].find(open)
      if (!off && !next) notice('정할 수 있는 점수를 모두 정했습니다.')
      if (!off && next && !card.hide) card.row = next // 제안을 가렸으면 견주어 보고 넘어가게 그 자리에 둔다
    }).finally(() => { scoring = false; if (setuk?.rows === rows) redraw(card.hide && !off ? '.next:enabled' : undefined) }))
  }
  const pick = el('select', '', {ariaLabel: `${card.by} 고르기`, onchange: () => go(groups.get(pick.value).find(open) || groups.get(pick.value)[0])})
  pick.append(...[...groups].map(([label, mine]) => el('option', `${label} · ${mine.filter(r => r.score !== undefined).length}/${mine.length}`, {value: label, selected: mine === here})))
  const save = el('button', '정한 점수만 엑셀로 내보내기', {type: 'button', className: 'save', disabled: !done, onclick: () => quiet(call('saveSure', {id: now.id, name, n: version}).then(done => { if (done) notice(`정한 점수 ${done.count}개를 내보냈습니다. ${done.folder}`) }))})
  const one = el('button', card.on ? '원본 표로 돌아가기' : '점수 매기기', {type: 'button', className: 'one', ariaExpanded: String(card.on), disabled: !rows.length, onclick: () => card.on ? (card.on = false, redraw()) : go(open(r) ? r : line.find(open) || r)})
  const acts = el('div', '', {className: 'row'}); acts.append(one, save)
  list.append(...here.map(o => {
    const item = el('li'), what = el('button', '', {type: 'button', className: 'number', ariaCurrent: String(card.on && o === r), onclick: () => go(o)})
    what.append(el('b', card.by === '항목' ? whoOf(o) : o['항목']), el('span', o.score !== undefined ? `${o.score}점` : o.blocked ? '정할 수 없음' : o.was !== undefined ? '다시 볼 것' : '아직', {className: o.score !== undefined ? 'done' : ''}))
    item.append(what); return item
  }))
  box.append(el('h2', `${new Set(rows.map(whoOf)).size}명 × ${rubric.length}항목 가운데 ${done}개 정함${stale ? `, 다시 볼 것 ${stale}개` : ''}`), el('p', '채점표의 점수는 AI의 제안입니다. 점수는 선생님이 정하고, 정한 것만 내보냅니다.'),
    ...[...issues.slice(0, 3), ...(issues.length > 3 ? [`그 밖에 볼 곳이 ${issues.length - 3}군데 더 있습니다.`] : [])].map(t => el('p', t, {className: 'left'})), acts, pick, list)
  drawGradeView(r, {line, here, left, redraw, go, put})
  return box
}
// 답안 칸. 왼쪽에 놓인다.
function answerPart(r) {
  const part = el('section', '', {className: 'setuk-ev'})
  part.append(el('h4', '답안'), r['답안'] ? el('p', r['답안']) : el('p', '빈 답안입니다.', {className: 'none'}), ...(r.astray ? [el('div', '답안이 넣은 자료의 글과 다릅니다. 잘못 옮겼는지 봐 주세요.', {className: 'again'})] : []))
  return part
}
// 점수 칸. 배점이 10 이하의 정수면 단추로 누르고, 그 밖의 점수(0.5점 같은 것)는 숫자로 적는다.
function scorePart(r, put) {
  const part = el('div', '', {className: 'grade-score', role: 'group', ariaLabel: '점수 정하기'}), max = r['배점'], whole = Number.isInteger(max) && max <= 10
  const field = el('input', '', {inputMode: 'decimal', autocomplete: 'off', ariaLabel: `점수 적기(${max}점까지)`, placeholder: whole ? '그 밖의 점수' : `0~${max}`, value: r.score === undefined || whole && Number.isInteger(r.score) ? '' : r.score})
  const form = el('form', '', {noValidate: true, onsubmit: event => { event.preventDefault(); if (field.value !== '') put(r, Number(field.value)) }})
  form.append(field, el('button', '정하기'))
  part.append(...(whole ? Array.from({length: max + 1}, (_, n) => { const button = el('button', n, {type: 'button', ariaPressed: String(r.score === n), ariaLabel: `${n}점`, onclick: () => put(r, n)}); if (max < 10) button.dataset.digit = n; return button }) : []), form)
  return part
}
function drawGradeView(r, {line, here, left, redraw, go, put}) {
  const view = $('setukview'), on = Boolean(r && card.on)
  view.hidden = !on; document.body.classList.toggle('setuk-open', on)
  if (!on) return carded = [], view.replaceChildren()
  const now = [setuk.rows, JSON.stringify([r, card, left, scoring])]
  if (view.querySelector('.grade-card') && now.every((v, k) => v === carded[k])) return
  const old = carded[0] && carded[0] !== setuk.rows && view.dataset.seat === seatOf(r) && view.querySelector('.grade-score input'), typing = old && document.activeElement === old // 새 버전이 와도 같은 답안이면 적던 점수를 옮긴다
  view.dataset.seat = seatOf(r)
  carded = now
  const at = line.indexOf(r), hidden = card.hide && r.score === undefined, wrap = el('div', '', {className: 'setuk-card grade-card', tabIndex: -1, ariaLabel: `${whoOf(r)}, ${r['항목']}`})
  const top = el('div', '', {className: 'setuk-top'}), who = el('div', '', {className: 'setuk-who'}), nav = el('div', '', {className: 'setuk-nav'}), proof = el('div', '', {className: 'setuk-proof'})
  const move = (label, name, to, title) => el('button', label, {type: 'button', className: name, title, disabled: !to, onclick: () => go(to)})
  who.append(el('h3', whoOf(r)), el('span', `${r['항목']} · ${here.indexOf(r) + 1} / ${here.length}`))
  nav.append(move('이전', 'prev', line[at - 1], '왼쪽 화살표'), move('다음', 'next', line[at + 1], '오른쪽 화살표'),
    el('button', '제안 가리고 매기기', {type: 'button', className: 'hide', ariaPressed: String(Boolean(card.hide)), title: '점수를 정한 뒤에 그 답안의 제안을 보여 줍니다', onclick: () => { card.hide = !card.hide; redraw('.hide') }}),
    el('button', card.by === '항목' ? '학생별로 보기' : '항목별로 보기', {type: 'button', className: 'turn', onclick: () => { card.by = card.by === '항목' ? '학생' : '항목'; card.row = r; redraw('.turn') }}),
    el('button', '원본 표', {type: 'button', onclick: () => { card.on = false; redraw() }}))
  top.append(who, nav)
  const sheet = el('section', '', {className: 'setuk-sheet'}), meta = el('div', '', {className: 'setuk-meta'}), notes = el('div', '', {className: 'setuk-note'}), found = [...r.issues, r['검토할 점']].filter(Boolean)
  meta.append(el('h4', '채점 기준'), ...(r['배점'] ? [el('span', `배점 ${r['배점']}점`)] : []))
  notes.append(...(hidden ? [el('h4', 'AI의 제안'), el('p', '가렸습니다. 점수를 정하면 보입니다.', {className: 'ok'})]
    : [el('h4', `AI의 제안${r['제안 점수'] ? ` · ${r['제안 점수']}점` : ''}`), el('p', r['근거'] || (r['제안 점수'] ? '근거를 적지 않았습니다.' : '아직 제안하지 않았습니다.')), ...found.map(t => el('p', t, {className: 'issue'}))]))
  sheet.append(meta, el('p', r['채점 기준'] || '적힌 기준이 없습니다.', {className: 'grade-rule'}), ...(r.was !== undefined ? [el('p', `다시 볼 것 · 지난 점수 ${r.was}점. 정한 뒤에 답안이나 기준이 바뀌었습니다.`, {className: 'again'})] : []),
    ...(r.blocked ? [el('p', r.blocked, {className: 'again'})] : [scorePart(r, put)]),
    ...(r.score !== undefined ? [el('button', `정한 점수 ${r.score}점 지우기`, {type: 'button', className: 'undo', onclick: () => put(r, 0, true)})] : []), notes)
  proof.append(answerPart(r), sheet)
  wrap.append(top, proof, el('p', left ? `남은 답안 ${left}개. ${r.score !== undefined ? '이 답안의 점수는 단추로만 바꿉니다. 좌우 화살표로 넘깁니다.' : `${r['배점'] < 10 && Number.isInteger(r['배점']) ? '숫자를 누르면' : '숫자를 적고 Enter를 누르면'} 정해지고, 좌우 화살표로 넘깁니다.`}` : '정할 수 있는 점수를 모두 정했습니다.', {className: 'grade-foot'}))
  view.replaceChildren(wrap)
  const field = old && view.querySelector('.grade-score input')
  if (field) { field.value = old.value; if (typing) field.focus({preventScroll: true}) }
}
// 넓은 칸이 펴져 있고 글을 쓰는 중이 아니면 숫자로 점수를, 좌우 화살표로 앞뒤 답안을 누른다. 배점이 한 자리가 아니면 숫자는 칸에 적히고 Enter로 정한다.
// 이미 정한 답안은 잘못 누른 숫자로 바뀌지 않게 단추로만 바꾼다. 경계 손잡이처럼 화살표를 이미 쓴 곳(defaultPrevented)의 글쇠는 듣지 않는다.
document.addEventListener('keydown', event => {
  const view = $('setukview')
  if (!view.querySelector('.grade-card') || !view.checkVisibility() || event.defaultPrevented || event.isComposing || event.ctrlKey || event.altKey || event.metaKey || event.target.closest?.('input, textarea, select') || document.querySelector('dialog[open]')) return
  const arrow = {ArrowLeft: '.prev', ArrowRight: '.next'}[event.key], field = view.querySelector('.grade-score input')
  if (arrow) view.querySelector(arrow).click()
  else if (!/^\d$/.test(event.key) || !field || event.repeat || view.querySelector('.undo')) return
  else if (view.querySelector('[data-digit]')) view.querySelector(`[data-digit="${event.key}"]`)?.click()
  else { field.value = event.key; field.focus() }
  event.preventDefault()
})
// 교사가 말로 정한 점수. AI가 올려 두었을 뿐이라 눌러야 정해진다.
const askedBox = now => Object.entries(now.asked || {}).filter(([, list]) => list.length).map(([name, list]) => {
  const box = el('div', '', {className: 'ask'}), row = el('div', '', {className: 'row'})
  const button = (label, no) => el('button', label, {type: 'button', onclick: () => quiet(call('scoreAsked', {id: now.id, name, no}).then(async ({done, left}) => {
    if (left.length) notice(`점수 ${done}개를 정했습니다. 답안이나 기준이 그새 바뀌어 정하지 않은 것: ${left.join(', ')}`, true); else if (!no) notice(`점수 ${done}개를 정했습니다.`)
    const seen = setuk, {grade} = seen?.rubric && seen.id === now.id && seen.name === name ? await call('view', {id: now.id, name, version: seen.n}) : {}
    if (grade && setuk === seen) { setuk = {...seen, ...grade}; drawSummary(work()) }
  }))})
  row.append(button('이대로 정하기', false), button('버리기', true))
  box.append(el('h2', `말씀하신 점수 ${list.length}개`), el('p', `"${name}"에 적을 점수입니다. 아직 정해지지 않았으니 맞는지 보고 눌러 주세요.`),
    numberBox(list.map(a => ({what: `${whoOf(a)} · ${a['항목']}${a.same ? ' · AI 제안과 같음' : ''}`, before: a.was === undefined ? '' : `${a.was}점`, after: `${a.score}점`}))), row)
  return box
})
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
  const out = d.source?.name ? [el('small', `출처: ${d.source.name}${d.source.ocr ? ' (사진에서 읽은 값 · 확인 필요)' : ''}`, {className: 'src', title: d.source.text || ''})] : []
  const n = verified.versions[d.name], old = verified.pending // 자리는 검산한 버전의 것이다. 그 사이 줄이 밀린 새 버전에서 다른 값을 고치지 않는다
  if (d.suggest && d.spot && now.state !== 'working' && now.documents.some(x => x.name === d.name)) out.push(el('button', `"${d.suggest}" 값으로 맞추기`, {type: 'button', className: 'fit', disabled: old, title: old ? '문서가 바뀌어 다시 검산하는 중입니다' : '', onclick: event => { const {target} = event; target.disabled = true; quiet(fitTo(now.id, d, n).finally(() => { target.disabled = false })) }}))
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
    $('input').value = [$('input').value.trim(), `"${d.name}"의 ${d.shown} 값을 맞춰 주세요. 맞는 값은 ${d.suggest}입니다.`].filter(Boolean).join('\n'); hint(); $('input').focus()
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
  if (now.documents.length && !now.documents.some(d => isOffice(d.name))) return [] // 맞춰 볼 글이 없다
  // 문서가 그대로여도 답(기안문)이나 받은 자료가 바뀌면 다시 본다. 앱이 넣은 것이 같으면 기억한 것을 준다.
  const key = [now.id, now.messages.length, ...now.documents.map(d => d.name + d.versions.at(-1).n)].join('/')
  if (verified.key !== key) { verified = {key, pending: true, versions: Object.fromEntries(now.documents.map(d => [d.name, d.versions.at(-1).n])), out: verified.key.startsWith(now.id + '/') ? verified.out : undefined}; checkNumbers(now.id).then(out => { if (verified.key === key) { verified.out = out; verified.pending = false; drawSummary(work()); reaim() } }) }
  // 받은 자료와 다른 것은 자료가 지난 분기나 다른 반의 것이면 다른 것이 맞아, 틀린 곳으로 세지 않고 따로 접어 둔다
  const out = verified.out, box = el('div', '', {className: 'ask verify'}), wrong = out?.list.filter(d => !d.given) || [], apart = out?.list.filter(d => d.given) || []
  { const seen = now.documents.find(d => d.name === doc); $('checked').hidden = out === undefined || Boolean(kit) && doc === kit || Boolean(seen) && (version ?? seen.pending?.n ?? seen.versions.at(-1).n) !== seen.versions.at(-1).n } // 검산은 적용된 최신 판을 본 것이다
  $('checked').textContent = !out ? '숫자 검산 못 함' : ['숫자 검산', wrong.length ? `어긋난 곳 ${wrong.length}` : apart.length ? '' : '어긋난 곳 없음', apart.length ? `자료와 다른 곳 ${apart.length}` : ''].filter(Boolean).join(' · '); if (out?.skipped?.length) $('checked').textContent += ' · 뺀 시트 있음'; $('checked').classList.toggle('off', Boolean(wrong.length) || out === null)
  if (out === undefined) return []
  if (!out) { box.append(el('p', '숫자를 PC에서 맞춰 보지 못했습니다. 날짜, 인원, 금액을 직접 확인해 주세요.')); return [box] }
  const looked = Object.entries(out.looked).filter(([, n]) => n).map(([kind, n]) => `${kind} ${n}곳`).join(', '), unread = out.unread ? ` 검산에서 읽지 못한 자료 ${out.unread}개와는 맞춰 보지 못했습니다.` : ''
  const left = out.broken?.length ? [el('p', `열지 못해 검산에서 뺀 문서: ${out.broken.join(', ')}`, {className: 'left'})] : []
  if (out.skipped?.length) left.push(el('p', `크기가 커서 검산에서 뺀 시트: ${out.skipped.map(s => `${s.file} (${s.sheet})`).join(', ')}`, {className: 'left'})) // 접힌 채로도 보이게 늘 펴 둔다
  const numbers = list => numberBox(list.map(d => ({...d, what: `${d.kind} · ${d.name}`, after: d.shown.length > 40 ? d.shown.slice(0, 40) + '…' : d.shown, extra: sourceBox(now, d)})), d => { if (!now.documents.some(x => x.name === d.name)) return d.name === '기안문' && draftOf(now) ? choose(current, {name: DRAFT}) : notice('문서 파일이 아니어서 그 자리로 갈 수 없습니다. 답에 있는 기안문을 확인해 주세요.'); goal = d; land(); if (goal) choose(current, {name: d.name}) })
  const others = apart.length ? [el('details', '', {className: 'fine', open: opened.has('apart')})] : []; for (const o of others) { o.ontoggle = () => o.open ? opened.add('apart') : opened.delete('apart'); o.append(el('summary', `받은 자료와 값이 다른 곳 ${apart.length}`), el('p', '지난번 문서나 다른 반의 자료처럼 때와 대상이 다르면 값이 다른 것이 맞습니다. 이번 자료인데 다르면 확인해 주세요.'), numbers(apart)) }
  if (!wrong.length) { // 어긋난 곳이 없으면 한 줄로 줄이고, 무엇을 보았는지는 눌러서 편다. 맞춰 본 것이 없는데 이상이 없다고 하지는 않는다
    if (!apart.length) $('checked').hidden = true // 같은 말을 문서 위에서 되풀이하지 않는다
    const fine = el('details', '', {className: 'verify fine', open: opened.has('verify')}); fine.ontoggle = () => fine.open ? opened.add('verify') : opened.delete('verify')
    fine.append(el('summary', (looked ? '숫자 검산 · 어긋난 곳 없음' : '검산할 숫자가 없음') + (out.unread ? ` · 맞춰 보지 못한 자료 ${out.unread}개` : '')), el('p', (looked ? `PC에서 ${looked}을 맞춰 보았고 ${apart.length ? '받은 자료와 다른 것 말고는 ' : ''}차이를 찾지 못했습니다. 보지 않은 숫자가 맞다는 뜻은 아닙니다.` : 'PC에서 맞춰 볼 수 있는 요일, 표의 합계, 같은 줄이 없었습니다.') + unread))
    if (!left.length && !others.length) return [fine]
    const both = el('div'); if (others.length) { fine.classList.remove('verify'); both.className = 'verify' } both.append(fine, ...others, ...left); return [both]
  }
  box.append(el('h2', `제출 전에 확인할 숫자가 ${wrong.length}군데 있습니다`), el('p', `PC에서 ${looked}을 맞춰 보았습니다. 어느 쪽이 맞는지는 선생님이 정해 주세요.${unread}`), ...left,
    numbers(wrong), ...others)
  return [box]
}
$('checked').onclick = () => { unveil(); $('summary').querySelector('.verify')?.scrollIntoView({block: 'center', behavior: 'smooth'}) }
// 글에 적힌 값을 찾는 식. 더 긴 수의 일부(1,406,000원 속 406,000원)나 부호가 다른 수(-5,000원 속 5,000원)는 같은 값으로 보지 않는다.
const exactly = text => new RegExp(`(?<![\\d,.${/^[-−]/.test(text) ? '' : '\\-−'}])${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\d,.]\\d|\\d)`)
function drawSummary(now) {
  const sure = document.activeElement?.closest('.students [aria-pressed], .setuk-card:not(.grade-card) [aria-pressed]'), row = [...$('summary').querySelectorAll('.students li')].indexOf(sure?.closest('li')) // 확인을 누른 자리. 다시 그려도 초점을 그 학생에 둔다
  $('checked').hidden = true // 검산한 결과가 있을 때 verifyBox가 다시 보인다
  const m = now?.documents.length && now.state !== 'working' ? latest(now) : null, list = m?.numbers || [], asks = m ? asksOf(now) : [], rules = m ? rulesOf(now) : []
  // 채점표는 AI가 일하는 중이나 새 버전을 여는 사이에도 둔다(load). 그 사이 정한 점수는 본 답안의 지문과 함께 적혀, 답안이 바뀌었으면 다시 볼 것이 된다
  const students = setuk && setuk.id === now?.id && now.documents.some(d => d.name === setuk.name && (setuk.rubric ? setuk.fresh : m && d.versions.at(-1).n === setuk.n))
  if (!students) drawSetukView(null)
  $('asks').hidden = !asks.length; $('asks').replaceChildren(...askBox(now?.id, asks, m?.differ))
  const boxes = [...(m ? askedBox(now) : []), ...ruleBox(rules), ...(students ? [setuk.rubric ? gradeBox(now) : setukBox(now)] : [])], check = [...(m && now.documents.some(d => !isTool(d)) ? verifyBox(now) : [])] // 화면 도구만 만든 일은 맞춰 볼 숫자가 없다
  $('summary').hidden = !list.length && !boxes.length && !check.length
  $('summary').replaceChildren(...boxes, ...(list.length ? [numberBox(list, n => {
    const inside = $('page').contentDocument, token = n.after.match(/[-−]?\d(?:[\d,.]*\d)?(?:\s*(?:만\s*원|만원|원|명|개|일|월|년|시|분|%|점|권|회|차|쪽|줄))?/)?.[0]
    const find = (marks, text) => { const value = exactly(text); return [...inside?.querySelectorAll(marks) || []].find(node => value.test(node.textContent)) }
    const place = find('[data-spot]', n.after) || token && find('[data-spot], [data-cell-spot]', token)
    place ? reveal(place) : notice('지금 보는 문서에는 이 값이 없습니다. 다른 문서를 열어 보세요.')
  })] : []), ...check)
  drawTalkTabs(now)
  if (sure && !sure.isConnected) (row < 0 ? $('setukview') : $('summary').querySelectorAll('.students li')[row])?.querySelector('[aria-pressed]')?.focus({preventScroll: true})
}
const unveil = () => { if (document.body.classList.contains('result') && !$('paper').checkVisibility()) shut(true) } // 좁은 창에서는 옆자리가 문서 칸에 선다. 문서를 보려는 때는 옆자리를 닫는다
function reveal(place) { unveil(); const page = place.closest('[data-page]'); if (page?.hidden) flip(place.ownerDocument.defaultView.frameElement, page.dataset.page); place.scrollIntoView({block: 'center'}) } // 부드럽게 굴리면 그 사이 글꼴이나 창 폭이 정해지며 배율을 다시 맞출 때(fit.mjs measured) 가다가 멈춘다
// 기다리는 것 한 줄의 설명. 첫 화면과 오늘 화면이 같이 쓴다.
const todoOf = ({w, asks, rules, failed, late, permits, plan}) => { const missed = late.filter(item => !item.go).length; return [w.question && '일하다 멈춰 묻는 것', permits.length && `허락할지 묻는 것 ${permits.length}개`, plan && '시작을 기다리는 계획', asks.length && `정할 것 ${asks.length}개`, ...[['저장할지', rules.filter(x => x.rule).length], ['바꿀지', rules.filter(x => x.change).length]].map(([what, n]) => n && `${what} 묻는 것 ${n}개`), failed && (w.fail?.short || '끝내지 못함'), missed && `하지 못한 예약 ${missed}개`].filter(Boolean).join(', ') }
// 아직 아무 말도 없는 화면. 입력칸은 늘 아래에 있고, 위에는 맡기는 법 한 줄과 기다리는 것만 둔다.
function drawFirst(now) {
  $('first').hidden = Boolean(joining) || (current === MAIN ? Boolean(now?.messages.length) : current != null)
  if ($('first').hidden) return
  const on = now ? now.protect : $('protect').checked
  $('first').children[1].textContent = on ? '자료의 이름, 연락처, 학번을 가려서 AI에 보냅니다. 놓친 말이 있을 수 있으니 파일 이름 옆에서 가린 결과를 확인해 보세요.' : `개인정보 보호를 끈 ${current === MAIN ? '대화' : '일'}입니다. 이름과 연락처를 가리지 않고 그대로 보냅니다.`
  const who = current === MAIN ? null : faceOf(newAgent), does = who && agents.find(a => a.seat === newAgent)?.does
  $('first').firstElementChild.textContent = who ? `${who.name}에게 맡깁니다.${does ? ` 맡길 일: ${does}` : ''}` : `${current !== MAIN && goingTo() ? `"${goingTo()}" 프로젝트에서 새 일을 엽니다. ` : ''}무엇이든 말로 맡기세요. 한글, 엑셀, PDF 파일은 창에 끌어다 놓으면 됩니다.${current === MAIN ? ' 올해 맡으신 업무를 말씀해 주시면 기억합니다.' : ''}`
  if ($('hints').dataset.day !== dayKey(new Date())) drawHints() // 날이 바뀌면 본보기도 바뀐다
  drawNudge()
  const rows = current !== MAIN ? [] : held.map(h => {
    const {w} = h, todo = todoOf(h)
    if (!todo) return null
    const row = el('button', '', {type: 'button', onclick: () => { if (w.id === MAIN) { lookIn('waits'); draw() } else choose(w.id) }}); row.append(el('b', nameIn(w)), el('span', todo)); return row
  }).filter(Boolean)
  $('first').lastElementChild.replaceChildren(...(rows.length ? [el('h2', '선생님을 기다리는 것'), ...rows] : []))
}
// 맡기는 말의 예. 누르면 보내지 않고 아래 칸에 적어만 둔다. 쓰던 글이 있으면 그 뒤에 붙인다.
const jot = text => { const was = $('input').value.trim(); if (was !== text.trim() && !was.endsWith(` ${text.trim()}`)) $('input').value = [was, text].filter(Boolean).join(' '); // 두 번 눌러도 같은 말이 겹치지 않는다
  $('input').dispatchEvent(new Event('input')); $('input').focus() }
// 빈 메인 대화에서만 권한다. 정해 둔 것은 바로 사라지고, 다 정했으면 다가온 마감과 행사로 바뀐다. 메뉴 화면을 닫을 때마다 새로 읽는다(leave).
const SETUP = {clock: ['시간표', '이번 주 수업과 다음 수업이 이 화면에 보이고, 수업마다 메모를 적습니다'], term: ['맡은 일', '마감이 가까운 일이 챙길 것과 퇴근 전 정리에 모입니다'], year: ['학사일정', '우리 학교를 정하면 문서의 날짜가 행사와 겹치는지 봅니다'], names: ['학생 명단', '넣어 둔 이름은 자동으로 못 찾아도 늘 가려 보냅니다'], soul: ['말투와 태도', '아테나가 답하는 말투를 고쳐 씁니다']}
let known = null, learning = null // learning: 지금 기다리는 조회. 그사이 메뉴에서 무언가를 정했으면 그 답은 쓰지 않는다
const learn = () => { if (learning) return; const mine = learning = {}; quiet(Promise.all([call('today'), call('roster'), call('soul')]).then(([{year, duties}, {lists}, soul]) => { if (learning === mine) known = {year, duties, lists, mine: soul.mine} }).finally(() => { if (learning === mine) { learning = null; if (known) drawNudge() } })) }
function drawNudge() {
  const box = $('nudge'), gone = () => { box.hidden = true; delete box.dataset.key }
  if (current !== MAIN || $('first').hidden) return gone()
  if (!known) return learn()
  const shut = JSON.parse(localStorage.getItem('nudgeShut') || '[]'), {setup, duty, event} = nudges(known, shut), today = dayKey(new Date()), key = JSON.stringify([setup, duty, event, today])
  if (box.dataset.key === key) return // 같은 것이면 다시 그리지 않아 초점이 남는다
  const row = (name, about, onclick) => { const button = el('button', '', {type: 'button', onclick}); button.append(el('b', name), el('span', about)); return button }
  const rows = setup ? setup.map(id => row(...SETUP[id], () => { if (id === 'soul') { wanted = 'settings'; enter($('settings')); showPane('soul') } else $(id).click() }))
    : [...(duty ? [row(duty.due < today ? '지난 마감' : '다가온 마감', `${duty.text} · ${dateText(duty.due)}까지`, () => handOver(duty))] : []), ...(event ? [row('다가온 행사', `${event.name} · ${dateText(event.day)}`, () => jot(`${dateText(event.day)} ${event.name} 준비에 필요한 서류를 만들어 줘.`))] : [])]
  if (!rows.length) return gone()
  const head = el('h2', setup ? '먼저 해 두면 좋은 것' : '지금 해 볼 만한 일')
  head.append(el('button', '닫기', {type: 'button', title: setup ? '다시 보이지 않습니다. 메뉴와 설정에서 언제든 정할 수 있습니다' : '오늘은 보이지 않습니다', onclick: () => { localStorage.setItem('nudgeShut', JSON.stringify([...shut.filter(s => s === 'setup'), setup ? 'setup' : dayKey(new Date())])); drawNudge(); $('input').focus() }}))
  box.setAttribute('aria-label', head.firstChild.data); box.replaceChildren(head, ...rows); box.dataset.key = key; box.hidden = false
}
const openly = say => say.endsWith(' ') ? `${say}…` : say // 뒤를 이어 적는 본보기는 잘린 글로 보이지 않게 한다
function drawHints() {
  $('hints').dataset.day = dayKey(new Date())
  $('hints').replaceChildren(el('h2', '예를 들면'), ...examples().map(({name, say}) => { const row = el('button', '', {type: 'button', onclick: () => jot(say)}); row.append(el('b', name), el('span', openly(say))); return row }),
    el('button', '스킬 모두 보기', {type: 'button', className: 'all', onclick: () => $('skills').click()}))
}
// 입력칸의 AI와 모델. 메인 대화와 새 일에서 고르면 앞으로 쓸 AI가 바뀌고, 맡긴 일에서 고르면 그 일만 바뀐다. 모델 목록은 헤르메스가 준 것뿐이다.
const bare = (a, model) => a?.picked && model.startsWith(a.id + ':') ? model.slice(a.id.length + 1) : model.split(':').slice(1).join(':') // 제공자 이름을 뗀 모델 이름
const standing = () => `${ais.find(a => a.now).name} 사용량이 ${standIn().unsure ? '언제 다시 생기는지 몰라' : '다시 생기는'} ${when(standIn().until)}쯤까지 정해 두신 AI(${standIn().name})로 합니다.`
const DEPTHS = [['default', '알아서'], ['low', '얕게'], ['medium', '보통'], ['high', '깊게'], ['xhigh', '아주 깊게']]
let effort = 'default'
quiet(call('effort').then(now => { effort = now; drawModel() }))
function drawModel() {
  const now = work(), own = chosenAi(), task = now && now.id !== MAIN ? now : null, busy = task?.state === 'working', at = now?.state === 'working' ? now.ai || 'chatgpt' : worker()
  const me = ais.find(a => a.id === at) || task && ais.length && {id: at, name: task.aiName || 'AI', gone: true} // 연결을 끊은 AI로 하던 일도 여기서 다른 AI로 바꾼다
  const model = task?.model && !me.gone ? bare(me, task.model) : me?.model
  $('brain').hidden = !me || Boolean(joining)
  $('brain').textContent = me ? [me.name, model, effort !== 'default' && DEPTHS.find(d => d[0] === effort)?.[1]].filter(Boolean).join(' · ') : ''
  $('brain').disabled = switching || sends.size > 0
  $('brain').title = $('brain').disabled ? '말을 보내고 나면 바꿀 수 있습니다.' : own ? '이 에이전트에 정해 둔 AI로 합니다. 에이전트 화면에서 바꿉니다.' : task ? '이 일의 AI와 모델, 생각하는 깊이 고르기' : standIn() ? standing() : 'AI와 모델, 생각하는 깊이 고르기'
  if ($('brain').hidden || $('brain').disabled) $('brains').hidden = true
  $('brain').setAttribute('aria-expanded', !$('brains').hidden)
  if ($('brains').hidden) return
  const held = $('brains').contains(document.activeElement)
  // 바꾸는 동안에는 보내지 못한다. 열어 둔 대화를 닫고 새 모델로 다시 여는 사이에 보낸 말이 옛 AI로 가지 않게 한다.
  const turn = async (a, m) => { switching = true; draw(); try { if (task) await call('move', {id: task.id, ai: a.id, model: m}); else { if (m && m !== a.model) await call('setModel', {ai: a.id, model: m}); if (!settled(a)) await call('use', {ai: a.id}); ais = await call('ais', {}) } } catch {} finally { switching = false; draw(); $('input').focus() } }
  const pick = (a, m) => { const mine = a === (task ? me : chosen()) && m === (task ? model : a.model), row = el('button', m || a.name, {type: 'button', role: 'menuitemradio', onclick: () => { foldModel(); if (mine && (task || settled(a))) return; if (!task && settled(a)) turn(a, m); else consent(a.id, null, () => turn(a, m)) }}); row.setAttribute('aria-checked', mine); return row }
  const depth = ([key, name]) => { const row = el('button', name, {type: 'button', role: 'menuitemradio', onclick: () => { foldModel(); if (key !== effort) quiet(call('setEffort', {effort: key}).then(() => { effort = key; drawModel() })) }}); row.setAttribute('aria-checked', key === effort); return row }
  const deep = [el('h3', '생각하는 깊이'), ...DEPTHS.map(depth), el('p', '깊을수록 어려운 일을 잘하지만 오래 걸리고 사용량이 많이 듭니다. 모든 일에서 다음 말부터 바뀝니다.')]
  const say = task ? `이 일만 다음 말부터 바뀝니다. 다른 AI로 바꾸면 이 일에서 나눈 대화와 자료가 그 AI로 갑니다.${task.protect ? ' 이름과 연락처는 똑같이 가립니다.' : ''}` : '바꾸면 메인 대화의 다음 말과 새로 맡기는 일부터 그 AI와 모델을 씁니다.'
  const choices = () => [...ais.filter(a => a.state === 'on' && !down(a.id)).flatMap(a => [el('h3', a.name), ...[...new Set([...(task && a === me ? [model] : []), a.model, ...(a.models || [])])].map(m => pick(a, m))]), ...(standIn() && !task ? [el('p', standing())] : []), el('p', say)]
  if (own) $('brains').replaceChildren(...deep); else $('brains').replaceChildren(...(busy ? [el('p', '이 일의 AI와 모델은 하는 일이 끝나거나 멈춘 뒤에 바꿀 수 있습니다.')] : choices()), ...deep, el('button', '다른 AI 연결하기', {type: 'button', role: 'menuitem', className: 'link', onclick: () => { foldModel(); $('prefs').click() }}))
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
// 캐릭터와 하는 일은 왼쪽 목록의 머리에 있다. 목록이 보이지 않는 동안(접었을 때, 연결 화면, 좁은 창의 메뉴 화면)에는 위 줄로 온다.
const narrow = matchMedia('(max-width: 64rem)'); narrow.onchange = () => draw()
function placeFace(inside) {
  const face = $('athena').parentElement, head = $('logo').parentElement, home = inside ? head : $('top')
  if (face.parentElement === home) return
  const at = document.activeElement
  if (inside) { head.prepend(face); head.after($('seats')) } else $('status').before(face, $('seats'))
  if (face.contains(at)) at.focus() // 옮기면 초점이 풀린다
}
let leaks = [] // 켜져 있는, 이 PC에서 프로그램을 돌리는 플러그인
const drawLeaks = () => quiet(call('runningPlugins').then(list => { leaks = list; draw() }))
function drawSide(now) {
  const open = side ?? (widened(now) ? '' : 'history'), room = document.querySelector('.room[open]')
  $('side').hidden = !open
  for (const button of document.querySelectorAll('[data-side]')) { button.setAttribute('aria-expanded', !room && button.dataset.side === open); $(button.dataset.side).hidden = button.dataset.side !== open }
  $('prefs').setAttribute('aria-expanded', room === $('settings')); drawWaits(); placeFace(open && !joining && !(room && narrow.matches))
  $('close').textContent = '목록으로'
  $('protect').disabled = sending()
  if (now) $('protect').checked = now.shieldNext ?? now.protect // shieldNext: 지금 하는 말이 끝나면 바꾸기로 한 것
  const on = now ? now.protect : $('protect').checked, sends = (now?.messages || []).filter(m => m.sent)
  $('fixed').hidden = !now; $('bare').hidden = !on; $('caution').hidden = on
  $('fixed').firstElementChild.textContent = !now ? '' : now.shieldNext !== undefined ? `지금 하는 말이 끝나면 ${now.shieldNext ? '켭니다' : '끕니다'}. 바로 바꾸려면 멈추기를 누르세요.` : on ? '끄면 다음 말부터 이 대화와 자료를 이름 그대로 보냅니다.' : '켜면 앞에서 나눈 말과 자료를 다시 가려 새 대화로 잇습니다. 이미 나간 말은 되돌릴 수 없습니다.'
  $('shield').textContent = on ? '보호 켜짐' : '보호 꺼짐'; $('shield').classList.toggle('off', !on)
  // 이 PC에서 프로그램을 돌리는 플러그인이 켜져 있으면 보호를 켠 일에서도 그 사실을 늘 알린다. 설정의 플러그인 칸에서는 일과 상관없이 보인다
  const leak = `이 PC에서 프로그램을 돌리는 플러그인(${leaks.join(', ')})이 켜져 있습니다. 그 프로그램은 이름을 가리기 전의 내용을 볼 수 있어 개인정보 보호를 보장할 수 없습니다.`
  for (const line of document.querySelectorAll('.leaky')) { const near = line.parentElement === $('form'); line.textContent = near ? `켜 둔 플러그인(${leaks[0]}${leaks.length > 1 ? ` 외 ${leaks.length - 1}개` : ''}) 때문에 개인정보 보호를 보장할 수 없습니다.` : leak; line.title = near ? leak : ''; line.hidden = !leaks.length || !on && !line.closest('#plugins') }
  document.querySelector('[data-side=privacy]').textContent = `보호 ${on ? '켜짐' : '꺼짐'}`
  $('privacy').querySelector('b').textContent = on ? '켜짐' : '꺼짐'; $('privacy').querySelector('b').classList.toggle('off', !on)
  drawPairs(now)
  $('sends').replaceChildren(...(sends.length ? sends.map(m => { const row = el('button', '', {type: 'button', onclick: () => quiet(showSent(now.id, [].concat(m.sent)))}); row.append(el('b', when(m.at)), el('span', counted(m) || '보기')); return row }) : [el('p', '아직 없습니다.')]))
}
// 맡긴 일이 지금까지 한 것과 지금 하는 것
// AI가 할 일을 적어 두었으면 아직 하지 않은 것을 다음 할 일로 잇는다.
const span = sec => sec < 60 ? `${sec}초` : `${Math.floor(sec / 60)}분${sec % 60 ? ` ${sec % 60}초` : ''}` // 걸린 시간
// 나눠 맡긴 담당 한 줄. 그 담당만 멈출 수 있다. 엔진이 하던 것을 거두기까지 몇 초 동안은 멈추는 중으로 보인다.
const titled = label => crew.some(f => f.role === label) ? label : `${label} 담당` // 화면에 보이는 그 이름으로 부른다. 처음부터 있는 셋은 "자료 담당", 교사가 만든 것은 "통계 도우미" 꼴이다
function crewLine(now, c) {
  const li = el('li', (c.seats.map(titled).join(', ') || '담당') + (c.goal ? `: ${c.goal}` : ''), {className: c.end ? '' : 'on'}), sec = Math.round(((c.end || Date.now()) - c.at) / 1000), time = el('small', c.goal == null && !c.end ? '일하는 중' : span(sec))
  if (c.goal != null && !c.end) time.dataset.since = c.at
  li.append(time)
  if (c.end ? c.stopped : c.halting) li.append(el('small', c.end ? '멈춤' : '멈추는 중'))
  else if (c.goal != null && !c.end) { const button = el('button', '멈추기', {type: 'button', className: 'link', ariaLabel: `${li.firstChild.data} 멈추기`, title: '이 에이전트만 멈춥니다. 나머지는 이어서 합니다', onclick: () => quiet(call('stopOne', {id: now.id, who: c.id}))}); button.dataset.at = `crew/${c.id}`; li.append(button) }
  return li
}
setInterval(() => { for (const time of document.querySelectorAll('[data-since]')) time.textContent = span(Math.round((Date.now() - time.dataset.since) / 1000)) }, 1000)
// 끝난 단계에는 그 일을 하고 있던 시간을 붙인다.
function stepBox(now) { const box = el('ul', '', {className: 'steps'}), list = now?.steps?.length ? now.steps : [now?.status || ''], todo = now?.todo || [], clocked = now?.clocked || [], spent = s => Math.round(clocked.reduce((sum, c, k) => c.s === s && clocked[k + 1] ? sum + clocked[k + 1].at - c.at : sum, 0) / 1000); box.append(...list.map(s => { const li = el('li', s, {className: s === now?.status ? 'on' : ''}), sec = s === now?.status ? 0 : spent(s); if (sec) li.append(el('small', span(sec))); return li }), ...(now?.crew || []).map(c => crewLine(now, c)), ...(todo.length ? [el('li', '다음 할 일', {className: 'ahead'}), ...todo.map(t => el('li', t))] : [])); return box }
// 선생님을 기다리는 것: 시작을 기다리는 계획, 정할 것, 저장하거나 바꿀지 묻는 것, 끝내지 못한 일. 여러 일에 흩어진 것을 한곳에 모은다.
// 끝내지 못한 일의 옛 물음은 세지 않는다. 답하던 중에 끊긴 것일 수 있어 그 일을 열어 다시 하게 한다. 한도에 닿은 일(left)은 답을 다 받았으므로 센다. draw가 한 번 세어 둔다.
let held = []
const waits = () => works.map(w => ({w, failed: w.state === 'failed', asks: w.state === 'failed' && w.fail?.kind !== 'left' ? [] : asksOf(w), rules: heldIn(w), late: w.late || [], permits: w.permits || [], plan: planned(w)})).filter(x => x.w.question || x.plan || x.permits.length || x.asks.length || x.rules.length || x.failed || x.late.length)
const waiting = () => held.reduce((sum, x) => sum + Boolean(x.w.question) + x.plan + x.permits.length + x.asks.length + x.rules.length + x.failed + x.late.some(item => !item.go), 0)
// 예약한 시간에 하지 못한 일. 저절로 하지 않고 한 번에 묶어 묻는다.
const lateBox = all => {
  const list = all.filter(item => !item.go), using = ais.find(a => a.now)?.id // 하겠다고 한 것은 차례를 기다리는 중이라 다시 묻지 않는다
  if (!list.length) return []
  const box = el('div', '', {className: 'ask'}), row = el('div', '', {className: 'row'}), button = (label, go) => el('button', label, {type: 'button', onclick: () => quiet(call('late', {go, ids: list.map(item => item.id)}))})
  row.append(button('지금 하기', true), button('건너뛰기', false))
  box.append(el('h2', `예약한 시간에 하지 못한 일이 ${list.length}개 있습니다. 지금 할까요?`), ...list.map(item => el('p', `${item.told}: ${item.text.length > 80 ? item.text.slice(0, 80) + '…' : item.text}${item.with ? ' · 학교 양식과 자료, 지난 대화도 봄' : ''}${item.protect ? '' : ' · 개인정보 보호 끔'}${item.ai !== (agents.find(a => a.seat === item.agent)?.ai || using) ? ' (예약한 뒤에 쓰는 AI가 바뀌었습니다. 실행하면 지금 쓰는 AI로 합니다.)' : ''}${item.lack ? `\n${item.lack}` : ''}`, {title: item.text, className: item.lack ? 'lack' : ''})), row)
  return [box]
}
const nameIn = w => w.id === MAIN ? '메인 대화' : w.title
const tell = (node, text) => { if (node.textContent !== text) node.textContent = text } // 알림 자리에 같은 글을 거듭 쓰면 화면 읽기 프로그램이 거듭 읽는다
function drawWaits() {
  const list = held, n = waiting(), button = document.querySelector('[data-side=waits]')
  tell(button, n ? `기다림 ${n}` : '기다림'); button.hidden = !n && $('waits').hidden
  document.querySelector('[data-side=history]').textContent = $('side').hidden ? '목록' : $('history').hidden ? '목록으로' : document.querySelector('.room[open]') ? '목록' : '목록 접기' // 메뉴 화면을 연 동안에는 누르면 그 화면을 닫고 목록을 보인다
  if ($('waits').hidden) return
  $('waits').lastElementChild.replaceChildren(...(list.length ? list.flatMap(({w, asks, rules, failed, late, plan}) => [el('button', nameIn(w), {type: 'button', className: 'go', title: '이 일 열기', onclick: () => visit(w.id)}),
    ...(w.protect === false ? [el('p', '개인정보 보호를 끈 일입니다. 답은 그대로 보냅니다.')] : []), ...(failed ? [el('p', `${w.fail?.short || '끝내지 못함'}. 열어서 볼 수 있습니다.`)] : []), ...(w.question ? [questionBox(w, () => { visit(w.id); if (side === 'waits') shut(true) })] : []), ...permitBox(w), ...(plan ? [planBox(w, () => { visit(w.id); if (side === 'waits') shut(true) })] : []), ...askBox(w.id, asks, latest(w)?.differ, true), ...ruleBox(rules), ...lateBox(late)]) : [el('p', '지금은 없습니다. 정할 것이나 저장하거나 바꿀지 묻는 것이 생기면 여기에 모입니다.')]))
}
// 맨 위 "지금 하는 일"을 누르면 하는 일마다 한 것, 하는 것, 다음 할 일을 편다.
let crews = new Map()
function drawPlan() {
  const busy = works.filter(w => w.state === 'working')
  if (!busy.length || joining) $('plan').hidden = true // 펼칠 일이 없어지면 접는다
  $('peek').setAttribute('aria-expanded', !$('plan').hidden)
  if ($('plan').hidden) return
  const at = $('plan').contains(document.activeElement) && document.activeElement.dataset.at
  // 달라지지 않은 일은 자리도 옮기지 않는다. 누르고 있던 단추가 사라지면 누른 것이 없던 일이 된다.
  crews = new Map(busy.map(w => { const key = JSON.stringify([w.id, nameIn(w), w.status, w.steps, w.todo, w.clocked, w.crew]); return [key, crews.get(key) || [el('h3', nameIn(w)), stepBox(w)]] }))
  const nodes = [...crews.values()].flat(), rows = $('plan').children
  for (const node of [...rows]) if (!nodes.includes(node)) node.remove()
  nodes.forEach((node, n) => { if (rows[n] !== node) $('plan').insertBefore(node, rows[n] || null) })
  if (at) $('plan').querySelector(`[data-at="${at}"]`)?.focus()
}
$('peek').onclick = () => { if (!works.some(w => w.state === 'working')) return document.querySelector('[data-side=waits]').click(); $('plan').hidden = !$('plan').hidden; drawPlan() }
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
      table.append(row('이 PC에서', 'AI에 보낸 글', 'th'), ...(all ? list : list.slice(0, 6)).map(p => row(p.real, p.free ? `${p.fake} (지금은 가리지 않음)` : p.fake, 'td')))
      $('pairs').replaceChildren(...(list.length ? [el('h3', '이 일에서 가려 보낸 것'), table] : []), ...(!all && list.length > 6 ? [el('button', `그 밖의 ${list.length - 6}개 모두 보기`, {type: 'button', onclick: () => show(true)})] : []))
    }
    show(false)
  }, () => { paired = '' })
}
const counted = m => Object.entries(m.count || {}).map(([k, n]) => `${KIND[k] || k} ${n}`).join(', ') + (m.sharedCount ? ` · 이 가운데 ${m.sharedCount}개는 양식·공통 자료에서` : '')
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
  const late = m => m.who === 'told' && now.messages.findIndex((o, n) => o.who === 'work' && o.work === m.work && n > now.messages.indexOf(m)) > lastSaid // 결과가 아직 맨 아래에 보인다. 끼워 넣은 말은 따로 오는 결과가 없어 수로 견주지 않는다
  let date = ''
  // 답한 뒤에 붙은 앱의 말(되돌렸다는 말 따위)은 그 말의 끝이 아니다. 답 없이 앱의 말로 끝났으면 멈춘 것이다.
  return groups.flatMap(({list, items}, n) => {
    const said = list[0], label = day(said.at), head = groups.length > 1 && label !== date ? [el('h2', label, {className: 'by day'})] : []
    date = label
    const reports = list.filter(m => m.who === 'work')
    if (said.who !== 'teacher' || n === groups.length - 1 || list.some(late) || list.some(m => m.open || stuck(m, now))) return [...head, ...items]
    const ends = list.filter(m => m.who === 'work' ? reports.findLast(o => o.work === m.work) === m : m === list.findLast(o => o.who === 'agent' || o.who === 'app' && o.shield === undefined && (o.fail || !list.some(a => a.who === 'agent')))), bad = ends.find(m => m.fail)
    const docs = new Map(); for (const m of reports) for (const d of m.documents) { const key = m.work + d.name; docs.set(key, docs.get(key) || d.version === 1) } // 여기서 새로 만든 문서인지
    const made = [...docs.values()].filter(Boolean).length, fixed = docs.size - made
    const asks = ends.reduce((sum, m) => { const job = works.find(w => w.id === (m.work || now.id)); return sum + (now.messages.findLast(o => o.who === m.who && o.work === m.work) === m && finalOf(job)?.text === m.text ? asksOf(job).length : 0) }, 0)
    const told = [...(docs.size ? [`문서 ${[...(made ? [`${made}개 만듦`] : []), ...(fixed ? [`${fixed}개 고침`] : [])].join(', ')}`] : []), ...(bad ? [el('span', bad.fail.short, {className: 'fail'})] : ends.some(m => m.state === 'unsent') ? [kept.unsent] : ends.some(m => m.state === 'stopped' || m.who === 'app') ? [kept.stopped] : []), ...(asks ? [el('em', `정할 것 ${asks}개`)] : [])]
    const box = el('details', '', {className: 'past', open: opened.has(said.at)}), row = el('summary', '', {onclick: () => opened.has(said.at) ? opened.delete(said.at) : opened.add(said.at)}), result = el('span')
    result.append(...(told.length ? told.flatMap((t, k) => k ? [', ', t] : [t]) : ['답함'])); row.dataset.at = said.at
    row.append(el('b', said.passed || said.text), result); box.append(row, ...items)
    return [...head, box]
  })
}
// 도중에 한 말, 돌린 것과 결과, 연 파일과 주소를 차례대로. 폈을 때만 읽어 오고, 하는 동안에는 펴 둔 사이 이어서 새로 읽는다.
const trod = new Map()
function trodRows(rows) {
  return rows.map(({said, head, code, tail, bad, on, cut}) => {
    if (cut) return el('li', `앞의 ${cut}개는 줄였습니다.`)
    if (said) return el('li', said, {className: 'said'})
    const li = el('li', head, {className: on ? 'on' : ''}), long = (text, name) => el('pre', text, {ariaLabel: name, tabIndex: 0})
    if (on || bad) li.append(el('small', on ? '하는 중' : '안 됨', {className: bad ? 'bad' : ''}))
    li.append(...(code ? [long(code, '돌린 것')] : []), ...(tail ? [long(tail, '결과')] : []))
    return li
  })
}
// 일하는 동안 지금까지 한 일을 펴 보는 자리. 달라진 때만 다시 그려 읽던 자리와 초점이 남는다.
function trodBox(id) {
  const key = `trod/${id}`, box = el('details', '', {className: 'did', open: opened.has(key)}), list = el('ul', '', {className: 'steps trod'}); let drawn = '', timer
  const look = async () => {
    if (!box.open || !box.isConnected) return
    const rows = await agent.do('steps', {id}).catch(() => null), next = JSON.stringify(rows)
    if (rows && next !== drawn) { const end = low; drawn = next; list.replaceChildren(...(rows.length ? trodRows(rows) : [el('li', '아직 없습니다.')])); if (end) scrollTo_(talkBox(), talkBox().scrollHeight) }
    clearTimeout(timer); timer = setTimeout(look, 1000) // 닫았다 곧 다시 펴도 고리는 하나다
  }
  box.append(el('summary', '지금까지 한 일 보기'), list)
  box.ontoggle = () => { if (box.open) { opened.add(key); look() } else opened.delete(key) }
  return box
}
// 답을 내기까지 AI가 한 일. 누르면 펴고, 보낸 기록에서 읽어 온다.
const did = new Map()
function didBox(id, sent, took = null) { // 도구를 써서 한 일이 있을 때만 보인다. 읽기 전과 한 일이 없을 때는 숨긴다
  if (!took?.sec) took = null // 시작하자마자 거절된 말에는 걸린 시간을 적지 않는다
  const key = `${id}/${sent}`, box = el('details', '', {className: 'did', open: opened.has(key), hidden: true}), list = el('ul', '', {className: 'steps'}), rows = el('ul', '', {className: 'steps trod', hidden: !trod.has(key)}); rows.append(...trodRows(trod.get(key) || []))
  // 한 일이 없으면 상자를 비워 둔다(찾기에 걸리지 않게). 맨 아래를 보고 있었으면 상자가 생겨도 맨 아래에 둔다
  const fill = steps => { const m = $('messages'), low = box.isConnected && m.scrollHeight - m.scrollTop - m.clientHeight < 8; const times = [...(took?.crew || []).map(([label, n, sec]) => [`${titled(label)}${n > 1 ? ` ${n}번` : ''}`, sec]), ...(took?.steps || [])]; box.hidden = !steps.length && !took; box.replaceChildren(...(steps.length || took ? [el('summary', took ? `${span(took.sec)} 동안 일함` : '일한 과정'), list, rows] : [])); list.hidden = !times.length && !rows.hidden; list.replaceChildren(...times.map(([s, sec]) => { const li = el('li', s); li.append(el('small', span(sec))); return li }), ...(times.length ? [] : steps.map(step => el('li', step)))); if (low) m.scrollTop = m.scrollHeight }
  if (!did.has(key)) did.set(key, agent.do('did', {id, sent}).then(steps => steps.filter((step, k) => step !== steps[k - 1]), () => []).then(steps => { did.set(key, steps); return steps }))
  Array.isArray(did.get(key)) ? fill(did.get(key)) : did.get(key).then(fill)
  const stay = () => { const m = talkBox(); if (m.scrollHeight - m.scrollTop - m.clientHeight >= 80) follow = low = false } // 펴서 길어졌으면 다시 그릴 때 맨 아래로 데려가지 않는다
  let kept = box.open // 펴 둔 채로 다시 그려도 toggle이 한 번 온다. 손으로 편 것이 아니니 따라가던 것을 멈추지 않는다
  box.ontoggle = () => {
    const byHand = !kept; kept = false
    if (!box.open) return opened.delete(key)
    opened.add(key); if (byHand) stay()
    if (!trod.has(key)) agent.do('steps', {id, sent}).then(found => { trod.set(key, found); rows.replaceChildren(...trodRows(found)); rows.hidden = !found.length; list.hidden = !took && found.length > 0; if (byHand) stay() }, console.error)
  }
  return box
}
let painted = null, tail = [] // 지금 그려 둔 대화의 내용과, 그 아래에 붙인 것(하는 일, 쓰고 있는 답, 줄 세운 말). 붙인 것은 {key, node}이고 key가 같으면 그대로 둔다
const saying = new Map() // 일마다 AI가 지금 쓰고 있는 답. 다 쓰면 대화의 답이 대신한다
const lookFace = who => (who ? who.drawn : looks?.rest) ? [el('span', '', {className: who ? `look at-${who.seat}` : 'look', ariaHidden: 'true'})] : [] // 답 옆의 그림. 움직이지 않는 첫 칸만
const live = now => { const who = now.id === MAIN ? null : faceOf(now.agent), box = el('div', '', {className: 'message agent live'}); box.append(...lookFace(who), el('span', who?.name || '아테나', {className: 'by'})); box.setAttribute('aria-live', 'off'); return box }
// 답 속의 그림. 그 일의 결과에 있는 그림 파일만 보이고, 누르면 문서 자리에 연다. 다시 그려도 깜박이지 않게 한 번 받은 것을 쓴다.
const drawn_ = new Map()
const pictures = (from, made = []) => (file, label) => {
  const doc = from?.documents.find(d => d.name === file && /\.(png|jpe?g|gif|webp|bmp)$/i.test(file)); if (!doc) return null
  const n = made.find(d => d.name === file)?.version ?? doc.versions.at(-1)?.n, key = [from.id, file, n].join('/'), image = el('img', '', {alt: label || file, title: file}), button = el('button', '', {type: 'button', className: 'picture', onclick: () => choose(from.id, {name: file, n})})
  if (n == null) return null
  const put = url => { image.src = url }, had = drawn_.get(key); button.append(image)
  image.onload = () => { const box = talkBox(); if (low && box === scroller) scrollTo_(box, box.scrollHeight) } // 맨 아래를 보고 있었으면 그림만큼 더 내려간다
  image.onerror = () => { drawn_.delete(key); button.textContent = label || file }
  if (typeof had === 'string') put(had)
  else { const got = had || agent.do('view', {id: from.id, name: file, version: n}).then(({media: {type, data}}) => { const url = URL.createObjectURL(new Blob([data], {type})); drawn_.set(key, url); return url }); drawn_.set(key, got); got.then(put, image.onerror) }
  return button
}
// 앞에서부터 같은 것은 두고 달라진 곳부터 바꾼다. from: 건드리지 않을 앞의 수
const swap = (box, nodes, from = 0) => {
  const old = [...box.childNodes].slice(from), next = document.createDocumentFragment(); next.append(...nodes)
  while (old[0] && next.firstChild && old[0].isEqualNode(next.firstChild)) { old.shift(); next.firstChild.remove() }
  old.forEach(node => node.remove()); box.append(next)
}
// 표는 머리와 구분 줄이 다 와야 표로 그려진다. 그 전에는 맨 끝의 | 줄을 잠시 빼 기호가 보이지 않게 한다
const sofar = text => { const row = text.match(/(?:^|\n)((?:[ \t]*\|[^\n]*(?:\n|$))+)$/)?.[1]; return row && row.split('\n').length < 3 ? text.slice(0, -row.length) : text }
const write = (box, text) => swap(box, rich(sofar(text), paste, pictures(work())), [...box.childNodes].findIndex(node => node.classList?.contains('by')) + 1) // 쓰고 있는 답의 글만 바꾼다
// 쓰고 있는 답이 자랄 때. 잇달아 온 글은 화면을 그릴 때 한 번에 바꾸고, 나머지 대화와 꼬리 단추는 건드리지 않는다.
let growing = 0
function drawLive() {
  growing = 0
  const now = work(), text = saying.get(current), node = tail.find(t => t.key.startsWith('live/'))?.node, box = talkBox()
  if (!text || !node || drawnWork !== current || scroller !== box) return drawMessages(now)
  settle(box); write(node, text)
  if (!$('seek').hidden) return lookFor()
  if (low) scrollTo_(box, box.scrollHeight); else if (!follow) $('newer').hidden = false
}
// 헤르메스는 반쯤 차면 스스로 앞부분을 줄인다. 그 전에 미리 줄일 수 있게 조금 일찍 보인다.
const shrink = now => quiet(call('shrink', {id: now.id}))
const longBox = now => { const box = el('p', `이 대화가 AI가 한 번에 볼 수 있는 길이의 ${Math.round(now.full * 100)}%까지 찼습니다. 더 길어지면 앞부분을 저절로 줄입니다. `, {className: 'full'}); if (now.state === 'done') box.append(el('button', '앞부분 지금 줄이기', {type: 'button', className: 'link', title: 'AI가 기억하는 앞부분을 요약으로 바꿉니다. 화면의 대화는 그대로 있습니다', onclick: event => { const {target} = event; target.disabled = true; shrink(now).finally(() => { target.disabled = false }) }})); return box }
// 보호를 끈 일에서 뒤에서 도는 명령
function behindBox(now) {
  const box = el('div', '', {className: 'message app'}), more = el('details', '', {className: 'did'}), list = el('ul')
  list.append(...now.behind.map(command => el('li', command)))
  more.append(el('summary', `뒤에서 도는 명령 ${now.behind.length}개`), list, el('button', '모두 멈추기', {type: 'button', className: 'go', onclick: ({target}) => { target.disabled = true; quiet(call('still', {id: now.id})) }}))
  box.append(more)
  return box
}
// 대화를 그릴 때 보는 것 모두. 이것이 그대로면 그려 둔 대화를 다시 만들지 않는다. 메인 대화에는 맡긴 일의 상태와 결과도 보인다.
// 마지막 말은 따로 둔다. 그 말의 글만 바뀌었으면 그 말만 다시 그린다.
const drawnFrom = now => { const last = now?.messages.at(-1); return {last: JSON.stringify(last), rest: JSON.stringify([current, now?.state, now?.messages.slice(0, -1), last && [last.who, last.work, last.spot, last.fail], Boolean(looks?.rest), crew.map(f => [f.seat, f.name, f.role, Boolean(f.poses)]), now?.fail, now?.edits, now?.documents, ais.map(a => [a.id, a.state, a.backup]), new Date().toDateString(), workerOf(now), works.filter(w => w.fail?.kind === 'login').map(w => [w.id, w.state, w.fail]),
  ...[...new Set(now?.messages.map(m => m.work).filter(Boolean))].map(id => works.find(w => w.id === id)).filter(Boolean).map(w => [w.id, w.title, w.ai, w.state, w.fail, w.documents, w.messages.map(m => [m.who, m.sent, m.took]), w.messages.at(-1), latest(w), ...(now.messages.some(m => m.open && m.work === w.id) ? [w.status, w.steps, w.todo, w.clocked, w.crew] : [])])])} }
// 일하는 중에 덧붙인 말 가운데 n번째 말 뒤에 한 것. 그사이 메인 대화가 시킨 일이 있으면 그 아래에 보여, 말한 차례대로 읽힌다.
function joined(now, n) {
  const list = now.messages, asked = list.slice(0, n + 1).findLast(m => m.who === 'teacher'), next = list[n + 1]
  return (asked?.added || []).map((text, k) => ({text, via: asked.addedVia?.[k], of: list.indexOf(asked)})).filter((_, k) => { const at = asked.addedAt?.[k]; return at ? (list[n] === asked || list[n].at <= at) && (!next || next.who === 'teacher' || next.at > at) : list[n] === asked })
}
const joinedAs = via => via === 'ask' ? '물음에 한 답' : via ? '메인 대화에서 전한 말' : '일하는 중에 덧붙인 말'
function drawMessages(now) {
  // 다른 일을 열었거나 새 말을 따라가는 중이면 새 말로 가고, 위를 읽는 중이면 그대로 두고 "새 답"만 알린다.
  // 읽던 곳에서 다른 일로 갔다가 돌아왔고 그 사이 새 말이 없으면 읽던 자리로 돌아간다.
  const box = talkBox(), seen = `${current}/${now?.messages.length}/${now?.state}`
  const switched = drawnWork !== current, moved = !switched && scroller !== box; drawnWork = current // moved: 일하는 사이 문서가 생겨 구르는 칸이 바뀌었다
  if (switched) { follow = low = true; $('newer').hidden = true } else if (!moved) settle(box)
  const back = switched ? scrolls.get(seen) : undefined, turned = box.dataset.seen !== seen
  if (switched || turned) $('messages').ariaLive = switched ? 'off' : 'polite' // 다른 일을 열 때 지난 대화를 통째로 알리지 않고, 새 말이 생기면 다시 알린다
  box.dataset.seen = seen
  const was = !switched && !moved && box.clientHeight ? topmost(box) : null // 다시 그린 뒤에도 읽던 말이 그 자리에 있게 한다
  const held = $('messages').contains(document.activeElement) && document.activeElement.dataset.at
  const from = drawnFrom(now), tailOnly = from.rest === painted?.rest, same = tailOnly && from.last === painted.last; painted = from
  const turn = now?.messages.findLastIndex((m, n) => m.who === 'teacher' && n < now.messages.indexOf(latest(now))) // 마지막 답을 받은 말
  const items = same ? [] : (now?.messages || []).map((m, n) => {
    if (tailOnly && n < now.messages.length - 1) return null
    const isLatest = m === latest(now)
    const item = el('div', '', {className: `message ${m.passed ? 'app' : m.who}${m.who === 'app' && m.fail ? ' failed' : ''}${m.via && !m.passed ? ' via' : ''}${isLatest ? ' latest-reply' : ''}`})
    item.dataset.n = n // 찾은 말로 갈 때 본다(goFound)
    const who = m.who === 'work' ? faceOf(works.find(w => w.id === m.work)?.agent) : now.id === MAIN ? null : faceOf(now.agent) // 메인 대화에는 시킨 일의 답에만 그 일을 맡은 에이전트가 보인다
    if (['agent', 'work'].includes(m.who) || m.who === 'app' && m.fail) item.append(...lookFace(who)) // 올려 둔 모습이 있으면 답 옆에 둔다
    if ((m.who !== 'app' || m.fail) && m.who !== 'told' && !m.passed && !m.auto) item.append(el('span', m.who === 'teacher' ? m.via ? '아테나' : '선생님' : who?.name || '아테나', {className: 'by'}))
    if (m.via && !m.passed) item.append(el('span', m.auto || '메인 대화에서 전한 말', {className: 'quote'}))
    if (m.work) {
      const on = works.find(w => w.id === m.work)
      item.append(el('button', `${m.who === 'told' ? '시킨 일' : m.fail ? '끝내지 못한 일' : m.plan ? '계획을 세운 일' : m.naming ? '이름을 물은 일' : kept[m.state] || '끝난 일'}: ${on?.title || ''}`, {type: 'button', className: 'go', onclick: () => choose(m.work)}))
      if (m.who === 'told' && m.open) item.append(on?.state === 'working' ? stepBox(on) : el('span', '아직 전하지 않고 그 일에서 기다리는 말', {className: 'quote'}))
    }
    if (n < now.messages.indexOf(latest(now)) && (m.fail ? !stuck(m, now) : m.answered === false || n < turn)) item.classList.add('over') // 이미 다시 해서 지난 실패와 그때의 말, 마지막 답보다 앞서 주고받은 말. "확인할 것"에서는 뺀다
    if (now.state === 'stopped' && n > now.messages.indexOf(latest(now))) item.classList.add('halted') // 마지막 답 뒤에 시켰다가 멈춘 말. "확인할 것"에도 보여 앞의 답이 그 말의 답으로 읽히지 않게 한다
    if (m.fail) item.append(el('h2', m.fail.head))
    for (const p of m.spot ? [m.spot, ...m.spot.more || []] : []) item.append(el('span', p.text?.trim() || '(빈칸)', {className: 'quote'}))
    const said = ['agent', 'work'].includes(m.who)
    const job = m.fail?.again && stuck(m, now), moved = job && job.id !== MAIN && (job.ai || 'chatgpt') !== (job.fail.ai || 'chatgpt'), cut = m.fail?.kind === 'login' && !job?.fail.joined && !moved // 다른 일에서 이미 다시 연결했거나 이 일의 AI를 바꿨으면(moved) 다시 하기만 하면 된다
    const text = moved ? `이 일은 이제 ${nameOf(job.ai || 'chatgpt')}에서 합니다. "${m.fail.kind === 'login' ? '다시 하기' : m.fail.again}"를 누르면 이어집니다.` : job && m.fail.kind === 'login' && !cut ? '다시 연결했습니다. 다시 하기를 누르면 이 일을 이어서 합니다.' : m.passed || m.text
    if (m.who === 'told' && text.trim()) { // 담당에게 시킨 말은 접어 둔다. 무엇을 시켰는지는 위의 일 이름이 말한다
      const key = `told/${m.at}`, more = el('details', '', {className: 'did', open: opened.has(key)}); more.append(el('summary', '에이전트에게 시킨 말'), el('div', text.trim())); more.ontoggle = () => more.open ? opened.add(key) : opened.delete(key)
      item.append(more)
    } else if (text.trim()) item.append(...(said ? rich(text.trim(), paste, pictures(m.work ? works.find(w => w.id === m.work) : now, m.documents)) : [el('div', text.trim())]))
    for (const more of joined(now, n)) { const row = el('p', '', {className: 'joined'}); row.dataset.of = more.of; row.append(el('span', (more.via || m.who === 'teacher' ? '' : '선생님이 ') + joinedAs(more.via), {className: 'quote'}), more.text); item.append(row) }
    if (m.files?.length) { const row = el('span', '', {className: 'quote'}); row.append(...m.files.flatMap((name, k) => [...(k ? [', '] : []), el('button', name, {type: 'button', className: 'name', title: '넣은 자료 보기', onclick: () => showGiven(name, agent.do('viewGiven', {id: now.id, name}))})])); item.append(row) }
    if (m.warn) item.classList.add('warn')
    if (m.sent) {
      const count = counted(m)
      if (m.sensitive) { item.classList.add('warn'); item.append(el('span', '민감한 내용이 들어 있습니다. 보낸 내용을 확인해 주세요.', {className: 'quote'})) }
      if (m.local && !['off', 'ok'].includes(m.local)) { item.classList.add('warn'); item.append(el('span', m.local === 'partial' ? '학교 AI가 글의 일부를 확인하지 못했습니다. 그 부분은 기본 방식으로만 확인했습니다.' : `학교 AI로 확인하지 못해 기본 방식으로만 확인했습니다. ${m.local}.`, {className: 'quote'})) }
      item.append(el('button', count ? `보낸 내용 보기 (가려 보냄 ${count})` : '보낸 내용 보기', {type: 'button', className: 'link', onclick: () => quiet(showSent(current, [].concat(m.sent)))}))
      const halt = now.messages.find((o, k) => k > n && (o.who === 'teacher' || o.text?.startsWith('일을 멈췄습니다.')))?.who === 'app' // 교사가 멈췄으면 그렇게만 말한다
      if (m.answered === false && now.state !== 'working' && !halt) { item.classList.add('warn'); item.append(el('span', '보냈지만 답을 끝까지 받지 못했습니다. 내용은 이미 AI에 전달됐을 수 있습니다.', {className: 'quote'})) }
    }
    // 메인 대화에 온 결과는 그 일의 답과 뒤에서부터 같은 차례로 짝짓고, 글이 다르면 붙이지 않는다. 선생님 말 바로 다음 답에만 붙인다(되돌리기 안내 같은 것은 AI가 한 일이 아니다).
    const doer = said && (m.work ? works.find(w => w.id === m.work) : now), nth = list => list.filter(o => o.who === (m.work ? 'work' : 'agent') && (!m.work || o.work === m.work))
    const twin = doer && (m.work ? doer.messages.filter(o => o.who === 'agent').at(nth(now.messages).indexOf(m) - nth(now.messages).length) : m), k = twin?.text === m.text ? doer.messages.indexOf(twin) : -1
    const asked = k > 0 && doer.messages.slice(0, k).findLast(o => ['teacher', 'agent'].includes(o.who))
    if (asked?.who === 'teacher' && asked.sent) item.append(didBox(doer.id, [].concat(asked.sent), asked.took))
    // 멈추거나 끝내지 못한 말에도 그때까지 한 일을 붙인다. 뒤에 답이 있으면 답에 붙는다. 사이에 낀 허락한 줄(permit)은 건너뛴다.
    const cutOff = m.who === 'app' && !m.permit && (now.state !== 'working' || n < now.messages.length - 1) && now.messages.slice(0, n).findLast(o => !o.permit), after = cutOff && now.messages.slice(n + 1).find(o => ['teacher', 'agent'].includes(o.who))
    if (cutOff?.who === 'teacher' && cutOff.sent && after?.who !== 'agent') item.append(didBox(now.id, [].concat(cutOff.sent), cutOff.took))
    const last = m.who === 'work' ? now.messages.findLast(o => o.work === m.work) === m && finalOf(works.find(w => w.id === m.work))?.text === m.text : m === latest(now)
    if (m.differ && !last) item.append(differBox(m.differ))
    if (m.numbers?.length && (!last || !now.documents.length)) item.append(numberBox(m.numbers))
    if (m.asks?.length && !last) item.append(...m.asks.map(a => el('span', `정할 것: ${a.ask}`, {className: 'quote'})))
    else if (m.asks?.length && !now.documents.length) item.append(...askBox(m.work || now.id, m.asks))
    for (const d of m.documents || []) {
      const row = el('button', '', {type: 'button', className: 'file', onclick: () => choose(m.work || current, {name: d.name, n: d.version})})
      row.append(el('b', d.name), el('span', `버전 ${d.version}${works.find(w => w.id === (m.work || current))?.documents.find(o => o.name === d.name)?.pending?.n === d.version ? ' (적용 전)' : ''} 보기`)); item.append(row)
    }
    if (said && last && !m.fail) { const job = m.work ? works.find(w => w.id === m.work) : now; if (planned(job)) item.append(planBox(job)) }
    // 이어서 맡길 만한 일. 마지막 답에만 보이고, 누르면 보내지 않고 아래 칸에 적어만 둔다. 메인 대화에서는 그 일을 열어 적는다.
    if (m.next?.length && last && (m.work ? works.find(w => w.id === m.work) : now)?.state === 'done') {
      const row = el('div', '', {className: 'next'}); row.append(el('p', '이어서 맡길 수 있습니다. 누르면 아래 칸에 적히니 고쳐서 보내면 됩니다.'), ...m.next.map(text => el('button', text, {type: 'button', onclick: () => { if (m.work) choose(m.work); jot(text) }})))
      item.append(row)
    }
    const edit = editsAt(now, m); if (edit) item.append(...folders.box(now, edit))
    // 답은 통째로 복사하고, 앞에 한 말은 아래 칸에 다시 적어 고쳐 보낸다. 보내면 그 말부터 뒤가 지워지고 그 자리부터 다시 한다.
    if (said && m.text.trim()) { const button = el('button', '답 복사', {type: 'button', className: 'link', onclick: () => quiet(call('copy', {text: plain(text.trim())}).then(() => { button.textContent = '복사했습니다'; setTimeout(() => button.textContent = '답 복사', 2000) }))}); item.append(button) }
    if (m.who === 'agent') item.append(el('button', '여기까지 복사해 새 일 열기', {type: 'button', className: 'link', title: '이 답까지 나눈 대화와 문서로 새 일을 하나 더 엽니다. 이 일은 그대로 있습니다', onclick: event => { const button = event.currentTarget; button.disabled = true; quiet(call('fork', {id: now.id, at: m.at}).then(async id => { const later = work().documents.some(d => d.versions.at(-1).at > m.at); await reload(); choose(id); $('input').focus(); if (later) notice('이 답을 받은 때의 문서로 새 일을 열었습니다. 그 뒤에 고친 것은 원래 일에만 있습니다.') }).finally(() => { button.disabled = false })) }}))
    if (m.who === 'teacher' && !m.via && !m.spot && !m.passed) item.append(el('button', '고쳐서 다시 보내기', {type: 'button', className: 'link', title: '아래 칸에 다시 적습니다. 고쳐서 보내면 이 말부터 다시 합니다', onclick: () => { if (redo === m.at) return $('input').focus(); if (redo) undone(); setSpot(null); aside = $('input').value; $('input').value = m.text; redo = m.at; $('rewind').checked = false; planNew = m.plan === true; way.draw(); called = [...(m.called || []), ...called]; hint(); drawFiles(); $('input').focus() }}))
    if (job) item.append(el('button', m.fail.kind === 'login' && !cut ? '다시 하기' : m.fail.again, {type: 'button', className: 'again', disabled: !cut && (m.fail.kind === 'login' && !moved ? down(job.fail.ai || 'chatgpt') : lost()), onclick: () => cut ? join(m.fail.ai || 'chatgpt', true) : goOn(job.id, m.fail.again)}))
    if (job?.fail.kind === 'usage' && !moved) {
      // 정해 둔 AI가 있으면 그것만, 없으면 연결해 둔 다른 AI를 모두 보인다
      const able = ais.filter(a => a.state === 'on' && !down(a.id) && a.id !== (job.fail.ai || 'chatgpt')), set = able.filter(a => a.backup)
      item.append(...(set.length ? set : able).map(a => el('button', `다른 AI로 지금 잇기: ${a.name}`, {type: 'button', className: 'again', title: `이 일에서 나눈 대화와 자료를 받는 곳은 ${sender(a)}입니다.${job.protect ? ' 이름과 연락처는 똑같이 가립니다.' : ''}`, onclick: () => consent(a.id, null, () => goOn(job.id, `다른 AI로 지금 잇기: ${a.name}`, a.id))})))
    }
    if (job?.fail.until) item.append(el('p', `${when(job.fail.until)}쯤 사용량이 다시 생기면 저절로 다시 합니다. 그때까지 아테나를 켜 두세요.`), el('button', '저절로 하지 않기', {type: 'button', className: 'link', onclick: () => quiet(call('unwait', {id: job.id}))}))
    if (job) item.append(el('button', '의견 보내기', {type: 'button', className: 'tell', onclick: () => { wanted = 'settings'; enter($('settings')); showPane('trouble') }}))
    item.made = JSON.stringify(m); return item
  })
  const under = (key, make) => ({key: key + '/' + now?.id, make}) // key에는 그 단추가 쓰는 값이 모두 들어야 한다
  // 메인 대화에는 시킨 일이 기다리는 명령 허락과 물음도 일 이름을 달아 보인다. 보는 일의 물음은 입력칸의 말이 답이 되므로 맨 아래에 둔다
  const named = (w, box) => { if (w !== now) box.prepend(el('small', w.title)); return box }
  const asking = [...(now?.id === MAIN ? works.filter(w => w !== now && now.messages.some(m => m.open && m.work === w.id)) : []), ...(now ? [now] : [])].flatMap(w => [
    ...(w.permits || []).map(p => under(`permit${w.id}/${p.id}`, () => named(w, permitBox({...w, permits: [p]})[0]))),
    ...(w.question ? [under('question' + JSON.stringify([w.id, w.question]), () => named(w, questionBox(w, w === now ? null : () => choose(w.id))))] : [])])
  const below = [...asking, ...(now?.documents.length ? [] : rulesOf(now).map(rule => under('rule' + JSON.stringify(rule), () => ruleBox([rule])[0]))), ...(now?.state === 'working' && now.steps?.length ? [under('steps', () => stepBox(now))] : []), ...(now?.state === 'working' && now.began ? [under('trod', () => trodBox(now.id))] : []),
    ...(now?.state === 'working' && saying.get(now.id) ? [under('live/' + Boolean(looks?.rest), () => live(now))] : []),
    ...(now?.behind ? [under('behind' + JSON.stringify(now.behind), () => behindBox(now))] : []),
    // 대화가 꽤 찼을 때만 한 줄 알린다. 반쯤 차면 헤르메스가 스스로 앞부분을 줄여 기억하므로 오래된 내용은 흐려질 수 있다.
    ...(now && now.state !== 'working' && now.full >= 0.3 ? [under(`full${now.full}/${now.state}`, () => longBox(now))] : []),
    // 줄 세운 말. 자료와 짚은 자리도 함께 선다. 전하려던 때 자료나 문서가 달라져 못 전한 말은 까닭과 함께 남고, 입력 칸에 다시 놓아 보낸다.
    ...(now?.queued || []).map((item, n) => under('queued' + JSON.stringify([item, n, now.queued[0].held, now.queued.slice(0, n).some(q => q.why), now.paused, now.state]), () => {
      const {text, files: given = [], letters: only = [], carry: along = [], spot: at, held, soon, why, called: lent = []} = typeof item === 'string' ? {text: item} : item, row = el('p', '', {className: 'queued'}), spots = at ? 1 + (at.more?.length || 0) : 0
      const out = () => call('unqueue', {id: now.id, n, text})
      const toInput = () => quiet(out().then(taken => {
        if (!taken) return
        notReply(now.id)
        drafts.set(now.id, together(writing(now.id), typeof item === 'string' ? {text} : item))
        if (current === now.id) { take(now.id); $('input').focus() }
        draw()
      }))
      row.append(el('small', held ? `전하지 못한 말 · ${held}` : n && now.queued[0].held ? '앞의 말을 다시 보내거나 빼면 전할 말' : now.paused ? n ? '멈춰 둔 말' : '멈춰 둔 말 · 다시 전하기를 누르면 차례로 전합니다' : now.state !== 'working' ? '다음 일이 끝나면 전할 말' : soon ? now.queued.slice(0, n).some(q => q.why) ? '앞의 말 다음에 전할 말' : '곧 전할 말' : `지금 하는 일이 끝나면 전할 말${why ? ` · ${why} 기다립니다` : ''}`), text,
        ...(given.length || along.length || spots ? [el('span', [...along, ...given.map(f => f.split(/[\\/]/).pop() + (only.includes(f) ? ' (글자만)' : '')), ...(spots ? [`선택한 곳 ${spots}곳`] : [])].join(', '))] : []),
        // 고치기: 줄에서 빼 입력 칸에 다시 놓는다. 고쳐 보내면 다시 줄 끝에 선다.
        ...(held ? [el('button', '입력칸에 다시 넣기', {type: 'button', className: 'link', onclick: toInput})] : !spots ? [el('button', '고치기', {type: 'button', className: 'link', onclick: toInput})] : []),
        ...(now.state === 'working' && !held && !why && !given.length && !along.length && !spots && !lent.length ? [el('button', soon ? '끝난 뒤에 전하기' : '지금 전하기', {type: 'button', className: 'link', title: soon ? '하는 일에 끼워 넣지 않고 끝난 뒤에 전합니다' : '하는 일을 멈추지 않고 이 말을 전합니다', onclick: () => quiet(call('hurry', {id: now.id, n, text, on: !soon}))})] : []),
        el('button', '빼기', {type: 'button', className: 'link', onclick: () => quiet(out())}),
        ...(n === 0 && !held ? [el('button', now.paused ? '다시 전하기' : now.state === 'working' ? '잠시 멈추기' : '지금 보내기', {type: 'button', className: 'link', title: now.paused || now.state !== 'working' ? '기다리는 말을 차례로 전합니다' : '일이 끝나도 이 말들을 전하지 않고 기다립니다', onclick: () => quiet(call('holdQueue', {id: now.id, on: now.state === 'working' && !now.paused}))})] : []))
      return row
    }))]
  // 꼬리에서 달라지지 않은 것은 자리도 옮기지 않는다. 누르고 있던 단추가 사라지면 누른 것이 없던 일이 된다.
  const list = $('messages'), old = new Map(tail.filter(t => t.node.parentElement === list).map(t => [t.key, t.node])), next = below.map(({key, make}) => ({key, node: old.get(key) || make()}))
  for (const [key, node] of old) if (!next.some(t => t.key === key)) node.remove()
  let cursor = tail.find(t => t.node.parentElement === list)?.node || null
  if (tailOnly && !same) { const last = cursor ? cursor.previousElementSibling : list.lastElementChild; if (last) last.replaceWith(items.at(-1)) }
  else if (!same) { // 말을 보내거나 답이 끝나면 앞의 말은 대개 그대로다. 같은 말이고 모양도 같으면 그린 것을 두어 자리를 다시 잡지 않는다
    const nodes = folded(now, items), old = [...list.children].slice(0, cursor ? [...list.children].indexOf(cursor) : undefined)
    while (!switched && old[0]?.made && old[0].made === nodes[0]?.made && old[0].isEqualNode(nodes[0])) { old.shift(); nodes.shift() }
    old.forEach(node => node.remove()); for (const node of nodes) list.insertBefore(node, cursor)
  }
  for (const {node} of next) if (node === cursor) cursor = cursor.nextElementSibling; else list.insertBefore(node, cursor)
  tail = next
  if (goneTo?.id === current && !same) paintFound()
  const doing = tail.find(t => t.key.startsWith('steps/')); if (doing) swap(doing.node, stepBox(now).childNodes) // 상자째 갈면 대화 전체의 자리를 다시 잡는다
  const grown = tail.find(t => t.key.startsWith('live/')); if (grown) write(grown.node, saying.get(now.id))
  if (held) list.querySelector(`[data-at="${held}"]`)?.focus({preventScroll: true}) // 새로 그려도 고르던 줄에 초점을 남긴다
  const asks = asksNow(now), fresh = awaited !== asks && (follow || awaited && asks); awaited = asks // fresh: 물음이나 허락이 새로 오거나 답해서 다음 것이 된 때
  if (!$('seek').hidden) { if (was && list.children[was.at]) stand(box, was); else scrollTo_(box, box.scrollTop); return lookFor() }
  if (back && list.children[back.at]) { stand(box, back); follow = low = box.scrollHeight - placed - box.clientHeight < 80 }
  else if (follow && (switched || turned || moved) || fresh) aim(box, now) // 단추까지 손으로 굴려 답했어도 다음 물음은 첫머리부터 보인다
  else if (low) scrollTo_(box, box.scrollHeight)
  else if (moved) { const node = list.children[atop] && realHeight(list.children[atop]); scrollTo_(box, node ? box.scrollTop + node.getBoundingClientRect().top - box.getBoundingClientRect().top - (box.querySelector('header')?.offsetHeight || 0) : 0) } // 읽던 말을 새 칸의 맨 위에 둔다
  else if (was && list.children[was.at]) stand(box, was)
  else if (scroller === box && box.clientHeight) scrollTo_(box, placed)
  const newest = now?.messages.at(-1) // 문서를 직접 고쳤다는 앱의 알림은 새 답이 아니다
  if (box.scrollHeight - box.clientHeight <= 1) $('newer').hidden = true // 굴릴 것이 없으면 다 보인다
  else if (!follow && !switched && (turned && (newest?.who !== 'app' || newest.fail) || grown)) $('newer').hidden = false
}
$('newer').onclick = () => { aim(talkBox(), work()); $('input').focus({preventScroll: true}) }
// 이 대화에서 찾기(Ctrl+F). 찾은 말에 색을 입히고 Enter로 다음 곳, Shift+Enter로 앞 곳에 간다. 접어 둔 지난 일 속이면 펴서 보인다.
let hits = [], hit = 0
function lookFor(step) { // step: 옮길 칸. 없으면 색만 다시 입힌다
  const word = $('seek').hidden ? '' : $('seekword').value.trim().toLowerCase(), [count, prev, next] = $('seek').querySelectorAll('span, button')
  // 대화 다음에 열어 둔 문서를 찾는다. 문서는 다른 시트에 있는 글도 찾고, 그 자리로 갈 때 시트를 바꾼다.
  // 넣은 자료 창에서 부르면 찾기 칸을 그 창으로 옮겨 그 자료에서만 찾는다.
  const inGiven = $('given').contains($('seek')), leaf = (inGiven ? given : peeked)?.frame || $('page'), paper = !(inGiven && !given?.frame) && !leaf.hidden && leaf.checkVisibility() && leaf.contentDocument?.body
  hits = []
  for (const root of [...(inGiven ? [] : [$('messages')]), ...(paper ? [paper] : [])]) {
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), view = root.ownerDocument.defaultView
    for (let node; word && (node = walk.nextNode());) {
      const text = node.data.toLowerCase(); if (!text.includes(word)) continue // 쓰는 답이 자랄 때마다 찾으므로, 오래 걸리는 모양 보기는 그 말이 든 글에만 한다
      if (root === paper ? node.parentElement.closest('style, script, [data-sheet], .hwpx-engine-page-status') : getComputedStyle(node.parentElement).display === 'none') continue // 접힌 줄에서 감춘 글은 세지 않는다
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
  bring(hits[hit], place)
}
// 대화의 글 한 곳을 보인다. 접힌 것 안이면 편다. 긴 문단에서도 찾은 글자가 보이게, 글자의 자리로 맞춘다.
function bring(range, place) {
  for (let fold; (fold = place.closest('details:not([open])'));) { fold.open = true; if (fold.classList.contains('past')) opened.add(fold.firstChild.dataset.at) }
  realHeight(place)
  const box = talkBox(), at = range.getBoundingClientRect(), room = box.getBoundingClientRect()
  if (at.top < room.top + 64 || at.bottom > room.bottom - 16) box.scrollTop += at.top - room.top - box.clientHeight / 2
}
// 목록에서 찾은 말로 간다. 그 일을 열어 그 말을 보이고, 찾은 낱말에 잠깐 색을 입힌다.
let goneTo = null // 방금 찾아간 말. 그사이 대화를 다시 그려도 색과 초점을 잇는다
function goFound(id, n, words) {
  talkTab.set(id, 'chat'); goneTo = null; visit(id)
  const went = goneTo = {id, n, words}
  paintFound(true); settle(talkBox()); follow = low = false // 새 말을 따라가 맨 아래로 돌아가지 않게 한다
  setTimeout(() => { if (goneTo === went) { goneTo = null; CSS.highlights.delete('landed') } }, 3000)
}
function paintFound(go) {
  const item = $('messages').querySelector(`[data-n="${goneTo.n}"]`); if (!item) return
  const find = root => { // 글마다 든 낱말의 자리
    const out = [], walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let node; (node = walk.nextNode());) {
      if (getComputedStyle(node.parentElement).display === 'none') continue
      const list = goneTo.words.flatMap(word => { const hit = node.data.match(rule(word)); if (!hit) return []; const range = new Range(); range.setStart(node, hit.index); range.setEnd(node, hit.index + hit[0].length); return [range] })
      if (list.length) out.push(list)
    }
    return out
  }
  // 일하는 중에 덧붙인 말은 뒤의 말 아래에 보일 수 있다
  let lists = [item, ...$('messages').querySelectorAll(`.joined[data-of="${goneTo.n}"]`)].flatMap(find); const past = item.closest('.past'); if (!lists.length && past) lists = find(past.firstChild) // 접힌 지난 일의 선생님 말은 접은 줄에 보인다
  if (!lists.length) { const all = new Range(); all.setStart(item.firstChild.firstChild || item.firstChild, 0); all.setEndAfter(item.lastChild); lists = [[all]] } // 꾸민 글자에 걸쳐 갈린 말은 그 말 전체를 짚는다
  CSS.highlights.set('landed', new Highlight(...lists.flat()))
  if (go) { const [at] = lists.reduce((a, b) => b.length > a.length ? b : a); bring(at, at.startContainer.nodeType === 3 ? at.startContainer.parentElement : item) } // 낱말이 가장 많이 함께 든 글로 간다
  // 처음 갈 때와, 다시 그리느라 초점을 잃었을 때만 옮긴다. 그사이 입력칸을 눌렀으면 뺏지 않는다.
  item.tabIndex = -1; if (go || document.activeElement === document.body) item.focus({preventScroll: true})
}
function seekBar(on) {
  const inGiven = $('given').open
  if (on && !inGiven && $('seeker').hidden) return
  if (inGiven && on) $('given').querySelector('header').after($('seek')); else if (!on && $('given').contains($('seek'))) { $('seek').hidden = true; lookFor(); $('messages').before($('seek')) }
  if (on && !inGiven) {
    if (paged) { paged = null; draw() } // 내 페이지에서는 보던 대화로 돌아가 찾는다
    if (document.body.classList.contains('tab-check') && work()) { talkTab.set(work().id, 'chat'); drawTalkTabs(work()) }
    leave(); unveil() // 좁은 창에서 옆자리가 문서 칸에 서 있으면 닫아, 찾는 문서가 보이게 한다
  }
  $('seek').hidden = !on; $('seeker').setAttribute('aria-expanded', on); hit = 0
  if (on) { $('seekword').focus(); $('seekword').select() } else (inGiven ? $('given').querySelector('header button') : $('input')).focus()
  lookFor(on ? 0 : undefined)
}
$('seeker').onclick = () => seekBar($('seek').hidden)
$('beside').onclick = () => quiet(call('beside', {id: current}))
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
  let tall = box.clientHeight
  new ResizeObserver(() => {
    const back = !tall && box.clientHeight; tall = box.clientHeight
    if (box !== talkBox()) return
    if (low && box === scroller) scrollTo_(box, box.scrollHeight); else if (back) reaim() // 다른 화면을 보는 사이 온 물음이나 답의 첫머리로 간다
  }).observe(box)
}
async function showSent(id, all) {
  const items = await Promise.all(all.map(n => call('sent', {id, n}))), body = $('sent').querySelector('div')
  const plain = value => typeof value === 'string' ? value : JSON.stringify(value, null, 1)
  const part = ([name, value]) => [el('h3', name), el('pre', value)]
  const fold = (name, rows, note) => { if (!rows.length) return []; const box = el('details'); box.append(el('summary', name), ...(note ? [el('p', note)] : []), ...rows); return [box] }
  // 이번에 보낸 말(선생님 말, 메인 대화가 전한 말, 짚어 고친 뒤 앱이 이어 시킨 말)만 펴 보인다. 놓아 둔 자료, 앱이 붙인 안내, 도구 기록도 나간 것이라 빼지 않고 접어 둔다. 보낸 말을 따로 적지 않던 때의 기록은 전체 글을 편다.
  body.replaceChildren(...items.flatMap(({text, said, files, used = [], added = [], addedVia = [], guide, pictures = [], to}) => [
    ...part(typeof said === 'string' ? [`이번에 보낸 말${to ? ` (받은 AI: ${to})` : ''}`, said] : ['AI에 보낸 글 전체', text]), ...added.flatMap((more, k) => part([joinedAs(addedVia[k]), more])),
    ...(pictures.length ? part([`그림째 보낸 사진 ${pictures.length}장`, pictures.join(', ')]) : []),
    ...fold(`AI가 열 수 있게 놓은 자료 ${files.length}개 (${files.slice(0, 3).map(f => f.name).join(', ')}${files.length > 3 ? ' 등' : ''})`, files.flatMap(f => part([f.name + (f.unread ? ' (그림이나 끼워 넣은 개체는 살피지 못했습니다)' : ''), f.text])), used.length ? '일하는 데 필요하면 AI가 열어 봅니다. 열어 본 것은 아래 AI가 한 일에 나옵니다.' : '일하는 데 필요하면 AI가 열어 봅니다. 이번에 열어 본 기록은 없습니다.'),
    ...fold(`AI가 한 일 ${used.length}가지`, used.flatMap(u => part([u.label, `${plain(u.args)}\n\n${plain(u.result)}`]))),
    ...(typeof said === 'string' ? fold('AI에 보낸 글 전체', part(['', text]).slice(1), typeof guide === 'string' ? '선생님 말씀 뒤에 오늘 날짜처럼 이번에 필요한 것을 아테나가 덧붙입니다.' : '선생님 말씀 뒤의 긴 글은 아테나가 일하는 방법을 적은 안내입니다.') : []),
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
const archive = id => { stash.has(id) ? stash.delete(id) : (stash.add(id), see(works.find(w => w.id === id)), pins.delete(id), localStorage.setItem('pins', JSON.stringify([...pins]))); localStorage.setItem('archived', JSON.stringify([...stash].filter(id => works.some(w => w.id === id)))); drawWorks() }
const stashed = w => stash.has(w.id) && w.state !== 'working' && w.id !== current // 보는 일이나 하는 중인 일은 제자리에 둔다
// 메뉴 화면이 열려 있으면 왼쪽 목록에서 그 메뉴를 짚는다. 열린 화면을 돌려준다.
const DOORS = {duties: 'term', timed: 'later', timetable: 'clock', calendar: 'year', forms: 'shelf', roster: 'names', memory: 'learned', agentroom: 'agents', skillroom: 'skills', settings: 'prefs', pagepick: 'addpage', filesroom: 'browse'}
function markMenu() {
  const room = document.querySelector('.room[open]'), door = room && (room.id === 'docs' ? toolsOnly ? 'mine' : 'made' : DOORS[room.id])
  for (const button of [...$('menu').children, $('prefs'), $('addpage'), $('browse')]) button.setAttribute('aria-current', button.id === door)
  $('foldmenu').setAttribute('aria-current', Boolean($('menu').querySelector('[aria-current=true]')))
  return room
}
const redrawRoom = () => { showDocs(true); renewTimed(); if ($('pagepick').open) drawPick() } // 만든 문서나 예약, 붙이기 화면을 연 사이에 다 만들거나 지운 것도 맞게 보이게
const visit = (...to) => { leave(); choose(...to) } // 왼쪽 목록에서 일을 고르면 메뉴 화면을 닫고 그 일로 간다
const groupOf = w => stashed(w) ? ARCHIVED : pins.has(w.id) ? PINNED : w.project || (direct(w) ? DIRECT : w.state === 'working' ? ACTIVE : LOOSE)
// 이름을 적거나 한 번 확인받는 작은 창. value가 null이면 확인만 받는다. go가 실패하면 까닭(call이 알린다)을 보고 고칠 수 있게 창을 그대로 둔다.
function askProject({title, about = '', value = null, label, go, done, most = 40, hint = '프로젝트 이름', sample = '예: 현장체험학습'}) {
  const box = $('projectbox'), form = box.querySelector('form'), input = form.querySelector('input'), save = form.querySelector('.row button')
  let busy = false
  form.querySelector('h2').textContent = title; form.querySelector('p').textContent = about; form.querySelector('p').hidden = !about
  Object.assign(input, {maxLength: most, ariaLabel: hint, placeholder: sample}); input.hidden = value == null; input.value = value || ''; save.textContent = label; save.disabled = false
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
// 프로젝트의 지침을 적는 창. 저장하지 않고 닫은 글은 쓰던 글에 남겨(껐다 켜도 남는다) 다시 열 때 보이고, 취소를 누르면 버린다.
const unsaved = new Map(), RULE = '지침/' // 프로젝트 이름: {text, base: 그 글을 쓰기 시작한 때의 지침}
async function editDirection(name) {
  try { directions = await call('directions') || {} } catch { return } // 읽지 못한 지침을 빈 것으로 보이고 덮지 않는다
  if ($('directionbox').open) return
  const box = $('directionbox'), form = box.querySelector('form'), area = form.querySelector('textarea'), about = form.querySelector('small'), save = form.querySelector('.row button')
  const now = directions[name] || '', kept = unsaved.get(name)
  // 쓰다 만 글이 있는 사이 대화에서 지침이 바뀌었으면 뺀 줄은 빼고 더한 줄은 뒤에 붙여, 저장할 때 그 바뀜을 덮지 않게 한다
  const met = kept && kept.base !== now
  if (met) {
    const [was, next, text] = [kept.base, now, kept.text].map(all => all.split('\n'))
    unsaved.set(name, {text: [...text.filter(line => !was.includes(line) || next.includes(line)), ...next.filter(line => !was.includes(line) && !text.includes(line))].join('\n'), base: now})
  }
  const count = () => { about.textContent = `${area.value.trim().length.toLocaleString('ko-KR')} / 4,000자${unsaved.has(name) ? `. 아직 저장하지 않은 글입니다.${met ? ' 그사이 대화에서 바뀐 줄을 함께 넣었습니다.' : ''}` : ''}` }
  form.querySelector('h2').textContent = `"${name}" 프로젝트의 지침`; area.value = unsaved.get(name)?.text ?? now; save.disabled = area.readOnly = false; count()
  area.oninput = () => { unsaved.set(name, {text: area.value, base: now}); count(); saveDrafts() }
  form.querySelector('.shut').onclick = () => { unsaved.delete(name); saveDrafts(); box.close() }
  form.onsubmit = async event => {
    event.preventDefault()
    if (save.disabled) return
    save.disabled = area.readOnly = true
    try { await call('saveDirection', {project: name, text: area.value}) } catch { save.disabled = area.readOnly = false; return area.focus() }
    unsaved.delete(name); saveDrafts(); box.close(); await loadProjects(); draw()
    notice(directions[name] ? '지침을 저장했습니다. 이 프로젝트의 일은 다음 말부터 따릅니다.' : '지침을 비웠습니다.')
  }
  box.showModal(); area.focus()
}
const plusOf = name => [...$('works').querySelectorAll('h3 > button')].find(b => b.dataset.project === name)
const seeProject = name => { const plus = plusOf(name); plus?.scrollIntoView({block: 'nearest'}); plus?.focus() }
const newIn = project => {
  leave()
  anew(null, d => d.project === project && !d.agent)
  choose(null, {project, agent: ''}); $('protect').checked = true; draw(); $('input').focus()
}
// 이름을 바꾸거나 없앤 프로젝트를 쓰던 글과 살피는 말, 펴 둔 목록에도 맞춘다.
function retarget(from, to) {
  if (newProject === from) newProject = to
  for (const d of [...drafts.values(), ...[...sends.values()].map(s => s.draft)]) if (d.project === from) d.project = to
  if (opened.delete(from) && to) opened.add(to)
  if (unsaved.has(from)) { if (to) unsaved.set(to, unsaved.get(from)); unsaved.delete(from) }
}
async function moveWork(id, project) {
  const name = await call('moveProject', {id, project})
  await reload(); draw(); redrawRoom()
  return name
}
const tellMoved = name => notice(name ? `"${name}" 프로젝트로 옮겼습니다.` : '프로젝트에서 뺐습니다.')
// 일을 지운다. 보고 있던 일이 지워지면 메인 대화로 간다.
const removeWorks = ids => call('remove', {ids}).then(gone => gone.length, () => 0).then(async gone => { await reload(); if (current != null && !work()) choose(MAIN); else draw(); redrawRoom(); if (gone) notice(gone > 1 ? `일 ${gone}개를 지웠습니다.` : '지웠습니다.') })
async function projectMenu(name) {
  const pick = await call('projectMenu', {name}).catch(() => '')
  const refresh = async to => { retarget(name, to); await Promise.all([reload(), call('places').then(now => { places = now || {} })]); draw(); redrawRoom() }
  if (pick === 'new') return newIn(name)
  if (pick === 'direction') return editDirection(name)
  if (pick === 'place') { places = await call('pickPlace', {project: name}) || {}; return draw() }
  if (pick === 'rename') return askProject({title: '프로젝트 이름 바꾸기', value: name, label: '바꾸기', go: to => call('renameProject', {from: name, to}), done: async to => { await refresh(to); seeProject(to) }})
  if (pick === 'empty') return quiet(removeWorks(works.filter(w => w.id !== MAIN && w.project === name).map(w => w.id))) // 묻는 창은 앱이 띄운다
  if (pick !== 'drop') return
  const n = works.filter(w => w.id !== MAIN && w.project === name).length, led = Boolean(directions[name])
  const drop = () => call('dropProject', {name}), done = async () => { await refresh(''); notice(n ? `프로젝트를 없앴습니다. 일 ${n}개는 그대로 있습니다.` : '프로젝트를 없앴습니다.') }
  if (!n && !led) return drop().then(done)
  askProject({title: `"${name}" 프로젝트를 없앨까요?`, about: [n && `안에 있는 일 ${n}개는 지우지 않고 묶음만 풉니다.`, led && '적어 둔 지침도 지워집니다.'].filter(Boolean).join(' '), label: '없애기', go: drop, done})
}
$('addproject').onclick = () => askProject({title: '새 프로젝트', value: '', label: '만들기', go: name => call('addProject', {name}), done: async name => { await loadProjects(); $('find').value = ''; drawWorks(); seeProject(name) }})
// 오른쪽 단추 메뉴를 눌러서도 여는 단추
const dots = (name, title, onclick) => el('button', '⋯', {type: 'button', className: 'dots', title, ariaLabel: `${name} 메뉴`, onclick})
// 대화를 파일 하나로 저장한다. 가려서 저장하면 제목과 파일 이름도 가린다.
async function keepTalk(id, masked) {
  const now = works.find(w => w.id === id); let talk = talkOf(now)
  if (masked) { notice('이름을 가리는 중입니다.'); talk = talkOf(now, await call('veil', {id, texts: talkWords(talk)})) }
  const done = await call('saveTalk', {name: talk.title, masked, html: '<!doctype html>\n' + talkPage(talk, masked).outerHTML})
  if (!done) return hush()
  notice(masked ? '이름을 가려 대화를 저장했습니다. 놓친 것이 있을 수 있으니 건네기 전에 살펴봐 주세요.' : '대화를 저장했습니다. 실명이 그대로 들어 있으니 건네기 전에 살펴봐 주세요.')
}
// 묶음의 제목. 프로젝트에는 새 일 단추와 오른쪽 단추 메뉴가 붙는다. 키보드로는 + 단추에서 메뉴 키(Shift+F10)로 연다.
function groupHead(name) {
  if (typeof name === 'symbol') return el('h3', name.description)
  const head = el('h3', '', {title: '오른쪽 단추로 지침을 적거나 이름을 바꿉니다', oncontextmenu: event => { event.preventDefault(); quiet(projectMenu(name)) }}), more = dots(`${name} 프로젝트`, '지침, 이름 바꾸기, 없애기 등', () => quiet(projectMenu(name))), plus = el('button', '+', {type: 'button', title: '이 프로젝트에서 새 일 시작', ariaLabel: `${name} 프로젝트에서 새 일 시작`, onclick: () => newIn(name)})
  plus.dataset.project = name; head.append(el('span', name), ...(directions[name] ? [el('button', '지침', {type: 'button', className: 'direction', title: directions[name], ariaLabel: `${name} 프로젝트의 지침 보기`, onclick: () => editDirection(name)})] : []), plus, more)
  return head
}
let wide = null // 찾은 일을 모두 펴 보기로 한 찾는 말
// 목록을 누르고 있는 동안 다시 그리면 누른 단추가 없어져 누른 것이 먹지 않는다. 떼고 나서 그린다.
let pressing = false, stale = false
$('side').addEventListener('pointerdown', event => { pressing = event.button === 0 }, true)
addEventListener('click', () => { pressing = false }, true) // 누른 것이 정해졌다
for (const end of ['pointerup', 'pointercancel']) addEventListener(end, () => setTimeout(() => { pressing = false; if (stale) { stale = false; drawWorks() } }), true)
let sat = {} // 보는 일이 든 묶음. 첫 답에 프로젝트가 정해져 아래로 내려가면, 보이던 줄일 때만 따라간다
const inList = row => { if (!row) return false; const at = row.getBoundingClientRect(), all = [$('works'), $('history')].map(box => box.getBoundingClientRect()); return at.height > 0 && all.every(box => at.bottom > box.top && at.top < box.bottom) }
function drawWorks() {
  if (pressing) return void (stale = true)
  drawPages() // 도구를 만든 일을 지웠거나 보고 있는 도구가 바뀌었을 수 있다
  if (naming) return
  const groups = new Map(), words = wordsOf($('find').value.toLowerCase()), hitOf = new Map() // hitOf: 찾은 일마다 맞은 말과 그 말에 든 낱말
  const yearOf = w => { const d = new Date(w.updated); return d.getFullYear() - (d.getMonth() < 2 ? 1 : 0) }, thisYear = yearOf({updated: Date.now()}) // 학년도는 3월에 시작한다
  const has = w => { if (!words.length) return true; const {all, hits} = findIn([w.title, w.project, `${yearOf(w)}학년도`, ...w.documents.map(d => d.name)].join('\n'), w.messages, words); if (all === words.length && hits[0]) hitOf.set(w.id, hits[0]); return all === words.length }
  const go = id => { const hit = hitOf.get(id); hit ? goFound(id, hit.n, hit.found) : visit(id) }
  const dated = w => day(hitOf.has(w.id) ? w.messages[hitOf.get(w.id).n].at : w.updated) // 맞은 말이 있으면 그 말을 한 때
  const passage = w => { const hit = hitOf.get(w.id); if (!hit) return []; const line = el('small', '', {className: 'passage'}); line.append(...excerpt(bodyOf(w.messages[hit.n]), hit.found).map(([part, on]) => on ? el('strong', part) : part)); return [line] }
  const main = works.find(w => w.id === MAIN)
  const room = markMenu(); if (!room && !board && !paged) missed.delete(place)
  $('main').setAttribute('aria-current', !room && current === MAIN && !board && !paged); $('today').setAttribute('aria-current', !room && board); $('new').setAttribute('aria-current', !room && current == null)
  $('new').replaceChildren('새 일', ...(toCheck(null) && place !== null ? [el('small', '살피는 중', {title: toCheck(null)})] : missed.has(null) || missed.has('bare') ? [el('small', '못 보냄', {className: 'fail'})] : []))
  $('main').replaceChildren('대화', ...(toCheck(MAIN) ? [el('small', '살피는 중', {title: toCheck(MAIN), className: 'new'})] : missed.has(MAIN) ? [el('small', '못 보냄', {className: 'fail'})] : main?.state === 'working' ? [el('small', kept.working)] : main && isNew(main) ? [el('small', '새 답', {className: 'new'})] : main?.protect === false ? [el('small', '보호 끔')] : []))
  const every = works.filter(w => w !== main && has(w)), found = words.length && wide !== $('find').value ? every.slice(0, 60) : every, rest = every.slice(found.length) // 흔한 말로 수백 개가 맞으면 다 그리느라 타자가 밀린다
  const mainHit = words.length > 0 && main && has(main)
  for (const key of [PINNED, DIRECT]) if (found.some(w => groupOf(w) === key)) groups.set(key, [])
  for (const w of found) { const key = groupOf(w); groups.set(key, [...(groups.get(key) || []), w]) }
  for (const name of projects) if (!groups.has(name) && words.every(word => name.toLowerCase().includes(word)) && !rest.some(w => w.project === name)) groups.set(name, []) // 여기에 보일 일이 없는 프로젝트
  if (groups.has(ARCHIVED)) { const list = groups.get(ARCHIVED); groups.delete(ARCHIVED); groups.set(ARCHIVED, list) } // 보관한 일은 늘 맨 아래
  const mainRow = mainHit ? [el('h3', '메인 대화'), (() => { const b = el('button', '', {type: 'button', title: when(main.updated), onclick: () => go(MAIN)}); b.setAttribute('aria-current', !room && current === MAIN && !board && !paged); b.dataset.id = MAIN; b.append(el('b', '메인 대화'), el('span', dated(main)), ...passage(main)); return b })()] : []
  const mine = works.find(w => w.id === current), group = mine && groupOf(mine), row = () => $('works').querySelector('[aria-current=true]'), followed = sat.id === current && sat.group !== group && inList(row())
  $('works').replaceChildren(...(groups.size || mainHit ? [] : [el('p', words.length ? '찾는 말이 들어간 일이 없습니다.' : '맡기신 일이 프로젝트별로 여기에 쌓입니다.')]), ...mainRow, ...[...groups].flatMap(([name, list]) => {
    // 프로젝트마다 최근 3개만 보인다. 보고 있는 일, 하는 중이거나 끝내지 못한 일은 늘 보인다. 보관한 일은 아직 보지 않은 답이나 실패가 있을 때만 보인다.
    const all = words.length > 0 || opened.has(name) || name === PINNED, seen = list.filter((w, n) => all || missed.has(w.id) || (name === ARCHIVED ? isNew(w) : n < 3 || w.id === current || ['working', 'failed'].includes(w.state))), rest = list.filter(w => !seen.includes(w)), left = rest.reduce((sum, w) => sum + asksOf(w).length, 0)
    const label = typeof name === 'symbol' ? name.description : name
    return [groupHead(name), ...(list.length ? [] : [el('p', works.some(w => w !== main && w.project === name) ? '고정하거나 보관한 일만 있습니다.' : '아직 일이 없습니다.', {className: 'none'})]), ...seen.flatMap((w, n) => {
      const button = el('button', '', {type: 'button', title: `${w.title}\n${when(w.updated)}`, onclick: () => go(w.id)}), asks = asksOf(w).length
      button.setAttribute('aria-current', !room && w.id === current); button.dataset.id = w.id
      button.append(el('b', w.title), el('span', `${w.protect === false ? '보호 끔 · ' : ''}${dated(w)}`), ...passage(w), ...(toCheck(w.id) ? [el('small', toCheck(w.id), {className: 'new'})] : missed.has(w.id) ? [el('small', MISSED, {className: 'fail'})] : kept[w.state] ? [el('small', w.state === 'working' ? brief(w.status) : w.state === 'failed' && w.fail?.short || kept[w.state], {className: w.state === 'failed' ? 'fail' : ''})] : asks ? [el('small', `정할 것 ${asks}개`, {className: 'ask-left'})] : planned(w) ? [el('small', '계획을 세웠습니다', {className: 'ask-left'})] : isNew(w) ? [el('small', '새 답', {className: 'new'})] : []))
      // 오른쪽 단추: 이름 바꾸기와 지우기. 이름은 그 자리에서 고치고 Enter로 정한다.
      const menu = async () => {
        const pick = await call('workMenu', {id: w.id, pinned: pins.has(w.id), archived: stash.has(w.id)}).catch(() => '')
        if (pick === 'pin') return pin(w.id)
        if (pick === 'archive') { archive(w.id); return notice(!stash.has(w.id) ? '보관한 일에서 꺼냈습니다.' : w.id === current ? '보관했습니다. 다른 일을 열면 목록 맨 아래 "보관한 일"로 옮겨집니다.' : works.find(x => x.id === w.id)?.state === 'working' ? '보관했습니다. 일이 끝나면 목록 맨 아래 "보관한 일"로 옮겨집니다.' : '보관했습니다. 목록 맨 아래 "보관한 일"에 있습니다.', false) }
        if (pick?.save) return quiet(keepTalk(w.id, pick.save === 'masked'))
        if (pick && typeof pick === 'object' && 'move' in pick) return quiet(moveWork(w.id, pick.move).then(tellMoved)) // ''이면 프로젝트에서 뺀다
        if (pick === 'move:new') return askProject({title: '새 프로젝트로 옮기기', about: `"${w.title}" 일을 새 프로젝트로 옮깁니다.`, value: '', label: '옮기기', go: name => moveWork(w.id, name), done: async name => tellMoved(name)})
        if (pick === 'remove') { button.disabled = true; quiet(removeWorks([w.id])) }
        const live = [...$('works').querySelectorAll('button')].find(b => b.dataset.id === w.id) // 메뉴가 떠 있는 사이 목록을 다시 그렸을 수 있다
        if (pick !== 'rename' || !live) return
        const name = live.querySelector('b'), end = (keep, stay) => { if (!naming) return; naming = false; name.contentEditable = 'false'; const title = name.textContent.trim(); (keep && title && title !== w.title ? call('rename', {id: w.id, title}) : Promise.resolve()).catch(() => {}).finally(async () => { await reload(); draw(); if (stay && document.activeElement === document.body) $('works').querySelector(`[data-id="${w.id}"]`)?.focus() }) } // stay: Enter·Esc로 끝냈으면 그 줄에 초점을 둔다
        naming = true; name.contentEditable = 'plaintext-only'; name.focus(); getSelection().selectAllChildren(name)
        name.onkeydown = e => { e.stopPropagation(); if ((e.key === 'Enter' || e.key === 'Escape') && !e.isComposing) { e.preventDefault(); end(e.key === 'Enter', true) } }
        name.onkeyup = e => e.preventDefault(); name.onclick = e => e.stopPropagation(); name.onblur = () => end(true)
      }
      button.oncontextmenu = event => { event.preventDefault(); menu() }
      // 지난 학년도의 일은 그 학년도 이름 아래에 둔다. 올해 일만 있으면 아무것도 붙지 않는다.
      return [...(yearOf(w) !== (n ? yearOf(seen[n - 1]) : thisYear) ? [el('small', `${yearOf(w)}학년도`, {className: 'year'})] : []), button, ...(w.id === current && !room ? [dots(w.title, '이름 바꾸기, 옮기기, 지우기 등', menu)] : []), ...(w.id === current && w.documents.some(layered) ? [versionBox(w)] : [])]
    }), ...(rest.length || all && !words.length && (list.length > 3 || name === ARCHIVED) && name !== PINNED ? [el('button', rest.length ? `${name === ARCHIVED ? '펴기' : '그 밖의'} ${rest.length}개${left ? `, 정할 것 ${left}개` : ''}` : name === ARCHIVED ? '접기' : '최근 것만 보기', {type: 'button', className: 'rest', onclick: () => { all ? opened.delete(name) : opened.add(name); drawWorks(); [...$('works').querySelectorAll('.rest')].find(b => b.title === label)?.focus() }, title: label})] : [])]
  }))
  if (rest.length) $('works').append(el('button', `그 밖에 찾은 일 ${rest.length}개`, {type: 'button', className: 'rest', onclick: () => { wide = $('find').value; drawWorks(); $('find').focus() }}))
  if (words.length) $('works').append(...foundElse(words))
  sat = {id: current, group}; if (followed) row()?.scrollIntoView({block: 'nearest'})
}
// Ctrl+K로 찾을 때 일 말고도 만든 문서, 메뉴, 설정 자리가 함께 나온다. 누르면 그 자리로 간다.
function foundElse(words) {
  const hit = text => words.every(word => text.toLowerCase().includes(word))
  const row = (title, about, go) => { const button = el('button', '', {type: 'button', onclick: go}); button.append(el('b', title), el('span', about)); return button }
  const docs = works.flatMap(w => w.documents.map(d => ({w, d}))).filter(({d}) => hit(d.name)).slice(0, 8)
    .map(({w, d}) => row(isTool(d) ? d.name.replace(/\.html$/i, '') : d.name, nameIn(w), () => visit(w.id, {name: d.name})))
  const menus = [$('browse'), ...$('menu').querySelectorAll(':scope > button')].filter(b => !b.hidden && hit(`${b.textContent}\n${b.title}`)).map(b => row(b.textContent, '메뉴', () => b.click()))
  const place = folderRow(); if (hit(`${place.name} ${place.about}`)) menus.push(row(place.name, place.about, place.run))
  const panes = [...document.querySelectorAll('#settings .panes > section')].filter(p => (p.id !== 'beta' || testing) && hit([...p.querySelectorAll('h2, h3, p, label, option, button b')].map(x => x.textContent).join('\n')))
    .map(p => row(p.querySelector('h2').textContent, '설정', () => { if (!$('settings').open) $('prefs').click(); showPane(p.id); [...p.querySelectorAll('label')].find(l => hit(l.textContent))?.control?.focus() }))
  return [[docs, '만든 문서'], [[...menus, ...panes], '메뉴와 설정']].flatMap(([list, head]) => list.length ? [el('h3', head), ...list] : [])
}
// 보고 있는 일의 문서와 판. 문서 이름은 문서 탭에 있으니 고를 판이 있는 문서만 보인다. 문서를 누르면 그 문서의 판이 펴지고, 판을 누르면 그 판을 본다. 되돌리기는 앞 판의 내용으로 새 판을 만든다.
const layered = d => d.versions.length + (d.pending ? 1 : 0) > 1
function versionBox(w) {
  const box = el('div', '', {className: 'versions'}), busy = w.state === 'working'
  for (const d of w.documents.filter(layered)) {
    const last = d.versions.at(-1).n, on = d.name === doc, row = el('div')
    const name = el('button', d.name, {type: 'button', title: d.name, onclick: () => visit(w.id, {name: d.name})}); name.setAttribute('aria-expanded', on)
    row.append(name, ...(d.versions.length > 1 ? [el('button', '되돌리기', {type: 'button', className: 'link', disabled: busy, ariaLabel: `${d.name} 되돌리기`, title: `버전 ${d.versions.at(-2)?.n}의 내용으로 되돌립니다`, onclick: () => quiet(call('restore', {id: w.id, name: d.name, version: d.versions.at(-2).n}).then(() => choose(w.id, {name: d.name})))})] : []))
    box.append(row)
    if (on) box.appendChild(el('ol')).append(...[...(d.pending ? [d.pending] : []), ...d.versions.toReversed()].map(v => { // 적용을 기다리는 판은 맨 위에 따로 보인다
      const item = el('li'), seen = v.n === (version ?? d.pending?.n ?? last), pick = el('button', '', {type: 'button', onclick: () => visit(w.id, {name: d.name, n: v.n === (d.pending?.n ?? last) ? null : v.n})})
      pick.setAttribute('aria-current', seen); pick.append(el('b', `버전 ${v.n}${v === d.pending ? ' (적용 전)' : v.n === last ? ' (최신)' : ''}`), el('span', when(v.at)), ...(v.note ? [el('small', v.note)] : [])); item.append(pick)
      if (seen && v.n !== last && v !== d.pending) item.append(el('button', '이 버전으로 되돌리기', {type: 'button', className: 'link', disabled: busy, onclick: () => quiet(call('restore', {id: w.id, name: d.name, version: v.n}).then(() => choose(w.id, {name: d.name})))}))
      return item
    }))
  }
  return box
}
$('tabs').onwheel = event => { const tabs = $('tabs'); if (event.deltaX || event.ctrlKey || tabs.scrollWidth <= tabs.clientWidth) return; event.preventDefault(); tabs.scrollLeft += event.deltaY } // 탭이 넘치면 휠로 옆으로 민다
const WAITING = $('waiting').textContent, HOLD = $('hold').querySelector('span').textContent
// 문서가 아닌 것(기안문, 웹 화면)을 보일 때. 파일에 쓰는 단추는 모두 감춘다.
function apart(what) {
  const key = current + '/' + what
  if (shown !== key) {
    shown = key; loading++; dropMedia(); rostered = ''; went = pair = null
    closeTool(); single(); if (spot) dropSpot()
    $('page').hidden = true; $('page').removeAttribute('srcdoc'); delete $('page').dataset.at // 감춘 문서에서 숫자의 자리를 찾지 않게 비운다
    if (setuk) { setuk = null; drawSummary(work()) }
  }
  for (const id of ['empty', 'changes', 'hold', 'open', 'saveas', 'savebundle', 'where', 'copyto', 'versions', 'restore', 'versus', 'size']) $(id).hidden = true
  drawFill()
}
// 기안문 탭
function drawDraft({title, body}) {
  const box = $('draftbox')
  apart(DRAFT); box.hidden = false
  const now = JSON.stringify([current, title, body]); if (box.dataset.key === now) return // 그대로면 누르던 단추와 읽던 자리를 남긴다
  box.dataset.key = now
  const copy = (label, text) => { const button = el('button', label, {type: 'button', onclick: () => quiet(call('copy', {text}).then(() => { button.textContent = '복사했습니다'; setTimeout(() => button.textContent = label, 2000) }))}); return button }
  const part = (head, text) => { const section = el('section'); section.append(el('h2', head), el('pre', text), copy(`${head} 복사`, text)); return section }
  box.replaceChildren(el('p', '에듀파인에 복사해 붙일 글입니다. 파일로는 만들지 않습니다.'), ...(title ? [part('제목', title)] : []), part('본문', body), ...(title ? [copy('제목·본문 함께 복사', `${title}\n\n${body}`)] : []))
  box.scrollTop = 0
}
function drawDocument(now) {
  if (paged) return // 페이지를 보는 동안 도구 자리는 페이지 것이다
  const docs = now?.documents || [], draft = papered(now) ? draftOf(now) : null, web = webs.get(now?.id), own = kit && (doc === kit || !docs.length && !draft && !web) ? kit : '', webbing = Boolean(!own && web && (doc === WEB || !docs.length && doc !== DRAFT)), drafting = Boolean(draft && !own && !webbing && (doc === DRAFT || !docs.length)) // 기안문만 있으면 고르지 않아도 그것을 보인다
  if (own) { doc = own; version = null } else if (!(drafting && doc === DRAFT) && !(webbing && doc === WEB) && !docs.some(d => d.name === doc)) { doc = (docs.find(d => /\.hwpx$/i.test(d.name)) || docs[0])?.name || null; version = null }
  const chosen = docs.find(d => d.name === doc)
  $('waiting').hidden = !now?.waiting?.length
  $('waiting').textContent = now?.locked?.length ? `"${now.locked.join('", "')}" 문서에 암호가 걸려 있거나 형식이 달라 새로 저장한 내용을 읽지 못합니다. 암호를 풀고 원래 형식으로 다시 저장해 주세요.` : now?.waiting?.length ? `"${now.waiting.join('", "')}" 문서에 ${WAITING}` : ''
  for (const button of $('kits').querySelectorAll('[data-kit]')) button.ariaPressed = button.dataset.kit === own
  if (docs.length || draft || web || kit) drawTabs(docs, draft, drafting ? DRAFT : webbing ? WEB : doc, web)
  $('draftbox').hidden = !drafting; $('webbox').hidden = !webbing && own !== OWNWEB; $('termbox').hidden = own !== TERM
  { const fresh = $('filespane').hidden; $('filespane').hidden = own !== FILES; if (fresh && own === FILES) quiet(sidefiles.show()) }
  if (own) { apart(own); if (own === OWNWEB) drawWeb(); return }
  if (webbing) { apart(WEB); return drawWeb() }
  if (drafting) return drawDraft(draft)
  if (!chosen) { shown = ''; loading++; dropMedia(); $('changes').hidden = true; closeTool(); return }
  if (version != null && version !== chosen.pending?.n && !chosen.versions.some(v => v.n === version)) version = null // 버렸거나 없어진 판을 보고 있었으면 지금 것으로 돌아간다
  const held = chosen.pending || null, last = chosen.versions.at(-1).n, n = version ?? held?.n ?? last // held: 고치기 전에 묻기로 적용을 기다리는 판. 판 목록에는 없다
  $('versions').hidden = chosen.versions.length + (held ? 1 : 0) < 2; $('versions').textContent = n === held?.n ? `버전 ${n} (적용 전)` : n === last ? `버전 ${last}` : `버전 ${n} 보는 중 (최신은 버전 ${last})`
  const locked = (held?.reason === 'locked' || (!held?.reason && held?.locked)) && (/\.hwpx?$/i.test(doc) ? '한글에서 파일을 닫은 뒤 적용해 주세요' : '열어 둔 프로그램에서 파일을 닫은 뒤 적용해 주세요') // 파일이 열려 있어 넣지 못한 판. 닫고 적용만 누르면 된다
  const blocked = held?.reason && held.reason !== 'locked' && (held.why || '저장 위치나 여유 공간을 확인한 뒤 적용을 눌러 주세요.') // 공간 부족처럼 다른 까닭으로 넣지 못한 판
  $('hold').querySelector('span').textContent = locked ? `${locked}. 고친 내용은 보관해 두었습니다. 닫으면서 새로 저장하시면 저장하신 문서를 쓰고 고친 내용은 버립니다.` : blocked || (isOffice(doc) ? HOLD : `적용하면 이 버전으로 바뀝니다. 지금 문서는 위의 "${$('versions').textContent}" 단추에서 골라 볼 수 있습니다. 선생님 파일은 아직 그대로입니다.`); $('accept').title = locked || blocked || ''
  $('hold').hidden = n !== held?.n; $('accept').disabled = $('reject').disabled = $('acceptall').disabled = now.state === 'working' || accepting
  { const count = docs.filter(d => d.pending).length; $('acceptall').hidden = count < 2; $('acceptall').textContent = `문서 ${count}개 모두 적용` }
  if (spot && (spot.document !== doc || spot.version !== last)) dropSpot()
  $('restore').hidden = n === last || n === held?.n
  $('restore').disabled = now.state === 'working'
  if (n !== last) $('checked').hidden = true // 검산은 적용된 최신 판을 본 것이다
  { const folder = now.project && places[now.project]; $('copyto').hidden = n !== last || isTool(chosen) || !now.project; const here = folder?.split(/[\\/]/).filter(Boolean).at(-1), missing = folder && !(now.copied?.at === folder && (doc in now.copied.files || now.copied.aside?.includes(doc))) // missing: 폴더를 정한 뒤 아직 적용된 적이 없어 거기 없는 문서
    $('copyto').dataset.missing = missing || ''; $('copyto').textContent = missing ? `이 문서도 함께 저장: ${here}` : folder ? `함께 저장: ${here}` : '함께 저장할 폴더 정하기'; $('copyto').title = missing ? `${folder}\n이 문서는 아직 이 폴더에 없습니다. 누르면 지금 넣습니다` : folder ? `${folder}\n"${now.project}"의 문서가 적용될 때마다 이 폴더에 사본을 함께 둡니다` : `"${now.project}"의 문서가 적용될 때마다 사본을 함께 둘 폴더를 고릅니다` }
  $('saveas').hidden = $('where').hidden = n !== last || isTool(chosen); $('open').hidden = $('where').hidden || !OPENS.test(doc) // 도구는 앱 안에서만 띄우고, 윈도가 실행할 수 있는 파일은 폴더에서만 보인다
  $('savebundle').hidden = n !== last || isTool(chosen) || docs.filter(d => !isTool(d)).length < 2
  $('size').hidden = isTool(chosen) || Boolean(peeked && !peeked.frame)
  $('open').textContent = /\.hwpx$/i.test(doc) ? '한글에서 열기' : '열기'
  // 도구는 연결한 엑셀이 새 판이 되어도 다시 띄워 새 값을 읽게 한다
  const key = [current, doc, n, ...(isTool(chosen) ? docs.map(d => d.name + d.versions.at(-1).n) : [])].join('/')
  if (shown !== key) { shown = key; if (spot?.document !== doc) setSpot(null); load(current, doc, n) }
  drawFill()
}
// 문서 탭. 답에 기안문이 있으면 맨 끝에 붙인다. 긴 이름은 가운데를 줄인다. 서로 다른 끝말과 확장자는 늘 남는다.
// 끝말까지 같은 문서끼리는 똑같은 앞부분(same)을 먼저 줄여 서로 다른 곳이 보이게 한다.
function drawTabs(docs, draft, seen, web) {
  const tailOf = ({name}) => { const last = name.match(/\S{1,10}$/u)?.[0] || ''; return name.length - last.length > 2 ? last : name }
  const sameIn = d => { const kin = docs.filter(o => tailOf(o) === tailOf(d)).map(o => o.name).sort(), last = kin.at(-1); let n = 0; while (kin[0] !== last && kin[0][n] === last[n]) n++; return d.name.lastIndexOf(' ', n - 1) + 1 }
  $('tabs').style.setProperty('--count', docs.length + (draft ? 1 : 0) + (web ? 1 : 0))
  $('tabs').replaceChildren(...docs.map(d => {
    const tail = tailOf(d), same = sameIn(d), tab = el('button', '', {type: 'button', role: 'tab', title: d.name, onclick: () => choose(current, {name: d.name})})
    tab.append(...(same ? [el('span', d.name.slice(0, same), {className: 'same'})] : []), el('span', d.name.slice(same, d.name.length - tail.length)), isTool(d) ? tail.replace(/\.html$/i, '') : tail)
    if (d.pending) tab.append(' (적용 전)')
    tab.setAttribute('aria-label', d.name + (d.pending ? ' (적용 전)' : ''))
    tab.setAttribute('aria-selected', d.name === seen)
    return tab
  }), ...(draft ? [el('button', '기안문', {type: 'button', role: 'tab', title: '에듀파인에 붙일 제목과 본문', ariaSelected: String(seen === DRAFT), onclick: () => choose(current, {name: DRAFT})})] : []), ...(web ? [el('button', 'AI 웹 화면', {type: 'button', role: 'tab', title: 'AI와 함께 보는 웹 화면', ariaSelected: String(seen === WEB), onclick: () => choose(current, {name: WEB})})] : []))
  stops($('tabs'))
  if ($('tabs').dataset.at !== current + '/' + seen) { $('tabs').dataset.at = current + '/' + seen; seeTab() } // 고른 문서나 칸의 폭이 바뀌었을 때만 보이는 자리로 민다
}
const seeTab = () => $('tabs').querySelector('[aria-selected=true]')?.scrollIntoView({block: 'nearest', inline: 'nearest'})
new ResizeObserver(seeTab).observe($('tabs'))
// 화살표, Home, End로 옆 탭을 연다. Tab은 고른 탭에만 서고 묶음을 한 번에 지나간다(옆 창의 탭과 같다).
const stops = box => { for (const tab of box.children) tab.tabIndex = tab.ariaSelected === 'true' ? 0 : -1 }
for (const box of [$('tabs'), $('talktabs')]) box.onkeydown = event => {
  const all = [...box.children], at = all.indexOf(event.target), to = {ArrowRight: (at + 1) % all.length, ArrowLeft: at - 1, Home: 0, End: -1}[event.key]
  if (to == null) return
  event.preventDefault(); all.at(to).click(); box.querySelector('[aria-selected=true]')?.focus()
}
// 명단 자리([명단:이름])가 있는 문서를 넣어 둔 학생 명단으로 채운다. rostered: 그런 자리가 있는 것으로 확인한 문서와 버전
// 채울 수 있는 것만 본다(roster.py와 같게). 한글과 엑셀 문서의 이름, 성명, 학번, 번호 자리이고 엑셀 수식 속 자리는 뺀다.
const fillable = (name, spots) => /\.(hwpx|xlsx)$/i.test(name) && Object.values(spots || {}).some(text => /\[명단:(?:이름|성명|학번|번호)\]/.test(text) && !(xlsx(name) && String(text).startsWith('=')))
let rostered = ''
function drawFill() {
  const now = work(), file = now?.documents.find(d => d.name === doc), on = Boolean(rostered && file && !file.pending && now.state !== 'working' && !isTool(file) && rostered === [current, doc, file.versions.at(-1).n].join('/'))
  $('fillroster').hidden = !on; if (!on) $('rosterpick').hidden = true
}
$('fillroster').onclick = () => { const id = current, name = doc; quiet(call('roster').then(({lists}) => {
  if (current !== id || doc !== name) return // 그새 다른 문서로 갔다
  if (!lists?.length) return notice('왼쪽 "업무"의 학생 명단에서 명단을 먼저 넣어 주세요.')
  const box = $('rosterpick')
  const fill = list => {
    box.hidden = true; $('fillroster').disabled = true
    quiet(call('fillRoster', {id, name, listId: list.id}).then(({filled}) => { if (current === id && doc === name) { version = null; shown = '' } draw(); notice(`학생 ${filled}명으로 채웠습니다.`) }).finally(() => { $('fillroster').disabled = false }))
  }
  if (lists.length === 1) return fill(lists[0])
  // 명단이 여럿이면 다른 반으로 채우지 않게 고르게 한다
  box.replaceChildren('어느 명단으로 채울까요?', ...lists.map(list => el('button', `${rosterName(list)} (${list.people?.length || 0}명)`, {type: 'button', onclick: () => fill(list)})), el('button', '취소', {type: 'button', onclick: () => { box.hidden = true; $('fillroster').focus() }}))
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
  inside.querySelector('[data-sheet][aria-current=true]')?.scrollIntoView({block: 'nearest', inline: 'nearest'}) // 이름 줄이 한 줄이라 옆에 숨어 있을 수 있다
}
// 시트 탭을 누르면 나란히 편 다른 판도 같은 이름의 시트로 넘긴다.
function flipBoth(frame, tab) {
  flip(frame, tab.dataset.sheet)
  const other = frame === $('page') ? $('before') : $('page'), same = !other.hidden && [...other.contentDocument?.querySelectorAll('[data-sheet]') || []].find(t => t.textContent === tab.textContent)
  if (same) flip(other, same.dataset.sheet)
}
// 새 문서를 다 읽은 뒤에 틀을 보이고 창에 맞춘다. 먼저 보이면 앞 문서의 자리를 한 번 더 잡느라 기다린다.
function fitFrame(frame) {
  const inside = frame.contentDocument
  frame.hidden = false; inside.body.style.padding = '12px'
  fit(inside); zoom(frame); paging(inside)
}
// 종이 폭을 창에 맞춘다. 배율을 바꾸며 자리를 되돌린 것은 손으로 굴린 것이 아니다. 나란히 볼 때 두 쪽이 저마다 보던 곳에 남는다
function zoom(frame = $('page')) {
  if (scale(frame.contentDocument, frame === $('page') || frame === $('before') ? grown : 1)) { widths.set(frame, frame.clientWidth); lead = null }
  for (const page of frame.contentDocument?.querySelectorAll('.broad, .paper[data-page]:not([hidden])') || []) page.style.setProperty('--over', page.scrollWidth + 'px')
}
// 창에 맞춘 크기에서 손으로 더 키우거나 줄인다. 문서를 바꿔도 그대로 두고, "맞춤"을 누르면 돌아간다.
let grown = 1
function grow(way) {
  grown = way ? step(grown, way) : 1
  const [less, fitted, more] = $('size').children
  fitted.textContent = grown === 1 ? '맞춤' : `${Math.round(grown * 100)}%`; less.disabled = grown <= 0.5; more.disabled = grown >= 3
  zoom(); if (!$('before').hidden) zoom($('before')); peeked?.size(grown)
}
{ const [less, fitted, more] = $('size').children; less.onclick = () => grow(-1); fitted.onclick = () => grow(0); more.onclick = () => grow(1) }
// 폭이 그대로면 맞출 것도 그대로다. 감췄다 다시 보일 때와 높이만 바뀔 때 긴 문서의 자리를 새로 잡지 않는다.
const widths = new WeakMap(), fitting = new ResizeObserver(list => list.forEach(({target}) => { if (target.clientWidth && widths.get(target) !== target.clientWidth) zoom(target) }))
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
const isTool = d => /\.html$/i.test(d.name) && Array.isArray(d.versions.at(-1).uses), isOffice = name => /\.(hwpx|xlsx|pptx)$/i.test(name) // 화면 도구로 거둔 판에만 uses가 있다(results.cjs와 같게)
const OPENS = /\.(hwpx?|docx|xlsx|pptx|pdf|txt|md|csv|tsv|json|xml|html?|svg|png|jpe?g|gif|webp|bmp|mp4|webm|mp3|wav|m4a|zip|srt|vtt|ics|log)$/i // 눌러 열어도 돌지 않는 것(results.cjs와 같게)
let tooled = null, seated = ''
function seatTool() {
  if (!tooled) return
  const rect = room($('toolseat')), key = JSON.stringify(rect)
  if (key !== seated) { seated = key; quiet(agent.do('toolSeat', {rect})) }
}
// 따로 둔 창(도구, 웹 화면)이 놓일 자리. 감춰야 하면 null
function room(box) {
  const r = box.getBoundingClientRect()
  // 그 창은 앱 화면 위에 덮여 뜬다. 자리의 네 귀와 왼쪽 끝, 가운데에 다른 것(펼친 목록, 다른 화면)이 올라와 있으면 감춘다
  const clear = () => [[.5, .5], [.02, .5], [.02, .02], [.98, .02], [.02, .98], [.98, .98]].every(([x, y]) => box.contains(document.elementFromPoint(r.x + r.width * x, r.y + r.height * y)))
  return box.offsetParent && !shownDialog() && r.width > 0 && clear() ? {x: r.x, y: r.y, width: r.width, height: r.height} : null
}
// 앱 안의 웹 화면. 페이지는 따로 둔 창에 뜨고, 여기서는 주소 줄과 그 창이 놓일 자리만 그린다. 제목과 주소는 사이트가 정한 글이라 글자로만 적는다.
let webbed = 'null'
const webOf = () => doc === OWNWEB ? MINE : current // 웹 칸에 보이는 자리. 교사의 브라우저이거나 이 일에서 AI가 연 것이다
const onWeb = (what, value) => quiet(call('web', {id: webOf(), what, value}))
function seatWeb() {
  const rect = room($('webseat')), key = JSON.stringify(rect && [webOf(), rect])
  if (key !== webbed) { webbed = key; quiet(agent.do('webSeat', {id: webOf(), rect})) }
}
function drawWeb() {
  const own = doc === OWNWEB, web = webs.get(webOf()) || own && {said: '', tabs: []}, box = $('webaddress'); if (!web) return
  $('webnew').hidden = $('webtell').hidden = !own; $('webclose').textContent = own ? '로그인 지우고 끝내기' : '닫기'; $('webclose').title = own ? '연 사이트를 모두 닫고 로그인을 지웁니다. 옆 칸은 그대로 둡니다' : '웹 화면을 닫습니다'; $('webnone').hidden = Boolean(web.open); $('webseat').hidden = !web.open
  $('webnew').disabled = $('webclose').disabled = $('webagain').disabled = !web.open; $('webtell').disabled = !/^https?:/.test(web.url || '')
  if (document.activeElement !== box) box.value = web.url === 'about:blank' ? '' : web.url || ''
  $('webback').disabled = !web.back; $('webbox').querySelector('header').classList.toggle('busy', Boolean(web.loading))
  { const [text, folder] = $('websaid').children; text.textContent = web.said; folder.hidden = !web.folder; $('websaid').hidden = !web.said }
  $('webask').hidden = !web.ask; if (web.ask) { const [text, , no] = $('webask').children; text.textContent = `이 사이트의 알림: ${web.ask.text}`; no.hidden = !web.ask.choose }
  $('webtabs').hidden = web.tabs.length < 2
  $('webtabs').replaceChildren(...web.tabs.flatMap(({title, on}, k) => [el('button', title, {type: 'button', role: 'tab', title, ariaSelected: String(on), onclick: () => onWeb('pick', k)}), el('button', '×', {type: 'button', ariaLabel: `${title} 닫기`, onclick: () => onWeb('shut', k)})]))
  seatWeb()
}
function webChanged(state) {
  const fresh = !webs.has(state.id), own = state.id === MINE
  if (state.open) webs.set(state.id, state); else webs.delete(state.id)
  if (own) { if (doc === OWNWEB && !$('webbox').hidden) { if (state.focused) $('webaddress').blur(); drawWeb() } return }
  if (state.id !== current) return
  if (state.focused) $('webaddress').blur() // 페이지는 따로 둔 창이라 거기를 눌러도 주소 칸의 초점이 남는다
  if (state.open && !fresh) { if (!$('webbox').hidden) drawWeb(); return }
  if (fresh && !paged && !board && !(kit && doc === kit)) { doc = WEB; version = null } // AI가 막 열었으면 그것부터 보인다
  draw()
}
$('webnew').onclick = () => { onWeb('new'); $('webaddress').value = ''; $('webaddress').focus() }; $('webtell').onclick = () => { jot(webs.get(MINE).url); $('input').focus() }
$('webback').onclick = () => onWeb('back'); $('webagain').onclick = () => onWeb('reload'); $('webclose').onclick = () => { const own = doc === OWNWEB; onWeb('close'); if (own) { $('webaddress').value = ''; $('webaddress').focus() } }
$('webbox').querySelector('form').onsubmit = event => { event.preventDefault(); const text = $('webaddress').value.trim(); $('webaddress').blur(); if (text) onWeb('open', text) }
$('webaddress').onkeydown = event => { if (event.key === 'Escape' && !event.isComposing) { event.preventDefault(); event.stopPropagation(); event.target.blur(); drawWeb() } } // 적다 만 주소를 지금 주소로 되돌린다
$('websaid').querySelector('button').onclick = () => onWeb('folder')
{ const [, yes, no] = $('webask').children; yes.onclick = () => onWeb('answer', true); no.onclick = () => onWeb('answer', false) }
$('webforget').onclick = () => quiet(call('forgetWeb').then(done => { if (done) notice('웹 사이트의 로그인을 지웠습니다.') }))
quiet(agent.do('webSeat', {id: null, rect: null})); quiet(agent.do('webs').then(list => { for (const state of list) webs.set(state.id, state); if (list.length) draw() })) // 화면만 다시 띄웠을 때
// 터미널도 따로 둔 창(term.cjs)이라 자리만 알린다.
let termed = 'null', entering = false
function seatTerm() {
  const rect = room($('termseat')), key = JSON.stringify(rect)
  if (key === termed) return
  termed = key; quiet(agent.do('termSeat', {id: current, rect}).then(() => { if (rect && entering) { entering = false; return agent.do('termFocus') } }))
}
$('termagain').onclick = () => quiet(call('termAgain', {id: current}))
const leaveKit = () => { entering = false; $('input').focus() }
agent.onTermOut(leaveKit); for (const id of ['webbox', 'termbox']) $(id).addEventListener('keydown', event => { if (event.key === 'F6') { event.preventDefault(); leaveKit() } }) // 웹 쪽과 터미널 안의 F6은 본체가 알려 주고, 그 둘레의 주소 칸과 단추에서는 여기서 받는다
quiet(agent.do('termSeat', {id: null, rect: null}))
// 브라우저, 파일, 터미널 단추. 옆 칸이 닫혀 있으면 맨 위 줄에, 열려 있으면 문서 탭과 한 줄에 늘 있다.
function drawKits(now) {
  const box = $('kits'), home = widened(now) && !board && !paged ? $('bar') : $('top'), held = box.contains(document.activeElement) && document.activeElement
  if (box.parentElement !== home) { home === $('bar') ? $('tabs').after(box) : home.append(box); if (held) held.focus() }
  box.hidden = board || Boolean(paged) || Boolean(joining)
  box.querySelector('.shut').hidden = !kit; if (!kit) for (const button of box.querySelectorAll('[data-kit]')) button.setAttribute('aria-pressed', false) // 문서가 없는 일에서 닫으면 탭(drawTabs)을 다시 그리지 않는다
}
for (const button of $('kits').querySelectorAll('[data-kit]')) button.onclick = () => {
  const there = button.dataset.kit === TERM && termed !== 'null' // 이미 떠 있으면 자리가 바뀌지 않으니 바로 들어간다
  kit = button.dataset.kit; entering = kit === TERM && !there; choose(current, {name: kit, bare: place === 'bare'})
  if (there) quiet(agent.do('termFocus'))
  if (kit === OWNWEB && !webs.has(MINE)) $('webaddress').focus()
}
$('kits').querySelector('.shut').onclick = () => { if (doc === kit) doc = null; kit = ''; draw(); $('input').focus() }
function closeTool() { $('toolbox').hidden = true; if (!tooled) return; tooled = null; seated = ''; quiet(agent.do('toolClose')) }
// ask: 일의 도구는 {id, name, version}, 내 페이지는 {page}. label은 머리 줄에 앱이 적는 이름이다.
async function openTool(ask, label) {
  $('toolbox').querySelector('span').textContent = label
  $('toolwork').hidden = !(ask.page && ask.work) // 페이지로 띄운 도구도 만든 일이 남아 있으면 그 일에서 말로 고친다
  $('empty').hidden = $('toolsave').hidden = true; $('toolbox').hidden = false; $('toolwarn').hidden = true
  tooled = {...ask, label}; seated = ''
  const mine = tooled
  try {
    const {web, savable} = await agent.do('toolOpen', ask.page ? {page: ask.page} : {id: ask.id, name: ask.name, version: ask.version})
    if (tooled === mine) { if (web) $('toolbox').querySelector('span').textContent = `${label} · 인터넷을 쓰는 도구`; $('toolsave').hidden = !savable }
    seatTool()
  } catch (error) {
    if (tooled !== mine) return
    closeTool(); shown = ''; tooled = mine // 다시 띄우기를 누르면 다시 해 본다
    if (paged) { $('toolbox').hidden = false; $('toolwarn').textContent = error.message; $('toolwarn').hidden = false } else { $('empty').hidden = false; $('empty').textContent = error.message } // shown을 비워 같은 도구를 다시 누르면 다시 해 본다
  }
}
$('toolagain').onclick = () => { if (paged) return openPage(paged); if (tooled) { const {label, ...ask} = tooled; openTool(ask, label).catch(() => {}) } } // 페이지는 처음 띄우듯 다시(만든 일이 그새 없어졌을 수 있다)
$('toolsave').onclick = async () => { const mine = tooled, told = text => { if (text && tooled === mine) { $('toolwarn').textContent = text; $('toolwarn').hidden = false } }; if (mine) await agent.do('toolSave', mine.page ? {page: mine.page} : {id: mine.id, name: mine.name, version: mine.version}).then(told, error => told(error.message)) }
$('toolwork').onclick = () => { const page = paged; if (page?.kind === 'tool') { leave(); choose(page.key.work, {name: page.key.name}) } }
{ let waiting = 0; const soon = () => { cancelAnimationFrame(waiting); waiting = requestAnimationFrame(() => { seatTool(); seatWeb(); seatTerm() }) }
  for (const id of ['toolseat', 'webseat', 'termseat']) new ResizeObserver(soon).observe($(id)); addEventListener('resize', soon)
  new MutationObserver(soon).observe(document.body, {subtree: true, attributes: true, attributeFilter: ['open', 'hidden', 'class', 'style']}) }
quiet(agent.do('toolClose')) // 화면만 다시 띄웠을 때 앞에 떠 있던 도구를 걷는다
// 숫자의 근거 목록의 번호를 문서 속 그 값에 붙인다. 글과 자리는 그대로 두고 값만 감싸 밑줄을 긋고, 올리면 번호가 보인다. 더 긴 수의 일부(1,406,000원 속 406,000원)에는 붙이지 않는다.
function numberIn(inside, list) {
  list.forEach((n, k) => {
    const value = exactly(n.after), bare = /^\d{1,3}$/.test(n.after), walk = inside.createTreeWalker(inside.body, NodeFilter.SHOW_TEXT), found = [], twice = text => value.test(text.replace(value, '')) // twice: 한 글 안에 또 있다
    for (let node; found.length < 8 && (node = walk.nextNode());) if (node.parentElement.closest('[data-spot], [data-cell-spot]') && !node.parentElement.closest('.no') && value.test(node.data)) found.push(node)
    if (bare && (found.length > 1 || found.some(node => twice(node.data)))) return // 단위 없는 작은 수는 문항 번호나 식에도 있어, 여러 곳에 있으면 어느 것이 그 값인지 모른다
    for (const node of found) { const at = node.data.search(value), range = inside.createRange(); range.setStart(node, at); range.setEnd(node, at + n.after.length); const wrap = inside.createElement('span'); wrap.className = 'no'; wrap.dataset.no = k + 1; range.surroundContents(wrap) }
  })
}
// 미리보기 틀을 꾸민다: 바뀐 곳 색, 창에 맞추기, Ctrl+휠, 단축키, 두 판 함께 굴리기. pick: 눌러 짚을 수 있는 쪽인지.
const stays = new Set() // 그대로 두기로 한 바뀐 곳. 앱을 켜 둔 동안만 기억한다
let opened_ = '' // 미리보기에 펴고 있는 문서
const STEP = 100; let spread = {at: '', n: STEP} // 바뀐 곳 목록을 문서마다 몇 군데까지 폈는지. 하나를 되돌려 새 판이 되어도 편 만큼 다시 편다
let versus = false, lead = null, pair = null, went = null // versus: 앞 판과 나란히 보는지, lead: 지금 손으로 굴리는 쪽, pair: 지금 편 문서에서 견줄 것, went: 목록에서 마지막에 누른 바뀐 곳
// 틀은 앱의 색을 모르므로 종이 밖에 놓인 글(안내, 시트 이름, 장 번호)의 색을 옮겨 적는다. 화면 밝기를 바꾸면 따라 바뀐다
const tint = () => { for (const frame of [$('before'), $('page')]) for (const color of ['--ink', '--soft', '--sheet', '--shell']) frame.contentDocument?.documentElement?.style.setProperty(color, getComputedStyle(document.documentElement).getPropertyValue(color)) }
new MutationObserver(tint).observe(document.documentElement, {attributes: true, attributeFilter: ['data-mode', 'data-theme']})
function dress(frame, pick) {
  const inside = frame.contentDocument
  for (const one of inside.querySelectorAll('.hwpx-engine-canvas > *')) { const page = one.parentElement.parentElement; if (parseFloat(one.style.left) + parseFloat(one.style.width) > parseFloat(page.style.width)) page.classList.add('broad') } // 엔진이 모두 mm로 적는다
  inside.head.append(Object.assign(inside.createElement('style'), {textContent: `
    * { scrollbar-width: thin; scrollbar-color: #838b88 transparent; } html, body { background: transparent !important; } /* 종이 둘레는 앱의 바탕이 비친다 */
    :is(.broad, .paper[data-page]) { position: relative; } :is(.broad, .paper[data-page])::before { content: ''; position: absolute; inset: 0 auto 0 0; z-index: -1; width: var(--over); background: #fff; } /* 종이 밖으로 넘친 글과 표에도 흰 종이를 댄다 */
    body::before, nav button, .note, .n { color: var(--soft) !important; } nav { background: var(--shell) !important; } nav [aria-current=true] { background: var(--sheet) !important; } nav [aria-current=true], .n b { color: var(--ink) !important; }
    .hwpx-preview-page:not(:last-of-type, .broad) > .hwpx-engine-canvas { content-visibility: auto; overflow-clip-margin: 300mm; } /* 안 보이는 쪽은 그리지 않는다. 종이 높이가 적혀 있어 굴려도 자리가 튀지 않는다. 종이보다 넓은 쪽은 옆으로 굴려 봐야 해서 뺀다 */
    ${pick ? '[data-spot], [data-cell-spot] { cursor: pointer; pointer-events: auto; } [data-cell-spot]:hover { box-shadow: inset 0 0 0 1px rgba(28,27,25,.45); }' : ''}
    .no { position: relative; text-decoration: underline 2px #1c1b19; text-underline-offset: 3px; } .no::after { content: attr(data-no); position: absolute; left: 100%; top: -11px; margin-left: -4px; z-index: 1; min-width: 14px; height: 14px; border-radius: 7px; background: #1c1b19; color: #fff; font: 700 9px/14px sans-serif; text-align: center; text-indent: 0; text-decoration: none; } .no:not(:hover)::after { display: none; } /* 늘 얹어 두면 촘촘한 표에서 어디에 두어도 견줄 숫자를 가린다. 밑줄 그은 값에 마우스를 올렸을 때만 근거 번호를 보인다 */
    .changed { background: rgba(184,123,26,.2) !important; } .picked { background: rgba(28,27,25,.16) !important; }
    [data-pick] { position: relative; } [data-pick]::before { content: attr(data-pick); text-align-last: center; position: absolute; left: -9px; top: -9px; z-index: 1; width: 18px; height: 18px; border-radius: 50%; background: #1c1b19; color: #fff; font: 700 11px/18px sans-serif; text-align: center; text-indent: 0; text-decoration: none; } td[data-pick]:not(.o) { overflow: clip; overflow-clip-margin: 9px; } .over { background: rgba(28,27,25,.08); }
    .gone { background: rgba(181,52,42,.14) !important; }
    @media (forced-colors: active) { .changed, .picked { outline: 2px solid; } .gone { outline: 2px dashed; } } /* 고대비에서는 바탕색이 지워져 테두리로 가른다 */
    ::highlight(found) { background-color: #f3dcae; } ::highlight(here) { background-color: #1c1b19; color: #fff; }`}))
  tint(); fitFrame(frame)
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
    inside.addEventListener('click', event => { event.preventDefault(); const tab = event.target.closest('[data-sheet]'); if (tab) flipBoth(frame, tab) })
    for (const c of changes) { const key = c.was === undefined ? c.spot : c.was; if (key) mark(key, 'gone', frame, goneLines(c)) }
    const key = went && (went.was === undefined ? went.spot : went.was), first = key && mark(key, 'gone', frame, goneLines(went))[0] || inside.querySelector('.gone'), page = first?.closest('[data-page]') // 기다리는 사이 목록에서 누른 곳이 있으면 거기로 간다
    if (page?.hidden) flip(frame, page.dataset.page)
    // 폭이 반으로 줄며 크기가 다시 맞춰진 뒤에 두 쪽을 같은 바뀐 곳으로 데려간다
    setTimeout(() => { if (turn !== loading) return; $('pages').classList.remove('settling'); lead = null; first?.scrollIntoView({block: 'center'}); const mine = went?.spot ? mark(went.spot, 'changed', $('page'), cameLines(went))[0] : $('page').contentDocument?.querySelector('.changed'); mine?.scrollIntoView({block: 'center'}); if (!went) level(); if (!first && !mine) { lead = $('page'); $('page').contentDocument?.dispatchEvent(new Event('scroll')) } }, 150) // 바뀐 곳이 없으면 오른쪽에서 보던 자리에 맞춘다
  }
  const file = work()?.documents.find(d => d.name === name)
  $('pages').classList.add('settling'); frame.srcdoc = old.html; frame.hidden = false // 두 쪽을 바뀐 곳에 맞춘 뒤에 보인다
  $('sides').replaceChildren(el('span', `이전 버전 ${prior}`), el('span', `${file?.pending?.n === n ? '적용할 버전' : file?.versions.at(-1).n === n ? '지금 버전' : '고른 버전'} ${n}`)); $('sides').hidden = false
  document.body.classList.add('versus')
}
// 바뀐 곳이 하나라도 옆으로 밀지 않고 보이면 두 쪽 모두 왼쪽 끝에서 시작한다. 엑셀의 항목 이름이 밀려나지 않는다.
function level() {
  const boxes = [$('before'), $('page')].map(f => f.contentDocument.scrollingElement)
  if (boxes.some(box => [...box.querySelectorAll('.changed, .gone')].some(node => node.checkVisibility() && node.getBoundingClientRect().right + box.scrollLeft <= box.clientWidth))) for (const box of boxes) box.scrollLeft = 0
}
// 오른쪽 문서와 짚은 자리는 그대로 두고 앞 판만 펴거나 접는다. 견줄 때는 목록을 접어 문서를 넓게 본다.
function single() { $('before').onload = null; $('before').hidden = $('sides').hidden = true; $('before').removeAttribute('srcdoc'); document.body.classList.remove('versus'); $('pages').classList.remove('settling'); lead = null }
for (const [button, command] of [[$('accept'), 'accept'], [$('reject'), 'reject']]) button.onclick = () => quiet(call(command, {id: current, name: doc}).then(() => { hush(); version = null; shown = ''; if (command === 'reject') { versus = false; notice('버렸습니다. 문서는 그대로입니다.') } draw() }, error => notice(error.message, true)))
// 적용을 기다리는 문서를 한꺼번에 적용한다. 넣지 못한 것은 그대로 기다리고 까닭을 알린다.
let accepting = false
const sum = done => Array.isArray(done) ? done.length : done || 0 // 이름 목록으로 와도 개수로 와도 센다
$('acceptall').onclick = () => {
  const id = current; accepting = true; draw()
  quiet(call('acceptAll', {id}).then(({applied, failed}) => {
    if (current === id) { version = null; shown = '' }
    failed.length ? notice(`${sum(applied) ? `문서 ${sum(applied)}개를 적용했습니다. ` : ''}적용하지 못한 문서 ${failed.length}개: ${whys(failed.map(f => [f.name, f.error]))}`, true) : notice(`문서 ${sum(applied)}개를 모두 적용했습니다.`)
  }).finally(() => { accepting = false; draw() }))
}
// 되지 않은 문서와 까닭. 까닭이 같으면 묶어 한 번만 적고 이름은 셋까지 적는다
const whys = list => [...Map.groupBy(list, ([, why]) => why)].map(([why, all]) => `${all.slice(0, 3).map(([name]) => name).join(', ')}${all.length > 3 ? ` 외 ${all.length - 3}개` : ''} (${why})`).join(', ')
$('savebundle').onclick = () => {
  $('savebundle').disabled = true
  const waiting = work().documents.filter(d => d.pending).map(d => d.name)
  quiet(call('saveBundle', {id: current}).then(out => {
    if (!out) return // 폴더를 고르지 않았다
    const {saved, renamed = [], updated = [], skipped, folder} = out
    notice(`${sum(saved) ? `문서 ${sum(saved)}개를 저장했습니다. ${folder}` : '저장한 문서가 없습니다.'}${updated.length ? ` · 앞서 저장한 것을 새것으로 바꾼 파일: ${updated.join(', ')}` : ''}${renamed.length ? ` · 같은 이름의 파일이 있어 새것은 다른 이름으로 두었습니다: ${renamed.join(', ')}` : ''}${skipped.length ? ` · 저장하지 못한 문서 ${skipped.length}개: ${whys(skipped.map(s => [s.name, s.reason]))}` : ''}${waiting.length ? ` · 적용하지 않은 변경은 넣지 않았습니다: ${waiting.join(', ')}` : ''}`, skipped.length > 0 || waiting.length > 0)
  }).finally(() => { $('savebundle').disabled = false }))
}
// 이번 일에 함께 볼 학교 양식과 공통 자료. 기본은 모두 보고, 여기서 뺀 것은 이 일에만 놓지 않는다. 새 일은 보낼 때 함께 전한다.
let shelf = []
// PDF와 워드는 읽을 수 있게 바꾸어 끝에 .md를 붙여 둔다. 보일 때는 선생님이 넣은 이름으로 보인다.
const shownName = name => name.replace(/(\.(?:pdf|docx))\.md$/i, '$1')
const skipped = () => work() ? work().skip || [] : skipNew
async function drawShelf(fresh) {
  if (fresh) shelf = (await call('forms').catch(() => [])).filter(f => !f.kit).map(f => ({key: f.shared ? `공통/${f.name}` : f.name, name: f.name, shared: Boolean(f.shared)}))
  const now = work(), off = skipped().filter(k => shelf.some(f => f.key === k)), used = shelf.length - off.length, busy = now?.state === 'working' || sending()
  $('shelfpick').hidden = !shelf.length || Boolean(joining); $('shelfpick').textContent = `양식·자료 ${used}개 함께 봄`; $('shelfpick').title = '이번 일에 함께 볼 학교 양식과 공통 자료를 고릅니다'
  if ($('shelfpick').hidden) $('shelfmenu').hidden = true
  $('shelfpick').setAttribute('aria-expanded', !$('shelfmenu').hidden)
  if ($('shelfmenu').hidden) return
  const row = f => { const box = el('input', '', {type: 'checkbox', checked: !off.includes(f.key), disabled: busy, onchange: () => { const next = box.checked ? skipped().filter(k => k !== f.key) : [...skipped(), f.key]; if (work()) quiet(call('skipForms', {id: work().id, skip: next}).then(async () => { works = await call('list'); drawShelf() }, error => { notice(error.message, true); drawShelf() })); else { skipNew = next; saveDrafts(); drawShelf() } }}), label = el('label'); label.append(box, shownName(f.name)); return label }
  const part = (title, list) => list.length ? [el('h3', title), ...list.map(row)] : []
  const boxes = () => [...$('shelfmenu').querySelectorAll('input')], at = boxes().indexOf(document.activeElement)
  $('shelfmenu').replaceChildren(...part('학교 양식', shelf.filter(f => !f.shared)), ...part('공통 자료', shelf.filter(f => f.shared)), el('p', busy ? '지금 하는 일이 끝나면 바꿀 수 있습니다.' : '이 일에만 해당합니다. 양식을 넣거나 빼려면 왼쪽 "업무"의 학교 양식에서 하면 됩니다.'))
  boxes()[at]?.focus() // 고르면 다시 그리므로 누른 칸에 초점을 남긴다
}
// 이번 일에서 빼 둔 양식을 다시 함께 본다.
function useForm(key) {
  if (!skipped().includes(key)) return
  const next = skipped().filter(k => k !== key)
  if (work()) quiet(call('skipForms', {id: work().id, skip: next}).then(async () => { works = await call('list'); drawShelf() })); else { skipNew = next; saveDrafts(); drawShelf() }
}
$('shelfpick').onclick = ({detail}) => { $('shelfmenu').hidden = !$('shelfmenu').hidden; quiet(drawShelf(true).then(() => { if (!detail) $('shelfmenu').querySelector('input')?.focus() })) } // detail: 마우스로 누른 횟수. 키보드로 열면 첫 칸에 선다
$('shelfmenu').addEventListener('focusout', ({relatedTarget: to}) => { if (to && to !== $('shelfpick') && !$('shelfmenu').contains(to)) { $('shelfmenu').hidden = true; drawShelf() } }) // 칸을 지나가면 닫는다
document.addEventListener('pointerdown', event => {
  if (!$('shelfmenu').hidden && !event.target.closest('.start')) { $('shelfmenu').hidden = true; drawShelf() }
  if (!$('rosterpick').hidden && !event.target.closest('#rosterpick, #fillroster')) $('rosterpick').hidden = true
})
quiet(drawShelf(true))
// 보호를 끈 일에서 AI가 바로 일할 폴더(folders.mjs)
const folders = folding({$, el, call, quiet, notice, opened, now: work, folders: () => foldersNew, setFolders: next => { foldersNew = next; saveDrafts() }, bare: () => place === 'bare', hidden: () => Boolean(joining) || current === MAIN && work()?.protect !== false, busy: () => work()?.state === 'working' || sending(),
  reload: () => reload().then(() => draw()), permission: () => work() ? work().permission || '' : permitNew, count: n => puts.draw(n)})
// 프로젝트마다 고른 사본 폴더
let places = {}
quiet(call('places').then(now => { places = now || {}; draw() }))
$('copyto').onclick = () => {
  const id = current, name = doc, project = work()?.project, had = places[project]
  const pick = () => quiet(call('pickPlace', {project}).then(async now => {
    places = now || {}; draw()
    if (places[project] && places[project] !== had) { if (await call('copyNow', {id, name})) notice('이 문서를 폴더에 넣었습니다. 지금부터 여기에도 저장합니다.'); else notice('이 문서는 함께 저장하지 않았습니다. 다른 문서는 고칠 때마다 이 폴더에도 저장합니다.', true) }
  }))
  if ($('copyto').dataset.missing) return quiet(call('copyNow', {id, name}).then(put => put ? notice('이 문서도 폴더에 저장했습니다.')
    : notice(`"${name}" 문서를 함께 저장하지 못했습니다. 폴더(${had})가 그대로 있는지 확인해 주세요.${/\.xlsx$/i.test(name) ? ' 세특과 채점표 초안은 함께 저장하지 않습니다.' : ''}`, 'here', pick, '다른 폴더 고르기')))
  if (project) pick()
}
// 진행 방식(way.mjs). 고치기 전에 묻기는 설정의 것과 같은 값을 쓴다.
const way = ways({plan: () => planNew ?? planOf(work()), setPlan: on => { planNew = on; hint() },
  setConfirm: confirm => call('setPrefs', {confirm}).then(now => { const box = document.querySelector('[data-pref=confirm]'); if (box) box.checked = now.confirm === true; return now.confirm })})
document.querySelector('[data-pref=confirm]')?.addEventListener('change', event => way.draw(event.target.checked))
quiet(call('prefs').then(now => way.draw(now.confirm)))
const puts = putting() // 좁을 때 묶는 넣기 메뉴(put.mjs)
// PC 명령 허락 방식(permit.mjs). 보호를 끈 일에만 보인다. 새 일에서 고른 것은 보낼 때 함께 넘긴다.
const permits = permission({at: () => { const w = work(); return w ? w.protect === false && !w.timed ? w.permission || '' : null : place === 'bare' ? permitNew : null },
  set: async way => { const id = work()?.id; if (id) await call('setPermission', {id, way}); else permitNew = way }})
$('versus').onclick = () => {
  if (!pair) return
  versus = !versus; $('versus').setAttribute('aria-pressed', versus)
  if (!versus) return single()
  if (card.on) { card.on = false; drawSummary(work()) }
  if (side) { wanted = ''; side = ''; drawSide(work()) }
  beside(pair)
}
// 한글, 엑셀, 발표 자료가 아닌 파일은 짚어 고치지 않고 미리보기(peek.mjs)로만 보인다.
let peeked = null
function dropMedia() { peeked?.drop(); peeked = null; $('media').hidden = true }
// 넣은 자료. 결과 문서와 섞이지 않게 따로 띄우고, 고치거나 되돌리는 단추를 두지 않는다.
let giving = 0, given = null
async function showGiven(name, reading) {
  const box = $('given'), turn = ++giving, seat = box.lastElementChild; let seen
  box.querySelector('span').textContent = name; seat.replaceChildren(el('p', '자료를 여는 중입니다.')); if (!box.open) box.showModal()
  try { seen = await reading } catch (error) { seen = {kind: 'none', why: error.message} }
  if (turn === giving && box.open) given = showPeek(seat, seen, {name, more: ask => agent.do('peekMore', ask), key: event => { hotkey(event); if (event.key === 'Escape') box.close() }, changed: () => { if (box.contains($('seek')) && !$('seek').hidden) lookFor() }})
}
$('given').querySelector('button').onclick = () => $('given').close()
$('given').onclose = () => { giving++; if ($('given').contains($('seek'))) seekBar(false); given = null; showPeek($('given').lastElementChild, {kind: 'none'}).drop() }
async function load(id, name, n) {
  const turn = ++loading; rostered = ''; dropMedia(); $('size').hidden = isTool(work().documents.find(d => d.name === name))
  closeTool()
  single(); $('versus').hidden = true; went = null
  if (opened_ !== id + '/' + name) versus = false // 다른 문서를 열면 다시 한 판으로 본다
  if (work()?.documents.find(d => d.name === name)?.pending?.n === n) { versus = true; if (side) { wanted = ''; side = ''; drawSide(work()) } } // 적용을 기다리는 판은 앞 판과 나란히 편다
  const paper = $('page').dataset.at && opened_ === id + '/' + name && $('page').contentDocument, was = paper && {sheet: paper.querySelector('.paper:not([hidden])')?.dataset.page, top: paper.scrollingElement.scrollTop} // 같은 문서의 다른 판을 펴면 보던 자리를 잇는다
  opened_ = id + '/' + name; pair = null
  $('page').hidden = $('changes').hidden = true; $('empty').hidden = false; $('empty').textContent = '문서를 여는 중입니다.'; delete $('page').dataset.at
  if (!$('seek').hidden) lookFor() // 앞 문서에서 찾은 것은 센 데서 뺀다
  if (setuk && !(setuk.rubric && setuk.id === id && setuk.name === name)) { setuk = null; drawSummary(work()) }
  let seen
  try { seen = await agent.do('view', {id, name, version: n}) } catch (error) { if (turn === loading) { if (setuk) { setuk = null; drawSummary(work()) } shown = ''; $('size').hidden = true; $('empty').textContent = error.message.startsWith('문서를 처리하지 못했습니다.') ? `이 문서를 열지 못했습니다. 파일이 망가졌을 수 있습니다. ${$('versions').hidden ? '' : '이전 버전을 고르거나 '}다시 만들어 달라고 말씀해 주세요.` : error.message } return }
  if (turn !== loading) return
  const drafted = seen.setuk || seen.grade
  if (drafted || setuk) { setuk = drafted ? {...drafted, id, name, n, fresh: work()?.documents.find(d => d.name === name)?.versions.at(-1).n === n} : null; drawSummary(work()) }
  if (seen.tool) return openTool({id, name, version: seen.version}, seen.tool.about ? `${name.replace(/\.html$/i, '')} · ${seen.tool.about}` : name.replace(/\.html$/i, ''))
  if (seen.peek) {
    $('media').hidden = false; $('empty').hidden = true; $('size').hidden = ['media', 'none'].includes(seen.peek.kind)
    peeked = showPeek($('media'), seen.peek, {name, more: ask => agent.do('peekMore', ask), ...(!$('open').hidden && {open: () => $('open').click()}), hint: $('where').hidden ? '' : ' "폴더에서 보기"를 눌러 알맞은 프로그램으로 열어 주세요.', grown, grow, key: event => { hotkey(event); escape(event) }, changed: () => { if (!$('seek').hidden) lookFor() }})
    return
  }
  if (fillable(name, seen.spots)) { rostered = [id, name, n].join('/'); drawFill() }
  const frame = $('page')
  frame.onload = () => {
    if (turn !== loading) return
    $('empty').hidden = true
    const inside = dress(frame, true)
    for (const change of seen.changes || []) if (change.spot) mark(change.spot, 'changed', frame, cameLines(change))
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
      if (tab) return flipBoth(frame, tab)
      // 복사하려고 글자를 끌어 고른 직후에는 자리를 짚어 초점을 옮기지 않는다. 골라 둔 글자 위를 그냥 한 번 누르면(고른 것은 그 뒤에 풀린다) 자리를 짚는다.
      const still = event.detail === 1 && pressed && Math.hypot(event.clientX - pressed[0], event.clientY - pressed[1]) < 4
      if (!still && inside.getSelection()?.toString()) return
      const key = spotAt(event)
      if (!key) return // 빈 곳을 눌러도 짚은 자리는 남는다. 다시 누르거나 ×로 지운다
      if (work()?.documents.find(d => d.name === name)?.pending?.n === n) return notice('적용 전인 버전입니다. 먼저 적용하거나 버려 주세요.')
      if (work()?.documents.find(d => d.name === name)?.versions.at(-1).n !== n) return notice('이전 버전입니다. 고치려면 최신 버전을 고르거나 이 버전으로 되돌려 주세요.')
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
      if (change?.getAttribute('aria-expanded') === 'false') change.click(); else $('spot').querySelector('.spot-edit textarea')?.focus()
    })
    const first = inside.querySelector('.changed'), page = first?.closest('[data-page]')
    if (page?.hidden) flip(frame, page.dataset.page)
    if (first) first.scrollIntoView({block: 'center'})
    else if (was) { if (inside.querySelector(`[data-page="${was.sheet}"]`)?.hidden) flip(frame, was.sheet); inside.scrollingElement.scrollTop = was.top }
    frame.dataset.at = [id, name, n].join('/'); land(); goal = null; showPicks(); drawSpotActs()
  }
  frame.srcdoc = seen.html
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
      const place = c.spot && mark(c.spot, 'changed', $('page'), cameLines(c))[0], was = c.was === undefined ? c.spot : c.was, old = !$('before').hidden && was && mark(was, 'gone', $('before'), goneLines(c))[0]
      lead = null; went = c // 두 쪽을 저마다 제자리로 데려간다
      if (place) reveal(place); else if (c.spot) notice('미리보기에 보이지 않는 곳입니다. 문서를 열어 확인해 주세요.')
      if (old) reveal(old)
    }})
    const what = el('span'); const [was, came] = around(c.before, c.after); what.append(el('del', was || (c.was === null ? '(새로 넣음)' : '(빈칸)')), ' → ', el('ins', came || '(지움)'))
    item.append(el('b', k + 1), what)
    if (!newest) return item
    // 최신 판에서는 바뀐 곳마다 그대로 둘지 앞 판의 글로 되돌릴지 정한다. 문단을 넣거나 지운 곳과 수식 칸은 따로 되돌리지 못한다.
    const mark_ = [id, name, seen.prior, c.spot, c.line, c.before, c.after].join('/'), gone = c.was === undefined ? c.spot : c.was, sheet = /\.xlsx$/i.test(name), formula = sheet && c.revertable === false, can = Boolean(c.spot && gone && c.revertable !== false) // =로 시작하는 보통 글도 있어 수식인지는 엔진이 준 값만 믿는다
    const row = el('div', '', {className: 'change'}), acts = el('div', '', {className: 'acts'})
    const keep = el('button', stays.has(mark_) ? '유지함' : '유지', {type: 'button', disabled: stays.has(mark_), onclick: () => { stays.add(mark_); keep.textContent = '유지함'; keep.disabled = true; row.classList.add('kept') }})
    const back = can ? el('button', '되돌리기', {type: 'button', title: '이 곳만 이전 버전의 글로 되돌린 새 버전을 만듭니다', onclick: () => { back.disabled = true; quiet(call('undo', {id, name, version: seen.version, index: k}).then(() => { if (current === id && doc === name) { version = null; shown = '' } draw() }, error => { back.disabled = false; notice(error.message, true) })) }}) : el('span', formula ? '수식 칸' : '따로 되돌릴 수 없음', {className: 'fixed', title: '문단이나 표의 줄, 열을 넣거나 지운 곳과 수식 칸은 따로 되돌릴 수 없습니다. 말로 시키거나 버전 전체를 되돌려 주세요.'})
    keep.setAttribute('aria-label', `${k + 1}번 바뀐 곳 유지`); if (can) back.setAttribute('aria-label', `${k + 1}번 바뀐 곳 되돌리기`)
    row.classList.toggle('kept', stays.has(mark_)); acts.append(keep, back); row.append(item, acts)
    return row
  }
  const count = el('p'), more = el('button', '', {type: 'button', className: 'more', onclick: () => { const from = spread.n; spread.n += STEP; const rows = changes.slice(from, spread.n).map((c, k) => changeRow(c, from + k)); more.before(...rows); tally(); (rows[0].matches('button') ? rows[0] : rows[0].querySelector('button')).focus() }})
  const tally = () => { const rest = changes.length - spread.n; count.textContent = rest > 0 ? `앞의 ${spread.n}군데를 보입니다.` : '모두 폈습니다.'; more.hidden = rest <= 0; more.textContent = `더 보기 (+${Math.min(rest, STEP)}건)` }
  tally()
  $('changes').replaceChildren(el('summary', compared ? `이 문서에서 바뀐 곳 ${changes.length}군데` : '이전 버전과 비교하지 못했습니다'), ...(compared ? [] : [el('p', '바뀐 곳이 없다는 뜻이 아닙니다. 문서를 직접 확인해 주세요.')]), ...(changes.length > STEP ? [count] : []), ...changes.slice(0, spread.n).map(changeRow), ...(changes.length > STEP ? [more] : []))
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
const picksIn = d => calledIn(d.text || '', d.called || [])
// 이 말과 가릴 말을 나누는 같은 프로젝트와 @로 고른 보호 일들. 들고 나거나 가릴 말이 바뀌거나 한 일이 끝나면 다시 살핀다.
// 일하는 동안에는 날짜(updated)가 걸음마다 바뀌므로 넣지 않는다. 넣으면 살피기가 되풀이되고 보내던 말이 그때마다 멈춘다.
function projectPeers(w, d) {
  const name = w ? w.projectChosen && w.project : d.project, lent = [...(w?.borrowed || []), ...picksIn(d).map(c => c.work)]
  return name || lent.length ? works.filter(o => o !== w && o.protect && (name && o.project === name || lent.includes(o.id))).map(o => JSON.stringify([o.id, o.hide, o.state !== 'working' && o.updated])).sort() : []
}
function prepare() {
  if (!restored || switching) return
  for (const seat of new Set([place, ...drafts.keys(), ...checks.keys(), ...sends.keys()])) {
    const send = sends.get(seat)
    if (send && (!send.waiting || send.coming) || later.has(seat)) continue
    const d = send?.draft || writing(seat), w = seat && works.find(w => w.id === seat)
    if (seat && seat !== 'bare' && !w) { discard(seat); sends.delete(seat); continue }
    const docs = w && w.state !== 'working' && w.documents.map(doc => { const {n, hash, reviewed} = doc.versions.at(-1); return [doc.name, n, hash, reviewed] })
    if (seat === 'bare' || w?.protect === false || (!d.files.length && !docs?.length)) {
      if (send && checks.has(seat)) return changed(seat, send)
      discard(seat)
      if (send) deliver(seat, send)
      continue
    }
    const ask = {id: seat, files: d.files, hide: d.hide || [], free: d.free || [], ignored: d.ignored || [], called: picksIn(d), materials: true, at: '자료/' + (seat || '새 일'), project: seat ? '' : d.project || '', agent: seat ? '' : d.agent || ''} // 있는 일의 프로젝트는 엔진이 id로 안다
    const key = JSON.stringify([ask.files, ask.hide, ask.free, w ? w.project : ask.project, projectPeers(w, d), w?.hide, w?.free, w?.ignored, docs, roster, ask.agent && agents.find(a => a.seat === ask.agent)?.ai || workerOf(w), w?.state === 'working'])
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
// 새 일의 자료 확인에 적은 가릴 말이 자료에 없으면, 잘못 적고도 가려진 줄 알지 않게 알린다. 하던 일에서는 앞서 가린 말을 여기서 다 알 수 없어 알리지 않는다.
const ABSENT = '넣은 자료에서 찾지 못한 말입니다', wrote = new Map() // wrote: 자리마다 적어 두고 아직 살피지 않은 말
function absent(seat, out) {
  const bare = text => (text || '').replace(/\s/g, ''), texts = [writing(seat).text, ...out.files.map(f => `${f.name}\n${f.text}`)]
  const list = (wrote.get(seat) || []).filter(word => writing(seat).hide?.includes(word) && !texts.some(text => bare(text).includes(bare(word)) || out.pairs.some(p => bare(p.real).includes(bare(word)) && text.includes(p.fake))))
  wrote.delete(seat)
  if (list.length && seat === place) notice(`${ABSENT}: “${list.join('”, “')}”. 적은 글자가 맞는지 봐 주세요.`, true)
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
    absent(seat, out)
    // 열어 보고서야 가리지 못하는 것으로 드러난 파일. 기다리던 말은 "가리지 못함"을 보기 전에 나가지 않게 한 번 돌려놓는다
    for (const file of ask.files) if (plainFiles.get(file) === '형식' && !out.raw?.some(r => r.file === file)) plainFiles.delete(file)
    const late = (out.raw || []).filter(({file}) => !plainFiles.has(file)), send = sends.get(seat)
    if (!late.length) return
    careful(late, seat); job.done = true
    if (send) restore(seat, send, new Error(unveiled(late)))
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
  const text = laid && laid.say === d.text && !laid.list.some(f => left.includes(f)) ? laid.was : d.text // 자료와 함께 적어 둔 말은 자료가 다 빠지면 거두고, 그 앞에 쓰던 글은 남긴다
  if (seat === place) { files = left; if (text !== d.text) $('input').value = text } else drafts.set(seat, {...d, text, files: left})
  refuse(why)
}
// 넣자마자 뺀 파일의 까닭이 아직 보이면, 살피다가 뺀 파일의 까닭을 그 아래에 잇는다.
let refusal = ''
const refusing = () => !$('notice').hidden && refusal && $('notice').firstChild?.textContent === refusal
function refuse(why) { notice(refusal = refusing() ? `${refusal}\n${why}` : why, true) }
const questions = (out, ignored, hide = []) => (out.questions || []).filter(q => !ignored.includes(q.key || q.word) && (q.split || !hide.includes(q.word))) // key: 줄이 갈린 말은 앞뒤 글까지 같아야 같은 물음이다
// 파일에서 실제로 가린 것을 종류별로 센다. 성을 뗀 표시([학생이름1])는 같은 사람이고, 문서에 원래 적힌 [택1]은 세지 않는다.
const KIND = {전화: '연락처', 전자우편: '이메일', 학번자리: '번호', 생년: '생년월일'}
// bared: 그림째 가는 사진. 읽은 글자에서 찾은 것이 그림에서는 가려지지 않는다
function hidden(out, files, bared = false) {
  const kinds = new Map([['이름', new Set()]])
  for (const mark of files.map(file => `${file.name}\n${file.text || ''}`).join('\n').match(/\[[가-힣]+\d+\]/g) || []) {
    if (!out.marks?.includes(mark)) continue
    const [, kind, n] = mark.match(/^\[(.+?)(\d+)\]$/), who = kind.replace(/(.)이름$/, '$1'), name = ['학생', '교사', '보호자', '이름'].includes(who) ? '이름' : KIND[kind] || kind
    kinds.set(name, (kinds.get(name) || new Set()).add(who + n))
  }
  const list = [...kinds].map(([name, set]) => [name, name === '이름' ? Math.max(set.size, ...files.map(file => file.people || 0)) : set.size]).filter(([, n]) => n)
  if (bared && list.length) return `사진 속 ${list.map(([name, n]) => `${name} ${n}개`).join(', ')}는 가려지지 않음`
  return (!list.length ? '가린 것 없음' : list.length === 1 ? `${list[0][0]} ${list[0][1]}개 가림` : list.map(([name, n]) => `${name} ${n}`).join(' · ') + ' 가림') + (files.some(file => file.unread) ? ' · 그림이나 개체는 살피지 못함' : '')
}
// 지금 보는 일의 자료 확인을 연다. soon: 다시 살피는 중이어도 열어 두고 끝나면 채운다. file: 먼저 보일 자료의 차례
function openCheck(soon = false, file = 0) {
  const job = checks.get(place)
  if (!job?.out && !(soon && job?.ready && !job.done) || panels.has(place)) return
  foldModel(); if (board || paged) { board = false; paged = null; draw() } // 오늘 화면과 내 페이지에서는 자료 확인이 가려진다
  review(job.ask, {seat: place, hide: hides, free: frees, ignored})
  if (file) panels.get(place)?.box.querySelectorAll('.seen h3')[file]?.scrollIntoView()
}
$('asking').onclick = () => openCheck()
let tip, prompted = stored('rosterTip', false)
// 사진은 그림째 보낼지 읽은 글자만 보낼지 파일 옆에서 바꾼다
function how(file) {
  const name = file.split(/[\\/]/).pop(), only = letters.includes(file), say = only ? '글자만 보냄' : '그림째 보냄'
  return el('button', say, {type: 'button', className: only ? 'how' : 'how raw', ariaLabel: `${name} ${say}`, disabled: sending(), title: only ? '사진에서 읽은 글자만 이름을 가려 보냅니다. 누르면 그림째 보냅니다.' : 'AI가 사진을 눈으로 봅니다. 사진 속 이름과 얼굴은 가려지지 않습니다. 누르면 읽은 글자만 보냅니다.',
    onclick: () => { letters = only ? letters.filter(f => f !== file) : [...letters, file]; hint(); drawFiles(); [...$('files').querySelectorAll('.how')].find(b => b.ariaLabel.startsWith(name + ' '))?.focus() }})
}
function drawFiles() {
  const send = sends.get(place), seat = place, job = checks.get(seat), out = job?.out, asking = !send && out ? questions(out, ignored, hides) : []
  const within = n => asking.filter(q => out.files.length === 1 || out.files[n].text?.includes(q.word)).length // 물음은 그 말이 든 파일에만 센다
  $('asking').hidden = !asking.length || out.files.some((_, n) => within(n) === asking.length) // 한 파일에 다 들어 있으면 그 파일 이름 옆에 같은 수가 보인다
  tell($('asking'), `확인할 이름 ${asking.length}개 · 보기`) // 알리기만 하고 보내기는 막지 않는다
  $('awaiting').hidden = !send?.waiting
  if (send?.waiting) $('awaiting').replaceChildren(el('small', toCheck(seat)), el('span', send.draft.text), el('button', '거두기', {type: 'button', onclick: () => restore(seat, send)}))
  const rows = [], given = send ? [] : [...files], folders = new Map(), plain = file => guarded(seat) && !letters.includes(file) && (plainFiles.has(file) || out?.raw?.some(r => r.file === file))
  const asks = list => asking.filter(q => out.files.length === 1 || list.some(f => f.text?.includes(q.word))).length // 물음은 그 말이 든 파일에만 센다. 모두 몇 개인지는 보내기 옆에서 한 번 알린다.
  const state = (list, name, bared = false) => {
    const n = out && asks(list), label = job.error ? '살피지 못함 · 다시 살피기' : !out ? '살피는 중' : `${hidden(out, list, bared)} · ${n ? `확인할 말 ${n}개` : '확인'}`
    return el('button', label, {type: 'button', disabled: !out && !job.error, title: job.error?.message || name, onclick: () => {
      if (job.error) { notice(job.error.message, true); discard(seat); draw() }
      else openCheck(false, n ? 0 : out.files.indexOf(list[0])) // 확인할 말은 맨 위에 모여 있다
    }})
  }
  const drop = (name, gone) => el('button', '×', {type: 'button', title: name + ' 빼기', ariaLabel: name + ' 빼기', disabled: sending(), onclick: () => { files = files.filter(f => !gone.includes(f)); letters = letters.filter(f => !gone.includes(f)); draw(); $('input').focus() }})
  if (!send && out) given.push(...out.files.slice(files.length).map(f => f.name))
  if (!send && !given.length && job && (!job.done || job.error)) given.push('결과 문서')
  given.forEach((file, n) => {
    // 폴더째 넣은 것은 한 줄로 접고, 누르면 안의 파일을 하나씩 뺄 수 있게 편다.
    const from = !send && n < files.length && folderOf.get(file), key = seat + '/' + from, open = from && unfolded.has(key)
    if (from && !folders.has(from)) {
      const all = files.filter(f => folderOf.get(f) === from), label = /\.zip$/i.test(from) ? from : from + ' 폴더', row = el('span', '', {className: 'folder'}), bare = all.filter(plain), seen = out && files.flatMap((f, k) => folderOf.get(f) === from && !plain(f) ? [out.files[k]] : [])
      row.append(el('button', `${label} · ${all.length}개`, {type: 'button', className: 'name', ariaExpanded: String(open), title: open ? '파일 목록 접기' : '파일 목록 펴기', onclick: () => { if (!unfolded.delete(key)) unfolded.add(key); drawFiles(); $('files').querySelectorAll('.folder > .name')[[...folders.keys()].indexOf(from)]?.focus() }}))
      if (job && (!seen || seen.length)) row.append(state(seen, label))
      if (bare.length) row.append(el('em', `가리지 못함 ${bare.length}개`, {title: bare.map(f => f.split(/[\\/]/).pop()).join(', ')}))
      row.append(drop(label, all)); folders.set(from, row); rows.push(row)
    }
    if (from && !open) return
    const name = file.split(/[\\/]/).pop(), item = el('span', n < files.length ? '' : name)
    if (n < files.length) item.append(el('button', name, {type: 'button', className: 'name', title: '넣은 자료 보기', onclick: () => showGiven(name, agent.do('viewPicked', {file}))}))
    if (job && !out?.files[n].raw) item.append(state(out && [out.files[n]], name, n < files.length && PHOTO.test(name) && plain(file)))
    if (n < files.length && guarded(seat) && PHOTO.test(name)) item.append(how(file))
    else if (n < files.length && plain(file)) item.append(el('em', '가리지 못함', {title: '이 파일은 이름과 개인정보를 다 가리지 못하고 AI에게 갑니다.'}))
    if (n < files.length) item.append(drop(name, [file]))
    if (from) folders.get(from).append(item); else rows.push(item)
  })
  if (!send && guarded(seat)) for (const file of earlier()) { // 앞말에 넣어 함께 가는 사진
    const item = el('span', file, {title: '앞서 넣은 사진입니다.'}); item.append(how(file))
    if (carry.includes(file)) item.append(el('button', '×', {type: 'button', title: file + ' 빼기', ariaLabel: file + ' 빼기', disabled: sending(), onclick: () => { carry = carry.filter(f => f !== file); letters = letters.filter(f => f !== file); hint(); drawFiles(); $('input').focus() }}))
    rows.push(item)
  }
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
function review(ask, {keep = false, scheduled = false, bound = false, hide = [], free = [], ignored = [], seat} = {}) {
  const own = !keep && !scheduled, at = ask.at || '', box = $('check').cloneNode(true), LINES = 200
  let closed = false; box.removeAttribute('id')
  let unsure = new Set(), freeable = new Set(); const tally = {seen: new Set()} // freeable: 여기서 풀 수 있는 가명. unsure: 이름인지 애매한 말의 가명. 글에서 노랗게 보인다. tally: 베타 기록에 셀 애매한 말의 수
  const typed = mark => ask.text?.includes(mark) // 교사가 직접 적은 [학번20315] 꼴은 가린 것이 아니다
  const marked = (text, own) => { const pre = el('pre'); let at = 0; for (const m of text.matchAll(/\[[가-힣]+\d+\]/g)) { if (own && typed(m[0])) continue; pre.append(text.slice(at, m.index), el('mark', m[0], {className: [unsure.has(m[0]) && 'unsure', freeable.has(m[0]) && 'loose'].filter(Boolean).join(' ')})); at = m.index + m[0].length } pre.append(text.slice(at)); return pre }
  // 긴 자료는 앞부분만 펴 두고, 누르면 모두 보인다.
  const shown = text => {
    const lines = text.split('\n')
    if (lines.length <= LINES) return [marked(text)]
    const part = marked(lines.slice(0, LINES).join('\n')), all = el('button', `앞 ${LINES}줄만 보입니다. 모두 ${lines.length.toLocaleString()}줄 보기`, {type: 'button', onclick: () => { part.replaceWith(marked(text)); all.remove() }})
    return [part, all]
  }
  return new Promise(resolve => {
    let seal = null, last = null // last: 방금 풀기 전에 바꾸던 말들
    const added = new Set() // 이 창에서 직접 적어 더한 말. 풀면 적기 전으로 돌아갈 뿐이고, 다른 까닭으로 가려지던 말이면 계속 가려진다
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
    const asked = new Map(); let found = new Set(), splits = [], doubted = new Set()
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
          row.append(line, ...(open.includes(word) ? [button('가리기', () => addWord(word)), button('이름 아님', () => { ignored.push(word); const also = doubted.has(word); /* 아래 노란 상자에도 있는 말이면 거기서도 푼다 */ if (also) free.push(word); if (!also && (later.has(seat) || !checks.get(seat)?.out)) { saveDrafts(); drawFiles(); drawQuestions() } else look() })] : [el('em', hide.includes(word) ? '가리기로 함' : '이름 아님으로 둠')]))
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
      if (loose.length) notice(`"${last.word}"도 그대로 두기로 해서 ${loose.slice(0, 5).map(real => `"${real}"`).join(', ')}${loose.length > 5 ? ` 외 ${loose.length - 5}개` : ''}도 가리지 않게 됐습니다. 가려야 하면 아래에 적어 주세요.`)
      last = null
      // 나가는 글에 든 표시를 종류별로 센다. 문서에 원래 적힌 [택1]은 세지 않는다. 이번에 새로 찾은 것만이 아니라 전에 알던 이름도 바뀌어 나간다. 성을 뗀 표시([학생이름1])는 같은 사람이라 세지 않는다
      const kinds = {}
      for (const fake of [...new Set([...(out.text.match(/\[[가-힣]+\d+\]/g) || []).filter(mark => !typed(mark)), ...(out.files.map(f => f.text).join('\n').match(/\[[가-힣]+\d+\]/g) || [])])].filter(mark => out.marks.includes(mark))) { const kind = fake.slice(1).replace(/\d+\]$/, ''); if (!kind.endsWith('이름') || kind === '이름') kinds[kind] = (kinds[kind] || 0) + 1 }
      const counted = Object.entries(kinds).map(([kind, n]) => `${KIND[kind] || kind} ${n}개`).join(', '), total = Object.values(kinds).reduce((a, b) => a + b, 0)
      const release = real => { if (added.delete(real)) hide.splice(hide.indexOf(real), 1); else { free.push(real); last = {word: real, reals: out.pairs.map(q => q.real)} } box.querySelector('.find').value = ''; look() }
      freeable = new Set(keep ? [] : out.pairs.map(p => p.fake)); box.querySelector('.hide').hidden = true
      unsure = new Set(out.pairs.filter(p => p.unsure).map(p => p.fake)); for (const p of out.pairs) if (p.unsure) tally.seen.add(p.real)
      box.querySelector('.to').textContent = (keep ? `${keep}에 넣어 둡니다. 원래 글은 이 PC에만 두고 앞으로 맡기는 일마다 아래처럼 이름과 연락처를 가린 사본을 그 일의 AI가 봅니다. 개인정보 보호를 끈 일에는 원래 글을 그대로 보냅니다. [학생1] 같은 표시는 일마다 달라질 수 있습니다.` : scheduled ? `예약한 시간에 ${out.ai}에 보냅니다. 그때는 다시 확인하지 않습니다.${bound ? ' 붙인 자료는 그때 들어 있는 파일의 이름과 연락처를 찾아 가려서 보냅니다. 자동으로 찾는 것이라 놓칠 수 있고, 사진이나 읽지 못하는 형식은 가리지 못한 채 보내고 답에서 알립니다.' : ''}` : `받는 곳: ${out.ai}. 아래처럼 보냅니다.`) + (out.sensitive ? ' 상담, 학교폭력, 건강처럼 민감한 내용이 있습니다.' : '')
      const going = scheduled ? '하신 말' : '자료 ' + out.files.length + '개'
      doubted = new Set(out.pairs.filter(p => p.unsure).map(p => p.real))
      if (own) { const words = out.questions || []; for (const q of words) if (!q.split) asked.set(q.word, q); found = new Set(words.filter(q => !q.split).map(q => q.word)); splits = words.filter(q => q.split); drawQuestions() }
      box.querySelector('.count').textContent = (counted ? `${going}에서 ${total}개를 가려 ${keep ? '넣어 둡니다' : '보냅니다'}: ${counted}.` : `${going}에서 가린 것이 없습니다. 이름이나 연락처가 그대로 보이면 아래에 적어 주세요.`) + (unsure.size ? ` 이름인지 확실하지 않은 ${unsure.size}개는 노랗게 표시했습니다.` : '')
      if (own && out.remaining?.length) box.querySelector('.count').append(' “' + out.remaining.join('”, “') + '”을 가리지 못한 곳이 있습니다. 자료를 확인해 주세요.', ...leftovers(out).flatMap(line => [el('br'), el('small', line)]))
      // 애매한 것은 접지 않고 먼저 보인다. 이름이 아니면 여기서 바로 풀 수 있다
      box.querySelector('.unsure').replaceChildren(...out.pairs.filter(p => p.unsure).map(p => { const item = el('li'); item.append(`${p.real} → `, el('mark', p.fake, {className: 'unsure'}), ...(keep ? [] : [el('button', '이름 아님, 그대로 두기', {type: 'button', onclick: () => { release(p.real) }})])); return item }))
      box.querySelector('.unsure').hidden = !unsure.size
      box.querySelector('.seen').replaceChildren(...(scheduled ? [el('h3', '하신 말'), marked(out.text, true)] : []), ...out.files.flatMap(f => [el('h3', `자료: ${f.name.replace(/(\.\w+)\.md$/, '$1')}${out.scanned.some(name => f.name.startsWith(name)) ? ' (그림에서 읽은 글이라 이름을 틀리게 읽어 놓쳤을 수 있습니다)' : ''}${f.raw ? ' (가리지 못함. 원본 그대로 갑니다)' : f.unread ? ' (그림이나 끼워 넣은 개체는 살피지 못했습니다)' : ''}`), ...shown(f.text)]))
      // 가려진 표시를 누르면 아래에 그 말을 풀 단추를 띄운다. 앞서 가려 보낸 표시는 여기서 풀 수 없어 눌리지 않는다
      box.querySelector('.seen').onclick = event => {
        if (!getSelection().isCollapsed) return // 끌어서 고른 말은 '이 말 가리기'가 받는다
        const mark = event.target.closest('mark.loose'), pair = mark && out.pairs.find(p => p.fake === mark.textContent), button = box.querySelector('.hide')
        button.hidden = !pair
        if (pair) { button.textContent = `“${pair.real}” 가리지 않기`; button.onclick = () => { button.hidden = true; release(pair.real) } }
      }
      // 잘못 바꾸기 쉬운 것은 이름이라 이름을 앞에 둔다
      const digits = p => /\d/.test(p.real) ? 1 : 0
      box.querySelector('table').replaceChildren(...[...out.pairs].sort((a, b) => digits(a) - digits(b)).map(p => { const row = el('tr'), cell = el('td'); if (!keep) cell.append(el('button', '가리지 않기', {type: 'button', onclick: () => { release(p.real) }})); row.append(el('td', p.real), el('td', p.sent || p.fake), cell); return row }))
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
      if (!hide.includes(word)) added.add(word)
      hideWord(word, hide, free)
      if (!own) return look()
      box.setAttribute('aria-busy', 'true'); box.querySelector('.count').textContent = `“${word}”도 가려 다시 살피는 중입니다. 이어서 고르셔도 됩니다.`
      drawQuestions(); recheck(seat); saveDrafts(); underline(); drawFiles()
      if (!left().length) { flush(seat); look() }
    }
    box.querySelector('form').onsubmit = event => { event.preventDefault(); const input = box.querySelector('form input'), word = input.value.trim(); if (!word) return box.querySelector('.go').focus(); if (word.length < 2) return notice('두 글자 이상으로 적어 주세요.'); input.value = ''; if (saidNow(ABSENT)) hush(); if (own && !works.some(w => w.id === seat)) wrote.set(seat, [...wrote.get(seat) || [], word]); addWord(word) }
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
        button.textContent = '이 말 가리기'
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
    notReply(seat)
    drafts.set(seat, together(send.draft, writing(seat)))
    if (seat === place) { take(seat); permitNew = send.permission }
  }
  const away = error && (seat !== place || board || paged || document.querySelector('.room[open]')), w = works.find(w => w.id === seat)
  if (away) missed.add(seat)
  draw()
  if (check && !away) openCheck(true) // 알림이 그 창 안에 보이도록 먼저 연다
  if (away) notice(`${seat === MAIN ? '메인 대화' : w ? `${w.title} 일` : '새 일'}의 말을 보내지 못했습니다. ${error.message}`, true, () => { $('sent').close(); leave(); choose(w ? seat : null, {bare: seat === 'bare'}); $('input').focus(); if (check) openCheck(true) })
  else if (error) notice(error.message, true)
}
function submit(seat, given, choice = false, after = false, refuse = '', coming = null) { // refuse: 이 말과 함께 거절할 허락 물음, coming: 아직 넣고 있는 자료(adding). 다 들어온 뒤에 살핀다
  const d = {...given, called: picksIn(given)}
  const send = {after, refuse, coming, draft: d, choice, guarded: guarded(seat), turn: fresh, waiting: true, permission: permitNew}
  if (choice && checks.get(seat)?.ask.files.length || checks.get(seat)?.error) discard(seat)
  flush(seat) // 미뤄 둔 다시 살피기를 먼저 시작해, 그 결과를 기다렸다가 보낸다
  hush() // 앞서 보내지 못했다는 알림은 다시 보내면 거둔다
  missed.delete(seat)
  if (seat === place) { settle(talkBox()); follow = low = true; $('newer').hidden = true } // 내가 한 말은 따라가서 보인다
  sends.set(seat, send); permitNew = ''
  if (!choice) { board = false; paged = null; if (d.aside) drafts.set(seat, {text: d.aside, called: given.called}); d.aside = ''; take(seat) } // 고치기 전에 쓰던 글은 바로 돌려놓는다
  draw()
  const shown = new Set(d.files.filter(f => plainFiles.has(f))) // 누를 때 이 말에 이미 보인 것
  coming?.then(ok => {
    if (sends.get(seat) !== send) return // 그새 거뒀다
    send.coming = null; discard(seat) // 앞서 살피던 것에는 새 자료가 없다
    const bare = send.guarded ? send.draft.files.filter(f => plainFiles.has(f) && !shown.has(f)).map(file => ({file, what: plainFiles.get(file)})) : [] // 누른 뒤에 들어온 가리지 못하는 자료
    const why = ok && !refusing() ? lacking(seat, send.draft) || bare.length && unveiled(bare) : `${$('notice').firstChild.textContent}\n아직 보내지 않았습니다. 확인하고 다시 보내 주세요.`
    if (why) restore(seat, send, new Error(why)); else draw()
  })
}
// 넣은 자료를 보고 이 말을 지금 보내지 못하는 까닭
function lacking(seat, d) {
  const w = works.find(w => w.id === seat), picked = picksIn(d)
  if (w?.protect && w.state === 'working' && d.files.length) return '자료를 넣은 말은 지금 하는 일이 끝난 뒤에 보내 주세요. 쓰신 글과 자료는 그대로 두었습니다.' + (w.question ? ' 먼저 위 물음에 답하거나 “알아서 해 주세요”를 눌러 주세요.' : '')
  // 선택한 곳을 고치는 말은 넣은 자료의 글만 함께 보낸다. 다른 것을 골라 둔 채 보내면 AI가 보지 못한 것을 교사가 모른다.
  const blind = d.spot && picked.find(c => !d.files.includes(c.file))
  if (blind) return `선택한 곳을 고칠 때는 이번에 넣은 자료만 함께 봅니다. “@${blind.call}” 부분을 지우거나 선택을 해제하고 보내 주세요.`
  // 앱을 껐다 켜거나 자료만 빼면 이름은 글에 남는다. as는 앞의 말에서 이미 이 일에 놓인 자료다.
  const gone = picked.find(c => ['draft', 'workdoc'].includes(c.kind) && !c.as && !d.files.includes(c.file))
  if (gone) return `“@${gone.call}” 자료가 빠져 있습니다. @로 다시 고르거나 그 부분을 지우고 보내 주세요.`
}
// 멈춘 일을 잇는다. 그새 한글에서 고친 문서가 있으면 입력칸에서 보낼 때처럼 먼저 살핀다. ai: 대신 이을 AI
async function goOn(id, text, ai) {
  await quiet(agent.do('toSee', {id})) // 막 저장해 화면이 아직 모르는 판을 먼저 받아 온다
  prepare() // 그 전에 살핀 것이 남아 있으면 바뀌었다며 보내지 않는다
  if (sends.has(id) || works.find(w => w.id === id)?.state !== 'failed') return // 살피는 동안 또 눌렀거나 그 일에서 보내던 말이 있다
  const {hide = [], free = [], ignored = []} = writing(id)
  submit(id, {text, files: [], hide, free, ignored, resume: {ai}}, true)
}
async function deliver(seat, send, job) {
  if (job?.error) return restore(seat, send, job.error)
  // 가리라고 한 말이 남은 자료는 보내지 않는다. 답하지 않은 이름 물음(questions)은 막지 않는다.
  if (job?.out?.remaining?.length) return restore(seat, send, new Error(`가리라고 하신 “${job.out.remaining.join('”, “')}”을 다 가리지 못해 보내지 않았습니다. 자료 확인에서 남은 곳을 봐 주세요.`), true)
  send.waiting = false; sends.tell()
  checks.delete(seat) // 이 봉인은 이 말에 한 번만 쓴다
  const d = send.draft, id = seat === 'bare' ? null : seat
  const ask = {id, text: d.text.trim(), files: d.files, spot: d.spot, protect: send.guarded, skip: d.skip, redo: d.redo, rewind: d.rewind, plan: d.plan ?? planOf(works.find(w => w.id === id)), ...(d.carry?.length && {carry: d.carry}), called: d.called, after: send.after}
  if (!id) Object.assign(ask, {project: d.project || '', agent: d.agent || '', folders: seat === 'bare' ? d.folders || [] : []})
  if (seat === 'bare') ask.permission = send.permission
  if (send.guarded) Object.assign(ask, {hide: d.hide, free: d.free, ignored: d.ignored, letters: d.letters || []})
  if (job?.out) Object.assign(ask, {at: job.ask.at, seal: job.out.seal, materials: true, unsure: job.unsure})
  let started
  try {
    started = await (d.resume ? agent.do(d.resume.ai ? 'handoff' : 'retry', {...ask, ...d.resume}) : agent.do(id ? 'say' : 'start', ask))
  } catch (error) { return restore(seat, send, error) }
  if (send.refuse) agent.do('permit', {id, ask: send.refuse, answer: 'no', said: ask.text}).catch(() => {}) // 그새 끝난 물음이면 말만 줄에 남는다
  sends.delete(seat); saveDrafts()
  if (!id) {
    if (!works.some(w => w.id === started)) try { await reload() } catch { draw(); return } // 시작한 일은 소식(onChange)으로 먼저 온다. 지난 일이 많으면 목록을 다 받느라 새 일로 늦게 넘어간다
    if (place === seat && send.turn === fresh) return choose(started, {hold: true})
  }
  draw()
}
let lastly = false // Ctrl+Enter로 보냈다. 하는 일에 끼워 넣지 않고 끝난 뒤에 전한다
$('form').onsubmit = event => {
  event.preventDefault()
  const after = lastly; lastly = false
  if (!$('input').value.trim() || $('send').disabled) return
  const coming = adding.get(place)
  if (coming) return submit(place, draft(), false, after, '', coming) // 압축 파일은 푸는 데 1초쯤 걸린다. 누른 때의 말을 바로 꺼내 두고 자료를 기다린다
  if (answering()) return replyTo(work(), draft())
  const why = lacking(place, draft())
  if (why) return notice(why, true)
  submit(place, draft(), false, after)
}
// 입력 칸에 쓴 말로 물음에 답한다. 상자에서 고른 것도 함께 보낸다. 받지 못하면 쓴 글을 돌려놓는다.
function replyTo(w, d) {
  const {ask, picks} = replyOf(w), [called] = picksIn(d)
  // 답은 하던 차례에서 바로 가려 보내므로, 고른 일이 아는 이름을 함께 가리지 못한다.
  if (called) return notice(`물음의 답에는 @로 고른 것을 함께 보낼 수 없습니다. “@${called.call}” 부분을 지우고 보내 주세요.`)
  take(w.id); draw()
  call('reply', {id: w.id, ask, picks: [...picks].sort(), text: d.text, ...(w.protect && {hide: d.hide, free: d.free, ignored: d.ignored})}).catch(() => { drafts.set(w.id, together(d, writing(w.id))); if (place === w.id) take(w.id); draw() })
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
  const key = force ? previous?.key : JSON.stringify([place, w ? w.project : newProject, projectPeers(w, draft()), roster, w?.protect, w?.hide, w?.free, hides, frees, files, sending(), job?.done])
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
        hide: hides, free: frees, called: picksIn(draft()), at: checks.get(place)?.ask.at, project: place ? '' : newProject})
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
$('lost').querySelector('button').onclick = () => join(worker(), 'hold') // 연결만 한다. 멈춘 일은 그 일의 단추로 다시 보낸다
$('input').onkeydown = event => {
  if (picks.key(event)) return // "/"와 "@" 목록이 떠 있으면 그 글쇠는 목록이 쓴다
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); if (!event.repeat) { lastly = event.ctrlKey || event.metaKey; $('form').requestSubmit() } } // 다른 단추에서 누르고 있던 Enter로는 보내지 않는다
  // 빈 칸에서 ↑를 누르면 이 대화에서 앞에 한 말을 다시 적는다. 보내지는 않는다.
  const said = event.key === 'ArrowUp' && !$('input').value && !event.isComposing && again(work())
  if (said) { event.preventDefault(); $('input').value = said.text; called = said.called || []; hint() }
  // 흐리게 보이는 다음 말이 있을 때만 Tab을 받는다. 없으면 평소처럼 다음 단추로 간다.
  const next = event.key === 'Tab' && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey && !event.isComposing && suggested()
  if (next) { event.preventDefault(); $('input').value = next; hint() }
}
// 고르는 사이 다른 일로 옮겼으면 고를 때 보던 일의 쓰다 만 글에 넣는다. 앞서 넣다가 뺀 파일의 알림은 지운다. 보호를 끄고 다시 넣으면 그 파일도 들어간다.
const guarded = seat => seat !== 'bare' && works.find(w => w.id === seat)?.protect !== false
// 가리지 못한 채 가는 자료. 파일마다 까닭을 두어 이름 옆에 보이고, 경고 창은 자리마다 까닭 하나에 한 번만 띄운다.
const PHOTO = /\.(png|jpe?g|webp|bmp|gif|tiff?)$/i // work.cjs의 PHOTO와 같다
const unveiled = list => `${list.slice(0, 3).map(({file}) => file.split(/[\\/]/).pop()).join(', ')}${list.length > 3 ? ` 외 ${list.length - 3}개` : ''}: ${list.every(({what}) => what === '사진') ? '사진 속 이름과 얼굴은 가리지 못합니다' : '읽지 못해 가리지 못합니다'}. 아직 보내지 않았습니다. 원본 그대로 보내려면 보내기를 다시 눌러 주세요.` // quick.cjs와 같은 글
const plainFiles = new Map(), cautioned = new Set(), folderOf = new Map(), unfolded = new Set() // folderOf: 폴더나 압축 파일째 넣은 파일 → 그 이름. unfolded: 자리마다 목록을 편 폴더
function careful(raw, seat) {
  if (!(seat === place ? files : drafts.get(seat)?.files || []).length) for (const key of cautioned) if (key.startsWith(seat + '/')) cautioned.delete(key) // 넣은 파일이 모두 빠졌거나 보낸 자리에서는 새로 센다
  for (const {file, what} of raw) plainFiles.set(file, what)
  const what = [...new Set(raw.map(r => r.what))].filter(w => !cautioned.has(seat + '/' + w))
  for (const w of what) cautioned.add(seat + '/' + w)
  if (what.length) quiet(agent.do('caution', {what}))
}
const adding = new Map() // 자리마다 넣고 있는 자료. 보내기는 이것이 끝나기를 기다린다
function add(job, seat = place) {
  const got = bringIn(job, seat), all = Promise.all([adding.get(seat) ?? true, got]).then(list => list.every(Boolean)) // 넣지 못했으면 거짓
  adding.set(seat, all); all.then(() => { if (adding.get(seat) === all) adding.delete(seat) })
  return got
}
const bringIn = (job, seat) => quiet(job.then(list => list.length ? call('sift', {files: list, protect: guarded(seat)}) : {files: []}).then(({files: list, why, raw = [], folders = {}}) => { for (const file of list) plainFiles.delete(file); careful(raw, seat); for (const [file, name] of Object.entries(folders)) folderOf.set(file, name); for (const {file} of raw) if (folders[file]) unfolded.add(seat + '/' + folders[file]); /* 경고가 말하는 파일 옆의 단추가 보이게 편다 */ if ((list.length || why) && refusing()) hush(); if (why) refuse(why); if (list.length && seat === place) { emptied = false; if (saidNow(LOST)) hush() } const send = sends.get(seat), kept = send?.coming ? send.draft : seat === place ? {files} : drafts.get(seat) || {text: '', files: []}, all = [...new Set([...kept.files, ...list])]; if (list.some(file => kept.files.includes(file)) && !sends.has(seat)) discard(seat); /* 고쳐서 다시 넣은 파일은 새로 살핀다 */ if (send?.coming) send.draft.files = all; /* 자료를 기다리는 말에 넣는다 */ else if (seat === place) files = all; else drafts.set(seat, {...kept, files: all}); draw(); return list }))
$('attach').onclick = () => add(call('pick'))
$('attachfolder').onclick = () => add(call('pickFolder'))
// 입력칸의 "/"와 "@" 목록(pick.mjs). 이미 있는 단추와 화면을 부르기만 하고, 지금 할 수 없는 것은 내지 않는다.
let taught = [] // 스킬 화면과 같은 묶음. 목록이 뜰 때마다 새로 받는다
// 작업 폴더 단추는 보호를 끈 일에만 있다. 이름으로 찾았을 때는 어디서 켜는지로 데려간다
const folderRow = () => (work() ? !work().protect : !guarded(place)) ? {name: '작업 폴더 고르기', about: '원본을 바로 고칠 폴더를 고릅니다', run: () => { leave(); $('folderpick').click() }} : {name: '작업 폴더 고르기', about: '개인정보 보호를 끈 일에서만 씁니다. 누르면 켜고 끄는 곳을 엽니다', run: () => $('shield').click()}
const picks = picker({input: $('input'), box: $('picks'), source: (kind, fresh) => {
  const now = work()
  if (kind === '/') {
    if (fresh) Promise.all([agent.do('skills'), agent.do('learned')]).then(([list, {skills}]) => { taught = skillGroups(list, skills); picks.look() }).catch(() => {})
    return [{title: '화면에서 하기', rows: [
      ...(now?.state === 'working' ? [{name: '멈추기', about: '지금 하는 일을 멈춥니다', run: () => $('stop').click()}] : []),
      ...(now ? [{name: '새 일 시작', about: '쓰던 글은 이 일에 남습니다', run: keys.KeyN}] : []),
      {name: '자료 넣기', about: '이 PC에서 파일을 고릅니다', run: () => $('attach').click()},
      ...(now?.state === 'done' && now.full >= 0.5 ? [{name: '앞부분 지금 줄이기', about: 'AI가 기억하는 앞부분을 요약으로 바꿉니다', run: () => shrink(now)}] : []),
      ...(now?.messages.length ? [{name: '찾기', about: '대화와 문서에서 찾습니다', run: keys.KeyF}] : []),
      ...($('brain').hidden || $('brain').disabled ? [] : [{name: 'AI와 모델 고르기', about: $('brain').textContent, run: () => $('brain').click()}]),
      folderRow(),
      ...($('ask').hidden ? [] : [{name: '진행 방식 고르기', about: $('ask').textContent, run: () => $('ask').click()}])
    ]}, ...taught.map(([title, list]) => ({title: `스킬 · ${title}`, rows: list.map(s => ({name: s.name, about: s.about, text: s.say.trimEnd() + ' '}))}))]
  }
  if (fresh) quiet(Promise.all([drawShelf(true), agent.do('faces').then(list => { crew = list })]).then(() => picks.look())) // 대화로 막 더한 에이전트도 보이게 다시 받는다
  const main = now?.id === MAIN, busy = now?.state === 'working', full = busy && now.protect, seat = place // full: 보호를 켠 일은 하는 중에 자료를 받지 않는다
  const from = id => works.find(w => w.id === id), base = file => file.split(/[\\/]/).pop()
  const all = callable(now || {id: null, protect: guarded(place), documents: [], messages: []}, works, {
    drafts: files.map(file => ({name: base(file), file})), forms: shelf.filter(f => !busy || !skipped().includes(f.key)),
    roles: crew.filter(f => !['athena', now?.agent || newAgent].includes(f.seat)).map(f => f.role)}) // 이 일을 맡은 에이전트는 자기를 부르지 않게 뺀다
  const rows = {
    doc: () => ({about: '만든 문서'}), source: () => ({about: '넣은 자료'}), draft: () => ({about: '이번에 넣는 자료'}),
    work: item => { const w = from(item.work); return {about: [w.project, day(w.updated)].filter(Boolean).join(' · ')} },
    workdoc: item => { const w = from(item.work); return {name: item.name, about: w.title, run: () => add(call('lend', {id: item.work, name: item.name}).then(list => { [item.file] = list; return list }), seat)} },
    form: item => ({about: item.shared ? '공통 자료' : '학교 양식', run: () => useForm(item.key)}),
    role: item => ({about: crew.find(f => f.role === item.call)?.name || ''})
  }
  const file = {title: '파일', rows: [{name: '이 PC에서 고르기…', run: () => $('attach').click()}]}
  const group = (title, ...kinds) => ({title, rows: all.filter(item => kinds.includes(item.kind)).map(item => {
    const row = {name: item.call, call: item.call, text: `@${item.call} `, ...rows[item.kind](item)}
    return {...row, run: () => { called = [item, ...called.filter(c => c.call !== item.call)]; hint(); row.run?.(); draw() }}
  })})
  const past = group('지난 일', 'work'), mine = group('이 일의 문서와 자료', 'doc', 'source', 'draft')
  // 선택한 곳을 고치는 말에는 자료로 들어가는 것만 낸다(submit)
  if (spot) return [group('넣은 자료', 'draft'), ...(full ? [] : [group('다른 일의 문서', 'workdoc'), file])]
  return [...(main ? [past, mine] : [mine]), group('학교 양식과 공통 자료', 'form'), ...(main ? [] : [past]), ...(full ? [] : [group('다른 일의 문서', 'workdoc')]), group('에이전트', 'role'),
    ...(full ? [] : [file])]
}})
// 파일을 창에 끌어다 놓거나 붙여 넣어도 넣는다. 화면을 찍은 그림은 붙여 넣으면 파일이 된다.
const dropped = data => [...data?.files || []].map(file => agent.pathOf(file)).filter(Boolean)
document.addEventListener('dragover', event => { if (event.dataTransfer?.types.includes('Files')) { event.preventDefault(); event.dataTransfer.dropEffect = !$('timed').open && (joining || shownDialog()) ? 'none' : 'copy' } })
document.addEventListener('drop', event => { if (!event.dataTransfer?.types.includes('Files')) return; event.preventDefault(); const list = dropped(event.dataTransfer); if (!list.length || joining || shownDialog()) return; if (sending()) return notice('앞의 말을 보내는 중이라 파일을 넣지 않았습니다. 보낸 뒤에 다시 넣어 주세요.', true); add(call('drop', {files: list})) })
$('input').addEventListener('paste', event => {
  // 엑셀에서 복사한 칸에는 글과 그 모습을 찍은 그림이 함께 온다. 그림으로 넣으면 그 속의 이름을 가리지 못하므로 글이 있으면 글로 받는다.
  const text = event.clipboardData?.getData('text/plain') || ''
  const list = dropped(event.clipboardData), image = !text.trim() && [...event.clipboardData?.items || []].some(item => item.kind === 'file' && item.type.startsWith('image/'))
  if (list.length || image) { event.preventDefault(); return add(list.length ? call('drop', {files: list}) : call('paste')) }
  // 긴 글(헤르메스 데스크톱과 같은 3,000자)은 자료로 바꾼다. Ctrl+Shift+V는 그대로 적는다. 일하는 중에는 자료를 받지 못하므로 그대로 적는다.
  if (text.length <= 3000 || plainly || work()?.state === 'working') return
  event.preventDefault(); add(call('pasteText', {text}).then(files => { notice('붙여 넣은 글이 길어 자료로 넣었습니다. 입력칸에 그대로 적으려면 Ctrl+Shift+V로 붙여 넣으세요.', false); return files }))
})
let plainly = false
document.addEventListener('keydown', event => { plainly = event.shiftKey && (event.ctrlKey || event.metaKey) && event.code === 'KeyV' }, true)
document.addEventListener('keyup', () => { plainly = false }, true)
$('redo').querySelector('button').onclick = () => { undone(); hint(); $('input').focus() }
$('spot').querySelector('button').onclick = () => setSpot(null)
$('stop').onclick = () => quiet(call('stop', {id: current}))
// 쓰던 글은 그대로 들고 간다. 쓴 것이 없거나 가는 자리에 쓰다 만 글이 있으면 자리를 바꿔 둘 다 남긴다. 하던 대화는 자리 그대로 상태만 바꾼다.
// 보호를 켜면 입력 칸에 있던 압축 파일을 풀고 가리지 못하는 파일을 알린다
const careFor = () => { if (!files.length) return; const list = files; files = files.filter(f => !/\.zip$/i.test(f)); add(Promise.resolve(list)) }
$('protect').onchange = () => {
  if (work()) {
    const id = current, on = $('protect').checked
    return quiet(call('shield', {id, on}).finally(() => reload().then(draw)).then(() => { if (on && current === id && place === id) careFor() }))
  }
  const bare = !$('protect').checked, to = bare ? 'bare' : null, taken = filled(drafts.get(to)) || sends.has(to)
  // 가는 자리에 쓰다 만 글이나 보내던 말이 있으면 그 프로젝트를 그대로 둔다. 비었을 때만 지금 프로젝트를 들고 간다.
  // 자리를 바꾸면 자료 목록도 바뀌므로 앞 목록에서 뺀 파일의 알림을 지운다. 글을 들고 가면 뺀 것도 그대로라 남긴다.
  if (filled(draft()) && !taken) { place = to; permitNew = ''; if (!bare) careFor() }
  else { if (refusing()) hush(); choose(null, {bare, ...(!taken && {project: newProject, agent: newAgent})}); lookIn('privacy') }
  draw()
}
$('sent').querySelector('form').onsubmit = event => {
  event.preventDefault()
  const input = event.target.querySelector('input'), word = input.value.trim(), id = $('sent').dataset.work
  const always = event.target.querySelector('[type=checkbox]')
  if (word) quiet(call('hide', {id, word}).then(() => always.checked && call('rosterWord', {word})).then(() => { input.value = ''; always.checked = false; $('sent').close(); notice(`${works.find(w => w.id === id).protect ? `다음에 보낼 때부터 "${word}"도 가려 보냅니다.` : `보호를 끈 일이라 "${word}"도 가리지 않고 그대로 보냅니다.`} 이미 보낸 내용은 되돌릴 수 없습니다.`) }))
}
// 메뉴에서 여는 화면. 왼쪽에 목록, 오른쪽에 고른 것을 크게 보인다.
const roomRow = (label, note, on, onclick) => { const row = el('button', '', {type: 'button', onclick: () => { turnAway(); onclick() }}); row.append(el('b', label), ...(note ? [el('small', note)] : [])); row.setAttribute('aria-current', on); return row }
// 목록을 새로 그려도 키보드 초점은 고른 줄에 남긴다. 지우기를 눌러 초점이 사라졌을 때도 그렇다.
const fill = (list, rows) => {
  const at = document.activeElement, held = at === document.body || at.disabled || list.contains(at)
  list.replaceChildren(...rows)
  if (held) (list.querySelector('[aria-current=true]') || list.closest('.room').querySelector('.back')).focus()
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
let from = null // 기다리는 것이나 개인정보 보호를 연 단추
const shut = all => { const panel = !$('history').hidden ? '' : before; wanted = ''; side = all === true ? '' : panel; drawSide(work()); (side === '' && !from?.closest('#rail, #form') ? document.querySelector('[data-side=history]') : from?.checkVisibility() ? from : $('main')).focus(); from = null }
// 스킬. 처음부터 든 것은 묶음으로, 교사와 만들거나 받은 것은 맨 위에 보인다. 끄기와 내보내기는 배운 것에서 한다. 에이전트의 글(role-)은 에이전트 화면에서 본다.
const skillGroups = (list, learned) => [...((learned = learned.filter(s => !s.text.startsWith('role-'))).length ? [['함께 익힌 것', learned.map(s => ({id: s.id, name: s.text, about: s.about || '', own: s, say: `‘${s.text}’ 스킬대로 해 주세요.`}))]] : []), ...grouped(list)]
let skill = ''
async function showSkills() {
  wanted = 'skillroom'
  const [list, {skills}] = await Promise.all([call('skills'), call('learned')]), box = $('skillroom'), article = box.querySelector('article')
  const groups = skillGroups(list, skills), all = groups.flatMap(([, skills]) => skills)
  const show = chosen => {
    fill(box.querySelector('.list'), groups.flatMap(([name, skills]) => [el('h2', name), ...skills.map(s => roomRow(s.name, s.about, s === chosen, () => { skill = s.id; show(s) }))]))
    box.querySelector('header').hidden = article.hidden = !chosen
    if (!chosen) return
    box.querySelector('header b').textContent = chosen.name
    article.replaceChildren(el('p', chosen.about), ...(chosen.needs ? [el('h3', '있으면 좋은 자료'), el('p', chosen.needs)] : []), el('h3', '이렇게 맡깁니다'), el('p', openly(chosen.say)),
      el('button', '맡기기', {type: 'button', onclick: () => { leave(); $('new').onclick(); jot(chosen.say) }}), ...(chosen.own ? [el('button', '읽고 고치기', {type: 'button', className: 'folder', onclick: () => { reading = learnedKey(chosen.own); quiet(showLearned()) }})] : [el('small', '맡기기를 누르면 이 말이 새 일의 입력칸에 적힙니다. 고쳐서 자료와 함께 보내세요.')]))
  }
  show(all.find(s => s.id === skill) || all[0]); enter(box)
}
// 에이전트. 이름, 맡길 일, 말투, 일하는 방법, 쓰는 스킬, AI를 한 자리에서 정한다. 큰일을 나눠 맡는 담당과 같은 것이다.
let picked_ = 'athena' // 고른 에이전트의 자리. ''이면 새로 두는 중이다
const agentDrafts = new Map() // 저장하지 않은 글. 다른 에이전트나 화면에 다녀와도 남는다
async function showAgents() {
  wanted = 'agentroom'
  const [team, list, {skills}, faces] = await Promise.all([call('agents'), call('skills'), call('learned'), call('faces')]), box = $('agentroom'), article = box.querySelector('article')
  agents = team; crew = faces // 대화로 막 만든 에이전트의 이름도 새 일의 제목 아래에 보이게 함께 받는다
  const [head, talk, give, drop] = box.querySelector('header').children, made = team.filter(a => a.made), base = team.filter(a => !a.made)
  const called = a => crew.find(f => f.seat === a.seat)?.name || a.title
  const me = {seat: 'athena', title: '아테나', does: '메인 대화를 맡고, 맞는 에이전트에게 일을 시킵니다.'} // 처음부터 함께하는 기본 에이전트. 정하는 곳은 설정이라 여기서는 그리로 잇는다
  const chosen = picked_ === '' ? null : team.find(a => a.seat === picked_) || me
  picked_ = chosen?.seat || ''
  const row = a => { const line = roomRow(called(a), a.does, a === chosen, () => { picked_ = a.seat; quiet(showAgents()) }); line.prepend(portrait(a.seat, called(a))); return line }
  fill(box.querySelector('.list'), [el('h2', '기본 에이전트'), row(me), ...(made.length ? [el('h2', '내 에이전트'), ...made.map(row)] : []), el('h2', '처음부터 있는 에이전트'), ...base.map(row)])
  $('addagent').setAttribute('aria-current', !chosen)
  head.textContent = chosen ? called(chosen) : '새 에이전트'
  talk.hidden = !chosen; talk.textContent = chosen === me ? '메인 대화로 가기' : '대화 시작'; talk.onclick = () => { leave(); if (chosen === me) return choose(MAIN); anew(null, d => d.agent === chosen.seat); choose(null, {project: filled(writing(null)) ? null : '', agent: chosen.seat}); $('protect').checked = true; draw(); $('input').focus() }
  give.hidden = !chosen?.item; give.onclick = () => quiet(call('giveSkill', chosen.item).then(done => { if (done) notice('내보냈습니다.') }))
  drop.hidden = !chosen?.item; drop.textContent = chosen?.made ? '지우기' : '처음대로'
  drop.onclick = () => quiet(call('dropAgent', {seat: chosen.seat, title: called(chosen)}).then(done => { if (!done) return; agentDrafts.delete(chosen.seat); if (newAgent === chosen.seat && chosen.made) newAgent = ''; if (chosen.made) picked_ = 'athena'; return drawLooks().then(showAgents) }))

  if (chosen === me) {
    const go = (label, about, pane) => roomRow(label, about, false, () => { wanted = 'settings'; enter($('settings')); showPane(pane) }), links = el('div', '', {className: 'list'}), ai = on() && nameOf(workerOf())
    links.append(go('캐릭터와 이름', '그림과 부르는 이름을 바꿉니다.', 'looks'), go('말투와 태도', '아테나가 늘 지키는 말투와 일하는 방법을 고칩니다.', 'soul'), go('쓰는 AI', `${ai ? `지금은 ${ai}입니다. ` : ''}모델은 입력칸 아래에서 고릅니다.`, 'ais'))
    article.replaceChildren(el('p', me.does), links); article.scrollTop = 0; article.dataset.seat = 'athena'; return enter(box)
  }
  const now = agentDrafts.get(picked_) || {title: chosen?.title || '', does: chosen?.does || '', tone: chosen?.tone || '', how: chosen?.how || '', uses: chosen?.uses || [], ai: chosen?.ai || '', name: crew.find(f => f.seat === picked_)?.name || ''}
  const form = el('form', '', {className: 'agentform'}), field = (name, about, input) => { const label = el('label', name); if (about) label.append(el('small', about)); label.append(input); return label }
  const title = el('input', '', {name: 'title', defaultValue: chosen && !chosen.made ? now.name : now.title, maxLength: 12, required: !chosen || chosen.made, placeholder: chosen && !chosen.made ? chosen.title : '예: 통계 도우미', autocomplete: 'off'})
  const area = (name, rows, maxLength, placeholder) => el('textarea', '', {name, defaultValue: now[name], rows, maxLength, placeholder})
  const does = area('does', 2, 200, '예: 설문과 성적 자료를 집계해 표와 짧은 해설로 정리한다'); does.required = true
  const tone = area('tone', 2, 1000, '예: 짧고 또박또박하게, 결론부터 말한다'), how = area('how', 6, 8000, '예: 먼저 빠진 값과 이상한 값을 알린다. 반별 평균과 표준편차부터 낸다. 순위는 매기지 않는다.')
  // 스킬은 이름으로 적어 둔다. 지금은 없는 스킬도 고른 채로 남겨 저장하며 말없이 빠지지 않게 한다
  const known = [...skills.filter(s => !s.text.startsWith('role-')).map(s => ({id: s.text, name: s.text, about: s.about})), ...grouped(list).flatMap(([, all]) => all)], all = [...known, ...now.uses.filter(id => !known.some(s => s.id === id)).map(id => ({id, name: id, about: '지금은 없거나 꺼 둔 스킬입니다'}))]
  const uses = el('details', '', {className: 'uses'}), count = el('summary'), tell = () => { const n = uses.querySelectorAll(':checked').length; count.textContent = n ? `쓰는 스킬 ${n}개` : '쓰는 스킬 고르기' }
  uses.append(count, el('small', '고르지 않아도 일에 맞는 스킬을 알아서 찾습니다. 꼭 따르게 할 것만 고르세요.'), ...all.sort((a, b) => now.uses.includes(b.id) - now.uses.includes(a.id)).map(s => { const label = el('label'); label.append(el('input', '', {type: 'checkbox', value: s.id, checked: now.uses.includes(s.id)}), el('b', s.name), el('small', s.about)); return label })); tell()
  const ai = el('select', '', {name: 'ai'}), others = ais.filter(a => a.state === 'on'); ai.append(new Option('지금 고른 AI', ''), ...others.map(a => new Option(a.name, a.id)), ...(now.ai && !others.some(a => a.id === now.ai) ? [new Option(`${nameOf(now.ai)} (연결이 끊김)`, now.ai)] : [])); ai.value = now.ai
  const lines = el('div', '', {className: 'row'}), save = el('button', chosen ? '저장하기' : '에이전트 추가하기'), stop = el('button', chosen ? '고치지 않기' : '그만두기', {type: 'button', className: 'folder', hidden: !agentDrafts.has(picked_), onclick: () => { agentDrafts.delete(picked_); saveDrafts(); quiet(showAgents()) }})
  lines.append(save, stop)
  const base_ = Boolean(chosen && !chosen.made), read = () => ({title: base_ ? chosen.title : title.value, name: base_ ? title.value : '', does: does.value, tone: tone.value, how: how.value, uses: [...uses.querySelectorAll(':checked')].map(c => c.value), ai: ai.value})
  form.append(...(chosen ? [drawFaceRow(chosen.seat, called(chosen))] : []), field(base_ ? '부르는 이름' : '이름', '', title), field('맡길 일', '아테나가 이것을 보고 어느 일을 시킬지 정합니다.', does), field('말투', '', tone), field('일하는 방법', '순서, 꼭 지킬 것, 하지 말 것을 적습니다.', how), uses, field('쓸 AI', '', ai),
    ...(chosen?.lost ? [el('p', '정해 둔 AI의 연결이 끊겨 있습니다. 다시 연결하거나 다른 AI를 골라 저장해 주세요.', {className: 'warn'})] : []),
    el('small', '적은 글은 AI에 보냅니다. 학생 이름이나 연락처는 적지 마세요. 기억은 아테나와 함께 씁니다.'), lines)
  const mine = picked_ // 다른 에이전트를 누른 뒤 새 폼이 뜨기 전에 적은 것도 제 자리에 남는다
  form.oninput = () => { agentDrafts.set(mine, read()); saveDrafts(); stop.hidden = false; tell() }
  form.onsubmit = event => {
    event.preventDefault()
    const next = read(), seat = mine, go = () => {
      save.disabled = true; save.textContent = '살피는 중'
      return quiet(call('keepAgent', {...next, seat}).then(async at => { if (base_) await call('nameFace', {seat, name: next.name}); agentDrafts.delete(seat); saveDrafts(); if (picked_ === seat) picked_ = at; notice(seat ? '저장했습니다. 다음에 하는 말부터 따릅니다.' : '에이전트를 추가했습니다. "대화 시작"을 눌러 바로 맡겨 보세요.'); await drawLooks(); if (box.open) await showAgents() }).finally(() => { save.disabled = false; save.textContent = seat ? '저장하기' : '에이전트 추가하기' }))
    }
    if (next.ai && next.ai !== chosen?.ai) { consent(next.ai, null, go); if (joining === 'agree') leave() } else go() // 처음 쓰는 AI면 보낼 곳을 확인받는 화면이 대화 자리에 뜬다
  }
  article.replaceChildren(form); if (article.dataset.seat !== picked_) article.scrollTop = 0; article.dataset.seat = picked_; enter(box) // 다른 에이전트를 고르면 맨 위부터 보인다
}
// 작은 얼굴 하나. 그림이 없으면 이름 첫 글자를 둔다.
function portrait(seat, name) {
  const face = crew.find(f => f.seat === seat), box = el('i', face?.poses ? '' : name.slice(0, 1), {className: face?.pick ? 'portrait plain' : 'portrait', ariaHidden: 'true'})
  if (face?.poses) { const inner = el('span'); show(inner, face.poses.rest); box.append(inner) }
  return box
}
// 고를 수 있는 캐릭터. 넣어 둔 그림이 있으면 맨 앞에 두어 언제든 돌아간다
let kinds
// 줄을 새로 그려 누르던 단추가 사라졌으면 고른 캐릭터에, 없으면 묶음에 초점을 둔다. 그사이 글을 적고 있었으면 두지 않는다
const holdKind = async redraw => {
  const typing = document.activeElement.matches('input, textarea'); await redraw(); if (typing || document.activeElement !== document.body) return
  const box = document.querySelector('.room[open] .kinds'); (box?.querySelector('[aria-pressed=true]') || box)?.focus()
}
function drawKinds(face, again) {
  const box = el('div', '', {className: 'kinds'}); box.role = 'group'; box.ariaLabel = '캐릭터 고르기'; box.tabIndex = -1
  const fill = () => box.replaceChildren(...[...(face.own ? [{id: '', title: '내 그림', look: face.own}] : []), ...kinds].map(kind => {
    const pic = el('span', '', {className: 'look', ariaHidden: 'true'}), item = el('button', '', {type: 'button', onclick: () => quiet(call('pickFace', {seat: face.seat, id: kind.id}).then(again))})
    pic.style.setProperty('--src', `url(${kind.look.src})`); pic.style.setProperty('--n', kind.look.n)
    item.ariaPressed = String(Boolean(face.poses) && face.pick === kind.id); item.append(pic, kind.title); return item
  }))
  if (kinds) fill(); else quiet(call('faceKinds').then(list => { kinds = list; fill() }))
  return box
}
function drawFaceRow(seat, name) {
  const face = crew.find(f => f.seat === seat), row = el('div', '', {className: 'row facerow'}), pick = el('button', '내 그림 고르기', {type: 'button'}), again = () => holdKind(() => drawLooks().then(() => $('agentroom').open && showAgents()))
  pick.onclick = () => { pick.disabled = true; pick.textContent = '그림을 나누는 중'; quiet(call('drawFace', {seat}).finally(again)) }
  row.append(portrait(seat, name), pick, ...(face?.pick && !face.own ? [el('button', '캐릭터 빼기', {type: 'button', onclick: () => quiet(call('pickFace', {seat, id: ''}).then(again))})] : face?.own && !face.pick ? [el('button', '그림 빼기', {type: 'button', onclick: () => quiet(call('clearFace', {seat}).then(again))})] : []), drawKinds({...face, seat}, again))
  return row
}
const rewriting = new Map() // 배운 것을 고쳐 쓰다 만 글(항목마다). 다른 줄을 보거나 화면을 닫아도 남는다
const rewriteKey = item => item.kind === 'skill' ? 'skill/' + item.id : learnedKey(item) // 쓰는 사이 AI가 스킬을 고쳐도 쓴 글을 찾는다
const learnedKey = item => [item.kind, item.id, item.text, item.mark, item.off].join('/')
let reading = ''
async function showLearned(again) { // again: 열려 있을 때만 다시 그린다
  if (!again) wanted = 'memory'
  const {on, memory, skills, changed, off, history} = await call('learned'), box = $('memory'), [head, use, give, allow, fix, turn, button] = box.querySelector('header').children
  if (again && !box.open) return
  for (const item of off) (item.kind === 'skill' ? skills : memory).push(item) // 꺼 둔 것은 목록 끝에 둔다
  const log = {kind: 'history', id: '', text: '기억이 바뀐 내역', about: `최근 ${history.length}건`}
  const items = [...memory, ...skills, ...changed, ...(history.length ? [log] : [])], key = learnedKey, label = item => item.kind === 'memory' && item.text.match(/^\[(담당|취향|학교 규칙)\]\s*/) || ['', ''], name = item => item.kind === 'skill' && item.about || item.text.slice(label(item)[0].length), id = item => item.text.startsWith('role-') ? '에이전트' : item.text // role-로 시작하는 이름은 앱이 붙인 것이다
  const chosen = items.find(item => key(item) === reading) || items[0]
  reading = chosen ? key(chosen) : ''
  const rows = list => list.map(item => roomRow(name(item), [item.off && '꺼 둠', label(item)[1], item.kind === 'skill' ? item.about && id(item) : item.about].filter(Boolean).join(' · '), item === chosen, () => { reading = key(item); quiet(showLearned(true)) }))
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
    button.onclick = () => { button.disabled = true; quiet(call('forget', chosen).then(gone => { if (gone) { rewriting.delete(rewriteKey(chosen)); saveDrafts() } }).finally(() => showLearned(true))) }
    use.hidden = chosen.kind !== 'skill' || Boolean(chosen.off); use.onclick = () => { leave(); $('new').onclick(); $('input').value = `‘${chosen.text}’ 스킬대로 해 주세요. ${$('input').value}`; $('input').dispatchEvent(new Event('input')) }
    give.hidden = chosen.kind === 'memory' || Boolean(chosen.off); give.onclick = () => quiet(call('giveSkill', chosen).then(done => { if (done) notice('내보냈습니다.') }))
    // 스크립트가 든 스킬은 교사가 따로 허락해야 AI가 그 스크립트를 돌린다. 스킬이 바뀌면 허락이 사라진다.
    allow.hidden = chosen.kind !== 'skill' || Boolean(chosen.off) || !chosen.scripts?.length; allow.textContent = chosen.allowed ? '스크립트 허락 취소' : '스크립트 허락하기'; allow.disabled = false
    allow.onclick = () => { allow.disabled = true; if (!chosen.allowed && chosen.parts?.length) allow.textContent = '필요한 것을 받는 중'; quiet(call('allowScripts', {item: chosen, on: !chosen.allowed}).finally(() => showLearned(true))) }
    turn.hidden = chosen.kind === 'changed'; turn.textContent = chosen.off ? '켜기' : '끄기'; turn.disabled = false
    turn.onclick = () => { turn.disabled = true; quiet(call('turn', {item: chosen, on: Boolean(chosen.off)}).then(done => { if (done !== false) reading = key({...chosen, off: chosen.off ? undefined : true}) }).finally(() => showLearned(true))) }
    const read = () => box.querySelector('article').replaceChildren(el('p', name(chosen)), ...(chosen.about ? [el('small', chosen.kind === 'skill' ? id(chosen) : chosen.about)] : []), ...(chosen.body ? rich(chosen.body) : []))
    // 기억은 그 자리에서 고쳐 쓴다. [담당] 같은 갈래는 그대로 두고 글만 고친다.
    // 스킬은 설명 한 줄과 하는 방법을 고친다.
    fix.hidden = chosen.kind === 'changed' || Boolean(chosen.off); fix.disabled = false
    fix.onclick = event => {
      if (chosen.kind === 'skill') return fixSkill(event)
      const form = el('form', '', {className: 'rewrite'}), input = el('textarea', '', {value: rewriting.get(rewriteKey(chosen))?.[0] ?? name(chosen), maxLength: 900, ariaLabel: '고쳐 쓸 기억'}), row = el('div', '', {className: 'row'}), save = el('button', '저장하기')
      row.append(save, el('button', '그만두기', {type: 'button', onclick: drop}))
      form.append(input, el('small', '다음에 맡기는 일부터 고친 대로 따릅니다. 학생 정보는 적지 마세요.'), row)
      note(form, [input])
      form.onsubmit = event => { event.preventDefault(); if (!input.value.trim()) return notice('비워 둘 수는 없습니다. 필요 없는 기억은 지우기를 눌러 주세요.'); const text = label(chosen)[0] + input.value.trim(); save.disabled = true; call('rewrite', {item: chosen, text}).then(() => { rewriting.delete(rewriteKey(chosen)); saveDrafts(); reading = key({...chosen, text}); notice('고쳐 썼습니다.'); return showLearned(true) }, () => { save.disabled = false }) }
      box.querySelector('article').replaceChildren(form); fix.disabled = true; if (event) input.focus()
    }
    // 쓰는 대로 적어 두고, 되살릴 때는 초점을 옮기지 않는다(event가 없다).
    const note = (form, fields) => { form.oninput = () => { rewriting.set(rewriteKey(chosen), [...fields.map(f => f.value), ...(chosen.kind === 'skill' ? [chosen.mark] : [])]); saveDrafts() } }, drop = () => { rewriting.delete(rewriteKey(chosen)); saveDrafts(); read(); fix.disabled = false; fix.focus() }
    const fixSkill = event => {
      const form = el('form', '', {className: 'rewrite'}), [was, own, mark = chosen.mark] = rewriting.get(rewriteKey(chosen)) || [chosen.about, chosen.own], about = el('textarea', '', {value: was, rows: 2, maxLength: 1000, disabled: !chosen.about}), body = el('textarea', '', {value: own, maxLength: 90000}), since = el('p', '이 글을 쓰는 사이 스킬이 바뀌었습니다. 저장하면 바뀐 내용 대신 이 글이 들어갑니다. 바뀐 내용은 그만두기를 누르면 보입니다.', {className: 'warn', hidden: mark === chosen.mark}), row = el('div', '', {className: 'row'}), save = el('button', '저장하기')
      const field = (name, input) => { const label = el('label', name); label.append(input); return label }
      row.append(save, el('button', '그만두기', {type: 'button', onclick: drop}))
      form.append(since, field('언제 쓰는 스킬인지', about), field('하는 방법', body), el('small', `다음에 맡기는 일부터 고친 대로 따릅니다. 학생 정보는 적지 마세요.${chosen.body !== chosen.own ? ' 딸린 파일은 그대로 둡니다.' : ''}${chosen.allowed ? ' 고치면 스크립트 허락을 다시 받습니다.' : ''}`), row)
      note(form, [about, body])
      form.onsubmit = event => { event.preventDefault(); save.disabled = true; call('rewriteSkill', {item: chosen, about: about.value, body: body.value}).then(mark => { rewriting.delete(rewriteKey(chosen)); saveDrafts(); reading = key({...chosen, mark}); notice('고쳐 썼습니다.'); return showLearned(true) }, () => { save.disabled = false }) }
      box.querySelector('article').replaceChildren(form); fix.disabled = true; body.setSelectionRange(0, 0); if (event) body.focus({preventScroll: true})
    }
    if (rewriting.has(rewriteKey(chosen)) && !fix.hidden) fix.onclick(); else read()
  }
  enter(box)
  if (!again) box.querySelector('.list [aria-current=true]')?.scrollIntoView({block: 'nearest'}) // 스킬 화면에서 고른 것으로 왔을 때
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
// 스킬과 배운 것 어디에서 넣어도, 넣은 스킬을 읽고 켤 수 있는 배운 것을 연다. 알림은 열린 화면에 붙으므로 연 다음에 띄운다
for (const button of document.querySelectorAll('.take')) button.onclick = () => quiet(call('takeSkill').then(async item => { if (!item) return; reading = [item.kind, item.id, item.text, item.mark, true].join('/'); await showLearned(); notice(`꺼 둔 채로 넣었습니다. 읽어 보고 켜기를 누르면 씁니다.${item.found.length ? ` 사람 이름일 수 있는 말: ${item.found.slice(0, 8).join(', ')}` : ''}`) }))
// 여러 일에서 만든 문서를 한곳에 모은다. 프로젝트별로, 새로 고친 것부터 보인다. 누르면 그 일에서 문서를 연다.
let toolsOnly = false // 메뉴의 "내 도구"로 열면 도구만 보인다
function showDocs(again) {
  const box = $('docs'), words = box.querySelector('.find').value.toLowerCase().split(/\s+/).filter(Boolean), groups = new Map()
  if (again && !box.open) return
  const what = toolsOnly ? '도구' : '문서'
  box.querySelector('.find').placeholder = `${what}, 일, 프로젝트 이름으로 찾기`
  box.ariaLabel = toolsOnly ? '내 도구' : '만든 문서'; box.querySelector('.find').ariaLabel = `${box.ariaLabel}에서 찾기`
  box.querySelector('h1').textContent = toolsOnly ? '내 도구' : '만든 문서'; box.querySelector('section > p').textContent = toolsOnly ? '필요한 화면을 말로 만들어 씁니다. 누르면 만든 일에서 열리고 거기서 말로 고칩니다. 자주 쓰는 도구는 왼쪽 "+ 페이지 붙이기"로 붙여 둡니다.' : '여러 일에서 만든 문서입니다. 누르면 그 일에서 문서를 엽니다.'
  const all = works.flatMap(w => w.documents.filter(d => !toolsOnly || isTool(d)).map(d => ({w, d, at: d.versions.at(-1).at}))).sort((a, b) => b.at.localeCompare(a.at))
  const found = all.filter(({w, d}) => words.every(word => [d.name, w.title, w.project].join('\n').toLowerCase().includes(word)))
  for (const item of found) { const key = item.w.project || LOOSE.description; groups.set(key, [...(groups.get(key) || []), item]) }
  box.querySelector('header b').textContent = words.length ? `${what} ${all.length}개 가운데 ${found.length}개` : `${what} ${all.length}개`
  const list = box.querySelector('.list'), held = [...list.querySelectorAll('button')].indexOf(document.activeElement) // 다른 일이 바뀌어 다시 그려도 보던 줄에 초점을 남긴다
  list.replaceChildren(...(toolsOnly && !words.length ? [makeRow()] : []), ...(found.length ? [...groups].flatMap(([name, list]) => [el('h2', name), ...list.map(({w, d, at}) => {
    const open = roomRow(isTool(d) ? d.name.replace(/\.html$/i, '') : d.name, [isTool(d) && (d.versions.at(-1).about || '화면 도구'), w.title, day(at), d.versions.length > 1 && `버전 ${d.versions.at(-1).n}`].filter(Boolean).join(' · '), false, () => { leave(); choose(w.id, {name: d.name}) })
    if (!w.savedTo?.[d.name]) return open
    const row = el('div', '', {className: 'row'}); row.append(open, el('button', '저장한 곳 열기', {type: 'button', title: '"다른 곳에 저장"으로 둔 파일을 탐색기에서 봅니다', onclick: () => quiet(call('savedAt', {id: w.id, name: d.name}))})); return row
  })])
    : [el('p', all.length || words.length && toolsOnly ? `찾는 말이 들어간 ${what}가 없습니다.` : toolsOnly ? '아직 만든 도구가 없습니다. "모둠을 짜고 자리를 바꿔 보는 화면 만들어 줘"처럼 맡기면 여기에 모입니다.' : '아직 만든 문서가 없습니다. 일을 맡기면 만든 문서가 여기에 모입니다.')]))
  if (held >= 0) (list.querySelectorAll('button')[held] || box.querySelector('.back')).focus()
}
$('docs').querySelector('.find').oninput = () => showDocs(true)
// 학교 업무의 메뉴를 고르면 띄운 창부터 닫는다. 메뉴 화면이 연 곳을 기억하기 전이어야 돌아올 때 초점이 메뉴 줄로 간다
for (const button of $('menu').children) button.addEventListener('click', () => $('menu').hidePopover())
$('menu').addEventListener('focusout', ({relatedTarget: to}) => { if (to && to !== $('foldmenu') && !$('menu').contains(to)) $('menu').hidePopover() }) // Tab으로 지나가면 닫아 뒤의 단추를 가리지 않는다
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
  if (pressing) return void (stale = true)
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
    const more = dots(page.name, '위로, 아래로, 이름 바꾸기, 떼기 등', menu); more.dataset.id = page.id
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
  const tools = works.flatMap(w => w.documents.filter(d => isTool(d)).map(d => ({w, d}))).sort((a, b) => b.d.versions.at(-1).at.localeCompare(a.d.versions.at(-1).at))
    .map(({w, d}) => row({kind: 'tool', key: {work: w.id, name: d.name}, name: d.name.replace(/\.html$/i, '')}, [d.versions.at(-1).about, w.title].filter(Boolean).join(' · ')))
  const parked = detached.filter(p => !pages.some(q => q.id === p.id)).map(p => row(p, '뗀 페이지입니다. 적어 둔 기록이 그대로 남아 있습니다.'))
  box.querySelector('header b').textContent = `붙인 페이지 ${pages.length}개`
  const held = list.contains(document.activeElement) && document.activeElement.dataset.at // 다시 그려도 보던 줄에 초점을 남긴다. 줄이 늘어도 같은 것에
  list.replaceChildren(...[...(parked.length ? [el('h2', '떼어 둔 페이지'), ...parked] : []), el('h2', '내 도구'), ...tools, makeRow(), el('h2', '기본 메뉴'), ...bases])
  if (held) (list.querySelector(`[data-at="${CSS.escape(held)}"]`) || box.querySelector('.back')).focus()
}
let detached = [] // 떼었지만 기록이 남은 페이지. 붙이기 화면을 열 때 읽는다
$('addpage').onclick = async () => { wanted = 'pagepick'; detached = await call('detachedPages').catch(() => []); if (wanted !== 'pagepick') return; drawPick(); enter($('pagepick')) }
quiet(call('pages').then(list => { pages = list; drawPages() }))
// 맡은 일과 마감. 교사가 적고 고치고 끝낸다. 마감과 같은 날의 학사일정은 받아 둔 것에서 찾아 곁들인다.
let duties = {list: [], year: null}, fixing = '', charging = false, chargeDraft // chargeDraft: 업무분장에 쓰다 만 글
// 새로 적던 것을 두고 적어 둔 것을 고치러 갔다가, 마치거나 그만두면 적던 것을 돌려놓는다. 맡은 일과 예약이 함께 쓴다
const setAside = form => { const kept = [...form.elements].map(n => [n, n.value, n.checked]); return () => { for (const [n, value, checked] of kept) Object.assign(n, {value, checked}) } }
let dutyBack, timedBack, timedNew = '' // timedNew: 다른 예약을 고치는 동안 옆에 둔 새 예약의 글
const clearDuty = () => { fixing = ''; $('duties').querySelector('.quick-duty').reset(); dutyBack?.(); dutyBack = null }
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
    line.append(name, ...(d.done ? [] : [act('맡기기', d, hand)]), act('고치기', d, () => { if (!fixing) dutyBack = setAside(form); fixing = d.id; $('duty').value = d.text; $('due').value = d.due; drawDuties(); $('duty').focus() }), act('지우기', d, () => change(call('dropDuty', d))),
      ...(d.done ? [el('small', `${day(d.done)} 끝냄`)] : d.due ? [el('small', `${date(d.due).toLocaleDateString('ko-KR', {month: 'long', day: 'numeric', weekday: 'short'})} · ${['오늘', '내일'][days] || (days > 0 ? `${days}일 남음` : `${-days}일 지남`)}`)] : []),
      ...(events.length ? [el('small', `같은 날 학사일정: ${events.join(', ')}`)] : []))
    return line
  }
  if (fixing && !duties.list.some(d => d.id === fixing)) clearDuty() // 고치던 일을 지웠다
  save.textContent = fixing ? '고쳐 적기' : '적어 두기'; stop.hidden = !fixing
  box.querySelector('header b').textContent = `남은 일 ${left.length}개`
  const groups = new Map(), old = el('details'); for (const d of left) groups.set(group(d), [...(groups.get(group(d)) || []), d])
  old.append(el('summary', `끝낸 일 ${done.length}개`), ...done.map(row)); old.open = box.querySelector('details')?.open
  const list = box.querySelector('.list'), held = list.contains(document.activeElement) && (document.activeElement.dataset.at || 'summary') // 다시 그려도 보던 일의 같은 단추에 초점을 남긴다
  list.replaceChildren(...[...(left.length ? [...groups].flatMap(([name, list]) => [el('h2', name), ...list.map(row)]) : [el('p', done.length ? '남은 일이 없습니다.' : '아직 적어 둔 일이 없습니다. 위에 맡은 일과 마감을 적으면 날짜순으로 모입니다.')]), ...(done.length ? [old] : [])])
  if (held) { const to = list.querySelector(held === 'summary' ? held : `[data-at="${held}"]`); (to?.checkVisibility() ? to : list.querySelector('summary') || box.querySelector('.back')).focus({preventScroll: true}) }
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
  const form = $('duties').querySelector('.quick-duty'), clear = () => { clearDuty(); drawDuties() }
  form.onsubmit = event => { event.preventDefault(); const save = form.querySelector('button'); if (save.disabled) return; save.disabled = true; quiet(call('keepDuty', {...(fixing && {id: fixing}), text: $('duty').value, due: $('due').value}).then(() => { clearDuty(); $('duty').focus(); return showDuties() }).finally(() => { save.disabled = false })) }
  form.querySelector('.folder').onclick = clear
  const box = $('duties').querySelector('.charge'), write = box.querySelector('form'), [save, stop] = write.querySelectorAll('.row button'), [table, find, rows] = ['.table', '[type=search]', '.rows'].map(s => write.querySelector(s)), open = box.querySelector('header button')
  const close = () => { charging = false; chargeDraft = undefined; saveDrafts(); find.hidden = rows.hidden = true; rows.replaceChildren(); find.value = ''; drawCharge(); open.focus() }
  open.onclick = () => { charging = true; $('charge').value = chargeDraft ?? duties.charge ?? ''; drawCharge(); $('charge').focus() }
  write.onsubmit = event => { event.preventDefault(); if (save.disabled) return; save.disabled = true; quiet(call('keepCharge', $('charge').value).then(async () => { duties = await call('duties'); close() }).finally(() => { save.disabled = false })) }
  $('charge').oninput = () => { chargeDraft = $('charge').value; saveDrafts() }
  stop.onclick = close
  // 업무분장표는 이 PC에서 읽는다. 누른 줄만 쓰던 글 뒤에 붙고, 동료의 줄은 어디에도 적지 않는다.
  table.onclick = () => { table.disabled = true; table.textContent = '읽는 중'; quiet(call('readCharge').then(list => {
    if (!list || !charging) return // 읽는 동안 닫았다
    rows.replaceChildren(...list.map(({place, name, text}) => { const line = el('button', '', {type: 'button', onclick: () => { $('charge').value = [$('charge').value.trim(), [place, text].filter(Boolean).join('\n')].filter(Boolean).join('\n\n'); line.disabled = true; $('charge').oninput() } }); line.append(el('b', [place, name].filter(Boolean).join(' · ')), el('small', text)); return line }), el('p', '찾는 이름이나 부서가 없습니다.', {hidden: true})) // 목록이 길어 돌아가기는 위에 둔다
    find.hidden = rows.hidden = false; find.value = ''; find.focus()
  }).finally(() => { table.disabled = false; table.textContent = '업무분장표에서 고르기' })) }
  find.oninput = () => { const lines = [...rows.querySelectorAll('button')]; for (const line of lines) line.hidden = !line.textContent.replace(/\s/g, '').includes(find.value.replace(/\s/g, '')); rows.lastChild.hidden = lines.some(line => !line.hidden) }
  find.onkeydown = event => { if (event.key === 'Enter') event.preventDefault() } // 찾는 말에서 Enter가 적어 두기를 누르지 않게 한다
  $('term').onclick = () => { wanted = 'duties'; quiet(showDuties()) }
}
// 예약한 일. 때는 엔진의 예약이 재고, 때가 되면 적어 둔 글로 새 일을 연다. 짜임은 맡은 일 화면을 따른다.
let timed = [], retiming = '', unarmed = false, binding = [] // binding: 지금 적는 예약에 붙인 파일과 폴더의 경로
const tailOf = p => p.split(/[\\/]/).filter(Boolean).at(-1) || p
const timedKey = () => JSON.stringify([timed, unarmed, works.filter(w => w.timed).map(w => w.id).sort()]) // 목록에 보이는 것이 달라졌는지 견준다
function drawTimed() {
  const box = $('timed'), form = box.querySelector('form'), [save, stop] = form.querySelectorAll('.end button'), kind = $('tkind').value
  const show = (id, on) => { $(id).hidden = !on; const label = form.querySelector(`label[for=${id}]`); if (label) label.hidden = !on }
  const every = kind === 'every'
  $('tdays').hidden = !['weekly', 'every'].includes(kind); $('tgap').hidden = !every; $('tevery').required = $('tuntil').required = every; $('tpass').hidden = !every
  show('tday', kind === 'monthly'); show('tuntil', every); show('tend', kind !== 'once'); $('tshort').hidden = kind !== 'monthly' || !['29', '30'].includes($('tday').value); form.querySelector('label[for=ttime]').textContent = every ? '시작 시각' : '시각'
  $('tpaths').replaceChildren(...binding.map(p => { const item = el('li', tailOf(p), {title: p}); item.append(el('button', '빼기', {type: 'button', ariaLabel: `${tailOf(p)} 빼기`, onclick: () => { binding = binding.filter(x => x !== p); drawTimed(); $('tfiles').focus() }})); return item }))
  $('tfreshly').hidden = !binding.length || kind === 'once'; $('tfresh').disabled = every; if (every) $('tfresh').checked = true // 몇 분마다 같은 파일을 다시 넣지 않는다
  $('tdate').hidden = $('tdate').previousElementSibling.hidden = kind !== 'once'; $('tdate').required = kind === 'once'
  save.textContent = retiming ? '고쳐 두기' : '예약하기'; stop.hidden = !retiming
  const on = timed.filter(s => s.on && (s.next || s.kind === 'once')), act = (text, s, onclick) => { const button = el('button', text, {type: 'button', onclick, ariaLabel: `${s.name} ${text}`}); button.dataset.at = `${s.id}/${text}`; return button }
  const change = job => quiet(job.catch(() => {}).then(showTimed)), when = at => new Date(at).toLocaleString('ko-KR', {month: 'long', day: 'numeric', weekday: 'short', hour: 'numeric', minute: '2-digit'})
  const edit = s => { if (!retiming) { timedNew = $('tdo').value; const back = setAside(form), paths = binding; timedBack = () => { back(); binding = paths } } retiming = s.id; $('tdo').value = s.text; $('tagent').value = s.agent || ''; $('tkind').value = s.kind; $('ttime').value = s.time; $('tdate').value = s.date; $('tday').value = s.day || 1; $('tunit').value = s.every && s.every % 60 === 0 ? 60 : 1; $('tevery').value = s.every / $('tunit').value || ''; $('tuntil').value = s.until || ''; $('tend').value = s.end || ''; binding = [...s.paths || []]; $('tfresh').checked = Boolean(s.fresh); $('twith').checked = s.with; $('tprotect').checked = s.protect; for (const day of $('tdays').querySelectorAll('input')) day.checked = s.days.includes(Number(day.value)); drawTimed(); $('tdo').focus() }
  const row = s => {
    const line = el('div'), name = el('label'), past = !s.next, last = (s.runs || []).findLast(run => works.some(w => w.id === run.work)), ran = past && (s.end || s.runs?.some(run => new Date(run.at) >= new Date(`${s.date}T${s.time}`)))
    const status = s.needsReview
      ? `${s.on ? '' : '꺼 둠 · '}확인 필요 · 고치기를 눌러 ${past ? '새 시간을 정하고 확인해 주세요' : s.on ? '확인하면 다시 돕니다' : '확인해 주세요'}`
      : past ? ran ? '끝남' : s.on ? '차례를 기다림' : '하지 않음' : s.on ? `다음 ${s.kind === 'every' ? when(s.next) : new Date(s.next).toLocaleDateString('ko-KR', {month: 'long', day: 'numeric', weekday: 'short'})}` : '꺼 둠'
    const check = el('input', '', {type: 'checkbox', checked: s.on, disabled: past, onchange: () => change(call('toggleTimed', {id: s.id, on: check.checked}))})
    check.setAttribute('aria-label', `${s.name} 켜기`); check.dataset.at = s.id; name.append(check, el('b', s.name))
    line.append(name, ...(last ? [act('지난 결과', s, () => { leave(); choose(last.work) })] : [el('span')]), act('고치기', s, () => edit(s)), act('지우기', s, () => change(call('dropTimed', s))),
      el('small', `${s.told} · ${status}${last ? ` · 지난번 ${when(last.at)}` : ''}${s.paths?.length ? ` · ${s.paths.map(tailOf).join(', ')}${s.fresh ? '에 새 파일이 있을 때만' : ' 붙임'}` : ''}${s.agent ? ` · ${faceOf(s.agent)?.name || '지운 에이전트'}에게 맡김` : ''}${s.with ? ' · 학교 양식과 자료, 지난 대화도 봄' : ''}${s.protect ? '' : ' · 개인정보 보호 끔'}`),
      ...(s.gone?.length ? [el('small', `${s.gone.map(tailOf).join(', ')}: 이 PC에서 찾지 못했습니다. 고치기를 눌러 다시 붙여 주세요.`, {className: 'gone'})] : []))
    return line
  }
  if (retiming && !timed.some(s => s.id === retiming)) { clearTimed(); return drawTimed() }
  box.querySelector('header b').textContent = `켜 둔 일 ${on.length}개` + (unarmed && on.length ? ' · 이 시간에 시작하도록 예약하지 못했습니다. 아테나를 다시 켜 주세요.' : '')
  const list = box.querySelector('.list'), held = list.contains(document.activeElement) && document.activeElement.dataset.at
  list.replaceChildren(...(timed.length ? timed.map(row) : [el('p', '아직 예약한 일이 없습니다. 왼쪽에 할 일과 시각을 적으면 그때 아테나가 맡아 합니다.')]))
  box.dataset.key = timedKey()
  if (held) (list.querySelector(`[data-at="${held}"]`) || box.querySelector('.back')).focus()
}
const clearTimed = () => { retiming = ''; binding = []; $('timed').querySelector('form').reset(); timedBack?.(); timedBack = null; saveDrafts() }
$('tdo').addEventListener('input', () => saveDrafts())
// 예약한 일이 돌거나 밖에서 바뀌면 열어 둔 목록도 맞춘다. 고치던 예약이 지워졌으면 쓰던 글은 새로 적는 글로 남긴다.
// 일이 한 걸음 나갈 때마다 불리므로 바뀐 것이 없으면 다시 그리지 않는다. 다시 그리면 보던 자리가 초점이 있는 단추로 넘어간다.
const renewTimed = () => { if ($('timed').open) quiet(call('timed').then(got => { timed = got.list; unarmed = got.unarmed; if (timedKey() === $('timed').dataset.key) return; if (!timed.some(s => s.id === retiming)) retiming = ''; drawTimed() })) }
const showTimed = async () => {
  const [got, team] = await Promise.all([call('timed'), call('agents')]), was = $('tagent').value; timed = got.list; unarmed = got.unarmed; agents = team
  $('tagent').replaceChildren(el('option', '아테나', {value: ''}), ...agents.map(a => el('option', faceOf(a.seat)?.name || a.title, {value: a.seat}))); $('tagent').value = agents.some(a => a.seat === was) ? was : ''
  if ($('timed').open || wanted === 'timed') drawTimed()
  enter($('timed'))
}
{
  const form = $('timed').querySelector('form'), clear = () => { clearTimed(); drawTimed() }, bind = files => quiet(files.then(list => { binding = [...new Set([...binding, ...list])]; drawTimed() }))
  $('tday').append(...Array.from({length: 31}, (_, n) => el('option', n === 30 ? '말일' : `${n + 1}일`, {value: n + 1})))
  $('tkind').onchange = () => {
    if ($('tkind').value === 'every') { // 학교 일에 맞는 때를 먼저 적어 둔다
      if (!$('tevery').value) $('tevery').value = 30
      if (!$('ttime').value) $('ttime').value = '08:00'
      if (!$('tuntil').value) $('tuntil').value = '17:00'
      if (!$('tdays').querySelector(':checked')) for (const day of $('tdays').querySelectorAll('input')) day.checked = day.value >= 1 && day.value <= 5
    }
    drawTimed()
  }
  $('tday').onchange = drawTimed
  $('tfiles').onclick = () => bind(call('bindTimed', {})); $('tfolder').onclick = () => bind(call('bindTimed', {folder: true}))
  $('timed').ondrop = event => { const list = dropped(event.dataTransfer); if (list.length) bind(call('bindTimed', {files: list})) }
  form.onsubmit = async event => {
    event.preventDefault(); const save = form.querySelector('.end button'); if (save.disabled) return; save.disabled = true
    const old = timed.find(s => s.id === retiming), text = $('tdo').value.trim(), protect = $('tprotect').checked
    const ended = old?.kind === 'once' && new Date(`${old.date}T${old.time}`) <= new Date() // 때가 지나 끝난 한 번짜리만 새 시간으로 다시 켠다. 아직 오지 않은 것은 꺼 둔 대로 둔다
    const ask = {...(old && {id: old.id, on: old.on || ended}), text, agent: $('tagent').value, kind: $('tkind').value, time: $('ttime').value, date: $('tdate').value, days: [...$('tdays').querySelectorAll(':checked')].map(day => Number(day.value)), day: Number($('tday').value), every: $('tevery').value * $('tunit').value, until: $('tuntil').value, end: $('tend').value, paths: binding, fresh: $('tfresh').checked, with: $('twith').checked, protect}
    try {
      // 저장할 때 걸릴 것은 예약 전 확인을 열기 전에 알린다.
      if (ask.kind === 'weekly' && !ask.days.length) { $('tdays').querySelector('input').focus(); return notice('요일을 하나 이상 골라 주세요.') }
      if (ask.kind === 'once' && ask.on !== false && new Date(`${ask.date}T${ask.time}`) <= new Date()) { $('tdate').focus(); return notice('이미 지난 시간입니다. 앞으로 올 시간으로 정해 주세요.') }
      if (ask.kind === 'every' && !(ask.every >= 5 && ask.every <= 1440)) { $('tevery').focus(); return notice('5분에서 24시간 사이로 정해 주세요.') }
      if (ask.kind === 'every' && !(ask.until >= ask.time)) { $('tuntil').focus(); return notice('끝 시각을 시작 시각보다 뒤로 정해 주세요.') }
      if (ask.kind !== 'once' && ask.on !== false && ask.end && ask.end < dayKey(new Date())) { $('tend').focus(); return notice('이미 지난 날입니다. 끝나는 날을 뒤로 정해 주세요.') }
      const seen = protect ? await review({text, agent: ask.agent, files: []}, {scheduled: true, bound: binding.length > 0, hide: old?.hide?.slice(), free: old?.free?.slice()}) : {}
      if (!seen) return
      await call('keepTimed', {...ask, ...seen})
      clearTimed(); $('tdo').focus(); await showTimed()
    } catch { /* 알림은 이미 띄웠다 */ } finally { save.disabled = false; if (document.activeElement === document.body) save.focus() }
  }
  form.querySelector('.end .folder').onclick = clear
  $('later').onclick = () => { wanted = 'timed'; quiet(showTimed()) }
}
let looking = null, wing = 'forms' // 오른쪽에 보이는 양식, 학교 양식 화면의 세 자리(양식과 자료, 내 서식, 서식 마켓) 가운데 연 곳
async function showForms(again) {
  if (!again) { wanted = 'forms'; wing = 'forms' }
  const box = $('forms')
  if (again && !box.open) return
  for (const tab of box.querySelectorAll('[data-wing]')) tab.setAttribute('aria-current', tab.dataset.wing === wing)
  box.querySelector('.stand').hidden = wing === 'forms'; box.querySelector('section').hidden = wing !== 'forms'
  if (wing !== 'forms') { box.querySelector('header').hidden = box.querySelector('iframe').hidden = true; return showStand() }
  quiet(drawShelf(true)) // 양식을 넣고 뺐으면 입력칸의 수도 맞춘다
  const all = await call('forms'), list = all.filter(f => !f.pending), [head, drop] = box.querySelector('header').children
  if (again && !box.open || wing !== 'forms') return
  const key = f => (f.shared ? '공통 자료/' : '') + f.name, seen = list.find(f => key(f) === looking) // 양식과 공통 자료는 이름이 같을 수 있다
  if (!seen) { looking = null; box.querySelector('iframe').hidden = true }
  const row = form => {
    const name = roomRow(shownName(form.name), '', key(form) === looking, () => quiet(lookAt(form.name, form.shared)))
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
  fill(box.querySelector('.list'), all.length ? [...(pending.length ? [el('h2', '넣기 전 확인'), ...pending] : []), ...(forms.length ? [el('h2', '넣어 둔 양식')] : []), ...forms.map(row), ...(shared.length ? [el('h2', '공통 자료'), ...shared.map(row)] : [])] : [el('p', '아직 넣은 양식이 없습니다. 맞는 양식이 없는 문서는 “내 서식”에서 고른 모양으로 만듭니다.')])
  box.querySelector('header').hidden = !seen; head.textContent = seen ? shownName(seen.name) : ''; drop.disabled = false // 제목에 보이는 것만 뺀다
  drop.onclick = () => { drop.disabled = true; quiet(call('dropForm', {name: seen.name, shared: seen.shared}).finally(() => showForms(true))) }
  enter(box)
  if (!looking && list.length) quiet(lookAt(list[0].name, list[0].shared))
}
for (const tab of $('forms').querySelectorAll('[data-wing]')) tab.onclick = () => { turnAway(); openWing(tab.dataset.wing) }
const openWing = (to, one = null) => {
  if (to !== 'forms') { looking = null; $('forms').querySelector('iframe').onload = null } // 늦게 열린 양식이 다른 자리에 나타나지 않게 하고, 돌아오면 첫 양식부터 다시 연다
  wing = to; Object.assign(rack, {one, hue: '', say: '', top: 0, stall: null, adding: false, sharing: false, was: null}); quiet(showForms(true))
}

// 맞는 학교 양식이 없는 문서(일지, 기준표, 명단, 안내문)의 모양을 견본 그림으로 고른다. 내 서식과 마켓이 같은 짜임이다.
// one: 크게 보는 서식의 번호. kind: 견본 문서의 종류. top: 목록으로 돌아올 자리(null이면 보던 자리). aim: 다시 그린 뒤 키보드 초점을 둘 것(data-key). by: 마켓에 올린 사람으로 적은 이름. stall: 받아 온 마켓의 목록이나 못 받은 까닭(closed면 마켓을 아직 열지 않았다). was: 방금 바꾸기 전에 쓰던 서식.
const rack = {one: null, kind: 'notice', hue: '', say: '', top: 0, aim: '', by: '', stall: null, adding: false, sharing: false, was: null}
async function showStand() {
  const box = $('forms').querySelector('.stand'), here = wing, shop = here === 'market'
  if (shop && !rack.stall) {
    drawStand(box, [standNote(MARKET), el('p', '마켓을 불러오는 중입니다.', {className: 'lead'})])
    const got = await call('market').catch(error => error)
    if (wing !== here || !$('forms').open) return
    rack.stall = got
  }
  const {list: mine, now, kinds, whys} = await call('papers'); rack.whys = whys
  if (wing !== here || !$('forms').open) return
  if (shop && rack.stall.closed) return drawStand(box, [standNote(MARKET), emptyStand('서식 마켓을 준비하고 있습니다', '마켓이 열리면 여기에 다른 선생님의 서식이 보입니다. 내 서식은 지금 만들어 쓸 수 있습니다.', ['다시 불러오기', () => openWing('market')], ['내 서식 보기', () => openWing('mine')])])
  if (shop && !Array.isArray(rack.stall)) return drawStand(box, [standNote(MARKET), emptyStand('마켓을 불러오지 못했습니다', '인터넷이 되는지 보고 다시 해 주세요. 받아 둔 서식은 그대로 쓸 수 있습니다.', ['다시 불러오기', () => openWing('market')], ['내 서식 보기', () => openWing('mine')])])
  const papers = shop ? rack.stall.map(p => ({...p, own: mine.find(own => own.key === String(p.id))})) : [...mine].sort((a, b) => (b.id === now) - (a.id === now)).map(p => ({...p, own: p}))
  if (shop && !papers.length) return drawStand(box, [standNote(MARKET), emptyStand('아직 올라온 서식이 없습니다', '만들어 쓰는 서식이 있으면 처음으로 나눠 주세요.', ['내 서식에서 고르기', () => openWing('mine')])])
  const found = sifted(papers), list = found.some(p => p.id === rack.one) ? found : papers, at = list.findIndex(p => p.id === rack.one) // 거른 목록에서 열었으면 이전과 다음도 거른 것 안에서 넘긴다
  if (at >= 0) onePaper(box, list, at, now, kinds, shop)
  else { rack.one = null; allPapers(box, papers, now, kinds, shop) }
}
const MARKET = '다른 선생님이 나눈 문서 모양입니다. 제목, 색, 글꼴, 표 선만 받고, 견본의 글은 보기입니다.'
const sifted = papers => papers.length >= MANY ? sift(papers, rack) : papers
const standNote = text => el('p', text, {className: 'lead'})
const link = (label, onclick) => el('button', label, {type: 'button', className: 'link', onclick})
const emptyStand = (title, text, ...acts) => { const box = el('div', '', {className: 'empty'}); box.append(el('h2', title), el('p', text), ...acts.map(([label, act]) => link(label, act))); return box }
// 다시 그려도 키보드 초점은 정해 둔 곳(rack.aim)이나 누른 것에 남긴다. 없어졌으면 이 자리의 이름에 둔다.
function drawStand(box, parts) {
  const at = document.activeElement, held = at === document.body || box.contains(at), key = rack.aim || box.contains(at) && at.dataset.key
  rack.aim = ''
  box.replaceChildren(...parts); enter($('forms'))
  if (held) (key && box.querySelector(`[data-key="${CSS.escape(key)}"]`) || $('forms').querySelector('[data-wing][aria-current=true]')).focus({preventScroll: true})
}
// 견본 하나의 틀. 화면에 들어올 때 채운다.
function shotOf(paper, kind, shop) {
  const shot = el('span', '', {className: 'shot'}); shot.ask = {kind, ...(shop ? {look: paper.look} : {id: paper.id})}
  return shot
}
let printing = false
const wantShots = new Set(), sizing = new ResizeObserver(list => { for (const {target, contentRect: {width}} of list) target.style.setProperty('--fit', width / 794) }) // 견본의 한 쪽은 210mm(794px)다
const seeing = new IntersectionObserver(list => { for (const {target, isIntersecting} of list) if (isIntersecting) wantShots.add(target); else wantShots.delete(target); quiet(printShots()) }, {rootMargin: '300px'})
// 만드는 데 시간이 걸려(처음 한 번, 여섯에 3초쯤) 보이는 것부터 여섯씩 한꺼번에 만든다.
async function printShots() {
  if (printing) return
  printing = true
  try {
    for (;;) {
      for (const shot of wantShots) if (!shot.isConnected) wantShots.delete(shot)
      const [first] = wantShots; if (!first) break
      const {kind} = first.ask, some = [...wantShots].filter(shot => shot.ask.kind === kind).slice(0, 6)
      for (const shot of some) { wantShots.delete(shot); seeing.unobserve(shot) }
      let pages
      try { pages = await call('viewPapers', {kind, list: some.map(({ask: {id, look}}) => ({id, look}))}) } catch { return stopShots() }
      some.forEach((shot, n) => shot.replaceChildren(el('iframe', '', {sandbox: '', title: '', tabIndex: -1, ariaHidden: 'true', inert: true, srcdoc: cover(pages[n])})))
    }
  } finally { printing = false }
}
// 한 번 못 만들면 나머지도 그렇기 쉬워 멈추고, 다시 해 볼 곳을 하나 둔다.
function stopShots() {
  wantShots.clear(); seeing.disconnect()
  const told = el('p', '견본을 만들지 못했습니다. ', {className: 'lead'}); told.append(link('다시 만들기', () => quiet(showStand())))
  $('forms').querySelector('.stand .top')?.after(told)
}
const watchShots = box => { for (const shot of box.querySelectorAll('.shot')) { seeing.observe(shot); sizing.observe(shot) } }
const kindRow = kinds => { const row = el('div', '', {className: 'kinds', role: 'group', ariaLabel: '견본 문서'}); row.append(el('span', '견본 문서'), ...Object.entries(kinds).map(([id, name]) => el('button', name, {type: 'button', ariaPressed: String(id === rack.kind), onclick: () => { rack.kind = id; quiet(showStand()) }}))); row.querySelectorAll('button').forEach((b, n) => { b.dataset.key = 'kind' + n }); return row }
function allPapers(box, papers, now, kinds, shop) {
  const bar = el('div', '', {className: 'bar'}), grid = el('div', '', {className: 'grid'}), top = el('div', '', {className: 'top'}), many = papers.length >= MANY
  let right = ''
  const draw = () => {
    const found = sifted(papers)
    grid.replaceChildren(...found.map(p => {
      const card = el('button', '', {type: 'button', onclick: () => { rack.top = box.scrollTop; rack.one = p.id; rack.aim = 'name'; quiet(showStand().then(() => { box.scrollTop = 0 })) }}), used = p.own?.id === now
      card.dataset.key = 'paper' + p.id; card.classList.toggle('now', used)
      card.append(shotOf(p, rack.kind, shop), el('b', p.name), el('small', [used ? '지금 쓰는 서식' : shop && p.own ? '받은 서식' : '', shop ? p.by && `${p.by} 올림` : !used && p.about].filter(Boolean).join('. ')))
      return card
    }), ...(found.length ? [] : [emptyStand('맞는 서식이 없습니다', '다른 말이나 색으로 찾아보세요.', ['모두 보기', () => { rack.hue = rack.say = ''; quiet(showStand()) }])]))
    watchShots(grid)
  }
  bar.append(kindRow(kinds))
  if (many) {
    const hues = el('div', '', {className: 'hues', role: 'group', ariaLabel: '제목 색'}), find = el('input', '', {type: 'search', value: rack.say, placeholder: '이름, 색, 글꼴로 찾기', ariaLabel: '서식 찾기', oninput: () => { rack.say = find.value; draw() }}); find.dataset.key = 'find'
    const hue = (name, label) => { const b = el('button', name ? '' : '모든 색', {type: 'button', title: label, ariaLabel: label, ariaPressed: String(rack.hue === name), onclick: () => { rack.hue = name; quiet(showStand()) }}); b.dataset.key = 'hue' + name; if (name) b.style.setProperty('--hue', HUES[name]); return b }
    hues.append(hue('', '모든 색'), ...Object.keys(HUES).map(name => hue(name, name))); bar.append(hues); right = find
  }
  const tools = el('span'); tools.append(right, ...(shop ? [] : [addPaper()])); top.append(standNote(shop ? MARKET : '맞는 학교 양식이 없을 때 새 문서를 여기서 고른 모양으로 만듭니다.'), tools)
  const to = rack.top ?? box.scrollTop; rack.top = null
  draw(); drawStand(box, [top, bar, grid]); box.scrollTop = to
}
// 서식을 늘리는 세 가지 길
function addPaper() {
  const box = el('div', '', {className: 'add'}), menu = el('div', '', {hidden: !rack.adding}), open = el('button', '서식 더하기', {type: 'button', ariaExpanded: String(rack.adding), onclick: () => { rack.adding = !rack.adding; menu.hidden = !rack.adding; open.ariaExpanded = String(rack.adding) }}); open.dataset.key = 'add'
  const way = (label, text, act) => { const b = el('button', '', {type: 'button', onclick: () => { rack.adding = false; act(b) }}); b.append(el('b', label), el('small', text)); return b }
  menu.append(
    way('말로 만들기', '바라는 모양을 적으면 아테나가 만듭니다.', () => { leave(); $('new').onclick(); jot('우리 학교 문서에 쓸 서식을 새로 만들어 줘. 바라는 모양은 ') }),
    way('쓰던 문서나 서식 파일 넣기', '한글 문서에서는 색, 글꼴, 표 선만 본뜹니다. 글은 가져오지 않습니다.', b => { b.disabled = true; quiet(call('takePaper').then(got => { if (!got) return; notice([`“${got.name}” 서식을 넣어 두었습니다.`, ...got.notes].join(' ')); rack.one = got.id }).finally(showStand)) }),
    way('마켓에서 받기', '다른 선생님이 나눈 서식을 봅니다.', () => openWing('market')))
  const fold = () => { rack.adding = false; menu.hidden = true; open.ariaExpanded = 'false' }
  box.addEventListener('focusout', event => { if (!box.contains(event.relatedTarget)) fold() }); box.addEventListener('keydown', event => { if (event.key !== 'Escape' || menu.hidden) return; event.preventDefault(); event.stopPropagation(); fold(); open.focus() })
  box.append(open, menu); return box
}
function onePaper(box, papers, at, now, kinds, shop) {
  const paper = papers[at], {own} = paper, used = own?.id === now, top = el('div', '', {className: 'top'}), pair = el('div', '', {className: 'pair'}), side = el('div'), acts = el('div', '', {className: 'acts'})
  const go = to => { rack.one = to; rack.was = null; rack.sharing = false; quiet(showStand()) }, step = (label, by) => { const b = el('button', label, {type: 'button', className: 'link', disabled: !papers[at + by], onclick: () => go(papers[at + by].id)}); b.dataset.key = label; return b }
  const near = el('span'); near.append(step('이전 서식', -1), step('다음 서식', 1)); top.append(link(shop ? '← 서식 마켓' : '← 내 서식', () => { rack.aim = 'paper' + paper.id; go(null) }), near)
  const use = async id => { await call('setPrefs', {paper: id}); rack.was = now; rack.aim = 'undo' }, busy = (act, aim) => { for (const b of side.querySelectorAll('.acts button')) b.disabled = true; rack.aim = aim; quiet(act().finally(showStand)) }, take = () => call('getPaper', {id: paper.id})
  const main = (label, act) => { const b = el('button', label, {type: 'button', className: 'main', onclick: () => busy(act, 'main')}); b.dataset.key = 'main'; return b }
  if (used) {
    const told = el('p', '다음 새 문서부터 이 모양으로 만듭니다. ', {role: 'status'}); if (rack.was && rack.was !== now) { const undo = link('되돌리기', () => quiet(call('setPrefs', {paper: rack.was}).then(() => { rack.was = null; rack.aim = 'main' }).finally(showStand))); undo.dataset.key = 'undo'; told.append(undo) } acts.append(told)
  } else acts.append(own ? main('이 서식 쓰기', () => use(own.id)) : main('받아서 쓰기', async () => use((await take()).id)), ...(own ? [] : [link('내 서식에 담기만', () => busy(() => take().then(() => notice('내 서식에 담았습니다.')), 'main'))]), el('p', `${own ? '누르면' : '받아서 쓰면'} 다음 새 문서부터 이 모양으로 만듭니다. 이미 만든 문서는 그대로입니다.`))
  const extra = el('div', '', {className: 'acts'})
  if (shop) extra.append(link('나누기 규칙', () => quiet(call('paperRules'))), link('신고하기', () => { rack.sharing = !rack.sharing; quiet(showStand().then(() => box.querySelector('form select')?.focus())) }), ...(rack.sharing ? [flagForm(paper)] : []))
  if (!shop && paper.mine) extra.append(link('파일로 내보내기', () => quiet(call('givePaper', {id: paper.id}).then(done => done && notice('서식 파일을 저장했습니다. 받은 분은 아테나의 “내 서식”에서 “서식 더하기”로 넣습니다.')))), ...(paper.from ? [] : [link('마켓에 올리기', () => { rack.sharing = !rack.sharing; quiet(showStand().then(() => box.querySelector('form input')?.focus())) })]), link('빼기', () => busy(() => call('dropPaper', {id: paper.id}), 'name')), ...(rack.sharing ? [shareForm(paper), el('p', `사람이나 학교의 이름, 광고, 욕설이 있으면 싣지 않습니다. 서식의 이름과 설명은 대화에서 “서식 ‘${paper.name}’의 이름을 바꿔 줘”처럼 말해 고칩니다.`), link('나누기 규칙', () => quiet(call('paperRules')))] : []))
  const faces = [...new Set([paper.look.label, paper.look.body])].join(', ')
  const shots = el('div', '', {className: 'shots', role: 'group', ariaLabel: '다른 문서에 입힌 모습'}); shots.append(...Object.entries(kinds).map(([id, name]) => { const b = el('button', '', {type: 'button', ariaPressed: String(id === rack.kind), onclick: () => { rack.kind = id; quiet(showStand()) }}); b.dataset.key = 'shot' + id; b.append(shotOf(paper, id, shop), el('small', name)); return b }))
  const title = el('h2', paper.name, {tabIndex: -1}); title.dataset.key = 'name'
  side.append(title, ...(paper.about ? [el('p', paper.about)] : []), el('p', `글꼴은 ${faces}.${shop && paper.by ? ` ${paper.by} 올림.` : ''}`), acts, ...(extra.childElementCount ? [extra] : []), el('h3', '다른 문서에 입힌 모습'), shots)
  const big = el('figure'); big.append(shotOf(paper, rack.kind, shop), el('figcaption', '한글에서 열면 쪽과 줄이 나뉘는 곳이나 일부 모양이 다를 수 있습니다.')); pair.append(big, side)
  drawStand(box, [top, pair]); watchShots(pair)
}
// 올린 사람으로 보일 이름만 묻는다. 무엇이 나가는지는 앱의 확인 창이 보인다.
function shareForm({id}) {
  const form = el('form'), by = el('input', '', {maxLength: 12, placeholder: '올린 사람(적지 않아도 됩니다)', ariaLabel: '마켓에 올린 사람으로 보일 이름', value: rack.by, oninput: () => { rack.by = by.value }}), go = el('button', '올리기')
  form.append(by, go)
  form.onsubmit = event => { event.preventDefault(); go.disabled = true; quiet(call('sharePaper', {id, by: by.value.trim()}).then(sent => { if (!sent) return; rack.sharing = false; notice('서식을 보냈습니다. 확인을 거쳐 마켓에 실립니다.'); return showStand() }).finally(() => { go.disabled = false })) }
  return form
}
function flagForm({id}) {
  const form = el('form'), why = el('select', '', {ariaLabel: '신고하는 까닭'}), go = el('button', '신고 보내기')
  why.append(...Object.entries({'': '까닭을 골라 주세요', ...rack.whys}).map(([value, label]) => el('option', label, {value}))); why.required = true
  form.append(why, go)
  form.onsubmit = event => { event.preventDefault(); go.disabled = true; quiet(call('flagPaper', {id, why: why.value}).then(() => { rack.sharing = false; notice('신고를 보냈습니다. 살펴보고 규칙에 어긋나면 내립니다.'); return showStand() }).finally(() => { go.disabled = false })) }
  return form
}
const settleFrame = frame => { const inside = frame.contentDocument; inside.head.append(Object.assign(inside.createElement('style'), {textContent: '* { scrollbar-width: thin; scrollbar-color: #838b88 transparent; }'})); inside.addEventListener('keydown', event => { if (event.key === 'Escape') back() }); inside.addEventListener('click', event => { event.preventDefault(); const tab = event.target.closest('[data-sheet]'); if (tab) flip(frame, tab.dataset.sheet) }); fitFrame(frame) }
const lookAt = (name, shared = false) => lookForm((shared ? '공통 자료/' : '') + name, () => call('viewForm', {name, shared}))
async function lookForm(mine, read) {
  const frame = $('forms').querySelector('iframe')
  looking = mine; frame.onload = null; frame.hidden = true; quiet(showForms(true))
  const html = await read()
  if (looking !== mine) return
  frame.onload = () => settleFrame(frame)
  frame.srcdoc = html
}
// 학생 명단. 파일을 읽은 것을 먼저 보이고, 교사가 넣으라고 한 것만 넣는다. 고른 명단의 이름은 오른쪽에 보인다.
let listing = null, read = null
const rosterName = list => [list.name, list.group].filter(Boolean).join(', ') // 파일 이름이 같은 다른 반 명단이 있다
async function showRoster(again) {
  if (!again) { wanted = 'roster'; read = null }
  const {lists, words, broken} = await call('roster'), box = $('roster'), [head, drop] = box.querySelector('header').children, page = box.querySelector('article')
  if (again && !box.open) return
  const seen = read || lists.find(l => l.id === listing) || lists[0]
  listing = seen?.id
  const row = list => roomRow(list.name, `${list.group ? list.group + ', ' : ''}${list.people.length}명, ${list.year}학년도${list.old ? '. 지난 학년도 명단입니다. 올해 것을 넣고 이것은 빼 주세요.' : new Date(list.at).getMonth() === 1 ? ' 2월에 넣음' : ''}`, list === seen, () => { read = null; listing = list.id; quiet(showRoster(true)) })
  const word = text => { const line = el('div', text), out = el('button', '빼기', {type: 'button', className: 'folder', ariaLabel: `${text} 빼기`, onclick: () => quiet(call('rosterWord', {word: text, on: false}).finally(() => showRoster(true)))}); line.append(' ', out); return line }
  fill(box.querySelector('.list'), lists.length || words.length ? [...lists.map(row), ...(words.length ? [el('h2', '직접 넣은 말'), ...words.map(word)] : [])] : [el('p', broken ? '학생 명단 파일이 깨져 읽지 못했습니다. 넣어 두었던 명단과 직접 넣은 말을 다시 넣어 주세요. 명단부터 넣어야 합니다.' : '아직 넣은 명단이 없습니다.')])
  box.querySelector('header').hidden = page.hidden = !seen
  if (seen) {
    head.textContent = read ? `${seen.name}에서 ${seen.people.length}명을 읽었습니다. 맞으면 넣어 주세요.` : rosterName(seen)
    drop.textContent = read ? '이 명단 넣기' : '빼기'; drop.ariaLabel = read ? null : `${rosterName(seen)} 빼기`; drop.classList.toggle('main', Boolean(read)); drop.disabled = false
    drop.onclick = () => { drop.disabled = true; quiet((read ? call('keepRoster', {id: seen.id}).then(({replaced}) => { read = null; notice(`${replaced ? '같은 이름의 명단을 새것으로 바꿨습니다. ' : ''}다음에 보낼 때부터 이 이름들을 가려 보냅니다. 이미 보낸 내용은 되돌릴 수 없습니다.`, false) }) : call('dropRoster', {id: seen.id, name: rosterName(seen)})).finally(() => showRoster(true))) }
    page.replaceChildren(...(seen.skipped?.length ? [el('p', `이름으로 읽지 못해 뺀 칸: ${seen.skipped.join(', ')}`), el('h2', '넣을 이름')] : []), seen.people.map(p => [p.no, p.name, p.number].filter(Boolean).join(' ')).join('\n'))
  }
  enter(box)
}
$('names').onclick = $('hidemore').onclick = () => quiet(showRoster())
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
function showBoard(focus = true) { pass(); board = false; paged = null; if (focus) leave() /* 켤 때는 그새 누른 메뉴 화면을 닫지 않는다 */; $('seek').hidden = true; $('seeker').setAttribute('aria-expanded', false); lookFor() // 오늘 화면에는 찾을 대화가 없어 찾기 칸을 닫는다
  choose(MAIN); board = true; draw(); quiet(loadBoard()); if (focus) $('board').querySelector('h1').focus() }
async function loadBoard() { quiet(arrivals.load()); const next = await call('today'); desk = next; loaded = Date.now(); if (board) drawBoard() }
const clockText = time => time.replace(/^0/, '')
const lessonText = l => `${l.lesson.period}교시 ${l.lesson.class} ${l.lesson.subject}`.trim()
const dateText = key => new Date(`${key}T00:00`).toLocaleDateString('ko-KR', {month: 'long', day: 'numeric', weekday: 'short'})
const parts = dayParts({el, call, quiet, dateText, clockText, desk: () => desk, works: () => works, reload: loadBoard, hand: text => handOver({text}), go: id => choose(id), waits: id => held.some(h => h.w.id === id)}) // 수업 메모, 이어 둘 것, 퇴근 전 정리
// 오늘 화면에서 바로 적는 마감. 저장하는 곳은 "맡은 일"과 같다.
const dueForm = el('form', '', {className: 'due', hidden: true}), [dueText, dueDay] = [el('input', '', {type: 'text', maxLength: 80, required: true, placeholder: '예: 학년 체험학습 정산', ariaLabel: '할 일'}), el('input', '', {type: 'date', max: '9999-12-31', required: true, ariaLabel: '마감 날짜'})]
dueForm.append(dueText, dueDay, el('button', '적어 두기'), el('button', '취소', {type: 'button', onclick: () => openDue(false)}))
dueForm.onkeydown = event => { if (event.key === 'Escape' && !event.isComposing) { event.stopPropagation(); openDue(false) } }
function openDue(on) { dueForm.hidden = !on; $('board').querySelector('.adddue').setAttribute('aria-expanded', on); if (on) dueText.focus(); else { dueForm.reset(); leaveDue() } }
// 적는 칸에 있던 초점만 단추로 옮긴다. 그 사이 다른 칸에 쓰기 시작했으면 건드리지 않는다.
function leaveDue() { const mine = dueForm.contains(document.activeElement) || document.activeElement === document.body; if (mine) document.activeElement.blur(); drawBoard(); if (mine) $('board').querySelector('.adddue').focus() }
dueForm.onsubmit = event => {
  event.preventDefault(); const save = dueForm.querySelector('button'); if (save.disabled) return; save.disabled = true
  const text = dueText.value.trim(), due = dueDay.value
  quiet(call('keepDuty', {text, due}).then(async () => { dueForm.reset(); dueForm.hidden = true; leaveDue(); await loadBoard(); notice(`${dateText(due)} 마감을 "맡은 일"에 적었습니다.`) }).finally(() => { save.disabled = false }))
}
// 끝낸 줄이 빠지면 다음 줄이 그 자리로 올라온다. 잇달아 눌러 다음 것까지 끝내지 않게 두 번째 누름은 버린다.
let finishing = 0
function finish(d, event) {
  if (event.detail > 1 || Date.now() - finishing < 700) return
  finishing = Date.now()
  const set = done => call('keepDuty', {id: d.id, done}).then(loadBoard)
  quiet(set(true).then(() => { finishing = Date.now(); if (document.activeElement === document.body) $('board').querySelector('.adddue').focus(); notice(`끝냈다고 표시했습니다: ${d.text}`, false, () => quiet(set(false)), '되돌리기') }))
}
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
  const before = at.timed && at.next && parts.next(at.next).past // 다음 수업의 지난 시간 메모
  if (before) more.replaceChildren(`지난 시간: ${before.text}`, link('수업 메모', () => parts.show(at.next)))
  const setup = desk ? parts.setup({ready: ready || clock?.error, year: desk.year, rosters: desk.rosters, duties: desk.duties}, SETUP) : {left: [], parts: []}, wrap = parts.wrap(ready)
  if (wrap.parts.length) more.append(link('퇴근 전 정리 보기', () => box.querySelector('.wrapup').scrollIntoView())) // 낮은 화면에서는 아래에 가려 있다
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
        const lesson = week.lessons.find(l => l.day === n + 1 && l.period === period && !l.gone); if (lesson) parts.lesson(cell, {day: key, lesson})
        return cell
      }))
      body.append(row)
    }
    table.append(thead, body); weekBox.push(table, el('small', `컴시간알리미가 ${when(clock.at)}에 받은 시간표`))
  } else if (ready) weekBox.push(el('p', '이번 주 시간표는 아직 받지 않았습니다.'))
  else if (desk) { const p = el('p', clock?.error || `${clock?.found ? '시간표에서 선생님 이름을 고르면' : '시간표를 연결하면'} 이번 주 수업과 다음 수업이 여기에 보입니다. `); p.append(link('시간표 열기', openClock)); weekBox.push(p) }
  if (desk?.unread) weekBox.push(el('p', desk.unread))
  if (setup.left.includes('clock')) weekBox.length = 0 // 아래 줄에서 넣는다
  weekBox.push(...setup.parts)
  // 오른쪽: 이번 주 학교 일정과 챙길 것.
  const sunday = new Date(monday); sunday.setDate(monday.getDate() + 6)
  const from = dayKey(monday) > today ? dayKey(monday) : today // 일요일에는 시간표처럼 다음 주를 보인다
  const events = (desk?.year?.events || []).filter(e => e.day >= from && e.day <= dayKey(sunday) && !PLAIN.includes(e.name))
  const row = (kind, name, note, button, fail) => { const box = el('div'); box.append(el('small', kind, {className: `kind${fail ? ' fail' : ''}`}), el('b', name), ...(note ? [el('small', note)] : []), ...(Array.isArray(button) ? [el('span', '', {className: 'acts'})] : button ? [button] : [])); if (Array.isArray(button)) box.lastChild.append(...button); for (const b of box.querySelectorAll('button')) b.ariaLabel ||= `${name} ${b.textContent}`; return box }
  const yearHead = el('h2', '이번 주 학교 일정'); yearHead.append(link('학사일정 열기', () => $('year').click()))
  const yearList = el('div'); yearList.append(...(!desk ? [] : !desk.year ? [el('p', desk ? '학사일정을 받아 두면 여기에 보입니다.' : '')] : events.length ? events.map(e => row(e.day === today ? '오늘' : dateText(e.day), e.name, [e.grades?.length && gradesOf(e), e.note].filter(Boolean).join(' · '))) : [el('p', '남은 학교 일정이 없습니다.')]))
  // 챙길 것: 선생님을 기다리는 것은 그 일로, 마감이 사흘 안인 맡은 일은 맡기기로, 오늘 예약한 일은 결과로 잇는다.
  const care = [], days = key => Math.round((new Date(`${key}T00:00`) - new Date(now).setHours(0, 0, 0, 0)) / 864e5)
  const dues = pick => {
    for (const d of (desk?.duties || []).filter(d => !d.done && d.due && (days(d.due) <= 3 || d.due <= wrap.until) && pick(d)).sort((a, b) => a.due.localeCompare(b.due))) {
      const n = days(d.due); care.push(row(n < 0 ? `마감 ${-n}일 지남` : ['오늘 마감', '마감 내일'][n] || `마감 ${n}일 남음`, d.text, `맡은 일 · ${dateText(d.due)}`, [link('끝냄', event => finish(d, event)), link('맡기기', () => handOver(d)), ...wrap.acts(d)], n < 0))
    }
  }
  for (const h of held) { const {w} = h, todo = todoOf(h); if (todo) care.push(row('기다리는 것', nameIn(w), todo, link('열어 보기', () => { if (w.id === MAIN) { lookIn('waits'); draw() } else choose(w.id) }), Boolean(h.failed))) }
  dues(d => days(d.due) <= 0) // 지난 마감과 오늘 마감은 굴리지 않아도 보이게 앞에 둔다
  // 끝났는데 아직 열어 보지 않은 일. 기다리는 것이나 예약한 일로 이미 보이는 일은 빼고, 최근 것 다섯까지.
  const listed = new Set([...held.map(h => h.w.id), ...works.filter(w => w.timed && dayKey(new Date(w.created)) === today).map(w => w.id)])
  for (const w of works.filter(w => !listed.has(w.id) && isNew(w)).slice(0, 5)) { listed.add(w.id); care.push(row('새 답', nameIn(w), day(w.updated), link('열어 보기', () => choose(w.id)), w.state === 'failed')) }
  // 오늘과 내일 바뀐 수업. 맡기기는 바뀐 것을 입력칸에 적어만 둔다.
  const near = [0, 1].map(k => { const d = new Date(now); d.setDate(d.getDate() + k); return [d.getMonth() + 1, d.getDate()].join() })
  if (ready) for (const week of clock.weeks) for (const l of week.lessons.filter(l => l.gone || l.from)) {
    const d = new Date(`${week.monday}T00:00`); d.setDate(d.getDate() + l.day - 1); const n = days(dayKey(d)), to = l.gone && movedTo(d, l, clock.weeks)
    if (n < 0 || n > 1 || to && near.includes(to.slice(0, 2).join())) continue // 오늘이나 내일로 옮겨 간 수업은 옮겨 온 쪽에서 한 번만 보인다
    const what = `${['오늘', '내일'][n]} ${l.period}교시 ${l.class} ${l.subject}`.trim(), how = to ? `${to[0]}월 ${to[1]}일 ${to[2]}교시로 옮겨 감` : l.gone ? '빠짐' : `${l.from[0]}월 ${l.from[1]}일 ${l.from[2]}교시에서 옮겨 옴`
    care.push(row('바뀐 수업', what, how, link('맡기기', () => handOver({text: `${what} 수업 ${how}.`}))))
  }
  dues(d => days(d.due) > 0)
  const later = (desk?.duties || []).filter(d => !d.done && d.due && days(d.due) > 3 && !(d.due <= wrap.until)).length
  for (const w of works.filter(w => w.timed && w.state !== 'working' && dayKey(new Date(w.created)) === today && !held.some(h => h.w.id === w.id))) care.push(row('예약한 일', w.title, w.state === 'failed' ? w.fail?.short || '끝내지 못함' : kept[w.state] || (isNew(w) ? '새 답' : '끝남'), link('결과 보기', () => choose(w.id)), w.state === 'failed'))
  // 마지막으로 보던 일. 앱을 켤 때 저절로 열지 않고(오늘이 먼저) 한 번 눌러 잇는다.
  const last = works.find(w => w.id === lastWork)
  if (last && !listed.has(last.id)) care.push(row('이어서 하기', last.title, `${day(last.updated)} 마지막으로 본 일`, link('열기', () => choose(last.id))))
  const careList = el('div'); careList.append(...(care.length ? care : [el('p', desk ? '지금은 챙길 것이 없습니다.' : '')]))
  const careHead = el('h2', '챙길 것'); careHead.append(el('button', '+ 마감 적기', {type: 'button', className: 'adddue', ariaExpanded: String(!dueForm.hidden), onclick: () => openDue(dueForm.hidden)}))
  if (later) careList.append(el('p', '', {className: 'later'})), careList.lastChild.append(link(`그 뒤의 마감 ${later}개 보기`, () => $('term').click()))
  // 작년 이맘때. 이름을 누르면 열리고, 다시 만들기는 문서를 새 일의 자료로 넣고 할 말을 적어만 둔다. 기록이 없으면 제목도 보이지 않는다.
  const past = lastYear({works, duties: desk?.duties}, now), pastBox = el('div', '', {className: 'past'})
  for (const p of pastAll ? past : past.slice(0, 4)) {
    const line = row(p.kind, '', [dateText(dayKey(p.at)), p.about].filter(Boolean).join(' · '), p.again && link('올해 것으로 다시 만들기', () => quiet(call('remake', {id: p.id, name: p.name, n: p.n}).then(({files, hide}) => handed(files, remakeText(p.name), hide)))))
    if (p.again) line.lastChild.ariaLabel = `${p.name} 올해 것으로 다시 만들기`
    line.querySelector('b').append(link(p.name, () => p.kind === '끝낸 맡은 일' ? $('term').click() : visit(p.id, p.kind === '문서' ? {name: p.name, n: p.n} : {})))
    for (const button of line.querySelectorAll('button')) button.dataset.at = `${p.id}/${p.name}/${button.textContent}` // 이름이 같은 문서가 여러 일에 있을 수 있다
    pastBox.append(line)
  }
  const pastHead = el('h2', '작년 이맘때', {className: 'pasthead'}); if (past.length > 4) { pastHead.append(link(pastAll ? '줄이기' : `모두 보기 (${past.length})`, () => { pastAll = !pastAll; drawBoard(); $('board').querySelector('.pasthead [aria-expanded]').focus() })); pastHead.lastChild.setAttribute('aria-expanded', pastAll) }
  // 30초마다 다시 그려도 누르려던 단추에 초점을 남긴다.
  for (const button of [...weekBox, yearHead, careHead, careList, pastHead, pastBox].flatMap(x => [...x.querySelectorAll('button')])) button.dataset.at ||= `${button.closest('div')?.querySelector('b')?.textContent || ''}/${button.textContent}`
  const focused = box.contains(document.activeElement) && document.activeElement.dataset.at
  const weekly = box.querySelector('.week'), aside = box.querySelector('.aside'), bare = Boolean(desk) && !clock?.found && !clock?.error
  // 시간표를 연결하지 않았으면 챙길 것을 넓게 앞세우고 시간표 자리(먼저 해 두면 좋은 것)는 그 아래에 둔다.
  box.classList.toggle('bare', bare); if ((aside.nextElementSibling === weekly) !== bare) bare ? aside.after(weekly) : aside.before(weekly)
  weekly.replaceChildren(...weekBox)
  box.querySelector('.wrapup').replaceChildren(...wrap.parts); box.querySelector('.wrapup').hidden = !wrap.parts.length
  const cares = [careHead, dueForm, careList], yearly = setup.left.includes('year') ? [] : [yearHead, yearList]
  if (!dueForm.contains(document.activeElement)) aside.replaceChildren(...cares, ...yearly, ...(past.length ? [pastHead, pastBox] : [])) // 급한 것이 첫 화면에 들게 챙길 것을 일정 앞에 둔다. 마감을 적는 동안에는 글자를 놓치지 않게 다시 그리지 않는다
  if (focused) [...box.querySelectorAll('button')].find(b => b.dataset.at === focused)?.focus()
}
// 켜 둔 동안 30초마다 다시 그린다. 날이 바뀌면 왼쪽 목록과 열어 둔 맡은 일, 시간표, 학사일정도 오늘에 맞춘다. 날이 바뀌었거나 5분이 지났으면 시간표와 일정을 새로 읽는다(알리미가 시간표를 새로 받았을 수 있다).
let drawnDay = dayKey(new Date())
setInterval(() => {
  if (document.hidden) return
  const today = dayKey(new Date()), turned = today !== drawnDay
  if (turned) {
    drawWorks()
    if ($('duties').open) drawDuties()
    if ($('timetable').open) quiet(showTimetable(call('timetable')))
    if (picked === drawnDay) picked = today
    if ($('calendar').open) drawCalendar()
  }
  drawnDay = today
  if (board) { if (turned || Date.now() - loaded > 300_000) quiet(loadBoard()); else drawBoard() }
}, 30_000)
$('today').onclick = () => showBoard()
// 파일 화면(files.mjs). 넣기는 탐색기에서 보낸 파일과 같은 길(handed)로 간다.
const desktop = filing({call, quiet, el, notice, ask: askProject, frame: settleFrame, open: box => { wanted = box.id; enter(box) },
  here: () => { const w = work(); return w && w.id !== MAIN ? {id: w.id, name: w.title} : null },
  put: (list, to) => { if (to === 'new') $('new').click(); else choose(to === 'main' ? MAIN : to); return handed(list) }})
$('browse').onclick = () => quiet(desktop.show())
// 대화 옆의 파일 칸. 넣기는 보고 있는 대화에만 한다.
const sidefiles = filing({call, quiet, el, notice, ask: askProject, frame: settleFrame, pane: $('filespane'), put: list => handed(list)})
// 오늘 화면의 새로 받은 파일(inbox.mjs). 새 일의 입력칸에 놓기만 하고 보내지 않는다.
const arrivals = receiving({call, quiet, el, notice, board: $('board'), hand: list => { $('new').click(); return handed(list) }, see: path => quiet(desktop.reveal(path)), files: () => $('browse').click()})
agent.onFolder(() => { if (board) quiet(arrivals.load()); desktop.changed(); sidefiles.changed() })
// 교시 시각. 받아 둔 시간표의 교시 수만큼 칸을 보인다.
function drawBells() {
  const box = $('bells'), {starts} = bellsOf(desk?.bells), length = lessonLength(desk?.bells, desk?.year?.school), most = Math.max(7, ...(desk?.clock?.weeks || []).map(w => w.periods || 0))
  box.querySelector('.list').replaceChildren(...Array.from({length: Math.min(8, most)}, (_, k) => { const label = el('label', `${k + 1}교시`), input = el('input', '', {type: 'time', value: starts[k] || ''}); if (starts.some(Boolean)) input.dataset.own = starts[k] ? '' : 'blank'; label.append(input); return label }))
  box.querySelector('select').value = String(length)
  box.showModal(); box.querySelector('input').focus()
}
// 적은 칸은 교사의 것(own)이고, 나머지 칸은 적을 때마다 다시 채운다(today.mjs fillBells)
$('bells').querySelector('form').oninput = ({target}) => {
  const cells = [...$('bells').querySelectorAll('input')]; if (target.type === 'time') { target.dataset.own = ''; for (const i of cells.slice(cells.indexOf(target) + 1)) { if (i.dataset.own === '') break; delete i.dataset.own } } // 비운 채 저장한 칸(blank)은 그 앞의 시각을 새로 적을 때만 채운다
  fillBells(cells.map(i => ({value: i.value, own: 'own' in i.dataset})), Number($('bells').querySelector('select').value)).forEach((value, k) => { if (cells[k].value !== value) cells[k].value = value })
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
  box.querySelector('p').textContent = !year ? '나이스에서 학사일정을 받는 중입니다.' : shown && !year.events.length ? `나이스에 올라온 ${year.school.name}의 일정이 아직 없습니다. ${when(year.at)}에 확인했습니다.` : shown ? `나이스에서 ${when(year.at)}에 받은 ${year.school.name}의 일정입니다. 아테나도 이 일정을 보고, 정한 날짜가 겹치면 알려 드립니다.` : '나이스에 올라온 우리 학교 일정을 받아 옵니다. 아테나도 이 일정을 보고 일합니다.'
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
  if (asking && schools) title.textContent = schools.length === 1 ? '우리 학교가 맞으면 눌러 주세요' : schools.length ? `찾은 학교 ${schools.length}곳 가운데 우리 학교를 눌러 주세요` : '찾은 학교가 없습니다. 이름을 다시 적어 주세요.'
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
  unsaved: '연결을 저장하지 못했습니다. 적은 내용을 확인하고 다시 해 주세요.'
}
// 헤르메스가 지원하는 나머지 AI. 명단과 이름, 모델은 헤르메스가 주는 그대로 보인다.
const KINDS = {login: '로그인', key: 'API 키', address: '주소'}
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
    const place = told.address?.trim() // localhost:8000처럼 적어도 이어지게. 인터넷 주소는 https로 붙여 키와 글이 암호화되지 않은 채 나가지 않게 한다
    if (place && !place.includes('://')) told.address = `${/^(localhost|[\d.]+|[^./:]+|\[.*\])([:/]|$)/.test(place) ? 'http' : 'https'}://${place}`
    if (!tuning) return join(row.id, keeping, told)
    quiet(call('setModel', {ai: row.id, model: told.model}).then(() => call('ais', {})).then(next => { ais = next; joining = ''; draw() }, error => notice(error.message, true)))
  }
  return form
}
const sender = a => ({chatgpt: 'OpenAI의 ', claude: 'Anthropic의 '}[a.id] || '') + a.name // 어느 회사로 가는지 함께 적는다
// 사용량이 차면 이어서 할 AI. 이미 연결해 둔 것만 고르고, 그 AI가 처음이면 자료가 간다는 동의부터 받는다.
function drawBackup() {
  const box = $('backup'), set = ais.find(a => a.backup), able = ais.filter(a => a.state === 'on' || a === set)
  box.parentElement.hidden = able.length < 2 && !set
  box.replaceChildren(el('option', '잇지 않고 기다리기', {value: ''}), ...able.map(a => el('option', a.state !== 'on' || down(a.id) ? `${a.name} (연결이 끊김)` : a.now ? `${a.name} (지금 쓰는 AI)` : a.name, {value: a.id})))
  box.value = set?.id || ''
  $('passing').textContent = box.parentElement.hidden ? '다시 생길 때까지 기다립니다. AI를 하나 더 연결하면 그 AI로 이어서 하게 정할 수 있습니다.'
    : !set ? '다시 생길 때까지 기다립니다. 일의 내용은 다른 AI로 가지 않습니다.'
    : set.now ? '지금 쓰는 AI와 같아 넘길 곳이 없습니다. 다른 AI로 일하다 사용량이 차면 이 AI로 이어서 합니다.'
    : `하던 일과 새로 맡기는 일, 예약한 일을 정해 두신 AI(${set.name})로 이어서 합니다. 그 일에서 나눈 대화와 자료를 받는 곳은 ${sender(set)}입니다. 보호를 켠 일은 똑같이 가려서, 끈 일은 그대로 보냅니다.`
}
$('backup').onchange = () => { const ai = $('backup').value, set = () => quiet(call('setBackup', {ai})); if (ai) { drawBackup(); consent(ai, null, set) } else set() } // 동의하기 전에는 앞에 정한 것이 그대로 보인다
// AI 쪽에서 받은 글. 대개 영어라 접어 두고, 물어볼 때 보여 줄 수 있게만 한다.
function rawBox(raw) { const box = el('details'); box.append(el('summary', '자세히'), el('pre', raw, {className: 'said'})); return box }
function drawConnect() {
  document.body.classList.toggle('joining', Boolean(joining)); $('connect').hidden = !joining; if (!document.querySelector('dialog:modal')) seatNotice()
  const button = (label, onclick, className = '') => el('button', label, {type: 'button', onclick, className})
  const list = $('ais').querySelector('div'), seen = JSON.stringify(ais.map(a => [a, down(a.id)]))
  // 일하는 동안 자주 다시 그려도 누르던 단추와 초점이 사라지지 않게, 바뀌었을 때만 새로 만든다.
  if (list.dataset.seen !== seen) {
    const at = [...list.children].indexOf(document.activeElement)
    list.dataset.seen = seen; if ($('settings').open) quiet(drawUsage()) // AI를 바꾸거나 끊으면 앞 AI의 사용량을 치운다
    list.replaceChildren(...ais.map(a => {
      const ready = a.state === 'on' && !down(a.id), row = button('', () => ready ? settled(a) || consent(a.id, null, () => quiet(call('use', {ai: a.id}).then(() => call('ais', {})).then(next => { ais = next; draw() }))) : join(a.id))
      row.append(el('b', a.name), el('small', !ready ? (down(a.id) ? '연결이 끊김, 누르면 다시 연결합니다' : '연결하기') : a.now ? standIn() ? standing() : '지금 이 AI로 일합니다' : a === standIn() ? '사용량이 찬 동안 이 AI로 일합니다' : '연결됨, 누르면 이 AI로 바꿉니다', {className: down(a.id) ? 'fail' : ready && a.now ? 'now' : ''}))
      if (a.state !== 'on') return row
      // 학교를 옮기거나 PC를 돌려줄 때 로그인을 뺀다.
      if (a.picked) row.querySelector('small').textContent += ` · ${a.model}`
      const cut = a.id === 'claude' ? 'Claude Code에서 로그아웃' : '연결 끊기', off = button(cut, () => {
        off.disabled = true; off.textContent = '끊는 중' // 헤르메스가 끊는 데 몇 초 걸린다
        quiet(call('disconnect', {ai: a.id}).then(async done => {
          if (!done) return
          ais = await call('ais', {}); if (!on()) { leave(); joining = 'pick' }
          draw()
        }).finally(() => { off.disabled = false; off.textContent = cut }))
      }, 'link')
      // 모델은 헤르메스의 목록에서 고른 AI만 바꾼다.
      return [row, ...(a.picked ? [button('모델 바꾸기', () => { joins++; tuning = true; joinee = a.id; others = [{...a, kind: ''}]; joining = 'form'; draw() }, 'link')] : []), off]
    }).flat(), button('다른 AI 연결하기', () => quiet(more())))
    list.children[at]?.focus(); drawBackup()
  }
  if (!joining) return
  const name = nameOf(joinee), claude = joinee === 'claude', row = other(joinee)
  const [head, text, raw] = joining === 'more' ? ['다른 AI를 연결합니다.', others ? others.length ? '아테나에 연결할 수 있는 AI입니다. 쓰는 곳을 고른 뒤 로그인하거나 API 키를 넣으면 됩니다. 개인정보 보호는 어느 AI를 쓰든 똑같이 이 PC에서 먼저 합니다.' : '목록을 불러오지 못했습니다. 조금 뒤 다시 해 주세요.' : '연결할 수 있는 AI를 찾는 중입니다.']
    : joining === 'form' ? [tuning ? `${name}의 모델을 바꿉니다.` : `${name}에 연결합니다.`, tuning ? '메인 대화의 다음 말과 새로 맡기는 일부터 이 모델을 씁니다.' : {login: '연결하기를 누르면 브라우저에 로그인 화면이 열립니다.', key: '그 AI에서 받은 API 키를 넣어 주세요. 키는 이 PC에만 저장합니다. 쓴 만큼 그 AI에서 요금이 나올 수 있습니다.', address: '학교나 이 PC에서 돌아가는 AI처럼 주소를 아는 곳에 연결합니다. OpenAI와 같은 방식으로 답하는 주소여야 합니다.', pc: '이 PC에 로그인해 둔 클라우드 계정으로 일합니다. 쓴 만큼 그 계정에 요금이 나옵니다.'}[row?.ask ? 'address' : row?.kind]]
    : joining === 'agree' ? ['맡긴 내용은 고른 AI로 보냅니다.', `보낼 곳은 ${consenting.name}입니다. 선생님이 쓴 말과 넣은 자료 가운데 일에 필요한 내용을 보냅니다. 학생 이름, 연락처, 학번은 이 PC에서 먼저 가립니다. 자동으로 찾기 때문에 놓칠 수 있고, 개인정보 보호를 끈 일은 가리지 않고 보냅니다. 무엇을 보냈는지는 대화의 "보낸 내용 보기"에서 볼 수 있습니다.`]
    : joining === 'pick' ? ['어느 AI로 일할까요?', works.some(w => w.messages.length) ? '맡긴 일과 문서는 이 PC에 그대로 있습니다. AI를 연결하면 다시 보입니다. 비밀번호는 그 AI의 로그인 화면에만 넣으며 아테나는 보지 않습니다.' : '아테나는 말로 시키면 학교 일을 해 주는 에이전트입니다. 쓰고 계신 AI를 하나 고르면 로그인까지 안내합니다. 비밀번호는 그 AI의 로그인 화면에만 넣으며 아테나는 보지 않습니다.']
    : joining === 'missing' ? ['먼저 Claude Code를 설치해 주세요.', '아테나는 Claude Code를 켜서 Claude로 일하는데 이 PC에서 Claude Code를 찾지 못했습니다. Claude Code는 Anthropic이 만든 프로그램이고 무료 계정으로는 쓸 수 없습니다. 설치를 마치면 여기로 돌아와 다시 찾기를 눌러 주세요.']
    : joining === 'old' ? ['Claude Code를 업데이트해 주세요.', '이 PC의 Claude Code가 오래된 버전이라 아테나와 함께 쓸 수 없습니다. 명령 프롬프트에서 claude update를 실행하고 끝나면 여기로 돌아와 다시 찾기를 눌러 주세요.']
    : joining === 'wait' && claude ? ['Claude Code에서 로그인해 주세요.', '아테나는 이 PC의 Claude Code를 켜서 Claude로 일합니다. Claude Code를 열면 브라우저에 로그인 화면이 나옵니다. 번호가 나오면 Claude Code 창에 붙여 넣어 주세요. 로그인을 마치면 이 화면이 저절로 바뀝니다.']
    : joining === 'wait' && row && row.kind !== 'login' ? [`${name}에 연결하는 중입니다.`, '']
    : joining === 'wait' ? [`브라우저에서 ${name} 로그인을 마쳐 주세요.`, '로그인이 끝나면 이 화면이 저절로 대화로 바뀝니다. 브라우저를 닫았거나 로그인 화면이 보이지 않으면 다시 열어 주세요.']
    : [`${name}에 연결하지 못했습니다.`, ...(WHY[joining] || joining).split(/\n(.*)/s)]
  $('connect').querySelector('h1').textContent = head; $('connect').querySelector('h1 + p').textContent = text
  const back = button(on() || joining === 'more' ? '돌아가기' : '다른 AI 고르기', () => { if (joining === 'wait') quiet(call('cancelConnect').then(panes.ais)); joins++; joining = on() ? '' : 'pick'; draw() }, 'link')
  const shown = $('connect').querySelector('div'), view = joining === 'more' ? `more${others?.length}` : joining === 'form' ? `form${joinee}${tuning}` : joining === 'agree' ? `agree${consenting.to}` : raw ? `why${joining}` : ''
  if (view && shown.dataset.view === view) return // 목록과 적는 칸, 펴 둔 까닭은 다시 그리지 않는다. 적던 것과 스크롤이 남는다
  shown.dataset.view = view
  if (joining === 'more') return shown.replaceChildren(back, ...(others && !others.length ? [button('다시 불러오기', () => quiet(more()))] : []), ...(others || []).map(o => { const line = el('button', '', {type: 'button', className: 'row', onclick: () => { joins++; tuning = false; joinee = o.id; joining = 'form'; draw() }}); line.append(el('b', o.name), el('small', KINDS[o.kind]), el('span', '연결하기')); return line })) // 목록이 길어 돌아가기는 위에 둔다
  if (joining === 'agree') return shown.replaceChildren(button('동의하고 연결', () => { const {to, go} = consenting; consenting = null; agreed = [...new Set([...agreed, ...to])]; quiet(call('setPrefs', {agreed})); joining = on() ? '' : 'pick'; go(); draw() }), button('취소', () => { consenting = null; joins++; joining = on() ? '' : 'pick'; draw() }, 'link'))
  if (joining === 'form') return shown.replaceChildren(...(row ? [joinForm(row)] : []), tuning ? back : button('다른 AI 고르기', () => quiet(more()), 'link'))
  $('connect').querySelector('div').replaceChildren(...(joining === 'pick' ? [...ais.map(a => { const row = el('button', '', {type: 'button', className: 'row', onclick: () => join(a.id)}); row.append(el('b', a.name), el('span', '연결하기')); return row }), button('다른 AI 연결하기', () => quiet(more()), 'link'), ...(works.some(w => w.id !== MAIN || w.messages.length) ? [button('아테나에 둔 것 모두 지우기', () => quiet(call('wipe')), 'link apart')] : [])]
    : [...(['missing', 'old'].includes(joining) ? [button(joining === 'old' ? '업데이트 방법 보기' : '설치 방법 보기', () => quiet(call('claudeSetup'))), button('다시 찾기', () => join(joinee, keeping))]
      : [joining !== 'wait' ? button('다시 연결하기', () => row ? (joins++, joining = 'form', draw()) : join(joinee, keeping)) : claude ? button('Claude Code 열기', () => quiet(call('openClaude'))) : row && row.kind !== 'login' ? '' : button('로그인 화면 다시 열기', () => quiet(call('reopen')))]), ...(joining === 'wait' && row?.kind === 'login' ? [el('pre', '', {className: 'said'})] : []), back, ...(raw ? [rawBox(raw)] : [])]))
}
// told: 헤르메스의 목록에서 고른 AI에 넣을 것(키, 주소, 모델). 끊긴 연결을 다시 이을 때는 목록부터 다시 연다.
async function join(ai, keep = false, told = null, consented = false) {
  if (!told && !['chatgpt', 'claude'].includes(ai)) { await more(); keeping = keep; if (other(ai)) { joinee = ai; joining = 'form'; draw() } return }
  if (!consented) return consent(ai, told?.address, () => join(ai, keep, told, true))
  const turn = ++joins, inside = $('settings').open; joinee = ai; keeping = keep
  if (ai === 'claude') { const next = await call('ais', {}).catch(() => ais); if (turn !== joins || inside && !$('settings').open) return; ais = next }
  if (told || ai === 'chatgpt' || down(ai) || ais.find(a => a.id === ai).state === 'login') joining = 'wait' // 이미 로그인되어 있으면 안내 없이 바로 넘어간다
  draw()
  // 못 한 까닭은 이 화면에 적으므로 알림(call)으로 또 띄우지 않는다. 그만둔 연결의 실패도 알리지 않는다.
  // 로그인하는 동안 헤르메스가 적는 안내(옮겨 적을 번호 등)를 그대로 보인다.
  const hear = told && setInterval(() => quiet(call('said').then(said => { const box = $('connect').querySelector('.said'); if (box && turn === joins) box.textContent = said })), 1500)
  const kind = other(ai)?.kind, result = await agent.do('connect', {ai, keep, ...told}).catch(error => told && error.message || 'failed').then(r => r === 'failed' && told && kind !== 'login' ? 'unsaved' : r), next = await call('ais', {}).catch(() => ais)
  clearInterval(hear)
  ais = next // 그만두기 직전에 연결이 끝났을 수도 있어 지금 쓰는 AI는 늘 맞춘다
  if (turn === joins && (!inside || $('settings').open)) joining = result === 'done' ? '' : result // 그새 그만두었거나 다시 눌렀으면 그대로 둔다
  draw()
}
$('shelf').onclick = () => quiet(showForms())
for (const button of document.querySelectorAll('.back')) button.onclick = back
function escape(event) {
  // 열린 것 하나만 닫는다. 작은 창은 브라우저가 닫는다.
  if (event.key !== 'Escape' || event.isComposing || joining || document.querySelector('dialog:modal, #menu:popover-open')) return
  if (document.body.classList.contains('checking') && !document.querySelector('.room[open]') && $('brains').hidden && $('ways').hidden && !$('puts').matches('.open') && $('permissions').hidden && $('plan').hidden) { event.preventDefault(); return panels.get(place).close() }
  if (!$('brains').hidden) foldModel(true)
  else if (way.fold(true)) return
  else if (puts.fold(true)) return
  else if (permits.fold(true)) return
  else if (!$('shelfmenu').hidden) { const inside = $('shelfmenu').contains(document.activeElement); $('shelfmenu').hidden = true; drawShelf(); if (inside) ($('shelfpick').checkVisibility() ? $('shelfpick') : $('put')).focus() }
  else if (!$('foldermenu').hidden) folders.close(true)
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
function seekAll() { if (!$('find').checkVisibility()) { if (document.querySelector('.room[open]')) return; leave(); side = 'history'; draw() }; $('find').focus(); $('find').select() }
const keys = {
  KeyF: () => seekBar(true),
  KeyN: () => $('new').click(),
  KeyK: seekAll,
  Comma: () => { if (!$('settings').open) $('prefs').click() },
  Slash: () => { if (!$('settings').open) $('prefs').click(); showPane('keys'); $('settings').querySelector('[aria-current=true]').focus() }
}
function hotkey(event) {
  if (event.isComposing || !event.ctrlKey || event.altKey || event.shiftKey || event.metaKey || event.repeat || !keys[event.code] || joining || document.querySelector('dialog:modal') && !($('given').open && event.code === 'KeyF') || naming || naming2) return
  if (document.querySelector('.room[open]') && !$('given').open && !['KeyK', 'Comma', 'Slash'].includes(event.code)) return
  event.preventDefault(); $('menu').hidePopover(); keys[event.code]()
}
document.addEventListener('keydown', hotkey)
$('seekall').onclick = () => { leave(); seekAll() }
$('find').oninput = drawWorks
// 찾은 것은 화살표로 오가고 Enter로 맨 위의 것을 연다. Esc는 목록을 닫기 전에 찾는 말부터 지운다.
$('find').onkeydown = $('works').onkeydown = event => {
  if (event.isComposing || !$('find').value.trim()) return
  const rows = [$('find'), ...$('works').querySelectorAll(':scope > button:not(.dots, .rest)')], at = rows.indexOf(event.target), step = {ArrowDown: 1, ArrowUp: -1}[event.key]
  if (at < 0) return
  if (event.key === 'Escape') { $('find').value = ''; drawWorks(); $('find').focus() }
  else if (event.key === 'Enter' && !at) { rows[1]?.focus(); rows[1]?.click() }
  else if (step) rows[at + step]?.focus()
  else return
  event.preventDefault(); event.stopPropagation()
}
// 인터넷이 끊긴 것으로 보이면 맡기기 전에 알린다. 학교 망에서는 이 판정이 틀릴 수 있어 보내기를 막지는 않는다.
const OFF = '인터넷이 끊긴 것으로 보입니다. 지금 맡기면 끝내지 못할 수 있습니다.'
window.addEventListener('offline', () => { notice(OFF, true); draw() })
window.addEventListener('online', () => { if ($('notice').firstChild?.textContent === OFF) hush(); draw() })
// 설정. 왼쪽에서 고른 것을 오른쪽에 연다.
let testing = false // 베타 판일 때만 사용 기록 칸을 보인다
const touched = {} // 학교 AI 칸이나 오류 글에 쓰다 만 것이 있는지. 다시 열어도 지우지 않는다
const panes = {
  ais: async () => { ais = await call('ais', {}); draw(); quiet(drawUsage()); quiet(agent.do('spent').catch(() => null).then(list => drawSpent($('spent'), list, el))) },
  server: async () => {
    const now = await drawCampus()
    if (touched.server) return
    $('url').value = now.url; $('model').value = now.model; $('pass').value = ''; $('pass').placeholder = now.key ? '넣어 둔 키를 바꿀 때만 적어 주세요' : '없으면 비워 두세요'
  },
  move: async () => {},
  links: drawLinks,
  plugins: () => { closeLook(); if (!found && !shelving) findPlugins(''); return drawPlugins() },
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
// 플러그인. 이름과 설명, 검사 결과는 만든 사람이 적은 글이라 글자로만 넣는다(el은 textContent를 쓴다).
const plugged = $('plugins'), plugNote = plugged.querySelector('.note'), plugCount = plugged.querySelector('.count')
const holds = p => [p.skills.length && `스킬 ${p.skills.length}개`, p.servers.length && `MCP 연결 ${p.servers.length}개`, p.tools.length && `도구 ${p.tools.length}개`, p.hooks.length + p.middleware.length && `엔진에 끼어드는 코드 ${p.hooks.length + p.middleware.length}개`].filter(Boolean).join(', ')
const kindOf = p => ({code: '엔진 안에서 코드가 돕니다', program: '이 PC에서 프로그램이 돕니다'})[p.runs] || (p.servers?.length ? '스킬과 인터넷의 MCP 연결만 들었습니다' : '스킬만 들었습니다')
async function drawPlugins() {
  drawLeaks()
  if (!plugged.querySelector('.list').children.length) plugNote.textContent = '읽는 중입니다.'
  const list = await call('plugins').catch(error => { plugNote.textContent = '설치된 플러그인을 읽지 못했습니다.'; throw error })
  const now = (list || []).map(p => p.catalog).filter(Boolean); if (now.join() !== [...owned].join()) { owned = new Set(now); drawFound() } // 그대로면 누르고 있던 줄을 다시 그리지 않는다
  plugNote.textContent = !list ? '이 엔진에서는 플러그인을 다룰 수 없습니다.' : list.length ? '' : '아직 없습니다.'
  plugged.querySelector('.list').replaceChildren(...(list || []).map(p => {
    const row = el('div'), acts = el('div', '', {className: 'row'}), act = (label, doing, go) => el('button', label, {type: 'button', ariaLabel: `${p.name} ${label}`, disabled: plugging, onclick: () => plug(doing, go)})
    acts.append(act(p.on ? '끄기' : '켜기', p.on ? '끄는 중입니다.' : '켜는 중입니다.', () => call('turnPlugin', {key: p.key, on: !p.on})),
      ...(p.catalog || p.source ? [act('업데이트 확인', '새 버전이 있는지 보는 중입니다.', async () => { const seen = await call('lookPlugin', {key: p.key}); if (seen) openLook(seen); else notice('이미 가장 새 버전입니다.') })] : []),
      act('지우기', '지우는 중입니다.', () => call('dropPlugin', {key: p.key})))
    row.append(el('b', `${p.name}${p.version ? ` ${p.version}` : ''}`), el('span', p.on ? '켜 둠' : '꺼 둠', {className: `state${p.on ? ' on' : ''}`}), el('p', p.description), el('small', [kindOf(p), holds(p)].filter(Boolean).join(' · ')), acts)
    return row
  }))
}
let plugTold = null // 플러그인을 다루다 난 알림. 다음 것을 할 때 거두고, 다른 일의 알림은 두고 간다
// 엔진을 껐다 켜는 일이라 십 초쯤 걸린다. 그동안 다른 단추를 잠그고 무엇을 하는지 적는다
let plugging = false, plugFrom = null // 누른 단추를 다시 찾는 법. 목록을 다시 그려도 그 자리의 단추로 돌아간다
const comeBack = () => { const to = plugFrom?.(); (to?.checkVisibility() ? to : $('plugword')).focus() }
async function plug(doing, go) {
  const here = document.activeElement, list = here?.closest('#plugins .list'), at = list && [...list.querySelectorAll('button')].indexOf(here)
  if (plugged.querySelector('.shelf').contains(here)) plugFrom = () => list ? list.querySelectorAll('button')[at] : here
  plugging = true; for (const b of plugged.querySelectorAll('button')) b.disabled = true
  const say = text => { for (const line of plugged.querySelectorAll('.note, .doing')) line.textContent = text }
  say(doing); if (plugTold?.isConnected) hush()
  const was = $('notice').firstChild
  try { await go() } catch {} finally { if ($('notice').firstChild !== was) plugTold = $('notice').firstChild; say(''); plugging = false; for (const b of plugged.querySelectorAll('button')) b.disabled = false; quiet(drawPlugins().finally(() => { if (document.activeElement === document.body && $('plugword').checkVisibility()) comeBack() })) }
}
function closeLook() { plugged.querySelector('.look').hidden = true; plugged.querySelector('.shelf').hidden = false }
// 설치하기 전에 헤르메스가 살핀 것을 모두 보인다. 여기서 본 그 판만 설치된다(hermes.cjs installPlugin)
function openLook(p) {
  const box = plugged.querySelector('.look'), facts = el('dl'), fact = (label, list) => { if (list.length) facts.append(el('dt', label), ...list.map(text => el('dd', text))) }
  fact('스킬', p.skills); fact('MCP 연결', p.servers.map(s => `${s.name}: ${s.run}${s.missing ? ' (이 PC에 없는 프로그램이라 이 연결은 되지 않습니다)' : ''}`)); fact('도구', p.tools); fact('엔진에 끼어드는 코드', [...p.hooks, ...p.middleware])
  fact('아테나의 엔진에 청하는 권한', p.capabilities.declared.map(name => `${name}: ${p.capabilities.descriptions[name]}`)); fact('엔진에 없는 파이썬 부품', p.needs); fact('아테나의 엔진이 알린 것', p.notes)
  fact('받는 곳', [`${p.source}${p.open ? ' (암호화하지 않는 주소입니다)' : ''}`]); fact('버전', [`${p.version || '적혀 있지 않음'} (${p.sha.slice(0, 12)})`])
  const no = p.verdict === 'dangerous' ? '아테나의 엔진이 살펴 위험하다고 막았습니다.' : p.needs.length ? '필요한 파이썬 부품이 아테나의 엔진에 없고, 더할 수도 없습니다.' : p.sealed ? `이 플러그인은 키(${p.keys.join(', ')})를 연결에 쓰는데, 아테나에는 플러그인의 키를 넣는 곳이 없습니다. 그대로 설치하면 이 PC에 저장된 다른 키가 그 서비스로 나갈 수 있어 설치하지 않습니다.` : ''
  const careful = p.runs || p.verdict !== 'safe', acts = el('div', '', {className: 'row'})
  acts.append(el('button', '그만두기', {type: 'button', onclick: () => { closeLook(); comeBack() }}), ...(no ? [] : [el('button', `${careful ? '알고 ' : ''}${p.update ? '업데이트하기' : '설치하기'}`, {type: 'button', className: 'go', onclick: () => plug(`${p.update ? '업데이트' : '설치'}하는 중입니다. 엔진을 껐다 켭니다.`, async () => { if (await call('installPlugin', {id: p.id})) notice(`${p.name} 플러그인을 ${p.update ? '업데이트' : '설치'}했습니다. 하던 대화도 다음 말부터 새 도구를 씁니다.`); closeLook() })})]))
  box.replaceChildren(el('h3', no ? `${p.name} 플러그인은 ${p.update ? '업데이트' : '설치'}할 수 없습니다` : `${p.name} 플러그인을 ${p.update ? '업데이트' : '설치'}할까요?`), ...(no ? [el('p', no, {className: 'warn care'})] : []), el('p', p.description),
    p.runs ? el('p', `${p.update && p.was !== p.runs ? '지금 버전과 달라진 점입니다. ' : ''}${p.warn}`, {className: 'warn'}) : el('p', `${p.servers.length ? '스킬과 인터넷의 MCP 연결만' : '스킬만'} 든 묶음입니다. 이 PC에서 도는 프로그램은 없습니다.${p.servers.length ? ' MCP 연결은 바깥 서비스이고, 보호를 켠 일에서는 주고받는 글을 가립니다.' : ''}`),
    ...(!no && p.keys.length ? [el('p', `이 플러그인은 키(${p.keys.join(', ')})가 있어야 제대로 됩니다. 아테나에는 아직 그 키를 넣는 곳이 없어, 설치해도 쓰지 못할 수 있습니다.`)] : []),
    ...(p.findings.length ? [el('p', '아테나의 엔진이 살펴 찾은 것입니다.', {className: 'warn care'}), el('ul')] : []), facts, acts, el('p', '', {className: 'doing'}))
  box.querySelector('ul')?.append(...p.findings.map(f => el('li', `${{critical: '아주 위험', high: '위험', medium: '주의', low: '참고'}[f.severity] || f.severity} · ${f.description} (${f.file}${f.line ? `:${f.line}` : ''})`)))
  box.querySelector('.doing').setAttribute('role', 'status')
  box.hidden = false; plugged.querySelector('.shelf').hidden = true; plugged.scrollIntoView(); const head = box.querySelector('h3'); head.tabIndex = -1; head.focus({preventScroll: true})
}
// 헤르메스 마켓. 칸을 열면 공식과 확인된 것이 저절로 보이고, 찾으면 찾은 것이 보인다. 목록을 받는 사이 다시 찾으면 나중 것만 그린다
let found = null, finding = 0, shelving = false, owned = new Set(), plugSays = '', plugOpening = false // plugSays: 목록의 글. 살펴보는 동안에는 두었다가 끝나면 적는다
const plugSay = text => { plugSays = text; if (!plugOpening) plugCount.textContent = text }
const lookOver = async want => { plugOpening = true; plugCount.textContent = '받아서 살펴보는 중입니다.'; plugCount.scrollIntoView({block: 'nearest'}); await plug('', async () => openLook(await call('lookPlugin', want))); plugOpening = false; plugSay(plugSays) }
function drawFound() {
  plugged.querySelector('.found').replaceChildren(...(found || []).map(p => { const row = el('button', '', {type: 'button', disabled: plugging, onclick: () => lookOver({name: p.name})}); row.append(el('b', p.title || p.name), el('span', p.about), el('small', [owned.has(p.name) && '설치됨', {official: '헤르메스 공식', verified: '확인된 만든이'}[p.tier], p.keyed && '키 필요', p.by && `만든이: ${p.by}`, p.version].filter(Boolean).join(' · '))); return row }))
}
async function findPlugins(word) {
  const me = ++finding; shelving = true; plugSay(word ? '찾는 중입니다.' : '헤르메스 마켓의 목록을 받는 중입니다. 처음에는 조금 걸립니다.')
  try {
    const {count: all, list} = await agent.do('findPlugins', {word}); if (me !== finding) return
    plugSay(!word ? `모두 ${all.toLocaleString()}개 가운데 헤르메스 공식과 확인된 만든이의 ${list.length}개입니다. 나머지는 찾으면 나옵니다.`
      : all > list.length ? `${all.toLocaleString()}개 가운데 가까운 ${list.length}개입니다.` : all ? `${all}개를 찾았습니다.` : `찾은 것이 없습니다. ${/[가-힣]/.test(word) ? '영어로' : '더 짧거나 다른 낱말로'} 찾아 보세요.`)
    found = list; drawFound()
  } catch (error) { if (me === finding) plugSay(error.message) } finally { if (me === finding) shelving = false }
}
plugged.querySelector('form').onsubmit = event => {
  event.preventDefault()
  const word = $('plugword').value.trim()
  if (/^\w+:\/\/|^git@|^[\w.-]+\/[\w./#-]+$/.test(word)) return lookOver({id: word})
  return findPlugins(word)
}
// 모습. 자리마다 그림을 고르고 이름을 붙인다. 목록의 머리에는 아테나의 것만 보인다.
async function drawLooks(named) {
  const [list, team] = await Promise.all([call('faces'), call('agents')]), me = list.find(face => face.seat === 'athena'), redo = () => quiet(holdKind(drawLooks))
  looks = me.poses; crew = list; agents = team; posed = ''
  document.body.classList.toggle('faced', Boolean(looks?.rest)); document.body.classList.toggle('plain', Boolean(looks?.rest) && Boolean(me.pick)) // plain: 앱에 든 기본 캐릭터. 바탕이 비치고, 움직임을 끈 PC에서는 멈춘다
  // 답마다 붙는 그림은 여기 한 곳에만 둔다. 답마다 그림을 통째로 넣으면 긴 대화에서 화면이 멈춘다.
  faces.replaceSync(list.filter(face => face.poses?.rest).map(({seat, poses: {rest}}) => `.message > .look${seat === 'athena' ? '' : `.at-${seat}`} { --src: url(${JSON.stringify(rest.src)}); --n: ${Number(rest.n)}; }`).join('\n'))
  draw()
  $('called').textContent = me.name || me.role; $('called').classList.toggle('given', Boolean(me.name)) // 접었을 때는 좁아 따로 지은 이름만 보인다
  if (named === true) return // 이름만 바꿨으면 줄은 그대로 둔다. 다음 단추로 간 초점이 남는다
  if ($('looks').contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return document.activeElement.addEventListener('blur', redo, {once: true}) // 이름을 적는 중에는 다시 그리지 않고, 다 적고 나가면 그린다
  $('looks').querySelector('.list').replaceChildren(...[me].map(face => {
    const row = el('div'), frame = el('span', '', {className: 'frame'}), name = el('input', '', {value: face.name, maxLength: 12, placeholder: face.role}), label = el('label', '이름'), acts = el('div', '', {className: 'row'})
    if (face.poses) { const look = el('span'); show(look, face.poses.rest); frame.append(look) }
    name.setAttribute('aria-label', `${face.role}의 이름`); name.onchange = () => quiet(call('nameFace', {seat: face.seat, name: name.value}).then(() => drawLooks(true)))
    label.prepend(el('b', face.role)); label.append(name)
    const pick = el('button', '내 그림 고르기', {type: 'button'})
    pick.onclick = () => { pick.disabled = true; pick.textContent = '그림을 나누는 중'; quiet(call('drawFace', {seat: face.seat}).finally(redo)) }
    acts.append(pick)
    if (!face.pick) acts.append(el('button', '그림 빼기', {type: 'button', onclick: () => quiet(call('clearFace', {seat: face.seat}).then(redo))}))
    row.append(frame, label, acts, drawKinds(face, redo))
    return row
  }))
}
// 말투와 태도(SOUL). 고쳐 쓰는 중이면 다시 열어도 덮지 않는다
let soulSeen
async function drawSoul() {
  const box = $('soul'), now = await call('soul'), moved = soulSeen !== undefined && soulSeen !== now.text; soulSeen = now.text
  box.querySelector('.reset').disabled = !now.mine && !touched.soul || box.querySelector('textarea').readOnly // 저장하는 중에는 다시 열어도 잠가 둔다
  if (touched.soul) return moved && notice('말투가 바뀌었습니다. 설정에 쓰다 만 말투 글이 남아 있어, 그 글을 저장하면 방금 바뀐 것이 사라집니다.', true)
  box.querySelector('textarea').value = now.text; box.querySelector('.now').textContent = now.mine ? '선생님이 고친 글을 쓰고 있습니다.' : ''
}
$('soul').querySelector('textarea').oninput = () => { touched.soul = true; $('soul').querySelector('.reset').disabled = false; $('soul').querySelector('.now').textContent = '아직 저장하지 않은 글입니다.'; saveDrafts() }
$('soul').querySelector('.go').onclick = event => {
  // 이름을 찾는 동안 글을 더 고치거나 되돌리면 늦게 끝난 저장이 그것을 덮는다. 끝날 때까지 칸과 단추를 잠근다
  const button = event.currentTarget, area = $('soul').querySelector('textarea'); button.disabled = area.readOnly = $('soul').querySelector('.reset').disabled = true
  quiet(call('saveSoul', {text: area.value}).then(saved => { if (saved) { touched.soul = false; saveDrafts(); notice('저장했습니다. 하던 대화도 다음 말부터 이 말투로 합니다.', false) } }).finally(() => { button.disabled = area.readOnly = false; return drawSoul() }))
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
for (const button of document.querySelectorAll('[data-pane]')) button.onclick = () => { turnAway(); showPane(button.dataset.pane.split(' ')[0]) }
$('settings').onclose = () => { for (const form of $('move').querySelectorAll('form')) form.reset(); $('link-key').value = $('link-env').value = '' } // 설정을 닫을 때도 쓰다 만 암호와 키를 남기지 않는다
$('prefs').onclick = ({detail}) => { if (detail > 1) return; if ($('settings').open) return back(); wanted = 'settings'; enter($('settings')); showPane('ais') }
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
$('server').querySelector('form').onsubmit = event => {
  event.preventDefault(); const url = $('url').value.trim()
  if (!url) return notice('학교 AI 서버의 주소를 적어 주세요. 쓰지 않으려면 "쓰지 않기"를 누르세요.')
  quiet(keepCampus({url, key: $('pass').value, model: $('model').value}))
}
$('server').querySelector('form button[type=button]').onclick = () => quiet(keepCampus({url: '', key: '', model: ''}))
// 바깥 서비스 연결. 하나를 바꾸는 동안(엔진을 껐다 켠다) 다른 단추는 잠근다.
let links = [], linking = '', choosing = '' // linking: 지금 하는 일의 안내, choosing: 도구를 고르느라 펼친 연결의 이름
let linkAt = null // 자판으로 누른 단추. 하는 동안 꺼지고 새로 그려지므로 켜지면 그 자리로 돌려준다
async function drawLinks() { links = await call('links'); showLinks() }
function showLinks() {
  const seat = document.activeElement.closest('#links .list > div'), was = seat && document.activeElement.matches(':focus-visible') && document.activeElement.closest('.row')
  if (was) linkAt = {name: seat.firstChild.textContent, kind: document.activeElement.dataset.kind}; else if (document.activeElement !== document.body) linkAt = null
  const box = $('links'), doing = (kind, label, name, job, props) => { const button = el('button', label, {type: 'button', ariaLabel: `${name} ${label}`, disabled: Boolean(linking), onclick: job, ...props}); button.dataset.kind = kind; return button }
  box.querySelector('.list').replaceChildren(...links.map(link => {
    const row = el('div'), buttons = el('div', '', {className: 'row'}), name = link.name, half = link.login === 'oauth' && !link.signed
    buttons.append(...(half ? [] : [doing('turn', link.on ? '끄기' : '켜기', name, () => linkDo('turnLink', {name, on: !link.on}, `${name} 연결을 ${link.on ? '끄는' : '켜는'} 중입니다.`, `${name} 연결을 ${link.on ? '껐습니다.' : '켰습니다. 하던 대화는 다음 말부터 이 서비스를 씁니다.'}`)),
      doing('test', '시험하기', name, () => linkDo('testLink', {name}, `${name}에 연결되는지 보는 중입니다.`, `${name}에 잘 연결됩니다.`))]),
      ...(link.login === 'oauth' ? [doing('sign', half ? '로그인' : '다시 로그인', name, () => linkDo('signLink', {name}, SIGN, `${name}에 로그인했습니다.`, true))] : []),
      ...(link.tools?.length ? [doing('tools', '도구 고르기', name, () => { choosing = choosing === name ? '' : name; showLinks() }, {ariaExpanded: String(choosing === name)})] : []),
      doing('drop', '지우기', name, () => linkDo('dropLink', {name}, `${name} 연결을 지우는 중입니다.`, `${name} 연결을 지웠습니다.`)))
    row.append(el('b', name), el('small', linkTold(link)), buttons)
    if (choosing === name) {
      const form = el('form', '', {className: 'tools'}), save = doing('tools', '고른 도구만 쓰기', name, null, {type: 'submit'}), line = el('div', '', {className: 'row'})
      line.append(save)
      form.append(...link.tools.map(tool => { const label = el('label', '', {className: 'opt'}), text = el('span', tool.name); text.append(el('small', tool.about, {title: tool.about})); label.append(el('input', '', {type: 'checkbox', value: tool.name, checked: !link.use || link.use.includes(tool.name)}), text); return label }), line)
      form.onsubmit = event => { event.preventDefault(); linkDo('pickLink', {name, use: [...form.querySelectorAll(':checked')].map(c => c.value)}, `${name}에서 쓸 도구를 바꾸는 중입니다.`, '고른 도구만 씁니다. 하던 대화는 다음 말부터 바뀝니다.').then(done => { if (done) { choosing = ''; showLinks() } }) }
      row.append(form)
    }
    return row
  }))
  if (linkAt && !linking) {
    const row = [...box.querySelectorAll('.list > div')].find(row => row.firstChild.textContent === linkAt.name), again = row && [...row.querySelectorAll('.row button')].find(button => button.dataset.kind === linkAt.kind)
    if (document.activeElement === document.body) (again || box.querySelector('h2')).focus({focusVisible: true}); linkAt = null
  }
  box.querySelector('.now').textContent = linking; for (const button of box.querySelectorAll('form:not(.tools) button')) button.disabled = Boolean(linking)
}
const SIGN = '브라우저가 열리면 로그인하고 허락해 주세요. 끝나면 여기에 알려 드립니다. 5분이 지나면 그만둡니다.'
// 지금 하는 일의 안내와 로그인을 그만두는 단추. 아래의 칸에서 눌렀으면 위에 있어 보이지 않으므로 그리로 올린다
const showSigning = on => { const row = $('links').querySelector('.signing'); row.hidden = !on; row.previousElementSibling.scrollIntoView({block: 'nearest'}) }
// 연결에 하는 일 하나. 끝나면 목록을 새로 읽는다. 하기로 했고 잘됐으면 true
async function linkDo(command, args, now, done, sign) {
  linking = now; showLinks(); showSigning(sign)
  try {
    const out = await call(command, args)
    if (out === false) return false
    if (out === 'late' || out === 'failed') { notice(`${out === 'late' ? '5분이 지나 로그인을 그만두었습니다.' : '로그인을 마치지 않았습니다.'} 연결은 꺼 둔 채로 남겨 두었습니다. 다시 하려면 목록에서 "로그인"을 눌러 주세요.`, true); return true }
    notice(done); return true
  } catch { return false } finally { linking = ''; $('links').querySelector('.signing').hidden = true; await quiet(drawLinks()); showLinks() }
}
{
  const box = $('links'), form = box.querySelector('form'), {name, kind, address, login, key, line, env} = form.elements
  const [again, stop] = box.querySelectorAll('.signing button'); again.onclick = () => quiet(call('reopen')); stop.onclick = () => quiet(call('cancelConnect'))
  const fit = () => { for (const way of ['address', 'program']) form.querySelector(`.${way}`).hidden = kind.value !== way; form.querySelector('.header').hidden = login.value !== 'header' }
  kind.onchange = login.onchange = fit; form.onreset = () => setTimeout(fit)
  // 손으로 고치는 동안에는 말하지 않고, 붙여 넣거나 칸을 떠났는데도 읽지 못하면 알린다
  $('link-paste').oninput = $('link-paste').onchange = event => {
    const got = pasted($('link-paste').value)
    if (!got) { if ($('link-paste').value.trim() && (event.type === 'change' || event.inputType === 'insertFromPaste')) notice('붙여 넣은 글에서 연결 설정을 찾지 못했습니다. 서비스가 준 설정 글을 처음부터 끝까지 다시 붙여 넣거나, 아래 칸에 주소나 명령을 직접 적어 주세요.', true); return }
    for (const [field, value] of Object.entries({name, kind, address, login, key, line, env})) value.value = got[field]
    $('link-paste').value = ''; fit() // 붙인 글에 키가 있을 수 있어 바로 비운다
    notice(['칸을 채웠습니다. 확인하고 "확인하고 연결하기"를 눌러 주세요.', got.named && `이름에는 영문자와 숫자만 쓸 수 있어 바꿔 적었습니다(${got.name}). 다시 고치셔도 됩니다.`, got.more && `여러 서비스가 들어 있어 첫째 것만 채웠습니다. 나머지 ${got.more}개는 하나씩 따로 붙여 넣어 주세요.`, got.lost && '아테나가 쓸 수 없는 머리글 설정이 있어 뺐습니다. 연결되지 않으면 서비스에 키 하나로 연결하는 방법이 있는지 확인해 주세요.'].filter(Boolean).join(' '), true)
  }
  form.onsubmit = event => {
    event.preventDefault(); const args = Object.fromEntries(new FormData(form)), sign = args.kind === 'address' && args.login === 'oauth'
    linkDo('addLink', args, sign ? SIGN : args.kind === 'program' ? '연결하는 중입니다. 처음에는 필요한 것을 받느라 1~2분 걸릴 수 있습니다.' : '연결하는 중입니다. 잘 되는지 시험까지 해 봅니다.', '연결했습니다. 하던 대화는 다음 말부터 이 서비스를 씁니다.', sign).then(done => { if (done) form.reset() })
  }
}
// 다른 PC로 옮기기. 암호는 칸에만 있다가 끝나면 지운다.
const [moveOut, moveIn] = $('move').querySelectorAll('form')
async function moving(form, work) {
  const fields = [...form.elements], go = form.querySelector('button'), label = go.textContent
  for (const field of fields) field.disabled = true; go.textContent = '하는 중'
  let done // 고르지 않았으면 false. 옮길 파일을 만들 때는 앱이 도구를 닫으므로 다시 띄운다
  try { done = await work(); form.reset() } finally { for (const field of fields) field.disabled = false; go.textContent = label; if (form === moveOut && done !== false && tooled) { const {label, ...ask} = tooled; openTool(ask, label).catch(() => {}) } }
}
moveOut.onsubmit = event => {
  event.preventDefault()
  if ($('lock').value !== $('lock2').value) return notice('두 암호가 서로 다릅니다.')
  quiet(moving(moveOut, async () => { const done = await call('moveOut', {password: $('lock').value, marks: {pins: [...pins], archived: [...stash]}}); if (done) notice('옮길 파일을 만들었습니다. 새 PC의 아테나 설정에서 이 파일을 가져와 주세요.' + done.more, done.more && 'here'); return done }))
}
moveIn.onsubmit = event => { event.preventDefault(); quiet(moving(moveIn, () => call('moveIn', {password: $('unlock').value}))) }
$('learned').onclick = () => quiet(showLearned())
$('skills').onclick = () => quiet(showSkills())
$('agents').onclick = () => quiet(showAgents())
$('toagents').onclick = () => { if (picked_ === 'athena') picked_ = (agents.find(a => a.made) || agents[0])?.seat || picked_; $('agents').click() } // 아테나의 것은 여기서 정하니 다른 에이전트를 편다
$('addagent').onclick = () => { picked_ = ''; quiet(showAgents().then(() => $('agentroom').querySelector('[name=title]').focus())) }
$('sent').querySelector('button').onclick = () => $('sent').close()
$('main').onclick = $('athena').onclick = $('logo').onclick = () => { leave(); if (on() && ['pick', 'more', 'form', 'agree'].includes(joining)) { joins++; joining = '' } choose(MAIN); $('input').focus() }
for (const button of document.querySelectorAll('[data-side]')) button.onclick = () => {
  const shown = button.getAttribute('aria-expanded') === 'true'
  from = document.activeElement // 입력칸 아래 단추도 이리로 온다
  leave()
  if (button.dataset.side === 'history') side = shown ? '' : 'history'
  else if (shown) side = before
  else lookIn(button.dataset.side)
  drawSide(work())
  if (!from.checkVisibility()) $('close').focus() // 목록에서 열었으면 초점이 있던 줄이 숨는다
}
$('shield').onclick = () => document.querySelector('[data-side=privacy]').click()
$('close').onclick = shut
$('bare').onclick = () => { anew('bare'); choose(null, {bare: true, ...(!filled(writing('bare')) && {project: '', agent: ''})}); $('protect').checked = false; lookIn('privacy'); draw(); $('input').focus() }
$('new').onclick = () => { leave(); $('find').value = '' // 찾던 말이 남아 있으면 새로 맡긴 일이 목록에 안 보인다
  anew(null) // 쓰다 만 글이 있으면 그 프로젝트도 그대로 둔다
  choose(null, filled(writing(null)) ? {} : {project: '', agent: ''}); $('protect').checked = true; draw(); $('input').focus() }
$('versions').onclick = () => { leave(); side = 'history'; $('find').value = ''; draw(); $('works').querySelector('.versions [aria-current=true]')?.focus() } // 판은 이력에서 고른다
$('restore').onclick = () => quiet(call('restore', {id: current, name: doc, version}).then(() => { version = null; draw() }))
$('open').onclick = () => quiet(call('open', {id: current, name: doc}))
$('saveas').onclick = () => { const at = {id: current, name: doc}; quiet(call('saveAs', at).then(done => { if (done) notice(`저장했습니다. ${done.folder} · 이후 아테나에서 고친 내용은 저장한 파일에 들어가지 않습니다.`, false) }, () => toStudents(at))) }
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
// say: 기본 도구에서 넘긴 기록이면 새 일을 열고 할 말도 적어 둔다. hide: 새 일에서도 가릴 말
let laid = null // 자료와 함께 적어 둔 할 말
function handed(list, say, hide = []) {
  if (!ready) return arrived.push(...list)
  if (sending() || joining || document.querySelector('dialog:modal')) return notice('보내는 중이거나 확인하는 창이 열려 있어 파일을 넣지 않았습니다. 끝난 뒤에 다시 보내 주세요.', true)
  $('sent').close(); leave(); if (say) $('new').onclick(); for (const word of hide) hideWord(word, hides, frees); const seat = place, put = add(Promise.resolve(list)); $('input').focus()
  notice(`${list.length > 1 ? `파일 ${list.length}개를` : `${list[0].split(/[\\/]/).pop()} 파일을`} "${work() ? nameIn(work()) : '새 일'}"의 자료로 넣었습니다. 아직 보내지 않았고 보내기 전에 뺄 수 있습니다.`, false) // 다른 일로 가면 함께 닫힌다
  // 자료가 모두 거절됐으면 할 말만 남기지 않는다. 열어 보고 나서야 거절되는 것은 without이 거둔다
  return put.then((got = []) => { const ok = seat === place && got.some(f => files.includes(f)); if (ok && say) { const was = $('input').value; jot(say); laid = {was, say: $('input').value, list: got} } return ok }) // got: 압축 파일이면 풀어 넣은 파일들
}
agent.onFiles(handed)
agent.onWeb(webChanged)
agent.onNotice(text => { if (tooled) { $('toolwarn').textContent = text; $('toolwarn').hidden = false } else notice(text, true) }) // 도구가 떠 있으면 알림이 도구 창에 가리므로 도구 머리 줄 아래에 둔다
// 로그인 없이 이으려다 브라우저 로그인으로 넘어간 때에도 안내와 단추가 보이게 한다
agent.onSigning(() => { if (linking) { linking = SIGN; showLinks(); showSigning(true) } })
// AI가 말을 듣고 화면을 연다. 이름은 설정의 칸이나 왼쪽 메뉴의 단추다. 쓰던 것이 사라질 수 있으면 열지 않고 어디서 여는지 알린다.
// 설정의 다른 칸은 다시 열어도 쓰던 글이 남고, 옮기기의 암호만 지워진다.
const midway = () => { const room = document.querySelector('.room[open]'); return room && [...room.querySelectorAll(room.id === 'settings' ? '#move input' : 'input:not([type=checkbox], [type=radio], [type=search]), textarea')].some(f => f.checkVisibility() && f.value !== f.defaultValue) }
agent.onPane(asked => {
  const [name, paper] = asked.split(' ') // 새로 만든 서식은 "shelf 번호"로 온다
  if (name === 'shield') { if (ready && $('privacy').hidden) $('shield').click(); return } // 옆자리만 열려 쓰던 것을 가리지 않는다
  const pane = [...document.querySelectorAll('#settings .panes > section')].find(p => p.id === name && (name !== 'beta' || testing)), button = [...$('menu').children, $('today'), $('browse')].find(b => b.id === name && !b.hidden)
  if (!pane && !button || !ready) return
  if (joining || naming || naming2 || document.querySelector('dialog:modal') || midway()) return notice(`쓰시던 것이 있어 "${(pane?.querySelector('h2') || button).textContent}" 화면을 열지 않았습니다. 다 하신 뒤 왼쪽 ${pane ? '"설정"' : $('menu').contains(button) ? '"업무"' : '메뉴 줄'}에서 열어 주세요.`, true)
  if (paper) return quiet(showForms().then(() => openWing('mine', paper)))
  if (button) return button.click()
  if (!$('settings').open) $('prefs').click()
  showPane(name)
})
// 설정이나 맡은 일, 예약, 배운 것이 이 화면 밖(대화, 보기 메뉴)에서 바뀌었다. 보이는 것과 갖고 있던 것만 새로 읽고 쓰던 글은 그대로 둔다. 화면 모양과 일반은 prefs.mjs가 맡는다.
async function renew() {
  known = learning = null; drawNudge(); if (board) quiet(loadBoard())
  quiet(reload().then(() => { if (current != null && !work()) choose(MAIN); else drawWorks() })) // 지운 일과 바뀐 프로젝트
  quiet(call('places').then(now => { places = now || {} }))
  quiet(drawLooks().then(() => $('agentroom').open && !agentDrafts.has(picked_) && showAgents())); quiet(drawSoul())
  drawLeaks(); if ($('settings').open && !plugged.hidden && !plugged.querySelector('.shelf').hidden) quiet(drawPlugins()); loadProjects().then(() => draw())
  quiet(call('prefs').then(now => { agreed = now.agreed || []; way.draw(now.confirm) }))
  quiet(call('effort').then(now => { effort = now; drawModel() }))
  // Claude Code를 켜 보지 않고 빨리 받는다. 그래서 지금 쓰지 않는 Claude의 연결과 따로 연결한 AI의 모델은 알던 것을 쓴다. 바꾸는 중이면 그쪽이 끝나고 새로 받는다
  quiet(call('ais', {all: false}).then(next => { if (switching) return; ais = next.map(a => { const old = ais.find(b => b.id === a.id); return {...a, models: a.models || old?.models, ...(a.id === 'claude' && !a.now && old && {state: old.state})} }); draw(true) }))
  // 고치던 일을 AI가 지웠으면 쓰던 글은 새로 적는 글로 남긴다
  if ($('duties').open) quiet(call('duties').then(got => { gotDuties(got); if (!got.list.some(d => d.id === fixing)) fixing = ''; drawDuties(); drawCharge() }))
  if ($('settings').open && !$('links').hidden && !linking) quiet(drawLinks())
  renewTimed()
  if (!$('memory').querySelector('form.rewrite')) quiet(showLearned(true))
  if ($('skillroom').open) quiet(showSkills())
}
let renewing = 0
agent.onPrefs(moved => { if (moved) retarget(moved.from, moved.to); clearTimeout(renewing); if (ready) renewing = setTimeout(renew, 80) }) // 잇달아 온 것은 한 번에 읽는다
let soon = 0
agent.onChange(next => {
  const turned = next.id === current && work()?.state !== next.state // 일이 시작되거나 끝나면 바로 그린다. 앞 말의 멈추기 단추가 다음 말을 멈추지 않게 한다
  if ((works.find(w => w.id === next.id)?.project || '') !== (next.project || '')) loadProjects().then(drawWorks) // AI가 나누거나 옮긴 일
  if (next.id === current && doc === kit && next.documents.length && !work()?.documents.length) { doc = null; version = null } // 첫 문서가 나왔으면 옆에 열어 둔 것보다 문서를 먼저 보인다
  works = [next, ...works.filter(w => w.id !== next.id)].sort((a, b) => b.updated.localeCompare(a.updated))
  if (next.id === current) underline()
  if (next.id === current && next.messages.at(-1)?.documents?.length && next.state === 'done') version = null
  if (next.state !== 'working') saying.delete(next.id)
  if (turned) return draw(), redrawRoom()
  soon ||= setTimeout(() => { soon = 0; draw(); redrawRoom() }, 50) // 잇달아 온 소식은 한 번에 그린다
})
agent.onAis(() => quiet(call('ais', {}).then(next => { ais = next; draw() })))
agent.onSaying((id, text) => {
  if (works.find(w => w.id === id)?.state !== 'working') return
  saying.set(id, text)
  if (id === current) growing ||= requestAnimationFrame(drawLive)
})
// 영역 사이 경계. 정한 넓이는 이 PC에 기억한다. 보이는 넓이는 창에 맞춰 style.css가 더 줄인다.
const grips = {side: [200, 480], talk: [240, 560], list: [240, 560]}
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
// 다른 PC에서 가져온 고정과 보관 표시. 가져온 뒤 처음 켤 때 한 번만 온다.
const brought = await call('marks').catch(() => null)
for (const [name, set] of brought ? [['pins', pins], ['archived', stash]] : []) { set.clear(); for (const id of brought[name] || []) set.add(id); localStorage.setItem(name, JSON.stringify([...set])) }
if (brought) drawWorks()
// 지난번에 쓰다 만 글을 되살린다. 그새 알림을 눌러 다른 일을 보고 있거나 벌써 쓴 글이 있으면 그것은 건드리지 않는다.
for (const [seat, draft] of await call('drafts').catch(() => [])) if (!drafts.has(seat)) drafts.set(seat, draft)
for (const [seat, {text, base = ''}] of [...drafts]) if (seat?.startsWith(RULE)) { unsaved.set(seat.slice(RULE.length), {text, base}); drafts.delete(seat) }
if (drafts.has('forms')) {
  try { const kept = JSON.parse(drafts.get('forms').text); for (const [map, list] of [[agentDrafts, kept.agents], [rewriting, kept.learned]]) for (const [key, value] of list) if (!map.has(key)) map.set(key, value); chargeDraft ??= kept.charge; $('tdo').value ||= kept.timed } catch (error) { console.error(error) }
  drafts.delete('forms')
}
if (drafts.has('soul')) { if (!touched.soul) { $('soul').querySelector('textarea').value = drafts.get('soul').text; touched.soul = true; $('soul').querySelector('.now').textContent = '아직 저장하지 않은 글입니다.' } drafts.delete('soul') }
if (drafts.has(place) && !$('input').value && !files.length) take(place)
restored = true
// 첫 화면은 AI 상태보다 먼저 정한다. Claude는 답이 몇 초 걸려, 나중에 옮기면 그새 쓰던 글이 입력칸에서 사라진다.
if (works.some(w => w.id === noted)) { choose(noted); noted = null } else if (!moved) showBoard(false)
if (moved) sayLost() // 켜는 사이 이미 이 자리를 골라 두었다
const opening = []; let first = null // 켤 때 알릴 말. 알림은 한 자리라 따로 띄우면 뒤의 것(새 버전, 베타)이 깨진 파일 이야기를 가린다
const greet = (text, go = null) => { opening.push(text); first ||= go; const all = opening.join('\n\n'); notice(all, all.length > 40, first) }
quiet(call('broken').then(({n, stuck, unread = [], lost, roster}) => {
  const said = []
  if (roster) said.push('학생 명단 파일이 깨져 읽지 못했습니다. 이름을 가릴 수 없어, 명단을 다시 넣을 때까지 보호를 켠 일은 보내지 않습니다.')
  if (lost?.length) said.push(`파일이 깨져 처음 상태로 돌아간 것이 있습니다: ${lost.join(', ')}. 다시 넣거나 골라 주세요. 깨진 파일은 지우지 않고 따로 옮겨 두었습니다.`)
  if (lost?.some(name => ['학교 양식 목록', '공통 자료 목록'].includes(name))) said.push('양식이나 공통 자료를 넣을 때 더 가리기로 한 말도 사라져, 이제 다른 일에서 저절로 가려지지 않습니다. 자료를 다시 넣을 때 가리기로 한 말을 다시 넣어 주세요.')
  if (n) said.push(`읽지 못한 일 기록이 ${n}개 있어 목록에서 뺐습니다. 자료와 문서는 지우지 않고 ${stuck ? (stuck < n ? `따로 옮겨 두었고(${stuck}개는 옮기지 못해 제자리에 두었습니다)` : '제자리에 그대로 두었고') : '따로 옮겨 두었고'}, 다른 일은 그대로 쓸 수 있습니다. 만든 문서는 이 폴더에 있습니다.\n${unread.join('\n')}`)
  if (said.length) greet(said.join('\n\n'), roster ? () => quiet(showRoster()) : null)
}))
ais = await call('ais', {all: works.some(w => w.state === 'failed' && w.fail?.kind === 'usage')}) // 멈춘 일을 이을 다른 AI가 있는지 본다
agreed = (await call('prefs')).agreed || []
if (!on()) { joining = 'pick'; if (board) choose(MAIN) } // 처음 AI를 연결할 때는 연결한 뒤 메인 대화로 간다
draw()
const drawPrefs = prefs(call)
quiet(call('beta').then(now => {
  testing = Boolean(now); if (!$('trouble').hidden) $('beta').hidden = !testing // 답이 오기 전에 이 갈래를 열어 두었으면 지금 보인다
  // 묻지는 않지만 처음 한 번은 알린다.
  if (now && !now.told) { greet('베타 동안 기능을 쓴 횟수와 실패 종류를 숫자로 모읍니다. 설정의 "의견·오류와 정보"에서 확인하거나 끌 수 있습니다.'); return call('setPrefs', {told: true}) }
}))
$('beta').onchange = () => setTimeout(() => quiet(panes.beta()), 300) // 끄면 지운 뒤의 모습을 다시 그린다
for (const name of ['general', 'alerts', 'keys', 'font', 'storage', 'about']) panes[name] = drawPrefs
quiet(drawPrefs())
drawLeaks()
quiet(drawCampus())
if (works.some(w => w.id === noted)) choose(noted) // AI 상태를 읽는 사이 누른 알림
for (const id of ['due', 'tdate', 'tend']) $(id).max = '9999-12-31' // 이어 친 연도가 여섯 자리까지 들어가지 않게 한다
// 자판으로 누른 단추가 다시 그려져 사라지거나 꺼지면 초점도 사라져 다음 Tab이 화면 맨 앞으로 간다. 갈 만한 자리로 돌려준다.
let keyed = null // 자판으로 마지막에 초점을 둔 자리. 마우스로 누르면 비운다
const signOf = x => x.dataset.id || x.ariaLabel || x.textContent
const only = sign => { const same = [...$('works').querySelectorAll('button')].filter(b => signOf(b) === sign); return same.length === 1 && !same[0].matches('.versions .link') ? same[0] : null } // 같은 이름이 여럿이면 다른 것일 수 있어 가지 않는다. 되돌리기에는 이어 누른 Enter가 또 되돌리므로 가지 않는다
addEventListener('focusin', ({target}) => {
  const at = target.closest('#works button') || target // 이름을 바꾸는 칸은 그 일의 줄로 본다
  keyed = target.matches(':focus-visible') ? {target, from: at.closest('.ask') && !at.closest('#waits') ? 'ask' : at.closest('#works, #tabs, #board, #waits')?.id, sign: only(signOf(at)) && signOf(at)} : null
})
addEventListener('pointerdown', () => { keyed = null }, true)
addEventListener('focusout', event => { if (!event.relatedTarget) setTimeout(refocus) })
function refocus() {
  if (!keyed || sureBusy.size || document.activeElement !== document.body) return // 세특의 확인을 적는 동안은 그 단추로 돌아갈 것이라 옮기지 않는다
  const {target, from, sign} = keyed
  if (target.disabled && target.closest('.room') && target.checkVisibility()) return new MutationObserver((_, seen) => { seen.disconnect(); if (document.activeElement === document.body && target.checkVisibility()) target.focus({focusVisible: true}) }).observe(target, {attributeFilter: ['disabled']}) // 저장하는 동안만 꺼 둔 단추다. 켜지면 돌아간다
  if (document.querySelector('dialog[open]')) return
  if (target.isConnected && !target.disabled && target.checkVisibility()) return
  const go = (to, scroll) => { if (!to?.checkVisibility() || to.disabled) return false; to.focus({focusVisible: true, preventScroll: !scroll}); return true }
  if (from === 'works' && (go(only(sign)) || go($('works').querySelector('[aria-current=true]'), true) || go($('find'), true))) return
  if (from === 'tabs' && go($('tabs').querySelector('[aria-selected=true]'))) return
  if (from === 'board' && (go($('board').querySelector('.adddue')) || go($('board').querySelector('h1')))) return
  // 정할 것을 열었거나 하나를 답했으면 남은 물음으로 간다. 답 단추에 바로 두면 이어 누른 Enter가 답이 된다.
  const ask = ['ask', 'waits'].includes(from) && [...document.querySelectorAll('#talk .ask')].find(box => box.checkVisibility() && box.querySelector('button'))?.querySelector('h2')
  if (ask) { ask.tabIndex = -1; return go(ask, true) }
  // 쓰다 만 글이 있으면 이어 누른 Enter가 그 글을 보내므로 대화에 둔다
  if ($('input').value.trim() && target !== $('send')) { $('messages').tabIndex = -1; if (go($('messages'))) return }
  go($('input'))
}
ready = true
if (quickText.length) showWork(MAIN, quickText.splice(0).join('\n'))
if (arrived.length) handed(arrived)
// 새 판으로 바뀐 뒤 처음 켰을 때 한 번 알린다. 바뀐 것은 설정의 정보에 늘 있다.
quiet(call('news').then(({fresh, list}) => { $('news').hidden = !list.length; $('news').querySelector('ul').replaceChildren(...list.map(line => el('li', line))); if (fresh && !arrived.length && !saidNow(LOST)) greet(`아테나가 새 버전(${fresh})으로 바뀌었습니다.${list.length ? ' 바뀐 것은 설정의 "의견·오류와 정보"에서 볼 수 있습니다.' : ''}`) }))
