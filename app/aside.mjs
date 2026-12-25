// 옆 창(aside.cjs)의 화면. 고른 일의 대화와 최신 문서를 보이기만 한다.
import {rich} from './rich.mjs'
import {showPeek} from './peek.mjs'
import {talkOf} from './talk.mjs'

const $ = id => document.getElementById(id)
const el = (tag, text, props = {}) => Object.assign(document.createElement(tag), {textContent: text ?? '', ...props})
const WHO = {teacher: '선생님', app: '알림', told: '시킨 말'}, TALK = ''
let now = null, tab = TALK, shown = '', turn = 0, failed = false, left = null // tab: 보이는 문서의 이름. 대화면 ''. shown: 지금 그려 둔 문서와 버전. failed: 그것을 보이지 못했는지. left: 대화를 보러 가기 전에 읽던 자리

const line = ({who, from, text, notes}) => {
  const box = el('div', '', {className: `message ${who === 'via' ? 'teacher via' : who}`})
  box.append(el('span', WHO[who] || '아테나', {className: 'by'}), ...(from ? [el('span', from, {className: 'quote'})] : []), ...(['agent', 'work'].includes(who) ? rich(text) : text ? [el('div', text)] : []), ...notes.map(note => el('span', note, {className: 'quote'})))
  return box
}
function drawTalk() {
  const box = $('messages'), low = box.scrollHeight - box.scrollTop - box.clientHeight < 80, old = [...box.children]
  const lines = [...talkOf({...now, documents: []}).lines, ...(now.state === 'working' ? [{who: 'app', text: now.status || '하는 중입니다.', notes: []}] : [])]
  // 달라진 말부터만 다시 그린다. 읽던 자리와 골라 둔 글이 그대로 남는다
  const keys = lines.map(said => JSON.stringify(said)), kept = keys.findIndex((key, n) => old[n]?.key !== key), from = kept < 0 ? keys.length : kept
  old.slice(from).forEach(node => node.remove()); box.append(...lines.slice(from).map((said, n) => Object.assign(line(said), {key: keys[from + n]})))
  if (low) box.scrollTop = box.scrollHeight
}
// 읽던 자리. 긴 글은 안 보이는 문단의 높이를 어림해 두어 굴린 높이로는 잇지 못한다. 맨 위에 걸친 것이 몇 번째인지와 거기서 얼마나 내려왔는지로 잇는다
const inner = () => $('media').querySelector('iframe')?.contentDocument
function mark() {
  const page = inner(), body = page?.body; if (!body) return null
  let at = null, y = 1; for (; y < 80 && (!at || at === body || at === page.documentElement); y += 6) at = page.elementFromPoint(body.clientWidth / 2, y)
  if (!at || !body.contains(at)) return null
  const {top, height} = at.getBoundingClientRect(), way = []
  for (let node = at; node !== body; node = node.parentElement) way.unshift([...node.parentElement.children].indexOf(node))
  return {way, part: height ? -top / height : 0, sheet: page.querySelector('[data-sheet][aria-current=true]')?.dataset.sheet, grown: +page.documentElement.style.getPropertyValue('--grown') || 1}
}
function land({way, part, sheet}) {
  const page = inner(); if (!page) return
  if (sheet) page.querySelector(`[data-sheet="${sheet}"]`)?.click()
  let at = page.body; for (const n of way) { if (!at.children.length) break; at = at.children[Math.min(n, at.children.length - 1)] }
  // 가까이 가야 제 높이로 그려지므로 자리가 맞을 때까지 몇 번 다시 맞춘다
  const go = (tries = 0) => {
    const {top, height} = at.getBoundingClientRect(), off = top + part * height
    page.scrollingElement.scrollTop += off
    if (tries < 3 || tries < 10 && Math.abs(off) > 1) page.defaultView?.requestAnimationFrame(() => go(tries + 1))
  }
  go()
}
async function drawPaper() {
  const paper = now.documents.find(d => d.name === tab), key = [now.id, paper.name, paper.n].join('/')
  const old = left; left = null
  if (key === shown) return old && land(old)
  const mine = ++turn, fresh = !shown.startsWith(`${now.id}/${paper.name}/`); shown = key
  if (fresh) $('media').replaceChildren(el('p', '문서를 여는 중입니다.'))
  const seen = await aside.view({name: paper.name}).catch(error => ({kind: 'none', why: error.message}))
  if (mine !== turn) return
  let spot = fresh ? null : old || mark() // 읽던 문서의 새 버전이면 읽던 자리와 크기를 지킨다
  showPeek($('media'), seen, {name: paper.name, more: aside.more, grown: spot?.grown, changed: () => { if (spot) land(spot); spot = null }})
  failed = seen.kind === 'none'
}
function draw() {
  const names = [TALK, ...now.documents.map(d => d.name)]
  $('title').textContent = now.id === 'main' ? '메인 대화' : now.title; $('project').textContent = now.project || ''
  const held = document.activeElement?.closest('#tabs button')
  $('tabs').replaceChildren(...names.map((name, n) => {
    const button = el('button', '', {type: 'button', role: 'tab', title: name, tabIndex: name === tab ? 0 : -1, onclick: () => pick(name), onkeydown: ({key}) => { const step = {ArrowRight: 1, ArrowLeft: -1}[key]; if (step) pick(names[(n + step + names.length) % names.length], true) }})
    button.setAttribute('aria-selected', name === tab); button.append(el('span', name || '대화')); return button
  }))
  if (held) $('tabs').querySelector('[aria-selected=true]').focus()
  $('tabs').hidden = names.length === 1
  $('messages').hidden = tab !== TALK; $('media').hidden = tab === TALK
  if (tab === TALK) drawTalk(); else drawPaper()
}
function pick(name, focus) { if (name === TALK && tab !== TALK) left = mark(); else if (tab !== TALK) left = null; tab = name; if (failed) { shown = ''; failed = false } draw(); if (focus) $('tabs').querySelector('[aria-selected=true]').focus() }
async function load() {
  const next = await aside.look(), other = next.id !== now?.id
  now = next; Object.assign(document.documentElement.dataset, {mode: next.look.dark ? 'dark' : 'light', theme: next.look.theme, font: next.look.font})
  if (other || tab !== TALK && !now.documents.some(d => d.name === tab)) tab = now.documents.find(d => !d.tool)?.name || TALK // 문서가 있는 일은 문서부터 보인다. 도구는 여기서 열리지 않는다
  if (other) $('messages').replaceChildren()
  draw()
  if (other && tab === TALK) $('messages').scrollTop = $('messages').scrollHeight
}
let soon = 0
aside.onChanged(() => { soon ||= setTimeout(() => { soon = 0; load().catch(() => {}) }, 100) }) // 잇달아 온 소식은 한 번에 그린다
$('open').onclick = () => aside.open().catch(() => {})
load().catch(error => { $('title').textContent = error.message })
